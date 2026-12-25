"""Local provider endpoints shared by the journey server and its spawned Celery worker."""
import os
from contextlib import contextmanager
from functools import partial
from unittest.mock import patch

from sqlalchemy import text

from app.channels.slack import SlackAdapter
from app.channels.telegram import TelegramAdapter
from app.workers.worker import poll_chats, poll_mailboxes
from gmail_fixture import ANN, JOURNEY_ADDRESS, simulated_gmail, worker_adapters
from slack_fixture import FakeSlack, JOURNEY_TOKEN
from telegram_fixture import ANN as TELEGRAM_ANN, JOURNEY_TOKEN as TELEGRAM_TOKEN, FakeTelegram

from whatsapp_fixture import ANN as WHATSAPP_ANN, push_whatsapp, worker_whatsapp


@contextmanager
def push_servers():
    with simulated_gmail("E3-F") as gmail, FakeSlack() as slack, FakeTelegram() as telegram, push_whatsapp() as whatsapp:
        slack.valid = {JOURNEY_TOKEN}
        telegram.bots = {TELEGRAM_TOKEN: {"id": 123456789, "username": "journey_bot", "first_name": "Journey"}}
        telegram.hold = 0.5
        adapter, bot = gmail.adapter(), TelegramAdapter(api_url=telegram.url)
        fetch, read = adapter.fetch, bot.fetch

        def arrive_after_connect(credentials, cursor):
            batch = fetch(credentials, cursor)
            if cursor is None:
                gmail.deliver(to=JOURNEY_ADDRESS)
            return batch

        def write_after_connect(credentials, cursor):
            batch = read(credentials, cursor)
            if cursor is None:
                telegram.deliver(bot=123456789)
            return batch

        with (patch.object(adapter, "fetch", arrive_after_connect), patch.object(bot, "fetch", write_after_connect),
              patch.dict(os.environ, ASKBASE_TEST_SLACK=slack.url, ASKBASE_TEST_TELEGRAM=telegram.url),
              patch("app.composition.channel_adapters", lambda: {
                  "slack": SlackAdapter(api_url=slack.url), "gmail": adapter, "telegram": bot, "whatsapp": worker_whatsapp()})):
            yield slack, gmail, telegram, whatsapp


@contextmanager
def push_worker():
    url, bots = os.environ["ASKBASE_TEST_SLACK"], os.environ["ASKBASE_TEST_TELEGRAM"]
    mail = worker_adapters()
    assert url.startswith("http://127.0.0.1:") and bots.startswith("http://127.0.0.1:") and mail
    with (patch("app.composition.channel_adapters", lambda: {
              **mail(), "slack": SlackAdapter(api_url=url), "telegram": TelegramAdapter(api_url=bots),
              "whatsapp": worker_whatsapp()}),
          patch("app.tools.outbound.public_addresses", return_value=["127.0.0.1"]),
          patch("app.workers.worker.poll_mailboxes", partial(poll_mailboxes, seconds=0.3)),
          patch("app.workers.worker.poll_chats", partial(poll_chats, seconds=0.3))):
        yield


def check_push(engine, slack, gmail, telegram, whatsapp):
    post, = slack.posts()
    assert post["channel"] == "D0001" and "30 days" in post["text"]
    sent, = gmail.sent
    assert sent["to"] == [ANN] and sent["user"] == JOURNEY_ADDRESS and not gmail.mutations()
    assert "30 days" in sent["message"].get_content() and sent["message"]["In-Reply-To"] == "<m1@example.com>"
    message, = telegram.calls("sendMessage")
    assert message["chat_id"] == TELEGRAM_ANN and "30 days" in message["text"] and telegram.calls("sendChatAction")
    reply, = whatsapp.sent()
    assert reply["to"] == WHATSAPP_ANN and "30 days" in reply["text"]["body"] and whatsapp.typed()
    with engine.connect() as db:
        org = db.execute(text("select id from organizations where name = 'Workspace A'")).scalar_one()
        rows = db.execute(text("""
            select e.channel_kind, e.version, d.status from channel_deliveries d
            join visitor_exchanges e on e.org_id=d.org_id and e.id=d.exchange_id and e.channel_id=d.channel_id
            where d.org_id=:org order by e.channel_kind
        """), {"org": org}).all()
        assert rows == [("gmail", 1, "sent"), ("slack", 1, "sent"), ("telegram", 1, "sent"), ("whatsapp", 1, "sent")]
