import { expect, test } from '@playwright/test';
import { addTransaction, onboardWithScb } from './helpers';

test('CSV rows matching a hand entry are skipped unless included', async ({ page }) => {
  await onboardWithScb(page);
  await addTransaction(page, { type: 'Expense', amount: '85', merchant: 'Sukiya' });
  await page.goto('./#/settings?tab=data');
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Bangkok' }).format(new Date());
  const csv = `date,amount,type,merchant\n${today},85,expense,SUKIYA Siam\n${today},40,expense,MRT`;
  await page.locator('#csv-file').setInputFiles({ name: 'bank.csv', mimeType: 'text/csv', buffer: Buffer.from(csv) });
  await expect(page.getByText('1 possible duplicate', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Import 1 transaction', exact: true })).toBeVisible();
  const include = page.getByRole('checkbox', { name: 'Include line 2 anyway' });
  await expect(include).not.toBeChecked();
  await include.check();
  await page.getByRole('button', { name: 'Import 2 transactions' }).click();
  await expect(page.getByText('Imported 2 transactions')).toBeVisible();
});

test('theme picker and section tabs work from the keyboard and persist', async ({ page }) => {
  await onboardWithScb(page);
  await page.goto('./#/settings');
  await expect(page.locator('#s-cur')).toHaveValue('THB');
  await expect(page.getByRole('group', { name: 'Formatting preview' })).toContainText('123,456.78');
  await page.locator('label', { has: page.getByRole('radio', { name: /Dark/ }) }).click();
  await expect(page.locator('html')).toHaveClass(/dark/);
  await page.reload();
  await expect(page.getByRole('radio', { name: /Dark/ })).toBeChecked();
  await page.getByRole('tab', { name: 'General' }).focus();
  await page.keyboard.press('End');
  await expect(page.getByRole('tab', { name: 'About' })).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByRole('tab', { name: 'About' })).toBeInViewport();
});
