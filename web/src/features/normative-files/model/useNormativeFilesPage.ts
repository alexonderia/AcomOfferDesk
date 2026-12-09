import { useCallback, useEffect, useRef, useState } from 'react';
import {
  getNormativeFiles,
  getNormativeCatalogs,
  assignNormativeDepartment,
  type NormativeCatalog,
  updateNormativeFileStatus,
  type NormativeFileItem,
  type NormativeFileStatus,
} from '@shared/api/normative';

export const useNormativeFilesPage = () => {
  const [items, setItems] = useState<NormativeFileItem[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [updatingIds, setUpdatingIds] = useState<Set<number>>(new Set());
  const [catalogs, setCatalogs] = useState<NormativeCatalog[]>([]);
  const [assigningId, setAssigningId] = useState<number | null>(null);
  const epoch = useRef(0);

  const loadItems = useCallback(async () => {
    const loadEpoch = ++epoch.current;
    setIsLoading(true);
    setError(null);
    try {
      const [nextItems, nextCatalogs] = await Promise.all([getNormativeFiles(), getNormativeCatalogs()]);
      if (loadEpoch !== epoch.current) return;
      setItems(nextItems);
      setCatalogs(nextCatalogs);
    } catch (loadError) {
      if (loadEpoch !== epoch.current) return;
      setItems([]);
      setCatalogs([]);
      setError(loadError instanceof Error ? loadError.message : 'Не удалось загрузить нормативные документы');
    } finally {
      if (loadEpoch === epoch.current) setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadItems();
    return () => { epoch.current += 1; };
  }, [loadItems]);

  const handleStatusChange = useCallback(async (item: NormativeFileItem, nextStatus: NormativeFileStatus) => {
    if (item.status === nextStatus) {
      return;
    }

    const previousStatus = item.status;
    setItems((current) =>
      current.map((row) => (row.id === item.id ? { ...row, status: nextStatus } : row))
    );
    setUpdatingIds((current) => new Set(current).add(item.id));

    try {
      const updated = await updateNormativeFileStatus(item.id, nextStatus);
      setItems((current) => current.map((row) => (row.id === item.id ? updated : row)));
    } catch (updateError) {
      setItems((current) =>
        current.map((row) => (row.id === item.id ? { ...row, status: previousStatus } : row))
      );
      throw updateError;
    } finally {
      setUpdatingIds((current) => {
        const next = new Set(current);
        next.delete(item.id);
        return next;
      });
    }
  }, []);

  return {
    items,
    catalogs,
    canCreate: !isLoading && !error && catalogs.some((item) => item.can_create),
    assigningId,
    assignDepartment: async (id: number, unitId: number) => {
      setAssigningId(id);
      try {
        await assignNormativeDepartment(id, unitId);
        await loadItems();
      } finally {
        setAssigningId(null);
      }
    },
    isLoading,
    error,
    updatingIds,
    reload: loadItems,
    handleStatusChange,
  };
};
