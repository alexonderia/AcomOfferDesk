import { expect, test } from '@playwright/test';
import { image, pdf } from './fixtures/filePreviews';

test('normative file preview exposes gallery mode for its complete collection', async ({ page }, info) => {
  await page.route('**/api/**', async (route) => {
    const url = new URL(route.request().url());
    let body: unknown = { data: { items: [], total: 0 } };
    if (url.pathname === '/api/v1/auth/csrf') body = { csrf_token: 'gallery-fixture' };
    else if (url.pathname === '/api/v1/auth/session') body = { data: {
      user_id: 'staff', login: 'staff', role_id: 6, role: 'economist', status: 'active', business_access: true,
      permissions: ['normative_files.read', 'normative_files.manage'],
    } };
    else if (url.pathname === '/api/v1/normative-files') body = { data: { items: [
      { id: 1, file_id: 101, original_name: 'Первое фото.png', status: 'actual', created_at: '2026-12-08', download_url: '/api/v1/files/101/download' },
      { id: 2, file_id: 102, original_name: 'Второе фото.png', status: 'actual', created_at: '2026-12-08', download_url: '/api/v1/files/102/download' },
      { id: 3, file_id: 103, original_name: 'Документ.pdf', status: 'actual', created_at: '2026-12-08', download_url: '/api/v1/files/103/download' },
    ] } };
    else if (/^\/api\/v1\/files\/10[123]\/download$/.test(url.pathname)) {
      const isPdf = url.pathname.includes('103');
      await route.fulfill({ status: 200, contentType: isPdf ? 'application/pdf' : 'image/png', body: isPdf ? pdf : image });
      return;
    }
    await route.fulfill({ status: url.pathname.includes('/ws/') ? 403 : 200, json: body });
  });
  await page.goto('/normative-files');
  const trigger = page.getByRole('button', { name: 'Предпросмотр', exact: true }).nth(1);
  await trigger.click();
  const dialog = page.getByRole('dialog', { name: 'Предпросмотр файла', exact: true });
  await expect(dialog.getByText('Файл 2 из 3')).toBeVisible();
  const galleryMode = dialog.getByRole('button', { name: 'Галерея', exact: true });
  await galleryMode.focus();
  await page.keyboard.press('Enter');
  const grid = dialog.getByRole('region', { name: 'Галерея файлов' });
  await expect(grid.getByRole('button')).toHaveCount(3);
  await expect(grid.getByRole('img', { name: 'Первое фото.png', exact: true })).toBeVisible();
  await expect(grid.getByRole('img', { name: 'Второе фото.png', exact: true })).toBeVisible();
  await page.screenshot({ path: info.outputPath('global-file-gallery.png'), animations: 'disabled' });
  const document = grid.getByRole('button', { name: 'Открыть вложение 3: Документ.pdf', exact: true });
  await document.focus();
  await page.keyboard.press('Enter');
  await expect(dialog.getByRole('button', { name: 'Просмотр файла', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await expect(dialog.getByText('Файл 3 из 3')).toBeVisible();
  await expect(dialog.getByText('Страница 1 из 1')).toBeVisible();
  const download = page.waitForEvent('download');
  await dialog.getByRole('button', { name: 'Скачать', exact: true }).click();
  expect((await download).suggestedFilename()).toBe('Документ.pdf');
  await dialog.getByRole('button', { name: 'Галерея', exact: true }).click();
  await grid.getByRole('button', { name: 'Открыть вложение 1: Первое фото.png', exact: true }).click();
  await expect(dialog.getByText('Файл 1 из 3')).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Увеличить', exact: true })).toBeEnabled();
  await dialog.getByRole('button', { name: 'Увеличить', exact: true }).click();
  await expect(dialog.getByText('125%', { exact: true })).toBeVisible();
  expect(await dialog.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true);
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(trigger).toBeFocused();
});
