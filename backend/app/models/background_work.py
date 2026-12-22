"""Persisted work owned by the business database."""
from __future__ import annotations

from datetime import datetime

from sqlalchemy import BigInteger, ForeignKey, Integer, JSON, Text, TIMESTAMP, UniqueConstraint, func
from sqlalchemy.orm import Mapped, mapped_column

from app.models.base import Base


class NotificationOutbox(Base):
    __tablename__ = "notification_outbox"
    event_id: Mapped[str] = mapped_column(Text, primary_key=True)
    payload: Mapped[dict] = mapped_column(JSON, nullable=False)
    created_at: Mapped[datetime] = mapped_column(TIMESTAMP(timezone=True), server_default=func.now())
    available_at: Mapped[datetime] = mapped_column(TIMESTAMP(timezone=True), server_default=func.now())
    attempts: Mapped[int] = mapped_column(Integer, server_default="0")
    published_at: Mapped[datetime | None] = mapped_column(TIMESTAMP(timezone=True))
    failed_at: Mapped[datetime | None] = mapped_column(TIMESTAMP(timezone=True))
    last_error_code: Mapped[str | None] = mapped_column(Text)


class NotificationInbox(Base):
    __tablename__ = "notification_inbox"
    consumer: Mapped[str] = mapped_column(Text, primary_key=True)
    event_key: Mapped[str] = mapped_column(Text, primary_key=True)
    processed_at: Mapped[datetime] = mapped_column(TIMESTAMP(timezone=True), server_default=func.now())


class StorageDeletionTask(Base):
    __tablename__ = "storage_deletion_tasks"
    __table_args__ = (UniqueConstraint("storage_bucket", "storage_key"),)
    id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    storage_object_id: Mapped[int | None] = mapped_column(BigInteger, ForeignKey("storage_objects.id", ondelete="SET NULL"))
    storage_bucket: Mapped[str] = mapped_column(Text)
    storage_key: Mapped[str] = mapped_column(Text)
    content_sha256: Mapped[str] = mapped_column(Text)
    created_at: Mapped[datetime] = mapped_column(TIMESTAMP(timezone=True), server_default=func.now())
    available_at: Mapped[datetime] = mapped_column(TIMESTAMP(timezone=True), server_default=func.now())
    attempts: Mapped[int] = mapped_column(Integer, server_default="0")
    failed_at: Mapped[datetime | None] = mapped_column(TIMESTAMP(timezone=True))
    last_error_code: Mapped[str | None] = mapped_column(Text)
