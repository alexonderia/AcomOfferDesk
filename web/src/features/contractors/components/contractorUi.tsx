import { Typography } from '@mui/material';
import { formatRuPhone } from '@shared/lib/phone';
import { StatusPill as BaseStatusPill } from '@shared/ui/StatusPill';
import { normalizeAnyStatus, toStatusLabel, userStatusLabelByValue } from '@features/admin/components/UserCardPrimitives';

export const contractorStatusToneByValue: Record<string, 'success' | 'warning' | 'error' | 'info' | 'neutral'> = {
  review: 'warning',
  active: 'success',
  inactive: 'neutral',
  blacklist: 'error',
  approved: 'success',
  disapproved: 'error',
};

export const getContractorStatusTone = (value: string | null | undefined) =>
  contractorStatusToneByValue[normalizeAnyStatus(value)] ?? 'info';

export const formatPhoneForView = (value: string | null | undefined) => {
  if (!value) {
    return null;
  }
  return formatRuPhone(value) || value;
};

export const ContractorStatusPill = ({ value }: { value: string | null | undefined }) => (
  <BaseStatusPill label={toStatusLabel(value)} tone={getContractorStatusTone(value)} />
);

export const statusLabelForFilter = (value: string | null | undefined): string => {
  const normalized = (value ?? '').toLowerCase();
  if (normalized in userStatusLabelByValue) {
    return userStatusLabelByValue[normalized as keyof typeof userStatusLabelByValue];
  }
  return value ?? '—';
};

export const ContractorTableCell = ({ value }: { value: string | null | undefined }) => (
  <Typography variant="body2">{value ?? '—'}</Typography>
);

export const statusMemoText = `Статусы контрагента:

1) На проверке
Компания ожидает проверки реквизитов. Для нового КП требуется активный контрагент.

2) Активен
Компания доступна для выбора при добавлении КП и рассылки спецификаций с учётом области заявки.

3) Неактивен
Компания недоступна для новых КП. Принятые КП в действующих заявках отклоняются.

4) В чёрном списке
Компания исключена из новых КП и рассылки спецификаций. Исторические данные сохраняются.`;
