import { fetchJson } from '../client';

export type PermissionAccess = {
  code: string;
  label: string;
  group: string;
  description: string;
  webNote: string | null;
  implementationStatus: 'implemented' | 'partial' | 'legacy' | 'unused';
  implementationLabel: string;
  scopeDescription: string;
  conditions: string;
  assignmentGuidance: string;
  enabled: boolean;
  grantedViaRole: boolean;
  grantedIndividually: boolean;
};

export type UserAccess = {
  userId: string;
  canManage: boolean;
  accesses: PermissionAccess[];
  tokenRefreshRequired: boolean;
  warning: string | null;
};

type UserAccessPayload = {
  user_id: string;
  can_manage?: boolean;
  accesses: Array<Omit<PermissionAccess, 'grantedViaRole' | 'grantedIndividually' | 'webNote' | 'implementationStatus' | 'implementationLabel' | 'scopeDescription' | 'assignmentGuidance'> & {
    web_note?: string | null;
    implementation_status: PermissionAccess['implementationStatus'];
    implementation_label: string;
    scope_description: string;
    assignment_guidance: string;
    granted_via_role: boolean;
    granted_individually: boolean;
  }>;
  token_refresh_required: boolean;
  warning: string | null;
};

const mapAccess = ({ data }: { data: UserAccessPayload }): UserAccess => ({
  userId: data.user_id,
  canManage: data.can_manage === true,
  accesses: data.accesses.map((item) => ({
    code: item.code, label: item.label, group: item.group, description: item.description,
    webNote: item.web_note ?? null,
    implementationStatus: item.implementation_status,
    implementationLabel: item.implementation_label,
    scopeDescription: item.scope_description,
    conditions: item.conditions,
    assignmentGuidance: item.assignment_guidance,
    enabled: item.enabled, grantedViaRole: item.granted_via_role,
    grantedIndividually: item.granted_individually,
  })),
  tokenRefreshRequired: data.token_refresh_required,
  warning: data.warning,
});

export const getUserAccess = async (userId: string): Promise<UserAccess> => mapAccess(
  await fetchJson<{ data: UserAccessPayload }>(`/api/v1/users/${encodeURIComponent(userId)}/access`,
    { method: 'GET' }, 'Не удалось загрузить доступы пользователя'),
);

export const updateUserAccess = async (userId: string, permissions: string[]): Promise<UserAccess> => mapAccess(
  await fetchJson<{ data: UserAccessPayload }>(`/api/v1/users/${encodeURIComponent(userId)}/access`,
    { method: 'PUT', body: JSON.stringify({ permissions }) }, 'Не удалось сохранить доступы пользователя'),
);
