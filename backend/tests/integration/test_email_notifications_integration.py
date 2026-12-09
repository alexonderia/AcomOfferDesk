from __future__ import annotations

from datetime import datetime, timedelta, timezone
from types import SimpleNamespace
import pytest

from app.core.config import settings
from app.domain.exceptions import Conflict, Forbidden
from app.domain.request_email import RequestEmailOptions, RequestEmailOverride
from app.domain.permissions import PermissionCodes, get_role_permissions_map
from app.repositories.profiles import ActiveContractorEmailRecipient
from app.services.files import PreparedUpload
from app.services.requests import RequestService
from app.services.request_specification import RequestSpecificationService
from app.services.send_request_notification_email import EmailPreviewAttachment, SendRequestNotificationEmailUseCase
from app.services import send_request_notification_email as send_request_notification_email_module
from app.services.email_delivery_events import BATCH_OPERATION_KIND_REQUEST_ADDITIONAL


def _future_dt() -> datetime:
    return datetime.now(timezone.utc).replace(microsecond=0) + timedelta(days=10)


class _FakeRequestRepoForCreate:
    def __init__(self) -> None:
        self._next_request_id = 1
        self.created_requests: list[SimpleNamespace] = []
        self.attached: list[tuple[int, int]] = []
        self.hidden: list[tuple[int, list[str]]] = []

    async def create(self, *, request_id=None, id_user, deadline_at, description, initial_amount, id_plan):
        row = SimpleNamespace(
            id=request_id if request_id is not None else self._next_request_id,
            id_user=id_user,
            deadline_at=deadline_at,
            description=description,
            initial_amount=initial_amount,
            id_plan=id_plan,
            status="open",
        )
        self.created_requests.append(row)
        if request_id is None:
            self._next_request_id += 1
        return row

    async def exists_by_id(self, *, request_id: str) -> bool:
        return any(item.id == request_id for item in self.created_requests)

    async def attach_file(self, *, request_id: str, file_id: int) -> None:
        self.attached.append((request_id, file_id))

    async def hide_from_contractors(self, *, request_id: str, contractor_user_ids: list[str]) -> None:
        self.hidden.append((request_id, contractor_user_ids))

    async def get_economy_plan_owner_user_id(self, *, plan_id: int):
        _ = plan_id
        return "plan-owner"

    async def get_by_id(self, *, request_id: str):
        for item in self.created_requests:
            if item.id == request_id:
                return item
        return None

    async def list_active_visible_contractor_user_ids(
        self,
        *,
        request_id: str,
        contractor_role_id: int,
    ) -> list[str]:
        _ = (request_id, contractor_role_id)
        return []


class _FakeFilesRepo:
    async def get_normative_file_row(self, *, normative_id):
        return SimpleNamespace(id=normative_id, file_id=1, status="actual", unit_id=1)

    async def get_normative_file_status(self, *, normative_id: int):
        _ = normative_id
        return "actual"

    async def get_normative_file(self, *, normative_id: int):
        _ = normative_id
        return SimpleNamespace(id_storage_object=501, original_name="partner-card.pdf")

    async def create(self, *, storage_object_id: int, original_name: str):
        _ = (storage_object_id, original_name)
        return SimpleNamespace(id=900)


class _FakeUsersRepo:
    async def get_by_id(self, user_id: str):
        return SimpleNamespace(id=user_id, id_role=settings.contractor_role_id)

    async def list_active_user_parent_pairs(self):
        return []

    async def list_active_units(self):
        return [
            (1, None),
        ]

    async def list_active_unit_memberships(self):
        return [
            ("user-1", 1),
            ("owner-33", 1),
            ("owner-44", 1),
            ("owner-45", 1),
            ("owner-50", 1),
            ("contractor-1", 1),
            ("contractor-2", 1),
            ("contractor-3", 1),
            ("vendor_login", 1),
        ]


class _FakeOffersRepo:
    async def get_by_id(self, *, offer_id: int):
        _ = offer_id
        return None


class _FakeUserStatusPeriodsRepo:
    async def get_active_for_user(self, *, user_id: str):
        _ = user_id
        return None


class _FakeFileServiceForCreate:
    async def prepare_bytes(self, *, original_name: str, content_bytes: bytes, mime_type: str):
        return SimpleNamespace(
            original_name=original_name,
            content_bytes=content_bytes,
            mime_type=mime_type,
        )

    async def create_request_file(self, *, request_id: str, upload):
        _ = (request_id, upload)
        return SimpleNamespace(id=901)

    async def cleanup_tracked_objects(self):
        return None


class _FakeEmailNotificationService:
    def __init__(self) -> None:
        self.calls: list[dict] = []

    async def notify_new_request(self, *, request_id: str, additional_emails: list[str] | None, hidden_contractor_ids: list[str] | None, email_options=None):
        self.calls.append(
            {
                "request_id": request_id,
                "additional_emails": additional_emails,
                "hidden_contractor_ids": hidden_contractor_ids,
            }
        )

    async def notify_request_to_additional_emails(
        self,
        *,
        request_id: str,
        additional_emails: list[str],
        initiator_user_id: str | None = None,
        email_options=None,
    ) -> None:
        self.calls.append(
            {
                "request_id": request_id,
                "additional_emails": additional_emails,
                "initiator_user_id": initiator_user_id,
            }
        )


class _TypeErrorEmailNotificationService:
    async def notify_request_to_additional_emails(
        self,
        *,
        request_id: str,
        additional_emails: list[str],
        initiator_user_id: str | None = None,
        email_options=None,
    ) -> None:
        _ = (request_id, additional_emails, initiator_user_id)
        raise TypeError("transport bug")


class _FakeRequestRepoForSendUseCase:
    def __init__(self, *, request_row: SimpleNamespace, files: list[SimpleNamespace] | None = None) -> None:
        self._request_row = request_row
        self._files = files or []

    async def get_by_id(self, *, request_id: str):
        return self._request_row if self._request_row.id == request_id else None

    async def list_files_by_request_id(self, *, request_id: str):
        _ = request_id
        return self._files


class _FakeProfileRepoForSendUseCase:
    def __init__(
        self,
        recipients: list[ActiveContractorEmailRecipient],
        *,
        economist_email_to_user_id: dict[str, str] | None = None,
    ) -> None:
        self._recipients = recipients
        self._economist_email_to_user_id = economist_email_to_user_id or {}

    async def list_active_contractor_email_recipients(self, *, contractor_role_id: int):
        _ = contractor_role_id
        return self._recipients

    async def find_contractor_user_id_by_notification_email(
        self,
        *,
        email: str,
        contractor_role_id: int,
    ) -> str | None:
        _ = contractor_role_id
        return self._economist_email_to_user_id.get(email.strip().lower())


class _FakeFileServiceForSendUseCase:
    def __init__(self, payload_by_file_name: dict[str, bytes] | None = None) -> None:
        self._payload_by_file_name = payload_by_file_name or {}

    async def read_bytes(self, *, db_file):
        return self._payload_by_file_name.get(db_file.name, b"")


class _FakeOutboxEmailService:
    def __init__(self) -> None:
        self.outbox: list[dict] = []

    async def send_email(self, **kwargs) -> None:
        self.outbox.append(kwargs)


class _FakeUsersRepoForSendUseCase(_FakeUsersRepo):
    pass


@pytest.mark.asyncio
async def test_create_request_triggers_email_notification_event(make_current_user, monkeypatch):
    monkeypatch.setattr(RequestSpecificationService, "verify", lambda self, **kwargs: SimpleNamespace(public_source_indices=(), extraction_indices=()))
    requests_repo = _FakeRequestRepoForCreate()
    email_notifications = _FakeEmailNotificationService()
    service = RequestService(
        requests=requests_repo,
        files=_FakeFilesRepo(),
        users=_FakeUsersRepo(),
        offers=_FakeOffersRepo(),
        user_status_periods=_FakeUserStatusPeriodsRepo(),
        email_notifications=email_notifications,
        file_service=_FakeFileServiceForCreate(),
    )
    user = make_current_user(
        role_id=settings.lead_economist_role_id,
        permissions=set(get_role_permissions_map()[settings.lead_economist_role_id]),
    )

    request_id, _ = await service.create_request(
        current_user=user,
        deadline_at=_future_dt().replace(tzinfo=None),
        description="Новая заявка",
        initial_amount=0,
        id_plan=None,
        normative_file_id=1,
        files=[
            PreparedUpload(
                original_name="spec.pdf",
                content_bytes=b"file-bytes",
                mime_type="application/pdf",
                content_sha256="sha-1",
            )
        ],
        additional_emails=[" INVITE@example.com ", "invite@example.com", ""],
        hidden_contractor_ids=None,
    )

    assert request_id == 1
    assert email_notifications.calls == [
        {
            "request_id": 1,
            "additional_emails": ["invite@example.com"],
            "hidden_contractor_ids": [],
        }
    ]


@pytest.mark.asyncio
async def test_create_request_rejects_missing_initial_amount(make_current_user):
    service = RequestService(
        requests=_FakeRequestRepoForCreate(),
        files=_FakeFilesRepo(),
        users=_FakeUsersRepo(),
        offers=_FakeOffersRepo(),
        user_status_periods=_FakeUserStatusPeriodsRepo(),
        file_service=_FakeFileServiceForCreate(),
    )
    user = make_current_user(
        role_id=settings.lead_economist_role_id,
        permissions=set(get_role_permissions_map()[settings.lead_economist_role_id]),
    )

    with pytest.raises(Conflict, match="Укажите начальную сумму заявки"):
        await service.create_request(
            current_user=user,
            deadline_at=_future_dt().replace(tzinfo=None),
            description="Новая заявка",
            initial_amount=None,
            id_plan=None,
            normative_file_id=1,
            files=[],
        )


@pytest.mark.asyncio
async def test_manual_request_email_notification_rejects_invalid_email(make_current_user):
    request_row = SimpleNamespace(id=10, id_user="owner-10", status="open")
    requests_repo = _FakeRequestRepoForCreate()
    requests_repo.created_requests.append(request_row)
    service = RequestService(
        requests=requests_repo,
        files=_FakeFilesRepo(),
        users=_FakeUsersRepo(),
        offers=_FakeOffersRepo(),
        user_status_periods=_FakeUserStatusPeriodsRepo(),
        email_notifications=_FakeEmailNotificationService(),
    )
    user = make_current_user(
        user_id="owner-10",
        role_id=settings.economist_role_id,
        permissions={
            PermissionCodes.REQUESTS_EMAIL_NOTIFICATIONS_SEND,
            PermissionCodes.REQUESTS_UPDATE,
        },
    )

    with pytest.raises(Conflict, match="Invalid additional email"):
        await service.send_request_email_notification(
            current_user=user,
            request_id=10,
            additional_emails=["not-an-email"],
        )


@pytest.mark.asyncio
async def test_manual_request_email_notification_does_not_swallow_internal_type_error(make_current_user):
    request_row = SimpleNamespace(id=10, id_user="owner-10", status="open")
    requests_repo = _FakeRequestRepoForCreate()
    requests_repo.created_requests.append(request_row)
    service = RequestService(
        requests=requests_repo,
        files=_FakeFilesRepo(),
        users=_FakeUsersRepo(),
        offers=_FakeOffersRepo(),
        user_status_periods=_FakeUserStatusPeriodsRepo(),
        email_notifications=_TypeErrorEmailNotificationService(),
    )
    user = make_current_user(
        user_id="owner-10",
        role_id=settings.economist_role_id,
        permissions={
            PermissionCodes.REQUESTS_EMAIL_NOTIFICATIONS_SEND,
            PermissionCodes.REQUESTS_UPDATE,
        },
    )

    with pytest.raises(TypeError, match="transport bug"):
        await service.send_request_email_notification(
            current_user=user,
            request_id=10,
            additional_emails=["user@example.com"],
        )


@pytest.mark.asyncio
async def test_send_use_case_generates_informational_emails_for_all_recipients(monkeypatch):
    monkeypatch.setattr(settings, "reply_email_token_secret", "reply-secret")
    monkeypatch.setattr(settings, "reply_email_ttl_seconds", 1800)
    monkeypatch.setattr(settings, "public_backend_base_url", None)
    monkeypatch.setattr(settings, "web_base_url", None)

    request_row = SimpleNamespace(
        id=33,
        id_user="owner-33",
        description="Поставка металла",
        deadline_at=_future_dt().replace(tzinfo=None),
    )
    use_case = SendRequestNotificationEmailUseCase(
        request_repository=_FakeRequestRepoForSendUseCase(request_row=request_row),
        profile_repository=_FakeProfileRepoForSendUseCase(
            recipients=[
                ActiveContractorEmailRecipient(
                    user_id="contractor-1",
                    email="contractor@example.com",
                    tg_id=123,
                )
            ]
        ),
        users=_FakeUsersRepoForSendUseCase(),
        email_service=_FakeOutboxEmailService(),
    )

    await use_case.execute(
        request_id=33,
        contractor_role_id=settings.contractor_role_id,
        initiator_user_id="economist-1",
        additional_emails=[
            "CONTRACTOR@example.com",
            "invite@example.com",
            " invite@example.com ",
        ],
        hidden_contractor_ids=[],
        include_verified_contractors=True,
    )

    outbox = use_case._email_service.outbox
    assert sorted(item["to_email"] for item in outbox) == [
        "contractor@example.com",
        "invite@example.com",
    ]

    verified_item = next(item for item in outbox if item["to_email"] == "contractor@example.com")
    invite_item = next(item for item in outbox if item["to_email"] == "invite@example.com")

    assert verified_item["reply_token"]
    assert "Нажмите «Ответить»" in verified_item["text_content"]
    assert "/login" not in verified_item["text_content"]
    assert verified_item["operation_kind"] == BATCH_OPERATION_KIND_REQUEST_ADDITIONAL
    assert verified_item["operation_expected_total"] == 2
    assert invite_item["reply_token"] is None
    assert "/register?token=" not in invite_item["text_content"]
    assert "Нажмите «Ответить»" in invite_item["text_content"]
    assert "приглашены" not in invite_item["text_content"]
    assert "/login" not in invite_item["text_content"]
    assert "презентаци" not in invite_item["text_content"]
    assert invite_item["operation_kind"] == BATCH_OPERATION_KIND_REQUEST_ADDITIONAL
    assert invite_item["operation_expected_total"] == 2
    assert verified_item["operation_id"] == invite_item["operation_id"]


@pytest.mark.asyncio
async def test_send_use_case_skips_when_no_safe_recipients(monkeypatch):
    monkeypatch.setattr(settings, "reply_email_token_secret", "reply-secret")
    request_row = SimpleNamespace(
        id=44,
        id_user="owner-44",
        description="Тест",
        deadline_at=_future_dt().replace(tzinfo=None),
    )
    outbox = _FakeOutboxEmailService()
    use_case = SendRequestNotificationEmailUseCase(
        request_repository=_FakeRequestRepoForSendUseCase(request_row=request_row),
        profile_repository=_FakeProfileRepoForSendUseCase(
            recipients=[
                ActiveContractorEmailRecipient(
                    user_id="contractor-2",
                    email="contractor2@example.com",
                    tg_id=555,
                )
            ]
        ),
        users=_FakeUsersRepoForSendUseCase(),
        email_service=outbox,
    )

    await use_case.execute(
        request_id=44,
        contractor_role_id=settings.contractor_role_id,
        additional_emails=["   "],
        hidden_contractor_ids=["contractor-2"],
        include_verified_contractors=True,
    )

    assert outbox.outbox == []


@pytest.mark.asyncio
async def test_send_use_case_adds_attachment_warning_when_total_size_exceeds_limit(monkeypatch):
    monkeypatch.setattr(send_request_notification_email_module, "MAX_EMAIL_ATTACHMENT_SIZE_MB", 1)
    monkeypatch.setattr(settings, "reply_email_token_secret", "reply-secret")
    request_row = SimpleNamespace(
        id=45,
        id_user="owner-45",
        description="Тест",
        deadline_at=_future_dt().replace(tzinfo=None),
    )
    request_file = SimpleNamespace(name="oversized.pdf", mime_type="application/pdf")
    outbox = _FakeOutboxEmailService()
    use_case = SendRequestNotificationEmailUseCase(
        request_repository=_FakeRequestRepoForSendUseCase(request_row=request_row, files=[request_file]),
        profile_repository=_FakeProfileRepoForSendUseCase(
            recipients=[
                ActiveContractorEmailRecipient(
                    user_id="contractor-3",
                    email="contractor3@example.com",
                    tg_id=777,
                )
            ]
        ),
        users=_FakeUsersRepoForSendUseCase(),
        email_service=outbox,
        file_service=_FakeFileServiceForSendUseCase(payload_by_file_name={"oversized.pdf": b"x" * (2 * 1024 * 1024)}),
    )

    await use_case.execute(
        request_id=45,
        contractor_role_id=settings.contractor_role_id,
        additional_emails=[],
        hidden_contractor_ids=[],
    )

    assert len(outbox.outbox) == 1
    event = outbox.outbox[0]
    assert event["attachments"] == []
    assert "Вложения не добавлены" in event["text_content"]
    assert "Вложения не добавлены" in (event["html_content"] or "")


@pytest.mark.asyncio
@pytest.mark.parametrize("include_verified", [True, False])
@pytest.mark.parametrize("customized", [True, False])
async def test_preview_matches_dispatch_without_sending_or_creating_reply_tokens(monkeypatch, include_verified, customized):
    monkeypatch.setattr(settings, "email_enabled", True)
    monkeypatch.setattr(settings, "reply_email_token_secret", "test-only-secret")
    row = SimpleNamespace(id="33", id_user="owner-33", description="Поставка <оборудования>", deadline_at=_future_dt())
    files = [SimpleNamespace(id=7, name="spec.pdf", mime_type="application/pdf")]
    profiles = _FakeProfileRepoForSendUseCase([
        ActiveContractorEmailRecipient(user_id="contractor-1", email="registered@example.com", tg_id=None),
        ActiveContractorEmailRecipient(user_id="contractor-2", email="hidden@example.com", tg_id=None),
        ActiveContractorEmailRecipient(user_id="contractor-3", email="disabled@example.com", tg_id=None),
    ])

    class Preferences:
        async def is_channel_enabled(self, *, user_id, **kwargs):
            return user_id != "contractor-3"

    outbox = _FakeOutboxEmailService()
    use_case = SendRequestNotificationEmailUseCase(
        request_repository=_FakeRequestRepoForSendUseCase(request_row=row, files=files),
        profile_repository=profiles, users=_FakeUsersRepoForSendUseCase(), email_service=outbox,
        file_service=_FakeFileServiceForSendUseCase({"spec.pdf": b"spec"}),
        notification_preferences=Preferences(),
    )
    kwargs = dict(additional_emails=["REGISTERED@example.com", "invite@example.com", "invite@example.com", "hidden@example.com", "disabled@example.com"],
                  hidden_contractor_ids=["contractor-2"], include_verified_contractors=include_verified)
    if customized:
        kwargs['email_options'] = RequestEmailOptions(
            excluded_emails=['invite@example.com'], overrides=[
                RequestEmailOverride('registered@example.com', 'Custom subject', 'Custom <script> & text\n\n---\nKeep this paragraph'),
                RequestEmailOverride('hidden@example.com', 'Hidden', 'Must not bypass hidden scope'),
                RequestEmailOverride('disabled@example.com', 'Disabled', 'Must not bypass preferences'),
                RequestEmailOverride('other@example.com', 'Extra', 'Must not add a recipient'),
            ])
    # A preview must not mint a usable response token or touch the outbound adapter.
    from app.infrastructure.email.reply_token_codec import ReplyTokenCodec
    original_create_token = ReplyTokenCodec.create_token

    async def forbidden_token(*args, **kwargs):
        raise AssertionError("Preview issued a token")

    monkeypatch.setattr(ReplyTokenCodec, "create_token", forbidden_token)
    preview = await use_case.preview(
        request_id=row.id, request_owner_user_id=row.id_user, description=row.description, deadline_at=row.deadline_at,
        attachments=[EmailPreviewAttachment("spec.pdf", 4, "/api/v1/files/7/download")], **kwargs,
    )
    assert outbox.outbox == []
    assert [item.to_email for item in preview.messages] == (['registered@example.com'] if customized else ['registered@example.com', 'invite@example.com'])
    assert preview.messages[0].recipient_user_id == 'contractor-1'
    assert preview.messages[0].recipient_kind == 'contractor'
    if not customized:
        assert preview.messages[1].recipient_user_id is None
        assert preview.messages[1].recipient_kind == 'additional'
    if customized:
        reviewed, = preview.messages
        assert reviewed.subject == 'Custom subject'
        assert reviewed.body_text == kwargs['email_options'].overrides[0].body_text
        assert '<script>' not in reviewed.html_content
        assert '&lt;script&gt; &amp; text' in reviewed.html_content
        assert '[Персональный код' not in reviewed.body_text
    monkeypatch.setattr(ReplyTokenCodec, "create_token", original_create_token)
    await use_case.execute(request_id=row.id, contractor_role_id=settings.contractor_role_id, **kwargs)
    assert len(outbox.outbox) == len(preview.messages)
    for reviewed, sent in zip(preview.messages, outbox.outbox):
        assert reviewed.to_email == sent["to_email"]
        assert reviewed.subject == sent["subject"]
        assert [item.name for item in reviewed.attachments] == [item.filename for item in sent["attachments"]]
        if sent["reply_token"]:
            assert reviewed.html_content == sent["html_content"].replace(sent["reply_token"], "[Персональный код ответа будет добавлен при отправке]")
        else:
            assert reviewed.html_content == sent["html_content"]


@pytest.mark.asyncio
async def test_preview_honors_no_mail_without_loading_recipients(monkeypatch):
    monkeypatch.setattr(settings, "email_enabled", False)
    use_case = SendRequestNotificationEmailUseCase(
        request_repository=None, profile_repository=None, users=None, email_service=None)
    preview = await use_case.preview(
        request_id="draft", request_owner_user_id="owner", description=None, deadline_at=_future_dt(),
        attachments=[], additional_emails=[], hidden_contractor_ids=[], include_verified_contractors=True)
    assert preview.messages == []
    assert "отключён" in preview.warnings[0]


@pytest.mark.asyncio
@pytest.mark.parametrize("size", [100, 1024 * 1024, 2 * 1024 * 1024])
async def test_preview_attachment_limits_match_sent_information_email(monkeypatch, size):
    monkeypatch.setattr(settings, "email_enabled", True)
    monkeypatch.setattr(send_request_notification_email_module, "MAX_EMAIL_ATTACHMENT_SIZE_MB", 1)
    row = SimpleNamespace(id="33", id_user="owner-33", description="Заявка", deadline_at=_future_dt())
    outbox = _FakeOutboxEmailService()
    use_case = SendRequestNotificationEmailUseCase(
        request_repository=_FakeRequestRepoForSendUseCase(request_row=row, files=[SimpleNamespace(name="spec.pdf", mime_type="application/pdf")]),
        profile_repository=_FakeProfileRepoForSendUseCase([]), users=_FakeUsersRepoForSendUseCase(), email_service=outbox,
        file_service=_FakeFileServiceForSendUseCase({"spec.pdf": b"x" * size}),
    )
    kwargs = dict(additional_emails=["invite@example.com"], hidden_contractor_ids=[], include_verified_contractors=False)
    preview = await use_case.preview(
        request_id=row.id, request_owner_user_id=row.id_user, description=row.description, deadline_at=row.deadline_at,
        attachments=[EmailPreviewAttachment("spec.pdf", size, upload_index=0)], **kwargs)
    await use_case.execute(request_id=row.id, contractor_role_id=settings.contractor_role_id, **kwargs)
    assert [item.name for item in preview.messages[0].attachments] == [item.filename for item in outbox.outbox[0]["attachments"]]
    assert preview.messages[0].html_content == outbox.outbox[0]["html_content"]
    assert any("Вложения не добавлены" in warning for warning in preview.warnings) == (size > 1024 * 1024)
    assert any("Автоматическая привязка" in warning for warning in preview.warnings)
    assert all(item.name != "onboarding.pptx" for item in preview.messages[0].attachments)


@pytest.mark.asyncio
@pytest.mark.parametrize("draft", [True, False])
async def test_preview_requires_the_same_permission_as_its_mutation(make_current_user, draft):
    service = RequestService(
        requests=None, files=None, users=None, offers=None, user_status_periods=None,
        email_notifications=_FakeEmailNotificationService(),
    )
    user = make_current_user(permissions=set())
    with pytest.raises(Forbidden):
        await service.preview_request_email(
            current_user=user, request_id="33", additional_emails=["invite@example.com"],
            uploads=[("file.pdf", 1)] if draft else None, deadline_at=_future_dt(), normative_file_id=1)


@pytest.mark.asyncio
@pytest.mark.parametrize("owner,status,error", [("foreign-owner", "open", Forbidden), ("owner-33", "closed", Conflict)])
async def test_saved_request_preview_rejects_foreign_scope_and_closed_request(make_current_user, owner, status, error):
    row = SimpleNamespace(id="33", id_user=owner, status=status)
    service = RequestService(
        requests=_FakeRequestRepoForSendUseCase(request_row=row), files=None,
        users=_FakeUsersRepoForSendUseCase(), offers=None, user_status_periods=_FakeUserStatusPeriodsRepo(),
        email_notifications=_FakeEmailNotificationService(),
    )
    user = make_current_user(user_id="owner-33", role_id=settings.economist_role_id,
                             permissions={PermissionCodes.REQUESTS_UPDATE, PermissionCodes.REQUESTS_EMAIL_NOTIFICATIONS_SEND})
    with pytest.raises(error):
        await service.preview_request_email(current_user=user, request_id="33", additional_emails=["invite@example.com"])


@pytest.mark.parametrize("draft", [True, False])
@pytest.mark.parametrize("allowed", [True, False])
def test_preview_http_contract_checks_access_and_has_no_delivery_side_effects(
    test_client, set_current_user, set_uow, make_current_user, monkeypatch, draft, allowed,
):
    from app.services.files import FileService
    from app.infrastructure.email.queued_email_sender import QueuedEmailSender

    monkeypatch.setattr(settings, "email_enabled", True)
    monkeypatch.setattr(settings, "web_base_url", "https://portal.example")
    monkeypatch.setattr(settings, "reply_email_token_secret", "test-only-secret")
    permissions = {PermissionCodes.REQUESTS_CREATE, PermissionCodes.NORMATIVE_FILES_READ,
                   PermissionCodes.REQUESTS_UPDATE, PermissionCodes.REQUESTS_EMAIL_NOTIFICATIONS_SEND}
    set_current_user(make_current_user(user_id="owner-33", permissions=permissions if allowed else set()))

    class Files(_FakeFilesRepo):
        async def get_normative_file_row(self, *, normative_id):
            return SimpleNamespace(id=1, file_id=8, original_name="normative.pdf", status="actual", unit_id=1)

        async def get_normative_file(self, *, normative_id):
            return SimpleNamespace(id=8, name="normative.pdf", mime_type="application/pdf")

        async def list_normative_files(self, *, status):
            return []

    class Uow:
        requests = _FakeRequestRepoForSendUseCase(
            request_row=SimpleNamespace(id="33", id_user="owner-33", status="open", description="Сохранённая заявка", deadline_at=_future_dt()),
            files=[SimpleNamespace(id=7, name="spec.pdf", mime_type="application/pdf")])
        files = Files()
        users = _FakeUsersRepoForSendUseCase()
        profiles = _FakeProfileRepoForSendUseCase([])
        offers = _FakeOffersRepo()
        user_status_periods = _FakeUserStatusPeriodsRepo()
        economy_plans = None

        async def __aenter__(self):
            return self

        async def __aexit__(self, *args):
            pass

    async def read_bytes(*args, **kwargs):
        return b"pdf"

    async def no_delivery(*args, **kwargs):
        raise AssertionError("Preview must not send mail")

    monkeypatch.setattr(FileService, "read_bytes", read_bytes)
    monkeypatch.setattr(QueuedEmailSender, "send_email", no_delivery)
    set_uow(Uow())
    payload = {"additional_emails": [" INVITE@example.com ", "invite@example.com"]}
    if draft:
        payload.update(request_id="33", description="Новая заявка", deadline_at=_future_dt().isoformat(),
                       normative_file_id=1, files=[{"name": "upload.pdf", "size_bytes": 5}])
    response = test_client.post("/api/v1/requests/email-preview" if draft else "/api/v1/requests/33/email-notifications/preview", json=payload)
    assert response.status_code == (200 if allowed else 403)
    if allowed:
        message, = response.json()["data"]["messages"]
        assert message["to_email"] == "invite@example.com"
        assert message["kind"] == "request"
        assert "Нажмите «Ответить»" in message["body_text"]
        assert "приглашены" not in message["html_content"]
        assert "/login" not in message["body_text"]
        assert [item["name"] for item in message["attachments"]] == (["normative.pdf", "upload.pdf"] if draft else ["spec.pdf"])
        assert ("Новая заявка" if draft else "Сохранённая заявка") in message["html_content"]


def test_create_request_parses_email_options_from_multipart(test_client, set_current_user, set_uow, make_current_user, monkeypatch):
    import json
    from app.api.v1 import requests as routes

    set_current_user(make_current_user(permissions={PermissionCodes.REQUESTS_CREATE}))
    received = []

    class Uow:
        files = profiles = requests = users = None

        async def __aenter__(self):
            return self

        async def __aexit__(self, *args):
            pass

    class Service:
        async def create_request(self, **kwargs):
            received.append(kwargs)
            return "33", [1]

    async def prepare(self, upload):
        return SimpleNamespace(original_name=upload.filename)

    set_uow(Uow())
    monkeypatch.setattr(routes, "_build_request_service", lambda *args, **kwargs: Service())
    monkeypatch.setattr(routes.FileService, "prepare_upload", prepare)
    options = dict(excluded_emails=[" HIDDEN@example.com "], overrides=[
        dict(to_email=" USER@example.com ", subject="Тема", body_text="Изменённый текст")])
    response = test_client.post("/api/v1/requests", data={
        "id": "33", "deadline_at": _future_dt().isoformat(), "normative_file_id": "1", "initial_amount": "100",
        "specification_confirmation": "test", "email_options": json.dumps(options),
    }, files=[("files", ("spec.docx", b"spec")), ("source_files", ("source.docx", b"source"))])
    assert response.status_code == 200, response.text
    assert received[0]["email_options"].excluded_emails == ["hidden@example.com"]
    assert received[0]["email_options"].overrides == [RequestEmailOverride("user@example.com", "Тема", "Изменённый текст")]


@pytest.mark.asyncio
async def test_send_use_case_additional_email_without_active_profile_gets_information_only(monkeypatch):
    monkeypatch.setattr(settings, "reply_email_token_secret", "reply-secret")
    monkeypatch.setattr(settings, "email_verification_secret", "verify-secret")
    request_row = SimpleNamespace(
        id=50,
        id_user="owner-50",
        description="Поставка",
        deadline_at=_future_dt().replace(tzinfo=None),
    )
    outbox = _FakeOutboxEmailService()
    use_case = SendRequestNotificationEmailUseCase(
        request_repository=_FakeRequestRepoForSendUseCase(request_row=request_row),
        profile_repository=_FakeProfileRepoForSendUseCase(
            recipients=[],
            economist_email_to_user_id={"vendor@example.com": "vendor_login"},
        ),
        users=_FakeUsersRepoForSendUseCase(),
        email_service=outbox,
    )

    await use_case.execute(
        request_id=50,
        contractor_role_id=settings.contractor_role_id,
        additional_emails=["vendor@example.com"],
        hidden_contractor_ids=[],
        include_verified_contractors=False,
    )

    assert len(outbox.outbox) == 1
    event = outbox.outbox[0]
    assert event["to_email"] == "vendor@example.com"
    assert "Вы приглашены" not in event["text_content"]
    assert "презентаци" not in event["text_content"]
    assert "Поступила новая заявка №50." in event["text_content"]
    assert "Нажмите «Ответить»" in event["text_content"]
    assert "Перейти в систему:" not in event["text_content"]
    assert "invite_token=" not in event["text_content"]
    assert "/register?token=" not in event["text_content"]
    assert event["reply_token"] is None
    assert event["attachments"] == []


