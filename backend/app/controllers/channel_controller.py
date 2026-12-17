from app.services.channel_service import ChannelService


class ChannelController:
    def __init__(self, service: ChannelService):
        self.service = service

    def list(self, org_id):
        return self.service.list(org_id)

    def update(self, org_id, kind, body):
        return self.service.update(org_id, kind, body)

    def set_release(self, org_id, kind, body):
        return self.service.set_release(org_id, kind, body)

    def frame_ancestors(self, org_id):
        return self.service.frame_ancestors(org_id)

    def create_key(self, org_id, body):
        return self.service.create_key(org_id, body.name)

    def delete_key(self, org_id, key_id):
        self.service.delete_key(org_id, key_id)

    def connect_slack(self, org_id, body):
        return self.service.connect_slack(org_id, body)

    def disconnect(self, org_id, kind):
        self.service.disconnect(org_id, kind)

    def test(self, org_id, kind):
        return self.service.test(org_id, kind)

    def webhook(self, channel_id, headers, body):
        return self.service.webhook(channel_id, headers, body)
