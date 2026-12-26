from app.services.auth_service import AuthService


class AuthController:
    def __init__(self, service: AuthService):
        self.service = service

    def status(self, token):
        return self.service.status(self.service.optional_user(token))

    def authenticate(self, token):
        return self.service.authenticate(token)

    def test_setup(self, body, token, address):
        self.service.test_setup(body, token, address)

    def register(self, body, address):
        return self.service.register(body, address)

    def login(self, body, address):
        return self.service.login(body, address)

    def logout(self, token):
        self.service.logout(token)

    def me(self, user):
        return self.service.respond(user)

    def confirm_password(self, user, password):
        self.service.confirm_password(user, password)

    def change_password(self, user, token, body):
        self.service.change_password(user, token, body)

    def activity(self, user):
        return self.service.activity(user)
