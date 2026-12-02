from app.services.settings_service import SettingsService


class SettingsController:
    def __init__(self, service: SettingsService):
        self.service = service

    def get(self):
        return self.service.get()

    def update(self, body):
        return self.service.update(body)
