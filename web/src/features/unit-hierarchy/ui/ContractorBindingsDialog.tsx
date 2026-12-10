import CloseRoundedIcon from '@mui/icons-material/CloseRounded';
import SearchRoundedIcon from '@mui/icons-material/SearchRounded';
import {
  Box,
  Button,
  Checkbox,
  CircularProgress,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  FormControlLabel,
  FormGroup,
  IconButton,
  InputAdornment,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  TablePagination,
  TextField,
  Tooltip,
  Typography,
} from '@mui/material';
import { alpha } from '@mui/material/styles';
import { useEffect, useState } from 'react';
import {
  listContractorsTable,
  type ContractorListItem,
} from '@shared/api/contractors/listContractors';
import { updateContractorRootUnits } from '@shared/api/contractors/updateContractorRootUnits';
import { useSystemToasts, useToastMessageEffect } from '@shared/ui/toasts';
import { hierarchyPageColors } from './unitHierarchyStyles';

const CONTRACTOR_FETCH_LIMIT = 100;

type DraftsById = Record<string, Record<number, boolean>>;

type ContractorBindingsDialogProps = {
  open: boolean;
  departmentName?: string | undefined;
  onClose: () => void;
  onSaved: () => Promise<void> | void;
};

const buildDrafts = (rows: ContractorListItem[]): DraftsById =>
  Object.fromEntries(
    rows.map((row) => [
      row.userId,
      Object.fromEntries((row.rootUnits?.items ?? []).map((item) => [item.unitId, item.isBound])),
    ]),
  );

const buildContractorLabel = (row: ContractorListItem) => {
  const company = row.companyName?.trim();
  const fullName = row.fullName?.trim();
  return { login: row.userId, fullName: fullName || null, company: company || null };
};

export const ContractorBindingsDialog = ({
  open,
  departmentName,
  onClose,
  onSaved,
}: ContractorBindingsDialogProps) => {
  const { showSystemToast, showErrorToast } = useSystemToasts();
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [rows, setRows] = useState<ContractorListItem[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [draftsById, setDraftsById] = useState<DraftsById>({});
  const [savingId, setSavingId] = useState<string | null>(null);
  const [isSavingAll, setIsSavingAll] = useState(false);
  const [page, setPage] = useState(0);
  const [total, setTotal] = useState(0);

  useToastMessageEffect({ message: error });

  useEffect(() => {
    const handle = setTimeout(() => setDebouncedSearch(search.trim()), 300);
    return () => clearTimeout(handle);
  }, [search]);

  useEffect(() => {
    if (!open) {
      setSearch('');
      setDebouncedSearch('');
      setRows([]);
      setDraftsById({});
      setError(null);
      setSavingId(null);
      setIsSavingAll(false);
      setPage(0);
      setTotal(0);
    }
  }, [open]);

  useEffect(() => {
    if (!open) {
      return;
    }

    let cancelled = false;
    setIsLoading(true);
    setError(null);

    const loadRows = listContractorsTable({
      search: debouncedSearch || undefined, limit: CONTRACTOR_FETCH_LIMIT,
      offset: page * CONTRACTOR_FETCH_LIMIT, forUnitBindings: true,
    });

    void loadRows
      .then((result) => {
        if (cancelled) {
          return;
        }
        setRows(result.items);
        setTotal(result.total);
        setDraftsById(buildDrafts(result.items));
      })
      .catch((loadError) => {
        if (cancelled) {
          return;
        }
        setRows([]);
        setError(loadError instanceof Error ? loadError.message : 'Не удалось загрузить контрагентов');
      })
      .finally(() => {
        if (!cancelled) {
          setIsLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [open, debouncedSearch, page]);

  const handleToggle = (row: ContractorListItem, unitId: number, checked: boolean) => {
    setDraftsById((prev) => ({
      ...prev,
      [row.userId]: { ...(prev[row.userId] ?? {}), [unitId]: checked },
    }));
  };

  const rowHasChanges = (row: ContractorListItem) => {
    const draft = draftsById[row.userId] ?? {};
    return (row.rootUnits?.items ?? []).some(
      (item) => item.canManage && Boolean(draft[item.unitId]) !== item.isBound,
    );
  };

  const rowCanManage = (row: ContractorListItem) =>
    Boolean(row.rootUnits?.canManage) && (row.rootUnits?.items ?? []).some((item) => item.canManage);

  const persistRow = async (row: ContractorListItem) => {
    const draft = draftsById[row.userId] ?? {};
    const manageableBoundIds = (row.rootUnits?.items ?? [])
      .filter((item) => item.canManage && Boolean(draft[item.unitId]))
      .map((item) => item.unitId);

    const updated = await updateContractorRootUnits(row.userId, manageableBoundIds);
    setRows((prev) => prev.map((item) => (item.userId === row.userId ? { ...item, rootUnits: updated } : item)));
    setDraftsById((prev) => ({
      ...prev,
      [row.userId]: Object.fromEntries(updated.items.map((item) => [item.unitId, item.isBound])),
    }));
  };

  const handleSaveRow = async (row: ContractorListItem) => {
    try {
      setSavingId(row.userId);
      await persistRow(row);
      showSystemToast({ severity: 'success', message: 'Привязки к подразделениям сохранены.' });
      await onSaved();
    } catch (saveError) {
      showErrorToast(saveError instanceof Error ? saveError.message : 'Не удалось сохранить привязки');
    } finally {
      setSavingId(null);
    }
  };

  const changedRows = rows.filter(rowHasChanges);

  const handleSaveAll = async () => {
    if (changedRows.length === 0) {
      return;
    }

    try {
      setIsSavingAll(true);
      let savedCount = 0;
      for (const row of changedRows) {
        await persistRow(row);
        savedCount += 1;
      }
      showSystemToast({
        severity: 'success',
        message: `Сохранены привязки для контрагентов: ${savedCount}.`,
      });
      await onSaved();
    } catch (saveError) {
      showErrorToast(saveError instanceof Error ? saveError.message : 'Не удалось сохранить привязки');
    } finally {
      setIsSavingAll(false);
    }
  };

  return (
    <Dialog open={open} onClose={onClose} maxWidth="md" fullWidth aria-labelledby="contractor-bindings-dialog-title"
      aria-describedby="contractor-bindings-dialog-description">
      <DialogTitle id="contractor-bindings-dialog-heading" sx={{ pr: 6 }}>
        <Stack spacing={0.25}>
          <Typography id="contractor-bindings-dialog-title" component="span" sx={{ fontSize: 18, fontWeight: 700 }}>
            Контрагенты и подразделения
          </Typography>
          <Typography id="contractor-bindings-dialog-description" variant="caption" sx={{
            color: "text.secondary"
          }}>
            {departmentName
              ? `Отметьте подразделения, к которым привязан контрагент (контекст: «${departmentName}»).`
              : 'Отметьте подразделения, к которым привязан контрагент.'}
          </Typography>
        </Stack>
        <Tooltip title="Закрыть">
          <IconButton onClick={onClose} aria-label="Закрыть" sx={{ position: 'absolute', top: 8, right: 8 }}>
            <CloseRoundedIcon />
          </IconButton>
        </Tooltip>
      </DialogTitle>
      <DialogContent dividers>
        <Stack spacing={1.5}>
          <TextField
            fullWidth
            size="small"
            value={search}
            disabled={changedRows.length > 0 || savingId !== null || isSavingAll}
            onChange={(event) => { setSearch(event.target.value); setPage(0); }}
            placeholder="Поиск по логину, ФИО, компании, e-mail"
            slotProps={{
              input: {
                startAdornment: (
                  <InputAdornment position="start">
                    <SearchRoundedIcon fontSize="small" />
                  </InputAdornment>
                ),
              }
            }}
          />
          <Typography variant="body2" sx={{
            color: "text.secondary"
          }}>
            После сохранения обновится состав контрагентов подразделения.
            Сотрудники подразделения получат уведомление.
          </Typography>
          {isLoading ? (
            <Box sx={{ display: 'grid', placeItems: 'center', minHeight: 160 }}>
              <CircularProgress />
            </Box>
          ) : rows.length === 0 ? (
            <Box sx={{ py: 3, textAlign: 'center' }}>
              <Typography variant="body2" sx={{
                color: "text.secondary"
              }}>
                Контрагенты не найдены.
              </Typography>
            </Box>
          ) : (
            <TableContainer sx={{ maxHeight: '60vh' }}>
              <Table stickyHeader size="small">
                <TableHead>
                  <TableRow>
                    <TableCell sx={{ fontWeight: 700, minWidth: 220 }}>Контрагент</TableCell>
                    <TableCell sx={{ fontWeight: 700, minWidth: 260 }}>Подразделения</TableCell>
                    <TableCell sx={{ fontWeight: 700, width: 130 }} align="right">
                      Действия
                    </TableCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {rows.map((row) => {
                    const { login, fullName, company } = buildContractorLabel(row);
                    const items = row.rootUnits?.items ?? [];
                    const draft = draftsById[row.userId] ?? {};
                    const canManage = rowCanManage(row);
                    const hasChanges = rowHasChanges(row);
                    const isRowSaving = savingId === row.userId || isSavingAll;

                    return (
                      <TableRow key={row.userId} hover sx={{ verticalAlign: 'top' }}>
                        <TableCell sx={{ minWidth: 220 }}>
                          <Stack spacing={0.1}>
                            <Typography sx={{ fontSize: 14, fontWeight: 700, overflowWrap: 'anywhere' }}>
                              {login}
                            </Typography>
                            <Typography variant="body2" sx={{ overflowWrap: 'anywhere' }}>
                              {fullName ?? '—'}
                            </Typography>
                            <Typography
                              variant="caption"
                              sx={{
                                color: "text.secondary",
                                overflowWrap: 'anywhere'
                              }}>
                              {company ?? 'Компания не указана'}
                            </Typography>
                          </Stack>
                        </TableCell>
                        <TableCell sx={{ minWidth: 260 }}>
                          {items.length === 0 ? (
                            <Typography variant="body2" sx={{
                              color: "text.secondary"
                            }}>
                              Нет доступных подразделений.
                            </Typography>
                          ) : (
                            <FormGroup
                              sx={{
                                display: 'grid',
                                gridTemplateColumns: { xs: '1fr', sm: 'repeat(2, minmax(0, 1fr))' },
                                columnGap: 1,
                              }}
                            >
                              {items.map((item) => (
                                <FormControlLabel
                                  key={`${row.userId}-${item.unitId}`}
                                  sx={{ m: 0 }}
                                  control={(
                                    <Checkbox
                                      size="small"
                                      checked={Boolean(draft[item.unitId])}
                                      disabled={!item.canManage || isRowSaving}
                                      onChange={(event) => handleToggle(row, item.unitId, event.target.checked)}
                                    />
                                  )}
                                  label={(
                                    <Typography variant="body2" sx={{ overflowWrap: 'anywhere' }}>
                                      {item.unitName}
                                    </Typography>
                                  )}
                                />
                              ))}
                            </FormGroup>
                          )}
                        </TableCell>
                        <TableCell align="right" sx={{ width: 130 }}>
                          {canManage ? (
                            <Button
                              size="small"
                              variant="contained"
                              disabled={!hasChanges || isRowSaving}
                              onClick={() => void handleSaveRow(row)}
                              sx={{ textTransform: 'none', boxShadow: 'none', whiteSpace: 'nowrap', fontSize: (theme) => theme.typography.body2.fontSize }}
                            >
                              {isRowSaving ? 'Сохранение...' : 'Сохранить'}
                            </Button>
                          ) : (
                            <Tooltip title="Нет прав на изменение привязок">
                              <Box
                                component="span"
                                sx={{
                                  fontSize: 12,
                                  color: alpha(hierarchyPageColors.textSecondary, 0.9),
                                }}
                              >
                                Только просмотр
                              </Box>
                            </Tooltip>
                          )}
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </TableContainer>
          )}
          <TablePagination component="div" count={total} page={page} rowsPerPage={CONTRACTOR_FETCH_LIMIT}
            rowsPerPageOptions={[CONTRACTOR_FETCH_LIMIT]}
            onPageChange={(_event, nextPage) => setPage(nextPage)}
            disabled={isLoading || changedRows.length > 0 || savingId !== null || isSavingAll}
            labelDisplayedRows={({ from, to, count }) => `${from}–${to} из ${count}`}
            getItemAriaLabel={(type) => type === 'next' ? 'Следующая страница' : 'Предыдущая страница'} />
        </Stack>
      </DialogContent>
      <DialogActions sx={{ px: { xs: 2, sm: 3 }, py: 1.5, flexWrap: 'wrap', gap: 1, justifyContent: 'flex-end',
        '& > :not(style) ~ :not(style)': { ml: 0 },
        '& .MuiButton-root': { height: 44, minHeight: 44, whiteSpace: 'nowrap', fontSize: 14, px: 2 } }}>
        <Typography
          variant="caption"
          sx={{
            color: "text.secondary",
            mr: 'auto',
            flexBasis: { xs: '100%', sm: 'auto' }
          }}>
          {changedRows.length > 0 ? `Несохранённых изменений: ${changedRows.length}` : 'Нет несохранённых изменений'}
        </Typography>
        <Button onClick={onClose} disabled={isSavingAll || savingId !== null} sx={{ textTransform: 'none' }}>
          Закрыть
        </Button>
        <Button
          variant="contained"
          disabled={changedRows.length === 0 || isSavingAll || savingId !== null}
          onClick={() => void handleSaveAll()}
          sx={{ textTransform: 'none', boxShadow: 'none' }}
        >
          {isSavingAll ? 'Сохранение...' : 'Сохранить всё'}
        </Button>
      </DialogActions>
    </Dialog>
  );
};
