import { File as NodeFile } from 'node:buffer';
import { ThemeProvider } from '@mui/material/styles';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { appTheme } from '@shared/theme/appTheme';
import { apiFetch } from '@shared/api/client';
import { RequestUploadList } from './RequestUploadList';

vi.mock('@shared/api/client', () => ({ apiFetch: vi.fn() }));
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

it('opens a gallery of selected local files without uploading or changing form selections', async () => {
  vi.stubGlobal('File', NodeFile);
  const files = [new File(['First content'], 'first.txt'), new File(['Second content'], 'second.txt')];
  const change = vi.fn();
  render(<ThemeProvider theme={appTheme}><RequestUploadList files={files} hiddenKeys={[]} extractionKeys={[]}
    onHiddenChange={change} onExtractionChange={change} onRemove={change} /></ThemeProvider>);
  fireEvent.click(screen.getByRole('button', { name: 'second.txt' }));
  expect(await screen.findByText('Second content')).toBeInTheDocument();
  expect(screen.getByText('Файл 2 из 2')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Галерея' }));
  fireEvent.click(screen.getByRole('button', { name: 'Открыть вложение 1: first.txt' }));
  expect(await screen.findByText('First content')).toBeInTheDocument();
  expect(apiFetch).not.toHaveBeenCalled();
  expect(change).not.toHaveBeenCalled();
});
