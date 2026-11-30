import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
    Box,
    Button,
    MenuItem,
    Select,
    Stack,
    TextField,
    Typography
} from '@mui/material';
import { useTheme } from '@mui/material/styles';
import { useSnackbar } from 'notistack';
import { OffersTable } from './OffersTable';
import type { OfferDecisionStatus, OfferStatusOption } from './OffersTable';
import { getRequestDetails } from '@shared/api/requests/getRequestDetails';
import type { RequestDetails, RequestDetailsFile, RequestDetailsOffer } from '@shared/api/requests/getRequestDetails';
import { getRequestEconomists } from '@shared/api/requests/getRequestEconomists';
import { sendRequestEmailNotifications } from '@shared/api/requests/sendRequestEmailNotifications';
import { type RequestEmailOptions, previewRequestEmails } from '@shared/api/requests/previewRequestEmails';
import { useRequestEmailReview } from '@features/request-email/model/useRequestEmailReview';
import { RequestEmailReviewDialog } from '@features/request-email/ui/RequestEmailReviewDialog';
import { markDeletedAlertViewed } from '@shared/api/offers/markDeletedAlertViewed';
import { updateOfferStatus } from '@shared/api/offers/updateOfferStatus';
import { deleteRequestFile, deleteRequestHiddenFile, updateRequestDetails, uploadRequestFile, uploadRequestSourceFile } from '@shared/api/requests/updateRequestDetails';
import { getPlanOptions, type PlanOption } from '@shared/api/plans';
import { downloadFile } from '@shared/api/fileDownload';
import { getFileKey, getUploadFileSizeError, mergeUniqueFiles } from '@shared/lib/files';
import { formatSettledTaskErrors, joinUserFacingErrors } from '@shared/lib/errors';
import { AdditionalEmailsField, type AdditionalEmailsFieldHandle } from '@shared/components/AdditionalEmailsField';
import { UnavailableAwareMenuItem } from '@shared/components/UnavailableAwareMenuItem';
import { ToggleSection } from '@shared/components/ToggleSection';
import { formatUnavailabilityDate, type UnavailabilityPeriodInfo } from '@shared/lib/unavailability';
import { useRequestDetails } from '../model/useRequestDetails';
import {
    type RequestStatus,
    statusOptions,
    toDateInputValue,
    toAmountInputValue,
    parseAmountInput,
    normalizeOfferStatus,
    buildRequestDetailsSignature,
    toDeadlineIso,
} from '../model/requestDetailsUtils';
import { CreateManualOfferDialog } from './CreateManualOfferDialog';
import { RequestDetailsMainCard } from './RequestDetailsMainCard';
import { RequestSourceFiles } from './RequestSourceFiles';
import { useSystemToasts } from '@shared/ui/toasts';
import { useOfferContractorLoginAccess } from '@features/requests/model/useOfferContractorLoginAccess';
import { ConfirmationDialog } from '@shared/components/ConfirmationDialog';

const offerStatusOptions: OfferStatusOption[] = [
    { value: 'accepted', label: 'Принято' },
    { value: 'rejected', label: 'Отказано' }
];

const requestStatusToneByValue: Record<RequestStatus, 'success' | 'warning' | 'neutral'> = {
    open: 'success',
    review: 'warning',
    closed: 'neutral',
    cancelled: 'neutral'
};

export const RequestDetailsView = () => {
    const { navigate, requestId } = useRequestDetails();
    const theme = useTheme();
    const { closeSnackbar } = useSnackbar();
    const { showErrorToast, showSuccessToast, showSystemToast } = useSystemToasts();

    const [requestDetails, setRequestDetails] = useState<RequestDetails | null>(null);
    const [status, setStatus] = useState<RequestStatus>('open');
    const [baselineStatus, setBaselineStatus] = useState<RequestStatus>('open');
    const [deadline, setDeadline] = useState<string>('');
    const [baselineDeadline, setBaselineDeadline] = useState<string>('');
    const [ownerUserId, setOwnerUserId] = useState<string>('');
    const [baselineOwnerUserId, setBaselineOwnerUserId] = useState<string>('');
    const [initialAmount, setInitialAmount] = useState<string>('');
    const [baselineInitialAmount, setBaselineInitialAmount] = useState<string>('');
    const [finalAmount, setFinalAmount] = useState<string>('');
    const [baselineFinalAmount, setBaselineFinalAmount] = useState<string>('');
    const [planId, setPlanId] = useState<string>('');
    const [baselinePlanId, setBaselinePlanId] = useState<string>('');
    const [planOptions, setPlanOptions] = useState<PlanOption[]>([]);
    const [isPlanOptionsLoading, setIsPlanOptionsLoading] = useState(false);
    const [planOptionsOwnerId, setPlanOptionsOwnerId] = useState<string | null>(null);
    const [ownerOptions, setOwnerOptions] = useState<Array<{ id: string; label: string; unavailablePeriod: UnavailabilityPeriodInfo | null }>>([]);
    const [existingFiles, setExistingFiles] = useState<RequestDetailsFile[]>([]);
    const [deletedFileIds, setDeletedFileIds] = useState<number[]>([]);
    const [newFiles, setNewFiles] = useState<File[]>([]);
    const [newHiddenFiles, setNewHiddenFiles] = useState<File[]>([]);
    const [deletedHiddenFileIds, setDeletedHiddenFileIds] = useState<number[]>([]);
    const [hiddenFilesRevision, setHiddenFilesRevision] = useState(0);
    useEffect(() => {
        setNewHiddenFiles([]);
        setDeletedHiddenFileIds([]);
        setHiddenFilesRevision(0);
    }, [requestId]);
    const [isEditMode, setIsEditMode] = useState(false);
    const [isDescriptionExpanded, setIsDescriptionExpanded] = useState(false);
    const [isDescriptionOverflowing, setIsDescriptionOverflowing] = useState(false);
    const [additionalEmails, setAdditionalEmails] = useState<string[]>([]);
    const [additionalEmailsEnabled, setAdditionalEmailsEnabled] = useState(false);
    const additionalEmailsFieldRef = useRef<AdditionalEmailsFieldHandle | null>(null);
    const descriptionTextRef = useRef<HTMLParagraphElement | null>(null);
    const requestSignatureRef = useRef('');
    const hasPendingChangesRef = useRef(false);

    const [isSaving, setIsSaving] = useState(false);
    const [isSendingEmails, setIsSendingEmails] = useState(false);
    const { review: emailReview, isLoadingReview, prepareReview, closeReview } = useRequestEmailReview<{
        request: RequestDetails; emails: string[];
    }>(requestId);
    const [isClearingDeletedAlert, setIsClearingDeletedAlert] = useState(false);
    const [isSaveConfirmationOpen, setIsSaveConfirmationOpen] = useState(false);
    const [offerConfirmation, setOfferConfirmation] = useState<{ offerId: number; value: OfferDecisionStatus } | null>(null);
    const [isUpdatingOfferStatus, setIsUpdatingOfferStatus] = useState(false);
    const previousHasPendingChangesRef = useRef(false);
    const suppressPendingChangesToastRef = useRef(false);

    const [offers, setOffers] = useState<RequestDetailsOffer[]>([]);
    const contractorLoginAccess = useOfferContractorLoginAccess(offers);
    const [offersStatusMap, setOffersStatusMap] = useState<Record<number, OfferDecisionStatus>>({});
    const [offersLoading, setOffersLoading] = useState(false);
    const [offersError, setOffersError] = useState<string | null>(null);
    const lastOffersErrorToastRef = useRef<string | null>(null);
    const [isManualOfferDialogOpen, setIsManualOfferDialogOpen] = useState(false);
    const pollIntervalMs = 10000;

    const hasDeletedAlert = (requestDetails?.count_deleted_alert ?? 0) > 0;
    const hasFileChanges = deletedFileIds.length > 0 || newFiles.length > 0 || deletedHiddenFileIds.length > 0 || newHiddenFiles.length > 0;
    const todayDate = useMemo(() => {
        const now = new Date();
        const offsetMs = now.getTimezoneOffset() * 60000;
        return new Date(now.getTime() - offsetMs).toISOString().split('T')[0];
    }, []);
    const canViewRequestAmounts = useMemo(
        () => Boolean(requestDetails?.actions.view_amounts),
        [requestDetails?.actions.view_amounts]
    );
    const effectiveDeadlineForChange = deadline;
    const hasRequestFieldChanges =
        status !== baselineStatus ||
        effectiveDeadlineForChange !== baselineDeadline ||
        (canViewRequestAmounts && initialAmount !== baselineInitialAmount) ||
        (canViewRequestAmounts && finalAmount !== baselineFinalAmount) ||
        planId !== baselinePlanId;
    const hasOwnerChange = ownerUserId !== baselineOwnerUserId;
    const hasPendingChanges = hasRequestFieldChanges || hasOwnerChange || hasFileChanges;

    useEffect(() => {
        hasPendingChangesRef.current = hasPendingChanges;
    }, [hasPendingChanges]);

    useEffect(() => {
        if (!offersError) {
            lastOffersErrorToastRef.current = null;
            return;
        }
        if (lastOffersErrorToastRef.current === offersError) {
            return;
        }
        showErrorToast(offersError);
        lastOffersErrorToastRef.current = offersError;
    }, [offersError, showErrorToast]);

    useEffect(() => {
        if (suppressPendingChangesToastRef.current && !hasPendingChanges) {
            suppressPendingChangesToastRef.current = false;
        }
        if (suppressPendingChangesToastRef.current) {
            previousHasPendingChangesRef.current = hasPendingChanges;
            return;
        }
        if (hasPendingChanges && !previousHasPendingChangesRef.current) {
            showSystemToast({
                severity: 'warning',
                message: 'Есть несохраненные изменения',
            });
        }
        previousHasPendingChangesRef.current = hasPendingChanges;
    }, [hasPendingChanges, showSystemToast]);

    const canEditRequest = useMemo(() => Boolean(requestDetails?.actions.edit), [requestDetails?.actions.edit]);
    const canUpdateRequestStatus = useMemo(
        () => Boolean(requestDetails?.actions.update_status),
        [requestDetails?.actions.update_status]
    );
    const canEditOwner = useMemo(
        () => Boolean(requestDetails?.actions.change_owner),
        [requestDetails?.actions.change_owner]
    );

    const canChangeOfferStatus = useMemo(
        () => (requestDetails?.offers ?? []).some((offer) => offer.actions.accept || offer.actions.reject),
        [requestDetails?.offers]
    );
    const canSendAdditionalEmails = useMemo(
        () => status === 'open' && Boolean(requestDetails?.actions.send_email_notifications),
        [requestDetails?.actions.send_email_notifications, status]
    );
    const isAdditionalEmailsFieldUnavailable = !canSendAdditionalEmails || isSendingEmails || isLoadingReview || isEditMode;
    const canUploadRequestFiles = useMemo(() => Boolean(requestDetails?.actions.upload_file), [requestDetails?.actions.upload_file]);
    const canDeleteRequestFiles = useMemo(() => Boolean(requestDetails?.actions.delete_file), [requestDetails?.actions.delete_file]);
    const canMarkDeletedAlertViewed = useMemo(
        () => Boolean(requestDetails?.actions.mark_deleted_alert_viewed),
        [requestDetails?.actions.mark_deleted_alert_viewed]
    );
    const canCreateManualOffer = useMemo(
        () => status === 'open' && Boolean(requestDetails?.actions.create_offer),
        [requestDetails?.actions.create_offer, status]
    );
    const hasStatusChange = status !== baselineStatus;
    const hasNonStatusRequestFieldChanges =
        effectiveDeadlineForChange !== baselineDeadline
        || (canViewRequestAmounts && initialAmount !== baselineInitialAmount)
        || (canViewRequestAmounts && finalAmount !== baselineFinalAmount)
        || planId !== baselinePlanId;
    const canSaveRequestChanges =
        (hasStatusChange && canUpdateRequestStatus)
        || (hasNonStatusRequestFieldChanges && canEditRequest)
        || (hasOwnerChange && canEditOwner)
        || (deletedFileIds.length > 0 && canDeleteRequestFiles)
        || (newFiles.length > 0 && canUploadRequestFiles)
        || (newHiddenFiles.length > 0 && canUploadRequestFiles)
        || (deletedHiddenFileIds.length > 0 && canDeleteRequestFiles);
    const canEnterEditMode =
        canEditRequest
        || canUpdateRequestStatus
        || canEditOwner
        || canUploadRequestFiles
        || canDeleteRequestFiles;
    const statusTone = requestStatusToneByValue[status] ?? 'neutral';
    const statusColor = statusTone === 'success'
        ? theme.palette.success.main
        : statusTone === 'warning'
            ? theme.palette.warning.main
            : theme.palette.text.secondary;

    const syncRequestState = useCallback((nextRequest: RequestDetails, forceBaseline: boolean) => {
        const nextSignature = buildRequestDetailsSignature(nextRequest);
        if (requestSignatureRef.current !== nextSignature) {
            requestSignatureRef.current = nextSignature;
            setRequestDetails(nextRequest);
            setOffers(nextRequest.offers ?? []);
            setOffersStatusMap(
                (nextRequest.offers ?? []).reduce<Record<number, OfferDecisionStatus>>((acc, offer) => {
                    acc[offer.offer_id] = normalizeOfferStatus(offer.status);
                    return acc;
                }, {})
            );
        }

        if (forceBaseline) {
            const nextStatus = (statusOptions.find((o) => o.value === nextRequest.status)?.value ?? 'open') as RequestStatus;
            const nextDeadline = toDateInputValue(nextRequest.deadline_at);
            const nextOwner = nextRequest.id_user ?? '';
            const nextInitialAmount = toAmountInputValue(nextRequest.initial_amount);
            const nextFinalAmount = toAmountInputValue(nextRequest.final_amount);
            const nextPlanId = nextRequest.id_plan ? String(nextRequest.id_plan) : '';
            setStatus(nextStatus);
            setBaselineStatus(nextStatus);
            setDeadline(nextDeadline);
            setBaselineDeadline(nextDeadline);
            setOwnerUserId(nextOwner);
            setBaselineOwnerUserId(nextOwner);
            setInitialAmount(nextInitialAmount);
            setBaselineInitialAmount(nextInitialAmount);
            setFinalAmount(nextFinalAmount);
            setBaselineFinalAmount(nextFinalAmount);
            setPlanId(nextPlanId);
            setBaselinePlanId(nextPlanId);
            setExistingFiles(nextRequest.files ?? []);
        }
    }, []);

    const fetchRequest = useCallback(
        async (showLoading: boolean) => {
            if (!requestId) {
                return;
            }
            if (showLoading) {
                setOffersLoading(true);
            }
            try {
                const nextRequest = await getRequestDetails(requestId);
                syncRequestState(nextRequest, !hasPendingChangesRef.current);
                setOffersError(null);
            } catch (error) {
                setOffersError(error instanceof Error ? error.message : 'Не удалось загрузить заявку');
            } finally {
                if (showLoading) {
                    setOffersLoading(false);
                }
            }
        },
        [requestId, syncRequestState]
    );

    const fetchOwners = useCallback(async () => {
        if (!canEditOwner) {
            setOwnerOptions([]);
            return;
        }

        try {
            const economists = await getRequestEconomists(requestId);
            setOwnerOptions(
                economists.map((item) => ({
                    id: item.user_id,
                    label: `${item.full_name?.trim() || item.user_id} (${item.role})`,
                    unavailablePeriod: item.unavailable_period
                        ? {
                            status: item.unavailable_period.status,
                            startedAt: item.unavailable_period.started_at,
                            endedAt: item.unavailable_period.ended_at
                        }
                        : null
                }))
            );
        } catch {
            setOwnerOptions([]);
        }
    }, [canEditOwner, requestId]);


    useEffect(() => {
        void fetchRequest(true);
        const intervalId = window.setInterval(() => {
            if (document.hidden || hasPendingChangesRef.current) {
                return;
            }
            void fetchRequest(false);
        }, pollIntervalMs);
        return () => window.clearInterval(intervalId);
    }, [fetchRequest]);

    useEffect(() => {
        void fetchOwners();
    }, [fetchOwners]);

    useEffect(() => {
        const ownerForPlans = (isEditMode ? ownerUserId : requestDetails?.id_user) ?? '';
        if (!ownerForPlans) {
            setPlanOptions([]);
            setPlanOptionsOwnerId(null);
            return;
        }
        if (planOptionsOwnerId === ownerForPlans) {
            return;
        }

        let isMounted = true;
        setIsPlanOptionsLoading(true);
        getPlanOptions({ ownerUserId: ownerForPlans })
            .then((items) => {
                if (!isMounted) {
                    return;
                }
                setPlanOptions(items);
                setPlanOptionsOwnerId(ownerForPlans);
            })
            .catch(() => {
                if (!isMounted) {
                    return;
                }
                setPlanOptions([]);
                setPlanOptionsOwnerId(ownerForPlans);
            })
            .finally(() => {
                if (isMounted) {
                    setIsPlanOptionsLoading(false);
                }
            });

        return () => {
            isMounted = false;
        };
    }, [isEditMode, ownerUserId, planOptionsOwnerId, requestDetails?.id_user]);

     const getSaveValidationError = (
        currentStatus: RequestStatus,
        currentDeadline: string,
        currentInitialAmount: string,
        currentFinalAmount: string
    ) => {
        const statusChanged = currentStatus !== baselineStatus;
        const ownerChanged = ownerUserId !== baselineOwnerUserId;
        const isReopen = statusChanged && baselineStatus !== 'open' && currentStatus === 'open';
        const deadlineChanged = currentDeadline !== baselineDeadline;
        const initialAmountChanged = canViewRequestAmounts && currentInitialAmount !== baselineInitialAmount;
        const finalAmountChanged = canViewRequestAmounts && currentFinalAmount !== baselineFinalAmount;
        const planChanged = planId !== baselinePlanId;
        const parsedInitialAmount = canViewRequestAmounts ? parseAmountInput(currentInitialAmount) : null;
        const parsedFinalAmount = canViewRequestAmounts ? parseAmountInput(currentFinalAmount) : null;

        const isFinalStatus = currentStatus === 'closed' || currentStatus === 'cancelled';
        if (!statusChanged && !deadlineChanged && !ownerChanged && !initialAmountChanged && !finalAmountChanged && !planChanged && !hasFileChanges) {
            return 'Нет изменений для сохранения';
        }
        if (statusChanged && !canUpdateRequestStatus) {
            return 'Изменение статуса заявки недоступно: нет права на изменение статуса в текущем контуре доступа';
        }
        if ((deadlineChanged || initialAmountChanged || finalAmountChanged || planChanged) && !canEditRequest) {
            return 'Редактирование параметров заявки недоступно: нет права на редактирование заявки';
        }

        if (canViewRequestAmounts) {
            if (Number.isNaN(parsedInitialAmount)) {
                return 'Укажите корректную сумму по ТЗ';
            }
            if (Number.isNaN(parsedFinalAmount)) {
                return 'Укажите корректную итоговую сумму';
            }
            if (parsedInitialAmount === null && (currentStatus === 'closed' || initialAmountChanged)) {
                return 'Укажите сумму по ТЗ';
            }
            if ((parsedInitialAmount !== null && parsedInitialAmount < 0) || (parsedFinalAmount !== null && parsedFinalAmount < 0)) {
                return 'Сумма не может быть отрицательной';
            }

            if (currentStatus === 'closed') {
                const acceptedOffer = offers.find((offer) => offer.status === 'accepted');
                if (parsedFinalAmount === null) {
                    return 'Для закрытия заявки укажите итоговую сумму';
                }
                if (parsedInitialAmount === 0) {
                    if (parsedFinalAmount <= 0) {
                        return 'Для закрытия заявки с нулевой суммой по ТЗ укажите положительную итоговую сумму';
                    }
                } else if (
                    parsedFinalAmount !== parsedInitialAmount
                    && parsedFinalAmount !== acceptedOffer?.offer_amount
                ) {
                    return 'Итоговая сумма должна совпадать с суммой по ТЗ или с суммой принятого КП';
                }
            }
        }

        if ((deadlineChanged || isReopen) && !currentDeadline) {
            return 'При повторном открытии заявки необходимо установить дедлайн';
        }

        if (!isFinalStatus && currentDeadline && currentDeadline < todayDate) {
            return 'Дедлайн не может быть раньше текущей даты';
        }

        if (!isFinalStatus && deadlineChanged && currentStatus !== 'open' && currentStatus !== 'review') {
            return 'Для изменения дедлайна заявку необходимо повторно открыть';
        }

        if (ownerChanged && !canEditOwner) {
            return 'Изменение ответственного доступно только суперадмину и ведущему экономисту';
        }

        if (ownerChanged && ownerUserId && !ownerOptions.some((option) => option.id === ownerUserId)) {
            return 'Назначить ответственным можно только ведущего экономиста или экономиста';
        }

        const selectedOwner = ownerOptions.find((option) => option.id === ownerUserId);
        if (ownerChanged && selectedOwner?.unavailablePeriod) {
            const start = formatUnavailabilityDate(selectedOwner.unavailablePeriod.startedAt);
            const end = formatUnavailabilityDate(selectedOwner.unavailablePeriod.endedAt);
            return `Нельзя назначить ответственного: сотрудник в нерабочем статусе (${start} — ${end})`;
        }

        return null;
    };

    const acceptedOfferId = useMemo(
        () => offers.find((offer) => offer.status === 'accepted')?.offer_id ?? null,
        [offers]
    );

    const handleSave = async (requireConfirmation = true) => {
        const currentRequest = requestDetails;
        if (!currentRequest || !canSaveRequestChanges || isSaving) {
            return;
        }

        const statusChanged = status !== baselineStatus;
        const ownerChanged = ownerUserId !== baselineOwnerUserId;
        const planChanged = planId !== baselinePlanId;
        const parsedInitialAmount = canViewRequestAmounts ? parseAmountInput(initialAmount) : null;
        const parsedFinalAmount = canViewRequestAmounts ? parseAmountInput(finalAmount) : null;
        const parsedPlanId = planId ? Number(planId) : null;
        const initialAmountChanged = canViewRequestAmounts && initialAmount !== baselineInitialAmount;
        const finalAmountChanged = canViewRequestAmounts && finalAmount !== baselineFinalAmount;
        const effectiveDeadline = deadline;
        const deadlineChanged = effectiveDeadline !== baselineDeadline;

        const validationError = getSaveValidationError(status, effectiveDeadline, initialAmount, finalAmount);
        if (validationError) {
            showSystemToast({ severity: 'warning', message: validationError });
            return;
        }
        if (statusChanged && requireConfirmation) {
            setIsSaveConfirmationOpen(true);
            return;
        }
        setIsSaving(true);

        try {
            suppressPendingChangesToastRef.current = true;
            if (statusChanged || deadlineChanged || ownerChanged || initialAmountChanged || finalAmountChanged || planChanged) await updateRequestDetails({
                requestId: currentRequest.id,
                status: statusChanged ? status : undefined,
                deadline_at: deadlineChanged ? toDeadlineIso(effectiveDeadline) : undefined,
                owner_user_id: ownerChanged ? ownerUserId : undefined,
                initial_amount: initialAmountChanged && parsedInitialAmount !== null ? parsedInitialAmount : undefined,
                final_amount: finalAmountChanged && parsedFinalAmount !== null ? parsedFinalAmount : undefined,
                id_plan: planChanged ? parsedPlanId : undefined,
            });

            await Promise.all(deletedFileIds.map((fileId) => deleteRequestFile(currentRequest.id, fileId)));

            let uploadErrors: string[] = [];
            let failedUploadFiles: File[] = [];
            if (newFiles.length > 0) {
                const uploadResults = await Promise.allSettled(
                    newFiles.map((file) => uploadRequestFile(currentRequest.id, file)),
                );
                uploadErrors = formatSettledTaskErrors(
                    uploadResults,
                    newFiles.map((file) => file.name),
                    'Не удалось загрузить файл',
                );
                failedUploadFiles = newFiles.filter((_, index) => uploadResults[index]?.status === 'rejected');
            }

            const hiddenDeleteResults = await Promise.allSettled(
                deletedHiddenFileIds.map((id) => deleteRequestHiddenFile(currentRequest.id, id)),
            );
            const hiddenUploadResults = await Promise.allSettled(
                newHiddenFiles.map((file) => uploadRequestSourceFile(currentRequest.id, file)),
            );
            setDeletedHiddenFileIds(deletedHiddenFileIds.filter((_, index) => hiddenDeleteResults[index]?.status === 'rejected'));
            setNewHiddenFiles(newHiddenFiles.filter((_, index) => hiddenUploadResults[index]?.status === 'rejected'));
            if (deletedHiddenFileIds.length || newHiddenFiles.length) setHiddenFilesRevision((value) => value + 1);
            uploadErrors.push(
                ...formatSettledTaskErrors(hiddenDeleteResults, deletedHiddenFileIds.map((id) => `Файл №${id}`), 'Не удалось удалить скрытый файл'),
                ...formatSettledTaskErrors(hiddenUploadResults, newHiddenFiles.map((file) => file.name), 'Не удалось прикрепить скрытый файл'),
            );

            const refreshed = await getRequestDetails(currentRequest.id);
            syncRequestState(refreshed, true);
            setIsSaveConfirmationOpen(false);

            if (uploadErrors.length > 0) {
                setNewFiles(failedUploadFiles);
                showErrorToast(joinUserFacingErrors(uploadErrors) ?? 'Не удалось загрузить файлы');
                return;
            }

            setIsEditMode(false);
            setDeletedFileIds([]);
            setNewFiles([]);
            closeSnackbar();
            showSuccessToast('Изменения сохранены');
        } catch (error) {
            showErrorToast(error instanceof Error ? error.message : 'Не удалось сохранить изменения');
        } finally {
            setIsSaving(false);
        }
    };

    const handleOfferStatusChange = async (
        offerId: number,
        value: OfferDecisionStatus,
        requireConfirmation = true
    ) => {
        const targetOffer = offers.find((offer) => offer.offer_id === offerId);
        if (!targetOffer || isUpdatingOfferStatus || (value === 'accepted' ? !targetOffer.actions.accept : !targetOffer.actions.reject)) {
            return;
        }

        const previousStatus = offersStatusMap[offerId] ?? '';

        setOffersStatusMap((prev) => ({
            ...prev,
            [offerId]: value
        }));

        if (!value) {
            return;
        }
        if (value === 'accepted' && acceptedOfferId && acceptedOfferId !== offerId) {
            setOffersStatusMap((prev) => ({
                ...prev,
                [offerId]: previousStatus
            }));
            setOffersError('Нельзя принять второе КП, пока у заявки уже есть принятое предложение');
            return;
        }

        if (requireConfirmation) {
            setOffersStatusMap((prev) => ({
                ...prev,
                [offerId]: previousStatus
            }));
            setOfferConfirmation({ offerId, value });
            return;
        }

        setIsUpdatingOfferStatus(true);
        try {
            const response = await updateOfferStatus({
                offer_id: offerId,
                status: value
            });
            setOffers((prev) =>
                prev.map((offer) =>
                    offer.offer_id === offerId
                        ? { ...offer, status: response.offer.status }
                        : offer
                )
            );
            setOffersStatusMap((prev) => ({
                ...prev,
                [offerId]: normalizeOfferStatus(response.offer.status)
            }));
            setOfferConfirmation(null);
        } catch (error) {
            setOffersStatusMap((prev) => ({
                ...prev,
                [offerId]: previousStatus
            }));
            setOffersError(error instanceof Error ? error.message : 'Не удалось обновить статус КП');
        } finally {
            setIsUpdatingOfferStatus(false);
        }
    };

    const handleDeletedAlertViewed = async () => {
        if (!hasDeletedAlert || !requestDetails) {
            return;
        }

        setIsClearingDeletedAlert(true);
        try {
            const response = await markDeletedAlertViewed({
                request_id: requestDetails.id
            });
            setRequestDetails((prev) => {
                if (!prev) {
                    return prev;
                }
                return {
                    ...prev,
                    count_deleted_alert: response.request_offer_stats.count_deleted_alert,
                    updated_at: response.request_offer_stats.updated_at ?? prev.updated_at
                };
            });
        } catch (error) {
            showErrorToast(error instanceof Error ? error.message : 'Не удалось отметить уведомление');
        } finally {
            setIsClearingDeletedAlert(false);
        }
    };

    const handleDownload = async (downloadUrl: string, fileName: string) => {
        try {
            await downloadFile(downloadUrl, fileName);
        } catch (error) {
            showErrorToast(error instanceof Error ? error.message : 'Не удалось скачать файл');
        }
    };

    const handleRemoveExistingFile = (fileId: number) => {
        setExistingFiles((prev) => prev.filter((file) => file.id !== fileId));
        setDeletedFileIds((prev) => (prev.includes(fileId) ? prev : [...prev, fileId]));
    };

    const handleSendAdditionalEmails = async () => {
        if (!requestDetails || !canSendAdditionalEmails) {
            return;
        }

        const nextAdditionalEmails = additionalEmailsFieldRef.current?.commitPendingInput();
        if (nextAdditionalEmails === null) {
            return;
        }

        if (!nextAdditionalEmails || nextAdditionalEmails.length === 0) {
            return;
        }

        try {
            await prepareReview({ request: requestDetails, emails: [...nextAdditionalEmails] },
                (signal) => previewRequestEmails({ requestId: requestDetails.id, additional_emails: nextAdditionalEmails }, signal));
        } catch (error) {
            if (error instanceof Error && error.name === 'AbortError') return;
            showErrorToast(error instanceof Error ? error.message : 'Не удалось подготовить проверку писем');
        }
    };

    const handleConfirmEmails = async (emails: string[], options: RequestEmailOptions) => {
        if (!emailReview || isSendingEmails || !canSendAdditionalEmails) return;
        setIsSendingEmails(true);

        try {
            const response = await sendRequestEmailNotifications({
                requestId: emailReview.snapshot.request.id,
                additional_emails: emails,
                email_options: options,
            });
            setAdditionalEmails(response.data.sent_to);
            closeReview();
        } catch (error) {
            showErrorToast(error instanceof Error ? error.message : 'Не удалось отправить письма');
        } finally {
            setIsSendingEmails(false);
        }
    };

    const handleCancelEditing = () => {
        setStatus(baselineStatus);
        setDeadline(baselineDeadline);
        setOwnerUserId(baselineOwnerUserId);
        setInitialAmount(baselineInitialAmount);
        setFinalAmount(baselineFinalAmount);
        setPlanId(baselinePlanId);
        setExistingFiles(requestDetails?.files ?? []);
        setDeletedFileIds([]);
        setNewFiles([]);
        setNewHiddenFiles([]);
        setDeletedHiddenFileIds([]);
        setIsEditMode(false);
        setIsSaveConfirmationOpen(false);
    };

    const ownerField = canEditOwner && isEditMode ? (
        <Select
            size="small"
            value={ownerUserId}
            fullWidth
            renderValue={(selected) =>
                ownerOptions.find((option) => option.id === selected)?.label
                ?? requestDetails?.owner_full_name
                ?? String(selected ?? '')
            }
            onChange={(event) => setOwnerUserId(event.target.value)}
        >
            {ownerOptions.map((option) => (
                <UnavailableAwareMenuItem
                    key={option.id}
                    value={option.id}
                    label={option.label}
                    unavailablePeriod={option.unavailablePeriod}
                />
            ))}
        </Select>
    ) : (
        <TextField
            size="small"
            value={requestDetails?.owner_full_name ?? requestDetails?.id_user ?? '-'}
            fullWidth
            InputProps={{ readOnly: true }}
        />
    );
    const selectedPlanOption = planOptions.find((option) => String(option.plan_id) === planId);
    const planDisplayLabel = selectedPlanOption
        ? `${selectedPlanOption.plan_name} (${selectedPlanOption.user_name})`
        : planId
            ? `План #${planId}`
            : 'Без плана';
    const resolvedPlanDisplayLabel = selectedPlanOption
        ? planDisplayLabel
        : requestDetails?.plan_name ?? (planId ? planDisplayLabel.replace('#', '') : planDisplayLabel);
    const descriptionText = requestDetails?.description?.trim() ?? '';
    const canExpandDescription = isDescriptionOverflowing;
    const handleStatusSelection = (nextStatus: RequestStatus) => {
        setStatus(nextStatus);
        setIsSaveConfirmationOpen(false);
        if (nextStatus === 'review') {
            setDeadline(todayDate);
        }
    };


    useEffect(() => {
        const element = descriptionTextRef.current;
        if (!element) {
            setIsDescriptionOverflowing(false);
            return;
        }
        if (isDescriptionExpanded) {
            return;
        }

        const checkOverflow = () => {
            setIsDescriptionOverflowing(element.scrollHeight - element.clientHeight > 1);
        };

        checkOverflow();
        window.addEventListener('resize', checkOverflow);
        return () => window.removeEventListener('resize', checkOverflow);
    }, [descriptionText, isDescriptionExpanded]);

    useEffect(() => {
        if (!hasPendingChanges) {
            return;
        }

        const handleBeforeUnload = (event: BeforeUnloadEvent) => {
            event.preventDefault();
            event.returnValue = '';
        };

        window.addEventListener('beforeunload', handleBeforeUnload);
        return () => window.removeEventListener('beforeunload', handleBeforeUnload);
    }, [hasPendingChanges]);

    if (!requestDetails) {
        return (
            <Box>
                <Typography variant="h6" mb={2}>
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
            {emailReview && emailReview.snapshot.request.id === requestDetails.id ? <RequestEmailReviewDialog
                additionalEmails={emailReview.snapshot.emails}
                onPreview={(emails, options, signal) => previewRequestEmails({ requestId: emailReview.snapshot.request.id, additional_emails: emails, email_options: options }, signal)}
                preview={emailReview.preview} fontStyles={emailReview.fontStyles} isPending={isSendingEmails} onCancel={closeReview} onConfirm={handleConfirmEmails}
                summary={{ id: emailReview.snapshot.request.id, description: emailReview.snapshot.request.description,
                    deadline: emailReview.snapshot.request.deadline_at, amount: emailReview.snapshot.request.initial_amount,
                    files: emailReview.snapshot.request.files.map((item) => ({ name: item.name, downloadUrl: item.download_url })),
                }}
            /> : null}
            <ConfirmationDialog
                open={isSaveConfirmationOpen}
                title="Изменение статуса заявки"
                description={`Сохранить изменения заявки №${requestDetails.id} и установить статус «${statusOptions.find((option) => option.value === status)?.label ?? status}»?`}
                confirmLabel="Сохранить" pendingLabel="Сохраняем..." isPending={isSaving}
                onCancel={() => setIsSaveConfirmationOpen(false)} onConfirm={() => handleSave(false)}
            />
            <ConfirmationDialog
                open={Boolean(offerConfirmation)} title="Изменение статуса КП"
                description={offerConfirmation?.value === 'accepted'
                    ? `Принять КП №${offerConfirmation.offerId}? Остальные КП по заявке автоматически получат статус «Отказано».`
                    : `Установить статус «Отказано» для КП №${offerConfirmation?.offerId}?`}
                confirmLabel="Подтвердить" pendingLabel="Сохраняем..." isPending={isUpdatingOfferStatus}
                onCancel={() => setOfferConfirmation(null)}
                onConfirm={async () => { if (offerConfirmation) await handleOfferStatusChange(offerConfirmation.offerId, offerConfirmation.value, false); }}
            />

            <RequestDetailsMainCard
                requestId={requestDetails.id}
                status={status}
                statusOptions={statusOptions}
                statusColor={statusColor}
                canEditRequest={canEditRequest}
                canUpdateRequestStatus={canUpdateRequestStatus}
                isEditMode={isEditMode}
                onStatusChange={handleStatusSelection}
                descriptionText={descriptionText}
                descriptionTextRef={descriptionTextRef}
                canExpandDescription={canExpandDescription}
                isDescriptionExpanded={isDescriptionExpanded}
                onToggleDescription={() => setIsDescriptionExpanded((prev) => !prev)}
                ownerField={ownerField}
                ownerWarning={requestDetails.owner_warning}
                responsibleContact={{
                    fullName: requestDetails.owner_full_name ?? requestDetails.id_user ?? null,
                    phone: requestDetails.owner_phone ?? null,
                    mail: requestDetails.owner_mail ?? null
                }}
                existingFiles={existingFiles}
                canDeleteRequestFiles={canDeleteRequestFiles}
                onDownloadFile={(downloadUrl, fileName) => handleDownload(downloadUrl, fileName)}
                onRemoveExistingFile={handleRemoveExistingFile}
                newFiles={newFiles}
                onRemoveNewFile={(file) =>
                    setNewFiles((prev) => prev.filter((item) => getFileKey(item) !== getFileKey(file)))}
                canUploadRequestFiles={canUploadRequestFiles}
                onNewFilesAdded={(addedFiles) =>
                    setNewFiles((prev) => mergeUniqueFiles(prev, addedFiles))}
                canViewRequestAmounts={canViewRequestAmounts}
                deadline={deadline}
                initialAmount={initialAmount}
                finalAmount={finalAmount}
                onDeadlineChange={setDeadline}
                onInitialAmountChange={setInitialAmount}
                onFinalAmountChange={setFinalAmount}
                requestCreatedAt={requestDetails.created_at ?? null}
                requestClosedAt={requestDetails.closed_at ?? null}
                requestDeadlineAt={requestDetails.deadline_at ?? null}
                requestOfferId={requestDetails.id_offer ?? '-'}
                requestUpdatedAt={requestDetails.updated_at ?? null}
                isSaving={isSaving}
                canSaveRequestChanges={canSaveRequestChanges}
                hasPendingChanges={hasPendingChanges}
                hasValidationError={false}
                canEnterEditMode={canEnterEditMode}
                onCancelEditing={handleCancelEditing}
                onSave={() => void handleSave()}
                onStartEdit={() => setIsEditMode(true)}
                hiddenFilesSection={requestDetails.actions.view_details ? (
                    <RequestSourceFiles key={requestDetails.id} requestId={requestDetails.id} canUpload={canUploadRequestFiles}
                        canDelete={canDeleteRequestFiles} isEditMode={isEditMode} isSaving={isSaving}
                        newFiles={newHiddenFiles} deletedFileIds={deletedHiddenFileIds} refreshRevision={hiddenFilesRevision}
                        onRemoveFile={(id) => setDeletedHiddenFileIds((previous) => [...new Set([...previous, id])])}
                        onRemoveNewFile={(file) => setNewHiddenFiles((previous) => previous.filter((item) => getFileKey(item) !== getFileKey(file)))}
                        onFilesAdded={(added) => {
                            const errors = added.flatMap((file) => { const error = getUploadFileSizeError(file); return error ? [`${file.name}: ${error}`] : []; });
                            if (errors.length) showErrorToast(joinUserFacingErrors(errors));
                            setNewHiddenFiles((previous) => mergeUniqueFiles(previous, added.filter((file) => !getUploadFileSizeError(file))));
                        }} />
                ) : null}
                planField={
                    <Stack spacing={0.75}>
                        <Typography id="request-plan-label" variant="body2" color="text.secondary">
                            План заявки
                        </Typography>
                        {canEditRequest && isEditMode ? (
                            <Select
                                labelId="request-plan-label"
                                size="small"
                                value={planId}
                                displayEmpty
                                onChange={(event) => setPlanId(String(event.target.value))}
                                disabled={isPlanOptionsLoading || isSaving}
                            >
                                <MenuItem value="">Без плана</MenuItem>
                                {planId && !planOptions.some((option) => String(option.plan_id) === planId) ? (
                                    <MenuItem value={planId}>{resolvedPlanDisplayLabel}</MenuItem>
                                ) : null}
                                {planOptions.map((option) => (
                                    <MenuItem
                                        key={option.plan_id}
                                        value={String(option.plan_id)}
                                        disabled={option.is_closed}
                                    >
                                        {option.plan_name} ({option.user_name})
                                    </MenuItem>
                                ))}
                            </Select>
                        ) : (
                            <TextField
                                size="small"
                                value={resolvedPlanDisplayLabel}
                                fullWidth
                                InputProps={{ readOnly: true }}
                                inputProps={{ 'aria-label': 'План заявки' }}
                            />
                        )}
                    </Stack>
                }
            />

            {status === 'open' && (
                <Box sx={{ mt: 2.5 }}>
                    <ToggleSection
                        title="Дополнительная рассылка на электронную почту"
                        checked={additionalEmailsEnabled}
                        disabled={isAdditionalEmailsFieldUnavailable}
                        onChange={(_event, checked) => {
                            setAdditionalEmailsEnabled(checked);
                            if (!checked) {
                                setAdditionalEmails([]);
                            }
                        }}
                        description="Для уже созданной открытой заявки письма будут отправлены только на адреса, которые вы добавите вручную."
                    >
                        <Stack spacing={1.5}>
                            <AdditionalEmailsField
                                ref={additionalEmailsFieldRef}
                                emails={additionalEmails}
                                onChange={setAdditionalEmails}
                                hideHeader
                                addButtonVariant="icon"
                                disabled={isAdditionalEmailsFieldUnavailable}
                                helperText="Можно добавить несколько адресов через запятую."
                                containerSx={{
                                    mt: 0,
                                    opacity: isAdditionalEmailsFieldUnavailable ? 0.5 : 1,
                                    transition: 'opacity 0.2s ease'
                                }}
                            />
                            <Button
                                variant="outlined"
                                sx={{ width: 'fit-content' }}
                                onClick={() => void handleSendAdditionalEmails()}
                                disabled={isAdditionalEmailsFieldUnavailable}
                            >
                                {isLoadingReview ? 'Подготовка проверки...' : 'Проверить и отправить'}
                            </Button>
                        </Stack>
                    </ToggleSection>
                </Box>
            )}

            {hasDeletedAlert && canMarkDeletedAlertViewed && (
                <Button
                    variant="contained"
                    sx={(theme) => ({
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
                    })}
                    onClick={() => void handleDeletedAlertViewed()}
                    disabled={isClearingDeletedAlert}
                >
                    {isClearingDeletedAlert ? 'Отмечаем...' : 'Уведомлен об отмене сделки'}
                </Button>
            )}

            <Box sx={{ marginTop: 4 }}>
                <OffersTable
                    offers={offers}
                    contractorLoginAccess={contractorLoginAccess.states}
                    isLoginAccessLoading={contractorLoginAccess.loading}
                    statusMap={offersStatusMap}
                    acceptedOfferId={acceptedOfferId}
                    isLoading={offersLoading}
                    errorMessage={null}
                    statusOptions={offerStatusOptions}
                    onStatusChange={(offerId, value) => void handleOfferStatusChange(offerId, value)}
                    onOpenWorkspace={(offerId) => navigate(`/offers/${offerId}/workspace?requestId=${requestDetails.id}`)}
                    onDownloadFile={(downloadUrl, fileName) => handleDownload(downloadUrl, fileName)}
                    canChangeStatus={canChangeOfferStatus}
                    onAddClick={canCreateManualOffer ? () => setIsManualOfferDialogOpen(true) : undefined}
                />
            </Box>
            <CreateManualOfferDialog
                open={isManualOfferDialogOpen}
                requestId={requestDetails.id}
                onClose={() => setIsManualOfferDialogOpen(false)}
                onCreated={(workspacePath) => {
                    setIsManualOfferDialogOpen(false);
                    const separator = workspacePath.includes('?') ? '&' : '?';
                    navigate(`${workspacePath}${separator}requestId=${requestDetails.id}`);
                }}
            />
        </Box>
    );
};
