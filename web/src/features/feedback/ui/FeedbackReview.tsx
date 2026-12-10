import { Avatar, Box, Button, ButtonBase, Skeleton, Stack, Typography } from '@mui/material';
import type { FeedbackDetails } from '@shared/api/feedback/getFeedbackList';
import { FilePreviewTrigger } from '@shared/components/file-preview/FilePreviewTrigger';
import { useFeedbackPhotos } from '../model/useFeedbackPhotos';

export const FeedbackReview = ({ details }: { details: FeedbackDetails }) => {
  const { photos, documents, states, expanded, setExpanded, retryPhotos, markPhotoError } = useFeedbackPhotos(details.files);
  const galleryItems = details.files.map((file) => ({
    source: { name: file.name, downloadUrl: file.download_url },
    thumbnailUrl: states[file.id]?.error ? undefined : states[file.id]?.url,
    previewBlob: states[file.id]?.error ? undefined : states[file.id]?.blob,
  }));
  const author = details.author_name || details.author_user_id || 'Автор неизвестен';
  const longText = details.text.length > 600 || details.text.split('\n').length > 8;

  return (
    <>
      <Stack spacing={2.5}>
        <Stack direction="row" spacing={1.5} sx={{
          alignItems: "center"
        }}>
          <Avatar sx={{ bgcolor: 'primary.light', color: 'primary.dark', width: 40, height: 40 }}>{author.slice(0, 1).toUpperCase()}</Avatar>
          <Box sx={{ minWidth: 0 }}>
            <Typography
              sx={{
                fontWeight: 600,
                overflowWrap: 'anywhere'
              }}>{author}</Typography>
            <Typography variant="body2" sx={{
              color: "text.secondary"
            }}>{details.created_at ? new Date(details.created_at).toLocaleString('ru-RU', { day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : 'Время неизвестно'}</Typography>
          </Box>
        </Stack>
        <Box>
          <Typography sx={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', lineHeight: 1.65,
            ...(!expanded && longText ? { display: '-webkit-box', WebkitLineClamp: 8, WebkitBoxOrient: 'vertical', overflow: 'hidden' } : {}) }}>{details.text}</Typography>
          {longText ? <Button size="small" onClick={() => setExpanded(!expanded)} aria-expanded={expanded} sx={{ mt: 0.5 }}>{expanded ? 'Свернуть' : 'Читать полностью'}</Button> : null}
        </Box>
        {photos.length ? <Box component="section" aria-label="Фотографии отзыва">
          <Typography variant="subtitle2" sx={{ mb: 1 }}>Фотографии · {photos.length}</Typography>
          <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(88px, 1fr))', gap: 1 }}>
            {photos.map((photo, index) => {
              const state = states[photo.id];
              return state?.error ? <Stack
                key={photo.id}
                sx={{
                  justifyContent: "center",
                  alignItems: "center",
                  aspectRatio: '1',
                  border: '1px solid',
                  borderColor: 'divider',
                  borderRadius: 1.5
                }}>
                <Typography variant="caption" role="alert" sx={{
                  textAlign: "center"
                }}>Фото недоступно</Typography>
                <Button size="small" onClick={retryPhotos} aria-label={`Повторить загрузку фото ${index + 1}`}>Повторить</Button>
              </Stack> : <FilePreviewTrigger key={photo.id} source={{ name: photo.name, downloadUrl: photo.download_url }}
                gallery={{ title: 'Вложения отзыва', items: galleryItems, initialIndex: details.files.findIndex((file) => file.id === photo.id) }}>
                {(open) => <ButtonBase onClick={open} disabled={!state?.url}
                aria-label={`Открыть фото ${index + 1}: ${photo.name}`} sx={{ aspectRatio: '1', borderRadius: 1.5, overflow: 'hidden', bgcolor: 'action.hover',
                  '&.Mui-focusVisible': { outline: '2px solid', outlineColor: 'primary.main', outlineOffset: 2 } }}>
                {state?.url ? <Box component="img" src={state.url} alt={photo.name} onError={() => markPhotoError(photo.id)} sx={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                  : <Skeleton variant="rectangular" width="100%" height="100%" aria-label={`Загружаем фото ${index + 1}`} />}
              </ButtonBase>}
              </FilePreviewTrigger>;
            })}
          </Box>
        </Box> : null}
        {documents.length ? <Stack spacing={1}>
          <Typography variant="subtitle2">Документы</Typography>
          {documents.map((file) => <FilePreviewTrigger key={file.id} source={{ name: file.name, downloadUrl: file.download_url }}
            gallery={{ title: 'Вложения отзыва', items: galleryItems, initialIndex: details.files.findIndex((attachment) => attachment.id === file.id) }}>
            {(open) => <Button variant="outlined" onClick={open} sx={{ justifyContent: 'flex-start', overflowWrap: 'anywhere' }}>{file.name}</Button>}
          </FilePreviewTrigger>)}
        </Stack> : null}
      </Stack>
    </>
  );
};
