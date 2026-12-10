import AddCircleOutlineIcon from '@mui/icons-material/AddCircleOutlined';
import EditOutlined from '@mui/icons-material/EditOutlined';
import InfoOutlinedIcon from '@mui/icons-material/InfoOutlined';
import {
  Alert,
  Box,
  Button,
  Chip,
  IconButton,
  MenuItem,
  Select,
  Stack,
  Tooltip,
  Typography
} from '@mui/material';
import { alpha } from '@mui/material/styles';
import { useState, type MutableRefObject, type ReactNode } from 'react';
import type { RequestDetailsFile } from '@shared/api/requests/getRequestDetails';
import { StatusPill, type StatusPillTone } from '@shared/ui/StatusPill';
import { formatDate } from '@shared/lib/formatters';
import { getFileKey } from '@shared/lib/files';
import { FilePreviewTrigger } from '@shared/components/file-preview/FilePreviewTrigger';
import { createFilePreviewGallery } from '@shared/components/file-preview/gallery';
import { RequestDetailsInfoPanel } from '@shared/components/RequestDetailsInfoPanel';
import { useIsMobileViewport } from '@shared/lib/responsive';
import type { RequestStatus } from '../model/requestDetailsUtils';

type RequestStatusOption = {
  value: RequestStatus;
  label: string;
};

type ResponsibleContact = {
  fullName?: string | null;
  phone?: string | null;
  mail?: string | null;
};

const requestStatusPillTone: Record<RequestStatus, StatusPillTone> = {
  open: 'success',
  review: 'warning',
  closed: 'neutral',
  cancelled: 'neutral'
};

type RequestDetailsMainCardProps = {
  requestId: string;
  status: RequestStatus;
  statusOptions: readonly RequestStatusOption[];
  statusColor: string;
  canEditRequest: boolean;
  canUpdateRequestStatus?: boolean;
  isEditMode: boolean;
  onStatusChange: (nextStatus: RequestStatus) => void;
  descriptionText: string;
  descriptionTextRef: MutableRefObject<HTMLParagraphElement | null>;
  canExpandDescription: boolean;
  isDescriptionExpanded: boolean;
  onToggleDescription: () => void;
  ownerField: ReactNode;
  ownerWarning?: string | null;
  responsibleContact?: ResponsibleContact | null;
  existingFiles: RequestDetailsFile[];
  hiddenFilesSection?: ReactNode;
  planField?: ReactNode;
  canDeleteRequestFiles: boolean;
  onDownloadFile: (downloadUrl: string, fileName: string) => void;
  onRemoveExistingFile: (fileId: number) => void;
  newFiles: File[];
  onRemoveNewFile: (file: File) => void;
  canUploadRequestFiles: boolean;
  onNewFilesAdded: (files: File[]) => void;
  canViewRequestAmounts: boolean;
  deadline: string;
  initialAmount: string;
  finalAmount: string;
  onDeadlineChange: (value: string) => void;
  onInitialAmountChange: (value: string) => void;
  onFinalAmountChange: (value: string) => void;
  requestCreatedAt: string | null;
  requestClosedAt: string | null;
  requestDeadlineAt: string | null;
  requestOfferId: number | string | null;
  showOfferId?: boolean;
  requestUpdatedAt: string | null;
  hideUpdatedAtIfEmpty?: boolean;
  isSaving: boolean;
  canSaveRequestChanges: boolean;
  hasPendingChanges: boolean;
  hasValidationError: boolean;
  canEnterEditMode: boolean;
  onCancelEditing: () => void;
  onSave: () => void;
  onStartEdit: () => void;
  hideActions?: boolean;
};

export const RequestDetailsMainCard = ({
  requestId,
  status,
  statusOptions,
  statusColor,
  canEditRequest,
  canUpdateRequestStatus = false,
  isEditMode,
  onStatusChange,
  descriptionText,
  descriptionTextRef,
  canExpandDescription,
  isDescriptionExpanded,
  onToggleDescription,
  ownerField,
  ownerWarning,
  responsibleContact,
  existingFiles,
  hiddenFilesSection,
  planField,
  canDeleteRequestFiles,
  onDownloadFile,
  onRemoveExistingFile,
  newFiles,
  onRemoveNewFile,
  canUploadRequestFiles,
  onNewFilesAdded,
  canViewRequestAmounts,
  deadline,
  initialAmount,
  finalAmount,
  onDeadlineChange,
  onInitialAmountChange,
  onFinalAmountChange,
  requestCreatedAt,
  requestClosedAt,
  requestDeadlineAt,
  requestOfferId,
  showOfferId = true,
  requestUpdatedAt,
  hideUpdatedAtIfEmpty = false,
  isSaving,
  canSaveRequestChanges,
  hasPendingChanges,
  hasValidationError,
  canEnterEditMode,
  onCancelEditing,
  onSave,
  onStartEdit,
  hideActions = false
}: RequestDetailsMainCardProps) => {
  const isMobileViewport = useIsMobileViewport();
  const statusLabel = statusOptions.find((option) => option.value === status)?.label ?? String(status);
  const showStatusSelect = canUpdateRequestStatus && isEditMode;
  const hasResponsibleContact = Boolean(
    responsibleContact?.fullName || responsibleContact?.phone || responsibleContact?.mail
  );
  const [isResponsibleContactHighlighted, setIsResponsibleContactHighlighted] = useState(false);

  const previewItems = [
    ...existingFiles.map((file) => ({ source: { name: file.name, downloadUrl: file.download_url }, onDownload: () => onDownloadFile(file.download_url, file.name) })),
    ...newFiles.map((file) => ({ source: { name: file.name, file } })),
  ];
  return (
    <Box
      component="section"
      aria-label={`Карточка заявки №${requestId}`}
      sx={(theme) => ({
        borderRadius: `${theme.acomShape.panelRadius}px`,
        border: `1px solid ${theme.palette.divider}`,
        backgroundColor: theme.palette.background.paper,
        px: { xs: 2, md: 3 },
        py: { xs: 2, md: 2.5 },
        display: 'grid',
        gridTemplateColumns: 'minmax(0, 1fr)',
        gap: 2.5
      })}
    >
      <Stack
        direction={{ xs: 'column', sm: 'row' }}
        spacing={1.5}
        sx={{
          alignItems: { xs: 'stretch', sm: 'center' },
          justifyContent: "space-between",
          flexWrap: 'nowrap'
        }}>
        <Typography variant="h5" sx={{
          fontWeight: 700
        }}>
          Заявка №{requestId}
        </Typography>
        {showStatusSelect ? (
          <Select
            size="small"
            value={status}
            onChange={(event) => onStatusChange(event.target.value as RequestStatus)}
            sx={{
              minWidth: 170,
              borderRadius: 999,
              color: statusColor,
              fontWeight: 600,
              backgroundColor: alpha(statusColor, 0.1),
              '& .MuiOutlinedInput-notchedOutline': { borderColor: statusColor },
              '& .MuiSelect-icon': { color: statusColor }
            }}
          >
            {statusOptions.map((option) => (
              <MenuItem key={option.value} value={option.value}>
                {option.label}
              </MenuItem>
            ))}
          </Select>
        ) : (
          <Box
            sx={{
              minWidth: 170,
              minHeight: 40,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'flex-end'
            }}
          >
            <StatusPill label={statusLabel} tone={requestStatusPillTone[status]} />
          </Box>
        )}
      </Stack>

      <Box
        sx={{
          display: 'grid',
          gap: 2,
          gridTemplateColumns: { xs: '1fr', md: '1.6fr 1fr' },
          alignItems: 'stretch'
        }}
      >
        <Box
          onClick={canExpandDescription ? onToggleDescription : undefined}
          sx={(themeValue) => ({
            border: `1px solid ${themeValue.palette.divider}`,
            borderRadius: `${themeValue.acomShape.controlRadius}px`,
            px: 1.5,
            py: 1,
            minHeight: 74,
            height: '100%',
            cursor: canExpandDescription ? 'pointer' : 'default',
            position: 'relative',
            display: 'grid',
            alignItems: 'center'
          })}
        >
          <Typography
            ref={descriptionTextRef}
            component="p"
            sx={{
              pr: canExpandDescription ? 12 : 0,
              whiteSpace: 'pre-wrap',
              ...(isDescriptionExpanded
                ? {}
                : {
                    display: '-webkit-box',
                    WebkitBoxOrient: 'vertical',
                    WebkitLineClamp: 2,
                    overflow: 'hidden'
                  })
            }}
          >
            {descriptionText || 'Описание заявки отсутствует'}
          </Typography>
          {canExpandDescription ? (
            <Typography
              variant="caption"
              sx={{
                position: 'absolute',
                right: 12,
                bottom: 8,
                color: 'primary.main',
                fontWeight: 600
              }}
            >
              {isDescriptionExpanded ? 'Свернуть' : 'Развернуть'}
            </Typography>
          ) : null}
        </Box>
        <Stack spacing={0.6} sx={{ minHeight: 74, height: '100%', justifyContent: 'space-between' }}>
          <Stack direction="row" spacing={0.5} sx={{
            alignItems: "center"
          }}>
            <Typography variant="body2" sx={{
              color: "text.secondary"
            }}>
              Ответственный по заявке
            </Typography>
            {hasResponsibleContact ? (
              <Tooltip title="Показать контакты ответственного" arrow>
                <IconButton
                  size="small"
                  aria-label="Показать контакты ответственного"
                  onMouseEnter={() => setIsResponsibleContactHighlighted(true)}
                  onMouseLeave={() => setIsResponsibleContactHighlighted(false)}
                  onFocus={() => setIsResponsibleContactHighlighted(true)}
                  onBlur={() => setIsResponsibleContactHighlighted(false)}
                  sx={{
                    width: 20,
                    height: 20,
                    p: 0,
                    color: 'text.secondary',
                    '&:hover': {
                      backgroundColor: 'transparent',
                      color: 'primary.main'
                    }
                  }}
                >
                  <InfoOutlinedIcon sx={{ fontSize: 16 }} />
                </IconButton>
              </Tooltip>
            ) : null}
          </Stack>
          {ownerField}
          {ownerWarning ? <Alert severity="warning" sx={{ overflowWrap: 'anywhere' }}>{ownerWarning}</Alert> : null}
        </Stack>
      </Box>

      <Stack spacing={0.75}>
        <Typography variant="body2" sx={{
          color: "text.secondary"
        }}>
          Файлы заявки
        </Typography>
        <Stack
          direction="row"
          spacing={1}
          useFlexGap
          sx={{
            flexWrap: "wrap",
            alignItems: "center"
          }}>
          {existingFiles.length > 0 ? (
            existingFiles.map((file) => (
              <FilePreviewTrigger key={file.id} source={{ name: file.name, downloadUrl: file.download_url }} onDownload={() => onDownloadFile(file.download_url, file.name)} gallery={createFilePreviewGallery(previewItems, { name: file.name, downloadUrl: file.download_url })}>
                {(openPreview) => (
                  <Chip
                    label={file.name}
                    variant="outlined"
                    onClick={openPreview}
                    onDelete={isEditMode && canDeleteRequestFiles ? () => onRemoveExistingFile(file.id) : undefined}
                    sx={{ borderRadius: 999 }}
                  />
                )}
              </FilePreviewTrigger>
            ))
          ) : (
            <Typography variant="body2">Файлы не прикреплены</Typography>
          )}
          {newFiles.map((file) => (
            <FilePreviewTrigger key={getFileKey(file)} source={{ name: file.name, file }} gallery={createFilePreviewGallery(previewItems, { name: file.name, file })}>
              {(openPreview) => (
                <Chip
                  label={file.name}
                  onClick={openPreview}
                  variant="outlined"
                  color="primary"
                  onDelete={() => onRemoveNewFile(file)}
                  sx={{ borderRadius: 999 }}
                />
              )}
            </FilePreviewTrigger>
          ))}
          {isEditMode && canUploadRequestFiles ? (
            <IconButton
              component="label"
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
            >
              <AddCircleOutlineIcon sx={{ fontSize: 32 }} />
              <input
                hidden
                type="file"
                multiple
                onChange={(event) => {
                  onNewFilesAdded(Array.from(event.target.files ?? []));
                  event.target.value = '';
                }}
              />
            </IconButton>
          ) : null}
        </Stack>
      </Stack>

      {hiddenFilesSection}

      <RequestDetailsInfoPanel
        value={{
          createdAt: requestCreatedAt,
          closedAt: requestClosedAt,
          deadlineAt: requestDeadlineAt,
          offerId: String(requestOfferId ?? '-'),
          showOfferId,
          canViewRequestAmounts,
          initialAmountText: initialAmount || '-',
          finalAmountText: finalAmount || '-',
          isEditMode,
          canEditRequest,
          deadlineInputValue: deadline,
          onDeadlineChange,
          initialAmountInputValue: initialAmount,
          finalAmountInputValue: finalAmount,
          onInitialAmountChange,
          onFinalAmountChange,
          responsibleContact,
          responsibleContactHighlighted: isResponsibleContactHighlighted
        }}
      />

      {planField}

      <Stack
        direction={{ xs: 'column', sm: 'row' }}
        spacing={1}
        sx={{
          justifyContent: "space-between",
          alignItems: { xs: 'stretch', sm: 'center' },
          flexWrap: 'nowrap'
        }}>
        {(!hideUpdatedAtIfEmpty || Boolean(requestUpdatedAt)) ? (
          <Typography variant="body1" sx={{ minHeight: 36, display: 'flex', alignItems: 'center', whiteSpace: 'nowrap' }}>
            Обновлено {formatDate(requestUpdatedAt, true)}
          </Typography>
        ) : (
          <Box sx={{ minHeight: 36 }} />
        )}
        {hideActions ? null : (
          <Stack
            direction="row"
            spacing={1}
            sx={{
              alignItems: "center",
              flexWrap: 'nowrap'
            }}>
            {isEditMode ? (
              <>
                <Button variant="outlined" onClick={onCancelEditing} disabled={isSaving}>
                  Отмена
                </Button>
                <Button
                  variant={canSaveRequestChanges && hasPendingChanges && !hasValidationError ? 'contained' : 'outlined'}
                  onClick={onSave}
                  disabled={isSaving || !canSaveRequestChanges || !hasPendingChanges || hasValidationError}
                >
                  {isSaving ? 'Сохранение...' : 'Сохранить'}
                </Button>
              </>
            ) : (
              <Button
                variant="outlined"
                startIcon={isMobileViewport ? undefined : <EditOutlined fontSize="small" />}
                onClick={onStartEdit}
                disabled={!canEnterEditMode}
                aria-label="Изменить"
                sx={{
                  minHeight: 36,
                  minWidth: isMobileViewport ? 40 : undefined,
                  width: isMobileViewport ? 40 : 'auto',
                  px: isMobileViewport ? 0 : undefined
                }}
              >
                {isMobileViewport ? <EditOutlined fontSize="small" /> : 'Изменить'}
              </Button>
            )}
          </Stack>
        )}
      </Stack>
    </Box>
  );
};
