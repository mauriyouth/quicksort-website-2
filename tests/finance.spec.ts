import { test, expect, type Page } from '@playwright/test';
import { startComponentHarness } from './component-harness';

test.use({ channel: 'chromium' });
let harness: Awaited<ReturnType<typeof startComponentHarness>>;
test.beforeAll(async () => {
  harness = await startComponentHarness(`
    import { MemoryRouter } from 'react-router-dom';
    import { Finance } from '@app/ops/finance/Finance';
    createRoot(document.getElementById('root')).render(
      <MemoryRouter><main className="content" style={{ padding: 16, maxWidth: 800 }}><Finance /></main></MemoryRouter>,
    );
  `, { adminStyles: true });
});
test.afterAll(async () => { await harness?.close(); });

const buckets = (not_due: number, a: number, b: number, c: number) => ({ not_due, late_1_30: a, late_31_60: b, late_61_plus: c });
const summary = {
  today: '2026-12-23', month: '2026-12', lastSyncedAt: '2026-12-22T17:10:00Z',
  invoiced: { count: 6, ht: 48250 }, drafts: { count: 2, ht: 13000 },
  toInvoice: { month: '2026-11', ready: { count: 3, ht: 21450 }, blocked: { count: 2, blockers: { cra_not_validated: 2, no_rate: 1 } }, drafted: 1 },
  receivables: {
    count: 5, ttc: 61200, overdueTtc: 26400, buckets: buckets(34800, 12000, 0, 14400),
    clients: [
      { clientId: 'bnp', name: 'BNP CIB', count: 3, ttc: 40800, overdueTtc: 14400, buckets: buckets(26400, 0, 0, 14400), daysLate: 74, via: [{ clientId: 'tw', name: 'Teamwill', ttc: 40800 }] },
      { clientId: 'edf', name: 'EDF', count: 2, ttc: 20400, overdueTtc: 12000, buckets: buckets(8400, 12000, 0, 0), daysLate: 12, via: [] },
    ],
  },
};
const outstanding = {
  today: '2026-12-23',
  toCheck: { count: 1, ttcCents: 780000 }, toPay: { count: 2, ttcCents: 1500000 },
  overdue: { count: 1, ttcCents: 840000 }, dueSoon: { count: 1, ttcCents: 660000 },
  bills: [
    { id: 'b1', employeeId: 'e1', name: 'Ana Lopez', number: 'F-2026-11', periodMonth: '2026-11-01', dueDate: '2026-12-15', amountTtcCents: 840000, status: 'to_pay', overdue: true },
    { id: 'b2', employeeId: 'e2', name: 'Bob Martin', number: 'BM-42', periodMonth: '2026-11-01', dueDate: '2026-12-28', amountTtcCents: 660000, status: 'to_pay', overdue: false },
    { id: 'b3', employeeId: 'e3', name: 'Cleo Diaz', number: '2026-012', periodMonth: '2026-11-01', dueDate: null, amountTtcCents: 780000, status: 'to_check', overdue: false },
  ],
};

async function mock(page: Page, { billsFail = false } = {}) {
  const json = (body: unknown, status = 200) => ({ status, contentType: 'application/json', body: JSON.stringify(body) });
  await page.route(/\/api\/invoicing\?/, (r) => r.fulfill(json(summary)));
  await page.route(/\/api\/freelancer-invoices\?/, (r) => r.fulfill(billsFail ? json({ error: 'Admin access is required.' }, 403) : json(outstanding)));
}

test('shows invoicing, unpaid invoices by end client and freelancer bills', async ({ page }) => {
  await page.setViewportSize({ width: 832, height: 1400 });
  await mock(page);
  await page.goto(harness.url);
  const unpaid = page.getByRole('table', { name: 'Unpaid client invoices' });
  await expect(unpaid.getByRole('row')).toHaveCount(3);
  await expect(unpaid.getByRole('row').nth(1)).toContainText('BNP CIB');
  await expect(unpaid.getByRole('row').nth(1)).toContainText('via Teamwill');
  await expect(unpaid.getByRole('row').nth(1)).toContainText('74 days late');
  await expect(page.getByText('To invoice for November 2026', { exact: true })).toBeVisible();
  await expect(page.getByText('3 consultant-months')).toBeVisible();
  await expect(page.getByRole('list', { name: 'Freelancer bills' }).getByRole('listitem')).toHaveCount(3);
  await expect(page.getByRole('link', { name: 'Open' }).first()).toHaveAttribute('href', '/finance/invoicing/2026/11');
  await page.screenshot({ path: test.info().outputPath('finance.png'), fullPage: true });
});

test('a failing freelancer API leaves the rest of the page working', async ({ page }) => {
  await mock(page, { billsFail: true });
  await page.goto(harness.url);
  await expect(page.getByRole('table', { name: 'Unpaid client invoices' })).toBeVisible();
  await expect(page.getByText('Admin access is required.').first()).toBeVisible();
});
