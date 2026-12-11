import { fetchJson } from '../client';
import type { RequestDetailsFile } from '../requests/getRequestDetails';
import type { RequestContractorItem } from '../users/getRequestContractors';

export type OfferEmailSummary = { id: number; subject: string; sender_email: string; received_at: string };
export type OfferEmailDetail = { body: string; files: RequestDetailsFile[] };

export const listOfferEmails = (offerId: number, afterId = 0, signal?: AbortSignal) =>
  fetchJson<{ items: OfferEmailSummary[]; has_more: boolean }>(`/api/v1/offers/${offerId}/emails?after_id=${afterId}`,
    { signal }, 'Не удалось загрузить письма КП');

export const getOfferEmail = (offerId: number, emailId: number, signal?: AbortSignal) =>
  fetchJson<OfferEmailDetail>(`/api/v1/offers/${offerId}/emails/${emailId}`, { signal }, 'Не удалось загрузить письмо');

export const getContractorAssignmentOptions = (offerId: number, signal?: AbortSignal) =>
  fetchJson<{ data: { items: RequestContractorItem[] } }>(`/api/v1/offers/${offerId}/contractor-options`,
    { signal }, 'Не удалось загрузить контрагентов');

export const assignOfferContractor = (offerId: number, contractorUserId: string) =>
  fetchJson<{ offer_id: number; merged_from_offer_id: number | null }>(`/api/v1/offers/${offerId}/contractor`,
    { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ contractor_user_id: contractorUserId }) },
    'Не удалось указать контрагента');
