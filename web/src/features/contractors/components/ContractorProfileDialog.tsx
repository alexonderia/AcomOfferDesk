import { Alert, Box, Button, CircularProgress, Stack, Typography } from '@mui/material';
import { AppDialog } from '@shared/components/AppDialog';
import { InfoRow, SourceSection, UserStatusPill, formatPhoneForView } from '@features/admin/components/UserCardPrimitives';
import { useContractorProfile } from '../hooks/useContractorProfile';

export const ContractorProfileDialog = ({ contractorId, onClose }: { contractorId: string; onClose: () => void }) => {
  const { profile, error, retry } = useContractorProfile(contractorId);
  return (
    <AppDialog open onClose={onClose} title="Карточка контрагента"
      onClick={(event) => event.stopPropagation()} actions={<Button onClick={onClose}>Закрыть</Button>}>
      {error ? <Alert severity="error" action={<Button onClick={retry}>Повторить</Button>}>{error}</Alert>
        : !profile ? <Stack direction="row" spacing={1} role="status" sx={{
        alignItems: "center"
      }}>
            <CircularProgress size={20} /><Typography>Загрузка карточки контрагента…</Typography>
          </Stack>
          : <Stack spacing={2}>
              <SourceSection title="Компания">
                <Stack spacing={1.2}>
                  <InfoRow label="Наименование компании" value={profile.companyName} />
                  <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', md: '1fr 1fr' }, gap: 1.2 }}>
                    <InfoRow label="ИНН" value={profile.inn} />
                    <Box sx={{ display: 'inline-flex', justifySelf: 'start', alignSelf: 'center' }}>
                      <UserStatusPill value={profile.status} />
                    </Box>
                    <InfoRow label="Телефон компании" value={formatPhoneForView(profile.companyPhone)} />
                    <InfoRow label="E-mail компании" value={profile.companyMail} />
                  </Box>
                  <InfoRow label="Адрес" value={profile.address} />
                  <InfoRow label="Примечание" value={profile.note} />
                </Stack>
              </SourceSection>
              <SourceSection title="Контактное лицо">
                <Stack spacing={1.2}>
                  <InfoRow label="ФИО" value={profile.fullName} />
                  <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', md: '1fr 1fr' }, gap: 1.2 }}>
                    <InfoRow label="Телефон" value={formatPhoneForView(profile.phone)} />
                    <InfoRow label="E-mail" value={profile.mail} />
                  </Box>
                </Stack>
              </SourceSection>
            </Stack>}
    </AppDialog>
  );
};
