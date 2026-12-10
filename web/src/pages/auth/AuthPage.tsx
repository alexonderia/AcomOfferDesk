import { useEffect, useState } from 'react';
import { Box, Button, Link, Stack, TextField, Typography } from '@mui/material';
import { useLocation } from 'react-router-dom';
import { useAuth } from '@app/providers/AuthProvider';
import { requestPasswordReset } from '@shared/api/auth';
import { getAppCapabilities } from '@shared/api/auth/changePassword';
import { AuthPageShell } from '@shared/components/AuthPageShell';
import { MAX_CONTACT_LINK } from '@shared/constants/supportContacts';
import { useSystemToasts } from '@shared/ui/toasts';
import { TechnicalUnavailablePage } from '@pages/technical';

export const AuthPage = () => {
  const { beginLogin, status } = useAuth();
  const { showErrorToast, showSuccessToast } = useSystemToasts();
  const location = useLocation();
  const searchParams = new URLSearchParams(location.search);
  const nextPath = searchParams.get('next') ?? '/';
  const isResetFlow = searchParams.get('reset') === '1';
  const [resetLogin, setResetLogin] = useState('');
  const [isResetting, setIsResetting] = useState(false);
  const [isResetUnavailable, setIsResetUnavailable] = useState(false);
  const [emailEnabled, setEmailEnabled] = useState(true);

  useEffect(() => {
    if (!isResetFlow) return;
    let active = true;
    void getAppCapabilities().then((r) => { if (active) setEmailEnabled(r.data.email_enabled); }).catch(() => undefined);
    return () => { active = false; };
  }, [isResetFlow]);

  useEffect(() => {
    if (!isResetFlow && status !== 'signing_out' && status !== 'unavailable') {
      beginLogin(nextPath);
    }
  }, [beginLogin, isResetFlow, nextPath, status]);

  const submitReset = async () => {
    if (!emailEnabled) return;
    if (resetLogin.trim().length < 3) {
      showErrorToast('Укажите логин или email');
      return;
    }
    setIsResetting(true);
    try {
      showSuccessToast(await requestPasswordReset(resetLogin));
      setResetLogin('');
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Не удалось запросить сброс пароля';
      if (message.toLowerCase().includes('недоступ')) {
        setIsResetUnavailable(true);
      } else {
        showErrorToast(message);
      }
    } finally {
      setIsResetting(false);
    }
  };

  if (status === 'unavailable' || isResetUnavailable) {
    return <TechnicalUnavailablePage />;
  }

  if (!isResetFlow) {
    return (
      <AuthPageShell>
        <Box role="status" sx={{ display: 'grid', placeItems: 'center', py: 2 }}>
          <Typography sx={{
            color: "text.secondary"
          }}>Перенаправляем на страницу входа...</Typography>
        </Box>
      </AuthPageShell>
    );
  }

  return (
    <AuthPageShell
      title="Восстановление доступа"
      subtitle={emailEnabled
        ? 'Введите логин или email. Мы отправим письмо для восстановления, если аккаунт найден.'
        : (
          <>
            Почтовый сервис отключён. Для восстановления доступа обратитесь к администратору вашей организации или к{' '}
            <Link href={MAX_CONTACT_LINK} target="_blank" rel="noopener noreferrer">контактному лицу системы в MAX</Link>.
          </>
        )}
    >
      <Stack spacing={2.25} sx={{ width: '100%' }}>
        {emailEnabled ? (
          <>
            <Stack spacing={1}>
              <Typography
                component="label"
                htmlFor="reset-login"
                variant="inherit"
                sx={{ fontSize: '14px', fontWeight: 600, lineHeight: 1.25, color: '#1f2a44' }}
              >
                Логин или email
              </Typography>
              <TextField
                id="reset-login"
                hiddenLabel
                value={resetLogin}
                onChange={(event) => setResetLogin(event.target.value)}
                autoComplete="username"
                fullWidth
              />
            </Stack>
            <Button variant="contained" fullWidth disabled={isResetting} onClick={() => void submitReset()}>
              Отправить инструкцию
            </Button>
          </>
        ) : (
          <Typography
            variant="body2"
            sx={{
              textAlign: "center",
              color: "text.secondary"
            }}>
            Сменить известный пароль можно в профиле после входа.
          </Typography>
        )}
        <Button variant="text" onClick={() => beginLogin(nextPath)}>
          Вернуться ко входу
        </Button>
      </Stack>
    </AuthPageShell>
  );
};
