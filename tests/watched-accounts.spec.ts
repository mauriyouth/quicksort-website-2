import { test, expect, type Page } from '@playwright/test';
import { fixtureSupabaseURL, startComponentHarness } from './component-harness';

test.use({ channel: 'chromium' });
let harness: Awaited<ReturnType<typeof startComponentHarness>>;
test.beforeAll(async () => {
  harness = await startComponentHarness(`
    import { WatchedAccountsPanel } from '@app/WatchedAccountsPanel';
    createRoot(document.getElementById('root')).render(
      <main className="content" style={{ padding: 16, maxWidth: 800 }}>
        <section className="panel"><WatchedAccountsPanel headingId="w" onOpenClient={(id) => { document.title = 'open:' + id; }} /></section>
      </main>,
    );
  `, { adminStyles: true });
});
test.afterAll(async () => { await harness?.close(); });

const acme = '41000000-0000-4000-8000-000000000001';
const globex = '41000000-0000-4000-8000-000000000002';
const initech = '41000000-0000-4000-8000-000000000003';
const recent = new Date(Date.now() - 20 * 86400000).toISOString().slice(0, 8) + '01';
const person = (id: string, client_id: string, name: string, extra: object = {}) => ({
  id, client_id, name, status: 'current', role_group: 'decider', manual_group: null, review_reason: null, review_ok: null, ...extra,
});

async function mock(page: Page, { empty = false } = {}) {
  const requests: string[] = [];
  await page.route(`${fixtureSupabaseURL}/**`, async route => {
    const url = new URL(route.request().url());
    requests.push(url.pathname + url.search);
    const reply = (body: unknown) => route.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' }, body: JSON.stringify(body) });
    if (route.request().method() === 'OPTIONS') return reply({});
    if (url.pathname.endsWith('/market_accounts')) return reply(empty ? [] : [
      { client_id: globex, domain: 'globex.example', last_synced_at: '2026-12-15T08:00:00Z', last_error: null, sales_clients: { name: 'Globex', industry: 'Banking' } },
      { client_id: acme, domain: 'acme.example', last_synced_at: '2026-12-15T08:00:00Z', last_error: 'quota', sales_clients: { name: 'Acme', industry: 'Energy' } },
      { client_id: initech, domain: 'initech.example', last_synced_at: null, last_error: null, sales_clients: { name: 'Initech', industry: ' Banking ' } },
    ]);
    if (url.pathname.endsWith('/market_people')) return reply([
      person('p1', acme, 'Ada Martin'),
      person('p2', acme, 'Ben Okafor', { review_reason: 'missing' }),
      person('p3', acme, 'Cleo Diaz', { role_group: 'none' }),
      person('p4', globex, 'Dan Wu'),
    ]);
    if (url.pathname.endsWith('/market_moves')) return reply([
      { id: 'm1', person_id: 'p1', kind: 'arrival', title: 'Chief Data Officer', month: recent },
      { id: 'm2', person_id: 'p3', kind: 'departure', title: '', month: recent },
    ]);
    return reply([]);
  });
  return requests;
}

test('lists watched accounts, busiest first, and opens the client', async ({ page }) => {
  await page.setViewportSize({ width: 832, height: 700 });
  const requests = await mock(page);
  await page.goto(harness.url);
  const rows = page.getByRole('list').getByRole('listitem');
  await expect(rows).toHaveCount(3);
  // Acme has a decision-maker move: it comes first, Globex (no move) after.
  await expect(rows.nth(0)).toContainText('Acme');
  await expect(rows.nth(0)).toContainText('2 decision-makers');
  await expect(rows.nth(0)).toContainText('Ada Martin · arrived · Chief Data Officer');
  await expect(rows.nth(0)).toContainText('1 to review');
  await expect(rows.nth(0)).toContainText('Refresh failed');
  // A set-aside person's departure is not a decision-maker move.
  await expect(rows.nth(0)).not.toContainText('other move');
  await expect(rows.nth(1)).toContainText('Globex');
  await expect(rows.nth(1)).toContainText('No move in the last 90 days');
  await expect(page.getByText('3 accounts · 1 with moves in the last 90 days')).toBeVisible();
  expect(requests.some(r => r.includes('/market_accounts') && r.includes('watched=eq.true'))).toBe(true);
  await page.screenshot({ path: test.info().outputPath('watched-accounts.png') });
  await rows.nth(0).getByRole('button').click();
  await expect(page).toHaveTitle(`open:${acme}`);
});

test('groups accounts by industry, all of them first', async ({ page }) => {
  await mock(page);
  await page.goto(harness.url);
  const tabs = page.getByRole('tab');
  // All first, then industries by how many accounts they hold.
  await expect(tabs).toHaveText(['All 3', 'Banking 2', 'Energy 1']);
  await expect(tabs.first()).toHaveAttribute('aria-selected', 'true');
  await page.getByRole('tab', { name: /Banking/ }).click();
  const rows = page.getByRole('list').getByRole('listitem');
  await expect(rows).toHaveCount(2);
  await expect(rows.nth(0)).toContainText('Globex');
  await expect(rows.nth(1)).toContainText('Initech');
  await expect(rows.nth(1)).toContainText('never updated');
  await expect(page.getByText('2 accounts · 0 with moves in the last 90 days')).toBeVisible();
  await expect(page.getByRole('tab', { name: /Banking/ })).toHaveAttribute('aria-selected', 'true');
  await page.mouse.move(0, 0);
  await page.waitForTimeout(400);
  await page.screenshot({ path: test.info().outputPath('watched-accounts-banking.png') });
});

test('explains how to watch an account when none is', async ({ page }) => {
  await mock(page, { empty: true });
  await page.goto(harness.url);
  await expect(page.getByText('No account is watched yet.', { exact: false })).toBeVisible();
});
