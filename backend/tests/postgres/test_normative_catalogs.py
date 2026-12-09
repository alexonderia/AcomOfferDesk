from dataclasses import replace
from pathlib import Path
from uuid import uuid4

import asyncpg
import pytest
from sqlalchemy import text

from app.core.uow import UnitOfWork
from app.domain.auth_context import CurrentUser
from app.domain.exceptions import Conflict, Forbidden
from app.domain.permissions import PermissionCodes as P
from app.models.orm_models import Unit, UnitMember
from app.services.files import FileService, PreparedUpload
from app.services.normative_files import NormativeFileService
from test_feedback import Storage


@pytest.mark.asyncio
async def test_normative_catalog_roundtrip_and_scope_on_migrated_schema(pg_sessions):
    user_id = f"catalog-{uuid4().hex}"
    viewer = CurrentUser(user_id=user_id, iam_account_id="account", iam_session_id="session", system_role="economist",
                         role_id=6, status="active", permissions=frozenset({P.NORMATIVE_FILES_MANAGE}))
    admin = replace(viewer, role_id=1, system_role="superadmin")
    storage = Storage()
    upload = PreparedUpload("regulations.pdf", b"normative", "application/pdf", uuid4().hex * 2)
    async with UnitOfWork(pg_sessions) as uow:
        await uow.session.execute(text("INSERT INTO users(id,id_role,status) VALUES (:id,6,'active')"), {"id": user_id})
        first = Unit(name=f"A-{user_id}")
        second = Unit(name=f"B-{user_id}")
        uow.session.add_all([first, second])
        await uow.session.flush()
        child = Unit(name=f"A.1-{user_id}", id_parent=first.id)
        uow.session.add(child)
        await uow.session.flush()
        uow.session.add(UnitMember(id_unit=child.id, id_user=user_id))
        await uow.session.flush()
        service = NormativeFileService(uow.files, users=uow.users, units=uow.units,
                                       file_service=FileService(uow.files, storage=storage))
        own = await service.upload_normative_file(current_user=viewer, upload=upload, unit_id=first.id)
        with pytest.raises(Conflict):
            await service.upload_normative_file(current_user=viewer, upload=upload, unit_id=first.id)
        with pytest.raises(Forbidden):
            await service.upload_normative_file(current_user=viewer, upload=upload, unit_id=second.id)
        other = await service.upload_normative_file(current_user=admin, upload=upload, unit_id=second.id)
        assert own.normative_id != other.normative_id
        with pytest.raises(Forbidden):
            await service.assign_department(current_user=viewer, normative_id=own.normative_id, unit_id=second.id)
        with pytest.raises(Conflict):
            await service.assign_department(current_user=admin, normative_id=own.normative_id, unit_id=second.id)
        assert [item.id for item in await service.list_normative_files(current_user=viewer)] == [own.normative_id]
        assert (await service.ensure_can_select(current_user=viewer, normative_id=own.normative_id)).unit_id == first.id
        with pytest.raises(Forbidden):
            await service.ensure_can_select(current_user=viewer, normative_id=other.normative_id)
        await service.update_normative_file_status(current_user=viewer, normative_id=own.normative_id, status="outdated")
        with pytest.raises(Conflict):
            await service.ensure_can_select(current_user=viewer, normative_id=own.normative_id)
        replacement = PreparedUpload("changed.pdf", b"changed", "application/pdf", uuid4().hex * 2)
        await service.upload_normative_file(current_user=viewer, normative_id=own.normative_id, upload=replacement)
        row = await uow.files.get_normative_file_row(normative_id=own.normative_id)
        assert row.unit_id == first.id and row.status == "outdated" and row.original_name == "changed.pdf"
        uow.session.add(UnitMember(id_unit=second.id, id_user=user_id))
        await uow.session.flush()
        moved = await service.assign_department(current_user=viewer, normative_id=own.normative_id, unit_id=second.id)
        assert moved.unit_id == second.id and moved.id == own.normative_id and moved.file_id == row.file_id
        assert not await service.list_normative_files(current_user=viewer, unit_id=first.id)
        other_row = await uow.files.get_normative_file_row(normative_id=other.normative_id)
        assert other_row.status == 'actual' and other_row.file_id == other.file_id and other_row.original_name == 'regulations.pdf'
        assert {item.id for item in await service.list_normative_files(current_user=admin)} >= {own.normative_id, other.normative_id}


@pytest.mark.asyncio
async def test_normative_migration_preserves_legacy_document_and_requires_root(postgres_url):
    admin = await asyncpg.connect(postgres_url)
    name = f"acom_normatives_{uuid4().hex}"
    connection = None
    try:
        await admin.execute(f'CREATE DATABASE "{name}"')
        connection = await asyncpg.connect(postgres_url.rsplit("/", 1)[0] + "/" + name)
        baseline = Path(__file__).parent / "baseline"
        for file in ["01-schema.sql", "02-triggers.sql"]:
            await connection.execute((baseline / file).read_text(encoding="utf-8-sig"))
        migrations = Path(__file__).resolve().parents[3] / "deploy/order_database/flyway/sql"
        paths = sorted(migrations.glob("V*.sql"), key=lambda path: tuple(map(int, path.name.split("__")[0][1:].split("."))))
        for path in paths:
            if path.name.startswith("V1.0.14__"):
                break
            await connection.execute(path.read_text(encoding="utf-8-sig"))
        await connection.execute("INSERT INTO storage_objects(id,storage_bucket,storage_key,content_sha256,mime_type,size_bytes) VALUES (1,'test','key',repeat('a',64),'application/pdf',4)")
        await connection.execute("INSERT INTO files(id,id_storage_object,original_name) VALUES (1,1,'legacy.pdf')")
        await connection.execute("INSERT INTO normative_files(id,id_file,document_status) VALUES (1,1,'actual')")
        await connection.execute(next(path for path in paths if path.name.startswith("V1.0.14__")).read_text(encoding="utf-8-sig"))
        row = await connection.fetchrow("SELECT id_file,unit_id,document_status FROM normative_files WHERE id=1")
        assert tuple(row) == (1, None, "actual")
        root = await connection.fetchval("INSERT INTO units(name) VALUES ('A') RETURNING id")
        child = await connection.fetchval("INSERT INTO units(name,id_parent) VALUES ('A.1',$1) RETURNING id", root)
        with pytest.raises(asyncpg.RaiseError):
            await connection.execute("UPDATE normative_files SET unit_id=$1 WHERE id=1", child)
        await connection.execute("UPDATE normative_files SET unit_id=$1 WHERE id=1", root)
        assert await connection.fetchval("SELECT unit_id FROM normative_files WHERE id=1") == root
    finally:
        if connection:
            await connection.close()
        await admin.execute(f'DROP DATABASE IF EXISTS "{name}"')
        await admin.close()
