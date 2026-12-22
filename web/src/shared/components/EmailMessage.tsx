import { Box, Divider, Stack, Typography } from '@mui/material';
import MailOutlineRounded from '@mui/icons-material/MailOutlineRounded';
import { formatDate } from '@shared/lib/formatters';
import type { RequestDetailsFile } from '@shared/api/requests/getRequestDetails';
import { FilePill } from './FilePill';
import { createFilePreviewGallery } from './file-preview/gallery';

type EmailHeader = { subject: string; sender_email: string; received_at: string };

export const EmailMessageHeader = ({ subject, sender_email, received_at }: EmailHeader) => (
  <Stack direction="row" spacing={1.5} sx={{ minWidth: 0, width: '100%', alignItems: 'flex-start' }}>
    <Box sx={{ display: 'flex', p: 1, borderRadius: '50%', bgcolor: 'action.hover', color: 'primary.main', flexShrink: 0 }}>
      <MailOutlineRounded fontSize="small" />
    </Box>
    <Stack spacing={0.5} sx={{ minWidth: 0, flex: 1, overflowWrap: 'anywhere' }}>
      <Typography component="h3" variant="subtitle1" sx={{ fontWeight: 600, lineHeight: 1.4 }}>{subject || 'Без темы'}</Typography>
      <Typography variant="body2"><Box component="span" sx={{ color: 'text.secondary' }}>От: </Box>{sender_email || 'Отправитель не определён'}</Typography>
      <Typography variant="caption" color="text.secondary">Получено: {formatDate(received_at, true)}</Typography>
    </Stack>
  </Stack>
);

export const EmailMessageContent = ({ body, files }: { body: string; files: RequestDetailsFile[] }) => (
  <Stack spacing={2}>
    <Typography variant="body2" sx={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', lineHeight: 1.7 }}>{body || 'Текст письма отсутствует.'}</Typography>
    {files.length > 0 ? <>
      <Divider />
      <Stack spacing={1}>
        <Typography variant="caption" color="text.secondary">Вложения · {files.length}</Typography>
        <Stack direction="row" useFlexGap sx={{ flexWrap: 'wrap', gap: 1 }}>
          {files.map(file => {
            const source = { name: file.name, downloadUrl: file.download_url };
            return <FilePill key={file.id} source={source} gallery={createFilePreviewGallery(
              files.map(item => ({ source: { name: item.name, downloadUrl: item.download_url } })), source)} />;
          })}
        </Stack>
      </Stack>
    </> : null}
  </Stack>
);
