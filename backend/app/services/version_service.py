from collections.abc import Sequence
from dataclasses import dataclass

from app.core.errors import ServiceError
from app.core.providers import accepts_chat_model
from app.core.target import Target
from app.repositories.ingestion_job_repository import IngestionJobRepository
from app.repositories.version_repository import VersionRepository
from app.repositories.vector_repository import DRAFT, Knowledge, VectorRepository
from app.schemas.channels import ServedChannel
from app.schemas.version import OperationChoice, SaveOverrides, ToolChoice, VersionResponse, VersionToolsView, chosen
from app.schemas.settings import PipelineSettings
from app.services.channel_service import ChannelService
from app.services.settings_service import SettingsService
from app.services.version_tools import ToolFreezer
from app.services.usage_service import UsageRecorder, measure

DRAFT_BUSY = "Indexing or an evaluation is using the draft. Publish when it finishes."
DRAFT_STALE = "The draft is being indexed again after a settings change. Publish when that job has finished."


@dataclass(frozen=True, slots=True)
class Published:
    """What an agent's publish did."""

    version: VersionResponse
    # The channels that are on and answer from the new version now.
    serving: Sequence[ServedChannel]
    # Older versions that made room for it.
    removed: Sequence[int]


class VersionService:
    """Versions: frozen settings and a choice of tools over a knowledge snapshot, made by publishing the draft or by saving a version again. Which version a
    channel serves is the channel's business; this service only protects versions that are in use."""

    def __init__(self, repository: VersionRepository, vectors: VectorRepository, settings: SettingsService,
                 jobs: IngestionJobRepository, retention: int, usage: UsageRecorder, channels: ChannelService,
                 freezer: ToolFreezer):
        self.usage = usage
        self.channels = channels
        self.freezer = freezer
        self.repository = repository
        self.vectors = vectors
        self.settings = settings
        self.jobs = jobs
        self.retention = retention

    def list(self, org_id: str) -> list[VersionResponse]:
        in_use = self.in_use(org_id)
        return [self.response(item, item["number"] in in_use) for item in self.repository.list(org_id)]

    def in_use(self, org_id: str) -> set[int]:
        """Versions a channel serves or a queued or running evaluation targets."""
        return self.channels.served_numbers(org_id) | self.repository.evaluating(org_id)

    @staticmethod
    def response(item: dict, in_use: bool) -> VersionResponse:
        return VersionResponse(number=item["number"], name=item["name"], note=item["note"], snapshot=item["snapshot"],
                               created_at=item["created_at"], point_count=item["point_count"], in_use=in_use,
                               settings=PipelineSettings(**item["settings"]), tools=VersionToolsView.of(item["tools"]))

    def pipeline(self, org_id: str, target: Target) -> PipelineSettings:
        """The settings a question to this target is answered with: the organization's now for the draft, the
        snapshot taken at publish time for a version."""
        if target.kind == "draft":
            return self.settings.draft_pipeline(org_id)
        number = self.repository.latest_number(org_id) if target.kind == "latest" else target.version
        if number is None:
            raise ServiceError(409, "Nothing is published yet.")
        return PipelineSettings(**self.repository.get(org_id, number)["settings"])

    def require_current_draft(self, org_id, pipeline=None):
        if self.jobs.draft_stale(org_id) or (
            pipeline is not None and self.settings.draft_pipeline(org_id).indexing() != pipeline.indexing()
        ):
            raise ServiceError(409, "The draft index has changed or needs rebuilding. Retry after indexing finishes.")

    def resolve(self, org_id: str, target: Target) -> Target:
        """The draft or a particular version. Latest becomes the newest number now, so a report keeps saying
        which version it tested after newer ones are published."""
        if target.kind == "draft":
            return target
        number = self.repository.latest_number(org_id) if target.kind == "latest" else target.version
        if number is None:
            raise ServiceError(409, "Nothing is published yet.")
        self.repository.get(org_id, number)
        return Target.of_version(number)

    def snapshot(self, org_id: str, target: Target) -> Knowledge:
        """What a resolved target reads: the draft, or its snapshot number. Raises when the version is gone."""
        if target.kind == "draft":
            return DRAFT
        if target.kind != "version":
            raise ValueError("Resolve the target to a version before reading it.")
        snapshot = self.repository.snapshot_of(org_id, target.version)
        if snapshot is None:
            raise ServiceError(409, "This version is no longer available. Ask again.")
        return snapshot

    def tools(self, org_id: str, number: int) -> dict:
        """The tools a version has now. Published turns on it bind these and nothing else."""
        return self.repository.get(org_id, number)["tools"]

    def snapshot_of_version(self, org_id: str, number: int) -> int | None:
        return self.repository.snapshot_of(org_id, number)

    def create(self, org_id: str, name: str, source: Target, note: str | None = None,
               overrides: SaveOverrides | None = None, tools: ToolChoice | None = None) -> VersionResponse:
        """One version, from the Draft (a new snapshot) or from a saved version (that version's snapshot, no copy).
        Either way the number comes from `last_version_number` under the publication lock, so it is the newest
        version and channels that follow latest serve it at once."""
        if source.kind not in ("draft", "version"):
            raise ValueError("A version is made from the draft or from a version number.")
        with self.settings.publication_lock(org_id):
            self.repository.check_name(org_id, name)
            item = self._from_draft(org_id, name, note, tools) if source.kind == "draft" \
                else self._from_version(org_id, name, note, source.version, overrides, tools)
            self.prune(org_id)
            in_use = self.in_use(org_id)
        return self.response(item, item["number"] in in_use)

    def publish_for_agent(self, org_id: str, name: str, note: str | None, channel_ids: Sequence[str]) -> Published:
        """Publishes the Draft with nobody there to look at the preview. The agent must name the channels whose answers
        change, and visitors keep the tools that read. A tool that changes data needs a person's fresh choice, so with one
        in the newest version nothing is published."""
        with self.settings.publication_lock(org_id):
            following = [item for item in self.channels.serving(org_id) if not item.pinned]
            if {item.id for item in following} != set(channel_ids):
                names = ", ".join(f"{item.name} ({item.id})" for item in following) or "none"
                raise ServiceError(409, "Nothing was published. These channels are on and would answer from the new version: "
                                        f"{names}. Send exactly their ids as channel_ids.")
            versions = self.list(org_id)
            tools = self._reading_tools(versions[0]) if versions else None
            version = self.create(org_id, name, Target.draft(), note, tools=tools)
            kept = {item["number"] for item in self.repository.list(org_id)}
            return Published(
                version=version, serving=[item for item in self.channels.serving(org_id) if item.version == version.number],
                removed=[item.number for item in versions if item.number not in kept])

    @staticmethod
    def _reading_tools(newest: VersionResponse) -> ToolChoice:
        writing = [f"{item.connector_name}: {item.label or item.name}" for item in newest.tools.operations if item.method != "GET"]
        if writing:
            raise ServiceError(409, f"Nothing was published. Version {newest.number} has tools that can change data "
                                    f"({', '.join(writing)}), so a person must publish in AskBase and choose them again.")
        return ToolChoice(
            knowledge=newest.tools.knowledge, web=newest.tools.web, web_call_limit=newest.tools.web_call_limit,
            operations=[OperationChoice(connector_id=item.connector_id, name=item.name) for item in newest.tools.operations])

    def _from_version(self, org_id: str, name: str, note: str | None, number: int,
                      overrides: SaveOverrides | None, tools: ToolChoice | None) -> dict:
        source = self.repository.get(org_id, number)
        settings = self._overridden(PipelineSettings(**source["settings"]), overrides)
        frozen = self.freezer.freeze(org_id, tools, source["tools"])
        new_number = self.repository.next_number(org_id)
        return self.repository.add(org_id, new_number, source["snapshot"], settings.model_dump(), frozen,
                                   source["point_count"], name, note)

    @staticmethod
    def _overridden(settings: PipelineSettings, overrides: SaveOverrides | None) -> PipelineSettings:
        """Instructions, chat model and top_k only. Anything that decides how the snapshot was built or searched is
        refused: the embedding model and chunking need a Publish."""
        if overrides is None:
            return settings
        given = overrides.model_dump(exclude_none=True)
        if any(given.get(key, getattr(settings, key)) != getattr(settings, key)
               for key in ("provider", "embedding_model", "chunk_size", "chunk_overlap")):
            raise ServiceError(409, "The provider, embedding model and chunking belong to the saved knowledge. "
                                    "Publish the Draft to change them.")
        changes = {key: given[key] for key in ("instructions", "chat_model", "top_k") if key in given}
        if "chat_model" in changes and not accepts_chat_model(settings.provider, changes["chat_model"]):
            raise ServiceError(422, "Choose a chat model supported by this version's provider.")
        return settings.model_copy(update=changes)

    def _from_draft(self, org_id: str, name: str, note: str | None, tools: ToolChoice | None) -> dict:
        frozen = self.freezer.freeze(org_id, tools)
        if self.jobs.draft_stale(org_id):
            raise ServiceError(409, DRAFT_STALE)
        lock = self.vectors.corpus_lock(org_id)
        if not lock.acquire(blocking=False):
            raise ServiceError(409, DRAFT_BUSY)
        try:
            number = self.repository.next_number(org_id)
            settings = self.settings.draft_pipeline(org_id)
            settings.require_supported_embedding()
            # Save may have consumed an interrupted Publish's number. Reconcile all
            # unreferenced copies under the publication lock, including failed deletes.
            recorded = self.repository.snapshots(org_id)
            if number in recorded:
                raise ServiceError(409, "Version numbering is inconsistent.")
            orphans = self.vectors.snapshots(org_id) - recorded
            if orphans:
                with self.vectors.version_lock(org_id):
                    for orphan in orphans:
                        self.vectors.delete_snapshot(org_id, orphan)
            with self.usage.scope(org_id, "publication", version=number), measure("qdrant", "vector_write"):
                points = self.vectors.publish_snapshot(org_id, number)
            try:
                return self.repository.add(org_id, number, number, settings.model_dump(), frozen, points, name, note)
            except Exception:
                self.vectors.delete_snapshot(org_id, number)
                raise
        finally:
            lock.release()

    def rename(self, org_id: str, number: int, changes: dict) -> VersionResponse:
        item = self.repository.describe(org_id, number, changes)
        return self.response(item, number in self.in_use(org_id))

    def change_tools(self, org_id: str, number: int, tools: ToolChoice, replaces: ToolChoice) -> VersionResponse:
        """Other tools for the same version. Its channels use them from their next answer: a turn reads them once, when
        it begins. The lock keeps two changes, or a change and a save from this version, from crossing."""
        with self.settings.publication_lock(org_id):
            current = self.repository.get(org_id, number)["tools"]
            if chosen(current) != chosen(replaces.model_dump()):
                raise ServiceError(409, "Someone else changed this version's tools. Reload the page and try again.")
            item = self.repository.replace_tools(org_id, number, self.freezer.change(org_id, tools, current))
            return self.response(item, number in self.in_use(org_id))

    def delete(self, org_id: str, number: int) -> None:
        with self.settings.publication_lock(org_id):
            self.repository.get(org_id, number)
            if len(self.repository.list(org_id)) < 2:
                raise ServiceError(409, "Keep at least one version.")
            if number in self.channels.served_numbers(org_id):
                raise ServiceError(409, "A channel serves this version. Change the channel's version first.")
            if number in self.repository.evaluating(org_id):
                raise ServiceError(409, "Wait for the evaluation using this version to finish.")
            self._remove(org_id, number)

    def _remove(self, org_id: str, number: int) -> None:
        """Removes the row, then the snapshot when no other version reads it. Waits for turns reading versions and
        keeps new ones from starting while the row and collection go."""
        with self.vectors.version_lock(org_id):
            orphan = self.repository.delete(org_id, number)
            if orphan is not None:
                self.vectors.delete_snapshot(org_id, orphan)

    def prune(self, org_id: str) -> None:
        """Keeps the newest versions and every version in use; the rest are removed, oldest first."""
        in_use = self.in_use(org_id)
        for item in self.repository.list(org_id)[self.retention:]:
            if item["number"] not in in_use:
                self._remove(org_id, item["number"])
