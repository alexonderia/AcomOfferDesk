import { useCallback, useDeferredValue, useMemo, useState } from 'react';
import type { AvailableUnitUser, UnitMember, UnitNode } from '@shared/api/units';
import { useIsMobileViewport } from '@shared/lib/responsive';
import { buildUnitOverviewIndex, filterUnitTree, matchesMemberQuery, normalizeSearch } from './unitOverview';

export const useHierarchyOverview = (departments: UnitNode[], unassignedUsers: AvailableUnitUser[]) => {
  const isMobile = useIsMobileViewport();
  const [departmentScope, setDepartmentScope] = useState<'all' | number>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [expandedIds, setExpandedIds] = useState<Set<number> | null>(null);
  const deferredSearch = useDeferredValue(searchQuery);
  const normalizedQuery = normalizeSearch(deferredSearch);
  const scopedDepartment = departments.find((unit) => unit.unit_id === departmentScope) ?? null;
  const scopedDepartments = useMemo(
    () => scopedDepartment ? [scopedDepartment] : departments,
    [departments, scopedDepartment],
  );
  const index = useMemo(() => buildUnitOverviewIndex(departments), [departments]);
  const expandedUnitIds = useMemo(() => {
    if (expandedIds) return expandedIds;
    if (isMobile) return new Set<number>();
    const first = scopedDepartments[0];
    return new Set([first?.unit_id, first?.children[0]?.unit_id].filter((id): id is number => id !== undefined));
  }, [expandedIds, isMobile, scopedDepartments]);
  const filteredDepartments = useMemo(
    () => scopedDepartments.map((unit) => filterUnitTree(unit, normalizedQuery))
      .filter((unit): unit is UnitNode => unit !== null),
    [normalizedQuery, scopedDepartments],
  );
  const graphTree = useMemo(() => {
    const prune = (unit: UnitNode): UnitNode => ({
      ...unit,
      children: normalizedQuery || expandedUnitIds.has(unit.unit_id) ? unit.children.map(prune) : [],
    });
    return filteredDepartments.map(prune);
  }, [expandedUnitIds, filteredDepartments, normalizedQuery]);
  const staffCount = useMemo(() => {
    const ids = new Set<string>();
    scopedDepartments.forEach((unit) => index.get(unit.unit_id)?.staffIds.forEach((id) => ids.add(id)));
    return ids.size;
  }, [index, scopedDepartments]);
  const unassignedMembers = useMemo<UnitMember[]>(() => unassignedUsers
    .map((user) => ({ ...user, id_parent_user: null }))
    .filter((member) => matchesMemberQuery(member, normalizedQuery)), [normalizedQuery, unassignedUsers]);
  const toggleUnit = useCallback((unitId: number) => {
    setExpandedIds((previous) => {
      const next = new Set(previous ?? expandedUnitIds);
      if (next.has(unitId)) next.delete(unitId);
      else next.add(unitId);
      return next;
    });
  }, [expandedUnitIds]);

  return {
    departmentScope: scopedDepartment?.unit_id ?? 'all', setDepartmentScope,
    scopedDepartment, scopedDepartments, searchQuery, setSearchQuery, normalizedQuery,
    graphTree, index, expandedUnitIds, toggleUnit, staffCount, unassignedMembers,
  };
};
