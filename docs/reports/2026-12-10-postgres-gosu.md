# PostgreSQL: пересборка gosu — 10 декабря 2026

По поручению пользователя сначала закоммичены предыдущие изменения:

- AcomOfferDesk, ветка `v3`: `9b3de217` — обновление компонентов без MinIO.
- order_database, ветка `units_integrate`: `9bb7214` — версии образов БД/Flyway.

После этих коммитов выполнено отдельное исправление в локальном проекте
`C:/Users/alexonderia/Work/order_database`. Новые изменения gosu не закоммичены;
посторонний незакоммиченный SQL не включался в коммит и не изменялся.
Push и действия на VPS не выполнялись.

## Изменение образа

`gosu 1.20` пересобран на Go **1.27.5** из upstream commit
`29b939aa5bd4dc588af765b8248f6e39150d2565`. Версии PostgreSQL 16.16 и pg_cron,
entrypoint и схема БД сохраняются. Компилятор и govulncheck остаются в build stage.
Сборка проверяет Go module checksums, выполняет `go test ./...` и анализирует
готовый бинарник через **govulncheck 1.10.0**. Флаг `-s` не используется:
символы для анализа уязвимостей сохранены.

Первая сборка с простой заменой бинарника сохраняла старый gosu в нижнем
слое PostgreSQL. Scout показывал обе версии Go: 1.24.6 в ordinal 4 и 1.27.5
в ordinal 25. Поэтому конечный образ сформирован из готового runtime filesystem
без слоя со старым бинарником. Метаданные пакетов ОС и нового бинарника сохранены;
исключения CVE и фильтры подавления не добавлялись.

ENV, entrypoint, command, exposed port, volume и stop signal конечного образа
сравниваются тестом с `postgres:16.16`. Проверка предотвращает потерю настроек
upstream при переносе filesystem в финальную стадию.

## Проверки и результат

- Сборка образа завершилась успешно; новый `gosu --version`:
  `1.20 (go1.27.5 on linux/amd64; gc)`.
- govulncheck: **No vulnerabilities found**.
- `python tests/test_postgres_image.py` в проекте БД: **PASS**. Проверены
  запуск на свежем изолированном volume, UID процесса PostgreSQL, смена UID
  через gosu, создание pg_cron, SQL, сохранение данных после перезапуска
  и штатная остановка с exit code 0. Контейнер без сети, тестовые ресурсы удалены.
- Docker Scout 1.28.0, конечный образ, порог critical/high: **0 / 0**
  вместо **4 / 30**. Проверены все 211 обнаруженных пакетов в этом scan;
  это не утверждение об отсутствии medium/low или ещё неизвестных CVE.
- Локальный контейнер PostgreSQL заменён после нового private pg_dumpall backup;
  прежний образ закреплён тегом `order-database-postgres:before-gosu-20261210`.
  Сохранён рабочий volume `order_database_pg_data`; health — healthy.
- Финальный image ID:
  `sha256:14eed9c402cf71146d33cb74098e5db536a9f410d0f1ffcf521bc0bc03458cfd`.
- Проверка после замены: gateway/web, backend health, IAM/BFF/JWKS,
  закрытый internal IAM API, PostgreSQL, read-only S3 и AMQP.
- Docker ID и image ID MinIO сохранены. SQL-миграции не выполнялись,
  рабочие business data не редактировались.

Исходники исправления: `order_database/Dockerfile`, `docker-compose.yml`,
`tests/test_postgres_image.py`, описание в README. Локальные backup, SBOM,
SARIF и логи: `artifacts/gosu-update-2026-12-10/`, вне Git.

Это продолжение [обновления компонентов](2026-12-10-component-update.md).
Его прежняя таблица CVE описывает состояние до отдельной пересборки gosu.
