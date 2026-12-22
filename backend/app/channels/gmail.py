"""Gmail over IMAP and SMTP, with an app password. AskBase only connects out, so this works on a local install with
no public address. This module only speaks the mail protocols: reading new mail, deciding whether a message is a person
writing to the assistant, and sending a reply in its thread. Who may ask and which version answers are decided elsewhere.
The app password and the message bodies are never logged."""
import imaplib
import re
import smtplib
import ssl
from collections.abc import Iterator
from contextlib import contextmanager
from email import message_from_bytes, policy
from email.message import EmailMessage, Message
from email.utils import formataddr, formatdate, getaddresses, make_msgid, parseaddr
from html.parser import HTMLParser

from app.channels.adapter import Inbound
from app.core.errors import ServiceError

IMAP_HOST, IMAP_PORT = "imap.gmail.com", 993
SMTP_HOST, SMTP_PORT = "smtp.gmail.com", 465
# Every connection and every command gives up after this long.
TIMEOUT_SECONDS = 20
# One check answers at most this many new messages; the rest wait for the next check.
MAX_MESSAGES = 50
# Only the start of a message is read: its headers and the text parts, never a large attachment.
MAX_MESSAGE_BYTES = 256 * 1024
MAX_SUBJECT = 200
MAX_REFERENCES = 30
MAX_NAME = 100
# Authentication-Results is trusted only from the header Gmail itself added.
AUTHENTICATOR = "mx.google.com"

REJECTED = "Gmail rejected the address or app password. Check them and connect Gmail again."
UNREACHABLE = "Gmail could not be reached. Try again."
REFUSED = "Gmail refused to send the reply."

ADDRESS = re.compile(r"[^\s<>@,;\"()\[\]\\]+@[^\s<>@,;\"()\[\]\\]+")
MESSAGE_ID = re.compile(r"<[^<>\s]+>")
CONTROL = re.compile(r"[\x00-\x1f\x7f]")
COMMENT = re.compile(r"\([^)]*\)")
AUTOMATED_SENDER = re.compile(r"mailer-daemon|postmaster|no[-_.]?reply|do[-_.]?not[-_.]?reply")
BULK = {"bulk", "list", "junk"}
# "On Mon, 1 Dec 2025 at 10:00, Ann <ann@example.com> wrote:", which a client may wrap over two lines.
ATTRIBUTION = re.compile(r"^On\s.{1,300}?\swrote:\s*$", re.MULTILINE | re.DOTALL)
SIGNATURE = re.compile(r"^-- ?$", re.MULTILINE)
REPLY_PREFIX = re.compile(r"^(re:\s*)+", re.IGNORECASE)


def ids_of(value) -> list[str]:
    return MESSAGE_ID.findall(str(value or ""))


def sender_of(message: Message) -> str:
    """The lowercased From address, or an empty string when there is not exactly one usable address."""
    address = parseaddr(str(message.get("From", "")))[1].strip().lower()
    return address if ADDRESS.fullmatch(address) else ""


def name_of(message: Message) -> str | None:
    """The name the sender's mail program shows, or None. An address in its place is not a name."""
    name = " ".join(CONTROL.sub(" ", parseaddr(str(message.get("From", "")))[0]).split())[:MAX_NAME]
    return name if name and "@" not in name else None


def recipients_of(message: Message) -> tuple[str, ...]:
    """The lowercased To and Cc addresses in the order the sender wrote them. Delivery headers are left out: they also
    name the connected account for mail that was written to one of its other addresses."""
    headers = [str(value) for name in ("To", "Cc") for value in message.get_all(name, [])]
    return tuple(dict.fromkeys(address.strip().lower() for _, address in getaddresses(headers) if address.strip()))


def automated(message: Message, sender: str) -> bool:
    """Mail written by a machine: auto-replies, bulk and list mail, bounces and no-reply senders."""
    if any(str(value).split(";")[0].strip().lower() != "no" for value in message.get_all("Auto-Submitted", [])):
        return True
    if any(str(value).strip().lower() in BULK for value in message.get_all("Precedence", [])):
        return True
    return ("List-Id" in message or message.get_content_type() == "multipart/report"
            or bool(AUTOMATED_SENDER.fullmatch(sender.partition("@")[0])))


def authenticated(message: Message, sender: str) -> bool:
    """Whether Gmail verified the sender. Only the topmost Authentication-Results header from `mx.google.com` counts: that is
    the one Gmail added on receipt. A sender can write any header of its own, but Gmail's sits above all of them."""
    domain = sender.rpartition("@")[2]
    for value in message.get_all("Authentication-Results", []):
        clauses = [clause.strip().lower() for clause in COMMENT.sub(" ", str(value)).split(";")]
        if clauses[0].split()[:1] != [AUTHENTICATOR]:
            continue
        for clause in clauses[1:]:
            if re.match(r"dmarc=pass\b", clause):
                return True
            signer = re.search(r"\bheader\.[id]=(?:[^\s@;]*@)?([^\s;]+)", clause) if re.match(r"dkim=pass\b", clause) else None
            if signer and (domain == signer.group(1) or domain.endswith("." + signer.group(1))):
                return True
        return False
    return False


class Plain(HTMLParser):
    """HTML reduced to its text, without scripts, styles or quoted history."""

    SKIPPED = {"script", "style", "blockquote"}
    BREAKS = {"br", "p", "div", "li", "tr", "h1", "h2", "h3", "h4", "h5", "h6"}

    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.parts: list[str] = []
        self.skipping = 0

    def handle_starttag(self, tag, attrs):
        if tag in self.SKIPPED:
            self.skipping += 1
        elif tag in self.BREAKS:
            self.parts.append("\n")

    def handle_endtag(self, tag):
        if tag in self.SKIPPED:
            self.skipping = max(0, self.skipping - 1)
        elif tag in self.BREAKS:
            self.parts.append("\n")

    def handle_data(self, data):
        if not self.skipping:
            self.parts.append(data)


def body_of(message: Message) -> str:
    """The text/plain part, else the text/html part reduced to text. Attachments are ignored."""
    part = message.get_body(preferencelist=("plain", "html"))
    if part is None:
        return ""
    content = part.get_content()
    if part.get_content_type() != "text/html":
        return content
    reader = Plain()
    reader.feed(content)
    reader.close()
    return "".join(reader.parts)


def question_of(text: str) -> str:
    """What the sender wrote: without the `On … wrote:` line and the quoted lines under it (a reply written above or
    below them stays), and without the signature after a `-- ` line."""
    text = ATTRIBUTION.sub("", text.replace("\r\n", "\n").replace("\r", "\n"))
    lines = [line.rstrip() for line in text.split("\n") if not line.lstrip().startswith(">")]
    text = "\n".join(lines)
    signature = SIGNATURE.search(text)
    if signature:
        text = text[:signature.start()]
    return re.sub(r"\n{3,}", "\n\n", text).strip()


def subject_of(message: Message) -> str:
    subject = " ".join(str(message.get("Subject", "")).split())[:MAX_SUBJECT]
    return "Re: " + (REPLY_PREFIX.sub("", subject).strip() or "(no subject)")


def parse(raw: bytes, uid: int, validity: int, own: str) -> Inbound:
    """One email as an `Inbound`. Anything the assistant must not answer (a machine, itself, an unauthenticated or
    unreadable message) is returned flagged `bot`, so the channel drops it and stores nothing."""
    fallback = f"<{validity}:{uid}>"
    cursor = {"uidvalidity": validity, "last_uid": uid}
    ignored = Inbound(external_id=fallback, thread_key=fallback, sender="", text="", bot=True, cursor=cursor)
    try:
        message = message_from_bytes(raw, policy=policy.default)
        sender = sender_of(message)
        message_id = (ids_of(message.get("Message-ID")) or [None])[0]
        references = ids_of(message.get("References")) or ids_of(message.get("In-Reply-To"))
        external_id = message_id or fallback
        thread_key = (references or [external_id])[0]
        if (not sender or sender == own or automated(message, sender) or not authenticated(message, sender)):
            return Inbound(external_id=external_id, thread_key=thread_key, sender=sender, text="", bot=True, cursor=cursor)
        chain = list(dict.fromkeys([*references, *([message_id] if message_id else [])]))[-MAX_REFERENCES:]
        return Inbound(
            external_id=external_id, thread_key=thread_key, sender=sender, text=question_of(body_of(message)),
            reply={"to": sender, "name": name_of(message), "subject": subject_of(message), "message_id": message_id, "references": chain},
            cursor=cursor, recipients=recipients_of(message),
        )
    except (ValueError, LookupError, TypeError):
        return ignored


class GmailAdapter:
    def __init__(self, imap_host: str = IMAP_HOST, imap_port: int = IMAP_PORT, smtp_host: str = SMTP_HOST,
                 smtp_port: int = SMTP_PORT, context: ssl.SSLContext | None = None, timeout: float = TIMEOUT_SECONDS):
        # Only tests point these elsewhere, or trust another certificate.
        self.imap_host, self.imap_port = imap_host, imap_port
        self.smtp_host, self.smtp_port = smtp_host, smtp_port
        self.context = context or ssl.create_default_context()
        self.timeout = timeout

    def test(self, credentials: dict) -> dict[str, str]:
        with self.imap(credentials), self.smtp(credentials):
            return {"address": credentials["address"]}

    def fetch(self, credentials: dict, cursor: dict | None) -> tuple[list[Inbound], dict]:
        with self.imap(credentials) as imap, self.failing(UNREACHABLE):
            imap.select("INBOX", readonly=True)
            validity, following = self.code(imap, "UIDVALIDITY"), self.code(imap, "UIDNEXT")
            if validity is None or following is None:
                raise ServiceError(502, UNREACHABLE)
            end = following - 1
            last = cursor.get("last_uid") if isinstance(cursor, dict) and cursor.get("uidvalidity") == validity else None
            if not isinstance(last, int) or last > end:
                # New connection or a rebuilt mailbox: start at its end, so older mail is never answered.
                return [], {"uidvalidity": validity, "last_uid": end}
            found = imap.uid("SEARCH", "UID", f"{last + 1}:{end}") if end > last else ("OK", [b""])
            uids = sorted(int(uid) for uid in (found[1][0] or b"").split())[:MAX_MESSAGES]
            own = credentials["address"].lower()
            messages = []
            for uid in uids:
                status, data = imap.uid("FETCH", str(uid), f"(BODY.PEEK[]<0.{MAX_MESSAGE_BYTES}>)")
                if status != "OK":
                    raise ServiceError(502, UNREACHABLE)
                raw = next((part[1] for part in data if isinstance(part, tuple)), None)
                if raw is not None:  # A message deleted since the search is skipped.
                    messages.append(parse(raw, uid, validity, own))
            reached = uids[-1] if len(uids) == MAX_MESSAGES else end
            return messages, {"uidvalidity": validity, "last_uid": reached}

    def send(self, credentials: dict, thread_key: str, text: str, reply: dict | None = None) -> None:
        if not isinstance(reply, dict) or not isinstance(reply.get("to"), str):
            raise ServiceError(502, REFUSED)
        address = credentials["address"]
        email = EmailMessage()
        # Another address of the account, when the message was written to it. Gmail sends as it only once it is verified
        # under Send mail as; the envelope stays with the account that signs in.
        # SMTP never adds the name saved in Gmail, so the channel's own is sent.
        email["From"] = formataddr((reply.get("from_name") or "", reply.get("from") or address))
        email["To"], email["Subject"] = reply["to"], reply["subject"]
        email["Date"], email["Message-ID"] = formatdate(localtime=True), make_msgid(domain=address.rpartition("@")[2])
        if reply.get("message_id"):
            email["In-Reply-To"] = reply["message_id"]
        if reply.get("references"):
            email["References"] = " ".join(reply["references"])
        email["Auto-Submitted"] = "auto-replied"
        email.set_content(text)
        with self.smtp(credentials) as smtp, self.failing(UNREACHABLE, refused=REFUSED):
            smtp.send_message(email, from_addr=address)

    @contextmanager
    def imap(self, credentials: dict) -> Iterator[imaplib.IMAP4_SSL]:
        """A logged-in connection, always closed. A refused login is the rejected-password message; any other
        failure is application text, never the server's."""
        with self.failing(UNREACHABLE):
            client = imaplib.IMAP4_SSL(self.imap_host, self.imap_port, ssl_context=self.context, timeout=self.timeout)
        try:
            try:
                client.login(credentials["address"], credentials["app_password"])
            except imaplib.IMAP4.error:
                raise ServiceError(502, REJECTED) from None
            except (OSError, EOFError):
                raise ServiceError(502, UNREACHABLE) from None
            yield client
        finally:
            try:
                client.logout()
            except (OSError, EOFError, imaplib.IMAP4.error):
                client.shutdown()

    @contextmanager
    def smtp(self, credentials: dict) -> Iterator[smtplib.SMTP_SSL]:
        with self.failing(UNREACHABLE):
            client = smtplib.SMTP_SSL(self.smtp_host, self.smtp_port, local_hostname="localhost",
                                      timeout=self.timeout, context=self.context)
        try:
            try:
                client.login(credentials["address"], credentials["app_password"])
            except smtplib.SMTPAuthenticationError:
                raise ServiceError(502, REJECTED) from None
            except (OSError, smtplib.SMTPException):
                raise ServiceError(502, UNREACHABLE) from None
            yield client
        finally:
            try:
                client.quit()
            except (OSError, smtplib.SMTPException):
                client.close()

    @staticmethod
    @contextmanager
    def failing(message: str, refused: str | None = None) -> Iterator[None]:
        """Turns a protocol or network failure into application-owned text. `refused` is for a server that answered
        and said no (a recipient or sender it will not accept)."""
        try:
            yield
        except ServiceError:
            raise
        except (smtplib.SMTPRecipientsRefused, smtplib.SMTPSenderRefused, smtplib.SMTPDataError):
            raise ServiceError(502, refused or message) from None
        except (OSError, EOFError, imaplib.IMAP4.error, smtplib.SMTPException, ValueError):
            raise ServiceError(502, message) from None

    @staticmethod
    def code(imap: imaplib.IMAP4_SSL, name: str) -> int | None:
        """A number the server reported when the mailbox was opened (`UIDVALIDITY`, `UIDNEXT`)."""
        values = imap.response(name)[1]
        return int(values[0]) if values and values[0] and values[0].isdigit() else None
