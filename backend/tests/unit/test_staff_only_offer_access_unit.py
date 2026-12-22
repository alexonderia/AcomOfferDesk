from types import SimpleNamespace
from unittest.mock import AsyncMock

import pytest

from app.api import dependencies
from app.api.v1 import ws
from app.api.action_flags import OfferActionBuilder
from app.core.config import settings
from app.domain.exceptions import Forbidden, Unauthorized
from app.domain.permissions import get_role_permissions_map
from app.services.offers import OfferService
from app.services.manual_contractors import ManualContractorService
from app.domain.user_models import ManualContractorUpdateInput


@pytest.mark.asyncio
@pytest.mark.parametrize("offer_status", ["submitted", "accepted", "rejected"])
async def test_economist_edits_own_offer_regardless_of_status(make_current_user, offer_status):
    actor = make_current_user(user_id="economist", role_id=settings.economist_role_id,
        permissions=get_role_permissions_map()[settings.economist_role_id])
    request = SimpleNamespace(id="req", id_user=actor.user_id, status="review")
    offer = SimpleNamespace(id=10, id_user="company", id_request=request.id,
        status=offer_status, offer_amount=50)
    requests, offers, files = AsyncMock(), AsyncMock(), AsyncMock()
    requests.get_by_id.return_value = request
    offers.get_by_id.return_value = offer
    offers.detach_file.return_value = True
    files.create_offer_file.return_value = SimpleNamespace(id=20, original_name="КП.pdf")

    async def update_amount(*, offer, offer_amount):
        offer.offer_amount = offer_amount

    offers.update_amount.side_effect = update_amount
    service = OfferService(requests=requests, offers=offers, files=AsyncMock(),
        profiles=AsyncMock(), company_contacts=AsyncMock(), users=AsyncMock(), file_service=files)

    assert await service.update_amount(current_user=actor, offer_id=10, offer_amount=75) == 75
    assert await service.add_file(current_user=actor, offer_id=10,
        upload=SimpleNamespace(original_name="КП.pdf")) == 20
    await service.remove_file(current_user=actor, offer_id=10, file_id=20)
    assert requests.lock_offer_lifecycle.await_count == 3
    actions = OfferActionBuilder.build(actor, offer_owner_user_id="company",
        contractor_user_id="company", request_owner_user_id=actor.user_id,
        request_status="review", offer_status=offer_status, can_manage_in_scope=True)
    assert actions.can_edit_amount and actions.can_upload_files and actions.can_delete_files


@pytest.mark.asyncio
async def test_request_delegation_does_not_grant_foreign_offer_edits(make_current_user):
    permissions = get_role_permissions_map()[settings.economist_role_id] | {"department.requests.update"}
    actor = make_current_user(user_id="economist", role_id=settings.economist_role_id, permissions=permissions)
    request = SimpleNamespace(id="req", id_user="peer", status="open")
    offer = SimpleNamespace(id=10, id_user="company", id_request="req", status="submitted", offer_amount=50)
    requests, offers = AsyncMock(), AsyncMock()
    requests.get_by_id.return_value = request
    offers.get_by_id.return_value = offer
    users = AsyncMock()
    users.list_active_units.return_value = []
    users.list_active_unit_memberships.return_value = []
    service = OfferService(requests=requests, offers=offers, files=AsyncMock(),
        profiles=AsyncMock(), company_contacts=AsyncMock(), users=users)
    with pytest.raises(Forbidden):
        await service.update_amount(current_user=actor, offer_id=10, offer_amount=75)
    offers.update_amount.assert_not_awaited()


@pytest.mark.asyncio
@pytest.mark.parametrize("local_role,token_role", [(3, 6), (6, 3), (3, 3)])
async def test_old_contractor_identity_is_rejected_before_session(monkeypatch, local_role, token_role):
    uow = AsyncMock()
    uow.__aenter__.return_value = uow
    uow.user_auth_accounts.get_by_provider_subject.return_value = SimpleNamespace(id_user="old-company")
    uow.users.get_by_id.return_value = SimpleNamespace(id="old-company", id_role=local_role, status="active")
    monkeypatch.setattr(dependencies, "UnitOfWork", lambda: uow)
    with pytest.raises(Unauthorized):
        await dependencies.resolve_iam_current_user(SimpleNamespace(account_id="old-identity", role_id=token_role))


@pytest.mark.asyncio
@pytest.mark.parametrize("company_root", [1, 2])
async def test_company_edit_checks_employee_root_scope_before_reading_contacts(make_current_user, company_root):
    actor = make_current_user(user_id="economist", role_id=settings.economist_role_id,
        permissions=get_role_permissions_map()[settings.economist_role_id])
    users, profiles, companies = AsyncMock(), AsyncMock(), AsyncMock()
    users.get_by_id.return_value = SimpleNamespace(id="company", id_role=3)
    users.list_active_units.return_value = [(1, None), (2, None)]
    users.list_active_unit_memberships.return_value = [(actor.user_id, 1), ("company", company_root)]
    profile = SimpleNamespace()
    company = SimpleNamespace(address="Старый адрес")
    profiles.get_by_id.return_value = profile
    companies.get_by_id.return_value = company
    service = ManualContractorService(users, profiles, companies, units=object())
    if company_root == 2:
        with pytest.raises(Forbidden):
            await service.update_manual_contractor(current_user=actor, user_id="company",
                data=ManualContractorUpdateInput(address="Новый адрес"))
        profiles.get_by_id.assert_not_awaited()
        companies.get_by_id.assert_not_awaited()
    else:
        assert await service.update_manual_contractor(current_user=actor, user_id="company",
            data=ManualContractorUpdateInput(address="Новый адрес")) == "company"
        assert company.address == "Новый адрес"


@pytest.mark.asyncio
async def test_old_contractor_websocket_ticket_cannot_open_connection(monkeypatch):
    service = SimpleNamespace(consume_ticket=AsyncMock(return_value=SimpleNamespace(role_id=3)))
    monkeypatch.setattr(ws, "get_ws_ticket_service", lambda: service)
    with pytest.raises(Unauthorized):
        await ws._get_current_user_from_websocket_with_purpose(
            SimpleNamespace(query_params={"ticket": "old-company-ticket"}),
            expected_purpose="realtime_ws",
        )
