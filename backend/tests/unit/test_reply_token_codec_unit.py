import pytest

from app.infrastructure.email.reply_token_codec import ReplyTokenCodec


@pytest.mark.asyncio
async def test_parse_token_keeps_text_request_id() -> None:
    codec = ReplyTokenCodec(secret="reply-secret")

    token = await codec.create_token(request_id="333", user_id="contractor-1", ttl_seconds=300)
    claims = await codec.parse_token(token)

    assert claims.request_id == "333"
    assert isinstance(claims.request_id, str)
    assert claims.user_id == "contractor-1"


@pytest.mark.asyncio
async def test_request_scoped_code_has_no_fictitious_recipient_identity():
    from email.message import EmailMessage
    codec = ReplyTokenCodec(secret="reply-secret")
    token = await codec.create_request_token(request_id="request-1", ttl_seconds=300)
    claims = await codec.parse_token(token)
    assert claims.request_id == "request-1" and claims.user_id is None
    message = EmailMessage()
    message.set_content(f"Ответ\n> Исходное письмо: {token}")
    assert await codec.extract_request_ids(message) == {"request-1"}
