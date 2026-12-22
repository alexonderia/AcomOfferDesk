from app.services.notifications import NotificationService


def build_notification_service(uow) -> NotificationService | None:
    if getattr(uow, "notifications", None) is None:
        return None
    return NotificationService(
        uow.notifications,
        after_commit_hook_registrar=getattr(uow, "add_after_commit_hook", None),
    )
