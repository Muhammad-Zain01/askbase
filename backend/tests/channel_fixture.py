"""A push channel for tests: a fake adapter and rows of the `slack` kind, whose config holds the allow list.
The fake is never registered by the application."""
import json
from threading import Lock

from app.channels.adapter import Inbound
from app.repositories.base import utc_now


class FakeAdapter:
    """Records every reply. `outcome` can raise, to behave like a provider that refuses or a process that dies."""

    def __init__(self):
        self.sent: list[tuple[dict, str, str]] = []
        self.attempts = 0
        self.outcome = None
        self.lock = Lock()

    def send(self, credentials: dict, thread_key: str, text: str, reply: dict | None = None) -> None:
        with self.lock:
            self.attempts += 1
        if self.outcome is not None:
            raise self.outcome
        with self.lock:
            self.sent.append((credentials, thread_key, text))


def restart_worker(deliveries, org_id: str) -> None:
    """What a new worker does first: everything still in flight was left by the one before it."""
    deliveries.started_at = utc_now()
    deliveries.recover(org_id)


def inbound(external_id="E1", *, sender="U1", thread="T1", text="How long?", bot=False) -> Inbound:
    return Inbound(external_id=external_id, thread_key=thread, sender=sender, text=text, bot=bot)


def add_channel(database, providers, org_id: str, *, name="Slack", allowed=("U1",), enabled=True,
                secret: dict | None = None, kind="slack") -> str:
    """A row of the test-only kind, returning its id. `providers` encrypts the secret as the application does."""
    encrypted = providers.encrypt(json.dumps(secret)) if secret else None
    channel_id = f"channel-{org_id}-{name}"
    with database() as db:
        db.execute("""
            insert into channels (id, org_id, kind, name, enabled, config, secret, state, updated_at)
            values (%s, %s, %s, %s, %s, %s::json, %s, '{}'::json, 't')
        """, (channel_id, org_id, kind, name, enabled, json.dumps({"allowed_users": list(allowed)}), encrypted))
    return channel_id
