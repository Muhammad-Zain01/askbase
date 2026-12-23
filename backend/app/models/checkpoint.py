"""LangGraph's own tables for the progress of an answer, exactly as `langgraph-checkpoint-postgres` reads and writes them.
They have no organization column: every thread id starts with one, and only `CheckpointRepository` builds thread ids or
opens these tables. A package upgrade that changes them needs a new revision, which `test_checkpoints.py` checks."""
from sqlalchemy import Column, Index, Integer, LargeBinary, Table, Text
from sqlalchemy.dialects.postgresql import JSONB

from app.db.base import Base


def _key(name):
    return Column(name, Text, primary_key=True)


_namespace = {"server_default": "", "primary_key": True}

checkpoint_migrations = Table(
    "checkpoint_migrations", Base.metadata, Column("v", Integer, primary_key=True, autoincrement=False))
checkpoints = Table(
    "checkpoints", Base.metadata, _key("thread_id"), Column("checkpoint_ns", Text, **_namespace), _key("checkpoint_id"),
    Column("parent_checkpoint_id", Text), Column("type", Text), Column("checkpoint", JSONB, nullable=False),
    Column("metadata", JSONB, nullable=False, server_default="{}"), Index("checkpoints_thread_id_idx", "thread_id"))
checkpoint_blobs = Table(
    "checkpoint_blobs", Base.metadata, _key("thread_id"), Column("checkpoint_ns", Text, **_namespace), _key("channel"),
    _key("version"), Column("type", Text, nullable=False), Column("blob", LargeBinary),
    Index("checkpoint_blobs_thread_id_idx", "thread_id"))
checkpoint_writes = Table(
    "checkpoint_writes", Base.metadata, _key("thread_id"), Column("checkpoint_ns", Text, **_namespace),
    _key("checkpoint_id"), _key("task_id"), Column("idx", Integer, primary_key=True, autoincrement=False),
    Column("channel", Text, nullable=False), Column("type", Text), Column("blob", LargeBinary, nullable=False),
    Column("task_path", Text, nullable=False, server_default=""), Index("checkpoint_writes_thread_id_idx", "thread_id"))

PROGRESS = (checkpoints, checkpoint_blobs, checkpoint_writes)
