from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator

from app.schemas.settings import OrganizationSetup


class OrganizationInput(BaseModel):
    model_config = ConfigDict(extra="forbid")
    name: str = Field(min_length=1, max_length=120)

    @field_validator("name")
    @classmethod
    def clean_name(cls, value: str) -> str:
        value = value.strip()
        if not value:
            raise ValueError("Enter an organization name.")
        return value


class OrganizationCreate(OrganizationInput):
    settings: OrganizationSetup


class OrganizationResponse(BaseModel):
    id: str
    name: str
    # The signed-in user's role in it.
    role: Literal["owner", "admin", "member"]
    created_at: str
    updated_at: str
