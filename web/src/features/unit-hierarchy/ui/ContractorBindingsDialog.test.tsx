import { ThemeProvider } from '@mui/material/styles';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { appTheme } from '@shared/theme/appTheme';
import { ContractorBindingsDialog } from './ContractorBindingsDialog';

const mocks = vi.hoisted(() => ({ list: vi.fn(), save: vi.fn() }));
vi.mock('@shared/api/contractors/listContractors', () => ({ listContractorsTable: mocks.list }));
vi.mock('@shared/api/contractors/updateContractorRootUnits', () => ({ updateContractorRootUnits: mocks.save }));
vi.mock('@shared/ui/toasts', () => ({ useSystemToasts: () => ({ showSystemToast: vi.fn(), showErrorToast: vi.fn() }), useToastMessageEffect: vi.fn() }));

const ownBinding = { contractorUserId: 'company', canManage: true,
  items: [{ unitId: 10, unitName: 'Своё подразделение', isBound: false, canManage: true }] };
const renderDialog = () => render(<ThemeProvider theme={appTheme}>
  <ContractorBindingsDialog open departmentName="Своё подразделение" onClose={() => {}} onSaved={() => {}} />
</ThemeProvider>);

describe('ContractorBindingsDialog', () => {
  beforeEach(() => {
    mocks.list.mockReset(); mocks.save.mockReset();
    mocks.list.mockResolvedValue({ total: 101, items: [{ userId: 'company', companyName: 'ООО Ромашка', fullName: null, rootUnits: ownBinding }] });
    mocks.save.mockResolvedValue({ ...ownBinding, items: [{ ...ownBinding.items[0], isBound: true }] });
  });

  it('loads the binding catalog and submits only manageable roots', async () => {
    renderDialog();
    const checkbox = await screen.findByRole('checkbox', { name: 'Своё подразделение' });
    expect(mocks.list).toHaveBeenCalledWith(expect.objectContaining({ forUnitBindings: true, offset: 0 }));
    expect(screen.getByText('ООО Ромашка')).toBeVisible();
    expect(screen.getByRole('button', { name: 'Сохранить' })).toBeDisabled();
    fireEvent.click(checkbox);
    expect(screen.getByRole('button', { name: 'Следующая страница' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Сохранить' }));
    await waitFor(() => expect(mocks.save).toHaveBeenCalledWith('company', [10]));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Сохранить' })).toBeDisabled());
  });

  it('paginates the catalog beyond the first hundred contractors', async () => {
    renderDialog();
    await screen.findByText('ООО Ромашка');
    fireEvent.click(screen.getByRole('button', { name: 'Следующая страница' }));
    await waitFor(() => expect(mocks.list).toHaveBeenCalledWith(expect.objectContaining({ offset: 100 })));
  });
});
