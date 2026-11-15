import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildLeaveProposals } from '../apps/admin/src/assistant/leave.ts';
import { proposalSchema } from '../apps/admin/src/assistant/proposal.ts';

const P1 = '44444444-4444-4444-8444-444444444444';
const employee = { id: '11111111-1111-4111-8111-111111111111', full_name: 'Amadou DIALLO', contract_type: 'CDI', start_date: '2025-01-06', end_date: null };
const entry = (day, part, status, project_id = null) => ({ day, part, status, project_id });
const december = (extra = {}) => ({ version: 4, updated_at: null, updated_by: null, invoiced: false, entries: [entry('2026-12-02', 'full', 'client_project', P1), entry('2026-12-03', 'am', 'internal')], ...extra });
const base = { employee, status: 'paid_leave', from: '2026-12-02', to: '2026-12-04', months: { '2026-12': december() }, projects: { [P1]: 'ProjetX' }, balances: [{ kind: 'cp', available: 12 }, { kind: 'rtt', available: 3 }] };
const run = overrides => buildLeaveProposals({ ...base, ...overrides });
const days = proposal => proposal.execute.entries.map(e => `${e.day} ${e.part} ${e.status}`);

test('leave 2–4 Dec CP gives one proposal replacing existing entries', () => {
  const result = run({});
  assert.equal(result.length, 1);
  const [p] = result;
  assert.equal(p.execute.type, 'cra_save_month');
  assert.equal(p.execute.version, 4);
  assert.deepEqual(days(p), ['2026-12-02 full paid_leave', '2026-12-03 full paid_leave', '2026-12-04 full paid_leave']);
  assert.match(p.then, /12 → 9/);
  assert.ok(p.warnings.includes('Replaces 1 day on ProjetX'));
});

test('other entries stay untouched', () => {
  const [p] = run({ months: { '2026-12': december({ entries: [entry('2026-12-01', 'full', 'internal'), entry('2026-12-09', 'am', 'rtt')] }) } });
  assert.ok(days(p).includes('2026-12-01 full internal'));
  assert.ok(days(p).includes('2026-12-09 am rtt'));
});

test('range over a weekend counts working days only', () => {
  const [p] = run({ from: '2026-12-04', to: '2026-12-07' });
  assert.deepEqual(p.execute.entries.filter(e => e.status === 'paid_leave').map(e => e.day), ['2026-12-04', '2026-12-07']);
});

test('holiday skipped', () => {
  const [p] = run({ from: '2026-12-24', to: '2026-12-28' });
  assert.deepEqual(p.execute.entries.filter(e => e.status === 'paid_leave').map(e => e.day), ['2026-12-24', '2026-12-28']);
});

test('spans two months gives two proposals', () => {
  const result = run({ from: '2026-11-30', to: '2026-12-01', months: { '2026-11': { ...december(), version: 1, entries: [] }, '2026-12': december() } });
  assert.equal(result.length, 2);
  assert.notEqual(result[0].id, result[1].id);
  assert.match(result[0].then, /12 → 11/);
  assert.match(result[1].then, /11 → 10/);
});

test('weekend-only range is an error', () => {
  assert.deepEqual(run({ from: '2026-12-05', to: '2026-12-06' }), { error: 'No working days in that range.' });
});

test('outside employment is an error', () => {
  const result = run({ employee: { ...employee, start_date: '2027-01-04' } });
  assert.match(result.error, /Outside Amadou DIALLO's employment/);
});

test('half day on an empty half keeps the other half', () => {
  const [p] = run({ from: '2026-12-03', to: '2026-12-03', part: 'pm' });
  assert.deepEqual(days(p).filter(d => d.startsWith('2026-12-03')), ['2026-12-03 am internal', '2026-12-03 pm paid_leave']);
  assert.match(p.then, /12 → 11\.5/);
});

test('half day: one am entry', () => {
  const [p] = run({ from: '2026-12-10', to: '2026-12-10', part: 'am' });
  assert.deepEqual(days(p).filter(d => d.startsWith('2026-12-10')), ['2026-12-10 am paid_leave']);
  assert.match(p.then, /12 → 11\.5/);
});

test('insufficient balance warns, never blocks', () => {
  const [p] = run({ balances: [{ kind: 'cp', available: 1 }] });
  assert.ok(p.warnings.includes('Balance goes negative (−2)'));
});

test('invoiced month warns', () => {
  const [p] = run({ months: { '2026-12': december({ invoiced: true }) } });
  assert.ok(p.warnings.includes('December 2026 is already invoiced.'));
});

test('freelancer: only absence', () => {
  const freelance = { ...employee, contract_type: 'Freelance' };
  assert.deepEqual(run({ employee: freelance }), { error: 'Freelancers only take Absence (unpaid).' });
  const [p] = run({ employee: freelance, status: 'unpaid_leave' });
  assert.equal(p.fields.find(f => f.label === 'Type').value, 'Absence');
  assert.doesNotMatch(p.then, /Balance/);
});

test('rtt uses the rtt balance', () => {
  const [p] = run({ status: 'rtt' });
  assert.match(p.then, /RTT 3 → 0/);
});

test('proposalSchema accepts every returned proposal', () => {
  const results = [run({}), run({ from: '2026-11-30', to: '2026-12-01', months: { '2026-11': { ...december(), entries: [] }, '2026-12': december() } }), run({ from: '2026-12-10', to: '2026-12-10', part: 'am' })];
  for (const proposals of results) for (const p of proposals) proposalSchema.parse(p);
});

test('skipped-days warning lands on the first emitted proposal', () => {
  const result = run({
    employee: { ...employee, start_date: '2026-12-01' },
    from: '2026-11-30', to: '2026-12-02',
    months: { '2026-12': december() },
  });
  assert.equal(result.length, 1);
  assert.ok(result[0].warnings.includes('Skips 1 day outside employment.'));
});
