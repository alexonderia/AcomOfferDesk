import { Accordion, AccordionDetails, AccordionSummary, Alert, Autocomplete, Button, CircularProgress,
  Paper, Stack, TextField, Typography } from '@mui/material';
import ExpandMoreIcon from '@mui/icons-material/ExpandMore';
import { ConfirmationDialog } from '@shared/components/ConfirmationDialog';
import { EmailMessageContent, EmailMessageHeader } from '@shared/components/EmailMessage';
import { useOfferContractorAssignment, useOfferEmails } from '../model/useOfferMail';

export const AssignOfferContractor = ({ offerId, onAssigned }: {
  offerId: number; onAssigned: (target: number) => Promise<void>;
}) => {
  const state = useOfferContractorAssignment(offerId, onAssigned);
  return <>
    <Stack spacing={1.5} sx={{ width: '100%', minWidth: 0 }}>
      {state.error && !state.open ? <Alert severity="error" action={<Button color="inherit" disabled={state.loading} onClick={state.reloadOptions}>Повторить</Button>}>{state.error}</Alert> : null}
      <Typography variant="body2" color="text.secondary">Выберите контрагента. Проверьте выбор перед подтверждением — после назначения изменить его нельзя.</Typography>
      <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5} sx={{ alignItems: { sm: 'flex-start' } }}>
        <Autocomplete options={state.options} value={state.selected} onChange={(_, value) => state.setSelected(value)}
          sx={{ flex: 1, minWidth: 0 }} size="small"
          disabled={state.pending || state.loading} loading={state.loading} loadingText="Загрузка контрагентов…" noOptionsText="Нет доступных контрагентов"
          isOptionEqualToValue={(a, b) => a.user_id === b.user_id} getOptionDisabled={item => item.can_select !== true}
          getOptionLabel={item => item.company_name || item.full_name || item.user_id}
          renderInput={params => <TextField {...params} required label="Контрагент" />} />
        <Button variant="contained" disabled={state.pending || state.loading || state.selected?.can_select !== true} onClick={state.show}>Указать контрагента</Button>
      </Stack>
    </Stack>
    <ConfirmationDialog open={state.open} title="Указать контрагента КП" confirmLabel="Назначить"
      isPending={state.pending} confirmDisabled={state.loading || state.selected?.can_select !== true}
      onCancel={state.close} onConfirm={state.submit}
      description={`Указать «${state.selected?.company_name || state.selected?.full_name || state.selected?.user_id || ''}» для этого КП? Изменить выбор после подтверждения нельзя. Если у этого контрагента уже есть КП по заявке, письма и файлы перейдут в него. Сумма и статус того КП сохранятся.`}>
      <Stack spacing={2}>
        {state.error ? <Alert severity="error">{state.error}</Alert> : null}
      </Stack>
    </ConfirmationDialog>
  </>;
};

export const OfferEmails = ({ offerId, enabled, revision }: { offerId: number; enabled: boolean; revision?: string | null }) => {
  const state = useOfferEmails(offerId, enabled, revision);
  if (!enabled) return null;
  return <Paper variant="outlined" sx={(theme) => ({ mt: 2.5, p: { xs: 2, md: 3 }, minWidth: 0, borderRadius: `${theme.acomShape.panelRadius}px` })}>
    <Stack spacing={1.5}>
      <Stack direction="row" sx={{ justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 1 }}>
        <Typography variant="h6">Связанные письма</Typography>
        <Button disabled={state.loading} onClick={() => void state.reload()}>Обновить письма</Button>
      </Stack>
      {state.error ? <Alert severity="error">{state.error}</Alert> : null}
      {state.loading ? <CircularProgress size={24} aria-label="Загрузка писем" /> : null}
      {!state.loading && !state.error && state.items.length === 0 ? <Typography>Связанных писем пока нет.</Typography> : null}
      {state.items.map(item => <Accordion key={item.id} disableGutters expanded={state.expandedId === item.id} onChange={() => void state.toggle(item.id)}
        sx={{ border: '1px solid', borderColor: 'divider', borderRadius: '12px !important', boxShadow: 'none', '&::before': { display: 'none' } }}>
        <AccordionSummary expandIcon={<ExpandMoreIcon />} aria-controls={`email-${offerId}-${item.id}-body`} id={`email-${offerId}-${item.id}`}>
          <EmailMessageHeader {...item} />
        </AccordionSummary>
        <AccordionDetails id={`email-${offerId}-${item.id}-body`} sx={{ borderTop: '1px solid', borderColor: 'divider', pt: 2 }}>
          {state.detailLoading === item.id ? <CircularProgress size={24} aria-label="Загрузка письма" /> : null}
          {state.detailError[item.id] ? <Alert severity="error">{state.detailError[item.id]}</Alert> : null}
          {state.details[item.id] ? <EmailMessageContent {...state.details[item.id]} /> : null}
        </AccordionDetails>
      </Accordion>)}
      {state.hasMore ? <Button disabled={state.loading} onClick={() => void state.loadMore()}>Загрузить ещё письма</Button> : null}
    </Stack>
  </Paper>;
};
