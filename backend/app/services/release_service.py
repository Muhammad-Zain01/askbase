from app.core.errors import ServiceError
from app.repositories.ingestion_job_repository import IngestionJobRepository
from app.repositories.release_repository import ReleaseRepository
from app.repositories.vector_repository import Target, VectorRepository
from app.schemas.release import ReleaseResponse
from app.schemas.settings import PipelineSettings
from app.services.settings_service import SettingsService
from app.services.usage_service import UsageRecorder, measure

DRAFT_BUSY = "Indexing or an evaluation is using the draft. Publish when it finishes."
DRAFT_STALE = "The draft is being indexed again after a settings change. Publish when that job has finished."


class ReleaseService:
    """Publishing: an immutable copy of the draft, the live pointer, and which settings each target answers with."""

    def __init__(self, repository: ReleaseRepository, vectors: VectorRepository, settings: SettingsService,
                 jobs: IngestionJobRepository, retention: int, usage: UsageRecorder):
        self.usage = usage
        self.repository = repository
        self.vectors = vectors
        self.settings = settings
        self.jobs = jobs
        self.retention = retention

    def list(self, org_id: str) -> list[ReleaseResponse]:
        live = self.vectors.live_number(org_id)
        return [self.response(item, live) for item in self.repository.list(org_id)]

    @staticmethod
    def response(item: dict, live: int | None) -> ReleaseResponse:
        return ReleaseResponse(number=item["number"], name=item["name"], created_at=item["created_at"],
                               point_count=item["point_count"],
                               live=item["number"] == live, settings=PipelineSettings(**item["settings"]))

    def pipeline(self, org_id: str, target: Target) -> PipelineSettings:
        """The settings a question to this target is answered with: the organization's now for the draft, the
        snapshot taken at publish time for a release."""
        if target.kind == "draft":
            return self.settings.draft_pipeline(org_id)
        number = self.vectors.live_number(org_id) if target.kind == "live" else target.release
        if number is None:
            raise ServiceError(409, "Nothing is published yet.")
        return PipelineSettings(**self.repository.get(org_id, number)["settings"])

    def require_current_draft(self, org_id, pipeline=None):
        if self.jobs.draft_stale(org_id) or (
            pipeline is not None and self.settings.draft_pipeline(org_id).indexing() != pipeline.indexing()
        ):
            raise ServiceError(409, "The draft index has changed or needs rebuilding. Retry after indexing finishes.")

    def resolve(self, org_id: str, target: Target) -> Target:
        """The draft or a particular release. Live becomes the number it points at now, so a report keeps saying
        which release it tested after the live release moves."""
        if target.kind == "draft":
            return target
        number = self.vectors.live_number(org_id) if target.kind == "live" else target.release
        if number is None:
            raise ServiceError(409, "Nothing is published yet.")
        self.repository.get(org_id, number)
        return Target.of_release(number)

    def publish(self, org_id: str, name: str | None = None) -> ReleaseResponse:
        """Copies the draft into a new release and makes it live, then applies retention."""
        with self.settings.publication_lock(org_id):
            if self.jobs.draft_stale(org_id):
                raise ServiceError(409, DRAFT_STALE)
            lock = self.vectors.corpus_lock(org_id)
            if not lock.acquire(blocking=False):
                raise ServiceError(409, DRAFT_BUSY)
            try:
                number = self.repository.next_number(org_id)
                settings = self.settings.draft_pipeline(org_id)
                settings.require_supported_embedding()
                # Under the publication lock only the next unallocated number can be an
                # interrupted copy. Never delete a recorded release or the live collection.
                if self.vectors.release_exists(org_id, number):
                    if any(row["number"] == number for row in self.repository.list(org_id)):
                        raise ServiceError(409, "Release numbering is inconsistent.")
                    self.vectors.delete_release(org_id, number)
                with self.usage.scope(org_id, "publication", release=number), measure("qdrant", "vector_write"):
                    points = self.vectors.publish(org_id, number)
                try:
                    item = self.repository.add(org_id, number, settings.model_dump(), points, name)
                except Exception:
                    self.vectors.delete_release(org_id, number)
                    raise
            finally:
                lock.release()
            self.vectors.set_live(org_id, number)
            self.prune(org_id)
        return self.response(item, number)

    def make_live(self, org_id: str, number: int) -> ReleaseResponse:
        """Points the live alias at a release: a rollback to an older one, or forward again."""
        with self.settings.publication_lock(org_id):
            item = self.repository.get(org_id, number)
            self.vectors.set_live(org_id, number)
        return self.response(item, number)

    def delete(self, org_id: str, number: int) -> None:
        with self.settings.publication_lock(org_id):
            self.repository.get(org_id, number)
            if self.vectors.live_number(org_id) == number:
                raise ServiceError(409, "Make another release live before deleting this one.")
            if len(self.repository.list(org_id)) < 2:
                raise ServiceError(409, "Keep at least one release.")
            if self.repository.in_use(org_id, number):
                raise ServiceError(409, "Wait for the evaluation using this release to finish.")
            self._remove(org_id, number)

    def _remove(self, org_id: str, number: int) -> None:
        self.vectors.delete_release(org_id, number)
        self.repository.delete(org_id, number)

    def prune(self, org_id: str) -> None:
        """Keeps the newest releases and the live one; the rest are removed, oldest first."""
        live = self.vectors.live_number(org_id)
        for item in self.repository.list(org_id)[self.retention:]:
            if item["number"] != live and not self.repository.in_use(org_id, item["number"]):
                self._remove(org_id, item["number"])
