# Сервис Уведомлений (Backend)

## Назначение

Изменение привязки контрагента публикует `contractor.unit_binding_changed` через
существующий transactional process outbox. Payload содержит unit ID/название,
контрагента/компанию, `is_bound` и IDs активных внутренних сотрудников ветви
подразделения на момент изменения. Назначения в других подразделениях не раскрываются.
No-op не публикует событие; rollback отменяет membership и outbox вместе.
Consumer повторно исключает контрагентов и неактивных сотрудников, создаёт уведомления
приложения с дедупликацией события и ставит персональные письма категории `system`
в существующую email-очередь. Почта учитывает `EMAIL_ENABLED` и настройки получателя;
без почты уведомления приложения сохраняются. Delivery ID письма стабилен по паре
event/recipient при повторной обработке; гарантии SMTP остаются существующими.
В `user_notifications` используется существующий тип `system.warning` с
`severity=info`; исходный тип process event сохраняется в `payload.event_type`.
Для этого уведомления не требуются новые типы в CHECK constraint или миграции БД.
Уведомление приложения ведёт в список контрагентов (`/contractors`). Для ранее
сохранённых событий этого типа frontend преобразует старую ссылку `/admin/hierarchy`
в `/contractors` в общем resolver переходов: из центра, одиночного пуша и сводного
пуша. Данные `user_notifications` при этом не переписываются.

`user_notifications` — источник истины для данных центра уведомлений.

Подробная классификация событий находится в документе:

- `docs/operations/notifications-matrix.md`

## Проверка писем по заявке перед отправкой

Перед созданием заявки и дополнительной рассылкой из карточки интерфейс открывает
обязательный `ConfirmationDialog` с тремя блоками: содержимое заявки, предпросмотр
файлов и получатели с предпросмотром письма и списком его вложений. Кнопки
«Проверить и создать заявку» / «Проверить и отправить» только готовят проверку;
создание и отправка выполняются после отдельного подтверждения. Отмена и Escape
сохраняют форму без отправки; во время выполнения закрытие и повторное подтверждение
заблокированы. После ошибки отправки проверка остаётся открытой для повтора.
В карточке заявки рассылка доступна после завершения редактирования, чтобы проверка
показывала сохранённые данные и файлы.

В проверке доступен явный список адресов доставки: снятие отметки исключает адрес
только из текущей рассылки и не скрывает саму заявку от контрагента. Адрес можно
вернуть, а дополнительные адреса — добавить общим полем email. Для выбранного
получателя можно изменить тему и весь текст письма. После изменения адресов или
содержимого подтверждение заблокировано до успешного обновления предпросмотра.
Не добавленный адрес в поле ввода также проверяется перед подтверждением.

Окно проверки начинается с компактной сводки: номер заявки,
срок, сумма, публичные вложения и список получателей. Описание и закрытые
исходники раскрываются отдельно; исходники не входят в письма. Файлы открываются
в штатном предпросмотре по компактным кнопкам-пилюлям с полным именем в подсказке.
У каждого адресата есть отдельные кнопки «Карточка» и «Письмо»; одновременно
раскрыта одна панель получателя. HTML-письмо и редактор темы/текста имеют свои
переключатели раскрытия. По умолчанию письма и редакторы свёрнуты. Сводка показывает,
используется ли один шаблон или несколько вариантов писем. Персональные правки
сохраняются при сворачивании и смене получателя. Предупреждения остаются видимыми,
а при изменениях кнопка обновления писем доступна в закреплённой нижней панели;
подтверждение заблокировано до успешного обновления.

Открытая проверка восстанавливается после обновления страницы в той же вкладке
и под тем же аккаунтом. Снимок заявки, исходные файлы и сформированная спецификация
хранятся локально в IndexedDB; выбор получателей, персональные правки писем,
добавленные адреса и незавершённый ввод — в sessionStorage. Срок восстановления —
24 часа. После восстановления нужно обновить письма: backend заново проверяет
получателей с сохранёнными исключениями и правками. Для спецификации старше
45 минут обновляется серверное подтверждение; ошибка обновления блокирует создание
и позволяет повторить подготовку. Режим без почты не требует обновления писем.
Отмена проверки, успешная отправка/создание и выход из аккаунта удаляют сохранённую
проверку. При недоступном хранилище работа продолжается с предупреждением о том,
что обновление страницы может потерять данные. Сохранение проверки не создаёт
заявку и не отправляет письма.

У каждого адресата своё превью и отдельные правки. Кнопка «Карточка»
в строке получателя раскрывает сведения о компании, ИНН и контактах связанного
контрагента. Карточка загружается существующим API контрагентов, который повторно
проверяет права и область доступа. В компактной карточке подписи расположены рядом
со значениями; пустые поля и email, совпадающий с адресом доставки, не повторяются.
При переключении адресата или закрытии проверки
загрузка отменяется, поздний ответ не подменяет карточку другого получателя.
Для дополнительного адреса без карточки и для недоступной карточки показываются
отдельные пояснения. Сам просмотр сведений не изменяет письмо и не запускает отправку.

Preview и отправка принимают `email_options` с `excluded_emails` и `overrides`
(`to_email`, `subject`, `body_text`); создание заявки передаёт тот же объект JSON
в одноимённом multipart-поле. Редактор получает `body_text` без персонального кода.
Правки применяются только к получателям, прошедшим обычный серверный отбор:
они не добавляют адресатов и не обходят scope, скрытие или почтовые настройки.
Изменённый текст формирует HTML с экранированием и сохранением переносов строк;
код генерируется сервером и передаётся sender отдельно от текста. Sender помещает его
в Message-ID; редактор не показывает и не добавляет код в текст/HTML.
Правки действуют для текущей операции и не сохраняются в заявке. Без почты создание
по-прежнему доступно, элементы управления рассылкой скрыты.

- `POST /api/v1/requests/email-preview` принимает данные новой заявки, идентификатор
  нормативного документа и имена/размеры локальных файлов. Проверяет те же
  `requests.create` и `normative_files.read`, что создание. Для новой заявки передаются
  сведения о сформированной спецификации, исходники не входят в письма.
  [Подготовка спецификации](request-specification.md) отдельно загружает исходники
  для обработки без сохранения; при создании файлы повторно проходят guard.
- `POST /api/v1/requests/{request_id}/email-notifications/preview` принимает дополнительные
  адреса и использует ту же проверку permission, области редактирования и статуса
  `open`, что отправка. Данные и вложения берутся из сохранённой заявки.
- Оба endpoint возвращают `data.messages` (`to_email`, `kind`, `subject`,
  `html_content`, `text_content`, `body_text`, `attachments`, `recipient_kind`,
  `recipient_user_id`, `can_view_recipient`) и `data.warnings`. Идентификатор карточки
  возвращается только при разрешённом просмотре профиля и области контрагента;
  отсутствующий `can_view_recipient` не разрешает загрузку карточки. Отбор адресатов,
  шаблоны и лимиты вложений общие с отправкой; дубли адресов исключаются. При создании
  учитываются доступные активные контрагенты и дополнительные адреса; в карточке —
  только дополнительные адреса. Preview не публикует письма/события, не создаёт
  действующих reply tokens. Вместо кода показано пояснение.
- Содержимое HTML показывается в iframe с пустым sandbox и ограничивающей CSP;
  шрифты Alabuga Sans встраиваются из общего модуля `documentFonts`, без сетевых
  запросов из iframe. Вложения открываются существующим локальным/авторизованным viewer.
- Все получатели получают информационное письмо (`kind=request`): номер, описание,
  срок сбора откликов и инструкцию нажать «Ответить», указать стоимость, сроки
  поставки и условия оплаты, приложить КП и использовать кнопку «Ответить» для сохранения связи.
  Приглашение, ссылки на вход и автоматическая презентация для регистрации исключены.
- При `MAIL_RECEIVER_ENABLED=true` все получатели получают код заявки без `user_id`.
  Ответ определяется по коду и адресу отправителя; неизвестный адрес создаёт КП без
  контрагента с последующим назначением ответственным. При false старый polling
  сохраняет персональные коды активных контрагентов и не создаёт КП с остальных адресов.
  Аккаунты из ответов не создаются. Подробности группировки, назначения и текущей
  готовности отстойника — в [контракте входящей почты](inbound-mail-processing.md).
- Список вложений отражает лимит 20 МБ и только публичные файлы самой заявки.
  Если файлы не войдут в письмо, проверка показывает предупреждение.
  При отключённой почте проверка явно показывает отсутствие писем и
  сохраняет возможность создания заявки в режиме без почты.
- Это подтверждение интерфейса со снимком полей формы. При выполнении backend снова
  проверяет права, получателей и доступность файлов; preview не резервирует их состояние.

Каждое письмо отправляется персонально: backend публикует отдельный payload с одним
`to_email`, worker создаёт отдельный `EmailMessage`, выставляет единственный `To` и
вызывает SMTP с `to_addrs=[to_email]`. `Cc` и `Bcc` не добавляются. Другие адреса
рассылки не передаются ни в заголовках, ни в SMTP-конверте этого сообщения.

## Категории Уведомлений

В проекте используются две категории:

1. `system_ui`
- Локальная обратная связь интерфейса на текущей странице (например: сохранение, создание, загрузка, валидация).
- Такие уведомления **не** пишутся в `user_notifications`.
- Целевое размещение: `top-center` toast (часть текущих сценариев пока использует inline `Alert`).

2. `business`
- Кросс-страничные бизнес-сигналы, важные независимо от текущего экрана.
- Такие уведомления пишутся в `user_notifications`.
- Отображаются в центре уведомлений.
- Online-доставка выполняется через `/api/v1/ws/realtime` событием `notification.created`.
- Polling не является основным push-механизмом и используется только как sync/fallback (открытие центра, reconnect, редкий fallback-опрос).

Backend поддерживает два независимых RabbitMQ-потока:

1. Поток обратной связи по доставке email (существовал ранее):
- `email.delivery.succeeded`
- `email.delivery.failed`

Письма подтверждения email передают `recipient_user_id` вместе с
`recipient_context.user_login`. Одного контекста недостаточно для событий доставки:
worker переносит ID в результат, а backend использует его для `email.sent` или
`email.failed`. Постановка письма в очередь сама по себе не означает доставку.

2. Поток процессных уведомлений (централизованный путь):
- `offer.created`
- `request.status_changed`
- `system.warning`

## WebSocket и realtime envelope

`/ws/realtime` доставляет `connection.ready`, `notification.created`,
`notification.read`, `notification.read_all`, `system.toast` сотрудникам.
Подключение использует одноразовый билет с TTL не больше access session.
Envelope: `type`, `event_id`, `ts`, `request_id`, `data`.
Клиентские chat subscribe/send/read/sync/typing команды не поддерживаются.
Runtime `UnifiedRealtimeRuntime` использует `notifications.realtime` для доставки
между workers; chat runtime и exchange удалены.

## Пайплайн процессных уведомлений

`Business Service` → `UnitOfWork.record_process_event` → одна транзакция бизнес-данных и
`notification_outbox` → dispatcher → RabbitMQ → одна транзакция `notification_inbox` и
`user_notifications` → push после commit.

Миграция `V1.0.10__durable_background_work.sql` добавляет outbox, inbox и задачи очистки storage.
Dispatcher работает в backend workers; `FOR UPDATE SKIP LOCKED` распределяет события.
Обрыв после подтверждения брокера может повторить событие. Inbox атомарно фиксирует тип события
и его `dedupe_key` (либо `event_id`); откат обработчика откатывает receipt. Исторические проверки
уведомлений по payload сохраняются.

## Контракты RabbitMQ

Exchange / queue / routing keys:

- exchange: `app.events`
- process queue: `notify.process`
- process routing key: `notification.process`
- email queue: `notify.email`
- email delivery queue: `notify.email.delivery`
- email delivery routing keys:
  - `email.delivery.succeeded`
  - `email.delivery.failed`

## Конверт Process Event

Общий контракт: `shared/process_notifications.py`.

Формат payload:

```json
{
  "event_id": "uuid",
  "event_type": "offer.created",
  "occurred_at": "2026-05-18T12:00:00Z",
  "actor_user_id": "user-id-or-null",
  "entity_type": "offer",
  "entity_id": "123",
  "request_id": 42,
  "offer_id": 123,
  "message_id": 555,
  "dedupe_key": "offer.created:123",
  "payload": {}
}
```

Правила:
- `event_id`, `event_type`, `occurred_at` — обязательны.
- `actor_user_id`, `entity_type/entity_id`, `request_id/offer_id/message_id`, `dedupe_key` — опциональны.
- `payload` по умолчанию `{}`.

## Транзакция и публикация

Штатные HTTP/WebSocket entrypoints передают сервисам `process_event_recorder` из UnitOfWork.
События сохраняются перед commit вместе с ресурсом. Старый callback API остаётся для прямых
вызовов с явно переданными adapters; штатный recorder исключает двойную публикацию.

Dispatcher публикует persistent messages с publisher confirms и обязательной маршрутизацией.
Ошибки оставляют событие в БД; backoff растёт до часа. После 20 ошибок выставляется `failed_at`.
Хранится код класса ошибки без технического текста. Повтор после сбоя сохраняет `event_id`.

## Consumers и повторы

Process, delivery-result и delayed consumers используют `shared/reliable_consumer.py`.
Успех завершается ACK. Временные ошибки идут в соседние durable очереди `.retry.1`, `.retry.2`,
`.retry.3` с задержками 5, 30 и 120 секунд. Некорректные сообщения и исчерпанные повторы идут
в `.failed`. Исходный ACK следует за подтверждением копии; если её публикация не удалась,
исходное сообщение возвращается для доставки. Header сохраняет исходный business routing key.
Существующие exchange/queue/routing keys и arguments основных очередей сохраняются.
При недоступности брокера на старте consumer повторяет подключение.

Delivery receipts используют routing key, recipient и correlation ID. Агрегация одной почтовой
операции и регистрация tracker сериализуются общим advisory lock.

SMTP-отправка и публикация результата разделены. Если SMTP-результат известен, но его публикация
не удалась, worker сохраняет результат в `notify.email.results.pending`. Повтор этой очереди
публикует результат без новой SMTP-отправки. Неопределённый исход и повторная доставка исходной
SMTP-задачи идут в `.failed` для разбора. Однократную SMTP-доставку этот механизм не обещает.

## Push между workers

Общая фабрика передаёт NotificationService after-commit registrar. Rollback не создаёт push.
Sender регистрируется в `main.py`; сервис не импортирует runtime. FANOUT exchange
`notifications.realtime` доставляет событие каждому worker. Origin и стабильный ID подавляют
повторы. Offline/reconnect восстанавливает состояние через API из БД. Чат сохраняет свой pub/sub.

## Правила Обработки Событий

Реализация: `backend/app/services/process_notification_events.py`.

Поддерживаемые типы событий:

1. `offer.created`
- получатель: владелец заявки (`request.id_user`);
- автор события исключается;
- тип/severity уведомления: `offer.created` / `info`;
- заголовок: `Новое коммерческое предложение`.

2. `request.status_changed`
- получатель: владелец заявки (`request.id_user`);
- автор события исключается;
- тип/severity уведомления: `request.status_changed` / `info`;
- заголовок: `Статус заявки изменен`.

3. `system.warning`
- получатели должны быть явно переданы в payload (`recipient_user_id` или `recipients`/`recipient_user_ids`);
- если получатель не указан, событие пропускается с warning.

## Dedupe Без Миграции

Миграция схемы не добавлялась.

Dedupe реализован best-effort через JSON-ключи в payload:
- `payload.event_id`
- `payload.dedupe_key`

Метод репозитория:
- `exists_by_type_user_and_payload_key(user_id, notification_type, key_name, key_value)`.

Известное ограничение:
- проверки по JSON-ключам могут стать дорогими на высокой нагрузке без выделенных индексируемых колонок.
- future improvement: выделенная колонка `dedupe_key` + индекс.

## Поток Email Delivery Не Менялся

Почтовый поток остается отдельным и не объединяется с process events:
- Worker публикует `email.delivery.succeeded` / `email.delivery.failed`.
- Backend `EmailDeliveryConsumerRuntime` + `EmailDeliveryEventHandler` формируют `email.sent` / `email.failed`.

Это сохраняет текущее поведение обратной связи по доставке email.

## Frontend Поведение Центра Уведомлений

- `user_notifications` остается source of truth.
- REST `/api/v1/notifications` остается основным API для списка/прочтения/sync.
- `NotificationBell` использует `hasUnread` (red dot), а не отображение numeric unread-count.
- При `notification.created`:
  - `hasUnread` становится `true`;
  - при открытом центре новое уведомление добавляется в начало списка;
  - показывается business toast в `bottom-right`;
  - сохраняются suppress для `message.created` при уже открытом соответствующем workspace, dedupe по id и burst-aggregation для серии событий.
- Polling unread-count допускается только как sync/fallback механизм.

## System UI Toast vs Business Notification

Все push-уведомления событий используют общий `NotificationPushToast` на основе
`NotificationCard`; этот же компонент карточки применяется в центре уведомлений.
Цвет определяется severity, значок — типом события. Контрагенты используют тот же
путь отображения без отдельного оформления. Локальные результаты операций используют
общий `toastFacade` с собственным размещением и временем показа.
Фон пуша непрозрачный и не меняется при наведении. Наведение и фокус с клавиатуры
выделяют карточку акцентной рамкой без изменения её размеров.

- `system_ui`:
  - локальный результат действия пользователя на текущей странице;
  - показывается как компактный toast `top-center`;
  - не сохраняется в `user_notifications`;
  - не влияет на red dot и центр уведомлений.
- `business`:
  - процессное событие, важное вне текущей страницы;
  - сохраняется в `user_notifications`;
  - доставляется через `/api/v1/ws/realtime` событием `notification.created`;
  - показывается как push toast `bottom-right` и в центре уведомлений.

Почему разделение важно:
- центр уведомлений не захламляется локальными success/error;
- процессные сигналы не теряются среди технического UI-feedback;
- UX предсказуем: локальные действия сверху, кросс-страничные события справа снизу.

## Эксплуатация фоновых задач

`python -m app.scripts.background_work status` внутри backend показывает pending/failed counts
и `oldest_created_at`. После устранения причины оператор явно возвращает одну failed-задачу:

```bash
python -m app.scripts.background_work retry-failed --event-id <event_id>
python -m app.scripts.background_work retry-failed --storage-task-id <task_id>
```

Наблюдать нужно за backlog, возрастом старейшего события и очередями `.failed`.
Успешные outbox и inbox receipts сохраняются. Автоматическая очистка не выполняется;
политику хранения следует вводить отдельно с учётом срока повторной доставки.

Транзакционная гарантия outbox относится к process events. Существующие callbacks внешних
email-рассылок и постановки delayed email сохраняют отдельные контракты и пока не получают
эту гарантию. Парольные письма продолжают использовать выделенный adapter.
Rollout описан в [плане рефакторинга](refactoring-plan.md).

## Структура почтовых адаптеров

Подготовительный рефакторинг 2026-12-02 сохраняет парольную аутентификацию и существующие
RabbitMQ payload/routing keys. OAuth2 и XOAUTH2 пока не реализованы.

- `shared/mail/settings.py` — почтовые настройки без зависимости от backend. Backend получает
  их через `settings.mail`, worker использует тот же parser для своего окружения. Признаки
  `smtp_configured`/`imap_configured` в панели состояния используют эти настройки.
- `shared/mail/auth.py` — отдельные interfaces `SmtpAuthenticator` и `ImapAuthenticator`;
  `PasswordAuthenticator` реализует текущий вход. Методы синхронные: они вызываются в I/O thread
  после TLS и до операций с почтой. Будущая авторизация подключается через эти interfaces и фабрики,
  без изменения бизнес-use cases. Ошибка выбранного adapter не вызывает другой способ входа.
- `shared/mail/smtp.py` — общий `SmtpTransport` для worker и прямой отправки чувствительных писем.
  Он выполняет одну попытку, освобождает соединение и передаёт ошибки владельцу сценария.
  Блокирующие SMTP операции выполняются вне event loop; автоматические повторы в transport отсутствуют.
- `backend/app/infrastructure/email/factory.py` собирает queue sender, sensitive sender и IMAP adapter.
  `QueuedEmailSender` публикует задания и не принимает SMTP credentials. Старые imports и constructor
  `SMTPEmailService` оставлены как compatibility facade; штатные callers используют фабрику.
- `mail_sender.email_sender.build_email_sender` собирает настройки и transport один раз
  на runtime, принимает подменяемый authenticator/transport и сохраняет последовательные SMTP attempts.
  Внутрипроцессные dedup/cooldown и классификация результатов остаются в worker, а не в transport.
- Чувствительные письма сохраняют прямую отправку. IMAP adapter принимает `ImapAuthenticator`;
  правила привязки ответов, проверки вложений и текущий алгоритм polling не изменены.

`SMTP_SECURITY` сохраняет `auto`, `ssl`, `starttls`, `plain`; worker понимает прежний alias `none`.
Для нестандартного порта в режиме `auto` сохранён прежний fallback каждого caller: worker — plain,
sensitive sender — STARTTLS. На 465 используется SSL, на 587 — STARTTLS.
В режиме `EMAIL_ENABLED=false` внешние почтовые операции не выполняются и credentials необязательны.
Новые OAuth env flags, зависимости Microsoft и изменения схемы в этом проходе не добавлялись.

## Согласованное направление: mail-sender и mail-receiver

Зафиксировано 2026-12-10 по обсуждению архитектуры. По состоянию на 2026-12-11
отправка выделена в `mail-sender`, отдельный `mail-receiver` включается опционально.
Старый IMAP polling остаётся переходным путём при выключенном receiver.

- Выделить `mail-sender` и `mail-receiver` в отдельные сервисы с независимыми
  процессами, запуском, остановкой и контролем работоспособности.
- Исходный сценарий подключения — один служебный ящик корпоративного Exchange Server,
  отправка через SMTP и получение ответов через IMAP. На данном этапе выбран вход
  по логину и паролю через защищённое соединение; параметры подтверждает администратор Exchange.
  Данные доступа поступают из private `.env` выбранного окружения через runtime environment.
- `mail-sender` отвечает за исполнение заданий отправки и результат доставки;
  `mail-receiver` — за получение входящих писем и организацию их обработки.
  Бизнес-правила заявок и КП остаются ответственностью backend use cases/services.
- Транспортный адаптер — вызываемая библиотека внутри процесса, а не отдельный
  сетевой сервис. Он отвечает за соединение, TLS, авторизацию и команды протокола;
  worker — за запуск работы, состояние, повторы и обработку результата.

Текущий объём: установка и восстановление пароля через почту остаются недоступными;
их реализация и перенос в IAM отложены. Пользователь меняет пароль внутри системы
с проверкой текущего пароля; сохраняются создание сотрудников с начальным паролем
и существующий административный сброс в рамках разрешённых действий.
Подключение SMTP/IMAP для заявок и КП не должно автоматически включать почтовые
сценарии управления доступом. `EMAIL_ENABLED` оставляет их выключенными, а
`BUSINESS_EMAIL_ENABLED` независимо включает бизнес-письма, сохраняя
[работу с аккаунтами без почты](../operations/no-mail-accounts.md).
В рамках фиксации решения runtime-настройки не изменяются.

Будущее направление ответственности: сценарии отправки писем первоначальной установки и
сброса пароля принадлежат IAM. IAM владеет выпуском action token, формированием
ссылки и шаблона письма и инициированием доставки. Backend остаётся BFF и инициатором
разрешённых операций с учётом локальных бизнес-проверок; формирование и SMTP-отправка
этих писем должны уйти из backend. Текущая прямая отправка через
`SensitiveEmailService` пока сохраняется в коде и не является целевой границей.

Для отложенного этапа рекомендуемый путь доставки — защищённый внутренний вызов `IAM → mail-sender` без
сохранения секретных ссылок в RabbitMQ и логах; контракт этого вызова ещё не определён.
При таком пути SMTP-адаптер может целиком принадлежать `mail-sender`, IMAP-адаптер —
`mail-receiver`. Сохранение общей SMTP-библиотеки нужно только на переходный период,
пока backend использует её для прямой отправки. Общая библиотека не является
обязательным требованием к целевой архитектуре.
Сервисы не должны импортировать внутренние модули друг друга; общий код выделяется
по фактическому повторному использованию.

Целевые правила приёма, распределения, голосования по спаму, хранения и перечень
изменений БД определены в [контракте входящей почты](inbound-mail-processing.md).
Межсервисный API, SQL, структура пакетов, готовность этапов и порядок rollout
описаны там же. Действующие RabbitMQ-контракты сохранены.
Требования Exchange Online ниже остаются отдельным будущим сценарием.

## Требование следующего этапа: OAuth2 для SMTP/IMAP Exchange Online

Зафиксировано 2026-12-02. Это требование к следующей реализации, а не описание готовой
возможности: текущие SMTP/IMAP adapters используют парольный вход через выделенные interfaces.

- Предусмотреть явно выбираемую аутентификацию отдельно для SMTP и IMAP: пароль для
  совместимых серверов либо OAuth2 через SASL XOAUTH2. Ошибка OAuth не включает парольный fallback.
- Получение и обновление access tokens принадлежат общему почтовому auth adapter;
  им пользуются отправка в `mail-sender`, получение ответов и выделенная отправка
  чувствительных писем. OAuth почты не заменяет IAM identity пользователей Acom.
- Для серверного Exchange Online рассмотреть app-only client credentials, если tenant допускает
  этот сценарий. Требуются регистрация приложения в Entra, admin consent, необходимые SMTP/IMAP
  application permissions и права к конкретному ящику. Delegated flow рассматривается отдельно;
  его permissions и жизненный цикл credentials отличаются от app-only.
- Секреты и сертификаты берутся из защищённой конфигурации окружения; токены не передаются через
  RabbitMQ, не сохраняются в бизнес-БД и не логируются. Если выбран delegated flow, постоянное
  хранение refresh credentials требует отдельного защищённого хранилища вне бизнес-БД.
- Изменение auth adapter не требует новых таблиц; режим `EMAIL_ENABLED=false` сохраняет
  [контракт без почты](../operations/no-mail-accounts.md) и не требует OAuth credentials.
- Проверки следующего этапа должны покрывать SMTP и IMAP XOAUTH2, получение нового токена
  по истечении срока, конкурентные запросы токена, отказ доступа к ящику и режим без почты.
  Live-проверка требует выделенного Exchange Online ящика и настройки tenant.

Протокол и настройка доступа: [Microsoft: OAuth для SMTP/IMAP](https://learn.microsoft.com/en-us/exchange/client-developer/legacy-protocols/how-to-authenticate-an-imap-pop-smtp-application-by-using-oauth).

## TODO

- Добавить выделенную колонку/индекс `dedupe_key` при росте нагрузки.
- Добавить backend-фильтры уведомлений и cursor-pagination.

## Чек-Лист Русификации

Ручная проверка (в дополнение к `python scripts/check_mojibake.py`):

- API/WS ошибки, попадающие в UI, показываются понятными русскими текстами без `Unauthorized/Forbidden/ValidationError/Internal Server Error`.
- Toast/Alert не показывают технические детали (`traceback`, `sql`, `rabbitmq`, `smtp`, `jwt`).
- Email subject/body и `notification.title/body` остаются человекочитаемыми на русском.

## Контракт доставки и настроек

This file documents the current notification delivery contract.

## Scenario: Internal, WebSocket, and Email Delivery

### 1. Scope / Trigger

- Trigger: any change to business notifications, RabbitMQ delivery, notification preferences, or worker configuration.
- The supported runtime paths are in-app persistence, WebSocket delivery, and email delivery through `mail-sender`.

### 2. Signatures

- `NotificationService` creates in-app notification rows and schedules realtime delivery.
- Backend email publishers publish to exchange `app.events` with routing key `email.send`.
- `mail_sender.consumers.handle_message(message)` consumes only email delivery messages.
- `GET|PUT /api/v1/users/me/notification-preferences` exposes email-only preferences.

### 3. Contracts

- Queue: `notify.email`.
- Routing key: `email.send`.
- Preference modes: `email_only`, `none`, and response-only `custom`.
- Per-type preference shape: `{"request|offer|system": {"email": boolean}}`.
- Worker environment: `RABBITMQ_URL`, SMTP keys, `EMAIL_ADDRESS`, `EMAIL_APP_PASSWORD`, `EMAIL_FROM_NAME`, `EMAIL_DEDUP_TTL_SECONDS`, and `EMAIL_SPAM_COOLDOWN_SECONDS`.
- Existing messenger-related database values remain storage compatibility only and must not be exposed as notification channels.

### 4. Validation & Error Matrix

- Unsupported preference mode -> `409 Conflict`.
- Unsupported notification type -> `409 Conflict`.
- Unsupported channel key -> `409 Conflict`.
- Enabling email without an available email address -> `409 Conflict`.
- Unsupported RabbitMQ routing key -> acknowledge and skip without external delivery.

### 5. Good / Base / Bad Cases

- Good: a business event creates an in-app notification, reaches connected users over WebSocket, and publishes email when enabled.
- Base: email is disabled; the in-app and WebSocket paths still operate.
- Bad: backend publishes to an undeclared messenger queue or the worker imports an external messenger sender.

### 6. Tests Required

- Unit: email-only preference modes and per-type persistence.
- Integration: request, offer, and user-status events preserve in-app/process events.
- Worker: application imports, binds only `notify.email`, and publishes email delivery results.
- Contract: unsupported channel keys are rejected and no messenger fields are returned by profile endpoints.

### 7. Wrong vs Correct

#### Wrong

```python
await publisher.publish("external-messenger.send", payload)
```

#### Correct

```python
await publisher.publish(RK_EMAIL, email_payload)
```

## Rules

- Do not move SMTP delivery into synchronous request handling.
- Update backend publisher, shared broker constants, worker consumer, tests, and docs together when the email payload changes.
- Preserve delayed email and email delivery-result routes.

## Scenario: Aggregated Final Email Result Notifications

### 1. Scope / Trigger
- Trigger: a user launches a multi-recipient email operation where the product needs one final in-app result notification after worker-confirmed delivery, not a burst of per-recipient system notifications.

### 2. Signatures
- Request additional emails:
  `POST /api/v1/requests/{request_id}/email-notifications`
- Contractor invitations:
  `POST /api/v1/contractors/invite`
- Outbound email payload fields:
  `operation_id`
  `operation_kind`
  `operation_expected_total`
- Delivery feedback event fields:
  `operation_id`
  `operation_kind`
  `operation_expected_total`

### 3. Contracts
- `operation_id` groups all recipient deliveries that belong to one user action.
- `operation_kind` currently supports:
  - `request.additional_email`
  - `contractor.invite`
- `operation_expected_total` is the total intended recipient count for the operation, including items that may fail before worker delivery.
- The notification center may use one hidden tracking row in `user_notifications` with `payload.tracking_only="true"` while the batch is incomplete.
- Hidden tracking rows must not appear in list/unread APIs.
- Hidden tracking rows must not be delivered to the SPA as visible `notification.created` items; otherwise the later finalized event may reuse the same notification id and lose its push/display update.
- Final visible email-result notification must carry `payload.toast_channel="system"` and trigger a dedicated realtime `system.toast` event for top-center system UI, while the normal `notification.created` event still refreshes the notification center list.
- Final user-visible notification is emitted only when:
  - all worker delivery events for the operation are processed; and
  - any pre-worker queue failures are accounted for.

### 4. Validation & Error Matrix
- batch operation with final worker feedback complete -> emit one final aggregated notification to the initiator
- per-recipient worker events for a tracked batch -> do not emit separate initiator-facing `email.sent` / `email.failed` notifications
- duplicate delivery event with same `correlation_id` inside one `operation_id` -> ignore
- queue failure before worker delivery -> count it toward the same batch summary
- hidden tracking row still incomplete -> exclude from notifications list and unread count
- hidden tracking row reaches realtime/frontend state -> ignore it and still allow the later finalized notification with the same id to appear
- final email-result notification arrives with `toast_channel=system` -> do not show business push; show only system toast plus center update

### 5. Good/Base/Bad Cases
- Good: 10 invitations started, 7 delivered, 2 worker failures, 1 queue failure -> initiator gets one final summary with `7/10`, partial success, no burst of 10 notifications.
- Base: one-off email flow without batch metadata may still use ordinary per-email `email.sent` / `email.failed`.
- Bad: create one system notification per recipient for a batch operation and flood the notification center, or emit a “success” summary before worker delivery finishes.

### 6. Tests Required
- Unit: worker feedback with one `operation_id` finalizes exactly one notification after the last delivery event.
- Unit: queue-only total failure finalizes one `email.failed` aggregated summary without waiting for worker events.
- Unit: duplicate delivery `correlation_id` inside one batch does not increment counts twice.
- Unit/Frontend: tracking-only realtime notification is ignored, and the finalized visible notification with the same id still updates state and shows push UI.
- Unit/Frontend: `toast_channel=system` email result emits `system.toast` and skips the bottom-right business notification push.
- Integration: BFF/request/invite flows pass operation metadata through the existing adapters where required.

### 7. Wrong vs Correct
#### Wrong
- Treat every recipient result as an independent initiator-facing system notification for batch operations.

#### Correct
- Use operation metadata plus one hidden tracking notification row, then publish one final aggregated initiator-facing result when the batch is fully resolved.

## Получатели модерации регистрации

`user.review_required` адресуется admin и superadmin; для contractor lifecycle также security officer.
Контрагент на проверке не получает административное уведомление. Инициирующий администратор не исключается общим фильтром автора.
Источник текущего отбора — `ProcessNotificationEventHandler._handle_user_review_required`.
