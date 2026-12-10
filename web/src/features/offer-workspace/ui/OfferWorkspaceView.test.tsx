import { ThemeProvider } from "@mui/material/styles";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { OfferWorkspaceView } from "@features/offer-workspace/ui/OfferWorkspaceView";
import { appTheme } from "@shared/theme/appTheme";
const useOfferWorkspaceMock = vi.fn();
const showErrorToastMock = vi.fn();
vi.mock("@features/offer-workspace/model/useOfferWorkspace", () => ({
    useOfferWorkspace: () => useOfferWorkspaceMock(),
}));
vi.mock("@shared/ui/toasts", () => ({
    useSystemToasts: () => ({
        showErrorToast: showErrorToastMock,
        showSuccessToast: vi.fn(),
        showSystemToast: vi.fn(),
    }),
}));
vi.mock("@shared/api/fileDownload", () => ({
    downloadFile: vi.fn(),
}));
vi.mock("@features/request-details/ui/RequestDetailsMainCard", () => ({
    RequestDetailsMainCard: (props: {
        responsibleContact?: {
            fullName?: string | null;
            phone?: string | null;
            mail?: string | null;
        } | null;
    }) => (<div data-testid="workspace-request-card">
      <div data-testid="workspace-contact-name">{props.responsibleContact?.fullName ?? ""}</div>
      <div data-testid="workspace-contact-phone">{props.responsibleContact?.phone ?? ""}</div>
      <div data-testid="workspace-contact-mail">{props.responsibleContact?.mail ?? ""}</div>
    </div>),
}));
const buildWorkspaceHookState = (overrides?: Partial<{
    isContractor: boolean;
    canUpload: boolean;
    canDeleteFile: boolean;
    canSendMessage: boolean;
    canViewMessages: boolean;
    canSendMessageWithAttachments: boolean;
    canEditOfferStatus: boolean;
    canEditOfferAmount: boolean;
    canDeleteOffer: boolean;
    createOffer: boolean;
    offerAccept: boolean;
    offerReject: boolean;
    offerEditAmount: boolean;
    offerUploadFile: boolean;
    offerDeleteFile: boolean;
    offerDelete: boolean;
    errorMessage: string | null;
    permissions: string[];
    requestStatus: "open" | "review" | "closed" | "cancelled";
}>) => {
    const selectedOffer = {
        offer_id: 101,
        contractor_user_id: "contractor-1",
        status: "submitted",
        status_label: "Submitted",
        offer_amount: 120,
        created_at: "2026-05-20T00:00:00Z",
        updated_at: "2026-05-20T00:00:00Z",
        files: [
            {
                id: 1,
                path: "offers/1/spec.pdf",
                name: "spec.pdf",
                download_url: "/api/v1/files/1",
            },
        ],
        actions: {
            open_workspace: true,
            view_contractor_info: true,
            edit_amount: overrides?.offerEditAmount ?? true,
            accept: overrides?.offerAccept ?? false,
            reject: overrides?.offerReject ?? false,
            delete: overrides?.offerDelete ?? true,
            upload_file: overrides?.offerUploadFile ?? true,
            delete_file: overrides?.offerDeleteFile ?? true,
        },
    };
    return {
        session: { login: "u-1", permissions: overrides?.permissions ?? ["offers.update"] },
        workspace: {
            request: {
                request_id: 17,
                description: "Workspace request",
                status: overrides?.requestStatus ?? "open",
                status_label: "Open",
                owner_full_name: "Owner One",
                owner_phone: "+7 900 222-33-44",
                owner_mail: "workspace-owner@example.com",
                initial_amount: 150,
                final_amount: 120,
                deadline_at: "2026-05-31T00:00:00Z",
                created_at: "2026-05-20T00:00:00Z",
                updated_at: "2026-05-20T00:00:00Z",
                closed_at: null,
                files: [],
                actions: {
                    view_details: true,
                    view_amounts: true,
                    edit: false,
                    update_status: false,
                    change_owner: false,
                    upload_file: false,
                    delete_file: false,
                    send_email_notifications: false,
                    mark_deleted_alert_viewed: false,
                    create_offer: overrides?.createOffer ?? true,
                },
            },
            offer: selectedOffer,
            offers: [selectedOffer],
            profile: null,
            company_contacts: null,
            chatActions: {
                read_messages: true,
                send_message: overrides?.canSendMessage ?? true,
                attach_file: overrides?.canSendMessageWithAttachments ?? true,
                mark_messages_received: true,
                mark_messages_read: true,
            },
        },
        contractorInfo: null,
        selectedOffer,
        sortedOffers: [selectedOffer],
        setSelectedOfferId: vi.fn(),
        fileInputRef: { current: null },
        isLoading: false,
        errorMessage: overrides?.errorMessage ?? null,
        isChatOpen: true,
        setIsChatOpen: vi.fn(),
        offerDecisionStatus: "" as const,
        isUpdatingOfferStatus: false,
        isUpdatingOfferAmount: false,
        messages: [],
        typingUserIds: [],
        isSending: false,
        canUpload: overrides?.canUpload ?? true,
        canDeleteFile: overrides?.canDeleteFile ?? true,
        canSendMessage: overrides?.canSendMessage ?? true,
        canViewMessages: overrides?.canViewMessages ?? true,
        canSendMessageWithAttachments: overrides?.canSendMessageWithAttachments ?? true,
        canSetReadMessages: true,
        canSetReceivedMessages: true,
        canEditOfferStatus: overrides?.canEditOfferStatus ?? false,
        canEditOfferAmount: overrides?.canEditOfferAmount ?? true,
        canDeleteOffer: overrides?.canDeleteOffer ?? overrides?.offerDelete ?? true,
        isContractor: overrides?.isContractor ?? true,
        acceptedOfferId: null,
        offerAmountInput: "120",
        setOfferAmountInput: vi.fn(),
        baselineOfferAmount: "120",
        handleUpload: vi.fn(),
        handleDeleteFile: vi.fn(),
        handleStatusChange: vi.fn(),
        handleOfferAmountSave: vi.fn(),
        handleDeleteOffer: vi.fn(),
        handleCancelOfferEditing: vi.fn(),
        handleCreateNewOffer: vi.fn(),
        onSendMessage: vi.fn(),
        onMessageInputClick: vi.fn(),
        onMessageDraftChange: vi.fn(),
    };
};
describe("OfferWorkspaceView action-driven CTAs", () => {
    const renderWithTheme = () => render(<ThemeProvider theme={appTheme}>
        <OfferWorkspaceView />
      </ThemeProvider>);
    beforeEach(() => {
        useOfferWorkspaceMock.mockReset();
        showErrorToastMock.mockReset();
    });
    it("shows offer status decision selector only when backend allows accept/reject actions", () => {
        useOfferWorkspaceMock.mockReturnValue(buildWorkspaceHookState({
            isContractor: false,
            canEditOfferStatus: true,
            offerAccept: true,
            offerReject: true,
        }));
        renderWithTheme();
        expect(screen.getByText("Выберите статус")).toBeInTheDocument();
    });
    it('shows staff deletion with a trash icon only in edit mode', () => {
        const state = buildWorkspaceHookState({ isContractor: false, canDeleteOffer: true,
            canEditOfferAmount: false, canUpload: false, canDeleteFile: false, permissions: ['offers.status.update'] });
        useOfferWorkspaceMock.mockReturnValue(state);
        renderWithTheme();
        expect(screen.queryByRole('button', { name: 'Удалить КП' })).not.toBeInTheDocument();
        fireEvent.click(screen.getByRole('button', { name: 'Изменить' }));
        const deleteButton = screen.getByRole('button', { name: 'Удалить КП' });
        expect(within(deleteButton).getByTestId('DeleteOutlinedIcon')).toBeInTheDocument();
        fireEvent.click(deleteButton);
        expect(state.handleDeleteOffer).toHaveBeenCalledOnce();
        fireEvent.click(screen.getByRole('button', { name: 'Отмена' }));
        expect(screen.queryByRole('button', { name: 'Удалить КП' })).not.toBeInTheDocument();
    });
    it('hides staff delete action when the backend does not allow deletion', () => {
        useOfferWorkspaceMock.mockReturnValue(buildWorkspaceHookState({ isContractor: false,
            canDeleteOffer: false, offerDelete: false }));
        renderWithTheme();
        fireEvent.click(screen.getByRole('button', { name: 'Изменить' }));
        expect(screen.queryByRole('button', { name: 'Удалить КП' })).not.toBeInTheDocument();
    });
    it('disables deletion while a status update is running', () => {
        useOfferWorkspaceMock.mockReturnValue({ ...buildWorkspaceHookState({ isContractor: false }),
            isUpdatingOfferStatus: true });
        renderWithTheme();
        fireEvent.click(screen.getByRole('button', { name: 'Изменить' }));
        expect(screen.getByRole('button', { name: 'Удалить КП' })).toBeDisabled();
    });
    it.each(["closed", "cancelled"] as const)("renders offer workspace read-only when request is %s", (requestStatus) => {
        useOfferWorkspaceMock.mockReturnValue(buildWorkspaceHookState({
            isContractor: false,
            canEditOfferStatus: true,
            canEditOfferAmount: true,
            canUpload: true,
            canDeleteFile: true,
            canDeleteOffer: true,
            offerAccept: true,
            offerReject: true,
            permissions: ["offers.update", "offers.amount.update"],
            requestStatus,
        }));
        renderWithTheme();
        expect(screen.queryByRole("button", { name: "Изменить" })).not.toBeInTheDocument();
        expect(screen.queryByText("Выберите статус")).not.toBeInTheDocument();
        expect(screen.queryByLabelText("Добавить файлы")).not.toBeInTheDocument();
        expect(screen.queryByRole("button", { name: "Сохранить" })).not.toBeInTheDocument();
        expect(screen.queryByRole('button', { name: 'Удалить КП' })).not.toBeInTheDocument();
    });
    it("hides edit action for internal users without department offer update delegation", () => {
        useOfferWorkspaceMock.mockReturnValue(buildWorkspaceHookState({
            isContractor: false,
            canDeleteOffer: false,
            canEditOfferAmount: true,
            permissions: ["offers.amount.update"],
        }));
        renderWithTheme();
        expect(screen.queryByRole("button", { name: "Изменить" })).not.toBeInTheDocument();
    });
    it("shows edit action for internal users with offers.update in hierarchy scope", () => {
        useOfferWorkspaceMock.mockReturnValue(buildWorkspaceHookState({
            isContractor: false,
            canEditOfferAmount: true,
            permissions: ["offers.update", "offers.amount.update"],
        }));
        renderWithTheme();
        expect(screen.getByRole("button", { name: "Изменить" })).toBeInTheDocument();
    });
    it("shows edit action for internal users with department.offers.update delegation", () => {
        useOfferWorkspaceMock.mockReturnValue(buildWorkspaceHookState({
            isContractor: false,
            canEditOfferAmount: true,
            permissions: ["department.offers.update"],
        }));
        renderWithTheme();
        expect(screen.getByRole("button", { name: "Изменить" })).toBeInTheDocument();
    });
    it("exits edit mode when current offer becomes non-editable", async () => {
        let currentState = buildWorkspaceHookState({
            isContractor: false,
            canEditOfferAmount: true,
            permissions: ["offers.update", "offers.amount.update"],
        });
        useOfferWorkspaceMock.mockImplementation(() => currentState);
        const { rerender } = render(<ThemeProvider theme={appTheme}>
        <OfferWorkspaceView />
      </ThemeProvider>);
        fireEvent.click(screen.getByRole("button", { name: "Изменить" }));
        expect(screen.getByRole("button", { name: "Отмена" })).toBeInTheDocument();
        currentState = buildWorkspaceHookState({
            isContractor: false,
            canDeleteOffer: false,
            canEditOfferAmount: true,
            permissions: ["offers.amount.update"],
        });
        rerender(<ThemeProvider theme={appTheme}>
        <OfferWorkspaceView />
      </ThemeProvider>);
        await waitFor(() => {
            expect(screen.queryByRole("button", { name: "Отмена" })).not.toBeInTheDocument();
            expect(screen.queryByRole("button", { name: "Сохранить" })).not.toBeInTheDocument();
            expect(screen.queryByRole("button", { name: "Изменить" })).not.toBeInTheDocument();
        });
    });
    it("shows permission errors via system toast instead of inline text", () => {
        useOfferWorkspaceMock.mockReturnValue(buildWorkspaceHookState({
            errorMessage: "Недостаточно прав для выполнения действия",
        }));
        renderWithTheme();
        expect(showErrorToastMock).toHaveBeenCalledWith("Недостаточно прав для выполнения действия");
        expect(screen.queryByText("Недостаточно прав для выполнения действия")).not.toBeInTheDocument();
    });
    it('shows blacklist from workspace profile beside contractor information', () => {
        const state = buildWorkspaceHookState({ isContractor: false });
        useOfferWorkspaceMock.mockReturnValue({
            ...state,
            workspace: { ...state.workspace, profile: { full_name: 'Поставщик', phone: '', mail: '', status: 'blacklist' } },
        });
        renderWithTheme();
        expect(screen.getByText('В черном списке')).toBeVisible();
    });
    it.each([
        ['active', 'available', 'Вход доступен', 'Активен'],
        ['blacklist', 'blocked', 'Вход отключён', 'В черном списке'],
    ] as const)('does not duplicate profile status %s with equivalent login status', (status, accessState, accessLabel, profileLabel) => {
        const state = buildWorkspaceHookState({ isContractor: false });
        useOfferWorkspaceMock.mockReturnValue({ ...state,
            workspace: { ...state.workspace, profile: { full_name: 'Поставщик', phone: '', mail: '', status } },
            contractorLoginAccess: { user_id: 'contractor-1', state: accessState, label: accessLabel, description: '' },
            isContractorAccessLoading: false,
        });
        renderWithTheme();
        expect(screen.getByText(profileLabel)).toBeVisible();
        expect(screen.queryByLabelText(`Вход в личный кабинет: ${accessLabel}`)).not.toBeInTheDocument();
        expect(screen.queryByText('Вход в личный кабинет')).not.toBeInTheDocument();
    });
    it('shows the business status once instead of the active-response label', () => {
        useOfferWorkspaceMock.mockReturnValue(buildWorkspaceHookState({ isContractor: false }));
        renderWithTheme();
        expect(screen.getAllByText('На рассмотрении')).toHaveLength(1);
        expect(screen.queryByText('Активный отклик')).not.toBeInTheDocument();
        expect(screen.queryByText('Неактивный отклик')).not.toBeInTheDocument();
    });
});
