/** Recurring confirm / record / skip: a transaction only exists once the user asks. Runs headless. */
import { expect, test } from '@playwright/test';
import { onboardWithScb } from './helpers';

test('recurring: confirm, undo, record and skip', async ({ page }) => {
  await onboardWithScb(page, '10000', '2020-01-01');
  await page.goto('./#/recurring');
  await page.getByRole('button', { name: 'New recurring' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.locator('#r-name').fill('Spotify');
  await dialog.locator('#r-amt').fill('139');
  await dialog.getByRole('button', { name: 'Add', exact: true }).click();
  await expect(dialog).toBeHidden();

  const due = page.locator('.card', { has: page.getByRole('heading', { name: /Needs confirmation/ }) });
  await expect(due).toContainText('Spotify');
  await expect(page.getByRole('heading', { name: 'Next 30 days' })).toBeVisible();

  // "Record" still opens the prefilled editor and saves nothing by itself.
  await due.getByRole('button', { name: 'Record' }).click();
  await expect(page.locator('#tx-amount')).toHaveValue(/139/);
  await page.keyboard.press('Escape');

  await due.getByRole('button', { name: 'Confirm' }).click();
  await expect(due).toBeHidden();
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(due).toContainText('Spotify');
  await due.getByRole('button', { name: 'Confirm' }).click();
  await expect(due).toBeHidden();
  await page.goto('./#/accounts');
  await expect(page.getByText('9,861.00').first()).toBeVisible();

  await page.goto('./#/recurring');
  await expect(due).toBeHidden();
  await page.goto('./#/accounts');
  await expect(page.getByText('1 transactions').first()).toBeVisible();
});

test('recurring: skip and undo leave the ledger untouched', async ({ page }) => {
  await onboardWithScb(page, '10000', '2020-01-01');
  await page.goto('./#/recurring');
  await page.getByRole('button', { name: 'New recurring' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.locator('#r-name').fill('Gym');
  await dialog.locator('#r-amt').fill('900');
  await dialog.getByRole('button', { name: 'Add', exact: true }).click();

  const due = page.locator('.card', { has: page.getByRole('heading', { name: /Needs confirmation/ }) });
  await due.getByRole('button', { name: 'Skip' }).click();
  await expect(due).toBeHidden();
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(due).toContainText('Gym');
  await page.goto('./#/accounts');
  await expect(page.getByText('0 transactions').first()).toBeVisible();
});
