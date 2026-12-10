import AddRoundedIcon from "@mui/icons-material/AddRounded";
import ArrowBackRoundedIcon from "@mui/icons-material/ArrowBackRounded";
import CloseRoundedIcon from "@mui/icons-material/CloseRounded";
import DeleteOutlineRoundedIcon from "@mui/icons-material/DeleteOutlineRounded";
import GroupAddOutlinedIcon from "@mui/icons-material/GroupAddOutlined";
import HandshakeOutlinedIcon from "@mui/icons-material/HandshakeOutlined";
import LanOutlinedIcon from "@mui/icons-material/LanOutlined";
import SearchRoundedIcon from "@mui/icons-material/SearchRounded";
import { Alert, Autocomplete, Box, Button, Card, CardContent, CircularProgress, Dialog, DialogActions, DialogContent, DialogTitle, Divider, FormControl, IconButton, InputBase, Link, MenuItem, Select, Stack, TextField, Tooltip, Typography } from "@mui/material";
import { alpha } from "@mui/material/styles";
import { useEffect, useMemo, useState } from "react";
import { useSetPageBreadcrumbActions, useSetPageBreadcrumbItems } from "@app/layouts/PageBreadcrumbActions";
import type { UnitMember, UnitNode } from "@shared/api/units";
import { ROLE } from "@shared/constants/roles";
import { MAX_CONTACT_LINK } from "@shared/constants/supportContacts";
import { ConfirmationDialog } from "@shared/components/ConfirmationDialog";
import { RequiredFieldLabel } from "@shared/components/forms/RequiredFieldLabel";
import { useToastMessageEffect } from "@shared/ui/toasts";
import { useHierarchyOverview } from "../model/useHierarchyOverview";
import { useUnitHierarchyPage } from "../model/useUnitHierarchyPage";
import { ContractorBindingsDialog } from "./ContractorBindingsDialog";
import { PeopleFlatList, PeopleTree } from "./PeopleTree";
import { UnitOrgReadonlyList } from "./UnitOrgReadonlyList";
import { UnitOrgChart } from "./UnitOrgChart";
import { UnitContractorsSection } from "./UnitContractorsSection";
import { HierarchyProfileProvider } from "./HierarchyProfileProvider";
import { hierarchyCanvasBackground, hierarchyPageColors, outlinedIconButtonSx, sectionCardSx } from "./unitHierarchyStyles";

const memberOptionLabel = (option: Pick<UnitMember, 'full_name' | 'user_id'>) => (
  option.full_name ? `${option.full_name} (${option.user_id})` : option.user_id
);

type UnitFormDialogProps = {
  isSaving: boolean;
  mode: 'create-root' | 'create-child' | 'edit';
  open: boolean;
  parentOptions: Array<{ unitId: number; label: string }>;
  unit: UnitNode | null;
  onClose: () => void;
  onSubmit: (payload: { name: string; parentUnitId?: number | null }) => Promise<void>;
};

const UnitFormDialog = ({
  isSaving,
  mode,
  open,
  parentOptions,
  unit,
  onClose,
  onSubmit,
}: UnitFormDialogProps) => {
  const [name, setName] = useState('');
  const [parentUnitId, setParentUnitId] = useState<number | null>(null);

  useEffect(() => {
    if (!open) {
      return;
    }
    setName(unit?.name ?? '');
    setParentUnitId(unit?.id_parent ?? null);
  }, [open, unit]);

  const title = mode === 'create-root'
    ? 'Создать подразделение'
    : mode === 'create-child'
      ? 'Создать дочернее объединение'
      : 'Изменить подразделение';

  const selectedParentOption = parentOptions.find((option) => option.unitId === parentUnitId) ?? null;

  return (
    <Dialog open={open} onClose={onClose} maxWidth="sm" fullWidth>
      <DialogTitle>{title}</DialogTitle>
      <DialogContent dividers>
        <Stack spacing={2}>
          <TextField
            autoFocus
            fullWidth
            label={<RequiredFieldLabel label="Название" isValid={Boolean(name.trim())} />}
            value={name}
            onChange={(event) => setName(event.target.value)}
            slotProps={{
              htmlInput: { 'aria-required': true }
            }}
          />
          {mode === 'edit' && unit?.id_parent !== null ? (
            <Autocomplete
              options={parentOptions}
              value={selectedParentOption}
              onChange={(_event, value) => setParentUnitId(value?.unitId ?? null)}
              getOptionLabel={(option) => option.label}
              isOptionEqualToValue={(option, value) => option.unitId === value.unitId}
              renderInput={(params) => <TextField {...params} label="Родительское объединение" />}
            />
          ) : null}
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>Отмена</Button>
        <Button
          variant="contained"
          disabled={isSaving}
          onClick={() => {
            void onSubmit({ name, parentUnitId });
          }}
        >
          {isSaving ? 'Сохраняем...' : 'Сохранить'}
        </Button>
      </DialogActions>
    </Dialog>
  );
};

const UnitStatTile = ({
  color,
  label,
  value,
}: {
  color: string;
  label: string;
  value: number;
}) => (
  <Box
    sx={{
      display: 'flex',
      alignItems: 'baseline',
      gap: 0.5,
      borderRadius: 1.5,
      border: `1px solid ${alpha(color, 0.22)}`,
      backgroundColor: alpha(color, 0.06),
      px: 0.9,
      py: 0.35,
    }}
  >
    <Typography sx={{ fontSize: 14, fontWeight: 600, lineHeight: 1, color }}>
      {value}
    </Typography>
    <Typography sx={{ fontSize: 12, fontWeight: 600, lineHeight: 1, color: hierarchyPageColors.textSecondary, whiteSpace: 'nowrap' }}>
      {label}
    </Typography>
  </Box>
);

const UnitStatRow = ({
  childrenCount,
  staffCount,
}: {
  childrenCount?: number | undefined;
  staffCount: number;
}) => (
  <Stack
    direction="row"
    spacing={0.7}
    useFlexGap
    sx={{
      flexWrap: "wrap",
      minWidth: 0
    }}>
    <UnitStatTile color={hierarchyPageColors.softTeal} label="Сотрудники" value={staffCount} />
    {childrenCount !== undefined ? (
      <UnitStatTile color={hierarchyPageColors.softBlue} label="Группы" value={childrenCount} />
    ) : null}
  </Stack>
);

const InlineUnitNameField = ({
  canEdit,
  isSaving,
  onSubmit,
  unit,
}: {
  canEdit: boolean;
  isSaving: boolean;
  onSubmit: (unit: UnitNode, nextName: string) => Promise<void>;
  unit: UnitNode;
}) => {
  const [draft, setDraft] = useState(unit.name);
  const unitNameLabel = unit.id_parent === null ? 'Название подразделения' : 'Название группы';

  useEffect(() => {
    setDraft(unit.name);
  }, [unit.name, unit.unit_id]);

  const commit = async () => {
    const normalized = draft.trim();
    if (!normalized) {
      setDraft(unit.name);
      return;
    }
    if (normalized === unit.name) {
      return;
    }
    await onSubmit(unit, normalized);
  };

  if (!canEdit) {
    return (
      <Typography sx={{ fontSize: { xs: 18, md: 20 }, fontWeight: 600, lineHeight: 1.2, overflowWrap: 'anywhere' }}>
        {unit.name}
      </Typography>
    );
  }

  return (
    <Box
      sx={{
        display: 'flex',
        alignItems: 'center',
        gap: 1,
        minHeight: { xs: 42, md: 46 },
        px: { xs: 1.1, md: 1.25 },
        borderRadius: 2,
        border: `1px solid ${alpha(hierarchyPageColors.canvasBorder, 0.9)}`,
        backgroundColor: '#ffffff',
        '&:focus-within': {
          borderColor: hierarchyPageColors.softBlue,
        },
      }}
    >
      <InputBase
        fullWidth
        value={draft}
        onBlur={() => {
          void commit();
        }}
        onChange={(event) => setDraft(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Enter') {
            event.preventDefault();
            void commit();
            event.currentTarget.blur();
          }
          if (event.key === 'Escape') {
            setDraft(unit.name);
            event.currentTarget.blur();
          }
        }}
        placeholder={unitNameLabel}
        inputProps={{ 'aria-label': `${unitNameLabel} ${unit.name}` }}
        sx={{
          flex: 1,
          minWidth: 0,
          color: hierarchyPageColors.textPrimary,
          '& .MuiInputBase-input': {
            px: 0,
            py: 0,
            fontSize: { xs: 18, md: 20 },
            fontWeight: 600,
            lineHeight: 1.2,
            letterSpacing: '-0.015em',
          },
          '& .MuiInputBase-input::placeholder': {
            color: alpha(hierarchyPageColors.textSecondary, 0.82),
            opacity: 1,
          },
        }}
      />
      {isSaving ? <CircularProgress size={15} sx={{ flexShrink: 0, color: hierarchyPageColors.softBlue }} /> : null}
    </Box>
  );
};

export const UnitHierarchyPageView = () => {
  const {
    departments,
    isLoading,
    error,
    setSelectedDepartmentId,
    setSelectedEditorUnitId,
    editorRootUnit,
    isSuperadmin,
    canCreateRootUnit,
    canViewUnassignedUsers,
    activeUnitDetails,
    activeUnitPathLabel,
    setActiveUnitDetailsId,
    unitDialogState,
    isSavingUnit,
    editableParentOptions,
    openCreateRootDialog,
    openCreateChildDialog,
    closeUnitDialog,
    submitUnit,
    memberDialogState,
    setMemberDialogState,
    availableUsers,
    isLoadingUsers,
    isSavingMember,
    openMemberDialog,
    closeMemberDialog,
    submitMember,
    removeMemberFromUnit,
    removeMemberState,
    isRemovingMember,
    closeRemoveMemberDialog,
    confirmRemoveMember,
    contractorDialogUnit,
    openContractorDialog,
    closeContractorDialog,
    moveMemberState,
    moveUnitOptions,
    setMoveMemberState,
    isMovingMember,
    openMoveMemberDialog,
    closeMoveMemberDialog,
    submitMoveMember,
    isSavingUnitNameId,
    submitUnitName,
    deleteDialogState,
    isDeletingUnit,
    openDeleteDialog,
    closeDeleteDialog,
    confirmDeleteUnit,
    findRootUnitForUnit,
    loadTree,
    unassignedUsers,
    unassignedUsersError,
    loadUnassignedUsers,
    isLoadingUnassignedUsers,
    assignMemberState,
    isAssigningMember,
    assignUnitOptions,
    openAssignMemberDialog,
    closeAssignMemberDialog,
    submitAssignMember,
    setAssignMemberState,
  } = useUnitHierarchyPage();

  const {
    departmentScope, setDepartmentScope, scopedDepartment, scopedDepartments,
    searchQuery, setSearchQuery, normalizedQuery, graphTree, index,
    toggleUnit, staffCount, unassignedMembers,
  } = useHierarchyOverview(departments, unassignedUsers ?? []);
  const [editorViewMode, setEditorViewMode] = useState<'schema' | 'list'>('schema');
  const departmentOptions = useMemo(
    () => [
      { unitId: 'all', label: 'Все подразделения' },
      ...departments.map((department) => ({ unitId: String(department.unit_id), label: department.name })),
    ],
    [departments],
  );

  const selectedUser = availableUsers.find((user) => user.user_id === memberDialogState.selectedUserId) ?? null;
  const selectedMoveTarget = moveUnitOptions.find((option) => option.unitId === moveMemberState?.targetUnitId) ?? null;
  const selectedAssignTarget = assignUnitOptions.find((option) => option.unitId === assignMemberState?.targetUnitId) ?? null;

  const detailStaff = useMemo(
    () => (activeUnitDetails?.members ?? []).filter((member) => member.role_id !== ROLE.CONTRACTOR),
    [activeUnitDetails]
  );
  const detailContractors = useMemo(
    () => (activeUnitDetails?.members ?? []).filter((member) => member.role_id === ROLE.CONTRACTOR),
    [activeUnitDetails]
  );

  const editorDepartment = editorRootUnit ? findRootUnitForUnit(editorRootUnit.unit_id) : null;
  const isEditorOpen = Boolean(editorRootUnit);
  const canEditActiveUnit = Boolean(activeUnitDetails?.actions.canUpdate);

  useToastMessageEffect({ message: error });

  const openUnitEditor = (unit: UnitNode) => {
    setEditorViewMode('schema');
    setSelectedEditorUnitId(unit.unit_id);
    setActiveUnitDetailsId(unit.unit_id);
  };

  const closeUnitEditor = () => {
    setSelectedEditorUnitId(null);
    setActiveUnitDetailsId(null);
    setEditorViewMode('schema');
  };

  const breadcrumbActions = useMemo(() => {
    if (isLoading || error) {
      return null;
    }

    return (
      <Stack
        direction={{ xs: 'column', md: 'row' }}
        spacing={1}
        sx={{
          alignItems: { xs: 'stretch', md: 'center' },
          width: { xs: '100%', md: 'auto' },
          flex: { md: 1 },
          justifyContent: 'flex-end'
        }}>
        <Box
          sx={{
            display: 'flex',
            alignItems: 'center',
            width: { xs: '100%', md: 'auto' },
            flex: { md: '1 1 auto' },
            minWidth: { md: 320 },
            maxWidth: { md: 560 },
            minHeight: 44,
            borderRadius: 1.5,
            border: `1px solid ${alpha(hierarchyPageColors.canvasBorder, 0.95)}`,
            backgroundColor: alpha('#ffffff', 0.96),
            boxShadow: '0 1px 2px rgba(15, 23, 42, 0.03)',
            px: 1,
          }}
        >
          <FormControl variant="standard" sx={{ minWidth: { xs: 120, sm: 170 }, maxWidth: { xs: 150, sm: 200 }, flexShrink: 0 }}>
            <Select
              disableUnderline
              value={departmentScope === 'all' ? 'all' : String(departmentScope)}
              onChange={(event) => {
                const nextValue = event.target.value;
                if (nextValue === 'all') {
                  setDepartmentScope('all');
                  return;
                }
                const nextDepartmentId = Number(nextValue);
                setDepartmentScope(nextDepartmentId);
                setSelectedDepartmentId(nextDepartmentId);
              }}
              displayEmpty
              inputProps={{ 'aria-label': 'Подразделение для просмотра' }}
              sx={{
                minHeight: 40,
                fontSize: 14,
                fontWeight: 600,
                color: hierarchyPageColors.textPrimary,
                '& .MuiSelect-select': {
                  display: 'flex',
                  alignItems: 'center',
                  py: 0,
                  pl: 0,
                  pr: 3.25,
                },
              }}
            >
              {departmentOptions.map((option) => (
                <MenuItem key={option.unitId} value={String(option.unitId)}>
                  {option.label}
                </MenuItem>
              ))}
            </Select>
          </FormControl>

          <Divider orientation="vertical" flexItem sx={{ mx: 1, my: 0.75 }} />

          <SearchRoundedIcon sx={{ mr: 0.85, color: hierarchyPageColors.textSecondary, flexShrink: 0 }} />

          <InputBase
            fullWidth
            value={searchQuery}
            onChange={(event) => setSearchQuery(event.target.value)}
            placeholder="Поиск по подразделению, группе, сотруднику или контрагенту"
            inputProps={{ 'aria-label': 'Поиск по иерархии' }}
            sx={{
              flex: 1,
              minWidth: 0,
              fontSize: 14,
              color: hierarchyPageColors.textPrimary,
            }}
          />
        </Box>

        {canCreateRootUnit ? (
          <Button
            variant="contained"
            startIcon={<AddRoundedIcon />}
            onClick={openCreateRootDialog}
            sx={{
              minHeight: 44,
              borderRadius: 1.5,
              flexShrink: 0,
              px: 2,
              fontSize: 14,
              fontWeight: 600,
              whiteSpace: 'nowrap',
            }}
          >
            Новое подразделение
          </Button>
        ) : null}
      </Stack>
    );
  }, [
    canCreateRootUnit,
    departmentOptions,
    departmentScope,
    error,
    isLoading,
    openCreateRootDialog,
    searchQuery,
    setDepartmentScope,
    setSearchQuery,
    setSelectedDepartmentId,
  ]);

  const breadcrumbItems = useMemo(
    () => (scopedDepartment
      ? [
          {
            key: 'hierarchy-root',
            label: 'Иерархия',
            onClick: () => setDepartmentScope('all'),
          },
          {
            key: `hierarchy-department-${scopedDepartment.unit_id}`,
            label: scopedDepartment.name,
          },
        ]
      : []),
    [scopedDepartment]
  );

  useSetPageBreadcrumbActions(breadcrumbActions);
  useSetPageBreadcrumbItems(breadcrumbItems);

  if (isLoading) {
    return (
      <Box sx={{ minHeight: 360, display: 'grid', placeItems: 'center' }}>
        <CircularProgress />
      </Box>
    );
  }

  if (error) {
    return (
      <Card variant="outlined" sx={sectionCardSx}>
        <CardContent>
          <Stack spacing={1.5} sx={{
            alignItems: "flex-start"
          }}>
            <Typography variant="body2" sx={{
              color: "text.secondary"
            }}>
              Не удалось загрузить иерархию подразделений.
            </Typography>
            <Button variant="outlined" onClick={() => void loadTree()}>
              Повторить
            </Button>
          </Stack>
        </CardContent>
      </Card>
    );
  }

  return (
    <HierarchyProfileProvider>
      <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.5, pb: 1 }}>
        <Card variant="outlined" sx={sectionCardSx}>
          <CardContent sx={{ p: { xs: 1.25, md: 2 }, '&:last-child': { pb: { xs: 1.25, md: 2 } } }}>
            <Stack spacing={2}>
              <Stack
                direction={{ xs: 'column', sm: 'row' }}
                spacing={1.5}
                sx={{
                  justifyContent: "space-between",
                  alignItems: { sm: 'center' }
                }}>
                <Box sx={{ minWidth: 0 }}>
                  {scopedDepartment ? (
                    <InlineUnitNameField canEdit={scopedDepartment.actions.canUpdate}
                      isSaving={isSavingUnitNameId === scopedDepartment.unit_id}
                      onSubmit={submitUnitName} unit={scopedDepartment} />
                  ) : <Typography component="h2" sx={{ fontSize: 20, fontWeight: 600 }}>Все подразделения</Typography>}
                  <Stack
                    direction="row"
                    spacing={0.75}
                    useFlexGap
                    sx={{
                      flexWrap: "wrap",
                      mt: 1
                    }}>
                    <UnitStatTile color={hierarchyPageColors.softTeal} label="Подразделения" value={scopedDepartments.length} />
                    <UnitStatTile color={hierarchyPageColors.softBlue} label="В структуре" value={staffCount} />
                    {canViewUnassignedUsers && !isLoadingUnassignedUsers && !unassignedUsersError ? (
                      <UnitStatTile color={hierarchyPageColors.softPink} label="Не распределены" value={(unassignedUsers ?? []).length} />
                    ) : null}
                  </Stack>
                </Box>
                {scopedDepartment?.actions.canManageContractors ? (
                  <Button variant="outlined" startIcon={<HandshakeOutlinedIcon />}
                    aria-label={`Открыть контрагентов объединения ${scopedDepartment.name}`}
                    onClick={() => openContractorDialog(scopedDepartment)}>Контрагенты</Button>
                ) : null}
              </Stack>
              <Divider />
              {departments.length === 0 ? (
                <Typography variant="body2" sx={{
                  color: "text.secondary"
                }}>
                  {isSuperadmin
                    ? canCreateRootUnit ? 'Пока нет подразделений. Создайте первое корневое подразделение.' : 'Пока нет подразделений.'
                    : 'Вас пока не назначили ни в одно действующее подразделение. Обратитесь к администратору для назначения — после этого станет доступна схема иерархии.'}
                </Typography>
              ) : graphTree.length === 0 ? (
                <Stack spacing={1} sx={{
                  alignItems: "flex-start"
                }}>
                  <Typography sx={{ fontSize: 14, fontWeight: 600 }}>В структуре ничего не найдено</Typography>
                  <Typography variant="body2" sx={{
                    color: "text.secondary"
                  }}>Измените поиск или выберите другое подразделение.</Typography>
                  <Button variant="outlined" onClick={() => setSearchQuery('')}>Сбросить поиск</Button>
                </Stack>
              ) : (
                <>
                  <UnitOrgChart tree={graphTree} overviewIndex={index}
                    expandContractors={Boolean(normalizedQuery)}
                    onToggleUnit={normalizedQuery ? undefined : toggleUnit}
                    showPrimaryActions={false}
                    onDelete={openDeleteDialog} onOpenUnitDetails={openUnitEditor} />
                  <Typography variant="caption" sx={{
                    color: "text.secondary"
                  }}>
                    Линии показывают вложенность объединений. Нажмите на название, чтобы открыть состав и доступные действия.
                  </Typography>
                </>
              )}
              {canViewUnassignedUsers ? (
                <>
                  <Divider />
                  <Box component="section" aria-label="Нераспределённые сотрудники">
                    <Stack spacing={1.5}>
                      <Stack
                        direction={{ xs: 'column', sm: 'row' }}
                        spacing={1}
                        sx={{
                          alignItems: { xs: 'flex-start', sm: 'center' },
                          justifyContent: "space-between"
                        }}>
                        <Box sx={{ minWidth: 0 }}>
                          <Typography component="h2" sx={{ fontSize: 18, fontWeight: 600 }}>Нераспределённые сотрудники</Typography>
                          <Typography sx={{ fontSize: 12, color: 'text.secondary' }}>
                            Активные сотрудники без прикрепления к объединениям. Список общий для всех подразделений.
                          </Typography>
                        </Box>
                        {!isLoadingUnassignedUsers && !unassignedUsersError ? (
                          <UnitStatTile color={hierarchyPageColors.softPink} label="Сотрудники" value={unassignedMembers.length} />
                        ) : null}
                      </Stack>
                      {unassignedUsersError ? <Alert severity="error" action={<Button onClick={() => void loadUnassignedUsers()}>Повторить</Button>}>{unassignedUsersError}</Alert> : null}
                      {unassignedUsersError && unassignedMembers.length === 0 ? null : isLoadingUnassignedUsers && unassignedMembers.length === 0 ? (
                        <Stack direction="row" spacing={1} role="status" sx={{
                          alignItems: "center"
                        }}>
                          <CircularProgress size={16} /><Typography variant="body2" sx={{
                          color: "text.secondary"
                        }}>Загрузка списка...</Typography>
                        </Stack>
                      ) : (
                        <Box sx={{ maxHeight: { xs: 'none', md: 360 }, overflowY: 'auto' }}>
                          <PeopleFlatList emptyLabel={normalizedQuery ? 'По заданному поиску нераспределённых сотрудников не найдено.' : 'Все сотрудники закреплены за подразделениями.'}
                            hideHeader members={unassignedMembers} title="Нераспределённые сотрудники"
                            onAssign={assignUnitOptions.length > 0 ? openAssignMemberDialog : undefined} assignActionLabel="Назначить" />
                        </Box>
                      )}
                      {unassignedMembers.length > 0 && assignUnitOptions.length === 0 ? (
                        <Typography variant="body2" sx={{
                          color: "text.secondary"
                        }}>Нет доступных объединений для назначения.</Typography>
                      ) : null}
                    </Stack>
                  </Box>
                </>
              ) : null}
            </Stack>
          </CardContent>
        </Card>

        <Dialog fullScreen open={isEditorOpen} onClose={closeUnitEditor}>
          {editorRootUnit ? (
            <>
              <DialogTitle sx={{ p: 0 }}>
                <Box
                  sx={{
                    px: { xs: 1.25, md: 2 },
                    py: 1.2,
                    borderBottom: `1px solid ${alpha(hierarchyPageColors.canvasBorder, 0.95)}`,
                    backgroundImage: hierarchyCanvasBackground,
                  }}
                >
                  <Stack
                    direction={{ xs: 'column', md: 'row' }}
                    spacing={1}
                    sx={{
                      justifyContent: "space-between",
                      alignItems: { md: 'center' }
                    }}>
                    <Stack
                      direction="row"
                      spacing={1}
                      sx={{
                        alignItems: "center",
                        minWidth: 0
                      }}>
                      <Tooltip title="Закрыть окно">
                        <IconButton onClick={closeUnitEditor} aria-label="Закрыть редактор" sx={{ flexShrink: 0 }}>
                          <ArrowBackRoundedIcon />
                        </IconButton>
                      </Tooltip>
                      <Box sx={{ minWidth: 0 }}>
                        <Typography variant="caption" sx={{ color: hierarchyPageColors.textSecondary, fontWeight: 600 }} noWrap>
                          Подразделение {editorDepartment?.name ?? 'Без названия'}
                        </Typography>
                        <Typography sx={{ fontSize: { xs: 18, md: 20 }, fontWeight: 600, lineHeight: 1.2, overflowWrap: 'anywhere' }}>
                          {editorRootUnit.name}
                        </Typography>
                      </Box>
                    </Stack>

                    <Stack direction="row" spacing={0.75} sx={{
                      alignItems: "center"
                    }}>
                      <Button
                        size="small"
                        variant={editorViewMode === 'schema' ? 'contained' : 'outlined'}
                        startIcon={<LanOutlinedIcon sx={{ fontSize: 16 }} />}
                        onClick={() => setEditorViewMode('schema')}
                        sx={{ minHeight: 36 }}
                      >
                        Схема
                      </Button>
                      <Button
                        size="small"
                        variant={editorViewMode === 'list' ? 'contained' : 'outlined'}
                        onClick={() => setEditorViewMode('list')}
                        sx={{ minHeight: 36 }}
                      >
                        Список
                      </Button>
                      <Tooltip title="Закрыть окно">
                        <IconButton onClick={closeUnitEditor} aria-label="Закрыть окно редактора">
                          <CloseRoundedIcon />
                        </IconButton>
                      </Tooltip>
                    </Stack>
                  </Stack>
                </Box>
              </DialogTitle>

              <DialogContent sx={{ p: { xs: 1.25, md: 2 }, backgroundColor: alpha(hierarchyPageColors.canvas, 0.4) }}>
                <Box sx={{ display: 'grid', gap: 1.6, gridTemplateColumns: { xs: '1fr', lg: 'minmax(0, 1fr) minmax(0, 360px)' }, mt: 1 }}>
                  <Box sx={{ minWidth: 0 }}>
                    {editorViewMode === 'schema' ? (
                      <UnitOrgChart
                        fillHeight
                        tree={[editorRootUnit]}
                        onDelete={openDeleteDialog}
                        onOpenCreateChildDialog={openCreateChildDialog}
                        onMoveMember={(unit, member) => openMoveMemberDialog(unit, member)}
                        onOpenMemberDialog={openMemberDialog}
                        onOpenUnitDetails={(unit) => setActiveUnitDetailsId(unit.unit_id)}
                        onRemoveMember={(unit, member) => {
                          void removeMemberFromUnit(unit, member);
                        }}
                      />
                    ) : (
                      <Card variant="outlined" sx={{ ...sectionCardSx, p: 1.25 }}>
                        <UnitOrgReadonlyList units={[editorRootUnit]} />
                      </Card>
                    )}
                  </Box>

                  <Card
                    variant="outlined"
                    sx={{
                      ...sectionCardSx,
                      alignSelf: 'start',
                      position: { lg: 'sticky' },
                      top: { lg: 16 },
                    }}
                  >
                    <CardContent sx={{ p: 1.5, '&:last-child': { pb: 1.5 } }}>
                      {activeUnitDetails ? (
                        <Stack spacing={1.35} sx={{ minWidth: 0 }}>
                          <Stack spacing={0.8} sx={{ minWidth: 0 }}>
                            <Stack
                              direction="row"
                              spacing={1}
                              sx={{
                                justifyContent: "space-between",
                                alignItems: "center"
                              }}>
                              <Box sx={{ minWidth: 0, flex: 1 }}>
                                <InlineUnitNameField
                                  canEdit={canEditActiveUnit}
                                  isSaving={isSavingUnitNameId === activeUnitDetails.unit_id}
                                  onSubmit={submitUnitName}
                                  unit={activeUnitDetails}
                                />
                              </Box>
                              {activeUnitDetails.actions.canDelete ? (
                                <Tooltip title="Удалить">
                                  <IconButton
                                    size="small"
                                    onClick={() => openDeleteDialog(activeUnitDetails)}
                                    aria-label={`Удалить ${activeUnitDetails.name}`}
                                    sx={{ ...outlinedIconButtonSx, flexShrink: 0 }}
                                  >
                                    <DeleteOutlineRoundedIcon sx={{ fontSize: 18 }} />
                                  </IconButton>
                                </Tooltip>
                              ) : null}
                            </Stack>
                            <Typography
                              variant="body2"
                              sx={{
                                color: "text.secondary",
                                overflowWrap: 'anywhere'
                              }}>
                              {activeUnitPathLabel}
                            </Typography>
                          </Stack>

                          <UnitStatRow
                            childrenCount={activeUnitDetails.children.length}
                            staffCount={detailStaff.length}
                          />

                          <Divider />

                          <PeopleTree
                            emptyLabel="В этой группе пока нет сотрудников."
                            headerAction={activeUnitDetails.actions.canManageMembers ? (
                              <Tooltip title="Добавить сотрудника">
                                <IconButton
                                  size="small"
                                  onClick={() => openMemberDialog(activeUnitDetails)}
                                  aria-label={`Добавить сотрудника в ${activeUnitDetails.name}`}
                                  sx={outlinedIconButtonSx}
                                >
                                  <GroupAddOutlinedIcon sx={{ fontSize: 17 }} />
                                </IconButton>
                              </Tooltip>
                            ) : undefined}
                            members={detailStaff}
                            onMove={activeUnitDetails.actions.canManageMembers ? (member) => openMoveMemberDialog(activeUnitDetails, member) : undefined}
                            onRemove={activeUnitDetails.actions.canManageMembers ? (member) => {
                              void removeMemberFromUnit(activeUnitDetails, member);
                            } : undefined}
                            title="Состав"
                          />

                          <UnitContractorsSection key={activeUnitDetails.unit_id} members={detailContractors}
                            editLabel={`Редактировать контрагентов подразделения ${activeUnitDetails.name}`}
                            onEdit={activeUnitDetails.id_parent === null && activeUnitDetails.actions.canManageContractors
                              ? () => openContractorDialog(activeUnitDetails) : undefined} />
                        </Stack>
                      ) : (
                        <Typography variant="body2" sx={{
                          color: "text.secondary"
                        }}>
                          Выберите объединение на схеме, чтобы открыть состав и статистику.
                        </Typography>
                      )}
                    </CardContent>
                  </Card>
                </Box>
              </DialogContent>
            </>
          ) : null}
        </Dialog>

        {unitDialogState.mode ? (
          <UnitFormDialog
            isSaving={isSavingUnit}
            mode={unitDialogState.mode}
            open={Boolean(unitDialogState.mode)}
            parentOptions={editableParentOptions}
            unit={unitDialogState.unit}
            onClose={closeUnitDialog}
            onSubmit={submitUnit}
          />
        ) : null}

        <Dialog open={Boolean(memberDialogState.unit)} onClose={closeMemberDialog} maxWidth="sm" fullWidth>
          <DialogTitle>Добавить сотрудника в объединение</DialogTitle>
          <DialogContent dividers>
            <Autocomplete
              options={availableUsers}
              loading={isLoadingUsers}
              value={selectedUser}
              onChange={(_event, value) => {
                setMemberDialogState((current) => ({ ...current, selectedUserId: value?.user_id ?? '', search: value ? memberOptionLabel(value) : '' }));
              }}
              inputValue={memberDialogState.search}
              onInputChange={(_event, value, reason) => {
                if (reason === 'input' || reason === 'clear') {
                  setMemberDialogState((current) => ({ ...current, search: value, selectedUserId: '' }));
                }
              }}
              getOptionLabel={memberOptionLabel}
              isOptionEqualToValue={(option, value) => option.user_id === value.user_id}
              renderInput={(params) => (
                <TextField
                  {...params}
                  label={<RequiredFieldLabel label="Сотрудник" isValid={Boolean(memberDialogState.selectedUserId)} />}
                  placeholder="Начните вводить имя или логин"
                  slotProps={{
                    ...params.slotProps,
                    htmlInput: { ...params.slotProps.htmlInput, 'aria-required': true }
                  }}
                />
              )}
              noOptionsText={isLoadingUsers ? 'Загружаем сотрудников...' : 'Сотрудники не найдены'}
              loadingText="Загружаем сотрудников..."
            />
          </DialogContent>
          <DialogActions>
            <Button onClick={closeMemberDialog}>Отмена</Button>
            <Button variant="contained" disabled={isSavingMember || !memberDialogState.selectedUserId} onClick={() => void submitMember()}>
              {isSavingMember ? 'Добавляем...' : 'Добавить'}
            </Button>
          </DialogActions>
        </Dialog>

        <ContractorBindingsDialog
          open={Boolean(contractorDialogUnit)}
          departmentName={contractorDialogUnit?.name}
          onClose={closeContractorDialog}
          onSaved={loadTree}
        />

        <Dialog open={Boolean(moveMemberState)} onClose={closeMoveMemberDialog} maxWidth="sm" fullWidth>
          <DialogTitle>Перенести сотрудника в другое объединение</DialogTitle>
          <DialogContent dividers>
            <Autocomplete
              options={moveUnitOptions}
              value={selectedMoveTarget}
              onChange={(_event, value) => {
                setMoveMemberState((current) => current ? { ...current, targetUnitId: value?.unitId ?? null } : current);
              }}
              getOptionLabel={(option) => option.label}
              isOptionEqualToValue={(option, value) => option.unitId === value.unitId}
              renderInput={(params) => <TextField {...params} label="Целевое объединение" />}
            />
          </DialogContent>
          <DialogActions>
            <Button onClick={closeMoveMemberDialog}>Отмена</Button>
            <Button variant="contained" disabled={isMovingMember || !moveMemberState?.targetUnitId} onClick={() => void submitMoveMember()}>
              {isMovingMember ? 'Переносим...' : 'Перенести'}
            </Button>
          </DialogActions>
        </Dialog>

        <Dialog open={Boolean(assignMemberState)} onClose={closeAssignMemberDialog} maxWidth="sm" fullWidth>
          <DialogTitle>
            {assignMemberState?.user.full_name?.trim()
              ? `Определить сотрудника «${assignMemberState.user.full_name}» в объединение`
              : 'Определить сотрудника в объединение'}
          </DialogTitle>
          <DialogContent dividers>
            <Autocomplete
              options={assignUnitOptions}
              value={selectedAssignTarget}
              onChange={(_event, value) => {
                setAssignMemberState((current) => current ? { ...current, targetUnitId: value?.unitId ?? null } : current);
              }}
              getOptionLabel={(option) => option.label}
              isOptionEqualToValue={(option, value) => option.unitId === value.unitId}
              renderInput={(params) => (
                <TextField {...params} label="Объединение" placeholder="Выберите объединение" />
              )}
            />
          </DialogContent>
          <DialogActions>
            <Button onClick={closeAssignMemberDialog}>Отмена</Button>
            <Button variant="contained" disabled={isAssigningMember || !assignMemberState?.targetUnitId} onClick={() => void submitAssignMember()}>
              {isAssigningMember ? 'Определяем...' : 'Определить'}
            </Button>
          </DialogActions>
        </Dialog>

        <ConfirmationDialog
          open={Boolean(removeMemberState)}
          title="Открепление сотрудника"
          onCancel={closeRemoveMemberDialog}
          onConfirm={confirmRemoveMember}
          isPending={isRemovingMember}
          confirmLabel="Открепить" pendingLabel="Открепляем..." color="error"
          description={<>Открепить сотрудника «{removeMemberState?.member.full_name || removeMemberState?.member.user_id}»
            {' '}от объединения «{removeMemberState?.unit.name}»? Учётная запись и назначения в других объединениях сохранятся.</>}
        >
            <Alert id="remove-unit-member-warning" severity="warning" sx={{ mt: 2 }}>
              После открепления вы не сможете прикрепить сотрудника снова. Для повторного прикрепления обратитесь к{' '}
              <Link href={MAX_CONTACT_LINK} target="_blank" rel="noopener noreferrer">ответственному в MAX</Link>.
            </Alert>
        </ConfirmationDialog>

        <ConfirmationDialog open={Boolean(deleteDialogState)} title="Удаление объединения" maxWidth="lg"
          onCancel={closeDeleteDialog} onConfirm={confirmDeleteUnit} isPending={isDeletingUnit}
          confirmLabel="Удалить" pendingLabel="Удаляем..." color="error">
            {deleteDialogState ? (
              <Stack spacing={1.4}>
                <Alert severity={deleteDialogState.willReassign ? 'warning' : 'info'} variant="outlined">
                  {deleteDialogState.willReassign
                    ? 'Удаление перенесет прямых сотрудников в родительское объединение и поднимет дочерние узлы на уровень выше.'
                    : 'Группа будет удалена без переноса сотрудников.'}
                </Alert>

                <Typography sx={{ fontSize: 14, fontWeight: 600 }}>{deleteDialogState.unit.name}</Typography>

                <Box>
                  <Typography sx={{ mb: 1, fontSize: 14, fontWeight: 600 }}>Предпросмотр новой иерархии</Typography>
                  <UnitOrgChart
                    tree={deleteDialogState.previewTree}
                    onDelete={() => {}}
                    showPrimaryActions={false}
                    showZoomControls={false}
                  />
                </Box>
              </Stack>
            ) : null}
        </ConfirmationDialog>
      </Box>
    </HierarchyProfileProvider>
  );
};
