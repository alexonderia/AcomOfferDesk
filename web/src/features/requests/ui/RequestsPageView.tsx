import { Box, Tooltip } from '@mui/material';
import MarkEmailUnreadOutlined from '@mui/icons-material/MarkEmailUnreadOutlined';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { lazy, Suspense, useEffect, useMemo, useRef } from 'react';
import { useSetPageBreadcrumbActions } from '@app/layouts/PageBreadcrumbActions';
import { ActionButton } from '@shared/components/ActionButton';
import { useRequestsPage } from '@features/requests/model/useRequestsPage';
import { RequestsTable } from '@features/requests/ui/RequestsTable';
import { useSystemToasts } from '@shared/ui/toasts';

const InboundMailPanel = lazy(async () => ({ default: (await import('@features/inbound-mail/ui/InboundMailPageView')).InboundMailPageView }));

export const RequestsPageView = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();
  const { showErrorToast, showSuccessToast } = useSystemToasts();
  const lastErrorRef = useRef<string | null>(null);
  const lastSuccessToastIdRef = useRef<number | null>(null);
  const {
    canCreateRequest,
    canReviewInboundMail,
    canEditOwner,
    errorMessage,
    handleOwnerChange,
    isLoading,
    ownerOptionsByRequestId,
    requests,
    successToastEvent,
  } = useRequestsPage();

  const mailAction = useMemo(() => canReviewInboundMail ? (
    <Tooltip title="Неразобранные письма">
      <ActionButton kind="outlined" showNavigationIcons={false} aria-label="Неразобранные письма"
        onClick={() => setSearchParams(previous => { previous.set('inbound-mail', '1'); return previous; })}
        sx={{ width: 44, minWidth: 44, height: 44, p: 0, bgcolor: 'background.paper' }}>
        <MarkEmailUnreadOutlined />
      </ActionButton>
    </Tooltip>
  ) : null, [canReviewInboundMail, setSearchParams]);
  useSetPageBreadcrumbActions(mailAction);

  useEffect(() => {
    if (!errorMessage) {
      lastErrorRef.current = null;
      return;
    }
    if (lastErrorRef.current === errorMessage) {
      return;
    }
    showErrorToast(errorMessage);
    lastErrorRef.current = errorMessage;
  }, [errorMessage, showErrorToast]);

  useEffect(() => {
    if (!successToastEvent) {
      return;
    }
    if (lastSuccessToastIdRef.current === successToastEvent.id) {
      return;
    }
    showSuccessToast(successToastEvent.message);
    lastSuccessToastIdRef.current = successToastEvent.id;
  }, [showSuccessToast, successToastEvent]);

  return (
    <Box>
      <RequestsTable
        requests={requests}
        isLoading={isLoading}
        onRowClick={(request) =>
          navigate(
            `/requests/${request.id}`,
            { state: { request } }
          )
        }
        ownerOptionsByRequestId={ownerOptionsByRequestId}
        canEditOwner={canEditOwner}
        onOwnerChange={(request, ownerUserId) => void handleOwnerChange(request, ownerUserId)}
        onAddClick={
          canCreateRequest
            ? () => navigate('/requests/create', { state: { backgroundLocation: location } })
            : undefined
        }
      />
      {canReviewInboundMail && searchParams.get('inbound-mail') === '1' ? <Suspense fallback={null}>
        <InboundMailPanel onClose={() => setSearchParams(previous => { previous.delete('inbound-mail'); return previous; }, { replace: true })} />
      </Suspense> : null}
    </Box>
  );
};
