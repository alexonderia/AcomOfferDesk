# Документация AcomOfferDesk

Здесь находятся действующие инструкции и контракты. [Отчёты](reports/README.md) фиксируют состояние конкретной версии и окружения; [архив](archive/README.md) содержит предыдущие решения и выгрузки. Инструкции для агентов — [AGENTS.md](../AGENTS.md).

## Продукт и архитектура

- [Обзор приложения и границы ответственности](product/project-overview.md)
- [Runtime: сервисы, gateway и БД](product/runtime-architecture.md)

## Разработка и проверка

- [Руководство разработчика](development/developer-guide.md)
- [План рефакторинга и порядок внедрения](development/refactoring-plan.md)
- [Backend: слои, данные, ошибки и логирование](development/backend-guidelines.md)
- [Frontend: компоненты, состояние, типы и UI](development/frontend-guidelines.md)
- [Обратная связь: форма, автор, вложения и просмотр](development/feedback.md)
- [Жизненный цикл заявок и КП](development/request-offer-lifecycle.md)
- [Целевые правила приёма писем, распределения и изменений БД](development/inbound-mail-processing.md)
- [Интеграция входящей почты и локальное обновление контейнеров, 2026-12-11](reports/2026-12-11-inbound-mail-integration.md)
- [Выделение спецификации из договора и закрытые исходники](development/request-specification.md)
- [Тестирование: команды, каталог, покрытие и smoke](development/testing-strategy.md)
- [Повторяемая ручная регрессия](qa/manual-regression.md)
- [Пользовательские руководства: содержание, роли и иллюстрации](development/role-guides.md)

## Доступ и файлы

- [IAM, BFF, регистрация, сессии и пароли](security/auth-and-onboarding.md)
- [Permissions, grants, unit scope и контрагенты](security/permissions-matrix.md)
- [Очистка прав и переход на нормативы подразделений](development/permission-cleanup-plan.md)
- [Конструктор доступов: инструкция и зависимость прав от units](security/permissions-matrix.md#конструктор-доступов-суперадминистратора)
- [Безопасность загрузки файлов](file-security.md)
- [Предпросмотр файлов](operations/file-preview.md)

## Эксплуатация

- [Окружения и compose](operations/environments.md)
- [Локальный SMTP/IMAP-стенд и ручная проверка писем](operations/mail-test-lab.md)
- [Эксплуатация IAM и ротация ключей](iam/operations.md)
- [Backup и restore IAM](iam/backup-restore.md)
- [Миграция локальных тестовых IAM-аккаунтов](iam/local-account-migration.md)
- [Работа без почты и управление паролями](operations/no-mail-accounts.md)
- [Панель состояния системы](operations/system-status.md)
- [Матрица событий и получателей уведомлений](operations/notifications-matrix.md)
- [Технический контракт доставки уведомлений](development/notification-service.md)
- [Технические работы и fallback gateway](operations/maintenance.md)
- [Переход с ноябрьского dev на v3 для DevOps](operations/dev-november-to-v3.md)
- [Основная БД и Flyway на VPS](operations/order-database-vps.md)
- [VPS troubleshooting](operations/vps-troubleshooting.md)
- [Продвижение веток](operations/branch-merge-policy.md)
- [Production environment](release/production-env.md)
- [Release checklist](release/release-checklist.md)

## Изменения продукта

- [Удаление кабинета контрагента и чатов: устройство, причины, rollout и восстановление](reports/2026-12-02-contractor-access-and-chat-removal.md).

## Правила обновления

Изменение поведения сопровождается правкой соответствующего тематического документа. Не копируйте целиком один контракт в разные документы: добавляйте ссылку.
Отчёты называются `YYYY-MM-DD-topic.ext`; в тексте указываются версия, окружение, реальные результаты и ограничения. Файлы debug/сборок помещаются в игнорируемый `artifacts/`.
Проверка локальных Markdown-ссылок: `python scripts/check_docs.py`.
