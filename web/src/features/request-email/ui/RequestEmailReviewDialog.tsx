import { Alert, Box, Button, Chip, Stack, Typography } from '@mui/material';
import RefreshRounded from '@mui/icons-material/RefreshRounded';
import type { RequestEmailOptions, RequestEmailPreview, RequestEmailPreviewAttachment, RequestEmailReviewLoader } from '@shared/api/requests/previewRequestEmails';
import { AdditionalEmailsField } from '@shared/components/AdditionalEmailsField';
import { ConfirmationDialog } from '@shared/components/ConfirmationDialog';
import type { FilePreviewSource } from '@shared/lib/files/preview';
import { useRequestEmailEditor } from '../model/useRequestEmailEditor';
import { RequestEmailFilePill } from './RequestEmailFilePill';
import { createFilePreviewGallery } from '@shared/components/file-preview/gallery';
import { RequestEmailMessagePanel } from './RequestEmailMessagePanel';
import { RequestEmailRecipientInfo } from './RequestEmailRecipientInfo';
import { RequestEmailRecipientRow } from './RequestEmailRecipientRow';
import { RequestEmailReviewSection } from './RequestEmailReviewSection';

export type RequestEmailReviewSummary = {
  id: string; description: string | null; deadline: string; amount: string | number | null; files: FilePreviewSource[];
  sourceFiles?: FilePreviewSource[]; extractionFiles?: string[]; specification?: { itemCount: number; usedOcr: boolean }; hiddenContractors?: string[];
};

export const RequestEmailReviewDialog = ({ preview: initialPreview, additionalEmails, onPreview, emailEnabled = true, summary, fontStyles, localFiles = [], isPending, pendingHint, onCancel, onConfirm, creating = false,
  editorKey, restored = false, persistenceWarning, restoreError, onRetryRestore }: {
  preview: RequestEmailPreview; additionalEmails: string[]; onPreview: RequestEmailReviewLoader; emailEnabled?: boolean;
  summary: RequestEmailReviewSummary; fontStyles: string; localFiles?: File[]; isPending: boolean; pendingHint?: string; creating?: boolean;
  onCancel: () => void; onConfirm: (emails: string[], options: RequestEmailOptions) => Promise<void>;
  editorKey?: string; restored?: boolean; persistenceWarning?: string | null; restoreError?: string | null; onRetryRestore?: () => void;
}) => {
  const editor = useRequestEmailEditor(initialPreview, additionalEmails, onPreview, { key: editorKey, requireFreshPreview: restored && emailEnabled });
  const { preview } = editor;
  const disabled = isPending || editor.loading;
  const selectedCount = editor.knownEmails.filter(email => !editor.options.excluded_emails.includes(email)).length;
  const variantCount = new Set(preview.messages.map(item => JSON.stringify([item.subject, item.html_content, item.attachments]))).size;
  const fileSource = (item: RequestEmailPreviewAttachment): FilePreviewSource | null => {
    if (item.upload_index !== null && localFiles[item.upload_index]) return { name: item.name, file: localFiles[item.upload_index] };
    return item.download_url ? { name: item.name, downloadUrl: item.download_url } : null;
  };
  const refreshButton = <Button size="small" variant="outlined" startIcon={<RefreshRounded />} disabled={disabled || editor.invalid}
    onClick={() => void editor.refresh()} sx={{ minHeight: { xs: 44, sm: 34 }, px: 1.5, fontSize: 13, borderRadius: 1, flexShrink: 0, alignSelf: 'flex-start', color: 'primary.dark', borderColor: 'primary.dark' }}>
    {editor.loading ? 'Обновляем…' : 'Обновить письма'}
  </Button>;

  return <ConfirmationDialog open compact title="Проверка перед отправкой" maxWidth="md"
    confirmLabel={creating ? (emailEnabled && preview.messages.length ? 'Создать и отправить' : 'Создать заявку') : 'Отправить письма'}
    pendingLabel={editor.loading ? 'Обновляем…' : creating ? 'Создаём…' : 'Отправляем…'} isPending={disabled}
    confirmDisabled={Boolean(restoreError) || editor.dirty || editor.invalid || (!creating && preview.messages.length === 0)} onCancel={onCancel} onConfirm={() => { if (!restoreError) return editor.confirm(onConfirm); }}
    footerContent={<Stack spacing={0.75}>
      <Typography variant="caption" color={editor.dirty ? 'warning.dark' : 'text.secondary'} role={editor.dirty ? 'status' : undefined}>
        {editor.invalid ? 'Заполните тему и текст письма.' : editor.dirty ? 'Обновите письма перед отправкой.' : emailEnabled ? `К отправке: ${preview.messages.length} · Вложений заявки: ${summary.files.length}` : 'Письма не отправляются'}
      </Typography>
      {editor.dirty && emailEnabled ? refreshButton : null}
    </Stack>}>
    <Stack spacing={2}>
      <Typography variant="body2" color="text.secondary">Отправка начнётся после подтверждения.</Typography>
      {restored ? <Alert severity="info">Проверка восстановлена.{emailEnabled && editor.dirty ? ' Обновите письма, чтобы проверить актуальных получателей. Ваши правки сохранены.' : ''}</Alert> : null}
      {persistenceWarning || editor.storageWarning ? <Alert severity="warning">{persistenceWarning ?? 'Не удалось сохранить последние правки в браузере. При обновлении страницы они могут быть потеряны.'}</Alert> : null}
      {restoreError ? <Alert severity="error" action={<Button color="inherit" size="small" disabled={disabled} onClick={onRetryRestore}>Повторить</Button>}>{restoreError}</Alert> : null}
      {isPending && pendingHint ? <Alert severity="info">{pendingHint}</Alert> : null}
      {editor.error ? <Alert severity="error">{editor.error}</Alert> : null}
      {preview.warnings.map(warning => <Alert key={warning} severity="warning">{warning}</Alert>)}
      {summary.specification?.usedOcr ? <Alert severity="warning">Часть документа распознана со скана. Сверьте позиции и количество с исходником.</Alert> : null}

      <RequestEmailReviewSection title={`Заявка №${summary.id}`} summary={[
        `До ${new Date(summary.deadline).toLocaleString('ru-RU', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })}`,
        summary.amount !== null ? `${summary.amount} ₽` : null,
        summary.specification ? `Позиций: ${summary.specification.itemCount}` : null,
        summary.hiddenContractors?.length ? `Ограничений доступа: ${summary.hiddenContractors.length}` : null,
      ].filter(Boolean).join(' · ')}>
        <Stack spacing={1}>
          <Typography variant="body2" sx={{ whiteSpace: 'pre-wrap' }}>{summary.description || 'Описание не указано'}</Typography>
          {summary.hiddenContractors?.length ? <Typography variant="body2">Скрыта от: {summary.hiddenContractors.join(', ')}</Typography> : <Typography variant="body2" color="text.secondary">Дополнительных исключений доступа нет.</Typography>}
          {summary.extractionFiles?.length ? <Typography variant="body2" color="text.secondary">Для формирования заявки: {summary.extractionFiles.join(', ')}</Typography> : null}
        </Stack>
      </RequestEmailReviewSection>

      <Stack spacing={1}>
        <Stack direction="row" sx={{ alignItems: "center", justifyContent: "space-between" }}  >
          <Typography component="h2" variant="subtitle1" sx={{ fontWeight: 700 }} >Вложения</Typography>
          <Typography variant="caption" color="text.secondary">Для контрагентов · {summary.files.length}</Typography>
        </Stack>
        <Stack direction="row" sx={{ gap: 0.75, flexWrap: "wrap" }}  >
          {summary.files.length ? summary.files.map((source, index) => <RequestEmailFilePill key={index} source={source} gallery={createFilePreviewGallery(summary.files.map((attachment) => ({ source: attachment })), source)} disabled={disabled} />) : <Typography variant="body2" color="text.secondary">Файлов нет</Typography>}
        </Stack>
        {summary.sourceFiles?.length ? <RequestEmailReviewSection title="Закрытые исходники" summary={`Только для сотрудников · ${summary.sourceFiles.length}`}>
          <Stack spacing={1}>
            <Typography variant="caption" color="text.secondary">В письма не войдут. Сверьте спецификацию: позиции, количество, отсутствие цен и реквизитов.</Typography>
            <Stack direction="row" sx={{ gap: 0.75, flexWrap: "wrap" }}  >{summary.sourceFiles.map((source, index) => <RequestEmailFilePill key={index} source={source} gallery={createFilePreviewGallery(summary.sourceFiles!.map((attachment) => ({ source: attachment })), source)} disabled={disabled} />)}</Stack>
          </Stack>
        </RequestEmailReviewSection> : null}
      </Stack>

      {emailEnabled ? <Stack spacing={1.25}>
        <Stack direction="row" sx={{ alignItems: "center", justifyContent: "space-between", gap: 1 }}   >
          <Stack direction="row" sx={{ alignItems: "center" }}  spacing={1}>
            <Typography component="h2" variant="subtitle1" sx={{ fontWeight: 700 }} >Получатели</Typography>
            <Chip size="small" label={selectedCount} sx={{ height: 24 }} />
          </Stack>
          <Typography variant="caption" color="text.secondary">{variantCount > 1 ? `Вариантов писем: ${variantCount}` : preview.messages.length > 1 ? 'Один шаблон для всех' : 'Личное письмо'}</Typography>
        </Stack>
        <Typography variant="caption" color="text.secondary">Каждый получит отдельное письмо и не увидит другие адреса. Снятие отметки исключает адрес только из этой рассылки.</Typography>
        <Stack spacing={0.75}>
          {editor.knownEmails.map(email => {
            const message = preview.messages.find(item => item.to_email === email);
            const excluded = editor.options.excluded_emails.includes(email);
            const panel = editor.activePanel?.email === email && message ? editor.activePanel.kind : null;
            const edit = editor.options.overrides.find(item => item.to_email === email);
            return <RequestEmailRecipientRow key={email} email={email} subject={edit?.subject ?? message?.subject} excluded={excluded} modified={Boolean(edit)}
              disabled={disabled} hasMessage={Boolean(message)} panel={panel} onToggleEmail={() => editor.toggleEmail(email)} onTogglePanel={kind => editor.togglePanel(email, kind)}>
              {message && panel === 'recipient' ? <RequestEmailRecipientInfo key={`${email}:${message.recipient_user_id}:${message.can_view_recipient}`} message={message} /> : null}
              {message && panel === 'message' ? <RequestEmailMessagePanel key={email} message={message} edit={edit} disabled={disabled || excluded} fontStyles={fontStyles} fileSource={fileSource} onChange={editor.changeMessage} /> : null}
            </RequestEmailRecipientRow>;
          })}
        </Stack>
        {!editor.knownEmails.length ? <Typography variant="body2" color="text.secondary">Нет получателей. Добавьте адрес и обновите письма.</Typography> : null}
        <AdditionalEmailsField ref={editor.emailsFieldRef} emails={editor.emails} onChange={editor.changeEmails} disabled={disabled}
          initialInputValue={editor.pendingInput} onInputValueChange={editor.setPendingInput}
          label="Добавить получателей" placeholder="Добавить email" hideHeader addButtonVariant="icon"
          helperText="Несколько адресов — через запятую. Затем обновите письма."
          containerSx={{ mt: 0, gap: 1 }} textFieldSx={{ '& .MuiInputBase-input': { py: 1.25, fontSize: 14 } }} />
        {!editor.dirty ? <Box sx={{ alignSelf: 'flex-start' }}>{refreshButton}</Box> : null}
      </Stack> : !preview.warnings.length ? <Alert severity="info">Почтовый сервис отключён. Заявка будет создана без рассылки.</Alert> : null}
    </Stack>
  </ConfirmationDialog>;
};
