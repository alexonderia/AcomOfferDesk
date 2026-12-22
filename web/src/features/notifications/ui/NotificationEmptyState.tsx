import NotificationsNoneRounded from '@mui/icons-material/NotificationsNoneRounded';
import { Stack, Typography } from '@mui/material';

export const NotificationEmptyState = () => (
  <Stack
    spacing={1.25}
    sx={{
      alignItems: "center",
      justifyContent: "center",
      minHeight: 180,
      px: 2,
      textAlign: 'center'
    }}>
    <NotificationsNoneRounded color="disabled" />
    <Typography variant="body2" sx={{
      color: "text.secondary"
    }}>
      Пока нет уведомлений
    </Typography>
  </Stack>
);

