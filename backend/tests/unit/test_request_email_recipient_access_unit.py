from types import SimpleNamespace
from unittest.mock import AsyncMock

import pytest

from app.domain.permissions import PermissionCodes
from app.services.contractor_units import ContractorUnitService
from app.services.requests import RequestService
from app.services.send_request_notification_email import RequestEmailPreview, RequestEmailPreviewMessage


@pytest.mark.asyncio
@pytest.mark.parametrize("has_permission", [True, False])
@pytest.mark.parametrize("in_scope", [True, False])
async def test_preview_recipient_card_requires_permission_and_viewer_scope(
    make_current_user, monkeypatch, has_permission, in_scope,
):
    def message(email, recipient_id=None):
        return RequestEmailPreviewMessage(
            to_email=email, kind="request", subject="Заявка", html_content="<p>Заявка</p>",
            text_content="Заявка", body_text="Заявка", attachments=[],
            recipient_user_id=recipient_id,
            recipient_kind="contractor" if recipient_id else "additional",
        )

    preview = RequestEmailPreview([
        message("contact@example.com", "contractor-1"),
        message("company@example.com", "contractor-1"),
        message("extra@example.com"),
    ], [])
    scope = AsyncMock(return_value=in_scope)
    monkeypatch.setattr(ContractorUnitService, "can_access_contractor", scope)
    service = RequestService(
        requests=SimpleNamespace(list_files_by_request_id=AsyncMock(return_value=[])),
        users=None, files=None, offers=None, user_status_periods=None,
        email_notifications=SimpleNamespace(preview_request=AsyncMock(return_value=preview)),
    )
    service._ensure_can_email_request = AsyncMock(return_value=SimpleNamespace(
        id_user="another-request-owner", description="Заявка", deadline_at=None,
    ))
    actor = make_current_user(permissions={PermissionCodes.CONTRACTORS_PROFILE_READ} if has_permission else set())

    result = await service.preview_request_email(
        current_user=actor, request_id="123", additional_emails=["extra@example.com"],
    )

    allowed = has_permission and in_scope
    for item in result.messages[:2]:
        assert item.recipient_kind == "contractor"
        assert item.can_view_recipient is allowed
        assert item.recipient_user_id == ("contractor-1" if allowed else None)
    assert result.messages[2].recipient_kind == "additional"
    assert result.messages[2].recipient_user_id is None
    assert result.messages[2].can_view_recipient is False
    if has_permission:
        scope.assert_awaited_once_with(current_user=actor, contractor_user_id="contractor-1")
    else:
        scope.assert_not_awaited()
