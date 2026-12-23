"""The saved progress of an answer to a channel message, so a crash does not lose its finished steps."""
from contextlib import asynccontextmanager

from langgraph.checkpoint.postgres.aio import AsyncPostgresSaver
from langgraph.checkpoint.serde.jsonplus import JsonPlusSerializer
from psycopg import AsyncConnection
from psycopg.rows import dict_row
from sqlalchemy import delete, exists

from app.models.channel import ChannelDelivery
from app.models.checkpoint import PROGRESS
from app.repositories.base import OrgRepository


class CheckpointRepository(OrgRepository):
    """The only code that opens LangGraph's tables. They hold the message, tool results and the model's replies, so each
    thread belongs to one received message of one organization and is deleted once that message is settled."""

    @staticmethod
    def thread(org_id: str, delivery_id: str) -> str:
        return f"{org_id}:{delivery_id}"

    @asynccontextmanager
    async def open(self):
        """A saver for one answer. Every answer runs in an event loop of its own, and an async connection cannot leave
        the loop it was opened in, so there is no pool to share."""
        url = self.engine.url.set(drivername="postgresql").render_as_string(hide_password=False)
        async with await AsyncConnection.connect(
            url, autocommit=True, prepare_threshold=0, row_factory=dict_row, connect_timeout=10,
        ) as connection:
            # Only the types an answer is made of can be rebuilt from what was saved.
            yield AsyncPostgresSaver(connection, serde=JsonPlusSerializer(allowed_msgpack_modules=None))

    def delete(self, org_id: str, delivery_id: str) -> None:
        with self.write() as session:
            for table in PROGRESS:
                session.execute(delete(table).where(table.c.thread_id == self.thread(org_id, delivery_id)))

    def purge(self, org_id: str) -> None:
        """Deletes what a crash or a removed channel left: progress of messages nobody will answer any more."""
        with self.write() as session:
            for table in PROGRESS:
                waiting = exists().where(
                    ChannelDelivery.org_id == org_id, ChannelDelivery.status.in_(("queued", "answering")),
                    table.c.thread_id == org_id + ":" + ChannelDelivery.id)
                session.execute(delete(table).where(table.c.thread_id.startswith(org_id + ":", autoescape=True), ~waiting))
