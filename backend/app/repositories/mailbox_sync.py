"""Durable mailbox cursors; all changes use the caller's UnitOfWork."""
from sqlalchemy import select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.orm_models import MailboxSyncState


class MailboxSyncRepository:
    def __init__(self, session: AsyncSession):
        self._session = session

    async def get_or_create_locked(self, *, mailbox_key: str, folder: str, uidvalidity: int) -> MailboxSyncState:
        await self._session.execute(insert(MailboxSyncState).values(
            mailbox_key=mailbox_key, folder=folder, uidvalidity=uidvalidity,
        ).on_conflict_do_nothing())
        return await self._session.scalar(select(MailboxSyncState).where(
            MailboxSyncState.mailbox_key == mailbox_key, MailboxSyncState.folder == folder,
        ).with_for_update().execution_options(populate_existing=True))
