from dataclasses import replace
from types import SimpleNamespace
from unittest.mock import AsyncMock

import pytest

from app.domain.auth_context import CurrentUser
from app.domain.exceptions import Conflict, Forbidden
from app.domain.iam_roles import technical_role_name
from app.infrastructure.iam_client import IamAccountPermissions
from app.services.iam_permission_grants import IamPermissionGrantsService
from app.services.user_department_delegations import UserDepartmentDelegationsService
from app.services.user_contractor_delegations import UserContractorDelegationsService


@pytest.fixture(params=[UserDepartmentDelegationsService, UserContractorDelegationsService])
def legacy_grants(request):
    rows = {name: SimpleNamespace(id=name, id_role=role, status='active')
            for name, role in [('admin', 2), ('reader', 6), ('target', 5)]}
    users = SimpleNamespace(
        get_by_id=AsyncMock(side_effect=rows.get),
        list_active_units=AsyncMock(return_value=[(10, None), (20, None)]),
        list_active_unit_memberships=AsyncMock(return_value=[('admin', 10), ('reader', 10), ('target', 20)]),
    )
    client = SimpleNamespace(
        get_credential_state=AsyncMock(return_value=SimpleNamespace(id='iam-target', login='target', role='lead_economist')),
        get_account_permissions=AsyncMock(return_value=IamAccountPermissions(frozenset(), frozenset(), frozenset())),
        replace_account_permission_grants=AsyncMock(),
    )
    service = request.param(users=users,
                            profiles=SimpleNamespace(get_by_id=AsyncMock(return_value=None)),
                            user_auth_accounts=SimpleNamespace(get_by_user_provider=AsyncMock(
                                side_effect=lambda user_id, **_: SimpleNamespace(external_subject_id=f'iam-{user_id}'))),
                            iam_permission_grants=IamPermissionGrantsService(client))
    actor = CurrentUser('admin', 'iam-admin', 'session', 'admin', 2, 'active', frozenset({'users.read'}))
    return service, users, client, actor


async def run(service, actor, operation, target='target'):
    if operation == 'get':
        return await service.get_state(current_user=actor, target_user_id=target)
    return await service.update_state(current_user=actor, target_user_id=target, requested_access_codes=[])


@pytest.mark.asyncio
@pytest.mark.parametrize('operation', ['get', 'update'])
@pytest.mark.parametrize('state', ['review', 'inactive', 'onboarding'])
async def test_non_ready_actor_cannot_use_legacy_grant_endpoints(legacy_grants, operation, state):
    service, users, client, actor = legacy_grants
    actor = replace(actor, status='active' if state == 'onboarding' else state,
                    required_actions=frozenset({'complete_profile'}) if state == 'onboarding' else frozenset())
    with pytest.raises(Forbidden):
        await run(service, actor, operation)
    users.get_by_id.assert_not_awaited()
    client.get_account_permissions.assert_not_awaited()
    client.replace_account_permission_grants.assert_not_awaited()


@pytest.mark.asyncio
@pytest.mark.parametrize('operation', ['get', 'update'])
@pytest.mark.parametrize('field,value', [('id', 'another-account'), ('login', 'someone-else'), ('role', 'superadmin')])
async def test_legacy_grants_reject_mismatched_binding(legacy_grants, operation, field, value):
    service, _, client, actor = legacy_grants
    setattr(client.get_credential_state.return_value, field, value)
    with pytest.raises(Conflict):
        await run(service, actor, operation)
    client.get_account_permissions.assert_not_awaited()
    client.replace_account_permission_grants.assert_not_awaited()


@pytest.mark.asyncio
@pytest.mark.parametrize('has_users_read', [False, True])
async def test_foreign_grants_cannot_be_enumerated(legacy_grants, has_users_read):
    service, _, client, actor = legacy_grants
    actor = replace(actor, user_id='reader', role_id=6, system_role='economist',
                    permissions=frozenset({'users.read'}) if has_users_read else frozenset())
    with pytest.raises(Forbidden):
        await run(service, actor, 'get')
    client.get_credential_state.assert_not_awaited()
    client.get_account_permissions.assert_not_awaited()


@pytest.mark.asyncio
async def test_own_grants_remain_readonly_without_users_read(legacy_grants):
    service, _, client, actor = legacy_grants
    actor = replace(actor, user_id='reader', role_id=6, system_role=technical_role_name(6), permissions=frozenset())
    client.get_credential_state.return_value = SimpleNamespace(id='iam-reader', login='reader', role='economist')
    state = await run(service, actor, 'get', target='reader')
    assert not state.can_manage
    client.get_account_permissions.assert_awaited_once_with(account_id='iam-reader')
    client.replace_account_permission_grants.assert_not_awaited()
