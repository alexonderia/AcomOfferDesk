import { useState } from 'react';
import { Button, Stack, Typography } from '@mui/material';
import { AppDialog } from '@shared/components/AppDialog';
import { ConfirmationDialog } from '@shared/components/ConfirmationDialog';
import { useUserAccess } from '../model/useUserAccess';
import { UserAccessActions, UserAccessPanel } from './UserAccessPanel';

const UserAccessDialog = ({ userId, fullName, onClose }: {
  userId: string; fullName: string | null; onClose: () => void;
}) => {
  const access = useUserAccess(userId);
  const [confirmClose, setConfirmClose] = useState(false);
  const requestClose = () => {
    if (access.saving) return;
    if (access.changes.added + access.changes.removed) setConfirmClose(true);
    else onClose();
  };
  return <>
    <AppDialog open title="Конструктор доступов" maxWidth="md" isPending={access.saving} onClose={requestClose}
      onClick={(event) => event.stopPropagation()}
      actions={<>
        <Button disabled={access.saving} onClick={requestClose}>Вернуться в профиль</Button>
        <UserAccessActions access={access} />
      </>}>
      <Stack spacing={1.5}>
        <Typography variant="body2">Сотрудник: {fullName ? `${fullName} (${userId})` : userId}</Typography>
        <UserAccessPanel access={access} />
      </Stack>
    </AppDialog>
    <ConfirmationDialog open={confirmClose} title="Закрыть без сохранения?"
      description="Несохранённые изменения доступов будут потеряны."
      confirmLabel="Закрыть без сохранения" onCancel={() => setConfirmClose(false)} onConfirm={onClose} />
  </>;
};

export const UserAccessButton = ({ userId, fullName, canManageAccess = false }: {
  userId: string; fullName: string | null; canManageAccess?: boolean;
}) => {
  const [open, setOpen] = useState(false);
  if (!canManageAccess) return null;
  return <>
    <Button variant="outlined" onClick={() => setOpen(true)}>Настроить доступы</Button>
    {open ? <UserAccessDialog key={userId} userId={userId} fullName={fullName} onClose={() => setOpen(false)} /> : null}
  </>;
};
