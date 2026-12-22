from types import SimpleNamespace
from unittest.mock import AsyncMock

import pytest

from app.core.config import settings
from app.domain.permissions import get_known_permissions
from app.infrastructure.iam_client import IamAccountPermissions, IamClient


class _Uow:
    async def __aenter__(self):
        return self

    async def __aexit__(self, *args):
        pass


@pytest.fixture
def access_api(monkeypatch, set_uow, set_current_user, make_current_user):
    uow = _Uow()
    uow.users = SimpleNamespace(get_by_id=AsyncMock(return_value=SimpleNamespace(id="employee", id_role=6)))
    uow.user_auth_accounts = SimpleNamespace(get_by_user_provider=AsyncMock(return_value=SimpleNamespace(external_subject_id="iam-employee")))
    uow.profiles = SimpleNamespace(get_by_id=AsyncMock(return_value=None))
    set_uow(uow)
    set_current_user(make_current_user(user_id="sa", role_id=settings.superadmin_role_id, permissions=get_known_permissions()))
    role = frozenset({"requests.read"})
    read = AsyncMock(return_value=IamAccountPermissions(role, frozenset(), role))
    write = AsyncMock(return_value=IamAccountPermissions(role, frozenset({"offers.update"}), role | {"offers.update"}))
    monkeypatch.setattr(IamClient, "get_account_permissions", read)
    monkeypatch.setattr(IamClient, "get_credential_state", AsyncMock(return_value=SimpleNamespace(id="iam-employee", login="employee", role="economist")))
    monkeypatch.setattr(IamClient, "replace_account_permission_grants", write)
    return uow, read, write


def test_access_get_put_wire_contract(test_client, access_api):
    _, _, write = access_api
    response = test_client.get("/api/v1/users/employee/access")
    assert response.status_code == 200
    data = response.json()["data"]
    assert data["can_manage"]
    assert {row["code"] for row in data["accesses"]} == get_known_permissions()
    assert all(isinstance(row["granted_individually"], bool) for row in data["accesses"])
    assert all(row["scope_description"] and row["conditions"] and row["implementation_label"] and row["assignment_guidance"] for row in data["accesses"])
    contacts = next(row for row in data["accesses"] if row["code"] == "company_contacts.manage_any")
    assert contacts["implementation_status"] == "implemented"
    assert "редактируются" not in contacts["description"]  # Do not claim the function itself is missing.
    assert next(row for row in data["accesses"] if row["code"] == "users.login.update")["web_note"]
    assert next(row for row in data["accesses"] if row["code"] == "requests.read")["web_note"] is None
    response = test_client.put("/api/v1/users/employee/access", json={"permissions": ["offers.update"]})
    assert response.status_code == 200
    data = response.json()["data"]
    assert data["token_refresh_required"]
    assert next(row for row in data["accesses"] if row["code"] == "requests.read")["granted_via_role"]
    write.assert_awaited_once_with(account_id="iam-employee", permissions=frozenset({"offers.update"}), managed_permissions=get_known_permissions())


@pytest.mark.parametrize("method", ["get", "put"])
def test_access_rejects_admin_even_with_all_permissions(test_client, access_api, set_current_user, make_current_user, method):
    uow, read, write = access_api
    set_current_user(make_current_user(role_id=settings.admin_role_id, permissions=get_known_permissions()))
    response = getattr(test_client, method)("/api/v1/users/employee/access", **({"json": {"permissions": []}} if method == "put" else {}))
    assert response.status_code == 403
    uow.users.get_by_id.assert_not_awaited()
    read.assert_not_awaited()
    write.assert_not_awaited()


def test_access_invalid_body_and_codes_do_not_write(test_client, access_api):
    _, _, write = access_api
    assert test_client.put("/api/v1/users/employee/access", json={}).status_code == 422
    response = test_client.put("/api/v1/users/employee/access", json={"permissions": ["not-a-permission"]})
    assert response.status_code == 409
    assert "not-a-permission" not in response.text
    write.assert_not_awaited()


@pytest.mark.parametrize('family', ['department', 'contractors'])
def test_legacy_read_cannot_bypass_users_read_scope(test_client, access_api, set_current_user, make_current_user, family):
    _, read, write = access_api
    set_current_user(make_current_user(user_id='reader', role_id=settings.economist_role_id, permissions=set()))
    response = test_client.get(f'/api/v1/users/employee/delegations/{family}')
    assert response.status_code == 403
    read.assert_not_awaited()
    write.assert_not_awaited()


@pytest.mark.parametrize('family', ['department', 'contractors'])
@pytest.mark.parametrize('method', ['get', 'put'])
def test_pending_admin_cannot_use_legacy_grants(test_client, access_api, set_current_user, make_current_user, family, method):
    _, read, write = access_api
    set_current_user(make_current_user(user_id='pending-admin', role_id=settings.admin_role_id, status='review', permissions=get_known_permissions()))
    response = getattr(test_client, method)(f'/api/v1/users/employee/delegations/{family}',
                                           **({'json': {'access_codes': []}} if method == 'put' else {}))
    assert response.status_code == 403
    read.assert_not_awaited()
    write.assert_not_awaited()
