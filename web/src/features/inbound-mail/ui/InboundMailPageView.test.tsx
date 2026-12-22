import { ThemeProvider } from '@mui/material/styles';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { appTheme } from '@shared/theme/appTheme';
import * as api from '@shared/api/inboundMail';
import { InboundMailPageView } from './InboundMailPageView';

vi.mock('@shared/api/inboundMail', () => ({ listInboundMail: vi.fn(), getInboundMail: vi.fn(),
  getInboundMailRequests: vi.fn(), assignInboundMail: vi.fn(), markInboundMailSpam: vi.fn() }));
vi.mock('@shared/ui/toasts', () => ({ useSystemToasts: () => ({ showSystemToast: vi.fn() }) }));
const summary: api.InboundMailSummary = { id: 7, subject: 'КП без кода', sender_email: 'unknown@example.test',
  received_at: '2026-12-11T10:00:00Z', routing_status: 'unassigned', processing_status: 'processed', reason_label: 'Нет кода',
  review: { total: 2, spam: 1, pending: 1, my_decision: 'pending' }, actions: { can_assign: true, can_mark_spam: true } };
const mount = () => render(<ThemeProvider theme={appTheme}><InboundMailPageView /></ThemeProvider>);
beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(api.listInboundMail).mockResolvedValue({ items: [summary], has_more: false });
  vi.mocked(api.getInboundMail).mockResolvedValue({ ...summary, body: '<img src=x onerror=alert(1)>', files: [] });
  vi.mocked(api.getInboundMailRequests).mockResolvedValue({ items: [{ request_id: '17', description: 'Поставка' }] });
});

describe('Отстойник входящей почты', () => {
  it('сортирует письма от новых к старым и раскрывает сведения только в info-подсказке', async () => {
    vi.mocked(api.listInboundMail).mockResolvedValue({ items: [summary, {
      ...summary, id: 8, subject: 'Новое письмо', received_at: '2026-12-11T11:00:00Z',
    }], has_more: false });
    mount();
    const headers = await screen.findAllByRole('button', { name: /Открыть письмо №/ });
    expect(headers.map(header => header.getAttribute('aria-label'))).toEqual(['Открыть письмо №8', 'Открыть письмо №7']);
    expect(screen.queryByText('Нет кода')).not.toBeInTheDocument();
    fireEvent.mouseOver(screen.getByRole('button', { name: 'Сведения о распределении письма №7' }));
    expect(await screen.findByRole('tooltip')).toHaveTextContent('Нет кода');
    expect(screen.getByRole('tooltip')).toHaveTextContent('Голосов «Спам»: 1 из 2');
  });
  it('показывает личные голоса и безопасный текст, затем убирает письмо после голосования', async () => {
    vi.mocked(api.markInboundMailSpam).mockResolvedValue({ ...summary, routing_status: 'spam' });
    const { container } = mount();
    fireEvent.click(await screen.findByRole('button', { name: 'Открыть письмо №7' }));
    expect(await screen.findByText('<img src=x onerror=alert(1)>')).toBeInTheDocument();
    expect(container.querySelector('img')).toBeNull();
    vi.mocked(api.listInboundMail).mockResolvedValue({ items: [], has_more: false });
    fireEvent.click(screen.getByRole('button', { name: 'Это спам' }));
    expect(await screen.findByText('Писем в этом списке нет.')).toBeInTheDocument();
    expect(api.markInboundMailSpam).toHaveBeenCalledWith(7);
  });

  it('скрывает действия без серверных action flags', async () => {
    vi.mocked(api.getInboundMail).mockResolvedValue({ ...summary, actions: {}, body: 'Текст', files: [] });
    mount();
    fireEvent.click(await screen.findByRole('button', { name: 'Открыть письмо №7' }));
    await screen.findByText('Текст');
    expect(screen.queryByRole('button', { name: 'Это спам' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Указать заявку' })).not.toBeInTheDocument();
  });

  it('отменяет чтение при закрытии и игнорирует позднее содержимое', async () => {
    let resolve!: (value: api.InboundMailDetail) => void;
    vi.mocked(api.getInboundMail).mockReturnValue(new Promise(done => { resolve = done; }));
    mount();
    fireEvent.click(await screen.findByRole('button', { name: 'Открыть письмо №7' }));
    fireEvent.click(screen.getByRole('button', { name: 'Закрыть' }));
    await act(async () => resolve({ ...summary, body: 'Поздний ответ', files: [] }));
    expect(screen.queryByText('Поздний ответ')).not.toBeInTheDocument();
    await waitFor(() => expect(vi.mocked(api.getInboundMail).mock.calls[0][1]?.aborted).toBe(true));
  });
});
