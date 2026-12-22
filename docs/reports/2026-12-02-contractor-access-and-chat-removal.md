# Удаление кабинета контрагента и чатов

Дата: 2026-12-02. Ветка: `v3`. Исходная версия:
`641507ec8601721735a4ea1a4bdbf7eff919d7d7`. Среда: локальная рабочая копия.
По отдельному поручению пользователя локальные dev-контейнеры и БД обновлены
2026-12-02; результаты приведены ниже. Другие окружения не обновлялись.

## Решение и план реализации

Контрагент больше не является пользователем приложения. Его реквизиты создаёт
сотрудник или автоматический обработчик. Переписка в приложении исключена.
Экономист редактирует сумму, файлы и статус КП своих действующих заявок независимо
от источника КП. Закрытые/отменённые заявки и удалённые КП сохраняют ограничения
целостности истории и расчётов.

Порядок работы:

1. Удалить API, сервисы, DTO и интерфейсы самостоятельной регистрации, приглашений,
   кабинета и чата; перекрыть вход старых IAM identities контрагентов.
2. Отвязать создание реквизитов от IAM и паролей. Сохранить справочник, поиск дублей,
   бизнес-статусы, подразделения, рассылку спецификаций и автоматический приём КП.
3. Перевести почтовые вложения непосредственно в КП, отделить дедупликацию писем
   от сообщений чата. Удалить ORM и подготовить новую миграцию удаления чатов.
4. Согласовать permissions, IAM seed, service enforcement, actions и UI экономиста.
5. Обновить актуальные документы, проверки и этот паспорт восстановления.

## Что было разработано и зачем удаляется

| Механизм | Прежнее устройство и использование | Причина удаления |
|---|---|---|
| Кабинет контрагента | Роль 3 (`contractor`), IAM binding, BFF-сессия; открытые/откликнутые заявки, contractor-view, создание собственного КП и workspace | Прямой доступ контрагента исключён |
| Приглашения и onboarding | Подписанная ссылка, публичная регистрация, подтверждение email, первичное заполнение реквизитов и проверка службой безопасности | Реквизитами управляют сотрудники и автоматизация |
| Выдача доступа | Создание IAM account при ручном создании компании, начальный пароль, проверка login-access, восстановление доступа | Справочная запись компании не требует identity |
| Чат КП | Chat.id совпадал с Offer.id; messages, participants, receipts, files; HTTP history/send/upload/read и WebSocket subscribe/sync/typing/delivery | Назначение чата — взаимодействие с контрагентом — отпало |
| Уведомления чата | message.created, RabbitMQ chat.realtime, отложенное письмо о непрочитанном; frontend suppression при открытом чате | Нет чата и получателя в кабинете |
| Уведомления кабинета | События заявок/КП с ссылками на contractor-view/workspace; письма о статусе профиля и доступе | Не должно быть предложений войти в удалённый кабинет |
| Ограничения самостоятельного редактирования | Проверка автора-контрагента, запрет менять принятое/отклонённое КП, отличие ручного КП | КП редактирует экономист в области своей заявки |

## Исходные владельцы поведения для восстановления

Исходный код доступен в Git по указанному SHA; исполняемые копии и выключенные
ветви в runtime не сохраняются. Для исследования используйте `git show <SHA>:<path>`.

- Backend: `backend/app/services/offers.py`, `chat_realtime.py`,
  `manual_contractors.py`, `contractors.py`, `contractor_invitations.py`,
  `registration_*.py`; routes `api/v1/offers.py`, `registration.py`, `contractors.py`.
- Контракты: `domain/permissions.py`, `domain/policies.py`, `domain/offer_models.py`,
  `schemas/offers.py`, `schemas/actions.py`, `api/action_flags.py`; IAM seed использует
  общий application permission vocabulary.
- Persistence: `models/orm_models.py`, `repositories/chats.py`, `messages.py`,
  `offers.py`, `core/uow.py`; DDL и триггеры — исторические Flyway-миграции
  `deploy/order_database/flyway/sql/` (не переписываются).
- Realtime: `api/v1/ws.py`, `realtime/contracts.py`, `manager.py`, `runtime.py`,
  `web/src/shared/ws/chatSocket.ts`, `app/providers/ChatRealtimeProvider.tsx`.
- UI: `features/offer-workspace/model/useOfferMessages.ts`, `ui/OfferWorkspaceChat*`,
  страницы/фичи contractor request, регистрация и login-access; руководства
  `web/src/shared/content/roleGuides.ts`, иллюстрации `web/public/guides/`.
- Почта: `services/process_request_reply_use_case.py`,
  `contractor_outbound_notifications.py`, delayed notification publisher/consumer;
  письмо раньше создавало Message и MessageFile, дедупликация искала Message-ID
  в тексте сообщения. Это техническая зависимость, а не причина сохранять чат.

## Порядок возможного восстановления

1. Сначала согласовать новый продуктовый контракт доступа и переписки. Не возвращать
   старую роль автоматически вместе с восстановлением таблиц.
2. Изучить исходный SHA, исторические миграции и соответствующие unit/integration/E2E
   тесты. Портировать нужное поведение в текущую архитектуру отдельным изменением.
3. Новыми forward-миграциями восстановить необходимые таблицы, FK, индексы,
   ограничения и триггеры. Исторические миграции не изменять.
4. Вернуть vocabulary и IAM seed согласованно с JWT validation, policies, scope,
   API actions и frontend guards. Создавать identities только явным процессом выдачи
   доступа; старые credentials и grants автоматически не активировать.
5. Подключить transport, авторизацию подписок и доставки, upload guard до MinIO,
   receipts, cleanup подписок и очереди после commit. Входящие письма не должны
   зависеть от включения чатов.
6. Восстановление старой переписки возможно только из отдельно сохранённого backup
   БД и объектов MinIO. Git хранит реализацию, а не пользовательские сообщения.

## Детали прежней реализации

### Identity и самостоятельная работа

Компания хранилась в `users` с ролью 3, персональные данные — в `profiles`, реквизиты —
в `company_contacts`. Эти таблицы используются и после удаления кабинета: КП ссылается
на компанию через `offers.id_user`, подразделения — через memberships. Переносить
компании в отдельную таблицу для удаления доступа не требуется.

Раньше ручное создание компании создавало IAM account со стабильным идентификатором
и `user_auth_accounts(provider='iam')`, даже без почты и пароля. С почтой первый доступ
выдавался через verification/password setup; без почты форма позволяла задать начальные
credentials. `GET /contractors/login-access` объединял локальный статус и IAM credential
state: доступен, не выдан, заблокирован, ожидает проверки, пароль не задан, нужна настройка,
временная блокировка, неизвестное состояние. Справочник, КП и чат показывали эти состояния.
В новой реализации создание, повторное использование и смена бизнес-статуса компании
не обращаются к IAM. Выдача и сброс credentials для компаний запрещены.

Саморегистрация использовала HMAC-подписанное приглашение с TTL, проверку email,
заполнение профиля/реквизитов и состояние `review`. Отдельные self-service endpoints
позволяли контрагенту с ограниченной сессией заполнить данные до допуска к business API.
Сотрудники продолжают заполнять персональный профиль на первом входе через required
action `complete_profile`; редактирование собственной компании из профиля удалено.

Каталог доступных заявок учитывал открытый статус, этап ответственного (заявка оператора
ещё не показывалась), скрытых контрагентов и привязку к подразделениям. Собственный
отклик можно было открыть в workspace, удалить и создать заново после удаления.
Принятый/отклонённый отклик ограничивал самостоятельное изменение суммы и файлов.
Теперь КП ведёт сотрудник, а сохранённые root-unit связи используются для справочника,
ручного выбора компании и рассылки спецификаций.

### Переписка и transport

Чат создавался триггером после добавления КП. Его PK совпадал с PK КП. Участники
синхронизировались с ответственным, контрагентом и допустимыми руководителями по units;
при изменении ответственного/структуры выполнялось повторное согласование состава.
`chat_participants` хранила выход из чата, курсор чтения, mute и archive;
`message_receipts` — доставку и чтение каждым получателем. Из этих данных рассчитывались
счётчики непрочитанного в списке заявок и КП.

Текст сообщения ограничивался 3000 символами; к сообщению можно было приложить
до пяти файлов с общим лимитом 25 MiB. Для двухэтапной загрузки выдавался краткоживущий
подписанный upload token с привязкой к файлу, КП и отправителю. HTTP history/send/upload/
attachment/read/received endpoints и WebSocket использовали общие сервисы проверки
участия, permissions и области. Существующие подписки повторно авторизовывались при
рассылке. Клиент подтверждал сообщения через ack и синхронизировал курсоры при reconnect.

Общий WebSocket transport обслуживал как чат, так и внутренние уведомления. Удалена
чатовая часть (subscribe/unsubscribe/sync, message.send/read, typing, delivery receipts,
ожидание ответов на команды). Соединение, одноразовые билеты, reconnect и межпроцессная
доставка уведомлений сотрудников сохранены.

Из сообщений формировались `message.created`, push и отложенные email о непрочитанном.
Отдельный consumer повторно проверял прочтение перед отправкой письма. Этот consumer,
publisher, chat exchange wiring, настройки категории `chat` и подавление push в открытом
чате удалены. Общая надёжная доставка событий заявок, КП, планов и email сохранена.

## Удалённый публичный контракт

- Регистрация/приглашения: `/registration/*`, `/contractors/invite`, страницы `/register`
  и `/auth/registration-link-status`.
- Кабинет: `/requests/open`, `/requests/offered`, `/requests/{id}/contractor-view`,
  страница `/requests/:id/contractor`, самостоятельный `POST /requests/{id}/offers`.
- Чат: `/offers/{id}/messages` и дочерние upload/attachments/received/read endpoints;
  чатовые команды `/ws/realtime`, панели/доки чата, счётчики непрочитанной переписки.
- Доступ компании: `/contractors/login-access`, начальный пароль в создании контрагента,
  сброс пароля компании и преобразование компании в сотрудника/обратно.
- Собственные реквизиты: `/users/me/company-contacts` и
  `/users/me/registration-company-contacts`; данные компании редактирует сотрудник
  через существующий сервис справочника.
- Permissions: `chat.*`, `department.chats.*`, `offers.create`, `offers.files.upload`, `offers.files.delete`, `requests.open.read`,
  `requests.offered.read`, `requests.contractor_view.read`, `users.registration.invite`,
  `company_contacts.manage_own`; source/account-based ограничения редактирования КП.
- UI и вспомогательные контракты: инструкции кабинета, приглашений и чата,
  иллюстрации удалённых сценариев, категория настроек email `chat`, safe login-access DTO,
  chat actions, клиентские API и тесты исключительно удалённых сценариев.

Сохранён `POST /requests/{id}/offers/manual`: это действующий путь сотрудника.
Техническое слово `manual` в имени API не означает отдельный вид прав на уже созданное КП.
Исторические Flyway-файлы и baseline PostgreSQL сохранены неизменными.

## Приём КП из почты после удаления

`ProcessRequestReplyUseCase` проверяет reply token, отправителя и компанию, видимость
заявки и её состояние. На один Message-ID берётся advisory lock; учёт писем перенесён
в `inbound_offer_emails`. Письмо сохраняет исходный текст, отправителя и ссылку на КП,
но не создаёт переписку или сообщения приложения. Все вложения, включая повторный ответ
на существующее КП, проходят file guard и прикрепляются непосредственно к КП.

Изменение сериализовано с закрытием заявки через lifecycle lock; повторная проверка
состояния не позволяет изменить закрытую/отменённую заявку. Дубликаты не пишут файлы.
Ошибка guard приводит к rollback и cleanup созданных объектов; обработанное письмо
не фиксируется. События создания/изменения КП уведомляют ответственного после commit.

## Схема и порядок rollout

Ниже общий порядок применения в новом окружении. Результаты выполненного локального
обновления приведены в следующем разделе.

1. Сохранить backup основной БД, IAM и необходимых объектов MinIO. Если нужна историческая
   переписка, экспортировать её до удаления таблиц. Остановить backend workers и обработку
   входящих писем на время перехода; старый процесс несовместим с новой схемой.
2. Применить IAM `V1.0.4__retire_contractor_identity_and_chat_permissions.sql`: отключить
   роль/аккаунты контрагентов, отозвать сессии, удалить коды авторизации и action tokens,
   role permissions и retired permission codes (включая индивидуальные grants по FK).
   IAM seed новой версии исключает `contractor`; отчёт RBAC учитывает активные роли.
3. Применить основную `V1.0.11__remove_contractor_access_and_chats.sql`: перенести
   Message-ID и текст почтовых сообщений в `inbound_offer_emails`; перенести все
   `message_files` в `offer_files`; отключить локальные IAM bindings компаний; удалить
   chat-триггеры/функции, пять таблиц чата, chat preferences и уведомления/неопубликованные
   события `message.created`. MinIO-объекты не удаляются этой миграцией.
4. Запустить новую версию backend/IAM/frontend, выполнить штатный IAM RBAC seed
   и обновить сессии сотрудников: старый JWT с удалённым permission отклоняется целиком.
   Очереди отложенных чатовых писем и уже опубликованные retired события требуют
   отдельного операционного удаления/дренирования. Старый consumer запускать нельзя.
   Если до остановки были поставлены письма-приглашения в общую email queue, удалить
   их адресно до возобновления worker, сохранив действующие письма по заявкам.
5. Проверить вход сотрудника/отказ компании, создание и изменение реквизитов без IAM,
   ручное КП и импорт из почты, перенос файлов, дедупликацию, редактирование собственного
   КП экономистом и отказ для чужой/закрытой заявки. Прогнать live smoke только на
   выделенных тестовых данных.

Ограничения восстановления данных: у исторических attachment-only писем прежний код
мог не сохранять Message-ID; восстановить отсутствующий ID из БД невозможно. Текст
обычных чатовых сообщений удаляется; сохраняется почтовый источник и все вложения.
Резервная копия нужна отдельно от Git. Повторное проигрывание старых миграций или
редактирование Flyway history не является способом отката.

## Локальное обновление контейнеров 2026-12-02

По поручению «обнови контейнеры» обновлён существующий Compose-проект
`acomofferdesk` с `.env.dev`, `docker-compose.yml` и `docker-compose.dev.yml`.
Пересобраны backend, IAM, web, notifications_worker и file_guard; gateway пересоздан
после переключения backend. Все девять постоянных сервисов имеют статус `healthy`.
Внешний PostgreSQL и соседние Compose-проекты не пересоздавались.

До миграций остановлены web, backend, IAM и почтовый worker. Резервные копии
`order_database` и `acom_iam` сохранены в игнорируемом локальном каталоге
`artifacts/container-update-backup-20261202-164419/`; оба custom-архива проверены
через `pg_restore --list`. Сохранены существующие том и hostname RabbitMQ;
почтовые очереди перед остановкой были пусты и не очищались.

Первичная проверка Flyway обнаружила исторические расхождения версий 1.0.3–1.0.5
между снимком приложения и локальной БД. Для этого обновления подготовлен временный
набор SQL с ранее применёнными файлами из соседнего `order_database/flyway/sql`
и актуальными последующими миграциями приложения. Flyway подтвердил контрольные
суммы; `repair`, изменение истории и переписывание исторических SQL не выполнялись.
Набор для повторной проверки находится в `artifacts/container-update-rollout-sql/`.

Применены IAM 1.0.4 и основная миграция 1.0.11, обновлена матрица IAM RBAC,
строгая проверка матрицы прошла. Проверено отсутствие пяти таблиц чата,
наличие `inbound_offer_emails`, отключение IAM-аккаунтов и локальных привязок
контрагентов. Новые файлы и история Flyway соответствуют выполненному обновлению.

Проверки gateway/web, API health, IAM login redirect/JWKS, закрытости internal IAM,
PostgreSQL, чтения MinIO и подключения AMQP прошли. `EMAIL_ENABLED=true` сохранён;
worker потребляет почтовую очередь, IMAP polling запущен, ошибок backend в журнале
после обновления не обнаружено. Тестовые письма не отправлялись, новый ответ с КП
для проверки не создавался. Логи: `artifacts/container-update-build.log`,
`artifacts/container-update-rollout.log`, `artifacts/container-update-verification.log`.

## Проверки текущей версии

Проверки выполнены в локальной рабочей копии ветки `v3` с исходным SHA, указанным в начале.
Результаты приведены ниже. Изолированные PostgreSQL-тесты
запускают отдельные временные контейнеры/БД, не используют runtime `project_net` или реальные
данные. Проверены перенос источников/вложений и удаление основной схемы, а также отзыв
сессий, codes/tokens/grants IAM с сохранением действующего аккаунта сотрудника.

Deploy, изменение реальных данных, commit и push не выполнялись. Live/E2E на реальном
окружении не запускались: для них нужны выделенные тестовые данные. Playwright проверяет
сборку списка актуальных сценариев, это не подтверждает их прохождение в браузере.


| Проверка | Результат |
|---|---|
| Backend unit + integration | 1084 passed, 4 skipped |
| Frontend unit | 486 passed, 86 файлов тестов |
| Проверки текстов руководств/состояния системы после последней правки | 14 passed |
| IAM unit/integration | 100 passed |
| Изолированный PostgreSQL, включая обе миграции с данными | 10 passed, 2 skipped (broker не запускался) |
| Frontend ESLint / TypeScript / Vite build | Успешно |
| Markdown-ссылки / mojibake | Успешно |
| Dev Compose config | Успешно, без запуска/изменения сервисов |
| Playwright `--list` | 62 сценария в 7 файлах; live исполнение не запускалось |
| Вспомогательные preview/capture-модули документации | Проверены синтаксис JS и сборка импортов preview |

Есть предупреждения устаревших API сторонних тестовых библиотек; падений проверок нет.
В PostgreSQL отключены два сценария, требующие отдельного RabbitMQ; live email,
IMAP, внешний IAM и реальный MinIO этим прогоном не проверялись. Responsive, keyboard,
action/disabled/error и подтверждения затронутых компонентов покрываются компонентными
тестами; живой браузерный smoke остаётся шагом rollout на выделенных данных.

Контрагентам не выдаются пароль или логин для входа ни в отдельном диалоге, ни в
общей административной форме. Существующий ключ компании показывается как
«Код контрагента». Подсказки бизнес-статусов не обещают доступ в систему.
Старый websocket-билет с ролью контрагента также отклоняется до подключения.


## Точный перечень удалённых файлов

Каждый файл можно прочитать из исходного SHA через `git show SHA:путь`.
Список включает исполняемые владельцы поведения, их исключённые сценарии проверок
и иллюстрации; поддерживаемая staff-регрессия обновлена и выполняется отдельно.

- `backend/app/api/v1/registration.py`
- `backend/app/core/chat_upload_tokens.py`
- `backend/app/core/registration_invite.py`
- `backend/app/domain/message_receipts.py`
- `backend/app/infrastructure/delayed_notification_consumer.py`
- `backend/app/infrastructure/delayed_notification_publisher.py`
- `backend/app/infrastructure/email/email_templates/contractor_event_email.py`
- `backend/app/infrastructure/email/email_templates/contractor_invitation_email.py`
- `backend/app/infrastructure/email/email_templates/contractor_status_email.py`
- `backend/app/infrastructure/email/email_templates/email_invitation_content.py`
- `backend/app/repositories/chats.py`
- `backend/app/repositories/messages.py`
- `backend/app/services/chat_realtime.py`
- `backend/app/services/contractor_email_notifications.py`
- `backend/app/services/contractor_invitations.py`
- `backend/app/services/contractor_outbound_notifications.py`
- `backend/app/services/registration_admin_notify.py`
- `backend/app/services/registration_invitations.py`
- `backend/app/services/registration_submit.py`
- `backend/tests/integration/test_chat_endpoints_integration.py`
- `backend/tests/integration/test_contractor_invites_api_integration.py`
- `backend/tests/integration/test_contractor_login_access_api_integration.py`
- `backend/tests/integration/test_registration_invite_api_integration.py`
- `backend/tests/unit/test_chat_message_limits_unit.py`
- `backend/tests/unit/test_chat_realtime_authorization_unit.py`
- `backend/tests/unit/test_contractor_email_notifications_unit.py`
- `backend/tests/unit/test_contractor_event_email_unit.py`
- `backend/tests/unit/test_contractor_invitation_service_unit.py`
- `backend/tests/unit/test_contractor_login_access_unit.py`
- `backend/tests/unit/test_manual_contractor_auth_binding_unit.py`
- `backend/tests/unit/test_registration_invite_unit.py`
- `backend/tests/unit/test_registration_lifecycle_unit.py`
- `backend/tests/unit/test_ws_command_authorization_unit.py`
- `web/e2e/files-chat.extended.spec.ts`
- `web/e2e/request-offer.extended.spec.ts`
- `web/public/guides/chat-staff.png`
- `web/public/guides/contractor-available.png`
- `web/public/guides/contractor-chat.png`
- `web/public/guides/contractor-edit.png`
- `web/public/guides/contractor-files.png`
- `web/public/guides/contractor-guide.png`
- `web/public/guides/contractor-notifications.png`
- `web/public/guides/contractor-respond.png`
- `web/public/guides/invite.png`
- `web/public/guides/requests-contractor.png`
- `web/src/app/providers/ChatRealtimeProvider.tsx`
- `web/src/features/contractors/components/ContractorChatAccessNotice.test.tsx`
- `web/src/features/contractors/components/ContractorChatAccessNotice.tsx`
- `web/src/features/contractors/components/ContractorInviteDialog.test.tsx`
- `web/src/features/contractors/components/ContractorInviteDialog.tsx`
- `web/src/features/contractors/components/ContractorLoginAccessBadge.tsx`
- `web/src/features/contractors/hooks/useContractorLoginAccess.ts`
- `web/src/features/notifications/model/isNotificationForCurrentOpenChat.test.ts`
- `web/src/features/notifications/model/isNotificationForCurrentOpenChat.ts`
- `web/src/features/offer-workspace/model/useOfferMessages.ts`
- `web/src/features/offer-workspace/ui/OfferWorkspaceChatDock.tsx`
- `web/src/features/offer-workspace/ui/OfferWorkspaceChatPanel.tsx`
- `web/src/features/requests/model/useOfferContractorLoginAccess.test.tsx`
- `web/src/features/requests/model/useOfferContractorLoginAccess.ts`
- `web/src/features/requests/ui/OfferWorkspaceChatPanel.tsx`
- `web/src/pages/auth/RegisterPage.test.tsx`
- `web/src/pages/auth/RegisterPage.tsx`
- `web/src/pages/auth/RegistrationLinkStatusPage.tsx`
- `web/src/pages/requests/ContractorRequestDetailsPage.test.tsx`
- `web/src/pages/requests/ContractorRequestDetailsPage.tsx`
- `web/src/shared/api/auth/registration.ts`
- `web/src/shared/api/contractors/getContractorLoginAccess.test.ts`
- `web/src/shared/api/contractors/getContractorLoginAccess.ts`
- `web/src/shared/api/contractors/inviteContractors.ts`
- `web/src/shared/api/offers/createOfferForRequest.ts`
- `web/src/shared/api/requests/getContractorRequestView.ts`
- `web/src/shared/api/requests/getOfferedRequests.ts`
- `web/src/shared/api/requests/getOpenRequests.ts`
- `web/src/shared/components/InitialAccountFields.tsx`
- `web/src/shared/ws/chatSocket.test.ts`
- `web/src/shared/ws/chatSocket.ts`
