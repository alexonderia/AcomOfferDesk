import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ChangeEvent } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useAuth } from '@app/providers/AuthProvider';
import { useSetPageBreadcrumbItems } from '@app/layouts/PageBreadcrumbActions';
import { getOfferWorkspace } from '@shared/api/offers/getOfferWorkspace';
import type { OfferWorkspace } from '@shared/api/offers/getOfferWorkspace';
import { getOfferContractorInfo } from '@shared/api/offers/getOfferContractorInfo';
import type { OfferContractorInfo } from '@shared/api/offers/getOfferContractorInfo';
import { deleteOfferFile, updateOfferAmount, uploadOfferFile } from '@shared/api/offers/offerWorkspaceActions';
import { updateOfferStatus } from '@shared/api/offers/updateOfferStatus';
import { ROLE } from '@shared/constants/roles';
import { getErrorMessage, formatSettledTaskErrors, joinUserFacingErrors } from '@shared/lib/errors';
import { mergeUniqueFiles } from '@shared/lib/files';
import type { ConfirmationDialogProps } from '@shared/components/ConfirmationDialog';


const buildWorkspaceSignature = (workspace: OfferWorkspace | null) => {
  if (!workspace) {
    return '';
  }

  return JSON.stringify({
    contractor_status: workspace.profile?.status,
    request: {
      id: workspace.request.request_id,
      updated_at: workspace.request.updated_at,
      status: workspace.request.status,
      deadline_at: workspace.request.deadline_at,
      files: workspace.request.files.map((file) => [file.id, file.name])
    },
    current_offer: {
      id: workspace.offer.offer_id,
      contractor_user_id: workspace.offer.contractor_user_id,
      status: workspace.offer.status,
      updated_at: workspace.offer.updated_at,
      amount: workspace.offer.offer_amount,
      files: workspace.offer.files.map((file) => [file.id, file.name])
    },
    offers: workspace.offers.map((offer) => ({
      id: offer.offer_id,
      contractor_user_id: offer.contractor_user_id,
      status: offer.status,
      updated_at: offer.updated_at,
      amount: offer.offer_amount,
      files: offer.files.map((file) => [file.id, file.name])
    }))
  });
};

const buildContractorSignature = (contractor: OfferContractorInfo | null) => {
  if (!contractor) {
    return '';
  }

  return JSON.stringify({
    user_id: contractor.user_id,
    status: contractor.status,
    full_name: contractor.full_name,
    phone: contractor.phone,
    mail: contractor.mail,
    company_name: contractor.company_name,
    inn: contractor.inn,
    company_phone: contractor.company_phone,
    company_mail: contractor.company_mail,
    address: contractor.address,
    note: contractor.note
  });
};

const toAmountInputValue = (value: number | null | undefined) => {
  if (value === null || value === undefined || Number.isNaN(value)) {
    return '';
  }

  return String(value);
};

const parseAmountInput = (value: string) => {
  const normalized = value.trim().replace(',', '.');
  if (!normalized) {
    return null;
  }

  const parsed = Number(normalized);
  return Number.isFinite(parsed) ? parsed : Number.NaN;
};

export const useOfferWorkspace = () => {
  const { id } = useParams<{ id: string }>();
  const { session, logout } = useAuth();
  const navigate = useNavigate();
  const offerId = Number(id ?? 0);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const contractorInfoRef = useRef<OfferContractorInfo | null>(null);
  const workspaceRef = useRef<OfferWorkspace | null>(null);

  const [workspace, setWorkspace] = useState<OfferWorkspace | null>(null);
  const [contractorInfo, setContractorInfo] = useState<OfferContractorInfo | null>(null);
  const [selectedOfferId, setSelectedOfferId] = useState<number>(offerId);
  const [isLoading, setIsLoading] = useState(false);
  const [isUploading, setIsUploading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isUpdatingOfferStatus, setIsUpdatingOfferStatus] = useState(false);
  const [confirmation, setConfirmation] = useState<Pick<ConfirmationDialogProps,
    'title' | 'description' | 'confirmLabel' | 'color' | 'onConfirm'> | null>(null);
  const [offerDecisionStatus, setOfferDecisionStatus] = useState<'accepted' | 'rejected' | ''>('');
  const [isUpdatingOfferAmount, setIsUpdatingOfferAmount] = useState(false);
  const [lastOfferSaveSuccessAt, setLastOfferSaveSuccessAt] = useState<number | null>(null);
  const [offerAmountInput, setOfferAmountInput] = useState('');
  const [baselineOfferAmount, setBaselineOfferAmount] = useState('');
  const [existingOfferFiles, setExistingOfferFiles] = useState<Array<{ id: number; name: string; download_url: string }>>([]);
  const [deletedOfferFileIds, setDeletedOfferFileIds] = useState<number[]>([]);
  const [newOfferFiles, setNewOfferFiles] = useState<File[]>([]);

  const sortedOffers = useMemo(
    () => [...(workspace?.offers ?? [])].sort((left, right) => new Date(right.created_at ?? 0).getTime() - new Date(left.created_at ?? 0).getTime()),
    [workspace?.offers]
  );
  const selectedOffer = useMemo(
    () => sortedOffers.find((item) => item.offer_id === selectedOfferId) ?? sortedOffers[0] ?? workspace?.offer ?? null,
    [selectedOfferId, sortedOffers, workspace?.offer]
  );
  const selectedOfferFilesKey = useMemo(
    () => (selectedOffer?.files ?? []).map((file) => `${file.id}:${file.name}:${file.download_url}`).join('|'),
    [selectedOffer?.files]
  );
  const refreshWorkspace = useCallback(async (targetOfferId: number) => {
    const nextWorkspace = await getOfferWorkspace(targetOfferId);
    if (buildWorkspaceSignature(workspaceRef.current) !== buildWorkspaceSignature(nextWorkspace)) {
      workspaceRef.current = nextWorkspace;
      setWorkspace(nextWorkspace);
    }
    setSelectedOfferId((prev: number) => {
      const nextSelectedOfferId = nextWorkspace.offers.some((item) => item.offer_id === prev)
        ? prev
        : nextWorkspace.offers[0]?.offer_id ?? targetOfferId;
      return prev === nextSelectedOfferId ? prev : nextSelectedOfferId;
    });

    const nextContractorId = nextWorkspace.offer.contractor_user_id;
    if (!nextContractorId) {
      if (contractorInfoRef.current !== null) {
        contractorInfoRef.current = null;
        setContractorInfo(null);
      }
      return nextWorkspace;
    }
    if (contractorInfoRef.current?.user_id === nextContractorId) {
      return nextWorkspace;
    }
    try {
      const nextContractorInfo = await getOfferContractorInfo(nextContractorId);
      if (buildContractorSignature(contractorInfoRef.current) !== buildContractorSignature(nextContractorInfo)) {
        contractorInfoRef.current = nextContractorInfo;
        setContractorInfo(nextContractorInfo);
      }
    } catch {
      if (contractorInfoRef.current !== null) {
        contractorInfoRef.current = null;
        setContractorInfo(null);
      }
    }

    return nextWorkspace;
  }, []);

  const loadWorkspace = useCallback(async () => {
    if (!Number.isFinite(offerId) || offerId <= 0) {
      return;
    }
    setIsLoading(true);
    setErrorMessage(null);
    try {
      const workspaceResponse = await getOfferWorkspace(offerId);
      workspaceRef.current = workspaceResponse;
      setWorkspace(workspaceResponse);
      const initialOfferId = workspaceResponse.offers.find((item) => item.offer_id === offerId)?.offer_id ?? workspaceResponse.offers[0]?.offer_id ?? offerId;
      setSelectedOfferId(initialOfferId);

      if (workspaceResponse.offer.contractor_user_id) {
        try {
          const nextContractorInfo = await getOfferContractorInfo(workspaceResponse.offer.contractor_user_id);
          contractorInfoRef.current = nextContractorInfo;
          setContractorInfo(nextContractorInfo);
        } catch {
          contractorInfoRef.current = null;
          setContractorInfo(null);
        }
      }
    } catch (error) {
      setErrorMessage(getErrorMessage(error, 'Ошибка загрузки рабочего пространства КП'));
    } finally {
      setIsLoading(false);
    }
  }, [offerId]);

  useEffect(() => {
    contractorInfoRef.current = contractorInfo;
  }, [contractorInfo]);

  useEffect(() => {
    workspaceRef.current = workspace;
  }, [workspace]);

  useEffect(() => {
    const nextOfferAmount = toAmountInputValue(selectedOffer?.offer_amount ?? null);
    setOfferAmountInput(nextOfferAmount);
    setBaselineOfferAmount(nextOfferAmount);
    setExistingOfferFiles(selectedOffer?.files ?? []);
    setDeletedOfferFileIds([]);
    setNewOfferFiles([]);
  }, [selectedOffer?.offer_amount, selectedOffer?.offer_id, selectedOfferFilesKey]);

  useEffect(() => {
    void loadWorkspace();
  }, [loadWorkspace]);

  const breadcrumbItems = useMemo(() => {
    if (!workspace || !workspace.offers.some((offer) => offer.offer_id === offerId)) {
      return [];
    }
    const requestId = workspace.request.request_id;
    return [
      { key: 'requests', label: 'Заявки', onClick: () => navigate('/requests') },
      {
        key: `request-${requestId}`,
        label: `Заявка №${requestId}`,
        onClick: workspace.request.actions.view_details ? () => navigate(`/requests/${requestId}`) : undefined,
      },
      { key: `offer-${offerId}`, label: `КП №${offerId}` },
    ];
  }, [navigate, offerId, workspace]);
  useSetPageBreadcrumbItems(breadcrumbItems);

  const isEconomist = session?.roleId === ROLE.SUPERADMIN || session?.roleId === ROLE.LEAD_ECONOMIST || session?.roleId === ROLE.PROJECT_MANAGER || session?.roleId === ROLE.ECONOMIST;
  const canUpload = Boolean(selectedOffer?.actions.upload_file);
  const canDeleteFile = Boolean(selectedOffer?.actions.delete_file);
  const canEditOfferStatus = Boolean(selectedOffer && (selectedOffer.actions.accept || selectedOffer.actions.reject));
  const canEditOfferAmount = Boolean(selectedOffer?.actions.edit_amount);
  const canDeleteOffer = Boolean(selectedOffer?.actions.delete)
    && selectedOffer?.status !== 'deleted'
    && workspace?.request.status !== 'closed'
    && workspace?.request.status !== 'cancelled';

  const acceptedOfferId = sortedOffers.find((item) => item.status === 'accepted')?.offer_id ?? null;

  const handleUpload = async (event: ChangeEvent<HTMLInputElement>) => {
    const addedFiles = Array.from(event.target.files ?? []);
    event.target.value = '';
    if (addedFiles.length === 0 || !selectedOffer) return;
    setErrorMessage(null);
    setNewOfferFiles((prev) => mergeUniqueFiles(prev, addedFiles));
  };

  const handleDeleteFile = async (fileId: number) => {
    setExistingOfferFiles((prev) => prev.filter((file) => file.id !== fileId));
    setDeletedOfferFileIds((prev) => (prev.includes(fileId) ? prev : [...prev, fileId]));
  };

  const handleCancelOfferEditing = () => {
    const nextOfferAmount = toAmountInputValue(selectedOffer?.offer_amount ?? null);
    setOfferAmountInput(nextOfferAmount);
    setBaselineOfferAmount(nextOfferAmount);
    setExistingOfferFiles(selectedOffer?.files ?? []);
    setDeletedOfferFileIds([]);
    setNewOfferFiles([]);
    setErrorMessage(null);
  };

  const handleStatusChange = async (nextStatus: 'accepted' | 'rejected' | '', requireConfirmation = true) => {
    if (!selectedOffer || !nextStatus || isUpdatingOfferStatus
      || (nextStatus === 'accepted' ? !selectedOffer.actions.accept : !selectedOffer.actions.reject)) return;
    if (nextStatus === 'accepted' && acceptedOfferId && acceptedOfferId !== selectedOffer.offer_id) {
      setErrorMessage('Нельзя одобрить более одного КП в рамках одной заявки');
      return;
    }
    if (requireConfirmation) {
      setConfirmation({
        title: 'Изменение статуса КП', confirmLabel: 'Подтвердить',
        description: nextStatus === 'accepted'
          ? `Принять КП №${selectedOffer.offer_id}? Для заявки может быть принято только одно КП.`
          : `Установить статус «Отказано» для КП №${selectedOffer.offer_id}?`,
        onConfirm: () => handleStatusChange(nextStatus, false),
      });
      return;
    }
    setOfferDecisionStatus(nextStatus);
    setIsUpdatingOfferStatus(true);
    try {
      await updateOfferStatus({ offer_id: selectedOffer.offer_id, status: nextStatus });
      await refreshWorkspace(selectedOffer.offer_id);
      setConfirmation(null);
    } catch (error) {
      setOfferDecisionStatus(selectedOffer.status === 'accepted' || selectedOffer.status === 'rejected' ? selectedOffer.status : '');
      setErrorMessage(getErrorMessage(error, 'Не удалось обновить статус КП'));
    } finally {
      setIsUpdatingOfferStatus(false);
    }
  };

  const handleDeleteOffer = async (requireConfirmation = true) => {
    if (!selectedOffer || !canDeleteOffer || isUpdatingOfferStatus) return;
    if (requireConfirmation) {
      setConfirmation({
        title: 'Удаление КП',
        description: `Удалить КП №${selectedOffer.offer_id}? После удаления отменить действие нельзя.`,
        confirmLabel: 'Удалить', color: 'error', onConfirm: () => handleDeleteOffer(false),
      });
      return;
    }
    setIsUpdatingOfferStatus(true);
    try {
      await updateOfferStatus({ offer_id: selectedOffer.offer_id, status: 'deleted' });
      await refreshWorkspace(selectedOffer.offer_id);
      setConfirmation(null);
    } catch (error) {
      setErrorMessage(getErrorMessage(error, 'Не удалось удалить КП'));
    } finally {
      setIsUpdatingOfferStatus(false);
    }
  };

  const handleOfferAmountSave = async () => {
    if (!selectedOffer) return;

    const parsedOfferAmount = parseAmountInput(offerAmountInput);
    const hasOfferAmountChanges = offerAmountInput !== baselineOfferAmount && offerAmountInput.trim().length > 0;
    const hasFileChanges = deletedOfferFileIds.length > 0 || newOfferFiles.length > 0;
    if (!hasOfferAmountChanges && !hasFileChanges) {
      return;
    }
    if (hasOfferAmountChanges && parsedOfferAmount === null) {
      setErrorMessage('Укажите сумму коммерческого предложения.');
      return;
    }
    if (hasOfferAmountChanges && Number.isNaN(parsedOfferAmount)) {
      setErrorMessage('Укажите корректную сумму коммерческого предложения.');
      return;
    }
    if (hasOfferAmountChanges && parsedOfferAmount !== null && parsedOfferAmount < 0) {
      setErrorMessage('Сумма коммерческого предложения не может быть отрицательной.');
      return;
    }

    setIsUpdatingOfferAmount(true);
    setIsUploading(true);
    setErrorMessage(null);
    try {
      if (hasOfferAmountChanges && canEditOfferAmount && parsedOfferAmount !== null) {
        await updateOfferAmount(selectedOffer.offer_id, parsedOfferAmount);
      }
      if (deletedOfferFileIds.length > 0) {
        await Promise.all(deletedOfferFileIds.map((fileId) => deleteOfferFile(selectedOffer.offer_id, fileId)));
      }

      let uploadErrors: string[] = [];
      let failedUploadFiles: File[] = [];
      if (newOfferFiles.length > 0) {
        const uploadResults = await Promise.allSettled(
          newOfferFiles.map((file) => uploadOfferFile(selectedOffer.offer_id, file)),
        );
        uploadErrors = formatSettledTaskErrors(
          uploadResults,
          newOfferFiles.map((file) => file.name),
          'Не удалось загрузить файл',
        );
        failedUploadFiles = newOfferFiles.filter((_, index) => uploadResults[index]?.status === 'rejected');
      }

      const nextWorkspace = await refreshWorkspace(selectedOffer.offer_id);
      const updatedOffer =
        nextWorkspace.offers.find((item) => item.offer_id === selectedOffer.offer_id) ??
        nextWorkspace.offer;
      const nextOfferAmount = toAmountInputValue(updatedOffer.offer_amount ?? null);
      setExistingOfferFiles(updatedOffer.files ?? []);
      setOfferAmountInput(nextOfferAmount);
      setBaselineOfferAmount(nextOfferAmount);
      setDeletedOfferFileIds([]);
      setNewOfferFiles(failedUploadFiles);

      if (uploadErrors.length > 0) {
        setErrorMessage(joinUserFacingErrors(uploadErrors));
        return;
      }

      setNewOfferFiles([]);
      setLastOfferSaveSuccessAt(Date.now());
    } catch (error) {
      setErrorMessage(getErrorMessage(error, 'Не удалось сохранить изменения.'));
    } finally {
      setIsUpdatingOfferAmount(false);
      setIsUploading(false);
    }
  };

  return {
    handleContractorAssigned: async (targetOfferId: number) => {
      if (targetOfferId !== offerId) navigate(`/offers/${targetOfferId}/workspace`);
      else await refreshWorkspace(targetOfferId);
    },
    confirmation,
    closeConfirmation: () => { if (!isUpdatingOfferStatus) setConfirmation(null); },
    session,
    logout,
    navigate,
    workspace,
    contractorInfo,
    selectedOffer,
    sortedOffers,
    selectedOfferId,
    setSelectedOfferId,
    fileInputRef,
    isLoading,
    isUploading,
    errorMessage,
    offerDecisionStatus,
    isUpdatingOfferStatus,
    isUpdatingOfferAmount,
    lastOfferSaveSuccessAt,
    canUpload,
    canDeleteFile,
    canEditOfferStatus,
    canEditOfferAmount,
    canDeleteOffer,
    isEconomist,
    acceptedOfferId,
    offerAmountInput,
    setOfferAmountInput,
    baselineOfferAmount,
    existingOfferFiles,
    deletedOfferFileIds,
    newOfferFiles,
    setNewOfferFiles,
    handleCancelOfferEditing,
    handleUpload,
    handleDeleteFile,
    handleStatusChange,
    handleOfferAmountSave,
    handleDeleteOffer,
  };
};
