from __future__ import annotations

import asyncio
from dataclasses import replace
from uuid import uuid4

import pytest
from sqlalchemy import func, select, text
from sqlalchemy.exc import IntegrityError

from app.core.uow import UnitOfWork
from app.domain.inbound_mail import InboundMailDelivery, resolve_routing_status
from app.models.orm_models import InboundEmailContent, InboundOfferEmail, Offer


@pytest.fixture
def uows(pg_sessions):
    return lambda: UnitOfWork(pg_sessions)


@pytest.fixture
def delivery():
    return InboundMailDelivery(mailbox_key=uuid4().hex, folder="INBOX", uidvalidity=5,
        imap_uid=10, sender_email="company@example.test", subject="Коммерческое предложение",
        raw_mime=b"Subject: offer\r\n\r\nHello", body_text="Здравствуйте", reply_text="Здравствуйте")


async def create_user(uow):
    user_id = uuid4().hex
    await uow.session.execute(text("INSERT INTO users(id,id_role,status) VALUES (:id,2,'active')"), {"id": user_id})
    return user_id


async def create_offer(uow):
    owner = await create_user(uow)
    request_id = uuid4().hex
    await uow.session.execute(text("INSERT INTO requests(id,id_user,deadline_at) VALUES (:id,:owner,now()+interval '1 day')"),
                              {"id": request_id, "owner": owner})
    offer = Offer(id_request=request_id, id_user=None)
    uow.session.add(offer)
    await uow.session.flush()
    return offer


@pytest.mark.asyncio
async def test_missing_message_id_still_stores_content_and_fixed_electorate(uows, delivery):
    async with uows() as uow:
        first = await create_user(uow)
        second = await create_user(uow)
        email_id, created = await uow.inbound_offer_emails.register_delivery(delivery, reviewers={first: {"unit_ids": [1]}})
        assert created
    async with uows() as uow:
        assert await uow.inbound_offer_emails.register_delivery(delivery, reviewers={second: {}}) == (email_id, False)
        assert [r.reviewer_user_id for r in await uow.inbound_offer_emails.list_reviewers(email_id)] == [first]
        item = await uow.inbound_offer_emails.get(email_id)
        assert item.message_id is None and item.offer_id is None and item.routing_status == "unassigned"
        content = await uow.inbound_offer_emails.get_content(email_id)
        assert content.raw_mime == delivery.raw_mime and content.body_text == "Здравствуйте"


@pytest.mark.asyncio
async def test_concurrent_delivery_registration_is_idempotent(uows, delivery):
    async def register():
        async with uows() as uow:
            result = await uow.inbound_offer_emails.register_delivery(delivery, reviewers={})
            await asyncio.sleep(0.03)
            return result
    results = await asyncio.gather(register(), register())
    assert results[0][0] == results[1][0]
    assert sorted(r[1] for r in results) == [False, True]


@pytest.mark.asyncio
async def test_same_message_id_can_identify_different_deliveries(uows, delivery):
    async with uows() as uow:
        a = await uow.inbound_offer_emails.register_delivery(replace(delivery, message_id="<shared@test>"), reviewers={})
        b = await uow.inbound_offer_emails.register_delivery(replace(delivery, imap_uid=11, message_id="<shared@test>"), reviewers={})
        assert a[0] != b[0]


@pytest.mark.asyncio
async def test_delivery_content_cannot_be_replaced_on_retry(uows, delivery):
    async with uows() as uow:
        email_id, _ = await uow.inbound_offer_emails.register_delivery(delivery, reviewers={})
    with pytest.raises(ValueError):
        async with uows() as uow:
            await uow.inbound_offer_emails.register_delivery(replace(delivery, raw_mime=b"changed"), reviewers={})
    async with uows() as uow:
        assert (await uow.inbound_offer_emails.get_content(email_id)).raw_mime == delivery.raw_mime


@pytest.mark.asyncio
async def test_content_and_cursor_rollback_together(uows, delivery):
    with pytest.raises(RuntimeError):
        async with uows() as uow:
            await uow.inbound_offer_emails.register_delivery(delivery, reviewers={})
            cursor = await uow.mailbox_sync.get_or_create_locked(mailbox_key=delivery.mailbox_key,
                folder=delivery.folder, uidvalidity=delivery.uidvalidity)
            cursor.last_registered_uid = delivery.imap_uid
            raise RuntimeError("abort before commit")
    async with uows() as uow:
        count = await uow.session.scalar(select(func.count()).select_from(InboundOfferEmail).where(
            InboundOfferEmail.mailbox_key == delivery.mailbox_key))
        assert count == 0
        cursor = await uow.mailbox_sync.get_or_create_locked(mailbox_key=delivery.mailbox_key,
            folder=delivery.folder, uidvalidity=delivery.uidvalidity)
        assert cursor.last_registered_uid == 0


@pytest.mark.asyncio
async def test_partial_votes_and_assignment_keep_source(uows, delivery):
    async with uows() as uow:
        a, b = await create_user(uow), await create_user(uow)
        email_id, _ = await uow.inbound_offer_emails.register_delivery(delivery, reviewers={a: {}, b: {}})
    async with uows() as uow:
        item = await uow.inbound_offer_emails.get(email_id, for_update=True)
        assert await uow.inbound_offer_emails.set_review_decision(email_id=email_id, reviewer_user_id=a, decision="spam")
        decisions = [r.decision for r in await uow.inbound_offer_emails.list_reviewers(email_id)]
        assert resolve_routing_status(offer_id=None, decisions=decisions) == "unassigned"
        await uow.inbound_offer_emails.set_review_decision(email_id=email_id, reviewer_user_id=b, decision="spam")
        decisions = [r.decision for r in await uow.inbound_offer_emails.list_reviewers(email_id)]
        item.routing_status = resolve_routing_status(offer_id=None, decisions=decisions)
        assert item.routing_status == "spam"
    async with uows() as uow:
        item = await uow.inbound_offer_emails.get(email_id, for_update=True)
        offer = await create_offer(uow)
        item.request_id, item.offer_id, item.routing_status = offer.id_request, offer.id, "assigned"
    async with uows() as uow:
        assert (await uow.inbound_offer_emails.get_content(email_id)).raw_mime == delivery.raw_mime
        assert (await uow.inbound_offer_emails.get(email_id)).routing_status == "assigned"
        assert len(await uow.inbound_offer_emails.list_reviewers(email_id)) == 2


@pytest.mark.asyncio
async def test_database_rejects_conflicting_offer_request_and_prevents_cascade_loss(uows, delivery):
    async with uows() as uow:
        first, second = await create_offer(uow), await create_offer(uow)
        email_id, _ = await uow.inbound_offer_emails.register_delivery(delivery, reviewers={})
        first_id, first_request, other_request = first.id, first.id_request, second.id_request
    with pytest.raises(IntegrityError):
        async with uows() as uow:
            item = await uow.inbound_offer_emails.get(email_id, for_update=True)
            item.offer_id, item.request_id, item.routing_status = first_id, other_request, "assigned"
    async with uows() as uow:
        item = await uow.inbound_offer_emails.get(email_id, for_update=True)
        item.offer_id, item.request_id, item.routing_status = first_id, first_request, "assigned"
    with pytest.raises(IntegrityError):
        async with uows() as uow:
            await uow.session.execute(text("DELETE FROM offers WHERE id=:id"), {"id": first_id})
    async with uows() as uow:
        assert await uow.session.get(InboundEmailContent, email_id) is not None


@pytest.mark.asyncio
async def test_legacy_importer_receipt_still_works(uows):
    message_id = f"<{uuid4().hex}@legacy.test>"
    async with uows() as uow:
        offer = await create_offer(uow)
        await uow.inbound_offer_emails.record(message_id=message_id, offer_id=offer.id,
            sender_email="company@example.test", body="Старый импорт")
    async with uows() as uow:
        assert await uow.inbound_offer_emails.exists(message_id)
        item = await uow.session.scalar(select(InboundOfferEmail).where(InboundOfferEmail.message_id == message_id))
        assert item.request_id == offer.id_request and item.routing_status == "assigned"
        assert (await uow.inbound_offer_emails.get_content(item.id)).body_text == "Старый импорт"


@pytest.mark.asyncio
async def test_mail_files_use_existing_metadata_and_survive_without_offer(uows, delivery):
    async with uows() as uow:
        email_id, _ = await uow.inbound_offer_emails.register_delivery(delivery, reviewers={})
        blob = await uow.files.create_storage_object(storage_bucket="test", storage_key=uuid4().hex,
            content_sha256=uuid4().hex, mime_type="application/pdf", size_bytes=3)
        file = await uow.files.create(storage_object_id=blob.id, original_name="КП.pdf")
        await uow.inbound_offer_emails.link_file(email_id=email_id, file_id=file.id)
        await uow.inbound_offer_emails.link_file(email_id=email_id, file_id=file.id)
        assert await uow.inbound_offer_emails.list_file_ids(email_id) == [file.id]
        assert await uow.files.count_links(file_id=file.id) == 1
        file_id = file.id
    with pytest.raises(IntegrityError):
        async with uows() as uow:
            await uow.files.delete_by_id(file_id=file_id)
