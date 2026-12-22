"""Integration-style tests for offer lifecycle business scenarios."""

from __future__ import annotations

from datetime import datetime, timedelta, timezone
from types import SimpleNamespace

import pytest

from app.api.dependencies import get_current_user
from app.api.v1 import offers as offers_api
from app.core.config import settings
from app.domain.exceptions import Forbidden, Unauthorized
from app.domain.permissions import PermissionCodes
from app.schemas.actions import OfferActionsSchema, RequestActionsSchema


def _dt() -> datetime:
    return datetime.now(timezone.utc) + timedelta(days=14)


@pytest.mark.parametrize("operation", ["create", "eligible", "duplicates"])
def test_manual_offer_permission_does_not_bypass_request_scope(
    test_client, set_uow, set_current_user, make_current_user, operation,
):
    uow = _OfferLifecycleUow()
    set_uow(uow)
    set_current_user(make_current_user(
        user_id="lead-2", role_id=settings.lead_economist_role_id,
        permissions={PermissionCodes.OFFERS_MANUAL_CREATE},
    ))
    base = "/api/v1/requests/10/offers/manual"
    if operation == "create":
        response = test_client.post(base, data={
            "contractor_mode": "existing", "contractor_user_id": "contractor-1",
        })
    elif operation == "eligible":
        response = test_client.get(base + "/eligible-contractors")
    else:
        response = test_client.get(base + "/contractor-duplicates?company_name=Company")
    assert response.status_code == 403
    assert not uow.offers._offers




class _OfferRequestsRepo:
    def __init__(
        self,
        *,
        request_row: SimpleNamespace | None = None,
        visible_open: bool = True,
        hidden_for_contractor: bool = False,
        has_accepted_offer: bool = False,
    ) -> None:
        self._request_row = request_row or SimpleNamespace(
            id=10,
            id_user="owner-1",
            status="open",
            description="Open request",
            deadline_at=_dt(),
            initial_amount=100.0,
            final_amount=100.0,
            created_at=_dt(),
            updated_at=_dt(),
            closed_at=None,
            id_offer=None,
            id_plan=None,
            owner_phone=None,
            owner_mail=None,
        )
        self._visible_open = visible_open
        self._hidden_for_contractor = hidden_for_contractor
        self._has_accepted_offer = has_accepted_offer
        self.lifecycle_lock_calls: list[str] = []

    async def get_visible_open_by_id_for_contractor(self, *, request_id: str, contractor_user_id: str):
        _ = contractor_user_id
        if not self._visible_open or self._hidden_for_contractor:
            return None
        if str(request_id) != str(self._request_row.id):
            return None
        if self._request_row.status != "open":
            return None
        return self._request_row

    async def lock_offer_lifecycle(self, *, request_id: str) -> None:
        self.lifecycle_lock_calls.append(str(request_id))

    async def has_accepted_offer_for_request(self, *, request_id: str, exclude_offer_id: int | None = None) -> bool:
        _ = (request_id, exclude_offer_id)
        return self._has_accepted_offer

    async def get_visible_by_id_for_contractor(self, *, request_id: str, contractor_user_id: str):
        _ = contractor_user_id
        if self._hidden_for_contractor or str(request_id) != str(self._request_row.id):
            return None
        return self._request_row

    async def list_files(self, *, request_id: str):
        _ = request_id
        return []

    async def get_by_id(self, *, request_id: str):
        return self._request_row if str(request_id) == str(self._request_row.id) else None

    async def is_hidden_for_contractor(self, *, request_id: str, contractor_user_id: str) -> bool:
        _ = (request_id, contractor_user_id)
        return False


class _OfferRepo:
    def __init__(self) -> None:
        self._offers: dict[str, SimpleNamespace] = {}
        self._next_id = 100

    async def get_contractor_offer_for_request(self, *, request_id: str, contractor_user_id: str):
        for offer in self._offers.values():
            if offer.id_request == request_id and offer.id_user == contractor_user_id:
                return offer
        return None

    async def lock_contractor_offer_creation(self, *, request_id: str, contractor_user_id: str) -> None:
        _ = (request_id, contractor_user_id)

    async def create(self, *, request_id: str, contractor_user_id: str, offer_amount: float | None = None):
        offer = SimpleNamespace(
            id=self._next_id,
            id_request=str(request_id), id_user=contractor_user_id,
            status="submitted",
            offer_amount=offer_amount,
            created_at=_dt(),
            updated_at=_dt(),
        )
        self._offers[self._next_id] = offer
        self._next_id += 1
        return offer

    async def get_by_id(self, *, offer_id: int):
        return self._offers.get(offer_id)

    async def update_amount(self, *, offer, offer_amount: float) -> None:
        offer.offer_amount = offer_amount

    async def update_status(self, *, offer, status: str) -> None:
        offer.status = status

    async def list_offer_files(self, *, offer_id: int):
        _ = offer_id
        return []

    async def list_offer_files_by_offer_ids(self, *, offer_ids):
        _ = offer_ids
        return []

    async def list_by_request(self, *, request_id: str):
        return [offer for offer in self._offers.values() if offer.id_request == request_id]

    async def get_chat(self, *, offer_id: int):
        return SimpleNamespace(id=offer_id, last_message_id=None, last_message_at=None)


class _NoopUsersRepo:
    async def lock_status_change(self, *, user_id: str):
        pass

    async def map_statuses(self, *, user_ids: list[str]):
        return {user_id: getattr(self._users[user_id], "status", "active") for user_id in user_ids if user_id in self._users}

    def __init__(self) -> None:
        self._units = [
            (1, None),
            (2, 1),
            (3, 1),
        ]
        self._unit_details = [
            (1, "Department A", None),
            (2, "Lead 1 Module", 1),
            (3, "Lead 2 Module", 1),
        ]
        self._memberships = [
            ("pm-1", 1),
            ("lead-1", 2),
            ("econ-1", 2),
            ("owner-1", 2),
            ("operator-1", 1),
            ("lead-2", 3),
            ("econ-2", 3),
            ("contractor-1", 1),
            ("contractor-2", 1),
        ]
        self._users = {
            "pm-1": SimpleNamespace(id="pm-1", id_role=settings.project_manager_role_id, id_parent=None),
            "lead-1": SimpleNamespace(id="lead-1", id_role=settings.lead_economist_role_id, id_parent="pm-1"),
            "lead-2": SimpleNamespace(id="lead-2", id_role=settings.lead_economist_role_id, id_parent="pm-1"),
            "econ-1": SimpleNamespace(id="econ-1", id_role=settings.economist_role_id, id_parent="lead-1"),
            "econ-2": SimpleNamespace(id="econ-2", id_role=settings.economist_role_id, id_parent="lead-2"),
            "operator-1": SimpleNamespace(id="operator-1", id_role=settings.operator_role_id, id_parent=None),
            "owner-1": SimpleNamespace(id="owner-1", id_role=settings.lead_economist_role_id, id_parent="pm-1"),
            "contractor-1": SimpleNamespace(id="contractor-1", id_role=settings.contractor_role_id, id_parent=None),
            "contractor-2": SimpleNamespace(id="contractor-2", id_role=settings.contractor_role_id, id_parent=None),
        }

    async def get_by_id(self, user_id: str | None = None):
        if user_id is None:
            return None
        return self._users.get(user_id)

    async def has_legacy_messenger_account(self, *, user_id: str) -> bool:
        return user_id in {"contractor-1", "contractor-2"}

    async def list_active_user_parent_pairs(self):
        return [
            ("lead-1", "pm-1"),
            ("lead-2", "pm-1"),
            ("econ-1", "lead-1"),
            ("econ-2", "lead-2"),
        ]

    async def list_active_units(self):
        return list(self._units)

    async def list_active_unit_details(self):
        return list(self._unit_details)

    async def list_active_unit_memberships(self):
        return list(self._memberships)

class _NoopChatsRepo:
    async def get_chat_state_for_user(self, *, chat_id: int, user_id: str):
        _ = (chat_id, user_id)
        return None


class _NoopMessagesRepo:
    pass


class _NoopProfilesRepo:
    async def get_by_id(self, user_id: str):
        return SimpleNamespace(id=user_id, full_name="Name", phone=None, mail=None)


class _NoopCompanyContactsRepo:
    async def get_by_id(self, user_id: str):
        _ = user_id
        return None


class _NullUserContactChannelsRepo:
    async def get_primary_by_type(self, *, user_id: str, channel_type: str, include_inactive: bool = False):
        _ = (user_id, channel_type, include_inactive)
        return None

    async def list_by_user(self, *, user_id: str, channel_types: list[str], include_inactive: bool = True):
        _ = (user_id, channel_types, include_inactive)
        return []

    async def upsert_channel(
        self,
        *,
        user_id: str,
        channel_type: str,
        channel_value: str,
        is_verified: bool,
        is_primary: bool,
    ):
        _ = (user_id, is_primary)
        return SimpleNamespace(
            id=1,
            channel_type=channel_type,
            channel_value=channel_value,
            is_active=True,
            is_verified=is_verified,
        )

    async def flush(self) -> None:
        return None


class _NullUserNotificationPreferencesRepo:
    async def get_by_channel_id_and_type(self, *, channel_id: int, notification_type: str):
        _ = (channel_id, notification_type)
        return None

    async def list_by_channel_ids(self, *, channel_ids: list[int]):
        _ = channel_ids
        return []

    async def upsert(self, *, channel_id: int, notification_type: str, is_enabled: bool) -> None:
        _ = (channel_id, notification_type, is_enabled)


class _OfferLifecycleUow:
    def __init__(
        self,
        *,
        request_row: SimpleNamespace | None = None,
        visible_open: bool = True,
        hidden_for_contractor: bool = False,
        has_accepted_offer: bool = False,
    ) -> None:
        self.requests = _OfferRequestsRepo(
            request_row=request_row,
            visible_open=visible_open,
            hidden_for_contractor=hidden_for_contractor,
            has_accepted_offer=has_accepted_offer,
        )
        self.offers = _OfferRepo()
        self.chats = _NoopChatsRepo()
        self.files = object()
        self.messages = _NoopMessagesRepo()
        self.profiles = _NoopProfilesRepo()
        self.company_contacts = _NoopCompanyContactsRepo()
        self.users = _NoopUsersRepo()
        self.units = object()
        self.user_status_periods = None
        self.feedback = None
        self.user_auth_accounts = None
        self.user_contact_channels = _NullUserContactChannelsRepo()
        self.user_notification_preferences = _NullUserNotificationPreferencesRepo()
        self.economy_plans = None

    async def __aenter__(self):
        return self

    async def __aexit__(self, exc_type, exc, tb):
        _ = (exc_type, exc, tb)












def test_employee_with_manual_offer_permission_can_create_manual_offer(
    test_client,
    monkeypatch,
    set_current_user,
    make_current_user,
):
    class _FakeOfferService:
        async def create_manual_offer(
            self,
            *,
            current_user,
            request_id,
            contractor_user_id,
            contractor_data,
            offer_amount,
            files,
        ):
            _ = (contractor_user_id, contractor_data, offer_amount, files)
            if PermissionCodes.OFFERS_MANUAL_CREATE not in current_user.permissions:
                raise Forbidden("Insufficient permissions to create manual offer")
            return SimpleNamespace(
                offer_id=301,
                request_id=request_id,
                contractor_user_id="contractor-1",
                contractor_created=False,
            )

    monkeypatch.setattr(offers_api, "build_offer_service", lambda uow, file_service=None: _FakeOfferService())

    economist = make_current_user(
        role_id=settings.economist_role_id,
        permissions={PermissionCodes.OFFERS_MANUAL_CREATE},
    )
    set_current_user(economist)

    response = test_client.post(
        "/api/v1/requests/10/offers/manual",
        data={"contractor_mode": "existing", "contractor_user_id": "contractor-1"},
    )

    assert response.status_code == 200
    assert response.json()["data"]["offer_id"] == 301


def test_manual_offer_creation_without_permission_returns_403(
    test_client,
    monkeypatch,
    set_current_user,
    make_current_user,
):
    class _FakeOfferService:
        async def create_manual_offer(
            self,
            *,
            current_user,
            request_id,
            contractor_user_id,
            contractor_data,
            offer_amount,
            files,
        ):
            _ = (request_id, contractor_user_id, contractor_data, offer_amount, files)
            if PermissionCodes.OFFERS_MANUAL_CREATE not in current_user.permissions:
                raise Forbidden("Insufficient permissions to create manual offer")
            return SimpleNamespace(
                offer_id=301,
                request_id=10,
                contractor_user_id="contractor-1",
                contractor_created=False,
            )

    monkeypatch.setattr(offers_api, "build_offer_service", lambda uow, file_service=None: _FakeOfferService())
    no_access_user = make_current_user(
        role_id=settings.economist_role_id,
        permissions={PermissionCodes.REQUESTS_READ},
    )
    set_current_user(no_access_user)

    response = test_client.post(
        "/api/v1/requests/10/offers/manual",
        data={"contractor_mode": "existing", "contractor_user_id": "contractor-1"},
    )

    assert response.status_code == 403


def test_accept_offer_requires_status_update_permission(
    test_client,
    set_uow,
    set_current_user,
    make_current_user,
):
    uow = _OfferLifecycleUow()
    uow.offers._offers[210] = SimpleNamespace(
        id=210,
        id_request="10",
        id_user="contractor-1",
        status="submitted",
        offer_amount=100.0,
        created_at=_dt(),
        updated_at=_dt(),
    )
    set_uow(uow)
    user = make_current_user(
        role_id=settings.lead_economist_role_id,
        permissions={PermissionCodes.REQUESTS_UPDATE},
    )
    set_current_user(user)

    response = test_client.patch("/api/v1/offers/210/status", json={"status": "accepted"})

    assert response.status_code == 403
    assert uow.offers._offers[210].status == "submitted"

    allowed_user = make_current_user(
        user_id="owner-1",
        role_id=settings.lead_economist_role_id,
        permissions={PermissionCodes.OFFERS_STATUS_UPDATE, PermissionCodes.REQUESTS_UPDATE},
    )
    set_current_user(allowed_user)

    allowed_response = test_client.patch("/api/v1/offers/210/status", json={"status": "accepted"})

    assert allowed_response.status_code == 200
    assert uow.offers._offers[210].status == "accepted"


def test_department_request_update_without_department_offer_accept_cannot_accept_offer_in_parallel_branch(
    test_client,
    set_uow,
    set_current_user,
    make_current_user,
):
    request_row = SimpleNamespace(
        id=10,
        id_user="econ-2",
        status="open",
        description="Open request",
        deadline_at=_dt(),
        initial_amount=100.0,
        final_amount=100.0,
        created_at=_dt(),
        updated_at=_dt(),
        closed_at=None,
        id_offer=None,
        id_plan=None,
        owner_phone=None,
        owner_mail=None,
    )
    uow = _OfferLifecycleUow(request_row=request_row)
    uow.offers._offers[211] = SimpleNamespace(
        id=211,
        id_request="10",
        id_user="contractor-1",
        status="submitted",
        offer_amount=100.0,
        created_at=_dt(),
        updated_at=_dt(),
    )
    set_uow(uow)
    user = make_current_user(
        user_id="lead-1",
        role_id=settings.lead_economist_role_id,
        permissions={
            PermissionCodes.OFFERS_STATUS_UPDATE,
            PermissionCodes.REQUESTS_UPDATE,
            PermissionCodes.DEPARTMENT_REQUESTS_UPDATE,
        },
    )
    set_current_user(user)

    response = test_client.patch("/api/v1/offers/211/status", json={"status": "accepted"})

    assert response.status_code == 403
    assert uow.offers._offers[211].status == "submitted"


def test_department_offer_accept_allows_accept_inside_department_scope(
    test_client,
    set_uow,
    set_current_user,
    make_current_user,
):
    request_row = SimpleNamespace(
        id=10,
        id_user="econ-2",
        status="open",
        description="Open request",
        deadline_at=_dt(),
        initial_amount=100.0,
        final_amount=100.0,
        created_at=_dt(),
        updated_at=_dt(),
        closed_at=None,
        id_offer=None,
        id_plan=None,
        owner_phone=None,
        owner_mail=None,
    )
    uow = _OfferLifecycleUow(request_row=request_row)
    uow.offers._offers[212] = SimpleNamespace(
        id=212,
        id_request="10",
        id_user="contractor-1",
        status="submitted",
        offer_amount=100.0,
        created_at=_dt(),
        updated_at=_dt(),
    )
    set_uow(uow)
    user = make_current_user(
        user_id="lead-1",
        role_id=settings.lead_economist_role_id,
        permissions={PermissionCodes.DEPARTMENT_OFFERS_ACCEPT},
    )
    set_current_user(user)

    response = test_client.patch("/api/v1/offers/212/status", json={"status": "accepted"})

    assert response.status_code == 200
    assert uow.offers._offers[212].status == "accepted"


def test_department_request_update_without_department_offer_update_cannot_update_offer_amount_in_parallel_branch(
    test_client,
    set_uow,
    set_current_user,
    make_current_user,
):
    request_row = SimpleNamespace(
        id=10,
        id_user="econ-2",
        status="open",
        description="Open request",
        deadline_at=_dt(),
        initial_amount=100.0,
        final_amount=100.0,
        created_at=_dt(),
        updated_at=_dt(),
        closed_at=None,
        id_offer=None,
        id_plan=None,
        owner_phone=None,
        owner_mail=None,
    )
    uow = _OfferLifecycleUow(request_row=request_row)
    uow.offers._offers[213] = SimpleNamespace(
        id=213,
        id_request="10",
        id_user="contractor-1",
        status="submitted",
        offer_amount=100.0,
        created_at=_dt(),
        updated_at=_dt(),
    )
    set_uow(uow)
    user = make_current_user(
        user_id="lead-1",
        role_id=settings.lead_economist_role_id,
        permissions={
            PermissionCodes.OFFERS_AMOUNT_UPDATE,
            PermissionCodes.REQUESTS_UPDATE,
            PermissionCodes.DEPARTMENT_REQUESTS_UPDATE,
        },
    )
    set_current_user(user)

    response = test_client.patch("/api/v1/offers/213", json={"offer_amount": 87.0})

    assert response.status_code == 403
    assert uow.offers._offers[213].offer_amount == 100.0


def test_department_offer_update_allows_updating_offer_amount_inside_department_scope(
    test_client,
    set_uow,
    set_current_user,
    make_current_user,
):
    request_row = SimpleNamespace(
        id=10,
        id_user="econ-2",
        status="open",
        description="Open request",
        deadline_at=_dt(),
        initial_amount=100.0,
        final_amount=100.0,
        created_at=_dt(),
        updated_at=_dt(),
        closed_at=None,
        id_offer=None,
        id_plan=None,
    )
    uow = _OfferLifecycleUow(request_row=request_row)
    uow.offers._offers[214] = SimpleNamespace(
        id=214,
        id_request="10",
        id_user="contractor-1",
        status="submitted",
        offer_amount=100.0,
        created_at=_dt(),
        updated_at=_dt(),
    )
    set_uow(uow)
    user = make_current_user(
        user_id="lead-1",
        role_id=settings.lead_economist_role_id,
        permissions={PermissionCodes.DEPARTMENT_OFFERS_UPDATE},
    )
    set_current_user(user)

    response = test_client.patch("/api/v1/offers/214", json={"offer_amount": 87.0})

    assert response.status_code == 200
    assert uow.offers._offers[214].offer_amount == 87.0


def test_hierarchy_offer_update_requires_offers_update_without_department_delegation(
    test_client,
    set_uow,
    set_current_user,
    make_current_user,
):
    request_row = SimpleNamespace(
        id=10,
        id_user="owner-1",
        status="open",
        description="Open request",
        deadline_at=_dt(),
        initial_amount=100.0,
        final_amount=100.0,
        created_at=_dt(),
        updated_at=_dt(),
        closed_at=None,
        id_offer=None,
        id_plan=None,
        owner_phone=None,
        owner_mail=None,
    )
    uow = _OfferLifecycleUow(request_row=request_row)
    uow.offers._offers[215] = SimpleNamespace(
        id=215,
        id_request="10",
        id_user="contractor-1",
        status="submitted",
        offer_amount=100.0,
        created_at=_dt(),
        updated_at=_dt(),
    )
    set_uow(uow)
    user = make_current_user(
        user_id="pm-1",
        role_id=settings.project_manager_role_id,
        permissions={
            PermissionCodes.REQUESTS_UPDATE,
            PermissionCodes.OFFERS_AMOUNT_UPDATE,
        },
    )
    set_current_user(user)

    response = test_client.patch("/api/v1/offers/215", json={"offer_amount": 87.0})

    assert response.status_code == 403
    assert uow.offers._offers[215].offer_amount == 100.0


def test_offer_status_update_for_anonymous_user_returns_401(test_client, api_app):
    async def _anonymous():
        raise Unauthorized("Missing credentials")

    api_app.dependency_overrides[get_current_user] = _anonymous

    response = test_client.patch("/api/v1/offers/210/status", json={"status": "accepted"})

    assert response.status_code == 401


def test_cannot_accept_second_offer_for_same_request(
    test_client,
    set_uow,
    set_current_user,
    make_current_user,
):
    uow = _OfferLifecycleUow(has_accepted_offer=True)
    uow.offers._offers[231] = SimpleNamespace(
        id=231,
        id_request="10",
        id_user="contractor-2",
        status="submitted",
        offer_amount=90.0,
        created_at=_dt(),
        updated_at=_dt(),
    )
    set_uow(uow)
    set_current_user(
        make_current_user(
            user_id="owner-1",
            role_id=settings.lead_economist_role_id,
            permissions={PermissionCodes.OFFERS_STATUS_UPDATE, PermissionCodes.REQUESTS_UPDATE},
        )
    )

    response = test_client.patch("/api/v1/offers/231/status", json={"status": "accepted"})

    assert response.status_code == 409
    assert response.json()["detail"] == "Для заявки уже выбрано принятое КП"
    assert uow.offers._offers[231].status == "submitted"
    assert uow.requests.lifecycle_lock_calls == ["10"]


@pytest.mark.parametrize("contractor_status, expected_code", [("active", 200), ("inactive", 409), ("blacklist", 409)])
def test_accept_offer_enforces_contractor_status(test_client, set_uow, set_current_user, make_current_user,
                                                contractor_status, expected_code):
    uow = _OfferLifecycleUow()
    uow.users._users["contractor-1"].status = contractor_status
    uow.offers._offers[232] = SimpleNamespace(id=232, id_request="10", id_user="contractor-1",
        status="submitted", offer_amount=90.0, created_at=_dt(), updated_at=_dt())
    set_uow(uow)
    set_current_user(make_current_user(user_id="owner-1", role_id=settings.lead_economist_role_id,
        permissions={PermissionCodes.OFFERS_STATUS_UPDATE, PermissionCodes.REQUESTS_UPDATE}))
    response = test_client.patch("/api/v1/offers/232/status", json={"status": "accepted"})
    assert response.status_code == expected_code
    assert uow.offers._offers[232].status == ("accepted" if contractor_status == "active" else "submitted")


def test_cannot_accept_offer_for_closed_or_cancelled_request(
    test_client,
    set_uow,
    set_current_user,
    make_current_user,
):
    closed_request = SimpleNamespace(
        id=10,
        id_user="owner-1",
        status="closed",
        description="Closed request",
        deadline_at=_dt(),
        initial_amount=100.0,
        final_amount=100.0,
        created_at=_dt(),
        updated_at=_dt(),
        closed_at=_dt(),
        id_offer=None,
        id_plan=None,
        owner_phone=None,
        owner_mail=None,
    )
    uow = _OfferLifecycleUow(request_row=closed_request)
    uow.offers._offers[230] = SimpleNamespace(
        id=230,
        id_request="10",
        id_user="contractor-1",
        status="submitted",
        offer_amount=100.0,
        created_at=_dt(),
        updated_at=_dt(),
    )
    set_uow(uow)
    user = make_current_user(
        user_id="owner-1",
        role_id=settings.lead_economist_role_id,
        permissions={PermissionCodes.OFFERS_STATUS_UPDATE, PermissionCodes.REQUESTS_UPDATE},
    )
    set_current_user(user)

    response = test_client.patch("/api/v1/offers/230/status", json={"status": "accepted"})

    assert response.status_code == 409
