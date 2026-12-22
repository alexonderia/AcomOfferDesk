import { useId, useMemo, type ReactNode } from 'react';
import { Dialog, DialogActions, DialogContent, DialogTitle, type DialogProps } from '@mui/material';
import { createTheme, ThemeProvider, useTheme } from '@mui/material/styles';
import {
  compactDialogActionsSx, compactDialogContentSx, compactDialogControlsSx, compactDialogPaperSx, compactDialogTitleSx,
} from '@shared/ui/dialogSurface';

/** Shared chrome: only the body scrolls; title and actions stay visible. */
export const AppDialog = ({ title, children, actions, isPending = false, onClose, ...props }: {
  title: string; children: ReactNode; actions: ReactNode; isPending?: boolean;
} & Pick<DialogProps, 'open' | 'onClose' | 'maxWidth' | 'onClick'>) => {
  const id = useId();
  const theme = useTheme();
  const dialogTheme = useMemo(() => createTheme(theme, {
    typography: {
      body1: { fontSize: 14, lineHeight: 1.5 }, body2: { fontSize: 14, lineHeight: 1.5 },
      caption: { fontSize: 12, lineHeight: 1.5 },
      subtitle1: { fontSize: 14, lineHeight: 1.5 }, subtitle2: { fontSize: 14, lineHeight: 1.5 },
      h5: { fontSize: 16, lineHeight: 1.4 }, h6: { fontSize: 14, lineHeight: 1.5 },
    },
    components: {
      MuiTextField: { defaultProps: { size: 'small' } },
      MuiFormControl: { defaultProps: { size: 'small' } },
      MuiInputBase: { styleOverrides: { root: { fontSize: 14 } } },
      MuiInputLabel: { styleOverrides: { root: { fontSize: 14 } } },
      MuiFormLabel: { styleOverrides: { root: { fontSize: 14 } } },
      MuiOutlinedInput: { styleOverrides: { root: {
        minHeight: 40, [theme.breakpoints.down('sm')]: { minHeight: 44 },
        '&.MuiInputBase-multiline': { minHeight: 'unset' },
      } } },
    },
  }), [theme]);
  return (
    <ThemeProvider theme={dialogTheme}><Dialog {...props} fullWidth maxWidth={props.maxWidth ?? 'sm'} onClose={isPending ? undefined : onClose}
      aria-labelledby={`${id}-title`} aria-describedby={`${id}-body`} sx={compactDialogControlsSx} slotProps={{
      paper: { sx: compactDialogPaperSx }
    }}>
      <DialogTitle id={`${id}-title`} sx={compactDialogTitleSx}>{title}</DialogTitle>
      <DialogContent id={`${id}-body`} dividers aria-busy={isPending} sx={compactDialogContentSx}>{children}</DialogContent>
      <DialogActions sx={compactDialogActionsSx}>{actions}</DialogActions>
    </Dialog></ThemeProvider>
  );
};
