from app.core.uow import UnitOfWork
from app.services.files import FileService
from app.services.offers import OfferService
from app.services.notification_factory import build_notification_service


def build_offer_service(uow: UnitOfWork, *, file_service: FileService | None = None) -> OfferService:
    assert uow.requests is not None
    assert uow.offers is not None
    assert uow.files is not None
    assert uow.profiles is not None
    assert uow.company_contacts is not None
    assert uow.users is not None
    assert uow.units is not None
    notifications_repo = getattr(uow, "notifications", None)
    after_commit_hook_registrar = getattr(uow, "add_after_commit_hook", None)
    return OfferService(
        uow.requests,
        uow.offers,
        uow.files,
        uow.profiles,
        uow.company_contacts,
        uow.users,
        uow.units,
        file_service=file_service,
        notifications=(build_notification_service(uow) if notifications_repo is not None else None),
        after_commit_hook_registrar=after_commit_hook_registrar,
        process_event_recorder=getattr(uow, "record_process_event", None),
        inbound_emails=getattr(uow, "inbound_offer_emails", None),
    )
