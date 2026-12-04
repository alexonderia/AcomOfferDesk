import { Button, Stack } from '@mui/material';
import { useId, type FormEventHandler, type ReactNode } from 'react';
import { AppDialog } from './AppDialog';
import { blurActiveElement } from '@shared/lib/dom/blurActiveElement';
import {
  UnavailabilityStatusSection,
  type UnavailabilityPeriodView
} from './UnavailabilityStatusSection';

type UnavailabilityManagementSectionProps = {
  currentPeriod: UnavailabilityPeriodView | null;
  periods: UnavailabilityPeriodView[];
  canEdit?: boolean;
  isDialogOpen?: boolean;
  onOpenDialog?: () => void;
  onCloseDialog?: () => void;
  onSubmit?: FormEventHandler<HTMLFormElement>;
  isSubmitting?: boolean;
  editor?: ReactNode;
  dialogNotice?: ReactNode;
  triggerLabel?: string;
  dialogTitle?: string;
  submitLabel?: string;
};

export const UnavailabilityManagementSection = ({
  currentPeriod,
  periods,
  canEdit = false,
  isDialogOpen = false,
  onOpenDialog,
  onCloseDialog,
  onSubmit,
  isSubmitting = false,
  editor,
  dialogNotice,
  triggerLabel = 'Установить нерабочий период',
  dialogTitle = 'Установить нерабочий период',
  submitLabel = 'Сохранить'
}: UnavailabilityManagementSectionProps) => {
  const formId = useId();
  const handleOpenDialog = () => {
    blurActiveElement();
    onOpenDialog?.();
  };

  return (
    <Stack spacing={1.5}>
      <UnavailabilityStatusSection currentPeriod={currentPeriod} periods={periods} />

      {canEdit ? (
        <>
          <Button variant="outlined" sx={{ borderRadius: 1, textTransform: 'none' }} onClick={handleOpenDialog}>
            {triggerLabel}
          </Button>

          <AppDialog
            open={isDialogOpen}
            title={dialogTitle}
            onClose={onCloseDialog}
            isPending={isSubmitting}
            actions={<>
              <Button onClick={onCloseDialog} disabled={isSubmitting}>Отмена</Button>
              <Button type="submit" form={formId} variant="contained" disabled={isSubmitting}>{submitLabel}</Button>
            </>}
          >
              <Stack spacing={1.5} component="form" id={formId} onSubmit={onSubmit}>
                {dialogNotice}
                {editor}
              </Stack>
          </AppDialog>
        </>
      ) : null}
    </Stack>
  );
};
