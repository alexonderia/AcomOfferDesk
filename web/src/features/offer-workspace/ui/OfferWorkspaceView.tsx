import { useEffect, useRef, useState } from 'react';
import AddCircleOutlineIcon from '@mui/icons-material/AddCircleOutlined';
import EditOutlinedIcon from '@mui/icons-material/EditOutlined';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutlined';
import {
  Box,
  Alert,
  Button,
  Chip,
  IconButton,
  Paper,
  MenuItem,
  Select,
  Stack,
  TextField,
  Typography
} from '@mui/material';
import { useTheme } from '@mui/material/styles';
import { useIsMobileViewport } from '@shared/lib/responsive';
import { formatDate, formatAmount } from '@shared/lib/formatters';
import { getFileKey } from '@shared/lib/files';
import { downloadFile } from '@shared/api/fileDownload';
import { FilePreviewTrigger } from '@shared/components/file-preview/FilePreviewTrigger';
import { createFilePreviewGallery } from '@shared/components/file-preview/gallery';
import { useSystemToasts } from '@shared/ui/toasts';
import { useOfferWorkspace } from '../model/useOfferWorkspace';
import { RequestDetailsMainCard } from '@features/request-details/ui/RequestDetailsMainCard';
import { statusOptions, type RequestStatus } from '@features/request-details/model/requestDetailsUtils';
import { ContractorStatusPill } from '@features/contractors/components/contractorUi';
import { StatusPill, type StatusPillTone } from '@shared/ui/StatusPill';
import { themeTokens } from '@shared/theme/tokens';
import { ConfirmationDialog } from '@shared/components/ConfirmationDialog';
import { AssignOfferContractor, OfferEmails } from './OfferMailSection';

const offerDecisionOptions = [
  { value: 'accepted', label: 'Принято' },
  { value: 'rejected', label: 'Отказано' }
] as const;


const workspaceControlSx = {
  height: themeTokens.button.minHeight,
  minHeight: themeTokens.button.minHeight,
  borderRadius: `${themeTokens.shape.buttonRadius}px`,
  fontSize: themeTokens.typography.body2FontSize,
} as const;

const offerStatusTone: Record<string, StatusPillTone> = {
  submitted: 'warning', accepted: 'success', rejected: 'neutral', deleted: 'error',
};

const getOfferStatusLabel = (status: string | null) => {
  if (status === 'accepted') {
    return 'Принято';
  }

  if (status === 'submitted') {
    return 'На рассмотрении';
  }

  if (status === 'deleted') {
    return 'Удалено';
  }

  if (status === 'rejected') {
    return 'Отказано';
  }

  return 'Неизвестный статус';
};

export const OfferWorkspaceView = () => {
  const theme = useTheme();
  const isMobileViewport = useIsMobileViewport();
  const { showErrorToast, showSystemToast } = useSystemToasts();
  const descriptionTextRef = useRef<HTMLParagraphElement | null>(null);
  const lastShownErrorRef = useRef<string | null>(null);
  const lastShownSaveSuccessRef = useRef<number | null>(null);
  const [isOfferEditMode, setIsOfferEditMode] = useState(false);
  const {
    handleContractorAssigned,
    confirmation,
    closeConfirmation,
    session,
    workspace,
    contractorInfo,
    selectedOffer,
    sortedOffers,
    setSelectedOfferId,
    fileInputRef,
    isLoading,
    isUploading,
    errorMessage,
    offerDecisionStatus,
    isUpdatingOfferStatus,
    isUpdatingOfferAmount,
    lastOfferSaveSuccessAt,
    canUpload,
    canDeleteFile,
    canEditOfferStatus,
    canEditOfferAmount,
    canDeleteOffer,
    acceptedOfferId,
    offerAmountInput,
    setOfferAmountInput,
    baselineOfferAmount,
    existingOfferFiles = [],
    deletedOfferFileIds = [],
    newOfferFiles = [],
    setNewOfferFiles,
    handleCancelOfferEditing,
    handleUpload,
    handleDeleteFile,
    handleStatusChange,
    handleOfferAmountSave,
    handleDeleteOffer,
  } = useOfferWorkspace();

  const canViewRequestAmounts = Boolean(workspace?.request.actions.view_amounts);
  const canViewContractorInfo = Boolean(selectedOffer?.actions.view_contractor_info);
  const contractorStatus = contractorInfo?.status ?? workspace?.profile?.status;
  const hasOfferUpdatePermission = Boolean(session?.permissions.includes('offers.update'));
  const hasDepartmentOfferUpdateDelegation = Boolean(session?.permissions.includes('department.offers.update'));
  const requestStatus = (workspace?.request.status ?? 'open') as RequestStatus;
  const canModifyOffer = requestStatus !== 'closed' && requestStatus !== 'cancelled';
  const canEnterOfferEditMode = canModifyOffer && (
    canDeleteOffer
    || ((hasDepartmentOfferUpdateDelegation || hasOfferUpdatePermission)
      && (canEditOfferAmount || canUpload || canDeleteFile))
  );
  const canEditOfferDecision = canModifyOffer && canEditOfferStatus;
  const visibleErrorMessage = errorMessage;

  const statusTone = requestStatus === 'open'
    ? 'success'
    : requestStatus === 'review'
      ? 'warning'
      : 'neutral';
  const statusColor = statusTone === 'success'
    ? theme.palette.success.main
    : statusTone === 'warning'
      ? theme.palette.warning.main
      : theme.palette.text.secondary;


  useEffect(() => {
    setIsOfferEditMode(false);
  }, [selectedOffer?.offer_id]);


  useEffect(() => {
    if (isOfferEditMode && !canEnterOfferEditMode) {
      setIsOfferEditMode(false);
    }
  }, [canEnterOfferEditMode, isOfferEditMode]);

  useEffect(() => {
    if (!visibleErrorMessage) {
      lastShownErrorRef.current = null;
      return;
    }

    if (lastShownErrorRef.current === visibleErrorMessage) {
      return;
    }

    showErrorToast(visibleErrorMessage);
    lastShownErrorRef.current = visibleErrorMessage;
  }, [showErrorToast, visibleErrorMessage]);

  useEffect(() => {
    if (!lastOfferSaveSuccessAt) {
      return;
    }
    if (lastShownSaveSuccessRef.current === lastOfferSaveSuccessAt) {
      return;
    }

    showSystemToast({
      severity: 'success',
      message: 'Изменения КП успешно сохранены.',
    });
    lastShownSaveSuccessRef.current = lastOfferSaveSuccessAt;
  }, [lastOfferSaveSuccessAt, showSystemToast]);

  if (isLoading) {
    return <Typography>Загрузка...</Typography>;
  }

  if (!workspace || !selectedOffer) {
    return (
      <Typography sx={{
        color: "text.secondary"
      }}>Рабочее пространство КП недоступно.</Typography>
    );
  }

  return (
    <Stack
      direction={{ xs: 'column', lg: 'row' }}
      sx={{
        height: '100%',
        minHeight: 0,
        alignItems: 'stretch',
        overflow: 'visible',
        minWidth: 0
      }}
    >
      <Box
        sx={{
          flex: 1,
          minWidth: 0,
          p: 0,
          pr: 0,
          overflowY: { xs: 'visible', lg: 'auto' },
          scrollbarWidth: 'none',
          '&::-webkit-scrollbar': {
            display: 'none'
          }
        }}
      >

        <RequestDetailsMainCard
          requestId={workspace.request.request_id}
          status={requestStatus}
          statusOptions={statusOptions}
          statusColor={statusColor}
          canEditRequest={false}
          isEditMode={false}
          onStatusChange={() => undefined}
          descriptionText={workspace.request.description ?? ''}
          descriptionTextRef={descriptionTextRef}
          canExpandDescription={false}
          isDescriptionExpanded={false}
          onToggleDescription={() => undefined}
          ownerField={
            <TextField
              size="small"
              value={workspace.request.owner_full_name ?? '-'}
              fullWidth
              slotProps={{
                input: { readOnly: true }
              }}
            />
          }
          responsibleContact={{
            fullName: workspace.request.owner_full_name ?? workspace.request.owner_user_id ?? null,
            phone: workspace.request.owner_phone ?? null,
            mail: workspace.request.owner_mail ?? null
          }}
          existingFiles={workspace.request.files}
          canDeleteRequestFiles={false}
          onDownloadFile={(downloadUrl, fileName) => {
            return downloadFile(downloadUrl, fileName);
          }}
          onRemoveExistingFile={() => undefined}
          newFiles={[]}
          onRemoveNewFile={() => undefined}
          canUploadRequestFiles={false}
          onNewFilesAdded={() => undefined}
          canViewRequestAmounts={canViewRequestAmounts}
          deadline=""
          initialAmount={formatAmount(workspace.request.initial_amount ?? null)}
          finalAmount={formatAmount(workspace.request.final_amount ?? null)}
          onDeadlineChange={() => undefined}
          onInitialAmountChange={() => undefined}
          onFinalAmountChange={() => undefined}
          requestCreatedAt={workspace.request.created_at ?? null}
          requestClosedAt={workspace.request.closed_at ?? null}
          requestDeadlineAt={workspace.request.deadline_at ?? null}
          requestOfferId={workspace.request.id_offer ?? workspace.request.chosen_offer_id ?? '-'}
          showOfferId={false}
          requestUpdatedAt={workspace.request.updated_at ?? null}
          isSaving={false}
          canSaveRequestChanges={false}
          hasPendingChanges={false}
          hasValidationError={false}
          canEnterEditMode={false}
          onCancelEditing={() => undefined}
          onSave={() => undefined}
          onStartEdit={() => undefined}
          hideActions
        />

        {!selectedOffer?.contractor_user_id ? <Alert severity="warning" sx={{ mt: 2 }}>
          <Stack spacing={1} sx={{ alignItems: 'flex-start' }}>
            <Typography>Контрагент не определён. Ответственный по заявке должен указать его перед принятием КП.</Typography>
            {selectedOffer?.actions.assign_contractor ? <AssignOfferContractor key={selectedOffer.offer_id}
              offerId={selectedOffer.offer_id} onAssigned={handleContractorAssigned} /> : null}
          </Stack>
        </Alert> : null}
        {selectedOffer ? <OfferEmails offerId={selectedOffer.offer_id}
          enabled={Boolean(selectedOffer.actions.view_emails)} revision={selectedOffer.updated_at} /> : null}
        {canViewContractorInfo ? (
        <Paper
          sx={(themeValue) => ({
            mt: 2.5,
            px: { xs: 2, md: 3 },
            py: { xs: 2, md: 2.5 },
            borderRadius: `${themeValue.acomShape.panelRadius}px`,
            border: `1px solid ${themeValue.palette.divider}`
          })}
        >
          <Typography variant="h6" sx={{ mb: 1 }}>
            Информация о контрагенте
          </Typography>
          <Stack
            direction="row"
            sx={{
              alignItems: "center",
              gap: 1,
              flexWrap: "wrap",
              mb: 1.5
            }}>
            {contractorStatus ? <ContractorStatusPill value={contractorStatus} /> : null}
          </Stack>
          <Box sx={{ display: 'grid', gap: 1.5, alignItems: 'stretch',
            gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 260px), 1fr))' }}>
            <Paper
              variant="outlined"
              sx={{
                p: 1.5,
                minWidth: 0
              }}
            >
              <Stack spacing={0.75}>
                <Stack
                  direction="row"
                  spacing={1}
                  sx={{
                    justifyContent: "space-between",
                    alignItems: "center"
                  }}>
                  <Typography variant="body2" sx={{
                    color: "text.secondary"
                  }}>ИНН</Typography>
                  <Typography variant="body2" sx={{ textAlign: 'right', overflowWrap: 'anywhere' }}>{contractorInfo?.inn ?? workspace.company_contacts?.inn ?? '-'}</Typography>
                </Stack>
                <Stack
                  direction="row"
                  spacing={1}
                  sx={{
                    justifyContent: "space-between",
                    alignItems: "center"
                  }}>
                  <Typography variant="body2" sx={{
                    color: "text.secondary"
                  }}>Компания</Typography>
                  <Typography variant="body2" sx={{ textAlign: 'right', overflowWrap: 'anywhere' }}>{contractorInfo?.company_name ?? workspace.company_contacts?.company_name ?? '-'}</Typography>
                </Stack>
                <Stack
                  direction="row"
                  spacing={1}
                  sx={{
                    justifyContent: "space-between",
                    alignItems: "center"
                  }}>
                  <Typography variant="body2" sx={{
                    color: "text.secondary"
                  }}>Телефон</Typography>
                  <Typography variant="body2" sx={{ textAlign: 'right', overflowWrap: 'anywhere' }}>{contractorInfo?.company_phone ?? workspace.company_contacts?.phone ?? '-'}</Typography>
                </Stack>
                <Stack
                  direction="row"
                  spacing={1}
                  sx={{
                    justifyContent: "space-between",
                    alignItems: "center"
                  }}>
                  <Typography variant="body2" sx={{
                    color: "text.secondary"
                  }}>E-mail</Typography>
                  <Typography variant="body2" sx={{ textAlign: 'right', overflowWrap: 'anywhere' }}>
                    {contractorInfo?.company_mail ?? workspace.company_contacts?.mail ?? '-'}
                  </Typography>
                </Stack>
                <Stack
                  direction="row"
                  spacing={1}
                  sx={{
                    justifyContent: "space-between",
                    alignItems: "center"
                  }}>
                  <Typography variant="body2" sx={{
                    color: "text.secondary"
                  }}>Адрес</Typography>
                  <Typography variant="body2" sx={{ textAlign: 'right', overflowWrap: 'anywhere' }}>{contractorInfo?.address ?? workspace.company_contacts?.address ?? '-'}</Typography>
                </Stack>
              </Stack>
            </Paper>
            <Paper
              variant="outlined"
              sx={{
                p: 1.5,
                minWidth: 0
              }}
            >
              <Stack spacing={0.5}>
                <Typography variant="body2" sx={{
                  color: "text.secondary"
                }}>Дополнительная информация</Typography>
                <Typography variant="body2">
                  {contractorInfo?.note ?? workspace.company_contacts?.note ?? '-'}
                </Typography>
              </Stack>
            </Paper>
            <Paper
              variant="outlined"
              sx={{
                p: 1.5,
                minWidth: 0
              }}
            >
              <Stack spacing={0.75}>
                <Stack
                  direction="row"
                  spacing={1}
                  sx={{
                    justifyContent: "space-between",
                    alignItems: "center"
                  }}>
                  <Typography variant="body2" sx={{
                    color: "text.secondary"
                  }}>ФИО</Typography>
                  <Typography variant="body2" sx={{ textAlign: 'right', overflowWrap: 'anywhere' }}>
                    {contractorInfo?.full_name ?? workspace.profile?.full_name ?? '-'}
                  </Typography>
                </Stack>
                <Stack
                  direction="row"
                  spacing={1}
                  sx={{
                    justifyContent: "space-between",
                    alignItems: "center"
                  }}>
                  <Typography variant="body2" sx={{
                    color: "text.secondary"
                  }}>Телефон</Typography>
                  <Typography variant="body2" sx={{ textAlign: 'right', overflowWrap: 'anywhere' }}>
                    {contractorInfo?.phone ?? workspace.profile?.phone ?? '-'}
                  </Typography>
                </Stack>
                <Stack
                  direction="row"
                  spacing={1}
                  sx={{
                    justifyContent: "space-between",
                    alignItems: "center"
                  }}>
                  <Typography variant="body2" sx={{
                    color: "text.secondary"
                  }}>E-mail</Typography>
                  <Typography variant="body2" sx={{ textAlign: 'right', overflowWrap: 'anywhere' }}>
                    {contractorInfo?.mail ?? workspace.profile?.mail ?? '-'}
                  </Typography>
                </Stack>
              </Stack>
            </Paper>
          </Box>
        </Paper>
        ) : null}


        {sortedOffers.map((offerItem) => {
          const isCurrent = offerItem.offer_id === selectedOffer.offer_id;
          const isCurrentInEditMode = isCurrent && isOfferEditMode && canEnterOfferEditMode;
          const hasOfferAmountChanges = offerAmountInput !== baselineOfferAmount && offerAmountInput.trim().length > 0;
          const hasOfferFileChanges = deletedOfferFileIds.length > 0 || newOfferFiles.length > 0;
          const canSaveOfferChanges = hasOfferAmountChanges || hasOfferFileChanges;
          const offerStatusLabel = getOfferStatusLabel(offerItem.status ?? null);
          const filesToRender = isCurrent ? existingOfferFiles : offerItem.files;
          const previewItems = [
            ...filesToRender.map((file) => ({ source: { name: file.name, downloadUrl: file.download_url } })),
            ...(isCurrentInEditMode ? newOfferFiles.map((file) => ({ source: { name: file.name, file } })) : []),
          ];
          return (
            <Paper
              key={offerItem.offer_id}
              sx={(themeValue) => ({
                mt: 2.5,
                px: { xs: 2, md: 3 },
                py: { xs: 2, md: 2.5 },
                borderRadius: `${themeValue.acomShape.panelRadius}px`,
                border: `1px solid ${themeValue.palette.divider}`,
                backgroundColor: themeValue.palette.background.paper
              })}
            >
              <Stack
                direction={{ xs: 'column', lg: 'row' }}
                spacing={1.5}
                useFlexGap
                sx={{
                  alignItems: { xs: 'flex-start', lg: 'center' },
                  justifyContent: "space-between",
                  flexWrap: "wrap",
                  mb: 1.5
                }}>
                <Stack
                  direction="row"
                  spacing={1.2}
                  useFlexGap
                  sx={{
                    alignItems: "center",
                    flexWrap: "wrap"
                  }}>
                  <Typography variant="h5" sx={{ fontWeight: 700 }}>
                    КП №{offerItem.offer_id}
                  </Typography>
                  <StatusPill label={offerStatusLabel} tone={offerStatusTone[offerItem.status] ?? 'neutral'} />
                </Stack>

                <Stack
                  direction="row"
                  spacing={1}
                  useFlexGap
                  sx={{
                    alignItems: "center",
                    flexWrap: "wrap"
                  }}>
                  {isCurrentInEditMode && canDeleteOffer ? (
                    <Button
                      variant="contained"
                      startIcon={<DeleteOutlineIcon />}
                      onClick={() => void handleDeleteOffer()}
                      disabled={isUpdatingOfferStatus || offerItem.status === 'deleted'}
                      sx={(theme) => ({
                        ...workspaceControlSx,
                        backgroundColor: theme.palette.error.main,
                        color: theme.palette.error.contrastText,
                        boxShadow: 'none',
                        '&:hover': {
                          backgroundColor: theme.palette.error.dark,
                          boxShadow: 'none'
                        },
                        '&:disabled': {
                          backgroundColor: theme.palette.error.light,
                          color: theme.palette.error.contrastText
                        }
                      })}
                    >
                      Удалить КП
                    </Button>
                  ) : null}
                  {canEditOfferDecision && isCurrent ? (
                    <Select
                      size="small"
                      value={offerDecisionStatus}
                      displayEmpty
                      disabled={isUpdatingOfferStatus || offerItem.status === 'deleted'}
                      onChange={(event) => void handleStatusChange(event.target.value as 'accepted' | 'rejected' | '')}
                      sx={{
                        ...workspaceControlSx,
                        width: { xs: '100%', sm: 'auto' },
                        minWidth: { xs: '100%', sm: 230 },
                        '& .MuiOutlinedInput-input': { py: 1 }
                      }}
                    >
                      <MenuItem value="">
                        <Typography variant="body2" sx={{
                          color: "text.secondary"
                        }}>
                          Выберите статус
                        </Typography>
                      </MenuItem>
                      {offerDecisionOptions.map((option) => {
                        const isAcceptedBlocked = option.value === 'accepted' && Boolean(acceptedOfferId) && acceptedOfferId !== offerItem.offer_id;
                        return (
                          <MenuItem key={option.value} value={option.value} disabled={isAcceptedBlocked}>
                            {option.label}
                          </MenuItem>
                        );
                      })}
                    </Select>
                  ) : null}
                </Stack>
              </Stack>
              <Stack
                direction={{ xs: 'column', sm: 'row' }}
                spacing={1}
                sx={{ mt: 1.5, mb: 1.2 }}
              >
                <Box
                  sx={(themeValue) => ({
                    border: `1px solid ${themeValue.palette.divider}`,
                    borderRadius: `${themeValue.acomShape.controlRadius}px`,
                    backgroundColor: themeValue.palette.background.paper,
                    p: 1.2,
                    minWidth: { sm: 340 },
                    maxWidth: { sm: 380 },
                    display: 'grid',
                    gap: 0.8
                  })}
                >
                  <Stack
                    direction={{ xs: 'column', sm: 'row' }}
                    spacing={1}
                    sx={{
                      alignItems: { xs: 'flex-start', sm: 'center' },
                      justifyContent: "space-between"
                    }}>
                    <Typography
                      variant="body2"
                      sx={{
                        color: "text.secondary",
                        fontWeight: 500
                      }}>
                      Создана
                    </Typography>
                    <Typography sx={{ fontWeight: 500, textAlign: { xs: 'left', sm: 'right' } }}>
                      {formatDate(offerItem.created_at)}
                    </Typography>
                  </Stack>
                  <Stack
                    direction={{ xs: 'column', sm: 'row' }}
                    spacing={1}
                    sx={{
                      alignItems: { xs: 'flex-start', sm: 'center' },
                      justifyContent: "space-between"
                    }}>
                    <Typography
                      variant="body2"
                      sx={{
                        color: "text.secondary",
                        fontWeight: 500
                      }}>
                      Сумма КП, руб.
                    </Typography>
                    {isCurrent && canEditOfferAmount && isCurrentInEditMode ? (
                      <TextField
                        size="small"
                        value={offerAmountInput}
                        onChange={(event) => setOfferAmountInput(event.target.value)}
                        disabled={isUpdatingOfferAmount}
                        sx={{ width: { xs: '100%', sm: 160 }, '& .MuiOutlinedInput-root': workspaceControlSx }}
                        slotProps={{
                          htmlInput: { min: 0, step: '0.01', inputMode: 'decimal', 'aria-label': 'Сумма КП, руб.' }
                        }}
                      />
                    ) : (
                      <Typography sx={{ fontWeight: 500, textAlign: { xs: 'left', sm: 'right' } }}>
                        {formatAmount(offerItem.offer_amount)}
                      </Typography>
                    )}
                  </Stack>
                </Box>
              </Stack>
              <Typography
                variant="body2"
                sx={{
                  color: "text.secondary",
                  mb: 0.8
                }}>
                Файлы КП
              </Typography>
              <Stack
                direction="row"
                useFlexGap
                sx={{
                  flexWrap: "wrap",
                  gap: 1
                }}>
                {filesToRender.length === 0 ? (
                  <Typography sx={{
                    color: "text.secondary"
                  }}>Файлы КП не прикреплены.</Typography>
                ) : (
                  filesToRender.map((file) => (
                    <FilePreviewTrigger key={file.id} source={{ name: file.name, downloadUrl: file.download_url }} gallery={createFilePreviewGallery(previewItems, { name: file.name, downloadUrl: file.download_url })}>
                      {(openPreview) => (
                        <Chip
                          label={file.name}
                          variant="outlined"
                          sx={{ borderRadius: 999, '& .MuiChip-label': { px: 1.2 } }}
                          onClick={openPreview}
                          onDelete={canDeleteFile && isCurrentInEditMode ? () => void handleDeleteFile(file.id) : undefined}
                        />
                      )}
                    </FilePreviewTrigger>
                  ))
                )}
                {isCurrentInEditMode
                  ? newOfferFiles.map((file) => (
                    <FilePreviewTrigger key={getFileKey(file)} source={{ name: file.name, file }} gallery={createFilePreviewGallery(previewItems, { name: file.name, file })}>
                      {(openPreview) => (
                        <Chip
                          label={file.name}
                          onClick={openPreview}
                          color="primary"
                          variant="outlined"
                          onDelete={() =>
                            setNewOfferFiles((prev) => prev.filter((item) => getFileKey(item) !== getFileKey(file)))}
                        />
                      )}
                    </FilePreviewTrigger>
                  ))
                  : null}
                {canUpload && isCurrentInEditMode ? (
                  <IconButton
                    size="small"
                    aria-label="Добавить файлы"
                    sx={{
                      alignSelf: 'center',
                      color: 'primary.main',
                      width: 32,
                      height: 32,
                      p: 0,
                      '&:hover': {
                        backgroundColor: 'transparent'
                      }
                    }}
                    onClick={() => fileInputRef.current?.click()}
                  >
                    <AddCircleOutlineIcon sx={{ fontSize: 32 }} />
                  </IconButton>
                ) : null}
              </Stack>
              <Stack
                direction={{ xs: 'column', sm: 'row' }}
                spacing={1}
                sx={{
                  alignItems: { xs: 'stretch', sm: 'center' },
                  justifyContent: "space-between",
                  flexWrap: "nowrap",
                  mt: 1.2
                }}>
                <Typography variant="body2" sx={{
                  color: "text.secondary"
                }}>Обновлено {formatDate(offerItem.updated_at, true)}</Typography>
                <Stack
                  direction="row"
                  spacing={1}
                  sx={{
                    alignItems: "center",
                    justifyContent: 'flex-end',
                    flexShrink: 0,
                    '& > .MuiButton-root': workspaceControlSx
                  }}>
                  {isCurrentInEditMode ? (
                    <Button
                      variant="outlined"
                      onClick={() => {
                        handleCancelOfferEditing();
                        setIsOfferEditMode(false);
                      }}
                      disabled={isUpdatingOfferAmount}
                    >
                      Отмена
                    </Button>
                  ) : (
                    isCurrent ? (
                      canEnterOfferEditMode ? (
                        <Button
                          variant="outlined"
                          startIcon={isMobileViewport ? undefined : <EditOutlinedIcon fontSize="small" />}
                          onClick={() => setIsOfferEditMode(true)}
                          disabled={isUpdatingOfferAmount}
                          aria-label="Изменить"
                          sx={{
                            ...workspaceControlSx,
                            minWidth: isMobileViewport ? themeTokens.button.minHeight : undefined,
                            width: isMobileViewport ? themeTokens.button.minHeight : 'auto',
                            px: isMobileViewport ? 0 : undefined
                          }}
                        >
                          {isMobileViewport ? <EditOutlinedIcon fontSize="small" /> : 'Изменить'}
                        </Button>
                      ) : null
                    ) : (
                      <Button
                        variant="outlined"
                        onClick={() => {
                          setSelectedOfferId(offerItem.offer_id);
                        }}
                        disabled={isUpdatingOfferAmount}
                      >
                        Открыть
                      </Button>
                    )
                  )}
                  {isCurrentInEditMode && (canEditOfferAmount || canUpload || canDeleteFile) ? (
                    <Button
                      variant={canSaveOfferChanges ? 'contained' : 'outlined'}
                      onClick={() => void handleOfferAmountSave()}
                      disabled={isUpdatingOfferAmount || isUploading || !canSaveOfferChanges}
                    >
                      {isUpdatingOfferAmount ? 'Сохранение...' : 'Сохранить'}
                    </Button>
                  ) : null}
                </Stack>
              </Stack>

              {isCurrent ? (
                <input
                  ref={fileInputRef}
                  type="file"
                  hidden
                  multiple
                  onChange={(event) => void handleUpload(event)}
                />
              ) : null}

            </Paper>
          );
        })}
      </Box>

      {confirmation ? (
        <ConfirmationDialog {...confirmation} open isPending={isUpdatingOfferStatus} onCancel={closeConfirmation} />
      ) : null}

    </Stack>
  );
};
