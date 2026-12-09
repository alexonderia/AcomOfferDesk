import { ThemeProvider } from '@mui/material/styles';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { appTheme } from '@shared/theme/appTheme';
import { assignNormativeDepartment, getNormativeCatalogs, getNormativeFiles, uploadNormativeFile } from '@shared/api/normative';
import { NormativeFilesPageView } from './NormativeFilesPageView';

vi.mock('@shared/api/normative', () => ({ getNormativeFiles: vi.fn(), getNormativeCatalogs: vi.fn(),
  assignNormativeDepartment: vi.fn(), updateNormativeFileStatus: vi.fn(), uploadNormativeFile: vi.fn(), replaceNormativeFile: vi.fn() }));
vi.mock('@shared/ui/toasts', () => ({ useSystemToasts: () => ({ showErrorToast: vi.fn(), showSuccessToast: vi.fn() }) }));
vi.mock('@shared/components/file-preview/FilePreviewTrigger', () => ({ FilePreviewTrigger: () => null }));

const renderView = () => render(<ThemeProvider theme={appTheme}><NormativeFilesPageView /></ThemeProvider>);

describe('NormativeFilesPageView department catalogs', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getNormativeCatalogs).mockResolvedValue([
      { unit_id: 10, name: 'Закупки', can_create: true }, { unit_id: 20, name: 'Проект', can_create: false },
    ]);
    vi.mocked(getNormativeFiles).mockResolvedValue([
      { id: 1, file_id: 11, unit_id: 10, original_name: 'norm-a.pdf', status: 'actual', created_at: '', download_url: '/files/11',
        actions: { can_download: true, can_replace: false, can_update_status: false, can_assign_department: false } },
      { id: 2, file_id: 12, unit_id: null, original_name: 'legacy.pdf', status: 'actual', created_at: '', download_url: '/files/12',
        actions: { can_download: true, can_replace: false, can_update_status: false, can_assign_department: true } },
    ]);
  });

  it('selects the upload department inside the shared dialog independently from the column filter', async () => {
    vi.mocked(getNormativeCatalogs).mockResolvedValue([
      { unit_id: 10, name: 'Закупки', can_create: true }, { unit_id: 20, name: 'Проект', can_create: true },
    ]);
    renderView();
    await screen.findByText('norm-a.pdf');
    expect(screen.queryByRole('combobox', { name: 'Каталог подразделения' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Фильтр: Подразделение' }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'Закупки' }));
    fireEvent.keyDown(document.activeElement!, { key: 'Escape', code: 'Escape' });
    expect(screen.queryByText('legacy.pdf')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Добавить документ' }));
    const dialog = await screen.findByRole('dialog', { name: 'Загрузка нормативного документа' });
    await waitFor(() => expect(within(dialog).getByRole('combobox', { name: 'Подразделение' })).toBeEnabled());
    expect(within(dialog).getByRole('button', { name: 'Загрузить документ' })).toBeDisabled();
    fireEvent.mouseDown(within(dialog).getByRole('combobox', { name: 'Подразделение' }));
    fireEvent.click(screen.getByRole('option', { name: 'Проект' }));
    const file = new File(['pdf'], 'new.pdf', { type: 'application/pdf' });
    fireEvent.change(dialog.querySelector('input[type="file"]')!, { target: { files: [file] } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Загрузить документ' }));
    await waitFor(() => expect(uploadNormativeFile).toHaveBeenCalledWith(file, 20));
  });

  it('filters unassigned documents through the department column and resets the filter', async () => {
    renderView();
    await screen.findByText('norm-a.pdf');
    fireEvent.click(screen.getByRole('button', { name: 'Фильтр: Подразделение' }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'Не распределён' }));
    expect(screen.queryByText('norm-a.pdf')).not.toBeInTheDocument();
    expect(screen.getByText('legacy.pdf')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Сбросить' }));
    expect(screen.getByText('norm-a.pdf')).toBeInTheDocument();
  });

  it('allocates a legacy document and hides operations with missing action flags', async () => {
    renderView();
    await screen.findByText('legacy.pdf');
    expect(screen.queryByRole('button', { name: 'Заменить' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Подразделение документа: legacy.pdf' }));
    fireEvent.click(screen.getByRole('radio', { name: 'Проект' }));
    fireEvent.click(screen.getByRole('button', { name: 'Сохранить' }));
    await waitFor(() => expect(assignNormativeDepartment).toHaveBeenCalledWith(2, 20));
  });

  it('shows current department and only permits one selection when moving a document', async () => {
    const items = await vi.mocked(getNormativeFiles)();
    items[0].actions!.can_assign_department = true;
    vi.mocked(getNormativeFiles).mockResolvedValue(items);
    renderView();
    await screen.findByText('norm-a.pdf');
    fireEvent.click(screen.getByRole('button', { name: 'Подразделение документа: norm-a.pdf' }));
    expect(screen.getByRole('radio', { name: 'Закупки' })).toBeChecked();
    expect(screen.getByRole('button', { name: 'Сохранить' })).toBeDisabled();
    fireEvent.click(screen.getByRole('radio', { name: 'Проект' }));
    expect(screen.getByRole('radio', { name: 'Закупки' })).not.toBeChecked();
    expect(screen.getByRole('radio', { name: 'Проект' })).toBeChecked();
    fireEvent.click(screen.getByRole('button', { name: 'Сохранить' }));
    await waitFor(() => expect(assignNormativeDepartment).toHaveBeenCalledWith(1, 20));
  });

  it('keeps read-only distribution unavailable and shows save errors without losing the selection', async () => {
    renderView();
    await screen.findByText('norm-a.pdf');
    fireEvent.click(screen.getByRole('button', { name: 'Подразделение документа: norm-a.pdf' }));
    expect(screen.getByRole('radio', { name: 'Проект' })).toBeDisabled();
    expect(screen.queryByRole('button', { name: 'Сохранить' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Закрыть' }));
    vi.mocked(assignNormativeDepartment).mockRejectedValueOnce(new Error('В этом подразделении уже есть документ с таким именем'));
    fireEvent.click(screen.getByRole('button', { name: 'Подразделение документа: legacy.pdf' }));
    fireEvent.click(screen.getByRole('radio', { name: 'Проект' }));
    fireEvent.click(screen.getByRole('button', { name: 'Сохранить' }));
    expect(await screen.findByText('В этом подразделении уже есть документ с таким именем')).toBeVisible();
    expect(screen.getByRole('radio', { name: 'Проект' })).toBeChecked();
  });

  it('shows a catalog load error and keeps upload unavailable', async () => {
    vi.mocked(getNormativeCatalogs).mockRejectedValue(new Error('Подразделения недоступны'));
    renderView();
    expect(await screen.findByRole('alert')).toHaveTextContent('Подразделения недоступны');
    expect(screen.queryByRole('button', { name: 'Добавить документ' })).not.toBeInTheDocument();
  });
});
