import { expect, type Locator, type Page } from '@playwright/test';

/** Value text of a Stat card, found by its label. */
export function stat(page: Page, label: string | RegExp): Locator {
  return page.locator('.card', { has: page.locator('p.label', { hasText: label }) }).first().locator('p').nth(1);
}

/** Fresh app → onboarding → create an SCB account with an opening balance. */
export async function onboardWithScb(page: Page, opening = '10000', openingDate?: string) {
  await page.goto('./');
  await expect(page.getByRole('heading', { name: 'Welcome to FoundyFlow' })).toBeVisible();
  await page.getByRole('button', { name: 'Get started' }).click();
  await expect(page.getByRole('heading', { name: 'Your preferences' })).toBeVisible();
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page.getByRole('heading', { name: 'Add your first account' })).toBeVisible();
  await page.getByRole('button', { name: 'SCB', exact: true }).click();
  await page.locator('#acct-opening').fill(opening);
  if (openingDate) await page.locator('#acct-date').fill(openingDate);
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByRole('heading', { name: 'You’re ready' })).toBeVisible();
  await page.getByRole('button', { name: 'Go to overview' }).click();
  await expect(page.getByRole('heading', { name: 'Overview', level: 1 })).toBeVisible();
}

export async function createCashAccount(page: Page, opening = '500') {
  await page.goto('./#/accounts?new=1');
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  await dialog.locator('#acct-type').selectOption('cash');
  await dialog.locator('#acct-name').fill('Cash wallet');
  await dialog.locator('#acct-opening').fill(opening);
  await dialog.getByRole('button', { name: 'Create account' }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByText('Cash wallet').first()).toBeVisible();
}

export async function addTransaction(
  page: Page,
  opts: { type: 'Income' | 'Expense' | 'Transfer'; amount: string; account?: string; to?: string; merchant?: string },
) {
  await page.getByRole('button', { name: /^Add( transaction)?$/ }).first().click();
  const dialog = page.getByRole('dialog', { name: 'Add a transaction' });
  await expect(dialog).toBeVisible();
  await dialog.getByRole('radio', { name: opts.type, exact: true }).click();
  await dialog.locator('#tx-amount').fill(opts.amount);
  if (opts.account) await dialog.locator('#tx-account').selectOption({ label: opts.account });
  if (opts.to) await dialog.locator('#tx-to').selectOption({ label: opts.to });
  if (opts.merchant) await dialog.locator('#tx-merchant').fill(opts.merchant);
  await dialog.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(dialog).toBeHidden();
}
