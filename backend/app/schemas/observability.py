from typing import Annotated
from urllib.parse import urlsplit

from pydantic import AfterValidator, BaseModel, ConfigDict, Field, SecretStr, StrictBool, field_validator


def exact_origin(value: str) -> str:
    """The scheme, host and port of an address, in one spelling. Anything more is refused."""
    text = value.strip()
    try:
        parts = urlsplit(text)
        port = parts.port
        host = (parts.hostname or "").rstrip(".").encode("idna").decode("ascii")
    except ValueError:  # Also an invalid port or an invalid international name.
        host = ""
    if (not host or parts.scheme not in ("http", "https") or parts.path.strip("/") or "?" in text or "#" in text
            or "@" in parts.netloc or any(not "!" <= c <= "~" or c in "\\%*," for c in host)):
        raise ValueError("Enter the base URL only, such as https://langfuse.example.com.")
    host = f"[{host}]" if ":" in host else host
    default = {"http": 80, "https": 443}[parts.scheme]
    return f"{parts.scheme}://{host}" + (f":{port}" if port not in (None, default) else "")


def printable_key(value: SecretStr) -> SecretStr:
    if any(not "!" <= c <= "~" for c in value.get_secret_value()):
        raise ValueError("Enter a valid secret key.")
    return value


class LangfuseKeys(BaseModel):
    """An address and its keys. The secret may be left out while the address and public key are the saved ones."""

    model_config = ConfigDict(extra="forbid")
    base_url: Annotated[str, Field(min_length=1, max_length=300), AfterValidator(exact_origin)]
    public_key: str = Field(min_length=1, max_length=200)
    secret_key: Annotated[SecretStr, Field(min_length=1, max_length=500), AfterValidator(printable_key)] | None = None

    @field_validator("public_key")
    @classmethod
    def readable(cls, value):
        # Basic authentication joins the two keys with a colon.
        if any(not "!" <= c <= "~" or c == ":" for c in value):
            raise ValueError("Enter a valid public key or project ID.")
        return value


class LangfuseInput(LangfuseKeys):
    enabled: StrictBool = True
    include_content: StrictBool = False


class LangfuseProject(BaseModel):
    project_name: str


class LangfuseView(BaseModel):
    """What an administrator sees. The secret is write-only."""

    base_url: str
    public_key: str
    has_secret: bool = True
    enabled: bool
    include_content: bool
    project_name: str
    last_sent_at: str | None
    last_error: str | None
    last_error_at: str | None
    updated_at: str
