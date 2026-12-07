from types import SimpleNamespace
from datetime import datetime
from unittest.mock import AsyncMock

import pytest

from app.core.config import settings
from app.domain.exceptions import Conflict, Forbidden
from app.domain.permissions import PermissionCodes
from app.schemas.offers import ManualOfferEligibleContractorItem
from app.services.offers import OfferService
from app.services.users import ManualContractorService


@pytest.fixture
def manual_offer_context(make_current_user):
    owner = SimpleNamespace(id="economist-1", id_role=settings.economist_role_id)
    contractor = SimpleNamespace(id="contractor-1", id_role=settings.contractor_role_id, status="active")
    users = AsyncMock()
    users.get_by_id.side_effect = lambda user_id: {owner.id: owner, contractor.id: contractor}.get(user_id)
    users.list_contractors.return_value = [(contractor, None, None, None, None)]
    users.list_active_units.return_value = [(101, None), (102, None)]
    users.list_active_unit_memberships.return_value = [(owner.id, 101), (contractor.id, 101)]
    request = SimpleNamespace(id="request-1", id_user=owner.id, status="open")
    requests = AsyncMock()
    requests.get_by_id.return_value = request
    requests.is_hidden_for_contractor.return_value = False
    offers = AsyncMock()
    offers.get_contractor_offer_for_request.return_value = None
    offers.create.return_value = SimpleNamespace(id=60)
    service = OfferService(files=AsyncMock(),
        requests=requests, offers=offers, users=users, units=AsyncMock(),
        profiles=AsyncMock(), company_contacts=AsyncMock(),
    )
    return SimpleNamespace(
        service=service, owner=owner, contractor=contractor, users=users,
        requests=requests, request=request, offers=offers,
        actor=make_current_user(user_id=owner.id, permissions={PermissionCodes.OFFERS_MANUAL_CREATE}),
    )


@pytest.mark.asyncio
@pytest.mark.parametrize("is_bound", [False, True])
async def test_manual_offer_contractors_use_current_bindings_regardless_of_request_date(manual_offer_context, is_bound):
    ctx = manual_offer_context
    ctx.users.list_active_unit_memberships.return_value = [
        (ctx.owner.id, 101), (ctx.contractor.id, 101 if is_bound else 102),
    ]
    for created_at in [datetime(2030, 1, 1), datetime(2030, 1, 3)]:
        ctx.request.created_at = created_at
        eligible = await ctx.service.list_eligible_contractors_for_manual_offer(current_user=ctx.actor, request_id=ctx.request.id)
        assert bool(eligible) == is_bound


@pytest.mark.asyncio
@pytest.mark.parametrize("status", [None, "deleted", "submitted", "accepted", "rejected"])
async def test_existing_offer_stays_visible_with_server_selection_state(manual_offer_context, status):
    ctx = manual_offer_context
    ctx.offers.get_contractor_offer_for_request.return_value = (
        SimpleNamespace(status=status) if status is not None else None
    )

    items = await ctx.service.list_eligible_contractors_for_manual_offer(
        current_user=ctx.actor, request_id=ctx.request.id,
    )

    assert len(items) == 1
    item = ManualOfferEligibleContractorItem(**items[0].__dict__).model_dump()
    assert item["user_id"] == ctx.contractor.id
    assert item["can_select"] is (status in {None, "deleted"})
    assert item["disabled_reason"] == (
        None if status in {None, "deleted"}
        else "Данный контрагент уже приложил КП к текущей заявке"
    )


@pytest.mark.asyncio
@pytest.mark.parametrize("restriction", ["inactive", "hidden", "outside_scope", "operator_owner", "closed"])
async def test_existing_offer_does_not_bypass_other_list_restrictions(manual_offer_context, restriction):
    ctx = manual_offer_context
    ctx.offers.get_contractor_offer_for_request.return_value = SimpleNamespace(status="submitted")
    if restriction == "inactive":
        ctx.contractor.status = "inactive"
    elif restriction == "hidden":
        ctx.requests.is_hidden_for_contractor.return_value = True
    elif restriction == "outside_scope":
        ctx.users.list_active_unit_memberships.return_value = [(ctx.owner.id, 101), (ctx.contractor.id, 102)]
    elif restriction == "operator_owner":
        ctx.owner.id_role = settings.operator_role_id
    else:
        ctx.request.status = "closed"

    assert await ctx.service.list_eligible_contractors_for_manual_offer(
        current_user=ctx.actor, request_id=ctx.request.id,
    ) == []


@pytest.mark.asyncio
@pytest.mark.parametrize("status", ["submitted", "accepted", "rejected"])
async def test_disabled_contractor_cannot_be_submitted_directly(manual_offer_context, status):
    ctx = manual_offer_context
    ctx.offers.get_contractor_offer_for_request.return_value = SimpleNamespace(status=status)

    with pytest.raises(Conflict, match="уже существует КП"):
        await ctx.service.create_manual_offer(
            current_user=ctx.actor, request_id=ctx.request.id,
            contractor_user_id=ctx.contractor.id, contractor_data=None,
        )
    ctx.offers.create.assert_not_awaited()


@pytest.mark.asyncio
@pytest.mark.parametrize("status", [None, "deleted"])
async def test_selectable_contractor_can_create_offer(manual_offer_context, status):
    ctx = manual_offer_context
    ctx.offers.get_contractor_offer_for_request.return_value = (
        SimpleNamespace(status=status) if status is not None else None
    )

    result = await ctx.service.create_manual_offer(
        current_user=ctx.actor, request_id=ctx.request.id,
        contractor_user_id=ctx.contractor.id, contractor_data=None,
    )

    assert result.offer_id == 60
    ctx.offers.create.assert_awaited_once_with(
        request_id=ctx.request.id, contractor_user_id=ctx.contractor.id, offer_amount=None,
    )


@pytest.mark.asyncio
async def test_manual_offer_observes_closure_while_waiting_for_lock(manual_offer_context):
    ctx = manual_offer_context

    async def close_request(**kwargs):
        ctx.request.status = "closed"

    ctx.requests.lock_offer_lifecycle.side_effect = close_request
    with pytest.raises(Conflict, match="open request"):
        await ctx.service.create_manual_offer(
            current_user=ctx.actor, request_id=ctx.request.id,
            contractor_user_id=ctx.contractor.id, contractor_data=None,
        )
    ctx.offers.create.assert_not_awaited()


@pytest.mark.asyncio
async def test_manual_offer_observes_duplicate_created_while_waiting(manual_offer_context):
    ctx = manual_offer_context

    async def create_competing_offer(**kwargs):
        ctx.offers.get_contractor_offer_for_request.return_value = SimpleNamespace(status="submitted")

    ctx.offers.lock_contractor_offer_creation.side_effect = create_competing_offer
    with pytest.raises(Conflict, match="уже существует КП"):
        await ctx.service.create_manual_offer(
            current_user=ctx.actor, request_id=ctx.request.id,
            contractor_user_id=ctx.contractor.id, contractor_data=None,
        )
    ctx.offers.create.assert_not_awaited()


@pytest.mark.asyncio
@pytest.mark.parametrize("operation", ["amount", "add_file", "remove_file", "accept", "reject", "delete"])
async def test_deleted_offer_cannot_be_changed_or_restored(manual_offer_context, operation):
    ctx = manual_offer_context
    offer = SimpleNamespace(id=60, id_request=ctx.request.id, id_user=ctx.contractor.id, status="deleted")
    ctx.offers.get_by_id.return_value = offer
    with pytest.raises(Conflict, match="Удалённое КП"):
        if operation == "amount":
            await ctx.service.update_amount(current_user=ctx.actor, offer_id=offer.id, offer_amount=10)
        elif operation == "add_file":
            await ctx.service.add_file(current_user=ctx.actor, offer_id=offer.id, upload=SimpleNamespace())
        elif operation == "remove_file":
            await ctx.service.remove_file(current_user=ctx.actor, offer_id=offer.id, file_id=1)
        else:
            status = {"accept": "accepted", "reject": "rejected", "delete": "deleted"}[operation]
            await ctx.service.update_status(current_user=ctx.actor, offer_id=offer.id, status=status)
    ctx.offers.update_status.assert_not_awaited()
    ctx.offers.update_amount.assert_not_awaited()
    ctx.offers.attach_file.assert_not_awaited()
    ctx.offers.detach_file.assert_not_awaited()


@pytest.mark.asyncio
async def test_list_requires_manual_offer_permission(manual_offer_context, make_current_user):
    ctx = manual_offer_context
    with pytest.raises(Forbidden):
        await ctx.service.list_eligible_contractors_for_manual_offer(
            current_user=make_current_user(user_id=ctx.owner.id), request_id=ctx.request.id,
        )


@pytest.mark.asyncio
@pytest.mark.parametrize("query", [
    {"company_name": "бетон"}, {"inn": "770708"}, {"company_mail": "office@"},
])
@pytest.mark.parametrize("offer_status", [None, "submitted", "deleted"])
async def test_request_duplicate_search_uses_offer_permission_and_selection_flags(manual_offer_context, query, offer_status):
    ctx = manual_offer_context
    ctx.contractor.created_at = ctx.contractor.updated_at = None
    company = SimpleNamespace(
        company_name="ООО Бетон", inn="7707083893", phone="+79991234567",
        mail="office@example.com", address=None, note=None,
    )
    row = (ctx.contractor, None, company, None, None)
    ctx.users.list_contractors.return_value = [row]
    ctx.users.list_contractors_page.return_value = ([row], 1)
    ctx.offers.get_contractor_offer_for_request.return_value = (
        SimpleNamespace(status=offer_status) if offer_status else None
    )

    items = await ctx.service.list_manual_offer_contractor_duplicates(
        current_user=ctx.actor, request_id=ctx.request.id, **query,
    )

    assert len(items) == 1
    assert items[0].user_id == ctx.contractor.id
    assert items[0].inn == "7707083893"
    assert items[0].can_select is (offer_status != "submitted")
    assert bool(items[0].disabled_reason) is (offer_status == "submitted")
    # Directory permission is independent and must remain protected.
    directory = ManualContractorService(ctx.users, AsyncMock(), AsyncMock(), AsyncMock())
    with pytest.raises(Forbidden):
        await directory.list_possible_duplicates(current_user=ctx.actor, **query)


@pytest.mark.asyncio
@pytest.mark.parametrize("restriction", ["inactive", "hidden", "outside_scope", "operator_owner", "closed", "foreign_owner", "no_permission"])
async def test_request_duplicate_search_does_not_leak_ineligible_contractors(manual_offer_context, make_current_user, restriction):
    ctx = manual_offer_context
    if restriction == "inactive":
        ctx.contractor.status = "inactive"
    elif restriction == "hidden":
        ctx.requests.is_hidden_for_contractor.return_value = True
    elif restriction == "outside_scope":
        ctx.users.list_active_unit_memberships.return_value = [(ctx.owner.id, 101), (ctx.contractor.id, 102)]
    elif restriction == "operator_owner":
        ctx.owner.id_role = settings.operator_role_id
    elif restriction == "closed":
        ctx.request.status = "closed"
    elif restriction == "foreign_owner":
        ctx.request.id_user = "another-economist"
    else:
        ctx.actor = make_current_user(user_id=ctx.owner.id)

    if restriction in {"foreign_owner", "no_permission"}:
        with pytest.raises(Forbidden):
            await ctx.service.list_manual_offer_contractor_duplicates(
                current_user=ctx.actor, request_id=ctx.request.id, company_name="Бетон",
            )
    else:
        assert await ctx.service.list_manual_offer_contractor_duplicates(
            current_user=ctx.actor, request_id=ctx.request.id, company_name="Бетон",
        ) == []
    ctx.users.list_contractors_page.assert_not_awaited()


@pytest.mark.asyncio
async def test_request_duplicate_search_filters_repository_results_to_authorized_ids(manual_offer_context):
    ctx = manual_offer_context
    outside_contractor = SimpleNamespace(id="outside", status="active", created_at=None, updated_at=None)
    company = SimpleNamespace(company_name="ООО Бетон", inn="7707083893", phone=None, mail=None, address=None, note=None)
    ctx.users.list_contractors_page.return_value = ([(outside_contractor, None, company, None, None)], 1)

    assert await ctx.service.list_manual_offer_contractor_duplicates(
        current_user=ctx.actor, request_id=ctx.request.id, company_name="Бетон",
    ) == []
