import { Alert, Autocomplete, Button, Chip, CircularProgress, MenuItem, Paper, Stack, TextField, Typography } from '@mui/material';
import { AppDialog } from '@shared/components/AppDialog';
import { ConfirmationDialog } from '@shared/components/ConfirmationDialog';
import { FilePreviewTrigger } from '@shared/components/file-preview/FilePreviewTrigger';
import { formatDate } from '@shared/lib/formatters';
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

export const InboundMailPageView = () => {
  const state = useInboundMail();
  return <Stack spacing={2}>
    <Typography variant="h5" component="h1">Нераспределённые письма</Typography>
    <Typography variant="body2" color="text.secondary">Укажите заявку или отметьте письмо как спам. Назначение заявки убирает письмо из отстойника у всех администраторов.</Typography>
    <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1}>
      <TextField select label="Показать письма" value={state.view} onChange={event => state.setView(event.target.value as InboundMailView)} sx={{ minWidth: 230 }}>
        <MenuItem value="pending">Ожидают моего решения</MenuItem><MenuItem value="spam">Отмечены как спам</MenuItem><MenuItem value="all">Все в отстойнике</MenuItem>
      </TextField>
      <Button disabled={state.loading} onClick={() => void state.reload()}>Обновить список</Button>
    </Stack>
    {state.error ? <Alert severity="error">{state.error}</Alert> : null}
    {state.loading ? <CircularProgress size={24} aria-label="Загрузка писем" /> : null}
    {!state.loading && !state.error && state.items.length === 0 ? <Typography>Писем в этом списке нет.</Typography> : null}
    {state.items.map(item => <Paper key={item.id} component="article" variant="outlined" sx={{ p: 2, minWidth: 0, overflowWrap: 'anywhere' }}>
      <Stack spacing={1}>
        <Typography variant="h6">{item.subject || 'Без темы'}</Typography>
        <Typography variant="body2" color="text.secondary">{item.sender_email || 'Отправитель не определён'} · {formatDate(item.received_at)}</Typography>
        {item.routing_status === 'spam' ? <Chip label="Спам" size="small" sx={{ alignSelf: 'flex-start' }} /> : null}
        <ReviewState item={item} />
        <Button sx={{ alignSelf: 'flex-start' }} onClick={() => state.open(item.id)} aria-label={`Открыть письмо №${item.id}`}>Открыть письмо</Button>
      </Stack>
    </Paper>)}
    {state.hasMore ? <Button disabled={state.loading} onClick={() => void state.loadMore()}>Загрузить ещё письма</Button> : null}
    <AppDialog open={state.selectedId !== null} onClose={state.close} title="Входящее письмо" maxWidth="md" isPending={state.pending}
      actions={<>
        <Button disabled={state.pending} onClick={state.close}>Закрыть</Button>
        {state.detail?.actions.can_mark_spam === true ? <Button disabled={state.pending} onClick={() => void state.spam()}>Это спам</Button> : null}
        {state.detail?.actions.can_assign === true ? <Button variant="contained" disabled={state.pending} onClick={state.showAssign}>Указать заявку</Button> : null}
      </>}>
      {state.detailLoading ? <CircularProgress size={24} aria-label="Загрузка письма" /> : null}
      {state.detailError ? <Alert severity="error">{state.detailError}</Alert> : null}
      {state.detail ? <Stack spacing={2}>
        <Typography variant="h6">{state.detail.subject || 'Без темы'}</Typography>
        <Typography variant="body2">{state.detail.sender_email || 'Отправитель не определён'} · {formatDate(state.detail.received_at)}</Typography>
        <ReviewState item={state.detail} />
        <Typography sx={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{state.detail.body || 'Текст письма отсутствует.'}</Typography>
        <Stack direction="row" sx={{ flexWrap: 'wrap', gap: 1 }}>{state.detail.files.map(file => <FilePreviewTrigger key={file.id}
          source={{ name: file.name, downloadUrl: file.download_url }}>{open => <Button onClick={open}>{file.name}</Button>}</FilePreviewTrigger>)}</Stack>
      </Stack> : null}
    </AppDialog>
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
};
