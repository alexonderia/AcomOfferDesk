import { expect, test } from '@playwright/test';

test('request and offer notifications stay at the right edge while the tables scroll', async ({ page }, info) => {
  const requestItem = {
    request_id: '17', owner_user_id: 'owner', owner_full_name: 'Ответственный по заявке',
    description: 'Поставка оборудования', status: 'open', status_label: 'Открыта',
    deadline_at: '2100-12-31T23:59:59Z', created_at: '2026-12-11T09:00:00Z', updated_at: '2026-12-11T09:00:00Z',
    closed_at: null, chosen_offer_id: null, files: [], stats: { count_submitted: 1 },
    actions: { can_view_details: true }, offers: [{
      offer_id: 10, contractor_user_id: 'supplier', contractor_company_name: 'ООО Поставщик', contractor_status: 'active', status: 'submitted',
      offer_amount: 100, created_at: '2026-12-11T09:00:00Z', updated_at: '2026-12-11T09:00:00Z', files: [],
      actions: { can_open_workspace: true, can_view_contractor_info: true },
    }],
  };
  await page.route('**/api/**', async route => {
    const path = new URL(route.request().url()).pathname;
    let body: unknown = { data: { items: [], total: 0 } };
    if (path === '/api/v1/auth/csrf') body = { csrf_token: 'table-fixture' };
    else if (path === '/api/v1/auth/session') body = { data: {
      user_id: 'owner', login: 'owner', role_id: 6, role: 'economist', status: 'active', business_access: true,
      email_enabled: false, business_email_enabled: false, permissions: ['requests.read', 'offers.workspace.read'],
    } };
    else if (path === '/api/v1/requests') body = { data: { items: [requestItem] } };
    else if (path === '/api/v1/requests/17') body = { data: { item: requestItem } };
    else if (path === '/api/v1/requests/17/source-files') body = { files: [] };
    await route.fulfill({ status: 200, json: body });
  });
  for (const path of ['/requests', '/requests/17']) {
    await page.goto(path);
    await page.getByRole('button', { name: 'Режим таблицы' }).click();
    await expect(page.getByText(path === '/requests' ? 'Поставка оборудования' : 'Наименование компании: ООО Поставщик', { exact: true })).toBeVisible();
    const heading = page.getByLabel('Уведомление', { exact: true });
    await expect(heading).toBeVisible();
    expect(await heading.evaluate(element => element.parentElement!.getBoundingClientRect().width)).toBeLessThanOrEqual(path === '/requests' ? 145 : 70);
    if (path !== '/requests') await expect(page.getByText('Активен', { exact: true })).toHaveCount(0);
    const geometry = await heading.evaluate(element => {
      let viewport = element.parentElement!;
      while (viewport && getComputedStyle(viewport).overflowX !== 'auto') viewport = viewport.parentElement!;
      if (!viewport) throw new Error('Не найден прокручиваемый контейнер таблицы');
      const pinned = [...viewport.querySelectorAll<HTMLElement>('div')].filter(item => getComputedStyle(item).position === 'sticky');
      const coordinates = () => pinned.map(item => ({ x: item.getBoundingClientRect().x, right: item.getBoundingClientRect().right }));
      const before = coordinates();
      viewport.scrollLeft = (viewport.scrollWidth - viewport.clientWidth) / 2;
      const middle = coordinates();
      viewport.scrollLeft = viewport.scrollWidth;
      const end = coordinates();
      return { before, middle, end, scroll: viewport.scrollLeft, right: viewport.getBoundingClientRect().right };
    });
    expect(geometry.scroll).toBeGreaterThan(0);
    expect(geometry.before).toHaveLength(2);
    geometry.before.forEach((position, index) => {
      expect(Math.abs(position.x - geometry.middle[index].x)).toBeLessThanOrEqual(2);
      // The pinned column must stay in place through the entire scroll range.
      expect(Math.abs(position.x - geometry.end[index].x)).toBeLessThanOrEqual(2);
      expect(position.right).toBeLessThanOrEqual(geometry.right + 1);
    });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await page.screenshot({ path: info.outputPath(path === '/requests' ? 'requests-pinned-notifications.png' : 'offers-pinned-notifications.png'), animations: 'disabled' });
  }
});
