from __future__ import annotations

from dataclasses import dataclass, field
from datetime import datetime

from app.domain.policies import CurrentUser, UserPolicy
from app.repositories.feedback import FeedBackRepository
from app.domain.exceptions import Conflict, NotFound
from app.services.files import FileService, PreparedUpload

MAX_FEEDBACK_TEXT_LENGTH = 20_000
MAX_FEEDBACK_FILES = 10
MAX_FEEDBACK_TOTAL_BYTES = 20 * 1024 * 1024


@dataclass(frozen=True)
class FeedBackFileItem:
    id: int
    name: str
    download_url: str


@dataclass(frozen=True)
class FeedBackCreateResult:
    feedback_id: int


@dataclass(frozen=True)
class FeedBackItem:
    id: int
    text: str
    author_user_id: str | None = None
    author_name: str | None = None
    created_at: datetime | None = None
    can_view_details: bool = False


@dataclass(frozen=True)
class FeedBackDetails(FeedBackItem):
    files: list[FeedBackFileItem] = field(default_factory=list)


class FeedBackService:
    def __init__(self, feedback: FeedBackRepository, *, file_service: FileService | None = None):
        self._feedback = feedback
        self._file_service = file_service

    @staticmethod
    def validate_submission(*, current_user: CurrentUser, text: str, file_count: int = 0, total_bytes: int = 0) -> str:
        UserPolicy.ensure_can_create_feedback(current_user)
        text = text.strip()
        if not text:
            raise Conflict("Опишите ситуацию")
        if len(text) > MAX_FEEDBACK_TEXT_LENGTH:
            raise Conflict("Описание не должно превышать 20 000 символов")
        if file_count > MAX_FEEDBACK_FILES:
            raise Conflict("Можно прикрепить не более 10 файлов")
        if total_bytes > MAX_FEEDBACK_TOTAL_BYTES:
            raise Conflict("Общий размер вложений не должен превышать 20 МБ")
        return text

    async def create_feedback(self, *, current_user: CurrentUser, text: str, uploads: list[PreparedUpload] | None = None) -> FeedBackCreateResult:
        uploads = uploads or []
        text = self.validate_submission(current_user=current_user, text=text, file_count=len(uploads), total_bytes=sum(upload.size_bytes for upload in uploads))
        if uploads and self._file_service is None:
            raise RuntimeError("File service is not configured")
        item = await self._feedback.create(text=text, author_user_id=current_user.user_id)
        for upload in uploads:
            db_file = await self._file_service.create_feedback_file(upload=upload)
            await self._feedback.add_file(feedback_id=item.id, file_id=db_file.id)
        return FeedBackCreateResult(feedback_id=item.id)

    async def get_details(self, *, current_user: CurrentUser, feedback_id: int) -> FeedBackDetails:
        UserPolicy.ensure_can_view_feedback(current_user)
        item = await self._feedback.get_by_id(feedback_id)
        if item is None:
            raise NotFound("Обратная связь не найдена")
        files = await self._feedback.list_files(feedback_id=feedback_id)
        return FeedBackDetails(
            id=item.id, text=item.text, author_user_id=item.author_user_id,
            author_name=item.author_name, created_at=item.created_at, can_view_details=True,
            files=[
                FeedBackFileItem(id=f.id, name=f.original_name, download_url=f"/api/v1/files/{f.id}/download")
                for f in files
            ],
        )

    async def list_feedback(self, *, current_user: CurrentUser) -> list[FeedBackItem]:
        UserPolicy.ensure_can_view_feedback(current_user)
        items = await self._feedback.list_items()
        return [FeedBackItem(id=item.id, text=item.text) for item in items]

    async def list_page(self, *, current_user: CurrentUser, search: str = "", author_user_id: str | None = None,
                        sort_by: str = "created_at", sort_order: str = "desc", limit: int = 50, offset: int = 0):
        UserPolicy.ensure_can_view_feedback(current_user)
        items, total = await self._feedback.list_page(search=search, author_user_id=author_user_id, sort_by=sort_by, sort_order=sort_order, limit=limit, offset=offset)
        return [FeedBackItem(id=item.id, text=item.text, author_user_id=getattr(item, "author_user_id", None), author_name=getattr(item, "author_name", None), created_at=getattr(item, "created_at", None), can_view_details=True) for item in items], total
