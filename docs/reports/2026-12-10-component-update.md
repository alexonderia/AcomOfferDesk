# Обновление компонентов без MinIO — 10 декабря 2026

Ветка `v3`, исходный commit `019c1ab8`; изменения не закоммичены.
Поручение пользователя: обновить всё, кроме MinIO. Работа начата 9 декабря,
завершение и проверки — 10 декабря, в основной сессии. Обновлён локальный
Docker runtime. VPS, commit/push и изменение схемы БД не выполнялись.
Сохранены предыдущий CVE-отчёт и чужой незакоммиченный SQL в `order_database`.

## Версии и изменения

| Компонент | Было | Стало |
|---|---|---|
| RabbitMQ | 3.13.7 | 4.4.1, пакеты Alpine обновлены при сборке |
| Внешний PostgreSQL | 16.13 | 16.16, pg_cron, обновления Debian |
| Flyway IAM | 10.22.0 | 13.13.0, пакеты Alpine обновлены при сборке |
| Flyway в отдельном проекте БД | 12.1.0 | 13.13.0, пакеты Alpine обновлены при сборке |
| Node в Docker/CI/localtunnel | 22/20 | 26 LTS (образ 26.14.0) |
| React | 18.3.1 | 19.3.1 |
| MUI | 5.18.0 | 9.6.0 |
| Vite / Vitest | 7.3.8 / 4.1.12 | 8.4.2 / 5.1.2 |
| TypeScript | 5.9.3 | 6.0.3; ветка 7 пока несовместима с typescript-eslint |
| FastAPI / Uvicorn | 0.163.2 / 0.30.6 | 0.166.0 / 0.56.0 |
| Gunicorn / SQLAlchemy | 22.0.0 / 2.0.35 | 27.0.1 / 2.1.10 с asyncio extra |
| Pydantic / asyncpg / aio-pika | 2.9.2 / 0.29.0 / 9.4.3 | 2.14.4 / 0.32.0 / 10.2.3 |
| PyMuPDF / OpenCV / pypdf | 1.27.2 / 4.13.0.92 / 6.21.4 | 2.2 / 5.1.0.95 / 7.3.1 |
| Cloudflared | 2026.6.1 | 2026.12.0 |
| PgAdmin в проекте БД | 8 | 9.19 |

Остальные прямые Python/npm зависимости и инструменты проверены и обновлены
до актуальных совместимых версий; полные pins/lockfile находятся в manifests.
Python остаётся на поддерживаемой 3.12.16, Nginx — на stable 1.30.8;
их образы пересобраны. MinIO остаётся RELEASE.2025-09-07T16-13-09Z,
Python SDK `minio==7.2.15` сохранён. Сверка Docker ID и image ID подтвердила,
что контейнер MinIO не пересоздавался и его образ не изменён.

Профили tunnel и неработающий PgAdmin не запускались: скачаны новые образы
и обновлена конфигурация будущего запуска. Ngrok закреплён digest скачанного
образа, localtunnel — npm-версией 2.0.2. Обновление отдельного владельца БД
сохранено в `C:/Users/alexonderia/Work/order_database/docker-compose.yml`.
Скачанный Ngrok сообщает версию 3.39.13.

## Совместимость

- Удалённые MUI system props перенесены в `sx`, прежние props вложенных
  элементов — в `slotProps`. Общие поля сохраняют регистрацию форм,
  автозаполнение, обязательность, отображение ошибок и кнопку показа пароля.
  Обновлены имена иконок и React-типы refs/элементов.
- TypeScript paths больше не используют deprecated `baseUrl`; библиотеки
  стандартной среды согласованы с ES2022. XLSX preview получает Uint8Array,
  сохраняя проверку архива и чтение cached formula values без исполнения кода.
- Для Uvicorn используется отдельный `uvicorn-worker`. SQLAlchemy явно
  устанавливает asyncio extra с greenlet; в прежнем объединённом окружении
  greenlet уже был, поэтому эта зависимость обнаружилась при чистом запуске.
- В Gunicorn 27 отключён необязательный control socket, несовместимый с
  read-only filesystem IAM. Публичных управляющих портов не добавлено.
- Убраны повторяющиеся validation aliases для IMAP credentials: fallback
  к EMAIL_ADDRESS/EMAIL_APP_PASSWORD остаётся в существующем MailSettings.
  Это сохраняет приоритет явно переданных параметров при новых settings.
- Изолированные тесты старых retirement-миграций выбирают конкретные версии
  V1.0.11/V1.0.4, а не последний SQL в каталоге. Применённые SQL не менялись.

## Обновление runtime

Перед обновлением сохранены PostgreSQL dump, RabbitMQ definitions,
согласованные холодные снимки RabbitMQ volume и inventory контейнеров.
Артефакты с данными и credentials не публикуются. Образы, которые Docker
позволял получить по прежнему ID, дополнительно закреплены локальными тегами;
часть прежних image ID уже была недоступна для экспорта/тегирования.

RabbitMQ 3.13 → 4.2.9 → 4.4.1 сначала проверен на отдельном volume без сети,
затем применён к локальному runtime с прежними volume/hostname и проверкой
feature flags. Очереди сохранены. У PostgreSQL сохранены volume и credentials,
выполнено обновление в пределах major 16. Схема и business data не изменялись.
Backend, IAM, file guard, worker, web и proxy пересобраны и переключены;
после смены backend gateway пересоздан для обновления upstream.

RabbitMQ/Flyway используют общий `infra/alpine-runtime/Dockerfile`: поверх
фиксированной версии upstream устанавливаются обновления стабильной Alpine.
Это устраняет отставание системных пакетов официального образа от репозитория.

## Проверки

- Backend unit + integration: **1272 passed, 4 skipped**.
- IAM: **119 passed**; file guard: **90 passed**.
- PostgreSQL/RabbitMQ на одноразовых данных: **18 passed**.
- Frontend: **602 passed / 99 файлов**; TypeScript/Vite build выполнен
  локально и в Docker. Lint: **0 ошибок, 51 предупреждение**.
- Браузерные сценарии меню, нормативов и конструктора доступов: desktop/mobile.
  Общий прогон — **9 passed, 1 timeout**; этот мобильный сценарий повторно
  отдельно прошёл (**1 passed**). API тестов изолирован, реальные данные не менялись.
- `npm audit`: **0**. `pip-audit` установленных runtime пакетов: **0**
  для backend (64), IAM (38), file guard (26), worker (13), без пропусков.
- Flyway 13.13.0 успешно выполнил **validate 6 IAM migrations** на существующей
  БД; migrate/repair не запускались.
- Smoke: web/gateway, backend health, BFF login redirect, JWKS, закрытый
  internal IAM endpoint, PostgreSQL, read-only S3 и AMQP — успешно.
- IAM RBAC соответствует матрице. Строгая сверка аккаунтов без repair вернула
  **exit 2** из-за двух неактивных IAM bindings; missing/orphan accounts нет.
  Эти связи не активировались и не удалялись: очистка реальных данных в задачу
  обновления компонентов не входит. Это ограничение проверки, а не зелёный gate.
- Dev/prod-like/prod Compose, архитектурные границы, Markdown-ссылки,
  русские тексты и чистота diff проверены успешно.

## CVE и ограничения

Позднее 10 декабря выполнена отдельная [пересборка gosu](2026-12-10-postgres-gosu.md).
Приведённая ниже таблица сохраняет состояние до этого исправления;
после него PostgreSQL-образ имеет 0 critical / 0 high на повторном scan.

Повторно проверены готовые образы Docker Scout; это отдельная проверка от
успешных тестов. JSON/SARIF и результаты feed сохранены в
`artifacts/dependency-update-2026-12-09/`. Предыдущий
[CVE-отчёт](2026-12-09-cve-build-review.md) сохраняет исходную точку сравнения.
Состав пакетов ОС и сведения Scout могут меняться после даты этого прогона.

| Образ | До: critical / high | После: critical / high |
|---|---:|---:|
| RabbitMQ | 6 / 39 | **0 / 2** |
| PostgreSQL с pg_cron | 12 / 78 | **4 / 30** |
| Flyway IAM | 5 / 56 | **0 / 12** |
| Backend | 0 / 6 | 0 / 6 |
| IAM, file guard, worker, каждый | 0 / 1 | 0 / 1 |
| Web и общий proxy, каждый | 0 / 2 | 0 / 2 |

Четыре critical PostgreSQL относятся к Go stdlib внутри `/usr/local/bin/gosu`;
это не четыре critical сетевого SQL-сервера. Достижимость уязвимых функций
из этого helper не доказана. Сам PostgreSQL обновлён до актуального minor,
пакеты Debian — до доступных стабильных обновлений.
В Python остаются bundled SBOM setuptools и пять Expat high у backend.
Два high Alpine связаны с musl/busybox; новые zlib 1.4-r0 и OpenSSL 3.5.10-r0
установлены в RabbitMQ/Flyway. Старый Brotli finding Flyway из CISA KEV устранён;
свежая сверка оставшихся CVE с каталогом CISA версии 2026.12.08 совпадений не дала.
Версия Scout — 1.28.0, отдельный идентификатор снимка его базы не предоставлен.

Оставшиеся findings требуют оценки применимости и мониторинга исправлений;
обновление не является утверждением об отсутствии всех CVE. Особенно это
относится к исключённому MinIO, bundled metadata Python и Go stdlib в gosu
официального PostgreSQL-образа. Внешний pentest и production E2E не выполнялись.
Большой frontend chunk и предупреждения hooks требуют отдельного разбора;
правила lint ради успешной проверки не отключались.
