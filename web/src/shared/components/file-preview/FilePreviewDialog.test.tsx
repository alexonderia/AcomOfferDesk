import { Blob as NodeBlob } from 'node:buffer';
import { ThemeProvider } from '@mui/material/styles';
import { Chip } from '@mui/material';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { apiFetch } from '@shared/api/client';
import { downloadFile } from '@shared/api/fileDownload';
import { appTheme } from '@shared/theme/appTheme';
import { FilePreviewDialog } from './FilePreviewDialog';
import { FilePreviewTrigger } from './FilePreviewTrigger';

vi.mock('@shared/api/client', () => ({ apiFetch: vi.fn() }));
vi.mock('@shared/api/fileDownload', () => ({ downloadFile: vi.fn() }));
vi.mock('@shared/lib/files/preview', async (original) => ({
  ...(await original<typeof import('@shared/lib/files/preview')>()),
  buildDocumentPreview: vi.fn().mockResolvedValue('<html><body>Document</body></html>'),
  buildSpreadsheetPreview: vi.fn().mockResolvedValue([
    { name: 'First', rows: [['First value']], truncated: false },
    { name: 'Second', rows: [['<script>unsafe()</script>']], truncated: false },
  ]),
}));

const fetchMock = vi.mocked(apiFetch);
const close = vi.fn();
const OriginalURL = URL;
const createObjectURL = vi.fn(() => 'blob:preview-image');
const revokeObjectURL = vi.fn();
const show = (name: string) => render(<ThemeProvider theme={appTheme}><FilePreviewDialog source={{ name, downloadUrl: '/api/v1/files/1/download' }} onClose={close} /></ThemeProvider>);

describe('file preview dialog', () => {
  it('offers gallery mode even for a standalone preview and preserves loaded content when returning', async () => {
    show('standalone.txt');
    await screen.findByText('Safe text <script>not executed</script>');
    fireEvent.click(screen.getByRole('button', { name: 'Увеличить' }));
    fireEvent.click(screen.getByRole('button', { name: 'Галерея' }));
    expect(screen.getByRole('region', { name: 'Галерея файлов' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Открыть вложение 1: standalone.txt' }));
    expect(screen.getByRole('button', { name: 'Просмотр файла' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByText('125%')).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  it('selects another document from the gallery grid and downloads that selected file', async () => {
    const gallery = { items: [
      { source: { name: 'first.txt', downloadUrl: '/api/v1/files/1/download' } },
      { source: { name: 'document.docx', downloadUrl: '/api/v1/files/2/download' } },
    ] };
    render(<ThemeProvider theme={appTheme}><FilePreviewDialog source={gallery.items[0].source} gallery={gallery} onClose={close} /></ThemeProvider>);
    await screen.findByText('Safe text <script>not executed</script>');
    fireEvent.click(screen.getByRole('button', { name: 'Галерея' }));
    fireEvent.click(screen.getByRole('button', { name: 'Открыть вложение 2: document.docx' }));
    expect(await screen.findByTitle('Документ document.docx')).toBeInTheDocument();
    expect(screen.getByText('Файл 2 из 2')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Скачать' }));
    await waitFor(() => expect(downloadFile).toHaveBeenLastCalledWith('/api/v1/files/2/download', 'document.docx'));
  });
  it('combines cached photos, Word, spreadsheets and text, resetting zoom and downloading the selected file', async () => {
    const staleDownload = vi.fn();
    const gallery = { title: 'Вложения отзыва', items: [
      { source: { name: 'photo.png', downloadUrl: '/api/v1/files/1/download' }, previewBlob: new Blob(['image']) },
      { source: { name: 'document.docx', downloadUrl: '/api/v1/files/2/download' } },
      { source: { name: 'table.xlsx', downloadUrl: '/api/v1/files/3/download' } },
      { source: { name: 'notes.txt', downloadUrl: '/api/v1/files/4/download' } },
    ] };
    const view = render(<ThemeProvider theme={appTheme}><FilePreviewDialog source={gallery.items[0].source} gallery={gallery} onClose={close} onDownload={staleDownload} /></ThemeProvider>);
    await waitFor(() => expect(screen.getByRole('button', { name: 'Увеличить' })).toBeEnabled());
    expect(fetchMock).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Увеличить' }));
    expect(screen.getByText('125%')).toBeInTheDocument();
    fireEvent.keyDown(screen.getByRole('dialog', { name: 'Вложения отзыва' }), { key: 'ArrowRight' });
    expect(await screen.findByTitle('Документ document.docx')).toBeInTheDocument();
    expect(screen.getByText('100%')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Следующее вложение' }));
    expect(await screen.findByText('First value')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Открыть вложение 4: notes.txt' }));
    expect(await screen.findByText('Safe text <script>not executed</script>')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Следующее вложение' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Скачать' }));
    await waitFor(() => expect(downloadFile).toHaveBeenLastCalledWith('/api/v1/files/4/download', 'notes.txt'));
    expect(staleDownload).not.toHaveBeenCalled();
    view.unmount();
    expect(revokeObjectURL).toHaveBeenCalled();
  });

  it('opens the requested document and keeps gallery navigation available after an authorization error', async () => {
    fetchMock.mockResolvedValueOnce(new Response('', { status: 403 }));
    const gallery = { initialIndex: 1, items: [
      { source: { name: 'first.txt', downloadUrl: '/api/v1/files/1/download' } },
      { source: { name: 'denied.txt', downloadUrl: '/api/v1/files/2/download' } },
    ] };
    render(<ThemeProvider theme={appTheme}><FilePreviewDialog source={gallery.items[0].source} gallery={gallery} onClose={close} /></ThemeProvider>);
    expect(await screen.findByRole('alert')).toHaveTextContent('Нет доступа');
    expect(screen.getByText('Файл 2 из 2')).toBeInTheDocument();
    fireEvent.keyDown(screen.getByRole('dialog', { name: 'Предпросмотр файла' }), { key: 'ArrowLeft' });
    expect(await screen.findByText('Safe text <script>not executed</script>')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.getByText('Файл 1 из 2')).toBeInTheDocument();
  });
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubGlobal('Blob', NodeBlob);
    vi.stubGlobal('URL', class extends OriginalURL {
      static createObjectURL = createObjectURL;
      static revokeObjectURL = revokeObjectURL;
    });
    fetchMock.mockImplementation(async () => new Response('Safe text <script>not executed</script>', { headers: { 'Content-Type': 'text/plain' } }));
    vi.mocked(downloadFile).mockResolvedValue(undefined);
  });
  afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

  it('keeps unsupported formats downloadable without fetching a preview', async () => {
    show('legacy.doc');
    expect(screen.getByRole('alert')).toHaveTextContent('Предпросмотр этого формата недоступен');
    expect(fetchMock).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Скачать' }));
    await waitFor(() => expect(downloadFile).toHaveBeenCalledWith('/api/v1/files/1/download', 'legacy.doc'));
  });

  it('renders text as text, never as active HTML', async () => {
    show('text.txt');
    expect(await screen.findByText('Safe text <script>not executed</script>')).toBeInTheDocument();
    expect(document.querySelector('script')).toBeNull();
  });

  it('retries a failed download even when preview is unsupported', async () => {
    vi.mocked(downloadFile).mockRejectedValueOnce(new Error('offline'));
    show('legacy.doc');
    fireEvent.click(screen.getByRole('button', { name: 'Скачать' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Повторить скачивание' }));
    await waitFor(() => expect(downloadFile).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(screen.queryByText(/Не удалось скачать файл/)).not.toBeInTheDocument());
  });

  it('restores focus after a temporarily disabled download button becomes available', async () => {
    let finish!: () => void;
    vi.mocked(downloadFile).mockReturnValueOnce(new Promise((resolve) => { finish = resolve; }));
    show('legacy.doc');
    const button = screen.getByRole('button', { name: 'Скачать' });
    act(() => button.focus());
    fireEvent.click(button);
    expect(button).toBeDisabled();
    act(() => button.blur());
    await act(async () => finish());
    await waitFor(() => expect(button).toHaveFocus());
  });

  it('shows authorization failures and allows retry', async () => {
    fetchMock.mockResolvedValueOnce(new Response('', { status: 403 }));
    show('text.txt');
    expect(await screen.findByRole('alert')).toHaveTextContent('Нет доступа');
    fireEvent.click(screen.getByRole('button', { name: 'Повторить' }));
    expect(await screen.findByText('Safe text <script>not executed</script>')).toBeInTheDocument();
  });

  it('revokes image object URLs when closed', async () => {
    const view = show('image.png');
    await waitFor(() => expect(document.querySelector('img')).not.toBeNull());
    const image = document.querySelector('img')!;
    Object.defineProperty(image, 'naturalWidth', { value: 100 });
    Object.defineProperty(image, 'naturalHeight', { value: 200 });
    fireEvent.load(image);
    expect(await screen.findByRole('img', { name: 'image.png' })).toHaveAttribute('src', 'blob:preview-image');
    view.unmount();
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:preview-image');
  });

  it('fits an image by viewport height and zooms without fetching it again', async () => {
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(800);
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(600);
    show('portrait.png');
    await waitFor(() => expect(document.querySelector('img')).not.toBeNull());
    const image = document.querySelector('img')!;
    Object.defineProperty(image, 'naturalWidth', { value: 1000 });
    Object.defineProperty(image, 'naturalHeight', { value: 2000 });
    fireEvent.load(image);
    expect(parseFloat(getComputedStyle(image).height)).toBe(584);
    fireEvent.click(screen.getByRole('button', { name: 'Увеличить' }));
    expect(screen.getByText('125%')).toBeInTheDocument();
    expect(parseFloat(getComputedStyle(image).height)).toBe(730);
    fireEvent.click(screen.getByRole('button', { name: 'Уменьшить' }));
    fireEvent.click(screen.getByRole('button', { name: 'Уменьшить' }));
    expect(parseFloat(getComputedStyle(image).height)).toBeCloseTo(438);
    fireEvent.click(screen.getByRole('button', { name: 'По высоте окна' }));
    expect(parseFloat(getComputedStyle(image).height)).toBe(584);
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  it('aborts a pending request when unmounted', async () => {
    fetchMock.mockImplementation(() => new Promise(() => {}));
    const view = show('text.txt');
    await waitFor(() => expect(fetchMock).toHaveBeenCalledOnce());
    const signal = fetchMock.mock.calls[0][1]?.signal;
    view.unmount();
    expect(signal?.aborted).toBe(true);
  });

  it('isolates converted Word HTML in a sandboxed iframe', async () => {
    show('document.docx');
    const frame = await screen.findByTitle('Документ document.docx');
    expect(frame).toHaveAttribute('sandbox', '');
    expect(frame).toHaveAttribute('referrerpolicy', 'no-referrer');
    expect(frame).toHaveAttribute('srcdoc', '<html><body>Document</body></html>');
  });

  it('switches spreadsheet sheets and treats cell markup as text', async () => {
    show('table.xlsx');
    expect(await screen.findByText('First value')).toBeInTheDocument();
    fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Лист' }));
    fireEvent.click(await screen.findByRole('option', { name: 'Second' }));
    expect(await screen.findByText('<script>unsafe()</script>')).toBeInTheDocument();
    expect(document.querySelector('script')).toBeNull();
  });

  it('does not navigate the parent row when opening or operating the preview', async () => {
    const rowClick = vi.fn();
    render(<ThemeProvider theme={appTheme}><div onClick={rowClick}>
      <FilePreviewTrigger source={{ name: 'legacy.doc', downloadUrl: '/api/v1/files/1/download' }}>
        {(open) => <Chip label="Attachment" onClick={open} />}
      </FilePreviewTrigger>
    </div></ThemeProvider>);
    fireEvent.click(screen.getByRole('button', { name: 'Attachment' }));
    await screen.findByRole('button', { name: 'Закрыть предпросмотр' });
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Скачать' })));
    fireEvent.click(screen.getByRole('button', { name: 'Закрыть предпросмотр' }));
    expect(rowClick).not.toHaveBeenCalled();
  });
});
