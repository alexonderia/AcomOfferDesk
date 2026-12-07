from types import SimpleNamespace
from unittest.mock import AsyncMock

import pytest

from app.core.config import settings
from app.domain.exceptions import Forbidden
from app.domain.permissions import PermissionCodes, get_role_permissions_map
from app.services.contractor_units import ContractorUnitService
from app.services.contractors import ContractorService
from app.scripts.seed_iam_rbac import build_rbac_matrix


def test_all_internal_roles_receive_binding_permission_in_iam_seed():
    for role, permissions in get_role_permissions_map().items():
        assert (PermissionCodes.CONTRACTORS_UNITS_MANAGE in permissions) == (role != settings.contractor_role_id)
    matrix = build_rbac_matrix()
    assert "contractors.units.manage" in matrix["operator"]
    assert "contractor" not in matrix


def context():
    users, units = AsyncMock(), AsyncMock()
    users.list_active_units.return_value = [(10, None), (11, 10), (20, None)]
    users.list_active_unit_memberships.return_value = [("actor", 11), ("other", 20), ("company", 20)]
    users.get_by_id.return_value = SimpleNamespace(id="company", id_role=3, status="active")
    units.list_units.return_value = [SimpleNamespace(id=10, id_parent=None, name="Свой"), SimpleNamespace(id=20, id_parent=None, name="Чужой")]
    units.list_user_root_unit_ids.side_effect = lambda *, user_id: [10] if user_id == "actor" else [20]
    units.get_member.return_value = None
    users.get_with_profile_and_company_contacts.return_value = (None, None, SimpleNamespace(company_name="Компания"))
    users.list_by_ids_with_profiles_and_roles.return_value = [(SimpleNamespace(id="actor", id_role=6, status="active"), None, None)]
    return users, units


@pytest.mark.asyncio
async def test_user_can_add_any_contractor_only_to_own_root_and_never_remove_foreign_binding(make_current_user):
    users, units = context()
    events = []
    service = ContractorUnitService(users=users, units=units, process_event_recorder=events.append)
    actor = make_current_user(user_id="actor", role_id=6, permissions={"contractors.units.manage"})
    state = await service.update_bindings(current_user=actor, contractor_user_id="company", root_unit_ids={10})
    assert [(item.unit_id, item.can_manage) for item in state.items] == [(10, True)]
    units.add_member.assert_awaited_once()
    units.deactivate_contractor_memberships_in_root.assert_not_awaited()
    assert len(events) == 1
    assert events[0].payload["unit_id"] == 10
    assert events[0].payload["recipient_user_ids"] == ["actor"]
    assert events[0].payload["is_bound"] is True


@pytest.mark.asyncio
async def test_foreign_root_in_submitted_payload_is_rejected_before_changes(make_current_user):
    users, units = context()
    service = ContractorUnitService(users=users, units=units)
    with pytest.raises(Forbidden):
        await service.update_bindings(current_user=make_current_user(user_id="actor", permissions={"contractors.units.manage"}),
                                      contractor_user_id="company", root_unit_ids={20})
    units.add_member.assert_not_awaited()
    units.deactivate_contractor_memberships_in_root.assert_not_awaited()


@pytest.mark.asyncio
async def test_unchanged_submission_emits_no_notification(make_current_user):
    users, units = context()
    events = []
    service = ContractorUnitService(users=users, units=units, process_event_recorder=events.append)
    await service.update_bindings(current_user=make_current_user(user_id="actor", permissions={"contractors.units.manage"}),
                                  contractor_user_id="company", root_unit_ids=set())
    assert events == []


@pytest.mark.asyncio
async def test_catalog_mode_lists_unassigned_contractors_without_profile_read(make_current_user):
    users, units = context()
    users.list_contractors_page.return_value = [(SimpleNamespace(id="company", id_role=3, status="active", created_at=None, updated_at=None), None, None, None, None)], 1
    users.map_primary_email_verified.return_value = {}
    service = ContractorService(users, AsyncMock(), units)
    actor = make_current_user(user_id="actor", permissions={"contractors.units.manage"})
    catalog = await service.list_contractors(current_user=actor, for_unit_bindings=True)
    assert [item.user_id for item in catalog.items] == ["company"]
    assert [item.unit_id for item in catalog.items[0].root_unit_bindings.items] == [10]
    assert catalog.items[0].root_unit_bindings.items[0].is_bound is False
    with pytest.raises(Forbidden):
        await service.list_contractors(current_user=actor)


@pytest.mark.asyncio
async def test_request_scope_uses_current_assignment():
    users, units = context()
    users.list_active_unit_memberships.return_value = [("actor", 11), ("company", 10)]
    scope = ContractorUnitService(users=users, units=units)
    assert await scope.can_contractor_access_request_owner(contractor_user_id="company", request_owner_user_id="actor")
    users.list_active_unit_memberships.return_value = [("actor", 11), ("company", 20)]
    updated_scope = ContractorUnitService(users=users, units=units)
    assert not await updated_scope.can_contractor_access_request_owner(contractor_user_id="company", request_owner_user_id="actor")
