from __future__ import annotations

from dataclasses import dataclass

from app.core.config import settings
from app.domain.exceptions import Conflict, Forbidden, NotFound
from app.domain.policies import CurrentUser, UserPolicy
from app.repositories.files import FileRepository, NormativeFileListRow
from app.repositories.users import UserRepository
from app.repositories.units import UnitRepository
from app.models.orm_models import Unit
from app.services.files import FileService, PreparedUpload
from app.services.contractor_units import ContractorUnitService

ALLOWED_NORMATIVE_FILE_STATUSES = frozenset({"actual", "outdated"})


@dataclass(frozen=True)
class NormativeFileUpsertResult:
    normative_id: int
    file_id: int


class NormativeFileService:
    def __init__(self, files: FileRepository, *, users: UserRepository | None = None,
                 units: UnitRepository | None = None, file_service: FileService | None = None) -> None:
        self._files = files
        self._users = users
        self._units = units
        self._file_service = file_service or FileService(files)

    async def list_catalogs(self, *, current_user: CurrentUser) -> list[Unit]:
        if not any((UserPolicy.can_view_normative_files(current_user),
                    UserPolicy.can_create_normative_files(current_user),
                    UserPolicy.can_update_normative_file_status(current_user))):
            raise Forbidden("Недостаточно прав для просмотра каталогов нормативов")
        if self._users is None or self._units is None:
            raise RuntimeError("Normative catalog requires unit repositories")
        roots = [unit for unit in await self._units.list_units(active_only=True) if unit.id_parent is None]
        if current_user.role_id == settings.superadmin_role_id:
            return roots
        root_ids = await ContractorUnitService(users=self._users, units=self._units).list_effective_root_unit_ids_for_user(
            user_id=current_user.user_id,
        )
        return [unit for unit in roots if unit.id in root_ids]

    async def _ensure_catalog_access(self, *, current_user: CurrentUser, unit_id: int | None) -> None:
        if unit_id is None:
            if current_user.role_id == settings.superadmin_role_id:
                return
            raise Forbidden("Нормативный документ ещё не распределён по подразделениям")
        if self._users is None:
            raise RuntimeError("Normative scope requires user repository")
        roots = {root_id for root_id, parent_id in await self._users.list_active_units() if parent_id is None}
        if unit_id not in roots:
            raise Forbidden("Каталог нормативов не принадлежит активному подразделению")
        if current_user.role_id == settings.superadmin_role_id:
            return
        memberships = await ContractorUnitService(users=self._users).list_effective_root_unit_ids_for_user(
            user_id=current_user.user_id,
        )
        if unit_id not in memberships:
            raise Forbidden("Каталог нормативов находится вне доступных подразделений")

    async def ensure_can_select(self, *, current_user: CurrentUser, normative_id: int) -> NormativeFileListRow:
        UserPolicy.ensure_can_view_normative_files(current_user)
        item = await self.ensure_actual_normative_file_exists(normative_file_id=normative_id)
        if item.unit_id is None:
            raise Conflict("Сначала назначьте нормативному документу подразделение")
        await self._ensure_catalog_access(current_user=current_user, unit_id=item.unit_id)
        return item

    async def ensure_can_download(self, *, current_user: CurrentUser, normative_id: int) -> None:
        UserPolicy.ensure_can_view_normative_files(current_user)
        item = await self._files.get_normative_file_row(normative_id=normative_id)
        if item is None:
            raise NotFound("Нормативный документ не найден")
        await self._ensure_catalog_access(current_user=current_user, unit_id=item.unit_id)

    async def assign_department(self, *, current_user: CurrentUser, normative_id: int, unit_id: int) -> NormativeFileListRow:
        UserPolicy.ensure_can_manage_normative_files(current_user)
        await self._ensure_catalog_access(current_user=current_user, unit_id=unit_id)
        item = await self._files.get_normative_file_row(normative_id=normative_id, for_update=True)
        if item is None:
            raise NotFound("Нормативный документ не найден")
        await self._ensure_catalog_access(current_user=current_user, unit_id=item.unit_id)
        if item.unit_id == unit_id:
            return item
        await self._files.acquire_normative_file_name_lock(original_name=item.original_name, unit_id=unit_id)
        duplicate_id = await self._files.find_normative_file_id_by_original_name(original_name=item.original_name, unit_id=unit_id)
        if duplicate_id is not None and duplicate_id != normative_id:
            raise Conflict("В этом подразделении уже есть документ с таким именем")
        if not await self._files.assign_normative_unit(normative_id=normative_id, unit_id=unit_id, expected_unit_id=item.unit_id):
            raise Conflict("Подразделение документа уже изменено. Обновите список")
        updated = await self._files.get_normative_file_row(normative_id=normative_id)
        if updated is None:
            raise NotFound("Нормативный документ не найден")
        return updated

    async def list_normative_files(
        self,
        *,
        current_user: CurrentUser,
        status: str | None = None,
        unit_id: int | None = None,
    ) -> list[NormativeFileListRow]:
        UserPolicy.ensure_can_view_normative_files(current_user)
        if status is not None and status not in ALLOWED_NORMATIVE_FILE_STATUSES:
            raise Conflict("Недопустимый статус нормативного документа")
        catalogs = {unit.id for unit in await self.list_catalogs(current_user=current_user)}
        if unit_id is not None and unit_id not in catalogs:
            raise Forbidden("Каталог нормативов находится вне доступных подразделений")
        rows = await self._files.list_normative_files(status=status)
        return [row for row in rows if
                (row.unit_id in catalogs and (unit_id is None or row.unit_id == unit_id))
                or (row.unit_id is None and unit_id is None and status is None
                    and current_user.role_id == settings.superadmin_role_id)]

    async def update_normative_file_status(
        self,
        *,
        current_user: CurrentUser,
        normative_id: int,
        status: str,
    ) -> NormativeFileListRow:
        UserPolicy.ensure_can_update_normative_file_status(current_user)
        if status not in ALLOWED_NORMATIVE_FILE_STATUSES:
            raise Conflict("Недопустимый статус нормативного документа")
        if not await self._files.supports_normative_status_column():
            raise Conflict("Смена статуса нормативного документа недоступна: в БД отсутствует колонка document_status")

        existing = await self._files.get_normative_file_row(normative_id=normative_id, for_update=True)
        if existing is None:
            raise NotFound("Normative file not found")
        await self._ensure_catalog_access(current_user=current_user, unit_id=existing.unit_id)

        updated = await self._files.update_normative_file_status(normative_id=normative_id, status=status)
        if not updated:
            raise NotFound("Normative file not found")

        refreshed = await self._files.get_normative_file_row(normative_id=normative_id)
        if refreshed is None:
            raise NotFound("Normative file not found")
        return refreshed

    async def upload_normative_file(
        self,
        *,
        current_user: CurrentUser,
        upload: PreparedUpload,
        normative_id: int | None = None,
        unit_id: int | None = None,
    ) -> NormativeFileUpsertResult:
        UserPolicy.ensure_can_create_normative_files(current_user)

        if normative_id is None:
            if unit_id is None:
                raise Conflict("Выберите подразделение для нормативного документа")
            await self._ensure_catalog_access(current_user=current_user, unit_id=unit_id)
            await self._files.acquire_normative_file_name_lock(original_name=upload.original_name, unit_id=unit_id)
            duplicate_id = await self._files.find_normative_file_id_by_original_name(
                original_name=upload.original_name,
                unit_id=unit_id,
            )
            if duplicate_id is not None:
                raise Conflict("Такой нормативный документ уже существует")
            await self._files.acquire_normative_file_id_allocation_lock()
            normative_id = await self._files.get_next_normative_file_id()
            is_replace = False
        else:
            existing = await self._files.get_normative_file_row(normative_id=normative_id, for_update=True)
            if existing is None:
                raise NotFound("Нормативный документ не найден")
            await self._ensure_catalog_access(current_user=current_user, unit_id=existing.unit_id)
            await self._files.acquire_normative_file_name_lock(original_name=upload.original_name, unit_id=existing.unit_id)
            duplicate_id = await self._files.find_normative_file_id_by_original_name(
                original_name=upload.original_name, unit_id=existing.unit_id,
            )
            if duplicate_id is not None and duplicate_id != normative_id:
                raise Conflict("В этом подразделении уже есть документ с таким именем")
            existing_file_id = await self._files.get_normative_file_id(normative_id=normative_id)
            if existing_file_id is None:
                raise NotFound("Normative file not found")

            existing_file = await self._files.get_normative_file(normative_id=normative_id)
            if existing_file is None:
                raise NotFound("Normative file not found")
            if (
                existing_file.original_name == upload.original_name
                and existing_file.content_sha256 == upload.content_sha256
                and existing_file.size_bytes == upload.size_bytes
            ):
                return NormativeFileUpsertResult(normative_id=normative_id, file_id=existing_file_id)
            is_replace = True

        new_file = await self._file_service.create_normative_file(upload=upload)
        if is_replace:
            await self._files.upsert_normative_file(normative_id=normative_id, file_id=new_file.id)
        else:
            await self._files.create_normative_file_record(
                normative_id=normative_id,
                file_id=new_file.id,
                status="actual",
                unit_id=unit_id,
            )

        return NormativeFileUpsertResult(normative_id=normative_id, file_id=new_file.id)

    async def ensure_actual_normative_file_exists(self, *, normative_file_id: int) -> NormativeFileListRow:
        normative_file = await self._files.get_normative_file_row(normative_id=normative_file_id)
        if normative_file is None:
            raise Conflict("Для создания заявки необходимо выбрать актуальный нормативный документ")
        if normative_file.status != "actual":
            raise Conflict("Выбранный нормативный документ больше не актуален")
        return normative_file
