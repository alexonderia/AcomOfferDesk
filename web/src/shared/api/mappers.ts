import type { RequestEntity } from '@entities/request';
import type { RequestWithOfferStats } from './requests/getRequests';

type BackendRequestActionFlags = {
  can_view_details?: boolean;
  can_view_amounts?: boolean;
  can_edit?: boolean;
  can_update_status?: boolean;
  can_change_owner?: boolean;
  can_upload_files?: boolean;
  can_delete_files?: boolean;
  can_send_email_notifications?: boolean;
  can_mark_deleted_alert_viewed?: boolean;
  can_create_offer?: boolean;
};

type BackendOfferActionFlags = {
  can_assign_contractor?: boolean;
  can_view_emails?: boolean;
  can_open_workspace?: boolean;
  can_view_contractor_info?: boolean;
  can_edit_amount?: boolean;
  can_accept?: boolean;
  can_reject?: boolean;
  can_delete?: boolean;
  can_upload_files?: boolean;
  can_delete_files?: boolean;
};


type BackendUserActionFlags = {
  can_manage_access?: boolean;
  can_reset_password?: boolean;
  can_view_profile?: boolean;
  can_update_status?: boolean;
  can_manage_contractor_unit_bindings?: boolean;
  can_update_role?: boolean;
  can_update_manager?: boolean;
  can_manage_own_profile?: boolean;
  can_manage_credentials?: boolean;
  can_manage_company_contacts?: boolean;
  can_manage_own_unavailability?: boolean;
  can_manage_subordinate_unavailability?: boolean;
  can_manage_manual_contractor?: boolean;
};

export type RequestActions = {
  view_details: boolean;
  view_amounts: boolean;
  edit: boolean;
  update_status: boolean;
  change_owner: boolean;
  upload_file: boolean;
  delete_file: boolean;
  send_email_notifications: boolean;
  mark_deleted_alert_viewed: boolean;
  create_offer: boolean;
};

export type OfferActions = {
  assign_contractor?: boolean;
  view_emails?: boolean;
  open_workspace: boolean;
  view_contractor_info: boolean;
  edit_amount: boolean;
  accept: boolean;
  reject: boolean;
  delete: boolean;
  upload_file: boolean;
  delete_file: boolean;
};


export type UserActions = {
  manage_access: boolean;
  reset_password: boolean;
  view_profile: boolean;
  update_status: boolean;
  manage_contractor_unit_bindings: boolean;
  update_role: boolean;
  update_manager: boolean;
  manage_own_profile: boolean;
  manage_credentials: boolean;
  manage_company_contacts: boolean;
  manage_own_unavailability: boolean;
  manage_subordinate_unavailability: boolean;
  manage_manual_contractor: boolean;
};

export const normalizeRequestActions = (actions?: BackendRequestActionFlags): RequestActions => ({
  view_details: Boolean(actions?.can_view_details),
  view_amounts: Boolean(actions?.can_view_amounts),
  edit: Boolean(actions?.can_edit),
  update_status: Boolean(actions?.can_update_status),
  change_owner: Boolean(actions?.can_change_owner),
  upload_file: Boolean(actions?.can_upload_files),
  delete_file: Boolean(actions?.can_delete_files),
  send_email_notifications: Boolean(actions?.can_send_email_notifications),
  mark_deleted_alert_viewed: Boolean(actions?.can_mark_deleted_alert_viewed),
  create_offer: Boolean(actions?.can_create_offer)
});

export const normalizeOfferActions = (actions?: BackendOfferActionFlags): OfferActions => ({
  assign_contractor: Boolean(actions?.can_assign_contractor),
  view_emails: Boolean(actions?.can_view_emails),
  open_workspace: Boolean(actions?.can_open_workspace),
  view_contractor_info: Boolean(actions?.can_view_contractor_info),
  edit_amount: Boolean(actions?.can_edit_amount),
  accept: Boolean(actions?.can_accept),
  reject: Boolean(actions?.can_reject),
  delete: Boolean(actions?.can_delete),
  upload_file: Boolean(actions?.can_upload_files),
  delete_file: Boolean(actions?.can_delete_files)
});


export const normalizeUserActions = (actions?: BackendUserActionFlags): UserActions => ({
  manage_access: Boolean(actions?.can_manage_access),
  reset_password: Boolean(actions?.can_reset_password),
  view_profile: Boolean(actions?.can_view_profile),
  update_status: Boolean(actions?.can_update_status),
  manage_contractor_unit_bindings: Boolean(actions?.can_manage_contractor_unit_bindings),
  update_role: Boolean(actions?.can_update_role),
  update_manager: Boolean(actions?.can_update_manager),
  manage_own_profile: Boolean(actions?.can_manage_own_profile),
  manage_credentials: Boolean(actions?.can_manage_credentials),
  manage_company_contacts: Boolean(actions?.can_manage_company_contacts),
  manage_own_unavailability: Boolean(actions?.can_manage_own_unavailability),
  manage_subordinate_unavailability: Boolean(actions?.can_manage_subordinate_unavailability),
  manage_manual_contractor: Boolean(actions?.can_manage_manual_contractor)
});

export const mapRequestEntityToSummary = (
  item: RequestEntity & {
    actions?: BackendRequestActionFlags;
    offers?: Array<{
      id?: number;
      offer_id?: number;
      status: string;
      actions?: BackendOfferActionFlags;
    }>;
  }
): RequestWithOfferStats => ({
  id: item.request_id,
  id_user: item.owner_user_id,
  owner_full_name: item.owner_full_name ?? null,
  owner_warning: item.owner_warning ?? null,
  status: item.status,
  status_label: item.status_label,
  deadline_at: item.deadline_at,
  closed_at: item.closed_at,
  id_offer: item.chosen_offer_id,
  description: item.description,
  created_at: item.created_at,
  updated_at: item.updated_at,
  count_submitted: item.stats?.count_submitted ?? 0,
  count_deleted_alert: item.stats?.count_deleted_alert ?? 0,
  count_accepted_total: item.stats?.count_accepted_total ?? 0,
  count_rejected_total: item.stats?.count_rejected_total ?? 0,
  files: item.files,
  actions: normalizeRequestActions(item.actions),
  offers: item.offers?.map((offer) => ({
    id: offer.id ?? offer.offer_id ?? 0,
    status: offer.status,
    actions: normalizeOfferActions(offer.actions)
  }))
});
