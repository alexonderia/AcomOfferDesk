import { expect, test, type Page } from '@playwright/test';

const fixture = async (page: Page, readOnly = false) => {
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
      user_id: 'admin-1', login: 'admin-1', role_id: 2, role: 'admin', status: 'active', business_access: true, email_enabled: false,
      business_email_enabled: false, permissions: ['inbound_mail.read', ...(readOnly ? [] : ['inbound_mail.classify'])],
    } };
    else if (path === '/api/v1/inbound-mail') {
      const view = url.searchParams.get('view');
      body = { items: assigned || (view === 'pending' && voted) || (view === 'spam' && !voted) ? [] : [summary()], has_more: false };
    } else if (path === '/api/v1/inbound-mail/7') body = { ...summary(),
      body: '<img src="https://outside.invalid/pixel" onerror="alert(1)">\nТекст коммерческого предложения', files: [] };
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
  const detail = page.getByRole('dialog', { name: 'Входящее письмо', exact: true });
  await expect(detail.getByText(/Текст коммерческого предложения/)).toBeVisible();
  await expect(page.locator('img[src*="outside.invalid"]')).toHaveCount(0);
  await detail.getByRole('button', { name: 'Это спам', exact: true }).click();
  await expect(detail.getByText('Не удалось сохранить голос. Повторите действие')).toBeVisible();
  await detail.getByRole('button', { name: 'Это спам', exact: true }).click();
  await expect(detail).toBeHidden();
  await expect(page.getByText('Писем в этом списке нет.')).toBeVisible();
  await page.getByRole('combobox', { name: 'Показать письма' }).click();
  await page.getByRole('option', { name: 'Отмечены как спам', exact: true }).click();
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
  const detail = page.getByRole('dialog', { name: 'Входящее письмо', exact: true });
  await expect(detail.getByText(/Текст коммерческого предложения/)).toBeVisible();
  await expect(detail.getByRole('button', { name: 'Это спам', exact: true })).toHaveCount(0);
  await expect(detail.getByRole('button', { name: 'Указать заявку', exact: true })).toHaveCount(0);
});
