import { test, expect, type Page, type Route } from '@playwright/test';
import { fixtureSupabaseURL, startComponentHarness } from './component-harness';
import { buildLeaveProposals } from '../apps/admin/src/assistant/leave';
import { buildAssignmentProposal } from '../apps/admin/src/assistant/staffing';
import type { Proposal } from '../apps/admin/src/assistant/proposal';

test.use({ channel: 'chromium' });

const PERSON = '81000000-0000-4000-8000-000000000001';
const EMPLOYEE = '81000000-0000-4000-8000-0000000000e1';

let harness: Awaited<ReturnType<typeof startComponentHarness>>;
test.beforeAll(async () => {
  harness = await startComponentHarness(`
    import { useState } from 'react';
    import { Users } from '${process.cwd()}/apps/admin/node_modules/lucide-react';
    import { AdminShell } from '@app/AdminShell';
    import { AssistantProvider, useAssistant, useAssistantPage } from '@app/assistant/AssistantProvider';
    import { SpotlightSearch } from '@app/SpotlightSearch';
    const enabled = new URLSearchParams(location.search).get('disabled') !== '1';
    const employees = [
      { id: '${EMPLOYEE}', person_id: '${PERSON}', full_name: 'Amadou DIALLO', email: 'amadou@example.invalid', stage: 'active' },
      { id: 'e2', person_id: 'p2', full_name: 'Sam Rivera', email: 'sam@example.invalid', stage: 'active' },
    ];
    const projects = [{ id: 'pr1', title: 'Client platform', status: 'active', clientName: 'Acme' }];
    function Page() {
      const [reloads, setReloads] = useState(0);
      useAssistantPage({ page: 'People', record: { type: 'employee', id: '${PERSON}', label: 'Amadou DIALLO' }, reload: () => setReloads(n => n + 1) });
      const { ask, highlight } = useAssistant();
      // Stands in for Spotlight's "Ask" (Task 7).
      return <><p>Reloaded {reloads} times</p><p data-testid="highlight">{highlight ?? 'none'}</p><button onClick={() => ask('Who is free next month?')}>Page question</button></>;
    }
    function Spot() {
      const [open, setOpen] = useState(false);
      return <SpotlightSearch open={open} onOpenChange={setOpen} onNavigate={() => {}} nav={[{ id: 'people', href: '/hr/people', label: 'People', icon: Users }]} salesPeople={[]} candidates={[]} employees={employees} opportunities={[]} jobs={[]} requests={[]} projects={projects} />;
    }
    createRoot(document.getElementById('root')).render(
      <AssistantProvider enabled={enabled} employees={employees} projects={projects}>
        <AdminShell portal="Admin" email="admin@example.invalid" nav={[{ id: 'people', href: '/hr/people', label: 'People', icon: Users }]} current="people" onNavigate={() => {}}>
          <Spot />
          <Page />
        </AdminShell>
      </AssistantProvider>
    );
  `, { adminStyles: true });
});
test.afterAll(async () => { await harness?.close(); });

const entry = (day: string, part: 'full', status: string, project_id: string | null = null) => ({ day, part, status, project_id });
// Task 1 builder: leave across a month boundary gives two cards (Nov, Dec).
const proposals = buildLeaveProposals({
  employee: { id: EMPLOYEE, full_name: 'Amadou DIALLO', contract_type: 'CDI', start_date: '2025-01-06', end_date: null },
  status: 'paid_leave', from: '2026-11-30', to: '2026-12-01',
  months: {
    '2026-11': { version: 3, updated_at: null, updated_by: null, invoiced: false, entries: [entry('2026-11-27', 'full', 'internal')] },
    '2026-12': { version: 4, updated_at: null, updated_by: null, invoiced: false, entries: [] },
  },
  projects: {}, balances: [{ kind: 'cp', available: 12 }, { kind: 'rtt', available: 3 }],
}) as Proposal[];

const sse = (chunks: unknown[]) => chunks.map(c => `data: ${JSON.stringify(c)}\n\n`).join('') + 'data: [DONE]\n\n';
const streamHeaders = { 'content-type': 'text/event-stream', 'cache-control': 'no-cache', 'x-vercel-ai-ui-message-stream': 'v1' };
const firstReply = sse([
  { type: 'start', messageId: 'a1' },
  { type: 'start-step' },
  { type: 'tool-input-available', toolCallId: 't1', toolName: 'get_leave_balances', input: { person_id: PERSON } },
  { type: 'tool-output-available', toolCallId: 't1', output: { employee_id: EMPLOYEE, full_name: 'Amadou DIALLO', accrues_leave: true, balances: [{ kind: 'cp', available: 12 }] } },
  { type: 'tool-input-available', toolCallId: 't2', toolName: 'propose_leave', input: { person_id: PERSON, status: 'paid_leave', from: '2026-11-30', to: '2026-12-01' } },
  { type: 'tool-output-available', toolCallId: 't2', output: proposals },
  { type: 'finish-step' },
  { type: 'start-step' },
  { type: 'text-start', id: 'x1' },
  { type: 'text-delta', id: 'x1', delta: 'Amadou has 12 CP days. Here are the cards.' },
  { type: 'text-end', id: 'x1' },
  { type: 'finish-step' },
  { type: 'finish' },
]);
const okReply = sse([
  { type: 'start', messageId: 'a2' },
  { type: 'text-start', id: 'x2' }, { type: 'text-delta', id: 'x2', delta: 'Noted.' }, { type: 'text-end', id: 'x2' },
  { type: 'finish' },
]);

// Task 2 builder: a project with two pricing lines makes the card require a pick.
const staffing = buildAssignmentProposal({
  action: 'assign',
  employee: { id: EMPLOYEE, full_name: 'Amadou DIALLO', role: 'Data Engineer', start_date: '2025-01-06', end_date: null, status: 'active' },
  project: { id: '84000000-0000-4000-8000-000000000001', title: 'ProjetX', start_date: '2026-01-01', end_date: '2026-12-31', tjm_profiles: [{ name: 'Data Engineer', tjm: 700 }, { name: 'Tech Lead', tjm: 800 }] },
  allocation_pct: 50, start_date: '2026-01-05', end_date: '2026-03-31',
} as Parameters<typeof buildAssignmentProposal>[0], []) as Proposal;
const staffingReply = sse([
  { type: 'start', messageId: 'a3' },
  { type: 'tool-input-available', toolCallId: 't3', toolName: 'propose_assignment', input: { action: 'assign' } },
  { type: 'tool-output-available', toolCallId: 't3', output: staffing },
  { type: 'finish' },
]);
type Reply = { status?: number; body: string; delayMs?: number };
const failure: Reply = { status: 503, body: JSON.stringify({ error: 'The assistant could not answer. Try again.' }) };

type AssistantBody = { messages: { role: string; parts: { type: string; text?: string; data?: unknown }[] }[]; context: { page: string; record?: { type: string; id: string; label: string } } };
async function mock(page: Page, replies: Reply[] = [{ body: firstReply }]) {
  const requests: { body: AssistantBody; auth: string | undefined }[] = [];
  const saves: unknown[] = [];
  const commands: unknown[] = [];
  await page.route('**/api/assistant', async (route: Route) => {
    requests.push({ body: route.request().postDataJSON(), auth: route.request().headers().authorization });
    const reply = replies[requests.length - 1] ?? { body: okReply };
    if (reply.delayMs) await new Promise(resolve => setTimeout(resolve, reply.delayMs));
    if (reply.status) return route.fulfill({ status: reply.status, contentType: 'application/json', body: reply.body });
    await route.fulfill({ status: 200, headers: streamHeaders, body: reply.body });
  });
  await page.route(`${fixtureSupabaseURL}/**`, async route => {
    const path = new URL(route.request().url()).pathname;
    const reply = (body: unknown, status = 200) => route.fulfill({ status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(body) });
    if (route.request().method() === 'OPTIONS') return reply({});
    if (path.endsWith('/cra_save_month')) {
      const body = route.request().postDataJSON();
      saves.push(body);
      return reply({ version: body.expected_version + 1, entries: body.entries, updated_at: '2026-11-15T10:00:00Z', updated_by: 'admin@example.invalid', invoiced: false });
    }
    if (path.endsWith('/hr_command')) {
      const body = route.request().postDataJSON();
      commands.push(body.command);
      return reply({ request_id: body.command.request_id, assignment_id: '85000000-0000-4000-8000-000000000001' });
    }
    return reply({ message: `Unexpected endpoint ${path}` }, 404);
  });
  return { requests, saves, commands };
}
const dataParts = (body: AssistantBody) => body.messages.flatMap(m => m.parts.filter(p => p.type === 'data-action-result').map(p => p.data));

const panel = (page: Page) => page.locator('aside[aria-label="Assistant"]');
const composer = (page: Page) => panel(page).getByRole('textbox', { name: 'Message' });

test('⌘J opens the panel; Esc closes it and focus returns to Ask', async ({ page }) => {
  await mock(page);
  await page.goto(harness.url);
  await expect(page.getByRole('button', { name: /^Ask/ })).toBeVisible();
  await page.keyboard.press('ControlOrMeta+j');
  await expect(panel(page)).toBeVisible();
  await expect(composer(page)).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(panel(page)).toHaveCount(0);
  await expect(page.getByRole('button', { name: /^Ask/ })).toBeFocused();
});

test('@ mentions, a read step, cards that approve and skip, and results sent back', async ({ page }) => {
  const { requests, saves } = await mock(page);
  await page.goto(harness.url);
  await page.getByRole('button', { name: /^Ask/ }).click();
  await expect(panel(page).getByText('People · Amadou DIALLO')).toBeVisible();
  await expect(panel(page).getByRole('button', { name: 'How many leave days are left?' })).toBeVisible();

  await composer(page).pressSequentially('Leave for @ama');
  await expect(page.getByRole('option', { name: /Amadou DIALLO/ })).toBeVisible();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('option')).toHaveCount(0);
  await expect(panel(page).getByRole('list', { name: 'Mentions' })).toContainText('Amadou DIALLO');
  await expect(composer(page)).toHaveValue('Leave for @Amadou DIALLO ');
  await page.keyboard.press('Enter');

  await expect(panel(page).locator('[data-step="done"]')).toHaveCount(1);
  await expect(panel(page).getByText(/Read leave balances/)).toBeVisible();
  await expect(panel(page).getByText('Amadou has 12 CP days. Here are the cards.')).toBeVisible();
  expect(requests[0].auth).toBe('Bearer fixture-session');
  expect(requests[0].body.context).toEqual({ page: 'People', record: { type: 'employee', id: PERSON, label: 'Amadou DIALLO' }, lang: 'en' });
  expect(requests[0].body.messages[0].parts[0].text).toBe(`Leave for @[Amadou DIALLO](employee:${PERSON})`);
  // The user bubble shows the mention as a chip, not the raw token.
  await expect(panel(page).getByText(/@\[Amadou/)).toHaveCount(0);

  const first = panel(page).getByRole('region', { name: /^1 · ADD LEAVE/ });
  const second = panel(page).getByRole('region', { name: /^2 · ADD LEAVE/ });
  await expect(first).toBeVisible();
  await expect(second).toBeVisible();
  await expect(panel(page).getByText('Nothing changes until you approve.')).toHaveCount(1);
  await expect(first.getByRole('button', { name: 'Approve' })).toHaveClass(/bg-pivot/);
  await expect(second.getByRole('button', { name: 'Approve' })).not.toHaveClass(/bg-pivot/);
  await expect(panel(page).getByRole('button', { name: 'Send' })).not.toHaveClass(/bg-pivot/);
  expect(saves).toHaveLength(0);

  await first.getByRole('button', { name: 'Approve' }).click();
  await expect(first.getByText('Leave saved')).toBeVisible();
  expect(saves).toEqual([{ target_employee: EMPLOYEE, target_month: '2026-11-01', expected_version: 3, entries: (proposals[0].execute as { entries: unknown[] }).entries }]);
  await expect(page.getByText('Reloaded 1 times')).toBeVisible();
  // Rows are matched on the employment id (refresh.employeeId), not the person id.
  await expect(page.getByTestId('highlight')).toHaveText(EMPLOYEE);
  await expect(second.getByRole('button', { name: 'Approve' })).toHaveClass(/bg-pivot/);

  await second.getByRole('button', { name: 'Skip' }).click();
  await expect(second.getByText(/^Skipped/)).toBeVisible();
  await expect(second.getByRole('button')).toHaveCount(0);
  expect(saves).toHaveLength(1);
  await expect(panel(page).getByRole('button', { name: 'Send' })).toHaveClass(/bg-pivot/);

  await composer(page).fill('Thanks');
  await page.keyboard.press('Enter');
  await expect(panel(page).getByText('Noted.')).toBeVisible();
  const last = requests[1].body.messages.at(-1)!;
  expect(last.role).toBe('user');
  expect(last.parts.filter(p => p.type === 'data-action-result').map(p => p.data)).toEqual([
    { id: proposals[0].id, card: `t2:${proposals[0].id}`, outcome: 'done', detail: 'Leave saved' },
    { id: proposals[1].id, card: `t2:${proposals[1].id}`, outcome: 'skipped', detail: '' },
  ]);
  // Results are sent once.
  await composer(page).fill('Again');
  await page.keyboard.press('Enter');
  await expect.poll(() => requests.length).toBe(3);
  expect(requests[2].body.messages.at(-1)!.parts.filter(p => p.type === 'data-action-result')).toHaveLength(0);
});

test('API errors render inline with the server text', async ({ page }) => {
  await page.route('**/api/assistant', route => route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ error: 'Add an OpenAI API key in Settings → AI configuration.' }) }));
  await page.goto(harness.url);
  await page.getByRole('button', { name: /^Ask/ }).click();
  await composer(page).fill('Hello');
  await page.keyboard.press('Enter');
  await expect(panel(page).getByRole('alert')).toHaveText(/Add an OpenAI API key in Settings → AI configuration\./);
});

test('a card with several pricing lines cannot be approved until one is picked', async ({ page }) => {
  const { commands } = await mock(page, [{ body: staffingReply }]);
  await page.goto(harness.url);
  await page.getByRole('button', { name: /^Ask/ }).click();
  await composer(page).fill('Staff Amadou on ProjetX');
  await page.keyboard.press('Enter');
  const card = panel(page).getByRole('region', { name: /^1 · ASSIGN/ });
  await expect(card.getByRole('button', { name: 'Approve' })).toBeDisabled();
  await card.getByRole('combobox', { name: 'Pricing line' }).selectOption('Tech Lead');
  await expect(card.getByRole('button', { name: 'Approve' })).toBeEnabled();
  await card.getByRole('button', { name: 'Approve' }).click();
  await expect(card.getByText('Assignment saved')).toBeVisible();
  expect(commands).toHaveLength(1);
  expect(commands[0]).toMatchObject({ ...(staffing.execute as { command: object }).command, pricing_line: 'Tech Lead' });
});

test('outcomes survive a failed request and go with the next one', async ({ page }) => {
  const { requests } = await mock(page, [{ body: firstReply }, failure, { body: okReply }]);
  await page.goto(harness.url);
  await page.getByRole('button', { name: /^Ask/ }).click();
  await composer(page).fill('Leave for Amadou');
  await page.keyboard.press('Enter');
  await panel(page).getByRole('region', { name: /^1 · ADD LEAVE/ }).getByRole('button', { name: 'Skip' }).click();
  await composer(page).fill('Done');
  await page.keyboard.press('Enter');
  await expect(panel(page).getByRole('alert')).toContainText('The assistant could not answer. Try again.');
  expect(dataParts(requests[1].body)).toEqual([{ id: proposals[0].id, card: `t2:${proposals[0].id}`, outcome: 'skipped', detail: '' }]);
  await composer(page).fill('Retry');
  await page.keyboard.press('Enter');
  await expect(panel(page).getByText('Noted.')).toBeVisible();
  // Sent once, on the new message.
  expect(dataParts(requests[2].body)).toEqual([{ id: proposals[0].id, card: `t2:${proposals[0].id}`, outcome: 'skipped', detail: '' }]);
  expect(requests[2].body.messages.at(-1)!.parts.some(p => p.type === 'data-action-result')).toBe(true);
});

// A later turn proposing the same leave again: same proposal ids, new tool call.
const repeatReply = sse([
  { type: 'start', messageId: 'a4' },
  { type: 'tool-input-available', toolCallId: 't4', toolName: 'propose_leave', input: { person_id: PERSON, status: 'paid_leave', from: '2026-11-30', to: '2026-12-01' } },
  { type: 'tool-output-available', toolCallId: 't4', output: proposals },
  { type: 'finish' },
]);

test('a card re-proposed in a later turn starts pending, not with the earlier card\'s outcome', async ({ page }) => {
  const { requests, saves } = await mock(page, [{ body: firstReply }, { body: repeatReply }]);
  await page.goto(harness.url);
  await page.getByRole('button', { name: /^Ask/ }).click();
  await composer(page).fill('Leave for Amadou');
  await page.keyboard.press('Enter');
  const earlier = panel(page).getByRole('region', { name: /^1 · ADD LEAVE/ });
  await expect(earlier).toHaveCount(1);
  await earlier.getByRole('button', { name: 'Approve' }).click();
  await expect(earlier.getByText('Leave saved')).toBeVisible();
  expect(saves).toHaveLength(1);

  await composer(page).fill('Do it again');
  await page.keyboard.press('Enter');
  const cards = panel(page).getByRole('region', { name: /^1 · ADD LEAVE/ });
  await expect(cards).toHaveCount(2);
  const again = cards.nth(1);
  await expect(again.getByText('Leave saved')).toHaveCount(0);
  await expect(again.getByRole('button', { name: 'Approve' })).toBeEnabled();
  await expect(cards.nth(0).getByText('Leave saved')).toBeVisible();
  await again.getByRole('button', { name: 'Approve' }).click();
  await expect(again.getByText('Leave saved')).toBeVisible();
  expect(saves).toHaveLength(2);
  expect(requests[1].body.messages.at(-1)!.parts.filter(p => p.type === 'data-action-result').map(p => p.data)).toEqual([
    { id: proposals[0].id, card: `t2:${proposals[0].id}`, outcome: 'done', detail: 'Leave saved' },
  ]);
});

test('ask() while a reply is streaming waits for it, then sends', async ({ page }) => {
  const { requests } = await mock(page, [{ body: okReply, delayMs: 1500 }, { body: okReply }]);
  await page.goto(harness.url);
  await page.getByRole('button', { name: /^Ask/ }).click();
  await composer(page).fill('Hello');
  await page.keyboard.press('Enter');
  await expect(panel(page).getByRole('button', { name: 'Stop' })).toBeVisible();
  await page.getByRole('button', { name: 'Page question' }).click();
  await page.waitForTimeout(300);
  expect(requests).toHaveLength(1);
  await expect.poll(() => requests.length).toBe(2);
  const last = requests[1].body.messages.at(-1)!;
  expect(last.parts[0].text).toBe('Who is free next month?');
  // The first exchange completed before the queued question went out.
  expect(requests[1].body.messages.map(m => m.role)).toEqual(['user', 'assistant', 'user']);
});

test('Spotlight: the Ask group comes first and ↵ sends the query to the assistant', async ({ page }) => {
  const { requests } = await mock(page, [{ body: okReply }]);
  await page.goto(harness.url);
  await page.keyboard.press('ControlOrMeta+k');
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('combobox').fill('congés Amadou');
  const groups = dialog.locator('[cmdk-group]');
  await expect(groups.first()).toContainText('Ask the assistant');
  await expect(groups.first().getByRole('option')).toHaveText(/“congés Amadou” — ask the assistant/);
  await expect(groups.first().getByRole('option')).toContainText('↵');
  await expect(groups).toHaveCount(1);
  await page.keyboard.press('Enter');
  await expect(dialog).toHaveCount(0);
  await expect(panel(page)).toBeVisible();
  await expect.poll(() => requests.length).toBe(1);
  expect(requests[0].body.messages.at(-1)!.parts[0].text).toBe('congés Amadou');
  expect(requests[0].body.context).toEqual({ page: 'People', record: { type: 'employee', id: PERSON, label: 'Amadou DIALLO' }, lang: 'en' });
  await expect(panel(page).getByText('Noted.')).toBeVisible();
});

test('Spotlight: the Ask group stays above record results', async ({ page }) => {
  await mock(page);
  await page.goto(harness.url);
  await page.keyboard.press('ControlOrMeta+k');
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('combobox').fill('amadou');
  const groups = dialog.locator('[cmdk-group]');
  await expect(groups).toHaveCount(2);
  await expect(groups.nth(0)).toContainText('Ask the assistant');
  await expect(groups.nth(1)).toContainText('Employees');
});

test('Spotlight: no Ask group when the assistant is disabled', async ({ page }) => {
  await page.goto(`${harness.url}?disabled=1`);
  await expect(page.getByText('Reloaded 0 times')).toBeVisible();
  await page.keyboard.press('ControlOrMeta+k');
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('combobox').fill('congés Amadou');
  await expect(dialog.getByText('No results for')).toBeVisible();
  await expect(dialog.getByText('Ask the assistant')).toHaveCount(0);
});

test('disabled: no Ask button and ⌘J does nothing', async ({ page }) => {
  await page.goto(`${harness.url}?disabled=1`);
  await expect(page.getByText('Reloaded 0 times')).toBeVisible();
  await expect(page.getByRole('button', { name: /^Ask/ })).toHaveCount(0);
  await page.keyboard.press('ControlOrMeta+j');
  await expect(panel(page)).toHaveCount(0);
});

test('at 390px the panel is a full-width sheet without horizontal scroll', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 800 });
  await mock(page);
  await page.goto(harness.url);
  await page.getByRole('button', { name: /^Ask/ }).click();
  await expect(panel(page)).toBeVisible();
  // Full width of the layout viewport (html reserves a scrollbar gutter).
  const width = await page.evaluate(() => document.documentElement.clientWidth);
  await expect.poll(async () => (await panel(page).boundingBox())?.width).toBe(width);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
});
