import { fetchJson  } from '../client';

import type { RequestEmailOptions } from './previewRequestEmails';

export type CreateRequestPayload = {
  id: string;
  normative_file_id: number;
  description?: string | null;
  deadline_at: string;
  initial_amount?: string | number | null;
  files: File[];
  source_files: File[];
  specification_confirmation: string;
  additional_emails?: string[];
  hidden_contractor_ids?: string[];
  email_options?: RequestEmailOptions;
};

export type CreateRequestResponse = {
  data: {
    request_id: string;
    file_ids: number[];
  };
};

export const createRequest = async (payload: CreateRequestPayload): Promise<CreateRequestResponse> => {
  const formData = new FormData();
  formData.append('id', payload.id.trim());
  formData.append('deadline_at', payload.deadline_at);
  formData.append('normative_file_id', String(payload.normative_file_id));
  if (payload.description) {
    formData.append('description', payload.description);
  }

  if (payload.initial_amount !== undefined && payload.initial_amount !== null && String(payload.initial_amount).trim() !== '') {
    formData.append('initial_amount', String(payload.initial_amount));
  }

  payload.files.forEach((file) => {
    formData.append('files', file, file.name);
  });
  payload.source_files.forEach((file) => formData.append('source_files', file, file.name));
  formData.append('specification_confirmation', payload.specification_confirmation);
  if (payload.email_options) formData.append('email_options', JSON.stringify(payload.email_options));

  payload.additional_emails?.forEach((email) => {
    formData.append('additional_emails', email);
  });

  payload.hidden_contractor_ids?.forEach((contractorId) => {
    formData.append('hidden_contractor_ids', contractorId);
  });

  return fetchJson<CreateRequestResponse>(
    '/api/v1/requests',
    {
      method: 'POST',
      body: formData
    },
    'Ошибка создания заявки'
  );
};
