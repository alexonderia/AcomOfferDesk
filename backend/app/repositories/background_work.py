from __future__ import annotations

from datetime import datetime, timedelta, timezone

from sqlalchemy import func, select, text
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.background_work import NotificationInbox, NotificationOutbox
from shared.process_notifications import ProcessNotificationEvent


class BackgroundWorkRepository:
    def __init__(self, session: AsyncSession):
        self._session = session

    async def record_events(self, events: list[ProcessNotificationEvent]) -> None:
        for event in events:
            await self._session.execute(insert(NotificationOutbox).values(
                event_id=event.event_id, payload=event.to_payload(),
            ).on_conflict_do_nothing(index_elements=[NotificationOutbox.event_id]))

    async def claim_event(self, *, consumer: str, event_key: str) -> bool:
        result = await self._session.execute(insert(NotificationInbox).values(
            consumer=consumer, event_key=event_key,
        ).on_conflict_do_nothing().returning(NotificationInbox.event_key))
        return result.scalar_one_or_none() is not None

    async def lock_key(self, key: str) -> None:
        await self._session.execute(text("SELECT pg_advisory_xact_lock(hashtextextended(:key, 0))"), {"key": key})

    async def lock_next_outbox(self) -> NotificationOutbox | None:
        result = await self._session.execute(select(NotificationOutbox).where(
            NotificationOutbox.published_at.is_(None), NotificationOutbox.failed_at.is_(None),
            NotificationOutbox.available_at <= func.now(),
        ).order_by(NotificationOutbox.created_at, NotificationOutbox.event_id).with_for_update(skip_locked=True).limit(1))
        return result.scalar_one_or_none()

    async def outbox_status(self) -> dict:
        result = await self._session.execute(select(
            func.count().filter(NotificationOutbox.published_at.is_(None), NotificationOutbox.failed_at.is_(None)),
            func.min(NotificationOutbox.created_at).filter(NotificationOutbox.published_at.is_(None), NotificationOutbox.failed_at.is_(None)),
            func.count().filter(NotificationOutbox.failed_at.is_not(None)),
        ))
        pending, oldest, failed = result.one()
        return {"pending": pending, "oldest_created_at": oldest.isoformat() if oldest else None, "failed": failed}


def postpone_work(item, *, error: Exception, max_attempts: int = 20) -> None:
    item.attempts += 1
    item.last_error_code = type(error).__name__[:100]
    now = datetime.now(timezone.utc)
    if item.attempts >= max_attempts:
        item.failed_at = now
    else:
        item.available_at = now + timedelta(seconds=min(3600, 2 ** min(item.attempts, 12)))
