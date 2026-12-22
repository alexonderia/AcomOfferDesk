import DownloadOutlinedIcon from '@mui/icons-material/DownloadOutlined';
import { NormativeDepartmentCell } from './NormativeDepartmentCell';
import UploadFileOutlinedIcon from '@mui/icons-material/UploadFileOutlined';
import VisibilityOutlinedIcon from '@mui/icons-material/VisibilityOutlined';
import {
  Alert,
  Box,
  CircularProgress,
  FormControl,
  IconButton,
  MenuItem,
  Select,
  Stack,
  Tooltip,
} from '@mui/material';
import { useRef, useState } from 'react';
import { replaceNormativeFile } from '@shared/api/normative';
import { normativeFileStatusLabels, type NormativeFileItem, type NormativeFileStatus } from '@shared/api/normative/types';
import { DataTable, type DataTableColumn } from '@shared/components/DataTable';
import { downloadFile } from '@shared/api/fileDownload';
import { FilePreviewTrigger } from '@shared/components/file-preview/FilePreviewTrigger';
import { createFilePreviewGallery } from '@shared/components/file-preview/gallery';
import { getUploadFileSizeError } from '@shared/lib/files';
import { useSystemToasts } from '@shared/ui/toasts';
import { useNormativeFilesPage } from '../model/useNormativeFilesPage';
import { NormativeFileUploadDialog } from '@shared/components/NormativeFileUploadDialog';
import { blurActiveElement } from '@shared/lib/dom/blurActiveElement';

const fileActionSx = {
  width: 44,
  height: 44,
  flexShrink: 0,
  border: '1px solid',
  borderColor: 'primary.main',
  borderRadius: 1,
  '&.Mui-disabled': { borderColor: 'action.disabledBackground' },
};

const statusOptions: NormativeFileStatus[] = ['actual', 'outdated'];

export const NormativeFilesPageView = () => {
  const { items, catalogs, canCreate: canCreateNormativeFile,
    assigningId, assignDepartment, isLoading, error, updatingIds, reload, handleStatusChange } = useNormativeFilesPage();
  const { showErrorToast, showSuccessToast } = useSystemToasts();
  const replaceInputRef = useRef<HTMLInputElement | null>(null);
  const [uploadOpen, setUploadOpen] = useState(false);
  const [replacingId, setReplacingId] = useState<number | null>(null);
  const columns: DataTableColumn<NormativeFileItem>[] = [
    { key: 'name', label: 'Имя файла', minWidth: 280, fraction: 2.5 },
    { key: 'department', label: 'Подразделение', minWidth: 180, fraction: 1,
      filterKind: 'select',
      filterOptions: [
        ...catalogs.map((catalog) => ({ value: String(catalog.unit_id), label: catalog.name })),
        ...(items.some((item) => item.unit_id == null) ? [{ value: 'unassigned', label: 'Не распределён' }] : []),
      ],
      getFilterValue: (row) => row.unit_id == null ? 'unassigned' : String(row.unit_id),
    },
    { key: 'status', label: 'Статус', minWidth: 180, fraction: 1 },
    { key: 'actions', label: 'Действия', minWidth: 196, fraction: 0.8 },
  ];

  const handleDownload = async (item: NormativeFileItem) => {
    try {
      await downloadFile(item.download_url, item.original_name);
    } catch (downloadError) {
      showErrorToast(downloadError instanceof Error ? downloadError.message : 'Не удалось скачать файл');
    }
  };

  const handleStatusUpdate = async (item: NormativeFileItem, nextStatus: NormativeFileStatus) => {
    try {
      await handleStatusChange(item, nextStatus);
      showSuccessToast('Статус нормативного документа обновлен');
    } catch (updateError) {
      showErrorToast(
        updateError instanceof Error ? updateError.message : 'Не удалось обновить статус нормативного документа'
      );
    }
  };

  const handleReplace = async (file: File) => {
    if (replacingId === null) {
      return;
    }
    const sizeError = getUploadFileSizeError(file);
    if (sizeError) {
      showErrorToast(sizeError);
      setReplacingId(null);
      if (replaceInputRef.current) {
        replaceInputRef.current.value = '';
      }
      return;
    }

    try {
      await replaceNormativeFile(replacingId, file);
      showSuccessToast('Нормативный документ заменён');
      await reload();
    } catch (replaceError) {
      showErrorToast(replaceError instanceof Error ? replaceError.message : 'Не удалось заменить нормативный документ');
    } finally {
      setReplacingId(null);
      if (replaceInputRef.current) {
        replaceInputRef.current.value = '';
      }
    }
  };

  return (
    <Stack spacing={1.5}>
      <NormativeFileUploadDialog open={uploadOpen} onClose={() => setUploadOpen(false)} onUploaded={reload} />
      {canCreateNormativeFile || items.some((item) => item.actions?.can_replace) ? (
        <>
          <input
            ref={replaceInputRef}
            type="file"
            hidden
            onChange={(event) => {
              const file = event.target.files?.[0];
              if (file) {
                void handleReplace(file);
              }
            }}
          />
        </>
      ) : null}

      {error ? <Alert severity="error">{error}</Alert> : null}

      <Box sx={{ minWidth: 0 }}>
        <DataTable<NormativeFileItem>
          columns={columns}
          rows={items}
          rowKey={(row) => row.id}
          renderRow={(row) => [
            row.original_name,
            <NormativeDepartmentCell key={`department-${row.id}`} item={row} catalogs={catalogs}
              disabled={isLoading || uploadOpen || assigningId !== null || replacingId !== null || updatingIds.has(row.id)}
              onAssign={assignDepartment} />,
            row.actions?.can_update_status ? (
              <Stack
                key={`status-${row.id}`}
                direction="row"
                spacing={1}
                sx={{
                  alignItems: "center",
                  width: '100%',
                  minWidth: 0,
                  flexWrap: 'wrap'
                }}>
                <FormControl size="small" sx={{ flex: '1 1 0', minWidth: 0, width: '100%', maxWidth: 180 }}>
                  <Select
                    value={row.status}
                    disabled={isLoading || uploadOpen || assigningId !== null || replacingId !== null || updatingIds.has(row.id)}
                    onChange={(event) => {
                      void handleStatusUpdate(row, event.target.value as NormativeFileStatus);
                    }}
                    sx={{ width: '100%', borderRadius: 1, backgroundColor: 'background.paper' }}
                  >
                    {statusOptions.map((status) => (
                      <MenuItem key={status} value={status}>
                        {normativeFileStatusLabels[status]}
                      </MenuItem>
                    ))}
                  </Select>
                </FormControl>
                {updatingIds.has(row.id) ? <CircularProgress size={18} /> : null}
              </Stack>
            ) : (
              normativeFileStatusLabels[row.status]
            ),
            <Stack key={`actions-${row.id}`} direction="row" spacing={1} useFlexGap sx={{
              alignItems: "center"
            }}>
              {row.actions?.can_download ? <><FilePreviewTrigger source={{ name: row.original_name, downloadUrl: row.download_url }}
                gallery={createFilePreviewGallery(items.filter((item) => item.actions?.can_download).map((item) => ({ source: { name: item.original_name, downloadUrl: item.download_url } })), { name: row.original_name, downloadUrl: row.download_url })}>
                {(openPreview) => <Tooltip title="Предпросмотр">
                  <IconButton color="primary" aria-label="Предпросмотр" onClick={openPreview} sx={fileActionSx}>
                    <VisibilityOutlinedIcon fontSize="small" />
                  </IconButton>
                </Tooltip>}
              </FilePreviewTrigger>
              <Tooltip title="Скачать">
                <IconButton color="primary" aria-label="Скачать" onClick={() => void handleDownload(row)} sx={fileActionSx}>
                  <DownloadOutlinedIcon fontSize="small" />
                </IconButton>
              </Tooltip>
              </> : null}
              {row.actions?.can_replace ? (
                <Tooltip title="Заменить">
                  <Box component="span" sx={{ display: 'inline-flex' }}>
                    <IconButton color="primary" aria-label="Заменить" disabled={isLoading || uploadOpen || assigningId !== null || replacingId !== null}
                      onClick={() => { setReplacingId(row.id); replaceInputRef.current?.click(); }} sx={fileActionSx}>
                      <UploadFileOutlinedIcon fontSize="small" />
                    </IconButton>
                  </Box>
                </Tooltip>
              ) : null}
            </Stack>,
          ]}
          isLoading={isLoading}
          emptyMessage="Нормативные документы не добавлены"
          storageKey="normative-files"
          stickyLastColumn={false}
          addButtonLabel="Добавить документ"
          onAddClick={
            canCreateNormativeFile
              ? () => {
                  blurActiveElement();
                  setUploadOpen(true);
                }
              : undefined
          }
          showAddAction={canCreateNormativeFile}
        />
      </Box>
    </Stack>
  );
};
