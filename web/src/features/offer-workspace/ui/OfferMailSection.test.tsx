import { ThemeProvider } from '@mui/material/styles';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { appTheme } from '@shared/theme/appTheme';
import * as api from '@shared/api/offers/offerMail';
import { AssignOfferContractor, OfferEmails } from './OfferMailSection';

vi.mock('@shared/api/offers/offerMail', () => ({
  listOfferEmails: vi.fn(), getOfferEmail: vi.fn(), getContractorAssignmentOptions: vi.fn(), assignOfferContractor: vi.fn(),
}));

const wrap = (children: React.ReactNode) => <ThemeProvider theme={appTheme}>{children}</ThemeProvider>;
const summary = { id: 1, sender_email: 'supplier@example.test', subject: 'Письмо с КП', received_at: '2026-12-11T10:00:00Z' };

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(api.listOfferEmails).mockResolvedValue({ items: [summary], has_more: false });
  vi.mocked(api.getOfferEmail).mockResolvedValue({ body: '<img src=x onerror=alert(1)>', files: [] });
  vi.mocked(api.getContractorAssignmentOptions).mockResolvedValue({ data: { items: [{ user_id: 'company',
    company_name: 'ООО Поставщик', full_name: null, mail: null, company_mail: 'supplier@example.test', can_select: true, disabled_reason: null }] } });
});

describe('Связанные письма', () => {
  it('не запрашивает письма без разрешающего action', () => {
    render(wrap(<OfferEmails offerId={1} enabled={false} />));
    expect(api.listOfferEmails).not.toHaveBeenCalled();
  });

  it('загружает содержимое по раскрытию и показывает HTML как безопасный текст', async () => {
    const { container } = render(wrap(<OfferEmails offerId={1} enabled />));
    const heading = await screen.findByRole('button', { name: /Письмо с КП/ });
    expect(api.getOfferEmail).not.toHaveBeenCalled();
    fireEvent.click(heading);
    expect(await screen.findByText('<img src=x onerror=alert(1)>')).toBeInTheDocument();
    expect(container.querySelector('img')).toBeNull();
  });

  it('не показывает поздний ответ от ранее выбранного КП', async () => {
    let resolveOld!: (value: { body: string; files: [] }) => void;
    vi.mocked(api.getOfferEmail).mockReturnValueOnce(new Promise(resolve => { resolveOld = resolve; }));
    const view = render(wrap(<OfferEmails offerId={1} enabled />));
    fireEvent.click(await screen.findByRole('button', { name: /Письмо с КП/ }));
    view.rerender(wrap(<OfferEmails offerId={2} enabled />));
    await act(async () => resolveOld({ body: 'Содержимое старого КП', files: [] }));
    expect(screen.queryByText('Содержимое старого КП')).not.toBeInTheDocument();
  });
});

describe('Назначение контрагента', () => {
  it('требует выбора, поддерживает клавиатуру и оставляет диалог при ошибке', async () => {
    vi.mocked(api.assignOfferContractor).mockRejectedValueOnce(new Error('Контрагент больше недоступен'));
    const assigned = vi.fn();
    render(wrap(<AssignOfferContractor offerId={10} onAssigned={assigned} />));
    await screen.findByRole('combobox');
    await waitFor(() => expect(api.getContractorAssignmentOptions).toHaveBeenCalled());
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Указать контрагента' })).toBeDisabled();
    const input = screen.getByRole('combobox');
    fireEvent.focus(input);
    fireEvent.keyDown(input, { key: 'ArrowDown' });
    await screen.findByRole('option', { name: 'ООО Поставщик' });
    fireEvent.keyDown(input, { key: 'ArrowDown' });
    fireEvent.keyDown(input, { key: 'Enter' });
    await waitFor(() => expect(screen.getByRole('button', { name: 'Указать контрагента' })).toBeEnabled());
    expect(api.assignOfferContractor).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Указать контрагента' }));
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).queryByRole('combobox')).not.toBeInTheDocument();
    expect(within(dialog).getByText(/После подтверждения изменить выбор нельзя/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Назначить' }));
    expect(await screen.findByText('Контрагент больше недоступен')).toBeInTheDocument();
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(assigned).not.toHaveBeenCalled();
  });
  it('сохраняет выбор после отмены подтверждения без запроса назначения', async () => {
    render(wrap(<AssignOfferContractor offerId={10} onAssigned={vi.fn()} />));
    const input = screen.getByRole('combobox');
    await waitFor(() => expect(input).toBeEnabled());
    fireEvent.change(input, { target: { value: 'Поставщик' } });
    fireEvent.click(await screen.findByRole('option', { name: 'ООО Поставщик' }));
    fireEvent.click(screen.getByRole('button', { name: 'Указать контрагента' }));
    fireEvent.click(screen.getByRole('button', { name: 'Отмена' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(input).toHaveValue('ООО Поставщик');
    expect(api.assignOfferContractor).not.toHaveBeenCalled();
  });
});
