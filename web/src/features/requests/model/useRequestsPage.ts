import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useAuth } from '@app/providers/AuthProvider';
import { getRequestEconomists } from '@shared/api/requests/getRequestEconomists';
import { getRequests, type RequestWithOfferStats } from '@shared/api/requests/getRequests';
import { updateRequestDetails } from '@shared/api/requests/updateRequestDetails';
import { hasPermission } from '@shared/auth/permissions';
import { ROLE } from '@shared/constants/roles';
import { formatUnavailabilityDate, type UnavailabilityPeriodInfo } from '@shared/lib/unavailability';

const POLL_INTERVAL_MS = 10000;

const buildRequestsSignature = (items: RequestWithOfferStats[]) => JSON.stringify(
  items.map((item) => ({
    id: item.id,
    owner: item.id_user,
    status: item.status,
    updated_at: item.updated_at,
    deadline_at: item.deadline_at,
    id_offer: item.id_offer,
    count_submitted: item.count_submitted ?? 0,
    count_deleted_alert: item.count_deleted_alert ?? 0,
    offers: (item.offers ?? []).map((offer) => ({
      id: offer.id,
      status: offer.status,
    }))
  }))
);

export const useRequestsPage = () => {
  const { session } = useAuth();
  const [requests, setRequests] = useState<RequestWithOfferStats[]>([]);
  const [ownerOptionsByRequestId, setOwnerOptionsByRequestId] = useState<Record<string, Array<{ id: string; label: string; unavailablePeriod: UnavailabilityPeriodInfo | null }>>>({});
  const [isLoading, setIsLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successToastEvent, setSuccessToastEvent] = useState<{ id: number; message: string } | null>(null);
  const requestsSignatureRef = useRef('');
  const ownerOptionsSignatureRef = useRef('');
  const successToastIdRef = useRef(0);

  const canEditOwnerByPermission = useMemo(
    () => hasPermission(session, 'requests.owner.change'),
    [session]
  );
  const canEditOwner = useMemo(
    () => canEditOwnerByPermission || requests.some((request) => Boolean(request.actions.change_owner)),
    [canEditOwnerByPermission, requests]
  );
  const canCreateRequest = useMemo(
    () => hasPermission(session, 'requests.create'),
    [session]
  );

  const fetchRequests = useCallback(
    async (showLoading: boolean) => {
      if (showLoading) {
        setIsLoading(true);
      }
      setErrorMessage(null);

      try {
        const data = await getRequests();

        const nextSignature = buildRequestsSignature(data.requests);
        if (requestsSignatureRef.current !== nextSignature) {
          requestsSignatureRef.current = nextSignature;
          setRequests(data.requests);
        }
      } catch (error) {
        setErrorMessage(error instanceof Error ? error.message : 'Ошибка загрузки заявок');
      } finally {
        if (showLoading) {
          setIsLoading(false);
        }
      }
    },
    []
  );

  const fetchOwners = useCallback(async () => {
    if (!canEditOwner) {
      ownerOptionsSignatureRef.current = '';
      setOwnerOptionsByRequestId({});
      return;
    }

    try {
      const editableRequests = requests.filter((request) => Boolean(request.actions.change_owner));
      const entries = await Promise.all(editableRequests.map(async (request) => {
        const economists = await getRequestEconomists(request.id);
        return [request.id, economists.map((item) => ({
          id: item.user_id,
          label: `${item.full_name?.trim() || item.user_id} (${item.role})`,
          unavailablePeriod: item.unavailable_period
            ? {
                status: item.unavailable_period.status,
                startedAt: item.unavailable_period.started_at,
                endedAt: item.unavailable_period.ended_at,
              }
            : null,
        }))] as const;
      }));
      const nextOwnerOptions = Object.fromEntries(entries);
      const nextSignature = JSON.stringify(nextOwnerOptions);
      if (ownerOptionsSignatureRef.current !== nextSignature) {
        ownerOptionsSignatureRef.current = nextSignature;
        setOwnerOptionsByRequestId(nextOwnerOptions);
      }
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : 'Ошибка загрузки списка ответственных');
    }
  }, [canEditOwner, requests]);

  useEffect(() => {
    void fetchRequests(true);
    const intervalId = window.setInterval(() => {
      if (document.hidden) {
        return;
      }
      void fetchRequests(false);
    }, POLL_INTERVAL_MS);

    return () => window.clearInterval(intervalId);
  }, [fetchRequests]);

  useEffect(() => {
    void fetchOwners();
  }, [fetchOwners]);


  const handleOwnerChange = useCallback(
    async (request: RequestWithOfferStats, ownerUserId: string) => {
      if (!canEditOwner || !request.actions.change_owner || ownerUserId === request.id_user) {
        return;
      }

      setErrorMessage(null);
      const targetOwner = ownerOptionsByRequestId[request.id]?.find((item) => item.id === ownerUserId);
      if (targetOwner?.unavailablePeriod) {
        const start = formatUnavailabilityDate(targetOwner.unavailablePeriod.startedAt);
        const end = formatUnavailabilityDate(targetOwner.unavailablePeriod.endedAt);
        setErrorMessage(`Нельзя назначить ответственного: сотрудник в нерабочем статусе (${start} - ${end})`);
        return;
      }

      const previousOwner = request.id_user;
      setRequests((prev) =>
        prev.map((item) =>
          item.id === request.id
            ? {
                ...item,
                id_user: ownerUserId
              }
            : item
        )
      );

      try {
        await updateRequestDetails({
          requestId: request.id,
          owner_user_id: ownerUserId
        });
        successToastIdRef.current += 1;
        setSuccessToastEvent({
          id: successToastIdRef.current,
          message: 'Ответственный по заявке изменен'
        });
      } catch (error) {
        setRequests((prev) =>
          prev.map((item) =>
            item.id === request.id
              ? {
                  ...item,
                  id_user: previousOwner
                }
              : item
          )
        );
        setErrorMessage(error instanceof Error ? error.message : 'Не удалось изменить ответственного');
      }
    },
    [canEditOwner, ownerOptionsByRequestId]
  );

  return {
    canReviewInboundMail: session?.roleId === ROLE.SUPERADMIN && hasPermission(session, 'inbound_mail.read'),
    canCreateRequest,
    canEditOwner,
    errorMessage,
    handleOwnerChange,
    isLoading,
    ownerOptionsByRequestId,
    requests,
    successToastEvent,
  };
};
