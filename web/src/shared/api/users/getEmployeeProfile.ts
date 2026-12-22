import { fetchJson } from '../client';
import { normalizeUserActions, type UserActions } from '../mappers';

export type EmployeeProfile = {
  user_id: string;
  role_id: number;
  status: string;
  full_name: string | null;
  phone: string | null;
  mail: string | null;
  actions?: UserActions;
};

type EmployeeProfilePayload = Omit<EmployeeProfile, 'actions'> & {
  actions?: Parameters<typeof normalizeUserActions>[0];
};

export const getEmployeeProfile = async (userId: string, signal?: AbortSignal): Promise<EmployeeProfile> => {
  const response = await fetchJson<{ data: EmployeeProfilePayload }>(
    `/api/v1/users/${encodeURIComponent(userId)}/details`,
    { method: 'GET', signal, cache: 'no-store' },
    'Не удалось загрузить профиль сотрудника',
  );
  return { ...response.data, actions: normalizeUserActions(response.data.actions) };
};
