import asyncio
from unittest.mock import AsyncMock

import pytest

from mail_sender import main


@pytest.mark.asyncio
async def test_disabled_sender_does_not_connect_to_broker_or_parse_mail_secrets(monkeypatch):
    monkeypatch.setenv("EMAIL_ENABLED", "false")
    monkeypatch.setenv("SMTP_PORT", "invalid-and-unused")
    connect = AsyncMock(side_effect=AssertionError("Broker must not be touched"))
    monkeypatch.setattr(main, "_connect_with_retry", connect)
    stop = asyncio.Event()
    task = asyncio.create_task(main.serve(stop))
    await asyncio.sleep(0.01)
    stop.set()
    await asyncio.wait_for(task, 1)
    connect.assert_not_awaited()


@pytest.mark.asyncio
async def test_sender_shutdown_cancels_worker_and_runs_cleanup(monkeypatch):
    entered, cleaned = asyncio.Event(), asyncio.Event()
    async def worker():
        entered.set()
        try:
            await asyncio.Future()
        finally:
            cleaned.set()
    monkeypatch.setattr(main, "run_worker", worker)
    stop = asyncio.Event()
    task = asyncio.create_task(main.serve(stop))
    await asyncio.wait_for(entered.wait(), 1)
    stop.set()
    await asyncio.wait_for(task, 1)
    assert cleaned.is_set()


@pytest.mark.asyncio
async def test_sender_startup_failure_is_not_hidden_by_waiting_for_shutdown(monkeypatch):
    monkeypatch.setattr(main, "run_worker", AsyncMock(side_effect=RuntimeError("startup failed")))
    with pytest.raises(RuntimeError, match="startup failed"):
        await asyncio.wait_for(main.serve(asyncio.Event()), 1)
