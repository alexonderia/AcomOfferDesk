import { Alert, Box, Button, CircularProgress, Stack, Typography } from '@mui/material';
import type { RequestEmailPreview } from '@shared/api/requests/previewRequestEmails';
import { formatPhoneForView, UserStatusPill } from '@features/admin/components/UserCardPrimitives';
import { normalizeOptionalContractorValue } from '@shared/lib/manualContractorEditing';
import { useRequestEmailRecipient } from '../model/useRequestEmailRecipient';

export const RequestEmailRecipientInfo = ({ message }: { message: RequestEmailPreview['messages'][number] }) => {
  const canView = message.can_view_recipient === true && Boolean(message.recipient_user_id);
  const details = useRequestEmailRecipient(message.recipient_user_id ?? null, canView);
  const profile = details.profile;
  const recipientEmail = message.to_email.trim().toLowerCase();
  const contactEmail = normalizeOptionalContractorValue(profile?.mail);
  const companyEmail = normalizeOptionalContractorValue(profile?.companyMail);
  const fields = profile ? [
    ['ИНН', profile.inn],
    ['Контакт', profile.fullName],
    ['Телефон', formatPhoneForView(normalizeOptionalContractorValue(profile.phone))],
    ['Email контакта', contactEmail.toLowerCase() === recipientEmail ? null : contactEmail],
    ['Тел. компании', formatPhoneForView(normalizeOptionalContractorValue(profile.companyPhone))],
    ['Email компании', [recipientEmail, contactEmail.toLowerCase()].includes(companyEmail.toLowerCase()) ? null : companyEmail],
    ['Адрес', profile.address],
  ].map(([label, value]) => [label, normalizeOptionalContractorValue(value)])
    .filter(([, value]) => value) : [];

  return (
    <Box role="region" aria-label={`Информация о получателе ${message.to_email}`}
      sx={{ p: 1.25, bgcolor: 'background.default', borderRadius: 1 }}>
      {!canView ? <Typography variant="body2" sx={{
        color: "text.secondary"
      }}>
        {message.recipient_kind === 'contractor'
          ? 'Адрес связан с контрагентом. Просмотр его карточки недоступен с текущими правами.'
          : 'Дополнительный адрес доставки. Карточка контрагента с этим адресом не найдена.'}
      </Typography> : <Stack spacing={0.75}>
        {details.loading ? <Stack direction="row" spacing={1} role="status" sx={{
          alignItems: "center"
        }}><CircularProgress size={16} /><Typography variant="body2">Загружаем информацию о получателе…</Typography></Stack> : null}
        {details.error ? <Alert severity="error" action={<Button size="small" onClick={details.retry}>Повторить</Button>}>{details.error}</Alert> : null}
        {profile ? <>
          <Stack
            direction="row"
            sx={{
              alignItems: "center",
              justifyContent: "space-between",
              gap: 1
            }}>
            <Typography
              variant="body2"
              sx={{
                fontWeight: 600,
                minWidth: 0,
                overflowWrap: 'anywhere'
              }}>{normalizeOptionalContractorValue(profile.companyName) || 'Контрагент'}</Typography>
            <UserStatusPill value={profile.status} />
          </Stack>
          {fields.length ? <Box component="dl" sx={{ m: 0, display: 'grid', gridTemplateColumns: { xs: '1fr', sm: '1fr 1fr' }, columnGap: 2, rowGap: 0.5 }}>
            {fields.map(([label, value]) => <Box key={label} sx={{ minWidth: 0, display: 'grid', gridTemplateColumns: '96px minmax(0, 1fr)', alignItems: 'baseline', gap: 0.75 }}>
              <Typography component="dt" variant="caption" sx={{
                color: "text.secondary"
              }}>{label}</Typography>
              <Typography component="dd" variant="body2" sx={{ m: 0, minWidth: 0, overflowWrap: 'anywhere' }}>{value}</Typography>
            </Box>)}
          </Box> : <Typography variant="caption" sx={{
            color: "text.secondary"
          }}>Дополнительные сведения не заполнены.</Typography>}
        </> : null}
      </Stack>}
    </Box>
  );
};
