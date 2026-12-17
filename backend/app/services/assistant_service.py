from app.core.config import Settings
from app.repositories.assistant_repository import AssistantRepository
from app.repositories.visitor_repository import VisitorRepository
from app.schemas.assistant import AssistantResponse, AssistantUpdate
from app.services.settings_service import SettingsService


class AssistantService:
    """The organization's assistant: how it answers and how long visitor history is kept. Where it is offered is
    a channel's business."""

    def __init__(self, assistants: AssistantRepository, settings: SettingsService,
                 defaults: Settings, history: VisitorRepository):
        self.assistants = assistants
        self.settings = settings
        self.defaults = defaults
        self.history = history

    def new_assistant(self) -> dict:
        """What an organization's assistant starts with: no instructions and the default limits."""
        return {"instructions": "", "top_k": self.defaults.top_k, "show_sources": True,
                "history_retention_days": self.defaults.history_retention_days}

    def get(self, org_id: str) -> AssistantResponse:
        item = self.assistants.get(org_id)
        return AssistantResponse(**item, effective_chat_model=self.settings.draft_pipeline(org_id).chat_model)

    def update(self, org_id: str, body: AssistantUpdate) -> AssistantResponse:
        changes = body.model_dump(exclude_unset=True)
        self.assistants.update(org_id, changes)
        if "history_retention_days" in changes:
            self.history.purge(org_id, changes["history_retention_days"])
        return self.get(org_id)
