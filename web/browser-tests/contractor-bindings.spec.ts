import { expect, test, type Page } from '@playwright/test';

const fixture = async (page: Page, canManage = true, roleId = 6) => {
  let bound = false;
  let reads = 0;
  let catalogReads = 0;
  const writes: unknown[] = [];
  const binding = () => ({ contractor_user_id: 'fixture-company', can_manage: true,
    items: [{ unit_id: 10, unit_name: 'Учебное подразделение', is_bound: bound, can_manage: true }] });
  await page.route('**/api/**', async route => {
    const request = route.request();
    const url = new URL(request.url());
    let status = 200;
    let body: unknown = { data: { items: [], unread_count: 0, total: 0 } };
    if (url.pathname === '/api/v1/auth/csrf') body = { csrf_token: 'fixture-csrf' };
    else if (url.pathname === '/api/v1/auth/session') body = { data: {
      user_id: 'fixture-staff', login: 'fixture-staff', role_id: roleId, role: 'staff', status: 'active',
      business_access: true, email_enabled: false,
      permissions: [...(roleId === 2 ? [] : ['contractors.read']), 'users.read', 'contractors.manual.create', ...(canManage ? ['contractors.units.manage'] : [])],
    } };
    else if (url.pathname === '/api/v1/contractors' || url.pathname === '/api/v1/users') {
      const catalog = url.searchParams.get('for_unit_bindings') === 'true';
      if (catalog) catalogReads++; else reads++;
      body = { data: { total: 1, items: [{ user_id: 'fixture-company', role_id: 3, status: 'active',
        company_name: 'Учебная компания', full_name: 'Учебный контакт',
        root_unit_bindings: binding(), actions: { can_manage_manual_contractor: true },
      }] } };
    }
    else if (url.pathname === '/api/v1/contractors/fixture-company/root-units' && request.method() === 'PUT') {
      writes.push(request.postDataJSON());
      if (writes.length === 1) { status = 503; body = { detail: 'Не удалось сохранить привязки' }; }
      else { bound = true; body = { data: binding() }; }
    }
    else if (url.pathname.startsWith('/api/v1/ws/')) status = 403;
    else if (request.method() !== 'GET') throw Error(`Unexpected mutation: ${request.method()} ${url.pathname}`);
    await route.fulfill({ status, json: body });
  });
  return { writes, reads: () => reads, catalogReads: () => catalogReads };
};

for (const roleId of [1, 2]) {
  test(`role ${roleId} opens quick bindings from the admin contractor category and saves`, async ({ page }, info) => {
    const state = await fixture(page, true, roleId);
    await page.goto('/admin?users_tab=contractors');
    const quick = page.getByRole('button', { name: 'Привязать контрагентов к подразделению', exact: true });
    await expect(quick).toBeVisible();
    expect(state.catalogReads()).toBe(0);
    await page.getByRole('button', { name: 'Редактировать', exact: true }).click();
    await expect(quick).toBeDisabled();
    await page.getByRole('button', { name: 'Отменить', exact: true }).click();
    await quick.focus();
    await page.keyboard.press('Enter');
    const dialog = page.getByRole('dialog', { name: 'Контрагенты и подразделения', exact: true });
    const checkbox = dialog.getByRole('checkbox', { name: 'Учебное подразделение', exact: true });
    await expect(checkbox).toBeVisible();
    await checkbox.check();
    const save = dialog.getByRole('button', { name: 'Сохранить', exact: true });
    await save.click();
    await expect.poll(() => state.writes.length).toBe(1);
    await expect(save).toBeEnabled();
    const previousReads = state.reads();
    await save.click();
    await expect.poll(() => state.writes.length).toBe(2);
    await expect(save).toBeDisabled();
    await expect.poll(state.reads).toBeGreaterThan(previousReads);
    expect(state.writes[1]).toEqual({ root_unit_ids: [10] });
    await page.screenshot({ path: info.outputPath(`admin-${roleId}-bindings.png`), animations: 'disabled' });
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await expect(quick).toBeFocused();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  });

  test(`role ${roleId} has no quick binding action without permission`, async ({ page }) => {
    const state = await fixture(page, false, roleId);
    await page.goto('/admin?users_tab=contractors');
    await expect(page.getByRole('main').getByRole('combobox', { name: 'Категория пользователей', exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Привязать контрагентов к подразделению', exact: true })).toHaveCount(0);
    expect(state.catalogReads()).toBe(0);
  });
}

test('matches toolbar sizes and opens the hierarchy binding dialog with save and retry', async ({ page }, testInfo) => {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  const state = await fixture(page);
  await page.goto('/contractors');
  const edit = page.getByRole('button', { name: 'Редактировать', exact: true });
  const quick = page.getByRole('button', { name: 'Привязать контрагентов к подразделению', exact: true });
  const add = page.getByRole('button', { name: 'Добавить контрагента', exact: true });
  await expect(edit).toBeVisible();
  await expect(quick).toBeVisible();
  expect(state.catalogReads()).toBe(0);
  for (const button of [edit, quick, add]) {
    await expect(button).toHaveCSS('height', '44px');
  }
  for (const button of [edit, quick, add]) await expect(button).toHaveCSS('font-size', '14px');
  const viewToggle = page.getByRole('button', { name: 'Режим таблицы', exact: true });
  await expect(viewToggle.locator('..')).toHaveCSS('padding', '4px');
  await expect(viewToggle.locator('..')).toHaveCSS('border-top-width', '1px');
  await expect(viewToggle).toHaveCSS('border-top-left-radius', '8px');
  const boxes = await Promise.all([edit, quick, add, page.getByRole('button', { name: 'Режим таблицы', exact: true }),
    page.getByRole('button', { name: 'Режим карточек', exact: true })].map(button => button.boundingBox()));
  boxes.forEach((box, i) => boxes.slice(i + 1).forEach(other => {
    expect(box && other && box.x < other.x + other.width && box.x + box.width > other.x
      && box.y < other.y + other.height && box.y + box.height > other.y).toBe(false);
  }));
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: testInfo.outputPath('contractors-toolbar.png'), animations: 'disabled' });
  await edit.click();
  await expect(quick).toBeDisabled();
  await page.getByRole('button', { name: 'Отменить', exact: true }).click();
  await quick.focus();
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog', { name: 'Контрагенты и подразделения', exact: true });
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText('После сохранения обновится состав контрагентов подразделения');
  const checkbox = dialog.getByRole('checkbox', { name: 'Учебное подразделение', exact: true });
  await expect(checkbox).not.toBeChecked();
  const save = dialog.getByRole('button', { name: 'Сохранить', exact: true });
  await expect(save).toBeDisabled();
  await expect(dialog.getByRole('button', { name: 'Сохранить всё', exact: true })).toHaveCSS('height', '44px');
  await expect(dialog.getByRole('button', { name: 'Закрыть', exact: true }).last()).toHaveCSS('height', '44px');
  await checkbox.check();
  await expect(dialog.getByPlaceholder('Поиск по логину, ФИО, компании, e-mail')).toBeDisabled();
  await page.screenshot({ path: testInfo.outputPath('contractor-bindings.png'), animations: 'disabled' });
  await save.click();
  await expect(save).toBeEnabled();
  await expect.poll(() => state.writes.length).toBe(1);
  await expect(checkbox).toBeChecked();
  const previousReads = state.reads();
  await save.click();
  await expect.poll(() => state.writes.length).toBe(2);
  await expect.poll(state.reads).toBeGreaterThan(previousReads);
  expect(state.writes[1]).toEqual({ root_unit_ids: [10] });
  await expect(save).toBeDisabled();
  await page.keyboard.press('Escape');
  await expect(dialog).not.toBeVisible();
  await expect(quick).toBeFocused();
  await page.getByRole('button', { name: 'Режим карточек', exact: true }).click();
  await expect(quick).toBeEnabled();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  expect(errors).toEqual([]);
});

test('hides the binding shortcut without its permission', async ({ page }) => {
  const state = await fixture(page, false);
  await page.goto('/contractors');
  await expect(page.getByRole('button', { name: 'Редактировать', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Привязать контрагентов к подразделению', exact: true })).toHaveCount(0);
  expect(state.catalogReads()).toBe(0);
});

test('keeps search and all actions in one desktop header row', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop');
  await fixture(page);
  await page.goto('/contractors');
  const search = page.getByRole('textbox', { name: 'Поиск по таблице', exact: true });
  const controls = [
    page.getByRole('button', { name: 'Привязать контрагентов к подразделению', exact: true }),
    page.getByRole('button', { name: 'Редактировать', exact: true }),
    page.getByRole('button', { name: 'Добавить контрагента', exact: true }),
    page.getByRole('button', { name: 'Режим таблицы', exact: true }),
    page.getByRole('button', { name: 'Режим карточек', exact: true }),
    page.getByRole('button').filter({ has: page.locator('[data-testid="SettingsOutlinedIcon"]') }),
  ];
  for (const width of [1617, 1440, 1294, 1024, 768]) {
    await page.setViewportSize({ width, height: 1000 });
    await expect.poll(async () => {
      const searchBox = await search.boundingBox();
      const boxes = await Promise.all(controls.map(control => control.boundingBox()));
      return Boolean(searchBox && boxes.every(box => box && Math.abs(box.y + box.height / 2 - searchBox.y - searchBox.height / 2) <= 1));
    }).toBe(true);
    const mainBox = (await page.getByRole('main').boundingBox())!;
    for (const control of controls) {
      const box = (await control.boundingBox())!;
      expect(box.x).toBeGreaterThanOrEqual(mainBox.x);
      expect(box.x + box.width).toBeLessThanOrEqual(mainBox.x + mainBox.width);
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.screenshot({ path: testInfo.outputPath(`contractors-header-${width}.png`), animations: 'disabled' });
    await page.getByRole('button', { name: 'Режим карточек', exact: true }).click();
    await expect.poll(async () => {
      const searchBox = (await search.boundingBox())!;
      const main = (await page.getByRole('main').boundingBox())!;
      const boxes = await Promise.all(controls.map(control => control.boundingBox()));
      return boxes.every(box => box && Math.abs(box.y + box.height / 2 - searchBox.y - searchBox.height / 2) <= 1
        && box.x >= main.x && box.x + box.width <= main.x + main.width);
    }).toBe(true);
    await page.screenshot({ path: testInfo.outputPath(`contractors-header-cards-${width}.png`), animations: 'disabled' });
    await page.getByRole('button', { name: 'Режим таблицы', exact: true }).click();
  }
});
