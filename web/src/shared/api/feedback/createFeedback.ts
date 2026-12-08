import { fetchJson } from '../client';

export type CreateFeedbackPayload = {
  text: string;
  files?: File[];
};

type CreateFeedbackResponse = {
  data: {
    feedback_id: number;
  };
};

export const createFeedback = async (payload: CreateFeedbackPayload): Promise<number> => {
  const form = new FormData();
  form.append('text', payload.text);
  payload.files?.forEach((file) => form.append('files', file));
  const response = await fetchJson<CreateFeedbackResponse>(
    '/api/v1/feedback/with-files',
    {
      method: 'POST',
      body: form
    },
    'Не удалось отправить обратную связь'
  );

  return response.data.feedback_id;
};
