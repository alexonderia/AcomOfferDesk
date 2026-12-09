import { expect, test } from '@playwright/test';

test('superadmin navigation keeps its items and positions between sections', async ({ page }, testInfo) => {
  await page.route('**/api/**', async (route) => {
    const path = new URL(route.request().url()).pathname;
    let body: unknown = { data: { items: [], total: 0, limit: 25, offset: 0 } };
    if (path === '/api/v1/auth/csrf') body = { csrf_token: 'isolated-menu-fixture' };
    else if (path === '/api/v1/auth/session') body = { data: {
      user_id: 'training-superadmin', login: 'training-superadmin', role_id: 1, role: 'superadmin',
      status: 'active', business_access: true, email_enabled: false,
      permissions: ['requests.read', 'users.read', 'units.read', 'feedback.read', 'company_contacts.manage_any',
        'normative_files.manage', 'dashboard.process.read', 'dashboard.savings.read', 'dashboard.plans.read'],
    } };
    await route.fulfill({ status: path.includes('/ws/') ? 403 : 200, contentType: 'application/json', body: JSON.stringify(body) });
  });

  await page.goto('/feedback');
  const mobile = testInfo.project.name === 'mobile';
  const sidebar = page.locator('aside');
  const labels = ['Состояние системы', 'Отзывы пользователей', 'Дашборд', 'Заявки', 'Пользователи', 'Иерархия', 'Нормативные документы'];
  const snapshot = async () => {
    if (mobile) {
      const more = page.getByRole('button', { name: 'Прочее', exact: true });
      await expect(more).toBeVisible();
      const bottom = more.locator('..');
      return bottom.getByRole('button').evaluateAll((buttons) => buttons.map((button) => {
        const rect = button.getBoundingClientRect();
        return { label: button.textContent?.replace(/\s+/g, ' ').trim(), x: Math.round(rect.x), y: Math.round(rect.y) };
      }));
    }
    return Promise.all(labels.map(async (label) => {
      const button = sidebar.getByRole('button', { name: label, exact: true });
      await expect(button).toBeVisible();
      const box = await button.boundingBox();
      return { label, x: Math.round(box!.x), y: Math.round(box!.y) };
    }));
  };
  const navigate = async (label: string) => {
    if (mobile && !await page.getByRole('button', { name: label, exact: true }).isVisible()) {
      await page.getByRole('button', { name: 'Прочее', exact: true }).click();
    }
    const scope = mobile ? page : sidebar;
    const button = scope.getByRole('button', { name: label, exact: true });
    await button.focus();
    await page.keyboard.press('Enter');
  };

  if (!mobile) await expect(sidebar.getByRole('button', { name: 'Заявки', exact: true })).toBeVisible();
  const before = await snapshot();
  for (const [label, path] of [['Пользователи', '/admin'], ['Нормативные документы', '/normative-files'], ['Отзывы пользователей', '/feedback']]) {
    await navigate(label);
    await expect(page).toHaveURL(new RegExp(`${path}$`));
    await expect.poll(snapshot).toEqual(before);
    if (path === '/admin') {
      await expect(page.getByRole('combobox', { name: 'Категория пользователей' }).first()).toContainText('Контрагенты');
      if (!mobile) {
        await expect(sidebar.getByRole('link', { name: 'Контрагенты', exact: true })).toHaveCount(0);
        await expect(sidebar.getByRole('link', { name: 'Отзывы пользователей', exact: true })).not.toHaveAttribute('aria-current', 'page');
      }
      await page.screenshot({ path: testInfo.outputPath('stable-contractors-menu.png'), fullPage: true, animations: 'disabled' });
    }
  }
  await page.screenshot({ path: testInfo.outputPath('stable-feedback-menu.png'), fullPage: true, animations: 'disabled' });
});
