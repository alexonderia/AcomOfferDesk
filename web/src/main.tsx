import React from 'react';
import ReactDOM from 'react-dom/client';
import { CssBaseline, ThemeProvider } from '@mui/material';
import '@shared/theme/typography.css';
import { App } from '@app/App';
import { appTheme } from '@shared/theme/appTheme';
import { BrowserRouter } from 'react-router-dom';
import { AuthProvider } from '@app/providers/AuthProvider';
import { SnackbarProvider } from 'notistack';

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <ThemeProvider theme={appTheme}>
      <CssBaseline />
      <BrowserRouter>
        <AuthProvider>
            <SnackbarProvider
              maxSnack={2}
              autoHideDuration={5000}
              preventDuplicate
              dense
              anchorOrigin={{ vertical: 'top', horizontal: 'center' }}
            >
              <App />
            </SnackbarProvider>
        </AuthProvider>
      </BrowserRouter>
    </ThemeProvider>
  </React.StrictMode>
);
