"""IMAP -> authenticated internal backend API; contains no business rules."""
from __future__ import annotations

import asyncio
import json
import logging
import os
import signal
import uuid
from pathlib import Path
import time
from dataclasses import dataclass, field
from urllib.error import HTTPError
from urllib.parse import urlencode, urlparse
from urllib.request import Request, build_opener, HTTPRedirectHandler

from mail_receiver.imap import ImapAdapter

logger = logging.getLogger(__name__)


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


class BackendRequestError(RuntimeError):
    """Never retain response bodies, credentials or secret-bearing URLs."""


@dataclass(frozen=True, slots=True)
class BackendClient:
    base_url: str
    token: str = field(repr=False)

    def __post_init__(self):
        parsed = urlparse(self.base_url)
        if parsed.scheme not in {"http", "https"} or not parsed.hostname or parsed.username or parsed.query or parsed.fragment:
            raise ValueError("Некорректный внутренний URL backend")

    async def post(self, path: str, *, payload: dict | None = None, raw: bytes | None = None) -> dict:
        def send():
            body = raw if raw is not None else json.dumps(payload or {}).encode("utf-8")
            request = Request(self.base_url.rstrip("/") + path, data=body, method="POST", headers={
                "X-Acom-Mail-Token": self.token,
                "Content-Type": "message/rfc822" if raw is not None else "application/json",
            })
            try:
                # Ignore system proxies and prohibit forwarding credentials on redirects.
                from urllib.request import ProxyHandler
                with build_opener(ProxyHandler({}), NoRedirect()).open(request, timeout=60) as response:
                    return json.loads(response.read())
            except HTTPError as exc:
                status = exc.code
                exc.close()
                raise BackendRequestError(f"backend_http_{status}") from None
            except (OSError, ValueError):
                raise BackendRequestError("backend_connection_error") from None
        return await asyncio.to_thread(send)


class Receiver:
    def __init__(self, *, adapter: ImapAdapter, backend: BackendClient, mailbox_key: str, limit: int):
        self.adapter, self.backend = adapter, backend
        self.mailbox_key, self.limit = mailbox_key, limit
        self.owner = uuid.uuid4().hex

    async def poll_once(self):
        # Retry durable MIME/file work even if Exchange is currently unavailable.
        await self.backend.post("/internal/mail/process-pending")
        generation = await asyncio.to_thread(self.adapter.inspect)
        identity = dict(mailbox_key=self.mailbox_key, folder=self.adapter.folder,
                        uidvalidity=generation, owner=self.owner)
        state = await self.backend.post("/internal/mail/lease", payload=identity)
        batch = await asyncio.to_thread(self.adapter.read_batch, uidvalidity=generation,
                                       after_uid=state["last_registered_uid"], limit=self.limit)
        for uid, raw in batch:
            await self.backend.post("/internal/mail/receive?" + urlencode(identity | {"imap_uid": uid}), raw=raw)
        await self.backend.post("/internal/mail/complete", payload=identity)
        await self.backend.post("/internal/mail/process-pending")
        return len(batch)


async def run():
    logging.basicConfig(level=logging.INFO)
    stop = asyncio.Event()
    loop = asyncio.get_running_loop()
    for signum in (signal.SIGINT, signal.SIGTERM):
        try:
            loop.add_signal_handler(signum, stop.set)
        except NotImplementedError:  # Windows development; containers use Linux.
            pass
    enabled = os.getenv("MAIL_RECEIVER_ENABLED", "false").strip().lower() in {"true", "1", "yes"}
    if not enabled:
        logger.info("Приём почты отключён")
        await stop.wait()
        return
    address = os.getenv("EMAIL_ADDRESS", "")
    token = os.getenv("MAIL_RECEIVER_SERVICE_TOKEN", "")
    host = os.getenv("IMAP_HOST", "")
    username = os.getenv("IMAP_USERNAME") or address
    password = os.getenv("IMAP_PASSWORD") or os.getenv("EMAIL_APP_PASSWORD", "")
    if not host or not username or not password or len(token) < 32:
        raise ValueError("Не настроены IMAP или служебный токен приёма")
    adapter = ImapAdapter(host=host, port=int(os.getenv("IMAP_PORT", "993")), username=username,
                         password=password, folder=os.getenv("IMAP_MAILBOX", "INBOX"),
                         max_message_bytes=int(os.getenv("MAIL_MAX_MESSAGE_BYTES", "20971520")))
    receiver = Receiver(adapter=adapter, backend=BackendClient(os.getenv("MAIL_BACKEND_URL", "http://backend:8000"), token),
                        mailbox_key=os.getenv("MAILBOX_KEY", "primary"),
                        limit=max(1, min(100, int(os.getenv("REQUEST_MAILBOX_POLL_LIMIT", "20")))))
    interval = max(5, int(os.getenv("REQUEST_MAILBOX_POLL_INTERVAL_SECONDS", "60")))
    while not stop.is_set():
        try:
            count = await receiver.poll_once()
            Path("/tmp/mail-receiver-heartbeat").write_text(str(time.time()), encoding="ascii")
            logger.info("Приём почты завершён: писем=%s", count)
        except Exception as exc:
            logger.warning("Приём почты отложен: code=%s", type(exc).__name__)
        try:
            await asyncio.wait_for(stop.wait(), timeout=interval)
        except TimeoutError:
            pass


if __name__ == "__main__":
    asyncio.run(run())
