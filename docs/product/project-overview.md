# AcomOfferDesk

AcomOfferDesk — monorepo приложения для заявок, предложений, контрагентов, файлов, планов и уведомлений.

## Пакеты

- `backend` — FastAPI API и business/domain authorization;
- `web` — React клиент;
- `iam` — аутентификация, role permissions и individual grants;
- `notifications_worker` — асинхронная доставка email;
- `file_guard` — проверка загружаемых файлов;
- `shared` — общие межсервисные контракты;
- `infra` — gateway и runtime infrastructure.

## Ownership

- IAM владеет credentials, sessions, system roles, role permissions и account grants.
- Acom владеет users business records, units, memberships, data scope и domain policies.
- Frontend использует backend-provided permissions/actions только для UX; backend остаётся enforcement point.

Контрагенты ведутся как записи справочника: прямого доступа и переписки в приложении нет.
КП создаются сотрудниками или автоматическим приёмом почты. Экономист редактирует
КП своих действующих заявок. История удаления и восстановления —
[паспорт изменения](../reports/2026-12-02-contractor-access-and-chat-removal.md).
