import { expect, test, type Page } from '@playwright/test';

const fixture = async (page: Page, creator: number, emailEnabled: boolean, canCreate = true) => {
  const submissions: Record<string, unknown>[] = [];
  let release!: () => void;
  const pending = new Promise<void>(resolve => { release = resolve; });
  await page.route('**/api/**', async route => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    let body: unknown = { data: { items: [], total: 0, unread_count: 0 } };
    let status = 200;
    if (path === '/api/v1/auth/csrf') body = { csrf_token: 'fixture-csrf' };
    else if (path === '/api/v1/auth/session') body = { data: {
      user_id: `fixture-${creator}`, login: `fixture-${creator}`, role_id: creator, role: 'staff', status: 'active',
      business_access: true, email_enabled: emailEnabled,
      permissions: ['users.read', 'contractors.read', 'contractors.manual.create', 'units.read', ...(canCreate ? ['users.create'] : [])],
    } };
    else if (path === '/api/v1/units/tree') body = { data: { items: [{ unit_id: 10, name: 'Учебный отдел', id_parent: null, is_active: true, members: [], children: [], actions: {} }] } };
    else if (path === '/api/v1/users/register' && request.method() === 'POST') {
      const payload = request.postDataJSON();
      submissions.push(payload);
      if (submissions.length === 1) { status = 503; body = { detail: 'Не удалось создать сотрудника' }; }
      else { await pending; body = { data: { user_id: 'fixture-created', role_id: payload.role_id, status: 'active', visible_to_creator: true } }; }
    }
    else if (path.startsWith('/api/v1/ws/')) { status = 403; body = {}; }
    else if (request.method() !== 'GET') throw Error(`Unexpected mutation: ${request.method()} ${path}`);
    await route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
  });
  return { submissions, release };
};

const dialogFor = (page: Page) => page.getByRole('dialog', { name: 'Добавить сотрудника', exact: true });

for (const creator of [1, 2, 5]) for (const emailEnabled of [false, true]) {
  test(`creates staff with common dialog, creator ${creator}, mail ${emailEnabled}`, async ({ page }, testInfo) => {
    const state = await fixture(page, creator, emailEnabled);
    await page.goto('/admin?users_tab=economists&create=1');
    const dialog = dialogFor(page);
    await expect(dialog).toBeVisible();
    if (creator !== 1) {
      await dialog.getByRole('combobox', { name: /^Роль сотрудника/ }).click();
      await expect(page.getByRole('option', { name: 'Оператор', exact: true })).toHaveCount(0);
      await page.getByRole('option', { name: 'Экономист', exact: true }).click();
    }
    await expect(dialog.locator('.MuiDialogTitle-root')).toHaveCSS('font-size', '20px');
    expect((await dialog.boundingBox())!.width).toBe(testInfo.project.name === 'mobile' ? 366 : 900);
    const login = dialog.getByRole('textbox', { name: /^Логин/ });
    await expect(login).toHaveCSS('font-size', '14px');
    expect(await login.locator('..').evaluate(element => element.getBoundingClientRect().height)).toBe(testInfo.project.name === 'mobile' ? 44 : 40);
    const footer = dialog.locator('.MuiDialogActions-root');
    const position = (await footer.boundingBox())!.y;
    await dialog.locator('.MuiDialogContent-root').evaluate(element => { element.scrollTop = element.scrollHeight; });
    expect((await footer.boundingBox())!.y).toBe(position);
    const create = footer.getByRole('button', { name: 'Добавить сотрудника', exact: true });
    await create.click();
    await expect(dialog.getByText('Минимум 3 символа')).toBeVisible();
    expect(state.submissions).toHaveLength(0);
    await login.fill('training-user');
    if (!emailEnabled) {
      await dialog.getByLabel(/^Пароль/).fill('test-only-password-123');
      await dialog.getByLabel(/^Повтор пароля/).fill('test-only-password-123');
    } else await expect(dialog.getByLabel(/^Пароль/)).toHaveCount(0);
    await dialog.getByRole('textbox', { name: /^E-mail/ }).fill('training@example.invalid');
    const details = dialog.getByRole('button', { name: /Дополнительные сведения/ });
    await expect(details).toHaveAttribute('aria-expanded', 'false');
    await details.focus(); await page.keyboard.press('Enter');
    await dialog.getByRole('textbox', { name: 'ФИО', exact: true }).fill('Тестовый сотрудник');
    const phone = dialog.getByRole('textbox', { name: 'Телефон', exact: true });
    await phone.fill('123');
    await expect(dialog.getByText('Некорректный формат телефона')).toBeVisible();
    await details.click();
    await expect(details).toHaveAttribute('aria-expanded', 'true');
    await phone.fill('+79001234567');
    await expect(details).toHaveAttribute('aria-expanded', 'true');
    await details.click(); await details.click();
    await expect(phone).toHaveValue('+7 (900) 123-45-67');
    const unit = dialog.getByRole('combobox', { name: 'Объединение', exact: true });
    await unit.click(); await page.getByRole('option', { name: 'Учебный отдел', exact: true }).click();
    await page.screenshot({ path: testInfo.outputPath(`staff-${creator}-${emailEnabled}.png`), animations: 'disabled' });
    await create.click();
    await expect(page.getByText('Не удалось создать сотрудника', { exact: true })).toBeVisible();
    await expect(create).toBeEnabled();
    await expect(login).toHaveValue('training-user');
    await create.click();
    await expect.poll(() => state.submissions.length).toBe(2);
    await expect(footer.getByRole('button', { name: 'Отмена', exact: true })).toBeDisabled();
    await page.keyboard.press('Escape'); await expect(dialog).toBeVisible();
    expect(state.submissions[1]).toEqual({ login: 'training-user', role_id: 6, mail: 'training@example.invalid',
      full_name: 'Тестовый сотрудник', phone: '+7 (900) 123-45-67', unit_id: 10,
      ...(!emailEnabled ? { password: 'test-only-password-123', password_confirmation: 'test-only-password-123' } : {}),
    });
    state.release();
    await expect(dialog).not.toBeVisible();
  });
}

test('uses the same creation frame for every staff role and keeps the operator restriction', async ({ page }, testInfo) => {
  await fixture(page, 1, false);
  for (const [tab, role] of [['admins', 'Администратор'], ['security_officers', 'Служба безопасности'], ['project_managers', 'Руководитель проекта'], ['lead_economists', 'Ведущий экономист'], ['economists', 'Экономист'], ['operators', 'Оператор']]) {
    await page.goto(`/admin?users_tab=${tab}&create=1`);
    const dialog = dialogFor(page);
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole('combobox', { name: /^Роль сотрудника/ })).toHaveText(role);
    expect((await dialog.boundingBox())!.width).toBe(testInfo.project.name === 'mobile' ? 366 : 900);
    await expect(dialog.getByRole('textbox', { name: /^Логин/ })).toHaveCSS('font-size', '14px');
    await page.keyboard.press('Escape'); await expect(dialog).not.toBeVisible();
  }
});

test('does not open staff creation without the create permission', async ({ page }) => {
  await fixture(page, 2, false, false);
  await page.goto('/admin?users_tab=economists&create=1');
  await expect(page.getByText('Список сотрудников пока пуст.', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Добавить сотрудника', exact: true })).toHaveCount(0);
  await expect(dialogFor(page)).not.toBeVisible();
});
