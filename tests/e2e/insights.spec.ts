/** Overview hero, monthly comparison, drill-down and page widths (headless, synthetic data). */
import { expect, type Page, test } from '@playwright/test';

async function demo(page: Page) {
  await page.goto('./');
  await page.getByRole('button', { name: 'Explore with demo data' }).click();
  await expect(page.getByRole('heading', { name: 'Overview', level: 1 })).toBeVisible();
}

test.describe('insights', () => {
  test('headline figures sit above the calendar and inside the first screen', async ({ page }) => {
    await demo(page);
    const calendar = (await page.locator('#ov-calendar').boundingBox())!;
    for (const label of [/^Total balance$/, /^Income ·/, /^Spending ·/, /^Net cash flow$/]) {
      const card = page.locator('.card', { has: page.locator('p.label', { hasText: label }) }).first();
      const box = (await card.boundingBox())!;
      expect(box.y + box.height).toBeLessThanOrEqual(calendar.y);
      await expect(card).toBeInViewport({ ratio: 1 });
    }
  });

  test('duplicate from the daily breakdown', async ({ page }) => {
    await demo(page);
    const day = page.locator('#ov-calendar [data-day]').filter({ has: page.locator('.rounded-full.bg-orange-text') }).first();
    await day.click();
    await page.getByRole('button', { name: /^Duplicate / }).first().click();
    await expect(page.getByRole('dialog', { name: 'Add a transaction' }).locator('#tx-amount')).not.toHaveValue('');
  });

  test('add, edit, delete and undo in the daily breakdown, kept after reload', async ({ page }) => {
    await demo(page);
    const today = page.locator('#ov-calendar [aria-current="date"]');
    await today.click();
    const overlay = page.getByRole('dialog').filter({ has: page.getByRole('button', { name: 'Add Transaction' }) });
    await overlay.getByRole('button', { name: 'Add Transaction' }).click();
    const editor = page.getByRole('dialog', { name: 'Add a transaction' });
    await editor.locator('#tx-amount').fill('321');
    await editor.locator('#tx-merchant').fill('Insight cafe');
    await editor.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(overlay.getByText('Insight cafe')).toBeVisible();

    await overlay.getByRole('button', { name: 'Edit Insight cafe' }).click();
    const edit = page.getByRole('dialog', { name: 'Edit transaction' });
    await edit.locator('#tx-amount').fill('432');
    await edit.getByRole('button', { name: 'Save changes' }).click();
    await expect(overlay.getByText(/432\.00/)).toBeVisible();

    await overlay.getByRole('button', { name: 'Delete Insight cafe' }).click();
    await page.getByRole('dialog', { name: 'Delete this transaction?' }).getByRole('button', { name: 'Delete' }).click();
    await expect(overlay.getByText('Insight cafe')).toBeHidden();
    await page.getByRole('button', { name: 'Undo' }).click();
    await expect(overlay.getByText('Insight cafe')).toBeVisible();

    await page.reload();
    await today.click();
    await expect(overlay.getByText('Insight cafe')).toBeVisible();
  });

  test('a month row and a category open the matching transactions', async ({ page }) => {
    await demo(page);
    const rows = page.getByRole('list', { name: 'Monthly comparison' }).getByRole('button');
    await expect(rows).toHaveCount(6);
    await page.getByRole('button', { name: '12 months' }).click();
    await expect(rows).toHaveCount(12);
    await rows.nth(1).click();
    await expect(page.getByRole('heading', { name: 'Transactions', level: 1 })).toBeVisible();
    await expect(page.getByText(/in the selected dates/)).toBeVisible();

    await page.goto('./#/analytics');
    await page.locator('#an-bycat-title').scrollIntoViewIfNeeded();
    await page.locator('section', { has: page.locator('#an-bycat-title') }).getByRole('button').first().click();
    await expect(page).toHaveURL(/transactions\?.*category=/);
    // The chart's opening-date rule is a visible filter that can be removed.
    await page.getByRole('button', { name: /Only what charts count/ }).click();
    await expect(page).not.toHaveURL(/counted=/);
  });

  test('no insights page scrolls sideways', async ({ page }) => {
    await demo(page);
    for (const route of ['', 'analytics', 'reports', 'audit']) {
      await page.goto(`./#/${route}`);
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
      await page.waitForTimeout(400);
      const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      expect(over, route || 'overview').toBeLessThanOrEqual(0);
    }
  });
});
