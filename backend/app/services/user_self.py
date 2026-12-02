from __future__ import annotations
from datetime import datetime
from app.core.config import settings
from app.domain.authorization import has_permission
from app.domain.exceptions import Conflict, Forbidden, NotFound
from app.domain.permissions import PermissionCodes
from app.domain.policies import CurrentUser, UserPolicy
from app.models.orm_models import CompanyContact, Profile, User, UserStatusPeriod
from app.repositories.company_contacts import CompanyContactRepository
from app.repositories.profiles import ProfileRepository
from app.repositories.user_auth_accounts import UserAuthAccountRepository
from app.repositories.user_status_periods import UserStatusPeriodRepository
from app.repositories.users import UserRepository
from app.infrastructure.iam_client import IamClient
from app.services.user_rules import PLACEHOLDER_TEXT, SUBORDINATE_PROFILE_ROLE_IDS, _is_descendant_user, _normalize_db_timestamp


class UserSelfService:
    VALID_UNAVAILABILITY_STATUSES = {"sick", "vacation", "fired", "maternity", "business_trip", "unavailable"}

    def __init__(
        self,
        users: UserRepository,
        profiles: ProfileRepository,
        company_contacts: CompanyContactRepository,
        user_status_periods: UserStatusPeriodRepository,
        user_auth_accounts: UserAuthAccountRepository | None = None,
        user_contact_channels=None,
    ):
        self._users = users
        self._profiles = profiles
        self._company_contacts = company_contacts
        self._user_status_periods = user_status_periods
        self._user_auth_accounts = user_auth_accounts
        self._user_contact_channels = user_contact_channels

    async def _ensure_accessible_subordinate(
        self,
        *,
        current_user: CurrentUser,
        subordinate: User,
    ) -> None:
        if subordinate.id_role not in SUBORDINATE_PROFILE_ROLE_IDS:
            raise Conflict("Данными подчиненного можно управлять только для разрешенных ролей подчиненных")
        if not UserPolicy.can_manage_subordinate_role(
            current_role_id=current_user.role_id,
            target_role_id=subordinate.id_role,
        ):
            raise Conflict("Данными подчиненного можно управлять только для разрешенных ролей подчиненных")
        if subordinate.id == current_user.user_id:
            raise Forbidden("Вы можете управлять данными только своих подчиненных")
        if has_permission(current_user, PermissionCodes.UNAVAILABILITY_MANAGE_ALL):
            return
        is_subordinate = await _is_descendant_user(
            self._users,
            ancestor_user_id=current_user.user_id,
            target_user_id=subordinate.id,
        )
        if not is_subordinate:
            raise Forbidden("Вы можете управлять данными только своих подчиненных")

    async def _ensure_no_period_overlap(
        self,
        *,
        user_id: str,
        started_at: datetime,
        ended_at: datetime,
    ) -> None:
        overlapping = await self._user_status_periods.get_overlapping_for_user(
            user_id=user_id,
            started_at=started_at,
            ended_at=ended_at,
        )
        if overlapping is not None:
            raise Conflict(
                "У пользователя уже есть период недоступности в этом диапазоне времени "
                f"{overlapping.started_at.isoformat()} - {overlapping.ended_at.isoformat()}"
            )

        existing_periods = await self._user_status_periods.list_for_user(user_id=user_id)
        new_start_date = started_at.date()
        new_end_date = ended_at.date()
        for period in existing_periods:
            period_start_date = period.started_at.date()
            period_end_date = period.ended_at.date()
            has_date_overlap = period_start_date <= new_end_date and period_end_date >= new_start_date
            if has_date_overlap:
                raise Conflict(
                    "У пользователя уже есть период недоступности в этом диапазоне времени "
                    f"{period.started_at.isoformat()} - {period.ended_at.isoformat()}"
                )

    async def _apply_my_profile_update(
        self,
        *,
        user_id: str,
        full_name: str | None,
        phone: str | None,
        mail: str | None,
    ) -> None:
        profile = await self._profiles.get_by_id(user_id)
        if profile is None:
            profile = Profile(
                id=user_id,
                full_name=full_name or "Не указано",
                phone=phone or "Не указано",
                mail=mail or "Не указано",
            )
            await self._profiles.add(profile)
        else:
            if full_name is not None:
                profile.full_name = full_name
            if phone is not None:
                profile.phone = phone
            if mail is not None:
                profile.mail = mail
        if mail is not None and self._user_contact_channels is not None:
            normalized_mail = mail.strip().lower()
            if normalized_mail and normalized_mail not in {"не указано", "none", "null"}:
                await self._user_contact_channels.upsert_channel(
                    user_id=user_id,
                    channel_type="email",
                    channel_value=normalized_mail,
                    is_verified=False,
                    is_primary=True,
                )


    async def update_my_profile(
        self,
        current_user: CurrentUser,
        *,
        full_name: str | None,
        phone: str | None,
        mail: str | None,
    ) -> None:
        UserPolicy.ensure_can_manage_own_profile(current_user)
        await self._apply_my_profile_update(
            user_id=current_user.user_id,
            full_name=full_name,
            phone=phone,
            mail=mail,
        )

    async def update_my_profile_for_review_onboarding(
        self,
        current_user: CurrentUser,
        *,
        full_name: str | None,
        phone: str | None,
        mail: str | None,
    ) -> None:
        UserPolicy.ensure_can_manage_review_onboarding(current_user)
        previous_email = None
        if mail is not None and self._user_contact_channels is not None:
            channel = await self._user_contact_channels.get_primary_by_type(
                user_id=current_user.user_id,
                channel_type="email",
            )
            if channel is not None:
                previous_email = (channel.channel_value or "").strip().lower()
        await self._apply_my_profile_update(
            user_id=current_user.user_id,
            full_name=full_name,
            phone=phone,
            mail=mail,
        )
        if current_user.onboarding_state == "first_login":
            await IamClient().complete_required_action(account_id=current_user.iam_account_id)
            normalized_mail = (mail or "").strip().lower()
            if (
                settings.email_enabled and normalized_mail
                and normalized_mail not in {"не указано", "none", "null"}
                and normalized_mail != previous_email
            ):
                from app.services.email_verification import EmailVerificationService, PROFILE_CHANGE_PURPOSE

                await EmailVerificationService(
                    self._profiles,
                    self._user_contact_channels,
                    user_auth_accounts=self._user_auth_accounts,
                ).request_profile_verification(
                    user_id=current_user.user_id,
                    email=normalized_mail,
                    purpose=PROFILE_CHANGE_PURPOSE,
                    account_id=current_user.iam_account_id,
                )

    async def _apply_my_company_contacts_update(
        self,
        *,
        user_id: str,
        company_name: str | None,
        inn: str | None,
        company_phone: str | None,
        company_mail: str | None,
        address: str | None,
        note: str | None,
    ) -> None:
        company_contacts = await self._company_contacts.get_by_id(user_id)
        if company_contacts is None:
            if company_name is None or inn is None:
                raise NotFound("Контакты компании не найдены")
            await self._company_contacts.add(
                CompanyContact(
                    id=user_id,
                    company_name=company_name,
                    inn=inn,
                    phone=company_phone or PLACEHOLDER_TEXT,
                    mail=company_mail or PLACEHOLDER_TEXT,
                    address=address or PLACEHOLDER_TEXT,
                    note=note or PLACEHOLDER_TEXT,
                )
            )
            return

        if company_name is not None:
            company_contacts.company_name = company_name
        if inn is not None:
            company_contacts.inn = inn
        if company_phone is not None:
            company_contacts.phone = company_phone
        if company_mail is not None:
            company_contacts.mail = company_mail
        if address is not None:
            company_contacts.address = address
        if note is not None:
            company_contacts.note = note

    async def update_my_company_contacts(
        self,
        current_user: CurrentUser,
        *,
        company_name: str | None,
        inn: str | None,
        company_phone: str | None,
        company_mail: str | None,
        address: str | None,
        note: str | None,
    ) -> None:
        UserPolicy.ensure_can_manage_own_company_contacts(current_user)
        await self._apply_my_company_contacts_update(
            user_id=current_user.user_id,
            company_name=company_name,
            inn=inn,
            company_phone=company_phone,
            company_mail=company_mail,
            address=address,
            note=note,
        )

    async def update_my_company_contacts_for_review_onboarding(
        self,
        current_user: CurrentUser,
        *,
        company_name: str | None,
        inn: str | None,
        company_phone: str | None,
        company_mail: str | None,
        address: str | None,
        note: str | None,
    ) -> None:
        UserPolicy.ensure_can_manage_review_onboarding(current_user)
        await self._apply_my_company_contacts_update(
            user_id=current_user.user_id,
            company_name=company_name,
            inn=inn,
            company_phone=company_phone,
            company_mail=company_mail,
            address=address,
            note=note,
        )

    async def set_subordinate_unavailability_period(
        self,
        *,
        current_user: CurrentUser,
        subordinate_user_id: str,
        status: str,
        started_at: datetime,
        ended_at: datetime,
    ) -> None:
        UserPolicy.ensure_can_manage_subordinate_unavailability(current_user)

        if status not in self.VALID_UNAVAILABILITY_STATUSES:
            raise Conflict("Неподдерживаемое значение user_status_periods.status")

        normalized_started_at = _normalize_db_timestamp(started_at)
        normalized_ended_at = _normalize_db_timestamp(ended_at)

        if normalized_ended_at < normalized_started_at:
            raise Conflict("Дата окончания периода должна быть больше или равна дате начала")

        subordinate = await self._users.get_by_id(subordinate_user_id)
        if subordinate is None:
            raise NotFound("Пользователь не найден")

        await self._ensure_accessible_subordinate(
            current_user=current_user,
            subordinate=subordinate,
        )

        await self._ensure_no_period_overlap(
            user_id=subordinate_user_id,
            started_at=normalized_started_at,
            ended_at=normalized_ended_at,
        )

        await self._user_status_periods.add(
            UserStatusPeriod(
                id_user=subordinate_user_id,
                status=status,
                started_at=normalized_started_at,
                ended_at=normalized_ended_at,
            )
        )

    async def set_my_unavailability_period(
        self,
        current_user: CurrentUser,
        *,
        status: str,
        started_at: datetime,
        ended_at: datetime,
    ) -> None:
        UserPolicy.ensure_can_manage_own_unavailability(current_user)

        if status not in self.VALID_UNAVAILABILITY_STATUSES:
            raise Conflict("Неподдерживаемое значение user_status_periods.status")

        normalized_started_at = _normalize_db_timestamp(started_at)
        normalized_ended_at = _normalize_db_timestamp(ended_at)

        if normalized_ended_at < normalized_started_at:
            raise Conflict("Дата окончания периода должна быть больше или равна дате начала")

        user = await self._users.get_by_id(current_user.user_id)
        if user is None:
            raise NotFound("Пользователь не найден")

        await self._ensure_no_period_overlap(
            user_id=current_user.user_id,
            started_at=normalized_started_at,
            ended_at=normalized_ended_at,
        )

        await self._user_status_periods.add(
            UserStatusPeriod(
                id_user=current_user.user_id,
                status=status,
                started_at=normalized_started_at,
                ended_at=normalized_ended_at,
            )
        )
