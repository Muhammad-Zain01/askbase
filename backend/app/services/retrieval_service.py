"""Guard reads against version deletion and incomplete indexing without locking over provider I/O."""
from contextlib import contextmanager

from app.core.errors import ServiceError
from app.repositories.vector_repository import DRAFT, VectorRepository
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

    def search(self, turn, query):
        org, target, settings = turn.org_id, turn.target, turn.pipeline
        settings.require_supported_embedding()
        if target.kind != "draft":
            frozen = self.versions.pipeline(org, target)
            if frozen.indexing() != settings.indexing():
                raise ServiceError(409, "The embedding profile does not match this version.")
        with self.snapshot(org, target, pipeline=settings) as snapshot:
            if not self.vectors.has_documents(org, snapshot):
                return []
        vector = self.models.embed(org, [query], settings)[0]
        with self.snapshot(org, target, pipeline=settings) as snapshot:
            with measure("qdrant", "vector_search"):
                return self.vectors.search(org, snapshot, vector, settings.top_k, turn.document_id)

    def inspect_draft(self, org_id, document_id):
        # Diagnostics show the current persisted chunks, even while a new rebuild is queued.
        with self.vectors.corpus_lock(org_id).reader():
            return self.vectors.passages(org_id, DRAFT, document_id)

    def passages(self, org_id, target, document_id):
        with self.snapshot(org_id, target) as snapshot:
            return self.vectors.passages(org_id, snapshot, document_id)
