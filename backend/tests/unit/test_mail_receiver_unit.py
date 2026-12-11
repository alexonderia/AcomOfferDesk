from unittest.mock import AsyncMock

import pytest

from mail_receiver.imap import ImapAdapter, MailboxChangedError
from mail_receiver.main import Receiver


@pytest.fixture
def imap(monkeypatch):
    calls = []

    class Connection:
        generation = 5
        search = b"3 4 10"
        size = 4
        fail_body = False
        def __init__(self, *args, **kwargs):
            calls.append(("connect", kwargs))
        def login(self, user, password):
            calls.append(("login", user))
        def select(self, folder, *, readonly):
            calls.append(("select", folder, readonly))
            return "OK", []
        def response(self, code):
            return code, [str(self.generation).encode()]
        def uid(self, command, *args):
            calls.append((command, *args))
            if command == "search":
                return "OK", [self.search]
            if args[1] == "(RFC822.SIZE)":
                return "OK", [f"1 (RFC822.SIZE {self.size})".encode()]
            return ("NO", []) if self.fail_body else ("OK", [(b"1 (BODY[] {4}", b"mail"), b")"])
        def logout(self):
            calls.append(("logout",))

    monkeypatch.setattr("mail_receiver.imap.imaplib.IMAP4_SSL", Connection)
    adapter = ImapAdapter("imap", 993, "user", "private-password", "INBOX", 8)
    return adapter, Connection, calls


def test_imap_readonly_uid_range_and_memory_bound(imap):
    adapter, _, calls = imap
    assert adapter.read_batch(uidvalidity=5, after_uid=2, limit=20) == [(3, b"mail"), (4, b"mail")]
    assert ("select", "INBOX", True) in calls
    assert ("search", None, "UID", "3:*") in calls
    assert ("fetch", "3", "(BODY.PEEK[])") in calls
    assert calls[-1] == ("logout",)
    assert "private-password" not in repr(adapter)


def test_imap_star_does_not_reimport_old_last_uid(imap):
    adapter, conn, _ = imap
    conn.search = b"10"
    assert adapter.read_batch(uidvalidity=5, after_uid=10, limit=20) == []


def test_uidvalidity_change_does_not_fetch_messages(imap):
    adapter, conn, calls = imap
    conn.generation = 6
    with pytest.raises(MailboxChangedError):
        adapter.read_batch(uidvalidity=5, after_uid=0, limit=20)
    assert not any(call[0] == "fetch" for call in calls)


def test_oversized_mail_rejected_before_body_fetch(imap):
    adapter, conn, calls = imap
    conn.size = 9
    with pytest.raises(ValueError):
        adapter.read_batch(uidvalidity=5, after_uid=0, limit=20)
    assert not any("(BODY.PEEK[])" in call for call in calls)


def test_failed_fetch_is_not_silently_skipped(imap):
    adapter, conn, _ = imap
    conn.fail_body = True
    with pytest.raises(RuntimeError):
        adapter.read_batch(uidvalidity=5, after_uid=0, limit=20)


@pytest.mark.asyncio
async def test_receiver_retries_same_delivery_after_backend_failure():
    class Adapter:
        folder = "INBOX"
        def inspect(self):
            return 5
        def read_batch(self, **kwargs):
            assert kwargs["after_uid"] == 0
            return [(1, b"mail")]
    attempts = []
    async def post(path, **kwargs):
        if path.endswith("/lease"):
            return {"last_registered_uid": 0}
        if "/receive?" in path:
            attempts.append(kwargs["raw"])
            if len(attempts) == 1:
                raise OSError("connection interrupted")
        return {}
    backend = AsyncMock()
    backend.post.side_effect = post
    receiver = Receiver(adapter=Adapter(), backend=backend, mailbox_key="primary", limit=20)
    with pytest.raises(OSError):
        await receiver.poll_once()
    await receiver.poll_once()
    assert attempts == [b"mail", b"mail"]
