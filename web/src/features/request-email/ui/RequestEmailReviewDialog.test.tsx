import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { ThemeProvider } from '@mui/material';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { getContractor, type ContractorProfile } from '@shared/api/contractors/getContractor';
import type { RequestEmailPreview } from '@shared/api/requests/previewRequestEmails';
import { normalizeUserActions } from '@shared/api/mappers';
import { appTheme } from '@shared/theme/appTheme';
import { RequestEmailReviewDialog } from './RequestEmailReviewDialog';
import type { ComponentProps } from 'react';

vi.mock('@shared/api/contractors/getContractor', () => ({ getContractor: vi.fn() }));
const load = vi.mocked(getContractor);
const profile: ContractorProfile = {
  userId: 'vendor-1', roleId: 3, status: 'active', fullName: 'Иван Петров',
  phone: null, mail: 'contact@example.com', companyName: 'Учебная компания', inn: '1234567890',
  companyPhone: null, companyMail: 'company@example.com', address: 'Учебный адрес', note: null,
  createdAt: null, actions: normalizeUserActions(undefined),
};
const message = (email: string): RequestEmailPreview['messages'][number] => ({
  to_email: email, kind: 'request', subject: `Письмо ${email}`, html_content: '<p>Заявка</p>',
  text_content: 'Заявка', body_text: `Текст ${email}`, attachments: [],
  recipient_kind: 'additional', recipient_user_id: null, can_view_recipient: false,
});
const fixture = (): RequestEmailPreview => ({ messages: [
  { ...message('contact@example.com'), recipient_kind: 'contractor', recipient_user_id: 'vendor-1', can_view_recipient: true },
  message('extra@example.com'),
], warnings: [] });
const confirm = vi.fn();
const mount = (preview = fixture(), props: Partial<ComponentProps<typeof RequestEmailReviewDialog>> = {}) => render(<ThemeProvider theme={appTheme}>
  <RequestEmailReviewDialog preview={preview} additionalEmails={[]} onPreview={vi.fn()}
    summary={{ id: '123', description: 'Заявка', deadline: '2026-12-10T12:00:00Z', amount: null, files: [] }}
    fontStyles="" isPending={false} onCancel={vi.fn()} onConfirm={confirm} {...props} />
</ThemeProvider>);
const openInfo = (email = 'contact@example.com') => fireEvent.click(screen.getByRole('button', { name: `Информация о получателе ${email}` }));
const openMessage = (email = 'contact@example.com') => fireEvent.click(screen.getByRole('button', { name: `Предпросмотр письма для ${email}` }));
const openEditor = () => fireEvent.click(screen.getByRole('button', { name: /Редактировать письмо/ }));

describe('recipient information in email review', () => {
  beforeEach(() => { vi.clearAllMocks(); sessionStorage.clear(); load.mockResolvedValue(profile); });

  it('restores recipient exclusions, individual edits and uncommitted addresses after remount', async () => {
    const props = { editorKey: 'review-editor', onPreview: vi.fn().mockResolvedValue(fixture()) };
    const view = mount(fixture(), props);
    openMessage(); openEditor();
    fireEvent.change(screen.getByRole('textbox', { name: 'Тема письма' }), { target: { value: 'Сохранённая тема' } });
    fireEvent.change(screen.getByRole('textbox', { name: 'Текст письма' }), { target: { value: 'Сохранённый текст\nВторая строка' } });
    fireEvent.click(screen.getByRole('checkbox', { name: 'Включить extra@example.com в рассылку' }));
    fireEvent.change(screen.getByRole('textbox', { name: 'Добавить получателей' }), { target: { value: 'pending@example.com' } });
    view.unmount();
    mount(fixture(), { ...props, restored: true });
    expect(screen.getByRole('checkbox', { name: 'Включить extra@example.com в рассылку' })).not.toBeChecked();
    expect(screen.getByRole('textbox', { name: 'Добавить получателей' })).toHaveValue('pending@example.com');
    expect(screen.getByRole('button', { name: 'Отправить письма' })).toBeDisabled();
    openEditor();
    expect(screen.getByRole('textbox', { name: 'Тема письма' })).toHaveValue('Сохранённая тема');
    expect(screen.getByRole('textbox', { name: 'Текст письма' })).toHaveValue('Сохранённый текст\nВторая строка');
    fireEvent.click(screen.getByRole('button', { name: 'Обновить письма' }));
    await waitFor(() => expect(props.onPreview).toHaveBeenCalledWith(['pending@example.com'], {
      excluded_emails: ['extra@example.com'], overrides: [{ to_email: 'contact@example.com', subject: 'Сохранённая тема', body_text: 'Сохранённый текст\nВторая строка' }],
    }, expect.any(AbortSignal)));
    expect(confirm).not.toHaveBeenCalled();
  });

  it('allows a restored no-mail draft after preparation and blocks a failed specification restore', () => {
    const view = mount({ messages: [], warnings: [] }, { creating: true, restored: true, emailEnabled: false });
    expect(screen.getByRole('button', { name: 'Создать заявку' })).toBeEnabled();
    view.unmount();
    mount({ messages: [], warnings: [] }, { creating: true, restored: true, emailEnabled: false, restoreError: 'Не удалось восстановить спецификацию' });
    expect(screen.getByRole('button', { name: 'Создать заявку' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Повторить' })).toBeVisible();
  });

  it('loads the existing contractor card only when requested, without sending or changing a message', async () => {
    mount();
    expect(load).not.toHaveBeenCalled();
    openInfo();
    expect(await screen.findByText('Учебная компания')).toBeInTheDocument();
    expect(screen.getByText('1234567890')).toBeInTheDocument();
    expect(screen.getByText('Иван Петров')).toBeInTheDocument();
    expect(load).toHaveBeenCalledWith('vendor-1', expect.any(AbortSignal));
    expect(screen.queryByRole('textbox', { name: 'Тема письма' })).not.toBeInTheDocument();
    expect(confirm).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Отправить письма' })).toBeEnabled();
  });

  it('switches the recipient and keeps message edits separate, cancelling a pending card request', async () => {
    let finish!: (value: ContractorProfile) => void;
    load.mockReturnValue(new Promise(resolve => { finish = resolve; }));
    mount();
    openMessage();
    openEditor();
    fireEvent.change(screen.getByRole('textbox', { name: 'Тема письма' }), { target: { value: 'Персональная тема' } });
    openInfo();
    expect(within(screen.getByRole('region', { name: 'Информация о получателе contact@example.com' })).getByRole('status')).toHaveTextContent('Загружаем информацию');
    const signal = load.mock.calls[0][1]!;
    openMessage('extra@example.com');
    openEditor();
    expect(signal.aborted).toBe(true);
    expect(screen.getByRole('textbox', { name: 'Тема письма' })).toHaveValue('Письмо extra@example.com');
    openInfo('extra@example.com');
    expect(screen.getByText(/Карточка контрагента с этим адресом не найдена/)).toBeVisible();
    await act(async () => finish(profile));
    expect(screen.queryByText('Учебная компания')).not.toBeInTheDocument();
    openMessage();
    openEditor();
    expect(screen.getByRole('textbox', { name: 'Тема письма' })).toHaveValue('Персональная тема');
  });

  it('does not load a profile without an explicit backend action', () => {
    const preview = fixture();
    delete preview.messages[0].can_view_recipient;
    mount(preview);
    openInfo();
    expect(screen.getByText(/Просмотр его карточки недоступен/)).toBeInTheDocument();
    expect(load).not.toHaveBeenCalled();
  });

  it('shows a safe loading error and supports retry', async () => {
    load.mockRejectedValueOnce(new Error('private backend details'));
    mount();
    openInfo();
    await waitFor(() => expect(screen.getByText(/Не удалось загрузить информацию о получателе/)).toBeInTheDocument());
    expect(screen.queryByText('private backend details')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Повторить' }));
    expect(await screen.findByText('Учебная компания')).toBeInTheDocument();
  });

  it('aborts the card request when the review is closed', () => {
    load.mockReturnValue(new Promise(() => {}));
    const view = mount();
    openInfo();
    const signal = load.mock.calls[0][1]!;
    view.unmount();
    expect(signal.aborted).toBe(true);
  });

  it('starts with a compact overview and reveals each letter only on demand', () => {
    mount();
    expect(screen.getByRole('button', { name: 'Отмена' })).toHaveFocus();
    expect(document.querySelector('iframe')).not.toBeInTheDocument();
    expect(screen.queryByRole('textbox', { name: 'Тема письма' })).not.toBeInTheDocument();
    const button = screen.getByRole('button', { name: 'Предпросмотр письма для contact@example.com' });
    expect(button).toHaveAttribute('aria-expanded', 'false');
    openMessage();
    expect(button).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByTitle('Письмо для contact@example.com')).toHaveAttribute('sandbox', '');
    expect(screen.queryByRole('textbox', { name: 'Тема письма' })).not.toBeInTheDocument();
    openMessage('extra@example.com');
    expect(screen.queryByTitle('Письмо для contact@example.com')).not.toBeInTheDocument();
    expect(screen.getByTitle('Письмо для extra@example.com')).toBeInTheDocument();
    openMessage('extra@example.com');
    expect(document.querySelector('iframe')).not.toBeInTheDocument();
  });

  it('keeps confirmation blocked after edits until letters have been refreshed, even if panels are closed', async () => {
    const preview = fixture();
    const refresh = vi.fn(async () => preview);
    mount(preview, { onPreview: refresh });
    openMessage(); openEditor();
    fireEvent.change(screen.getByRole('textbox', { name: 'Тема письма' }), { target: { value: 'Новая тема' } });
    openMessage();
    expect(screen.getByRole('button', { name: 'Отправить письма' })).toBeDisabled();
    expect(screen.getByRole('status')).toHaveTextContent('Обновите письма перед отправкой');
    fireEvent.click(screen.getByRole('button', { name: 'Обновить письма' }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Отправить письма' })).toBeEnabled());
    expect(refresh).toHaveBeenCalledWith([], expect.objectContaining({ overrides: [expect.objectContaining({ to_email: 'contact@example.com', subject: 'Новая тема' })] }), expect.any(AbortSignal));
    expect(confirm).not.toHaveBeenCalled();
  });

  it('keeps excluded recipients reversible after refresh and never enables their letter preview', async () => {
    const preview = fixture();
    mount(preview, { onPreview: vi.fn(async () => ({ messages: [preview.messages[0]], warnings: [] })) });
    const checkbox = screen.getByRole('checkbox', { name: 'Включить extra@example.com в рассылку' });
    fireEvent.click(checkbox);
    expect(screen.getByRole('button', { name: 'Предпросмотр письма для extra@example.com' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Обновить письма' }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Отправить письма' })).toBeEnabled());
    expect(checkbox).not.toBeChecked();
    fireEvent.click(checkbox);
    expect(checkbox).toBeChecked();
    expect(screen.getByRole('button', { name: 'Отправить письма' })).toBeDisabled();
  });

  it('retains the no-mail creation flow and keeps warnings visible', async () => {
    mount({ messages: [], warnings: ['Почта отключена'] }, { creating: true, emailEnabled: false });
    expect(screen.getByText('Почта отключена')).toBeVisible();
    expect(screen.queryByRole('textbox', { name: 'Добавить получателей' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Создать заявку' }));
    await waitFor(() => expect(confirm).toHaveBeenCalledWith([], { excluded_emails: [], overrides: [] }));
  });

  it('does not send after an uncommitted address or invalid hidden edit and disables controls while pending', () => {
    const view = mount();
    fireEvent.change(screen.getByRole('textbox', { name: 'Добавить получателей' }), { target: { value: 'new@example.com' } });
    fireEvent.click(screen.getByRole('button', { name: 'Отправить письма' }));
    expect(confirm).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Отправить письма' })).toBeDisabled();
    openMessage(); openEditor();
    fireEvent.change(screen.getByRole('textbox', { name: 'Тема письма' }), { target: { value: '' } });
    openMessage();
    expect(screen.getByRole('status')).toHaveTextContent('Заполните тему и текст');
    expect(screen.getByRole('button', { name: 'Обновить письма' })).toBeDisabled();
    view.unmount();
    mount(fixture(), { isPending: true });
    expect(screen.getByRole('button', { name: 'Отмена' })).toBeDisabled();
    expect(screen.getByRole('checkbox', { name: 'Включить contact@example.com в рассылку' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Предпросмотр письма для contact@example.com' })).toBeDisabled();
  });
});
