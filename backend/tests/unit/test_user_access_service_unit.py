from types import SimpleNamespace
from unittest.mock import AsyncMock

import pytest

from app.api.action_flags import UserActionBuilder
from app.core.config import settings
from app.domain.auth_context import CurrentUser
from app.domain.exceptions import Conflict, Forbidden, NotFound
from app.domain.permission_catalog import PERMISSION_DETAILS, PERMISSION_GROUPS, PERMISSION_LABELS
from app.domain.permissions import get_known_permissions
from app.infrastructure.iam_client import IamAccountPermissions
from app.services.iam_permission_grants import IamPermissionGrantsService
from app.services.user_access import UserAccessService


def actor(role_id=None, *, status="active"):
    return CurrentUser(
        user_id="sa", iam_account_id="iam-sa", iam_session_id="session-sa",
        system_role="superadmin", role_id=role_id or settings.superadmin_role_id,
        status=status, permissions=get_known_permissions(),
    )


@pytest.fixture
def setup_access():
    users = SimpleNamespace(get_by_id=AsyncMock(return_value=SimpleNamespace(
        id="employee", id_role=settings.economist_role_id,
    )))
    accounts = SimpleNamespace(get_by_user_provider=AsyncMock(return_value=SimpleNamespace(
        external_subject_id="iam-employee",
    )))
    role = frozenset({"requests.read"})
    grants = frozenset({"requests.read", "offers.update"})
    iam = SimpleNamespace(
        get_credential_state=AsyncMock(return_value=SimpleNamespace(id="iam-employee", login="employee", role="economist")),
        get_account_permissions=AsyncMock(return_value=IamAccountPermissions(role, grants, role | grants)),
        replace_account_permission_grants=AsyncMock(),
    )

    async def replace(*, account_id, permissions, managed_permissions):
        assert account_id == "iam-employee"
        permissions = (iam.get_account_permissions.return_value.individually_granted_permissions - managed_permissions) | permissions
        value = IamAccountPermissions(role, permissions, role | permissions)
        iam.get_account_permissions.return_value = value
        return value

    iam.replace_account_permission_grants.side_effect = replace
    service = UserAccessService(
        users=users, user_auth_accounts=accounts,
        iam_permission_grants=IamPermissionGrantsService(iam),
    )
    return service, users, accounts, iam


def test_catalog_covers_exactly_current_vocabulary():
    assert set(PERMISSION_LABELS) == get_known_permissions()
    assert set(PERMISSION_DETAILS) == get_known_permissions()
    assert all(code.split(".")[0] in PERMISSION_GROUPS for code in get_known_permissions())


@pytest.mark.asyncio
async def test_full_catalog_uses_iam_sources_and_effective_set(setup_access):
    service, _, accounts, _ = setup_access
    state = await service.get_state(current_user=actor(), target_user_id="employee")
    assert state.can_manage
    assert {item.code for item in state.accesses} == get_known_permissions()
    read = next(item for item in state.accesses if item.code == "requests.read")
    assert read.enabled and read.granted_via_role and read.granted_individually
    assert not next(item for item in state.accesses if item.code == "units.create").enabled
    assert next(item for item in state.accesses if item.code == "users.login.update").web_note
    assert not {"users.manager.update", "profile.manage_any", "department.files.read", "department.files.upload", "department.files.delete"} & {item.code for item in state.accesses}
    for item in state.accesses:
        assert item.scope_description and item.conditions and item.implementation_label and item.assignment_guidance
    assert next(item for item in state.accesses if item.code == "company_contacts.manage_any").implementation_status == "implemented"
    assert next(item for item in state.accesses if item.code == "contractors.manual.manage").implementation_status == "implemented"
    # Missing a literal code in React is not evidence of missing UI: these use server actions.
    for code in ("users.registration.approve", "users.password.update", "requests.files.upload", "offers.amount.update"):
        assert next(item for item in state.accesses if item.code == code).web_note is None
    accounts.get_by_user_provider.assert_awaited_once_with(
        user_id="employee", provider="iam", include_inactive=False,
    )


@pytest.mark.parametrize("role_id", [2, 3, 4, 5, 6, 7, 8])
@pytest.mark.parametrize("operation", ["get", "update"])
@pytest.mark.asyncio
async def test_other_roles_cannot_read_or_write_even_with_all_grants(setup_access, role_id, operation):
    service, users, _, iam = setup_access
    with pytest.raises(Forbidden):
        if operation == "get":
            await service.get_state(current_user=actor(role_id), target_user_id="employee")
        else:
            await service.update_state(current_user=actor(role_id), target_user_id="employee", requested_permissions=[])
    users.get_by_id.assert_not_awaited()
    iam.get_account_permissions.assert_not_awaited()
    iam.replace_account_permission_grants.assert_not_awaited()


@pytest.mark.asyncio
async def test_removing_grants_preserves_role_and_changed_state(setup_access):
    service, _, _, iam = setup_access
    state = await service.update_state(current_user=actor(), target_user_id="employee", requested_permissions=[])
    read = next(item for item in state.accesses if item.code == "requests.read")
    assert read.enabled and read.granted_via_role and not read.granted_individually
    assert not next(item for item in state.accesses if item.code == "offers.update").enabled
    assert state.token_refresh_required and state.warning
    iam.replace_account_permission_grants.assert_awaited_once_with(account_id="iam-employee", permissions=frozenset(), managed_permissions=get_known_permissions())
    repeated = await service.update_state(current_user=actor(), target_user_id="employee", requested_permissions=[])
    assert not repeated.token_refresh_required
    assert iam.replace_account_permission_grants.await_count == 1


@pytest.mark.asyncio
async def test_full_constructor_accepts_every_known_permission_and_deduplicates(setup_access):
    service, _, _, iam = setup_access
    state = await service.update_state(
        current_user=actor(), target_user_id="employee",
        requested_permissions=[*get_known_permissions(), "requests.read"],
    )
    assert all(item.granted_individually for item in state.accesses)
    assert iam.replace_account_permission_grants.call_args.kwargs["permissions"] == get_known_permissions()


@pytest.mark.asyncio
async def test_invalid_permissions_reject_entire_mutation(setup_access):
    service, _, _, iam = setup_access
    with pytest.raises(Conflict):
        await service.update_state(current_user=actor(), target_user_id="employee", requested_permissions=["requests.create", "unknown.secret"])
    iam.replace_account_permission_grants.assert_not_awaited()


@pytest.mark.asyncio
async def test_missing_binding_is_readonly_and_never_uses_local_role(setup_access):
    service, _, accounts, iam = setup_access
    accounts.get_by_user_provider.return_value = None
    state = await service.get_state(current_user=actor(), target_user_id="employee")
    assert not state.can_manage and state.warning
    assert not any(item.enabled for item in state.accesses)
    with pytest.raises(Conflict):
        await service.update_state(current_user=actor(), target_user_id="employee", requested_permissions=[])
    iam.get_account_permissions.assert_not_awaited()
    iam.replace_account_permission_grants.assert_not_awaited()


@pytest.mark.asyncio
async def test_self_is_readonly_contractor_and_missing_target_rejected(setup_access):
    service, users, _, iam = setup_access
    users.get_by_id.return_value = SimpleNamespace(id="sa", id_role=settings.superadmin_role_id)
    iam.get_credential_state.return_value = SimpleNamespace(id="iam-employee", login="sa", role="superadmin")
    assert not (await service.get_state(current_user=actor(), target_user_id="sa")).can_manage
    with pytest.raises(Forbidden):
        await service.update_state(current_user=actor(), target_user_id="sa", requested_permissions=[])
    users.get_by_id.return_value = SimpleNamespace(id="company", id_role=settings.contractor_role_id)
    with pytest.raises(Conflict):
        await service.get_state(current_user=actor(), target_user_id="company")
    with pytest.raises(Conflict):
        await service.update_state(current_user=actor(), target_user_id="company", requested_permissions=[])
    users.get_by_id.return_value = None
    with pytest.raises(NotFound):
        await service.get_state(current_user=actor(), target_user_id="missing")
    iam.replace_account_permission_grants.assert_not_awaited()


@pytest.mark.parametrize('field,value', [('id', 'another-account'), ('login', 'another-user'), ('role', 'superadmin')])
@pytest.mark.parametrize('operation', ['get', 'update'])
@pytest.mark.asyncio
async def test_mismatched_identity_never_reads_or_writes_account_grants(setup_access, field, value, operation):
    service, _, _, iam = setup_access
    setattr(iam.get_credential_state.return_value, field, value)
    with pytest.raises(Conflict):
        if operation == 'get':
            await service.get_state(current_user=actor(), target_user_id='employee')
        else:
            await service.update_state(current_user=actor(), target_user_id='employee', requested_permissions=['offers.update'])
    iam.get_account_permissions.assert_not_awaited()
    iam.replace_account_permission_grants.assert_not_awaited()


def test_actions_follow_verified_role_and_target():
    def flag(user, target="employee", role=6):
        return UserActionBuilder.build_list_item(user, target_user_id=target, target_role_id=role).can_manage_access
    assert flag(actor())
    assert not flag(actor(settings.admin_role_id))
    assert not flag(actor(status="blocked"))
    assert not flag(actor(), target="sa", role=settings.superadmin_role_id)
    assert not flag(actor(), role=settings.contractor_role_id)


@pytest.mark.asyncio
async def test_first_login_superadmin_cannot_configure_access(setup_access):
    from dataclasses import replace
    service, users, _, iam = setup_access
    pending = replace(actor(), required_actions=frozenset({'complete_profile'}))
    with pytest.raises(Forbidden):
        await service.get_state(current_user=pending, target_user_id='employee')
    users.get_by_id.assert_not_awaited()
    iam.get_account_permissions.assert_not_awaited()
