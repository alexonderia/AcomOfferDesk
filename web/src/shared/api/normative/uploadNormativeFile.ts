import { fetchJson } from '@shared/api/client';

type UploadNormativeFileResponse = {
  data: {
    normative_id: number;
    file_id: number;
  };
};

export const uploadNormativeFile = async (file: File, unitId?: number): Promise<number> => {
  if (unitId === undefined) throw new Error('Выберите подразделение для нормативного документа');
  return await uploadNormativeFileToEndpoint(`/api/v1/normative-files?unit_id=${unitId}`, file);
};

export const replaceNormativeFile = async (normativeId: number, file: File): Promise<number> => {
  return await uploadNormativeFileToEndpoint(`/api/v1/normative-files/${normativeId}`, file);
};

const uploadNormativeFileToEndpoint = async (url: string, file: File): Promise<number> => {
  const formData = new FormData();
  formData.append('file', file, file.name);

  const response = await fetchJson<UploadNormativeFileResponse>(
    url,
    {
      method: 'POST',
      body: formData
    },
    'Не удалось загрузить нормативный документ'
  );

  return response.data.file_id;
};
