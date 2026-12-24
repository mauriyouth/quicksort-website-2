import { test, expect, type Page } from '@playwright/test';
import { fixtureSupabaseURL, startComponentHarness } from './component-harness';

test.use({ channel: 'chromium' });
let harness: Awaited<ReturnType<typeof startComponentHarness>>;
test.beforeAll(async () => {
  harness = await startComponentHarness(`
    import { WatchedIndustries } from '@app/sales/WatchedIndustries';
    createRoot(document.getElementById('root')).render(
      <main className="content" style={{ padding: 16, maxWidth: 800 }}>
        <section className="panel"><WatchedIndustries onOpenClient={(id) => { document.title = 'open:' + id; }} /></section>
      </main>,
    );
  `, { adminStyles: true });
});
test.afterAll(async () => { await harness?.close(); });

const acme = '41000000-0000-4000-8000-000000000001';
const globex = '41000000-0000-4000-8000-000000000002';
const initech = '41000000-0000-4000-8000-000000000003';
const hooli = '41000000-0000-4000-8000-000000000004';
const recent = new Date(Date.now() - 20 * 86400000).toISOString().slice(0, 8) + '01';
const person = (id: string, client_id: string, name: string, extra: object = {}) => ({
  id, client_id, name, status: 'current', role_group: 'decider', manual_group: null, review_reason: null, review_ok: null, ...extra,
});

async function mock(page: Page, { empty = false } = {}) {
  await page.route(`${fixtureSupabaseURL}/**`, async route => {
    const url = new URL(route.request().url());
    const reply = (body: unknown) => route.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' }, body: JSON.stringify(body) });
    if (route.request().method() === 'OPTIONS') return reply({});
    if (url.pathname.endsWith('/market_accounts')) return reply(empty ? [] : [
      { client_id: globex, domain: 'globex.example', last_synced_at: '2026-12-15T08:00:00Z', last_error: null, sales_clients: { name: 'Globex', industry: 'Banking' } },
      { client_id: acme, domain: 'acme.example', last_synced_at: '2026-12-15T08:00:00Z', last_error: 'quota', sales_clients: { name: 'Acme', industry: 'Energy' } },
      { client_id: initech, domain: 'initech.example', last_synced_at: null, last_error: null, sales_clients: { name: 'Initech', industry: ' Banking ' } },
      { client_id: hooli, domain: 'hooli.example', last_synced_at: null, last_error: null, sales_clients: { name: 'Hooli', industry: '' } },
    ]);
    if (url.pathname.endsWith('/market_people')) return reply([
      person('p1', acme, 'Ada Martin'),
      person('p2', acme, 'Ben Okafor', { review_reason: 'missing' }),
      person('p4', globex, 'Dan Wu'),
      person('p5', initech, 'Eve Roy'),
    ]);
    if (url.pathname.endsWith('/market_moves')) return reply([
      { id: 'm1', person_id: 'p1', kind: 'arrival', title: 'Chief Data Officer', month: recent },
      { id: 'm2', person_id: 'p5', kind: 'role_change', title: 'CIO', month: recent },
    ]);
    return reply([]);
  });
}

test('sums watched accounts per industry and opens a client', async ({ page }) => {
  await page.setViewportSize({ width: 832, height: 600 });
  await mock(page);
  await page.goto(harness.url);
  const rows = page.getByRole('list', { name: 'Watched accounts by industry' }).getByRole('listitem');
  await expect(rows).toHaveCount(3);
  await expect(page.getByText('4 accounts · 2 industries')).toBeVisible();
  // Banking (2, " Banking " trimmed into it) first, Energy next, no industry last.
  await expect(rows.nth(0)).toContainText('Banking2');
  await expect(rows.nth(0)).toContainText('2 decision-makers · 1 move in 90 days');
  await expect(rows.nth(0).getByRole('button').first()).toContainText('Initech');
  await expect(rows.nth(1)).toContainText('Energy');
  await expect(rows.nth(1)).toContainText('1 to review');
  await expect(rows.nth(2)).toContainText('No industry');
  await page.screenshot({ path: test.info().outputPath('watched-industries.png') });
  await rows.nth(1).getByRole('button', { name: /Acme/ }).click();
  await expect(page).toHaveTitle(`open:${acme}`);
});

test('says how to start watching when nothing is watched', async ({ page }) => {
  await mock(page, { empty: true });
  await page.goto(harness.url);
  await expect(page.getByText('No account is watched yet.', { exact: false })).toBeVisible();
});
