"""Integration-style API contract tests.

Focus:
- request/offer payload contract shape (`actions` present, no duplicated global permissions);
- amount visibility rules in details responses;
- negative authorization scenarios returning 403.
"""

from __future__ import annotations

from datetime import datetime, timezone
from types import SimpleNamespace
import pytest

from app.api.v1 import offers as offers_api
from app.api.v1 import requests as requests_api
from app.core.config import settings
from app.domain.exceptions import Forbidden
from app.domain.permissions import PermissionCodes
from app.schemas.actions import OfferActionsSchema, RequestActionsSchema
from app.services.requests import OfferItem, RequestDetailItem, RequestFileItem, RequestListItem


def _dt() -> datetime:
    return datetime(2026, 5, 7, 10, 0, tzinfo=timezone.utc)


@pytest.mark.parametrize("viewer_role", [settings.lead_economist_role_id, settings.contractor_role_id])
def test_requests_list_contract_has_item_actions_without_top_level_permissions(
    test_client,
    monkeypatch,
    set_current_user,
    make_current_user,
    viewer_role,
):
    user = make_current_user(
        role_id=viewer_role,
        permissions={PermissionCodes.REQUESTS_READ, PermissionCodes.REQUESTS_AMOUNTS_READ},
    )
    set_current_user(user)

    async def _fake_list_requests(self, *, current_user):
        _ = current_user
        return [
            RequestListItem(
                request_id=1,
                description="Request 1",
                status="open",
                status_label="open",
                deadline_at=_dt(),
                created_at=_dt(),
                updated_at=_dt(),
                closed_at=None,
                owner_user_id="owner-1",
                owner_full_name="Owner",
                owner_warning="Заявка не распределена: ответственный сотрудник неактивен.",
                chosen_offer_id=None,
                id_plan=None,
                count_submitted=0,
                count_deleted_alert=0,
                count_accepted_total=0,
                count_rejected_total=0,
                files=[RequestFileItem(id=101, path="uploads/f1.pdf", name="f1.pdf")],
            )
        ]

    monkeypatch.setattr(requests_api.RequestService, "list_requests", _fake_list_requests)

    response = test_client.get("/api/v1/requests")

    assert response.status_code == 200
    data = response.json()["data"]
    assert "permissions" not in data
    assert len(data["items"]) == 1
    assert "actions" in data["items"][0]
    assert data["items"][0]["owner_warning"] == (
        None if viewer_role == settings.contractor_role_id
        else "Заявка не распределена: ответственный сотрудник неактивен."
    )




def test_request_details_contract_contains_actions_and_hides_amounts_without_permission(
    test_client,
    monkeypatch,
    set_current_user,
    make_current_user,
):
    user = make_current_user(
        role_id=settings.economist_role_id,
        permissions={PermissionCodes.REQUESTS_READ},
    )
    set_current_user(user)

    async def _fake_get_request_details(self, *, current_user, request_id):
        _ = (current_user, request_id)
        return RequestDetailItem(
            request_id=3,
            description="Detailed request",
            status="open",
            status_label="open",
            initial_amount=1500.0,
            final_amount=1200.0,
            deadline_at=_dt(),
            created_at=_dt(),
            updated_at=_dt(),
            closed_at=None,
            owner_user_id="owner-3",
            owner_full_name="Owner 3",
            owner_phone="+7 900 333-44-55",
            owner_mail="owner3@example.com",
            chosen_offer_id=None,
            id_plan=3,
            plan_name="April Plan",
            count_submitted=1,
            count_deleted_alert=0,
            count_accepted_total=0,
            count_rejected_total=0,
            files=[],
            offers=[
                OfferItem(
                    offer_id=70,
                    contractor_user_id="contractor-1",
                    status="submitted",
                    status_label="submitted",
                    offer_amount=999.0,
                    created_at=_dt(),
                    updated_at=_dt(),
                    offer_workspace_url="/api/v1/offers/70/workspace",
                    contractor_full_name="Contractor",
                    contractor_phone=None,
                    contractor_mail=None,
                    contractor_inn=None,
                    contractor_company_name=None,
                    contractor_company_phone=None,
                    contractor_company_mail=None,
                    contractor_contact_phone=None,
                    contractor_contact_mail=None,
                    files=[],
                )
            ],
        )

    monkeypatch.setattr(requests_api.RequestService, "get_request_details", _fake_get_request_details)

    def _fake_request_actions(*args, **kwargs):
        _ = (args, kwargs)
        return RequestActionsSchema(can_view_details=True, can_view_amounts=False)

    def _fake_offer_actions(*args, **kwargs):
        _ = (args, kwargs)
        return OfferActionsSchema(can_open_workspace=True)

    monkeypatch.setattr(requests_api.RequestActionBuilder, "build", staticmethod(_fake_request_actions))
    monkeypatch.setattr(requests_api.OfferActionBuilder, "build", staticmethod(_fake_offer_actions))

    response = test_client.get("/api/v1/requests/3")

    assert response.status_code == 200
    item = response.json()["data"]["item"]
    assert item["initial_amount"] is None
    assert item["final_amount"] is None
    assert item["owner_phone"] == "+7 900 333-44-55"
    assert item["owner_mail"] == "owner3@example.com"
    assert item["plan_name"] == "April Plan"
    assert "actions" in item
    assert item["offers"]
    assert "actions" in item["offers"][0]


def test_negative_authorization_file_download_forbidden_without_access(
    test_client,
    set_current_user,
    make_current_user,
):
    user = make_current_user(
        role_id=settings.contractor_role_id,
        permissions={PermissionCodes.REQUESTS_READ},
    )
    set_current_user(user)

    response = test_client.get("/api/v1/files/1/download")

    assert response.status_code == 403


def test_negative_authorization_inactive_user_forbidden_even_with_permission(
    test_client,
    set_current_user,
    make_current_user,
):
    user = make_current_user(
        role_id=settings.lead_economist_role_id,
        status="inactive",
        permissions={PermissionCodes.FILES_DOWNLOAD},
    )
    set_current_user(user)

    response = test_client.get("/api/v1/files/1/download")

    assert response.status_code == 403


def test_negative_authorization_scope_forbidden_on_update(
    test_client,
    monkeypatch,
    set_current_user,
    make_current_user,
):
    user = make_current_user(
        role_id=settings.economist_role_id,
        permissions={PermissionCodes.REQUESTS_UPDATE},
    )
    set_current_user(user)

    async def _forbidden_update(self, *, current_user, request_id, data):
        _ = (self, current_user, request_id, data)
        raise Forbidden("Request is outside your management scope")

    monkeypatch.setattr(requests_api.RequestService, "update_request", _forbidden_update)

    response = test_client.patch(
        "/api/v1/requests/999",
        json={"status": "open"},
    )

    assert response.status_code == 403
