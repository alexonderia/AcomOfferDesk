from __future__ import annotations

import asyncio
import logging
import os
import json
import signal
from dataclasses import asdict

import aio_pika
from aio_pika.abc import AbstractRobustConnection
from aiormq.exceptions import AMQPConnectionError

from .consumers import EmailResultPending, handle_message
from .email_sender import build_email_sender
from .result_publisher import publish_email_delivery_result
from shared.broker import EXCHANGE, QUEUE_EMAIL, QUEUE_EMAIL_RESULTS_PENDING, RK_EMAIL
from shared.email_delivery import EmailDeliveryResultEvent, business_email_delivery_enabled as email_delivery_enabled
from shared.reliable_consumer import PermanentMessageError, ReliableConsumer

logger = logging.getLogger(__name__)


async def _connect_with_retry(rabbitmq_url: str) -> AbstractRobustConnection:
    delay_seconds = 2
    max_delay_seconds = 15

    while True:
        try:
            connection = await aio_pika.connect_robust(rabbitmq_url)
            logger.info("Connected to RabbitMQ")
            return connection
        except AMQPConnectionError:
            logger.warning(
                "RabbitMQ is not ready yet. Retrying in %s seconds...",
                delay_seconds,
            )
            await asyncio.sleep(delay_seconds)
            delay_seconds = min(delay_seconds + 1, max_delay_seconds)


async def run_worker() -> None:
    logging.basicConfig(level=logging.INFO)
    if not email_delivery_enabled():
        logger.info("Email delivery is disabled; the queue remains untouched")
        await asyncio.Future()
        return
    email_sender = build_email_sender()
    rabbitmq_url = os.getenv("RABBITMQ_URL", "amqp://guest:guest@rabbitmq:5672/")
    connection = await _connect_with_retry(rabbitmq_url)

    channel = await connection.channel(publisher_confirms=True, on_return_raises=True)
    await channel.set_qos(prefetch_count=10)

    exchange = await channel.declare_exchange(EXCHANGE, aio_pika.ExchangeType.TOPIC, durable=True)

    email_queue = await channel.declare_queue(QUEUE_EMAIL, durable=True)
    await email_queue.bind(exchange, routing_key=RK_EMAIL)
    results_queue = await channel.declare_queue(QUEUE_EMAIL_RESULTS_PENDING, durable=True)
    delivery = ReliableConsumer(channel, QUEUE_EMAIL)
    pending_results = ReliableConsumer(channel, QUEUE_EMAIL_RESULTS_PENDING)
    await delivery.declare()
    await pending_results.declare()

    async def consume_email(message):
        async def handle(route, payload):
            if route != RK_EMAIL or message.headers.get("acom-retry-attempt", 0):
                raise PermanentMessageError("smtp_outcome_unknown")
            try:
                await handle_message(message, sender=email_sender)
            except EmailResultPending as pending:
                try:
                    await channel.default_exchange.publish(aio_pika.Message(
                        body=json.dumps(asdict(pending.event), ensure_ascii=False).encode("utf-8"),
                        delivery_mode=aio_pika.DeliveryMode.PERSISTENT, content_type="application/json",
                    ), routing_key=QUEUE_EMAIL_RESULTS_PENDING, mandatory=True)
                except Exception as exc:
                    raise PermanentMessageError("smtp_result_requires_review") from exc
        await delivery.consume(message, handle)

    async def consume_result(message):
        async def handle(route, payload):
            try:
                event = EmailDeliveryResultEvent(**payload)
            except TypeError as exc:
                raise PermanentMessageError("invalid_email_result") from exc
            await publish_email_delivery_result(event)
        await pending_results.consume(message, handle)

    await email_queue.consume(consume_email)
    await results_queue.consume(consume_result)
    logger.info("Mail sender is consuming email queue")

    try:
        await asyncio.Future()
    finally:
        await connection.close()


async def serve(stop_event: asyncio.Event | None = None) -> None:
    """Cancel the consumer on termination so its broker connection closes."""
    if stop_event is None:
        stop_event = asyncio.Event()
        loop = asyncio.get_running_loop()
        for signum in (signal.SIGINT, signal.SIGTERM):
            try:
                loop.add_signal_handler(signum, stop_event.set)
            except NotImplementedError:
                pass
    worker = asyncio.create_task(run_worker())
    stopping = asyncio.create_task(stop_event.wait())
    try:
        done, _ = await asyncio.wait({worker, stopping}, return_when=asyncio.FIRST_COMPLETED)
        if worker in done:
            await worker  # Startup failures must fail the process, not stay hidden.
    finally:
        worker.cancel()
        stopping.cancel()
        await asyncio.gather(worker, stopping, return_exceptions=True)


if __name__ == "__main__":
    asyncio.run(serve())
