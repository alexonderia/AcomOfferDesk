import { expect, test } from '@playwright/test';
import { assertNoSevereConsoleErrors, getCredentialsOrSkip, gotoWithRetry, loginViaIam, logoutFromUi } from './helpers';
test('economist requests smoke @smoke', async ({ page }, testInfo) => {
    const credentials = getCredentialsOrSkip(testInfo, 'E2E_ECONOMIST');
    test.skip(!credentials, 'Missing economist credentials');
    await loginViaIam(page, credentials!);
    await assertNoSevereConsoleErrors(page, async () => {
        await gotoWithRetry(page, '/requests');
        await expect(page).toHaveURL(/\/requests/);
        await page.waitForLoadState('networkidle');
    });
    await expect(page.locator('main')).toBeVisible();
    await logoutFromUi(page);
});
test('superadmin admin-page smoke @smoke', async ({ page }, testInfo) => {
    const credentials = getCredentialsOrSkip(testInfo, 'E2E_SUPERADMIN');
    test.skip(!credentials, 'Missing superadmin credentials');
    await loginViaIam(page, credentials!);
    await gotoWithRetry(page, '/admin');
    await expect(page).toHaveURL(/\/admin/);
    await page.waitForLoadState('networkidle');
    await expect(page.locator('main')).toBeVisible();
    await logoutFromUi(page);
});
