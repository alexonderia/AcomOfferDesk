import { Accordion, AccordionDetails, AccordionSummary, Alert, Autocomplete, Button, CircularProgress,
  Paper, Stack, TextField, Typography } from '@mui/material';
import ExpandMoreIcon from '@mui/icons-material/ExpandMore';
import { ConfirmationDialog } from '@shared/components/ConfirmationDialog';
import { FilePreviewTrigger } from '@shared/components/file-preview/FilePreviewTrigger';
import { formatDate } from '@shared/lib/formatters';
import { useOfferContractorAssignment, useOfferEmails } from '../model/useOfferMail';

export const AssignOfferContractor = ({ offerId, onAssigned }: {
  offerId: number; onAssigned: (target: number) => Promise<void>;
}) => {
  const state = useOfferContractorAssignment(offerId, onAssigned);
  return <>
    <Button variant="outlined" onClick={state.show}>Указать контрагента</Button>
    <ConfirmationDialog open={state.open} title="Указать контрагента КП" confirmLabel="Назначить"
      isPending={state.pending} confirmDisabled={state.loading || state.selected?.can_select !== true}
      onCancel={state.close} onConfirm={state.submit}
      description="Если у контрагента уже есть КП по этой заявке, письма и файлы будут добавлены к нему. Его сумма и статус не изменятся; исходное КП останется в истории как удалённое.">
      <Stack spacing={2}>
        {state.error ? <Alert severity="error">{state.error}</Alert> : null}
        <Autocomplete options={state.options} value={state.selected} onChange={(_, value) => state.setSelected(value)}
          disabled={state.pending} loading={state.loading} loadingText="Загрузка контрагентов…" noOptionsText="Нет доступных контрагентов"
          isOptionEqualToValue={(a, b) => a.user_id === b.user_id} getOptionDisabled={item => item.can_select !== true}
          getOptionLabel={item => item.company_name || item.full_name || item.user_id}
          renderInput={params => <TextField {...params} required label="Контрагент" />} />
      </Stack>
    </ConfirmationDialog>
  </>;
};

export const OfferEmails = ({ offerId, enabled, revision }: { offerId: number; enabled: boolean; revision?: string | null }) => {
  const state = useOfferEmails(offerId, enabled, revision);
  if (!enabled) return null;
  return <Paper variant="outlined" sx={{ mt: 2, p: { xs: 2, md: 3 }, minWidth: 0 }}>
    <Stack spacing={1.5}>
      <Stack direction="row" sx={{ justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 1 }}>
        <Typography variant="h6">Связанные письма</Typography>
        <Button disabled={state.loading} onClick={() => void state.reload()}>Обновить письма</Button>
      </Stack>
      {state.error ? <Alert severity="error">{state.error}</Alert> : null}
      {state.loading ? <CircularProgress size={24} aria-label="Загрузка писем" /> : null}
      {!state.loading && !state.error && state.items.length === 0 ? <Typography>Связанных писем пока нет.</Typography> : null}
      {state.items.map(item => <Accordion key={item.id} expanded={state.expandedId === item.id} onChange={() => void state.toggle(item.id)}>
        <AccordionSummary expandIcon={<ExpandMoreIcon />} aria-controls={`email-${offerId}-${item.id}-body`} id={`email-${offerId}-${item.id}`}>
          <Stack sx={{ minWidth: 0, overflowWrap: 'anywhere' }}>
            <Typography>{item.subject || 'Без темы'}</Typography>
            <Typography variant="body2" color="text.secondary">{item.sender_email || 'Отправитель не определён'} · {formatDate(item.received_at)}</Typography>
          </Stack>
        </AccordionSummary>
        <AccordionDetails id={`email-${offerId}-${item.id}-body`}>
          {state.detailLoading === item.id ? <CircularProgress size={24} aria-label="Загрузка письма" /> : null}
          {state.detailError[item.id] ? <Alert severity="error">{state.detailError[item.id]}</Alert> : null}
          {state.details[item.id] ? <Stack spacing={1.5}>
            <Typography sx={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{state.details[item.id].body || 'Текст письма отсутствует.'}</Typography>
            <Stack direction="row" sx={{ flexWrap: 'wrap', gap: 1 }}>
              {state.details[item.id].files.map(file => <FilePreviewTrigger key={file.id}
                source={{ name: file.name, downloadUrl: file.download_url }}>
                {open => <Button size="small" variant="outlined" onClick={open} sx={{ maxWidth: '100%', overflowWrap: 'anywhere' }}>{file.name}</Button>}
              </FilePreviewTrigger>)}
            </Stack>
          </Stack> : null}
        </AccordionDetails>
      </Accordion>)}
      {state.hasMore ? <Button disabled={state.loading} onClick={() => void state.loadMore()}>Загрузить ещё письма</Button> : null}
    </Stack>
  </Paper>;
};
