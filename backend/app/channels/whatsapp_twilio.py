"""WhatsApp through the organization's own Twilio account. This module only speaks Twilio's protocol: verifying a request,
turning messages and delivery statuses into ours, sending a reply and pointing the number at AskBase. No provider text is
ever raised, logged or stored."""
import asyncio
import base64
import hashlib
import hmac
from collections.abc import Mapping
from urllib.parse import parse_qsl

from app.channels.adapter import Inbound, Outcome, ReplyRefused, Webhook
from app.channels.phone import PHONE
from app.channels.text import split
from app.channels.whatsapp_meta import LIMITED, LINKED_ELSEWHERE, MARKS, NOT_DELIVERED, REFUSED, UNREACHABLE, UNVERIFIED, listed
from app.core.errors import ServiceError
from app.tools.outbound import outbound

TWILIO_API = "https://api.twilio.com/2010-04-01"
TWILIO_MESSAGING = "https://messaging.twilio.com/v2"
# Twilio allows 1,600 characters in one message.
MAX_REPLY_UNITS = 1500
# Twilio logs a warning for an answer that is not TwiML. An empty one sends nothing.
EMPTY_ANSWER = "<Response/>"

REJECTED = "Twilio rejected the account SID and auth token. Copy both from the Twilio Console."
NOT_LISTED = ("Twilio does not list this number as a sender, as is normal for the sandbox. Paste the address of this channel into "
              "Twilio yourself, then send a message to the number.")
REFUSALS = {
    20003: REJECTED,
    20404: "Twilio does not know this account SID. Copy it from the Twilio Console.",
    20429: LIMITED, 63018: LIMITED,
    63007: "Twilio has no WhatsApp sender with this number. Check the number in the Twilio Console.",
    63038: "This Twilio account reached its daily message limit. Check the Twilio Console.",
    63051: "This WhatsApp sender is locked. Check it in the Twilio Console.",
}
SANDBOX = "Twilio’s sandbox answers only people who joined it. This person must join again."
# What these say about a reply: this person, not the account.
PERSONAL = {21211: NOT_DELIVERED, 21610: NOT_DELIVERED, 63015: SANDBOX, 63016: NOT_DELIVERED, 63024: NOT_DELIVERED, 63049: NOT_DELIVERED}


def sign(token: str, url: str, form: list[tuple[str, str]]) -> str:
    """Twilio's signature: the address followed by every field, sorted by name."""
    signed = url + "".join(name + value for name, value in sorted(set(form)))
    return base64.b64encode(hmac.new(token.encode(), signed.encode(), hashlib.sha1).digest()).decode()


def channel_address(number: str) -> str:
    return f"whatsapp:{number}"


def text_of(form: Mapping[str, str]) -> str:
    """The same marks as through Meta: a voice message or a caption gets an answer, a file without words does not."""
    body = form.get("Body", "").strip()
    if form.get("NumMedia", "0") in ("", "0"):
        return body
    kind = form.get("MediaContentType0", "").split("/")[0]
    if kind == "audio":
        return MARKS["audio"]
    return f"{MARKS.get(kind, MARKS['document'])} {body}" if body else ""


def inbound(form: Mapping[str, str], url: str) -> Inbound | None:
    """Twilio sends no time with a message. Its id stops a repeat."""
    identifier, address = form.get("MessageSid", ""), form.get("From", "")
    phone = address.removeprefix("whatsapp:")
    sender = form.get("ExternalUserId") or form.get("WaId") or phone
    text = text_of(form)
    if not identifier or not address.startswith("whatsapp:") or not sender or not text:
        return None
    return Inbound(external_id=identifier, thread_key=sender, sender=sender, text=text,
                   handle=phone if PHONE.fullmatch(phone) else "", reply={"address": address, "callback": url})


def outcome(form: Mapping[str, str]) -> Outcome | None:
    identifier, status, code = form.get("MessageSid", ""), form.get("MessageStatus", ""), form.get("ErrorCode", "")
    if identifier and status in ("delivered", "read"):
        return Outcome(identifier, delivered=True)
    if not identifier or status not in ("failed", "undelivered"):
        return None
    number = int(code) if code.isascii() and code.isdigit() else 0
    return Outcome(identifier, delivered=False, account=number in REFUSALS,
                   reason=REFUSALS.get(number) or PERSONAL.get(number, NOT_DELIVERED))


class WhatsAppTwilioAdapter:
    def __init__(self, api_url: str = TWILIO_API, messaging_url: str = TWILIO_MESSAGING):
        # Only tests point these elsewhere.
        self.api_url = api_url
        self.messaging_url = messaging_url

    def receive(self, credentials: dict, headers: Mapping[str, str], body: bytes, url: str | None = None) -> Webhook:
        """The signature covers the address, which comes from our own settings and never from the request."""
        form = parse_qsl(body.decode("utf-8", "replace"), keep_blank_values=True)
        signature = headers.get("x-twilio-signature", "").encode()
        if not url or not credentials.get("auth_token") or not hmac.compare_digest(
                sign(credentials["auth_token"], url, form).encode(), signature):
            raise ServiceError(401, UNVERIFIED)
        fields, own = dict(form), channel_address(credentials["number"])
        if fields.get("AccountSid") != credentials["account_id"]:
            return Webhook(acknowledgement=EMPTY_ANSWER)
        if fields.get("From") == own:  # News of a message that AskBase sent.
            found = outcome(fields)
            return Webhook(outcomes=(found,) if found else (), acknowledgement=EMPTY_ANSWER)
        if fields.get("To") != own:
            return Webhook(acknowledgement=EMPTY_ANSWER)
        message = inbound(fields, url)
        return Webhook(messages=(message,) if message else (), received=True, acknowledgement=EMPTY_ANSWER)

    def test(self, credentials: dict) -> dict:
        """The account and number behind the credentials, and where Twilio delivers its messages. The shared sandbox may not
        be listed as a sender, so nothing is known of its address."""
        account = self.call("GET", f"{self.api_url}/Accounts/{credentials['account_id']}.json", credentials)
        if account.get("sid") != credentials["account_id"]:
            raise ServiceError(502, UNREACHABLE)
        sender = self.sender(credentials)
        about = {"number": credentials["number"], "registered": True}
        if sender is None:
            return {**about, "name": "", "address": None, "unlisted": True}
        profile = sender.get("profile")
        name = profile.get("name") if isinstance(profile, dict) else None
        return {**about, "name": name if isinstance(name, str) else "", "address": webhook_of(sender).get("callback_url")}

    def sender(self, credentials: dict) -> dict | None:
        found = self.call("GET", f"{self.messaging_url}/Channels/Senders", credentials,
                          params={"Channel": "whatsapp", "PageSize": "100"})
        about = found.get("meta")
        key = about.get("key") if isinstance(about, dict) else None
        return next((item for item in listed(found, key if isinstance(key, str) else "senders") if isinstance(item, dict)
                     and isinstance(item.get("sid"), str) and item.get("sender_id") == channel_address(credentials["number"])), None)

    def link(self, credentials: dict, url: str, *, replace: bool = False) -> None:
        """Tells Twilio to send this number's messages to `url`. A number that sends to another service is left alone
        unless `replace`."""
        sender = self.sender(credentials)
        if sender is None:
            raise ServiceError(409, NOT_LISTED)
        current = webhook_of(sender).get("callback_url")
        if current and current != url and not replace:
            raise ServiceError(409, LINKED_ELSEWHERE)
        self.point(credentials, sender, url)

    def unlink(self, credentials: dict, url: str) -> None:
        """Lets go of the number, but only while it still sends its messages to this channel."""
        sender = self.sender(credentials)
        if sender is not None and webhook_of(sender).get("callback_url") == url:
            self.point(credentials, sender, "")

    def point(self, credentials: dict, sender: dict, url: str) -> None:
        """Sends every setting back with the changed one: Twilio does not say whether it keeps the ones left out."""
        kept = {key: value for key, value in webhook_of(sender).items() if value is not None}
        self.call("POST", f"{self.messaging_url}/Channels/Senders/{sender['sid']}", credentials,
                  json={"webhook": {**kept, "callback_url": url, "callback_method": "POST"}})

    def send(self, credentials: dict, thread_key: str, text: str, reply: dict | None = None) -> tuple[str, ...]:
        """Sends each part once, in order, and returns Twilio's ids for them. A part that fails ends the reply: what was
        sent is never sent again."""
        reply, sent = reply or {}, []
        for part in split(text, MAX_REPLY_UNITS):
            data = self.call("POST", f"{self.api_url}/Accounts/{credentials['account_id']}/Messages.json", credentials, reply=True,
                             form={"From": channel_address(credentials["number"]), "To": reply["address"], "Body": part,
                                   "StatusCallback": reply["callback"]})
            if isinstance(data.get("sid"), str):
                sent.append(data["sid"])
        return tuple(sent)

    def call(self, method: str, url: str, credentials: dict, *, reply: bool = False, **content) -> dict:
        """One request. Twilio's error code becomes application text."""
        try:
            response = asyncio.run(self.request(method, url, credentials, content))
        except ServiceError:
            raise ServiceError(502, UNREACHABLE) from None
        try:
            data = response.json()
        except ValueError:
            data = None
        if response.is_success and isinstance(data, dict):
            return data
        code = data.get("code") if isinstance(data, dict) else None
        code = code if isinstance(code, int) else 0
        if reply and code in PERSONAL:
            raise ReplyRefused(502, PERSONAL[code])
        if response.status_code >= 500:
            raise ServiceError(502, UNREACHABLE)
        by_status = {401: REJECTED, 403: REJECTED, 404: REFUSALS[20404], 429: LIMITED}
        raise ServiceError(502, REFUSALS.get(code) or by_status.get(response.status_code, REFUSED))

    async def request(self, method: str, url: str, credentials: dict, content: dict):
        key = base64.b64encode(f"{credentials['account_id']}:{credentials['auth_token']}".encode()).decode()
        async with outbound(url, None, lambda: None, headers={"Authorization": f"Basic {key}"}) as client, client:
            return await client.request(method, url, params=content.get("params"), data=content.get("form"), json=content.get("json"))


def webhook_of(sender: dict) -> dict:
    return sender["webhook"] if isinstance(sender.get("webhook"), dict) else {}
