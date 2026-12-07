import type { UnitMember } from '@shared/api/units';
import { ROLE } from '@shared/constants/roles';
import type { HierarchyPersonVisual } from '@shared/ui/hierarchy/hierarchyPersonUtils';

export const memberToHierarchyPerson = (member: UnitMember): HierarchyPersonVisual => ({
  userId: member.user_id,
  fullName: member.role_id === ROLE.CONTRACTOR
    ? member.company_name?.trim() || 'Контрагент без названия'
    : member.full_name,
  roleName: member.role_name,
  status: member.status,
});
