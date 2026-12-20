"""Independent operator review. Neither discovery nor a workspace admin can create authority."""
import hashlib
import json
import re
from time import time
from typing import Literal
from urllib.parse import urlsplit

from pydantic import BaseModel, ConfigDict, Field, TypeAdapter, ValidationError

from app.core.errors import ServiceError


def digest(value):
    return hashlib.sha256(json.dumps(value, sort_keys=True, allow_nan=False).encode()).hexdigest()


def endpoint(url):
    host = (urlsplit(url).hostname or "").lower().rstrip(".")
    if any(host == d or host.endswith("." + d) for d in ("supabase.com", "supabase.co", "supabase.net")):
        raise ValueError("Supabase projects cannot be connected this way yet.")
    return url


def approved_headers(headers):
    for name in headers:
        if name.lower() not in {"authorization", "x-api-key", "api-key", "x-auth-token", "x-access-token"}:
            raise ValueError("Use an approved static authorization header.")
    return headers


class Grant(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)
    effect: Literal["read", "write"]
    fingerprint: str = Field(pattern=r"^[a-f0-9]{64}$")
    fields: dict[str, Literal["string", "boolean", "number", "integer"]] = Field(min_length=1, max_length=20)
    visibility: Literal["shared", "private"]
    record_key: str | None = None
    records: dict[str, list[str | int]] = Field(default_factory=dict)
    locked: dict = Field(default_factory=dict)
    text_limit: int = Field(0, ge=0, le=2000)


class Review(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)
    org: str
    kind: Literal["api", "mcp"]
    url: str
    credential: str
    expires: int
    inventory: str
    restricted_principal: Literal[True]
    operations: dict[str, Grant]


class Reviews:
    """A deployment-owned, expiring export of audited upstream permissions, reloaded at dispatch."""
    def __init__(self, directory):
        self.file = directory / "remote-access.json"

    def find(self, org, kind, url, credential, inventory):
        try:
            with self.file.open("rb") as stream:
                data = stream.read(1024 * 1024 + 1)
            if len(data) > 1024 * 1024:
                return None
            rows = TypeAdapter(list[Review]).validate_json(data)
        except (OSError, ValidationError):
            return None
        matches = [r for r in rows if (r.org, r.kind, r.url, r.credential, r.inventory) ==
                   (org, kind, url, credential, inventory) and r.expires > time()]
        return matches[0] if len(matches) == 1 else None


def catalog_id(inventory):
    return digest({k: v.get("digest") or digest(v) for k, v in inventory.items()})


def secret_id(token, headers):
    return digest({**{k.lower(): v for k, v in headers.items()}, **({"authorization": "Bearer " + token} if token else {})})


def blocked(name, source):
    # Negative filters are defense in depth. Passing them never establishes an effect.
    request = source.get("request", {})
    text = name + " " + urlsplit(request.get("url", "")).path + " " + source.get("description", "")
    words = re.sub(r"([a-z])([A-Z])", r"\1 \2", text).lower()
    if (source.get("destructive") or request.get("method") == "DELETE"
            or re.search(r"(?<![a-z])(delete|drop|truncate|purge|destroy|erase|revoke|refund|transfer)(?![a-z])", words)):
        return "destructive", "Destructive and financial operations are unavailable."
    if source.get("unsupported") or re.search(
            r"(?<![a-z])(sql|execute|eval|command|shell|script|proxy|graphql|rpc|admin|migration|deploy|raw|arbitrary)(?![a-z])",
            words):
        return "unsupported", "Unsupported schema or unrestricted operation."
    return None


def grant_for(review, name, source):
    grant = review.operations.get(name) if review else None
    if not grant or grant.fingerprint != (source.get("digest") or digest(source)) or blocked(name, source):
        return None
    method = source.get("request", {}).get("method")
    if method and (method == "GET") != (grant.effect == "read"):
        return None
    if grant.visibility == "private" and (not grant.record_key or not grant.records):
        return None
    return grant


def require(grant):
    if not grant:
        raise ServiceError(403, "The upstream scope or operation has not been independently verified.")
    return grant
