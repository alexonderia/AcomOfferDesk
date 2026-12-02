from __future__ import annotations
from typing import Awaitable, Callable
from app.core.config import settings
from app.domain.exceptions import Conflict, Forbidden, NotFound
from app.domain.policies import CurrentUser, UserPolicy
from app.models.orm_models import User
from app.repositories.profiles import ProfileRepository
from app.repositories.requests import RequestRepository
from app.repositories.offers import OfferRepository
from app.repositories.user_auth_accounts import UserAuthAccountRepository
from app.repositories.units import UnitRepository
from app.repositories.users import UserRepository
from app.services.contractor_email_notifications import notify_contractor_status_changed_email
from app.infrastructure.notification_publisher import publish_process_notification_event
from app.services.unit_hierarchy import UnitHierarchyService
from app.services.user_notification_preferences import UserNotificationPreferencesService
from shared.process_notifications import ProcessNotificationEvent, build_process_notification_event
from app.domain.user_models import UserStatusUpdateResult
from app.services.user_rules import _is_descendant_user, _normalize_notification_email


class UserStatusService:
    VALID_USER_STATUSES = {"active", "inactive", "review", "blacklist"}

    def __init__(
        self,
        users: UserRepository,
        profiles: ProfileRepository,
        user_auth_accounts: UserAuthAccountRepository | None = None,
        user_contact_channels=None,
        notification_preferences: UserNotificationPreferencesService | None = None,
        after_commit_hook_registrar: Callable[[Callable[[], Awaitable[None]]], None] | None = None,
        process_event_publisher: Callable[[ProcessNotificationEvent], Awaitable[bool]] | None = None,
        process_event_recorder: Callable[[ProcessNotificationEvent], None] | None = None,
        units: UnitRepository | None = None,
        requests: RequestRepository | None = None,
        offers: OfferRepository | None = None,
    ):
        self._users = users
        self._profiles = profiles
        self._user_auth_accounts = user_auth_accounts
        self._user_contact_channels = user_contact_channels
        self._notification_preferences = notification_preferences
        self._after_commit_hook_registrar = after_commit_hook_registrar
        self._process_event_publisher = process_event_publisher or publish_process_notification_event
        self._process_event_recorder = process_event_recorder
        self._units = units
        self._requests = requests
        self._offers = offers

    async def _handle_blocked_profile(self, *, current_user: CurrentUser, user: User) -> None:
        if self._requests is None:
            return
        if user.id_role == settings.contractor_role_id:
            if self._offers is None:
                raise RuntimeError("Contractor status changes require offer repository")
            offers = await self._offers.list_accepted_for_contractor(user_id=user.id)
            for offer in offers:
                await self._requests.lock_offer_lifecycle(request_id=offer.id_request)
                request = await self._requests.get_by_id(request_id=offer.id_request)
                if request is None or request.status not in {"open", "review"}:
                    continue
                offer = await self._offers.get_by_id(offer_id=offer.id)
                if offer is None or offer.status != "accepted":
                    continue
                await self._offers.update_status(offer=offer, status="rejected")
                self._schedule_process_notification_event(build_process_notification_event(
                    event_type="offer.status_changed",
                    actor_user_id=current_user.user_id,
                    entity_type="offer", entity_id=offer.id,
                    request_id=request.id, offer_id=offer.id,
                    payload={
                        "recipient_user_ids": [request.id_user],
                        "old_status": "accepted", "new_status": "rejected",
                        "reason": "contractor_unavailable", "contractor_status": user.status,
                    },
                ))
            return

        requests = await self._requests.list_in_progress_requests_by_owner_ids(owner_ids=[user.id])
        if not requests:
            return
        managers = await UnitHierarchyService(self._users).get_user_managers(user_id=user.id)
        recipients = sorted({manager.user_id for manager in managers if manager.status == "active"})
        for request in requests:
            self._schedule_process_notification_event(build_process_notification_event(
                event_type="system.warning", actor_user_id=current_user.user_id,
                entity_type="request", entity_id=request.id, request_id=request.id,
                payload={
                    "recipient_user_ids": recipients,
                    "title": "Заявка требует распределения",
                    "body": f"Заявка №{request.id} стала нераспределённой: ответственный сотрудник "
                            + ("в чёрном списке." if user.status == "blacklist" else "неактивен."),
                    "link_url": f"/requests/{request.id}",
                    "request_id": request.id, "previous_owner_user_id": user.id,
                    "reason": "owner_unavailable", "owner_status": user.status,
                },
            ))

    def _schedule_process_notification_event(self, event: ProcessNotificationEvent) -> bool:
        if self._process_event_recorder is not None:
            self._process_event_recorder(event)
            return True
        if self._after_commit_hook_registrar is None:
            return False
        self._after_commit_hook_registrar(
            lambda: self._process_event_publisher(event)
        )
        return True

    async def update_statuses(
        self,
        *,
        current_user: CurrentUser,
        user_id: str,
        user_status: str,
        contractor_only: bool = False,
    ) -> UserStatusUpdateResult:
        if contractor_only:
            UserPolicy.ensure_can_update_contractor_profile_status(current_user)
        else:
            UserPolicy.ensure_can_update_user_status(current_user)

        if user_status not in self.VALID_USER_STATUSES:
            raise Conflict("Неподдерживаемое значение users.status")

        if self._requests is not None:
            await self._users.lock_status_change(user_id=user_id)
        user = await self._users.get_by_id(user_id)
        if user is None:
            raise NotFound("Пользователь не найден")

        if not contractor_only and self._units is not None and not await UnitHierarchyService(self._users).can_view_user(current_user=current_user, target_user_id=user.id):
            raise Forbidden("Пользователь находится вне разрешённой области")
        if contractor_only:
            if user.id_role != settings.contractor_role_id:
                raise Forbidden("Изменение статуса доступно только для контрагентов")
        elif current_user.role_id in {
            settings.project_manager_role_id,
            settings.lead_economist_role_id,
            settings.economist_role_id,
        }:
            if not UserPolicy.can_manage_subordinate_role(
                current_role_id=current_user.role_id,
                target_role_id=user.id_role,
            ):
                raise Forbidden("Вы можете обновлять статус только для разрешенных ролей подчиненных")
            if user.id == current_user.user_id:
                raise Forbidden("Вы можете обновлять статус только своих подчиненных")
            is_subordinate = await _is_descendant_user(
                self._users,
                ancestor_user_id=current_user.user_id,
                target_user_id=user.id,
            )
            if not is_subordinate:
                raise Forbidden("Вы можете обновлять статус только своих подчиненных")

        old_status = user.status
        if old_status == "review" and user_status == "active":
            UserPolicy.ensure_can_approve_registration(current_user)
            channel = None
            if self._user_contact_channels is not None:
                channel = await self._user_contact_channels.get_primary_by_type(
                    user_id=user.id,
                    channel_type="email",
                )
            if channel is None or not channel.is_verified:
                raise Conflict("Нельзя подтвердить регистрацию до подтверждения email")
        status_changed = old_status != user_status
        await self._users.update_status(user, user_status)
        if status_changed and user_status in {"inactive", "blacklist"}:
            await self._handle_blocked_profile(current_user=current_user, user=user)

        result = UserStatusUpdateResult(
            user_id=user.id,
            user_status=user.status,
        )

        notify_email: str | None = None
        contractor_email_notification_queued = False
        contractor_email_notification_reason: str | None = None
        if user.id_role == settings.contractor_role_id:
            profile = await self._profiles.get_by_id(user.id)
            notify_email = _normalize_notification_email(profile.mail if profile is not None else None)

        if status_changed and user.id_role == settings.contractor_role_id:
            if notify_email is None:
                contractor_email_notification_reason = "missing_email"
            else:
                email_system_enabled = True
                if self._notification_preferences is not None:
                    email_system_enabled = await self._notification_preferences.is_channel_enabled(
                        user_id=user.id,
                        channel_type="email",
                        notification_type="system",
                    )
                if not email_system_enabled:
                    contractor_email_notification_reason = "disabled_by_user"
                else:
                    contractor_email_notification_queued = await notify_contractor_status_changed_email(
                        to_email=notify_email,
                        user_status=user.status,
                        recipient_user_id=user.id,
                        initiator_user_id=current_user.user_id,
                    )
                    if not contractor_email_notification_queued:
                        contractor_email_notification_reason = "status_not_supported_for_email"

        if status_changed:
            event = build_process_notification_event(
                event_type="user.status_changed",
                actor_user_id=current_user.user_id,
                entity_type="user",
                entity_id=user.id,
                dedupe_key=f"user.status_changed:{user.id}:{old_status}:{user.status}",
                payload={
                    "target_user_id": user.id,
                    "old_status": old_status,
                    "new_status": user.status,
                    "target_role": user.id_role,
                    "target_is_contractor": user.id_role == settings.contractor_role_id,
                    "target_user_email": notify_email,
                    "actor_user_id": current_user.user_id,
                    "email_notification_queued": contractor_email_notification_queued,
                    "email_notification_reason": contractor_email_notification_reason,
                },
            )
            self._schedule_process_notification_event(event)
            # user.status_changed already notifies admins about the transition to
            # "review" with full context (who changed, old→new).  Firing a second
            # user.review_required event from this code path would produce a
            # duplicate ping for the same admin recipients.  New-registration
            # paths call registration_admin_notify which issues user.review_required
            # independently and is NOT suppressed here.

        return result
