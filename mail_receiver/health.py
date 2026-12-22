"""Health reflects successful polling, not only the presence of a process."""
import os
from pathlib import Path
import time


def healthy() -> bool:
    if os.getenv("MAIL_RECEIVER_ENABLED", "false").strip().lower() not in {"true", "1", "yes"}:
        return True
    try:
        age = time.time() - float(Path("/tmp/mail-receiver-heartbeat").read_text(encoding="ascii"))
        return 0 <= age <= max(180, 3 * int(os.getenv("REQUEST_MAILBOX_POLL_INTERVAL_SECONDS", "60")))
    except (OSError, ValueError):
        return False


if __name__ == "__main__":
    raise SystemExit(0 if healthy() else 1)
