"""Guard reads against alias changes and incomplete indexing without locking over provider I/O."""
from contextlib import contextmanager

from app.core.errors import ServiceError
from app.repositories.vector_repository import Target, VectorRepository
from app.services.model_service import ModelService
from app.services.release_service import ReleaseService
from app.services.usage_service import measure


class RetrievalService:
    def __init__(self, models: ModelService, releases: ReleaseService, vectors: VectorRepository):
        self.models = models
        self.releases = releases
        self.vectors = vectors

    @contextmanager
    def snapshot(self, org_id, target, *, release=None, pipeline=None):
        if target.kind == "live":
            with self.vectors.alias_lock(org_id).reader(blocking=True):
                if self.vectors.live_number(org_id) != release:
                    raise ServiceError(409, "The live release changed. Ask again.")
                yield
        elif target.kind == "draft":
            with self.vectors.corpus_lock(org_id).reader():
                self.releases.require_current_draft(org_id, pipeline)
                yield
        else:
            yield

    def search(self, turn, query):
        org, target, settings = turn.org_id, turn.target, turn.pipeline
        def snapshot():
            return self.snapshot(org, target, release=turn.release, pipeline=settings)

        settings.require_supported_embedding()
        if target.kind != "draft":
            frozen = self.releases.pipeline(org, Target.of_release(turn.release) if target.kind == "live" else target)
            if frozen.indexing() != settings.indexing():
                raise ServiceError(409, "The embedding profile does not match this release.")
        with snapshot():
            if not self.vectors.has_documents(org, target):
                return []
        vector = self.models.embed(org, [query], settings)[0]
        with snapshot():
            with measure("qdrant", "vector_search"):
                return self.vectors.search(org, target, vector, settings.top_k, turn.document_id)

    def inspect_draft(self, org_id, document_id):
        # Diagnostics show the current persisted chunks, even while a new rebuild is queued.
        with self.vectors.corpus_lock(org_id).reader():
            return self.vectors.passages(org_id, Target.draft(), document_id)

    def passages(self, org_id, target, document_id):
        with self.snapshot(org_id, target):
            return self.vectors.passages(org_id, target, document_id)
