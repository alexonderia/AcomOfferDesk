from pathlib import Path
from uuid import uuid4

import asyncpg
import pytest
from sqlalchemy import text

from app.core.uow import UnitOfWork
from app.domain.auth_context import CurrentUser
from app.domain.exceptions import Forbidden
from app.domain.permissions import PermissionCodes as P
from app.domain.policies import UserPolicy
from app.domain.user_models import ManualContractorUpdateInput
from app.models.orm_models import Unit, UnitMember, Profile, CompanyContact
from app.services.contractor_units import ContractorUnitService
from app.services.contractors import ContractorService
from app.services.manual_contractors import ManualContractorService
from app.services.user_status import UserStatusService


@pytest.mark.asyncio
async def test_individual_global_grant_manages_existing_contractors_without_staff_membership(pg_sessions):
    suffix = uuid4().hex
    employee, contractor = f"staff-{suffix}", f"company-{suffix}"
    actor = CurrentUser(user_id=employee, iam_account_id="account", iam_session_id="session", system_role="economist",
                        role_id=6, status="active", permissions=frozenset({P.COMPANY_CONTACTS_MANAGE_ANY}))
    assert not UserPolicy.can_create_manual_contractors(actor)
    assert not UserPolicy.can_manage_unit_members(actor)
    async with UnitOfWork(pg_sessions) as uow:
        await uow.session.execute(text("INSERT INTO users(id,id_role,status) VALUES (:employee,6,'active'),(:contractor,3,'review')"),
                                  {"employee": employee, "contractor": contractor})
        uow.session.add_all([Profile(id=contractor, full_name="До"), CompanyContact(id=contractor, company_name="Компания", inn="1234567890")])
        first, second = Unit(name=f"A-{suffix}"), Unit(name=f"B-{suffix}")
        uow.session.add_all([first, second])
        await uow.session.flush()
        service = ContractorService(uow.users, uow.profiles, units=uow.units)
        assert (await service.get_contractor(current_user=actor, contractor_id=contractor)).company_name == "Компания"
        result = await service.list_contractors(current_user=actor, search="Компания", limit=100)
        assert contractor in {item.user_id for item in result.items}
        state = await service.update_contractor_root_unit_bindings(current_user=actor, contractor_id=contractor,
                                                                  root_unit_ids={first.id, second.id})
        assert {item.unit_id for item in state.items if item.is_bound} == {first.id, second.id}
        assert all(item.can_manage for item in state.items)
        await service.update_contractor_root_unit_bindings(current_user=actor, contractor_id=contractor, root_unit_ids={second.id})
        assert set(await uow.units.list_user_root_unit_ids(user_id=contractor)) == {second.id}
        await ManualContractorService(users=uow.users, profiles=uow.profiles, company_contacts=uow.company_contacts,
                                      units=uow.units).update_manual_contractor(
            current_user=actor, user_id=contractor, data=ManualContractorUpdateInput(full_name="После", company_phone="+79990000000"),
        )
        assert (await uow.profiles.get_by_id(contractor)).full_name == "После"
        assert (await uow.company_contacts.get_by_id(contractor)).phone == "+79990000000"
        status = UserStatusService(uow.users, uow.profiles, units=uow.units)
        await service.update_contractor_status(current_user=actor, contractor_id=contractor, user_status="active", status_service=status)
        assert (await uow.users.get_by_id(contractor)).status == "active"
        with pytest.raises(Forbidden):
            await status.update_statuses(current_user=actor, user_id=employee, user_status="inactive")


@pytest.mark.asyncio
async def test_nested_contractor_binding_revocation_removes_effective_scope_preserves_foreign(pg_sessions):
    suffix = uuid4().hex
    employee, contractor = f'worker-{suffix}', f'legacy-company-{suffix}'
    actor = CurrentUser(user_id=employee, iam_account_id='account', iam_session_id='session', system_role='economist',
                        role_id=6, status='active', permissions=frozenset({P.CONTRACTORS_UNITS_MANAGE}))
    async with UnitOfWork(pg_sessions) as uow:
        await uow.session.execute(text("INSERT INTO users(id,id_role,status) VALUES (:employee,6,'active'),(:contractor,3,'active')"),
                                  {'employee': employee, 'contractor': contractor})
        first, other = Unit(name=f'Own-{suffix}'), Unit(name=f'Other-{suffix}')
        uow.session.add_all([first, other])
        await uow.session.flush()
        child = Unit(name=f'Own-child-{suffix}', id_parent=first.id)
        uow.session.add(child)
        await uow.session.flush()
        uow.session.add_all([UnitMember(id_user=employee, id_unit=child.id),
                             UnitMember(id_user=contractor, id_unit=child.id),
                             UnitMember(id_user=contractor, id_unit=other.id)])
        await uow.session.flush()
        service = ContractorUnitService(users=uow.users, units=uow.units)
        single = await service.list_bindings(current_user=actor, contractor_user_id=contractor)
        batch = await service.list_bindings_for_users(current_user=actor, contractor_user_ids=[contractor])
        assert single == batch[contractor]
        assert single.can_manage and single.items[0].is_bound and single.items[0].can_manage
        assert await service.can_access_contractor(current_user=actor, contractor_user_id=contractor)
        with pytest.raises(Forbidden):
            await service.update_bindings(current_user=actor, contractor_user_id=contractor, root_unit_ids={other.id})
        state = await service.update_bindings(current_user=actor, contractor_user_id=contractor, root_unit_ids=set())
        assert not any(item.is_bound for item in state.items)
        assert not await service.can_access_contractor(current_user=actor, contractor_user_id=contractor)
        assert not (await uow.units.get_member(unit_id=child.id, user_id=contractor)).is_active
        assert (await uow.units.get_member(unit_id=other.id, user_id=contractor)).is_active


@pytest.mark.asyncio
async def test_iam_cleanup_keeps_explicit_global_grants_and_retires_noop_grants(postgres_url):
    admin = await asyncpg.connect(postgres_url)
    name = f"acom_iam_cleanup_{uuid4().hex}"
    connection = None
    try:
        await admin.execute(f'CREATE DATABASE "{name}"')
        connection = await asyncpg.connect(postgres_url.rsplit("/", 1)[0] + "/" + name)
        migrations = Path(__file__).resolve().parents[3] / "iam/migrations/sql"
        paths = sorted(migrations.glob("V*.sql"), key=lambda path: tuple(map(int, path.name.split("__")[0][1:].split("."))))
        for path in paths:
            if path.name.startswith("V1.0.5__"):
                break
            await connection.execute(path.read_text(encoding="utf-8-sig"))
        await connection.execute("INSERT INTO roles(id,name) VALUES (1,'superadmin'),(2,'admin'),(5,'lead_economist'),(6,'economist')")
        await connection.execute("INSERT INTO permissions(id,name) VALUES (1,'company_contacts.manage_any'),(2,'users.manager.update'),(3,'profile.manage_any'),(4,'department.files.read'),(5,'department.files.upload'),(6,'department.files.delete'),(7,'users.read')")
        await connection.execute("INSERT INTO role_permissions(role_id,permission_id) SELECT r.id,p.id FROM roles r CROSS JOIN permissions p")
        account = uuid4()
        session = uuid4()
        await connection.execute("INSERT INTO accounts(id,login,role_id,auth_status) VALUES ($1,'admin',2,'active')", account)
        await connection.execute("INSERT INTO account_permission_grants(account_id,permission_id) SELECT $1,id FROM permissions", account)
        await connection.execute("INSERT INTO auth_sessions(id,account_id,refresh_token_hash,expires_at) VALUES ($1,$2,'hash',now()+interval '1 day')", session, account)
        await connection.execute(next(path for path in paths if path.name.startswith("V1.0.5__")).read_text(encoding="utf-8-sig"))
        assert await connection.fetchval("SELECT count(*) FROM permissions") == 2
        assert await connection.fetchval("SELECT count(*) FROM account_permission_grants") == 2
        assert await connection.fetchval("SELECT array_agg(r.name) FROM roles r JOIN role_permissions rp ON rp.role_id=r.id WHERE rp.permission_id=1") == ["superadmin"]
        assert await connection.fetchval("SELECT revoked_at IS NOT NULL FROM auth_sessions WHERE id=$1", session)
        assert await connection.fetchval("SELECT count(*) FROM role_permissions WHERE permission_id=7") == 4
    finally:
        if connection:
            await connection.close()
        await admin.execute(f'DROP DATABASE IF EXISTS "{name}"')
        await admin.close()
