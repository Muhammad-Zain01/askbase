from dataclasses import dataclass
from typing import Annotated

from fastapi import Depends, Request

from app.core.errors import ServiceError
from app.core.roles import at_least

ORG_PREFIX = "/api/v1/orgs/{org_id}"
SESSION_COOKIE = "askbase_session"


def state_dependency(name: str):
    """A dependency that hands a router the controller the application built under `app.state.<name>`."""

    def resolve(request: Request):
        return getattr(request.app.state, name)

    return Depends(resolve)


def session_token(request: Request) -> str | None:
    return request.cookies.get(SESSION_COOKIE)


def current_user(request: Request) -> dict:
    """The signed-in user, or a 401. Every route that is not a visitor door depends on this, directly or through
    the organization it addresses."""
    return request.app.state.auth_controller.authenticate(session_token(request))


CurrentUser = Annotated[dict, Depends(current_user)]


@dataclass(frozen=True)
class Access:
    """The signed-in user's place in the organization a request addresses."""

    org_id: str
    user: dict
    role: str


def access_with(minimum: str):
    def resolve(request: Request, org_id: str, user: CurrentUser) -> Access:
        """Checks that the user belongs to the organization named in the address with at least this role. An
        organization the user is not in is a 404, the same as one that does not exist. Every tenant route depends on
        this, so every controller receives the organization it must scope its data by."""
        role = request.app.state.member_controller.role_in(org_id, user["id"])
        if not at_least(role, minimum):
            raise ServiceError(403, f"This needs the {minimum} role in this organization.")
        return Access(org_id, user, role)

    return resolve


MemberAccess = Annotated[Access, Depends(access_with("member"))]
AdminAccess = Annotated[Access, Depends(access_with("admin"))]


def member_org(access: MemberAccess) -> str:
    return access.org_id


def admin_org(access: AdminAccess) -> str:
    return access.org_id


# What most routes take: the organization, for any member. Routes that change settings, publish or manage people take
# AdminOrgId instead.
OrgId = Annotated[str, Depends(member_org)]
AdminOrgId = Annotated[str, Depends(admin_org)]
