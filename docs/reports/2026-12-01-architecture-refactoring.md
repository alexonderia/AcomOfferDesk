# Рефакторинг архитектуры AcomOfferDesk

Дата: 2026-12-01. Ветка: `v3`, рабочее дерево поверх `05d0626`.
Окружение: Windows, Python 3.12 в `.venv`, Node/Vite, Chromium, Docker Desktop Linux.
Изменения подготовлены локально; commit, push, deploy и изменение рабочих данных не выполнялись.
Исходный незакоммиченный DOCX сохранён.

## Результат

Выполнен [согласованный проход рефакторинга](../development/refactoring-plan.md).
Подготовлены dev-зависимости и изолированный PostgreSQL/RabbitMQ job с закреплённой исходной
схемой. Устранён конкурирующий с TypeScript сгенерированный Vite config; compiler artifacts
перенесены в ignored cache. Число frontend test workers ограничено четырьмя.

Deploy проверяет успешный CI и точный текущий SHA `test`, повторно сверяет revision на сервере,
выполняет validate/migrate без автоматического repair. RabbitMQ получает постоянный том и
стабильный hostname; preflight сохраняет существующие значения и отказывает при небезопасной
подмене. GitHub Actions workflow и SSH rollout в этом прогоне не запускались.

`notification_outbox` атомарен с бизнес-транзакцией; dispatcher восстанавливает публикации.
`notification_inbox` защищает от конкурентного повторного применения. Consumers используют
ограниченные retries и карантин. Известный SMTP-результат повторяется отдельно от отправки письма.
Начальная недоступность брокера больше не оставляет backend consumer выключенным до restart.

Удаление файлов сохраняет задачу в БД и выполняется после commit. Каждая задача привязана к
неизменяемому bucket/key; повторная загрузка при pending deletion получает новое поколение.
Запоздавший DELETE старого ключа не удаляет новое содержимое.

Push откладывается до commit и распространяется между runtime через RabbitMQ. Sender
регистрируется composition root, что устраняет обратную зависимость notification service от runtime.
Backend use cases пользователей разделены, контракты заявок/КП/планов вынесены в domain,
отчётные запросы планов и форматирование receipts получили самостоятельных владельцев.
Авторизация скачивания вынесена из route; status action использует тот же service check, что операция.

Состояние, polling и сохранение карточки заявки перенесены в controller; grants — в feature hook
с защитой от поздних ответов. Алгоритмы таблицы и обход оргструктуры отделены от UI.
Устаревшая browser fixture `/source-files` приведена к действующему backend DTO.

## Проверки

| Проверка | Результат |
|---|---|
| Backend unit + integration | 1220 passed, 4 skipped |
| Изолированный PostgreSQL 16 + RabbitMQ 3.13.7 | 10 passed |
| IAM | 100 passed |
| File guard | 90 passed |
| Frontend unit | 540 passed, 94 файла |
| Chromium desktop/mobile, изолированные API fixtures | 22 passed |
| Frontend lint и production build | Успешно |
| Backend Docker build и Linux import smoke без сети | Успешно |
| Architecture, Markdown links, mojibake, git diff whitespace | Успешно |
| Compose dev/test/prod и внешний RabbitMQ volume | Конфигурации валидны; runtime не запускался |

PostgreSQL-проверки охватывают rollback outbox, конкурентный inbox, восстановление после
publish/commit сбоя, параллельных dispatchers, удаление и повторное использование файлов,
смену поколения blob, push после commit и доставку между двумя runtime после restart.
RabbitMQ-проверки используют настоящий брокер для delayed retry и карантина некорректного
сообщения. Все созданные тестовые контейнеры удалены; использовались отдельные временные БД
и тома, без подключения к рабочему `project_net`.

Логи локальных прогонов находятся в ignored `artifacts/refactor-*.log`; исторические результаты
не использовались как подтверждение текущей версии. Проверки deploy gate и сохранения
RabbitMQ volume/hostname входят в backend unit suite и выполняют workflow fragments с doubles.

## Ограничения и внедрение

- Новая миграция `V1.0.10__durable_background_work.sql` применялась только в одноразовой тестовой БД.
  SQL-снимок нужно согласовать с владельцем `order_database` перед выпуском.
- При обновлении требуется сохранить том и hostname RabbitMQ, остановить старые обработчики,
  выполнить backup/validate/migrate и запустить согласованные версии приложения и workers.
- Изолированные PostgreSQL-тесты выполняют SQL снимка и миграций; Flyway history конкретного VPS
  и GitHub Actions permissions проверяются отдельно при rollout.
- MinIO в тестах транзакционных сценариев заменён adapter fake. Реальные S3/SMTP, IAM-связанные
  live/E2E и аварийный перезапуск полного production stack не проверялись.
- Транзакционная гарантия outbox относится к process events. Прочие внешние email callbacks и
  постановка delayed email сохраняют прежние контракты. Неопределённая SMTP-доставка требует разбора;
  гарантия однократной отправки письма не заявляется.
- На локальных frontend тестах остаются существующие предупреждения React `act(...)`, на Python —
  deprecation warnings. Они не скрывались настройками тестов.

Операционные команды, гарантии и срок хранения: [доставка уведомлений](../development/notification-service.md).
Файлы и поколения blob: [безопасность файлов](../file-security.md).
