"""Bounded, read-only IMAP operations. The backend owns durable progress."""
from __future__ import annotations

import imaplib
import re
import ssl
from contextlib import contextmanager
from dataclasses import dataclass, field


class MailboxChangedError(RuntimeError):
    pass


@dataclass(frozen=True, slots=True)
class ImapAdapter:
    host: str
    port: int
    username: str
    password: str = field(repr=False)
    folder: str
    max_message_bytes: int
    timeout: int = 30

    @contextmanager
    def connection(self):
        conn = imaplib.IMAP4_SSL(self.host, self.port, timeout=self.timeout, ssl_context=ssl.create_default_context())
        try:
            conn.login(self.username, self.password)
            status, _ = conn.select(self.folder, readonly=True)
            if status != "OK":
                raise RuntimeError("Не удалось открыть почтовую папку")
            yield conn
        finally:
            try:
                conn.logout()
            except (OSError, imaplib.IMAP4.error):
                pass

    @staticmethod
    def uidvalidity(conn) -> int:
        _, values = conn.response("UIDVALIDITY")
        if not values or not values[0] or int(values[0]) <= 0:
            raise RuntimeError("Сервер не сообщил UIDVALIDITY")
        return int(values[0])

    def inspect(self) -> int:
        with self.connection() as conn:
            return self.uidvalidity(conn)

    def read_batch(self, *, uidvalidity: int, after_uid: int, limit: int) -> list[tuple[int, bytes]]:
        with self.connection() as conn:
            if self.uidvalidity(conn) != uidvalidity:
                raise MailboxChangedError("Поколение IMAP-папки изменилось")
            status, values = conn.uid("search", None, "UID", f"{after_uid + 1}:*")
            if status != "OK":
                raise RuntimeError("Не удалось получить список писем")
            # IMAP n:* may include the current last UID even when n exceeds it.
            uids = sorted({int(x) for x in (values[0] or b"").split() if int(x) > after_uid})[:limit]
            result = []
            total_bytes = 0
            for uid in uids:
                status, metadata = conn.uid("fetch", str(uid), "(RFC822.SIZE)")
                size = None
                for item in metadata or []:
                    header = item[0] if isinstance(item, tuple) else item
                    if isinstance(header, bytes) and (match := re.search(rb"RFC822.SIZE\s+(\d+)", header)):
                        size = int(match[1])
                if status != "OK" or size is None:
                    raise RuntimeError("Не удалось определить размер письма")
                if size > self.max_message_bytes:
                    raise ValueError("Письмо превышает допустимый размер")
                if result and total_bytes + size > self.max_message_bytes:
                    break
                status, data = conn.uid("fetch", str(uid), "(BODY.PEEK[])")
                raw = next((item[1] for item in (data or []) if isinstance(item, tuple) and isinstance(item[1], bytes)), None)
                if status != "OK" or not raw or len(raw) > self.max_message_bytes:
                    raise RuntimeError("Не удалось получить письмо целиком")
                result.append((uid, raw))
                total_bytes += len(raw)
            return result
