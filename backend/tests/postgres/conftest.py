from __future__ import annotations

import hashlib
import json
import os
from pathlib import Path

import asyncpg
import pytest
import pytest_asyncio
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine


@pytest_asyncio.fixture(scope="session", loop_scope="session")
async def postgres_url():
    url = os.environ.get("ACOM_TEST_DATABASE_URL", "")
    if not url:
        pytest.skip("Запустите scripts/test-postgres.py для изолированного PostgreSQL")
    from urllib.parse import urlparse
    parsed = urlparse(url)
    if parsed.hostname not in {"127.0.0.1", "localhost"} or parsed.path != "/acom_refactor_test":
        pytest.fail("Разрешена только локальная выделенная БД acom_refactor_test")
    connection = await asyncpg.connect(url)
    try:
        if await connection.fetchval("SELECT to_regclass('public.users')") is not None:
            pytest.fail("PostgreSQL-контур требует пустую выделенную БД")
        baseline = Path(__file__).parent / "baseline"
        manifest = json.loads((baseline / "manifest.json").read_text(encoding="utf-8"))
        for name, expected_hash in manifest["files"].items():
            data = (baseline / name).read_bytes()
            assert hashlib.sha256(data).hexdigest() == expected_hash
            await connection.execute(data.decode("utf-8-sig"))
        migrations = Path(__file__).resolve().parents[3] / "deploy/order_database/flyway/sql"
        def version(path):
            return tuple(int(part) for part in path.name.split("__")[0][1:].split("."))
        for migration in sorted(migrations.glob("V*.sql"), key=version):
            await connection.execute(migration.read_text(encoding="utf-8-sig"))
        await connection.execute("INSERT INTO roles(id,role) VALUES (1,'Суперадмин'),(2,'Админ'),(3,'Контрагент'),(4,'РП'),(5,'Ведущий экономист'),(6,'Экономист'),(7,'Оператор') ON CONFLICT DO NOTHING")
    finally:
        await connection.close()
    yield url


@pytest_asyncio.fixture
async def pg_sessions(postgres_url):
    engine = create_async_engine(postgres_url.replace("postgresql://", "postgresql+asyncpg://", 1))
    yield async_sessionmaker(engine, expire_on_commit=False)
    await engine.dispose()
