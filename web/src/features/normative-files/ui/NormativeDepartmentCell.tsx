import AccountTreeOutlined from '@mui/icons-material/AccountTreeOutlined';
import { Alert, Button, FormControlLabel, Popover, Radio, RadioGroup, Stack, Tooltip, Typography } from '@mui/material';
import { useState, type MouseEvent } from 'react';
import type { NormativeCatalog, NormativeFileItem } from '@shared/api/normative';
import { useSystemToasts } from '@shared/ui/toasts';

type Props = {
  item: NormativeFileItem;
  catalogs: NormativeCatalog[];
  disabled: boolean;
  onAssign: (id: number, unitId: number) => Promise<void>;
};

export const NormativeDepartmentCell = ({ item, catalogs, disabled, onAssign }: Props) => {
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const [draftUnitId, setDraftUnitId] = useState<number | ''>(item.unit_id ?? '');
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { showSuccessToast } = useSystemToasts();
  const canManage = Boolean(item.actions?.can_assign_department);
  const currentName = item.unit_name ?? catalogs.find((catalog) => catalog.unit_id === item.unit_id)?.name ?? 'Не назначено';
  const open = (event: MouseEvent<HTMLElement>) => {
    event.stopPropagation();
    setDraftUnitId(item.unit_id ?? '');
    setError(null);
    setAnchor(event.currentTarget);
  };
  const save = async () => {
    if (!canManage || isSaving || draftUnitId === '' || draftUnitId === item.unit_id) return;
    setIsSaving(true);
    setError(null);
    try {
      await onAssign(item.id, draftUnitId);
      showSuccessToast('Подразделение нормативного документа сохранено');
      setAnchor(null);
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : 'Не удалось изменить подразделение');
    } finally { setIsSaving(false); }
  };
  return (
    <>
      <Tooltip title={currentName}>
        <Button size="small" variant="outlined" startIcon={<AccountTreeOutlined fontSize="small" />}
          aria-label={`Подразделение документа: ${item.original_name}`} disabled={disabled}
          onClick={open} sx={{ textTransform: 'none', borderRadius: 1, minHeight: 32, maxWidth: '100%',
            fontSize: (theme) => theme.typography.body2.fontSize }}>
          <Typography component="span" variant="body2" noWrap>{item.unit_id == null ? 'Не распределён' : currentName}</Typography>
        </Button>
      </Tooltip>
      <Popover open={Boolean(anchor)} anchorEl={anchor} onClose={() => { if (!isSaving) setAnchor(null); }}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'left' }} transformOrigin={{ vertical: 'top', horizontal: 'left' }}
        slotProps={{ paper: { sx: { p: 2, width: 380, maxWidth: 'calc(100vw - 32px)' } } }}>
        <Stack spacing={1.2}>
          <Typography variant="subtitle2" sx={{
            fontWeight: 600
          }}>Распределение по подразделениям</Typography>
          <Typography variant="body2" sx={{
            color: "text.secondary"
          }}>Один документ — одно подразделение. Перенос изменит каталог документа; нормативные базы подразделений раздельные.</Typography>
          {!canManage ? <Typography variant="body2" sx={{
            color: "text.secondary"
          }}>Только просмотр</Typography> : null}
          {error ? <Alert severity="error">{error}</Alert> : null}
          {catalogs.length === 0 ? <Typography variant="body2">Нет доступных подразделений</Typography> : (
            <RadioGroup aria-label={`Выбор подразделения: ${item.original_name}`} value={draftUnitId}
              onChange={(event) => setDraftUnitId(Number(event.target.value))}>
              {catalogs.map((catalog) => <FormControlLabel key={catalog.unit_id} value={catalog.unit_id}
                disabled={!canManage || disabled || isSaving} sx={{ m: 0 }}
                control={<Radio size="small" />} label={<Typography variant="body2">{catalog.name}</Typography>} />)}
            </RadioGroup>
          )}
          <Stack direction="row" spacing={1} sx={{
            justifyContent: "flex-end"
          }}>
            <Button size="small" onClick={() => setAnchor(null)} disabled={isSaving}>Закрыть</Button>
            {canManage ? <Button size="small" variant="contained" onClick={() => void save()}
              disabled={disabled || isSaving || draftUnitId === '' || draftUnitId === item.unit_id}>
              {isSaving ? 'Сохранение…' : 'Сохранить'}
            </Button> : null}
          </Stack>
        </Stack>
      </Popover>
    </>
  );
};
