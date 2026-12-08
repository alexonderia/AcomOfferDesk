import { Button, Tooltip, Typography } from '@mui/material';
import AttachFileRounded from '@mui/icons-material/AttachFileRounded';
import { FilePreviewTrigger } from '@shared/components/file-preview/FilePreviewTrigger';
import type { FilePreviewSource } from '@shared/lib/files/preview';
import type { FilePreviewGallery } from '@shared/components/file-preview/types';

export const RequestEmailFilePill = ({ source, gallery, disabled = false }: { source: FilePreviewSource; gallery?: FilePreviewGallery; disabled?: boolean }) => (
  <FilePreviewTrigger source={source} gallery={gallery}>
    {open => <Tooltip title={source.name}><Button variant="outlined" size="small" disabled={disabled} startIcon={<AttachFileRounded />} onClick={open} aria-label={`Предпросмотр файла: ${source.name}`}
      sx={{ maxWidth: '100%', minWidth: 0, minHeight: { xs: 44, sm: 32 }, px: 1.25, py: 0.5, borderRadius: '999px', bgcolor: 'background.paper', color: 'text.primary', borderColor: 'divider', gap: 0.5,
        '& .MuiButton-startIcon > *:first-of-type': { fontSize: 16 }, '&:focus-visible': { outline: '2px solid', outlineColor: 'primary.main', outlineOffset: 2 } }}>
      <Typography component="span" noWrap sx={{ maxWidth: { xs: 230, sm: 280 }, fontSize: 13 }}>{source.name}</Typography>
    </Button>
    </Tooltip>}
  </FilePreviewTrigger>
);
