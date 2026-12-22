import { useId, type ReactNode } from 'react';
import { Box, Button, Checkbox, Chip, Collapse, Stack, Typography } from '@mui/material';
import PersonOutlineRounded from '@mui/icons-material/PersonOutlineRounded';
import MailOutlineRounded from '@mui/icons-material/MailOutlineRounded';
import ExpandMoreRounded from '@mui/icons-material/ExpandMoreRounded';

export const RequestEmailRecipientRow = ({ email, subject, excluded, modified, disabled, hasMessage, panel, onToggleEmail, onTogglePanel, children }: {
  email: string; subject?: string; excluded: boolean; modified: boolean; disabled: boolean; hasMessage: boolean;
  panel: 'recipient' | 'message' | null; onToggleEmail: () => void; onTogglePanel: (kind: 'recipient' | 'message') => void; children: ReactNode;
}) => {
  const id = useId();
  const actionSx = { minHeight: { xs: 44, sm: 32 }, px: 1.25, fontSize: 13, borderRadius: 1, gap: 0.5, color: 'primary.dark' };
  return (
    <Box component="article" aria-label={`Получатель ${email}`} sx={{ border: '1px solid', borderColor: panel ? 'primary.main' : 'divider', borderRadius: 1, overflow: 'hidden' }}>
      <Stack
        direction={{ xs: 'column', sm: 'row' }}
        sx={{
          gap: { xs: 0.25, sm: 1 },
          alignItems: { sm: 'center' },
          p: 1
        }}>
        <Stack
          direction="row"
          sx={{
            alignItems: "center",
            minWidth: 0,
            flex: 1
          }}>
          <Checkbox size="small" disabled={disabled} checked={!excluded} onChange={onToggleEmail} sx={{ p: 1, minWidth: { xs: 44, sm: 36 }, minHeight: { xs: 44, sm: 36 } }} slotProps={{
            input: { 'aria-label': `Включить ${email} в рассылку` }
          }} />
          <Stack spacing={0.25} sx={{ minWidth: 0 }}>
            <Typography
              variant="body2"
              sx={{
                fontWeight: 600,
                overflowWrap: 'anywhere',
                textDecoration: excluded ? 'line-through' : undefined,
                color: excluded ? 'text.secondary' : 'text.primary'
              }}>{email}</Typography>
            <Typography variant="caption" noWrap sx={{
              color: "text.secondary"
            }}>{excluded ? 'Исключён из рассылки' : subject || 'Письмо появится после обновления'}</Typography>
          </Stack>
        </Stack>
        <Stack
          direction="row"
          spacing={0.5}
          useFlexGap
          sx={{
            alignItems: "center",
            flexWrap: "wrap",
            pl: { xs: 4.5, sm: 0 },
            flexShrink: 0
          }}>
          {modified ? <Chip size="small" label="Изменено" color="warning" variant="outlined" sx={{ height: 24 }} /> : null}
          <Button size="small" startIcon={<PersonOutlineRounded />} disabled={disabled || !hasMessage}
            aria-label={`Информация о получателе ${email}`} aria-expanded={panel === 'recipient'} aria-controls={id}
            onClick={() => onTogglePanel('recipient')} sx={actionSx}>Карточка</Button>
          <Button size="small" startIcon={<MailOutlineRounded />} endIcon={<ExpandMoreRounded sx={{ transform: panel === 'message' ? 'rotate(180deg)' : 'none' }} />}
            disabled={disabled || !hasMessage || excluded} aria-label={`Предпросмотр письма для ${email}`} aria-expanded={panel === 'message'} aria-controls={id}
            onClick={() => onTogglePanel('message')} sx={{ ...actionSx, bgcolor: panel === 'message' ? 'action.selected' : undefined }}>Письмо</Button>
        </Stack>
      </Stack>
      <Box id={id}>
        <Collapse in={panel !== null} unmountOnExit>
          <Box sx={{ p: { xs: 1, sm: 1.5 }, pt: 0.5 }}>{children}</Box>
        </Collapse>
      </Box>
    </Box>
  );
};
