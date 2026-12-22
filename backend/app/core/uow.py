from __future__ import annotations

from collections.abc import Callable
import logging
from typing import Awaitable

from sqlalchemy.ext.asyncio import AsyncSession

from app.repositories.background_work import BackgroundWorkRepository
from shared.process_notifications import ProcessNotificationEvent
from app.infrastructure.db import SessionLocal
from app.repositories.files import FileRepository
from app.repositories.inbound_offer_emails import InboundOfferEmailRepository
from app.repositories.mailbox_sync import MailboxSyncRepository
from app.repositories.economy_plans import EconomyPlanRepository
from app.repositories.offers import OfferRepository
from app.repositories.company_contacts import CompanyContactRepository
from app.repositories.feedback import FeedBackRepository
from app.repositories.notifications import NotificationRepository
from app.repositories.profiles import ProfileRepository
from app.repositories.requests import RequestRepository
from app.repositories.users import UserRepository
from app.repositories.user_status_periods import UserStatusPeriodRepository
from app.repositories.user_auth_accounts import UserAuthAccountRepository
from app.repositories.user_contact_channels import UserContactChannelRepository
from app.repositories.user_notification_preferences import UserNotificationPreferenceRepository
from app.repositories.units import UnitRepository

logger = logging.getLogger(__name__)


class UnitOfWork:
    def __init__(self, session_factory: Callable[[], AsyncSession] = SessionLocal):
        self._session_factory = session_factory
        self.session: AsyncSession | None = None
        self.users: UserRepository | None = None
        self.profiles: ProfileRepository | None = None
        self.company_contacts: CompanyContactRepository | None = None
        self.requests: RequestRepository | None = None
        self.files: FileRepository | None = None
        self.offers: OfferRepository | None = None
        self.inbound_offer_emails: InboundOfferEmailRepository | None = None
        self.mailbox_sync: MailboxSyncRepository | None = None
        self.feedback: FeedBackRepository | None = None
        self.notifications: NotificationRepository | None = None
        self.user_status_periods: UserStatusPeriodRepository | None = None
        self.user_auth_accounts: UserAuthAccountRepository | None = None
        self.user_contact_channels: UserContactChannelRepository | None = None
        self.user_notification_preferences: UserNotificationPreferenceRepository | None = None
        self.economy_plans: EconomyPlanRepository | None = None
        self.units: UnitRepository | None = None
        self._after_commit_hooks: list[Callable[[], Awaitable[None]]] = []
        self.background_work: BackgroundWorkRepository | None = None
        self._process_events: list[ProcessNotificationEvent] = []

    async def __aenter__(self) -> "UnitOfWork":
        self.session = self._session_factory()
        await self.session.begin()
        self.users = UserRepository(self.session)
        self.profiles = ProfileRepository(self.session)
        self.company_contacts = CompanyContactRepository(self.session)
        self.requests = RequestRepository(self.session)
        self.files = FileRepository(self.session)
        self.offers = OfferRepository(self.session)
        self.inbound_offer_emails = InboundOfferEmailRepository(self.session)
        self.mailbox_sync = MailboxSyncRepository(self.session)
        self.feedback = FeedBackRepository(self.session)
        self.notifications = NotificationRepository(self.session)
        self.user_status_periods = UserStatusPeriodRepository(self.session)
        self.user_auth_accounts = UserAuthAccountRepository(self.session)
        self.user_contact_channels = UserContactChannelRepository(self.session)
        self.user_notification_preferences = UserNotificationPreferenceRepository(self.session)
        self.economy_plans = EconomyPlanRepository(self.session)
        self.units = UnitRepository(self.session)
        self.background_work = BackgroundWorkRepository(self.session)
        self._process_events = []
        self._after_commit_hooks = []
        return self

    async def __aexit__(self, exc_type, exc, tb) -> None:
        if not self.session:
            return
        try:
            if exc:
                await self.session.rollback()
            else:
                if self._process_events:
                    await self.background_work.record_events(self._process_events)
                await self.session.commit()
                for hook in self._after_commit_hooks:
                    try:
                        await hook()
                    except Exception:
                        logger.exception("After-commit hook failed")
        finally:
            await self.session.close()
            self.session = None
            self._after_commit_hooks = []
            self._process_events = []

    def record_process_event(self, event: ProcessNotificationEvent) -> None:
        if self.session is None:
            raise RuntimeError("Process events require an active UnitOfWork")
        self._process_events.append(event)

    def add_after_commit_hook(self, hook: Callable[[], Awaitable[None]]) -> None:
        self._after_commit_hooks.append(hook)
