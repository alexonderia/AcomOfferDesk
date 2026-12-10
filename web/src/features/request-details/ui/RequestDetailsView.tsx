import { useRequestDetailsController } from '../model/useRequestDetailsController';
import { Box, Button, MenuItem, Select, Stack, TextField, Typography } from "@mui/material";
import { OffersTable } from "./OffersTable";
import type { OfferStatusOption } from "./OffersTable";
import { previewRequestEmails } from "@shared/api/requests/previewRequestEmails";
import { RequestEmailReviewDialog } from "@features/request-email/ui/RequestEmailReviewDialog";
import { getFileKey, getUploadFileSizeError, mergeUniqueFiles } from "@shared/lib/files";
import { joinUserFacingErrors } from "@shared/lib/errors";
import { AdditionalEmailsField } from "@shared/components/AdditionalEmailsField";
import { ToggleSection } from "@shared/components/ToggleSection";
import { statusOptions } from "../model/requestDetailsUtils";
import { CreateManualOfferDialog } from "./CreateManualOfferDialog";
import { RequestDetailsMainCard } from "./RequestDetailsMainCard";
import { RequestSourceFiles } from "./RequestSourceFiles";
import { ConfirmationDialog } from "@shared/components/ConfirmationDialog";
const offerStatusOptions: OfferStatusOption[] = [
    { value: 'accepted', label: 'Принято' },
    { value: 'rejected', label: 'Отказано' }
];
export const RequestDetailsView = () => {
    const { navigate, showErrorToast, requestDetails, status, deadline, setDeadline, initialAmount, setInitialAmount, finalAmount, setFinalAmount, planId, setPlanId, planOptions, isPlanOptionsLoading, existingFiles, newFiles, setNewFiles, newHiddenFiles, setNewHiddenFiles, deletedHiddenFileIds, setDeletedHiddenFileIds, hiddenFilesRevision, isEditMode, setIsEditMode, isDescriptionExpanded, setIsDescriptionExpanded, additionalEmails, setAdditionalEmails, additionalEmailsEnabled, setAdditionalEmailsEnabled, additionalEmailsFieldRef, descriptionTextRef, isSaving, isSendingEmails, emailReview, isLoadingReview, closeReview, persistenceWarning, isClearingDeletedAlert, isSaveConfirmationOpen, setIsSaveConfirmationOpen, offerConfirmation, setOfferConfirmation, isUpdatingOfferStatus, offers, offersStatusMap, offersLoading, isManualOfferDialogOpen, setIsManualOfferDialogOpen, hasDeletedAlert, canViewRequestAmounts, hasPendingChanges, canEditRequest, canUpdateRequestStatus, canChangeOfferStatus, isAdditionalEmailsFieldUnavailable, canUploadRequestFiles, canDeleteRequestFiles, canMarkDeletedAlertViewed, canCreateManualOffer, canSaveRequestChanges, canEnterEditMode, statusColor, acceptedOfferId, handleSave, handleOfferStatusChange, handleDeletedAlertViewed, handleDownload, handleRemoveExistingFile, handleSendAdditionalEmails, handleConfirmEmails, handleCancelEditing, ownerField, resolvedPlanDisplayLabel, descriptionText, canExpandDescription, handleStatusSelection } = useRequestDetailsController();
    if (!requestDetails) {
        return (
            <Box>
                <Typography variant="h6" sx={{
                    mb: 2
                }}>
                    Нет данных для отображения заявки.
                </Typography>
                <Button variant="outlined" onClick={() => navigate('/requests')}>
                    Вернуться к заявкам
                </Button>
            </Box>
        );
    }
    return (
        <Box>
            {emailReview && emailReview.snapshot.request.id === requestDetails.id ? <RequestEmailReviewDialog key={emailReview.persistence?.id} editorKey={emailReview.persistence?.editorKey} restored={emailReview.restored} persistenceWarning={persistenceWarning} additionalEmails={emailReview.snapshot.emails} onPreview={(emails, options, signal) => previewRequestEmails({ requestId: emailReview.snapshot.request.id, additional_emails: emails, email_options: options }, signal)} preview={emailReview.preview} fontStyles={emailReview.fontStyles} isPending={isSendingEmails || isLoadingReview} onCancel={closeReview} onConfirm={handleConfirmEmails} summary={{ id: emailReview.snapshot.request.id, description: emailReview.snapshot.request.description,
                deadline: emailReview.snapshot.request.deadline_at, amount: emailReview.snapshot.request.initial_amount,
                files: emailReview.snapshot.request.files.map((item) => ({ name: item.name, downloadUrl: item.download_url })),
            }}/> : null}
            <ConfirmationDialog open={isSaveConfirmationOpen} title="Изменение статуса заявки" description={`Сохранить изменения заявки №${requestDetails.id} и установить статус «${statusOptions.find((option) => option.value === status)?.label ?? status}»?`} confirmLabel="Сохранить" pendingLabel="Сохраняем..." isPending={isSaving} onCancel={() => setIsSaveConfirmationOpen(false)} onConfirm={() => handleSave(false)}/>
            <ConfirmationDialog open={Boolean(offerConfirmation)} title="Изменение статуса КП" description={offerConfirmation?.value === 'accepted'
            ? `Принять КП №${offerConfirmation.offerId}? Остальные КП по заявке автоматически получат статус «Отказано».`
            : `Установить статус «Отказано» для КП №${offerConfirmation?.offerId}?`} confirmLabel="Подтвердить" pendingLabel="Сохраняем..." isPending={isUpdatingOfferStatus} onCancel={() => setOfferConfirmation(null)} onConfirm={async () => { if (offerConfirmation)
        await handleOfferStatusChange(offerConfirmation.offerId, offerConfirmation.value, false); }}/>

            <RequestDetailsMainCard requestId={requestDetails.id} status={status} statusOptions={statusOptions} statusColor={statusColor} canEditRequest={canEditRequest} canUpdateRequestStatus={canUpdateRequestStatus} isEditMode={isEditMode} onStatusChange={handleStatusSelection} descriptionText={descriptionText} descriptionTextRef={descriptionTextRef} canExpandDescription={canExpandDescription} isDescriptionExpanded={isDescriptionExpanded} onToggleDescription={() => setIsDescriptionExpanded((prev) => !prev)} ownerField={ownerField} ownerWarning={requestDetails.owner_warning} responsibleContact={{
            fullName: requestDetails.owner_full_name ?? requestDetails.id_user ?? null,
            phone: requestDetails.owner_phone ?? null,
            mail: requestDetails.owner_mail ?? null
        }} existingFiles={existingFiles} canDeleteRequestFiles={canDeleteRequestFiles} onDownloadFile={(downloadUrl, fileName) => handleDownload(downloadUrl, fileName)} onRemoveExistingFile={handleRemoveExistingFile} newFiles={newFiles} onRemoveNewFile={(file) => setNewFiles((prev) => prev.filter((item) => getFileKey(item) !== getFileKey(file)))} canUploadRequestFiles={canUploadRequestFiles} onNewFilesAdded={(addedFiles) => setNewFiles((prev) => mergeUniqueFiles(prev, addedFiles))} canViewRequestAmounts={canViewRequestAmounts} deadline={deadline} initialAmount={initialAmount} finalAmount={finalAmount} onDeadlineChange={setDeadline} onInitialAmountChange={setInitialAmount} onFinalAmountChange={setFinalAmount} requestCreatedAt={requestDetails.created_at ?? null} requestClosedAt={requestDetails.closed_at ?? null} requestDeadlineAt={requestDetails.deadline_at ?? null} requestOfferId={requestDetails.id_offer ?? '-'} requestUpdatedAt={requestDetails.updated_at ?? null} isSaving={isSaving} canSaveRequestChanges={canSaveRequestChanges} hasPendingChanges={hasPendingChanges} hasValidationError={false} canEnterEditMode={canEnterEditMode} onCancelEditing={handleCancelEditing} onSave={() => void handleSave()} onStartEdit={() => setIsEditMode(true)} hiddenFilesSection={requestDetails.actions.view_details ? (<RequestSourceFiles key={requestDetails.id} requestId={requestDetails.id} canUpload={canUploadRequestFiles} canDelete={canDeleteRequestFiles} isEditMode={isEditMode} isSaving={isSaving} newFiles={newHiddenFiles} deletedFileIds={deletedHiddenFileIds} refreshRevision={hiddenFilesRevision} onRemoveFile={(id) => setDeletedHiddenFileIds((previous) => [...new Set([...previous, id])])} onRemoveNewFile={(file) => setNewHiddenFiles((previous) => previous.filter((item) => getFileKey(item) !== getFileKey(file)))} onFilesAdded={(added) => {
                const errors = added.flatMap((file) => { const error = getUploadFileSizeError(file); return error ? [`${file.name}: ${error}`] : []; });
                if (errors.length)
                    showErrorToast(joinUserFacingErrors(errors));
                setNewHiddenFiles((previous) => mergeUniqueFiles(previous, added.filter((file) => !getUploadFileSizeError(file))));
            }}/>) : null} planField={<Stack spacing={0.75}>
                        <Typography id="request-plan-label" variant="body2" sx={{
                            color: "text.secondary"
                        }}>
                            План заявки
                        </Typography>
                        {canEditRequest && isEditMode ? (<Select labelId="request-plan-label" size="small" value={planId} displayEmpty onChange={(event) => setPlanId(String(event.target.value))} disabled={isPlanOptionsLoading || isSaving}>
                                <MenuItem value="">Без плана</MenuItem>
                                {planId && !planOptions.some((option) => String(option.plan_id) === planId) ? (<MenuItem value={planId}>{resolvedPlanDisplayLabel}</MenuItem>) : null}
                                {planOptions.map((option) => (<MenuItem key={option.plan_id} value={String(option.plan_id)} disabled={option.is_closed}>
                                        {option.plan_name} ({option.user_name})
                                    </MenuItem>))}
                            </Select>) : (<TextField
                            size="small"
                            value={resolvedPlanDisplayLabel}
                            fullWidth
                            slotProps={{
                                input: { readOnly: true },
                                htmlInput: { 'aria-label': 'План заявки' }
                            }} />)}
                    </Stack>}/>

            {status === 'open' && (<Box sx={{ mt: 2.5 }}>
                    <ToggleSection title="Дополнительная рассылка на электронную почту" checked={additionalEmailsEnabled} disabled={isAdditionalEmailsFieldUnavailable} onChange={(_event, checked) => {
                setAdditionalEmailsEnabled(checked);
                if (!checked) {
                    setAdditionalEmails([]);
                }
            }} description="Для уже созданной открытой заявки письма будут отправлены только на адреса, которые вы добавите вручную.">
                        <Stack spacing={1.5}>
                            <AdditionalEmailsField ref={additionalEmailsFieldRef} emails={additionalEmails} onChange={setAdditionalEmails} hideHeader addButtonVariant="icon" disabled={isAdditionalEmailsFieldUnavailable} helperText="Можно добавить несколько адресов через запятую." containerSx={{
                mt: 0,
                opacity: isAdditionalEmailsFieldUnavailable ? 0.5 : 1,
                transition: 'opacity 0.2s ease'
            }}/>
                            <Button variant="outlined" sx={{ width: 'fit-content' }} onClick={() => void handleSendAdditionalEmails()} disabled={isAdditionalEmailsFieldUnavailable}>
                                {isLoadingReview ? 'Подготовка проверки...' : 'Проверить и отправить'}
                            </Button>
                        </Stack>
                    </ToggleSection>
                </Box>)}

            {hasDeletedAlert && canMarkDeletedAlertViewed && (<Button variant="contained" sx={(theme) => ({
                mt: 2,
                paddingX: 3,
                width: 'fit-content',
                backgroundColor: theme.palette.error.main,
                color: theme.palette.error.contrastText,
                boxShadow: 'none',
                '&:hover': { backgroundColor: theme.palette.error.dark, boxShadow: 'none' },
                '&:disabled': {
                    backgroundColor: theme.palette.error.light,
                    color: theme.palette.error.contrastText
                }
            })} onClick={() => void handleDeletedAlertViewed()} disabled={isClearingDeletedAlert}>
                    {isClearingDeletedAlert ? 'Отмечаем...' : 'Уведомлен об отмене сделки'}
                </Button>)}

            <Box sx={{ marginTop: 4 }}>
                <OffersTable offers={offers} statusMap={offersStatusMap} acceptedOfferId={acceptedOfferId} isLoading={offersLoading} errorMessage={null} statusOptions={offerStatusOptions} onStatusChange={(offerId, value) => void handleOfferStatusChange(offerId, value)} onOpenWorkspace={(offerId) => navigate(`/offers/${offerId}/workspace?requestId=${requestDetails.id}`)} onDownloadFile={(downloadUrl, fileName) => handleDownload(downloadUrl, fileName)} canChangeStatus={canChangeOfferStatus} onAddClick={canCreateManualOffer ? () => setIsManualOfferDialogOpen(true) : undefined}/>
            </Box>
            <CreateManualOfferDialog open={isManualOfferDialogOpen} requestId={requestDetails.id} onClose={() => setIsManualOfferDialogOpen(false)} onCreated={(workspacePath) => {
            setIsManualOfferDialogOpen(false);
            const separator = workspacePath.includes('?') ? '&' : '?';
            navigate(`${workspacePath}${separator}requestId=${requestDetails.id}`);
        }}/>
        </Box>
    );
};
