import { expect, test } from '@playwright/test';

test('an economist does not see or load the unassigned staff block', async ({ page }) => {
  let unassignedRequests = 0;
  await page.route('**/api/**', async (route) => {
    const url = new URL(route.request().url());
    let body: unknown = { data: { items: [], total: 0 } };
    if (url.pathname === '/api/v1/auth/csrf') body = { csrf_token: 'fixture' };
    else if (url.pathname === '/api/v1/auth/session') body = { data: {
      user_id: 'economist', login: 'economist', role_id: 6, role: 'economist', status: 'active', business_access: true,
      permissions: ['units.read', 'units.members.manage', 'contractors.units.manage'],
    } };
    else if (url.pathname === '/api/v1/units/unassigned-users') unassignedRequests += 1;
    await route.fulfill({ status: url.pathname.includes('/ws/') ? 403 : 200, contentType: 'application/json', body: JSON.stringify(body) });
  });
  await page.goto('/admin/hierarchy');
  await expect(page.getByText('Вас пока не назначили ни в одно действующее подразделение.', { exact: false })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Нераспределённые сотрудники' })).toHaveCount(0);
  await expect(page.getByText('Не распределены', { exact: true })).toHaveCount(0);
  expect(unassignedRequests).toBe(0);
});

test('an operator manages contractor bindings only in the available department', async ({ page }) => {
  const actions = { can_manage_contractors: true, can_manage_members: false, can_update: false, can_create_child: false, can_delete: false };
  const root = { unit_id: 10, name: 'Мой отдел', id_parent: null, is_active: true, members: [], children: [], actions };
  const writes: Array<{ id: string; roots: number[] }> = [];
  const bindings = (id: string, bound: boolean) => ({ contractor_user_id: id, can_manage: true,
    items: [{ unit_id: 10, unit_name: 'Мой отдел', is_bound: bound, can_manage: true }] });
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.route('**/api/**', async (route) => {
    const request = route.request(), url = new URL(request.url());
    let body: unknown = { data: { items: [], total: 0 } };
    if (url.pathname === '/api/v1/auth/csrf') body = { csrf_token: 'fixture' };
    else if (url.pathname === '/api/v1/auth/session') body = { data: {
      user_id: 'operator', login: 'operator', role_id: 7, role: 'operator', status: 'active', business_access: true,
      permissions: ['units.read', 'contractors.units.manage'],
    } };
    else if (url.pathname === '/api/v1/units/tree') body = { data: { items: [root] } };
    else if (url.pathname === '/api/v1/contractors') {
      expect(url.searchParams.get('for_unit_bindings')).toBe('true');
      body = { data: { total: 2, items: [
        { user_id: 'bound', role_id: 3, company_name: 'Связанный контрагент', root_unit_bindings: bindings('bound', true) },
        { user_id: 'unbound', role_id: 3, company_name: 'Другой контрагент системы', root_unit_bindings: bindings('unbound', false) },
      ] } };
    } else if (request.method() === 'PUT' && url.pathname.endsWith('/root-units')) {
      const id = url.pathname.split('/')[4]!;
      const roots = request.postDataJSON().root_unit_ids as number[];
      writes.push({ id, roots });
      body = { data: bindings(id, roots.includes(10)) };
    }
    await route.fulfill({ status: url.pathname.includes('/ws/') ? 403 : 200, contentType: 'application/json', body: JSON.stringify(body) });
  });
  await page.goto('/admin/hierarchy');
  await page.getByRole('button', { name: 'Редактировать схему объединения Мой отдел', exact: true }).click();
  await page.getByRole('button', { name: 'Редактировать контрагентов подразделения Мой отдел', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: /Контрагенты и подразделения/ });
  const bound = dialog.getByRole('row').filter({ hasText: 'Связанный контрагент' });
  await expect(bound.getByRole('checkbox')).toBeChecked();
  await bound.getByRole('checkbox').uncheck();
  await bound.getByRole('button', { name: 'Сохранить', exact: true }).click();
  await expect(bound.getByRole('button', { name: 'Сохранить', exact: true })).toBeDisabled();
  const unbound = dialog.getByRole('row').filter({ hasText: 'Другой контрагент системы' });
  await unbound.getByRole('checkbox').check();
  await unbound.getByRole('button', { name: 'Сохранить', exact: true }).click();
  await expect(unbound.getByRole('button', { name: 'Сохранить', exact: true })).toBeDisabled();
  expect(writes).toEqual([{ id: 'bound', roots: [] }, { id: 'unbound', roots: [10] }]);
  expect(errors).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

test('independent department trees, search and assignment work in the hierarchy overview', async ({ page }, testInfo) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  const actions = { can_create_child: true, can_update: true, can_delete: false, can_manage_members: true, can_manage_contractors: true };
  const staff = (prefix: string, count: number) => Array.from({ length: count }, (_, i) => ({
    user_id: `${prefix}-${i}`, full_name: `${prefix} ${i + 1}`, role_id: 6, role_name: 'Экономист', status: 'active', id_parent_user: null,
  }));
  const contractor = { user_id: 'contractor-1', full_name: 'Контактное лицо поставщика', company_name: 'ООО Ромашка',
    role_id: 3, role_name: 'Контрагент', status: 'active', id_parent_user: null };
  let contractorLoads = 0;
  const first = { unit_id: 1, name: 'Подразделение 1', id_parent: null, is_active: true, actions, members: [...staff('Руководитель', 1), contractor], children: [
    { unit_id: 2, name: 'Объединение А', id_parent: 1, is_active: true, actions, members: staff('Экономист А', 4), children: [
      { unit_id: 3, name: 'Группа А1', id_parent: 2, is_active: true, actions, members: staff('Сотрудник группы', 3), children: [] },
    ] },
    { unit_id: 4, name: 'Объединение Б', id_parent: 1, is_active: true, actions, members: staff('Экономист Б', 4), children: [] },
  ] };
  const roots = [first,
    { unit_id: 10, name: 'Подразделение 2', id_parent: null, is_active: true, actions, members: staff('Второе подразделение', 8), children: [] },
    { unit_id: 20, name: 'Подразделение 3', id_parent: null, is_active: true, actions, members: staff('Третье подразделение', 6), children: [] },
  ];
  let free = ['Мария Иванова', 'Алексей Петров', 'Елена Смирнова', 'Олег Волков'].map((full_name, i) => ({ ...staff('free', 4)[i], full_name }));
  let assignments = 0;
  // All data and writes are isolated to this browser test; runtime APIs are never called.
  await page.route('**/api/**', async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    let body: unknown = { data: { items: [], total: 0, unread_count: 0 } };
    if (url.pathname === '/api/v1/auth/csrf') body = { csrf_token: 'hierarchy-fixture' };
    else if (url.pathname === '/api/v1/auth/session') body = { data: {
      user_id: 'fixture-admin', login: 'fixture-admin', role_id: 2, role: 'admin', status: 'active', business_access: true,
      permissions: ['units.read', 'units.members.manage', 'users.read', 'requests.read', 'dashboard.process.read', 'contractors.read', 'contractors.profile.read', 'contractors.units.manage'],
    } };
    else if (url.pathname === '/api/v1/units/tree') body = { data: { items: roots } };
    else if (url.pathname === '/api/v1/units/unassigned-users') body = { data: { items: free } };
    else if (url.pathname === '/api/v1/contractors/contractor-1') {
      contractorLoads += 1;
      body = { data: { ...contractor, inn: '1234567890', company_mail: 'company@example.test', company_phone: '+79991234567', address: 'Казань' } };
    }
    else if (url.pathname === '/api/v1/units/2/members' && request.method() === 'POST') {
      const assigned = free.find((user) => user.user_id === request.postDataJSON().user_id)!;
      first.children[0].members.push(assigned);
      free = free.filter((user) => user.user_id !== assigned.user_id);
      assignments += 1;
      body = { data: assigned };
    }
    await route.fulfill({ status: url.pathname.includes('/ws/') ? 403 : 200, contentType: 'application/json', body: JSON.stringify(body) });
  });
  await page.goto('/admin/hierarchy');
  const graph = page.getByRole('region', { name: 'Схема подразделений' });
  await expect(graph.getByRole('button', { name: 'Открыть схему объединения Подразделение 1', exact: true })).toBeVisible();
  await expect(graph.getByRole('button', { name: 'Открыть схему объединения Подразделение 2', exact: true })).toBeAttached();
  await expect(graph.getByText('Руководитель 1', { exact: true })).toBeVisible();
  await expect(graph.getByRole('button', { name: /Добавить сотрудника|Создать дочернюю группу|Открепить|Переместить/ })).toHaveCount(0);
  const overviewCardStyle = await graph.getByRole('button', { name: 'Открыть схему объединения Подразделение 1', exact: true }).evaluate((title) => {
    const card = getComputedStyle(title.parentElement!.parentElement!.parentElement!);
    return { width: card.width, borderRadius: card.borderRadius, padding: card.padding, backgroundColor: card.backgroundColor };
  });
  const unassigned = page.getByRole('region', { name: 'Нераспределённые сотрудники' });
  await expect(unassigned.getByRole('button', { name: 'Определить Мария Иванова в подразделение' })).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: testInfo.outputPath('hierarchy-overview.png'), fullPage: testInfo.project.name === 'desktop', animations: 'disabled' });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  expect(contractorLoads).toBe(0);
  await expect(graph.getByText(contractor.full_name, { exact: true })).not.toBeAttached();
  const contractorButton = graph.getByRole('button', { name: 'Открыть карточку контрагента ООО Ромашка' });
  const contractorsToggle = graph.getByRole('button', { name: 'Контрагенты (1)', exact: true });
  await expect(contractorsToggle).toHaveAttribute('aria-expanded', 'false');
  await expect(contractorButton).not.toBeVisible();
  await contractorsToggle.focus();
  await page.keyboard.press('Enter');
  await expect(contractorButton).toBeVisible();
  await contractorButton.focus();
  await page.keyboard.press('Enter');
  const contractorCard = page.getByRole('dialog', { name: 'Карточка контрагента' });
  await expect(contractorCard.getByText('company@example.test', { exact: true })).toBeVisible();
  await expect(contractorCard.getByText(contractor.full_name, { exact: true })).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath('hierarchy-contractor-card.png'), animations: 'disabled' });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await page.keyboard.press('Escape');
  await expect(contractorCard).not.toBeVisible();
  await contractorsToggle.click();
  await expect(contractorButton).not.toBeVisible();
  await page.getByLabel('Поиск по иерархии').fill('ромашка');
  await expect(contractorButton).toBeVisible();
  await expect(graph.getByText('Подразделение 2', { exact: true })).not.toBeAttached();
  await page.getByLabel('Поиск по иерархии').fill('');
  await expect(contractorsToggle).toHaveAttribute('aria-expanded', 'false');
  await expect(contractorButton).not.toBeVisible();
  expect(contractorLoads).toBe(1);
  const collapse = graph.getByRole('button', { name: 'Свернуть ветвь Подразделение 1' });
  if (testInfo.project.name === 'mobile') {
    await graph.getByRole('button', { name: 'Раскрыть ветвь Подразделение 1' }).click();
  }
  await collapse.focus();
  await page.keyboard.press('Enter');
  await expect(graph.getByText('Группа А1', { exact: true })).not.toBeAttached();
  await page.getByLabel('Поиск по иерархии').fill('Сотрудник группы 1');
  await expect(graph.getByText('Группа А1', { exact: true })).toBeVisible();
  await expect(graph.getByText('Сотрудник группы 1', { exact: true })).toBeVisible();
  await expect(graph.getByText('Подразделение 2', { exact: true })).not.toBeAttached();
  await page.getByLabel('Поиск по иерархии').fill('');
  await graph.getByRole('button', { name: 'Редактировать схему объединения Подразделение 1', exact: true }).click();
  await expect(page.getByRole('dialog').getByText('Руководитель 1', { exact: true }).first()).toBeVisible();
  const editorCardStyle = await page.getByRole('dialog').getByRole('button', { name: 'Открыть состав объединения Подразделение 1', exact: true }).evaluate((element) => {
    const card = getComputedStyle(element);
    return { width: card.width, borderRadius: card.borderRadius, padding: card.padding, backgroundColor: card.backgroundColor };
  });
  expect(overviewCardStyle).toEqual(editorCardStyle);
  const editorGraph = page.getByRole('dialog').getByRole('region', { name: 'Схема подразделений' });
  await expect(editorGraph).toBeVisible();
  await expect(editorGraph.getByRole('button', { name: 'Контрагенты (1)', exact: true })).toHaveAttribute('aria-expanded', 'false');
  await expect(page.getByRole('button', { name: 'Контрагенты подразделения', exact: true })).toHaveCount(0);
  const editContractors = page.getByRole('button', { name: 'Редактировать контрагентов подразделения Подразделение 1', exact: true });
  await editContractors.scrollIntoViewIfNeeded();
  await page.screenshot({ path: testInfo.outputPath('hierarchy-editor-contractor-pencil.png'), animations: 'disabled' });
  await editContractors.focus();
  await page.keyboard.press('Enter');
  const bindingsDialog = page.getByRole('dialog', { name: /Контрагенты и подразделения/ });
  await expect(bindingsDialog).toBeVisible();
  await bindingsDialog.getByRole('button', { name: 'Закрыть', exact: true }).first().click();
  await expect(bindingsDialog).not.toBeVisible();
  await expect(page.getByRole('dialog').getByRole('button', { name: 'Контрагенты (1)', exact: true })).toHaveCount(2);
  await page.getByRole('button', { name: 'Закрыть редактор', exact: true }).click();
  await unassigned.getByRole('button', { name: 'Определить Мария Иванова в подразделение' }).click();
  const dialog = page.getByRole('dialog', { name: 'Определить сотрудника «Мария Иванова» в объединение' });
  await dialog.getByRole('combobox').click();
  await page.getByRole('option', { name: 'Подразделение 1 / Объединение А', exact: true }).click();
  await dialog.getByRole('button', { name: 'Определить', exact: true }).click();
  await expect(dialog).not.toBeVisible();
  await expect(unassigned.getByText('Мария Иванова', { exact: true })).not.toBeAttached();
  expect(assignments).toBe(1);
  if (testInfo.project.name === 'mobile') {
    await unassigned.scrollIntoViewIfNeeded();
    await page.screenshot({ path: testInfo.outputPath('hierarchy-unassigned.png'), animations: 'disabled' });
  }
  expect(errors).toEqual([]);
});
