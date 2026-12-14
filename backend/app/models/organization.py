from sqlalchemy import CheckConstraint, ForeignKey, Integer, Text
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base


class Organization(Base):
    __tablename__ = "organizations"
    id: Mapped[str] = mapped_column(Text, primary_key=True)
    name: Mapped[str] = mapped_column(Text)
    last_release_number: Mapped[int] = mapped_column(Integer, server_default="0")
    created_at: Mapped[str] = mapped_column(Text)
    updated_at: Mapped[str] = mapped_column(Text)


class OrganizationSettings(Base):
    __tablename__ = "organization_settings"
    __table_args__ = (
        CheckConstraint("chunk_size >= 200 AND chunk_size <= 8000"),
        CheckConstraint("chunk_overlap >= 0 AND chunk_overlap < chunk_size"),
    )
    org_id: Mapped[str] = mapped_column(Text, ForeignKey("organizations.id"), primary_key=True)
    provider: Mapped[str] = mapped_column(Text, default="openrouter")
    chat_model: Mapped[str | None] = mapped_column(Text)
    embedding_model: Mapped[str] = mapped_column(Text)
    chunk_size: Mapped[int] = mapped_column(Integer)
    chunk_overlap: Mapped[int] = mapped_column(Integer)
    updated_at: Mapped[str] = mapped_column(Text)


class ProviderCredential(Base):
    __tablename__ = "provider_credentials"
    __table_args__ = (CheckConstraint("provider IN ('openrouter', 'openai')"),)
    org_id: Mapped[str] = mapped_column(Text, ForeignKey("organizations.id"), primary_key=True)
    provider: Mapped[str] = mapped_column(Text, primary_key=True)
    encrypted_key: Mapped[str] = mapped_column(Text)
