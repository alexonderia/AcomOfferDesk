import { fetchJson, fetchEmpty } from '@shared/api/client';

type UploadResponse = { data: { offer_id: number; file_id: number } };
type UpdateOfferAmountResponse = { data: { offer_id: number; offer_amount: number } };

export const uploadOfferFile = async (offerId: number, file: File) => {
  const formData = new FormData();
  formData.set('file', file);

  const response = await fetchJson<UploadResponse>(
    `/api/v1/offers/${offerId}/files`,
    {
      method: 'POST',
      body: formData
    },
    'Не удалось загрузить файл'
  );

  return response.data;
};

export const deleteOfferFile = async (offerId: number, fileId: number) => {
  await fetchEmpty(
    `/api/v1/offers/${offerId}/files/${fileId}`,
    { method: 'DELETE' },
    'Не удалось удалить файл'
  );
};

export const updateOfferAmount = async (offerId: number, offerAmount: number) => {
  const response = await fetchJson<UpdateOfferAmountResponse>(
    `/api/v1/offers/${offerId}`,
    {
      method: 'PATCH',
      body: JSON.stringify({ offer_amount: offerAmount })
    },
    'Не удалось сохранить сумму КП'
  );

  return response.data;
};
