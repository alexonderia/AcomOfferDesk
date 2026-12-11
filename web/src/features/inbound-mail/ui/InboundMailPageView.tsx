import { useId } from 'react';
import { Accordion, AccordionDetails, AccordionSummary, Alert, Autocomplete, Box, Button, CircularProgress, Drawer, IconButton, MenuItem, Stack, TextField, Tooltip, Typography } from '@mui/material';
import CloseRounded from '@mui/icons-material/CloseRounded';
import InfoOutlined from '@mui/icons-material/InfoOutlined';
import ExpandMoreRounded from '@mui/icons-material/ExpandMoreRounded';
import { ConfirmationDialog } from '@shared/components/ConfirmationDialog';
import { EmailMessageContent, EmailMessageHeader } from '@shared/components/EmailMessage';
import type { InboundMailSummary, InboundMailView } from '@shared/api/inboundMail';
import { useInboundMail } from '../model/useInboundMail';

const ReviewState = ({ item }: { item: InboundMailSummary }) => <Stack spacing={0.5}>
  <Typography variant="body2">{item.routing_status === 'spam' ? 'Спам: все обязательные участники проголосовали.' : item.reason_label}</Typography>
  <Typography variant="body2" color="text.secondary">Голосов «Спам»: {item.review.spam} из {item.review.total}. Ожидается решений: {item.review.pending}.</Typography>
  {item.review.my_decision === 'spam' ? <Typography variant="body2">Вы отметили это письмо как спам.</Typography> : null}
  {item.processing_status !== 'processed' ? <Typography variant="body2" color="text.secondary">
    {item.processing_status === 'failed' ? 'Не удалось подготовить письмо. Требуется проверка обработки.' : 'Подготовка текста и вложений ещё не завершена.'}
  </Typography> : null}
</Stack>;

export const InboundMailPageView = ({ onClose }: { onClose?: () => void }) => {
  const state = useInboundMail();
  const titleId = useId();
  const detailActions = <>
    <Button disabled={state.pending} onClick={state.close}>{onClose ? 'Свернуть письмо' : 'Закрыть'}</Button>
    {state.detail?.actions.can_mark_spam === true ? <Button disabled={state.pending} onClick={() => void state.spam()}>Это спам</Button> : null}
    {state.detail?.actions.can_assign === true ? <Button variant="contained" disabled={state.pending} onClick={state.showAssign}>Указать заявку</Button> : null}
  </>;
  const detailBody = <Stack spacing={2}>
    {state.detailLoading ? <CircularProgress size={24} aria-label="Загрузка письма" /> : null}
    {state.detailError ? <Alert severity="error">{state.detailError}</Alert> : null}
    {state.detail ? <>
      <EmailMessageContent {...state.detail} />
    </> : null}
  </Stack>;
  const content = <Stack spacing={2} sx={{ minWidth: 0 }}>
    {!onClose ? <Typography variant="h5" component="h1">Неразобранные письма</Typography> : null}
    <Typography variant="body2" color="text.secondary">Укажите заявку или отметьте письмо как спам. После назначения письмо исчезнет из неразобранных у всех администраторов.</Typography>
    <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1}>
      <TextField select label="Показать письма" disabled={state.pending} value={state.view} onChange={event => { state.close(); state.setView(event.target.value as InboundMailView); }} sx={{ minWidth: 230 }}>
        <MenuItem value="pending">Ожидают решения</MenuItem><MenuItem value="spam">Отмечены как спам</MenuItem><MenuItem value="all">Все неразобранные</MenuItem>
      </TextField>
      <Button disabled={state.loading || state.pending} onClick={() => void state.reload()}>Обновить список</Button>
    </Stack>
    {state.error ? <Alert severity="error">{state.error}</Alert> : null}
    {state.loading ? <CircularProgress size={24} aria-label="Загрузка писем" /> : null}
    {!state.loading && !state.error && state.items.length === 0 ? <Typography>Писем в этом списке нет.</Typography> : null}
    {state.items.map(item => <Box key={item.id} sx={{ position: 'relative', minWidth: 0 }}>
      <Accordion disableGutters expanded={state.selectedId === item.id}
        onChange={() => { if (!state.pending) { if (state.selectedId === item.id) state.close(); else state.open(item.id); } }}
        sx={{ border: '1px solid', borderColor: 'divider', borderRadius: '12px !important', boxShadow: 'none', '&::before': { display: 'none' } }}>
        <AccordionSummary expandIcon={<ExpandMoreRounded />} disabled={state.pending}
          aria-label={`Открыть письмо №${item.id}`} aria-controls={`inbound-${item.id}-body`} id={`inbound-${item.id}`}
          sx={{ pr: 7 }}>
          <EmailMessageHeader {...item} />
        </AccordionSummary>
        <AccordionDetails sx={{ borderTop: '1px solid', borderColor: 'divider', pt: 2 }}>
          {state.selectedId === item.id ? <Stack spacing={2}>
            {detailBody}
            <Stack direction="row" useFlexGap sx={{ justifyContent: 'flex-end', flexWrap: 'wrap', gap: 1 }}>{detailActions}</Stack>
          </Stack> : null}
        </AccordionDetails>
      </Accordion>
      <Tooltip title={<ReviewState item={state.selectedId === item.id && state.detail ? state.detail : item} />} describeChild enterTouchDelay={0}>
        <IconButton aria-label={`Сведения о распределении письма №${item.id}`} size="small" sx={{ position: 'absolute', right: 12, top: 16 }}><InfoOutlined fontSize="small" /></IconButton>
      </Tooltip>
    </Box>)}
    {state.hasMore ? <Button disabled={state.loading || state.pending} onClick={() => void state.loadMore()}>Загрузить ещё письма</Button> : null}
    <ConfirmationDialog open={state.assignOpen} title="Указать заявку для письма" confirmLabel="Распределить"
      isPending={state.pending} confirmDisabled={!state.selectedRequest || state.optionsLoading} onCancel={state.closeAssign} onConfirm={state.assign}
      description="Письмо и его вложения будут связаны с КП выбранной заявки. Если контрагент неизвестен, его укажет ответственный по заявке.">
      <Stack spacing={2}>
        {state.assignError ? <Alert severity="error">{state.assignError}</Alert> : null}
        <Autocomplete options={state.options} value={state.selectedRequest} disabled={state.pending} loading={state.optionsLoading}
          loadingText="Загрузка заявок…" noOptionsText="Нет доступных заявок" filterOptions={options => options}
          isOptionEqualToValue={(a, b) => a.request_id === b.request_id}
          getOptionLabel={item => `№${item.request_id}${item.description ? ` — ${item.description}` : ''}`}
          onInputChange={(_, value, reason) => { if (reason === 'input' || reason === 'clear') state.setQuery(value); }}
          onChange={(_, value) => state.setSelectedRequest(value)}
          renderInput={params => <TextField {...params} required label="Заявка" placeholder="Номер или описание заявки" />} />
      </Stack>
    </ConfirmationDialog>
  </Stack>;
  if (!onClose) return content;
  return <Drawer anchor="right" open onClose={() => { if (!state.pending) onClose(); }}
    slotProps={{ paper: { role: 'dialog', 'aria-modal': true, 'aria-labelledby': titleId,
      sx: { width: { xs: '100%', md: 'min(760px, 50vw)' }, maxWidth: '100%', bgcolor: 'background.default' } } }}>
    <Stack direction="row" spacing={1} sx={{ alignItems: 'center', justifyContent: 'space-between', px: { xs: 2, sm: 3 }, py: 2, borderBottom: '1px solid', borderColor: 'divider', bgcolor: 'background.paper', flexShrink: 0 }}>
      <Typography id={titleId} variant="h6" component="h2">Неразобранные письма</Typography>
      <IconButton autoFocus aria-label="Закрыть неразобранные письма" disabled={state.pending} onClick={onClose}><CloseRounded /></IconButton>
    </Stack>
    <Box sx={{ p: { xs: 2, sm: 3 }, overflowY: 'auto', minHeight: 0 }}>{content}</Box>
  </Drawer>;
};
