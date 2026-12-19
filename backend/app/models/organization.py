from sqlalchemy import JSON, CheckConstraint, ForeignKey, ForeignKeyConstraint, Integer, Text
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base


class Organization(Base):
    __tablename__ = "organizations"
    id: Mapped[str] = mapped_column(Text, primary_key=True)
    name: Mapped[str] = mapped_column(Text)
    last_version_number: Mapped[int] = mapped_column(Integer, server_default="0")
    created_at: Mapped[str] = mapped_column(Text)
    updated_at: Mapped[str] = mapped_column(Text)


class OrganizationSettings(Base):
    __tablename__ = "organization_settings"
    __table_args__ = (
        ForeignKeyConstraint(["org_id", "provider", "answer_slot"],
                             ["provider_credentials.org_id", "provider_credentials.provider", "provider_credentials.slot"],
                             name="fk_answer_slot"),
        ForeignKeyConstraint(["org_id", "embedding_provider", "embedding_slot"],
                             ["provider_credentials.org_id", "provider_credentials.provider", "provider_credentials.slot"],
                             name="fk_embedding_slot"),
        CheckConstraint("answer_slot='primary'", name="ck_answer_slot"),
        CheckConstraint("chunk_size >= 200 AND chunk_size <= 8000"),
        CheckConstraint("chunk_overlap >= 0 AND chunk_overlap < chunk_size"),
    )
    org_id: Mapped[str] = mapped_column(Text, ForeignKey("organizations.id"), primary_key=True)
    provider: Mapped[str] = mapped_column(Text)
    answer_slot: Mapped[str] = mapped_column(Text, server_default="primary")
    embedding_profile: Mapped[dict] = mapped_column(JSON)
    previous_index: Mapped[dict | None] = mapped_column(JSON(none_as_null=True))
    embedding_provider: Mapped[str] = mapped_column(Text)
    embedding_slot: Mapped[str] = mapped_column(Text, server_default="primary")
    chat_model: Mapped[str | None] = mapped_column(Text)
    embedding_model: Mapped[str] = mapped_column(Text)
    chunk_size: Mapped[int] = mapped_column(Integer)
    chunk_overlap: Mapped[int] = mapped_column(Integer)
    updated_at: Mapped[str] = mapped_column(Text)


class ProviderCredential(Base):
    __tablename__ = "provider_credentials"
    __table_args__ = (CheckConstraint("slot IN ('primary','embedding')", name="ck_credential_slot"),)
    org_id: Mapped[str] = mapped_column(Text, ForeignKey("organizations.id"), primary_key=True)
    provider: Mapped[str] = mapped_column(Text, primary_key=True)
    slot: Mapped[str] = mapped_column(Text, primary_key=True, server_default="primary")
    encrypted_key: Mapped[str] = mapped_column(Text)
