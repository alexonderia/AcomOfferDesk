import { zodResolver } from '@hookform/resolvers/zod';
import { useEffect, useMemo, useState } from 'react';
import { Controller } from 'react-hook-form';
import { z } from 'zod';
import {
  Alert,
  Box,
  Button,
  Stack,
} from '@mui/material';
import { createManualContractor } from '@shared/api/users/createManualContractor';
import { RequiredFieldLabel } from '@shared/components/forms/RequiredFieldLabel';
import { ValidatedTextField } from '@shared/components/forms/ValidatedTextField';
import { useLiveValidatedForm } from '@shared/lib/forms';
import { formatRuPhone, isValidRuPhone } from '@shared/lib/phone';
import { useSystemToasts } from '@shared/ui/toasts';
import { AppDialog } from '@shared/components/AppDialog';
import { DisclosureSection } from '@shared/components/DisclosureSection';
import { dialogFormFullWidthSx, dialogFormGridSx } from '@shared/ui/dialogSurface';
import { normalizeOptionalContractorValue } from '@shared/lib/manualContractorEditing';
import { ManualContractorDuplicatePanel } from './ManualContractorDuplicatePanel';

type ContractorCreateDialogProps = {
  open: boolean;
  onClose: () => void;
  onCreated: () => Promise<void>;
};

const emailRegex = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

const schema = z.object({
  companyName: z
    .string()
    .trim()
    .min(1, 'Укажите наименование компании')
    .max(256, 'Не более 256 символов'),
  inn: z
    .string()
    .trim()
    .regex(/^\d{10}$|^\d{12}$/, 'ИНН должен содержать 10 или 12 цифр'),
  companyPhone: z
    .string()
    .trim()
    .refine((value) => isValidRuPhone(value), 'Некорректный номер телефона'),
  companyMail: z
    .string()
    .trim()
    .optional()
    .refine((value) => !value || emailRegex.test(value), 'Некорректный e-mail'),
  address: z.string().trim().max(256, 'Не более 256 символов').optional(),
  note: z.string().trim().max(1024, 'Не более 1024 символов').optional(),
});

type FormValues = z.infer<typeof schema>;

export const ContractorCreateDialog = ({ open, onClose, onCreated }: ContractorCreateDialogProps) => {
  const [detailsExpanded, setDetailsExpanded] = useState(false);
  const [existingUserId, setExistingUserId] = useState<string | undefined>();
  const { showSuccessToast, showErrorToast } = useSystemToasts();
  const [submitError, setSubmitError] = useState<string | null>(null);
  const defaultValues = useMemo<FormValues>(
    () => ({
      companyName: '',
      inn: '',
      companyPhone: '',
      companyMail: '',
      address: '',
      note: '',
    }),
    []
  );

  const {
    register,
    control,
    handleSubmit,
    reset,
    watch,
    formState: { errors, isSubmitting, touchedFields, dirtyFields, submitCount },
  } = useLiveValidatedForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues,
  });

  const companyNameValue = watch('companyName');
  const innValue = watch('inn');
  const companyPhoneValue = watch('companyPhone');
  const companyMailValue = watch('companyMail');
  const addressValue = watch('address');
  const noteValue = watch('note');
  const touchedMap = touchedFields as Partial<Record<keyof FormValues, unknown>>;
  const dirtyMap = dirtyFields as Partial<Record<keyof FormValues, unknown>>;
  const getFieldError = (field: keyof FormValues) => {
    const shouldShow = submitCount > 0 || Boolean(touchedMap[field]) || Boolean(dirtyMap[field]);
    const message = errors[field]?.message;
    if (!shouldShow || typeof message !== 'string') {
      return undefined;
    }
    return message;
  };
  const hasValue = (value: string | undefined) => Boolean(value?.trim());
  const isCompanyNameValid = hasValue(companyNameValue) && !errors.companyName;
  const isInnValid = hasValue(innValue) && !errors.inn;
  const isCompanyPhoneValid = hasValue(companyPhoneValue) && !errors.companyPhone;

  useEffect(() => {
    if (!open) {
      setDetailsExpanded(false);
      reset(defaultValues);
      setExistingUserId(undefined);
      setSubmitError(null);
    }
  }, [defaultValues, open, reset]);

  const handleClose = () => {
    if (isSubmitting) {
      return;
    }
    reset(defaultValues);
    setSubmitError(null);
    onClose();
  };

  const handleCreate = async (values: FormValues) => {
    setSubmitError(null);
    try {
      const created = await createManualContractor({
        company_name: values.companyName.trim(),
        inn: values.inn.trim(),
        company_phone: values.companyPhone.trim(),
        company_mail: values.companyMail?.trim() || undefined,
        address: values.address?.trim() || undefined,
        note: values.note?.trim() || undefined,
        existing_user_id: existingUserId,
      });
      await onCreated();
      showSuccessToast(created.outcome === 'duplicate_found' ? `Использован существующий контрагент ${created.userId}` : `Контрагент ${created.userId} создан`);
      handleClose();
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Не удалось создать контрагента';
      setSubmitError(message);
      showErrorToast(message);
    }
  };

  return (
    <AppDialog open={open} onClose={handleClose} title="Добавить контрагента" maxWidth="md" isPending={isSubmitting} actions={<>
      <Button onClick={handleClose} disabled={isSubmitting}>Отмена</Button>
      <Button type="submit" form="contractor-create-form" variant="contained" disabled={isSubmitting}>
        {isSubmitting ? 'Сохранение...' : 'Добавить контрагента'}
      </Button>
    </>}>
      <Box sx={{ display: 'flex', gap: 2, alignItems: 'flex-start', flexWrap: { xs: 'wrap', md: 'nowrap' } }}>
        <Box sx={{ flex: 1, minWidth: 0 }}>
        <Stack
          component="form"
          id="contractor-create-form"
          onSubmit={(event) => {
            event.preventDefault();
            void handleSubmit(handleCreate)();
          }}
          sx={[{
            mt: 0.5
          }, ...(Array.isArray(dialogFormGridSx) ? dialogFormGridSx : [dialogFormGridSx])]}>
          <ValidatedTextField
            label={<RequiredFieldLabel label="Наименование компании" isValid={isCompanyNameValid} />}
            fieldName="companyName"
            sx={dialogFormFullWidthSx}
            registration={register('companyName')}
            value={companyNameValue ?? ''}
            error={Boolean(getFieldError('companyName'))}
            helperText={getFieldError('companyName')}
            fullWidth
          />
          <ValidatedTextField
            label={<RequiredFieldLabel label="ИНН" isValid={isInnValid} />}
            fieldName="inn"
            registration={register('inn')}
            value={innValue ?? ''}
            slotProps={{ htmlInput: { inputMode: 'numeric', maxLength: 12 } }}
            error={Boolean(getFieldError('inn'))}
            helperText={getFieldError('inn')}
            fullWidth
          />
          <Controller
            control={control}
            name="companyPhone"
            render={({ field }) => (
              <ValidatedTextField
                label={<RequiredFieldLabel label="Телефон компании" isValid={isCompanyPhoneValid} />}
                fieldName="companyPhone"
                name={field.name}
                inputRef={field.ref}
                value={field.value ?? ''}
                onChange={(event) => {
                  field.onChange(formatRuPhone(event.target.value));
                }}
                onBlur={field.onBlur}
                error={Boolean(getFieldError('companyPhone'))}
                helperText={getFieldError('companyPhone')}
                fullWidth
              />
            )}
          />
          <ValidatedTextField
            label="E-mail компании"
            fieldName="companyMail"
            sx={dialogFormFullWidthSx}
            registration={register('companyMail')}
            value={companyMailValue ?? ''}
            error={Boolean(getFieldError('companyMail'))}
            helperText={getFieldError('companyMail')}
            fullWidth
          />
          <DisclosureSection title="Дополнительные сведения" summary="Адрес и примечание"
            expanded={detailsExpanded || Boolean(errors.address || errors.note)}
            onExpandedChange={expanded => setDetailsExpanded(expanded || Boolean(errors.address || errors.note))}>
            <Stack spacing={1.5} sx={{ pt: 1 }}>
              <ValidatedTextField
                label="Адрес"
                fieldName="address"
                registration={register('address')}
                value={addressValue ?? ''}
                error={Boolean(getFieldError('address'))}
                helperText={getFieldError('address')}
                fullWidth
              />
              <ValidatedTextField
                label="Примечание"
                fieldName="note"
                registration={register('note')}
                value={noteValue ?? ''}
                error={Boolean(getFieldError('note'))}
                helperText={getFieldError('note')}
                multiline
                minRows={3}
                fullWidth
              />
            </Stack>
          </DisclosureSection>
          {submitError ? <Alert severity="error">{submitError}</Alert> : null}
        </Stack>
        </Box>
        <ManualContractorDuplicatePanel
          open={open} companyName={companyNameValue} inn={innValue} companyMail={companyMailValue}
          disabled={isSubmitting}
          onSelect={(item) => {
            setExistingUserId(item.userId);
            setDetailsExpanded(Boolean(item.address || item.note));
            reset({
              companyName: normalizeOptionalContractorValue(item.companyName),
              inn: normalizeOptionalContractorValue(item.inn),
              companyPhone: normalizeOptionalContractorValue(item.companyPhone),
              companyMail: normalizeOptionalContractorValue(item.companyMail),
              address: normalizeOptionalContractorValue(item.address),
              note: normalizeOptionalContractorValue(item.note),
            });
          }}
        />
      </Box>
    </AppDialog>
  );
};
