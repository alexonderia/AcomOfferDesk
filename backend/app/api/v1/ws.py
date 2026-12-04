from __future__ import annotations

import time
import asyncio
from datetime import UTC

from fastapi import APIRouter, Depends, HTTPException, WebSocket, WebSocketDisconnect
from pydantic import BaseModel

from app.api.dependencies import get_current_user
from app.core.config import settings
from app.domain.auth_context import CurrentUser as HttpCurrentUser
from app.domain.exceptions import AuthenticationUnavailable, Conflict, Forbidden, Unauthorized
from app.domain.policies import CurrentUser
from app.realtime.contracts import OutboundEnvelope
from app.realtime.runtime import get_unified_realtime_runtime
from app.services.ws_ticket_service import WsTicketPurpose, get_ws_ticket_service

router = APIRouter()


class CreateWsTicketRequest(BaseModel):
    purpose: str


class CreateWsTicketResponse(BaseModel):
    ticket: str
    expires_in: int
    expires_at: str


@router.post("/ws/tickets", response_model=CreateWsTicketResponse)
async def create_ws_ticket(
    payload: CreateWsTicketRequest,
    current_user: HttpCurrentUser = Depends(get_current_user),
) -> CreateWsTicketResponse:
    if payload.purpose not in {"realtime_ws", "notifications_ws"}:
        raise HTTPException(status_code=400, detail="Неизвестное назначение websocket-билета")
    purpose: WsTicketPurpose = payload.purpose
    service = get_ws_ticket_service()
    raw_ticket, expires_at = await service.issue_ticket(
        user_id=current_user.user_id,
        iam_account_id=current_user.iam_account_id,
        iam_session_id=current_user.iam_session_id,
        system_role=current_user.system_role,
        role_id=current_user.role_id,
        status=current_user.status,
        permissions=current_user.permissions,
        purpose=purpose,
        access_expires_at=current_user.access_expires_at,
    )
    now = int(time.time())
    expires_ts = int(expires_at.timestamp())
    return CreateWsTicketResponse(
        ticket=raw_ticket,
        expires_in=max(0, expires_ts - now),
        expires_at=expires_at.astimezone(UTC).isoformat().replace("+00:00", "Z"),
    )


async def _get_current_user_from_websocket_with_purpose(
    websocket: WebSocket,
    *,
    expected_purpose: WsTicketPurpose,
) -> CurrentUser:
    raw_ticket = (websocket.query_params.get("ticket") or "").strip()
    access = await get_ws_ticket_service().consume_ticket(
        raw_ticket=raw_ticket,
        expected_purpose=expected_purpose,
    )
    if access.role_id == settings.contractor_role_id:
        raise Unauthorized("Контрагентам недоступен вход в систему")
    return CurrentUser(
        user_id=access.user_id,
        iam_account_id=access.iam_account_id,
        iam_session_id=access.iam_session_id,
        system_role=access.system_role,
        role_id=access.role_id,
        status=access.status,
        permissions=access.permissions,
        access_expires_at=access.access_expires_at,
    )






_REALTIME_EVENT_TYPES = (
    "connection.ready",
    "error",
    "notification.created",
    "notification.read",
    "notification.read_all",
    "system.toast",
)







async def _receive_events(websocket: WebSocket) -> None:
    # Notifications are server initiated; application messages are not accepted.
    try:
        while True:
            await websocket.receive_text()
    except WebSocketDisconnect:
        return


@router.websocket("/ws/realtime")
async def unified_realtime_websocket(websocket: WebSocket) -> None:
    try:
        current_user = await _get_current_user_from_websocket_with_purpose(
            websocket,
            expected_purpose="realtime_ws",
        )
    except (AuthenticationUnavailable, Conflict, Forbidden, Unauthorized):
        await websocket.close(code=4401)
        return

    runtime = get_unified_realtime_runtime()
    connection_id = await runtime.connect(websocket=websocket, user_id=current_user.user_id)
    try:
        await runtime.manager.send_to_connection(
            connection_id=connection_id,
            event=OutboundEnvelope(
                type="connection.ready",
                data={
                    "connection_id": connection_id,
                    "user_id": current_user.user_id,
                    "transport": "websocket",
                    "supported_event_types": list(_REALTIME_EVENT_TYPES),
                },
            ),
        )
        remaining_seconds = max(0, (current_user.access_expires_at or 0) - time.time())
        await asyncio.wait_for(
            _receive_events(websocket),
            timeout=remaining_seconds,
        )
    except asyncio.TimeoutError:
        await websocket.close(code=4401)
    finally:
        await runtime.disconnect(connection_id=connection_id)
