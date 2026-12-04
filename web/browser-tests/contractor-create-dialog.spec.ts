import { expect, test, type Page } from '@playwright/test';

const fixture = async (page: Page, roleId: number, canCreate = true) => {
  const submissions: Record<string, unknown>[] = [];
  let lists = 0;
  let release!: () => void;
  const pending = new Promise<void>(resolve => { release = resolve; });
  await page.route('**/api/**', async route => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    let body: unknown = { data: { items: [], total: 0, unread_count: 0 } };
    let status = 200;
    if (path === '/api/v1/auth/csrf') body = { csrf_token: 'fixture-csrf' };
    else if (path === '/api/v1/auth/session') body = { data: {
      user_id: `fixture-${roleId}`, login: `fixture-${roleId}`, role_id: roleId, role: 'staff', status: 'active',
      business_access: true, email_enabled: false,
      permissions: ['contractors.read', ...(roleId !== 6 ? ['users.read', 'users.create'] : []), ...(canCreate ? ['contractors.manual.create'] : [])],
    } };
    else if (path === '/api/v1/contractors') { lists++; body = { data: { items: [], total: 0 } }; }
    else if (path === '/api/v1/users/manual-contractor' && request.method() === 'POST') {
      submissions.push(request.postDataJSON());
      if (submissions.length === 1) { status = 503; body = { detail: 'Не удалось создать контрагента' }; }
      else { await pending; body = { data: { user_id: 'fixture-created', outcome: 'created' } }; }
    }
    else if (path.startsWith('/api/v1/ws/')) { status = 403; body = {}; }
    else if (request.method() !== 'GET') throw Error(`Unexpected mutation: ${request.method()} ${path}`);
    await route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
  });
  return { submissions, lists: () => lists, release };
};

const routeFor = (role: number) => role === 6 ? '/contractors' : '/admin?users_tab=contractors';

for (const role of [6, 2, 1]) {
  test(`uses the shared contractor form, validates and retries creation for role ${role}`, async ({ page }, testInfo) => {
    const state = await fixture(page, role);
    await page.goto(routeFor(role));
    await page.getByRole('button', { name: 'Добавить контрагента', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'Добавить контрагента', exact: true });
    const create = dialog.getByRole('button', { name: 'Добавить контрагента', exact: true });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole('combobox')).toHaveCount(0);
    await expect(dialog.getByRole('textbox', { name: /^Логин/ })).toHaveCount(0);
    await expect(dialog.locator('.MuiDialogTitle-root')).toHaveCSS('font-size', '20px');
    const company = dialog.getByRole('textbox', { name: /^Наименование компании/ });
    await expect(company).toHaveCSS('font-size', '14px');
    expect((await dialog.boundingBox())!.width).toBe(testInfo.project.name === 'mobile' ? 366 : 900);
    await page.screenshot({ path: testInfo.outputPath(`contractor-create-${role}.png`), animations: 'disabled' });
    await create.click();
    await expect(dialog.getByText('Укажите наименование компании')).toBeVisible();
    expect(state.submissions).toHaveLength(0);
    await company.fill('Учебная компания');
    await dialog.getByRole('textbox', { name: /^ИНН/ }).fill('1234567890');
    await dialog.getByRole('textbox', { name: /^Телефон компании/ }).fill('+79001234567');
    await dialog.getByRole('textbox', { name: 'E-mail компании', exact: true }).fill('fixture@example.invalid');
    const details = dialog.getByRole('button', { name: /Дополнительные сведения/ });
    await expect(details).toHaveAttribute('aria-expanded', 'false');
    await details.focus(); await page.keyboard.press('Enter');
    await dialog.getByRole('textbox', { name: 'Адрес', exact: true }).fill('Учебный адрес');
    await dialog.getByRole('textbox', { name: 'Примечание', exact: true }).fill('Учебное примечание');
    await details.click(); await details.click();
    await expect(dialog.getByRole('textbox', { name: 'Адрес', exact: true })).toHaveValue('Учебный адрес');
    await expect(dialog.getByText('Совпадений не найдено.')).toBeVisible();
    await create.click();
    await expect(dialog.getByRole('alert')).toHaveText('Не удалось создать контрагента');
    await expect(create).toBeEnabled();
    await expect(company).toHaveValue('Учебная компания');
    const previousLists = state.lists();
    await create.click();
    await expect.poll(() => state.submissions.length).toBe(2);
    await expect(dialog.getByRole('button', { name: 'Отмена', exact: true })).toBeDisabled();
    await page.keyboard.press('Escape');
    await expect(dialog).toBeVisible();
    expect(state.submissions[1]).toEqual({ company_name: 'Учебная компания', inn: '1234567890',
      company_phone: '+7 (900) 123-45-67', company_mail: 'fixture@example.invalid', address: 'Учебный адрес', note: 'Учебное примечание' });
    state.release();
    await expect(dialog).not.toBeVisible();
    await expect.poll(state.lists).toBeGreaterThan(previousLists);
  });
}

for (const role of [6, 2]) {
  test(`hides contractor creation without its permission for role ${role}`, async ({ page }) => {
    await fixture(page, role, false);
    await page.goto(routeFor(role));
    await expect(page.getByText(role === 6 ? 'Контрагенты не найдены' : 'Список пользователей пока пуст.', { exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Добавить контрагента', exact: true })).toHaveCount(0);
    await expect(page.getByRole('dialog', { name: 'Добавить контрагента', exact: true })).toHaveCount(0);
  });
}
