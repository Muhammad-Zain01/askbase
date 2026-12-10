from app.services.member_service import MemberService


class MemberController:
    def __init__(self, service: MemberService):
        self.service = service

    def role_in(self, org_id, user_id):
        return self.service.role_in(org_id, user_id)

    def members_of(self, org_id):
        return self.service.members_of(org_id)

    def change_role(self, access, user_id, body):
        self.service.change_role(access.org_id, access.user["id"], user_id, body.role)

    def remove(self, access, user_id):
        self.service.remove(access.org_id, access.user["id"], user_id)

    def add(self, access, body):
        return self.service.add(access.org_id, access.user["id"], body)
