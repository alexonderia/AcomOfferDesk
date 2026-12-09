import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { getUserAccess, updateUserAccess, type UserAccess } from '@shared/api/users/userAccess';
import { UserAccessButton } from './UserAccessButton';

vi.mock('@shared/api/users/userAccess', () => ({ getUserAccess: vi.fn(), updateUserAccess: vi.fn() }));
vi.mock('@shared/ui/toasts', () => ({ useSystemToasts: () => ({ showSystemToast: vi.fn() }) }));
const state: UserAccess = {
  userId: 'employee', canManage: true, tokenRefreshRequired: false, warning: null,
  accesses: [{ code: 'requests.create', label: 'Создание заявок', group: 'Заявки', description: 'Создание заявки',
    webNote: null, implementationStatus: 'implemented', implementationLabel: 'Работает', scopeDescription: 'Свои заявки',
    conditions: 'Доступ к функции', assignmentGuidance: 'Ответственным за заявки', enabled: false, grantedViaRole: false, grantedIndividually: false }],
};
const open = async () => {
  fireEvent.click(screen.getByRole('button', { name: 'Настроить доступы' }));
  const dialog = await screen.findByRole('dialog', { name: 'Конструктор доступов' });
  fireEvent.change(await within(dialog).findByRole('textbox', { name: 'Поиск доступа' }), { target: { value: 'заявок' } });
  return dialog;
};

describe('UserAccessButton', () => {
  beforeEach(() => { vi.clearAllMocks(); vi.mocked(getUserAccess).mockResolvedValue(state); });

  it('loads only after opening with a server action and identifies the employee', async () => {
    const view = render(<UserAccessButton userId="employee" fullName="Иванов" />);
    expect(screen.queryByRole('button', { name: 'Настроить доступы' })).not.toBeInTheDocument();
    expect(getUserAccess).not.toHaveBeenCalled();
    view.rerender(<UserAccessButton userId="employee" fullName="Иванов" canManageAccess />);
    expect(getUserAccess).not.toHaveBeenCalled();
    const dialog = await open();
    expect(within(dialog).getByText('Сотрудник: Иванов (employee)')).toBeVisible();
    expect(getUserAccess).toHaveBeenCalledTimes(1);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Вернуться в профиль' }));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Конструктор доступов' })).not.toBeInTheDocument());
    expect(screen.getByRole('button', { name: 'Настроить доступы' })).toBeVisible();
  });

  it('confirms discarding changes and reloads fresh state on the next opening', async () => {
    render(<UserAccessButton userId="employee" fullName="Иванов" canManageAccess />);
    const dialog = await open();
    fireEvent.click(within(dialog).getByRole('checkbox', { name: /Создание заявок/ }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Вернуться в профиль' }));
    let confirmation = await screen.findByRole('dialog', { name: 'Закрыть без сохранения?' });
    fireEvent.click(within(confirmation).getByRole('button', { name: 'Отмена' }));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Закрыть без сохранения?' })).not.toBeInTheDocument());
    expect(within(dialog).getByRole('checkbox', { name: /Создание заявок/ })).toBeChecked();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Вернуться в профиль' }));
    confirmation = await screen.findByRole('dialog', { name: 'Закрыть без сохранения?' });
    fireEvent.click(within(confirmation).getByRole('button', { name: 'Закрыть без сохранения' }));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Конструктор доступов' })).not.toBeInTheDocument());
    const reopened = await open();
    expect(within(reopened).getByRole('checkbox', { name: /Создание заявок/ })).not.toBeChecked();
    expect(getUserAccess).toHaveBeenCalledTimes(2);
    expect(updateUserAccess).not.toHaveBeenCalled();
  });

  it('blocks closing during a save', async () => {
    let finish!: (result: UserAccess) => void;
    vi.mocked(updateUserAccess).mockImplementation(() => new Promise((resolve) => { finish = resolve; }));
    render(<UserAccessButton userId="employee" fullName="Иванов" canManageAccess />);
    const dialog = await open();
    fireEvent.click(within(dialog).getByRole('checkbox', { name: /Создание заявок/ }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Сохранить индивидуальные доступы' }));
    expect(within(dialog).getByRole('button', { name: 'Вернуться в профиль' })).toBeDisabled();
    fireEvent.keyDown(dialog, { key: 'Escape', code: 'Escape' });
    expect(screen.queryByRole('dialog', { name: 'Закрыть без сохранения?' })).not.toBeInTheDocument();
    await act(async () => { finish({ ...state, accesses: state.accesses.map((item) => ({ ...item, enabled: true, grantedIndividually: true })) }); });
    await waitFor(() => expect(within(dialog).getByRole('button', { name: 'Вернуться в профиль' })).not.toBeDisabled());
  });
});
