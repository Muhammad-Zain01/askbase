from app.services.history_service import HistoryService


class HistoryController:
    def __init__(self, service: HistoryService):
        self.service = service

    def list(self, org_id, **filters):
        return self.service.list(org_id, **filters)

    def get(self, org_id, exchange_id, *, admin):
        return self.service.get(org_id, exchange_id, admin=admin)

    def step_response(self, org_id, exchange_id, index, *, admin):
        return self.service.step_response(org_id, exchange_id, index, admin=admin)

    def source_passage(self, org_id, exchange_id, source_index):
        return self.service.source_passage(org_id, exchange_id, source_index)

    def conversations(self, org_id, *, channel_id, feedback, limit, offset):
        return self.service.conversations(org_id, channel_id=channel_id, feedback=feedback, limit=limit, offset=offset)

    def conversation(self, org_id, conversation_id, *, admin):
        return self.service.conversation(org_id, conversation_id, admin=admin)

    def promote(self, org_id, exchange_id, body, *, admin):
        return self.service.promote(org_id, exchange_id, body, admin=admin)
