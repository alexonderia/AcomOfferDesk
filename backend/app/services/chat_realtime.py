from __future__ import annotations

from collections.abc import Sequence
from dataclasses import dataclass, replace
import logging

from app.core.chat_upload_tokens import create_chat_upload_token, decode_chat_upload_token
from app.core.uow import UnitOfWork
from app.domain.exceptions import AuthenticationUnavailable, Forbidden, NotFound, Unauthorized
from app.domain.iam_roles import local_role_id
from app.domain.permissions import get_known_permissions
from app.domain.policies import CurrentUser
from app.infrastructure.iam_client import IamClient
from app.services.files import FileService
from app.services.notifications import NotificationService
from app.services.notification_factory import build_notification_service
from app.domain.offer_models import ExistingAttachmentFileInput, OfferMessageAckResult, OfferMessageMutationResult
from app.services.offers import OfferService
from app.services.files import PreparedUpload


@dataclass(frozen=True, slots=True)
class ChatSyncSnapshot:
    chat_id: int
    last_message_id: int | None
    last_read_message_id: int | None
    last_read_at: object
    is_muted: bool
    is_archived: bool
    resync_required: bool


def build_offer_service(uow: UnitOfWork, *, file_service: FileService | None = None) -> OfferService:
    assert uow.requests is not None
    assert uow.offers is not None
    assert uow.chats is not None
    assert uow.files is not None
    assert uow.messages is not None
    assert uow.profiles is not None
    assert uow.company_contacts is not None
    assert uow.users is not None
    assert uow.units is not None
    user_auth_accounts = getattr(uow, "user_auth_accounts", None)
    notifications_repo = getattr(uow, "notifications", None)
    after_commit_hook_registrar = getattr(uow, "add_after_commit_hook", None)
    return OfferService(
        uow.requests,
        uow.offers,
        uow.chats,
        uow.files,
        uow.messages,
        uow.profiles,
        uow.company_contacts,
        uow.users,
        uow.units,
        user_auth_accounts,
        file_service=file_service,
        notifications=(build_notification_service(uow) if notifications_repo is not None else None),
        after_commit_hook_registrar=after_commit_hook_registrar,
        process_event_recorder=getattr(uow, "record_process_event", None),
    )


class ChatRealtimeService:
    def __init__(self, *, uow_factory: type[UnitOfWork] = UnitOfWork) -> None:
        self._uow_factory = uow_factory

    async def _load_current_identity(self, *, uow, iam: IamClient, user_id: str) -> CurrentUser:
        user = await uow.users.get_by_id(user_id)
        if user is None or user.status != "active":
            raise Unauthorized("Пользователь не активен")
        binding = await uow.user_auth_accounts.get_by_user_provider(
            user_id=user_id, provider="iam", include_inactive=False,
        )
        if binding is None:
            raise Unauthorized("Недействительная привязка IAM")
        state = await iam.get_credential_state(account_id=binding.external_subject_id)
        role_id = local_role_id(state.role)
        if (
            state.auth_status != "active" or state.role_active is not True or role_id is None
            or "complete_profile" in state.required_actions
        ):
            raise Unauthorized("Доступ к учётной записи ограничен")
        permissions = await iam.get_account_permissions(account_id=binding.external_subject_id)
        if not permissions.effective_permissions.issubset(get_known_permissions()):
            raise Unauthorized("Недействительные права доступа")
        return CurrentUser(
            user_id=user_id, role_id=role_id, status=user.status,
            iam_account_id=binding.external_subject_id, iam_session_id="",
            system_role=state.role, permissions=permissions.effective_permissions,
            required_actions=frozenset(state.required_actions),
        )

    async def refresh_current_user(self, *, current_user: CurrentUser) -> CurrentUser:
        """Revalidate long-lived WebSocket access before processing a command."""
        async with self._uow_factory() as uow:
            refreshed = await self._load_current_identity(uow=uow, iam=IamClient(), user_id=current_user.user_id)
        if refreshed.iam_account_id != current_user.iam_account_id:
            raise Unauthorized("Недействительная привязка IAM")
        return replace(
            refreshed, iam_session_id=current_user.iam_session_id,
            access_expires_at=current_user.access_expires_at,
        )

    async def ensure_can_type(self, *, current_user: CurrentUser, offer_id: int) -> None:
        async with self._uow_factory() as uow:
            await build_offer_service(uow)._require_chat_context(
                current_user=current_user, offer_id=offer_id, require_send=True,
            )

    async def authorized_recipients(self, *, offer_id: int, user_ids: set[str]) -> set[str]:
        """A room subscription does not survive revocation of business access."""
        allowed: set[str] = set()
        iam = IamClient()
        for user_id in user_ids:
            try:
                async with self._uow_factory() as uow:
                    current_user = await self._load_current_identity(uow=uow, iam=iam, user_id=user_id)
                    await build_offer_service(uow).get_chat_state(current_user=current_user, offer_id=offer_id)
                    allowed.add(user_id)
            except (Forbidden, NotFound, Unauthorized):
                continue
            except AuthenticationUnavailable:
                # A transient IAM failure must not expose data or turn a stored
                # message into an HTTP failure that encourages duplicate sends.
                logging.getLogger(__name__).warning("Chat recipient authorization temporarily unavailable")
        return allowed

    async def upload_message_file(
        self,
        *,
        current_user: CurrentUser,
        offer_id: int,
        upload: PreparedUpload,
    ) -> dict:
        file_service: FileService | None = None
        try:
            async with self._uow_factory() as uow:
                file_service = FileService(uow.files)
                service = build_offer_service(uow, file_service=file_service)
                uploaded = await service.create_message_upload(
                    current_user=current_user,
                    offer_id=offer_id,
                    upload=upload,
                )
        except Exception:
            if file_service is not None:
                await file_service.cleanup_tracked_objects()
            raise

        upload_token = await create_chat_upload_token(
            file_id=uploaded.file_id,
            offer_id=offer_id,
            user_id=current_user.user_id,
        )
        return {
            "offer_id": offer_id,
            "file_id": uploaded.file_id,
            "name": uploaded.name,
            "path": uploaded.path,
            "upload_token": upload_token,
            "download_url": f"/api/v1/files/{uploaded.file_id}/download",
        }

    async def create_message(
        self,
        *,
        current_user: CurrentUser,
        offer_id: int,
        text: str,
        file_refs: Sequence[dict] | None = None,
    ) -> tuple[OfferMessageMutationResult, dict]:
        existing_file_refs = await self._validate_uploaded_files(
            current_user=current_user,
            offer_id=offer_id,
            file_refs=file_refs or [],
        )

        file_service: FileService | None = None
        try:
            async with self._uow_factory() as uow:
                file_service = FileService(uow.files)
                service = build_offer_service(uow, file_service=file_service)
                result = await service.create_message(
                    current_user=current_user,
                    offer_id=offer_id,
                    text=text,
                    existing_file_refs=existing_file_refs,
                )
                message_payload = await self._build_message_payload(
                    uow=uow,
                    offer_id=result.offer_id,
                    message_id=result.message_id,
                )
        except Exception:
            if file_service is not None:
                await file_service.cleanup_tracked_objects()
            raise

        return result, message_payload

    async def mark_read(
        self,
        *,
        current_user: CurrentUser,
        offer_id: int,
        message_ids: list[int] | None = None,
        up_to_message_id: int | None = None,
    ) -> OfferMessageAckResult:
        async with self._uow_factory() as uow:
            service = build_offer_service(uow)
            return await service.mark_messages_read(
                current_user=current_user,
                offer_id=offer_id,
                message_ids=message_ids,
                up_to_message_id=up_to_message_id,
            )

    async def sync_chat(
        self,
        *,
        current_user: CurrentUser,
        offer_id: int,
        last_known_message_id: int | None,
    ) -> ChatSyncSnapshot:
        async with self._uow_factory() as uow:
            service = build_offer_service(uow)
            chat_state = await service.get_chat_state(current_user=current_user, offer_id=offer_id)

        return ChatSyncSnapshot(
            chat_id=offer_id,
            last_message_id=chat_state.last_message_id,
            last_read_message_id=chat_state.last_read_message_id,
            last_read_at=chat_state.last_read_at,
            is_muted=chat_state.is_muted,
            is_archived=chat_state.is_archived,
            resync_required=chat_state.last_message_id != last_known_message_id,
        )

    async def load_message_payload(self, *, offer_id: int, message_id: int) -> dict:
        async with self._uow_factory() as uow:
            return await self._build_message_payload(uow=uow, offer_id=offer_id, message_id=message_id)

    async def mark_delivered_for_online_user(
        self,
        *,
        offer_id: int,
        user_id: str,
        message_ids: list[int] | None = None,
        up_to_message_id: int | None = None,
    ) -> OfferMessageAckResult:
        async with self._uow_factory() as uow:
            assert uow.chats is not None
            participant = await uow.chats.get_active_participant(chat_id=offer_id, user_id=user_id)
            if participant is None:
                return OfferMessageAckResult(offer_id=offer_id, chat_id=offer_id, updated_message_ids=[])

            assert uow.messages is not None
            updated_message_ids = await uow.messages.mark_delivered(
                chat_id=offer_id,
                recipient_user_id=user_id,
                message_ids=message_ids,
                up_to_message_id=up_to_message_id,
            )
            return OfferMessageAckResult(
                offer_id=offer_id,
                chat_id=offer_id,
                updated_message_ids=updated_message_ids,
            )

    async def _validate_uploaded_files(
        self,
        *,
        current_user: CurrentUser,
        offer_id: int,
        file_refs: Sequence[dict],
    ) -> list[ExistingAttachmentFileInput]:
        validated_refs: list[ExistingAttachmentFileInput] = []
        for file_ref in file_refs:
            token = str(file_ref.get("upload_token") or "").strip()
            file_id = int(file_ref.get("file_id") or 0)
            if file_id <= 0 or not token:
                raise Unauthorized("Invalid token payload")

            claims = await decode_chat_upload_token(token)
            if claims.offer_id != offer_id or claims.file_id != file_id:
                raise Unauthorized("Invalid token payload")
            if claims.user_id != current_user.user_id:
                raise Forbidden("Insufficient permissions to send chat message")

            async with self._uow_factory() as uow:
                assert uow.files is not None
                db_file = await uow.files.get_by_id(file_id)
                if db_file is None:
                    raise NotFound("File not found")

            validated_refs.append(ExistingAttachmentFileInput(file_id=file_id))
        return validated_refs

    async def _build_message_payload(self, *, uow: UnitOfWork, offer_id: int, message_id: int) -> dict:
        assert uow.messages is not None
        assert uow.profiles is not None

        message = await uow.messages.get_by_id(message_id=message_id)
        if message is None:
            raise NotFound("Message not found")

        attachments = []
        for _, db_file in await uow.messages.list_files_by_message_ids(message_ids=[message_id]):
            attachments.append(
                {
                    "id": db_file.id,
                    "path": db_file.path,
                    "name": db_file.name,
                    "download_url": f"/api/v1/files/{db_file.id}/download",
                }
            )

        profile = await uow.profiles.get_by_id(message.id_user)
        return {
            "chat_id": offer_id,
            "message": {
                "id": message.id,
                "offer_id": offer_id,
                "user_id": message.id_user,
                "user_full_name": profile.full_name if profile else None,
                "text": message.text,
                "type": message.type,
                "status": "send",
                "created_at": message.created_at.isoformat(),
                "updated_at": message.updated_at.isoformat(),
                "read_by": [],
                "attachments": attachments,
            },
        }
