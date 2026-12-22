import { Alert, Avatar, Box, Button, CircularProgress, MenuItem, Paper, Stack, TablePagination, TextField, Typography } from '@mui/material';
import { AppDialog } from '@shared/components/AppDialog';
import { useFeedbackList } from '../model/useFeedbackList';
import { FeedbackReview } from './FeedbackReview';

export const FeedbackPageView = () => {
  const { items, isLoading, error, query, setQuery, total, reload, selectedId, details, detailsError,
    detailsLoading, openDetails, closeDetails, retryDetails } = useFeedbackList();

  return (
    <Stack spacing={2}>
      {error ? <Alert severity="error">{error}</Alert> : null}
      <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1}>
        <TextField size="small" label="Поиск по отзывам" placeholder="Текст или имя автора" value={query.search}
          onChange={(event) => setQuery({ ...query, search: event.target.value, page: 0 })} sx={{ flex: 1 }} />
        <TextField size="small" select label="Порядок" value={query.sortOrder}
          onChange={(event) => setQuery({ ...query, sortOrder: event.target.value, page: 0 })} sx={{ minWidth: 170 }}>
          <MenuItem value="desc">Сначала новые</MenuItem><MenuItem value="asc">Сначала старые</MenuItem>
        </TextField>
        <Button onClick={reload} disabled={isLoading}>Обновить</Button>
      </Stack>
      {isLoading ? <Stack direction="row" spacing={1} role="status" sx={{
        alignItems: "center"
      }}><CircularProgress size={20} /><Typography>Загружаем отзывы…</Typography></Stack>
        : items.length ? items.map((item) => {
          const author = item.author_name || item.author_user_id || 'Автор неизвестен';
          return (
            <Paper key={item.id} component="article" variant="outlined" sx={{ p: { xs: 2, sm: 2.5 }, borderRadius: 2 }}>
              <Stack spacing={1.5}>
                <Stack direction="row" spacing={1.5} sx={{
                  alignItems: "center"
                }}>
                  <Avatar sx={{ bgcolor: 'primary.light', color: 'primary.dark', width: 36, height: 36 }}>{author.slice(0, 1).toUpperCase()}</Avatar>
                  <Box sx={{ minWidth: 0, flex: 1 }}>
                    <Typography
                      sx={{
                        fontWeight: 600,
                        overflowWrap: 'anywhere'
                      }}>{author}</Typography>
                    <Typography variant="caption" sx={{
                      color: "text.secondary"
                    }}>{item.created_at ? new Date(item.created_at).toLocaleDateString('ru-RU', { day: 'numeric', month: 'long', year: 'numeric' }) : 'Время неизвестно'}</Typography>
                  </Box>
                  {item.can_view_details ? <Button onClick={() => openDetails(item)} aria-label={`Просмотреть обратную связь №${item.id}`}>Открыть</Button> : null}
                </Stack>
                <Typography sx={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', display: '-webkit-box', WebkitLineClamp: 3, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>{item.text}</Typography>
              </Stack>
            </Paper>
          );
        }) : !error ? <Typography sx={{
        color: "text.secondary"
      }}>Обратная связь пока не поступала</Typography> : null}
      <TablePagination component="div" count={total} page={query.page} rowsPerPage={query.pageSize} rowsPerPageOptions={[20, 50, 100]}
        onPageChange={(_, page) => setQuery({ ...query, page })}
        onRowsPerPageChange={(event) => setQuery({ ...query, pageSize: Number(event.target.value), page: 0 })}
        labelRowsPerPage="Отзывов на странице" labelDisplayedRows={({ from, to, count }) => `${from}–${to} из ${count}`}
        getItemAriaLabel={(type) => type === 'next' ? 'Следующая страница' : 'Предыдущая страница'}
        sx={{ '& .MuiTablePagination-toolbar': { flexWrap: 'wrap', px: 0 }, '& .MuiTablePagination-spacer': { flex: { xs: '0 0 0', sm: '1 1 100%' } } }} />
      <AppDialog open={selectedId !== null} onClose={closeDetails} title="Отзыв пользователя" maxWidth="sm"
        actions={<Button onClick={closeDetails}>Закрыть</Button>}>
        {detailsLoading ? <Typography role="status">Загружаем отзыв…</Typography> : null}
        {detailsError ? <Alert severity="error" action={<Button onClick={retryDetails}>Повторить</Button>}>{detailsError}</Alert> : null}
        {details ? <FeedbackReview key={details.id} details={details} /> : null}
      </AppDialog>
    </Stack>
  );
};
