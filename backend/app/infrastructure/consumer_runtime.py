"""Connection lifecycle shared by backend RabbitMQ consumers."""
from __future__ import annotations

import asyncio
import logging

logger = logging.getLogger(__name__)


class ConsumerRuntime:
    def __init__(self):
        self._connection = None
        self._channel = None
        self._queue = None
        self._consume_tag = None
        self._retry_task: asyncio.Task | None = None

    async def _connect(self):
        raise NotImplementedError

    async def start(self):
        try:
            await self._connect()
        except Exception:
            await self._close()
            logger.warning("consumer_start_deferred consumer=%s", type(self).__name__)
            self._retry_task = asyncio.create_task(self._retry())

    async def _retry(self):
        while True:
            await asyncio.sleep(5)
            try:
                await self._connect()
                return
            except Exception:
                await self._close()
                logger.warning("consumer_start_retry consumer=%s", type(self).__name__)

    async def _close(self):
        if self._connection is not None:
            try:
                await asyncio.wait_for(self._connection.close(), timeout=5)
            except Exception:
                logger.warning("consumer_close_failed consumer=%s", type(self).__name__)
        self._connection = self._channel = self._queue = self._consume_tag = None

    async def stop(self):
        if self._retry_task is not None:
            self._retry_task.cancel()
            await asyncio.gather(self._retry_task, return_exceptions=True)
        if self._queue is not None and self._consume_tag is not None:
            try:
                await asyncio.wait_for(self._queue.cancel(self._consume_tag), timeout=5)
            except Exception:
                logger.warning("consumer_cancel_failed consumer=%s", type(self).__name__)
        await self._close()
