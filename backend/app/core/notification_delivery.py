"""Composition-root registration of the optional realtime delivery port."""
from collections.abc import Awaitable, Callable

_sender: Callable[..., Awaitable[bool]] | None = None


def set_notification_sender(sender: Callable[..., Awaitable[bool]] | None) -> None:
    global _sender
    _sender = sender


def get_notification_sender() -> Callable[..., Awaitable[bool]] | None:
    return _sender
