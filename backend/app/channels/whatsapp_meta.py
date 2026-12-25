"""WhatsApp through the organization's own Meta app (WhatsApp Cloud API). This module only speaks Meta's protocol:
verifying a request, turning messages and delivery statuses into ours, sending a reply and linking the number to
AskBase. Who may ask and which version answers are decided elsewhere. No provider text is ever raised, logged or stored."""
import asyncio
import hashlib
import hmac
import json
import time
from collections.abc import Callable, Mapping

from app.channels.adapter import Inbound, Outcome, ReplyRefused, Webhook
from app.channels.text import split
from app.core.errors import ServiceError
from app.tools.outbound import outbound

META_API = "https://graph.facebook.com/v27.0"
# Meta repeats an unanswered delivery for a week. A short stop loses nothing, and yesterday's chat gets no surprise answer.
MAX_AGE_SECONDS = 60 * 60
# WhatsApp allows 4,096 characters in one message.
MAX_REPLY_UNITS = 4000

UNVERIFIED = "The WhatsApp signature could not be verified."
MALFORMED = "The WhatsApp request could not be read."
UNREACHABLE = "WhatsApp could not be reached. Try again."
REFUSED = "WhatsApp refused the request. Check the number and its status in WhatsApp Manager."
NOT_DELIVERED = "WhatsApp could not deliver this reply to the person."
REJECTED_TOKEN = "Meta rejected the access token. Create a new one and save it in Credentials."
NO_PERMISSION = ("The access token is missing a permission. Add whatsapp_business_messaging and "
                 "whatsapp_business_management.")
LIMITED = "WhatsApp is limiting messages. Try again shortly."
RESTRICTED = "Meta restricted this WhatsApp account. Check WhatsApp Manager."
NOT_REGISTERED = "This number is not registered yet. Open the channel’s WhatsApp tab and register it with a PIN."
NOT_IN_ACCOUNT = "The WhatsApp Business Account ID does not contain this phone number ID. Copy both from the same page in Meta."
UNKNOWN_NUMBER = "Meta does not know this phone number ID, or the access token cannot use it. Copy the ID, not the phone number."
WRONG_SECRET = "The app secret does not belong to the app of this access token. Copy it from App settings, Basic."
LINKED_ELSEWHERE = "This number already sends its messages to another service."
NOT_LINKED = "Meta could not confirm the address of this channel. Check that this installation can be reached at its public address."
REFUSALS = {
    0: REJECTED_TOKEN, 190: REJECTED_TOKEN,
    3: NO_PERMISSION, 10: NO_PERMISSION, 131005: NO_PERMISSION,
    4: LIMITED, 80007: LIMITED, 130429: LIMITED, 131048: LIMITED,
    131042: "Meta needs a payment method before it delivers more replies. Add one in WhatsApp Manager.",
    368: RESTRICTED, 131031: RESTRICTED,
    131045: NOT_REGISTERED, 133010: NOT_REGISTERED,
    131037: "Meta has not approved this number’s display name yet. Check WhatsApp Manager.",
    131030: "Meta’s test number answers only people added under API Setup. Add this person’s number there.",
    131016: UNREACHABLE,
}
# What these say about a reply: this person, not the account.
PERSONAL = {131021, 131026, 131047, 131049, 131050, 131056, 130403, 130472}
PIN_REFUSALS = {
    133005: "This number already has a different PIN. Enter that one, or change it in WhatsApp Manager.",
    133006: "Verify this number in WhatsApp Manager first, then register it here.",
    133008: "Meta stopped accepting PINs for this number because of too many wrong ones. Try again later.",
    133009: "Meta received PINs too quickly. Wait a few minutes and try again.",
    133015: "This number was deleted from WhatsApp a moment ago. Wait five minutes and try again.",
    133016: "Meta allows 10 tries in 72 hours for a number. Try again later.",
}
# What a number that cannot send yet reports. Anything else is left to Meta, which says so when a reply is sent.
UNREGISTERED = {"PENDING", "DISCONNECTED", "UNVERIFIED"}
# Something that arrived but cannot be opened here. The model reads the mark and asks the person to type.
MARKS = {"audio": "[voice message]", "image": "[image]", "video": "[video]", "document": "[document]"}


def code_of(error: object) -> int:
    """Meta's number for what went wrong, or -1 when there is none."""
    code = error.get("code") if isinstance(error, dict) else None
    return code if isinstance(code, int) else -1


def reason_of(code: int) -> str:
    return REFUSALS.get(code) or (NO_PERMISSION if 200 <= code <= 299 else REFUSED)


def digest(secret: str, body: bytes) -> str:
    return hmac.new(secret.encode(), body, hashlib.sha256).hexdigest()


def text_of(message: dict) -> str:
    """What the person wrote. A voice message, or a file with a caption, becomes a mark: silence would look broken.
    Everything else is empty and gets no answer."""
    kind = message.get("type")
    content = message.get(kind) if isinstance(kind, str) else None
    if not isinstance(content, dict):
        return ""
    if kind == "text":
        return content["body"] if isinstance(content.get("body"), str) else ""
    if kind == "audio":
        return MARKS[kind]
    caption = content.get("caption")
    return f"{MARKS[kind]} {caption.strip()}" if kind in MARKS and isinstance(caption, str) and caption.strip() else ""


def sent_at(item: dict) -> int | None:
    stamp = item.get("timestamp")
    return int(stamp) if isinstance(stamp, str) and stamp.isascii() and stamp.isdigit() else None


def parse(message: object, own_number: str, now: float) -> Inbound | None:
    """A recent message from one person. Groups, reactions, stickers and anything malformed are None. The person is Meta's
    id for them with this business, since the number can be missing and can change hands."""
    if not isinstance(message, dict) or message.get("group_id"):
        return None
    identifier, phone, person = (message.get(key) if isinstance(message.get(key), str) else ""
                                 for key in ("id", "from", "from_user_id"))
    at, sender = sent_at(message), person or phone
    if not identifier or not sender or at is None or now - at > MAX_AGE_SECONDS:
        return None
    text = text_of(message)
    if not text:
        return None
    return Inbound(external_id=identifier, thread_key=sender, sender=sender, text=text,
                   bot=bool(phone) and phone == own_number, handle=f"+{phone}" if phone else "",
                   reply={"message_id": identifier, "phone": phone})


def outcome(status: object, now: float) -> Outcome | None:
    """What became of a reply. A message read at once has no `delivered` of its own, so both mean it arrived. An old
    status that Meta repeats says nothing about now."""
    if not isinstance(status, dict) or not isinstance(status.get("id"), str):
        return None
    at = sent_at(status)
    if at is None or now - at > MAX_AGE_SECONDS:
        return None
    if status.get("status") in ("delivered", "read"):
        return Outcome(status["id"], delivered=True)
    if status.get("status") != "failed":
        return None
    errors = status.get("errors")
    code = code_of(errors[0]) if isinstance(errors, list) and errors else -1
    known = code in REFUSALS or 200 <= code <= 299
    # Only a code that is about the account may mark the channel. An unknown one is this reply's own problem.
    return Outcome(status["id"], delivered=False, reason=reason_of(code) if known else NOT_DELIVERED, account=known)


def values(payload: dict):
    for entry in payload.get("entry") if isinstance(payload.get("entry"), list) else ():
        for change in entry.get("changes") if isinstance(entry, dict) and isinstance(entry.get("changes"), list) else ():
            if isinstance(change, dict) and change.get("field") == "messages" and isinstance(change.get("value"), dict):
                yield change["value"]


def listed(value: dict, key: str) -> list:
    return value[key] if isinstance(value.get(key), list) else []


class WhatsAppMetaAdapter:
    # Meta shows typing for up to 25 seconds, so it is shown again before that ends.
    typing_seconds = 20

    def __init__(self, api_url: str = META_API, clock: Callable[[], float] = time.time):
        # Only tests point this elsewhere.
        self.api_url = api_url
        self.clock = clock

    def handshake(self, credentials: dict, params: Mapping[str, str]) -> str:
        """Meta checks an address by asking it to repeat a number, with the token that was pasted beside the address."""
        token, challenge = params.get("hub.verify_token", ""), params.get("hub.challenge", "")
        if (params.get("hub.mode") != "subscribe" or not credentials.get("verify_token")
                or not hmac.compare_digest(token.encode(), credentials["verify_token"].encode())
                or not (challenge.isascii() and challenge.isalnum() and len(challenge) <= 200)):
            raise ServiceError(403, UNVERIFIED)
        return challenge

    def receive(self, credentials: dict, headers: Mapping[str, str], body: bytes, url: str | None = None) -> Webhook:
        signature = headers.get("x-hub-signature-256", "")
        if not credentials.get("app_secret") or not hmac.compare_digest(
                b"sha256=" + digest(credentials["app_secret"], body).encode(), signature.encode()):
            raise ServiceError(401, UNVERIFIED)
        try:
            payload = json.loads(body)
        except ValueError:
            raise ServiceError(400, MALFORMED) from None
        if not isinstance(payload, dict):
            raise ServiceError(400, MALFORMED)
        now, messages, outcomes, received = self.clock(), [], [], False
        for value in values(payload):
            about = value.get("metadata")
            # One Meta app can serve several numbers. Only this channel's own is read.
            if not isinstance(about, dict) or about.get("phone_number_id") != credentials["phone_number_id"]:
                continue
            own = "".join(filter(str.isdigit, str(about.get("display_phone_number"))))
            received = received or bool(listed(value, "messages"))
            messages += filter(None, (parse(item, own, now) for item in listed(value, "messages")))
            outcomes += filter(None, (outcome(item, now) for item in listed(value, "statuses")))
        return Webhook(messages=tuple(messages), outcomes=tuple(outcomes), received=received)

    def test(self, credentials: dict) -> dict:
        """The number behind the credentials, whether it can send, and where Meta delivers its messages."""
        number = credentials["phone_number_id"]
        found = self.call("GET", number, credentials, params={
            "fields": "display_phone_number,verified_name,status,webhook_configuration"}, unknown=UNKNOWN_NUMBER)
        shown = found.get("display_phone_number")
        if found.get("id") != number or not isinstance(shown, str):
            raise ServiceError(502, UNREACHABLE)
        numbers = self.call("GET", f"{credentials['account_id']}/phone_numbers", credentials,
                            params={"fields": "id", "limit": "100"}, unknown=NOT_IN_ACCOUNT)
        if not any(isinstance(item, dict) and item.get("id") == number for item in listed(numbers, "data")):
            raise ServiceError(422, NOT_IN_ACCOUNT)
        name = found.get("verified_name")
        return {"number": "+" + "".join(filter(str.isdigit, shown)), "name": name if isinstance(name, str) else "",
                "registered": found.get("status") not in UNREGISTERED, "address": address_of(found)}

    def register(self, credentials: dict, pin: str) -> None:
        """Turns the number on for the Cloud API. Meta counts the tries, so this is sent once per request."""
        self.call("POST", f"{credentials['phone_number_id']}/register", credentials,
                  {"messaging_product": "whatsapp", "pin": pin}, refusals=PIN_REFUSALS)

    def link(self, credentials: dict, url: str, *, replace: bool = False) -> None:
        """Tells Meta to send this number's messages to `url`. Meta may ask that address for the handshake before it
        answers, so the channel must exist by now. A number linked to another service is left alone unless `replace`."""
        number, account = credentials["phone_number_id"], credentials["account_id"]
        found = self.call("GET", number, credentials, params={"fields": "webhook_configuration"})
        own, current = address_of(found, own=True), address_of(found)
        # Several numbers can share one Meta app, so the app's address may be another channel of this installation. An
        # address set for this very number may not.
        ours = own is None and (current or url).startswith(url.rsplit("/", 2)[0] + "/")
        if current and current != url and not ours and not replace:
            raise ServiceError(409, LINKED_ELSEWHERE)
        self.call("POST", f"{account}/subscribed_apps", credentials, {})
        self.call("POST", number, credentials, {"webhook_configuration": {
            "override_callback_uri": url, "verify_token": credentials["verify_token"]}}, unknown=NOT_LINKED)

    def unlink(self, credentials: dict, url: str) -> None:
        """Lets go of the number, but only while it still sends its messages to this channel."""
        number = credentials["phone_number_id"]
        found = self.call("GET", number, credentials, params={"fields": "webhook_configuration"})
        if address_of(found, own=True) == url:
            self.call("POST", number, credentials, {"webhook_configuration": {"override_callback_uri": ""}})

    def send(self, credentials: dict, thread_key: str, text: str, reply: dict | None = None) -> tuple[str, ...]:
        """Sends each part once, in order, and returns Meta's ids for them. A part that fails ends the reply: what was
        sent is never sent again."""
        phone = (reply or {}).get("phone")
        person = {"to": phone} if phone else {"recipient": thread_key}
        sent = []
        for part in split(text, MAX_REPLY_UNITS):
            data = self.call("POST", f"{credentials['phone_number_id']}/messages", credentials, {
                "messaging_product": "whatsapp", "recipient_type": "individual", **person, "type": "text",
                "text": {"preview_url": False, "body": part}}, reply=True)
            sent += [item["id"] for item in listed(data, "messages")
                     if isinstance(item, dict) and isinstance(item.get("id"), str)]
        return tuple(sent)

    def typing(self, credentials: dict, thread_key: str, reply: dict | None = None) -> None:
        """Meta ties typing to the message being answered, which it also marks as read."""
        if reply:
            self.call("POST", f"{credentials['phone_number_id']}/messages", credentials, {
                "messaging_product": "whatsapp", "status": "read", "message_id": reply["message_id"],
                "typing_indicator": {"type": "text"}})

    def call(self, method: str, path: str, credentials: dict, payload: dict | None = None, *,
             params: dict[str, str] | None = None, unknown: str = REFUSED, refusals: Mapping[int, str] | None = None,
             reply: bool = False) -> dict:
        """One Graph API call. Meta's error code becomes application text. `unknown` is what a value Meta does not
        accept means for this call."""
        try:
            response = asyncio.run(self.request(method, path, credentials, payload, params or {}))
        except ServiceError:
            raise ServiceError(502, UNREACHABLE) from None
        try:
            data = response.json()
        except ValueError:
            data = None
        if not isinstance(data, dict) or response.status_code >= 500:
            raise ServiceError(502, LIMITED if response.status_code == 429 else UNREACHABLE)
        error = data.get("error")
        if response.status_code == 200 and error is None:
            return data
        details = error if isinstance(error, dict) else {}
        code = code_of(details)
        if reply and code in PERSONAL:
            raise ReplyRefused(502, NOT_DELIVERED)
        if code in (refusals or {}):
            raise ServiceError(502, refusals[code])
        # 100 is a value Meta does not accept, 2200 an address it could not confirm.
        if code in (100, 2200):
            # Meta names the parameter it refused. Only that one word is looked at, and never kept.
            proof = "appsecret_proof" in str(details.get("message"))
            raise ServiceError(502, WRONG_SECRET if proof else unknown)
        raise ServiceError(502, LIMITED if response.status_code == 429 else reason_of(code))

    async def request(self, method: str, path: str, credentials: dict, payload: dict | None, params: dict[str, str]):
        url, token = f"{self.api_url}/{path}", credentials["access_token"]
        # Shows Meta that the caller also holds the app secret, so a pair that does not belong together is refused.
        proof = {"appsecret_proof": digest(credentials["app_secret"], token.encode())}
        async with outbound(url, token, lambda: None) as client, client:
            return await client.request(method, url, params={**params, **proof}, json=payload)


def address_of(number: dict, *, own: bool = False) -> str | None:
    """Where Meta delivers this number's messages: the number's own address, else the account's, else the app's."""
    found = number.get("webhook_configuration")
    if not isinstance(found, dict):
        return None
    keys = ("phone_number",) if own else ("phone_number", "whatsapp_business_account", "application")
    return next((found[key] for key in keys if isinstance(found.get(key), str) and found[key]), None)
