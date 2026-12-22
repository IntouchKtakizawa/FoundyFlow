/** Navigation shell across breakpoints, and theme colour following the in-app theme. */
import { expect, test } from '@playwright/test';
import { addTransaction, onboardWithScb } from './helpers';

test('tablet shows the icon rail without changing the saved sidebar preference', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop', 'covered on desktop');
  await page.setViewportSize({ width: 768, height: 1024 });
  await onboardWithScb(page);
  const nav = page.getByRole('navigation', { name: 'Primary' });
  await expect(nav.getByRole('link', { name: 'Budgets' })).toBeVisible();
  await expect(page.getByRole('button', { name: /sidebar/i })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'More' })).toBeHidden();
  expect(await page.evaluate(() => localStorage.getItem('foundyledger.sidebar'))).toBe('expanded');
  await page.setViewportSize({ width: 1280, height: 900 });
  await expect(page.getByRole('button', { name: 'Collapse sidebar' })).toBeVisible();
});

test('phone bottom bar adds a transaction and the More sheet closes on the current page', async ({ page }, info) => {
  test.skip(info.project.name !== 'mobile', 'mobile layout only');
  await onboardWithScb(page);
  const nav = page.getByRole('navigation', { name: 'Primary' });
  await expect(nav.getByRole('button', { name: 'Add transaction' })).toBeVisible();
  await addTransaction(page, { type: 'Expense', amount: '12', merchant: 'Kiosk' });
  await nav.getByRole('button', { name: 'More' }).click();
  await page.getByRole('dialog').getByRole('link', { name: 'Budgets' }).click();
  await nav.getByRole('button', { name: 'More' }).click();
  await page.getByRole('dialog').getByRole('link', { name: 'Budgets' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
});

test('theme colour follows the chosen theme rather than the device', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'light' });
  await page.goto('./');
  await page.getByRole('button', { name: 'Get started' }).click();
  await page.locator('#ob-theme').selectOption('dark');
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.getByRole('button', { name: 'Skip setup' }).click();
  await expect(page.locator('html')).toHaveClass(/dark/);
  for (const meta of await page.locator('meta[name="theme-color"]').all()) await expect(meta).toHaveAttribute('content', '#121115');
});
