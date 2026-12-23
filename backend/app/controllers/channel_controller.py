from app.services.channel_service import ChannelService


class ChannelController:
    def __init__(self, service: ChannelService):
        self.service = service

    def list(self, org_id):
        return self.service.list(org_id)

    def add(self, org_id, body):
        return self.service.add(org_id, body)

    def update(self, org_id, channel_id, body):
        return self.service.update(org_id, channel_id, body)

    def set_version(self, org_id, channel_id, body):
        return self.service.set_version(org_id, channel_id, body)

    def widget_launcher(self, channel_id):
        return self.service.widget_launcher(channel_id)

    def widget_frame(self, channel_id):
        return self.service.widget_frame(channel_id)

    def create_key(self, org_id, channel_id, body):
        return self.service.create_key(org_id, channel_id, body.name)

    def delete_key(self, org_id, channel_id, key_id):
        self.service.delete_key(org_id, channel_id, key_id)

    def connect_slack(self, org_id, body):
        return self.service.connect_slack(org_id, body)

    def connect_gmail(self, org_id, body):
        return self.service.connect_gmail(org_id, body)

    def connect_telegram(self, org_id, body):
        return self.service.connect_telegram(org_id, body)

    def remove(self, org_id, channel_id):
        self.service.remove(org_id, channel_id)

    def replace_credentials(self, org_id, channel_id, body):
        return self.service.replace_credentials(org_id, channel_id, body)

    def test(self, org_id, channel_id):
        return self.service.test(org_id, channel_id)

    def webhook(self, channel_id, headers, body):
        return self.service.webhook(channel_id, headers, body)
