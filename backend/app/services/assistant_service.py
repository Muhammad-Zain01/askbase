from app.core.config import Settings
from app.core.errors import ServiceError
from app.core.security import digest_of, new_secret
from app.repositories.assistant_repository import ApiKeyRepository, AssistantRepository
from app.repositories.vector_repository import VectorRepository
from app.repositories.visitor_repository import VisitorRepository
from app.schemas.assistant import ApiKeyCreated, ApiKeyResponse, AssistantResponse, AssistantUpdate
from app.services.settings_service import SettingsService

KEY_PREFIX = "ab_"
SHOWN_CHARS = 10


class AssistantService:
    """The organization's assistant: its settings, whether it is published, where it may be embedded, and its keys."""

    def __init__(self, assistants: AssistantRepository, keys: ApiKeyRepository, vectors: VectorRepository,
                 settings: SettingsService, defaults: Settings, history: VisitorRepository):
        self.assistants = assistants
        self.keys = keys
        self.vectors = vectors
        self.settings = settings
        self.defaults = defaults
        self.history = history

    def new_assistant(self) -> dict:
        """What an organization's assistant starts with: off, with no instructions and no allowed websites."""
        return {"instructions": "", "top_k": self.defaults.top_k, "published": False, "show_sources": True, "allowed_origins": [],
                "history_retention_days": self.defaults.history_retention_days}

    def get(self, org_id: str) -> AssistantResponse:
        item = self.assistants.get(org_id)
        return AssistantResponse(**item, live_release=self.vectors.live_number(org_id),
                                 effective_chat_model=self.settings.draft_pipeline(org_id).chat_model)

    def update(self, org_id: str, body: AssistantUpdate) -> AssistantResponse:
        changes = body.model_dump(exclude_unset=True)
        if changes.get("published") and self.vectors.live_number(org_id) is None:
            raise ServiceError(409, "Publish a release before turning the assistant on.")
        self.assistants.update(org_id, changes)
        if "history_retention_days" in changes:
            self.history.purge(org_id, changes["history_retention_days"])
        return self.get(org_id)

    def frame_ancestors(self, org_id: str) -> str:
        """The `frame-ancestors` value for the hosted page: this site, and the origins allowed to embed the widget."""
        try:
            origins = self.assistants.get(org_id)["allowed_origins"]
        except ServiceError:
            origins = []
        return " ".join(["'self'", *origins])

    def list_keys(self, org_id: str) -> list[ApiKeyResponse]:
        return [ApiKeyResponse(**item) for item in self.keys.list(org_id)]

    def create_key(self, org_id: str, name: str) -> ApiKeyCreated:
        key = new_secret(KEY_PREFIX)
        item = self.keys.create(org_id, name, key[:SHOWN_CHARS], digest_of(key))
        return ApiKeyCreated(**item, key=key)

    def delete_key(self, org_id: str, key_id: str) -> None:
        self.keys.delete(org_id, key_id)

    def organization_of_key(self, key: str) -> str | None:
        return self.keys.organization_of(digest_of(key))
