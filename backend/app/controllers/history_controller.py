from app.services.history_service import HistoryService


class HistoryController:
    def __init__(self, service: HistoryService):
        self.service = service

    def list(self, org_id, **filters):
        return self.service.list(org_id, **filters)

    def get(self, org_id, exchange_id):
        return self.service.get(org_id, exchange_id)

    def conversation(self, org_id, exchange_id):
        return self.service.conversation(org_id, exchange_id)

    def promote(self, org_id, exchange_id, body):
        return self.service.promote(org_id, exchange_id, body)
