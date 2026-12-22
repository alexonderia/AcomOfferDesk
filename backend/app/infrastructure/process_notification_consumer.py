from __future__ import annotations

import logging

import aio_pika

from app.core.config import settings
from app.infrastructure.consumer_runtime import ConsumerRuntime
from app.services.process_notification_events import ProcessNotificationEventHandler
from shared.broker import EXCHANGE, QUEUE_NOTIFY_PROCESS, RK_NOTIFICATION_PROCESS
from shared.reliable_consumer import ReliableConsumer

logger = logging.getLogger(__name__)


class ProcessNotificationConsumerRuntime(ConsumerRuntime):
    def __init__(self) -> None:
        super().__init__()
        self._handler = ProcessNotificationEventHandler()

    async def _connect(self) -> None:
        self._connection = await aio_pika.connect_robust(settings.rabbitmq_url)
        self._channel = await self._connection.channel(publisher_confirms=True, on_return_raises=True)
        await self._channel.set_qos(prefetch_count=20)
        exchange = await self._channel.declare_exchange(EXCHANGE, aio_pika.ExchangeType.TOPIC, durable=True)
        self._queue = await self._channel.declare_queue(QUEUE_NOTIFY_PROCESS, durable=True)
        await self._queue.bind(exchange, routing_key=RK_NOTIFICATION_PROCESS)

        reliable = ReliableConsumer(self._channel, QUEUE_NOTIFY_PROCESS)
        await reliable.declare()

        async def _handle(route: str, payload: dict) -> None:
            await self._handler.handle(payload=payload)

        async def _consume(message: aio_pika.abc.AbstractIncomingMessage) -> None:
            await reliable.consume(message, _handle)

        self._consume_tag = await self._queue.consume(_consume)
        logger.info("Process notification consumer started")
