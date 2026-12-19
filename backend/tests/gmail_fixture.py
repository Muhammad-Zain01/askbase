"""Gmail as it speaks on the wire: a local IMAP server and a local SMTP server, both over TLS with a throwaway
certificate, and email built like Gmail delivers it. Nothing here reaches Google.

The IMAP side implements what AskBase uses (LOGIN, EXAMINE, UID SEARCH, UID FETCH with BODY.PEEK and a partial range,
LOGOUT) and records every command, so a test can show the mailbox was never changed. The SMTP side records each message."""
import base64
import datetime
import ipaddress
import os
import re
import shlex
import socketserver
import ssl
import tempfile
from contextlib import contextmanager
from email import message_from_bytes, policy
from email.message import EmailMessage
from email.utils import formatdate
from threading import Lock, Thread
from unittest.mock import patch

from app.channels.gmail import GmailAdapter
from cryptography import x509
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import ec
from cryptography.x509.oid import NameOID
from sqlalchemy import Engine, text

BOT = "assistant@gmail.com"
APP_PASSWORD = "abcdefghijklmnop"
ANN = "ann@example.com"
BOB = "bob@example.com"
STRANGER = "mallory@evil.example"
GOOD = "mx.google.com; dkim=pass header.i=@example.com header.s=sel header.b=abc; dmarc=pass (p=NONE sp=NONE dis=NONE) header.from=example.com"
CERTIFICATE = tempfile.TemporaryDirectory()


def certificate() -> tuple[str, str]:
    """A self-signed certificate for 127.0.0.1, created once per process. Returns the certificate and key files."""
    cert, key = (os.path.join(CERTIFICATE.name, name) for name in ("cert.pem", "key.pem"))
    if not os.path.exists(key):
        private = ec.generate_private_key(ec.SECP256R1())
        name = x509.Name([x509.NameAttribute(NameOID.COMMON_NAME, "askbase-test-mail")])
        now = datetime.datetime.now(datetime.timezone.utc)
        built = (x509.CertificateBuilder().subject_name(name).issuer_name(name).public_key(private.public_key())
                 .serial_number(x509.random_serial_number()).not_valid_before(now - datetime.timedelta(days=1))
                 .not_valid_after(now + datetime.timedelta(days=2))
                 .add_extension(x509.SubjectAlternativeName([x509.IPAddress(ipaddress.ip_address("127.0.0.1"))]), False)
                 .sign(private, hashes.SHA256()))
        with open(cert, "wb") as file:
            file.write(built.public_bytes(serialization.Encoding.PEM))
        with open(key, "wb") as file:
            file.write(private.private_bytes(serialization.Encoding.PEM, serialization.PrivateFormat.PKCS8,
                                             serialization.NoEncryption()))
    return cert, key


def server_context() -> ssl.SSLContext:
    context = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
    context.load_cert_chain(*certificate())
    return context


def client_context() -> ssl.SSLContext:
    """What the adapter trusts in tests: this certificate and nothing else."""
    return ssl.create_default_context(cafile=certificate()[0])


def email(sender=ANN, *, to=BOT, subject="Returns", body="How long are returns accepted?", message_id="<m1@example.com>",
          references=None, in_reply_to=None, auth=GOOD, html=None, subtype="plain", report=False,
          **headers) -> bytes:
    """A message as Gmail delivers it: its own `Authentication-Results` on top, the sender's headers below."""
    message = EmailMessage()
    if auth:
        message["Authentication-Results"] = auth
    message["From"], message["To"], message["Subject"], message["Date"] = sender, to, subject, formatdate()
    if message_id:
        message["Message-ID"] = message_id
    if references:
        message["References"] = references
    if in_reply_to:
        message["In-Reply-To"] = in_reply_to
    for name, value in headers.items():
        message[name.replace("_", "-")] = value
    if html is not None:
        message.set_content(body)
        message.add_alternative(html, subtype="html")
    else:
        message.set_content(body, subtype=subtype)
    if report:  # A delivery status notification, which is how a bounce arrives.
        message.make_mixed()
        message.replace_header("Content-Type", 'multipart/report; report-type=delivery-status')
    return message.as_bytes()


class Box:
    """One account's inbox."""

    def __init__(self):
        self.messages: list[tuple[int, bytes]] = []
        self.validity = 1000
        self.next_uid = 1


class FakeGmail:
    """An inbox per account and one shared outbox. `accounts` maps each address to the app password Google would accept
    (`smtp_accounts` overrides that for SMTP, to refuse one of the two logins)."""

    def __init__(self):
        self.accounts = {BOT: APP_PASSWORD}
        self.smtp_accounts: dict | None = None
        # Logins an account may still make before Google refuses it, by ("imap" or "smtp", address): an app password
        # revoked after it was saved.
        self.logins_left: dict[tuple[str, str], int] = {}
        self.boxes: dict[str, Box] = {}
        self.commands: list[str] = []
        self.reads: list[str] = []
        self.sent: list[dict] = []
        self.attempts = 0
        self.logins: list[tuple[str, str, str]] = []
        self.refuse_send = False
        self.lock = Lock()
        self.imap = self.serve(Imap)
        self.smtp = self.serve(Smtp)

    def serve(self, handler):
        server = socketserver.ThreadingTCPServer(("127.0.0.1", 0), handler)
        server.daemon_threads = True
        server.fake = self
        server.context = server_context()
        return server

    @property
    def imap_port(self) -> int:
        return self.imap.server_address[1]

    @property
    def smtp_port(self) -> int:
        return self.smtp.server_address[1]

    def adapter(self, **options) -> GmailAdapter:
        return GmailAdapter("127.0.0.1", self.imap_port, "127.0.0.1", self.smtp_port, client_context(), timeout=5, **options)

    def box(self, address: str) -> Box:
        with self.lock:
            return self.boxes.setdefault(address, Box())

    def accepts(self, protocol: str, name: str, password: str) -> bool:
        """Whether this login succeeds. A successful one uses up a limited account's allowance."""
        accounts = self.smtp_accounts if protocol == "smtp" and self.smtp_accounts else self.accounts
        key = (protocol, name)
        with self.lock:
            if accounts.get(name) != password or self.logins_left.get(key, 1) <= 0:
                return False
            if key in self.logins_left:
                self.logins_left[key] -= 1
            return True

    def deliver(self, raw: bytes | None = None, *, to: str = BOT, **fields) -> int:
        """A new message in an inbox. Returns its UID."""
        box = self.box(to)
        with self.lock:
            uid, box.next_uid = box.next_uid, box.next_uid + 1
            box.messages.append((uid, raw if raw is not None else email(to=to, **fields)))
            return uid

    def rebuild(self, address: str = BOT) -> None:
        """What Gmail does when a mailbox is recreated: new UIDVALIDITY, UIDs start over."""
        box = self.box(address)
        with self.lock:
            box.validity += 1
            box.messages, box.next_uid = [], 1

    def mutations(self) -> list[str]:
        """Commands that would change the mailbox. A correct client sends none."""
        return [c for c in self.commands if c.split(" ", 1)[0].upper() in ("STORE", "COPY", "EXPUNGE", "APPEND", "DELETE", "SELECT")
                or " STORE " in c.upper() or "BODY[" in c.upper() and "PEEK" not in c.upper()]

    def __enter__(self):
        for server in (self.imap, self.smtp):
            Thread(target=server.serve_forever, daemon=True).start()
        return self

    def __exit__(self, *exc):
        for server in (self.imap, self.smtp):
            server.shutdown()
            server.server_close()


class Secure(socketserver.StreamRequestHandler):
    def setup(self):
        self.request = self.server.context.wrap_socket(self.request, server_side=True)
        super().setup()

    def handle_error(self):
        pass

    def say(self, line: str) -> None:
        self.wfile.write(line.encode() + b"\r\n")
        self.wfile.flush()

    def line(self) -> str | None:
        data = self.rfile.readline(65536)
        return data.decode(errors="replace").rstrip("\r\n") if data else None

    def handle(self):
        try:
            self.session()
        except (OSError, ssl.SSLError):
            pass


class Imap(Secure):
    def session(self):
        fake: FakeGmail = self.server.fake
        user = box = None
        self.say("* OK Gmail ready")
        while (line := self.line()) is not None:
            tag, _, rest = line.partition(" ")
            command, _, args = rest.partition(" ")
            verb = command.upper()
            fake.commands.append(rest if verb != "LOGIN" else "LOGIN")
            if verb == "CAPABILITY":
                self.say("* CAPABILITY IMAP4rev1")
            elif verb == "LOGIN":
                given = shlex.split(args)
                if len(given) == 2 and fake.accepts("imap", *given):
                    user, box = given[0], fake.box(given[0])
                    fake.logins.append(("imap", *given))
                else:
                    self.say(f"{tag} NO [AUTHENTICATIONFAILED] Invalid credentials (Failure)")
                    continue
            elif user is None:
                self.say(f"{tag} BAD login first")
                continue
            elif verb in ("EXAMINE", "SELECT"):
                fake.reads.append(user)
                with fake.lock:
                    self.say(f"* {len(box.messages)} EXISTS")
                    self.say(f"* OK [UIDVALIDITY {box.validity}] UIDs valid")
                    self.say(f"* OK [UIDNEXT {box.next_uid}] Predicted next UID")
                self.say(f"{tag} OK [{'READ-ONLY' if verb == 'EXAMINE' else 'READ-WRITE'}] INBOX selected")
                continue
            elif verb == "UID":
                self.uid(tag, args, box)
                continue
            elif verb == "LOGOUT":
                self.say("* BYE")
                self.say(f"{tag} OK done")
                return
            elif verb != "NOOP":
                self.say(f"{tag} BAD unsupported")
                continue
            self.say(f"{tag} OK {verb} completed")

    def uid(self, tag: str, args: str, box: Box) -> None:
        fake: FakeGmail = self.server.fake
        action, _, rest = args.partition(" ")
        with fake.lock:
            mailbox = list(box.messages)
        if action.upper() == "SEARCH":
            low, high = (int(n) for n in re.fullmatch(r"UID (\d+):(\d+)", rest).groups())
            self.say("* SEARCH " + " ".join(str(uid) for uid, _ in mailbox if low <= uid <= high))
        elif action.upper() == "FETCH":
            number, _, items = rest.partition(" ")
            found = next(((uid, raw) for uid, raw in mailbox if uid == int(number)), None)
            partial = re.search(r"<0\.(\d+)>", items)
            if found:
                data = found[1][:int(partial.group(1))] if partial else found[1]
                index = mailbox.index(found) + 1
                self.wfile.write(f"* {index} FETCH (UID {found[0]} BODY[]<0> {{{len(data)}}}\r\n".encode() + data + b")\r\n")
                self.wfile.flush()
        else:
            self.say(f"{tag} BAD unsupported")
            return
        self.say(f"{tag} OK UID {action.upper()} completed")


class Smtp(Secure):
    def session(self):
        fake: FakeGmail = self.server.fake
        user, sender, recipients = None, None, []
        self.say("220 smtp.gmail.test ready")
        while (line := self.line()) is not None:
            verb = line.split(" ", 1)[0].upper()
            if verb in ("EHLO", "HELO"):
                self.wfile.write(b"250-smtp.gmail.test\r\n250 AUTH PLAIN\r\n")
                self.wfile.flush()
            elif verb == "AUTH":
                _, mechanism, *encoded = line.split()
                _, name, password = base64.b64decode(encoded[0]).decode().split("\0") if encoded else (0, "", "")
                if mechanism.upper() == "PLAIN" and fake.accepts("smtp", name, password):
                    user = name
                    fake.logins.append(("smtp", name, password))
                    self.say("235 2.7.0 Accepted")
                else:
                    self.say("535-5.7.8 Username and Password not accepted.\r\n535 5.7.8 BadCredentials")
            elif user is None and verb in ("MAIL", "RCPT", "DATA"):
                self.say("530 5.7.0 Authentication Required")
            elif verb == "MAIL":
                fake.attempts += 1
                sender, recipients = re.search(r"<([^>]*)>", line).group(1), []
                self.say("250 OK")
            elif verb == "RCPT":
                if fake.refuse_send:
                    self.say("550 5.1.1 The email account that you tried to reach does not exist")
                else:
                    recipients.append(re.search(r"<([^>]*)>", line).group(1))
                    self.say("250 OK")
            elif verb == "DATA":
                self.say("354 Go ahead")
                body = []
                while (part := self.line()) is not None and part != ".":
                    body.append(part[1:] if part.startswith("..") else part)
                raw = ("\r\n".join(body) + "\r\n").encode()
                with fake.lock:
                    fake.sent.append({"user": user, "from": sender, "to": recipients, "raw": raw,
                                      "message": message_from_bytes(raw, policy=policy.default)})
                self.say("250 2.0.0 OK")
            elif verb == "QUIT":
                self.say("221 Bye")
                return
            else:
                self.say("250 OK")


JOURNEY_PASSWORD = "journeypasswordxx"
JOURNEY_ADDRESS = "journey.bot@gmail.com"
# The second connection, whose app password Google revokes after it is saved.
REVOKED_ADDRESS = "revoked.bot@gmail.com"
REVOKED_PASSWORD = "revokedpasswordxx"


@contextmanager
def simulated_gmail(case: str):
    """The Gmail journey: the API and the worker both reach a local IMAP and SMTP server. Their adapter is the real one.
    The worker is a separate process, so it learns the ports and the certificate from the environment."""
    if case != "E3-F":
        yield None
        return
    with FakeGmail() as fake:
        fake.accounts = {JOURNEY_ADDRESS: JOURNEY_PASSWORD, REVOKED_ADDRESS: REVOKED_PASSWORD}
        # Connecting logs in to IMAP twice (to check it, and to find the end of the inbox) and to SMTP once.
        fake.logins_left = {("imap", REVOKED_ADDRESS): 2, ("smtp", REVOKED_ADDRESS): 1}
        environment = {"ASKBASE_TEST_GMAIL": f"{fake.imap_port},{fake.smtp_port},{certificate()[0]}"}
        with patch.dict(os.environ, environment), patch("app.composition.channel_adapters", lambda: {"gmail": fake.adapter()}):
            yield fake


def worker_adapters():
    """In the worker process: the same local servers, so a check can never reach Google."""
    value = os.environ.get("ASKBASE_TEST_GMAIL")
    if not value:
        return None
    imap, smtp, cafile = value.split(",")
    context = ssl.create_default_context(cafile=cafile)
    return lambda: {"gmail": GmailAdapter("127.0.0.1", int(imap), "127.0.0.1", int(smtp), context, timeout=5)}


def check_gmail(engine: Engine, fake: FakeGmail) -> None:
    """The journey connected, tested, toggled and removed Gmail twice. It never received or sent a message, and the
    second app password was refused after it was saved."""
    assert not fake.sent and not fake.mutations()
    assert {user for _, user, _ in fake.logins} <= {JOURNEY_ADDRESS, REVOKED_ADDRESS}
    assert {user for _, user, _ in fake.logins if user == JOURNEY_ADDRESS} == {JOURNEY_ADDRESS}
    with engine.connect() as db:
        (enabled, config, secret, state), = db.execute(text(
            "select enabled, config, secret, state from channels where kind = 'gmail'")).all()
        assert (db.execute(text("select count(*) from channel_deliveries")).scalar_one(),
                db.execute(text("select count(*) from visitor_exchanges")).scalar_one()) == (0, 0)
    assert enabled is True and config == {"address": REVOKED_ADDRESS, "allowed_users": ["ann@example.com", "@example.org"]}
    assert state["last_error"].startswith("Gmail rejected the address or app password")
    for sentinel in (JOURNEY_PASSWORD, REVOKED_PASSWORD, REVOKED_ADDRESS):
        assert sentinel not in secret
