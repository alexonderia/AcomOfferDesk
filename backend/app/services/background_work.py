from __future__ import annotations

import asyncio
from datetime import datetime, timezone
import logging

from app.core.uow import UnitOfWork
from app.infrastructure.minio_client import MinioStorage, S3Error
from app.infrastructure.notification_publisher import publish_notification
from app.repositories.background_work import postpone_work
from app.services.files import FileService
from shared.broker import RK_NOTIFICATION_PROCESS

logger = logging.getLogger(__name__)


class BackgroundWorkService:
    def __init__(self, *, uow_factory=UnitOfWork, publisher=publish_notification, storage=None):
        self._uow_factory = uow_factory
        self._publisher = publisher
        self._storage = storage or MinioStorage()

    async def publish_one(self) -> bool:
        async with self._uow_factory() as uow:
            item = await uow.background_work.lock_next_outbox()
            if item is None:
                return False
            try:
                # Holding the row lock makes concurrent dispatchers safe. A crash after broker
                # confirmation can repeat the event; inbox receipts make that repeat harmless.
                await asyncio.wait_for(self._publisher(RK_NOTIFICATION_PROCESS, item.payload), timeout=15)
            except Exception as exc:
                postpone_work(item, error=exc)
                logger.warning("outbox_publish_failed event_id=%s attempts=%s code=%s", item.event_id, item.attempts, item.last_error_code)
            else:
                item.published_at = datetime.now(timezone.utc)
                item.attempts += 1
                item.last_error_code = None
            return True

    async def delete_one(self) -> bool:
        async with self._uow_factory() as uow:
            candidate = await uow.files.next_storage_deletion()
            if candidate is None:
                return False
            # Consistent lock order: content hash -> task row, also used by uploads/deletes.
            await uow.files.acquire_storage_object_lock(content_sha256=candidate.content_sha256)
            task = await uow.files.lock_storage_deletion(task_id=candidate.id)
            if task is None:
                return False
            blob = (await uow.files.get_storage_object(storage_object_id=task.storage_object_id)
                    if task.storage_object_id is not None else None)
            current_generation = blob is not None and blob.storage_key == task.storage_key and blob.storage_bucket == task.storage_bucket
            if current_generation and await uow.files.count_files_by_storage_object_id(storage_object_id=blob.id):
                await uow.files.cancel_storage_deletion(task_id=task.id)
                return True
            try:
                await asyncio.wait_for(self._storage.remove_object(bucket=task.storage_bucket, key=task.storage_key), timeout=15)
            except S3Error as exc:
                if not FileService._is_missing_object_error(exc):
                    postpone_work(task, error=exc)
                    return True
            except Exception as exc:
                postpone_work(task, error=exc)
                return True
            if current_generation:
                await uow.files.delete_storage_object_by_id(storage_object_id=blob.id)
            await uow.files.cancel_storage_deletion(task_id=task.id)
            return True


class BackgroundWorkRuntime:
    """Each backend worker may run this loop; database locks coordinate ownership."""
    def __init__(self):
        self._stop = asyncio.Event()
        self._task: asyncio.Task | None = None
        self._service = BackgroundWorkService()

    async def start(self):
        self._task = asyncio.create_task(self._run())

    async def _run(self):
        while not self._stop.is_set():
            did_work = False
            for operation in (self._service.publish_one, self._service.delete_one):
                try:
                    did_work = await operation() or did_work
                except Exception:
                    logger.exception("background_work_iteration_failed")
            try:
                await asyncio.wait_for(self._stop.wait(), timeout=0.05 if did_work else 2)
            except TimeoutError:
                pass

    async def stop(self):
        self._stop.set()
        if self._task is not None:
            try:
                await asyncio.wait_for(self._task, timeout=20)
            except TimeoutError:
                self._task.cancel()
                await asyncio.gather(self._task, return_exceptions=True)
