import { useMemo } from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { useAuth } from '@app/providers/AuthProvider';
import { hasPermission } from '@shared/auth/permissions';
import { ROLE } from '@shared/constants/roles';
import { matchRequestDetailsPath } from '@shared/lib/routing/parseRequestRoutes';
import { resolveUserTabFromParam } from '@features/admin/model/helpers';
import { buildHeaderConfig } from './buildHeaderConfig';
export const useHeaderConfig = () => {
    const { session } = useAuth();
    const location = useLocation();
    const navigate = useNavigate();
    const [searchParams, setSearchParams] = useSearchParams();
    const adminUsersTab = resolveUserTabFromParam(searchParams.get('users_tab'));
    const canCreateRequest = hasPermission(session, 'requests.create');
    const canOpenUsersPage = hasPermission(session, 'users.read');
    const canOpenHierarchyPage = hasPermission(session, 'units.read');
    const canOpenContractorsPage = (hasPermission(session, 'contractors.read') || hasPermission(session, 'company_contacts.manage_any'));
    const canRegisterUser = hasPermission(session, 'users.create');
    const canManageNormativeFiles = (hasPermission(session, 'normative_files.manage') || hasPermission(session, 'normative_files.read'));
    const canViewFeedback = hasPermission(session, 'feedback.read');
    const canViewInboundMail = hasPermission(session, 'inbound_mail.read');
    const canViewDashboardProcess = hasPermission(session, 'dashboard.process.read')
        || hasPermission(session, 'department.dashboard.read');
    const canViewDashboardSavings = hasPermission(session, 'dashboard.savings.read')
        || hasPermission(session, 'department.dashboard.read');
    const canViewDashboardPlans = hasPermission(session, 'dashboard.plans.read')
        || hasPermission(session, 'department.plans.read')
        || hasPermission(session, 'department.plans.manage');
    const requestId = matchRequestDetailsPath(location.pathname);
    const offerMatch = location.pathname.match(/^\/offers\/(\d+)\/workspace$/);
    const offerRequestIdParam = searchParams.get('requestId');
    const isPmDashboard = location.pathname === '/pm-dashboard';
    const isPmSavings = location.pathname === '/pm-dashboard/savings';
    const isPmPlan = location.pathname === '/pm-dashboard/plan';
    const isRequestCreatePage = location.pathname === '/requests/create';
    const breadcrumbs = useMemo(() => {
        if (location.pathname === '/admin') {
            const isEmployeesPage = session?.roleId === ROLE.PROJECT_MANAGER
                || session?.roleId === ROLE.LEAD_ECONOMIST
                || session?.roleId === ROLE.ECONOMIST;
            return [{ key: 'users', label: isEmployeesPage ? 'Сотрудники' : 'Пользователи' }];
        }
        if (location.pathname === '/admin/hierarchy') {
            return [{ key: 'hierarchy', label: '\u0418\u0435\u0440\u0430\u0440\u0445\u0438\u044f' }];
        }
        if (location.pathname === '/contractors') {
            return [{ key: 'contractors', label: 'Контрагенты' }];
        }
        if (location.pathname === '/feedback') {
            return [{ key: 'feedback-inbox', label: 'Отзывы пользователей' }];
        }
        if (location.pathname === '/requests') {
            return [{ key: 'requests', label: 'Заявки' }];
        }
        if (isRequestCreatePage) {
            return [
                { key: 'requests', label: 'Заявки', to: '/requests' },
                { key: 'request-create', label: 'Создание заявки' },
            ];
        }
        if (location.pathname === '/normative-files') {
            return [{ key: 'normative-files', label: 'Нормативные документы' }];
        }
        if (isPmDashboard) {
            return [{ key: 'pm-dashboard', label: 'Дашборд' }];
        }
        if (isPmSavings) {
            return [
                { key: 'pm-dashboard', label: 'Дашборд', to: '/pm-dashboard' },
                { key: 'pm-savings', label: 'Экономия' },
            ];
        }
        if (isPmPlan) {
            return [
                { key: 'pm-dashboard', label: 'Дашборд', to: '/pm-dashboard' },
                { key: 'pm-plan', label: 'План' },
            ];
        }
        if (requestId) {
            return [
                { key: 'requests', label: 'Заявки', to: '/requests' },
                { key: `request-${requestId}`, label: `Заявка №${requestId}` },
            ];
        }
        if (offerMatch) {
            const requestCrumb = offerRequestIdParam
                ? { key: `request-${offerRequestIdParam}`, label: `Заявка №${offerRequestIdParam}`, to: `/requests/${offerRequestIdParam}` }
                : { key: 'request-details', label: 'Заявка', to: '/requests' };
            return [
                { key: 'requests', label: 'Заявки', to: '/requests' },
                requestCrumb,
                { key: `offer-${offerMatch[1]}`, label: `КП №${offerMatch[1]}` },
            ];
        }
        return [];
    }, [false, false, isPmDashboard, isPmPlan, isPmSavings, isRequestCreatePage, location.pathname, offerMatch, offerRequestIdParam, requestId, session?.roleId]);
    return useMemo(() => buildHeaderConfig({
        roleId: session?.roleId ?? null,
        pathname: location.pathname,
        canCreateRequest,
        canRegisterUser,
        canOpenUsersPage,
        canOpenHierarchyPage,
        canOpenContractorsPage,
        canManageNormativeFiles,
        canViewFeedback,
        canViewInboundMail,
        canViewDashboardProcess,
        canViewDashboardSavings,
        canViewDashboardPlans,
        breadcrumbs,
        onNavigateToDashboard: () => navigate('/pm-dashboard'),
        onNavigateToSavings: () => navigate('/pm-dashboard/savings'),
        onNavigateToPlan: () => navigate('/pm-dashboard/plan'),
        onNavigateToRequests: () => navigate('/requests'),
        onNavigateToRequestCreate: () => navigate('/requests/create', { state: { backgroundLocation: location } }),
        onNavigateToAdmin: () => navigate('/admin'),
        onNavigateToHierarchy: () => navigate('/admin/hierarchy'),
        onNavigateToContractors: () => navigate('/contractors'),
        onNavigateToNormativeFiles: () => navigate('/normative-files'),
        onNavigateToAdminCreate: () => {
            const params = new URLSearchParams(searchParams);
            if (location.pathname.startsWith('/admin')) {
                params.set('users_tab', adminUsersTab);
            }
            params.set('create', '1');
            navigate(`/admin?${params.toString()}`);
        },
        onNavigateBackToRequests: () => navigate('/requests'),
    }), [
        adminUsersTab,
        canCreateRequest,
        false,
        false,
        canOpenHierarchyPage,
        canOpenUsersPage,
        canOpenContractorsPage,
        canManageNormativeFiles,
        canViewFeedback,
        canViewInboundMail,
        canViewDashboardProcess,
        canViewDashboardSavings,
        canViewDashboardPlans,
        canRegisterUser,
        false,
        breadcrumbs,
        location,
        navigate,
        searchParams,
        session?.roleId,
        setSearchParams
    ]);
};
