from pathlib import Path

import asyncpg
import pytest


@pytest.mark.asyncio
async def test_migrated_schema_triggers_and_chat_scope(postgres_url):
    connection = await asyncpg.connect(postgres_url)
    try:
        sql = Path(__file__).parents[1] / "sql/qa_v108_regression.sql"
        await connection.execute(sql.read_text(encoding="utf-8-sig"))
    finally:
        await connection.close()
