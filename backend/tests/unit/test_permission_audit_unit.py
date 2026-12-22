import ast
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import AsyncMock

import pytest

from app.core.config import settings
from app.domain.auth_context import CurrentUser
from app.domain.exceptions import Forbidden
from app.domain.permission_catalog import IMPLEMENTATION_LABELS, PERMISSION_ASSIGNMENT_GUIDANCE, PERMISSION_DETAILS
from app.domain.permissions import PermissionCodes as P, get_known_permissions
from app.services.manual_contractors import ManualContractorService
from app.domain.user_models import ManualContractorUpdateInput
from app.domain.policies import UserPolicy
from app.services.dashboard import DashboardService
from app.services.plans import PlanService


ROOT = Path(__file__).resolve().parents[3]


def current(permissions):
    return CurrentUser(
        user_id="employee", role_id=settings.economist_role_id, status="active", system_role="economist",
        iam_account_id="00000000-0000-4000-8000-000000000001", iam_session_id="00000000-0000-4000-8000-000000000002",
        permissions=frozenset(permissions),
    )


def test_audit_is_exhaustive_and_evidence_is_current():
    assert set(PERMISSION_DETAILS) == get_known_permissions()
    assert set(PERMISSION_ASSIGNMENT_GUIDANCE) == get_known_permissions()
    assert all(PERMISSION_ASSIGNMENT_GUIDANCE.values())
    for code, item in PERMISSION_DETAILS.items():
        assert item.operation and item.scope and item.conditions, code
        assert item.status in IMPLEMENTATION_LABELS
        assert (ROOT / item.backend_evidence).is_file(), (code, item.backend_evidence)
        if item.frontend_evidence:
            assert (ROOT / item.frontend_evidence).is_file(), (code, item.frontend_evidence)
        if item.status == "implemented":
            assert item.frontend_evidence, code


def test_unused_classification_cannot_silently_hide_new_runtime_permission_checks():
    unused_names = {name for name, value in vars(P).items()
                    if isinstance(value, str) and value in PERMISSION_DETAILS
                    and PERMISSION_DETAILS[value].status == "unused"}
    for path in (ROOT / "backend/app").rglob("*.py"):
        if path.name in {"permissions.py", "permission_catalog.py"}:
            continue
        tree = ast.parse(path.read_text(encoding="utf-8-sig"))
        for node in ast.walk(tree):
            if isinstance(node, ast.Attribute) and isinstance(node.value, ast.Name) and node.value.id == "PermissionCodes" and node.attr in unused_names:
                pytest.fail(f"Unused permission has runtime enforcement: {path}:{node.lineno}")


@pytest.mark.asyncio
@pytest.mark.parametrize("permissions,scope_allowed,allowed", [
    ({P.CONTRACTORS_MANUAL_MANAGE}, True, True),
    ({P.COMPANY_CONTACTS_MANAGE_ANY}, True, True),
    ({P.CONTRACTORS_MANUAL_MANAGE, P.COMPANY_CONTACTS_MANAGE_ANY}, True, True),
    ({P.CONTRACTORS_MANUAL_MANAGE}, False, False),
])
async def test_contact_editing_uses_real_contractor_permission_and_scope(monkeypatch, permissions, scope_allowed, allowed):
    profile = SimpleNamespace(full_name="До", phone=None, mail=None)
    contact = SimpleNamespace(company_name="Компания", inn="1234567890", phone="старый", mail=None, address=None, note=None)
    users = SimpleNamespace(get_by_id=AsyncMock(return_value=SimpleNamespace(id="company", id_role=settings.contractor_role_id)))
    profiles = SimpleNamespace(get_by_id=AsyncMock(return_value=profile))
    companies = SimpleNamespace(get_by_id=AsyncMock(return_value=contact))
    scope = SimpleNamespace(ensure_can_access_contractor=AsyncMock(side_effect=None if scope_allowed else Forbidden("Вне области")))
    service = ManualContractorService(users=users, profiles=profiles, company_contacts=companies, units=AsyncMock())
    monkeypatch.setattr(service, "_contractor_unit_service", lambda: scope)
    viewer = current(permissions)
    data = ManualContractorUpdateInput(full_name="После", company_phone="новый", company_mail="company@example.test")
    if allowed:
        assert await service.update_manual_contractor(current_user=viewer, user_id="company", data=data) == "company"
        assert profile.full_name == "После" and contact.phone == "новый" and contact.mail == "company@example.test"
        scope.ensure_can_access_contractor.assert_awaited_once()
    else:
        with pytest.raises(Forbidden):
            await service.update_manual_contractor(current_user=viewer, user_id="company", data=data)
        assert profile.full_name == "До" and contact.phone == "старый" and contact.mail is None


@pytest.mark.parametrize("permissions,allowed", [
    ({P.DASHBOARD_PROCESS_READ}, False), ({P.DASHBOARD_SAVINGS_READ}, False),
    ({P.DASHBOARD_PROCESS_READ, P.DASHBOARD_SAVINGS_READ}, True),
    ({P.DEPARTMENT_DASHBOARD_READ}, True),
])
def test_dashboard_actual_permission_combination(permissions, allowed):
    service = DashboardService(AsyncMock(), AsyncMock(), AsyncMock(), AsyncMock())
    if allowed:
        service._ensure_can_view_responsibility_dashboard(current(permissions))
    else:
        with pytest.raises(Forbidden):
            service._ensure_can_view_responsibility_dashboard(current(permissions))


def test_normative_manage_includes_atomic_operation_permissions():
    viewer = current({P.NORMATIVE_FILES_MANAGE})
    for check in (UserPolicy.ensure_can_view_normative_files, UserPolicy.ensure_can_create_normative_files,
                  UserPolicy.ensure_can_update_normative_file_status):
        check(viewer)


@pytest.mark.asyncio
async def test_plan_read_entry_permission_is_not_a_global_write_deny(monkeypatch):
    service = PlanService(AsyncMock(), AsyncMock(), AsyncMock())
    viewer = current({P.DASHBOARD_PLANS_READ})
    service._ensure_can_access_plans(viewer)
    await service._ensure_can_manage_node(current_user=viewer, plan_owner_user_id=viewer.user_id)
    hierarchy = SimpleNamespace(is_manager_of=AsyncMock(return_value=False))
    monkeypatch.setattr(service, "_hierarchy", hierarchy)
    with pytest.raises(Forbidden):
        await service._ensure_can_manage_node(current_user=viewer, plan_owner_user_id="unrelated")
