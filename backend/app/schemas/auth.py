import re
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator

from app.core.security import PASSWORD_MAX, PASSWORD_MIN
from app.schemas.organization import OrganizationCreate

EMAIL = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
Role = Literal["owner", "admin", "member"]


def clean_email(value: str) -> str:
    value = value.strip().lower()
    if len(value) > 254 or not EMAIL.match(value):
        raise ValueError("Enter a valid email address.")
    return value


class EmailInput(BaseModel):
    email: str

    @field_validator("email")
    @classmethod
    def valid_email(cls, value: str) -> str:
        return clean_email(value)


class NewPassword(BaseModel):
    password: str = Field(min_length=PASSWORD_MIN, max_length=PASSWORD_MAX)


class RegisterInput(EmailInput, NewPassword):
    model_config = ConfigDict(extra="forbid")
    name: str = Field(min_length=1, max_length=80)
    organization: OrganizationCreate

    @field_validator("name")
    @classmethod
    def clean_name(cls, value: str) -> str:
        value = value.strip()
        if not value:
            raise ValueError("Enter your name.")
        return value


class LoginInput(EmailInput):
    model_config = ConfigDict(extra="forbid")
    password: str = Field(min_length=1, max_length=PASSWORD_MAX)


class PasswordChange(NewPassword):
    model_config = ConfigDict(extra="forbid")
    current_password: str = Field(min_length=1, max_length=PASSWORD_MAX)


class UserResponse(BaseModel):
    id: str
    email: str
    name: str


class AuthStatus(BaseModel):
    # True until the first account exists: the person who opens a new installation creates it.
    setup_required: bool
    user: UserResponse | None


class SignInResponse(BaseModel):
    success: bool
    outcome: Literal["signed_in", "bad_password", "unknown_email", "too_many_attempts"]
    address: str
    created_at: str


class MemberResponse(BaseModel):
    user_id: str
    email: str
    name: str
    role: Role
    joined_at: str
    is_founder: bool


class RoleInput(BaseModel):
    model_config = ConfigDict(extra="forbid")
    role: Role

class AddMemberInput(EmailInput):
    model_config = ConfigDict(extra="forbid")
    password: str | None = Field(default=None, min_length=PASSWORD_MIN, max_length=PASSWORD_MAX)
