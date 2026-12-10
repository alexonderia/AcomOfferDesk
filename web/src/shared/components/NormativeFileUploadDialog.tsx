import { Alert, Box, Button, Dialog, DialogContent, MenuItem, Stack, TextField, Typography } from '@mui/material';
import { useEffect, useRef, useState } from 'react';
import { uploadNormativeFile, getNormativeCatalogs, type NormativeCatalog } from '@shared/api/normative';
import { RequiredFieldLabel } from './forms/RequiredFieldLabel';
import { getUploadFileSizeError } from '@shared/lib/files';
import { useSystemToasts } from '@shared/ui/toasts';
import { dialogContentSx, dialogPaperSx } from '@shared/ui/dialogSurface';

type Props = { open: boolean; onClose: () => void; onUploaded?: () => Promise<void> | void };

export const NormativeFileUploadDialog = ({ open, onClose, onUploaded }: Props) => {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const { showErrorToast, showSuccessToast } = useSystemToasts();
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [catalogs, setCatalogs] = useState<NormativeCatalog[]>([]);
  const [unitId, setUnitId] = useState<number | ''>('');
  const [isLoadingCatalogs, setIsLoadingCatalogs] = useState(false);
  const [catalogError, setCatalogError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setIsLoadingCatalogs(true);
    setCatalogError(null);
    void getNormativeCatalogs().then((items) => {
      if (cancelled) return;
      const writable = items.filter((item) => item.can_create);
      setCatalogs(writable);
      setUnitId(writable.length === 1 ? writable[0].unit_id : '');
    }).catch((error: unknown) => {
      if (!cancelled) setCatalogError(error instanceof Error ? error.message : 'Не удалось загрузить подразделения');
    }).finally(() => { if (!cancelled) setIsLoadingCatalogs(false); });
    return () => { cancelled = true; };
  }, [open]);

  const handleClose = () => {
    if (isSubmitting) return;
    onClose();
    setSelectedFile(null);
    setIsSubmitting(false);
    if (inputRef.current) {
      inputRef.current.value = '';
    }
  };

  const handleUpload = async () => {
    if (!selectedFile) {
      showErrorToast('Выберите файл');
      return;
    }
    if (unitId === '') {
      showErrorToast('Выберите подразделение');
      return;
    }

    const sizeError = getUploadFileSizeError(selectedFile);
    if (sizeError) {
      showErrorToast(sizeError);
      return;
    }

    setIsSubmitting(true);
    try {
      await uploadNormativeFile(selectedFile, unitId);
      showSuccessToast('Нормативный документ загружен');
      await onUploaded?.();
      onClose();
      setSelectedFile(null);
      if (inputRef.current) {
        inputRef.current.value = '';
      }
    } catch (uploadError) {
      const message = uploadError instanceof Error ? uploadError.message : 'Не удалось загрузить нормативный документ';
      showErrorToast(message);
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <Dialog
      open={open}
      aria-labelledby="normative-upload-title"
      onClose={handleClose}
      fullWidth
      maxWidth="sm"
      slotProps={{
        paper: { sx: dialogPaperSx }
      }}
    >
      <DialogContent sx={dialogContentSx}>
        <Stack spacing={2}>
          <Typography
            id="normative-upload-title"
            variant="h5"
            sx={{
              fontWeight: 600,
              lineHeight: 1
            }}>
            Загрузка нормативного документа
          </Typography>

          <Typography variant="body2" sx={{
            color: "text.secondary"
          }}>
            Документ будет доступен сотрудникам выбранного подразделения и его вложенных объединений при создании заявок.
          </Typography>
          {catalogError ? <Alert severity="error">{catalogError}</Alert> : null}
          {!isLoadingCatalogs && !catalogError && catalogs.length === 0
            ? <Alert severity="info">Нет доступных каталогов. Требуется активное членство в подразделении.</Alert> : null}
          <TextField select label="Подразделение" value={unitId} required fullWidth
            disabled={isSubmitting || isLoadingCatalogs} onChange={(event) => setUnitId(Number(event.target.value))}>
            {catalogs.map((catalog) => <MenuItem key={catalog.unit_id} value={catalog.unit_id}>{catalog.name}</MenuItem>)}
          </TextField>

          <Box
            sx={{
              border: '1px solid',
              borderColor: 'divider',
              borderRadius: 1,
              p: { xs: 1.5, sm: 1.8 },
              backgroundColor: 'background.paper'
            }}
          >
            <Stack spacing={1.2}>
              <Typography variant="subtitle2"><RequiredFieldLabel label="Нормативный документ" isValid={Boolean(selectedFile && !getUploadFileSizeError(selectedFile))} /></Typography>
              <input
                ref={inputRef}
                type="file"
                hidden
                onChange={(event) => {
                  setSelectedFile(event.target.files?.[0] ?? null);
                }}
              />
              <Button
                variant="outlined"
                onClick={() => inputRef.current?.click()}
                disabled={isSubmitting}
                sx={{ width: 'fit-content', borderRadius: 1, textTransform: 'none' }}
              >
                Выбрать файл
              </Button>
              <Typography variant="body2" sx={{
                color: "text.secondary"
              }}>
                {selectedFile ? `Выбран файл: ${selectedFile.name}` : 'Файл не выбран'}
              </Typography>
            </Stack>
          </Box>

          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1}>
            <Button
              variant="outlined"
              onClick={handleClose}
              disabled={isSubmitting}
              sx={{ borderRadius: 1, textTransform: 'none', py: 1.1 }}
            >
              Отмена
            </Button>
            <Button
              onClick={() => void handleUpload()}
              variant="contained"
              fullWidth
              disabled={isSubmitting || isLoadingCatalogs || unitId === '' || !selectedFile || Boolean(catalogError)}
              sx={{ borderRadius: 1, textTransform: 'none', py: 1.1, fontSize: 16, fontWeight: 700, boxShadow: 'none' }}
            >
              {isSubmitting ? 'Загружаем...' : 'Загрузить документ'}
            </Button>
          </Stack>
        </Stack>
      </DialogContent>
    </Dialog>
  );
};
