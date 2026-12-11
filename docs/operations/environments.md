# Окружения и запуск

## Compose contract

Основной stack запускается из `docker-compose.yml` с нужным overlay:

RabbitMQ использует постоянный том `rabbitmq_data`. Новое окружение создаёт
`acomofferdesk_rabbitmq_data`. Перед обновлением существующего окружения нужно сохранить имя
тома, уже подключённого к `/var/lib/rabbitmq`, и указать его в private compose env как
`RABBITMQ_DATA_VOLUME=<существующий_том>`, `RABBITMQ_DATA_VOLUME_EXTERNAL=true`.
Также сохраняется прежний `.Config.Hostname` как `RABBITMQ_HOSTNAME`; новое окружение использует
стабильный `rabbitmq`. Имя узла определяет каталог данных RabbitMQ, поэтому при смене контейнера
его следует сохранять вместе с томом ([контракт RabbitMQ](https://www.rabbitmq.com/docs/configure)).
Deploy preflight делает это автоматически для существующего volume mount и отказывается
подменять другой явно заданный том, hostname или bind mount. Нестандартный nodename/longname
требует отдельной конфигурации и останавливает автоматический rollout. При ручном rollout настройки задаются
до `compose up`; не удаляйте старый контейнер до определения имени тома. Замена тома требует
отдельного переноса данных. Обычный rollout не очищает очереди и не использует `down -v`.

```powershell
docker compose --env-file .env.dev -f docker-compose.yml -f docker-compose.dev.yml config --quiet
docker compose --env-file .env.dev -f docker-compose.yml -f docker-compose.dev.yml up -d --build
```

Production-like использует `.env.prod-like` и `docker-compose.prod-like.yml`; production — соответствующий private env и `docker-compose.prod.yml`. PostgreSQL доступен через внешнюю сеть `project_net`.

Перед сборкой выберите runtime env через `APP_RUNTIME_ENV_FILE` и явно задайте `EMAIL_ENABLED` в файле `--env-file`. Для бизнес-писем независимо задайте `BUSINESS_EMAIL_ENABLED`; без него сохраняется fallback на первый флаг. Шаблоны окружений отключают оба. Compose отклоняет пустой `EMAIL_ENABLED` и явно передаёт оба флага в backend и mail-sender. Интерфейс получает их через session API без пересборки. Вне Compose старое значение по умолчанию остаётся `true`.

`EMAIL_ENABLED=false` включает создание аккаунтов с паролем из UI и отключает парольные письма. Бизнес-рассылка определяется `BUSINESS_EMAIL_ENABLED`, приём — `MAIL_RECEIVER_ENABLED`. При полностью выключенной почте почтовые настройки необязательны. Для бизнес-отправки нужны SMTP credentials, для приёма — IMAP credentials и служебный токен; для автоматической привязки также `REPLY_EMAIL_TOKEN_SECRET`. Порядок применения — [работа без почты](no-mail-accounts.md).

Исключение нового входящего потока: Compose profile `mail` добавляет отдельный
`mail-receiver` с минимальным environment без DB/IAM/MinIO credentials и без публичных
портов. Он включается через `MAIL_RECEIVER_ENABLED=true` независимо от `EMAIL_ENABLED`;
в этом режиме backend отключает старый polling. Параметры receiver и backend,
включая общий `MAIL_RECEIVER_SERVICE_TOKEN`, передаются из одного `--env-file`.
Приём сохраняет письма, готовит файлы, распределяет в КП и поддерживает ручной отстойник.
[Контракт и ограничения этапа](../development/inbound-mail-processing.md#отдельный-приём-реализация-второго-этапа).

Образы собираются из корня проекта через основной Compose и overlay окружения; runtime env не является build argument. Проверка `config --quiet` выполняется до сборки/пересоздания. CI-развёртывание также валидирует конфигурацию до миграций. Для существующих окружений перед обновлением добавьте явный `EMAIL_ENABLED` в их private env.

Backend также выполняет локальное извлечение спецификаций из DOCX/XLSX/PDF и
сканов. Его образ содержит пакеты OCR `rus`/`eng`; новые сервисы не добавляются.
Gateway допускает multipart до 21 МиБ на маршрутах создания заявки и подготовки
спецификации, а также отправки обратной связи с вложениями, и ожидает их ответ до
150 секунд. См. [контракт обратной связи](../development/feedback.md). Перед обновлением backend применить
миграцию закрытых исходников; [контракт](../development/request-specification.md).

## Безопасность образов и локальных портов

`mail-sender` заменяет прежний `notifications_worker` и получает только mail/RabbitMQ
настройки из Compose `--env-file`, без общего runtime env с DB/IAM/MinIO secrets.
Перед переключением остановить старый worker через `sh scripts/stop-legacy-mail-worker.sh`;
скрипт проверяет его service/project labels и ничего не удаляет. Не запускать оба
отправителя одновременно. Шаг уже включён в workflow и installer для будущего rollout;
само изменение кода не переключает работающие контейнеры.

Dev-порты RabbitMQ (5672/15672), MinIO (9000/9001) и панели tunnel (4040)
публикуются только на `127.0.0.1`. Публичный вход приложения остаётся через gateway.
Перед пересозданием stateful-сервисов сверяйте фактические mounts и hostname
RabbitMQ с private env: смена node name или volume может открыть пустую базу.
Не используйте `down -v` для обновления образов.

Python-образы устанавливают обновления системных пакетов и pip 26.3 до runtime
requirements; web использует `npm ci`. Web, gateway и maintenance используют
Nginx 1.30.8. Сборки с кешем не заменяют регулярное обновление базовых образов
и сканирование готового runtime: `npm audit`/`pip-audit` не проверяют пакеты ОС.
Версии RabbitMQ/MinIO обновляются отдельно с проверкой совместимости и backup;
закрытые порты уменьшают поверхность атаки, но не устраняют уязвимости образа.

Целевые версии после обновления компонентов декабря 2026: RabbitMQ 4.4.1,
Flyway 13.13.0, Node.js 26 LTS в Docker/CI. Переход существующего RabbitMQ
3.13 выполняется через 4.2 с проверкой feature flags и backup, а не прямой
заменой тега на прежнем томе. Команда обычного Compose запуска не выполняет
этот переход автоматически. MinIO и его Python SDK исключены из обновления.
Внешний PostgreSQL остаётся в отдельном проекте `order_database`; его целевая
версия — 16.16 с pg_cron и обновлёнными пакетами ОС, без изменения схемы.

Backend и IAM используют `SQLAlchemy[asyncio]` и отдельный `uvicorn-worker`.
Gunicorn запускается с `--no-control-socket`: управляющий Unix socket не нужен
runtime и не должен создаваться на read-only filesystem IAM.
Повторные скачивания pip при сетевом сбое сохраняют проверку хешей и TLS.

Общий образ proxy собирается из `infra/reverse-proxy/Dockerfile` с обновлением
пакетов Alpine. Вспомогательный `backend/docker-compose.yml` согласован с этим
образом и корневым build context, но не поднимает полный runtime. Для обычного
запуска используйте основной Compose с overlay окружения из корня проекта.

## IAM env

Backend contract:

- `IAM_INTERNAL_BASE_URL`;
- `IAM_PUBLIC_BASE_URL`;
- `IAM_ISSUER`;
- `IAM_AUDIENCE`;
- `IAM_SIGNING_PUBLIC_KEY`;
- `IAM_SIGNING_KID`;
- `IAM_INTERNAL_SERVICE_TOKEN`;
- IAM cookie names и timeout.

Private IAM runtime/signing settings находятся в `.env.iam`; migration DB settings — в `.env.iam-db`.

## Проверки

```powershell
docker compose --env-file .env.dev -f docker-compose.yml -f docker-compose.dev.yml config --quiet
.\scripts\check-iam.ps1 -EnvFile .env.dev
.\scripts\smoke-infra.ps1 -EnvFile .env.dev
```

Smoke проверяет gateway/web, backend health, IAM login redirect, public JWKS, изоляцию internal IAM API, PostgreSQL, MinIO и RabbitMQ.
