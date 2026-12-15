/**
 * End-to-end flows against the production build in local mode (synthetic data only).
 * Runs headless (see playwright.config.ts).
 */
import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import { addTransaction, createCashAccount, onboardWithScb, stat } from './helpers';

const desktopOnly = (name: string) => test.skip(name !== 'desktop', 'covered on desktop');

test.describe('core ledger', () => {
  test('onboarding, accounts, transactions, transfer excluded from income/spending, persistence', async ({ page }, info) => {
    desktopOnly(info.project.name);
    await onboardWithScb(page, '10000');
    await createCashAccount(page, '500');

    await page.goto('./#/');
    await addTransaction(page, { type: 'Income', amount: '25000', account: 'SCB (THB)', merchant: 'Freelance client' });
    await addTransaction(page, { type: 'Expense', amount: '120.50', account: 'SCB (THB)', merchant: 'Sukiya' });
    await addTransaction(page, { type: 'Transfer', amount: '2000', account: 'SCB (THB)', to: 'Cash wallet (THB)' });

    // Transfers are not income or spending.
    await expect(stat(page, /^Income ·/)).toHaveText(/25,000\.00/);
    await expect(stat(page, /^Spending ·/)).toHaveText(/120\.50/);
    // Total = 10,000 + 500 + 25,000 − 120.50 (transfer moves money, total unchanged).
    await expect(stat(page, 'Total balance')).toHaveText(/35,379\.50/);

    // Rule-based categorisation picked Food for Sukiya.
    await page.goto('./#/transactions');
    const row = page.getByRole('row', { name: /Sukiya/ });
    await expect(row).toContainText('Food');

    // Data survives a reload (IndexedDB).
    await page.reload();
    await expect(page.getByRole('row', { name: /Sukiya/ })).toBeVisible();
    await page.goto('./#/accounts');
    await expect(page.getByText('32,879.50').first()).toBeVisible(); // SCB: 10,000 + 25,000 − 120.50 − 2,000
    await expect(page.getByText('2,500.00').first()).toBeVisible(); // Cash: 500 + 2,000
  });

  test('edit and delete with undo', async ({ page }, info) => {
    desktopOnly(info.project.name);
    await onboardWithScb(page);
    await addTransaction(page, { type: 'Expense', amount: '99', merchant: 'Spotify' });
    await page.goto('./#/transactions');
    await page.getByRole('row', { name: /Spotify/ }).click();
    const detail = page.getByRole('dialog');
    await detail.getByRole('button', { name: 'Edit' }).click();
    const editor = page.getByRole('dialog', { name: 'Edit transaction' });
    await editor.locator('#tx-amount').fill('149');
    await editor.getByRole('button', { name: 'Save changes' }).click();
    await expect(page.getByRole('row', { name: /Spotify/ })).toContainText('149.00');

    await page.getByRole('row', { name: /Spotify/ }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Delete' }).click();
    await page.getByRole('dialog', { name: /Delete/ }).getByRole('button', { name: 'Delete' }).click();
    await expect(page.getByRole('row', { name: /Spotify/ })).toHaveCount(0);
    await page.getByRole('button', { name: 'Undo' }).click();
    await expect(page.getByRole('row', { name: /Spotify/ })).toBeVisible();
  });

  test('reconciliation records a discrepancy and never creates transactions', async ({ page }, info) => {
    desktopOnly(info.project.name);
    await onboardWithScb(page, '1000');
    await addTransaction(page, { type: 'Expense', amount: '200', merchant: 'BTS' });
    await page.goto('./#/audit');
    await page.getByRole('tab', { name: 'Reconcile' }).click();
    await expect(page.getByRole('region', { name: 'Calculation' })).toContainText('800.00');
    await page.locator('#rc-actual').fill('750');
    await page.getByRole('button', { name: 'Save reconciliation' }).click();
    await expect(page.getByRole('status').filter({ hasText: 'Discrepancy of' })).toContainText(/-฿50\.00/);
    await expect(page.getByText('Nothing has been changed automatically')).toBeVisible();

    await page.getByRole('tab', { name: /Findings/ }).click();
    await expect(page.getByRole('heading', { name: 'Recorded balance does not match the actual balance' })).toBeVisible();

    // Still exactly one transaction.
    await page.goto('./#/transactions');
    await expect(page.locator('tbody tr')).toHaveCount(1);
  });

  test('backup export and restore round-trip', async ({ page }, info) => {
    desktopOnly(info.project.name);
    await onboardWithScb(page);
    await addTransaction(page, { type: 'Expense', amount: '50', merchant: 'GitHub' });
    await page.goto('./#/settings?tab=data');
    const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Download backup (JSON)' }).click()]);
    const path = await download.path();
    const backup = JSON.parse(await readFile(path, 'utf8'));
    expect(backup.format).toBe('foundyledger-backup');
    expect(backup.data.transactions).toHaveLength(1);

    // Change data, then restore the earlier backup.
    await addTransaction(page, { type: 'Expense', amount: '75', merchant: 'Grab' });
    await page.goto('./#/settings?tab=data');
    await page.locator('#restore-file').setInputFiles(path);
    await expect(page.getByText('Backup checked: valid')).toBeVisible();
    await page.getByRole('button', { name: 'Replace my data with this backup' }).click();
    const confirm = page.getByRole('dialog', { name: 'Replace all data?' });
    await confirm.getByRole('textbox').fill('RESTORE');
    await confirm.getByRole('button', { name: 'Restore backup' }).click();
    await expect(confirm).toBeHidden();
    await page.goto('./#/transactions');
    await expect(page.getByRole('row', { name: /GitHub/ })).toBeVisible();
    await expect(page.getByRole('row', { name: /Grab/ })).toHaveCount(0);
  });

  test('works offline after the first load', async ({ page, context }, info) => {
    desktopOnly(info.project.name);
    await onboardWithScb(page);
    await page.evaluate(async () => {
      await navigator.serviceWorker.ready;
    });
    await page.reload(); // now controlled by the service worker
    await context.setOffline(true);
    await page.reload();
    await expect(page.getByRole('heading', { name: 'Overview', level: 1 })).toBeVisible();
    await addTransaction(page, { type: 'Expense', amount: '30', merchant: 'Offline coffee' });
    await page.goto('./#/transactions');
    await expect(page.getByRole('row', { name: /Offline coffee/ })).toBeVisible();
    await context.setOffline(false);
  });

  test('demo mode uses synthetic data and can be left', async ({ page }, info) => {
    desktopOnly(info.project.name);
    await page.goto('./');
    await page.getByRole('button', { name: 'Explore with demo data' }).click();
    await expect(page.getByText(/demo/i).first()).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Overview', level: 1 })).toBeVisible();
    await page.goto('./#/accounts');
    await expect(page.getByText('E-wallet').first()).toBeVisible();
    await expect(page.getByText('SCB Everyday').first()).toBeVisible();
  });
});

test.describe('mobile', () => {
  test('bottom navigation and More sheet', async ({ page }, info) => {
    test.skip(info.project.name !== 'mobile', 'mobile layout only');
    await onboardWithScb(page);
    const nav = page.getByRole('navigation', { name: 'Primary' });
    await expect(nav).toBeVisible();
    await nav.getByRole('link', { name: 'Transactions' }).click();
    await expect(page.getByRole('heading', { name: 'Transactions', level: 1 })).toBeVisible();
    await nav.getByRole('button', { name: 'More' }).click();
    await page.getByRole('dialog').getByRole('link', { name: 'Settings' }).click();
    await expect(page.getByRole('heading', { name: 'Settings', level: 1 })).toBeVisible();
    await expect(page.getByRole('dialog')).toHaveCount(0);

    // Quick add works on a phone too.
    await page.goto('./#/');
    await addTransaction(page, { type: 'Expense', amount: '45', merchant: 'Sukiya' });
    await page.goto('./#/transactions');
    await expect(page.getByText('Sukiya').first()).toBeVisible();
  });
});
