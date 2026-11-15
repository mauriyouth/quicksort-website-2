import { test } from 'node:test';
import assert from 'node:assert/strict';
import { executeProposal } from '../apps/admin/src/assistant/execute.ts';

const cra = () => ({
  id: 'cra:e1:2026-11', verb: 'Add leave', object: 'Leave · Amadou DIALLO', fields: [], then: '', warnings: [],
  execute: { type: 'cra_save_month', employeeId: 'e1', month: '2026-11', version: 4, entries: [{ day: '2026-11-03', kind: 'leave' }] },
  refresh: { employeeId: 'e1' },
});
const hr = (fields = [], command = { action: 'update', rationale: 'draft', allocation_pct: 50 }) => ({
  id: 'hr:e1:a1', verb: 'Update', object: 'Assignment', fields, then: '', warnings: [],
  execute: { type: 'hr_command', command }, refresh: { employeeId: 'e1' },
});
const makeDeps = (over = {}) => {
  const calls = { saveMonth: [], executeCommand: [] };
  return {
    calls,
    deps: {
      saveMonth: async a => { calls.saveMonth.push(a); return {}; },
      executeCommand: async c => { calls.executeCommand.push(c); return {}; },
      errorMessage: e => `msg:${e.message}`,
      ...over,
    },
  };
};

test('CRA proposal saves exactly the execute fields', async () => {
  const { calls, deps } = makeDeps();
  const p = cra();
  const out = await executeProposal(p, {}, deps);
  assert.deepEqual(out, { status: 'done', detail: 'Leave saved' });
  assert.deepEqual(calls.saveMonth, [{ employeeId: 'e1', month: '2026-11', version: 4, entries: p.execute.entries }]);
});

test('hr_command sends the command with the edited rationale, without mutating the proposal', async () => {
  const { calls, deps } = makeDeps();
  const p = hr([{ label: 'Rationale', value: 'draft', editable: 'note' }]);
  const out = await executeProposal(p, { note: 'client asked' }, deps);
  assert.deepEqual(out, { status: 'done', detail: 'Assignment saved' });
  assert.deepEqual(calls.executeCommand, [{ action: 'update', rationale: 'client asked', allocation_pct: 50 }]);
  assert.equal(p.execute.command.rationale, 'draft');
});

test('hr_command without edits keeps the drafted rationale', async () => {
  const { calls, deps } = makeDeps();
  await executeProposal(hr(), {}, deps);
  assert.equal(calls.executeCommand[0].rationale, 'draft');
});

test('picked pricing line goes into the command', async () => {
  const { calls, deps } = makeDeps();
  const p = hr([{ label: 'Pricing line', value: '', editable: 'pricing_line', options: ['A', 'B'] }]);
  const out = await executeProposal(p, { pricing_line: 'B' }, deps);
  assert.equal(out.status, 'done');
  assert.equal(calls.executeCommand[0].pricing_line, 'B');
  assert.equal('pricing_line' in p.execute.command, false);
});

test('missing pricing line fails without calling deps', async () => {
  const { calls, deps } = makeDeps();
  const p = hr([{ label: 'Pricing line', value: '', editable: 'pricing_line', options: ['A', 'B'] }]);
  for (const edits of [{}, { pricing_line: '' }]) {
    assert.deepEqual(await executeProposal(p, edits, deps), { status: 'failed', detail: 'Pick the pricing line first.' });
  }
  assert.equal(calls.saveMonth.length + calls.executeCommand.length, 0);
});

test('stale CRA version conflict fails with the server message', async () => {
  const { deps } = makeDeps({ saveMonth: async () => { throw new Error('version conflict'); } });
  assert.deepEqual(await executeProposal(cra(), {}, deps), { status: 'failed', detail: 'msg:version conflict' });
});

test('executeCommand rejection fails with the server message', async () => {
  const { deps } = makeDeps({ executeCommand: async () => { throw new Error('line taken'); } });
  assert.deepEqual(await executeProposal(hr(), {}, deps), { status: 'failed', detail: 'msg:line taken' });
});

test('a failing errorMessage (lazy import failure) still resolves to a failed outcome', async () => {
  for (const errorMessage of [() => { throw new Error('import failed'); }, async () => { throw new Error('import failed'); }]) {
    const { deps } = makeDeps({ saveMonth: async () => { throw new Error('conflict'); }, errorMessage });
    const out = await executeProposal(cra(), {}, deps);
    assert.deepEqual(out, { status: 'failed', detail: 'Something went wrong. Try again.' });
  }
});
