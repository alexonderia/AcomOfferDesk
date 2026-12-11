from pathlib import Path
from uuid import uuid4

import asyncpg
import pytest


@pytest.mark.asyncio
async def test_retirement_preserves_email_sources_and_all_message_attachments(postgres_url):
    """Exercise the migration with data in a second disposable test database."""
    admin = await asyncpg.connect(postgres_url)
    name = f"acom_retirement_{uuid4().hex}"
    connection = None
    try:
        await admin.execute(f'CREATE DATABASE "{name}"')
        connection = await asyncpg.connect(postgres_url.rsplit("/", 1)[0] + "/" + name)
        root = Path(__file__).resolve().parents[3]
        baseline = Path(__file__).parent / "baseline"
        for file in ["01-schema.sql", "02-triggers.sql"]:
            await connection.execute((baseline / file).read_text(encoding="utf-8-sig"))
        migrations = root / "deploy/order_database/flyway/sql"
        paths = sorted(migrations.glob("V*.sql"), key=lambda p: tuple(map(int, p.name.split("__")[0][1:].split("."))))
        for path in paths:
            if path.name.startswith("V1.0.11__"):
                break
            await connection.execute(path.read_text(encoding="utf-8-sig"))
        await connection.execute("""
            INSERT INTO roles(id,role) VALUES (3,'Контрагент'),(6,'Экономист');
            INSERT INTO users(id,id_role,status) VALUES ('owner',6,'active'),('company',3,'active');
            INSERT INTO profiles(id,full_name,mail) VALUES ('company','Компания','company@example.invalid');
            INSERT INTO requests(id,id_user,deadline_at) VALUES ('req','owner',now()+interval '1 day');
            INSERT INTO user_auth_accounts(id_user,provider,external_subject_id)
              VALUES ('company','iam','old-identity');
            INSERT INTO offers(id,id_request,id_user) VALUES (10,'req','company');
            INSERT INTO messages(id,id_chat,id_user,text,type) VALUES
              (11,10,'company','[email_message_id:<unique@mail>] Первый ответ','email'),
              (12,10,'company','[email_message_id:<unique@mail>] Повтор','email'),
              (13,10,'company','Обычное сообщение с файлом','file');
            INSERT INTO storage_objects(id,storage_bucket,storage_key,content_sha256,mime_type,size_bytes)
              VALUES (20,'test','evidence','abc','application/pdf',1);
            INSERT INTO files(id,id_storage_object,original_name) VALUES (21,20,'КП.pdf'),(22,20,'Уточнение.pdf');
            INSERT INTO message_files(id,id_message) VALUES (21,11),(22,13);
        """)
        retirement = next(path for path in paths if path.name.startswith("V1.0.11__"))
        await connection.execute(retirement.read_text(encoding="utf-8-sig"))
        assert await connection.fetchval("SELECT count(*) FROM inbound_offer_emails") == 1
        assert await connection.fetchval("SELECT body FROM inbound_offer_emails") == "Первый ответ"
        assert await connection.fetchval("SELECT count(*) FROM offer_files WHERE id_offer=10") == 2
        assert not await connection.fetchval("SELECT is_active FROM user_auth_accounts WHERE id_user='company'")
        for table in ["chats", "messages", "message_files", "message_receipts", "chat_participants"]:
            assert await connection.fetchval("SELECT to_regclass($1)", table) is None
        # Creation after migration must not invoke removed trigger functions.
        await connection.execute("INSERT INTO offers(id_request,id_user) VALUES ('req','company')")
        # Later mail-storage rollout preserves known source data, without inventing
        # original MIME or per-email file ownership from old aggregate offer files.
        for path in paths[paths.index(retirement) + 1:]:
            await connection.execute(path.read_text(encoding="utf-8-sig"))
        item = await connection.fetchrow("SELECT id,request_id,routing_status,message_id,body FROM inbound_offer_emails")
        assert item["request_id"] == "req" and item["routing_status"] == "assigned"
        assert item["message_id"] == "<unique@mail>" and item["body"] == "Первый ответ"
        content = await connection.fetchrow("SELECT raw_mime,body_text FROM inbound_email_content WHERE email_id=$1", item["id"])
        assert content["raw_mime"] is None and content["body_text"] == "Первый ответ"
        assert await connection.fetchval("SELECT count(*) FROM inbound_email_files") == 0
    finally:
        if connection is not None:
            await connection.close()
        await admin.execute(f'DROP DATABASE IF EXISTS "{name}"')
        await admin.close()


@pytest.mark.asyncio
async def test_iam_retirement_revokes_sessions_codes_tokens_and_grants(postgres_url):
    admin = await asyncpg.connect(postgres_url)
    name = f"acom_iam_retirement_{uuid4().hex}"
    connection = None
    try:
        await admin.execute(f'CREATE DATABASE "{name}"')
        connection = await asyncpg.connect(postgres_url.rsplit("/", 1)[0] + "/" + name)
        root = Path(__file__).resolve().parents[3]
        migrations = sorted((root / "iam/migrations/sql").glob("V*.sql"))
        retirement = next(path for path in migrations if path.name.startswith("V1.0.4__"))
        for path in migrations:
            if path == retirement:
                break
            await connection.execute(path.read_text(encoding="utf-8-sig"))
        await connection.execute("""
            INSERT INTO roles(id,name) VALUES (3,'contractor'),(6,'economist');
            INSERT INTO accounts(id,login,role_id,auth_status) VALUES
              ('00000000-0000-4000-8000-000000000001','company',3,'active'),
              ('00000000-0000-4000-8000-000000000002','employee',6,'active');
            INSERT INTO permissions(id,name) VALUES (1,'chat.read'),(2,'offers.update');
            INSERT INTO role_permissions(role_id,permission_id) VALUES (3,1),(6,2);
            INSERT INTO account_permission_grants(account_id,permission_id)
              VALUES ('00000000-0000-4000-8000-000000000002',1);
            INSERT INTO auth_sessions(id,account_id,refresh_token_hash,expires_at) VALUES
              ('00000000-0000-4000-8000-000000000003','00000000-0000-4000-8000-000000000001','company-hash',now()+interval '1 day'),
              ('00000000-0000-4000-8000-000000000004','00000000-0000-4000-8000-000000000002','employee-hash',now()+interval '1 day');
            INSERT INTO authorization_codes(id,account_id,code_hash,pkce_challenge,pkce_method,redirect_uri,expires_at)
              VALUES ('00000000-0000-4000-8000-000000000005','00000000-0000-4000-8000-000000000001','code-hash','challenge','S256','https://example.invalid',now()+interval '1 day');
            INSERT INTO auth_action_tokens(id,account_id,purpose,token_hash,expires_at)
              VALUES ('00000000-0000-4000-8000-000000000006','00000000-0000-4000-8000-000000000001','password_setup','action-hash',now()+interval '1 day');
        """)
        await connection.execute(retirement.read_text(encoding="utf-8-sig"))
        assert not await connection.fetchval("SELECT is_active FROM roles WHERE name='contractor'")
        assert await connection.fetchval("SELECT auth_status FROM accounts WHERE login='company'") == "disabled"
        assert await connection.fetchval("SELECT auth_status FROM accounts WHERE login='employee'") == "active"
        assert await connection.fetchval("SELECT count(*) FROM auth_sessions WHERE revoked_at IS NULL") == 1
        assert await connection.fetchval("SELECT count(*) FROM authorization_codes") == 0
        assert await connection.fetchval("SELECT count(*) FROM auth_action_tokens") == 0
        assert await connection.fetchval("SELECT count(*) FROM account_permission_grants") == 0
        assert await connection.fetchval("SELECT count(*) FROM role_permissions WHERE role_id=6") == 1
    finally:
        if connection is not None:
            await connection.close()
        await admin.execute(f'DROP DATABASE IF EXISTS "{name}"')
        await admin.close()
