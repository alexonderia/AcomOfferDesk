import { forwardRef, type ReactNode } from "react";
import { ThemeProvider } from "@mui/material/styles";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { RequestDetailsView } from "@features/request-details/ui/RequestDetailsView";
import { getRequestDetails } from "@shared/api/requests/getRequestDetails";
import { updateRequestDetails } from "@shared/api/requests/updateRequestDetails";
import { updateOfferStatus } from '@shared/api/offers/updateOfferStatus';
import { appTheme } from "@shared/theme/appTheme";

const routeState = vi.hoisted(() => ({ requestId: 17 }));

vi.mock('@app/providers/AuthProvider', () => ({
  useAuth: () => ({ session: { userId: 'request-details-viewer' } }),
}));

vi.mock("@features/request-details/model/useRequestDetails", () => ({
  useRequestDetails: () => ({
    navigate: vi.fn(),
    requestId: routeState.requestId,
  }),
}));

vi.mock("@shared/api/requests/getRequestDetails", () => ({
  getRequestDetails: vi.fn(),
}));
vi.mock('@shared/api/offers/updateOfferStatus', () => ({ updateOfferStatus: vi.fn() }));

vi.mock("@shared/api/requests/getRequestEconomists", () => ({
  getRequestEconomists: vi.fn().mockResolvedValue([]),
}));

vi.mock("@shared/api/plans", () => ({
  getPlanOptions: vi.fn().mockResolvedValue([]),
}));

vi.mock("@shared/api/requests/updateRequestDetails", () => ({
  updateRequestDetails: vi.fn(),
  uploadRequestFile: vi.fn(),
  deleteRequestFile: vi.fn(),
  uploadRequestSourceFile: vi.fn(),
  deleteRequestHiddenFile: vi.fn(),
}));

vi.mock("@shared/api/requests/sendRequestEmailNotifications", () => ({
  sendRequestEmailNotifications: vi.fn(),
}));

vi.mock("@shared/api/offers/markDeletedAlertViewed", () => ({
  markDeletedAlertViewed: vi.fn(),
}));

vi.mock("@shared/api/offers/updateOfferStatus", () => ({
  updateOfferStatus: vi.fn(),
}));

vi.mock("@shared/api/fileDownload", () => ({
  downloadFile: vi.fn(),
}));

vi.mock("@features/request-details/ui/RequestDetailsMainCard", () => ({
  RequestDetailsMainCard: (props: {
    canEditRequest: boolean;
    ownerWarning?: string | null;
    canUpdateRequestStatus?: boolean;
    canDeleteRequestFiles: boolean;
    canUploadRequestFiles: boolean;
    canEnterEditMode: boolean;
    onStartEdit: () => void;
    status: string;
    onStatusChange: (status: string) => void;
    onSave: () => void;
    deadline: string;
    onDeadlineChange: (value: string) => void;
    responsibleContact?: {
      fullName?: string | null;
      phone?: string | null;
      mail?: string | null;
    } | null;
    hiddenFilesSection?: ReactNode;
    planField?: ReactNode;
  }) => (
    <div data-testid="request-details-main-card">
      {props.ownerWarning ? <div role="alert">{props.ownerWarning}</div> : null}
      <div data-testid="main-can-edit-request">{String(props.canEditRequest)}</div>
      <div data-testid="main-can-update-request-status">{String(Boolean(props.canUpdateRequestStatus))}</div>
      <div data-testid="main-can-delete-request-files">{String(props.canDeleteRequestFiles)}</div>
      <div data-testid="main-can-upload-request-files">{String(props.canUploadRequestFiles)}</div>
      <div data-testid="main-can-enter-edit-mode">{String(props.canEnterEditMode)}</div>
      <div data-testid="main-contact-name">{props.responsibleContact?.fullName ?? ""}</div>
      <div data-testid="main-contact-phone">{props.responsibleContact?.phone ?? ""}</div>
      <div data-testid="main-contact-mail">{props.responsibleContact?.mail ?? ""}</div>
      <button type="button" onClick={props.onStartEdit}>Start editing</button>
      <button type="button" onClick={() => props.onStatusChange("closed")}>Close request</button>
      <button type="button" onClick={props.onSave}>Save request</button>
      <input aria-label="Дедлайн" value={props.deadline} onChange={(event) => props.onDeadlineChange(event.target.value)} />
      {props.hiddenFilesSection}
      {props.planField}
    </div>
  ),
}));

vi.mock("@features/request-details/ui/OffersTable", () => ({
  OffersTable: (props: { canChangeStatus?: boolean; onAddClick?: (() => void) | undefined; onStatusChange: (id: number, value: 'accepted' | 'rejected') => void }) => (
    <div data-testid="offers-table">
      <div data-testid="offers-can-change-status">{String(Boolean(props.canChangeStatus))}</div>
      <div data-testid="offers-has-add-click">{String(Boolean(props.onAddClick))}</div>
      <button onClick={() => props.onStatusChange(101, 'accepted')}>Принять КП</button>
      <button onClick={() => props.onStatusChange(101, 'rejected')}>Отклонить КП</button>
    </div>
  ),
}));

vi.mock("@features/request-details/ui/CreateManualOfferDialog", () => ({
  CreateManualOfferDialog: () => <div data-testid="create-manual-offer-dialog" />,
}));

vi.mock("@shared/components/AdditionalEmailsField", () => ({
  AdditionalEmailsField: forwardRef(() => <div data-testid="additional-emails-field" />),
}));

vi.mock("@shared/components/ToggleSection", () => ({
  ToggleSection: ({ children }: { children: ReactNode }) => <div>{children}</div>,
}));

const buildRequestDetails = (overrides?:
  Partial<{
    requestActions: {
      edit: boolean;
      update_status: boolean;
      change_owner: boolean;
      upload_file: boolean;
      delete_file: boolean;
      send_email_notifications: boolean;
      mark_deleted_alert_viewed: boolean;
      create_offer: boolean;
      view_amounts: boolean;
    };
    offerActions: { accept: boolean; reject: boolean };
  }>) => ({
  id: 17,
  id_user: "owner-1",
  owner_full_name: "Owner One",
  owner_phone: "+7 900 111-22-33",
  owner_mail: "owner@example.com",
  status: "open",
  status_label: "Open",
  initial_amount: 100,
  final_amount: 90,
  deadline_at: "2026-05-20T00:00:00Z",
  closed_at: null,
  id_offer: null,
  id_plan: null,
  plan_name: null,
  description: "Request details",
  created_at: "2026-05-19T00:00:00Z",
  updated_at: "2026-05-20T00:00:00Z",
  count_submitted: 0,
  count_deleted_alert: 0,
  count_accepted_total: 0,
  count_rejected_total: 0,
  files: [],
  offers: [
    {
      offer_id: 101,
      status: "submitted",
      offer_amount: 95,
      created_at: "2026-05-19T00:00:00Z",
      updated_at: "2026-05-20T00:00:00Z",
      files: [],
      actions: {
        open_workspace: true,
        view_contractor_info: true,
        edit_amount: true,
        accept: overrides?.offerActions?.accept ?? true,
        reject: overrides?.offerActions?.reject ?? true,
        delete: false,
        upload_file: false,
        delete_file: false,
      },
    },
  ],
  actions: {
    view_details: true,
    view_amounts: overrides?.requestActions?.view_amounts ?? true,
    edit: overrides?.requestActions?.edit ?? true,
    update_status: overrides?.requestActions?.update_status ?? true,
    change_owner: overrides?.requestActions?.change_owner ?? true,
    upload_file: overrides?.requestActions?.upload_file ?? true,
    delete_file: overrides?.requestActions?.delete_file ?? true,
    send_email_notifications: overrides?.requestActions?.send_email_notifications ?? true,
    mark_deleted_alert_viewed: overrides?.requestActions?.mark_deleted_alert_viewed ?? true,
    create_offer: overrides?.requestActions?.create_offer ?? true,
  },
});

const renderWithTheme = () =>
  render(
    <ThemeProvider theme={appTheme}>
      <RequestDetailsView />
    </ThemeProvider>
  );

describe("RequestDetailsView action-driven CTAs", () => {
  it('cancels a request status change and requires a fresh confirmation on reopening', async () => {
    vi.mocked(getRequestDetails).mockResolvedValue({ ...buildRequestDetails(), final_amount: 100, offers: [] } as never);
    vi.mocked(updateRequestDetails).mockResolvedValue(undefined as never);
    renderWithTheme();
    await screen.findByTestId('request-details-main-card');
    fireEvent.click(screen.getByRole('button', { name: 'Start editing' }));
    fireEvent.click(screen.getByRole('button', { name: 'Close request' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save request' }));
    const dialog = await screen.findByRole('dialog', { name: 'Изменение статуса заявки' });
    expect(dialog).toHaveTextContent('Закрыта');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Отмена' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(updateRequestDetails).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Save request' }));
    expect(updateRequestDetails).not.toHaveBeenCalled();
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Сохранить' }));
    await waitFor(() => expect(updateRequestDetails).toHaveBeenCalledOnce());
  });

  it.each(['Принять КП', 'Отклонить КП'])('uses a cancellable dialog for %s', async (label) => {
    vi.mocked(getRequestDetails).mockResolvedValue(buildRequestDetails() as never);
    const status = label === 'Принять КП' ? 'accepted' : 'rejected';
    vi.mocked(updateOfferStatus).mockResolvedValue({ offer: { id: 101, status } });
    renderWithTheme();
    await screen.findByTestId('request-details-main-card');
    fireEvent.click(screen.getByRole('button', { name: label }));
    const dialog = await screen.findByRole('dialog', { name: 'Изменение статуса КП' });
    expect(dialog).toHaveTextContent('101');
    expect(updateOfferStatus).not.toHaveBeenCalled();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Отмена' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(updateOfferStatus).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: label }));
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Подтвердить' }));
    await waitFor(() => expect(updateOfferStatus).toHaveBeenCalledExactlyOnceWith({ offer_id: 101, status }));
  });

  beforeEach(() => {
    routeState.requestId = 17;
    vi.mocked(getRequestDetails).mockReset();
    vi.mocked(updateRequestDetails).mockReset();
    vi.mocked(updateOfferStatus).mockReset();
  });

  it('ignores a slow response from the previous request after navigation', async () => {
    let resolveOld!: (value: never) => void;
    vi.mocked(getRequestDetails)
      .mockImplementationOnce(() => new Promise((resolve) => { resolveOld = resolve; }))
      .mockResolvedValue({ ...buildRequestDetails(), id: 18, owner_full_name: 'Новый ответственный' } as never);
    const view = renderWithTheme();
    routeState.requestId = 18;
    view.rerender(<ThemeProvider theme={appTheme}><RequestDetailsView /></ThemeProvider>);
    await waitFor(() => expect(screen.getByTestId('main-contact-name')).toHaveTextContent('Новый ответственный'));
    await act(async () => { resolveOld(buildRequestDetails() as never); });
    expect(screen.getByTestId('main-contact-name')).toHaveTextContent('Новый ответственный');
  });

  it('saves the selected deadline while the request remains under review', async () => {
    vi.mocked(getRequestDetails).mockResolvedValue({ ...buildRequestDetails(), status: 'review', deadline_at: '2100-05-20T00:00:00Z' } as never);
    renderWithTheme();
    await screen.findByTestId('request-details-main-card');
    fireEvent.click(screen.getByRole('button', { name: 'Start editing' }));
    fireEvent.change(screen.getByLabelText('Дедлайн'), { target: { value: '2100-06-15' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save request' }));

    await waitFor(() => expect(updateRequestDetails).toHaveBeenCalledWith(expect.objectContaining({
      deadline_at: expect.stringContaining('2100-06-15'),
      status: undefined,
    })));
  });

  it('passes the server owner warning to the request card', async () => {
    const warning = 'Заявка не распределена: ответственный сотрудник в чёрном списке.';
    vi.mocked(getRequestDetails).mockResolvedValue({ ...buildRequestDetails(), owner_warning: warning } as never);
    renderWithTheme();
    expect(await screen.findByRole('alert')).toHaveTextContent(warning);
  });

  it("enables critical request/offers controls when backend actions are true", async () => {
    vi.mocked(getRequestDetails).mockResolvedValue(buildRequestDetails() as never);

    renderWithTheme();

    await waitFor(() => {
      expect(screen.getByTestId("request-details-main-card")).toBeInTheDocument();
    });

    expect(screen.getByTestId("main-can-edit-request")).toHaveTextContent("true");
    expect(screen.getByTestId("main-can-update-request-status")).toHaveTextContent("true");
    expect(screen.getByTestId("main-can-delete-request-files")).toHaveTextContent("true");
    expect(screen.getByTestId("main-can-upload-request-files")).toHaveTextContent("true");
    expect(screen.getByTestId("main-can-enter-edit-mode")).toHaveTextContent("true");
    expect(screen.getByTestId("main-contact-name")).toHaveTextContent("Owner One");
    expect(screen.getByTestId("main-contact-phone")).toHaveTextContent("+7 900 111-22-33");
    expect(screen.getByTestId("main-contact-mail")).toHaveTextContent("owner@example.com");
    expect(screen.getByTestId("offers-can-change-status")).toHaveTextContent("true");
    expect(screen.getByTestId("offers-has-add-click")).toHaveTextContent("true");

    const sendEmailButton = screen.getByRole("button", { name: "Проверить и отправить" });
    expect(sendEmailButton).toBeEnabled();
  });

  it("disables or removes critical controls when backend actions are false", async () => {
    vi.mocked(getRequestDetails).mockResolvedValue(
      buildRequestDetails({
        requestActions: {
          edit: false,
          update_status: false,
          change_owner: false,
          upload_file: false,
          delete_file: false,
          send_email_notifications: false,
          mark_deleted_alert_viewed: false,
          create_offer: false,
          view_amounts: false,
        },
        offerActions: {
          accept: false,
          reject: false,
        },
      }) as never
    );

    renderWithTheme();

    await waitFor(() => {
      expect(screen.getByTestId("request-details-main-card")).toBeInTheDocument();
    });

    expect(screen.getByTestId("main-can-edit-request")).toHaveTextContent("false");
    expect(screen.getByTestId("main-can-update-request-status")).toHaveTextContent("false");
    expect(screen.getByTestId("main-can-delete-request-files")).toHaveTextContent("false");
    expect(screen.getByTestId("main-can-upload-request-files")).toHaveTextContent("false");
    expect(screen.getByTestId("main-can-enter-edit-mode")).toHaveTextContent("false");
    expect(screen.getByTestId("offers-can-change-status")).toHaveTextContent("false");
    expect(screen.getByTestId("offers-has-add-click")).toHaveTextContent("false");

    const sendEmailButton = screen.getByRole("button", { name: "Проверить и отправить" });
    expect(sendEmailButton).toBeDisabled();
  });

  it("shows plan name from request details when plan options are unavailable", async () => {
    vi.mocked(getRequestDetails).mockResolvedValueOnce({
      ...buildRequestDetails(),
      id_plan: 3,
      plan_name: "План закупок",
    } as never);

    renderWithTheme();

    expect(await screen.findByDisplayValue("План закупок")).toBeInTheDocument();
    expect(screen.queryByDisplayValue("План #3")).not.toBeInTheDocument();
  });

  it("enables edit entry point when backend allows owner change even if direct edit is disabled", async () => {
    vi.mocked(getRequestDetails).mockResolvedValue(
      buildRequestDetails({
        requestActions: {
          edit: false,
          update_status: false,
          change_owner: true,
          upload_file: false,
          delete_file: false,
          send_email_notifications: false,
          mark_deleted_alert_viewed: false,
          create_offer: false,
          view_amounts: false,
        },
        offerActions: {
          accept: false,
          reject: false,
        },
      }) as never
    );

    renderWithTheme();

    await waitFor(() => {
      expect(screen.getByTestId("request-details-main-card")).toBeInTheDocument();
    });

    expect(screen.getByTestId("main-can-edit-request")).toHaveTextContent("false");
    expect(screen.getByTestId("main-can-enter-edit-mode")).toHaveTextContent("true");
  });

  it("allows closing a zero-initial request with its positive stored final amount", async () => {
    const requestDetails = {
      ...buildRequestDetails(),
      initial_amount: 0,
      final_amount: 123.45,
      offers: [],
    };
    vi.mocked(getRequestDetails).mockResolvedValue(requestDetails as never);
    vi.mocked(updateRequestDetails).mockResolvedValue(undefined as never);

    renderWithTheme();

    await screen.findByTestId("request-details-main-card");
    fireEvent.click(screen.getByRole("button", { name: "Start editing" }));
    fireEvent.click(screen.getByRole("button", { name: "Close request" }));
    fireEvent.click(screen.getByRole("button", { name: "Save request" }));
    expect(updateRequestDetails).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Сохранить' }));

    await waitFor(() => {
      expect(updateRequestDetails).toHaveBeenCalledWith(expect.objectContaining({ status: "closed" }));
    });
  });

  it("blocks closing a request without an initial amount", async () => {
    const requestDetails = {
      ...buildRequestDetails(),
      initial_amount: null,
      final_amount: 123.45,
      offers: [],
    };
    vi.mocked(getRequestDetails).mockResolvedValue(requestDetails as never);
    vi.mocked(updateRequestDetails).mockResolvedValue(undefined as never);

    renderWithTheme();

    await screen.findByTestId("request-details-main-card");
    fireEvent.click(screen.getByRole("button", { name: "Start editing" }));
    fireEvent.click(screen.getByRole("button", { name: "Close request" }));
    fireEvent.click(screen.getByRole("button", { name: "Save request" }));

    expect(updateRequestDetails).not.toHaveBeenCalled();
  });

  it("allows the initial amount when the accepted offer has no amount", async () => {
    const requestDetails = {
      ...buildRequestDetails(),
      final_amount: 100,
      offers: [
        {
          ...buildRequestDetails().offers[0],
          status: "accepted",
          offer_amount: null,
        },
      ],
    };
    vi.mocked(getRequestDetails).mockResolvedValue(requestDetails as never);
    vi.mocked(updateRequestDetails).mockResolvedValue(undefined as never);

    renderWithTheme();

    await screen.findByTestId("request-details-main-card");
    fireEvent.click(screen.getByRole("button", { name: "Start editing" }));
    fireEvent.click(screen.getByRole("button", { name: "Close request" }));
    fireEvent.click(screen.getByRole("button", { name: "Save request" }));
    fireEvent.click(screen.getByRole('button', { name: 'Сохранить' }));

    await waitFor(() => {
      expect(updateRequestDetails).toHaveBeenCalledWith(expect.objectContaining({ status: "closed" }));
    });
  });
});
