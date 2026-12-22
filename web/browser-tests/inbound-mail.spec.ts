import { expect, test, type Page } from '@playwright/test';

const fixture = async (page: Page, readOnly = false, superadmin = false, canRead = true) => {
  let voted = false;
  let assigned = false;
  let rejectVote = true;
  let assignments = 0;
  let release!: () => void;
  const assigning = new Promise<void>(resolve => { release = resolve; });
  const summary = () => ({ id: 7, subject: 'КП без кода заявки', sender_email: 'unknown@example.test', received_at: '2026-12-11T10:00:00Z',
    routing_status: 'unassigned', processing_status: 'processed', reason_label: 'Код заявки отсутствует',
    review: { total: 2, spam: voted ? 1 : 0, pending: voted ? 1 : 2, my_decision: voted ? 'spam' : 'pending' },
    actions: readOnly ? {} : { can_assign: true, can_mark_spam: !voted } });
  await page.route('**/api/**', async route => {
    const request = route.request();
    const url = new URL(request.url());
    const path = url.pathname;
    let status = 200;
    let body: unknown = { data: { items: [], total: 0 } };
    if (path === '/api/v1/auth/csrf') body = { csrf_token: 'holding-fixture' };
    else if (path === '/api/v1/auth/session') body = { data: {
      user_id: 'admin-1', login: 'admin-1', role_id: superadmin ? 1 : 2, role: superadmin ? 'superadmin' : 'admin', status: 'active', business_access: true, email_enabled: false,
      business_email_enabled: false, permissions: ['requests.read', ...(canRead ? ['inbound_mail.read'] : []), ...(readOnly ? [] : ['inbound_mail.classify'])],
    } };
    else if (path === '/api/v1/inbound-mail') {
      const view = url.searchParams.get('view');
      body = { items: assigned || (view === 'pending' && voted) || (view === 'spam' && !voted) ? [] : [summary()], has_more: false };
    } else if (path === '/api/v1/inbound-mail/7') body = { ...summary(),
      body: '<img src="https://outside.invalid/pixel" onerror="alert(1)">\nТекст коммерческого предложения', files: [
        { id: 21, name: 'Предложение.pdf', path: 'mail/21.pdf', download_url: '/api/v1/files/21/download' },
      ] };
    else if (path === '/api/v1/inbound-mail/7/spam') {
      if (rejectVote) { rejectVote = false; status = 409; body = { detail: 'Не удалось сохранить голос. Повторите действие' }; }
      else { voted = true; body = summary(); }
    } else if (path === '/api/v1/inbound-mail/request-options') body = { items: [{ request_id: '17', description: 'Поставка оборудования' }] };
    else if (path === '/api/v1/inbound-mail/7/assign') {
      assignments++;
      expect(request.postDataJSON()).toEqual({ request_id: '17' });
      await assigning;
      assigned = true;
      body = { email_id: 7, request_id: '17', offer_id: 10 };
    } else if (path.includes('/ws/')) status = 403;
    await route.fulfill({ status, json: body });
  });
  return { release, assignments: () => assignments };
};

test('personal spam and manual assignment preserve shared holding semantics', async ({ page }, info) => {
  const state = await fixture(page);
  await page.goto('/inbound-mail');
  await page.getByRole('button', { name: 'Открыть письмо №7' }).click();
  const detail = page.locator('#inbound-7-body');
  await expect(detail.getByText(/Текст коммерческого предложения/)).toBeVisible();
  await expect(page.locator('img[src*="outside.invalid"]')).toHaveCount(0);
  await detail.getByRole('button', { name: 'Это спам', exact: true }).click();
  await expect(detail.getByText('Не удалось сохранить голос. Повторите действие')).toBeVisible();
  await detail.getByRole('button', { name: 'Это спам', exact: true }).click();
  await expect(detail).toBeHidden();
  await expect(page.getByText('Писем в этом списке нет.')).toBeVisible();
  await page.getByRole('combobox', { name: 'Показать письма' }).click();
  await page.getByRole('option', { name: 'Отмечены как спам', exact: true }).click();
  await page.getByRole('button', { name: 'Сведения о распределении письма №7' }).hover();
  await expect(page.getByText('Вы отметили это письмо как спам.')).toBeVisible();
  await expect(page.getByText('Голосов «Спам»: 1 из 2. Ожидается решений: 1.')).toBeVisible();
  await page.getByRole('button', { name: 'Открыть письмо №7' }).click();
  await expect(detail.getByRole('button', { name: 'Это спам', exact: true })).toHaveCount(0);
  await detail.getByRole('button', { name: 'Указать заявку', exact: true }).click();
  const assign = page.getByRole('dialog', { name: 'Указать заявку для письма', exact: true });
  const submit = assign.getByRole('button', { name: 'Распределить', exact: true });
  await expect(submit).toBeDisabled();
  const input = assign.getByRole('combobox', { name: 'Заявка' });
  await input.focus();
  await input.press('ArrowDown');
  await expect(page.getByRole('option', { name: '№17 — Поставка оборудования' })).toBeVisible();
  await input.press('ArrowDown');
  await input.press('Enter');
  await expect(submit).toBeEnabled();
  await page.screenshot({ path: info.outputPath('inbound-assignment.png'), animations: 'disabled' });
  expect(await assign.evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(true);
  await submit.click();
  await expect.poll(state.assignments).toBe(1);
  await expect(assign.getByRole('button', { name: 'Выполняем...', exact: true })).toBeDisabled();
  state.release();
  await expect(assign).toBeHidden();
  await expect(detail).toBeHidden();
  await expect(page.getByText('Писем в этом списке нет.')).toBeVisible();
});

test('mail actions require explicit server flags', async ({ page }) => {
  await fixture(page, true);
  await page.goto('/inbound-mail');
  await page.getByRole('button', { name: 'Открыть письмо №7' }).click();
  const detail = page.locator('#inbound-7-body');
  await expect(detail.getByText(/Текст коммерческого предложения/)).toBeVisible();
  await expect(detail.getByRole('button', { name: 'Это спам', exact: true })).toHaveCount(0);
  await expect(detail.getByRole('button', { name: 'Указать заявку', exact: true })).toHaveCount(0);
});

test('superadmin reviews mail in a right panel over requests with keyboard and pending protection', async ({ page }, info) => {
  const state = await fixture(page, false, true);
  await page.goto('/requests');
  const button = page.getByRole('button', { name: 'Неразобранные письма', exact: true });
  await expect(button).toBeVisible();
  const buttonBox = await button.boundingBox();
  const searchBox = await page.getByPlaceholder('Найти заявку').boundingBox();
  expect(buttonBox!.y + buttonBox!.height).toBeLessThanOrEqual(searchBox!.y);
  expect(await button.evaluate(element => getComputedStyle(element).color)).toBe('rgb(59, 130, 246)');
  await expect(page.getByRole('link', { name: 'Входящая почта', exact: true })).toHaveCount(0);
  await button.focus();
  await page.keyboard.press('Enter');
  const panel = page.getByRole('dialog', { name: 'Неразобранные письма', exact: true });
  await expect(panel).toBeVisible();
  await expect.poll(async () => {
    const box = await panel.boundingBox();
    return Math.round(box!.x + box!.width);
  }).toBe(page.viewportSize()!.width);
  const bounds = await panel.boundingBox();
  expect(Math.round(bounds!.x + bounds!.width)).toBe(page.viewportSize()!.width);
  expect(bounds!.width).toBeLessThanOrEqual(page.viewportSize()!.width);
  await panel.getByRole('button', { name: 'Открыть письмо №7' }).click();
  await expect(panel.getByText(/Текст коммерческого предложения/)).toBeVisible();
  const file = panel.getByRole('button', { name: 'Предпросмотр файла: Предложение.pdf' });
  await expect(file).toBeVisible();
  expect(await file.evaluate(element => getComputedStyle(element).borderRadius)).toBe('999px');
  await page.screenshot({ path: info.outputPath('superadmin-mail-panel.png'), animations: 'disabled' });
  expect(await panel.evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(true);
  await panel.getByRole('button', { name: 'Указать заявку', exact: true }).click();
  const confirmation = page.getByRole('dialog', { name: 'Указать заявку для письма', exact: true });
  const input = confirmation.getByRole('combobox');
  await input.fill('17');
  await page.getByRole('option', { name: '№17 — Поставка оборудования' }).click();
  await confirmation.getByRole('button', { name: 'Распределить', exact: true }).click();
  await expect.poll(state.assignments).toBe(1);
  await page.keyboard.press('Escape');
  await expect(confirmation).toBeVisible();
  await expect(page.getByRole('button', { name: 'Закрыть неразобранные письма', includeHidden: true })).toBeDisabled();
  state.release();
  await expect(confirmation).toBeHidden();
  await expect(panel.getByText('Писем в этом списке нет.')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(panel).toBeHidden();
  await expect(button).toBeFocused();
  await expect(page).toHaveURL(/\/requests$/);
});

test('old superadmin mail URL opens the panel and missing permission hides the entry', async ({ page }) => {
  await fixture(page, true, true);
  await page.goto('/inbound-mail');
  await expect(page.getByRole('dialog', { name: 'Неразобранные письма', exact: true })).toBeVisible();
  await expect(page).toHaveURL(/\/requests\?inbound-mail=1$/);
  await page.unroute('**/api/**');
  await fixture(page, true, true, false);
  await page.goto('/requests?inbound-mail=1');
  await expect(page.getByPlaceholder('Найти заявку')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Неразобранные письма', exact: true })).toHaveCount(0);
  await expect(page.getByRole('dialog')).toHaveCount(0);
});
