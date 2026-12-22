import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { getUserAccess, updateUserAccess, type UserAccess } from '@shared/api/users/userAccess';
import { UserAccessActions, UserAccessPanel as UserAccessPanelView } from './UserAccessPanel';
import { useUserAccess } from '../model/useUserAccess';

const UserAccessPanel = ({ userId }: { userId: string }) => {
  const access = useUserAccess(userId);
  return <><UserAccessPanelView access={access} /><UserAccessActions access={access} /></>;
};

const toasts = vi.hoisted(() => ({ showSystemToast: vi.fn() }));
vi.mock('@shared/ui/toasts', () => ({ useSystemToasts: () => toasts }));
vi.mock('@shared/api/users/userAccess', () => ({ getUserAccess: vi.fn(), updateUserAccess: vi.fn() }));

const state = (userId = 'first'): UserAccess => ({
  userId, canManage: true, tokenRefreshRequired: false, warning: null,
  accesses: [
    { code: 'requests.read', label: 'Просмотр заявок', group: 'Заявки', description: 'В доступной области', enabled: true, grantedViaRole: true, grantedIndividually: true },
    { code: 'requests.create', label: 'Создание заявок', group: 'Заявки', description: 'В доступной области', enabled: false, grantedViaRole: false, grantedIndividually: false },
    { code: 'units.create', label: 'Создание объединений', group: 'Объединения', description: 'В доступной области', enabled: true, grantedViaRole: false, grantedIndividually: true },
  ].map((item) => ({ ...item, webNote: null, implementationStatus: 'implemented',
    implementationLabel: 'Работает', scopeDescription: 'По иерархии объединений', conditions: 'Нужен доступ к объекту',
    assignmentGuidance: 'Ответственным за эту операцию' })),
});

describe('UserAccessPanel', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getUserAccess).mockImplementation(async (id) => state(id));
    vi.mocked(updateUserAccess).mockImplementation(async (id, permissions) => ({
      ...state(id), tokenRefreshRequired: true, warning: 'Пользователю нужно обновить сессию.',
      accesses: state(id).accesses.map((item) => ({ ...item, grantedIndividually: permissions.includes(item.code), enabled: item.grantedViaRole || permissions.includes(item.code) })),
    }));
  });

  it('saves only individual grants, preserves hidden selections and displays inherited access after removal', async () => {
    render(<UserAccessPanel userId="first" />);
    await screen.findByText('Всего прав: 3. Действуют: 2. Через роль: 1.');
    fireEvent.change(screen.getByRole('textbox', { name: 'Поиск доступа' }), { target: { value: 'заявок' } });
    const read = screen.getByRole('checkbox', { name: /Просмотр заявок/ });
    expect(read).toBeChecked();
    expect(read).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Снять показанные' }));
    expect(read).toBeChecked();
    fireEvent.click(screen.getByRole('checkbox', { name: /Создание заявок/ }));
    expect(screen.getByText(/Не сохранено: добавить 1, снять 1/)).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Сохранить индивидуальные доступы' }));
    await waitFor(() => expect(updateUserAccess).toHaveBeenCalledWith('first', ['requests.create', 'units.create']));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Сохранить индивидуальные доступы' })).toBeDisabled());
    expect(screen.getByRole('checkbox', { name: /Просмотр заявок/ })).toBeChecked();
    expect(screen.getByRole('checkbox', { name: /Просмотр заявок/ })).toBeDisabled();
    expect(screen.getByText('Тип назначения: По роли · Снять право можно только сменой роли')).toBeVisible();
    expect(screen.getByText('Пользователю нужно обновить сессию.')).toBeVisible();
    expect(screen.queryByText('Действует', { exact: true })).not.toBeInTheDocument();
    expect(screen.queryByRole('img', { name: 'Доступ активен' })).not.toBeInTheDocument();
  });

  it('does not turn checked role permissions into individual grants during bulk assignment', async () => {
    vi.mocked(getUserAccess).mockResolvedValue({ ...state(), accesses: state().accesses.map((item) =>
      item.grantedViaRole ? { ...item, grantedIndividually: false } : item),
    });
    render(<UserAccessPanel userId="first" />);
    await screen.findByRole('textbox', { name: 'Поиск доступа' });
    fireEvent.change(screen.getByRole('textbox', { name: 'Поиск доступа' }), { target: { value: 'заявок' } });
    expect(screen.getByRole('checkbox', { name: /Просмотр заявок/ })).toBeChecked();
    fireEvent.click(screen.getByRole('button', { name: 'Назначить показанные' }));
    expect(screen.getByText(/Не сохранено: добавить 1, снять 0/)).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Сохранить индивидуальные доступы' }));
    await waitFor(() => expect(updateUserAccess).toHaveBeenCalledWith('first', ['requests.create', 'units.create']));
  });

  it('shows the backend explanation for missing web functionality', async () => {
    vi.mocked(getUserAccess).mockResolvedValue({ ...state(), accesses: [{
      ...state().accesses[0], code: 'users.login.update', label: 'Изменение логина',
      webNote: 'Нет веб-функционала: изменение логина существующего сотрудника не реализовано.',
      implementationStatus: 'unused', implementationLabel: 'Не используется',
    }] });
    render(<UserAccessPanel userId="first" />);
    await screen.findByRole('textbox', { name: 'Поиск доступа' });
    fireEvent.change(screen.getByRole('textbox', { name: 'Поиск доступа' }), { target: { value: 'логина' } });
    expect(screen.getByText('Нет веб-функционала: изменение логина существующего сотрудника не реализовано.')).toBeVisible();
    expect(screen.getByRole('checkbox', { name: /Изменение логина/ })).toBeChecked();
    expect(screen.getByText('Реализация: Не используется')).toBeVisible();
    expect(screen.getByText('Где действует: По иерархии объединений')).toBeVisible();
    expect(screen.getByText('От чего зависит: Нужен доступ к объекту')).toBeVisible();
    expect(screen.getByText('Кому назначать: Ответственным за эту операцию')).toBeVisible();
  });

  it('classifies non-role permissions as individual before and after assignment', async () => {
    render(<UserAccessPanel userId="first" />);
    await screen.findByRole('textbox', { name: 'Поиск доступа' });
    fireEvent.change(screen.getByRole('textbox', { name: 'Поиск доступа' }), { target: { value: 'заявок' } });
    expect(screen.getByText('Тип назначения: Индивидуальный доступ')).toBeVisible();
    expect(screen.getByRole('checkbox', { name: /Создание заявок/ })).not.toBeChecked();
    fireEvent.click(screen.getByRole('checkbox', { name: /Создание заявок/ }));
    expect(screen.getByText('Тип назначения: Индивидуальный доступ')).toBeVisible();
    expect(screen.queryByText(/Источник:/)).not.toBeInTheDocument();
    expect(screen.getByText('Несохранённое изменение: назначить индивидуально')).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Сохранить индивидуальные доступы' }));
    await waitFor(() => expect(screen.queryByText('Несохранённое изменение: назначить индивидуально')).not.toBeInTheDocument());
    expect(screen.getByText('Тип назначения: Индивидуальный доступ')).toBeVisible();
  });

  it('includes unassigned permissions in the individual filter and excludes inherited ones', async () => {
    render(<UserAccessPanel userId="first" />);
    await screen.findByRole('textbox', { name: 'Поиск доступа' });
    fireEvent.change(screen.getByRole('textbox', { name: 'Поиск доступа' }), { target: { value: 'заявок' } });
    fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Показать доступы' }));
    fireEvent.click(screen.getByRole('option', { name: 'Индивидуальные' }));
    expect(screen.getByRole('checkbox', { name: /Создание заявок/ })).not.toBeChecked();
    expect(screen.queryByRole('checkbox', { name: /Просмотр заявок/ })).not.toBeInTheDocument();
  });

  it('disables unavailable writes and allows retry after load errors', async () => {
    vi.mocked(getUserAccess).mockRejectedValueOnce(new Error('Сервис недоступен'))
      .mockResolvedValueOnce({ ...state(), canManage: false, warning: 'Нет активной привязки' });
    render(<UserAccessPanel userId="first" />);
    expect(await screen.findByText('Сервис недоступен')).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Повторить' }));
    expect(await screen.findByText('Нет активной привязки')).toBeVisible();
    fireEvent.change(screen.getByRole('textbox', { name: 'Поиск доступа' }), { target: { value: 'заявок' } });
    expect(screen.getByRole('checkbox', { name: /Просмотр заявок/ })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Сохранить индивидуальные доступы' })).toBeDisabled();
    expect(updateUserAccess).not.toHaveBeenCalled();
  });

  it('keeps edits after save errors and can discard them', async () => {
    vi.mocked(updateUserAccess).mockRejectedValue(new Error('Не удалось сохранить'));
    render(<UserAccessPanel userId="first" />);
    await screen.findByRole('textbox', { name: 'Поиск доступа' });
    fireEvent.change(screen.getByRole('textbox', { name: 'Поиск доступа' }), { target: { value: 'заявок' } });
    fireEvent.click(screen.getByRole('checkbox', { name: /Создание заявок/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Сохранить индивидуальные доступы' }));
    expect(await screen.findByText('Не удалось сохранить')).toBeVisible();
    expect(screen.getByRole('checkbox', { name: /Создание заявок/ })).toBeChecked();
    fireEvent.click(screen.getByRole('button', { name: 'Отменить изменения' }));
    expect(screen.getByRole('checkbox', { name: /Создание заявок/ })).not.toBeChecked();
  });

  it('ignores a stale save when changing the employee', async () => {
    let resolveSave!: (value: UserAccess) => void;
    vi.mocked(updateUserAccess).mockImplementation(() => new Promise((resolve) => { resolveSave = resolve; }));
    const view = render(<UserAccessPanel userId="first" />);
    await screen.findByRole('textbox', { name: 'Поиск доступа' });
    fireEvent.change(screen.getByRole('textbox', { name: 'Поиск доступа' }), { target: { value: 'заявок' } });
    fireEvent.click(screen.getByRole('checkbox', { name: /Создание заявок/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Сохранить индивидуальные доступы' }));
    expect(screen.getByRole('button', { name: 'Сохранение…' })).toBeDisabled();
    view.rerender(<UserAccessPanel userId="second" />);
    await waitFor(() => expect(getUserAccess).toHaveBeenCalledWith('second'));
    await screen.findByRole('textbox', { name: 'Поиск доступа' });
    await act(async () => { resolveSave({ ...state('first'), warning: 'Устаревший ответ' }); });
    expect(screen.queryByText('Устаревший ответ')).not.toBeInTheDocument();
    expect(toasts.showSystemToast).not.toHaveBeenCalled();
    expect(screen.getByRole('checkbox', { name: /Создание заявок/ })).not.toBeChecked();
  });
});
