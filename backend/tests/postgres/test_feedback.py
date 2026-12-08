from types import SimpleNamespace
from uuid import uuid4

import pytest
from sqlalchemy import func, select, text

from app.core.uow import UnitOfWork
from app.domain.auth_context import CurrentUser
from app.domain.permissions import PermissionCodes as P
from app.models.orm_models import FeedBack, FeedbackFile, File, StorageObject
from app.services.feedback import FeedBackService
from app.services.files import FileService, PreparedUpload


class Storage:
    def __init__(self):
        self.objects = {}

    async def upload_object(self, *, bucket, key, content_bytes, content_type):
        self.objects[(bucket, key)] = content_bytes

    async def stat_object(self, **kwargs):
        return SimpleNamespace()

    async def remove_object(self, *, bucket, key):
        self.objects.pop((bucket, key), None)


@pytest.mark.asyncio
async def test_feedback_files_roundtrip_and_rollback_on_migrated_schema(pg_sessions):
    user_id = f"feedback-{uuid4().hex}"
    user = CurrentUser(user_id=user_id, iam_account_id="account", iam_session_id="session", system_role="superadmin",
                       role_id=1, status="active", permissions=frozenset({P.FEEDBACK_CREATE, P.FEEDBACK_READ}))
    storage = Storage()
    upload = PreparedUpload("photo.png", b"image", "image/png", uuid4().hex * 2)
    async with UnitOfWork(pg_sessions) as uow:
        await uow.session.execute(text("INSERT INTO users(id,id_role,status) VALUES (:id,1,'active')"), {"id": user_id})
        await uow.session.execute(text("INSERT INTO profiles(id,full_name) VALUES (:id,'Имя при отправке')"), {"id": user_id})
        result = await FeedBackService(uow.feedback, file_service=FileService(uow.files, storage=storage)).create_feedback(
            current_user=user, text="Ситуация\nПодробности", uploads=[upload],
        )
    async with UnitOfWork(pg_sessions) as uow:
        await uow.session.execute(text("UPDATE profiles SET full_name='Новое имя' WHERE id=:id"), {"id": user_id})
        details = await FeedBackService(uow.feedback).get_details(current_user=user, feedback_id=result.feedback_id)
        assert details.author_name == "Имя при отправке"
        assert details.author_user_id == user_id and details.created_at is not None
        assert len(details.files) == 1 and details.files[0].name == "photo.png"
        assert await uow.files.count_links(file_id=details.files[0].id) == 1
        assert await uow.files.is_feedback_file(file_id=details.files[0].id)

    failed_upload = PreparedUpload("second.png", b"other-image", "image/png", uuid4().hex * 2)
    service = None
    try:
        async with UnitOfWork(pg_sessions) as uow:
            service = FileService(uow.files, storage=storage)
            failed = await FeedBackService(uow.feedback, file_service=service).create_feedback(
                current_user=user, text="Не сохранять", uploads=[failed_upload],
            )
            failed_file_id = (await uow.feedback.list_files(feedback_id=failed.feedback_id))[0].id
            raise RuntimeError("rollback")
    except RuntimeError as exc:
        assert str(exc) == "rollback"
        await service.cleanup_tracked_objects()
    async with UnitOfWork(pg_sessions) as uow:
        assert await uow.session.get(FeedBack, failed.feedback_id) is None
        assert await uow.session.get(File, failed_file_id) is None
        assert not await uow.session.scalar(select(func.count()).select_from(FeedbackFile).where(FeedbackFile.feedback_id == failed.feedback_id))
        assert not await uow.session.scalar(select(func.count()).select_from(StorageObject).where(StorageObject.content_sha256 == failed_upload.content_sha256))
    assert list(storage.objects.values()) == [b"image"]
