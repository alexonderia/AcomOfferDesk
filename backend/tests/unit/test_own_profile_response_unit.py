"""Regression: staff profile responses must serialize with the current policies."""

import pytest

from app.api.v1.users import _me_data
from app.core.config import settings
from app.domain.permissions import PermissionCodes
from app.domain.user_models import MeResult


@pytest.mark.parametrize("role_id", [
    settings.superadmin_role_id,
    settings.admin_role_id,
    settings.project_manager_role_id,
    settings.lead_economist_role_id,
    settings.economist_role_id,
    settings.operator_role_id,
    settings.security_officer_role_id,
])
@pytest.mark.parametrize("has_profile_permissions", [False, True])
@pytest.mark.parametrize("status", ["active", "review"])
def test_staff_profile_response_actions(make_current_user, role_id, has_profile_permissions, status):
    permissions = {
        PermissionCodes.PROFILE_MANAGE_OWN,
        PermissionCodes.UNAVAILABILITY_MANAGE_OWN,
        PermissionCodes.COMPANY_CONTACTS_MANAGE_ANY,
    } if has_profile_permissions else set()
    actor = make_current_user(role_id=role_id, status=status, permissions=permissions)
    profile = MeResult(
        user_id=actor.user_id, role_id=role_id, status=status,
        full_name="Тестовый сотрудник", phone=None, mail=None,
    )

    response = _me_data(actor, profile).model_dump(mode="json")

    assert response["user_id"] == actor.user_id
    assert response["permissions"] == sorted(permissions)
    can_manage_profile = has_profile_permissions and status == "active"
    assert response["actions"]["can_manage_own_profile"] is can_manage_profile
    assert response["actions"]["can_manage_own_unavailability"] is can_manage_profile
    assert response["actions"]["can_manage_credentials"] is (status == "active")
    # Directory permissions do not add company contact editing to a staff profile.
    assert response["actions"]["can_manage_company_contacts"] is False
