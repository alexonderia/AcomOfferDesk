import { useCallback, useState, type ReactNode } from 'react';
import { useAuth } from '@app/providers/AuthProvider';
import { EmployeeCardDialog } from '@features/admin/components/EmployeeCardDialog';
import { ContractorProfileDialog } from '@features/contractors/components/ContractorProfileDialog';
import { hasPermission } from '@shared/auth/permissions';
import type { UnitMember } from '@shared/api/units';
import { ROLE } from '@shared/constants/roles';
import { HierarchyProfileContext } from '../model/HierarchyProfileContext';
import { useHierarchyEmployeeCard } from '../model/useHierarchyEmployeeCard';

const HierarchyEmployeeCard = ({ member, onClose }: { member: UnitMember; onClose: () => void }) => {
  const { profile, error, hierarchy, unitsTree, hierarchyError, isLoadingHierarchy, retry } = useHierarchyEmployeeCard(member.user_id);
  return <EmployeeCardDialog open onClose={onClose} user={profile} error={error} onRetry={retry}
    hierarchy={hierarchy} unitsTree={unitsTree} hierarchyError={hierarchyError} isLoadingHierarchy={isLoadingHierarchy} />;
};

export const HierarchyProfileProvider = ({ children }: { children: ReactNode }) => {
  const { session } = useAuth();
  const [member, setMember] = useState<UnitMember | null>(null);
  const canOpenEmployeeCard = hasPermission(session, 'users.read');
  const canOpenContractorCard = (hasPermission(session, 'contractors.profile.read') || hasPermission(session, 'company_contacts.manage_any'));
  const profileAction = useCallback((selected: UnitMember) => {
    const canOpen = selected.role_id === ROLE.CONTRACTOR ? canOpenContractorCard : canOpenEmployeeCard;
    return canOpen ? () => setMember(selected) : undefined;
  }, [canOpenContractorCard, canOpenEmployeeCard]);
  return (
    <HierarchyProfileContext.Provider value={profileAction}>
      {children}
      {member?.role_id === ROLE.CONTRACTOR
        ? canOpenContractorCard ? <ContractorProfileDialog key={member.user_id} contractorId={member.user_id} onClose={() => setMember(null)} /> : null
        : canOpenEmployeeCard && member ? <HierarchyEmployeeCard key={member.user_id} member={member} onClose={() => setMember(null)} /> : null}
    </HierarchyProfileContext.Provider>
  );
};
