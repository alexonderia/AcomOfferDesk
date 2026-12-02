import json
from types import SimpleNamespace
from unittest.mock import AsyncMock

import pytest

from shared.reliable_consumer import PermanentMessageError, ReliableConsumer


class Message:
    def __init__(self, *, body=b'{"event":1}', headers=None):
        self.body = body
        self.headers = headers or {}
        self.routing_key = "email.delivery.succeeded"
        self.correlation_id = "correlation"
        self.acked = False
        self.requeued = False

    def process(self, *, requeue):
        owner = self
        class Context:
            async def __aenter__(self):
                return self
            async def __aexit__(self, typ, exc, tb):
                owner.acked = exc is None
                owner.requeued = exc is not None and requeue
        return Context()


@pytest.mark.asyncio
@pytest.mark.parametrize("attempt,target", [(0,"jobs.retry.1"),(1,"jobs.retry.2"),(2,"jobs.retry.3"),(3,"jobs.failed")])
async def test_temporary_failure_is_confirmed_before_original_ack(attempt, target):
    message = Message(headers={"acom-retry-attempt": attempt})
    async def publish(copy, *, routing_key, mandatory):
        assert not message.acked
        assert routing_key == target and mandatory
        assert copy.headers["acom-original-routing-key"] == message.routing_key
    channel = SimpleNamespace(default_exchange=SimpleNamespace(publish=publish))
    await ReliableConsumer(channel,"jobs").consume(message, AsyncMock(side_effect=ConnectionError()))
    assert message.acked


@pytest.mark.asyncio
async def test_failed_retry_publication_retains_original_message():
    message = Message()
    channel = SimpleNamespace(default_exchange=SimpleNamespace(publish=AsyncMock(side_effect=ConnectionError())))
    with pytest.raises(ConnectionError):
        await ReliableConsumer(channel,"jobs").consume(message, AsyncMock(side_effect=RuntimeError()))
    assert not message.acked and message.requeued


@pytest.mark.asyncio
async def test_invalid_message_is_quarantined_without_handler_call():
    message = Message(body=b"invalid")
    publish = AsyncMock()
    handler = AsyncMock()
    channel = SimpleNamespace(default_exchange=SimpleNamespace(publish=publish))
    await ReliableConsumer(channel,"jobs").consume(message, handler)
    handler.assert_not_called()
    assert publish.call_args.kwargs["routing_key"] == "jobs.failed"
    assert message.acked


@pytest.mark.asyncio
async def test_retry_preserves_original_business_route():
    message = Message(headers={"acom-original-routing-key":"email.delivery.failed"})
    handler = AsyncMock()
    await ReliableConsumer(SimpleNamespace(),"jobs").consume(message,handler)
    handler.assert_awaited_once_with("email.delivery.failed", {"event":1})


@pytest.mark.asyncio
async def test_successful_smtp_with_failed_result_publish_is_not_sent_again(monkeypatch):
    from notifications_worker.app import consumers
    from notifications_worker.app.email_sender import EmailSendResult
    send = AsyncMock(return_value=EmailSendResult(True))
    monkeypatch.setattr(consumers,"send_email",send)
    monkeypatch.setattr(consumers,"publish_email_delivery_result",AsyncMock(side_effect=ConnectionError()))
    message = Message(body=json.dumps({"to_email":"test@example.com","correlation_id":"known"}).encode())
    message.routing_key="email.send"
    with pytest.raises(consumers.EmailResultPending) as pending:
        await consumers.handle_message(message)
    assert pending.value.event.correlation_id=="known"
    assert pending.value.event.event_type=="email.delivery.succeeded"
    message.redelivered=True
    with pytest.raises(PermanentMessageError):
        await consumers.handle_message(message)
    assert send.await_count==1
