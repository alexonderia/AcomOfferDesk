import { act, renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { UnitMember, UnitNode } from '@shared/api/units';
import { useHierarchyOverview } from './useHierarchyOverview';

const member = (id: string, role = 6): UnitMember => ({ user_id: id, full_name: id, role_id: role, role_name: 'Экономист', status: 'active', id_parent_user: null });
const node = (id: number, name: string, children: UnitNode[] = [], members: UnitMember[] = [], parent: number | null = null): UnitNode => ({
  unit_id: id, name, children, members, id_parent: parent, is_active: true,
  actions: { canCreateChild: false, canUpdate: false, canDelete: false, canManageMembers: false },
});

describe('useHierarchyOverview', () => {
  it('finds a contractor by company name in a collapsed branch', () => {
    const contractor = { ...member('contractor', 3), full_name: 'Контактное лицо', company_name: 'ООО Ромашка' };
    const root = node(1, 'Подразделение', [node(2, 'Группа', [], [contractor], 1)]);
    const { result } = renderHook(() => useHierarchyOverview([root], []));
    act(() => result.current.toggleUnit(1));
    act(() => result.current.setSearchQuery('ромашка'));
    expect(result.current.graphTree[0].children[0].members).toEqual([contractor]);
    expect(result.current.staffCount).toBe(0);
  });
  it('counts unique staff across memberships and departments, excluding contractors and unassigned users', () => {
    const shared = member('shared');
    const first = node(1, 'Первый', [node(2, 'Объединение', [], [shared, member('second'), member('contractor', 3)], 1)], [shared]);
    const second = node(3, 'Второй', [], [shared, member('third')]);
    const { result } = renderHook(() => useHierarchyOverview([first, second], [member('free')]));
    expect(result.current.staffCount).toBe(3);
    expect(result.current.index.get(1)?.staffIds.size).toBe(2);
    expect(result.current.unassignedMembers).toHaveLength(1);
    act(() => result.current.setDepartmentScope(1));
    expect(result.current.staffCount).toBe(2);
    expect(result.current.unassignedMembers).toHaveLength(1);
  });

  it('retains original mutation targets and searches descendants of collapsed branches', () => {
    const leaf = node(3, 'Глубокое объединение', [], [member('Нужный сотрудник')], 2);
    const root = node(1, 'Подразделение', [node(2, 'Группа', [leaf], [], 1)]);
    const { result } = renderHook(() => useHierarchyOverview([root], []));
    act(() => result.current.toggleUnit(1));
    expect(result.current.graphTree[0].children).toHaveLength(0);
    expect(result.current.index.get(1)?.unit).toBe(root);
    act(() => result.current.setSearchQuery('Нужный'));
    expect(result.current.graphTree[0].children[0].children[0].members[0].user_id).toBe('Нужный сотрудник');
    act(() => result.current.setSearchQuery('Группа'));
    expect(result.current.graphTree[0].children[0].children[0].name).toBe('Глубокое объединение');
    act(() => result.current.setSearchQuery(''));
    expect(result.current.graphTree[0].children).toHaveLength(0);
  });
});
