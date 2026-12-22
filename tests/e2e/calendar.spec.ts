/**
 * Overview calendar and daily breakdown (synthetic data, local mode, headless).
 */
import { expect, type Page, test } from '@playwright/test';
import { onboardWithScb, stat } from './helpers';

const TZ = 'Asia/Bangkok';

/** YYYY-MM-DD for an instant in the app's time zone. */
function zonedKey(d: Date): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
}
function previousMonthKey(today: string, day: number): string {
  const [y, m] = today.split('-').map(Number) as [number, number];
  const pm = m === 1 ? 12 : m - 1;
  const py = m === 1 ? y - 1 : y;
  return `${py}-${String(pm).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}
const dayCell = (page: Page, key: string) => page.locator(`#ov-calendar [data-day="${key}"]`);

async function addFromOverlay(page: Page, opts: { type: 'Income' | 'Expense'; amount: string; merchant: string; expectDate: RegExp }) {
  await page.getByRole('button', { name: 'Add Transaction', exact: true }).click();
  const editor = page.getByRole('dialog', { name: 'Add a transaction' });
  await expect(editor).toBeVisible();
  await expect(editor.locator('#tx-date')).toHaveValue(opts.expectDate);
  await editor.getByRole('radio', { name: opts.type, exact: true }).click();
  await editor.locator('#tx-amount').fill(opts.amount);
  await editor.locator('#tx-merchant').fill(opts.merchant);
  await editor.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(editor).toBeHidden();
}

test.describe('overview calendar', () => {
  test('select a day, add with the date preselected, edit, delete and undo', async ({ page }, info) => {
    test.skip(info.project.name !== 'desktop', 'covered on desktop; mobile checks the sheet');
    const today = zonedKey(new Date());
    const prev15 = previousMonthKey(today, 15);
    await onboardWithScb(page, '10000', previousMonthKey(today, 1));

    const calendar = page.locator('#ov-calendar');
    await expect(calendar).toBeVisible();
    // The balance hero leads the overview, with the calendar below it.
    const calBox = (await calendar.boundingBox())!;
    const statBox = (await page.locator('.card', { hasText: 'Total balance' }).first().boundingBox())!;
    expect(statBox.y).toBeLessThan(calBox.y);
    await expect(dayCell(page, today)).toHaveAttribute('aria-current', 'date');

    // Today: empty state, then add income with today's date preselected.
    await dayCell(page, today).click();
    const overlay = page.getByRole('dialog').filter({ has: page.getByRole('heading', { name: /^\w+day, / }) });
    await expect(overlay).toBeVisible();
    await expect(overlay.getByText('No transactions on this day')).toBeVisible();
    await addFromOverlay(page, { type: 'Income', amount: '1500', merchant: 'Calendar client', expectDate: new RegExp(`^${today}T`) });
    await expect(overlay.getByText('Calendar client')).toBeVisible();
    await expect(overlay.getByTestId('day-income')).toHaveText(/1,500\.00/);
    await expect(overlay.getByTestId('day-net')).toHaveText(/\+.*1,500\.00/);

    // Edit from the overlay.
    await overlay.getByRole('button', { name: 'Edit Calendar client' }).click();
    const edit = page.getByRole('dialog', { name: 'Edit transaction' });
    await edit.locator('#tx-amount').fill('1750');
    await edit.getByRole('button', { name: 'Save changes' }).click();
    await expect(edit).toBeHidden();
    await expect(overlay.getByTestId('day-income')).toHaveText(/1,750\.00/);

    await overlay.getByRole('button', { name: 'Close' }).click();
    await expect(overlay).toBeHidden();
    await expect(dayCell(page, today)).toHaveAttribute('aria-label', /income .*1,750\.00.*1 transaction/);
    await expect(stat(page, /^Income ·/)).toHaveText(/1,750\.00/);

    // Previous month: navigate, pick the 15th, add an expense dated that day at midday.
    await page.getByRole('button', { name: 'Previous month' }).click();
    await dayCell(page, prev15).click();
    await expect(overlay.getByText('No transactions on this day')).toBeVisible();
    await addFromOverlay(page, { type: 'Expense', amount: '200', merchant: 'Past market', expectDate: new RegExp(`^${prev15}T12:00$`) });
    await expect(overlay.getByTestId('day-expenses')).toHaveText(/200\.00/);
    await expect(overlay.getByTestId('day-net')).toHaveText(/−|-/);

    // Delete with undo from the overlay.
    await overlay.getByRole('button', { name: 'Delete Past market' }).click();
    await page.getByRole('dialog', { name: 'Delete this transaction?' }).getByRole('button', { name: 'Delete' }).click();
    await expect(overlay.getByText('No transactions on this day')).toBeVisible();
    await page.getByRole('button', { name: 'Undo' }).click();
    await expect(overlay.getByText('Past market')).toBeVisible();
    await overlay.getByRole('button', { name: 'Close' }).click();
    await expect(dayCell(page, prev15)).toHaveAttribute('aria-label', /expenses .*200\.00/);

    // Persisted: survives a reload, and Today returns to the current month.
    await page.reload();
    await expect(dayCell(page, today)).toHaveAttribute('aria-label', /1,750\.00/);
    await page.getByRole('button', { name: 'Previous month' }).click();
    await expect(dayCell(page, prev15)).toHaveAttribute('aria-label', /200\.00/);
    await page.getByRole('button', { name: 'Today', exact: true }).click();
    await expect(dayCell(page, today)).toHaveAttribute('aria-pressed', 'true');
  });

  test('explains entries dated before the account opening date', async ({ page }, info) => {
    test.skip(info.project.name !== 'desktop', 'desktop only');
    const today = zonedKey(new Date());
    await onboardWithScb(page); // opening date = today
    const prev15 = previousMonthKey(today, 15);
    await page.getByRole('button', { name: 'Previous month' }).click();
    await dayCell(page, prev15).click();
    await addFromOverlay(page, { type: 'Expense', amount: '80', merchant: 'Before opening', expectDate: new RegExp(`^${prev15}T12:00$`) });
    const overlay = page.getByRole('dialog').filter({ has: page.getByRole('button', { name: 'Add Transaction' }) });
    await expect(overlay.getByText('Before opening')).toBeVisible();
    await expect(overlay.getByText(/dated before its account’s opening balance date/)).toBeVisible();
  });

  test('the daily breakdown is a bottom sheet on phones', async ({ page }, info) => {
    test.skip(info.project.name !== 'mobile', 'mobile layout only');
    const today = zonedKey(new Date());
    await onboardWithScb(page);
    await dayCell(page, today).click();
    const sheet = page.getByRole('dialog').filter({ has: page.getByRole('button', { name: 'Add Transaction' }) });
    await expect(sheet).toBeVisible();
    await page.waitForTimeout(400); // let the slide-up finish
    const box = (await sheet.boundingBox())!;
    const vp = page.viewportSize()!;
    expect(Math.abs(box.y + box.height - vp.height)).toBeLessThanOrEqual(1);
    expect(Math.round(box.width)).toBe(vp.width);
    await expect(sheet.getByRole('button', { name: 'Add Transaction' })).toBeInViewport();
  });
});
