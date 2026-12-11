"""Private service API. Never mounted below the gateway's public /api prefix."""
import hmac

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from pydantic import BaseModel, Field

from app.core.config import settings
from app.services.inbound_mail_reception import InboundMailReceptionService


async def require_mail_receiver(request: Request):
    expected = settings.mail_receiver_service_token
    supplied = request.headers.get("X-Acom-Mail-Token", "")
    if not settings.mail_receiver_enabled or len(expected) < 32 or not hmac.compare_digest(expected.encode(), supplied.encode()):
        raise HTTPException(status_code=403, detail="Служебный доступ к приёму почты запрещён")


router = APIRouter(prefix="/internal/mail", dependencies=[Depends(require_mail_receiver)], include_in_schema=False)


class MailboxLease(BaseModel):
    mailbox_key: str = Field(min_length=1, max_length=100)
    folder: str = Field(min_length=1, max_length=255)
    uidvalidity: int = Field(gt=0)
    owner: str = Field(min_length=1, max_length=64)


def get_mail_reception_service():
    return InboundMailReceptionService()


@router.post("/lease")
async def lease(payload: MailboxLease, service=Depends(get_mail_reception_service)):
    return await service.lease(**payload.model_dump())


@router.post("/receive")
async def receive(request: Request, mailbox_key: str = Query(min_length=1, max_length=100),
                  folder: str = Query(min_length=1, max_length=255), uidvalidity: int = Query(gt=0),
                  imap_uid: int = Query(gt=0), owner: str = Query(min_length=1, max_length=64),
                  service=Depends(get_mail_reception_service)):
    data = bytearray()
    async for chunk in request.stream():
        if len(data) + len(chunk) > settings.mail_max_message_bytes:
            raise HTTPException(status_code=413, detail="Письмо превышает допустимый размер")
        data.extend(chunk)
    return await service.receive(mailbox_key=mailbox_key, folder=folder, uidvalidity=uidvalidity,
                                 imap_uid=imap_uid, owner=owner, raw=bytes(data))


@router.post("/complete")
async def complete(payload: MailboxLease, service=Depends(get_mail_reception_service)):
    return await service.complete(**payload.model_dump())


@router.post("/process-pending")
async def prepare_pending(service=Depends(get_mail_reception_service)):
    return await service.prepare_pending()
