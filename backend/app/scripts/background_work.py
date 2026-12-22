"""Inspect backlog or retry one explicitly identified failed background task."""
from __future__ import annotations

import argparse
import asyncio
import json

from sqlalchemy import func, select

from app.core.uow import UnitOfWork
from app.models.background_work import NotificationOutbox, StorageDeletionTask


async def run(args):
    async with UnitOfWork() as uow:
        if args.command == "status":
            result = await uow.background_work.outbox_status()
            result["storage_pending"] = await uow.session.scalar(select(func.count()).select_from(StorageDeletionTask).where(StorageDeletionTask.failed_at.is_(None)))
            result["storage_failed"] = await uow.session.scalar(select(func.count()).select_from(StorageDeletionTask).where(StorageDeletionTask.failed_at.is_not(None)))
            print(json.dumps(result, ensure_ascii=False))
            return
        model = NotificationOutbox if args.event_id else StorageDeletionTask
        key = args.event_id or args.storage_task_id
        item = await uow.session.get(model, key, with_for_update=True)
        if item is None or item.failed_at is None:
            raise SystemExit("Указанная задача не найдена среди окончательно неуспешных")
        item.failed_at = None
        item.attempts = 0
        item.available_at = func.now()
        item.last_error_code = None
        print("Задача возвращена в обработку")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest="command", required=True)
    commands.add_parser("status")
    retry = commands.add_parser("retry-failed")
    target = retry.add_mutually_exclusive_group(required=True)
    target.add_argument("--event-id")
    target.add_argument("--storage-task-id", type=int)
    asyncio.run(run(parser.parse_args()))
