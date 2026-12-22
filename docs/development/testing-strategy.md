# Стратегия тестирования

## Команды и окружение

- Backend unit: `./scripts/test-unit.ps1` или `./scripts/test-unit.sh`.
- Backend integration: `./scripts/test-integration.ps1` или `./scripts/test-integration.sh`.
- IAM: `./scripts/test-iam.ps1` или `bash scripts/test-iam.sh`.
- File guard: `./scripts/test-file-guard.ps1` или `bash scripts/test-file-guard.sh`.
- Frontend: `npm --prefix web run lint`, `npm --prefix web run test:unit`, `npm --prefix web run build`.
- Локальные ссылки документации: `python scripts/check_docs.py` (также выполняется в CI).
- Русские тексты: `python scripts/check_mojibake.py`.
- Release gate: `./scripts/test-release.ps1 -EnvFile .env.dev` или `ENV_FILE=.env.dev ./scripts/test-release.sh`; E2E включается отдельным флагом.

Python-команды выполняются в окружении проекта с установленными зависимостями. Указывайте `PYTHONPATH` для соответствующего пакета, поскольку backend и IAM запускаются раздельно.

При изменении зависимостей проверяйте `npm --prefix web audit --json`, фактически
установленные Python-пакеты каждого runtime через отдельное окружение `pip-audit`
и собранные Docker-образы сканером системных пакетов. Указывайте дату базы
уязвимостей, образ и оставшиеся findings; отсутствие ошибок unit tests не заменяет
эти проверки. Для JWT дополнительно проверяются обязательные claims, фиксированный
алгоритм и совместимость корректных токенов со старыми ключами.

Backend dev-окружение и CI устанавливают `python -m pip install -r backend/requirements-dev.txt`.
SQLite-драйвер и версии pytest задаются здесь вместе, а не наследуются от окружения IAM.

Изолированные PostgreSQL/RabbitMQ-регрессии: `python scripts/test-postgres.py --with-broker`
из Python-окружения проекта. Runner создаёт временные контейнеры с отдельными случайными
именами, паролями и localhost ports и удаляет их после завершения. Он не использует runtime env,
сеть `project_net` или существующие БД. Входная схема закреплена commit и SHA-256 в
`backend/tests/postgres/baseline/manifest.json`; поверх неё применяются все rollout SQL-миграции.
Проверяются triggers/chat scope, атомарность outbox/inbox, конкуренция dispatcher, повтор после
сбоя, rollback файлов, поколения blob, push после commit и доставка между realtime runtime.
Этот job включён в CI. Без runner PostgreSQL-тесты пропускаются, а не обращаются к runtime БД.
RabbitMQ в изолированных тестах использует образ 4.4.1-management-alpine,
PostgreSQL — 16.16. Эти версии согласованы с целевым обновлением runtime.
Для проверки обновления доступны `ACOM_TEST_RABBITMQ_IMAGE` и `ACOM_TEST_POSTGRES_IMAGE`.

`python scripts/check_architecture.py` проверяет направления импортов и eager import cycles.
Frontend unit tests ограничены четырьмя workers для предсказуемой нагрузки на память и CPU.
Единственный Vite/Vitest config — `web/vite.config.ts`. TypeScript сохраняет служебные
declarations и build info в `web/node_modules/.cache/vite-config`; сгенерированный JS рядом
с исходником не должен перекрывать TypeScript-конфигурацию.

Для проверок IAM и file guard установите также `iam/requirements-dev.txt` и
`file_guard/requirements.txt`. Backend tests задают `EMAIL_ENABLED=true`, если
значение не передано через окружение; отдельные no-mail tests явно переключают
режим. Локальный `.env` с отключённой почтой не должен менять исходный тестовый режим.

Release gate включает backend unit/integration, IAM и file guard, затем live
smoke, строгую сверку IAM и frontend lint/tests/build. Проверка не исправляет RBAC
по умолчанию: изменение разрешается только явным `-RepairIamRbac` либо
`REPAIR_IAM_RBAC=true`. Пропуск E2E не подтверждает готовность стенда к деплою.

## Локальный обязательный контур

1. Backend unit/integration tests.
2. IAM и file guard tests.
3. Frontend lint, unit tests and build.
4. Automated forbidden runtime integration scan:
   `backend/tests/unit/test_forbidden_integrations.py`.
5. `docker compose ... config` for supported overlays.

## Security focus

Проверяются local RS256 validation с ACTIVE/RETIRING key ring,
issuer/audience/kid, expiry, required claims, IAM binding, blocked
user/account, refresh rotation/revoke, logout, CSRF, live/readiness и
недоступность IAM. Любая ошибка должна завершаться fail-closed.

## Authorization focus

Проверяются effective permissions из IAM, individual grants, role-inherited permissions после удаления grant, неизвестные permissions, Acom unit hierarchy, request/offer visibility и domain policies. `users.id_role` не должен создавать permissions.

### Видимость Request для Contractor

Новая заявка, созданная Operator и остающаяся на Operator, является внутренней
рабочей заявкой: Contractor не видит её в списке, не открывает contractor view
и не создаёт Offer, в том числе при общем root unit. После штатного назначения
владельца не-Operator применяются
существующие ограничения root-unit scope и hidden contractors; только
допустимый Contractor получает доступ к заявке и видит её текущего
ответственного. Это правило защищается lifecycle regression tests и не требует
отдельного publication/status механизма. AOD-BL-002 является Specification
Sync / Regression Protection, а не production defect: текущая роль Operator
служит только отрицательным lifecycle-invariant, а не whitelist ролей для
публикации.

### REQ-003: закрытие Request и final_amount

При ненулевом `initial_amount` сервер разрешает закрытие только с исходной
суммой либо с суммой принятого Offer, если она указана. Нулевой `initial_amount`
сохраняет особое правило: итоговая сумма должна быть положительной. Создание
Request без initial amount запрещено. Неразрешённый `submitted` Offer блокирует закрытие; при ошибке
не изменяются `status`, `closed_at` и `id_offer`. Полный ручной и API-кейс:
[`req-003-request-closure.md`](../qa/manual-regression.md).

## Live smoke

Локальная проверка конструктора доступов: `npm --prefix web run test:browser:local -- user-access.spec.ts`.

Постоянство меню между разделами: `npm --prefix web run test:browser:local -- menu-stability.spec.ts`.
Сценарий переключает «Отзывы», «Пользователи → Контрагенты» и «Нормативные документы» с клавиатуры,
проверяет состав и координаты основного меню на desktop/mobile и активный раздел.
У суперадмина проверяется отсутствие отдельного пункта контрагентов и доступность
категории внутри пользователей; отдельный вход оператора проверяется в сценарии нормативов.
API полностью изолирован; рабочие данные не используются. Unit-проверки
`buildHeaderConfig.test.ts` дополнительно сравнивают структуру меню семи внутренних
ролей на списках, дашбордах, странице системы, карточках заявки и КП.

Каталоги нормативов: `npm --prefix web run test:browser:local -- normative-catalogs.spec.ts`.
Сценарий изолирует API-запросы, проверяет фильтр столбца «Подразделение» на desktop
и в карточках mobile, выбор каталога клавиатурой в общей форме добавления файла,
отсутствие загрузки без выбранного подразделения, передачу `unit_id` независимо
от фильтра списка, распределение прежнего
документа, выбор одного подразделения, перенос между своими каталогами, режим
только для просмотра, desktop/mobile и отсутствие переполнения страницы. Дополнительный сценарий
проверяет переходы оператора через боковое/мобильное меню к каталогам, выданным
индивидуально, включая пустой каталог без действия загрузки.
Миграции нормативов и IAM, сохранность старых документов и работу глобального
индивидуального grant на реальных repositories проверяет отдельный временный
PostgreSQL: `.venv/Scripts/python.exe scripts/test-postgres.py -k "normative or iam_cleanup or individual_global"`.
На desktop/mobile проверяет открытие отдельного конструктора из карточки по
серверному action flag, загрузку каталога только по нажатию, возвращение в профиль
с восстановлением фокуса, подтверждение потери черновика, раскрытие инструкции
и выбор с клавиатуры, сохранение индивидуальных
прав с сохранением скрытых поиском назначений и прав роли, отсутствие старых
запросов делегирования и горизонтального переполнения. API полностью подставляется
тестом; runtime-данные не используются. Backend unit/integration отдельно
проверяют весь каталог, IAM-привязку, запреты для других ролей и себя, валидацию
и GET/PUT-контракт.

Локальная браузерная регрессия навигации из иерархии и сохранения дедлайна `review`:
`npm --prefix web run test:browser:local`. Отдельная конфигурация собирает frontend
и поднимает preview на `127.0.0.1:4177`; все API-запросы подставляются тестом.
Проверяются desktop 1440×1000 и mobile 390×844, история Назад/Вперёд, поиск и выбор
сотрудника в диалоге назначения, выбор даты через клавиатуру внутри календаря,
сохранение и reload. Нужен установленный Chromium
для Playwright. Это проверка frontend и не заменяет live-проверку backend или доставки.

`web/browser-tests/hierarchy-overview.spec.ts` в этом же локальном контуре проверяет
независимые деревья нескольких подразделений, раскрытие с клавиатуры, поиск сотрудника
в свёрнутой ветви, открытие полного состава и назначение из отдельного списка
нераспределённых с обновлением дерева. Проверки выполняются на desktop и mobile,
API полностью подставляется тестом; реальные данные не изменяются. Снимки страницы
сохраняются в `artifacts/br-acom-browser/`.

Основные проверки 47 исходных QA-сценариев автоматизированы в `web/e2e/qa47.regression.spec.ts`. Генератор `backend/tests/runtime/seed_qa47.py` создаёт отдельный набор для локального стека без почты; credentials не хранятся в Git. [Метод, воспроизведение и границы покрытия](../reports/qa/2026-11-02-expanded-regression.md). Чат проверяется в двух браузерных контекстах, включая восстановление сети и запрет кадров на открытом WebSocket после отзыва членства.

PostgreSQL-регресс новой миграции: `backend/tests/sql/qa_v108_regression.sql` запускать через `psql -v ON_ERROR_STOP=1` на мигрированной копии. Fixtures откатываются транзакцией. Сквозные тесты режима без почты — `web/e2e/no-mail.remediation.spec.ts`; переключение на включённую почту — `email-mode-transition.spec.ts`. Они требуют `E2E_QA_CREDENTIALS` с отдельными тестовыми identity, второй также требует `E2E_EXPECT_EMAIL_ENABLED=true` и управляемого почтового окружения. [Фактические результаты и ограничения](../reports/qa/2026-11-02-runtime-verification.md).

Регрессия ручного QA и режима без почты: [чеклист](../archive/qa/2026-11-10-no-mail-regression-checklist.md), [результаты реализации](../archive/qa/2026-11-02-remediation-progress.md). Новые тесты покрывают прямую выдачу credentials, идемпотентность без сброса, смену пароля и отзыв refresh/browser sessions, отсутствие почтовых обращений, точный ИНН, сохранение автора/времени feedback и пересчёт chat memberships. Repository-тесты используют SQLite; выполнение PostgreSQL-функции требует отдельной проверки на PostgreSQL.

`scripts/smoke-infra.*` работает с поднятым stack. `scripts/check-iam.*` сверяет и при явном repair синхронизирует RBAC. E2E требует заранее подготовленные IAM credentials; автоматического identity-provider provisioning нет.

## Каталог тестов

- `backend/tests/unit` — domain/service/auth unit tests;
- `backend/tests/integration` — FastAPI and cross-service contracts with fakes;
- `iam/tests` — credentials, token/session security, RBAC and grants;
- `web/src/**/*.test.ts(x)` — frontend unit/component tests;
- `web/e2e` — Playwright smoke/extended scenarios;
- `scripts/smoke-infra.*` — live environment connectivity and public perimeter;
- `scripts/check-iam.*` — IAM RBAC seed report and account reconciliation;
- `scripts/test-release.*` — aggregated release gate.

E2E login uses `/api/v1/auth/login` and prepared IAM credentials. Test scripts do not create accounts through a removed identity provider.

## Test coverage map

| Контур | Основное покрытие |
|---|---|
| IAM credentials, sessions, refresh/revoke | `iam/tests/test_authentication_flow.py`, `iam/tests/test_api_security.py` |
| Role permissions и individual grants | `iam/tests/test_permission_grants.py`, backend delegation tests |
| JWT issuer/audience/kid/expiry/unknown claims | `backend/tests/unit/test_iam_authentication_unit.py` |
| BFF callback/refresh/logout/cookies/CSRF | backend auth integration/unit tests |
| IAM binding only | `backend/tests/unit/test_iam_authentication_unit.py` |
| Unit scope и domain policies | backend service/policy/integration tests |
| Frontend session/permission guards | `web/src/**/*.test.ts(x)` |
| Browser login/logout | `web/e2e/auth.smoke.spec.ts` |
| Compose/runtime smoke | `backend/app/scripts/smoke_services.py`, `scripts/smoke-infra.*` |

Security regression должна оставаться fail-closed для invalid/expired JWT, неверных issuer/audience/kid, отсутствующего IAM binding, blocked account, revoked refresh, CSRF failures и IAM unavailability.

## Auth test scenarios

- valid IAM login creates HttpOnly session cookies;
- invalid password and blocked account do not create a session;
- missing IAM binding rejects an otherwise valid token;
- invalid/expired token, issuer, audience, algorithm or kid returns unauthorized/unavailable without fallback;
- refresh rotates the session; revoked/expired refresh clears it;
- logout is idempotent and clears local cookies;
- role changes and individual grant add/remove appear after token/session refresh;
- removal of an individual grant preserves the same permission when it is inherited from the role;
- unknown permissions are rejected;
- missing/invalid CSRF blocks state-changing calls;
- IAM outage fails closed;
- unit hierarchy and request/offer visibility remain enforced by Acom policies.
