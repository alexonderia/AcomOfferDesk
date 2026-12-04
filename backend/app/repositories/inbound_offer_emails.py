from sqlalchemy import select, text
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.orm_models import InboundOfferEmail


class InboundOfferEmailRepository:
    """Idempotency and source evidence for automatic email imports."""

    def __init__(self, session: AsyncSession):
        self._session = session

    async def lock(self, message_id: str) -> None:
        await self._session.execute(
            text("SELECT pg_advisory_xact_lock(hashtext(:key))"),
            {"key": f"inbound-offer-email:{message_id}"},
        )

    async def exists(self, message_id: str) -> bool:
        return await self._session.scalar(
            select(InboundOfferEmail.message_id).where(InboundOfferEmail.message_id == message_id)
        ) is not None

    async def record(self, *, message_id: str, offer_id: int, sender_email: str, body: str) -> None:
        self._session.add(InboundOfferEmail(
            message_id=message_id, offer_id=offer_id, sender_email=sender_email, body=body,
        ))
