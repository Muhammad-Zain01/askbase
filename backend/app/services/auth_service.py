from app.core.config import Settings
from app.core.errors import ServiceError
from app.core.rate_limit import RateLimiter
from app.core.security import DECOY_HASH, digest_of, hash_password, new_secret, verify_password
from app.repositories.auth_repository import UserRepository
from app.services.organization_service import OrganizationService
from app.schemas.auth import AuthStatus, LoginInput, PasswordChange, RegisterInput, SignInResponse, UserResponse

SIGN_IN_FAILED = "The email or password is not correct."
NOT_SIGNED_IN = "Sign in to continue."
ACTIVITY_LIMIT = 20


class AuthService:
    """Accounts and sessions. A session is a random token in a cookie; only its digest is stored, so a copy of the
    database cannot be used to sign in."""

    def __init__(self, users: UserRepository, organizations: OrganizationService,
                 limiter: RateLimiter, config: Settings):
        self.users = users
        self.organizations = organizations
        self.limiter = limiter
        self.config = config

    @staticmethod
    def respond(user: dict) -> UserResponse:
        return UserResponse(id=user["id"], email=user["email"], name=user["name"])

    def status(self, user: dict | None) -> AuthStatus:
        return AuthStatus(setup_required=self.users.count() == 0, user=self.respond(user) if user else None)

    def authenticate(self, token: str | None) -> dict:
        user = self.users.user_of_session(digest_of(token)) if token else None
        if user is None:
            raise ServiceError(401, NOT_SIGNED_IN)
        return user

    def optional_user(self, token: str | None) -> dict | None:
        return self.users.user_of_session(digest_of(token)) if token else None

    def open_session(self, user: dict, address: str) -> str:
        token = new_secret()
        self.users.open_session(user["id"], digest_of(token), self.config.session_days)
        self.users.record_sign_in(user["email"], user["id"], "signed_in", address, self.config.sign_in_audit_days)
        return token

    def test_setup(self, body, token, address):
        if self.users.count():
            self.authenticate(token)
        self.limiter.hit("setup-test", address)
        self.organizations.settings.test(body)

    def register(self, body: RegisterInput, address: str) -> tuple[str, dict]:
        """Create the first owner and organization in the same transaction."""
        self.limiter.hit("register", address)
        # Reject closed setup before probing a key. The transaction still arbitrates first-owner races.
        if self.users.count():
            raise ServiceError(403, "Setup is complete. Sign in to continue.")
        user = self.organizations.bootstrap(body)
        return self.open_session(user, address), user

    def login(self, body: LoginInput, address: str) -> tuple[str, dict]:
        account = self.users.by_email(body.email)
        user_id = account["id"] if account else None
        for scope, caller in (("login:address", address), ("login:email", body.email)):
            try:
                self.limiter.hit(scope, caller)
            except ServiceError:
                self.users.record_sign_in(body.email, user_id, "too_many_attempts", address, self.config.sign_in_audit_days)
                raise
        # An unknown email is checked against a decoy hash, so it takes as long as a wrong password.
        valid = verify_password(body.password, account["password_hash"] if account else DECOY_HASH)
        if not account or not valid:
            outcome = "bad_password" if account else "unknown_email"
            self.users.record_sign_in(body.email, user_id, outcome, address, self.config.sign_in_audit_days)
            raise ServiceError(401, SIGN_IN_FAILED)
        user = self.users.get(account["id"])
        return self.open_session(user, address), user

    def logout(self, token: str | None) -> None:
        if token:
            self.users.close_session(digest_of(token))

    def confirm_password(self, user: dict, password: str) -> None:
        """Asks a signed-in person for their password again before something that outlives the session."""
        self.limiter.hit("confirm-password", user["id"])
        self.check_password(user, password)

    def check_password(self, user: dict, password: str) -> None:
        if not verify_password(password, self.users.password_hash(user["id"])):
            raise ServiceError(403, "The current password is not correct.")

    def change_password(self, user: dict, token: str, body: PasswordChange) -> None:
        self.check_password(user, body.current_password)
        self.users.set_password(user["id"], hash_password(body.password))
        # Everywhere else the account was signed in is signed out, in case the old password was known to someone.
        self.users.close_other_sessions(user["id"], digest_of(token))

    def activity(self, user: dict) -> list[SignInResponse]:
        return [SignInResponse(**item) for item in self.users.sign_ins(user["id"], ACTIVITY_LIMIT)]
