import { describe, expect, it, vi } from 'vitest';
import { fetchJson } from '../client';
import { getEmployeeProfile } from './getEmployeeProfile';

vi.mock('../client', () => ({ fetchJson: vi.fn() }));

describe('employee profile access actions', () => {
  it('maps the server flag and defaults a missing flag to hidden', async () => {
    const profile = { user_id: 'employee', role_id: 6, status: 'active', full_name: null, phone: null, mail: null };
    vi.mocked(fetchJson).mockResolvedValueOnce({ data: { ...profile, actions: { can_manage_access: true } } });
    expect((await getEmployeeProfile('employee')).actions?.manage_access).toBe(true);
    vi.mocked(fetchJson).mockResolvedValueOnce({ data: profile });
    expect((await getEmployeeProfile('employee')).actions?.manage_access).toBe(false);
  });
});
