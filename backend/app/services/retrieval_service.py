"""Guard reads against version deletion and incomplete indexing without locking over provider I/O."""
import hashlib
import json
from contextlib import contextmanager

from app.core.errors import ServiceError
from app.core.target import Target
from app.repositories.vector_repository import DRAFT, VectorRepository
from app.schemas.rag import Citation, StoredPassage
from app.schemas.settings import PipelineSettings
from app.services.model_service import ModelService
from app.services.version_service import VersionService
from app.services.usage_service import measure


class RetrievalService:
    def __init__(self, models: ModelService, versions: VersionService, vectors: VectorRepository):
        self.models = models
        self.versions = versions
        self.vectors = vectors

    @contextmanager
    def snapshot(self, org_id, target, *, pipeline=None):
        """Holds what a read needs to stand still and yields what to read: the draft or a snapshot number."""
        if target.kind == "version":
            # A turn keeps answering from the version it started on, even after a pin change or a newer publication.
            # Deleting a version waits for this lock, so a read never meets a collection being removed.
            with self.vectors.version_lock(org_id).reader(blocking=True):
                yield self.versions.snapshot(org_id, target)
        elif target.kind == "draft":
            with self.vectors.corpus_lock(org_id).reader():
                self.versions.require_current_draft(org_id, pipeline)
                yield DRAFT
        else:
            raise ValueError("Resolve the target to a version before reading it.")

    def search(self, org_id: str, target: Target, pipeline: PipelineSettings, query: str, limit: int) -> list[Citation]:
        """The passages closest to the query, nearest first. Chat, the knowledge test and evaluations all use it."""
        pipeline.require_supported_embedding()
        if target.kind != "draft":
            frozen = self.versions.pipeline(org_id, target)
            if frozen.indexing() != pipeline.indexing():
                raise ServiceError(409, "The embedding profile does not match this version.")
        with self.snapshot(org_id, target, pipeline=pipeline) as snapshot:
            if not self.vectors.has_documents(org_id, snapshot):
                return []
        vector = self.models.embed(org_id, [query], pipeline)[0]
        with self.snapshot(org_id, target, pipeline=pipeline) as snapshot:
            with measure("qdrant", "vector_search"):
                return self.vectors.search(org_id, snapshot, vector, limit)

    def document_passages(self, org_id: str, document_id: str) -> list[StoredPassage]:
        """Everything the Draft holds of one document, in its own order."""
        with self.snapshot(org_id, Target.draft()) as snapshot:
            return [StoredPassage(**passage) for passage in self.vectors.passages(org_id, snapshot, document_id)]

    def draft_hash(self, org_id: str) -> str | None:
        """Changes whenever a passage of the Draft does. None while the Draft is empty."""
        with self.snapshot(org_id, Target.draft()) as snapshot:
            passages = self.vectors.passages(org_id, snapshot)
        if not passages:
            return None
        digest = hashlib.sha256()
        for passage in passages:
            digest.update(json.dumps([passage["point_id"], passage["text"]]).encode())
        return digest.hexdigest()
