import { ThemeProvider } from '@mui/material/styles';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  PageBreadcrumbActionsProvider,
  usePageBreadcrumbActionsState,
  usePageBreadcrumbItemsState,
} from '@app/layouts/PageBreadcrumbActions';
import { appTheme } from '@shared/theme/appTheme';
import { UnitHierarchyPageView } from './UnitHierarchyPageView';

const useUnitHierarchyPageMock = vi.fn();
const useAuthMock = vi.fn();

vi.mock('../model/useUnitHierarchyPage', () => ({
  useUnitHierarchyPage: () => useUnitHierarchyPageMock(),
}));

vi.mock('@app/providers/AuthProvider', () => ({
  useAuth: () => useAuthMock(),
}));

const baseDepartment = {
  unit_id: 1,
  name: 'Финансовый блок',
  id_parent: null,
  is_active: true,
  members: [],
  children: [
    {
      unit_id: 2,
      name: 'Проект А',
      id_parent: 1,
      is_active: true,
      members: [
        {
          user_id: 'econ-1',
          full_name: 'Экономист 1',
          role_id: 6,
          role_name: 'Экономист',
          status: 'active',
        },
      ],
      children: [
        {
          unit_id: 3,
          name: 'Группа 1',
          id_parent: 2,
          is_active: true,
          members: [],
          children: [],
          actions: {
            canCreateChild: true,
            canUpdate: true,
            canDelete: true,
            canManageMembers: true,
          },
        },
      ],
      actions: {
        canCreateChild: true,
        canUpdate: true,
        canDelete: true,
        canManageMembers: true,
      },
    },
  ],
  actions: {
    canCreateChild: true,
    canUpdate: true,
    canDelete: false,
    canManageMembers: true,
    canManageContractors: true,
  },
};

const secondDepartment = {
  unit_id: 10,
  name: 'Блок продаж',
  id_parent: null,
  is_active: true,
  members: [],
  children: [],
  actions: {
    canCreateChild: true,
    canUpdate: true,
    canDelete: false,
    canManageMembers: true,
  },
};

const buildViewState = (): any => ({
  tree: [baseDepartment],
  departments: [baseDepartment],
  isLoading: false,
  error: null,
  selectedDepartment: baseDepartment,
  selectedDepartmentId: 1,
  setSelectedDepartmentId: vi.fn(),
  selectedEditorUnitId: null,
  setSelectedEditorUnitId: vi.fn(),
  editorRootUnit: null,
  departmentStaff: [
    {
      user_id: 'econ-1',
      full_name: 'Экономист 1',
      role_id: 6,
      role_name: 'Экономист',
      status: 'active',
    },
  ],
  departmentContractors: [],
  selectedDepartmentUnitOptions: [
    { unitId: 1, label: 'Финансовый блок' },
    { unitId: 2, label: 'Финансовый блок / Проект А' },
    { unitId: 3, label: 'Финансовый блок / Проект А / Группа 1' },
  ],
  isSuperadmin: true,
  canCreateRootUnit: true,
  canManageUnitMembers: true,
  canViewUnassignedUsers: true,
  activeUnitDetails: null,
  activeUnitParent: null,
  activeUnitPathLabel: '',
  setActiveUnitDetailsId: vi.fn(),
  unitDialogState: { mode: null, unit: null },
  isSavingUnit: false,
  editableParentOptions: [],
  openCreateRootDialog: vi.fn(),
  openCreateChildDialog: vi.fn(),
  openEditUnitDialog: vi.fn(),
  closeUnitDialog: vi.fn(),
  submitUnit: vi.fn(),
  memberDialogState: { unit: null, search: '', selectedUserId: '' },
  setMemberDialogState: vi.fn(),
  availableUsers: [],
  isLoadingUsers: false,
  isSavingMember: false,
  openMemberDialog: vi.fn(),
  closeMemberDialog: vi.fn(),
  submitMember: vi.fn(),
  removeMemberFromUnit: vi.fn(),
  removeMemberState: null,
  isRemovingMember: false,
  closeRemoveMemberDialog: vi.fn(),
  confirmRemoveMember: vi.fn(),
  contractorDialogUnit: null,
  openContractorDialog: vi.fn(),
  closeContractorDialog: vi.fn(),
  removeContractorFromUnit: vi.fn(),
  moveMemberState: null,
  moveUnitOptions: [],
  setMoveMemberState: vi.fn(),
  isMovingMember: false,
  openMoveMemberDialog: vi.fn(),
  closeMoveMemberDialog: vi.fn(),
  submitMoveMember: vi.fn(),
  isSavingUnitNameId: null,
  submitUnitName: vi.fn(),
  deleteDialogState: null,
  isDeletingUnit: false,
  openDeleteDialog: vi.fn(),
  closeDeleteDialog: vi.fn(),
  confirmDeleteUnit: vi.fn(),
  loadTree: vi.fn(),
  unassignedUsers: [],
  isLoadingUnassignedUsers: false,
  assignMemberState: null,
  setAssignMemberState: vi.fn(),
  isAssigningMember: false,
  assignUnitOptions: [],
  openAssignMemberDialog: vi.fn(),
  closeAssignMemberDialog: vi.fn(),
  submitAssignMember: vi.fn(),
  findRootUnitForUnit: vi.fn(() => baseDepartment),
});

const BreadcrumbActionsOutlet = () => {
  const actions = usePageBreadcrumbActionsState();
  return <>{actions}</>;
};

const BreadcrumbItemsOutlet = () => {
  const items = usePageBreadcrumbItemsState();
  return (
    <>
      {items.map((item) => (
        <span key={item.key}>{`crumb:${item.label}`}</span>
      ))}
    </>
  );
};

const renderView = () => render(
  <ThemeProvider theme={appTheme}>
    <PageBreadcrumbActionsProvider>
      <BreadcrumbActionsOutlet />
      <BreadcrumbItemsOutlet />
      <UnitHierarchyPageView />
    </PageBreadcrumbActionsProvider>
  </ThemeProvider>
);

describe('UnitHierarchyPageView', () => {
  beforeEach(() => {
    useUnitHierarchyPageMock.mockReset();
    useAuthMock.mockReset();
    useAuthMock.mockReturnValue({
      session: {
        roleId: 1,
        permissions: ['contractors.read'],
      },
    });
    useUnitHierarchyPageMock.mockReturnValue(buildViewState());
  });

  it('renders independent department trees with the editor member blocks', () => {
    renderView();

    expect(screen.getByPlaceholderText('Поиск по подразделению, группе, сотруднику или контрагенту')).toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: 'Подразделение для просмотра' })).toBeInTheDocument();
    expect(screen.getAllByText('Все подразделения').length).toBeGreaterThan(0);
    expect(screen.getByRole('region', { name: 'Схема подразделений' })).toBeInTheDocument();
    expect(screen.getAllByText('Проект А').length).toBeGreaterThan(0);
    expect(screen.queryByRole('button', { name: 'Выбрать объединение Группа 1' })).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Открыть контрагентов объединения Проект А')).not.toBeInTheDocument();
    expect(screen.queryByRole('tab', { name: /Сотрудники|Контрагенты/ })).not.toBeInTheDocument();
    expect(screen.getByText('Экономист 1')).toBeInTheDocument();
    expect(screen.getAllByText('Состав')).toHaveLength(3);
    expect(screen.queryByLabelText('Добавить сотрудника в Проект А')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Создать дочернюю группу в Проект А')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Удалить объединение Проект А')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Переместить Экономист 1')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Открепить Экономист 1')).not.toBeInTheDocument();
    expect(screen.getAllByText('Сотрудников в ветви: 1')).toHaveLength(2);
  });

  it('explains that an employee without a visible hierarchy has not been assigned', () => {
    const state = buildViewState();
    Object.assign(state, { tree: [], departments: [], selectedDepartment: null, isSuperadmin: false, canCreateRootUnit: false, canManageUnitMembers: false, canViewUnassignedUsers: false });
    useUnitHierarchyPageMock.mockReturnValue(state);
    useAuthMock.mockReturnValue({ session: { roleId: 6, permissions: ['units.read'] } });
    renderView();
    expect(screen.getByText(/Вас пока не назначили ни в одно действующее подразделение/)).toHaveTextContent('Обратитесь к администратору');
    expect(screen.queryByText(/Создайте первое корневое подразделение/)).not.toBeInTheDocument();
  });

  it('offers root creation to a superadmin when the system has no departments', () => {
    const state = buildViewState();
    Object.assign(state, { tree: [], departments: [], selectedDepartment: null });
    useUnitHierarchyPageMock.mockReturnValue(state);
    renderView();
    expect(screen.getByText('Пока нет подразделений. Создайте первое корневое подразделение.')).toBeInTheDocument();
    expect(screen.queryByText(/Вас пока не назначили/)).not.toBeInTheDocument();
  });

  it('does not suggest assignment or creation to a superadmin without create permission', () => {
    const state = buildViewState();
    Object.assign(state, { tree: [], departments: [], selectedDepartment: null, canCreateRootUnit: false });
    useUnitHierarchyPageMock.mockReturnValue(state);
    renderView();
    expect(screen.getByText('Пока нет подразделений.')).toBeInTheDocument();
    expect(screen.queryByText(/Вас пока не назначили|Создайте первое корневое подразделение/)).not.toBeInTheDocument();
  });

  it('includes root employees in the branch count without second-level units', () => {
    const state = buildViewState();
    const root = { ...baseDepartment, children: [], members: [{ ...baseDepartment.children[0].members[0], user_id: 'root-employee', full_name: 'Сотрудник корня' }] };
    state.tree = [root];
    state.departments = [root];
    useUnitHierarchyPageMock.mockReturnValue(state);
    renderView();
    expect(screen.getByText('Сотрудников в ветви: 1')).toBeInTheDocument();
    expect(screen.getByLabelText('Открыть схему объединения Финансовый блок')).toBeInTheDocument();
  });

  it('shows a retry instead of a successful empty state when unassigned loading fails', () => {
    const state = buildViewState();
    state.unassignedUsers = [];
    state.unassignedUsersError = 'Ошибка загрузки списка сотрудников';
    state.loadUnassignedUsers = vi.fn();
    useUnitHierarchyPageMock.mockReturnValue(state);
    renderView();
    expect(screen.getByRole('alert')).toHaveTextContent('Ошибка загрузки списка сотрудников');
    expect(screen.queryByText('Все сотрудники закреплены за подразделениями.')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Повторить' }));
    expect(state.loadUnassignedUsers).toHaveBeenCalledOnce();
  });

  it('collapses the contractor list by default and lets the user expand it', () => {
    const viewState = buildViewState();
    const departmentWithContractor = structuredClone(baseDepartment);
    departmentWithContractor.children[0].members.push({
      user_id: 'contractor-1',
      full_name: 'Контрагент 1',
      role_id: 3,
      role_name: 'Контрагент',
      status: 'active',
    });
    viewState.tree = [departmentWithContractor];
    viewState.departments = [departmentWithContractor];
    viewState.selectedDepartment = departmentWithContractor;
    viewState.findRootUnitForUnit = vi.fn(() => departmentWithContractor);
    useUnitHierarchyPageMock.mockReturnValue(viewState);

    renderView();

    expect(screen.queryByRole('tab', { name: /Контрагенты/ })).not.toBeInTheDocument();
    const contractorsToggle = screen.getByRole('button', { name: 'Контрагенты (1)' });
    expect(contractorsToggle).toHaveAttribute('aria-expanded', 'false');
    expect(screen.getByText('Контрагент без названия')).not.toBeVisible();
    fireEvent.click(contractorsToggle);
    expect(contractorsToggle).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByText('Контрагент без названия')).toBeVisible();
    expect(screen.queryByText('Контрагент 1')).not.toBeInTheDocument();
    expect(screen.getByLabelText('Открыть схему объединения Проект А')).toBeInTheDocument();
  });

  it('switches department from the top filter', () => {
    const viewState = buildViewState();
    viewState.tree = [baseDepartment, secondDepartment];
    viewState.departments = [baseDepartment, secondDepartment];
    useUnitHierarchyPageMock.mockReturnValue(viewState);

    renderView();

    fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Подразделение для просмотра' }));
    fireEvent.click(screen.getByRole('option', { name: 'Блок продаж' }));

    expect(viewState.setSelectedDepartmentId).toHaveBeenCalledWith(10);
  });

  it('keeps contractor action only for department scope', () => {
    renderView();

    fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Подразделение для просмотра' }));
    fireEvent.click(screen.getByRole('option', { name: 'Финансовый блок' }));

    expect(screen.getByLabelText('Открыть контрагентов объединения Финансовый блок')).toBeInTheDocument();
    expect(screen.queryByLabelText('Открыть контрагентов объединения Проект А')).not.toBeInTheDocument();
  });

  it('collapses and expands a department without changing other department roots', () => {
    const viewState = buildViewState();
    const departmentWithMembers = structuredClone(baseDepartment);
    departmentWithMembers.children[0].members.push(
      {
        user_id: 'pm-1',
        full_name: 'Руководитель проекта 1',
        role_id: 4,
        role_name: 'Руководитель Проекта',
        status: 'active',
      },
      {
        user_id: 'lead-1',
        full_name: 'Ведущий экономист 1',
        role_id: 5,
        role_name: 'Ведущий экономист',
        status: 'active',
      },
      {
        user_id: 'operator-1',
        full_name: 'Оператор 1',
        role_id: 7,
        role_name: 'Оператор',
        status: 'active',
      },
      {
        user_id: 'contractor-1',
        full_name: 'Контрагент 1',
        role_id: 3,
        role_name: 'Контрагент',
        status: 'active',
      },
    );
    viewState.tree = [departmentWithMembers, secondDepartment];
    viewState.departments = [departmentWithMembers, secondDepartment];
    viewState.selectedDepartment = departmentWithMembers;
    viewState.findRootUnitForUnit = vi.fn(() => departmentWithMembers);
    useUnitHierarchyPageMock.mockReturnValue(viewState);

    renderView();

    fireEvent.click(screen.getByRole('button', { name: 'Свернуть ветвь Финансовый блок' }));
    expect(screen.queryByText('Проект А')).not.toBeInTheDocument();
    expect(screen.getByText('Блок продаж')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Раскрыть ветвь Финансовый блок' }));
    expect(screen.getByText('Проект А')).toBeInTheDocument();
    expect(screen.getByText('Блок продаж')).toBeInTheDocument();
  });

  it('hides unassigned employees block for read-only users', () => {
    const viewState = buildViewState();
    viewState.canManageUnitMembers = false;
    viewState.canViewUnassignedUsers = false;
    viewState.unassignedUsers = [
      {
        user_id: 'econ-2',
        full_name: 'Экономист 2',
        role_id: 6,
        role_name: 'Экономист',
        status: 'active',
      },
    ];
    useUnitHierarchyPageMock.mockReturnValue(viewState);

    renderView();

    expect(screen.queryByText('Нераспределённые сотрудники')).not.toBeInTheDocument();
    expect(screen.queryByText('Экономист 2')).not.toBeInTheDocument();
  });

  it('hides both the unassigned block and its counter when the viewer cannot use this list', () => {
    const state = buildViewState();
    state.canViewUnassignedUsers = false;
    useUnitHierarchyPageMock.mockReturnValue(state);
    renderView();
    expect(screen.queryByRole('region', { name: 'Нераспределённые сотрудники' })).not.toBeInTheDocument();
    expect(screen.queryByText('Не распределены')).not.toBeInTheDocument();
  });

  it('keeps unassigned staff independent from department scope and opens existing assignment', () => {
    const state = buildViewState();
    state.departments = [baseDepartment, secondDepartment];
    state.unassignedUsers = [{ user_id: 'free', full_name: 'Свободный сотрудник', role_id: 6, role_name: 'Экономист', status: 'active' }];
    state.assignUnitOptions = [{ unitId: 2, label: 'Финансовый блок / Проект А' }];
    useUnitHierarchyPageMock.mockReturnValue(state);
    renderView();
    fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Подразделение для просмотра' }));
    fireEvent.click(screen.getByRole('option', { name: 'Блок продаж' }));
    expect(screen.getByText('Свободный сотрудник')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Определить Свободный сотрудник в подразделение' }));
    expect(state.openAssignMemberDialog).toHaveBeenCalledWith(expect.objectContaining({ user_id: 'free' }));
  });

  it('finds an employee inside a collapsed branch and reveals the path', () => {
    const state = buildViewState();
    useUnitHierarchyPageMock.mockReturnValue(state);
    renderView();
    fireEvent.click(screen.getByRole('button', { name: 'Свернуть ветвь Финансовый блок' }));
    fireEvent.change(screen.getByLabelText('Поиск по иерархии'), { target: { value: 'Экономист 1' } });
    expect(screen.getByText('Экономист 1')).toBeInTheDocument();
    expect(screen.getByLabelText('Открыть схему объединения Проект А')).toBeInTheDocument();
    fireEvent.click(screen.getByLabelText('Открыть схему объединения Финансовый блок'));
    expect(state.setSelectedEditorUnitId).toHaveBeenCalledWith(1);
  });

  it('adds selected department to breadcrumbs', () => {
    const viewState = buildViewState();
    viewState.tree = [baseDepartment, secondDepartment];
    viewState.departments = [baseDepartment, secondDepartment];
    useUnitHierarchyPageMock.mockReturnValue(viewState);

    renderView();

    expect(screen.queryByText('crumb:Финансовый блок')).not.toBeInTheDocument();

    fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Подразделение для просмотра' }));
    fireEvent.click(screen.getByRole('option', { name: 'Блок продаж' }));

    expect(screen.getByText('crumb:Иерархия')).toBeInTheDocument();
    expect(screen.getByText('crumb:Блок продаж')).toBeInTheDocument();
  });

  it('opens the unit editor from the selected overview card', () => {
    const viewState = buildViewState();
    useUnitHierarchyPageMock.mockReturnValue(viewState);

    renderView();

    fireEvent.click(screen.getByLabelText('Открыть схему объединения Проект А'));

    expect(viewState.setSelectedEditorUnitId).toHaveBeenCalledWith(2);
    expect(viewState.setActiveUnitDetailsId).toHaveBeenCalledWith(2);
  });

  it('opens the schema editor using the pencil in the unit header', () => {
    const state = buildViewState();
    useUnitHierarchyPageMock.mockReturnValue(state);
    renderView();
    fireEvent.click(screen.getByRole('button', { name: 'Редактировать схему объединения Проект А' }));
    expect(state.setSelectedEditorUnitId).toHaveBeenCalledWith(2);
    expect(state.setActiveUnitDetailsId).toHaveBeenCalledWith(2);
  });

  it('hides the pencil without backend edit actions while keeping viewing available', () => {
    const state = buildViewState();
    state.departments = [{ ...baseDepartment, children: [], actions: {} }];
    useUnitHierarchyPageMock.mockReturnValue(state);
    renderView();
    expect(screen.queryByRole('button', { name: /Редактировать схему объединения/ })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Открыть схему объединения Финансовый блок' })).toBeInTheDocument();
  });

  it('offers the pencil to users allowed to manage members without renaming rights', () => {
    const state = buildViewState();
    state.departments = [{ ...baseDepartment, children: [], actions: { canManageMembers: true } }];
    useUnitHierarchyPageMock.mockReturnValue(state);
    renderView();
    expect(screen.getByRole('button', { name: 'Редактировать схему объединения Финансовый блок' })).toBeInTheDocument();
  });

  it('renders full-screen editor and details panel for selected unit', () => {
    const viewState = buildViewState();
    viewState.selectedEditorUnitId = 2;
    viewState.editorRootUnit = baseDepartment.children[0]!;
    viewState.activeUnitDetails = baseDepartment.children[0]!;
    viewState.activeUnitPathLabel = 'Финансовый блок / Проект А';
    useUnitHierarchyPageMock.mockReturnValue(viewState);

    renderView();

    expect(screen.getAllByText('Проект А').length).toBeGreaterThan(0);
    expect(screen.getByText('Финансовый блок / Проект А')).toBeInTheDocument();
    expect(screen.getAllByRole('button').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Состав').length).toBeGreaterThan(0);
    expect(screen.getByLabelText('Создать дочернюю группу в Проект А')).toBeInTheDocument();
  });

  it.each([
    { root: true, canManage: true, visible: true },
    { root: true, canManage: false, visible: false },
    { root: false, canManage: true, visible: false },
  ])('offers compact contractor editing only for a manageable department: %j', ({ root, canManage, visible }) => {
    const state = buildViewState();
    const active = structuredClone(root ? baseDepartment : baseDepartment.children[0]);
    active.actions.canManageMembers = canManage;
    active.actions = { ...active.actions, canManageContractors: canManage };
    state.editorRootUnit = active;
    state.activeUnitDetails = active;
    useUnitHierarchyPageMock.mockReturnValue(state);
    renderView();
    const dialog = within(screen.getByRole('dialog'));
    expect(dialog.queryByRole('button', { name: 'Контрагенты подразделения' })).not.toBeInTheDocument();
    const pencil = dialog.queryByRole('button', { name: `Редактировать контрагентов подразделения ${active.name}` });
    if (visible) {
      expect(pencil).toBeInTheDocument();
      const toggle = dialog.getByRole('button', { name: 'Контрагенты (0)' });
      expect(toggle).toHaveAttribute('aria-expanded', 'false');
      fireEvent.click(pencil!);
      expect(state.openContractorDialog).toHaveBeenCalledWith(active);
      expect(toggle).toHaveAttribute('aria-expanded', 'false');
    } else {
      expect(pencil).not.toBeInTheDocument();
    }
  });

  it('opens create child dialog from schema node in editor', () => {
    const viewState = buildViewState();
    viewState.selectedEditorUnitId = 2;
    viewState.editorRootUnit = baseDepartment.children[0]!;
    viewState.activeUnitDetails = baseDepartment.children[0]!;
    useUnitHierarchyPageMock.mockReturnValue(viewState);

    renderView();

    fireEvent.click(screen.getByLabelText('Создать дочернюю группу в Проект А'));

    expect(viewState.openCreateChildDialog).toHaveBeenCalledWith(baseDepartment.children[0]);
  });

  it('shows delete preview dialog when delete state is open', () => {
    const viewState = buildViewState();
    viewState.deleteDialogState = {
      unit: baseDepartment.children[0]!,
      previewTree: [baseDepartment],
      willReassign: true,
    };
    useUnitHierarchyPageMock.mockReturnValue(viewState);

    renderView();

    const dialog = within(screen.getByRole('dialog'));
    expect(dialog.getByText('Удаление объединения')).toBeInTheDocument();
    expect(dialog.getByText('Предпросмотр новой иерархии')).toBeInTheDocument();
    expect(dialog.getAllByText('Проект А').length).toBeGreaterThan(0);
  });
});
