from __future__ import annotations

import logging

import aio_pika

from app.core.config import settings
from app.infrastructure.consumer_runtime import ConsumerRuntime
from app.services.contractor_outbound_notifications import send_unread_chat_email_if_needed
from shared.broker import EXCHANGE, QUEUE_NOTIFICATION_DELAYED, RK_NOTIFICATION_DELAYED, RK_NOTIFICATION_DELAYED_READY
from shared.normalization import as_optional_int as _as_optional_int
from shared.normalization import normalize_optional_str as _normalize_optional_str
from shared.reliable_consumer import ReliableConsumer, PermanentMessageError

logger = logging.getLogger(__name__)

_DELAYED_QUEUE_ARGUMENTS = {
    "x-dead-letter-exchange": EXCHANGE,
    "x-dead-letter-routing-key": RK_NOTIFICATION_DELAYED_READY,
}


class DelayedNotificationConsumerRuntime(ConsumerRuntime):
    def __init__(self) -> None:
        super().__init__()

    async def _connect(self) -> None:
        self._connection = await aio_pika.connect_robust(settings.rabbitmq_url)
        self._channel = await self._connection.channel(publisher_confirms=True, on_return_raises=True)
        await self._channel.set_qos(prefetch_count=20)
        exchange = await self._channel.declare_exchange(EXCHANGE, aio_pika.ExchangeType.TOPIC, durable=True)
        delayed_queue = await self._channel.declare_queue(
            QUEUE_NOTIFICATION_DELAYED,
            durable=True,
            arguments=_DELAYED_QUEUE_ARGUMENTS,
        )
        await delayed_queue.bind(exchange, routing_key=RK_NOTIFICATION_DELAYED)
        self._queue = await self._channel.declare_queue(
            f"{RK_NOTIFICATION_DELAYED_READY}.backend",
            durable=True,
        )
        await self._queue.bind(exchange, routing_key=RK_NOTIFICATION_DELAYED_READY)

        reliable = ReliableConsumer(self._channel, self._queue.name)
        await reliable.declare()

        async def _handle(route: str, payload: dict) -> None:
            await self._handle(payload=payload)

        async def _consume(message: aio_pika.abc.AbstractIncomingMessage) -> None:
            await reliable.consume(message, _handle)

        self._consume_tag = await self._queue.consume(_consume)
        logger.info("Delayed notification consumer started")

    async def _handle(self, *, payload: dict) -> None:
        kind = _normalize_optional_str(payload.get("kind"))
        if kind == "chat.unread_email":
            message_id = _as_optional_int(payload.get("message_id"))
            recipient_user_id = _normalize_optional_str(payload.get("recipient_user_id"))
            request_id = _normalize_optional_str(payload.get("request_id"))
            offer_id = _as_optional_int(payload.get("offer_id"))
            if message_id is None or recipient_user_id is None or request_id is None or offer_id is None:
                raise PermanentMessageError("chat.unread_email missing fields")
            await send_unread_chat_email_if_needed(
                message_id=message_id,
                recipient_user_id=recipient_user_id,
                request_id=request_id,
                offer_id=offer_id,
            )
            return
        raise PermanentMessageError("unsupported delayed notification kind")
