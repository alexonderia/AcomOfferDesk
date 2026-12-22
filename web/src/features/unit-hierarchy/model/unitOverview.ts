import type { UnitMember, UnitNode } from "@shared/api/units";
import { ROLE } from "@shared/constants/roles";
export const normalizeSearch = (value: string) => value.trim().toLocaleLowerCase('ru');
export const matchesMemberQuery = (member: UnitMember, normalizedQuery: string) => {
    if (!normalizedQuery) {
        return true;
    }
    const haystack = [
        member.full_name ?? '',
        member.company_name ?? '',
        member.user_id,
        member.role_name,
    ].join(' ').toLocaleLowerCase('ru');
    return haystack.includes(normalizedQuery);
};
export const filterUnitTree = (unit: UnitNode, normalizedQuery: string): UnitNode | null => {
    if (!normalizedQuery) {
        return unit;
    }
    if (unit.name.toLocaleLowerCase('ru').includes(normalizedQuery)) {
        return unit;
    }
    const filteredChildren = unit.children
        .map((child) => filterUnitTree(child, normalizedQuery))
        .filter((child): child is UnitNode => child !== null);
    const directMemberMatch = unit.members.some((member) => matchesMemberQuery(member, normalizedQuery));
    if (!directMemberMatch && filteredChildren.length === 0) {
        return null;
    }
    return {
        ...unit,
        members: unit.members.filter((member) => matchesMemberQuery(member, normalizedQuery)),
        children: filteredChildren,
    };
};

export type UnitOverviewInfo = {
    unit: UnitNode;
    staffIds: Set<string>;
};

export const buildUnitOverviewIndex = (departments: UnitNode[]): Map<number, UnitOverviewInfo> => {
    const index = new Map<number, UnitOverviewInfo>();
    const visit = (unit: UnitNode): Set<string> => {
        const staffIds = new Set(unit.members.filter((member) => member.role_id !== ROLE.CONTRACTOR).map((member) => member.user_id));
        unit.children.forEach((child) => visit(child).forEach((id) => staffIds.add(id)));
        index.set(unit.unit_id, { unit, staffIds });
        return staffIds;
    };
    departments.forEach(visit);
    return index;
};
