"""Only the pinned, customer-operated gateway. Never use project API keys here."""
import re
from typing import Literal

from pydantic import Field, ValidationError

from app.core.errors import ServiceError
from app.schemas.connectors import StrictInput
from app.tools.outbound import outbound
from app.tools.remote import protect_secrets


class GatewayConflict(ServiceError):
    """The gateway explicitly rolled back a conflicting operation."""


class Envelope(StrictInput):
    protocol: Literal[1]
    project: str
    binding: str
    org: str
    data: dict


class Inspection(StrictInput):
    count: int = Field(ge=0, le=10000)
    schema_name: Literal["askbase"] = Field(alias="schema")


async def request(org, url, binding, token, check, payload, model):
    if not token or not re.fullmatch(r"ab1_[0-9a-f]{64}", token):
        raise ServiceError(422, "Use the dedicated AskBase integration secret.")
    if not re.fullmatch(r"https://[a-z0-9]{20}\.supabase\.co", url):
        raise ServiceError(422, "Use a hosted Supabase project origin.")
    endpoint = url + "/functions/v1/askbase-v1"
    data = dict(payload, protocol=1, org=org, project=url)
    protect_secrets([data, binding], [token])
    operation = "supabase_check"
    if payload["op"] == "execute":
        operation = "supabase_write" if payload.get("request_id") else "supabase_read"
    async with outbound(endpoint, token, check, headers={"X-AskBase-Binding": binding},
                        gateway_operation=operation) as client:
        response = await client.post(endpoint, json=data)
        if response.status_code in (401, 403):
            raise ServiceError(403, "Check the integration secret, binding and database grants.")
        if response.status_code == 409:
            if response.json() == {"code": "conflict"}:
                raise GatewayConflict(409, "The record changed or this slot is no longer available.")
            raise ServiceError(409, "The target or record changed. Refresh and review before continuing.")
        if response.status_code == 429:
            raise ServiceError(429, "The gateway is busy. Try again later.")
        if response.status_code != 200:
            raise ServiceError(502, "The Supabase gateway could not verify this request.")
        try:
            envelope = Envelope.model_validate_json(response.content)
            if (envelope.org, envelope.project, envelope.binding) != (org, url, binding):
                raise ServiceError(409, "The gateway returned a different binding.")
            protect_secrets(envelope.data, [token])
            if hasattr(model, "validate_python"):
                return model.validate_python(envelope.data)
            return model.model_validate(envelope.data)
        except ValidationError:
            raise ServiceError(502, "The Supabase gateway returned an invalid result.") from None
