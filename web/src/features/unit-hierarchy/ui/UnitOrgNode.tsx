import AddRoundedIcon from '@mui/icons-material/AddRounded';
import DeleteOutlineRoundedIcon from '@mui/icons-material/DeleteOutlineRounded';
import GroupAddOutlinedIcon from '@mui/icons-material/GroupAddOutlined';
import EditOutlinedIcon from '@mui/icons-material/EditOutlined';
import {
  Box,
  Button,
  ButtonBase,
  IconButton,
  Stack,
  Tooltip,
  Typography,
} from '@mui/material';
import { alpha } from '@mui/material/styles';
import type { UnitNode } from '@shared/api/units';
import { ROLE } from '@shared/constants/roles';
import { PeopleTree } from './PeopleTree';
import { UnitContractorsSection } from './UnitContractorsSection';
import {
  connectorLineSx,
  hierarchyPageColors,
  orgNodeCardSx,
  orgNodeLayout,
  outlinedIconButtonSx,
} from './unitHierarchyStyles';
import { buildChildrenRowLayout, measureUnitSubtreeWidth } from './orgNodeLayoutUtils';
import type { UnitOverviewInfo } from '../model/unitOverview';

type UnitOrgNodeProps = {
  depth: number;
  onDelete: (unit: UnitNode) => void;
  onOpenCreateChildDialog?: ((unit: UnitNode) => void) | undefined;
  onMoveMember?: ((unit: UnitNode, member: UnitNode['members'][number]) => void) | undefined;
  onOpenMemberDialog?: ((unit: UnitNode) => void) | undefined;
  onOpenUnitDetails?: ((unit: UnitNode) => void) | undefined;
  onRemoveMember?: ((unit: UnitNode, member: UnitNode['members'][number]) => void) | undefined;
  showMembers?: boolean;
  expandContractors?: boolean;
  showPrimaryActions?: boolean;
  overviewIndex?: ReadonlyMap<number, UnitOverviewInfo> | undefined;
  onToggleUnit?: ((unitId: number) => void) | undefined;
  unit: UnitNode;
};

export const UnitOrgNode = ({
  depth,
  onDelete,
  onOpenCreateChildDialog,
  onMoveMember,
  onOpenMemberDialog,
  onOpenUnitDetails,
  onRemoveMember,
  showMembers = true,
  expandContractors = false,
  showPrimaryActions = true,
  overviewIndex,
  onToggleUnit,
  unit,
}: UnitOrgNodeProps) => {
  const overview = overviewIndex?.get(unit.unit_id);
  const sourceUnit = overview?.unit ?? unit;
  const canDelete = showPrimaryActions && unit.actions.canDelete;
  const canCreateChild = showPrimaryActions && unit.actions.canCreateChild && Boolean(onOpenCreateChildDialog);
  const canOpenMemberDialog = unit.actions.canManageMembers && Boolean(onOpenMemberDialog);
  const canOpenUnitDetails = Boolean(onOpenUnitDetails);
  const canOpenEditor = overview && canOpenUnitDetails && (
    sourceUnit.actions.canUpdate || sourceUnit.actions.canCreateChild
    || sourceUnit.actions.canDelete || sourceUnit.actions.canManageMembers
    || sourceUnit.actions.canManageContractors
  );
  const canManageMembers = unit.actions.canManageMembers;

  const staff = unit.members.filter((member) => member.role_id !== ROLE.CONTRACTOR);
  const contractors = unit.members.filter((member) => member.role_id === ROLE.CONTRACTOR);
  const hasChildren = unit.children.length > 0;

  const openUnitDetails = () => {
    onOpenUnitDetails?.(sourceUnit);
  };

  const renderChildNode = (child: UnitNode) => (
    <UnitOrgNode
      depth={depth + 1}
      onDelete={onDelete}
      onOpenCreateChildDialog={onOpenCreateChildDialog}
      onMoveMember={onMoveMember}
      onOpenMemberDialog={onOpenMemberDialog}
      onOpenUnitDetails={onOpenUnitDetails}
      onRemoveMember={onRemoveMember}
      showMembers={showMembers}
      expandContractors={expandContractors}
      showPrimaryActions={showPrimaryActions}
      overviewIndex={overviewIndex}
      onToggleUnit={onToggleUnit}
      unit={child}
    />
  );

  const childCount = unit.children.length;
  const stemHeight = orgNodeLayout.connectorHeight;
  const subtreeWidth = measureUnitSubtreeWidth(unit);

  const renderChildrenRow = () => {
    if (childCount === 0) {
      return null;
    }

    if (childCount === 1) {
      const childWidth = measureUnitSubtreeWidth(unit.children[0]!);
      return (
        <Box sx={{ display: 'flex', flexDirection: 'column', alignItems: 'center', width: subtreeWidth }}>
          <Box sx={{ ...connectorLineSx, width: '2px', height: `${stemHeight}px` }} />
          <Box sx={{ width: childWidth, display: 'flex', justifyContent: 'center' }}>
            {renderChildNode(unit.children[0]!)}
          </Box>
        </Box>
      );
    }

    const { childCenters, childWidths, rowWidth } = buildChildrenRowLayout(unit.children);
    const firstCenter = childCenters[0] ?? 0;
    const lastCenter = childCenters[childCenters.length - 1] ?? 0;

    return (
      <Box sx={{ display: 'flex', flexDirection: 'column', alignItems: 'center', width: subtreeWidth }}>
        <Box
          sx={{
            position: 'relative',
            width: rowWidth,
            height: `${stemHeight}px`,
          }}
        >
          <Box
            sx={{
              ...connectorLineSx,
              position: 'absolute',
              top: 0,
              left: firstCenter,
              width: Math.max(0, lastCenter - firstCenter),
              height: '2px',
            }}
          />
          {unit.children.map((child, index) => (
            <Box
              key={child.unit_id}
              sx={{
                ...connectorLineSx,
                position: 'absolute',
                top: 0,
                left: childCenters[index],
                width: '2px',
                height: `${stemHeight}px`,
                transform: 'translateX(-50%)',
              }}
            />
          ))}
        </Box>
        <Box
          sx={{
            display: 'flex',
            gap: `${orgNodeLayout.childGap}px`,
            alignItems: 'flex-start',
            justifyContent: 'center',
            width: rowWidth,
          }}
        >
          {unit.children.map((child, index) => (
            <Box
              key={child.unit_id}
              sx={{
                width: childWidths[index],
                flex: `0 0 ${childWidths[index]}px`,
                display: 'flex',
                justifyContent: 'center',
              }}
            >
              {renderChildNode(child)}
            </Box>
          ))}
        </Box>
      </Box>
    );
  };

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', alignItems: 'center', width: subtreeWidth }}>
      <Box
        role={!overview && canOpenUnitDetails ? 'button' : undefined}
        aria-label={!overview && canOpenUnitDetails ? `Открыть состав объединения ${unit.name}` : undefined}
        tabIndex={!overview && canOpenUnitDetails ? 0 : undefined}
        onClick={!overview && canOpenUnitDetails ? openUnitDetails : undefined}
        onKeyDown={!overview && canOpenUnitDetails
          ? (event) => {
              if (event.target !== event.currentTarget) return;
              if (event.key === 'Enter' || event.key === ' ') {
                event.preventDefault();
                openUnitDetails();
              }
            }
          : undefined}
        sx={{
          ...orgNodeCardSx,
          cursor: !overview && canOpenUnitDetails ? 'pointer' : 'default',
          transition: canOpenUnitDetails ? 'border-color 0.16s ease, box-shadow 0.16s ease' : undefined,
          '&:hover': canOpenUnitDetails ? {
            borderColor: alpha(hierarchyPageColors.connector, 0.38),
            boxShadow: '0 4px 12px rgba(15, 23, 42, 0.08)',
          } : undefined,
        }}
      >
        <Stack spacing={1.15}>
          <Stack
            direction="row"
            spacing={1}
            sx={{
              justifyContent: "space-between",
              alignItems: "center"
            }}>
            <Box
              component={overview && canOpenUnitDetails ? ButtonBase : 'div'}
              onClick={overview && canOpenUnitDetails ? openUnitDetails : undefined}
              aria-label={overview && canOpenUnitDetails ? `Открыть схему объединения ${unit.name}` : undefined}
              sx={{
                minWidth: 0,
                textAlign: 'left',
                borderRadius: 1,
                '&.Mui-focusVisible': { outline: '2px solid', outlineColor: 'primary.main', outlineOffset: 3 },
              }}
            >
              <Typography
                sx={{
                  color: hierarchyPageColors.textPrimary,
                  fontSize: 14,
                  fontWeight: 600,
                  lineHeight: 1.24,
                  overflowWrap: 'anywhere',
                }}
              >
                {unit.name}
              </Typography>
            </Box>

            {canOpenEditor ? (
              <Tooltip title="Редактировать схему">
                <IconButton
                  size="small"
                  aria-label={`Редактировать схему объединения ${unit.name}`}
                  onClick={(event) => {
                    event.stopPropagation();
                    openUnitDetails();
                  }}
                  sx={{ ...outlinedIconButtonSx, flexShrink: 0, minWidth: { xs: 44, md: 32 }, minHeight: { xs: 44, md: 32 } }}
                >
                  <EditOutlinedIcon sx={{ fontSize: 18 }} />
                </IconButton>
              </Tooltip>
            ) : null}

            {canDelete ? (
              <Tooltip title="Удалить">
                <IconButton
                  size="small"
                  aria-label={`Удалить объединение ${unit.name}`}
                  onClick={(event) => {
                    event.stopPropagation();
                    onDelete(unit);
                  }}
                  sx={{ ...outlinedIconButtonSx, mr: -0.35, flexShrink: 0 }}
                >
                  <DeleteOutlineRoundedIcon sx={{ fontSize: 18 }} />
                </IconButton>
              </Tooltip>
            ) : null}
          </Stack>

          {showMembers ? (
            <Box
              sx={{
                borderTop: `1px solid ${alpha(hierarchyPageColors.canvasBorder, 0.9)}`,
                pt: 1,
              }}
              onClick={(event) => event.stopPropagation()}
            >
              <PeopleTree
                emptyLabel="Сотрудников пока нет."
                headerAction={showPrimaryActions && canOpenMemberDialog ? (
                  <Tooltip title="Добавить сотрудника">
                    <IconButton
                      size="small"
                      onClick={(event) => {
                        event.stopPropagation();
                        onOpenMemberDialog?.(unit);
                      }}
                      aria-label={`Добавить сотрудника в ${unit.name}`}
                      sx={outlinedIconButtonSx}
                    >
                      <GroupAddOutlinedIcon sx={{ fontSize: 17 }} />
                    </IconButton>
                  </Tooltip>
                ) : undefined}
                members={staff}
                onMove={canManageMembers && onMoveMember ? (member) => onMoveMember(unit, member) : undefined}
                onRemove={canManageMembers && onRemoveMember ? (member) => onRemoveMember(unit, member) : undefined}
                title="Состав"
              />
              {contractors.length > 0 ? (
                <Box sx={{ mt: 1 }}>
                  <UnitContractorsSection members={contractors} expandForSearch={expandContractors} />
                </Box>
              ) : null}
            </Box>
          ) : null}

          {overview ? (
            <Stack spacing={0.5}>
              <Typography variant="caption" sx={{
                color: "text.secondary"
              }}>
                Сотрудников в ветви: {overview.staffIds.size}
              </Typography>
              {sourceUnit.children.length > 0 && onToggleUnit ? (
                <Button
                  size="small"
                  onClick={() => onToggleUnit(unit.unit_id)}
                  aria-label={`${hasChildren ? 'Свернуть' : 'Раскрыть'} ветвь ${unit.name}`}
                  aria-expanded={hasChildren}
                  sx={{ alignSelf: 'flex-start', minHeight: 44 }}
                >
                  {hasChildren ? 'Свернуть' : `Раскрыть (${sourceUnit.children.length})`}
                </Button>
              ) : null}
            </Stack>
          ) : null}
        </Stack>
      </Box>

      {(canCreateChild || hasChildren) ? (
        <Box sx={{ display: 'flex', flexDirection: 'column', alignItems: 'center', width: '100%' }}>
          <Box
            sx={{
              position: 'relative',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
            }}
          >
            <Box sx={{ ...connectorLineSx, width: '2px', height: `${stemHeight}px` }} />

            {canCreateChild ? (
              <Box
                sx={{
                  position: 'relative',
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  zIndex: 1,
                }}
              >
                <Tooltip title="Создать дочернюю группу">
                  <IconButton
                    aria-label={`Создать дочернюю группу в ${unit.name}`}
                    onClick={(event) => {
                      event.stopPropagation();
                      onOpenCreateChildDialog?.(unit);
                    }}
                    sx={{
                      width: 32,
                      height: 32,
                      bgcolor: 'primary.main',
                      color: '#ffffff',
                      boxShadow: hierarchyPageColors.shadow,
                      border: '3px solid #ffffff',
                      '&:hover': { bgcolor: 'primary.dark' },
                    }}
                  >
                    <AddRoundedIcon sx={{ fontSize: 20 }} />
                  </IconButton>
                </Tooltip>
                {hasChildren ? (
                  <Box sx={{ ...connectorLineSx, width: '2px', height: `${stemHeight}px` }} />
                ) : null}
              </Box>
            ) : null}
          </Box>

          {renderChildrenRow()}
        </Box>
      ) : null}
    </Box>
  );
};
