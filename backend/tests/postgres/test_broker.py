import asyncio
import os
from uuid import uuid4
from unittest.mock import AsyncMock
from types import SimpleNamespace

import aio_pika
import pytest
import pytest_asyncio

from app.realtime.contracts import OutboundEnvelope
from app.realtime.pubsub import RabbitMQRealtimePubSub
from app.realtime.runtime import UnifiedRealtimeRuntime
from shared.reliable_consumer import ReliableConsumer


@pytest.fixture
def broker_url():
    url = os.environ.get("ACOM_TEST_BROKER_URL")
    if not url:
        pytest.skip("scripts/test-postgres.py --with-broker")
    from urllib.parse import urlparse
    assert urlparse(url).hostname in {"localhost", "127.0.0.1"}
    return url


@pytest.mark.asyncio
async def test_retry_roundtrip_and_poison_message_quarantine(broker_url):
    connection = await aio_pika.connect_robust(broker_url)
    try:
        channel = await connection.channel(publisher_confirms=True,on_return_raises=True)
        name = f"test.{uuid4().hex}"
        queue = await channel.declare_queue(name,durable=True)
        reliable = ReliableConsumer(channel,name)
        await reliable.declare()
        await channel.default_exchange.publish(aio_pika.Message(body=b'{"ok":true}'),routing_key=name)
        message = await queue.get(timeout=5)
        await reliable.consume(message,AsyncMock(side_effect=ConnectionError()))
        handler=AsyncMock()
        async with queue.iterator(timeout=15) as messages:
            retried = await anext(messages)
            await reliable.consume(retried,handler)
        handler.assert_awaited_once_with(name,{"ok":True})
        await channel.default_exchange.publish(aio_pika.Message(body=b"invalid"),routing_key=name)
        await reliable.consume(await queue.get(timeout=5),handler)
        failed=await channel.get_queue(f"{name}.failed")
        poison=await failed.get(timeout=5)
        assert poison.body==b"invalid"
        await poison.ack()
    finally:
        await connection.close()


@pytest.mark.asyncio
async def test_notifications_cross_workers_without_duplicate_delivery(broker_url):
    received=asyncio.Event()
    async def remote_send(**kwargs):
        received.set()
        return True
    left=UnifiedRealtimeRuntime(manager=SimpleNamespace(send_to_user=AsyncMock(return_value=False)))
    right=UnifiedRealtimeRuntime(manager=SimpleNamespace(send_to_user=AsyncMock(side_effect=remote_send)))
    exchange=f"test.realtime.{uuid4().hex}"
    left.pubsub=RabbitMQRealtimePubSub(url=broker_url,exchange_name=exchange)
    right.pubsub=RabbitMQRealtimePubSub(url=broker_url,exchange_name=exchange)
    try:
        await left.start()
        await right.start()
        event=OutboundEnvelope(type="notification.created",data={"id":1})
        await left.send_to_user(user_id="test-user",event=event)
        await asyncio.wait_for(received.wait(),timeout=5)
        await left.send_to_user(user_id="test-user",event=event)
        await asyncio.sleep(0.1)
        assert right.manager.send_to_user.await_count==1
        await right.stop()
        await left.send_to_user(user_id="test-user",event=OutboundEnvelope(type="notification.created",data={"id":2}))
        right=UnifiedRealtimeRuntime(manager=SimpleNamespace(send_to_user=AsyncMock(side_effect=remote_send)))
        right.pubsub=RabbitMQRealtimePubSub(url=broker_url,exchange_name=exchange)
        await right.start()
        received.clear()
        await left.send_to_user(user_id="test-user",event=OutboundEnvelope(type="notification.created",data={"id":3}))
        await asyncio.wait_for(received.wait(),timeout=5)
        assert right.manager.send_to_user.await_count==1
    finally:
        await left.stop()
        await right.stop()
