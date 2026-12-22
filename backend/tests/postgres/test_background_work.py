from __future__ import annotations

import asyncio
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace
from uuid import uuid4

import pytest
from sqlalchemy import delete, func, select, text

from app.core.uow import UnitOfWork
from app.models.background_work import NotificationInbox, NotificationOutbox, StorageDeletionTask
from app.models.orm_models import File, StorageObject
from app.services.background_work import BackgroundWorkService
from app.services.files import FileService, PreparedUpload
from shared.process_notifications import build_process_notification_event
from app.services.notification_factory import build_notification_service


@pytest.fixture
def uow_factory(pg_sessions):
    return lambda: UnitOfWork(pg_sessions)


@pytest.mark.asyncio
async def test_event_and_business_write_rollback_together(uow_factory):
    user_id = f"rollback-{uuid4().hex}"
    event = build_process_notification_event(event_type="system.warning", entity_id=user_id)
    with pytest.raises(RuntimeError):
        async with uow_factory() as uow:
            await uow.session.execute(text("INSERT INTO users(id,id_role,status) VALUES (:id,6,'active')"), {"id": user_id})
            uow.record_process_event(event)
            raise RuntimeError("abort")
    async with uow_factory() as uow:
        assert await uow.users.get_by_id(user_id) is None
        assert await uow.session.get(NotificationOutbox, event.event_id) is None
    async with uow_factory() as uow:
        await uow.session.execute(text("INSERT INTO users(id,id_role,status) VALUES (:id,6,'active')"), {"id": user_id})
        uow.record_process_event(event)
    async with uow_factory() as uow:
        assert await uow.users.get_by_id(user_id) is not None
        assert await uow.session.get(NotificationOutbox, event.event_id) is not None


@pytest.mark.asyncio
async def test_concurrent_inbox_claim_and_rollback(uow_factory):
    key = uuid4().hex
    async def claim():
        async with uow_factory() as uow:
            result = await uow.background_work.claim_event(consumer="test", event_key=key)
            await asyncio.sleep(0.05)
            return result
    assert sorted(await asyncio.gather(claim(), claim())) == [False, True]
    key = uuid4().hex
    with pytest.raises(RuntimeError):
        async with uow_factory() as uow:
            assert await uow.background_work.claim_event(consumer="test", event_key=key)
            raise RuntimeError("rollback receipt")
    async with uow_factory() as uow:
        assert await uow.background_work.claim_event(consumer="test", event_key=key)


@pytest.mark.asyncio
async def test_outbox_survives_publish_failure_and_dispatcher_crash(uow_factory):
    event = build_process_notification_event(event_type="system.warning")
    async with uow_factory() as uow:
        await uow.session.execute(delete(NotificationOutbox))
        uow.record_process_event(event)
    async def unavailable(*args):
        raise ConnectionError("broker unavailable")
    service = BackgroundWorkService(uow_factory=uow_factory, publisher=unavailable, storage=SimpleNamespace())
    assert await service.publish_one()
    async with uow_factory() as uow:
        row = await uow.session.get(NotificationOutbox, event.event_id)
        assert row.published_at is None and row.attempts == 1
        row.available_at = datetime.now(timezone.utc) - timedelta(seconds=1)
    published = []
    async def crash_after_confirmation(route, payload):
        published.append(payload["event_id"])
        raise asyncio.CancelledError()
    service = BackgroundWorkService(uow_factory=uow_factory, publisher=crash_after_confirmation, storage=SimpleNamespace())
    with pytest.raises(asyncio.CancelledError):
        await service.publish_one()
    async def publish(route, payload):
        published.append(payload["event_id"])
    service = BackgroundWorkService(uow_factory=uow_factory, publisher=publish, storage=SimpleNamespace())
    assert await service.publish_one()
    assert published == [event.event_id, event.event_id]
    async with uow_factory() as uow:
        assert (await uow.session.get(NotificationOutbox, event.event_id)).published_at is not None


@pytest.mark.asyncio
async def test_parallel_dispatchers_publish_each_row_once(uow_factory):
    async with uow_factory() as uow:
        await uow.session.execute(delete(NotificationOutbox))
        for _ in range(2):
            uow.record_process_event(build_process_notification_event(event_type="system.warning"))
    published = []
    async def publish(route, payload):
        published.append(payload["event_id"])
        await asyncio.sleep(0.05)
    service = BackgroundWorkService(uow_factory=uow_factory, publisher=publish, storage=SimpleNamespace())
    assert all(await asyncio.gather(service.publish_one(), service.publish_one()))
    assert len(set(published)) == 2


@pytest.mark.asyncio
async def test_file_deletion_waits_for_commit_and_rechecks_reuse(uow_factory):
    class Storage:
        def __init__(self):
            self.removed = []
        async def remove_object(self, **kwargs):
            self.removed.append(kwargs)
    storage = Storage()
    async with uow_factory() as uow:
        blob = await uow.files.create_storage_object(storage_bucket="test", storage_key=uuid4().hex,
            content_sha256=uuid4().hex * 2, mime_type="application/pdf", size_bytes=1)
        file = await uow.files.create(storage_object_id=blob.id, original_name="test.pdf")
        blob_id, file_id = blob.id, file.id
    with pytest.raises(RuntimeError):
        async with uow_factory() as uow:
            await FileService(uow.files, storage=storage).delete_file(file_id=file_id)
            raise RuntimeError("abort")
    assert not storage.removed
    async with uow_factory() as uow:
        assert await uow.files.get_by_id(file_id) is not None
        assert not await uow.session.scalar(select(func.count()).select_from(StorageDeletionTask).where(StorageDeletionTask.storage_object_id == blob_id))

        await FileService(uow.files, storage=storage).delete_file(file_id=file_id)
    assert not storage.removed
    async with uow_factory() as uow:
        blob = await uow.files.get_storage_object(storage_object_id=blob_id)
        await uow.files.acquire_storage_object_lock(content_sha256=blob.content_sha256)
        file = await uow.files.create(storage_object_id=blob_id, original_name="reuse.pdf")
        reused_file_id = file.id
    service = BackgroundWorkService(uow_factory=uow_factory, storage=storage)
    assert await service.delete_one()
    assert not storage.removed
    async with uow_factory() as uow:
        await FileService(uow.files, storage=storage).delete_file(file_id=reused_file_id)
    assert await service.delete_one()
    assert len(storage.removed) == 1
    async with uow_factory() as uow:
        assert await uow.files.get_storage_object(storage_object_id=blob_id) is None
        assert not await uow.session.scalar(select(func.count()).select_from(StorageDeletionTask).where(StorageDeletionTask.storage_object_id == blob_id))


@pytest.mark.asyncio
async def test_reupload_rotates_generation_while_old_delete_is_pending(uow_factory):
    class Storage:
        def __init__(self):
            self.removed = []
            self.uploaded = []
        async def upload_object(self, **kwargs):
            self.uploaded.append(kwargs["key"])
        async def stat_object(self, **kwargs):
            return SimpleNamespace()
        async def remove_object(self, **kwargs):
            self.removed.append(kwargs["key"])
    storage=Storage()
    content_hash=uuid4().hex*2
    upload=PreparedUpload("test.pdf",b"safe", "application/pdf",content_hash)
    async with uow_factory() as uow:
        first = await FileService(uow.files,storage=storage).create_request_file(request_id="test",upload=upload)
        old_id=first.id
        old_key=(await uow.files.get_by_id(first.id)).storage_object.storage_key
    async with uow_factory() as uow:
        await FileService(uow.files,storage=storage).delete_file(file_id=old_id)
    async with uow_factory() as uow:
        second = await FileService(uow.files,storage=storage).create_request_file(request_id="test",upload=upload)
        second_id=second.id
        new_key=(await uow.files.get_by_id(second.id)).storage_object.storage_key
    assert old_key!=new_key
    assert await BackgroundWorkService(uow_factory=uow_factory,storage=storage).delete_one()
    assert storage.removed==[old_key]
    async with uow_factory() as uow:
        assert (await uow.files.get_by_id(second_id)).storage_object.storage_key==new_key


@pytest.mark.asyncio
async def test_notification_push_occurs_only_after_commit(uow_factory, monkeypatch):
    sent = []
    async def send(**kwargs):
        sent.append(kwargs)
        return True
    monkeypatch.setattr("app.core.notification_delivery.get_notification_sender", lambda: send)
    user_id = f"notify-{uuid4().hex}"
    async with uow_factory() as uow:
        await uow.session.execute(text("INSERT INTO users(id,id_role,status) VALUES (:id,6,'active')"), {"id":user_id})
    with pytest.raises(RuntimeError):
        async with uow_factory() as uow:
            await build_notification_service(uow).create_for_user(user_id=user_id, notification_type="system.warning", severity="info", title="Тест",body="Тест")
            assert not sent
            raise RuntimeError("rollback")
    assert not sent
    async with uow_factory() as uow:
        await build_notification_service(uow).create_for_user(user_id=user_id, notification_type="system.warning", severity="info", title="Тест",body="Тест")
        assert not sent
    assert len(sent)==1
