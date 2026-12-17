from app.core.errors import ServiceError
from app.repositories.ingestion_job_repository import IngestionJobRepository
from app.repositories.release_repository import ReleaseRepository
from app.repositories.vector_repository import Target, VectorRepository
from app.schemas.release import ReleaseResponse
from app.schemas.settings import PipelineSettings
from app.services.channel_service import ChannelService
from app.services.settings_service import SettingsService
from app.services.usage_service import UsageRecorder, measure

DRAFT_BUSY = "Indexing or an evaluation is using the draft. Publish when it finishes."
DRAFT_STALE = "The draft is being indexed again after a settings change. Publish when that job has finished."


class ReleaseService:
    """Publishing: an immutable copy of the draft, and which settings each target answers with. Which release a
    channel serves is the channel's business; this service only protects releases that are in use."""

    def __init__(self, repository: ReleaseRepository, vectors: VectorRepository, settings: SettingsService,
                 jobs: IngestionJobRepository, retention: int, usage: UsageRecorder, channels: ChannelService):
        self.usage = usage
        self.channels = channels
        self.repository = repository
        self.vectors = vectors
        self.settings = settings
        self.jobs = jobs
        self.retention = retention

    def list(self, org_id: str) -> list[ReleaseResponse]:
        in_use = self.in_use(org_id)
        return [self.response(item, item["number"] in in_use) for item in self.repository.list(org_id)]

    def in_use(self, org_id: str) -> set[int]:
        """Releases a channel serves or a queued or running evaluation targets."""
        return self.channels.served_numbers(org_id) | self.repository.evaluating(org_id)

    @staticmethod
    def response(item: dict, in_use: bool) -> ReleaseResponse:
        return ReleaseResponse(number=item["number"], name=item["name"], created_at=item["created_at"],
                               point_count=item["point_count"], in_use=in_use,
                               settings=PipelineSettings(**item["settings"]))

    def pipeline(self, org_id: str, target: Target) -> PipelineSettings:
        """The settings a question to this target is answered with: the organization's now for the draft, the
        snapshot taken at publish time for a release."""
        if target.kind == "draft":
            return self.settings.draft_pipeline(org_id)
        number = self.repository.latest_number(org_id) if target.kind == "latest" else target.release
        if number is None:
            raise ServiceError(409, "Nothing is published yet.")
        return PipelineSettings(**self.repository.get(org_id, number)["settings"])

    def require_current_draft(self, org_id, pipeline=None):
        if self.jobs.draft_stale(org_id) or (
            pipeline is not None and self.settings.draft_pipeline(org_id).indexing() != pipeline.indexing()
        ):
            raise ServiceError(409, "The draft index has changed or needs rebuilding. Retry after indexing finishes.")

    def resolve(self, org_id: str, target: Target) -> Target:
        """The draft or a particular release. Latest becomes the newest number now, so a report keeps saying
        which release it tested after newer ones are published."""
        if target.kind == "draft":
            return target
        number = self.repository.latest_number(org_id) if target.kind == "latest" else target.release
        if number is None:
            raise ServiceError(409, "Nothing is published yet.")
        self.repository.get(org_id, number)
        return Target.of_release(number)

    def publish(self, org_id: str, name: str | None = None) -> ReleaseResponse:
        """Copies the draft into a new release, then applies retention. Channels that follow latest serve it at once."""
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
                # interrupted copy. Never delete a recorded release.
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
            self.prune(org_id)
            in_use = self.in_use(org_id)
        return self.response(item, number in in_use)

    def delete(self, org_id: str, number: int) -> None:
        with self.settings.publication_lock(org_id):
            self.repository.get(org_id, number)
            if len(self.repository.list(org_id)) < 2:
                raise ServiceError(409, "Keep at least one release.")
            if number in self.channels.served_numbers(org_id):
                raise ServiceError(409, "A channel serves this release. Change the channel's release first.")
            if number in self.repository.evaluating(org_id):
                raise ServiceError(409, "Wait for the evaluation using this release to finish.")
            self._remove(org_id, number)

    def _remove(self, org_id: str, number: int) -> None:
        # Waits for turns reading releases, and keeps new ones from starting on a collection being removed.
        with self.vectors.release_lock(org_id):
            self.vectors.delete_release(org_id, number)
            self.repository.delete(org_id, number)

    def prune(self, org_id: str) -> None:
        """Keeps the newest releases and every release in use; the rest are removed, oldest first."""
        in_use = self.in_use(org_id)
        for item in self.repository.list(org_id)[self.retention:]:
            if item["number"] not in in_use:
                self._remove(org_id, item["number"])
