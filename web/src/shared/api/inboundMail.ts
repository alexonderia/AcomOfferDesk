import { fetchJson } from './client';
import type { RequestDetailsFile } from './requests/getRequestDetails';

export type InboundMailView = 'pending' | 'spam' | 'all';
export type InboundMailSummary = {
  id: number; subject: string; sender_email: string; received_at: string;
  routing_status: 'unassigned' | 'spam'; processing_status: string; reason_label: string;
  review: { total: number; spam: number; pending: number; my_decision: 'pending' | 'spam' | null };
  actions: { can_assign?: boolean; can_mark_spam?: boolean };
};
export type InboundMailDetail = InboundMailSummary & { body: string; files: RequestDetailsFile[] };
export type InboundMailRequestOption = { request_id: string; description: string | null };

export const listInboundMail = (view: InboundMailView, beforeId = 0, signal?: AbortSignal) =>
  fetchJson<{ items: InboundMailSummary[]; has_more: boolean }>(`/api/v1/inbound-mail?view=${view}&before_id=${beforeId}`,
    { signal }, 'Не удалось загрузить входящие письма');
export const getInboundMail = (id: number, signal?: AbortSignal) =>
  fetchJson<InboundMailDetail>(`/api/v1/inbound-mail/${id}`, { signal }, 'Не удалось загрузить письмо');
export const markInboundMailSpam = (id: number) =>
  fetchJson<InboundMailSummary>(`/api/v1/inbound-mail/${id}/spam`, { method: 'POST' }, 'Не удалось отметить письмо как спам');
export const getInboundMailRequests = (search: string, signal?: AbortSignal) =>
  fetchJson<{ items: InboundMailRequestOption[] }>(`/api/v1/inbound-mail/request-options?search=${encodeURIComponent(search)}`,
    { signal }, 'Не удалось загрузить доступные заявки');
export const assignInboundMail = (id: number, requestId: string) =>
  fetchJson<{ email_id: number; request_id: string; offer_id: number }>(`/api/v1/inbound-mail/${id}/assign`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ request_id: requestId }),
  }, 'Не удалось распределить письмо');
