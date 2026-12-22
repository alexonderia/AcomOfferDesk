import { expect, test, type Page } from '@playwright/test';
import { image, pdf } from './fixtures/filePreviews';

const feedback = { id: 12, text: 'Описание ситуации\nШаги воспроизведения\n' + 'Подробности '.repeat(350),
  author_user_id: 'author', author_name: 'Иван Иванов', created_at: '2026-12-07T09:00:00Z', can_view_details: true };

async function setup(page: Page, initialPath = '/feedback') {
  let imageReads = 0;
  await page.route('**/api/**', async (route) => {
    const url = new URL(route.request().url());
    let body: unknown = { data: { items: [], total: 0 } };
    if (url.pathname === '/api/v1/auth/csrf') body = { csrf_token: 'feedback-fixture' };
    else if (url.pathname === '/api/v1/auth/session') body = { data: {
      user_id: 'superadmin', login: 'superadmin', role_id: 1, role: 'superadmin', status: 'active', business_access: true,
      permissions: ['feedback.read', 'feedback.create', 'users.read'],
    } };
    else if (url.pathname === '/api/v1/feedback') body = { data: { items: [feedback], total: 1 } };
    else if (url.pathname === '/api/v1/feedback/12') body = { data: { ...feedback,
      files: [
        { id: 45, name: 'Снимок экрана.png', download_url: '/api/v1/files/45/download' },
        { id: 46, name: 'Второй снимок.png', download_url: '/api/v1/files/46/download' },
        { id: 47, name: 'Описание.pdf', download_url: '/api/v1/files/47/download' },
      ],
    } };
    else if (url.pathname === '/api/v1/files/45/download' || url.pathname === '/api/v1/files/46/download') {
      imageReads++;
      await route.fulfill({ status: 200, contentType: 'image/png', body: image });
      return;
    }
    else if (url.pathname === '/api/v1/files/47/download') {
      await route.fulfill({ status: 200, contentType: 'application/pdf', body: pdf });
      return;
    }
    await route.fulfill({ status: url.pathname.includes('/ws/') ? 403 : 200, contentType: 'application/json', body: JSON.stringify(body) });
  });
  await page.goto(initialPath);
  return { imageReads: () => imageReads };
}

test('feedback details show author, full description and attachments with keyboard access', async ({ page }, info) => {
  const state = await setup(page, '/admin');
  if (info.project.name === 'mobile') {
    await page.getByRole('button', { name: 'Прочее', exact: true }).click();
    await page.getByRole('button', { name: 'Отзывы пользователей', exact: true }).click();
  } else {
    await page.getByRole('link', { name: 'Отзывы пользователей', exact: true }).click();
  }
  await expect(page).toHaveURL(/\/feedback$/);
  await expect(page.getByRole('main').getByRole('textbox')).toHaveCount(1);
  const open = page.getByRole('button', { name: 'Просмотреть обратную связь №12' });
  await open.focus();
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog', { name: 'Отзыв пользователя', exact: true });
  await expect(dialog.getByText('Иван Иванов', { exact: true })).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Читать полностью' })).toBeVisible();
  await expect(dialog.getByText(feedback.text, { exact: true })).toHaveCount(1);
  await expect(dialog.getByRole('img', { name: 'Снимок экрана.png', exact: true })).toBeVisible();
  await expect(dialog.getByRole('img', { name: 'Второй снимок.png', exact: true })).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Описание.pdf', exact: true })).toBeVisible();
  await expect.poll(() => dialog.getByRole('img', { name: 'Снимок экрана.png', exact: true }).evaluate((element) => (element as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
  await expect(dialog.getByRole('button', { name: 'Закрыть', exact: true })).toBeVisible();
  expect(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
  const bounds = (await dialog.boundingBox())!;
  expect(bounds.width).toBeLessThanOrEqual(600);
  expect(bounds.height).toBeLessThan(760);
  await page.screenshot({ path: `../artifacts/feedback-details-${info.project.name}.png` });
  const photo = dialog.getByRole('button', { name: 'Открыть фото 1: Снимок экрана.png', exact: true });
  await photo.focus();
  await page.keyboard.press('Enter');
  const gallery = page.getByRole('dialog', { name: 'Вложения отзыва', exact: true });
  await expect(gallery.getByText('Файл 1 из 3', { exact: true })).toBeVisible();
  await expect(gallery.getByRole('button', { name: 'Предыдущее вложение' })).toBeDisabled();
  await expect(gallery.getByRole('button', { name: 'Увеличить', exact: true })).toBeEnabled();
  await gallery.getByRole('button', { name: 'Увеличить', exact: true }).click();
  await expect(gallery.getByText('125%', { exact: true })).toBeVisible();
  await page.keyboard.press('ArrowRight');
  await expect(gallery.getByText('Файл 2 из 3', { exact: true })).toBeVisible();
  await expect(gallery.getByText('100%', { exact: true })).toBeVisible();
  await gallery.getByRole('button', { name: 'Следующее вложение', exact: true }).click();
  await expect(gallery.getByText('Файл 3 из 3', { exact: true })).toBeVisible();
  await expect(gallery.getByText('Страница 1 из 1', { exact: true })).toBeVisible();
  await expect(gallery.locator('canvas')).toBeVisible();
  await expect(gallery.getByRole('button', { name: 'Следующее вложение' })).toBeDisabled();
  const pdfDownload = page.waitForEvent('download');
  await gallery.getByRole('button', { name: 'Скачать', exact: true }).focus();
  await page.keyboard.press('Enter');
  expect((await pdfDownload).suggestedFilename()).toBe('Описание.pdf');
  await expect(gallery.getByRole('button', { name: 'Скачать', exact: true })).toBeEnabled();
  await expect(gallery.getByRole('button', { name: 'Скачать', exact: true })).toBeFocused();
  await page.keyboard.press('ArrowLeft');
  await expect(gallery.getByText('Файл 2 из 3', { exact: true })).toBeVisible();
  await gallery.getByRole('button', { name: 'Открыть вложение 1: Снимок экрана.png', exact: true }).click();
  await expect(gallery.getByText('Файл 1 из 3', { exact: true })).toBeVisible();
  expect(state.imageReads()).toBe(2);
  const downloaded = page.waitForEvent('download');
  await gallery.getByRole('button', { name: 'Скачать', exact: true }).click();
  expect((await downloaded).suggestedFilename()).toBe('Снимок экрана.png');
  await page.screenshot({ path: `../artifacts/feedback-gallery-${info.project.name}.png` });
  await page.keyboard.press('Escape');
  await expect(gallery).toBeHidden();
  await expect(dialog).toBeVisible();
  await expect(photo).toBeFocused();
  await dialog.getByRole('button', { name: 'Описание.pdf', exact: true }).click();
  await expect(gallery.getByText('Файл 3 из 3', { exact: true })).toBeVisible();
  await expect(gallery.getByText('Страница 1 из 1', { exact: true })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(gallery).toBeHidden();
  await expect(dialog.getByRole('button', { name: 'Описание.pdf', exact: true })).toBeFocused();
  await dialog.getByRole('button', { name: 'Читать полностью' }).click();
  await expect(dialog.getByRole('button', { name: 'Свернуть', exact: true })).toBeVisible();
  await dialog.getByRole('button', { name: 'Свернуть', exact: true }).click();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(open).toBeFocused();
});

test('failed photos have a retry without blocking the other photos', async ({ page }) => {
  await setup(page);
  let denied = true;
  await page.route('**/api/v1/files/45/download', (route) => denied
    ? route.fulfill({ status: 403, json: { detail: 'Недостаточно прав' } })
    : route.fulfill({ status: 200, contentType: 'image/png', body: image }));
  await page.getByRole('button', { name: 'Просмотреть обратную связь №12' }).click();
  const dialog = page.getByRole('dialog', { name: 'Отзыв пользователя', exact: true });
  await expect(dialog.getByText('Фото недоступно', { exact: true })).toBeVisible();
  await expect(dialog.getByRole('img', { name: 'Второй снимок.png', exact: true })).toBeVisible();
  denied = false;
  await dialog.getByRole('button', { name: 'Повторить загрузку фото 1', exact: true }).click();
  await expect(dialog.getByRole('button', { name: 'Открыть фото 1: Снимок экрана.png', exact: true })).toBeEnabled();
});

test('feedback form preserves text and files after failure, blocks edits while sending and clears on success', async ({ page }, info) => {
  await setup(page);
  const trigger = page.getByRole('button', { name: 'Открыть форму обратной связи' });
  if (info.project.name === 'mobile') await page.getByRole('button', { name: 'Прочее', exact: true }).click();
  await expect(trigger).toBeVisible();
  await trigger.click();
  const dialog = page.getByRole('dialog', { name: 'Обратная связь по сервису' });
  const text = dialog.getByRole('textbox', { name: 'Подробное описание ситуации' });
  await dialog.getByRole('button', { name: 'Отправить', exact: true }).click();
  await expect(dialog.getByText(/Опишите ситуацию/).last()).toBeVisible();
  await text.fill('Проблема с заявкой\n' + 'я'.repeat(3100));
  await dialog.locator('input[type=file]').setInputFiles({ name: 'photo.png', mimeType: 'image/png', buffer: Buffer.from('fixture') });
  await expect(dialog.getByText('photo.png', { exact: true })).toBeVisible();
  await page.screenshot({ path: `../artifacts/feedback-form-${info.project.name}.png` });
  await page.route('**/api/v1/feedback/with-files', (route) => route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ detail: 'Файл не удалось проверить. Попробуйте загрузить его позже.' }) }));
  await dialog.getByRole('button', { name: 'Отправить', exact: true }).click();
  await expect(dialog.getByRole('button', { name: 'Отправить', exact: true })).toBeEnabled();
  await expect(text).toHaveValue('Проблема с заявкой\n' + 'я'.repeat(3100));
  await expect(dialog.getByText('photo.png', { exact: true })).toBeVisible();
  let release: () => void = () => {};
  const hold = new Promise<void>((resolve) => { release = resolve; });
  await page.route('**/api/v1/feedback/with-files', async (route) => {
    const request = route.request();
    expect(request.headers()['content-type']).toContain('multipart/form-data');
    expect(request.postData()).toContain('filename="photo.png"');
    await hold;
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: { feedback_id: 13 } }) });
  });
  await dialog.getByRole('button', { name: 'Отправить', exact: true }).click();
  await expect(dialog.getByRole('button', { name: 'Отправляем...' })).toBeDisabled();
  await expect(text).toBeDisabled();
  await expect(dialog.getByRole('button', { name: 'Отмена' })).toBeDisabled();
  release();
  await expect(dialog).toBeHidden();
  await trigger.click();
  await expect(text).toHaveValue('');
  await expect(dialog.getByText('photo.png', { exact: true })).toHaveCount(0);
});
