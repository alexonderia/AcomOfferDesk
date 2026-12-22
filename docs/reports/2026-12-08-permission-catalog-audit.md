# Аудит каталога доступов — 2026-12-08

Версия: ветка `v3`, рабочее дерево с незакоммиченными изменениями конструктора.
Окружение: локальный dev Compose; анализ исходников backend и web.

Этот отчёт фиксирует исходный аудит до последующей очистки прав. После согласованных
изменений глобальное управление контрагентами и нормативы подразделений реализованы,
пять прежних кодов сняты. Текущий контракт — в [матрице прав](../security/permissions-matrix.md),
порядок перехода — в [плане очистки](../development/permission-cleanup-plan.md).

## Объём и порядок

1. Для каждого application permission проследить проверку в действующих
   policy/service/API и соответствующий веб-сценарий, включая server action flags.
2. Отдельно описать реализацию именно permission, существование функции,
   область объектов, дополнительные права и ограничения роли.
3. Передавать полные сведения из единого backend-каталога в конструктор;
   показывать источник назначения из IAM отдельно от несохранённого выбора.
4. Проверить контракт, полноту каталога, критичные найденные различия,
   desktop/mobile и обновить локальные контейнеры.

Аудит не включает добавление отсутствующих функций, изменение RBAC-матрицы,
миграции и операции над реальными пользовательскими данными. Состав grants
по-прежнему хранится в IAM. Полные действующие описания находятся в
`backend/app/domain/permission_catalog.py`, без второго параллельного каталога.

## Подтверждённые наблюдения

- Редактирование контактов компании существует:
  `ManualContractorService.update_manual_contractor` проверяет
  `contractors.manual.manage` и область контрагента, затем меняет `Profile`
  и `CompanyContact`. `company_contacts.manage_any` в этой цепочке не читается.
  Отсутствие использования этого permission не означает отсутствие редактирования.
- Наличие policy-метода не подтверждает работу права: необходимо проверить его
  вызов из runtime-сценария. Отсутствие кода permission в React тоже не доказывает
  отсутствие функции — интерфейс использует серверные actions.

## Итог классификации по исходникам

Проверены все 67 значений канонического `PermissionCodes`: 59 используются
действующими функциями, 2 реализованы частично, 1 относится к устаревшему API,
5 не используются действующими операциями. Это классификация фактического
использования permission, а не утверждение, что каждый сценарий проверен вручную
под каждой ролью. Для всех кодов заполнены действие, фактическая область,
дополнительные условия и ссылки на backend/web-владельцев поведения.

| Группа | Коды и фактический смысл |
|---|---|
| Не используются | `users.login.update`, `company_contacts.manage_any`, `department.files.read`, `department.files.upload`, `department.files.delete` |
| Только устаревший API | `users.manager.update`: серверный сценарий существует, текущая веб-оргструктура его не вызывает |
| Частично | `profile.manage_any`: флаг просмотра карточки без записи чужого профиля; `normative_files.manage`: вход в веб-раздел без замены атомарных разрешений API |

Дополнительные зависимости, проверенные отдельными unit-сценариями:

- Для обычного API дашборда нужны одновременно `dashboard.process.read` и
  `dashboard.savings.read`; `department.dashboard.read` даёт отдельный допуск.
- `normative_files.manage` не заменяет ни чтение, ни загрузку, ни смену актуальности.
- `dashboard.plans.read` служит базовым входом в сервис планов: изменение своего
  плана разрешается последующей policy владельца/иерархии. Это не общий DENY записи.
- Контакты и контактное лицо компании изменяются с `contractors.manual.manage`
  без `company_contacts.manage_any`; один `company_contacts.manage_any` получает отказ.
  Запрос с рабочим permission вне области контрагента также получает отказ.

## Различия области между вебом и отдельными API

Ниже зафиксировано фактическое поведение этой версии. В рамках аудита политики
не менялись: автоматическое сужение прав потребовало бы отдельного изменения
контрактов и регрессии существующих назначений.

- `users.read`: в `UserQueryService.list_users` администратор и экономические
  роли идут через свои фильтры. Для остальных внутренних ролей общий путь списка
  не применяет unit-фильтр. Назначение права такой роли не означает «только своё
  подразделение». Чтение отдельной карточки имеет другие проверки.
- `offers.contractor_info.read`: `OfferService.get_contractor_info`, вызванный
  `GET /offers?id_user=...`, проверяет функциональное право, но не связь с заявкой
  или подразделением. Веб показывает сведения в workspace уже открытого КП,
  однако прямой API имеет более широкую область.
- Общая правка заявки через `RequestService.update_request` вызывает
  `_ensure_can_edit_owned_unassigned_request`: для экономиста проверяется
  владелец/подчинённость, но для руководителя проекта и ведущего экономиста в этой
  ветке нет общей проверки иерархии суммы, срока и плана. Отдельные ветки статуса
  и файлов используют `_ensure_can_edit_request_without_department_scope`
  с более строгой проверкой. Поэтому один общий текст «по иерархии» был бы неверным.
- Обычные мутации КП явно проверяют unit-иерархию для РП/ВЭ/Э, а для остальных
  внутренних ролей эта ветка API не добавляет unit-проверку. Функциональные
  разрешения, запрет оператора и бизнес-состояние объекта сохраняются.

Эти различия отражены в областях и условиях соответствующих строк конструктора.
Описания не используются как входные данные авторизации.

## Полнота и источники

Матрица ниже сгенерирована из проверенного каталога этой рабочей версии.
Подробные формулировки и условия поддерживаются только в самом каталоге.

| Permission | Реализация | Backend-владелец/проверенная цепочка | Веб-сценарий |
|---|---|---|---|
<!-- permission-audit-coverage -->
| `users.read` | Работает | [user_queries.py](../../backend/app/services/user_queries.py) | [UsersTable.tsx](../../web/src/features/admin/components/UsersTable.tsx) |
| `users.create` | Работает | [user_registration.py](../../backend/app/services/user_registration.py) | [useAdminPage.ts](../../web/src/features/admin/model/useAdminPage.ts) |
| `users.registration.approve` | Работает | [user_status.py](../../backend/app/services/user_status.py) | [UsersTable.tsx](../../web/src/features/admin/components/UsersTable.tsx) |
| `users.status.update` | Работает | [user_status.py](../../backend/app/services/user_status.py) | [UsersTable.tsx](../../web/src/features/admin/components/UsersTable.tsx) |
| `users.role.update_any` | Работает | [user_roles.py](../../backend/app/services/user_roles.py) | [UsersTable.tsx](../../web/src/features/admin/components/UsersTable.tsx) |
| `users.role.update_economy` | Работает | [user_roles.py](../../backend/app/services/user_roles.py) | [UsersTable.tsx](../../web/src/features/admin/components/UsersTable.tsx) |
| `users.login.update` | Не используется | [permissions.py](../../backend/app/domain/permissions.py) | - |
| `users.password.update` | Работает | [user_password_reset.py](../../backend/app/services/user_password_reset.py) | [UserPasswordResetButton.tsx](../../web/src/shared/components/UserPasswordResetButton.tsx) |
| `users.manager.update` | Только устаревший API на момент аудита; затем удалён | `user_managers.py` (удалён при очистке прав) | - |
| `units.read` | Работает | [units.py](../../backend/app/services/units.py) | [useUnitHierarchyPage.ts](../../web/src/features/unit-hierarchy/model/useUnitHierarchyPage.ts) |
| `units.create` | Работает | [units.py](../../backend/app/services/units.py) | [useUnitHierarchyPage.ts](../../web/src/features/unit-hierarchy/model/useUnitHierarchyPage.ts) |
| `units.update` | Работает | [units.py](../../backend/app/services/units.py) | [useUnitHierarchyPage.ts](../../web/src/features/unit-hierarchy/model/useUnitHierarchyPage.ts) |
| `units.members.manage` | Работает | [units.py](../../backend/app/services/units.py) | [useUnitHierarchyPage.ts](../../web/src/features/unit-hierarchy/model/useUnitHierarchyPage.ts) |
| `profile.manage_own` | Работает | [user_self.py](../../backend/app/services/user_self.py) | [ProfileButton.tsx](../../web/src/shared/components/ProfileButton.tsx) |
| `profile.manage_any` | Частично реализовано | [action_flags.py](../../backend/app/api/action_flags.py) | [UsersTable.tsx](../../web/src/features/admin/components/UsersTable.tsx) |
| `company_contacts.manage_any` | Не используется | [manual_contractors.py](../../backend/app/services/manual_contractors.py) | [ContractorsListView.tsx](../../web/src/features/contractors/components/ContractorsListView.tsx) |
| `requests.read` | Работает | [requests.py](../../backend/app/services/requests.py) | [useRequestsPage.ts](../../web/src/features/requests/model/useRequestsPage.ts) |
| `requests.amounts.read` | Работает | [requests.py](../../backend/app/api/v1/requests.py) | [useRequestDetails.ts](../../web/src/features/request-details/model/useRequestDetails.ts) |
| `requests.create` | Работает | [requests.py](../../backend/app/services/requests.py) | [CreateRequestPage.tsx](../../web/src/pages/requests/CreateRequestPage.tsx) |
| `requests.update` | Работает | [requests.py](../../backend/app/services/requests.py) | [useRequestDetails.ts](../../web/src/features/request-details/model/useRequestDetails.ts) |
| `requests.pricing.update` | Работает | [requests.py](../../backend/app/services/requests.py) | [useRequestDetails.ts](../../web/src/features/request-details/model/useRequestDetails.ts) |
| `requests.deadline.update` | Работает | [requests.py](../../backend/app/services/requests.py) | [useRequestDetails.ts](../../web/src/features/request-details/model/useRequestDetails.ts) |
| `requests.status.update` | Работает | [requests.py](../../backend/app/services/requests.py) | [useRequestDetails.ts](../../web/src/features/request-details/model/useRequestDetails.ts) |
| `requests.owner.change` | Работает | [requests.py](../../backend/app/services/requests.py) | [useRequestsPage.ts](../../web/src/features/requests/model/useRequestsPage.ts) |
| `requests.files.upload` | Работает | [requests.py](../../backend/app/services/requests.py) | [RequestFilesCard.tsx](../../web/src/features/request-details/ui/RequestFilesCard.tsx) |
| `requests.files.delete` | Работает | [requests.py](../../backend/app/services/requests.py) | [RequestSourceFiles.tsx](../../web/src/features/request-details/ui/RequestSourceFiles.tsx) |
| `requests.email_notifications.send` | Работает | [requests.py](../../backend/app/services/requests.py) | [useRequestEmailReview.ts](../../web/src/features/request-email/model/useRequestEmailReview.ts) |
| `requests.deleted_alerts.mark_viewed` | Работает | [requests.py](../../backend/app/services/requests.py) | [useRequestsPage.ts](../../web/src/features/requests/model/useRequestsPage.ts) |
| `offers.manual.create` | Работает | [offers.py](../../backend/app/services/offers.py) | [CreateManualOfferDialog.tsx](../../web/src/features/request-details/ui/CreateManualOfferDialog.tsx) |
| `offers.workspace.read` | Работает | [offers.py](../../backend/app/services/offers.py) | [useOfferWorkspace.ts](../../web/src/features/offer-workspace/model/useOfferWorkspace.ts) |
| `offers.update` | Работает | [offers.py](../../backend/app/services/offers.py) | [useOfferWorkspace.ts](../../web/src/features/offer-workspace/model/useOfferWorkspace.ts) |
| `offers.amount.update` | Работает | [offers.py](../../backend/app/services/offers.py) | [useOfferWorkspace.ts](../../web/src/features/offer-workspace/model/useOfferWorkspace.ts) |
| `offers.details.update` | Работает | [offers.py](../../backend/app/services/offers.py) | [useOfferWorkspace.ts](../../web/src/features/offer-workspace/model/useOfferWorkspace.ts) |
| `offers.status.update` | Работает | [offers.py](../../backend/app/services/offers.py) | [useOfferWorkspace.ts](../../web/src/features/offer-workspace/model/useOfferWorkspace.ts) |
| `offers.contractor_info.read` | Работает | [offers.py](../../backend/app/services/offers.py) | [useOfferWorkspace.ts](../../web/src/features/offer-workspace/model/useOfferWorkspace.ts) |
| `feedback.read` | Работает | [feedback.py](../../backend/app/services/feedback.py) | [FeedbackPageView.tsx](../../web/src/features/feedback/ui/FeedbackPageView.tsx) |
| `feedback.create` | Работает | [feedback.py](../../backend/app/services/feedback.py) | [FeedbackButton.tsx](../../web/src/shared/components/FeedbackButton.tsx) |
| `dashboard.process.read` | Работает | [dashboard.py](../../backend/app/services/dashboard.py) | [ProjectManagerDashboard.tsx](../../web/src/features/dashboard/components/ProjectManagerDashboard.tsx) |
| `dashboard.savings.read` | Работает | [dashboard.py](../../backend/app/services/dashboard.py) | [ProjectManagerDashboard.tsx](../../web/src/features/dashboard/components/ProjectManagerDashboard.tsx) |
| `dashboard.plans.read` | Работает | [plans.py](../../backend/app/services/plans.py) | [usePlanDashboard.ts](../../web/src/features/dashboard/model/usePlanDashboard.ts) |
| `normative_files.read` | Работает | [normative_files.py](../../backend/app/services/normative_files.py) | [NormativeFilesPageView.tsx](../../web/src/features/normative-files/ui/NormativeFilesPageView.tsx) |
| `normative_files.create` | Работает | [normative_files.py](../../backend/app/services/normative_files.py) | [NormativeFileButton.tsx](../../web/src/shared/components/NormativeFileButton.tsx) |
| `normative_files.manage` | Частично реализовано | [policies.py](../../backend/app/domain/policies.py) | [AppRoutes.tsx](../../web/src/app/routes/AppRoutes.tsx) |
| `normative_files.status.update` | Работает | [normative_files.py](../../backend/app/services/normative_files.py) | [NormativeFilesPageView.tsx](../../web/src/features/normative-files/ui/NormativeFilesPageView.tsx) |
| `files.download` | Работает | [file_download.py](../../backend/app/services/file_download.py) | [fileDownload.ts](../../web/src/shared/api/fileDownload.ts) |
| `unavailability.manage_all` | Работает | [user_self.py](../../backend/app/services/user_self.py) | [UsersTable.tsx](../../web/src/features/admin/components/UsersTable.tsx) |
| `unavailability.manage_own` | Работает | [user_self.py](../../backend/app/services/user_self.py) | [ProfileButton.tsx](../../web/src/shared/components/ProfileButton.tsx) |
| `unavailability.manage_subordinate` | Работает | [user_self.py](../../backend/app/services/user_self.py) | [UsersTable.tsx](../../web/src/features/admin/components/UsersTable.tsx) |
| `contractors.read` | Работает | [contractors.py](../../backend/app/services/contractors.py) | [ContractorsListView.tsx](../../web/src/features/contractors/components/ContractorsListView.tsx) |
| `contractors.units.manage` | Работает | [contractor_units.py](../../backend/app/services/contractor_units.py) | [ContractorBindingsDialog.tsx](../../web/src/features/unit-hierarchy/ui/ContractorBindingsDialog.tsx) |
| `contractors.profile.read` | Работает | [contractors.py](../../backend/app/services/contractors.py) | [ContractorProfileDialog.tsx](../../web/src/features/contractors/components/ContractorProfileDialog.tsx) |
| `contractors.profile.status.update` | Работает | [contractors.py](../../backend/app/services/contractors.py) | [ContractorsListView.tsx](../../web/src/features/contractors/components/ContractorsListView.tsx) |
| `contractors.manual.create` | Работает | [manual_contractors.py](../../backend/app/services/manual_contractors.py) | [ContractorCreateDialog.tsx](../../web/src/features/contractors/components/ContractorCreateDialog.tsx) |
| `contractors.manual.manage` | Работает | [manual_contractors.py](../../backend/app/services/manual_contractors.py) | [useContractorTableEditing.ts](../../web/src/features/contractors/hooks/useContractorTableEditing.ts) |
| `department.requests.read` | Работает | [requests.py](../../backend/app/services/requests.py) | [useRequestsPage.ts](../../web/src/features/requests/model/useRequestsPage.ts) |
| `department.requests.update` | Работает | [requests.py](../../backend/app/services/requests.py) | [useRequestDetails.ts](../../web/src/features/request-details/model/useRequestDetails.ts) |
| `department.requests.status_update` | Работает | [requests.py](../../backend/app/services/requests.py) | [useRequestDetails.ts](../../web/src/features/request-details/model/useRequestDetails.ts) |
| `department.requests.assign` | Работает | [requests.py](../../backend/app/services/requests.py) | [useRequestsPage.ts](../../web/src/features/requests/model/useRequestsPage.ts) |
| `department.offers.update` | Работает | [offers.py](../../backend/app/services/offers.py) | [useOfferWorkspace.ts](../../web/src/features/offer-workspace/model/useOfferWorkspace.ts) |
| `department.offers.accept` | Работает | [offers.py](../../backend/app/services/offers.py) | [useOfferWorkspace.ts](../../web/src/features/offer-workspace/model/useOfferWorkspace.ts) |
| `department.offers.reject` | Работает | [offers.py](../../backend/app/services/offers.py) | [useOfferWorkspace.ts](../../web/src/features/offer-workspace/model/useOfferWorkspace.ts) |
| `department.files.read` | Не используется | [file_download.py](../../backend/app/services/file_download.py) | - |
| `department.files.upload` | Не используется | [requests.py](../../backend/app/services/requests.py) | - |
| `department.files.delete` | Не используется | [requests.py](../../backend/app/services/requests.py) | - |
| `department.dashboard.read` | Работает | [dashboard.py](../../backend/app/services/dashboard.py) | [ProjectManagerDashboard.tsx](../../web/src/features/dashboard/components/ProjectManagerDashboard.tsx) |
| `department.plans.read` | Работает | [plans.py](../../backend/app/services/plans.py) | [usePlanDashboard.ts](../../web/src/features/dashboard/model/usePlanDashboard.ts) |
| `department.plans.manage` | Работает | [plans.py](../../backend/app/services/plans.py) | [usePlanDashboard.ts](../../web/src/features/dashboard/model/usePlanDashboard.ts) |


## Проверки и ограничения

- `scripts/test-unit.ps1`: **771 passed, 4 skipped**. Проверены текущие исходники,
  включая новый каталог, сохранение IAM-источников и поведенческие кейсы аудита.
- Целевые backend integration (`test_user_access_api_integration.py`,
  `test_admin_users_enforcement_integration.py`, `test_contractors_list_api_integration.py`):
  **100 passed**.
- Целевые frontend unit (`UserAccessPanel`, `UsersTable`, `userAccess`, `roleGuides`):
  **20 проверок прошли**. На первом параллельном прогоне один тест `UsersTable`
  завершился по тайм-ауту; отдельный повтор без изменения теста прошёл (2/2).
- Локальный Playwright `user-access.spec.ts`: **2 passed**, desktop 1440×1000
  и mobile 390×844. Проверены источник, статус реализации, область, условия,
  назначения, унаследованные права, клавиатура и отсутствие переполнения.
  Первый запуск веб-сервера при параллельном backend-прогоне не уложился в 120 с;
  повтор завершился успешно. API в этих браузерных проверках подставляется тестом.
- Frontend lint, TypeScript/Vite production build, локальные Markdown-ссылки,
  mojibake и `git diff --check` — без ошибок.
- Обновлена иллюстрация конструктора в памятке на маркированных учебных данных;
  запросы к реальным business API при её получении не выполнялись.
- Пересобраны и обновлены локальные `backend`/`web`. Оба контейнера и gateway
  имеют статус healthy; `/` и `/health` через gateway отвечают 200. В работающем
  backend проверены все 67 записей каталога и новая схема DTO, а через gateway —
  выдача frontend-сборки с реализацией, областью и условиями. Пользовательские
  grants и business-данные для этой проверки не изменялись.

Границы результата: полный каталог проверен по текущим цепочкам исходников,
а автоматизированные тесты подтверждают указанные сценарии на тестовых объектах.
Все 67 permissions не переназначались по очереди реальным IAM-аккаунтам;
ручного live-прогона всех сочетаний ролей и memberships не было. Этот аудит
не является исправлением выявленных различий областей веб/API и не заменяет
отдельную регрессию при изменении этих политик.

## Уточнение типа назначения и получателей

После уточнения терминологии в конструкторе показывается **тип назначения**:
«По роли», если permission входит в роль выбранного пользователя, иначе
«Индивидуальный доступ». Неотмеченный доступ тоже относится к индивидуальным;
наличие назначения показывает отдельный чекбокс. Надпись «Источник отсутствует»
удалена. Внутренние IAM-флаги происхождения и логика сохранения grants сохранены.
Фильтр «Индивидуальные» включает все права вне роли, в том числе неотмеченные.

Для всех 67 прав добавлены явные рекомендации `PERMISSION_ASSIGNMENT_GUIDANCE`
и поле DTO `assignment_guidance`. В строке показаны «Что разрешает», «Кому назначать»,
«Где действует» и «От чего зависит». Это рекомендации по задаче и ограничениям
реализации, а не новая политика назначения или расширение полномочий.

Проверки после этого уточнения: **38 backend unit/integration** и **10 frontend
unit** прошли; lint, Markdown-ссылки, mojibake и `git diff --check` — без ошибок.
Результаты первоначального полного backend-прогона выше относятся к предыдущему
состоянию каталога; полный набор после добавления рекомендаций не повторялся.
Локальная браузерная проверка обновлённой версии прошла на desktop/mobile (**2 passed**),
включая тип индивидуального неназначенного права и пояснение получателей. Production
сборка TypeScript/Vite также прошла.
Дополнительно повторно прошли 17 frontend-проверок панели и памяток. Обновлены
локальные backend/web, проверены healthy и HTTP 200 через gateway. Работающий API
возвращает рекомендации получателей, область и зависимости для всех 67 прав;
gateway выдаёт обновлённый интерфейс.

## Отдельное окно конструктора

Конструктор вынесен из тела карточки сотрудника в отдельный `AppDialog`.
Кнопка «Настроить доступы» находится в общей карточке, доступной из списка
пользователей и иерархии, и показывается только по `actions.can_manage_access`.
Для карточки из иерархии флаг добавлен в DTO `/users/{id}/details`; отсутствие
флага на границе frontend нормализуется в false.

Состояние редактора принадлежит `useUserAccess` внутри нового окна; запросы
каталога начинаются только по открытию. Подтверждается потеря несохранённого
выбора, закрытие при записи заблокировано. Сохранение и отмена закреплены внизу;
чистое закрытие возвращает фокус на кнопку в исходном профиле. Повторное открытие
загружает актуальное состояние. Проверки backend на изменение grants сохранены.

Для этой версии прошли **28 frontend unit**, **20 backend integration**,
**2 desktop/mobile browser**; frontend lint, production build, проверка ссылок,
mojibake и whitespace — без ошибок. Проверены отложенная загрузка, серверный
action flag на обеих точках входа, контекст сотрудника, закрытие/возврат фокуса,
подтверждение отмены черновика и блокировка закрытия во время записи.
Локальные контейнеры backend/web обновлены, backend/web/gateway healthy. Проверено,
что gateway отдаёт актуальный web index и backend health 200, а работающая схема
профиля содержит ресурсный action настройки доступов без глобальных permissions.
