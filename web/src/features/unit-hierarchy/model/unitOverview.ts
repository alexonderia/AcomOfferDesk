import type { UnitMember, UnitNode } from "@shared/api/units";
import { ROLE } from "@shared/constants/roles";
export type FilteredDepartmentView = {
    department: UnitNode;
    filteredDepartment: UnitNode;
    totalUnits: number;
    visibleUnits: number;
    totalStaff: number;
    visibleStaff: UnitMember[];
    totalContractors: number;
    visibleContractors: UnitMember[];
};
export type OverviewUnitCard = {
    department: UnitNode;
    filteredUnit: UnitNode;
    totalContractors: number;
    totalStaff: number;
    totalUnits: number;
    visibleContractors: UnitMember[];
    visibleStaff: UnitMember[];
    visibleUnits: number;
    unit: UnitNode;
};
export type OverviewMemberView = 'staff' | 'contractors';
export type DepartmentPreviewMode = 'units' | 'members';
export const collectUniqueMembers = (unit: UnitNode, includeContractors: boolean) => {
    const byUserId = new Map<string, UnitNode['members'][number]>();
    const visit = (node: UnitNode) => {
        node.members.forEach((member) => {
            const isContractor = member.role_id === ROLE.CONTRACTOR;
            if (includeContractors !== isContractor) {
                return;
            }
            if (!byUserId.has(member.user_id)) {
                byUserId.set(member.user_id, member);
            }
        });
        node.children.forEach(visit);
    };
    visit(unit);
    return [...byUserId.values()];
};
export const collectDepartmentRootOnlyStaff = (department: UnitNode): UnitMember[] => {
    const childUserIds = new Set<string>();
    department.children.forEach((child) => {
        collectUniqueMembers(child, false).forEach((member) => {
            childUserIds.add(member.user_id);
        });
    });
    return department.members.filter((member) => member.role_id !== ROLE.CONTRACTOR && !childUserIds.has(member.user_id));
};
export const collectOverviewStaffCount = (departments: UnitNode[], overviewCards: OverviewUnitCard[], unassignedCount: number) => {
    const cardStaffCount = overviewCards.reduce((sum, card) => sum + card.totalStaff, 0);
    const rootOnlyStaffCount = departments.reduce((sum, department) => sum + (overviewCards.some((card) => card.unit.unit_id === department.unit_id) ? 0 : collectDepartmentRootOnlyStaff(department).length), 0);
    return cardStaffCount + rootOnlyStaffCount + unassignedCount;
};
export const countUnits = (unit: UnitNode): number => 1 + unit.children.reduce((sum, child) => sum + countUnits(child), 0);
export const normalizeSearch = (value: string) => value.trim().toLocaleLowerCase('ru');
export const matchesMemberQuery = (member: UnitMember, normalizedQuery: string) => {
    if (!normalizedQuery) {
        return true;
    }
    const haystack = [
        member.full_name ?? '',
        member.user_id,
        member.role_name,
    ].join(' ').toLocaleLowerCase('ru');
    return haystack.includes(normalizedQuery);
};
export const filterUnitTree = (unit: UnitNode, normalizedQuery: string): UnitNode | null => {
    if (!normalizedQuery) {
        return unit;
    }
    const filteredChildren = unit.children
        .map((child) => filterUnitTree(child, normalizedQuery))
        .filter((child): child is UnitNode => child !== null);
    const directMemberMatch = unit.members.some((member) => matchesMemberQuery(member, normalizedQuery));
    const directUnitMatch = unit.name.toLocaleLowerCase('ru').includes(normalizedQuery);
    if (!directMemberMatch && !directUnitMatch && filteredChildren.length === 0) {
        return null;
    }
    return {
        ...unit,
        members: unit.members.filter((member) => matchesMemberQuery(member, normalizedQuery)),
        children: filteredChildren,
    };
};
export const buildOverviewUnitCards = (department: UnitNode, normalizedQuery: string): OverviewUnitCard[] => {
    const departmentMatches = normalizedQuery
        ? department.name.toLocaleLowerCase('ru').includes(normalizedQuery)
        : true;
    const showRoot = department.children.length === 0 || Boolean(normalizedQuery && department.members.some((member) => matchesMemberQuery(member, normalizedQuery)));
    return (showRoot ? [department, ...department.children] : department.children)
        .map((unit) => {
        const displayedUnit = unit === department && department.children.length > 0 ? { ...unit, children: [] } : unit;
        const filteredUnit = !normalizedQuery || departmentMatches
            ? displayedUnit
            : filterUnitTree(displayedUnit, normalizedQuery);
        if (!filteredUnit) {
            return null;
        }
        return {
            department,
            filteredUnit,
            totalContractors: collectUniqueMembers(displayedUnit, true).length,
            totalStaff: collectUniqueMembers(displayedUnit, false).length,
            totalUnits: countUnits(displayedUnit),
            visibleContractors: collectUniqueMembers(filteredUnit, true),
            visibleStaff: collectUniqueMembers(filteredUnit, false),
            visibleUnits: countUnits(filteredUnit),
            unit,
        };
    })
        .filter((card): card is OverviewUnitCard => card !== null);
};
export const sumVisibleMembers = (cards: OverviewUnitCard[], key: 'visibleStaff' | 'visibleContractors') => cards.reduce((sum, card) => sum + card[key].length, 0);
export const economistRoleIds = new Set<number>([
    ROLE.PROJECT_MANAGER,
    ROLE.LEAD_ECONOMIST,
    ROLE.ECONOMIST,
]);
