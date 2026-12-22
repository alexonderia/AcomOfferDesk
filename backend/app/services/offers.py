from __future__ import annotations

from dataclasses import replace
from datetime import datetime, timezone
from decimal import Decimal
from typing import Awaitable, Callable

from app.core.config import settings
from app.domain.offer_models import ContractorInfo, ManualContractorCreateInput, ManualOfferCreateResult, ManualOfferEligibleContractor, OfferWorkspace, OfferWorkspaceOffer, OfferWorkspaceRequest
from app.domain.amounts import validate_amount
from app.domain.inbound_mail import OfferEmailSummary
from app.domain.contractor_validation import validate_inn, validate_optional_email, validate_ru_phone
from app.domain.authorization import has_permission, require_permission
from app.domain.exceptions import Conflict, Forbidden, NotFound
from app.domain.permissions import PermissionCodes
from app.domain.policies import CurrentUser, OfferPolicy, RequestPolicy
from app.repositories.company_contacts import CompanyContactRepository
from app.repositories.files import FileRepository
from app.repositories.inbound_offer_emails import InboundOfferEmailRepository
from app.repositories.offers import OfferRepository
from app.repositories.profiles import ProfileRepository
from app.repositories.requests import RequestRepository
from app.repositories.units import UnitRepository
from app.repositories.users import UserRepository
from app.infrastructure.notification_publisher import publish_process_notification_event
from app.services.files import FileService, PreparedUpload
from app.services.department_scope import DepartmentScopeService
from app.services.contractor_units import ContractorUnitService
from app.services.staff_access_scope import StaffAccessScopeService
from app.services.notifications import NotificationService
from app.domain.user_models import ManualContractorDuplicateItem
from app.services.manual_contractors import ManualContractorService
from app.domain.request_models import RequestFileItem, format_offer_status, format_request_status
from shared.process_notifications import ProcessNotificationEvent, build_process_notification_event

EDITABLE_OFFER_STATUSES = {"submitted", "accepted", "rejected", "deleted"}


class OfferService:
    def __init__(
        self,
        requests: RequestRepository,
        offers: OfferRepository,
        files: FileRepository,
        profiles: ProfileRepository,
        company_contacts: CompanyContactRepository,
        users: UserRepository,
        units: UnitRepository | None = None,
        file_service: FileService | None = None,
        notifications: NotificationService | None = None,
        after_commit_hook_registrar: Callable[[Callable[[], Awaitable[None]]], None] | None = None,
        process_event_publisher: Callable[[ProcessNotificationEvent], Awaitable[bool]] | None = None,
        process_event_recorder: Callable[[ProcessNotificationEvent], None] | None = None,
        inbound_emails: InboundOfferEmailRepository | None = None,
    ):
        self._requests = requests
        self._offers = offers
        self._files = files
        self._profiles = profiles
        self._company_contacts = company_contacts
        self._users = users
        self._units = units
        self._inbound_emails = inbound_emails
        self._file_service = file_service or FileService(files)
        self._notifications = notifications
        self._after_commit_hook_registrar = after_commit_hook_registrar
        self._process_event_publisher = process_event_publisher or publish_process_notification_event
        self._process_event_recorder = process_event_recorder
        self._department_scope = DepartmentScopeService(users)
        self._staff_scope = StaffAccessScopeService(users)

    def _contractor_unit_service(self) -> ContractorUnitService:
        if self._units is None:
            raise RuntimeError("Offer service requires unit repository")
        return ContractorUnitService(users=self._users, units=self._units)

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


    async def _is_request_available_for_contractor_user(self, *, contractor_user_id: str, request) -> bool:
        """Return the BL-002 discovery eligibility for a concrete contractor.

        Manual offer creation acts on behalf of a contractor, therefore it must
        use exactly the same visibility/lifecycle/root-unit rule as the
        contractor's own request discovery flow.
        """
        owner = await self._users.get_by_id(request.id_user)
        if not RequestPolicy.is_contractor_request_lifecycle_eligible(
            request_owner_role_id=owner.id_role if owner is not None else None,
        ):
            return False
        return await self._contractor_unit_service().can_contractor_access_request_owner(
            contractor_user_id=contractor_user_id,
            request_owner_user_id=request.id_user,
        )

    async def _ensure_contractor_can_create_offer_for_request(
        self,
        *,
        contractor_user_id: str,
        request,
    ) -> None:
        contractor_user = await self._users.get_by_id(contractor_user_id)
        if contractor_user is None or contractor_user.id_role != settings.contractor_role_id:
            raise NotFound("Контрагент не найден")
        if getattr(contractor_user, "status", "active") != "active":
            raise Conflict("Контрагент неактивен и не может быть выбран для коммерческого предложения")
        if await self._requests.is_hidden_for_contractor(
            request_id=request.id,
            contractor_user_id=contractor_user_id,
        ) or not await self._is_request_available_for_contractor_user(
            contractor_user_id=contractor_user_id,
            request=request,
        ):
            raise Forbidden(
                "Контрагент не имеет доступа к данной заявке и не может быть выбран для коммерческого предложения"
            )

    async def ensure_contractor_eligible_for_request(self, *, contractor_user_id: str, request) -> None:
        await self._ensure_contractor_can_create_offer_for_request(contractor_user_id=contractor_user_id, request=request)

    @staticmethod
    def _ensure_request_is_open_for_offer_mutation(*, request_status: str) -> None:
        if request_status in {"closed", "cancelled"}:
            raise Conflict("КП нельзя изменить, если заявка уже закрыта или отклонена")

    async def _load_offer_and_request(self, *, offer_id: int, current_user: CurrentUser | None = None):
        offer = await self._offers.get_by_id(offer_id=offer_id)
        if offer is None:
            raise NotFound("Offer not found")

        request = await self._requests.get_by_id(request_id=offer.id_request)
        if request is None:
            raise NotFound("Request not found")
        return offer, request

    async def _load_offer_for_mutation(self, *, current_user: CurrentUser, offer_id: int):
        offer, request = await self._load_offer_and_request(offer_id=offer_id, current_user=current_user)
        await self._requests.lock_offer_lifecycle(request_id=request.id)
        # Another transaction may close the request or change its scope while we wait.
        offer, request = await self._load_offer_and_request(offer_id=offer.id, current_user=current_user)
        self._ensure_offer_is_not_deleted(offer=offer)
        return offer, request

    @staticmethod
    def _ensure_offer_is_not_deleted(*, offer) -> None:
        if offer.status == "deleted":
            raise Conflict("Удалённое КП нельзя изменять")

    async def _ensure_can_create_manual_offer(self, *, current_user: CurrentUser, request_owner_user_id: str) -> None:
        RequestPolicy.ensure_can_create_manual_offer(current_user, request_owner_user_id=request_owner_user_id)
        if not await self._staff_scope.can_manage_request_owner(
            current_user=current_user, request_owner_user_id=request_owner_user_id,
        ):
            raise Forbidden("Заявка находится вне вашей области управления")


    def _normalize_required_text(self, value: str | None, *, field_name: str, max_length: int | None = None) -> str:
        normalized = (value or "").strip()
        if not normalized:
            raise Conflict(f"{field_name} is required")
        if max_length is not None and len(normalized) > max_length:
            raise Conflict(f"{field_name} is too long")
        return normalized

    def _normalize_optional_text(self, value: str | None, *, max_length: int | None = None) -> str | None:
        normalized = (value or "").strip()
        if not normalized:
            return None
        if max_length is not None and len(normalized) > max_length:
            raise Conflict("Value is too long")
        return normalized

    def _validate_manual_contractor_create_data(
        self,
        *,
        contractor_data: ManualContractorCreateInput,
    ) -> ManualContractorCreateInput:
        try:
            company_name = self._normalize_required_text(
                contractor_data.company_name,
                field_name="Company name",
                max_length=256,
            )
            inn = validate_inn(
                self._normalize_required_text(
                    contractor_data.inn,
                    field_name="INN",
                    max_length=32,
                )
            )
            company_phone = validate_ru_phone(
                self._normalize_required_text(
                    contractor_data.company_phone,
                    field_name="Company phone",
                    max_length=64,
                )
            )
            company_mail = validate_optional_email(
                self._normalize_optional_text(contractor_data.company_mail, max_length=256),
                allow_placeholder=True,
            )
            address = self._normalize_optional_text(contractor_data.address, max_length=256)
            note = self._normalize_optional_text(contractor_data.note, max_length=1024)
        except ValueError as exc:
            raise Conflict(str(exc)) from exc

        return ManualContractorCreateInput(
            company_name=company_name,
            inn=inn,
            company_phone=company_phone,
            company_mail=company_mail,
            address=address,
            note=note,
        )


    async def _create_manual_contractor(self, *, current_user: CurrentUser, contractor_data: ManualContractorCreateInput) -> tuple[str, bool]:
        from app.services.manual_contractors import ManualContractorService
        from app.domain.user_models import ManualContractorCreateInput as SharedContractorInput

        service = ManualContractorService(self._users, self._profiles, self._company_contacts, self._units)
        data = SharedContractorInput(
            company_name=contractor_data.company_name, inn=contractor_data.inn,
            company_phone=contractor_data.company_phone, company_mail=contractor_data.company_mail,
            address=contractor_data.address, note=contractor_data.note,
        )
        result = await service._create_or_reuse_validated(
            current_user=current_user, data=service._validate_manual_contractor_create_data(data=data),
        )
        return result.user_id, result.created


    async def create_manual_offer(
        self,
        *,
        current_user: CurrentUser,
        request_id: str,
        contractor_user_id: str | None,
        contractor_data: ManualContractorCreateInput | None,
        offer_amount: float | None = None,
        files: list[PreparedUpload] | None = None,
    ) -> ManualOfferCreateResult:
        await self._requests.lock_offer_lifecycle(request_id=request_id)
        request = await self._requests.get_by_id(request_id=request_id)
        if request is None:
            raise NotFound("Request not found")

        await self._ensure_can_create_manual_offer(
            current_user=current_user,
            request_owner_user_id=request.id_user,
        )

        if request.status != "open":
            raise Conflict("Manual offer can be created only for open request")

        self._validate_offer_amount(offer_amount)

        normalized_contractor_user_id = self._normalize_optional_text(contractor_user_id)
        if normalized_contractor_user_id and contractor_data is not None:
            raise Conflict("Select existing contractor or provide new contractor data")
        if not normalized_contractor_user_id and contractor_data is None:
            raise Conflict("Contractor is required")

        resolved_contractor_user_id: str
        contractor_created = False
        if contractor_data is not None:
            normalized_contractor_data = self._validate_manual_contractor_create_data(
                contractor_data=contractor_data,
            )
            resolved_contractor_user_id, contractor_created = await self._create_manual_contractor(
                current_user=current_user,
                contractor_data=normalized_contractor_data
            )
        else:
            assert normalized_contractor_user_id is not None
            resolved_contractor_user_id = normalized_contractor_user_id

        await self._ensure_contractor_can_create_offer_for_request(
            contractor_user_id=resolved_contractor_user_id,
            request=request,
        )

        await self._offers.lock_contractor_offer_creation(
            request_id=request.id,
            contractor_user_id=resolved_contractor_user_id,
        )
        existing_offer = await self._offers.get_contractor_offer_for_request(
            request_id=request.id,
            contractor_user_id=resolved_contractor_user_id,
        )
        if existing_offer is not None and existing_offer.status != "deleted":
            raise Conflict("Для этого контрагента уже существует КП по выбранной заявке")

        offer = await self._offers.create(
            request_id=request.id,
            contractor_user_id=resolved_contractor_user_id,
            offer_amount=offer_amount,
        )

        for upload in files or []:
            db_file = await self._file_service.create_offer_file(
                offer_id=offer.id,
                upload=upload,
            )
            await self._offers.attach_file(offer_id=offer.id, file_id=db_file.id)

        # Notify the responsible employee after commit.
        event = build_process_notification_event(
            event_type="offer.created",
            actor_user_id=current_user.user_id,
            entity_type="offer",
            entity_id=offer.id,
            request_id=request.id,
            offer_id=offer.id,
            dedupe_key=f"offer.created:{offer.id}",
            payload={"recipient_user_id": request.id_user},
        )
        is_scheduled = self._schedule_process_notification_event(event)
        if not is_scheduled and self._notifications is not None:
            await self._notifications.notify_offer_created(
                actor_user_id=current_user.user_id,
                recipient_user_id=request.id_user,
                request_id=request.id,
                offer_id=offer.id,
            )

        return ManualOfferCreateResult(
            offer_id=offer.id,
            request_id=request.id,
            contractor_user_id=resolved_contractor_user_id,
            contractor_created=contractor_created,
        )

    async def list_eligible_contractors_for_manual_offer(
        self,
        *,
        current_user: CurrentUser,
        request_id: str,
    ) -> list[ManualOfferEligibleContractor]:
        request = await self._requests.get_by_id(request_id=request_id)
        if request is None:
            raise NotFound("Request not found")
        await self._ensure_can_create_manual_offer(
            current_user=current_user,
            request_owner_user_id=request.id_user,
        )
        if request.status != "open":
            return []

        return await self._list_eligible_contractors(request=request)

    async def _list_eligible_contractors(self, *, request, allow_existing=False) -> list[ManualOfferEligibleContractor]:

        rows = await self._users.list_contractors(contractor_role_id=settings.contractor_role_id)
        eligible: list[ManualOfferEligibleContractor] = []
        for contractor, profile, company, _tg_user, _legacy_account_id in rows:
            if contractor.status != "active":
                continue
            if await self._requests.is_hidden_for_contractor(
                request_id=request.id,
                contractor_user_id=contractor.id,
            ):
                continue
            if not await self._is_request_available_for_contractor_user(
                contractor_user_id=contractor.id,
                request=request,
            ):
                continue
            existing_offer = await self._offers.get_contractor_offer_for_request(
                request_id=request.id,
                contractor_user_id=contractor.id,
            )
            has_existing_offer = existing_offer is not None and existing_offer.status != "deleted"
            eligible.append(
                ManualOfferEligibleContractor(
                    user_id=contractor.id,
                    full_name=profile.full_name if profile else None,
                    company_name=company.company_name if company else None,
                    mail=profile.mail if profile else None,
                    company_mail=company.mail if company else None,
                    can_select=allow_existing or not has_existing_offer,
                    disabled_reason=(
                        "Данный контрагент уже приложил КП к текущей заявке"
                        if has_existing_offer and not allow_existing else None
                    ),
                )
            )
        return eligible

    async def list_contractor_assignment_options(self, *, current_user: CurrentUser, offer_id: int):
        offer, request = await self._load_offer_and_request(offer_id=offer_id)
        if not OfferPolicy.can_assign_contractor(current_user, request_owner_user_id=request.id_user):
            raise Forbidden("Указать контрагента может только ответственный по заявке с правом изменения КП")
        self._ensure_request_is_open_for_offer_mutation(request_status=request.status)
        self._ensure_offer_is_not_deleted(offer=offer)
        if offer.id_user is not None:
            return []
        return await self._list_eligible_contractors(request=request, allow_existing=True)

    async def assign_contractor(self, *, current_user: CurrentUser, offer_id: int, contractor_user_id: str) -> tuple[int, bool]:
        offer, request = await self._load_offer_and_request(offer_id=offer_id)
        if not OfferPolicy.can_assign_contractor(current_user, request_owner_user_id=request.id_user):
            raise Forbidden("Указать контрагента может только ответственный по заявке с правом изменения КП")
        await self._users.lock_status_change(user_id=contractor_user_id)
        await self._requests.lock_offer_lifecycle(request_id=request.id)
        offer, request = await self._load_offer_and_request(offer_id=offer_id)
        self._ensure_request_is_open_for_offer_mutation(request_status=request.status)
        # Recheck ownership after waiting: the request may have been reassigned.
        if not OfferPolicy.can_assign_contractor(current_user, request_owner_user_id=request.id_user):
            raise Forbidden("Ответственный по заявке изменился")
        await self.ensure_contractor_eligible_for_request(contractor_user_id=contractor_user_id, request=request)
        existing = await self._offers.get_current_contractor_offer(request_id=request.id, contractor_user_id=contractor_user_id)
        if offer.id_user is not None:
            if offer.id_user == contractor_user_id:
                return (existing.id if existing is not None else offer.id), bool(existing and existing.id != offer.id)
            raise Conflict("Контрагент этого КП уже определён")
        self._ensure_offer_is_not_deleted(offer=offer)
        if self._inbound_emails is None:
            raise RuntimeError("Inbound mail repository is required for contractor assignment")
        now = datetime.now(timezone.utc).replace(tzinfo=None)
        merged = existing is not None and existing.id != offer.id
        if merged:
            await self._offers.move_file_links(source_offer_id=offer.id, target_offer_id=existing.id)
            await self._inbound_emails.move_offer_links(source_offer_id=offer.id, target_offer_id=existing.id)
            # Keep the old record and amount as history; never overwrite the target's amount/status.
            offer.id_user, offer.status, offer.updated_at = contractor_user_id, "deleted", now
            target = existing
        else:
            offer.id_user = contractor_user_id
            target = offer
        await self._inbound_emails.clear_contractor_resolution_reason(offer_id=target.id)
        target.updated_at = now
        self._schedule_process_notification_event(build_process_notification_event(
            event_type="offer.updated", actor_user_id=current_user.user_id, entity_type="offer", entity_id=target.id,
            request_id=request.id, offer_id=target.id,
            dedupe_key=f"offer:{offer_id}:contractor:{contractor_user_id}",
            payload={"recipient_user_id": request.id_user, "offer_author_user_id": contractor_user_id},
        ))
        return target.id, merged

    async def list_manual_offer_contractor_duplicates(
        self,
        *,
        current_user: CurrentUser,
        request_id: str,
        company_name: str | None = None,
        inn: str | None = None,
        company_mail: str | None = None,
    ) -> list[ManualContractorDuplicateItem]:
        options = await self.list_eligible_contractors_for_manual_offer(
            current_user=current_user, request_id=request_id,
        )
        options_by_id = {option.user_id: option for option in options}
        contractor_service = ManualContractorService(
            self._users, self._profiles, self._company_contacts,
            self._units,
        )
        items = await contractor_service._find_possible_duplicates(
            current_user=current_user, company_name=company_name,
            inn=inn, company_mail=company_mail,
            allowed_contractor_user_ids=set(options_by_id),
        )
        return [replace(
            item, can_select=options_by_id[item.user_id].can_select,
            disabled_reason=options_by_id[item.user_id].disabled_reason,
        ) for item in items]

    async def get_workspace(self, *, current_user: CurrentUser, offer_id: int) -> OfferWorkspace:
        offer, request = await self._load_offer_and_request(offer_id=offer_id, current_user=current_user)
        await self._ensure_can_access_offer_workspace(
            current_user=current_user,
            offer_owner_user_id=offer.id_user,
            request_owner_user_id=request.id_user,
        )

        profile = await self._profiles.get_by_id(offer.id_user) if offer.id_user is not None else None
        company = await self._company_contacts.get_by_id(offer.id_user) if offer.id_user is not None else None
        request_profile = await self._profiles.get_by_id(request.id_user)
        request_files = await self._requests.list_files(request_id=request.id)
        request_file_items = [RequestFileItem(id=f.id, path=f.path, name=f.name) for f in request_files]
        request_offers = await self._offers.list_by_request(request_id=request.id)
        request_offers = [request_offer for request_offer in request_offers if (
            request_offer.id_user == offer.id_user if offer.id_user is not None else request_offer.id == offer.id)]
        offer_ids = [request_offer.id for request_offer in request_offers]
        offer_files_rows = await self._offers.list_offer_files_by_offer_ids(offer_ids=offer_ids)
        offer_files_by_offer_id: dict[int, list[RequestFileItem]] = {request_offer_id: [] for request_offer_id in offer_ids}
        for request_offer_id, db_file in offer_files_rows:
            offer_files_by_offer_id.setdefault(request_offer_id, []).append(
                RequestFileItem(id=db_file.id, path=db_file.path, name=db_file.name)
            )

        return OfferWorkspace(
            request=OfferWorkspaceRequest(
                request_id=request.id,
                description=request.description,
                status=request.status,
                status_label=format_request_status(request.status),
                initial_amount=request.initial_amount,
                final_amount=request.final_amount,
                deadline_at=request.deadline_at,
                owner_user_id=request.id_user,
                owner_full_name=(request_profile.full_name if request_profile else None),
                owner_phone=request_profile.phone if request_profile else None,
                owner_mail=request_profile.mail if request_profile else None,
                created_at=request.created_at,
                updated_at=request.updated_at,
                closed_at=request.closed_at,
                files=request_file_items,
            ),
            offer=OfferWorkspaceOffer(
                offer_id=offer.id,
                owner_user_id=offer.id_user,
                status=offer.status,
                status_label=format_offer_status(offer.status),
                offer_amount=offer.offer_amount,
                created_at=offer.created_at,
                updated_at=offer.updated_at,
                files=list(offer_files_by_offer_id.get(offer.id, [])),
            ),
            offers=[
                OfferWorkspaceOffer(
                    offer_id=request_offer.id,
                    owner_user_id=request_offer.id_user,
                    status=request_offer.status,
                    status_label=format_offer_status(request_offer.status),
                    offer_amount=request_offer.offer_amount,
                    created_at=request_offer.created_at,
                    updated_at=request_offer.updated_at,
                    files=list(offer_files_by_offer_id.get(request_offer.id, [])),
                )
                for request_offer in request_offers
            ],
            contractor=ContractorInfo(
                user_id=offer.id_user,
                status=(await self._users.map_statuses(user_ids=[offer.id_user])).get(offer.id_user),
                full_name=profile.full_name if profile else None,
                phone=profile.phone if profile else None,
                mail=profile.mail if profile else None,
                company_name=company.company_name if company else None,
                inn=company.inn if company else None,
                company_phone=company.phone if company else None,
                company_mail=company.mail if company else None,
                address=company.address if company else None,
                note=company.note if company else None,
            ) if offer.id_user is not None else None,
        )

    async def get_contractor_info(self, *, current_user: CurrentUser, contractor_user_id: str) -> ContractorInfo:
        OfferPolicy.ensure_can_view_contractor_info(current_user, contractor_user_id=contractor_user_id)

        profile = await self._profiles.get_by_id(contractor_user_id)
        company = await self._company_contacts.get_by_id(contractor_user_id)
        if profile is None and company is None:
            raise NotFound("Contractor not found")

        return ContractorInfo(
            user_id=contractor_user_id,
            status=(await self._users.map_statuses(user_ids=[contractor_user_id])).get(contractor_user_id),
            full_name=profile.full_name if profile else None,
            phone=profile.phone if profile else None,
            mail=profile.mail if profile else None,
            company_name=company.company_name if company else None,
            inn=company.inn if company else None,
            company_phone=company.phone if company else None,
            company_mail=company.mail if company else None,
            address=company.address if company else None,
            note=company.note if company else None,
        )

    async def _ensure_email_access(self, *, current_user: CurrentUser, offer_id: int):
        offer, request = await self._load_offer_and_request(offer_id=offer_id)
        await self._ensure_can_access_offer_workspace(current_user=current_user,
            offer_owner_user_id=offer.id_user, request_owner_user_id=request.id_user)
        if self._inbound_emails is None:
            raise RuntimeError("Inbound mail repository is required")

    async def list_emails(self, *, current_user: CurrentUser, offer_id: int, after_id: int = 0):
        await self._ensure_email_access(current_user=current_user, offer_id=offer_id)
        rows = await self._inbound_emails.list_for_offer(offer_id, after_id=after_id)
        return [OfferEmailSummary(item.id, item.sender_email, item.subject, item.received_at) for item in rows[:50]], len(rows) > 50

    async def get_email(self, *, current_user: CurrentUser, offer_id: int, email_id: int):
        await self._ensure_email_access(current_user=current_user, offer_id=offer_id)
        item = await self._inbound_emails.get(email_id)
        if item is None or item.offer_id != offer_id:
            raise NotFound("Письмо не найдено в этом КП")
        files = []
        for file_id in await self._inbound_emails.list_file_ids(email_id):
            file = await self._files.get_by_id(file_id)
            if file is not None:
                files.append(RequestFileItem(id=file.id, path=file.path, name=file.name))
        return item.body, files

    async def add_file(
        self,
        *,
        current_user: CurrentUser,
        offer_id: int,
        upload: PreparedUpload,
    ) -> int:
        offer, request = await self._load_offer_for_mutation(current_user=current_user, offer_id=offer_id)
        self._ensure_request_is_open_for_offer_mutation(request_status=request.status)
        has_department_offer_update_scope = await self._has_department_offer_update_scope(
            current_user=current_user,
            request_owner_user_id=request.id_user,
        )
        if not has_department_offer_update_scope:
            require_permission(
                current_user,
                PermissionCodes.OFFERS_UPDATE,
                message="Insufficient permissions to edit offer",
            )
            require_permission(current_user, PermissionCodes.OFFERS_DETAILS_UPDATE,
                message="Недостаточно прав для редактирования КП")
            await self._ensure_can_manage_offer_for_internal_user(
                current_user=current_user,
                request_owner_user_id=request.id_user,
                offer_owner_user_id=offer.id_user,
                allow_department_request_update=False,
            )


        db_file = await self._file_service.create_offer_file(
            offer_id=offer.id,
            upload=upload,
        )
        await self._offers.attach_file(offer_id=offer.id, file_id=db_file.id)
        original_name = getattr(db_file, "original_name", None) or upload.original_name
        self._schedule_process_notification_event(
            build_process_notification_event(
                event_type="offer.updated",
                actor_user_id=current_user.user_id,
                entity_type="offer",
                entity_id=offer.id,
                request_id=request.id,
                offer_id=offer.id,
                dedupe_key=f"offer.updated:{offer.id}:{db_file.id}",
                payload={
                    "request_id": request.id,
                    "offer_id": offer.id,
                    "offer_author_user_id": offer.id_user,
                    "actor_user_id": current_user.user_id,
                    "file_ids": [db_file.id],
                    "changed_file_count": 1,
                    "original_names": [original_name],
                },
            )
        )
        return db_file.id

    async def remove_file(self, *, current_user: CurrentUser, offer_id: int, file_id: int) -> None:
        offer, request = await self._load_offer_for_mutation(current_user=current_user, offer_id=offer_id)
        self._ensure_request_is_open_for_offer_mutation(request_status=request.status)
        has_department_offer_update_scope = await self._has_department_offer_update_scope(
            current_user=current_user,
            request_owner_user_id=request.id_user,
        )
        if not has_department_offer_update_scope:
            require_permission(
                current_user,
                PermissionCodes.OFFERS_UPDATE,
                message="Insufficient permissions to edit offer",
            )
            require_permission(current_user, PermissionCodes.OFFERS_DETAILS_UPDATE,
                message="Недостаточно прав для редактирования КП")
            await self._ensure_can_manage_offer_for_internal_user(
                current_user=current_user,
                request_owner_user_id=request.id_user,
                offer_owner_user_id=offer.id_user,
                allow_department_request_update=False,
            )

        detached = await self._offers.detach_file(offer_id=offer.id, file_id=file_id)
        if not detached:
            raise NotFound("File is not attached to offer")

        # Removing a file from the offer must not erase an original email attachment.
        if self._inbound_emails is None or not await self._inbound_emails.has_file_link(file_id):
            await self._file_service.delete_file(file_id=file_id)
        self._schedule_process_notification_event(
            build_process_notification_event(
                event_type="offer.updated",
                actor_user_id=current_user.user_id,
                entity_type="offer",
                entity_id=offer.id,
                request_id=request.id,
                offer_id=offer.id,
                dedupe_key=f"offer.updated:{offer.id}:{file_id}:deleted",
                payload={
                    "request_id": request.id,
                    "offer_id": offer.id,
                    "offer_author_user_id": offer.id_user,
                    "actor_user_id": current_user.user_id,
                    "file_ids": [file_id],
                    "changed_file_count": 1,
                },
            )
        )

    async def update_status(self, *, current_user: CurrentUser, offer_id: int, status: str) -> str:
        offer, request = await self._load_offer_and_request(offer_id=offer_id, current_user=current_user)
        if status == "accepted":
            if offer.id_user is None:
                raise Conflict("Перед принятием КП необходимо указать контрагента")
            # Take the user lock before the request lock, as profile blocking does.
            await self._users.lock_status_change(user_id=offer.id_user)
        await self._requests.lock_offer_lifecycle(request_id=request.id)
        offer, request = await self._load_offer_and_request(offer_id=offer_id, current_user=current_user)
        self._ensure_offer_is_not_deleted(offer=offer)

        if status not in EDITABLE_OFFER_STATUSES:
            raise Conflict("Unsupported offer status")
        self._ensure_request_is_open_for_offer_mutation(request_status=request.status)
        has_department_status_scope = await self._ensure_can_update_offer_status(
            current_user=current_user,
            request_owner_user_id=request.id_user,
            status=status,
        )

        if not has_department_status_scope:
            await self._ensure_can_update_offer_status_without_department_scope(
                current_user=current_user,
                request_owner_user_id=request.id_user,
                offer_owner_user_id=offer.id_user,
            )
        status_changed = offer.status != status
        previous_status = offer.status
        if status == "accepted":
            if offer.id_user is None:
                raise Conflict("Перед принятием КП необходимо указать контрагента")
            contractor_status = (await self._users.map_statuses(user_ids=[offer.id_user])).get(offer.id_user)
            if contractor_status != "active":
                raise Conflict("Нельзя принять КП неактивного контрагента или контрагента в чёрном списке")
        if status == "accepted" and status_changed:
            if await self._requests.has_accepted_offer_for_request(
                request_id=request.id,
                exclude_offer_id=offer.id,
            ):
                raise Conflict("Для заявки уже выбрано принятое КП")
        await self._offers.update_status(offer=offer, status=status)

        if status_changed and status in {"accepted", "rejected", "deleted"}:
            event = build_process_notification_event(
                event_type="offer.status_changed",
                actor_user_id=current_user.user_id,
                entity_type="offer",
                entity_id=offer.id,
                request_id=request.id,
                offer_id=offer.id,
                dedupe_key=f"offer.status_changed:{offer.id}:{previous_status}->{status}",
                payload={
                    "recipient_user_ids": [request.id_user],
                    "old_status": previous_status,
                    "new_status": status,
                },
            )
            self._schedule_process_notification_event(event)

        return offer.status

    async def update_amount(self, *, current_user: CurrentUser, offer_id: int, offer_amount: float) -> float:
        offer, request = await self._load_offer_for_mutation(current_user=current_user, offer_id=offer_id)
        self._ensure_request_is_open_for_offer_mutation(request_status=request.status)
        self._validate_offer_amount(offer_amount)
        has_department_offer_update_scope = await self._has_department_offer_update_scope(
            current_user=current_user,
            request_owner_user_id=request.id_user,
        )

        if not has_department_offer_update_scope:
            require_permission(
                current_user,
                PermissionCodes.OFFERS_UPDATE,
                message="Insufficient permissions to edit offer",
            )
            require_permission(current_user, PermissionCodes.OFFERS_AMOUNT_UPDATE,
                message="Недостаточно прав для редактирования КП")
            await self._ensure_can_manage_offer_for_internal_user(
                current_user=current_user,
                request_owner_user_id=request.id_user,
                offer_owner_user_id=offer.id_user,
                allow_department_request_update=False,
            )

        old_offer_amount = offer.offer_amount
        await self._offers.update_amount(offer=offer, offer_amount=offer_amount)
        if old_offer_amount != offer.offer_amount:
            self._schedule_process_notification_event(
                build_process_notification_event(
                    event_type="offer.updated",
                    actor_user_id=current_user.user_id,
                    entity_type="offer",
                    entity_id=offer.id,
                    request_id=request.id,
                    offer_id=offer.id,
                    dedupe_key=f"offer.updated:{offer.id}:amount:{old_offer_amount}->{offer.offer_amount}",
                    payload={
                        "request_id": request.id,
                        "offer_id": offer.id,
                        "offer_author_user_id": offer.id_user,
                        "actor_user_id": current_user.user_id,
                        "old_offer_amount": str(old_offer_amount) if old_offer_amount is not None else None,
                        "new_offer_amount": str(offer.offer_amount) if offer.offer_amount is not None else None,
                    },
                )
            )
        return float(Decimal(str(offer.offer_amount)))


    async def _ensure_can_access_offer_workspace(
        self,
        *,
        current_user: CurrentUser,
        offer_owner_user_id: str | None,
        request_owner_user_id: str,
    ) -> None:
        if has_permission(current_user, PermissionCodes.OFFERS_WORKSPACE_READ):
            OfferPolicy.ensure_can_access_offer_workspace(
                current_user,
                offer_owner_user_id=offer_owner_user_id,
            )
            if (
                not await self._staff_scope.can_view_request_owner(
                    current_user=current_user,
                    request_owner_user_id=request_owner_user_id,
                )
            ):
                raise Forbidden("Insufficient permissions to view offer workspace")
            return
        has_department_offer_scope = (
            has_permission(current_user, PermissionCodes.DEPARTMENT_OFFERS_UPDATE)
            or has_permission(current_user, PermissionCodes.DEPARTMENT_OFFERS_ACCEPT)
            or has_permission(current_user, PermissionCodes.DEPARTMENT_OFFERS_REJECT)
        )
        if has_department_offer_scope and await self._is_user_inside_current_department_scope(
            current_user=current_user,
            target_user_id=request_owner_user_id,
        ):
            return
        raise Forbidden("Insufficient permissions to view offer workspace")


    async def _has_department_offer_update_scope(
        self,
        *,
        current_user: CurrentUser,
        request_owner_user_id: str,
    ) -> bool:
        if not has_permission(current_user, PermissionCodes.DEPARTMENT_OFFERS_UPDATE):
            return False
        return await self._is_user_inside_current_department_scope(
            current_user=current_user,
            target_user_id=request_owner_user_id,
        )

    async def _ensure_can_manage_offer_for_internal_user(
        self,
        *,
        current_user: CurrentUser,
        request_owner_user_id: str,
        offer_owner_user_id: str | None = None,
        allow_department_request_update: bool = False,
    ) -> None:

        if (
            allow_department_request_update
            and
            has_permission(current_user, PermissionCodes.DEPARTMENT_REQUESTS_UPDATE)
            and await self._is_user_inside_current_department_scope(
                current_user=current_user,
                target_user_id=request_owner_user_id,
            )
        ):
            return

        if (
            current_user.role_id in {
                settings.project_manager_role_id,
                settings.lead_economist_role_id,
                settings.economist_role_id,
            }
        ):
            # When department-request delegation should not apply, use strict
            # hierarchy scope to avoid implicit escalation from
            # `department.requests.update` to offer-level edits.
            if allow_department_request_update:
                can_manage_scope = await self._staff_scope.can_manage_request_owner(
                    current_user=current_user,
                    request_owner_user_id=request_owner_user_id,
                )
            else:
                can_manage_scope = await self._is_inside_hierarchy_management_scope(
                    current_user=current_user,
                    request_owner_user_id=request_owner_user_id,
                )
            if not can_manage_scope:
                raise Forbidden("Insufficient permissions to manage offer")

        if offer_owner_user_id is None:
            offer_owner_user_id = current_user.user_id
        OfferPolicy.ensure_can_manage_offer(
            current_user,
            offer_owner_user_id=offer_owner_user_id,
            request_owner_user_id=request_owner_user_id,
        )

    async def _ensure_can_update_offer_status(
        self,
        *,
        current_user: CurrentUser,
        request_owner_user_id: str,
        status: str,
    ) -> bool:
        if status == "accepted":
            if (
                has_permission(current_user, PermissionCodes.DEPARTMENT_OFFERS_ACCEPT)
                and await self._is_user_inside_current_department_scope(
                    current_user=current_user,
                    target_user_id=request_owner_user_id,
                )
            ):
                return True
        if status == "rejected":
            if (
                has_permission(current_user, PermissionCodes.DEPARTMENT_OFFERS_REJECT)
                and await self._is_user_inside_current_department_scope(
                    current_user=current_user,
                    target_user_id=request_owner_user_id,
                )
            ):
                return True

        require_permission(
            current_user,
            PermissionCodes.OFFERS_STATUS_UPDATE,
            message="Insufficient permissions to update offer status",
        )
        return False

    async def _ensure_can_update_offer_status_without_department_scope(
        self,
        *,
        current_user: CurrentUser,
        request_owner_user_id: str,
        offer_owner_user_id: str | None,
    ) -> None:
        if current_user.role_id in {
            settings.project_manager_role_id,
            settings.lead_economist_role_id,
            settings.economist_role_id,
        }:
            if not await self._is_inside_hierarchy_management_scope(
                current_user=current_user,
                request_owner_user_id=request_owner_user_id,
            ):
                raise Forbidden("Offer is outside your management scope")

        OfferPolicy.ensure_can_manage_offer(
            current_user,
            offer_owner_user_id=offer_owner_user_id,
            request_owner_user_id=request_owner_user_id,
        )

    async def _is_user_inside_current_department_scope(
        self,
        *,
        current_user: CurrentUser,
        target_user_id: str,
    ) -> bool:
        owner_ids = await self._department_scope.resolve_department_owner_ids_for_current_user(
            current_user=current_user,
        )
        return target_user_id in set(owner_ids)

    async def _is_inside_hierarchy_management_scope(
        self,
        *,
        current_user: CurrentUser,
        request_owner_user_id: str,
    ) -> bool:
        return await self._staff_scope.is_hierarchy_manager_of(
            current_user=current_user,
            request_owner_user_id=request_owner_user_id,
        )


    def _validate_offer_amount(self, value: float | None) -> None:
        if value is not None:
            validate_amount(value)
