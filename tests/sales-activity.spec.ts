import { test, expect, type Page } from '@playwright/test';
import { fixtureSupabaseURL, startComponentHarness } from './component-harness';

// About the width a page gets beside the sidebar on a laptop.
test.use({ channel: 'chromium', viewport: { width: 800, height: 1000 } });
let harness: Awaited<ReturnType<typeof startComponentHarness>>;
test.beforeAll(async () => {
  harness = await startComponentHarness(`
    import { BrowserRouter, Routes, Route } from 'react-router-dom';
    import { Clients } from '@app/sales/Clients';
    import { People } from '@app/sales/People';
    createRoot(document.getElementById('root')).render(<BrowserRouter><main style={{ padding: 16 }}><Routes>
      <Route path="/sales/people" element={<People actorEmail="sam@example.invalid" />} />
      <Route path="*" element={<Clients actorEmail="sam@example.invalid" />} />
    </Routes></main></BrowserRouter>);
  `, { adminStyles: true });
});
test.afterAll(async () => { await harness?.close(); });

const clientId = '10000000-0000-4000-8000-000000000001';
const personId = '20000000-0000-4000-8000-000000000001';
const day = (offset: number) => { const d = new Date(); d.setDate(d.getDate() + offset); d.setHours(9, 15, 0, 0); return d; };

async function mock(page: Page, { failInsert = false } = {}) {
  const stored = day(-40).toISOString();
  const tables: Record<string, any[]> = {
    sales_clients: [{ id: clientId, name: 'Acme', industry: '', size: '', website: '', location: '', revenue: '', tags: [], health: 'good', owner_email: '', notes: '', last_activity_at: stored, parent_client_id: null, created_at: stored, updated_at: stored }],
    sales_contacts: [{ id: personId, client_id: clientId, name: 'Robin Vale', role: 'CTO', email: '', phone: '', linkedin: '', notes: '', is_decision_maker: true, last_contact_at: stored, manager_id: null, next_action: '', next_action_due: null, created_at: stored, updated_at: stored }],
    sales_activities: [],
  };
  await page.route('**/api/**', (route) => route.fulfill({ status: 503, json: { error: 'Not in this fixture' } }));
  const patches: { table: string; url: string; body: any }[] = [];
  await page.route(`${fixtureSupabaseURL}/**`, async (route) => {
    const request = route.request();
    const table = new URL(request.url()).pathname.split('/').pop()!;
    const headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 200, headers });
    if (request.method() === 'POST' && table === 'sales_activities') {
      if (failInsert) return route.fulfill({ status: 500, headers, json: { message: 'Insert failed' } });
      const row = { id: crypto.randomUUID(), ...request.postDataJSON() };
      tables.sales_activities.push(row);
      return route.fulfill({ status: 201, headers, json: { id: row.id } });
    }
    if (request.method() === 'PATCH') {
      patches.push({ table, url: decodeURIComponent(request.url()), body: request.postDataJSON() });
      return route.fulfill({ status: 204, headers });
    }
    return route.fulfill({ headers, json: tables[table] || [] });
  });
  return { tables, patches };
}

async function pickDay(page: Page, target: Date) {
  await page.getByRole('button', { name: 'Activity date', exact: true }).click();
  const today = new Date();
  const months = (target.getFullYear() - today.getFullYear()) * 12 + target.getMonth() - today.getMonth();
  for (let i = 0; i < Math.abs(months); i++) await page.getByRole('button', { name: months > 0 ? /next month/i : /previous month/i }).click();
  await page.locator('[role=gridcell]:not([data-outside=true])').getByText(String(target.getDate()), { exact: true }).click();
}

test('a planned meeting shows as upcoming and is not a last contact', async ({ page }) => {
  const { tables, patches } = await mock(page);
  await page.goto(`${harness.url}sales/clients/${clientId}`);
  await page.getByRole('textbox', { name: 'Activity', exact: true }).fill('Kick-off');
  await page.getByRole('group', { name: 'Activity type' }).getByRole('button', { name: 'meeting' }).click();
  await pickDay(page, day(3));
  await page.getByLabel('Activity time').fill('09:15');
  await page.locator('#client-activity').screenshot({ path: 'test-results/activity-composer.png' });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await page.getByRole('button', { name: 'Log', exact: true }).click();
  await expect(page.locator('#client-activity').getByText('Upcoming')).toBeVisible();
  expect(tables.sales_activities[0]).toMatchObject({ type: 'meeting', created_at: day(3).toISOString() });
  expect(patches).toEqual([]);
});

test('a call logged later keeps its real date on the contact sheet', async ({ page }) => {
  const { tables, patches } = await mock(page);
  await page.goto(`${harness.url}sales/people?focus=${personId}`);
  await page.getByLabel(/New exchange/).fill('Budget confirmed');
  await page.getByRole('group', { name: 'Channel' }).getByRole('button', { name: 'call' }).click();
  await pickDay(page, day(-2));
  await page.getByLabel('Activity time').fill('09:15');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByText('09:15')).toBeVisible();
  await page.screenshot({ path: 'test-results/activity-contact.png', fullPage: true });
  const iso = day(-2).toISOString();
  expect(tables.sales_activities[0]).toMatchObject({ type: 'call', person_id: personId, created_at: iso });
  expect(patches.map((p) => p.table)).toEqual(['sales_clients', 'sales_contacts']);
  expect(patches[0].body).toEqual({ last_activity_at: iso });
  expect(patches[0].url).toContain(`last_activity_at.lt."${iso}"`);
  expect(patches[1].url).toContain(`last_contact_at.lt."${iso}"`);
});

test('an untouched date is stamped now, and a failed save keeps the text', async ({ page }) => {
  const ok = await mock(page);
  await page.goto(`${harness.url}sales/clients/${clientId}`);
  const text = page.getByRole('textbox', { name: 'Activity', exact: true });
  await text.fill('Quick note');
  const before = Date.now();
  await page.getByRole('button', { name: 'Log', exact: true }).click();
  await expect(text).toHaveValue('');
  expect(new Date(ok.tables.sales_activities[0].created_at).getTime()).toBeGreaterThanOrEqual(before);

  await page.unrouteAll();
  await mock(page, { failInsert: true });
  await text.fill('Do not lose me');
  await page.getByRole('button', { name: 'Log', exact: true }).click();
  await expect(page.getByText('Insert failed').first()).toBeVisible();
  await expect(text).toHaveValue('Do not lose me');
});
