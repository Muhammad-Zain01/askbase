from typing import Annotated

from fastapi import APIRouter, Request, Response

from app.controllers.auth_controller import AuthController
from app.dependencies import SESSION_COOKIE, CurrentUser, session_token, state_dependency
from app.schemas.auth import AuthStatus, LoginInput, PasswordChange, RegisterInput, SignInResponse, UserResponse
from app.schemas.settings import SetupOptions, setup_options

router = APIRouter(prefix="/api/v1/auth", tags=["Authentication"])
Controller = Annotated[AuthController, state_dependency("auth_controller")]


def address_of(request: Request) -> str:
    return request.client.host if request.client else "unknown"


def start_session(request: Request, response: Response, token: str) -> None:
    config = request.app.state.config
    response.set_cookie(SESSION_COOKIE, token, max_age=config.session_days * 86400, httponly=True, samesite="lax",
                        secure=config.public_url.startswith("https://"))


@router.get("/status", response_model=AuthStatus)
def status(request: Request, controller: Controller):
    return controller.status(session_token(request))


@router.get("/setup-options", response_model=SetupOptions)
def get_setup_options(request: Request):
    config = request.app.state.config
    return setup_options(config.chunk_size, config.chunk_overlap)


@router.post("/register", response_model=UserResponse, status_code=201)
def register(body: RegisterInput, request: Request, response: Response, controller: Controller):
    token, user = controller.register(body, address_of(request))
    start_session(request, response, token)
    return controller.me(user)


@router.post("/login", response_model=UserResponse)
def login(body: LoginInput, request: Request, response: Response, controller: Controller):
    token, user = controller.login(body, address_of(request))
    start_session(request, response, token)
    return controller.me(user)


@router.post("/logout", status_code=204)
def logout(request: Request, response: Response, controller: Controller):
    controller.logout(session_token(request))
    response.delete_cookie(SESSION_COOKIE)


@router.get("/me", response_model=UserResponse)
def me(user: CurrentUser, controller: Controller):
    return controller.me(user)


@router.patch("/password", status_code=204)
def change_password(body: PasswordChange, request: Request, user: CurrentUser, controller: Controller):
    controller.change_password(user, session_token(request), body)


@router.get("/activity", response_model=list[SignInResponse])
def activity(user: CurrentUser, controller: Controller):
    return controller.activity(user)
