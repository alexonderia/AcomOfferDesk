import { Alert, Box, Button, CircularProgress, Stack, Typography } from '@mui/material';
import { type ReactNode } from 'react';
import { AppDialog } from '@shared/components/AppDialog';
import { DisclosureSection } from '@shared/components/DisclosureSection';
import type { UserListItem } from '@entities/user';
import type { UnitNode } from '@shared/api/units';
import type { UserHierarchy } from '@shared/api/users/getUserHierarchy';
import {
  EmailWithVerifiedMark, formatPhoneForView,
  InfoRow, SourceSection, UserStatusPill,
} from './UserCardPrimitives';
import { UserHierarchyTree } from './UserHierarchyTree';
import { UserAccessButton } from './UserAccessButton';

type EmployeeCardUser = Pick<UserListItem, 'user_id' | 'status' | 'full_name' | 'phone' | 'mail' | 'email_verified'>
  & Partial<Pick<UserListItem, 'units_count' | 'managers_count' | 'subordinates_count' | 'actions'>>;

export const EmployeeCardDialog = ({
  open, onClose, user, error, onRetry, hierarchy, unitsTree,
  isLoadingHierarchy, hierarchyError, showEmailVerification = false, headerActions, children,
}: {
  open: boolean;
  onClose: () => void;
  user: EmployeeCardUser | null;
  error?: string | null;
  onRetry?: () => void;
  hierarchy: UserHierarchy | null;
  unitsTree: UnitNode[];
  isLoadingHierarchy: boolean;
  hierarchyError?: string | null;
  showEmailVerification?: boolean;
  headerActions?: ReactNode;
  children?: ReactNode;
}) => {
  const unitsCount = user?.units_count ?? (hierarchy ? hierarchy.units.length : '—');
  const managersCount = user?.managers_count ?? (hierarchy ? new Set(hierarchy.managers.map((item) => item.userId)).size : '—');
  const subordinatesCount = user?.subordinates_count ?? (hierarchy ? new Set(hierarchy.subordinates.map((item) => item.userId)).size : '—');

  return (
    <AppDialog open={open} onClose={onClose} title="Карточка сотрудника" onClick={(event) => event.stopPropagation()}
      actions={<Button onClick={onClose}>Закрыть</Button>}>
      <Stack spacing={2}>
        {error ? <Alert severity="error" action={onRetry ? <Button onClick={onRetry}>Повторить</Button> : undefined}>{error}</Alert>
          : !user ? <Stack direction="row" spacing={1} role="status" sx={{
          alignItems: "center"
        }}>
              <CircularProgress size={20} /><Typography>Загрузка карточки сотрудника…</Typography>
            </Stack>
            : <>
                {headerActions || user.actions?.manage_access ? <Stack
                  direction={{ xs: 'column', sm: 'row' }}
                  sx={{
                    gap: 1,
                    flexWrap: "wrap"
                  }}>
                  {headerActions}
                  {open ? <UserAccessButton key={user.user_id} userId={user.user_id} fullName={user.full_name}
                    canManageAccess={user.actions?.manage_access} /> : null}
                </Stack> : null}
                <Box>
                  <Stack spacing={1.2}>
                    <SourceSection title="Сотрудник">
                      <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', md: '1fr 1fr' }, gap: 1.2 }}>
                        <InfoRow label="Логин" value={user.user_id} />
                        <Stack spacing={0.4} sx={{
                          alignItems: "flex-start"
                        }}>
                          <Typography
                            variant="caption"
                            sx={{
                              color: "text.secondary",
                              textTransform: 'uppercase',
                              letterSpacing: '0.04em'
                            }}>
                            Статус
                          </Typography>
                          <UserStatusPill value={user.status} />
                        </Stack>
                      </Box>
                    </SourceSection>
                    <SourceSection title="Профиль сотрудника">
                      <Stack spacing={1.2}>
                        <InfoRow label="ФИО" value={user.full_name} />
                        <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', md: '1fr 1fr' }, gap: 1.2 }}>
                          <InfoRow label="Телефон" value={formatPhoneForView(user.phone)} />
                          <InfoRow label="E-mail" value={<EmailWithVerifiedMark mail={user.mail}
                            verified={Boolean(user.email_verified)} showMark={showEmailVerification} />} />
                        </Box>
                      </Stack>
                    </SourceSection>
                  </Stack>
                </Box>
                <SourceSection title="Иерархия по объединениям">
                  <Stack spacing={1.2}>
                    <Box sx={{ display: 'grid', gridTemplateColumns: { xs: 'repeat(2, minmax(0, 1fr))', sm: 'repeat(3, minmax(0, 1fr))' }, gap: 1.2,
                      '& .MuiTypography-caption': { textTransform: 'none', letterSpacing: 0 } }}>
                      <InfoRow label="Объединения" value={unitsCount} />
                      <InfoRow label="Руководители" value={managersCount} />
                      <InfoRow label="Подчинённые" value={subordinatesCount} />
                    </Box>
                    {isLoadingHierarchy ? <Typography variant="body2" sx={{
                      color: "text.secondary"
                    }}>Загружаем связи сотрудника...</Typography> : null}
                    {hierarchyError ? <Alert severity="warning"
                      action={onRetry ? <Button onClick={onRetry}>Повторить</Button> : undefined}>{hierarchyError}</Alert> : null}
                    {hierarchy ? <DisclosureSection key={user.user_id} title="Связи сотрудника" summary="Объединения, руководители и подчинённые">
                      <UserHierarchyTree hierarchy={hierarchy} unitsTree={unitsTree} />
                    </DisclosureSection> : null}
                  </Stack>
                </SourceSection>
                {children}
              </>}
      </Stack>
    </AppDialog>
  );
};
