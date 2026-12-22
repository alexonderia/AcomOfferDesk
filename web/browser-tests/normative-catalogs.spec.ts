import { expect, test } from '@playwright/test';

test('department catalog selection, upload and legacy allocation work on desktop and mobile', async ({ page }, testInfo) => {
  const uploads: number[] = [];
  const assignments: number[] = [];
  let legacyUnit: number | null = null;
  await page.route('**/api/**', async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const path = url.pathname;
    let body: unknown = { data: { items: [], total: 0 } };
    if (path === '/api/v1/auth/csrf') body = { csrf_token: 'isolated-fixture' };
    else if (path === '/api/v1/auth/session') body = { data: {
      user_id: 'training-admin', login: 'training-admin', role_id: 1, role: 'superadmin', status: 'active',
      business_access: true, email_enabled: false, permissions: ['normative_files.manage'],
    } };
    else if (path === '/api/v1/normative-files/catalogs') body = { data: { items: [
      { unit_id: 10, name: 'Закупки', can_create: true }, { unit_id: 20, name: 'Проект', can_create: true },
    ] } };
    else if (path === '/api/v1/normative-files/2/department') {
      legacyUnit = request.postDataJSON().unit_id;
      assignments.push(legacyUnit!);
      body = { data: {} };
    } else if (path === '/api/v1/normative-files') {
      if (request.method() === 'POST') {
        uploads.push(Number(url.searchParams.get('unit_id')));
        body = { data: { normative_id: 3, file_id: 13 } };
      } else body = { data: { items: [
        { id: 1, file_id: 11, unit_id: 10, unit_name: 'Закупки', original_name: 'Регламент.pdf', status: 'actual',
          created_at: '', download_url: '/files/11',
          actions: { can_download: true, can_replace: true, can_update_status: true, can_assign_department: false } },
        { id: 2, file_id: 12, unit_id: legacyUnit, unit_name: legacyUnit ? 'Проект' : null,
          original_name: 'Прежний документ.pdf', status: 'actual', created_at: '', download_url: '/files/12',
          actions: { can_download: true, can_replace: true, can_update_status: true, can_assign_department: legacyUnit === null } },
      ] } };
    }
    await route.fulfill({ status: path.includes('/ws/') ? 403 : 200, contentType: 'application/json', body: JSON.stringify(body) });
  });
  await page.goto('/normative-files');
  await expect(page.getByText('Прежний документ.pdf', { exact: true })).toBeVisible();
  await expect(page.getByRole('combobox', { name: 'Каталог подразделения' })).toHaveCount(0);
  const filter = page.getByRole('button', { name: 'Фильтр: Подразделение', exact: true });
  await filter.focus();
  await filter.press('Enter');
  await page.getByRole('checkbox', { name: 'Закупки', exact: true }).check();
  await page.keyboard.press('Escape');
  await expect(page.getByText('Прежний документ.pdf', { exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: 'Добавить документ' }).click();
  const upload = page.getByRole('dialog', { name: 'Загрузка нормативного документа', exact: true });
  const department = upload.getByRole('combobox', { name: 'Подразделение', exact: true });
  await expect(department).toBeEnabled();
  await expect(upload.getByRole('button', { name: 'Загрузить документ', exact: true })).toBeDisabled();
  await department.focus();
  await department.press('ArrowDown');
  await page.getByRole('option', { name: 'Проект', exact: true }).press('Enter');
  await upload.locator('input[type=file]').setInputFiles({ name: 'Новый.pdf', mimeType: 'application/pdf', buffer: Buffer.from('isolated fixture') });
  await expect(upload).toHaveCSS('opacity', '1');
  await page.screenshot({ path: testInfo.outputPath('normative-upload.png'), fullPage: true, animations: 'disabled' });
  await upload.getByRole('button', { name: 'Загрузить документ', exact: true }).click();
  await expect.poll(() => uploads).toEqual([20]);
  await expect(upload).toHaveCount(0);
  const assign = page.getByRole('button', { name: 'Подразделение документа: Прежний документ.pdf' });
  await assign.focus();
  await assign.press('Enter');
  await page.getByRole('radio', { name: 'Проект', exact: true }).check();
  await expect(page.getByRole('radio', { name: 'Закупки', exact: true })).not.toBeChecked();
  await page.getByRole('button', { name: 'Сохранить', exact: true }).focus();
  await page.keyboard.press('Enter');
  await expect.poll(() => assignments).toEqual([20]);
  await expect(assign).toHaveText('Проект');
  await assign.click();
  await expect(page.getByRole('radio', { name: 'Проект', exact: true })).toBeChecked();
  await expect(page.getByRole('radio', { name: 'Закупки', exact: true })).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Сохранить', exact: true })).toHaveCount(0);
  await page.keyboard.press('Escape');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
  await page.screenshot({ path: testInfo.outputPath('normative-catalogs.png'), fullPage: true });
});

test('granted normative manager moves one document between own catalogs', async ({ page }, testInfo) => {
  let unitId = 10;
  const writes: number[] = [];
  await page.route('**/api/**', async route => {
    const path = new URL(route.request().url()).pathname;
    let body: unknown = { data: { items: [], total: 0 } };
    if (path === '/api/v1/auth/csrf') body = { csrf_token: 'isolated-fixture' };
    else if (path === '/api/v1/auth/session') body = { data: {
      user_id: 'training-manager', login: 'training-manager', role_id: 6, role: 'economist', status: 'active',
      business_access: true, email_enabled: false, permissions: ['normative_files.manage'],
    } };
    else if (path === '/api/v1/normative-files/catalogs') body = { data: { items: [
      { unit_id: 10, name: 'Закупки', can_create: true }, { unit_id: 20, name: 'Проект', can_create: true },
    ] } };
    else if (path === '/api/v1/normative-files/1/department') {
      unitId = route.request().postDataJSON().unit_id;
      writes.push(unitId);
    } else if (path === '/api/v1/normative-files') body = { data: { items: [{
      id: 1, file_id: 11, unit_id: unitId, unit_name: unitId === 10 ? 'Закупки' : 'Проект',
      original_name: 'Переносимый норматив.pdf', status: 'actual', created_at: '', download_url: '/files/11',
      actions: { can_download: true, can_replace: false, can_update_status: false, can_assign_department: true },
    }] } };
    await route.fulfill({ status: path.includes('/ws/') ? 403 : 200, json: body });
  });
  await page.goto('/normative-files');
  const assign = page.getByRole('button', { name: 'Подразделение документа: Переносимый норматив.pdf' });
  await assign.click();
  const current = page.getByRole('radio', { name: 'Закупки', exact: true });
  await expect(current).toBeChecked();
  await current.focus();
  await current.press('ArrowDown');
  await expect(page.getByRole('radio', { name: 'Проект', exact: true })).toBeChecked();
  await expect(current).not.toBeChecked();
  await expect(page.locator('.MuiPopover-paper')).toHaveCSS('opacity', '1');
  await expect(page.getByRole('button', { name: 'Сохранить', exact: true })).toBeEnabled();
  await page.screenshot({ path: testInfo.outputPath('normative-distribution.png'), fullPage: true, animations: 'disabled' });
  await page.getByRole('button', { name: 'Сохранить', exact: true }).click();
  await expect.poll(() => writes).toEqual([20]);
  await expect(assign).toHaveText('Проект');
  const filter = page.getByRole('button', { name: 'Фильтр: Подразделение', exact: true });
  await filter.click();
  await page.getByRole('checkbox', { name: 'Закупки', exact: true }).check();
  await page.keyboard.press('Escape');
  await expect(page.getByText('Переносимый норматив.pdf', { exact: true })).toHaveCount(0);
  await filter.click();
  await page.getByRole('checkbox', { name: 'Закупки', exact: true }).uncheck();
  await page.getByRole('checkbox', { name: 'Проект', exact: true }).check();
  await page.keyboard.press('Escape');
  await expect(page.getByText('Переносимый норматив.pdf', { exact: true })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
});

test('operator reaches individually granted catalogs through navigation', async ({ page }, testInfo) => {
  await page.route('**/api/**', async (route) => {
    const path = new URL(route.request().url()).pathname;
    let body: unknown = { data: { items: [], total: 0, limit: 25, offset: 0 } };
    if (path === '/api/v1/auth/csrf') body = { csrf_token: 'isolated-fixture' };
    else if (path === '/api/v1/auth/session') body = { data: {
      user_id: 'training-operator', login: 'training-operator', role_id: 7, role: 'operator', status: 'active',
      business_access: true, email_enabled: false,
      permissions: ['requests.read', 'company_contacts.manage_any', 'normative_files.manage'],
    } };
    await route.fulfill({ status: path.includes('/ws/') ? 403 : 200, contentType: 'application/json', body: JSON.stringify(body) });
  });
  await page.goto('/requests');
  if (testInfo.project.name === 'mobile') {
    await page.getByRole('button', { name: 'Прочее', exact: true }).click();
    await page.getByRole('button', { name: 'Контрагенты', exact: true }).click();
  } else {
    await page.getByRole('link', { name: 'Контрагенты', exact: true }).click();
  }
  await expect(page).toHaveURL(/\/contractors$/);
  if (testInfo.project.name === 'mobile') await page.getByRole('button', { name: 'Прочее', exact: true }).click();
  await page.getByRole('button', { name: 'Нормативные документы', exact: true }).click();
  await expect(page).toHaveURL(/\/normative-files$/);
  await expect(page.getByRole('button', { name: 'Фильтр: Подразделение', exact: true })).toBeVisible();
  await expect(page.getByRole('combobox', { name: 'Каталог подразделения' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Добавить документ' })).toHaveCount(0);
});
