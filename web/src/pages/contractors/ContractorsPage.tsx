import { Stack } from '@mui/material';
import { useCallback, useEffect, useState } from 'react';
import { useSetPageBreadcrumbActions } from '@app/layouts/PageBreadcrumbActions';
import { useAuth } from '@app/providers/AuthProvider';
import { ContractorCreateDialog } from '@features/contractors/components/ContractorCreateDialog';
import { ContractorsListView } from '@features/contractors/components/ContractorsListView';
import { ContractorBindingsDialog } from '@features/unit-hierarchy/ui/ContractorBindingsDialog';
import { listContractors } from '@shared/api/contractors/listContractors';
import { hasPermission } from '@shared/auth/permissions';
import { useSystemToasts } from '@shared/ui/toasts';

export const ContractorsPage = () => {
  const { session } = useAuth();
  const { showErrorToast } = useSystemToasts();
  const [contractors, setContractors] = useState<Awaited<ReturnType<typeof listContractors>>>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isCreateDialogOpen, setIsCreateDialogOpen] = useState(false);
  const [isBindingsDialogOpen, setIsBindingsDialogOpen] = useState(false);

  const canManageContractors = hasPermission(session, 'contractors.manual.create');
  const canManageBindings = (hasPermission(session, 'contractors.units.manage') || hasPermission(session, 'company_contacts.manage_any'));

  useSetPageBreadcrumbActions(null);

  const loadContractors = useCallback(async () => {
    setIsLoading(true);
    try {
      const items = await listContractors();
      setContractors(items);
    } catch (loadError) {
      setContractors([]);
      showErrorToast(loadError instanceof Error ? loadError.message : 'Не удалось загрузить контрагентов');
    } finally {
      setIsLoading(false);
    }
  }, [showErrorToast]);

  useEffect(() => {
    void loadContractors();
  }, [loadContractors]);

  return (
    <Stack spacing={2}>
      <ContractorsListView
        contractors={contractors}
        isLoading={isLoading}
        emptyMessage="Контрагенты не найдены"
        onStatusUpdated={loadContractors}
        onAddClick={canManageContractors ? () => setIsCreateDialogOpen(true) : undefined}
        onManageBindingsClick={canManageBindings ? () => setIsBindingsDialogOpen(true) : undefined}
      />
      <ContractorCreateDialog
        open={isCreateDialogOpen}
        onClose={() => setIsCreateDialogOpen(false)}
        onCreated={loadContractors}
      />
      {canManageBindings && isBindingsDialogOpen ? (
        <ContractorBindingsDialog
          open
          onClose={() => setIsBindingsDialogOpen(false)}
          onSaved={loadContractors}
        />
      ) : null}
    </Stack>
  );
};
