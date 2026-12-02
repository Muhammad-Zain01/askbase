from sqlalchemy import CheckConstraint, Integer, Text
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base


class AppSettings(Base):
    __tablename__ = "app_settings"
    __table_args__ = (
        CheckConstraint("id = 1"),
        CheckConstraint("chunk_size >= 200 AND chunk_size <= 8000"),
        CheckConstraint("chunk_overlap >= 0 AND chunk_overlap < chunk_size"),
    )
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    chat_model: Mapped[str | None] = mapped_column(Text)
    chunk_size: Mapped[int] = mapped_column(Integer)
    chunk_overlap: Mapped[int] = mapped_column(Integer)
    updated_at: Mapped[str] = mapped_column(Text)
