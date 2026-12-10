import {
  Alert,
  Autocomplete,
  Box,
  Button,
  CircularProgress,
  IconButton,
  InputAdornment,
  MenuItem,
  Select,
  Stack,
  TextField,
  Typography
} from '@mui/material';
import CloseRounded from '@mui/icons-material/CloseRounded';
import SearchRounded from '@mui/icons-material/SearchRounded';
import { useEffect, useMemo, useState } from 'react';
import { useSetPageBreadcrumbActions } from '@app/layouts/PageBreadcrumbActions';
import { useAuth } from '@app/providers/AuthProvider';
import { UsersTable } from '@features/admin/components/UsersTable';
import { ContractorsListView } from '@features/contractors/components/ContractorsListView';
import { ContractorCreateDialog } from '@features/contractors/components/ContractorCreateDialog';
import { ContractorBindingsDialog } from '@features/unit-hierarchy/ui/ContractorBindingsDialog';
import { ROLE } from '@shared/constants/roles';
import { RequiredFieldLabel } from '@shared/components/forms/RequiredFieldLabel';
import { ValidatedTextField } from '@shared/components/forms/ValidatedTextField';
import { formatRuPhone } from '@shared/lib/phone';
import { dialogFormFullWidthSx, dialogFormGridSx } from '@shared/ui/dialogSurface';
import { AppDialog } from '@shared/components/AppDialog';
import { DisclosureSection } from '@shared/components/DisclosureSection';
import { useToastMessageEffect } from '@shared/ui/toasts';
import { employeePersonLabels, type UserTab } from '../model/constants';
import { useAdminPage, type AdminUserFormValues } from '../model/useAdminPage';
import { AccountAccessSection } from '@shared/components/AccountAccessSection';

const inputFieldSx = {
  '& .MuiOutlinedInput-root': {
    borderRadius: 1,
    backgroundColor: 'background.paper'
  }
};

export const AdminPageView = () => {
  const [detailsExpanded, setDetailsExpanded] = useState(false);
  const { session } = useAuth();
  const {
    isLeadLike,
    emailEnabled,
    canViewRoleIds,
    isDialogOpen,
    openCreateDialog,
    activeTab,
    handleTabChange,
    users,
    contractors,
    searchQuery,
    setSearchQuery,
    isGlobalSearch,
    isLoadingUsers,
    usersError,
    canUpdateStatus,
    canUpdateRole,
    roleUpdateOptions,
    roleOptions,
    userTabs,
    getRoleLabel,
    canOpenCreateDialog,
    canAssignUnitOnCreate,
    canShowUnitOnCreate,
    isContractorRole,
    isLoadingUnitOptions,
    loadUsers,
    handleClose,
    onSubmit,
    form,
    unitOptions,
    canManageContractorBindings,
    isBindingsDialogOpen,
    openBindingsDialog,
    closeBindingsDialog,
  } = useAdminPage();

  useEffect(() => { if (!isDialogOpen) setDetailsExpanded(false); }, [isDialogOpen]);

  const {
    register,
    handleSubmit,
    watch,
    setValue,
    formState: { errors, isSubmitting, touchedFields, dirtyFields, submitCount }
  } = form;

  const selectedRoleId = watch('role_id');
  const selectedUnitId = watch('unit_id');
  const loginValue = watch('login');
  const mailValue = watch('mail');
  const isEmployeesTab = activeTab !== 'contractors';

  const phoneRegistration = register('phone');
  const touchedMap = touchedFields as Partial<Record<keyof AdminUserFormValues, unknown>>;
  const dirtyMap = dirtyFields as Partial<Record<keyof AdminUserFormValues, unknown>>;
  const getFieldError = (field: keyof AdminUserFormValues) => {
    const shouldShow = submitCount > 0 || Boolean(touchedMap[field]) || Boolean(dirtyMap[field]);
    const message = errors[field]?.message;
    if (!shouldShow || typeof message !== 'string') {
      return undefined;
    }
    return message;
  };
  const hasValue = (value: string | undefined) => Boolean(value?.trim());
  const isRoleFieldValid = selectedRoleId > 0 && !errors.role_id;
  const isLoginFieldValid = hasValue(loginValue) && !errors.login;
  const isMailFieldValid = hasValue(mailValue) && !errors.mail;
  const passwordValue = watch('password') ?? '';
  const isPasswordFieldValid = passwordValue.length >= 12 && passwordValue.length <= 128;
  const isPasswordConfirmationFieldValid = isPasswordFieldValid && watch('password_confirmation') === passwordValue;
  const selectedUnitOption = unitOptions.find((option) => option.unitId === selectedUnitId) ?? null;

  const categorySelect = useMemo(() => !isLeadLike ? (
    <Select
      size="small"
      value={activeTab}
      onChange={(event) => handleTabChange(event.target.value as UserTab)}
      disabled={isGlobalSearch}
      inputProps={{ 'aria-label': 'Категория пользователей' }}
      sx={{ width: { xs: '100%', sm: 240 }, flexShrink: 0 }}
    >
      {userTabs.map((tab) => (
        <MenuItem key={tab.value} value={tab.value}>{tab.label}</MenuItem>
      ))}
    </Select>
  ) : null, [activeTab, handleTabChange, isGlobalSearch, isLeadLike, userTabs]);


  const breadcrumbActions = useMemo(() => (
    <Stack
      direction={{ xs: 'column', sm: 'row' }}
      sx={{
        gap: 1.5,
        alignItems: { sm: 'center' },
        width: { xs: '100%', sm: 'auto' },
        maxWidth: '100%'
      }}>
      <TextField
        size="small"
        placeholder="Логин, ФИО, контакты, компания или ИНН"
        value={searchQuery}
        onChange={(event) => setSearchQuery(event.target.value)}
        sx={{ width: { xs: '100%', sm: 320 }, maxWidth: '100%' }}
        slotProps={{
          input: {
            startAdornment: <InputAdornment position="start"><SearchRounded /></InputAdornment>,
            endAdornment: searchQuery ? (
              <InputAdornment position="end">
                <IconButton size="small" aria-label="Очистить поиск" onClick={() => setSearchQuery('')}>
                  <CloseRounded fontSize="small" />
                </IconButton>
              </InputAdornment>
            ) : undefined,
          },

          htmlInput: { 'aria-label': 'Поиск пользователей' }
        }} />
      {categorySelect}
    </Stack>
  ), [categorySelect, searchQuery, setSearchQuery]);

  useSetPageBreadcrumbActions(breadcrumbActions);

  useToastMessageEffect({ message: usersError });

  const contractorList = (
    <ContractorsListView
      contractors={contractors}
      showSearch={false}
      toolbarBetweenSearchAndActions={!isGlobalSearch ? categorySelect : undefined}
      isLoading={isLoadingUsers}
      emptyMessage="Список пользователей пока пуст."
      onStatusUpdated={loadUsers}
      onAddClick={!isGlobalSearch && canOpenCreateDialog ? openCreateDialog : undefined}
      onManageBindingsClick={canManageContractorBindings ? openBindingsDialog : undefined}
    />
  );
  const employeeList = (
    <UsersTable
      users={users}
      showSearch={false}
      toolbarBetweenSearchAndActions={!isGlobalSearch ? categorySelect : undefined}
      isLoading={isLoadingUsers}
      emptyMessage={employeePersonLabels.emptyList}
      getRoleLabel={getRoleLabel}
      isContractorsTab={false}
      canViewRoleIds={canViewRoleIds}
      canUpdateStatus={canUpdateStatus}
      canUpdateRole={canUpdateRole}
      allowedRoleOptions={roleUpdateOptions}
      onStatusUpdated={loadUsers}
      onAddClick={!isGlobalSearch && canOpenCreateDialog ? openCreateDialog : undefined}
    />
  );

  return (
    <Stack spacing={2}>
      {isGlobalSearch ? (
        isLoadingUsers ? (
          <Stack direction="row" spacing={1} role="status" sx={{
            alignItems: "center"
          }}>
            <CircularProgress size={20} />
            <Typography>Поиск пользователей…</Typography>
          </Stack>
        ) : usersError ? <Alert severity="error">Не удалось выполнить поиск пользователей.</Alert> : (
          <Stack spacing={2}>
            {users.length > 0 ? <Stack spacing={1}><Typography variant="h6">Сотрудники</Typography>{employeeList}</Stack> : null}
            {contractors.length > 0 ? <Stack spacing={1}><Typography variant="h6">Контрагенты</Typography>{contractorList}</Stack> : null}
            {users.length === 0 && contractors.length === 0 ? <Typography role="status" sx={{
              color: "text.secondary"
            }}>Пользователи не найдены.</Typography> : null}
          </Stack>
        )
      ) : activeTab === 'contractors' ? contractorList : employeeList}

      {canManageContractorBindings && isBindingsDialogOpen ? (
        <ContractorBindingsDialog open onClose={closeBindingsDialog} onSaved={loadUsers} />
      ) : null}

      {isContractorRole ? (
        <ContractorCreateDialog open={isDialogOpen} onClose={handleClose} onCreated={loadUsers} />
      ) : (
        <AppDialog
          open={isDialogOpen}
          onClose={handleClose}
          maxWidth="md"
          title={employeePersonLabels.createDialogTitle}
          isPending={isSubmitting}
          actions={<>
            <Button onClick={handleClose} disabled={isSubmitting}>Отмена</Button>
            <Button type="submit" form="employee-create-form" variant="contained" disabled={isSubmitting}>
              {isSubmitting ? 'Сохранение...' : employeePersonLabels.createSubmitLabel}
            </Button>
          </>}
        >
          <Box component="form" id="employee-create-form" onSubmit={handleSubmit(onSubmit)} sx={dialogFormGridSx}>
            {session?.roleId === ROLE.ADMIN ? <Alert severity="info">
              Администратор может создавать экономистов. Роль «Оператор» назначает только суперадминистратор. Чтобы видеть нового сотрудника, назначьте его в доступное вам подразделение. Если назначения нет, распределить сотрудника сможет суперадминистратор.
            </Alert> : null}
            <TextField
              label={
                <RequiredFieldLabel
                  label={isEmployeesTab ? employeePersonLabels.roleFieldLabel : 'Роль пользователя'}
                  isValid={isRoleFieldValid}
                />
              }
              select
              error={Boolean(getFieldError('role_id'))}
              helperText={getFieldError('role_id')}
              value={selectedRoleId}
              {...register('role_id', { valueAsNumber: true })}
              sx={{ ...inputFieldSx, ...dialogFormFullWidthSx }}
              slotProps={{
                htmlInput: { 'aria-required': true }
              }}>
              {roleOptions.map((option) => (
                <MenuItem key={option.id} value={option.id}>
                  {option.label}
                </MenuItem>
              ))}
            </TextField>

            <AccountAccessSection emailEnabled={emailEnabled}>
              <Box sx={dialogFormGridSx}>
                <ValidatedTextField
                  label={<RequiredFieldLabel label="Логин" isValid={isLoginFieldValid} />}
                  fieldName="login"
                  error={Boolean(getFieldError('login'))}
                  helperText={getFieldError('login')}
                  registration={register('login')}
                  sx={{ ...inputFieldSx, ...dialogFormFullWidthSx }}
                />
                {!emailEnabled ? <>
                  <ValidatedTextField label={<RequiredFieldLabel label="Пароль" isValid={isPasswordFieldValid} />} fieldName="password" type="password" autoComplete="new-password" registration={register('password')} error={Boolean(getFieldError('password'))} helperText={getFieldError('password') ?? 'От 12 до 128 символов'} slotProps={{ htmlInput: { maxLength: 128 } }} />
                  <ValidatedTextField label={<RequiredFieldLabel label="Повтор пароля" isValid={isPasswordConfirmationFieldValid} />} fieldName="password_confirmation" type="password" autoComplete="new-password" registration={register('password_confirmation')} error={Boolean(getFieldError('password_confirmation'))} helperText={getFieldError('password_confirmation')} slotProps={{ htmlInput: { maxLength: 128 } }} />
                </> : null}
              </Box>
            </AccountAccessSection>

            <ValidatedTextField
              label={emailEnabled ? <RequiredFieldLabel label="E-mail" isValid={isMailFieldValid} /> : 'E-mail'}
              fieldName="mail"
              error={Boolean(getFieldError('mail'))}
              helperText={getFieldError('mail')}
              registration={register('mail')}
              sx={{ ...inputFieldSx, ...dialogFormFullWidthSx }}
            />
            <DisclosureSection title="Дополнительные сведения" summary="ФИО и телефон"
              expanded={detailsExpanded || Boolean(errors.full_name || errors.phone)}
              onExpandedChange={expanded => setDetailsExpanded(expanded || Boolean(errors.full_name || errors.phone))}>
              <Box sx={{ ...dialogFormGridSx, pt: 1 }}>
                <ValidatedTextField
                  label="ФИО"
                  fieldName="full_name"
                  error={Boolean(getFieldError('full_name'))}
                  helperText={getFieldError('full_name')}
                  registration={register('full_name')}
                  sx={inputFieldSx}
                />
                <ValidatedTextField
                  label="Телефон"
                  fieldName="phone"
                  placeholder="+7 (900) 999-88-77"
                  error={Boolean(getFieldError('phone'))}
                  helperText={getFieldError('phone')}
                  name={phoneRegistration.name}
                  inputRef={phoneRegistration.ref}
                  onBlur={phoneRegistration.onBlur}
                  onChange={(event) => {
                    const formatted = formatRuPhone(event.target.value);
                    setValue('phone', formatted, {
                      shouldDirty: true,
                      shouldTouch: true,
                      shouldValidate: true
                    });
                  }}
                  sx={inputFieldSx}
                />
              </Box>
            </DisclosureSection>

            {canShowUnitOnCreate && unitOptions.length > 0 ? (
              <Box sx={dialogFormFullWidthSx}>
                <Autocomplete
                  loading={isLoadingUnitOptions}
                  options={unitOptions}
                  value={selectedUnitOption}
                  onChange={(_event, value) => {
                    setValue('unit_id', value?.unitId ?? null, {
                      shouldDirty: true,
                      shouldTouch: true,
                      shouldValidate: true,
                    });
                  }}
                  getOptionLabel={(option) => option.label}
                  isOptionEqualToValue={(option, value) => option.unitId === value.unitId}
                  renderInput={(params) => (
                    <TextField
                      {...params}
                      label="Объединение"
                      placeholder="Выберите объединение"
                      helperText={
                        canAssignUnitOnCreate
                          ? 'Необязательно. Можно назначить сразу при создании.'
                          : 'По умолчанию выбрано ваше подразделение. Можно изменить перед созданием.'
                      }
                      sx={inputFieldSx}
                    />
                  )}
                />
              </Box>
            ) : null}
          </Box>
        </AppDialog>
      )}

    </Stack>
  );
};
