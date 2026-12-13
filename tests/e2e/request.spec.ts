import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

test('request page and API stay closed and honest without server configuration', async ({
  page,
  request,
}) => {
  await page.goto('/request');
  await expect(page.getByRole('heading', { level: 1 })).toContainText('교육 영상');
  await expect(page.getByRole('form', { name: '영상 제작 요청' })).toBeVisible();
  await expect(page.getByText('영상 제작 요청 기능이 아직 설정되지 않았습니다.')).toBeVisible();
  await expect(page.getByRole('button', { name: '요청 보내기' })).toBeDisabled();
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', /noindex/);
  await expect(page.locator('a[href="/request"]')).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  const axe = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .analyze();
  expect(axe.violations).toEqual([]);

  const response = await request.post('/api/requests', {
    data: { action: 'prepare', code: 'anything' },
  });
  expect(response.status()).toBe(503);
  expect(response.headers()['cache-control']).toContain('no-store');
  expect(await response.json()).toEqual({
    error: '영상 제작 요청 기능이 아직 설정되지 않았습니다.',
  });
  const malformed = await request.post('/api/requests', {
    headers: { 'content-type': 'application/json' },
    data: '{',
  });
  expect(malformed.status()).toBe(503);
});
