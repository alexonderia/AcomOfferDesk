import asyncio
from dataclasses import replace
from datetime import datetime
from decimal import Decimal
from email.message import EmailMessage
from types import SimpleNamespace
from uuid import uuid4

import pytest
import pytest_asyncio
from fastapi import FastAPI
from httpx import ASGITransport, AsyncClient
from sqlalchemy import select

from app.api.action_flags import OfferActionResolver
from app.core.config import settings
from app.core.uow import UnitOfWork
from app.domain.auth_context import CurrentUser
from app.domain.exceptions import Conflict, Forbidden, NotFound
from app.domain.inbound_mail import InboundMailDelivery
from app.domain.permissions import PermissionCodes as P
from app.infrastructure.email.reply_token_codec import ReplyTokenCodec
from app.models.orm_models import CompanyContact, InboundOfferEmail, Offer, Profile, Request, Unit, UnitMember, User
from app.services.inbound_mail_reception import InboundMailReceptionService
from app.services.offer_factory import build_offer_service
from app.services.file_download import FileDownloadService
from app.services.inbound_mail_review import InboundMailReviewService


@pytest_asyncio.fixture
async def routing(pg_sessions, monkeypatch):
    key, owner, contractor = uuid4().hex, uuid4().hex, uuid4().hex
    sender = f"{uuid4().hex}@company.test"
    monkeypatch.setattr(settings, "mailbox_key", key)
    monkeypatch.setattr(settings, "imap_mailbox", "INBOX")
    monkeypatch.setattr(settings, "reply_email_token_secret", "isolated-mail-routing-secret")
    uows = lambda: UnitOfWork(pg_sessions)
    async with uows() as uow:
        uow.session.add_all([User(id=owner, id_role=6, status="active"), User(id=contractor, id_role=3, status="active")])
        unit = Unit(name=uuid4().hex)
        uow.session.add(unit)
        await uow.session.flush()
        uow.session.add_all([UnitMember(id_unit=unit.id, id_user=owner), UnitMember(id_unit=unit.id, id_user=contractor),
            Profile(id=contractor, full_name="Контакт", mail=f"{uuid4().hex}@contact.test"),
            CompanyContact(id=contractor, company_name="Компания", inn=uuid4().hex, phone="", mail=sender)])
        request = Request(id=uuid4().hex, id_user=owner, deadline_at=datetime(2030, 1, 1))
        uow.session.add(request)
        await uow.session.flush()
        request_id = request.id
    codec = ReplyTokenCodec(secret=settings.reply_email_token_secret)
    actor = CurrentUser(user_id=owner, role_id=6, system_role="economist", status="active",
        iam_account_id=str(uuid4()), iam_session_id=str(uuid4()), permissions=frozenset({
            P.OFFERS_UPDATE, P.OFFERS_DETAILS_UPDATE, P.OFFERS_WORKSPACE_READ, P.REQUESTS_READ, P.REQUESTS_UPDATE, P.OFFERS_STATUS_UPDATE}))
    ctx = SimpleNamespace(uows=uows, key=key, owner=owner, contractor=contractor, request_id=request_id,
                          sender=sender, codec=codec, actor=actor, unit_id=unit.id)
    ctx.service = InboundMailReceptionService(uow_factory=uows)
    return ctx


async def register(ctx, *, uid, sender=None, request_id=None, token=None):
    if token is None:
        token = await ctx.codec.create_request_token(request_id=request_id or ctx.request_id, ttl_seconds=3600)
    message = EmailMessage()
    message["From"] = sender or ctx.sender
    message["Subject"] = "КП"
    message.set_content(f"Предложение\n\nКод: {token}")
    raw = message.as_bytes()
    async with ctx.uows() as uow:
        email_id, _ = await uow.inbound_offer_emails.register_delivery(InboundMailDelivery(
            mailbox_key=ctx.key, folder="INBOX", uidvalidity=1, imap_uid=uid,
            sender_email=(sender or ctx.sender).strip().lower(), subject="КП", raw_mime=raw), reviewers={})
        item = await uow.inbound_offer_emails.get(email_id)
        item.processing_status = "processed"
    return email_id


@pytest.mark.asyncio
async def test_company_and_contact_addresses_route_to_same_offer_and_personal_claim_is_ignored(routing):
    ctx = routing
    token = await ctx.codec.create_token(request_id=ctx.request_id, user_id="different-historic-recipient", ttl_seconds=3600)
    first = await register(ctx, uid=1, token=token)
    async with ctx.uows() as uow:
        contact = (await uow.profiles.get_by_id(ctx.contractor)).mail
    second = await register(ctx, uid=2, sender=contact.upper())
    assert await ctx.service.route_ready() == 2
    async with ctx.uows() as uow:
        a, b = await uow.inbound_offer_emails.get(first), await uow.inbound_offer_emails.get(second)
        assert a.offer_id == b.offer_id and a.routing_status == b.routing_status == "assigned"
        assert (await uow.offers.get_by_id(offer_id=a.offer_id)).id_user == ctx.contractor


@pytest.mark.asyncio
async def test_concurrent_unknown_replies_group_by_request_and_sender(routing):
    ctx = routing
    sender = f"{uuid4().hex}@unknown.test"
    ids = [await register(ctx, uid=uid, sender=sender) for uid in [1, 2]]
    await asyncio.gather(ctx.service.route_ready(limit=1), ctx.service.route_ready(limit=1))
    async with ctx.uows() as uow:
        a, b = [await uow.inbound_offer_emails.get(email_id) for email_id in ids]
        assert a.offer_id == b.offer_id and a.offer_id is not None
        assert (await uow.offers.get_by_id(offer_id=a.offer_id)).id_user is None
        assert a.routing_reason == "contractor_not_found"
        before = a.offer_id
    assert await ctx.service.route_ready() == 0
    async with ctx.uows() as uow:
        assert (await uow.inbound_offer_emails.get(ids[0])).offer_id == before


@pytest.mark.asyncio
async def test_different_unknown_sender_does_not_join_another_unknown_offer(routing):
    ctx = routing
    first = await register(ctx, uid=1, sender=f"{uuid4().hex}@unknown.test")
    second = await register(ctx, uid=2, sender=f"{uuid4().hex}@unknown.test")
    await ctx.service.route_ready()
    async with ctx.uows() as uow:
        assert (await uow.inbound_offer_emails.get(first)).offer_id != (await uow.inbound_offer_emails.get(second)).offer_id


@pytest.mark.asyncio
async def test_concurrent_known_replies_do_not_create_duplicate_offers(routing):
    ctx = routing
    ids = [await register(ctx, uid=uid) for uid in [1, 2]]
    await asyncio.gather(ctx.service.route_ready(limit=1), ctx.service.route_ready(limit=1))
    async with ctx.uows() as uow:
        assert len({(await uow.inbound_offer_emails.get(i)).offer_id for i in ids}) == 1
        offers = await uow.offers.list_by_request(request_id=ctx.request_id)
        assert len(offers) == 1


@pytest.mark.asyncio
async def test_invalid_or_ambiguous_request_codes_stay_unassigned(routing):
    ctx = routing
    first = await register(ctx, uid=1, token="invalid-code")
    a = await ctx.codec.create_request_token(request_id=ctx.request_id, ttl_seconds=3600)
    b = await ctx.codec.create_request_token(request_id="another-request", ttl_seconds=3600)
    second = await register(ctx, uid=2, token=f"{a}\n{b}")
    assert await ctx.service.route_ready() == 0
    async with ctx.uows() as uow:
        assert (await uow.inbound_offer_emails.get(first)).routing_reason == "request_code_missing_or_invalid"
        assert (await uow.inbound_offer_emails.get(second)).routing_reason == "ambiguous_request_codes"
        assert await uow.offers.list_by_request(request_id=ctx.request_id) == []


@pytest.mark.asyncio
@pytest.mark.parametrize("blocked", ["closed", "cancelled", "hidden", "inactive", "outside-root", "operator"])
async def test_auto_routing_preserves_lifecycle_and_access_policies(routing, blocked):
    ctx = routing
    async with ctx.uows() as uow:
        if blocked in {"closed", "cancelled"}:
            (await uow.requests.get_by_id(request_id=ctx.request_id)).status = blocked
        elif blocked == "hidden":
            await uow.requests.hide_from_contractors(request_id=ctx.request_id, contractor_user_ids=[ctx.contractor])
        elif blocked == "inactive":
            (await uow.users.get_by_id(ctx.contractor)).status = "inactive"
        elif blocked == "outside-root":
            member = await uow.units.get_member(unit_id=ctx.unit_id, user_id=ctx.contractor)
            member.is_active = False
        else:
            (await uow.users.get_by_id(ctx.owner)).id_role = 7
    email_id = await register(ctx, uid=1)
    assert await ctx.service.route_ready() == 0
    async with ctx.uows() as uow:
        item = await uow.inbound_offer_emails.get(email_id)
        assert item.offer_id is None and item.routing_status == "unassigned" and item.request_id == ctx.request_id
        assert item.routing_reason is not None
        assert (await uow.inbound_offer_emails.get_content(email_id)).raw_mime


@pytest.mark.asyncio
async def test_unknown_offer_is_readable_and_cannot_be_accepted(routing):
    ctx = routing
    email_id = await register(ctx, uid=1, sender=f"{uuid4().hex}@unknown.test")
    await ctx.service.route_ready()
    async with ctx.uows() as uow:
        offer_id = (await uow.inbound_offer_emails.get(email_id)).offer_id
        workspace = await build_offer_service(uow).get_workspace(current_user=ctx.actor, offer_id=offer_id)
        assert workspace.contractor is None and len(workspace.offers) == 1
        actions = (await OfferActionResolver(offers=uow.offers, requests=uow.requests, users=uow.users)
                   .resolve_workspace_context(current_user=ctx.actor, offer_id=offer_id)).offer_actions
        assert actions.can_assign_contractor and not actions.can_accept
    with pytest.raises(Conflict):
        async with ctx.uows() as uow:
            await build_offer_service(uow).update_status(current_user=ctx.actor, offer_id=offer_id, status="accepted")


@pytest.mark.asyncio
async def test_only_responsible_assigns_contractor_and_merge_preserves_target_amount_and_source(routing):
    ctx = routing
    known = await register(ctx, uid=1)
    unknown = await register(ctx, uid=2, sender=f"{uuid4().hex}@unknown.test")
    await ctx.service.route_ready()
    async with ctx.uows() as uow:
        target_id = (await uow.inbound_offer_emails.get(known)).offer_id
        source_id = (await uow.inbound_offer_emails.get(unknown)).offer_id
        target, source = await uow.offers.get_by_id(offer_id=target_id), await uow.offers.get_by_id(offer_id=source_id)
        target.offer_amount, source.offer_amount = Decimal("200"), Decimal("100")
        target.status = "accepted"
    with pytest.raises(Forbidden):
        async with ctx.uows() as uow:
            await build_offer_service(uow).assign_contractor(current_user=replace(ctx.actor, user_id="someone-else"),
                offer_id=source_id, contractor_user_id=ctx.contractor)
    async with ctx.uows() as uow:
        assert await build_offer_service(uow).assign_contractor(current_user=ctx.actor, offer_id=source_id,
            contractor_user_id=ctx.contractor) == (target_id, True)
    async with ctx.uows() as uow:
        assert (await uow.inbound_offer_emails.get(unknown)).offer_id == target_id
        source, target = await uow.offers.get_by_id(offer_id=source_id), await uow.offers.get_by_id(offer_id=target_id)
        assert source.status == "deleted" and source.offer_amount == Decimal("100")
        assert target.status == "accepted" and target.offer_amount == Decimal("200")
        assert len(await uow.inbound_offer_emails.list_for_offer(target_id)) == 2
        assert await build_offer_service(uow).assign_contractor(current_user=ctx.actor, offer_id=source_id,
            contractor_user_id=ctx.contractor) == (target_id, True)


@pytest.mark.asyncio
async def test_email_read_requires_workspace_scope_and_actual_offer_binding(routing):
    ctx = routing
    email_id = await register(ctx, uid=1)
    await ctx.service.route_ready()
    async with ctx.uows() as uow:
        offer_id = (await uow.inbound_offer_emails.get(email_id)).offer_id
        summaries, more = await build_offer_service(uow).list_emails(current_user=ctx.actor, offer_id=offer_id)
        assert summaries[0].id == email_id and not more
        assert not hasattr(summaries[0], "raw_mime")
    with pytest.raises(Forbidden):
        async with ctx.uows() as uow:
            await build_offer_service(uow).list_emails(current_user=replace(ctx.actor, permissions=frozenset()), offer_id=offer_id)


@pytest.mark.asyncio
async def test_ambiguous_address_never_selects_arbitrary_contractor(routing):
    ctx = routing
    async with ctx.uows() as uow:
        other = User(id=uuid4().hex, id_role=3, status="active")
        uow.session.add(other)
        await uow.session.flush()
        uow.session.add(Profile(id=other.id, full_name="Другой контакт", mail=ctx.sender))
    email_id = await register(ctx, uid=1)
    await ctx.service.route_ready()
    async with ctx.uows() as uow:
        item = await uow.inbound_offer_emails.get(email_id)
        assert item.routing_reason == "contractor_ambiguous" and item.offer_id is not None
        assert (await uow.offers.get_by_id(offer_id=item.offer_id)).id_user is None


@pytest.mark.asyncio
async def test_original_email_file_survives_offer_removal_and_can_be_downloaded_in_scope(routing):
    ctx = routing
    email_id = await register(ctx, uid=1, sender=f"{uuid4().hex}@unknown.test")
    async with ctx.uows() as uow:
        blob = await uow.files.create_storage_object(storage_bucket="test", storage_key=uuid4().hex,
            content_sha256=uuid4().hex, mime_type="application/pdf", size_bytes=1)
        file = await uow.files.create(storage_object_id=blob.id, original_name="Исходное КП.pdf")
        await uow.inbound_offer_emails.link_file(email_id=email_id, file_id=file.id)
        file_id = file.id
    await ctx.service.route_ready()
    async with ctx.uows() as uow:
        source_id = (await uow.inbound_offer_emails.get(email_id)).offer_id
        assert [item.id for item in await uow.offers.list_offer_files(offer_id=source_id)] == [file_id]
        await build_offer_service(uow).remove_file(current_user=ctx.actor, offer_id=source_id, file_id=file_id)
    async with ctx.uows() as uow:
        assert await uow.offers.list_offer_files(offer_id=source_id) == []
        assert await uow.inbound_offer_emails.list_file_ids(email_id) == [file_id]
        download_actor = replace(ctx.actor, permissions=ctx.actor.permissions | {P.FILES_DOWNLOAD})
        assert (await FileDownloadService(uow, lambda: None).authorize(current_user=download_actor, file_id=file_id)).id == file_id


@pytest.mark.asyncio
async def test_assignment_without_merge_is_idempotent_and_disables_assignment_action(routing):
    ctx = routing
    email_id = await register(ctx, uid=1, sender=f"{uuid4().hex}@unknown.test")
    await ctx.service.route_ready()
    async with ctx.uows() as uow:
        offer_id = (await uow.inbound_offer_emails.get(email_id)).offer_id
        assert await build_offer_service(uow).assign_contractor(current_user=ctx.actor, offer_id=offer_id,
            contractor_user_id=ctx.contractor) == (offer_id, False)
    async with ctx.uows() as uow:
        service = build_offer_service(uow)
        assert await service.assign_contractor(current_user=ctx.actor, offer_id=offer_id,
            contractor_user_id=ctx.contractor) == (offer_id, False)
        workspace = await service.get_workspace(current_user=ctx.actor, offer_id=offer_id)
        assert workspace.contractor.user_id == ctx.contractor
        actions = (await OfferActionResolver(offers=uow.offers, requests=uow.requests, users=uow.users)
            .resolve_workspace_context(current_user=ctx.actor, offer_id=offer_id)).offer_actions
        assert not actions.can_assign_contractor


@pytest.mark.asyncio
async def test_autoreply_with_valid_code_is_kept_without_creating_offer(routing):
    ctx = routing
    email_id = await register(ctx, uid=1)
    async with ctx.uows() as uow:
        content = await uow.inbound_offer_emails.get_content(email_id)
        content.raw_mime = b"Auto-Submitted: auto-replied\r\n" + content.raw_mime
    assert await ctx.service.route_ready() == 0
    async with ctx.uows() as uow:
        item = await uow.inbound_offer_emails.get(email_id)
        assert item.offer_id is None and item.routing_reason == "automatic_reply_or_delivery_report"


@pytest.mark.asyncio
@pytest.mark.parametrize("merge", [False, True])
async def test_sender_binding_survives_manual_assignment_and_merge(routing, merge):
    ctx = routing
    sender = f"{uuid4().hex}@unknown.test"
    if merge:
        await register(ctx, uid=1)
    original = await register(ctx, uid=2, sender=sender)
    await ctx.service.route_ready()
    async with ctx.uows() as uow:
        source_id = (await uow.inbound_offer_emails.get(original)).offer_id
        target_id, merged = await build_offer_service(uow).assign_contractor(current_user=ctx.actor,
            offer_id=source_id, contractor_user_id=ctx.contractor)
        assert merged is merge
    subsequent = await register(ctx, uid=3, sender=sender.upper())
    assert await ctx.service.route_ready() == 1
    async with ctx.uows() as uow:
        a, b = await uow.inbound_offer_emails.get(original), await uow.inbound_offer_emails.get(subsequent)
        assert a.offer_id == b.offer_id == target_id
        assert a.routing_reason is b.routing_reason is None
        assert len([o for o in await uow.offers.list_by_request(request_id=ctx.request_id) if o.status != "deleted"]) == 1
        assert not await uow.profiles.find_contractors_by_sender_email(email=sender, contractor_role_id=3)


@pytest.mark.asyncio
async def test_inbound_offer_http_contract_serializes_nullable_workspace_options_and_emails(routing):
    from app.api.dependencies import get_current_user, get_uow
    from app.api.v1.offers import router

    ctx = routing
    email_id = await register(ctx, uid=1, sender=f"{uuid4().hex}@unknown.test")
    await ctx.service.route_ready()
    async with ctx.uows() as uow:
        offer_id = (await uow.inbound_offer_emails.get(email_id)).offer_id
    app = FastAPI()
    app.include_router(router)
    app.dependency_overrides[get_current_user] = lambda: ctx.actor
    app.dependency_overrides[get_uow] = ctx.uows
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://isolated.test") as client:
        response = await client.get(f"/offers/{offer_id}/workspace")
        assert response.status_code == 200
        assert response.json()["data"]["contractor"] is None
        assert response.json()["data"]["offer"]["actions"]["can_assign_contractor"] is True
        response = await client.get(f"/offers/{offer_id}/emails")
        assert response.status_code == 200 and response.json()["items"][0]["id"] == email_id
        assert "body" not in response.json()["items"][0]
        response = await client.get(f"/offers/{offer_id}/emails/{email_id}")
        assert response.status_code == 200 and set(response.json()) == {"body", "files"}
        response = await client.get(f"/offers/{offer_id}/contractor-options")
        assert response.status_code == 200
        assert response.json()["data"]["items"][0]["user_id"] == ctx.contractor
        response = await client.patch(f"/offers/{offer_id}/contractor", json={"contractor_user_id": ctx.contractor})
        assert response.status_code == 200
        assert response.json() == {"offer_id": offer_id, "merged_from_offer_id": None}


@pytest.mark.asyncio
async def test_sender_binding_is_request_scoped_and_mail_read_checks_both_resource_and_binding(routing):
    ctx = routing
    sender = f"{uuid4().hex}@unknown.test"
    first = await register(ctx, uid=1, sender=sender)
    await ctx.service.route_ready()
    async with ctx.uows() as uow:
        first_offer_id = (await uow.inbound_offer_emails.get(first)).offer_id
        await build_offer_service(uow).assign_contractor(current_user=ctx.actor,
            offer_id=first_offer_id, contractor_user_id=ctx.contractor)
        other_request = Request(id=uuid4().hex, id_user=ctx.owner, deadline_at=datetime(2030, 1, 1))
        uow.session.add(other_request)
        await uow.session.flush()
        other_request_id = other_request.id
    second = await register(ctx, uid=2, sender=sender, request_id=other_request_id)
    await ctx.service.route_ready()
    async with ctx.uows() as uow:
        second_offer_id = (await uow.inbound_offer_emails.get(second)).offer_id
        assert first_offer_id != second_offer_id
        assert (await uow.offers.get_by_id(offer_id=second_offer_id)).id_user is None
    with pytest.raises(NotFound):
        async with ctx.uows() as uow:
            await build_offer_service(uow).get_email(current_user=ctx.actor, offer_id=first_offer_id, email_id=second)
    with pytest.raises(Forbidden):
        async with ctx.uows() as uow:
            await build_offer_service(uow).list_emails(current_user=replace(ctx.actor, user_id=uuid4().hex), offer_id=first_offer_id)


@pytest.mark.asyncio
async def test_assignment_during_routing_retries_with_the_new_binding(routing, monkeypatch):
    from app.repositories.offers import OfferRepository

    ctx = routing
    sender = f"{uuid4().hex}@unknown.test"
    original_email = await register(ctx, uid=1, sender=sender)
    await ctx.service.route_ready()
    async with ctx.uows() as uow:
        offer_id = (await uow.inbound_offer_emails.get(original_email)).offer_id
    subsequent = await register(ctx, uid=2, sender=sender)
    original_lookup = OfferRepository.get_sender_offer
    changed = False

    async def assign_after_first_lookup(repo, **kwargs):
        nonlocal changed
        result = await original_lookup(repo, **kwargs)
        if not changed:
            changed = True
            async with ctx.uows() as uow:
                await build_offer_service(uow).assign_contractor(current_user=ctx.actor,
                    offer_id=offer_id, contractor_user_id=ctx.contractor)
        return result

    monkeypatch.setattr(OfferRepository, "get_sender_offer", assign_after_first_lookup)
    assert await ctx.service.route_ready(limit=1) == 0
    async with ctx.uows() as uow:
        item = await uow.inbound_offer_emails.get(subsequent)
        assert item.offer_id is None and item.attempts == 1 and item.routing_reason is None
        item.next_attempt_at = None
    assert await ctx.service.route_ready(limit=1) == 1
    async with ctx.uows() as uow:
        assert (await uow.inbound_offer_emails.get(subsequent)).offer_id == offer_id
        assert len(await uow.offers.list_by_request(request_id=ctx.request_id)) == 1


@pytest_asyncio.fixture
async def review_ctx(routing):
    ctx = routing
    admin_ids = [uuid4().hex for _ in range(3)]
    super_id = uuid4().hex
    async with ctx.uows() as uow:
        uow.session.add_all([User(id=user_id, id_role=2, status="active") for user_id in admin_ids])
        uow.session.add(User(id=super_id, id_role=1, status="active"))
        await uow.session.flush()
        uow.session.add_all([UnitMember(id_unit=ctx.unit_id, id_user=user_id) for user_id in admin_ids])
    permissions = frozenset({P.INBOUND_MAIL_READ, P.INBOUND_MAIL_CLASSIFY, P.FILES_DOWNLOAD})
    ctx.admins = [replace(ctx.actor, user_id=user_id, role_id=2, system_role="admin", permissions=permissions) for user_id in admin_ids]
    ctx.superadmin = replace(ctx.actor, user_id=super_id, role_id=1, system_role="superadmin", permissions=permissions)
    async with ctx.uows() as uow:
        email_id, _ = await uow.inbound_offer_emails.register_delivery(InboundMailDelivery(
            mailbox_key=ctx.key, folder="INBOX", uidvalidity=1, imap_uid=1,
            sender_email=f"{uuid4().hex}@unknown.test", subject="Без кода", raw_mime=b"Subject: unknown\r\n\r\nbody"),
            reviewers={user_id: {"unit_ids": [ctx.unit_id]} for user_id in admin_ids[:2]})
        item = await uow.inbound_offer_emails.get(email_id)
        item.processing_status, item.routing_reason, item.body = "processed", "request_code_missing_or_invalid", "Текст письма"
    ctx.email_id = email_id
    return ctx


@pytest.mark.asyncio
async def test_personal_spam_unanimity_and_superadmin_without_required_vote(review_ctx):
    ctx = review_ctx
    async with ctx.uows() as uow:
        result = await InboundMailReviewService(uow).mark_spam(current_user=ctx.admins[0], email_id=ctx.email_id)
        assert result["routing_status"] == "unassigned" and result["review"]["spam"] == 1
    async with ctx.uows() as uow:
        service = InboundMailReviewService(uow)
        assert ctx.email_id not in [i["id"] for i in (await service.list(current_user=ctx.admins[0]))["items"]]
        assert ctx.email_id in [i["id"] for i in (await service.list(current_user=ctx.admins[1]))["items"]]
        assert ctx.email_id in [i["id"] for i in (await service.list(current_user=ctx.superadmin))["items"]]
        result = await service.mark_spam(current_user=ctx.admins[1], email_id=ctx.email_id)
        assert result["routing_status"] == "spam" and result["review"]["total"] == 2
    async with ctx.uows() as uow:
        service = InboundMailReviewService(uow)
        assert ctx.email_id in [i["id"] for i in (await service.list(current_user=ctx.superadmin, view="spam"))["items"]]
        assert (await uow.inbound_offer_emails.get_content(ctx.email_id)).raw_mime
        assert len(await uow.inbound_offer_emails.list_reviewers(ctx.email_id)) == 2


@pytest.mark.asyncio
@pytest.mark.parametrize("actor_kind", ["new_admin", "superadmin", "grant_to_economist", "no_permission", "inactive", "no_unit"])
async def test_review_requires_verified_role_permission_membership_and_fixed_electorate(review_ctx, actor_kind):
    ctx = review_ctx
    actor = ctx.admins[0]
    if actor_kind == "new_admin": actor = ctx.admins[2]
    elif actor_kind == "superadmin": actor = ctx.superadmin
    elif actor_kind == "grant_to_economist": actor = replace(ctx.actor, permissions=actor.permissions)
    elif actor_kind == "no_permission": actor = replace(actor, permissions=frozenset())
    elif actor_kind == "inactive": actor = replace(actor, status="inactive")
    else:
        async with ctx.uows() as uow:
            (await uow.units.get_member(unit_id=ctx.unit_id, user_id=actor.user_id)).is_active = False
    with pytest.raises(Forbidden):
        async with ctx.uows() as uow:
            await InboundMailReviewService(uow).mark_spam(current_user=actor, email_id=ctx.email_id)
    async with ctx.uows() as uow:
        assert (await uow.inbound_offer_emails.get(ctx.email_id)).routing_status == "unassigned"


@pytest.mark.asyncio
async def test_assignment_removes_mail_for_everyone_preserves_votes_and_late_spam_cannot_restore(review_ctx):
    ctx = review_ctx
    async with ctx.uows() as uow:
        await InboundMailReviewService(uow).mark_spam(current_user=ctx.admins[0], email_id=ctx.email_id)
    async with ctx.uows() as uow:
        result = await InboundMailReviewService(uow).assign(current_user=ctx.admins[1], email_id=ctx.email_id, request_id=ctx.request_id)
        assert result["offer_id"]
    with pytest.raises(Conflict):
        async with ctx.uows() as uow:
            await InboundMailReviewService(uow).mark_spam(current_user=ctx.admins[1], email_id=ctx.email_id)
    async with ctx.uows() as uow:
        item = await uow.inbound_offer_emails.get(ctx.email_id)
        assert item.routing_status == "assigned" and item.assigned_by == ctx.admins[1].user_id and item.assignment_method == "manual"
        assert (await uow.offers.get_by_id(offer_id=item.offer_id)).id_user is None
        assert [r.decision for r in await uow.inbound_offer_emails.list_reviewers(ctx.email_id)].count("spam") == 1
        for actor in [*ctx.admins, ctx.superadmin]:
            assert ctx.email_id not in [i["id"] for i in (await InboundMailReviewService(uow).list(current_user=actor, view="all"))["items"]]


@pytest.mark.asyncio
async def test_admin_cannot_assign_other_department_superadmin_can_and_files_follow_scope(review_ctx):
    ctx = review_ctx
    async with ctx.uows() as uow:
        other_owner = User(id=uuid4().hex, id_role=6, status="active")
        uow.session.add(other_owner)
        await uow.session.flush()
        other = Request(id=uuid4().hex, id_user=other_owner.id, deadline_at=datetime(2030, 1, 1))
        uow.session.add(other)
        blob = await uow.files.create_storage_object(storage_bucket="test", storage_key=uuid4().hex,
            content_sha256=uuid4().hex, mime_type="text/plain", size_bytes=1)
        file = await uow.files.create(storage_object_id=blob.id, original_name="КП.txt")
        await uow.inbound_offer_emails.link_file(email_id=ctx.email_id, file_id=file.id)
        other_id, file_id = other.id, file.id
    async with ctx.uows() as uow:
        options = await InboundMailReviewService(uow).request_options(current_user=ctx.admins[0])
        assert ctx.request_id in [i["request_id"] for i in options] and other_id not in [i["request_id"] for i in options]
        assert (await FileDownloadService(uow, lambda: None).authorize(current_user=ctx.admins[0], file_id=file_id)).id == file_id
    with pytest.raises(Forbidden):
        async with ctx.uows() as uow:
            await InboundMailReviewService(uow).assign(current_user=ctx.admins[0], email_id=ctx.email_id, request_id=other_id)
    async with ctx.uows() as uow:
        assigned = await InboundMailReviewService(uow).assign(current_user=ctx.superadmin, email_id=ctx.email_id, request_id=other_id)
        assert await uow.offers.is_file_linked(offer_id=assigned["offer_id"], file_id=file_id)
    with pytest.raises(Forbidden):
        async with ctx.uows() as uow:
            await FileDownloadService(uow, lambda: None).authorize(current_user=ctx.admins[0], file_id=file_id)


@pytest.mark.asyncio
async def test_concurrent_assignment_and_vote_never_leave_assigned_mail_in_spam(review_ctx):
    ctx = review_ctx
    async def assign():
        async with ctx.uows() as uow:
            return await InboundMailReviewService(uow).assign(current_user=ctx.admins[0], email_id=ctx.email_id, request_id=ctx.request_id)
    async def vote():
        try:
            async with ctx.uows() as uow:
                await InboundMailReviewService(uow).mark_spam(current_user=ctx.admins[1], email_id=ctx.email_id)
        except Conflict:
            pass
    await asyncio.gather(assign(), vote())
    async with ctx.uows() as uow:
        item = await uow.inbound_offer_emails.get(ctx.email_id)
        assert item.routing_status == "assigned" and item.request_id == ctx.request_id and item.offer_id is not None
