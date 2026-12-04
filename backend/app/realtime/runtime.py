from __future__ import annotations

import logging
from collections import OrderedDict
from typing import Any
from uuid import uuid4

from fastapi import WebSocket

from app.core.config import settings
from app.realtime.contracts import OutboundEnvelope
from app.realtime.manager import WebSocketConnectionManager
from app.realtime.pubsub import RabbitMQRealtimePubSub


logger = logging.getLogger(__name__)

_realtime_runtime: "UnifiedRealtimeRuntime | None" = None


class UnifiedRealtimeRuntime:
    def __init__(self, *, manager: WebSocketConnectionManager | None = None) -> None:
        self.manager = manager or WebSocketConnectionManager()
        self._origin = uuid4().hex
        self._seen: OrderedDict[tuple[str, str, str], None] = OrderedDict()
        self.pubsub = RabbitMQRealtimePubSub(url=settings.rabbitmq_url, exchange_name="notifications.realtime")

    async def start(self) -> None:
        await self.pubsub.start(handler=self._handle_pubsub_payload)

    async def stop(self) -> None:
        await self.pubsub.close()

    def _remember(self, user_id: str, event: OutboundEnvelope) -> bool:
        key = (user_id, event.type, event.event_id)
        if key in self._seen:
            return False
        self._seen[key] = None
        if len(self._seen) > 10000:
            self._seen.popitem(last=False)
        return True

    async def _handle_pubsub_payload(self, payload: dict[str, Any]) -> None:
        if payload.get("origin") == self._origin:
            return
        user_id = str(payload["user_id"])
        event = OutboundEnvelope.model_validate(payload["event"])
        if self._remember(user_id, event):
            await self.manager.send_to_user(user_id=user_id, event=event)

    async def connect(self, *, websocket: WebSocket, user_id: str) -> str:
        return await self.manager.connect(websocket=websocket, user_id=user_id)

    async def disconnect(self, *, connection_id: str) -> None:
        await self.manager.disconnect(connection_id=connection_id)

    async def send_to_user(self, *, user_id: str, event: OutboundEnvelope) -> bool:
        if not self._remember(user_id, event):
            return False
        delivered = await self.manager.send_to_user(user_id=user_id, event=event)
        published = await self.pubsub.publish({
            "origin": self._origin, "user_id": user_id, "event": event.model_dump(mode="json"),
        })
        return delivered or published

    async def broadcast_to_users(self, *, user_ids: set[str], event: OutboundEnvelope) -> set[str]:
        delivered = set()
        for user_id in user_ids:
            if await self.send_to_user(user_id=user_id, event=event):
                delivered.add(user_id)
        return delivered


def set_unified_realtime_runtime(runtime: UnifiedRealtimeRuntime) -> None:
    global _realtime_runtime
    _realtime_runtime = runtime


def get_unified_realtime_runtime() -> UnifiedRealtimeRuntime:
    global _realtime_runtime
    if _realtime_runtime is None:
        # Fallback for test scenarios where app lifespan startup is bypassed.
        _realtime_runtime = UnifiedRealtimeRuntime()
    return _realtime_runtime
