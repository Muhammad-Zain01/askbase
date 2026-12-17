from fastapi import APIRouter, Request, Response

from app.core.config import Settings
from app.dependencies import SESSION_COOKIE, CurrentUser, session_token
from app.http_providers import AuthControllerDep, ConfigDep
from app.schemas.auth import AuthStatus, LoginInput, PasswordChange, RegisterInput, SignInResponse, UserResponse
from app.schemas.settings import ProviderTest, SetupOptions, setup_options

router = APIRouter(prefix="/api/v1/auth", tags=["Authentication"])


def address_of(request: Request) -> str:
    return request.client.host if request.client else "unknown"


def start_session(config: Settings, response: Response, token: str) -> None:
    response.set_cookie(SESSION_COOKIE, token, max_age=config.session_days * 86400, httponly=True, samesite="lax",
                        secure=config.public_url.startswith("https://"))


@router.get("/status", response_model=AuthStatus)
def status(request: Request, controller: AuthControllerDep):
    return controller.status(session_token(request))


@router.get("/setup-options", response_model=SetupOptions)
def get_setup_options(config: ConfigDep):
    return setup_options(config.chunk_size, config.chunk_overlap)


@router.post("/setup-test", status_code=204)
def test_setup(body: ProviderTest, request: Request, controller: AuthControllerDep):
    controller.test_setup(body, session_token(request), address_of(request))


@router.post("/register", response_model=UserResponse, status_code=201)
def register(body: RegisterInput, request: Request, response: Response, controller: AuthControllerDep, config: ConfigDep):
    token, user = controller.register(body, address_of(request))
    start_session(config, response, token)
    return controller.me(user)


@router.post("/login", response_model=UserResponse)
def login(body: LoginInput, request: Request, response: Response, controller: AuthControllerDep, config: ConfigDep):
    token, user = controller.login(body, address_of(request))
    start_session(config, response, token)
    return controller.me(user)


@router.post("/logout", status_code=204)
def logout(request: Request, response: Response, controller: AuthControllerDep):
    controller.logout(session_token(request))
    response.delete_cookie(SESSION_COOKIE)


@router.get("/me", response_model=UserResponse)
def me(user: CurrentUser, controller: AuthControllerDep):
    return controller.me(user)


@router.patch("/password", status_code=204)
def change_password(body: PasswordChange, request: Request, user: CurrentUser, controller: AuthControllerDep):
    controller.change_password(user, session_token(request), body)


@router.get("/activity", response_model=list[SignInResponse])
def activity(user: CurrentUser, controller: AuthControllerDep):
    return controller.activity(user)
