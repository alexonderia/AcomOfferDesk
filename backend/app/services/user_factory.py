from app.services.user_status import UserStatusService


def build_user_status_service(uow) -> UserStatusService:
    return UserStatusService(
        users=uow.users,
        profiles=uow.profiles,
        user_auth_accounts=uow.user_auth_accounts,
        user_contact_channels=uow.user_contact_channels,
        units=getattr(uow, "units", None),
        requests=uow.requests,
        offers=uow.offers,
        after_commit_hook_registrar=getattr(uow, "add_after_commit_hook", None),
        process_event_recorder=getattr(uow, "record_process_event", None),
    )
