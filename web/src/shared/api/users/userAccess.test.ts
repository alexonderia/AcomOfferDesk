import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fetchJson } from '../client';
import { normalizeUserActions } from '../mappers';
import { getUserAccess, updateUserAccess } from './userAccess';

vi.mock('../client', () => ({ fetchJson: vi.fn() }));

describe('user access API boundary', () => {
  beforeEach(() => {
    vi.mocked(fetchJson).mockResolvedValue({ data: {
      user_id: 'employee', can_manage: true, token_refresh_required: false, warning: null,
      accesses: [{ code: 'requests.read', label: 'Чтение', group: 'Заявки', description: 'Описание', web_note: null,
        implementation_status: 'implemented', implementation_label: 'Работает', scope_description: 'Свои объединения', conditions: 'Чтение объекта',
        assignment_guidance: 'Сотрудникам, которым нужно читать заявки',
        enabled: true, granted_via_role: true, granted_individually: false }],
    } });
  });

  it('maps backend sources and sends only the selected individual permissions', async () => {
    const result = await getUserAccess('user/1');
    expect(fetchJson).toHaveBeenCalledWith('/api/v1/users/user%2F1/access', { method: 'GET' }, expect.any(String));
    expect(result.accesses[0]).toMatchObject({ enabled: true, grantedViaRole: true, grantedIndividually: false, webNote: null,
      implementationStatus: 'implemented', implementationLabel: 'Работает', scopeDescription: 'Свои объединения', conditions: 'Чтение объекта',
      assignmentGuidance: 'Сотрудникам, которым нужно читать заявки' });
    await updateUserAccess('employee', ['offers.update']);
    expect(fetchJson).toHaveBeenLastCalledWith('/api/v1/users/employee/access', {
      method: 'PUT', body: JSON.stringify({ permissions: ['offers.update'] }),
    }, expect.any(String));
  });

  it('defaults missing action flags to hidden', () => {
    expect(normalizeUserActions().manage_access).toBe(false);
    expect(normalizeUserActions({ can_manage_access: true }).manage_access).toBe(true);
  });
});
