/** Savings goals: full lifecycle, on desktop and mobile. Runs headless. */
import { expect, test } from '@playwright/test';
import { onboardWithScb } from './helpers';

test('savings goals: create, contribute, withdraw, edit, archive, delete', async ({ page }) => {
  await onboardWithScb(page, '10000');
  await page.goto('./#/budgets');
  await page.getByRole('tab', { name: 'Savings goals' }).click();
  await expect(page.getByText('No savings goals yet')).toBeVisible();

  const dialog = page.getByRole('dialog');
  await page.getByRole('button', { name: 'New goal' }).click();
  await dialog.getByRole('button', { name: 'Create goal' }).click();
  await expect(dialog.getByText('Give the goal a name.')).toBeVisible();
  await dialog.locator('#g-name').fill('Japan trip');
  await dialog.locator('#g-target').fill('60000');
  const nextYear = new Date().getFullYear() + 1;
  await dialog.locator('#g-date').fill(`${nextYear}-12-01`);
  await dialog.getByRole('button', { name: 'Create goal' }).click();
  await expect(dialog).toBeHidden();

  const card = page.getByRole('article', { name: 'Japan trip' });
  await expect(card).toContainText('a month');

  await card.getByRole('button', { name: 'Add money' }).click();
  await dialog.locator('#g-amount').fill('15000');
  await dialog.getByRole('button', { name: 'Add', exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect(card).toContainText('15,000.00');
  await expect(card).toContainText('25%');

  // Withdrawing more than was saved is refused.
  await card.getByRole('button', { name: 'Withdraw' }).click();
  await dialog.locator('#g-amount').fill('20000');
  await dialog.getByRole('button', { name: 'Withdraw' }).click();
  await expect(dialog.getByText(/withdraw at most/)).toBeVisible();
  await dialog.locator('#g-amount').fill('5000');
  await dialog.getByRole('button', { name: 'Withdraw' }).click();
  await expect(dialog).toBeHidden();
  await expect(card).toContainText('10,000.00');

  // Edit straight after contributing uses the latest revision; currency is locked.
  await card.getByRole('button', { name: 'Edit Japan trip' }).click();
  await expect(dialog.locator('#g-cur')).toBeDisabled();
  await dialog.locator('#g-name').fill('Kyoto trip');
  await dialog.locator('#g-date').fill('');
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect(dialog).toBeHidden();
  const renamed = page.getByRole('article', { name: 'Kyoto trip' });
  await expect(renamed).toContainText('No target date');

  // Another currency is totalled separately, never summed.
  await page.getByRole('button', { name: 'New goal' }).click();
  await dialog.locator('#g-name').fill('Laptop');
  await dialog.locator('#g-target').fill('1000');
  await dialog.locator('#g-cur').selectOption('USD');
  await dialog.locator('#g-saved').fill('250');
  await dialog.getByRole('button', { name: 'Create goal' }).click();
  await expect(page.locator('p.label', { hasText: 'Saved in THB' })).toBeVisible();
  await expect(page.locator('p.label', { hasText: 'Saved in USD' })).toBeVisible();

  await page.reload();
  await expect(renamed).toContainText('10,000.00');

  await renamed.getByRole('button', { name: 'Archive Kyoto trip' }).click();
  await expect(renamed).toBeHidden();
  await page.getByRole('button', { name: 'Archived', exact: true }).click();
  await renamed.getByRole('button', { name: 'Restore Kyoto trip' }).click();
  await page.getByRole('button', { name: 'Active', exact: true }).click();

  await renamed.getByRole('button', { name: 'Delete Kyoto trip' }).click();
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(renamed).toBeVisible();
  await renamed.getByRole('button', { name: 'Delete Kyoto trip' }).click();
  await dialog.getByRole('button', { name: 'Delete goal' }).click();
  await expect(renamed).toBeHidden();

  // Goals never touch the ledger.
  await page.goto('./#/accounts');
  await expect(page.getByText('10,000.00').first()).toBeVisible();
  await expect(page.getByText('0 transactions').first()).toBeVisible();
});
