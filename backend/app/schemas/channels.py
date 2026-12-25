import re
from typing import Annotated, Literal
from urllib.parse import urlsplit

from pydantic import BaseModel, ConfigDict, Field, HttpUrl, NonNegativeInt, field_validator

from app.channels.phone import clean_phone

MAX_ORIGINS = 20
MAX_NAME = 80
# Appended to the version's instructions, so it is held to the same limit as the assistant's own.
MAX_INSTRUCTIONS = 2000

MAX_ALLOWED_USERS = 50
MAX_ANSWER_ADDRESSES = 20
# A Slack member id: "U" or "W" and capital letters or digits.
SLACK_USER = re.compile(r"[UW][A-Z0-9]{8,14}")
# A Telegram user id, or a username, which is matched in lowercase.
TELEGRAM_USER = re.compile(r"[1-9][0-9]{0,15}|@[a-z][a-z0-9_]{3,31}")
# The token goes into the address of every request, so nothing else may.
TELEGRAM_TOKEN = re.compile(r"[0-9]{5,20}:[A-Za-z0-9_-]{30,64}")

ChannelKind = Literal["web", "widget", "api", "vapi", "slack", "gmail", "telegram", "whatsapp"]
# Created with the organization and added again without credentials, then those a person connects with credentials.
# This is the order the page lists them.
CREATED: tuple[ChannelKind, ...] = ("web", "api")
# What the organization's first Web chat and API channel are called.
DEFAULT_NAMES = {"web": "Web chat", "api": "API"}
AddableKind = Literal["web", "widget", "api", "vapi"]
CONNECTED: tuple[ChannelKind, ...] = ("slack", "gmail", "telegram", "whatsapp")
# Of those, the ones whose provider calls AskBase.
WEBHOOKED: tuple[ChannelKind, ...] = ("slack", "whatsapp")
# Chats, where an answer that comes hours late is worse than none.
CHATS: tuple[ChannelKind, ...] = ("telegram", "whatsapp")
# The part of `config` that says which outside account is connected. The first key is unique in the organization, and
# only connecting sets them.
IDENTITY: dict[str, tuple[str, ...]] = {"gmail": ("address",), "telegram": ("bot_id", "username"),
                                        "whatsapp": ("number", "provider", "name", "phone_number_id", "account_id", "verify_token")}
KINDS: tuple[ChannelKind, ...] = ("web", "widget", "api", "vapi", *CONNECTED)
# The kinds a program asks with an API key.
KEYED: tuple[ChannelKind, ...] = ("api", "vapi")
ChannelStatus = Literal["off", "attention", "connected"]
# What is known of a provider's side of a linked channel: nothing arrived yet, it confirmed the address, something arrived
# that the saved secret does not fit, messages arrive, or this installation's address changed since.
WebhookState = Literal["waiting", "verified", "refused", "receiving", "moved"]


def clean_name(value: str) -> str:
    value = " ".join(value.split())
    if not value:
        raise ValueError("Enter a name for the channel.")
    return value


def normalize_origin(value: str) -> str:
    """`https://example.com` or `http://localhost:3000`: a scheme, a host and an optional port, nothing else."""
    try:
        parts = urlsplit(value.strip())
        _ = parts.port  # Validate the port before returning the origin.
    except ValueError:
        raise ValueError("Enter a website origin such as https://example.com.") from None
    if (re.search(r"[\s*;,'\\\x00-\x1f\x7f]", value.strip()) or not parts.netloc.isascii()
            or parts.scheme not in ("http", "https") or not parts.hostname
            or parts.path not in ("", "/") or parts.query or parts.fragment or parts.username or parts.password):
        raise ValueError("Enter a website origin such as https://example.com.")
    return f"{parts.scheme}://{parts.netloc.lower()}"


def https_link(value: str) -> str:
    """No fetch. Only an explicit HTTPS destination with no user information."""
    try:
        parts = urlsplit(value)
        if (re.search(r"[\s\\\x00-\x1f\x7f]", value) or parts.scheme != "https"
                or not parts.hostname or "@" in parts.netloc or not HttpUrl(value).host):
            raise ValueError
    except ValueError:
        raise ValueError("Enter a full HTTPS link without credentials or spaces.") from None
    return value


class HeaderLink(BaseModel):
    model_config = ConfigDict(extra="forbid")
    label: str = Field(min_length=1, max_length=32)
    url: str = Field(max_length=1024)

    @field_validator("label")
    @classmethod
    def clean_label(cls, value: str) -> str:
        if not value.strip():
            raise ValueError("Enter a link label.")
        return " ".join(value.split())

    @field_validator("url")
    @classmethod
    def public_url(cls, value: str) -> str:
        return https_link(value)


class ChatAppearance(BaseModel):
    model_config = ConfigDict(extra="forbid")
    # A preset, or a custom color as #rrggbb. Nothing else reaches a style.
    color: Literal["indigo", "blue", "teal", "plum", "ink"] | Annotated[str, Field(pattern=r"^#[0-9a-f]{6}$")]
    icon: Literal["chat", "support", "help"]
    header: Literal["plain", "solid", "hidden"]
    links: list[HeaderLink] = Field(max_length=2)


class WidgetAppearance(ChatAppearance):
    side: Literal["left", "right"]
    shape: Literal["rounded", "circle"]
    # Pixels. The defaults are the look of a widget saved before these could be changed.
    spacing: int = Field(default=16, ge=0, le=64, strict=True)
    button_radius: int = Field(default=6, ge=0, le=20, strict=True)
    panel_radius: int = Field(default=6, ge=0, le=32, strict=True)


class WebConfig(BaseModel):
    appearance: ChatAppearance | None = None
    welcome: str | None = Field(default=None, max_length=160)
    model_config = ConfigDict(extra="forbid")
    title: str = Field(default="", max_length=80)

    @field_validator("title")
    @classmethod
    def clean_title(cls, value: str) -> str:
        return " ".join(value.split())


class WidgetConfig(BaseModel):
    """Only widget frames allow embedding. Empty origins permit the installation itself."""

    model_config = ConfigDict(extra="forbid")
    appearance: WidgetAppearance | None = None
    header_title: str | None = Field(default=None, max_length=80)
    welcome: str = Field(default="", max_length=160)
    autofocus: bool = Field(default=True, strict=True)
    allowed_origins: list[str] = Field(default_factory=list, max_length=MAX_ORIGINS)

    @field_validator("welcome")
    @classmethod
    def trim_welcome(cls, value: str) -> str:
        return value.strip()

    @field_validator("allowed_origins")
    @classmethod
    def clean_origins(cls, value: list[str]) -> list[str]:
        return list(dict.fromkeys(normalize_origin(origin) for origin in value))


class ApiConfig(BaseModel):
    model_config = ConfigDict(extra="forbid")


# The longest Vapi end call phrase, so the paused message can also hang up.
MAX_SPOKEN = 140


class VapiConfig(BaseModel):
    """What callers hear besides the answers. Each setting is saved on its own and keeps the others."""

    model_config = ConfigDict(extra="forbid")
    # Vapi speaks the greeting itself. The model is told, so it understands a caller who answers it.
    greeting: str = Field(default="", max_length=300)
    paused_message: str = Field(default="Our assistant is unavailable right now. Please try again later.",
                                min_length=1, max_length=MAX_SPOKEN)
    # Said once when an answer takes a moment. Empty says nothing.
    waiting_message: str = Field(default="One moment, let me check.", max_length=MAX_SPOKEN)
    trouble_message: str = Field(default="Sorry, I'm having trouble right now. Please say that again in a moment.",
                                 min_length=1, max_length=MAX_SPOKEN)
    # Answers in 24 hours, so a leaked key or a robot caller cannot spend without end. None sets no limit.
    daily_limit: int | None = Field(default=1000, ge=1, le=100_000, strict=True)

    @field_validator("greeting", "paused_message", "waiting_message", "trouble_message", mode="before")
    @classmethod
    def clean_spoken(cls, value):
        if not isinstance(value, str):
            return value
        value = " ".join(value.split())
        if re.search(r"[<>]", value) or not value.isprintable():
            raise ValueError("Write plain words without angle brackets.")
        return value

    def notices(self) -> tuple[str, ...]:
        """What the caller may have heard that was not an answer, alone or after the waiting message."""
        waited = [f"{self.waiting_message} {text}" for text in (self.paused_message, self.trouble_message)]
        return (self.waiting_message, self.paused_message, self.trouble_message, *waited)


def clean_users(value: list[str]) -> list[str]:
    users = list(dict.fromkeys(user.strip() for user in value))
    if not all(SLACK_USER.fullmatch(user) for user in users):
        raise ValueError("Enter Slack member ids such as U012ABCDEF.")
    return users


class SlackConfig(BaseModel):
    """The Slack members the assistant answers. Everyone else is ignored."""

    model_config = ConfigDict(extra="forbid")
    allowed_users: list[str] = Field(default_factory=list, max_length=MAX_ALLOWED_USERS)

    @field_validator("allowed_users")
    @classmethod
    def clean_allowed(cls, value: list[str]) -> list[str]:
        return clean_users(value)


class SlackCredentials(BaseModel):
    """Both secrets are write-only: stored encrypted and never returned."""

    model_config = ConfigDict(extra="forbid")
    bot_token: str = Field(min_length=1, max_length=300)
    signing_secret: str = Field(min_length=1, max_length=200)

    @field_validator("bot_token", "signing_secret")
    @classmethod
    def clean_secret(cls, value: str) -> str:
        value = value.strip()
        if not value or any(character.isspace() for character in value):
            raise ValueError("Paste the value from your Slack app without spaces.")
        return value

    @field_validator("bot_token")
    @classmethod
    def bot_token_shape(cls, value: str) -> str:
        if not value.startswith("xoxb-"):
            raise ValueError("Use the Bot User OAuth Token, which starts with xoxb-.")
        return value


class SlackConnect(SlackConfig, SlackCredentials):
    name: str = Field(min_length=1, max_length=MAX_NAME)

    @field_validator("name")
    @classmethod
    def trim_name(cls, value: str) -> str:
        return clean_name(value)


# An email address, or a whole domain written @example.com.
SENDER = re.compile(r"[^\s@<>,;\"()\[\]\\]+@[a-z0-9-]+(\.[a-z0-9-]+)+|@[a-z0-9-]+(\.[a-z0-9-]+)+")
MAIL_ADDRESS = re.compile(r"[^\s@<>,;\"()\[\]\\]+@[a-z0-9-]+(\.[a-z0-9-]+)+")


def clean_senders(value: list[str]) -> list[str]:
    senders = list(dict.fromkeys(sender.strip().lower() for sender in value))
    if not all(SENDER.fullmatch(sender) for sender in senders):
        raise ValueError("Enter email addresses such as person@example.com, or a whole domain such as @example.com.")
    return senders


class GmailConfig(BaseModel):
    """The connected address, which only connecting again can change, the senders the assistant answers, and which of
    the account's addresses it answers for. An empty list sets no limit."""

    model_config = ConfigDict(extra="forbid")
    address: str = ""
    allowed_users: list[str] = Field(default_factory=list, max_length=MAX_ALLOWED_USERS)
    # Mail written to one of these is answered, from that same address. Other mail is ignored.
    answer_addresses: list[str] = Field(default_factory=list, max_length=MAX_ANSWER_ADDRESSES)
    # The name shown beside the address on every reply. Empty shows the address alone.
    sender_name: str = Field(default="", max_length=MAX_NAME)

    @field_validator("sender_name")
    @classmethod
    def clean_sender_name(cls, value: str) -> str:
        value = " ".join(value.split())
        if not value.isprintable():
            raise ValueError("Enter a sender name without special control characters.")
        return value

    @field_validator("answer_addresses")
    @classmethod
    def clean_addresses(cls, value: list[str]) -> list[str]:
        addresses = list(dict.fromkeys(address.strip().lower() for address in value))
        if not all(MAIL_ADDRESS.fullmatch(address) for address in addresses):
            raise ValueError("Enter full email addresses such as hi@example.com.")
        return addresses

    @field_validator("allowed_users")
    @classmethod
    def clean_allowed(cls, value: list[str]) -> list[str]:
        return clean_senders(value)


class GmailCredentials(BaseModel):
    model_config = ConfigDict(extra="forbid")
    app_password: str = Field(min_length=1, max_length=100)

    @field_validator("app_password")
    @classmethod
    def clean_password(cls, value: str) -> str:
        # Google shows an app password in groups of four letters separated by spaces.
        value = "".join(value.split())
        if not value.isascii() or not 8 <= len(value) <= 64:
            raise ValueError("Paste the 16-letter app password from your Google account.")
        return value


class GmailConnect(GmailCredentials):
    """The app password is write-only: stored encrypted and never returned."""

    model_config = ConfigDict(extra="forbid")
    name: str = Field(min_length=1, max_length=MAX_NAME)
    address: str = Field(min_length=1, max_length=254)
    allowed_users: list[str] = Field(default_factory=list, max_length=MAX_ALLOWED_USERS)

    @field_validator("name")
    @classmethod
    def trim_name(cls, value: str) -> str:
        return clean_name(value)

    @field_validator("address")
    @classmethod
    def clean_address(cls, value: str) -> str:
        value = value.strip().lower()
        if not MAIL_ADDRESS.fullmatch(value):
            raise ValueError("Enter the Gmail address, such as assistant@gmail.com.")
        return value

    @field_validator("allowed_users")
    @classmethod
    def clean_allowed(cls, value: list[str]) -> list[str]:
        return clean_senders(value)


def clean_telegram_users(value: list[str]) -> list[str]:
    users = list(dict.fromkeys(user.strip().lower() for user in value if user.strip()))
    if any(not TELEGRAM_USER.fullmatch(user) for user in users):
        raise ValueError("Enter Telegram usernames such as @ann_lee, or numeric user ids.")
    return users


class TelegramConfig(BaseModel):
    model_config = ConfigDict(extra="forbid")
    bot_id: str
    username: str
    allowed_users: list[str] = Field(default_factory=list, max_length=MAX_ALLOWED_USERS)

    @field_validator("allowed_users")
    @classmethod
    def clean_allowed(cls, value: list[str]) -> list[str]:
        return clean_telegram_users(value)


class TelegramCredentials(BaseModel):
    """The token is write-only: stored encrypted and never returned."""

    model_config = ConfigDict(extra="forbid")
    bot_token: str = Field(min_length=1, max_length=200)

    @field_validator("bot_token")
    @classmethod
    def clean_token(cls, value: str) -> str:
        value = value.strip()
        if not TELEGRAM_TOKEN.fullmatch(value):
            raise ValueError("Paste the whole bot token from @BotFather.")
        return value


class TelegramConnect(TelegramCredentials):
    name: str = Field(min_length=1, max_length=MAX_NAME)
    allowed_users: list[str] = Field(default_factory=list, max_length=MAX_ALLOWED_USERS)

    @field_validator("name")
    @classmethod
    def trim_name(cls, value: str) -> str:
        return clean_name(value)

    @field_validator("allowed_users")
    @classmethod
    def clean_allowed(cls, value: list[str]) -> list[str]:
        return clean_telegram_users(value)


def clean_phones(value: list[str]) -> list[str]:
    return list(dict.fromkeys(clean_phone(number) for number in value if number.strip()))


def clean_contact(value: str) -> str:
    """How to reach a person. It enters the prompt, so it is an email, a phone number or an HTTPS address and nothing else."""
    value = value.strip()
    if not re.search(r"[/:<>'`{}]", value) and MAIL_ADDRESS.fullmatch(value.lower()):
        return value
    try:
        return clean_phone(value)
    except ValueError:
        pass
    try:
        if value.isascii() and not re.search(r"[<>\"'`{}]", value):
            return https_link(value)
    except ValueError:
        pass
    raise ValueError("Enter an email address, a phone number with the country code, or a page that starts with https://.")


class WhatsAppConfig(BaseModel):
    """The connected number, which only connecting can change, how to reach a person, and who is answered."""

    model_config = ConfigDict(extra="forbid")
    provider: Literal["meta", "twilio"]
    number: str
    name: str = ""
    phone_number_id: str = ""
    account_id: str = ""
    # Pasted into Meta beside the address. It only makes AskBase repeat a number, so it is not a secret.
    verify_token: str = ""
    # WhatsApp asks businesses that automate replies to offer a clear way to reach a person.
    contact: str = Field(max_length=254)
    # Answers in 24 hours, so an automatic sender cannot spend without end. None sets no limit.
    daily_limit: int | None = Field(default=1000, ge=1, le=100_000, strict=True)
    allowed_users: list[str] = Field(default_factory=list, max_length=MAX_ALLOWED_USERS)

    @field_validator("contact")
    @classmethod
    def clean_contact(cls, value: str) -> str:
        return clean_contact(value)

    @field_validator("allowed_users")
    @classmethod
    def clean_allowed(cls, value: list[str]) -> list[str]:
        return clean_phones(value)


class MetaCredentials(BaseModel):
    """Both are write-only: stored encrypted and never returned."""

    model_config = ConfigDict(extra="forbid")
    access_token: str = Field(min_length=1, max_length=1000)
    app_secret: str = Field(min_length=1, max_length=200)

    @field_validator("access_token")
    @classmethod
    def clean_token(cls, value: str) -> str:
        value = value.strip()
        if not re.fullmatch(r"[A-Za-z0-9_|-]{20,1000}", value):
            raise ValueError("Paste the whole access token from Meta without spaces.")
        return value

    @field_validator("app_secret")
    @classmethod
    def clean_secret(cls, value: str) -> str:
        value = value.strip()
        if not re.fullmatch(r"[0-9a-f]{32}", value):
            raise ValueError("Paste the app secret from App settings, Basic. It has 32 letters and digits.")
        return value


class TwilioCredentials(BaseModel):
    """Write-only: stored encrypted and never returned."""

    model_config = ConfigDict(extra="forbid")
    auth_token: str = Field(min_length=1, max_length=200)

    @field_validator("auth_token")
    @classmethod
    def clean_token(cls, value: str) -> str:
        value = value.strip()
        if not re.fullmatch(r"[0-9a-f]{32}", value):
            raise ValueError("Paste the auth token from the Twilio Console. It has 32 letters and digits.")
        return value


class WhatsAppConnect(BaseModel):
    """What connecting a WhatsApp number asks for besides the provider's own keys."""

    model_config = ConfigDict(extra="forbid")
    name: str = Field(min_length=1, max_length=MAX_NAME)
    contact: str = Field(min_length=1, max_length=254)
    allowed_users: list[str] = Field(default_factory=list, max_length=MAX_ALLOWED_USERS)

    @field_validator("name")
    @classmethod
    def trim_name(cls, value: str) -> str:
        return clean_name(value)

    @field_validator("contact")
    @classmethod
    def clean_contact(cls, value: str) -> str:
        return clean_contact(value)

    @field_validator("allowed_users")
    @classmethod
    def clean_allowed(cls, value: list[str]) -> list[str]:
        return clean_phones(value)


class MetaConnect(WhatsAppConnect, MetaCredentials):
    provider: Literal["meta"]
    phone_number_id: str = Field(max_length=40)
    account_id: str = Field(max_length=40)

    @field_validator("phone_number_id", "account_id")
    @classmethod
    def clean_id(cls, value: str) -> str:
        value = value.strip()
        if not re.fullmatch(r"[0-9]{5,30}", value):
            raise ValueError("Paste the ID from Meta’s API Setup page. It has only digits.")
        return value


class TwilioConnect(WhatsAppConnect, TwilioCredentials):
    provider: Literal["twilio"]
    account_sid: str = Field(max_length=40)
    number: str = Field(max_length=40)

    @field_validator("account_sid")
    @classmethod
    def clean_sid(cls, value: str) -> str:
        value = value.strip()
        if not re.fullmatch(r"AC[0-9a-f]{32}", value):
            raise ValueError("Paste the account SID from the Twilio Console. It starts with AC.")
        return value

    @field_validator("number")
    @classmethod
    def clean_number(cls, value: str) -> str:
        return clean_phone(value)


class Registration(BaseModel):
    """The number's two-step verification PIN. It is passed on once and kept nowhere."""

    model_config = ConfigDict(extra="forbid")
    pin: str = Field(pattern=r"^[0-9]{6}$")


CONFIGS: dict[str, type[BaseModel]] = {"web": WebConfig, "widget": WidgetConfig, "api": ApiConfig, "vapi": VapiConfig, "slack": SlackConfig, "gmail": GmailConfig,
                                      "telegram": TelegramConfig, "whatsapp": WhatsAppConfig}


def default_config(kind: str) -> dict:
    return CONFIGS[kind]().model_dump(exclude_none=True)


class ChannelAdd(BaseModel):
    """A channel that needs no credentials: Web chat, Widget, the response API or Vapi."""

    model_config = ConfigDict(extra="forbid")
    kind: AddableKind
    name: str = Field(min_length=1, max_length=MAX_NAME)

    @field_validator("name")
    @classmethod
    def trim_name(cls, value: str) -> str:
        return clean_name(value)


class ChannelUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")
    name: str | None = Field(default=None, max_length=MAX_NAME)
    instructions: str | None = Field(default=None, max_length=MAX_INSTRUCTIONS)
    enabled: bool | None = None
    # Validated against the channel's own kind by the service.
    config: dict | None = None

    @field_validator("name", "instructions", "enabled", "config")
    @classmethod
    def not_null(cls, value):
        if value is None:
            raise ValueError("This setting cannot be null.")
        return value

    @field_validator("name")
    @classmethod
    def trim_name(cls, value: str) -> str:
        return clean_name(value)

    @field_validator("instructions")
    @classmethod
    def trim_instructions(cls, value: str) -> str:
        return value.strip()


class ChannelVersion(BaseModel):
    """`version` is required: null means follow the latest version, and leaving it out must not mean that."""

    model_config = ConfigDict(extra="forbid")
    version: int | None = Field(ge=1)


class ApiKeyInput(BaseModel):
    model_config = ConfigDict(extra="forbid")
    name: str = Field(min_length=1, max_length=80)

    @field_validator("name")
    @classmethod
    def clean_name(cls, value: str) -> str:
        value = value.strip()
        if not value:
            raise ValueError("Enter a name for the key.")
        return value


class KeyPerson(BaseModel):
    """Who created or revoked a key. They may have left the organization since."""

    email: str
    member: bool


class ApiKeyResponse(BaseModel):
    id: str
    name: str
    prefix: str
    created_at: str
    # None for a key made before this was recorded.
    created_by: KeyPerson | None
    last_used_at: str | None


class ApiKeyCreated(ApiKeyResponse):
    # The only time the key is ever shown.
    key: str


class ServedChannel(BaseModel):
    """An enabled channel and the version it serves now, for the Dashboard."""
    id: str
    name: str
    kind: ChannelKind
    version: NonNegativeInt | None
    # Pinned to that version, rather than following the latest.
    pinned: bool


class ChannelResponse(BaseModel):
    id: str
    kind: ChannelKind
    name: str
    instructions: str
    enabled: bool
    status: ChannelStatus
    config: dict
    accepts_legacy_embed: bool = False
    # The channel's working keys, so opening it needs no request. None for a kind that has none.
    keys: list[ApiKeyResponse] | None = None
    updated_at: str | None
    last_activity_at: str | None = None
    # The last failure of a test or a reply, for a channel that needs attention.
    error: str | None = None
    # Where Slack or WhatsApp sends messages. None for other channels, and while ASKBASE_PUBLIC_URL is not set.
    webhook_url: str | None = None
    # WhatsApp only: what its provider has done with that address, and whether the number can send yet.
    webhook_state: WebhookState | None = None
    registered: bool | None = None
    # The address to paste into Vapi. None for other channels, and while ASKBASE_PUBLIC_URL is not set.
    endpoint_url: str | None = None
    # The pinned version number, or None while the channel follows the latest version.
    version_pin: int | None
    # The version the channel serves now: the pin, or the newest version. None before the first publication.
    version: int | None


class ChannelTest(BaseModel):
    """Who the connection answers as, as the provider reports it."""

    team: str
    bot: str


class GmailTest(BaseModel):
    """The address the saved credentials sign in as."""

    address: str


class TelegramTest(BaseModel):
    """The bot the saved token belongs to."""

    username: str
    name: str


class WhatsAppTest(BaseModel):
    """The number the saved keys belong to, whether it can send, and whether its messages come to this channel."""

    number: str
    name: str
    registered: bool
    connected: bool
