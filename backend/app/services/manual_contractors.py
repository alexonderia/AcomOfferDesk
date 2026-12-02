from __future__ import annotations
import unicodedata
from datetime import datetime
from typing import Awaitable, Callable
from app.core.config import settings
from app.domain.contractor_validation import validate_inn, validate_optional_email, validate_ru_phone
from app.domain.exceptions import Conflict, NotFound
from app.domain.policies import CurrentUser, UserPolicy
from app.models.orm_models import CompanyContact, Profile, User
from app.repositories.company_contacts import CompanyContactRepository
from app.repositories.profiles import ProfileRepository
from app.repositories.user_auth_accounts import UserAuthAccountRepository
from app.repositories.units import UnitRepository
from app.repositories.users import UserRepository
from app.infrastructure.iam_client import IamClient
from app.services.iam_bindings import ensure_user_iam_account
from app.services.contractor_units import ContractorUnitService
from app.domain.user_models import ManualContractorCreateInput, ManualContractorCreateResult, ManualContractorDuplicateItem, ManualContractorUpdateInput
from app.services.user_rules import PLACEHOLDER_TEXT, _CYRILLIC_TO_LATIN, _LOGIN_CLEANUP_PATTERN, _LOGIN_COLLAPSE_PATTERN


class ManualContractorService:
    def __init__(
        self,
        users: UserRepository,
        profiles: ProfileRepository,
        company_contacts: CompanyContactRepository,
        user_auth_accounts: UserAuthAccountRepository,
        units: UnitRepository | None = None,
        user_contact_channels=None,
        after_commit_hook_registrar: Callable[[Callable[[], Awaitable[None]]], None] | None = None,
        iam_client: IamClient | None = None,
    ) -> None:
        self._users = users
        self._profiles = profiles
        self._company_contacts = company_contacts
        self._user_auth_accounts = user_auth_accounts
        self._units = units
        self._user_contact_channels = user_contact_channels
        self._after_commit_hook_registrar = after_commit_hook_registrar
        self._iam_client = iam_client

    def _contractor_unit_service(self) -> ContractorUnitService:
        if self._units is None:
            raise RuntimeError("Manual contractor service requires unit repository")
        return ContractorUnitService(users=self._users, units=self._units)

    def _normalize_required_text(self, value: str | None, *, field_name: str, max_length: int | None = None) -> str:
        normalized = (value or "").strip()
        if not normalized:
            raise Conflict(f"Поле {field_name} обязательно")
        if max_length is not None and len(normalized) > max_length:
            raise Conflict(f"Поле {field_name} слишком длинное")
        return normalized

    def _normalize_optional_text(self, value: str | None, *, max_length: int | None = None) -> str | None:
        normalized = (value or "").strip()
        if not normalized:
            return None
        if max_length is not None and len(normalized) > max_length:
            raise Conflict("Значение слишком длинное")
        return normalized

    def _validate_manual_contractor_create_data(
        self,
        *,
        data: ManualContractorCreateInput,
    ) -> ManualContractorCreateInput:
        try:
            company_name = self._normalize_required_text(
                data.company_name,
                field_name="Company name",
                max_length=256,
            )
            inn = validate_inn(
                self._normalize_required_text(
                    data.inn,
                    field_name="INN",
                    max_length=32,
                )
            )
            company_phone = validate_ru_phone(
                self._normalize_required_text(
                    data.company_phone,
                    field_name="Company phone",
                    max_length=64,
                )
            )
            company_mail = validate_optional_email(
                self._normalize_optional_text(data.company_mail, max_length=256),
                allow_placeholder=True,
            )
            address = self._normalize_optional_text(data.address, max_length=256)
            note = self._normalize_optional_text(data.note, max_length=1024)
        except ValueError as exc:
            raise Conflict(str(exc)) from exc

        return ManualContractorCreateInput(
            company_name=company_name,
            inn=inn,
            company_phone=company_phone,
            company_mail=company_mail,
            address=address,
            note=note,
            login=(data.login or "").strip() or None,
            existing_user_id=data.existing_user_id,
        )

    def _build_login_slug(self, company_name: str) -> str:
        normalized_name = unicodedata.normalize("NFKC", company_name.strip().lower())
        transliterated: list[str] = []
        for char in normalized_name:
            if char in _CYRILLIC_TO_LATIN:
                transliterated.append(_CYRILLIC_TO_LATIN[char])
                continue
            if char.isascii() and char.isalnum():
                transliterated.append(char)
                continue
            transliterated.append("_")

        candidate = "".join(transliterated)
        candidate = _LOGIN_CLEANUP_PATTERN.sub("_", candidate)
        candidate = _LOGIN_COLLAPSE_PATTERN.sub("_", candidate).strip("_")
        if candidate:
            return candidate
        return "contractor"

    async def _build_manual_login(self, *, company_name: str) -> str:
        date_suffix = datetime.now().strftime("%d_%m")
        base_slug = self._build_login_slug(company_name)
        base_candidate = f"{base_slug}_{date_suffix}"
        if len(base_candidate) > 120:
            base_candidate = base_candidate[:120].rstrip("_")
        if len(base_candidate) < 3:
            base_candidate = f"{base_candidate}xxx"[:3]

        if not await self._users.exists(base_candidate):
            return base_candidate

        index = 1
        while True:
            suffix = f"_{index}"
            login_candidate = f"{base_candidate[: max(0, 128 - len(suffix))]}{suffix}"
            if not await self._users.exists(login_candidate):
                return login_candidate
            index += 1
            if index > 1000:
                raise Conflict("Не удалось сгенерировать уникальный логин для ручного контрагента")

    async def _find_existing_manual_contractor_user_id(
        self,
        *,
        data: ManualContractorCreateInput,
    ) -> str | None:
        matched_user_ids = await self._users.find_matching_contractor_user_ids(
            contractor_role_id=settings.contractor_role_id,
            email=data.company_mail,
            inn=data.inn,
            company_name=data.company_name,
        )
        if not matched_user_ids:
            return None
        if len(matched_user_ids) > 1:
            raise Conflict("Найдено несколько похожих контрагентов. Уточните данные и повторите попытку.")
        return matched_user_ids[0]

    async def _resolve_creator_root_unit_ids(self, *, current_user: CurrentUser) -> set[int]:
        if self._units is None:
            return set()
        return await self._contractor_unit_service().list_effective_root_unit_ids_for_user(user_id=current_user.user_id)

    async def _bind_to_creator_root_units_if_needed(
        self,
        *,
        current_user: CurrentUser,
        contractor_user_id: str,
    ) -> None:
        if self._units is None or current_user.role_id == settings.contractor_role_id:
            return
        creator_root_unit_ids = await self._resolve_creator_root_unit_ids(current_user=current_user)
        if not creator_root_unit_ids:
            return
        await self._contractor_unit_service().bind_user_to_root_units(
            user_id=contractor_user_id,
            root_unit_ids=creator_root_unit_ids,
            assigned_by_user_id=current_user.user_id,
        )

    async def _create_manual_contractor(self, *, data: ManualContractorCreateInput) -> str:
        login = data.login or await self._build_manual_login(company_name=data.company_name)
        if not 3 <= len(login) <= 128:
            raise Conflict("Логин должен содержать от 3 до 128 символов")
        if await self._users.exists(login):
            raise Conflict("Логин уже занят")
        await self._users.add(
            User(
                id=login,
                id_role=settings.contractor_role_id,
                status="active",
            )
        )
        await self._profiles.add(
            Profile(
                id=login,
                full_name=PLACEHOLDER_TEXT,
                phone=PLACEHOLDER_TEXT,
                mail=PLACEHOLDER_TEXT,
            )
        )
        await self._company_contacts.add(
            CompanyContact(
                id=login,
                company_name=data.company_name,
                inn=data.inn,
                phone=data.company_phone,
                mail=data.company_mail or PLACEHOLDER_TEXT,
                address=data.address or PLACEHOLDER_TEXT,
                note=data.note or PLACEHOLDER_TEXT,
            )
        )
        if self._user_contact_channels is not None and data.company_mail:
            await self._user_contact_channels.upsert_channel(
                user_id=login,
                channel_type="email",
                channel_value=data.company_mail.strip().lower(),
                is_verified=False,
                is_primary=True,
            )
        return login

    async def create_manual_contractor(
        self,
        *,
        current_user: CurrentUser,
        data: ManualContractorCreateInput,
        initial_password: str | None = None,
    ) -> ManualContractorCreateResult:
        UserPolicy.ensure_can_create_manual_contractors(current_user)
        if initial_password is not None and settings.email_enabled:
            raise Conflict("Начальный пароль задаётся при создании в режиме без почты")

        normalized_data = self._validate_manual_contractor_create_data(data=data)
        return await self._create_or_reuse_validated(
            current_user=current_user, data=normalized_data, initial_password=initial_password,
        )

    async def _create_or_reuse_validated(self, *, current_user: CurrentUser, data: ManualContractorCreateInput, initial_password: str | None = None) -> ManualContractorCreateResult:
        # Authorization belongs to the calling use case (directory or request offer).
        normalized_data = data
        lock = getattr(self._users, "lock_contractor_identity", None)
        if callable(lock):
            await lock(inn=normalized_data.inn)
        existing_contractor_user_id = None
        if not data.existing_user_id:
            existing_contractor_user_id = await self._find_existing_manual_contractor_user_id(data=normalized_data)
        if data.existing_user_id:
            existing_user = await self._users.get_by_id(data.existing_user_id)
            if existing_user is None or existing_user.id_role != settings.contractor_role_id:
                raise NotFound("Контрагент не найден")
            await self._contractor_unit_service().ensure_can_access_contractor(current_user=current_user, contractor_user_id=existing_user.id)
            company = await self._company_contacts.get_by_id(existing_user.id)
            if company is None or company.inn != normalized_data.inn:
                raise Conflict("Реквизиты не соответствуют выбранному контрагенту. Выберите запись повторно")
            existing_contractor_user_id = existing_user.id
        if existing_contractor_user_id is not None:
            if data.login and data.login != existing_contractor_user_id:
                raise Conflict("Компания уже существует. Используйте её существующую учётную запись")
            await self._bind_to_creator_root_units_if_needed(
                current_user=current_user,
                contractor_user_id=existing_contractor_user_id,
            )
            await self._synchronize_iam_account(user_id=existing_contractor_user_id, initial_password=initial_password, is_new_user=False)
            return ManualContractorCreateResult(
                user_id=existing_contractor_user_id,
                created=False,
                # These are the normalized values submitted by the actor, not
                # additional fields read from the existing contractor profile.
                company_name=normalized_data.company_name,
                inn=normalized_data.inn,
                company_mail=normalized_data.company_mail,
            )

        login = await self._create_manual_contractor(data=normalized_data)
        await self._bind_to_creator_root_units_if_needed(
            current_user=current_user,
            contractor_user_id=login,
        )
        await self._synchronize_iam_account(user_id=login, initial_password=initial_password, is_new_user=True)
        return ManualContractorCreateResult(
            user_id=login,
            created=True,
            company_name=normalized_data.company_name,
            inn=normalized_data.inn,
            company_mail=normalized_data.company_mail,
        )

    async def _synchronize_iam_account(self, *, user_id: str, initial_password: str | None, is_new_user: bool) -> None:
        if self._user_auth_accounts is None:
            raise RuntimeError("Manual contractor creation requires IAM binding repository")
        user = await self._users.get_by_id(user_id)
        if user is None:
            raise NotFound("Контрагент не найден")
        company = await self._company_contacts.get_by_id(user_id)
        try:
            email = validate_optional_email(company.mail, allow_placeholder=False) if company else None
        except ValueError:
            # Identity synchronization does not depend on legacy contact data.
            email = None
        await ensure_user_iam_account(
            user_auth_accounts=self._user_auth_accounts, user_id=user.id,
            role_id=user.id_role, user_status=user.status, email=email,
            initial_password=initial_password, is_new_user=is_new_user, iam_client=self._iam_client,
        )

    async def list_possible_duplicates(
        self,
        *,
        current_user: CurrentUser,
        company_name: str | None = None,
        inn: str | None = None,
        company_mail: str | None = None,
    ) -> list[ManualContractorDuplicateItem]:
        UserPolicy.ensure_can_create_manual_contractors(current_user)

        return await self._find_possible_duplicates(
            current_user=current_user, company_name=company_name,
            inn=inn, company_mail=company_mail,
        )

    async def _find_possible_duplicates(
        self,
        *,
        current_user: CurrentUser,
        company_name: str | None = None,
        inn: str | None = None,
        company_mail: str | None = None,
        allowed_contractor_user_ids: set[str] | None = None,
    ) -> list[ManualContractorDuplicateItem]:
        """Search within the calling use case's authorized contractor scope."""
        if allowed_contractor_user_ids == set():
            return []

        search_values = [
            value.strip()
            for value in (company_name, inn, company_mail)
            if value is not None and value.strip()
        ]
        search_values = [value for value in search_values if len(value) >= 2]
        if not search_values:
            return []

        normalized_name = (company_name or '').strip().lower()
        normalized_inn = (inn or '').strip().lower()
        normalized_mail = (company_mail or '').strip().lower()
        items: dict[str, ManualContractorDuplicateItem] = {}
        for search_value in search_values:
            rows, _ = await self._users.list_contractors_page(
                contractor_role_id=settings.contractor_role_id,
                search=search_value,
                sort_by='created_at',
                sort_order='desc',
                limit=50,
                offset=0,
            )
            for user, profile, company, _legacy_user, _legacy_account_id in rows:
                if allowed_contractor_user_ids is not None and user.id not in allowed_contractor_user_ids:
                    continue
                company_name_value = (company.company_name if company else None) or ''
                inn_value = (company.inn if company else None) or ''
                company_mail_value = (company.mail if company else None) or ''
                if not any(
                    candidate and candidate in source
                    for candidate, source in (
                        (normalized_name, company_name_value.lower()),
                        (normalized_inn, inn_value.lower()),
                        (normalized_mail, company_mail_value.lower()),
                    )
                ):
                    continue
                if allowed_contractor_user_ids is None and self._units is not None and not await self._contractor_unit_service().can_access_contractor(
                    current_user=current_user,
                    contractor_user_id=user.id,
                ):
                    continue
                items[user.id] = ManualContractorDuplicateItem(
                    user_id=user.id,
                    full_name=profile.full_name if profile else None,
                    phone=profile.phone if profile else None,
                    mail=profile.mail if profile else None,
                    company_name=company.company_name if company else None,
                    inn=company.inn if company else None,
                    company_phone=company.phone if company else None,
                    company_mail=company.mail if company else None,
                    address=company.address if company else None,
                    note=company.note if company else None,
                    status=user.status,
                    created_at=str(user.created_at) if user.created_at is not None else None,
                    updated_at=str(user.updated_at) if user.updated_at is not None else None,
                )

        return sorted(
            items.values(),
            key=lambda item: ((item.company_name or '').lower(), item.user_id),
        )

    def _normalize_value(self, value: str | None) -> str | None:
        if value is None:
            return None
        normalized = value.strip()
        if not normalized:
            raise Conflict("Обновляемое значение не может быть пустым")
        return normalized

    async def update_manual_contractor(
        self,
        *,
        current_user: CurrentUser,
        user_id: str,
        data: ManualContractorUpdateInput,
    ) -> str:
        UserPolicy.ensure_can_manage_manual_contractors(current_user)
        original_user_id = user_id

        user = await self._users.get_by_id(user_id)
        if user is None:
            raise NotFound("Пользователь не найден")
        if user.id_role != settings.contractor_role_id:
            raise Conflict("Через этот endpoint можно обновлять только контрагента")
        if await self._users.has_legacy_messenger_account(user_id=user.id):
            raise Conflict("Через этот endpoint можно обновлять только вручную созданного контрагента")

        profile = await self._profiles.get_by_id(user.id)
        if profile is None:
            raise NotFound("Профиль не найден")

        company_contact = await self._company_contacts.get_by_id(user.id)

        full_name = self._normalize_value(data.full_name)
        phone = self._normalize_value(data.phone)
        mail = self._normalize_value(data.mail)
        company_name = self._normalize_value(data.company_name)
        inn = self._normalize_value(data.inn)
        company_phone = self._normalize_value(data.company_phone)
        company_mail = self._normalize_value(data.company_mail)
        address = self._normalize_value(data.address)
        note = self._normalize_value(data.note)

        if full_name is not None:
            profile.full_name = full_name
        if phone is not None:
            profile.phone = phone
        if mail is not None:
            profile.mail = mail

        if company_contact is None:
            company_contact = CompanyContact(
                id=user.id,
                company_name=company_name or PLACEHOLDER_TEXT,
                inn=inn or PLACEHOLDER_TEXT,
                phone=company_phone or PLACEHOLDER_TEXT,
                mail=company_mail or PLACEHOLDER_TEXT,
                address=address or PLACEHOLDER_TEXT,
                note=note or PLACEHOLDER_TEXT,
            )
            await self._company_contacts.add(company_contact)
        else:
            if company_name is not None:
                company_contact.company_name = company_name
            if inn is not None:
                company_contact.inn = inn
            if company_phone is not None:
                company_contact.phone = company_phone
            if company_mail is not None:
                company_contact.mail = company_mail
            if address is not None:
                company_contact.address = address
            if note is not None:
                company_contact.note = note

        return user.id
