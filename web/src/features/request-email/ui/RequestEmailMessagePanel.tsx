import { Box, Stack, TextField, Typography } from '@mui/material';
import type { RequestEmailPreview, RequestEmailPreviewAttachment } from '@shared/api/requests/previewRequestEmails';
import type { FilePreviewSource } from '@shared/lib/files/preview';
import { RequestEmailFilePill } from './RequestEmailFilePill';
import { createFilePreviewGallery } from '@shared/components/file-preview/gallery';
import { RequestEmailReviewSection } from './RequestEmailReviewSection';

export const RequestEmailMessagePanel = ({ message, edit, disabled, fontStyles, fileSource, onChange }: {
  message: RequestEmailPreview['messages'][number]; edit?: { subject: string; body_text: string };
  disabled: boolean; fontStyles: string; fileSource: (item: RequestEmailPreviewAttachment) => FilePreviewSource | null;
  onChange: (value: { subject?: string; body_text?: string }) => void;
}) => <Stack spacing={1.5}>
  <RequestEmailReviewSection title="Редактировать письмо" summary={edit ? 'Есть персональные правки' : 'Тема и текст только для этого адресата'}>
    <Stack spacing={1.5} sx={{ pt: 1 }}>
      <TextField fullWidth size="small" label="Тема письма" disabled={disabled} value={edit?.subject ?? message.subject}
        error={!(edit?.subject ?? message.subject).trim()} onChange={event => onChange({ subject: event.target.value })}
        slotProps={{
          htmlInput: { maxLength: 255 }
        }} />
      <TextField fullWidth size="small" multiline minRows={4} maxRows={10} label="Текст письма" disabled={disabled}
        value={edit?.body_text ?? message.body_text} error={!(edit?.body_text ?? message.body_text).trim()}
        onChange={event => onChange({ body_text: event.target.value })} helperText="Правки действуют только для этого адресата. После изменений обновите письма."
        slotProps={{
          htmlInput: { maxLength: 20000 }
        }} />
    </Stack>
  </RequestEmailReviewSection>
  <RequestEmailReviewSection title="Вид письма" summary={message.subject} defaultExpanded>
    {edit ? <Typography
      variant="caption"
      sx={{
        color: "text.secondary",
        display: 'block',
        mb: 1
      }}>После правок обновите письма, чтобы увидеть итоговый вид.</Typography> : null}
    <Box component="iframe" title={`Письмо для ${message.to_email}`} sandbox="" referrerPolicy="no-referrer"
      srcDoc={`<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; font-src data:; img-src data:">${message.html_content}<style>${fontStyles}body,table,td,a,p,span{font-family:'Alabuga Sans',sans-serif}</style>`}
      sx={{ display: 'block', width: '100%', minWidth: 0, height: { xs: 340, sm: 380 }, border: '1px solid', borderColor: 'divider', borderRadius: 1, bgcolor: 'white' }} />
  </RequestEmailReviewSection>
  <Stack spacing={0.75}>
    <Typography variant="caption" sx={{
      color: "text.secondary"
    }}>Вложения письма · {message.attachments.length}</Typography>
    <Stack
      direction="row"
      sx={{
        gap: 0.75,
        flexWrap: "wrap"
      }}>
      {message.attachments.length ? message.attachments.map((item, index) => {
        const source = fileSource(item);
        return source ? <RequestEmailFilePill key={index} source={source} disabled={disabled}
          gallery={createFilePreviewGallery(message.attachments.flatMap((attachment) => {
            const attachmentSource = fileSource(attachment);
            return attachmentSource ? [{ source: attachmentSource }] : [];
          }), source)} /> : <Typography variant="body2" key={index}>{item.name}</Typography>;
      }) : <Typography variant="body2" sx={{
        color: "text.secondary"
      }}>Без вложений</Typography>}
    </Stack>
  </Stack>
  <Typography variant="caption" sx={{
    color: "text.secondary"
  }}>Персональный код ответа активного контрагента добавится при отправке. Получатели и вложения повторно проверяются сервером.</Typography>
</Stack>;
