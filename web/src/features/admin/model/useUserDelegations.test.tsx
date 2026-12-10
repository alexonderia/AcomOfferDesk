import { act, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { UserListItem } from '@entities/user';
import { ROLE } from '@shared/constants/roles';
import { normalizeUserActions } from '@shared/api/mappers';
import { getDepartmentDelegations, updateDepartmentDelegations, type UserDepartmentDelegations } from '@shared/api/users/getDepartmentDelegations';
import { useUserDelegations } from './useUserDelegations';

vi.mock('@shared/api/users/getDepartmentDelegations', () => ({ getDepartmentDelegations: vi.fn(), updateDepartmentDelegations: vi.fn() }));
vi.mock('@shared/api/users/getContractorDelegations', () => ({ getContractorDelegations: vi.fn(), updateContractorDelegations: vi.fn() }));
const toasts = vi.hoisted(() => ({ showSystemToast: vi.fn(), showErrorToast: vi.fn() }));
vi.mock('@shared/ui/toasts', () => ({ useSystemToasts: () => toasts }));

const user = (id: string) => (({
  user_id: id,
  role_id: ROLE.ECONOMIST,
  actions: normalizeUserActions()
}) as UserListItem);
const state = (id: string) => ({ userId: id, roleId: ROLE.ECONOMIST, fullName: id, canManage: true, accesses: [], tokenRefreshRequired: false, warning: null }) satisfies UserDepartmentDelegations;

describe('useUserDelegations', () => {
  beforeEach(() => { vi.clearAllMocks(); });

  it('ignores a save response after selecting another employee', async () => {
    vi.mocked(getDepartmentDelegations).mockImplementation(async (id) => state(id));
    let resolveSave!: (value: UserDepartmentDelegations) => void;
    vi.mocked(updateDepartmentDelegations).mockImplementation(() => new Promise((resolve) => { resolveSave = resolve; }));
    const hook = renderHook(({ id }) => useUserDelegations(user(id), false, ROLE.SUPERADMIN), { initialProps: { id: 'first' } });
    await waitFor(() => expect(hook.result.current.departmentDelegations?.userId).toBe('first'));
    let pending!: Promise<void>;
    act(() => { pending = hook.result.current.handleSaveDepartmentDelegations(); });
    hook.rerender({ id: 'second' });
    await waitFor(() => expect(hook.result.current.departmentDelegations?.userId).toBe('second'));
    await act(async () => { resolveSave(state('first')); await pending; });
    expect(hook.result.current.departmentDelegations?.userId).toBe('second');
    expect(toasts.showSystemToast).not.toHaveBeenCalled();
  });
});
