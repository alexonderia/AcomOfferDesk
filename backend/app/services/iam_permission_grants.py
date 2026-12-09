from __future__ import annotations

from dataclasses import dataclass

from app.infrastructure.iam_client import IamAccountPermissions, IamClient
from app.services.iam_bindings import require_matching_iam_account
from app.core.config import settings
from app.domain.exceptions import Conflict


@dataclass(frozen=True, slots=True)
class ManagedPermissionGrantsResult:
    permissions: IamAccountPermissions
    changed: bool


class IamPermissionGrantsService:
    def __init__(self, iam_client: IamClient | None = None) -> None:
        self._iam_client = iam_client or IamClient()

    async def verify_target_identity(self, *, account_id: str, user_id: str, role_id: int) -> None:
        if role_id == settings.contractor_role_id:
            raise Conflict("У контрагентов нет доступа к приложению")
        await require_matching_iam_account(
            iam_client=self._iam_client, account_id=account_id, user_id=user_id, role_id=role_id,
        )

    async def get(self, *, account_id: str) -> IamAccountPermissions:
        return await self._iam_client.get_account_permissions(account_id=account_id)

    async def replace_managed_grants(
        self,
        *,
        account_id: str,
        managed_permissions: frozenset[str],
        requested_permissions: frozenset[str],
    ) -> ManagedPermissionGrantsResult:
        if not requested_permissions.issubset(managed_permissions):
            raise ValueError("requested permissions must belong to the managed subset")
        current = await self.get(account_id=account_id)
        changed = requested_permissions != current.individually_granted_permissions & managed_permissions
        if not changed:
            return ManagedPermissionGrantsResult(permissions=current, changed=False)
        updated = await self._iam_client.replace_account_permission_grants(
            account_id=account_id,
            permissions=requested_permissions,
            managed_permissions=managed_permissions,
        )
        return ManagedPermissionGrantsResult(permissions=updated, changed=True)
