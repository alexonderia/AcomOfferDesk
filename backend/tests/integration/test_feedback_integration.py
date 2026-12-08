from datetime import datetime, timezone
from types import SimpleNamespace
from unittest.mock import AsyncMock

import pytest

from app.domain.permissions import PermissionCodes as P
from app.domain.exceptions import ServiceUnavailable, UploadRejected
from app.services.files import FileService
from app.services.file_upload_guard import FileUploadGuardService, GuardedUpload


class FeedbackUow:
    def __init__(self, *, fail_commit=False):
        self.entered = False
        self.fail_commit = fail_commit
        item = SimpleNamespace(id=12, text="Описание\nситуации", author_user_id="author", author_name="Иван Иванов", created_at=datetime.now(timezone.utc))
        self.feedback = SimpleNamespace(
            create=AsyncMock(return_value=item), add_file=AsyncMock(),
            get_by_id=AsyncMock(return_value=item),
            list_page=AsyncMock(return_value=([item], 1)),
            list_files=AsyncMock(return_value=[SimpleNamespace(id=45, original_name="photo.png")]),
        )
        self.files = SimpleNamespace(
            get_by_id=AsyncMock(return_value=SimpleNamespace(id=45, original_name="photo.png", mime_type="image/png")),
            get_hidden_request_id=AsyncMock(return_value=None), is_normative_file=AsyncMock(return_value=False),
            is_feedback_file=AsyncMock(return_value=True),
        )

    async def __aenter__(self):
        self.entered = True
        return self

    async def __aexit__(self, exc_type, exc, tb):
        if self.fail_commit and exc_type is None:
            raise RuntimeError("commit failed")


@pytest.mark.parametrize("permission", [P.FEEDBACK_READ, P.FEEDBACK_CREATE, P.FILES_DOWNLOAD, None])
def test_details_list_and_download_require_feedback_read(
    test_client, set_uow, set_current_user, make_current_user, monkeypatch, permission,
):
    uow = FeedbackUow()
    set_uow(uow)
    set_current_user(make_current_user(permissions={permission} if permission else set()))
    read = AsyncMock(return_value=b"photo")
    monkeypatch.setattr(FileService, "read_bytes", read)
    expected = 200 if permission == P.FEEDBACK_READ else 403
    assert test_client.get("/api/v1/feedback").status_code == expected
    response = test_client.get("/api/v1/feedback/12")
    assert response.status_code == expected
    if expected == 200:
        data = response.json()["data"]
        assert data["author_user_id"] == "author"
        assert data["author_name"] == "Иван Иванов"
        assert data["text"] == "Описание\nситуации"
        assert data["files"] == [{"id": 45, "name": "photo.png", "download_url": "/api/v1/files/45/download"}]
        assert data["can_view_details"] is True
    assert test_client.get("/api/v1/files/45/download").status_code == expected
    assert read.await_count == (1 if expected == 200 else 0)


def test_feedback_details_missing(test_client, set_uow, set_current_user, make_current_user):
    uow = FeedbackUow()
    uow.feedback.get_by_id.return_value = None
    set_uow(uow)
    set_current_user(make_current_user(permissions={P.FEEDBACK_READ}))
    assert test_client.get("/api/v1/feedback/999").status_code == 404


def test_multipart_feedback_scans_all_files_before_persistence_and_uses_authenticated_author(
    test_client, set_uow, set_current_user, make_current_user, monkeypatch,
):
    uow = FeedbackUow()
    set_uow(uow)
    set_current_user(make_current_user(user_id="real-author", permissions={P.FEEDBACK_CREATE}))
    scanned = []

    async def scan(self, *, original_name, content_bytes, content_type):
        assert not uow.entered
        scanned.append(original_name)
        return GuardedUpload(original_name, content_bytes, content_type, "hash")

    monkeypatch.setattr(FileUploadGuardService, "scan_bytes", scan)
    store = AsyncMock(side_effect=[SimpleNamespace(id=45), SimpleNamespace(id=46)])
    monkeypatch.setattr(FileService, "create_feedback_file", store)
    response = test_client.post("/api/v1/feedback/with-files", data={"text": "  Подробности\n" + "я" * 4000, "author_user_id": "spoofed"},
                                files=[("files", ("photo.png", b"image", "image/png")), ("files", ("report.pdf", b"pdf", "application/pdf"))])
    assert response.status_code == 200
    assert response.json()["data"]["feedback_id"] == 12
    assert scanned == ["photo.png", "report.pdf"]
    assert uow.feedback.create.await_args.kwargs["author_user_id"] == "real-author"
    assert uow.feedback.create.await_args.kwargs["text"].startswith("Подробности\n")
    assert [call.kwargs["file_id"] for call in uow.feedback.add_file.await_args_list] == [45, 46]


@pytest.mark.parametrize("error", [UploadRejected(reason_code="invalid_image", detail="Изображение повреждено"), ServiceUnavailable(reason_code="file_scan_unavailable", detail="Проверка недоступна")])
def test_feedback_scan_errors_leave_no_feedback_or_files(
    test_client, set_uow, set_current_user, make_current_user, monkeypatch, error,
):
    uow = FeedbackUow()
    set_uow(uow)
    set_current_user(make_current_user(permissions={P.FEEDBACK_CREATE}))
    monkeypatch.setattr(FileUploadGuardService, "scan_bytes", AsyncMock(side_effect=error))
    response = test_client.post("/api/v1/feedback/with-files", data={"text": "Проблема"}, files={"files": ("photo.png", b"bad", "image/png")})
    assert response.status_code == error.status_code
    assert not uow.entered
    uow.feedback.create.assert_not_awaited()
    uow.feedback.add_file.assert_not_awaited()


@pytest.mark.parametrize("text,count,permissions,status", [
    ("Описание", 11, {P.FEEDBACK_CREATE}, 409),
    ("   ", 1, {P.FEEDBACK_CREATE}, 409),
    ("я" * 20001, 1, {P.FEEDBACK_CREATE}, 422),
    ("Описание", 1, set(), 403),
], ids=["too-many-files", "blank-text", "long-text", "no-permission"])
def test_feedback_invalid_submission_never_scans_or_writes(
    test_client, set_uow, set_current_user, make_current_user, monkeypatch, text, count, permissions, status,
):
    uow = FeedbackUow()
    set_uow(uow)
    set_current_user(make_current_user(permissions=permissions))
    scan = AsyncMock()
    monkeypatch.setattr(FileUploadGuardService, "scan_bytes", scan)
    response = test_client.post("/api/v1/feedback/with-files", data={"text": text},
                                files=[("files", (f"{n}.png", b"data", "image/png")) for n in range(count)])
    assert response.status_code == status
    scan.assert_not_awaited()
    assert not uow.entered


def test_feedback_commit_failure_cleans_up_uploaded_objects(
    test_client, set_uow, set_current_user, make_current_user, monkeypatch,
):
    uow = FeedbackUow(fail_commit=True)
    set_uow(uow)
    set_current_user(make_current_user(permissions={P.FEEDBACK_CREATE}))
    monkeypatch.setattr(FileUploadGuardService, "scan_bytes", AsyncMock(return_value=GuardedUpload("photo.png", b"image", "image/png", "hash")))
    monkeypatch.setattr(FileService, "create_feedback_file", AsyncMock(return_value=SimpleNamespace(id=45)))
    cleanup = AsyncMock()
    monkeypatch.setattr(FileService, "cleanup_tracked_objects", cleanup)
    with pytest.raises(RuntimeError, match="commit failed"):
        test_client.post("/api/v1/feedback/with-files", data={"text": "Проблема"}, files={"files": ("photo.png", b"image", "image/png")})
    cleanup.assert_awaited_once()


def test_feedback_total_size_limit_is_checked_before_scan(
    test_client, set_uow, set_current_user, make_current_user, monkeypatch,
):
    from app.services import feedback as feedback_service

    monkeypatch.setattr(feedback_service, "MAX_FEEDBACK_TOTAL_BYTES", 8)
    uow = FeedbackUow()
    set_uow(uow)
    set_current_user(make_current_user(permissions={P.FEEDBACK_CREATE}))
    scan = AsyncMock()
    monkeypatch.setattr(FileUploadGuardService, "scan_bytes", scan)
    response = test_client.post("/api/v1/feedback/with-files", data={"text": "Ситуация"},
                                files=[("files", ("a.png", b"12345", "image/png")), ("files", ("b.png", b"12345", "image/png"))])
    assert response.status_code == 409
    scan.assert_not_awaited()
    assert not uow.entered


def test_feedback_without_attachments_uses_same_multipart_contract(
    test_client, set_uow, set_current_user, make_current_user,
):
    uow = FeedbackUow()
    set_uow(uow)
    set_current_user(make_current_user(user_id="author", permissions={P.FEEDBACK_CREATE}))
    response = test_client.post("/api/v1/feedback/with-files", data={"text": "  Ситуация  "})
    assert response.status_code == 200
    uow.feedback.create.assert_awaited_once_with(text="Ситуация", author_user_id="author")
    uow.feedback.add_file.assert_not_awaited()
