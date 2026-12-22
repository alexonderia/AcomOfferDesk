"""Bounded RabbitMQ retries without changing existing business routing keys."""
from __future__ import annotations

import json
import logging
from collections.abc import Awaitable, Callable

import aio_pika

logger = logging.getLogger(__name__)
RETRY_DELAYS_MS = (5000, 30000, 120000)
_ORIGINAL_ROUTE = "acom-original-routing-key"
_ATTEMPT = "acom-retry-attempt"


class PermanentMessageError(ValueError):
    """The message cannot be processed automatically."""


class ReliableConsumer:
    def __init__(self, channel, queue_name: str):
        self._channel = channel
        self.queue_name = queue_name

    async def declare(self) -> None:
        # Existing queues keep their original declaration arguments. New sibling queues
        # implement delayed retries using the default exchange, avoiding broker plugins.
        for number, ttl in enumerate(RETRY_DELAYS_MS, 1):
            await self._channel.declare_queue(f"{self.queue_name}.retry.{number}", durable=True, arguments={
                "x-message-ttl": ttl, "x-dead-letter-exchange": "",
                "x-dead-letter-routing-key": self.queue_name,
            })
        await self._channel.declare_queue(f"{self.queue_name}.failed", durable=True)

    async def consume(self, message, handler: Callable[[str, dict], Awaitable[None]]) -> None:
        # If routing a failure also fails, retain the original message for redelivery.
        async with message.process(requeue=True):
            headers = dict(message.headers or {})
            route = str(headers.get(_ORIGINAL_ROUTE) or message.routing_key)
            try:
                try:
                    payload = json.loads(message.body.decode("utf-8"))
                except (UnicodeDecodeError, json.JSONDecodeError) as exc:
                    raise PermanentMessageError("invalid_json") from exc
                if not isinstance(payload, dict):
                    raise PermanentMessageError("expected_object")
                await handler(route, payload)
            except Exception as exc:
                try:
                    attempt = max(0, int(headers.get(_ATTEMPT, 0)))
                except (ValueError, TypeError):
                    attempt = len(RETRY_DELAYS_MS)
                permanent = isinstance(exc, PermanentMessageError)
                target = (f"{self.queue_name}.retry.{attempt + 1}"
                          if not permanent and attempt < len(RETRY_DELAYS_MS)
                          else f"{self.queue_name}.failed")
                headers.update({_ORIGINAL_ROUTE: route, _ATTEMPT: attempt + 1,
                                "acom-error-code": type(exc).__name__[:100]})
                await self._channel.default_exchange.publish(aio_pika.Message(
                    body=message.body, headers=headers, content_type="application/json",
                    delivery_mode=aio_pika.DeliveryMode.PERSISTENT,
                    correlation_id=message.correlation_id,
                ), routing_key=target, mandatory=True)
                logger.warning("consumer_message_routed queue=%s target=%s code=%s", self.queue_name, target, type(exc).__name__)
