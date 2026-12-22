from __future__ import annotations

from datetime import datetime

from app.core.config import settings
from app.domain.request_email import RequestEmailOptions
from app.infrastructure.email.factory import build_queued_email_sender
from app.infrastructure.email.queued_email_sender import QueuedEmailSender
from app.repositories.files import FileRepository
from app.repositories.profiles import ProfileRepository
from app.repositories.requests import RequestRepository
from app.repositories.users import UserRepository
from app.services.send_request_notification_email import EmailPreviewAttachment, RequestEmailPreview, SendRequestNotificationEmailUseCase
from app.services.user_notification_preferences import UserNotificationPreferencesService


class EmailNotificationService:
    def __init__(
        self,
        profiles: ProfileRepository,
        requests: RequestRepository,
        users: UserRepository,
        files: FileRepository | None = None,
        *,
        notification_preferences: UserNotificationPreferencesService | None = None,
        after_commit_hook_registrar=None,
        email_service: QueuedEmailSender | None = None,
    ) -> None:
        self._profiles = profiles
        self._requests = requests
        self._users = users
        self._files = files
        self._notification_preferences = notification_preferences
        self._after_commit_hook_registrar = after_commit_hook_registrar
        self._email_service = email_service if email_service is not None else build_queued_email_sender()

    async def notify_new_request(
        self,
        *,
        request_id: str,
        additional_emails: list[str] | None = None,
        hidden_contractor_ids: list[str] | None = None,
        email_options: RequestEmailOptions | None = None,
    ) -> None:
        use_case = SendRequestNotificationEmailUseCase(
            request_repository=self._requests,
            profile_repository=self._profiles,
            users=self._users,
            email_service=self._email_service,
            notification_preferences=self._notification_preferences,
            after_commit_hook_registrar=self._after_commit_hook_registrar,
        )
        await use_case.execute(
            request_id=request_id,
            contractor_role_id=settings.contractor_role_id,
            additional_emails=additional_emails or [],
            hidden_contractor_ids=hidden_contractor_ids or [],
            email_options=email_options,
        )

    async def notify_request_to_additional_emails(
        self,
        *,
        request_id: str,
        additional_emails: list[str],
        initiator_user_id: str | None = None,
        email_options: RequestEmailOptions | None = None,
    ) -> None:
        use_case = SendRequestNotificationEmailUseCase(
            request_repository=self._requests,
            profile_repository=self._profiles,
            users=self._users,
            email_service=self._email_service,
            notification_preferences=self._notification_preferences,
            after_commit_hook_registrar=self._after_commit_hook_registrar,
        )
        await use_case.execute(
            request_id=request_id,
            contractor_role_id=settings.contractor_role_id,
            initiator_user_id=initiator_user_id,
            additional_emails=additional_emails,
            hidden_contractor_ids=[],
            include_verified_contractors=False,
            email_options=email_options,
        )

    async def preview_request(self, *, request_id: str, request_owner_user_id: str,
                              description: str | None, deadline_at: datetime,
                              attachments: list[EmailPreviewAttachment], additional_emails: list[str],
                              hidden_contractor_ids: list[str], include_verified_contractors: bool,
                              email_options: RequestEmailOptions | None = None) -> RequestEmailPreview:
        use_case = SendRequestNotificationEmailUseCase(
            request_repository=self._requests, profile_repository=self._profiles, users=self._users,
            email_service=self._email_service,
            notification_preferences=self._notification_preferences,
        )
        return await use_case.preview(
            request_id=request_id, request_owner_user_id=request_owner_user_id,
            description=description, deadline_at=deadline_at, attachments=attachments,
            additional_emails=additional_emails, hidden_contractor_ids=hidden_contractor_ids,
            include_verified_contractors=include_verified_contractors,
            email_options=email_options,
        )
