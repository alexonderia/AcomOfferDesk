# Матрица permissions

Канонический список permission codes находится в `backend/app/domain/permissions.py`. IAM RBAC seed строится из этого контракта и системных role names из `backend/app/domain/iam_roles.py`.

## Правила

- IAM хранит role permissions и `account_permission_grants`.
- Effective permissions равны union permissions роли и индивидуальных grants.
- Access token содержит только известные application permission codes; неизвестное значение отклоняет token целиком.
- `users.id_role` не создаёт permissions и не является fallback.
- `CurrentUser.role_id` приходит из проверенного IAM system role и может использоваться domain policies как тип участника процесса.
- Unit hierarchy и memberships ограничивают data scope независимо от functional permission.
- Frontend permissions/actions служат для UX; enforcement остаётся на backend.

## Учётные записи сотрудников

Просмотр обратной связи и её вложений требует `feedback.read` (по умолчанию у СА).
`feedback.create` разрешает отправку и не открывает чужие обращения;
`files.download` отдельно не даёт доступа к вложениям обратной связи.
См. [контракт обратной связи](../development/feedback.md).

- `users.password.update` разрешает административный сброс только проверенным ролям `superadmin` и `admin`. Для администратора backend ограничивает цель своим подразделением и вложенными объединениями по активным memberships; карточки без подтверждённой области не получают `actions.can_reset_password`. Сброс своего пароля и паролей любых суперадминистраторов запрещён. Индивидуальные grants других ролей не снимают ролевое ограничение. IAM повторно проверяет роль, permission и сессию; подтверждение подразделения принимает только из доверенного внутреннего вызова Acom. [Контракт и порядок обновления](../operations/no-mail-accounts.md#административный-сброс-пароля-пользователя).


## Назначение роли «Оператор»

Назначать роль «Оператор» при создании сотрудника или смене роли может только суперадминистратор по проверенной IAM-роли (`CurrentUser.role_id`). Это инвариант domain policy: общие `users.create`, `users.role.update_any`, `users.role.update_economy`, включая индивидуальные grants, не дают этого права другим ролям. Проверка выполняется до изменений Acom/IAM, в том числе при повторном запросе регистрации существующего оператора, с почтой и без неё.

Администратор может создавать сотрудников и назначать им только роль «Экономист»; РП/ВЭ сохраняют остальные допустимые роли и ограничения scope. Frontend исключает оператора из назначения для всех, кроме СА; текущая роль существующего оператора может отображаться как недоступное для выбора значение при смене на разрешённую роль. Permission vocabulary, IAM seed и JWT-контракт остаются прежними: отдельного permission для назначения оператора нет.

## Individual access

`contractors.units.manage` назначается IAM seed всем внутренним ролям, включая
оператора и службу безопасности; runtime-права контрагентам не выдаются. Это право
не разрешает изменение профиля, статуса, credentials или состава сотрудников.
`GET /contractors?for_unit_bindings=true` возвращает каталог контрагентов системы,
включая ещё не прикреплённых к подразделению пользователя. Список `root_unit_bindings`
ограничен корневыми подразделениями активных memberships пользователя; СА видит все.
Пользователь без доступных подразделений не может управлять привязками. На PUT сервер
отклоняет чужие unit IDs целиком и сохраняет назначения в недоступных подразделениях.
В дереве доступность карандаша определяется `actions.can_manage_contractors`,
независимо от `can_manage_members`. Удаление охватывает назначения контрагента во всей
ветви выбранного корневого подразделения, включая прежние назначения в дочерних узлах.

При проверке доступности контрагента используются текущие привязки к подразделениям.

Базовое чтение workspace КП у ВЭ/Э ограничено своим подразделением и потомками; расширение до корня требует соответствующего делегирования. Право просмотра не даёт изменения суммы/файлов КП.

`normative_files.read` разрешает скачать норматив без общего `files.download`; файлы заявок и КП это исключение не открывает.

Скрытые исходные файлы из `request_hidden_files` доступны внутренним пользователям,
которым доступна соответствующая заявка (`requests.read` или
`department.requests.read` и действующая область заявки). Контрагентам чтение
запрещено независимо от grants и других связей файла. Прямое скачивание повторяет
эту проверку; отдельное право только для экономистов не вводится.
Флаг `is_specification_source` описывает участие в выделении ТЗ и не изменяет доступ:
обычное скрытое вложение, исходник ТЗ и исторический файл с неизвестным назначением
одинаково закрыты контрагентам.
Удаление скрытого файла требует `requests.files.delete` (либо действующего права
редактирования заявок подразделения) и области редактирования. Дополнительно
сервер разрешает удалять только записи с `is_specification_source=false`;
исходники ТЗ и исторические записи с `NULL` защищены от удаления. DTO `can_delete`
определяет доступность удаления отдельного файла; UI показывает его только при
редактировании карточки.
Добавление закрытого исходника также требует действующего права загрузки файлов
заявки (`requests.files.upload` либо действующее право редактирования заявок
подразделения) и области редактирования. Контрагент не может добавлять исходники.
См. [спецификацию и закрытые исходники](../development/request-specification.md).

Смена собственного пароля требует active и проверки текущего пароля, account/session берутся из авторизации. В собственном профиле `actions.can_manage_credentials=true` при active. Создание с паролем при отключённой почте сохраняет существующие permissions, допустимые роли и unit scope. Преобразование сотрудник/контрагент доступно только СА при отсутствии несовместимых связей.

Department и contractor delegation UI сохраняют изменения только в IAM grants. UI access codes могут оставаться стабильными identifiers, но runtime authorization проверяет соответствующие atomic permission codes. Удаление индивидуального grant не снимает permission, если он наследуется от system role.

## Изменение матрицы

При добавлении или удалении permission необходимо синхронно обновить:

1. `PermissionCodes` и role matrix в backend;
2. IAM seed/report tests;
3. backend policies/actions;
4. frontend guards и tests;
5. этот документ и coverage map.

## Scenario: Request-Scoped Eligible Owners

The owner-picker is intentionally request-scoped. `GET
/api/v1/requests/{request_id}/eligible-owners` returns only active Lead
Economists and Economists to whom the caller can assign that exact request.
The service applies the same permission, current-owner, hierarchy, and unit
subtree checks used by the owner-change mutation, so an individual
`requests.owner.change` grant does not require the unrelated global
`users.read` permission.

The frontend must request the list separately for every editable request and
must use the returned options only for that request. The old global
`/users/request-economists` endpoint must not be restored: it could reveal
staff outside the request-specific management scope. The owner-change mutation
still performs its own authorization; an options list is never authorization
proof.

## Scenario: IAM Individual Permission Grants

### 1. Scope / Trigger
- Trigger: an account needs additional functional permissions without changing its IAM role or the shared role-permission matrix.

### 2. Signatures
- IAM DB: `account_permission_grants(account_id UUID, permission_id BIGINT, granted_at TIMESTAMPTZ)` with composite primary key `(account_id, permission_id)` and cascading foreign keys to `accounts` and `permissions`.
- IAM API: `GET /internal/accounts/{account_id}/permissions`.
- IAM API: `PUT /internal/accounts/{account_id}/permission-grants` with body `{"permissions": ["requests.update"]}`.
- IAM service result: `permissions_from_role`, `individually_granted_permissions`, and `effective_permissions` are sorted unique permission-name lists.

### 3. Contracts
- Effective permissions are `role_permissions UNION account_permission_grants`; individual grants can only add permissions and never deny or mask role permissions.
- The access JWT `permissions` claim contains the effective set. Login and the existing refresh flow recalculate that set from current IAM data.
- PUT fully replaces only the account's individual grants. It must not update `accounts.role_id` or `role_permissions`.
- IAM is the storage source of truth for individual grants. Acom keeps unit hierarchy and resource/business authorization but does not persist a duplicate grants table.
- A changed grant set writes `account.permissions.updated` to `auth_audit_log` with `details.added` and `details.removed`. Internal service operations may have a null `session_id` because they are not necessarily initiated by an IAM browser session.

### 4. Validation & Error Matrix
- unknown account -> `404 Not Found`.
- inactive account role -> `403 Forbidden` when reading or replacing its permission set.
- unknown or inactive requested permission -> `409 Conflict`; preserve the existing grant set atomically.
- repeated PUT with the same set -> `200 OK`, no duplicate grant rows, and no duplicate change-audit event.
- duplicate names in the request -> normalize to one grant and one effective permission.

### 5. Good/Base/Bad Cases
- Good: an economist keeps `requests.read` and `offers.read` from the role and receives `requests.update` individually; the JWT contains all three values once.
- Base: PUT with an empty list removes individual grants while all role permissions remain effective.
- Bad: removing an individual row for a permission also present in the role removes the effective permission, mutates `role_permissions`, or creates a DENY record.

### 6. Tests Required
- IAM schema test asserts the composite key, `BIGINT` permission ID, and cascading foreign keys.
- IAM service tests assert union/deduplication, role preservation, removal behavior, unknown/inactive atomic rejection, PUT idempotency, and `added`/`removed` audit details.
- IAM auth test asserts login and refresh JWTs contain the current effective set.
- IAM API test asserts service authentication and the three-list GET/PUT response contract.

### 7. Wrong vs Correct
#### Wrong
- Store individual permissions in Acom, copy permissions, introduce delegation roles, or infer that a missing grant denies a role permission.

#### Correct
- Store additive account-to-permission rows only in IAM, calculate a unique union for JWTs, and leave unit/resource enforcement in Acom.

## Scenario: Acom Delegation UI Backed By IAM Grants

### 1. Scope / Trigger
- Trigger: the existing department or contractor delegation UI reads or changes an account's additive functional IAM access.

### 2. Signatures
- Acom API compatibility surface:
  `GET|PUT /api/v1/users/{user_id}/delegations/department`
  `GET|PUT /api/v1/users/{user_id}/delegations/contractors`
- PUT body: `{"access_codes": ["delegation.department.requests.update"]}`.
- Access response fields: `enabled`, `granted_via_role`, and `granted_individually` in addition to the existing code/label fields.
- Account resolution: active `user_auth_accounts(provider='iam')`, where `external_subject_id = IAM accounts.id`.

### 3. Contracts
- GET obtains `permissions_from_role`, `individually_granted_permissions`, and `effective_permissions` from IAM; Acom and the frontend must not recalculate the effective functional set.
- The frontend checkbox reflects and submits only `granted_individually`. `enabled` remains true when the same permission is supplied by the role.
- Acom translates compatibility `delegation.*` access codes to atomic permission names before calling IAM.
- Each PUT replaces only the endpoint's managed subset. It preserves individual IAM grants owned by the other delegation family or another feature.
- PUT never changes IAM `role_permissions`, and Acom never stores grants in its own tables.
- Unit hierarchy, object scope, and domain/business policies remain enforced by existing Acom services after the IAM functional-permission check.

### 4. Validation & Error Matrix
- inactive or missing IAM binding -> GET returns the access catalog with a warning; PUT returns `409 Conflict`.
- unknown compatibility access code -> `409 Conflict`, with no IAM write.
- IAM account absent -> reject the mutation; do not synthesize a functional identity from the Acom role column.
- unchanged managed grant set -> return success without a duplicate IAM PUT.

### 5. Good/Base/Bad Cases
- Good: a role-provided permission is also granted individually; unchecking it removes only the individual row, while `enabled` stays true.
- Base: an individual-only permission is checked, saved through Acom, appears in IAM effective permissions, and disappears after unchecking.
- Bad: submit all effective permissions as individual grants, overwrite unrelated account grants, mutate role permissions, or call another identity provider at runtime.

### 6. Tests Required
- Backend unit: role-only, individual-only, combined, and absent access states map to the response flags.
- Backend unit: managed-subset replacement preserves unrelated grants and repeated saves skip duplicate PUTs.
- Backend unit: department/unit/domain scope decisions remain unchanged and active application imports contain no legacy identity-provider runtime modules.
- IAM client unit: exact GET/PUT paths, internal-service authentication header, and atomic permission payload.
- Frontend unit: checkbox changes only `grantedIndividually`, preserves role-provided `enabled`, and submits only individual access codes.

### 7. Wrong vs Correct
#### Wrong
- Derive effective permissions in React, save effective permissions into Acom, or replace the complete IAM individual-grant set with one UI section's selection.

#### Correct
- Render the three IAM source states, submit only the individual selection, merge the managed subset with existing IAM grants in Acom, and keep scope enforcement in the existing domain services.

## Units Hierarchy Contract

- `units.read` gates both the actual units tree and the recommended hierarchy tree derived from `users.id_parent`.
- `units.create`, `units.update`, and `units.members.manage` apply only to real `units` / `unit_members` mutations.
- The recommended hierarchy is a read-only helper source built from the current user management chain and must not be treated as a second writable unit model.
- Writable unit trees use `department -> nested units` semantics: root nodes are departments, and every deeper node is a regular unit regardless of whether the business calls it a module, project, or team.
- Contractor accounts do not participate in unit-member assignment through the hierarchy editor; their access stays rooted in department/root-unit bindings.

## Scenario: Department Roots, Nested Units, And Unit-Chain Management Scope

### 1. Scope / Trigger
- Trigger: the hierarchy editor switched from a shallow department/module layout to department roots with unlimited nested units and graph-style mutations.

### 2. Signatures
- Backend APIs:
  `GET /api/v1/units/tree`
  `POST /api/v1/units`
  `PATCH /api/v1/units/{unit_id}`
  `DELETE /api/v1/units/{unit_id}?confirm_reassign=<bool>`
  `GET /api/v1/units/available-users`
  `POST /api/v1/units/{unit_id}/members`
  `DELETE /api/v1/units/{unit_id}/members/{user_id}`
- Backend services:
  `UnitService.update_unit(..., name: str | None = None, id_parent: int | None = None)`
  `UnitService.delete_unit(..., confirm_reassign: bool = False)`
  `DepartmentScopeService.resolve_descendant_unit_scope_owner_ids_for_user(...)`
  `StaffAccessScopeService.resolve_unit_management_owner_ids(...)`

### 3. Contracts
- Root `units` rows (`id_parent is null`) are departments. They own staff membership and contractor scope at the department level.
- Any non-root `units` row is a nested unit. Depth is unlimited while the subtree stays under the same root department.
- `PATCH /api/v1/units/{unit_id}` may rename a unit and/or move it by changing `id_parent`, but cross-department moves are forbidden.
- `DELETE /api/v1/units/{unit_id}` soft-deletes the unit. For non-root units:
  - direct members move to the parent unit;
  - child units are reparented to the parent unit;
  - `confirm_reassign=true` is required whenever that delete would change staff placement or child-parent links.
- Root departments can be deleted only when they have no active child units and no direct members.
- Hierarchy member assignment is for internal staff only. `available-users` and `add_member` must exclude/reject contractors so contractors stay attached through department/root-unit bindings instead of nested unit memberships.
- Request visibility, request-owner management, and employee reassignment scope must include both:
  - the classic `users.id_parent` manager chain;
  - the ancestor chain implied by the user's current unit subtree.

### 4. Validation & Error Matrix
- rename/create with duplicate sibling name -> `409 Conflict`
- move nested unit to another root department -> `409 Conflict`
- move unit into itself or its descendant subtree -> `409 Conflict`
- delete non-root unit with direct members or children and `confirm_reassign=false` -> `409 Conflict`
- delete root department with any active structure -> `409 Conflict`
- assign contractor through unit-members endpoints -> `409 Conflict`
- user lacks units mutation rights -> keep `403`; do not rely on frontend hiding alone

### 5. Good/Base/Bad Cases
- Good: an admin opens a department, drills into a second-level unit, creates a child node, and later deletes the parent node with confirmation; staff move to the parent department and child nodes stay connected under the new parent.
- Base: a unit with no members and no children deletes immediately without a reassignment warning.
- Bad: keep a parallel "contractor inside nested unit" rule, or limit manager visibility only to `users.id_parent` while ignoring the unit chain above the employee.

### 6. Tests Required
- Backend unit: moving a unit within the same department updates `id_parent` and blocks cross-department/self-subtree moves.
- Backend unit: deleting a nested unit with confirmation reassigns direct members to the parent and reparents child units.
- Backend unit: descendant unit scope grants management even when the target user is not a direct `users.id_parent` descendant.
- Backend integration: `DELETE /api/v1/units/{id}` with `confirm_reassign=true` returns `204` and persists the reassignment behavior.
- Frontend unit: hierarchy page keeps `canDelete` / delete-preview wiring aligned with backend `can_delete` and `confirm_reassign`.

### 7. Wrong vs Correct
#### Wrong
- Treat the hierarchy page as a shallow department/module tree, allow contractor assignment through unit memberships, and base management scope only on `users.id_parent`.

#### Correct
- Treat root units as departments, allow unlimited nested units under the same root, keep contractors on department/root-unit bindings, and extend management scope through both the user hierarchy and the unit subtree chain.

## Область справочника контрагентов

`ContractorUnitService` хранит привязки компании к корневым подразделениям.
Сотрудник видит и использует контрагентов в разрешённой области; назначение
привязок проверяет scope каждого корневого подразделения. Эти связи ограничивают
справочник, выбор контрагента для ручного КП и рассылку спецификаций. Они не дают
компании доступа к приложению. Backend проверяет область повторно при записи.

## Контрагенты и редактирование КП

У контрагентов нет runtime identity и application permissions. Роль 3 в основной
БД классифицирует запись компании и сохраняет FK КП; это не право входа. IAM seed
не создаёт и не активирует роль `contractor`. Вход с прежней identity запрещён.
Права `chat.*`, `department.chats.*`, `offers.create`, `offers.files.upload`, `offers.files.delete`, `requests.open.read`, `requests.offered.read`,
`requests.contractor_view.read`, `users.registration.invite` удалены из vocabulary.

Экономист изменяет сумму и файлы КП своих действующих заявок через `offers.update`
вместе с соответствующими atomic permissions (`offers.amount.update`,
`offers.details.update`); статус — через `offers.status.update`. Источник КП
не влияет на право изменения. Для чужой заявки действуют отдельные scope и
`department.offers.*`; `department.requests.update` права изменения КП не выдаёт.
Удалённые КП и закрытые/отменённые заявки не изменяются. Action flags соответствуют
серверной проверке. Данные контрагента редактируют сотрудники с правами справочника.
