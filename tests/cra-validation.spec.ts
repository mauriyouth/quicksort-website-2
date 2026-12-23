import { test, expect, type Page } from '@playwright/test';
import { fixtureSupabaseURL, startComponentHarness } from './component-harness';

// The team CRA page (/hr/cra/:year/:month) and the HR Overview panel: states, validate, reopen.
test.use({ channel: 'chromium', viewport: { width: 1000, height: 900 } });
let harness: Awaited<ReturnType<typeof startComponentHarness>>;
test.beforeAll(async () => {
  harness = await startComponentHarness(`
    import { BrowserRouter, Routes, Route } from '${process.cwd()}/apps/admin/node_modules/react-router-dom';
    import { TeamCraPage, CraOverviewPanel } from '@app/cra/TeamCra';
    createRoot(document.getElementById('root')).render(<BrowserRouter><main style={{ padding: 24 }}><Routes>
      <Route path="/hr" element={<CraOverviewPanel />} />
      <Route path="/hr/cra" element={<TeamCraPage />} />
      <Route path="/hr/cra/:year/:month" element={<TeamCraPage />} />
      <Route path="*" element={<p>elsewhere</p>} />
    </Routes></main></BrowserRouter>);
  `, { adminStyles: true });
});
test.afterAll(async () => { await harness?.close(); });

const ids = ['41000000-0000-4000-8000-000000000001', '41000000-0000-4000-8000-000000000002', '41000000-0000-4000-8000-000000000003', '41000000-0000-4000-8000-000000000004'];
const weekdays = (month: string, last = 31) => Array.from({ length: last }, (_, i) => `${month}-${String(i + 1).padStart(2, '0')}`)
  .filter(day => { const d = new Date(`${day}T00:00:00Z`); return d.getUTCMonth() + 1 === Number(month.slice(5)) && d.getUTCDay() % 6 !== 0; });
function team(month: string) {
  const days = weekdays(month).filter(day => !['2026-11-11', '2026-12-25'].includes(day));
  const work = (list: string[]) => list.map(day => ({ day, part: 'full', status: 'client_project', project_id: '42000000-0000-4000-8000-000000000001' }));
  const base = { role: 'Consultant', contract_type: 'CDI', start_date: '2025-01-01', end_date: null, updated_at: '2026-11-28T10:00:00Z', invoiced: false, validated_at: null, validated_by: null };
  const project = (n: number) => [{ project_id: '42000000-0000-4000-8000-000000000001', title: 'Data platform', client_name: 'BNP (Teamwill)', days: n }];
  return [
    { ...base, employee_id: ids[0], person_id: 'p1', full_name: 'Alice Martin', version: 3, entries: work(days), projects: project(days.length) },
    { ...base, employee_id: ids[1], person_id: 'p2', full_name: 'Karim Benali', version: 2, entries: work(days.slice(0, 5)), projects: project(5) },
    { ...base, employee_id: ids[2], person_id: 'p3', full_name: 'Sophie Laurent', version: 0, updated_at: null, entries: [], projects: [] },
    { ...base, employee_id: ids[3], person_id: 'p4', full_name: 'Tom Roux', version: 4, entries: work(days), projects: project(days.length), validated_at: '2026-12-03T09:00:00Z', validated_by: 'hr@example.invalid' },
  ];
}
async function mock(page: Page) {
  const calls: { fn: string; body: Record<string, unknown> }[] = [];
  const validated = new Map<string, string>();
  await page.route(`${fixtureSupabaseURL}/**`, async route => {
    const fn = new URL(route.request().url()).pathname.split('/').pop() ?? '';
    const reply = (body: unknown, status = 200) => route.fulfill({ status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(body) });
    if (route.request().method() === 'OPTIONS') return reply({});
    const body = route.request().postDataJSON() ?? {};
    calls.push({ fn, body });
    if (fn === 'cra_team_month') {
      const month = String(body.target_month).slice(0, 7);
      return reply(team(month).map(row => validated.has(row.employee_id) ? { ...row, validated_at: '2026-12-22T09:00:00Z', validated_by: 'admin@example.invalid' } : row));
    }
    if (fn === 'cra_validate_month') { validated.set(String(body.target_employee), 'yes'); return reply({ version: body.expected_version, entries: [], updated_at: null, updated_by: null, invoiced: false, validated_at: '2026-12-22T09:00:00Z', validated_by: 'admin@example.invalid' }); }
    if (fn === 'cra_unvalidate_month') return reply({ version: 4, entries: [], updated_at: null, updated_by: null, invoiced: false, validated_at: null, validated_by: null });
    return reply({ message: `Unexpected ${fn}` }, 404);
  });
  return calls;
}

test('team page lists every state and validates with the version shown', async ({ page }) => {
  const calls = await mock(page);
  await page.goto(`${harness.url.replace(/\/$/, "")}/hr/cra/2026/11`);
  const table = page.getByRole('table', { name: /CRA/ });
  await expect(table.getByRole('row')).toHaveCount(5);
  // Attention order: missing, in progress, complete, validated.
  await expect(table.getByRole('row').nth(1)).toContainText('Sophie Laurent');
  await expect(table.getByRole('row').nth(1)).toContainText('Missing');
  await expect(table.getByRole('row').nth(2)).toContainText('In progress');
  await expect(table.getByRole('row').nth(3)).toContainText('Complete');
  await expect(table.getByRole('row').nth(4)).toContainText('By hr@example.invalid');
  await page.screenshot({ path: 'test-results/cra-team-page.png', fullPage: true });
  await table.getByRole('row', { name: /Alice Martin/ }).getByRole('button', { name: 'Validate' }).click();
  await expect(page.getByText('Alice Martin’s CRA is validated.')).toBeVisible();
  expect(calls.find(c => c.fn === 'cra_validate_month')?.body).toEqual({ target_employee: ids[0], target_month: '2026-11-01', expected_version: 3 });
  await page.getByRole('tab', { name: /Missing/ }).click();
  await expect(table.getByRole('row')).toHaveCount(2);
});

test('validate all only takes complete CRAs; reopen calls unvalidate', async ({ page }) => {
  const calls = await mock(page);
  await page.goto(`${harness.url.replace(/\/$/, "")}/hr/cra/2026/11`);
  await page.getByRole('button', { name: 'Validate all complete (1)' }).click();
  await expect(page.getByText('1 CRA validated.')).toBeVisible();
  expect(calls.filter(c => c.fn === 'cra_validate_month').map(c => c.body.target_employee)).toEqual([ids[0]]);
  await page.getByRole('row', { name: /Tom Roux/ }).getByRole('button', { name: 'Reopen' }).click();
  expect(calls.find(c => c.fn === 'cra_unvalidate_month')?.body).toEqual({ target_employee: ids[3], target_month: '2026-11-01' });
});

test('bare /hr/cra opens the previous month; an old employee link goes to People', async ({ page }) => {
  await mock(page);
  await page.goto(`${harness.url.replace(/\/$/, "")}/hr/cra`);
  await expect(page).toHaveURL(/\/hr\/cra\/\d{4}\/\d{2}$/);
  await page.goto(`${harness.url.replace(/\/$/, "")}/hr/cra/${ids[0]}`);
  await expect(page.getByText('elsewhere')).toBeVisible();
});

test('HR Overview panel shows the current month, the ones to act on first', async ({ page }) => {
  await mock(page);
  await page.goto(`${harness.url.replace(/\/$/, "")}/hr`);
  await expect(page.getByRole('heading', { name: /^CRA · / })).toBeVisible();
  await expect(page.getByText(/1 validated · 1 to validate · 1 in progress · 1 missing/)).toBeVisible();
  await expect(page.getByText('Tom Roux')).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Open the CRA page' })).toHaveAttribute('href', /\/hr\/cra\/\d{4}\/\d{2}$/);
  await page.screenshot({ path: 'test-results/cra-overview-panel.png', fullPage: true });
  await page.getByRole('button', { name: 'Validate' }).click();
  await expect(page.getByText(/2 validated · 0 to validate/)).toBeVisible();
});
