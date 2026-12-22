import { InboundMailPageView } from '@features/inbound-mail/ui/InboundMailPageView';
import { useAuth } from '@app/providers/AuthProvider';
import { Navigate } from 'react-router-dom';
import { ROLE } from '@shared/constants/roles';

export const InboundMailPage = () => {
  const { session } = useAuth();
  return session?.roleId === ROLE.SUPERADMIN ? <Navigate to="/requests?inbound-mail=1" replace /> : <InboundMailPageView />;
};
