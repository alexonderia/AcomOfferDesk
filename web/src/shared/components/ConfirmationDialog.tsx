import { useId, useRef, type ReactNode } from 'react';
import { Box, Button, Dialog, DialogActions, DialogContent, DialogContentText, DialogTitle, type DialogProps } from '@mui/material';

export type ConfirmationDialogProps = {
  open: boolean;
  title: string;
  description?: ReactNode;
  children?: ReactNode;
  confirmLabel: string;
  pendingLabel?: string;
  color?: 'primary' | 'error' | 'warning';
  maxWidth?: DialogProps['maxWidth'];
  isPending?: boolean;
  confirmDisabled?: boolean;
  compact?: boolean;
  footerContent?: ReactNode;
  onCancel: () => void;
  onConfirm: () => void | Promise<void>;
};

export const ConfirmationDialog = ({
  open, title, description, children, confirmLabel, pendingLabel = 'Выполняем...',
  color = 'primary', maxWidth = 'sm', isPending = false, confirmDisabled = false, onCancel, onConfirm,
  compact = false, footerContent,
}: ConfirmationDialogProps) => {
  const id = useId();
  const isConfirmingRef = useRef(false);
  const handleCancel = () => {
    if (!isPending && !isConfirmingRef.current) onCancel();
  };
  const handleConfirm = async () => {
    if (isPending || confirmDisabled || isConfirmingRef.current) return;
    isConfirmingRef.current = true;
    try {
      await onConfirm();
    } finally {
      isConfirmingRef.current = false;
    }
  };

  return (
    <Dialog open={open} onClose={handleCancel} fullWidth maxWidth={maxWidth}
      PaperProps={compact ? { sx: { m: { xs: 1.5, sm: 3 }, width: { xs: 'calc(100% - 24px)', sm: 'calc(100% - 48px)' }, maxHeight: 'calc(100dvh - 32px)' } } : undefined}
      aria-labelledby={`${id}-title`} aria-describedby={`${id}-content`}>
      <DialogTitle id={`${id}-title`} sx={compact ? { px: { xs: 2, sm: 3 }, py: 2, fontSize: 20 } : undefined}>{title}</DialogTitle>
      <DialogContent id={`${id}-content`} dividers aria-busy={isPending} sx={{ overflowWrap: 'anywhere', ...(compact ? { px: { xs: 2, sm: 3 }, py: 2 } : {}) }}>
        {description ? <DialogContentText>{description}</DialogContentText> : null}
        {children}
      </DialogContent>
      <DialogActions sx={{ flexWrap: 'wrap', gap: 1, ...(compact ? {
        px: { xs: 2, sm: 3 }, py: 1.5,
        '& > .MuiButton-root': { minHeight: { xs: 44, sm: 36 }, px: 2, fontSize: 14, borderRadius: 1, ml: '0 !important' },
        '& > .MuiButton-textPrimary': { color: 'primary.dark' },
        '& > .MuiButton-containedPrimary:not(.Mui-disabled)': { bgcolor: 'primary.dark' },
      } : {}) }}>
        {footerContent ? <Box sx={{ flex: { xs: '1 1 100%', sm: 1 }, mr: 'auto', minWidth: 0 }}>{footerContent}</Box> : null}
        <Button autoFocus disabled={isPending} onClick={handleCancel}>Отмена</Button>
        <Button variant="contained" color={color} disabled={isPending || confirmDisabled} onClick={() => void handleConfirm()}>
          {isPending ? pendingLabel : confirmLabel}
        </Button>
      </DialogActions>
    </Dialog>
  );
};
