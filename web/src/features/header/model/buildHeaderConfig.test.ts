import { describe, expect, it, vi } from 'vitest';
import { ROLE } from '@shared/constants/roles';
import { buildHeaderConfig } from './buildHeaderConfig';
const baseArgs = () => ({
    roleId: null as number | null,
    pathname: '/requests',
    canCreateRequest: false,
    canRegisterUser: false,
    canOpenUsersPage: false,
    canOpenHierarchyPage: false,
    canOpenContractorsPage: false,
    canManageNormativeFiles: false,
    canViewFeedback: false,
    canViewDashboardProcess: false,
    canViewDashboardSavings: false,
    canViewDashboardPlans: false,
    breadcrumbs: [],
    onNavigateToDashboard: vi.fn(),
    onNavigateToSavings: vi.fn(),
    onNavigateToPlan: vi.fn(),
    onNavigateToRequests: vi.fn(),
    onNavigateToRequestCreate: vi.fn(),
    onNavigateToAdmin: vi.fn(),
    onNavigateToHierarchy: vi.fn(),
    onNavigateToContractors: vi.fn(),
    onNavigateToNormativeFiles: vi.fn(),
    onNavigateToAdminCreate: vi.fn(),
    onNavigateBackToRequests: vi.fn(),
});
const mobileKeys = (config: ReturnType<typeof buildHeaderConfig>) => (config.mobileNavItems ?? []).map((item) => item.key);
const tabKeys = (config: ReturnType<typeof buildHeaderConfig>) => config.tabs.map((tab) => tab.key);
describe('buildHeaderConfig role navigation', () => {
    it('keeps inbound mail reachable only for administrators with its permission', () => {
        for (const roleId of [ROLE.ADMIN]) {
            const config = buildHeaderConfig({ ...baseArgs(), roleId, pathname: '/inbound-mail', canViewInboundMail: true });
            expect(config.sidebarItems?.some(item => item.to === '/inbound-mail')).toBe(true);
            expect(config.mobileNavItems?.flatMap(item => item.children ?? []).some(item => item.to === '/inbound-mail')).toBe(true);
            expect(config.activeTab).toBe('inbound-mail');
        }
        expect(buildHeaderConfig({ ...baseArgs(), roleId: ROLE.ADMIN }).sidebarItems?.some(item => item.to === '/inbound-mail')).toBe(false);
        expect(buildHeaderConfig({ ...baseArgs(), roleId: ROLE.ECONOMIST, canViewInboundMail: true }).sidebarItems?.some(item => item.to === '/inbound-mail')).toBe(false);
        const superadmin = buildHeaderConfig({ ...baseArgs(), roleId: ROLE.SUPERADMIN, canViewInboundMail: true });
        expect(superadmin.sidebarItems?.some(item => item.to === '/inbound-mail')).toBe(false);
        expect(superadmin.mobileNavItems?.flatMap(item => item.children ?? []).some(item => item.to === '/inbound-mail')).toBe(false);
    });
    it.each([ROLE.SUPERADMIN, ROLE.ADMIN])('keeps contractors inside Users without a duplicate menu entry for role %s', (roleId) => {
        const config = buildHeaderConfig({ ...baseArgs(), roleId, pathname: '/contractors',
            canOpenUsersPage: true, canOpenContractorsPage: true });
        expect(tabKeys(config)).toContain('users');
        expect(tabKeys(config)).not.toContain('contractors');
        expect(config.sidebarItems?.some((item) => item.key === 'contractors')).toBe(false);
        const mobile = (config.mobileNavItems ?? []).flatMap((item) => item.children ?? [item]);
        expect(mobile.some((item) => item.to === '/contractors')).toBe(false);
        expect(mobile.some((item) => item.to === '/admin')).toBe(true);
        expect(config.activeTab).toBe('users');
    });
    it.each([ROLE.SUPERADMIN, ROLE.ADMIN, ROLE.PROJECT_MANAGER, ROLE.LEAD_ECONOMIST, ROLE.ECONOMIST, ROLE.OPERATOR, ROLE.SECURITY_OFFICER])(
        'keeps navigation structure on every page for role %s', (roleId) => {
            const args = { ...baseArgs(), roleId, canOpenUsersPage: true, canOpenHierarchyPage: true,
                canOpenContractorsPage: true, canManageNormativeFiles: true, canViewFeedback: true,
                canViewDashboardProcess: true, canViewDashboardSavings: true, canViewDashboardPlans: true };
            const structure = (pathname: string) => {
                const config = buildHeaderConfig({ ...args, pathname });
                return { tabs: config.tabs, sidebarItems: config.sidebarItems, mobileNavItems: config.mobileNavItems,
                    showNormativeFiles: config.showNormativeFiles };
            };
            const expected = structure('/requests');
            for (const pathname of ['/contractors', '/feedback', '/normative-files', '/admin', '/admin/hierarchy',
                '/pm-dashboard', '/pm-dashboard/savings', '/pm-dashboard/plan', '/admin/system', '/requests/REQ-1', '/offers/1/workspace']) {
                expect(structure(pathname), pathname).toEqual(expected);
            }
        }
    );
    it.each([ROLE.ADMIN, ROLE.ECONOMIST, ROLE.OPERATOR])('does not highlight another section on normative page for role %s', (roleId) => {
        const config = buildHeaderConfig({ ...baseArgs(), roleId, pathname: '/normative-files',
            canOpenUsersPage: true, canManageNormativeFiles: true });
        expect(config.activeTab).toBe('normative');
    });
    it.each([ROLE.ADMIN, ROLE.OPERATOR, ROLE.ECONOMIST, ROLE.SECURITY_OFFICER, ROLE.SUPERADMIN])(
        'exposes granted contractor and normative catalogs for role %s without duplicates', (roleId) => {
            const config = buildHeaderConfig({ ...baseArgs(), roleId, canOpenContractorsPage: true, canManageNormativeFiles: true });
            const mobile = (config.mobileNavItems ?? []).flatMap((item) => item.children ?? [item]);
            expect(mobile.filter((item) => item.to === '/contractors')).toHaveLength(1);
            expect(mobile.filter((item) => item.to === '/normative-files')).toHaveLength(1);
            expect(config.tabs.some((tab) => tab.key === 'contractors')
                || config.sidebarItems?.some((item) => item.to === '/contractors')).toBe(true);
        }
    );
    it('exposes feedback inbox separately from sending feedback on desktop and mobile', () => {
        const config = buildHeaderConfig({ ...baseArgs(), roleId: ROLE.SUPERADMIN, pathname: '/feedback',
            canViewFeedback: true, canOpenUsersPage: true });
        const inbox = { key: 'feedback-inbox', label: 'Отзывы пользователей', to: '/feedback' };
        expect(config.sidebarItems).toContainEqual(inbox);
        expect(config.mobileNavItems?.find((item) => item.key === 'more')?.children).toContainEqual(inbox);
        expect(config.mobileNavItems?.find((item) => item.key === 'more')?.children).toContainEqual({ key: 'feedback', label: 'Обратная связь' });
        expect(config.activeTab).toBe('feedback-inbox');
        expect(tabKeys(config)).toContain('users');
    });
    it('hides feedback inbox without feedback.read', () => {
        const config = buildHeaderConfig({ ...baseArgs(), roleId: ROLE.SUPERADMIN });
        expect(config.sidebarItems?.some((item) => item.to === '/feedback')).toBe(false);
        expect(config.mobileNavItems?.some((item) => item.children?.some((child) => child.to === '/feedback'))).toBe(false);
    });
    it.each([ROLE.ADMIN, ROLE.CONTRACTOR, ROLE.PROJECT_MANAGER, ROLE.LEAD_ECONOMIST, ROLE.ECONOMIST, ROLE.OPERATOR, ROLE.SECURITY_OFFICER])('does not expose system status navigation to role %s', (roleId) => {
        const config = buildHeaderConfig({ ...baseArgs(), roleId });
        expect(config.sidebarItems?.some((item) => item.key === 'system') ?? false).toBe(false);
        expect(config.mobileNavItems?.some((item) => item.children?.some((child) => child.key === 'system')) ?? false).toBe(false);
    });
    it('keeps superadmin navigation and selects system status on its own page', () => {
        const config = buildHeaderConfig({ ...baseArgs(), roleId: ROLE.SUPERADMIN, pathname: '/admin/system', canOpenUsersPage: true });
        expect(config.activeTab).toBe('system');
        expect(tabKeys(config)).toContain('users');
        expect(config.breadcrumbs).toEqual([]);
    });
    it('shows all major sections for superadmin', () => {
        const config = buildHeaderConfig({
            ...baseArgs(),
            roleId: ROLE.SUPERADMIN,
            canOpenUsersPage: true,
            canOpenHierarchyPage: true,
            canViewDashboardProcess: true,
            canViewDashboardSavings: true,
            canViewDashboardPlans: true,
        });
        expect(tabKeys(config)).toEqual(['dashboard', 'savings', 'plan', 'requests', 'users', 'hierarchy']);
        expect(config.showProfile).toBe(true);
        const more = config.mobileNavItems?.find((item) => item.key === 'more');
        expect(more?.children?.map((item) => item.key)).toContain('profile');
        expect(more?.children).toContainEqual({ key: 'system', label: 'Состояние системы', to: '/admin/system' });
        expect(config.sidebarItems).toContainEqual({ key: 'system', label: 'Состояние системы', to: '/admin/system' });
    });
    it('shows dashboard tabs only for granted split-permissions', () => {
        const processOnly = buildHeaderConfig({
            ...baseArgs(),
            roleId: ROLE.SUPERADMIN,
            canOpenUsersPage: true,
            canViewDashboardProcess: true,
            canViewDashboardSavings: false,
            canViewDashboardPlans: false,
        });
        const savingsOnly = buildHeaderConfig({
            ...baseArgs(),
            roleId: ROLE.SUPERADMIN,
            canOpenUsersPage: true,
            canViewDashboardProcess: false,
            canViewDashboardSavings: true,
            canViewDashboardPlans: false,
        });
        const planOnly = buildHeaderConfig({
            ...baseArgs(),
            roleId: ROLE.SUPERADMIN,
            canOpenUsersPage: true,
            canViewDashboardProcess: false,
            canViewDashboardSavings: false,
            canViewDashboardPlans: true,
        });
        expect(tabKeys(processOnly)).toEqual(['dashboard', 'requests', 'users']);
        expect(tabKeys(savingsOnly)).toEqual(['savings', 'requests', 'users']);
        expect(tabKeys(planOnly)).toEqual(['plan', 'requests', 'users']);
    });
    it('hides dashboard tabs for economist without dashboard permissions', () => {
        const config = buildHeaderConfig({
            ...baseArgs(),
            roleId: ROLE.ECONOMIST,
            canOpenUsersPage: true,
            canViewDashboardProcess: false,
            canViewDashboardSavings: false,
            canViewDashboardPlans: false,
        });
        expect(tabKeys(config)).toEqual(['requests', 'economists']);
        expect(tabKeys(config)).not.toContain('dashboard');
        expect(mobileKeys(config)).not.toContain('dashboard');
        expect(mobileKeys(config)).toContain('employees');
    });
    it('shows plan dashboard section for economist with plans permission', () => {
        const config = buildHeaderConfig({
            ...baseArgs(),
            roleId: ROLE.ECONOMIST,
            canOpenUsersPage: true,
            canViewDashboardProcess: false,
            canViewDashboardSavings: false,
            canViewDashboardPlans: true,
        });
        expect(tabKeys(config)).toEqual(['plan', 'requests', 'economists']);
        expect(mobileKeys(config)).toContain('dashboard');
    });
    it('shows process and savings dashboard tabs for economist with module statistics permissions', () => {
        const config = buildHeaderConfig({
            ...baseArgs(),
            roleId: ROLE.ECONOMIST,
            canOpenUsersPage: true,
            canOpenContractorsPage: true,
            canViewDashboardProcess: true,
            canViewDashboardSavings: true,
            canViewDashboardPlans: true,
        });
        expect(tabKeys(config)).toEqual(['dashboard', 'savings', 'plan', 'requests', 'economists', 'contractors']);
        expect(mobileKeys(config)).toContain('dashboard');
        expect(mobileKeys(config)).toContain('employees');
        expect(mobileKeys(config)).not.toContain('contractors');
        const dashboardNav = config.mobileNavItems?.find((item) => item.key === 'dashboard');
        expect(dashboardNav?.children?.map((child) => child.key)).toEqual(expect.arrayContaining(['dashboard-process', 'dashboard-savings', 'dashboard-plan']));
        const moreNav = config.mobileNavItems?.find((item) => item.key === 'more');
        expect(moreNav?.children?.map((child) => child.key)).toEqual(expect.arrayContaining(['contractors']));
    });
    it('highlights hierarchy tab for project manager on hierarchy page', () => {
        const config = buildHeaderConfig({
            ...baseArgs(),
            roleId: ROLE.PROJECT_MANAGER,
            pathname: '/admin/hierarchy',
            canOpenUsersPage: true,
            canOpenHierarchyPage: true,
            canViewDashboardProcess: true,
        });
        expect(tabKeys(config)).toEqual(['dashboard', 'requests', 'employees', 'hierarchy']);
        expect(config.activeTab).toBe('hierarchy');
    });
    it('highlights hierarchy tab for economist on hierarchy page', () => {
        const config = buildHeaderConfig({
            ...baseArgs(),
            roleId: ROLE.ECONOMIST,
            pathname: '/admin/hierarchy',
            canOpenUsersPage: true,
            canOpenHierarchyPage: true,
            canViewDashboardPlans: true,
        });
        expect(tabKeys(config)).toEqual(['plan', 'requests', 'economists', 'hierarchy']);
        expect(config.activeTab).toBe('hierarchy');
    });
    it('hides admin section when users permission is missing', () => {
        const config = buildHeaderConfig({
            ...baseArgs(),
            roleId: ROLE.ECONOMIST,
            canOpenUsersPage: false,
        });
        expect(tabKeys(config)).toEqual([]);
        expect(mobileKeys(config)).not.toContain('economists');
        expect(mobileKeys(config)).not.toContain('employees');
    });
    it('shows contractors as a top-level mobile item for project manager navigation', () => {
        const config = buildHeaderConfig({
            ...baseArgs(),
            roleId: ROLE.PROJECT_MANAGER,
            canOpenUsersPage: true,
            canOpenContractorsPage: true,
            canManageNormativeFiles: true,
            canViewDashboardProcess: true,
            canViewDashboardSavings: true,
            canViewDashboardPlans: true,
        });
        expect(mobileKeys(config)).toEqual(['dashboard', 'requests', 'employees', 'more']);
        const moreNav = config.mobileNavItems?.find((item) => item.key === 'more');
        expect(moreNav?.children?.map((child) => child.key)).toEqual(expect.arrayContaining(['contractors', 'normative']));
    });
    it('shows a separate contractors tab for economist on the contractors page', () => {
        const config = buildHeaderConfig({
            ...baseArgs(),
            roleId: ROLE.ECONOMIST,
            pathname: '/contractors',
            canOpenUsersPage: true,
            canOpenContractorsPage: true,
            canViewDashboardProcess: true,
            canViewDashboardSavings: true,
            canViewDashboardPlans: true,
        });
        expect(tabKeys(config)).toEqual(['dashboard', 'savings', 'plan', 'requests', 'economists', 'contractors']);
        expect(config.activeTab).toBe('contractors');
        expect(mobileKeys(config)).toContain('dashboard');
        expect(mobileKeys(config)).toContain('employees');
        expect(mobileKeys(config)).toContain('more');
    });
    it('shows only contractors navigation for security officer', () => {
        const config = buildHeaderConfig({
            ...baseArgs(),
            roleId: ROLE.SECURITY_OFFICER,
            pathname: '/contractors',
            canOpenContractorsPage: true,
        });
        expect(tabKeys(config)).toEqual(['contractors']);
        expect(config.activeTab).toBe('contractors');
        expect(mobileKeys(config)).toEqual(['contractors', 'more']);
    });
    it('shows only users tab for admin', () => {
        const config = buildHeaderConfig({
            ...baseArgs(),
            roleId: ROLE.ADMIN,
            pathname: '/admin',
            canOpenUsersPage: true,
        });
        expect(tabKeys(config)).toEqual(['users']);
        expect(config.activeTab).toBe('users');
        const usersNav = config.mobileNavItems?.find((item) => item.key === 'users');
        expect(usersNav?.label).toBe('Пользователи');
        expect(usersNav?.children).toBeUndefined();
    });
    it('shows hierarchy navigation for admin when units.read is granted', () => {
        const config = buildHeaderConfig({
            ...baseArgs(),
            roleId: ROLE.ADMIN,
            pathname: '/admin/hierarchy',
            canOpenHierarchyPage: true,
        });
        expect(tabKeys(config)).toEqual(['hierarchy']);
        expect(config.activeTab).toBe('hierarchy');
        expect(mobileKeys(config)).toEqual(['hierarchy', 'more']);
    });
    it('shows only requests section for operator', () => {
        const config = buildHeaderConfig({
            ...baseArgs(),
            roleId: ROLE.OPERATOR,
            pathname: '/requests',
        });
        expect(tabKeys(config)).toEqual(['requests']);
        expect(mobileKeys(config)).toContain('requests');
        expect(tabKeys(config)).not.toEqual(expect.arrayContaining(['dashboard', 'users', 'offers', 'chat']));
    });
    it('keeps request tabs on the request details page without a back action', () => {
        const config = buildHeaderConfig({
            ...baseArgs(),
            roleId: ROLE.ECONOMIST,
            pathname: '/requests/er',
            canOpenUsersPage: true,
            canViewDashboardProcess: true,
            canViewDashboardSavings: true,
            canViewDashboardPlans: true,
        });
        expect(tabKeys(config)).toEqual(['dashboard', 'savings', 'plan', 'requests', 'economists']);
        expect(config.activeTab).toBe('requests');
        expect(config.backAction).toBeUndefined();
    });
    it('does not highlight requests tab on normative files page', () => {
        const config = buildHeaderConfig({
            ...baseArgs(),
            roleId: ROLE.LEAD_ECONOMIST,
            pathname: '/normative-files',
            canManageNormativeFiles: true,
            canOpenUsersPage: true,
            canOpenContractorsPage: true,
            canViewDashboardProcess: true,
        });
        expect(config.activeTab).toBe('normative');
        expect(config.normativeFilesActive).toBe(true);
        expect(config.tabs.some((tab) => tab.value === config.activeTab)).toBe(false);
    });
});
