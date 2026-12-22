import { expect, test, type Page, type TestInfo } from '@playwright/test';
import { addTransaction, createCashAccount, onboardWithScb } from './helpers';

const isMobile = (info: TestInfo) => info.project.name === 'mobile';
/** A transaction row: table row on desktop, list item on a phone. */
const row = (page: Page, info: TestInfo, name: string) =>
  isMobile(info) ? page.getByRole('listitem').filter({ hasText: name }).filter({ hasNot: page.getByRole('button', { name: /^Remove filter/ }) }) : page.getByRole('row', { name: new RegExp(name) });
const editorDialog = (page: Page) => page.getByRole('dialog', { name: 'Add a transaction' });

async function seed(page: Page) {
  await onboardWithScb(page);
  await addTransaction(page, { type: 'Expense', amount: '120', merchant: 'Sukiya' });
  await addTransaction(page, { type: 'Income', amount: '500', merchant: 'Client' });
  await page.goto('./#/transactions');
}

test.describe('transactions', () => {
  test('duplicate from a row and save and add another', async ({ page }, info) => {
    await seed(page);
    await page.getByRole('button', { name: 'Duplicate Sukiya' }).click();
    const editor = editorDialog(page);
    await expect(editor.locator('#tx-amount')).toHaveValue('120.00');
    await expect(editor.locator('#tx-merchant')).toHaveValue('Sukiya');
    // A copy made straight away is a likely duplicate and must be confirmed.
    await editor.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(editor.getByRole('alert')).toContainText('already recorded');
    await editor.getByRole('button', { name: 'Save anyway' }).click();
    await expect(editor).toBeHidden();
    await expect(row(page, info, 'Sukiya')).toHaveCount(2);

    await page.locator('#main').getByRole('button', { name: 'Add', exact: true }).click();
    await editor.locator('#tx-amount').fill('45');
    await editor.locator('#tx-merchant').fill('Grab');
    await editor.getByRole('button', { name: 'Save and add another' }).click();
    await expect(editor.getByRole('status')).toContainText('saved');
    await expect(editor.locator('#tx-amount')).toHaveValue('');
    // A recent-merchant chip fills the merchant in one tap; Ctrl+Enter saves.
    await editor.getByRole('group', { name: 'Recent merchants' }).getByRole('button', { name: 'Sukiya' }).click();
    await expect(editor.locator('#tx-merchant')).toHaveValue('Sukiya');
    await editor.locator('#tx-amount').fill('60');
    await editor.locator('#tx-amount').press('Control+Enter');
    await expect(editor).toBeHidden();
    await expect(row(page, info, 'Sukiya')).toHaveCount(3);
    await expect(row(page, info, 'Grab')).toHaveCount(1);
  });

  test('save, apply, rename and delete a template', async ({ page }, info) => {
    await seed(page);
    const editor = editorDialog(page);
    await page.locator('#main').getByRole('button', { name: 'Add', exact: true }).click();
    await editor.locator('#tx-amount').fill('35');
    await editor.locator('#tx-merchant').fill('BTS');
    await editor.getByRole('button', { name: 'Save as template' }).click();
    await editor.locator('#tx-template-name').fill('Commute');
    await editor.getByRole('button', { name: 'Save template' }).click();
    await expect(editor.getByRole('status')).toContainText('Template “Commute” saved');
    await editor.getByRole('button', { name: 'Cancel' }).click();

    await page.locator('#main').getByRole('button', { name: 'Add', exact: true }).click();
    await editor.getByRole('group', { name: 'Templates' }).getByRole('button', { name: 'Commute' }).click();
    await expect(editor.locator('#tx-amount')).toHaveValue('35.00');
    await expect(editor.locator('#tx-merchant')).toHaveValue('BTS');
    await editor.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(row(page, info, 'BTS')).toHaveCount(1);

    await page.getByRole('button', { name: 'Templates' }).click();
    const manager = page.getByRole('dialog', { name: 'Templates' });
    await manager.getByRole('button', { name: 'Rename Commute' }).click();
    await manager.getByLabel('Template name').fill('Train');
    await manager.getByRole('button', { name: 'Rename', exact: true }).click();
    // Renaming keeps the rest of the template.
    await expect(manager.getByRole('listitem')).toContainText(/Train.*35\.00/);
    await manager.getByRole('button', { name: 'Delete Train' }).click();
    await manager.getByRole('button', { name: 'Delete', exact: true }).click();
    await expect(manager.getByText('No templates yet')).toBeVisible();
  });

  test('filters, chips and deep links', async ({ page }, info) => {
    await seed(page);
    await createCashAccount(page);
    await page.goto('./#/transactions');
    await page.getByRole('button', { name: 'Filters' }).click();
    const panel = page.getByRole('region', { name: 'Filters' });
    await panel.getByRole('group', { name: 'Type' }).getByRole('button', { name: 'Income' }).click();
    await expect(page).toHaveURL(/type=income/);
    await expect(row(page, info, 'Client')).toHaveCount(1);
    await expect(row(page, info, 'Sukiya')).toHaveCount(0);
    await panel.getByRole('group', { name: 'Type' }).getByRole('button', { name: 'Expense' }).click();
    await expect(row(page, info, 'Sukiya')).toHaveCount(1);
    await panel.locator('#f-max').fill('200');
    await expect(row(page, info, 'Client')).toHaveCount(0);
    await page.getByRole('button', { name: 'Clear all' }).click();
    await expect(row(page, info, 'Client')).toHaveCount(1);
    await expect(page).not.toHaveURL(/type=/);

    // A link followed while the page is already open applies its filters.
    await page.evaluate(() => (location.hash = '#/transactions?type=expense'));
    await expect(row(page, info, 'Client')).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Remove filter Expense' })).toBeVisible();
    // "/" focuses search and keeps the applied filters.
    await page.getByRole('heading', { name: 'Transactions', level: 1 }).click();
    await page.keyboard.press('/');
    await expect(page.getByRole('searchbox')).toBeFocused();
    await expect(page).toHaveURL(/type=expense/);

    // Currency deep link, as sent by a chart drill-down.
    await page.evaluate(() => (location.hash = '#/transactions?type=expense,refund&currency=JPY'));
    await expect(page.getByText('No transactions match')).toBeVisible();
    await page.getByRole('button', { name: 'Remove filter JPY' }).click();
    await expect(row(page, info, 'Sukiya')).toHaveCount(1);

    await page.goto('./#/transactions?from=2000-01-01&to=2000-01-31');
    await expect(page.getByText('No transactions match')).toBeVisible();
    await page.getByRole('button', { name: 'Clear all' }).click();
    await expect(row(page, info, 'Sukiya')).toHaveCount(1);
  });

  test('bulk selection and keyboard row shortcuts', async ({ page }, info) => {
    await seed(page);
    if (isMobile(info)) {
      await page.getByRole('button', { name: 'Select', exact: true }).click();
    } else {
      await row(page, info, 'Sukiya').getByRole('button', { name: 'Sukiya', exact: true }).focus();
      await page.keyboard.press('e');
      const edit = page.getByRole('dialog', { name: 'Edit transaction' });
      await expect(edit).toBeVisible();
      await edit.getByRole('button', { name: 'Cancel' }).click();
    }
    await page.getByRole('checkbox', { name: 'Select Sukiya' }).check();
    await expect(page.getByText('1 selected')).toBeVisible();
    await page.getByRole('button', { name: 'Delete', exact: true }).click();
    await page.getByRole('dialog', { name: /Delete/ }).getByRole('button', { name: 'Delete' }).click();
    await expect(row(page, info, 'Sukiya')).toHaveCount(0);
    await page.getByRole('button', { name: 'Undo' }).click();
    await expect(row(page, info, 'Sukiya')).toHaveCount(1);
  });
});
