"""Administrator classification of durable incoming mail."""
from datetime import datetime, timezone

from app.domain.auth_context import CurrentUser
from app.domain.authorization import has_permission, require_permission
from app.domain.exceptions import Conflict, Forbidden, NotFound
from app.domain.inbound_mail import resolve_routing_status
from app.domain.permissions import PermissionCodes as P
from app.services.department_scope import DepartmentScopeService
from app.services.process_request_reply_use_case import ProcessRequestReplyUseCase


REASON_LABELS = {
    "automatic_reply_or_delivery_report": "Автоматический ответ или уведомление о доставке",
    "reply_code_not_configured": "Распознавание кода заявки не настроено",
    "ambiguous_request_codes": "Найдены коды разных заявок",
    "request_code_missing_or_invalid": "Код заявки отсутствует, недействителен или истёк",
    "request_not_found": "Заявка не найдена",
    "request_not_editable": "Заявка закрыта или отменена",
    "request_not_published": "Заявка ещё не передана ответственному",
    "contractor_not_eligible": "Контрагент неактивен или недоступен для заявки",
}


class InboundMailReviewService:
    def __init__(self, uow):
        self.uow = uow
        self.repo = uow.inbound_offer_emails
        self.scope = DepartmentScopeService(uow.users)

    async def ensure_access(self, current_user: CurrentUser, *, classify=False):
        require_permission(current_user, P.INBOUND_MAIL_READ, message="Нет доступа к входящим письмам")
        if current_user.system_role not in {"admin", "superadmin"}:
            raise Forbidden("Входящие письма доступны администраторам подразделений и суперадминистратору")
        if current_user.system_role == "admin" and not await self.scope.user_has_active_unit_membership(user_id=current_user.user_id):
            raise Forbidden("Для разбора писем необходимо действующее подразделение")
        if classify:
            require_permission(current_user, P.INBOUND_MAIL_CLASSIFY, message="Нет права распределять входящие письма")

    def _summary(self, current_user, item, reviewers):
        mine = next((row.decision for row in reviewers if row.reviewer_user_id == current_user.user_id), None)
        votes = sum(row.decision == "spam" for row in reviewers)
        can_classify = has_permission(current_user, P.INBOUND_MAIL_CLASSIFY)
        return dict(id=item.id, subject=item.subject, sender_email=item.sender_email, received_at=item.received_at,
            routing_status=item.routing_status, processing_status=item.processing_status,
            reason_label=REASON_LABELS.get(item.routing_reason, "Требуется ручное распределение"),
            review=dict(total=len(reviewers), spam=votes, pending=len(reviewers) - votes, my_decision=mine),
            actions=dict(can_assign=can_classify and item.processing_status == "processed",
                can_mark_spam=can_classify and current_user.system_role == "admin" and mine == "pending"))

    async def list(self, *, current_user, view="pending", before_id=0):
        await self.ensure_access(current_user)
        rows = await self.repo.list_holding(reviewer_user_id=current_user.user_id,
            superadmin=current_user.system_role == "superadmin", view=view, before_id=before_id)
        grouped = {item.id: [] for item in rows[:50]}
        for reviewer in await self.repo.list_reviewers_for_emails(list(grouped)):
            grouped[reviewer.email_id].append(reviewer)
        return dict(items=[self._summary(current_user, item, grouped[item.id]) for item in rows[:50]], has_more=len(rows) > 50)

    async def _load(self, email_id, *, locked=False):
        item = await self.repo.get(email_id, for_update=locked)
        if item is None:
            raise NotFound("Письмо не найдено")
        if item.offer_id is not None or item.routing_status == "assigned":
            raise Conflict("Письмо уже распределено. Обновите список")
        return item

    async def detail(self, *, current_user, email_id):
        await self.ensure_access(current_user)
        item = await self._load(email_id)
        result = self._summary(current_user, item, await self.repo.list_reviewers(email_id))
        files = []
        for file_id in await self.repo.list_file_ids(email_id):
            file = await self.uow.files.get_by_id(file_id)
            if file is not None:
                files.append(dict(id=file.id, path=file.path, name=file.name, download_url=f"/api/v1/files/{file.id}/download"))
        return dict(**result, body=item.body, files=files)

    async def mark_spam(self, *, current_user, email_id):
        await self.ensure_access(current_user, classify=True)
        if current_user.system_role != "admin":
            raise Forbidden("Суперадминистратор распределяет письма, но не входит в обязательное голосование")
        item = await self._load(email_id, locked=True)
        reviewers = await self.repo.list_reviewers(email_id)
        mine = next((row for row in reviewers if row.reviewer_user_id == current_user.user_id), None)
        if mine is None:
            raise Forbidden("Вы не входите в зафиксированный состав голосующих по этому письму")
        if mine.decision != "spam":
            await self.repo.set_review_decision(email_id=email_id, reviewer_user_id=current_user.user_id, decision="spam")
            mine.decision = "spam"
        item.routing_status = resolve_routing_status(offer_id=None, decisions=[row.decision for row in reviewers])
        item.updated_at = datetime.now(timezone.utc)
        return self._summary(current_user, item, reviewers)

    async def _owner_ids(self, current_user):
        if current_user.system_role == "superadmin":
            return None
        return await self.scope.resolve_department_owner_ids_for_current_user(current_user=current_user)

    async def request_options(self, *, current_user, search=""):
        await self.ensure_access(current_user, classify=True)
        rows = await self.uow.requests.list_mail_assignment_options(owner_ids=await self._owner_ids(current_user), search=search)
        return [dict(request_id=row.id, description=row.description) for row in rows]

    async def _ensure_request_scope(self, current_user, request_id):
        request = await self.uow.requests.get_by_id(request_id=request_id)
        if request is None:
            raise NotFound("Заявка не найдена")
        owners = await self._owner_ids(current_user)
        if owners is not None and request.id_user not in owners:
            raise Forbidden("Заявка находится вне доступных подразделений")

    async def assign(self, *, current_user, email_id, request_id):
        await self.ensure_access(current_user, classify=True)
        item = await self._load(email_id, locked=True)
        if item.processing_status != "processed":
            raise Conflict("Дождитесь завершения подготовки письма и вложений")
        await self._ensure_request_scope(current_user, request_id)
        use_case = ProcessRequestReplyUseCase(inbox_service=None, reply_token_codec=None)
        if not await use_case.assign_registered_email(uow=self.uow, incoming=item, request_id=request_id,
                                                       actor_user_id=current_user.user_id):
            raise Conflict(REASON_LABELS.get(item.routing_reason, "Не удалось распределить письмо по выбранной заявке"))
        # The request owner may have changed while waiting for its lifecycle lock.
        await self._ensure_request_scope(current_user, request_id)
        item.last_error_code = item.next_attempt_at = None
        return dict(email_id=email_id, request_id=request_id, offer_id=item.offer_id)
