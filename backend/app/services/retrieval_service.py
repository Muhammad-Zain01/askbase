"""Guard reads against alias changes and incomplete indexing without locking over provider I/O."""
from contextlib import contextmanager

from app.core.errors import ServiceError
from app.repositories.vector_repository import Target, VectorRepository
from app.services.model_service import ModelService
from app.services.release_service import ReleaseService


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

        with snapshot():
            if not self.vectors.has_documents(org, target):
                return []
        vector = self.models.embed(org, [query], settings.embedding_model, settings.provider)[0]
        with snapshot():
            return self.vectors.search(org, target, vector, settings.top_k, turn.document_id,
                                       keywords=query if settings.search_mode == "hybrid" else None)

    def inspect_draft(self, org_id, document_id):
        # Diagnostics show the current persisted chunks, even while a new rebuild is queued.
        with self.vectors.corpus_lock(org_id).reader():
            return self.vectors.passages(org_id, Target.draft(), document_id)

    def passages(self, org_id, target, document_id):
        with self.snapshot(org_id, target):
            return self.vectors.passages(org_id, target, document_id)
