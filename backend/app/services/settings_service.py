from app.core.config import Settings
from app.repositories.settings_repository import SettingsRepository
from app.schemas.settings import SettingsResponse, SettingsUpdate


class SettingsService:
    def __init__(self, repository: SettingsRepository, defaults: Settings):
        self.repository = repository
        self.defaults = defaults

    def response(self, values):
        default = self.defaults.chat_model.strip() or type(self.defaults).chat_model
        return SettingsResponse(**values, default_chat_model=default,
                                effective_chat_model=values["chat_model"] or default)

    def get(self) -> SettingsResponse:
        return self.response(self.repository.get())

    def update(self, body: SettingsUpdate) -> SettingsResponse:
        return self.response(self.repository.update(body.model_dump(exclude_unset=True)))
