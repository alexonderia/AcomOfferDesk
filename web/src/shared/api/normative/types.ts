export type NormativeFileStatus = 'actual' | 'outdated';

export type NormativeFileItem = {
  id: number;
  file_id: number;
  original_name: string;
  status: NormativeFileStatus;
  created_at: string;
  download_url: string;
  unit_id?: number | null;
  unit_name?: string | null;
  actions?: {
    can_download: boolean;
    can_replace: boolean;
    can_update_status: boolean;
    can_assign_department: boolean;
  };
};

export type NormativeCatalog = {
  unit_id: number;
  name: string;
  can_create: boolean;
};

export const normativeFileStatusLabels: Record<NormativeFileStatus, string> = {
  actual: 'Актуальный',
  outdated: 'Неактуальный',
};
