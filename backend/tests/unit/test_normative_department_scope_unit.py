from dataclasses import replace
from types import SimpleNamespace
from unittest.mock import AsyncMock

import pytest

from app.core.config import settings
from app.domain.auth_context import CurrentUser
from app.domain.exceptions import Conflict, Forbidden
from app.domain.permissions import PermissionCodes as P
from app.repositories.files import NormativeFileListRow
from app.services.contractor_units import ContractorUnitService
from app.services.file_download import FileDownloadService
from app.services.normative_files import NormativeFileService


def actor(*permissions, role_id=None):
    return CurrentUser(user_id="worker", role_id=role_id or settings.economist_role_id, status="active",
                       system_role="economist", iam_account_id="account", iam_session_id="session",
                       permissions=frozenset(permissions))


@pytest.fixture
def catalog():
    rows = {i: NormativeFileListRow(i, 100 + i, f"{i}.pdf", "actual", "2026-12-08", unit_id)
            for i, unit_id in [(1, 10), (2, 20), (3, None)]}
    users = SimpleNamespace(
        list_active_units=AsyncMock(return_value=[(10, None), (11, 10), (20, None)]),
        list_active_unit_memberships=AsyncMock(return_value=[("worker", 11)]),
    )
    units = SimpleNamespace(list_units=AsyncMock(return_value=[
        SimpleNamespace(id=10, id_parent=None, name="A"), SimpleNamespace(id=11, id_parent=10, name="A.1"),
        SimpleNamespace(id=20, id_parent=None, name="B"),
    ]))
    files = SimpleNamespace(
        list_normative_files=AsyncMock(side_effect=lambda **_: list(rows.values())),
        get_normative_file_row=AsyncMock(side_effect=lambda normative_id, **_: rows.get(normative_id)),
        supports_normative_status_column=AsyncMock(return_value=True),
        update_normative_file_status=AsyncMock(return_value=True),
        acquire_normative_file_name_lock=AsyncMock(), find_normative_file_id_by_original_name=AsyncMock(return_value=None),
    )
    async def assign(*, normative_id, unit_id, expected_unit_id=None):
        if rows[normative_id].unit_id != expected_unit_id:
            return False
        rows[normative_id] = replace(rows[normative_id], unit_id=unit_id)
        return True
    files.assign_normative_unit = AsyncMock(side_effect=assign)
    return NormativeFileService(files, users=users, units=units), files, users, units, rows


@pytest.mark.asyncio
async def test_nested_member_reads_only_own_root_catalog(catalog):
    service, files, users, _, _ = catalog
    viewer = actor(P.NORMATIVE_FILES_READ)
    assert [item.id for item in await service.list_normative_files(current_user=viewer)] == [1]
    with pytest.raises(Forbidden):
        await service.list_normative_files(current_user=viewer, unit_id=20)
    await service.ensure_can_select(current_user=viewer, normative_id=1)
    with pytest.raises(Forbidden):
        await service.ensure_can_select(current_user=viewer, normative_id=2)
    with pytest.raises(Conflict):
        await service.ensure_can_select(current_user=viewer, normative_id=3)
    users.list_active_unit_memberships.return_value = []
    assert await service.list_normative_files(current_user=viewer) == []


@pytest.mark.asyncio
@pytest.mark.parametrize("operation", ["download", "status", "replace", "create"])
async def test_full_manage_cannot_cross_department_boundaries(catalog, operation):
    service, files, _, _, _ = catalog
    viewer = actor(P.NORMATIVE_FILES_MANAGE)
    with pytest.raises(Forbidden):
        if operation == "download":
            await service.ensure_can_download(current_user=viewer, normative_id=2)
        elif operation == "status":
            await service.update_normative_file_status(current_user=viewer, normative_id=2, status="outdated")
        else:
            await service.upload_normative_file(current_user=viewer, normative_id=2 if operation == "replace" else None,
                                               unit_id=20, upload=SimpleNamespace(original_name="new.pdf"))
    files.update_normative_file_status.assert_not_awaited()
    files.acquire_normative_file_name_lock.assert_not_awaited()


@pytest.mark.asyncio
async def test_superadmin_allocates_and_moves_documents_between_separate_catalogs(catalog):
    service, files, _, _, rows = catalog
    viewer = actor(P.NORMATIVE_FILES_MANAGE, role_id=settings.superadmin_role_id)
    assert [row.id for row in await service.list_normative_files(current_user=viewer)] == [1, 2, 3]
    assert [row.id for row in await service.list_normative_files(current_user=viewer, status="actual")] == [1, 2]
    with pytest.raises(Forbidden):
        await service.assign_department(current_user=actor(P.NORMATIVE_FILES_MANAGE), normative_id=3, unit_id=10)
    await service.assign_department(current_user=viewer, normative_id=3, unit_id=20)
    files.assign_normative_unit.assert_awaited_once_with(normative_id=3, unit_id=20, expected_unit_id=None)
    moved = await service.assign_department(current_user=viewer, normative_id=1, unit_id=20)
    assert moved.unit_id == 20 and moved.file_id == 101
    files.find_normative_file_id_by_original_name.return_value = 22
    with pytest.raises(Conflict):
        await service.assign_department(current_user=viewer, normative_id=3, unit_id=10)
    assert rows[3].unit_id == 20


@pytest.mark.asyncio
async def test_manager_can_move_only_between_own_catalogs(catalog):
    service, files, users, _, rows = catalog
    viewer = actor(P.NORMATIVE_FILES_MANAGE)
    for source_id, target_id in [(1, 20), (2, 10)]:
        with pytest.raises(Forbidden):
            await service.assign_department(current_user=viewer, normative_id=source_id, unit_id=target_id)
    files.assign_normative_unit.assert_not_awaited()
    users.list_active_unit_memberships.return_value.append(('worker', 20))
    moved = await service.assign_department(current_user=viewer, normative_id=1, unit_id=20)
    assert moved.unit_id == 20 and moved.file_id == 101 and moved.id == 1
    assert rows[2].file_id == 102 and rows[2].unit_id == 20
    assert not await service.list_normative_files(current_user=viewer, unit_id=10)
    assert {item.id for item in await service.list_normative_files(current_user=viewer, unit_id=20)} == {1, 2}


@pytest.mark.asyncio
@pytest.mark.parametrize('permission', [P.NORMATIVE_FILES_READ, P.NORMATIVE_FILES_CREATE, P.NORMATIVE_FILES_STATUS_UPDATE])
async def test_distribution_requires_manage_permission_even_for_superadmin(catalog, permission):
    service, files, *_ = catalog
    with pytest.raises(Forbidden):
        await service.assign_department(current_user=actor(permission, role_id=1), normative_id=1, unit_id=10)
    files.assign_normative_unit.assert_not_awaited()


@pytest.mark.asyncio
@pytest.mark.parametrize('unit_id', [11, 999])
async def test_distribution_rejects_child_or_inactive_department(catalog, unit_id):
    service, files, *_ = catalog
    with pytest.raises(Forbidden):
        await service.assign_department(current_user=actor(P.NORMATIVE_FILES_MANAGE, role_id=1), normative_id=1, unit_id=unit_id)
    files.assign_normative_unit.assert_not_awaited()


@pytest.mark.asyncio
async def test_assigning_current_department_does_not_rewrite_document(catalog):
    service, files, *_ = catalog
    existing = await service.assign_department(current_user=actor(P.NORMATIVE_FILES_MANAGE), normative_id=1, unit_id=10)
    assert existing.id == 1 and existing.unit_id == 10
    files.assign_normative_unit.assert_not_awaited()
    files.get_normative_file_row.assert_awaited_with(normative_id=1, for_update=True)


@pytest.mark.parametrize('permission,expected', [(P.NORMATIVE_FILES_MANAGE, True), (P.NORMATIVE_FILES_READ, False)])
def test_distribution_action_uses_permission_for_existing_document(catalog, permission, expected):
    from app.api.v1.normative_files import _normative_file_schema
    row = catalog[-1][1]
    assert _normative_file_schema(row, actor(permission)).actions.can_assign_department is expected


@pytest.mark.asyncio
async def test_direct_normative_download_repeats_department_check(catalog):
    _, files, users, units, _ = catalog
    files.get_by_id = AsyncMock(return_value=SimpleNamespace(id=102))
    files.get_hidden_request_id = AsyncMock(return_value=None)
    files.is_normative_file = AsyncMock(return_value=True)
    files.is_feedback_file = AsyncMock(return_value=False)
    files.get_normative_ids_by_file_id = AsyncMock(return_value=[2])
    service = FileDownloadService(SimpleNamespace(files=files, users=users, units=units), lambda: None)
    with pytest.raises(Forbidden):
        await service.authorize(current_user=actor(P.NORMATIVE_FILES_READ, P.FILES_DOWNLOAD), file_id=102)
    files.get_normative_ids_by_file_id.return_value = [1]
    assert (await service.authorize(current_user=actor(P.NORMATIVE_FILES_MANAGE), file_id=101)).id == 102


@pytest.mark.asyncio
async def test_global_contractor_grant_works_without_membership(catalog):
    _, _, users, units, _ = catalog
    users.list_active_unit_memberships.return_value = []
    units.list_user_root_unit_ids = AsyncMock(return_value=[])
    service = ContractorUnitService(users=users, units=units)
    global_actor = actor(P.COMPANY_CONTACTS_MANAGE_ANY)
    assert await service.can_access_contractor(current_user=global_actor, contractor_user_id="unassigned")
    assert await service.list_manageable_root_unit_ids(current_user=global_actor) == {10, 20}
    assert not await service.can_access_contractor(current_user=actor(P.CONTRACTORS_READ), contractor_user_id="unassigned")
    assert await service.list_manageable_root_unit_ids(current_user=actor(P.CONTRACTORS_UNITS_MANAGE)) == set()


@pytest.mark.asyncio
async def test_nested_staff_membership_manages_only_its_effective_root(catalog):
    _, _, users, units, _ = catalog
    units.list_user_root_unit_ids = AsyncMock(return_value=[])
    service = ContractorUnitService(users=users, units=units)
    assert await service.list_manageable_root_unit_ids(current_user=actor(P.CONTRACTORS_UNITS_MANAGE)) == {10}
    units.list_user_root_unit_ids.assert_not_awaited()
