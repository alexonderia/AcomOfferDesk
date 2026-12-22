import { fetchJson } from '../client';
import type { NormativeCatalog, NormativeFileItem, NormativeFileStatus } from './types';

type NormativeFileListResponse = {
  data: {
    items: NormativeFileItem[];
  };
};

export const getNormativeFiles = async (status?: NormativeFileStatus, unitId?: number): Promise<NormativeFileItem[]> => {
  const params = new URLSearchParams();
  if (status) params.set('status', status);
  if (unitId !== undefined) params.set('unit_id', String(unitId));
  const query = params.size ? `?${params}` : '';
  const response = await fetchJson<NormativeFileListResponse>(
    `/api/v1/normative-files${query}`,
    { method: 'GET' },
    'Не удалось загрузить нормативные документы'
  );

  return response.data.items;
};

export const getNormativeCatalogs = async (): Promise<NormativeCatalog[]> => {
  const response = await fetchJson<{ data: { items: NormativeCatalog[] } }>(
    '/api/v1/normative-files/catalogs', { method: 'GET' }, 'Не удалось загрузить подразделения нормативов'
  );
  return response.data.items;
};

export const assignNormativeDepartment = async (id: number, unitId: number): Promise<void> => {
  await fetchJson(`/api/v1/normative-files/${id}/department`, {
    method: 'PATCH', body: JSON.stringify({ unit_id: unitId }),
  }, 'Не удалось назначить подразделение');
};
