import { test, expect, type Page } from '@playwright/test';
import { fixtureSupabaseURL, startComponentHarness } from './component-harness';

// About the width a page gets beside the sidebar on a 1155 px laptop window.
test.use({ channel: 'chromium', viewport: { width: 800, height: 1000 } });
let harness: Awaited<ReturnType<typeof startComponentHarness>>;
test.beforeAll(async () => {
  harness = await startComponentHarness(`
    import { BrowserRouter } from 'react-router-dom';
    import { Clients } from '@app/sales/Clients';
    createRoot(document.getElementById('root')).render(<BrowserRouter><main style={{ padding: 16 }}><Clients actorEmail="sam@example.invalid" /></main></BrowserRouter>);
  `, { adminStyles: true });
});
test.afterAll(async () => { await harness?.close(); });

const clientId = '10000000-0000-4000-8000-000000000001';
const contactId = '30000000-0000-4000-8000-000000000001';
const person = (id: string, name: string, title: string, over = {}) => ({
  id, name, title, linkedin_url: `https://www.linkedin.com/in/${id}`, role_family: 'it', role_group: 'decider', level: 'director', start_month: '2024-06-01', end_month: null,
  status: 'current', review_reason: null, review_ok: null, manual_group: null, contact_id: null, suggested_contact_id: null, last_seen_at: '2026-12-14T04:00:00Z', ...over,
});
const account = { client_id: clientId, domain: 'acme.example', watched: true, last_synced_at: '2026-12-14T04:00:00Z', last_error: null, truncated: false, refreshing: false };
const full = () => ({
  configured: true, account: { ...account },
  people: [
    person('p1', 'Robin Vale', 'Directeur des systèmes d’information', { level: 'executive', contact_id: contactId }),
    person('p2', 'Sacha Morel', 'Responsable du laboratoire Intelligence Artificielle et sciences des données appliquées', { role_family: 'data_ai', level: 'head', review_reason: 'missing' }),
    person('p3', 'Noa Petit', 'Acheteuse informatique', { role_family: 'purchasing', role_group: 'buyer', level: 'staff' }),
    person('p4', 'Lou Durand', 'CTO', { status: 'left', end_month: '2026-09-01' }),
    person('p5', 'Max Roy', 'Directeur des achats', { role_family: 'purchasing', suggested_contact_id: contactId }),
  ],
  moves: [{ id: 'm1', person_id: 'p4', kind: 'departure', title: 'CTO', month: '2026-09-01' }, { id: 'm2', person_id: 'p2', kind: 'arrival', title: 'Head of AI', month: '2026-03-01' }],
});

async function mock(page: Page, state: any, reply: (body: any, state: any) => { status?: number; json?: any } | void = () => {}) {
  const stamp = new Date(Date.now() - 12 * 86_400_000 - 3_600_000).toISOString();
  const tables: Record<string, any[]> = {
    sales_clients: [{ id: clientId, name: 'Acme', industry: '', size: '', website: 'https://www.acme.example/fr', location: '', revenue: '', tags: [], health: 'good', owner_email: '', notes: '', last_activity_at: stamp, parent_client_id: null, created_at: stamp, updated_at: stamp }],
    sales_contacts: [{ id: contactId, client_id: clientId, name: 'Robin Vale', role: 'DSI', email: '', phone: '', linkedin: '', notes: '', is_decision_maker: true, last_contact_at: stamp, manager_id: null, next_action: '', next_action_due: null, created_at: stamp, updated_at: stamp }],
  };
  const posts: any[] = [];
  await page.route('**/api/**', (route) => route.fulfill({ status: 503, json: { error: 'Not in this fixture' } }));
  await page.route('**/api/market?**', (route) => route.fulfill(state.fail ? { status: 502, json: { code: 'failed' } } : { json: state }));
  await page.route('**/api/market', (route) => {
    const body = route.request().postDataJSON();
    posts.push(body);
    const answer = reply(body, state) || {};
    return route.fulfill({ status: answer.status ?? 200, json: answer.json ?? { saved: true } });
  });
  await page.route(`${fixtureSupabaseURL}/**`, (route) => {
    const headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 200, headers });
    return route.fulfill({ headers, json: tables[new URL(route.request().url()).pathname.split('/').pop()!] || [] });
  });
  return posts;
}
const open = (page: Page) => page.goto(`${harness.url}sales/clients/${clientId}/market`);
const noOverflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);

test('shows who decides, who is known and who moved', async ({ page }) => {
  await mock(page, full());
  await open(page);
  await expect(page.getByRole('link', { name: 'Market' })).toHaveAttribute('aria-current', 'page');
  const table = page.getByRole('table');
  await expect(table.getByRole('row')).toHaveCount(4);
  await expect(table).not.toContainText('Noa Petit');
  await expect(table.getByRole('button', { name: 'Known, last contact 12 d ago' })).toBeVisible();
  await expect(page.getByRole('listitem').filter({ hasText: 'Lou Durand' })).toContainText('Left');
  await page.screenshot({ path: 'test-results/market-full.png', fullPage: true });
  expect(await noOverflow(page)).toBe(true);
  await page.getByRole('button', { name: 'Purchasing contacts 1' }).click();
  await expect(table).toContainText('Noa Petit');
  await page.getByRole('button', { name: 'Data & AI' }).click();
  await expect(page.getByText('No one in this list')).toBeVisible();
});

test('confirm, set aside, link and remove', async ({ page }) => {
  const posts = await mock(page, full(), (body, state) => {
    const p = state.people.find((x: any) => x.id === body.personId);
    if (body.action === 'confirm_review') p.review_ok = p.review_reason;
    if (body.action === 'set_group') p.manual_group = body.group;
    if (body.action === 'link') p.contact_id = body.contactId;
    if (body.action === 'remove') state.people = state.people.filter((x: any) => x !== p);
  });
  await open(page);
  await page.getByRole('button', { name: 'To review 1' }).click();
  await page.getByRole('button', { name: 'Still correct' }).click();
  await expect(page.getByText('Nothing to review')).toBeVisible();
  await page.getByRole('button', { name: 'Decision-makers 3' }).click();
  await page.getByRole('button', { name: 'Same as your contact Robin Vale?' }).click();
  await expect(page.getByText('Max Roy linked to your contact.')).toBeVisible();
  await page.getByRole('button', { name: 'Actions for Sacha Morel' }).click();
  await page.getByRole('menuitem', { name: 'Not a decision-maker' }).click();
  await expect(page.getByRole('button', { name: 'Set aside 1' })).toBeVisible();
  await page.getByRole('button', { name: 'Actions for Max Roy' }).click();
  await page.getByRole('menuitem', { name: 'Remove person' }).click();
  await expect(page.getByRole('alertdialog')).toContainText('cannot be undone');
  expect(posts.some((p) => p.action === 'remove')).toBe(false);
  await page.getByRole('alertdialog').getByRole('button', { name: 'Remove person' }).click();
  await expect(page.getByRole('button', { name: 'Decision-makers 1' })).toBeVisible();
});

test('a former decision-maker can be removed, and a running refresh is followed to its end', async ({ page }) => {
  const state: any = full();
  state.account.refreshing = true;
  const posts = await mock(page, state, (_body, s) => { s.people = s.people.filter((p: any) => p.id !== 'p4'); });
  await open(page);
  await expect(page.getByRole('button', { name: 'Searching…' })).toBeDisabled();
  state.account.refreshing = false;
  await expect(page.getByRole('button', { name: 'Refresh now' })).toBeEnabled({ timeout: 8000 });
  await page.getByRole('button', { name: 'Former 1' }).click();
  await expect(page.getByRole('table')).toContainText('Left in Sept 2026');
  await page.getByRole('button', { name: 'Actions for Lou Durand' }).click();
  await page.getByRole('menuitem', { name: 'Remove person' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Remove person' }).click();
  await expect(page.getByRole('button', { name: 'Former 0' })).toBeVisible();
  expect(posts).toEqual([{ action: 'remove', personId: 'p4' }]);
});

test('a new account is watched from its website, then refreshed', async ({ page }) => {
  const state: any = { configured: true, account: null, people: [], moves: [] };
  const posts = await mock(page, state, (body, s) => { s.account ??= { ...account, last_synced_at: null }; if (body.action === 'refresh') Object.assign(s, full()); });
  await open(page);
  await expect(page.getByLabel('Company web domain')).toHaveValue('acme.example');
  await page.getByLabel('Second domain (optional)').fill('acme-group.example');
  await page.screenshot({ path: 'test-results/market-start.png', fullPage: true });
  await page.getByRole('button', { name: 'Watch this account' }).click();
  await expect(page.getByRole('table')).toContainText('Robin Vale');
  expect(posts.map((p) => p.action)).toEqual(['watch', 'refresh']);
  expect(posts[0].secondDomain).toBe('acme-group.example');
  await page.getByRole('button', { name: 'Change domain' }).click();
  await expect(page.getByText('A different domain clears this map')).toBeVisible();
  await page.getByRole('button', { name: 'Cancel' }).click();
  await expect(page.getByRole('table')).toContainText('Robin Vale');
});

test('errors say what happened and keep the list', async ({ page }) => {
  await mock(page, full(), () => ({ status: 502, json: { code: 'quota' } }));
  await open(page);
  await page.getByRole('button', { name: 'Refresh now' }).click();
  await expect(page.getByText('The Clay search quota is used up.')).toBeVisible();
  await expect(page.getByRole('table')).toContainText('Robin Vale');
  await page.unrouteAll();
  const state: any = { ...full(), fail: true };
  await mock(page, state);
  await open(page);
  await expect(page.getByText('The account map did not load')).toBeVisible();
  state.fail = false;
  state.configured = false;
  await page.getByRole('button', { name: 'Retry' }).click();
  await expect(page.getByText('Clay is not connected.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Refresh now' })).toBeDisabled();
});

test('a half-written note survives a look at the Market tab, also on a phone', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await mock(page, full());
  await page.goto(`${harness.url}sales/clients/${clientId}`);
  const note = page.getByRole('textbox', { name: 'Activity', exact: true });
  await note.fill('Draft');
  await page.getByRole('link', { name: 'Market' }).click();
  await expect(page.getByRole('table')).toBeVisible();
  await expect(note).toBeHidden();
  expect(await noOverflow(page)).toBe(true);
  await page.screenshot({ path: 'test-results/market-phone.png', fullPage: true });
  await page.getByRole('link', { name: 'Relationship' }).click();
  await expect(note).toHaveValue('Draft');
});
