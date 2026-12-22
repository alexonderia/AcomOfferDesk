import { expect, test } from '@playwright/test';

test('superadmin configures individual access and reads the units guide with keyboard', async ({ page }, testInfo) => {
  const writes: string[][] = [];
  const role = ['requests.read'];
  let grants = ['requests.read', 'units.create'];
  let accessReads = 0;
  let legacyReads = 0;
  const catalog = [
    { code: 'requests.read', label: 'Просмотр заявок', group: 'Заявки', description: 'В допустимой области' },
    { code: 'requests.create', label: 'Создание заявок', group: 'Заявки', description: 'В допустимой области' },
    { code: 'units.create', label: 'Создание объединений', group: 'Объединения', description: 'В допустимой области' },
    { code: 'users.login.update', label: 'Изменение логина', group: 'Сотрудники', description: 'Право назначения',
      web_note: 'Нет веб-функционала: изменение логина существующего сотрудника не реализовано.' },
  ];
  const accessState = () => ({ data: {
    user_id: 'training-economist', can_manage: true,
    token_refresh_required: writes.length > 0,
    warning: writes.length ? 'Права изменены. Пользователю нужно обновить сессию или войти заново.' : null,
    accesses: catalog.map((item) => ({ ...item,
      implementation_status: item.code === 'users.login.update' ? 'unused' : 'implemented',
      implementation_label: item.code === 'users.login.update' ? 'Не используется' : 'Работает',
      scope_description: item.code === 'users.login.update' ? 'Область не применяется' : 'По иерархии объединений',
      assignment_guidance: 'Ответственным за эту операцию',
      conditions: 'Проверяется доступ к объекту', granted_via_role: role.includes(item.code),
      granted_individually: grants.includes(item.code), enabled: role.includes(item.code) || grants.includes(item.code) })),
  } });
  // Every API read and write is isolated to this test. Runtime data is never accessed.
  await page.route('**/api/**', async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    let body: unknown = { data: { items: [], total: 0 } };
    if (path === '/api/v1/auth/csrf') body = { csrf_token: 'fixture' };
    else if (path === '/api/v1/auth/session') body = { data: {
      user_id: 'training-superadmin', login: 'training-superadmin', role_id: 1, role: 'superadmin',
      status: 'active', business_access: true, email_enabled: false,
      permissions: ['users.read', 'units.read'],
    } };
    else if (path === '/api/v1/users') body = { data: { items: [{
      user_id: 'training-economist', role_id: 6, full_name: 'Учебный экономист', status: 'active',
      units_count: 1, managers_count: 1, subordinates_count: 0, actions: { can_manage_access: true },
    }] } };
    else if (path.endsWith('/access')) {
      if (request.method() === 'PUT') {
        grants = request.postDataJSON().permissions;
        writes.push(grants);
      } else accessReads += 1;
      body = accessState();
    } else if (path.includes('/delegations/')) legacyReads += 1;
    else if (path.endsWith('/hierarchy')) body = { data: {
      user: { user_id: 'training-economist', role_id: 6, role_name: 'Экономист', full_name: 'Учебный экономист', status: 'active' },
      units: [], managers: [], subordinates: [],
      legacy_hierarchy: { is_business_source: false, note: '' },
    } };
    await route.fulfill({ status: path.includes('/ws/') ? 403 : 200, contentType: 'application/json', body: JSON.stringify(body) });
  });
  await page.goto('/admin?users_tab=economists');
  await page.getByText('Учебный экономист', { exact: true }).click();
  const profile = page.getByRole('dialog', { name: 'Карточка сотрудника' });
  const accessButton = profile.getByRole('button', { name: 'Настроить доступы' });
  await expect(accessButton).toBeVisible();
  await expect(profile.getByRole('region', { name: 'Конструктор доступов пользователя' })).toHaveCount(0);
  expect(accessReads).toBe(0);
  await accessButton.focus();
  await accessButton.press('Enter');
  const card = page.getByRole('dialog', { name: 'Конструктор доступов' });
  await expect(card.getByText('Сотрудник: Учебный экономист (training-economist)')).toBeVisible();
  await expect(card.getByText('Всего прав: 4. Действуют: 2. Через роль: 1.')).toBeVisible();
  const guide = card.getByRole('button', { name: /Инструкция: доступы и объединения/ });
  await guide.focus();
  await page.keyboard.press('Enter');
  await expect(guide).toHaveAttribute('aria-expanded', 'true');
  await expect(card.getByRole('link', { name: 'Открыть иерархию объединений' })).toBeVisible();
  await guide.press('Enter');
  await card.getByRole('textbox', { name: 'Поиск доступа' }).fill('заявок');
  const read = card.getByRole('checkbox', { name: /Просмотр заявок/ });
  await expect(read).toBeChecked();
  await expect(read).toBeDisabled();
  await card.getByRole('button', { name: 'Снять показанные' }).click();
  await expect(read).toBeChecked();
  await card.getByRole('checkbox', { name: /Создание заявок/ }).focus();
  await page.keyboard.press('Space');
  await expect(card.getByText(/Не сохранено: добавить 1, снять 1/)).toBeVisible();
  await card.screenshot({ path: testInfo.outputPath('user-access-before-save.png'), animations: 'disabled' });
  await card.getByRole('button', { name: 'Сохранить индивидуальные доступы' }).click();
  await expect(card.getByText('Права изменены. Пользователю нужно обновить сессию или войти заново.')).toBeVisible();
  expect(writes).toEqual([['requests.create', 'units.create']]);
  await expect(read).toBeChecked();
  await expect(read).toBeDisabled();
  await expect(card.getByText('Тип назначения: По роли · Снять право можно только сменой роли')).toBeVisible();
  await expect(card.getByText('Действует', { exact: true })).toHaveCount(0);
  await expect(card.getByRole('img', { name: 'Доступ активен' })).toHaveCount(0);
  await card.getByRole('textbox', { name: 'Поиск доступа' }).fill('логина');
  await expect(card.getByText('Нет веб-функционала: изменение логина существующего сотрудника не реализовано.')).toBeVisible();
  await expect(card.getByText('Реализация: Не используется')).toBeVisible();
  await expect(card.getByText('Тип назначения: Индивидуальный доступ')).toBeVisible();
  await expect(card.getByText('Кому назначать: Ответственным за эту операцию')).toBeVisible();
  await expect(card.getByText('Где действует: Область не применяется')).toBeVisible();
  await expect(card.getByText('От чего зависит: Проверяется доступ к объекту')).toBeVisible();
  await expect(card.getByRole('img', { name: 'Доступ активен' })).toHaveCount(0);
  await expect(card.getByRole('button', { name: 'Сохранить индивидуальные доступы' })).toBeDisabled();
  const bounds = await card.boundingBox();
  expect(bounds!.width).toBeLessThanOrEqual(page.viewportSize()!.width);
  expect(await card.evaluate((node) => node.scrollWidth <= node.clientWidth)).toBe(true);
  expect(accessReads).toBe(1);
  expect(legacyReads).toBe(0);
  await card.getByRole('button', { name: 'Вернуться в профиль' }).click();
  await expect(card).toHaveCount(0);
  await expect(profile).toBeVisible();
  await expect(accessButton).toBeFocused();
  await accessButton.click();
  await card.getByRole('textbox', { name: 'Поиск доступа' }).fill('заявок');
  await card.getByRole('checkbox', { name: /Создание заявок/ }).uncheck();
  await card.press('Escape');
  const confirmation = page.getByRole('dialog', { name: 'Закрыть без сохранения?' });
  await expect(confirmation).toBeVisible();
  await confirmation.getByRole('button', { name: 'Отмена' }).click();
  await expect(card.getByRole('checkbox', { name: /Создание заявок/ })).not.toBeChecked();
  await card.getByRole('button', { name: 'Вернуться в профиль' }).click();
  await confirmation.getByRole('button', { name: 'Закрыть без сохранения' }).click();
  await expect(card).toHaveCount(0);
  await expect(profile).toBeVisible();
  expect(accessReads).toBe(2);
});
