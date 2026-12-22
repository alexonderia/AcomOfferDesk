import { expect, test, type Page } from '@playwright/test';

const fixture = async (page: Page, canAssign = true) => {
  let assigned = false;
  let patches = 0;
  let failNext = true;
  let release!: () => void;
  const wait = new Promise<void>(resolve => { release = resolve; });
  await page.route('**/api/**', async route => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    let status = 200;
    let body: unknown = { data: { items: [], total: 0 } };
    if (path === '/api/v1/auth/csrf') body = { csrf_token: 'mail-fixture' };
    else if (path === '/api/v1/auth/session') body = { data: {
      user_id: 'responsible', login: 'responsible', role_id: 6, role: 'economist', status: 'active',
      business_access: true, email_enabled: false,
      permissions: ['requests.read', 'offers.workspace.read', 'offers.update', 'offers.details.update'],
    } };
    else if (path === '/api/v1/offers/10/workspace') {
      const offer = { offer_id: 10, status: 'submitted', status_label: 'На рассмотрении', offer_amount: null,
        created_at: '2026-12-11T09:00:00Z', updated_at: assigned ? '2026-12-11T10:00:00Z' : '2026-12-11T09:00:00Z', files: [],
        actions: { can_open_workspace: true, can_assign_contractor: canAssign && !assigned, can_view_emails: true } };
      body = { data: {
        request: { request_id: '17', owner_user_id: 'responsible', description: 'Поставка оборудования', status: 'open',
          status_label: 'Открыта', deadline_at: '2100-12-31T23:59:59', created_at: '2026-12-11T09:00:00Z',
          updated_at: '2026-12-11T09:00:00Z', closed_at: null, files: [], actions: { can_view_details: true } },
        offer, offers: [offer], contractor: assigned ? { user_id: 'supplier', company_name: 'ООО Поставщик' } : null,
      } };
    } else if (path === '/api/v1/offers/10/emails') body = { items: [
      { id: 5, subject: 'Ответ поставщика', sender_email: 'unknown@company.test', received_at: '2026-12-11T09:00:00Z' },
    ], has_more: false };
    else if (path === '/api/v1/offers/10/emails/5') body = { body: '<img src="https://outside.invalid/pixel" onerror="alert(1)">\nЦена: 100 рублей', files: [
      { id: 21, name: 'Коммерческое предложение.pdf', path: 'mail/21.pdf', download_url: '/api/v1/files/21/download' },
    ] };
    else if (path === '/api/v1/offers/10/contractor-options') body = { data: { items: [
      { user_id: 'supplier', company_name: 'ООО Поставщик', full_name: 'Контакт', mail: null,
        company_mail: 'known@company.test', can_select: true, disabled_reason: null },
    ] } };
    else if (path === '/api/v1/offers/10/contractor') {
      patches++;
      expect(request.postDataJSON()).toEqual({ contractor_user_id: 'supplier' });
      if (failNext) { status = 409; body = { detail: 'Контрагент временно недоступен' }; failNext = false; }
      else { await wait; assigned = true; body = { offer_id: 10, merged_from_offer_id: null }; }
    } else if (path.includes('/ws/')) status = 403;
    await route.fulfill({ status, json: body });
  });
  return { patches: () => patches, release };
};

test('unknown contractor, safe email text and keyboard assignment with retry', async ({ page }, info) => {
  const state = await fixture(page);
  await page.goto('/offers/10/workspace');
  await expect(page.getByText(/Контрагент не определён/)).toBeVisible();
  const email = page.getByRole('button', { name: /Ответ поставщика/ });
  await email.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByText(/Цена: 100 рублей/)).toBeVisible();
  await expect(page.getByText('От:', { exact: true })).toBeVisible();
  const attachment = page.getByRole('button', { name: 'Предпросмотр файла: Коммерческое предложение.pdf' });
  await expect(attachment).toBeVisible();
  expect(await attachment.evaluate(element => getComputedStyle(element).borderRadius)).toBe('999px');
  const offerHeading = await page.getByRole('main').getByRole('heading', { name: 'КП №10', exact: true }).boundingBox();
  const mailHeading = await page.getByRole('heading', { name: 'Связанные письма' }).boundingBox();
  expect(mailHeading!.y).toBeGreaterThan(offerHeading!.y);
  await expect(page.locator('img[src*="outside.invalid"]')).toHaveCount(0);
  const choose = page.getByRole('button', { name: 'Указать контрагента', exact: true });
  await expect(choose).toBeDisabled();
  const input = page.getByRole('combobox', { name: 'Контрагент' });
  await input.focus();
  await input.press('ArrowDown');
  await expect(page.getByRole('option', { name: 'ООО Поставщик' })).toBeVisible();
  await input.press('ArrowDown');
  await input.press('Enter');
  await expect(choose).toBeEnabled();
  expect(state.patches()).toBe(0);
  await choose.click();
  const dialog = page.getByRole('dialog', { name: 'Указать контрагента КП', exact: true });
  const submit = dialog.getByRole('button', { name: 'Назначить', exact: true });
  await expect(dialog.getByText(/После подтверждения изменить выбор нельзя/)).toBeVisible();
  await expect(dialog.getByRole('combobox')).toHaveCount(0);
  await expect(dialog.getByRole('button', { name: 'Отмена', exact: true })).toBeFocused();
  await submit.click();
  await expect(dialog.getByText('Контрагент временно недоступен')).toBeVisible();
  await page.screenshot({ path: info.outputPath('contractor-assignment-error.png'), animations: 'disabled' });
  expect(await dialog.evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(true);
  await submit.click();
  await expect.poll(state.patches).toBe(2);
  await expect(dialog.getByRole('button', { name: 'Выполняем...', exact: true })).toBeDisabled();
  state.release();
  await expect(dialog).toBeHidden();
  await expect(page.getByText(/Контрагент не определён/)).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Указать контрагента', exact: true })).toHaveCount(0);
  await expect(page.getByRole('combobox', { name: 'Контрагент' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: /Ответ поставщика/ })).toBeVisible();
  await page.screenshot({ path: info.outputPath('assigned-offer-with-emails.png'), animations: 'disabled' });
});

test('missing assignment action hides the control', async ({ page }) => {
  await fixture(page, false);
  await page.goto('/offers/10/workspace');
  await expect(page.getByText(/Контрагент не определён/)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Указать контрагента', exact: true })).toHaveCount(0);
});
