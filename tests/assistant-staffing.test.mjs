import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildAssignmentProposal } from '../apps/admin/src/assistant/staffing.ts';
import { proposalSchema } from '../apps/admin/src/assistant/proposal.ts';

const employee = { id: '11111111-1111-4111-8111-111111111111', full_name: 'Amadou DIALLO', role: 'Data Engineer', start_date: '2025-01-06', end_date: null, status: 'active' };
const project = (lines = [{ name: 'Data Engineer', tjm: 700 }]) => ({ id: '44444444-4444-4444-8444-444444444444', title: 'ProjetX', start_date: '2026-01-01', end_date: '2026-12-31', tjm_profiles: lines });
const asg = (over = {}) => ({ id: '55555555-5555-4555-8555-555555555555', version: 3, project_id: project().id, position: 'Data Engineer', allocation_pct: 80, start_date: '2026-02-02', end_date: '2026-06-30', status: 'confirmed', pricing_line: 'Data Engineer', employee_id: employee.id, ...over });
const assign = (over = {}, others = [], proj = project()) => buildAssignmentProposal({ action: 'assign', employee, project: proj, allocation_pct: 50, start_date: '2026-01-05', end_date: '2026-03-31', ...over }, others);
const field = (p, label) => p.fields.find(f => f.label === label);

test('assign confirmed with the only pricing line prefilled', () => {
  const p = assign();
  assert.equal(p.verb, 'Assign');
  assert.equal(p.execute.type, 'hr_command');
  const c = p.execute.command;
  assert.equal(c.kind, 'assign_project');
  assert.equal(c.status, 'confirmed');
  assert.equal(c.pricing_line, 'Data Engineer');
  assert.equal(c.position, 'Data Engineer');
  assert.equal(c.employee_id, employee.id);
  assert.equal(c.project_id, project().id);
  assert.equal(c.allocation_pct, 50);
  assert.equal(c.start_date, '2026-01-05');
  assert.equal(c.end_date, '2026-03-31');
  assert.deepEqual(p.warnings, []);
  assert.deepEqual(p.refresh, { employeeId: employee.id, projectId: project().id });
});

test('assign with position and open end omits end_date', () => {
  const p = assign({ end_date: null, position: 'Tech lead' }, [], { ...project(), end_date: null });
  assert.equal(p.execute.command.position, 'Tech lead');
  assert.ok(!('end_date' in p.execute.command));
});

test('several lines without choice makes pricing_line editable and warns', () => {
  const p = assign({}, [], project([{ name: 'Data Engineer', tjm: 700 }, { name: 'Tech Lead', tjm: 800 }]));
  const f = field(p, 'Pricing line');
  assert.equal(f.editable, 'pricing_line');
  assert.deepEqual(f.options, ['Data Engineer', 'Tech Lead']);
  assert.ok(p.warnings.includes('Pick the pricing line this person is billed on.'));
  assert.ok(!('pricing_line' in p.execute.command));
});

test('several lines with a valid choice is sent', () => {
  const p = assign({ pricing_line: 'Tech Lead' }, [], project([{ name: 'Data Engineer', tjm: 700 }, { name: 'Tech Lead', tjm: 800 }]));
  assert.equal(p.execute.command.pricing_line, 'Tech Lead');
  assert.ok(!p.warnings.includes('Pick the pricing line this person is billed on.'));
});

test('no lines gives an empty pricing_line', () => {
  const p = assign({}, [], project([]));
  assert.equal(p.execute.command.pricing_line, '');
});

test('capacity over 100% warns with the first overloaded day', () => {
  const other = asg({ id: '66666666-6666-4666-8666-666666666666', project_id: 'other', allocation_pct: 60, start_date: '2025-06-01', end_date: null, pricing_line: 'X' });
  const p = assign({}, [other]);
  assert.ok(p.warnings.includes('Over capacity: 110% on 5 Jan'));
});

test('capacity finds an overload that starts mid-window', () => {
  const other = asg({ id: '66666666-6666-4666-8666-666666666666', project_id: 'other', allocation_pct: 60, start_date: '2026-02-10', end_date: null, pricing_line: 'X' });
  assert.ok(assign({}, [other]).warnings.includes('Over capacity: 110% on 10 Feb'));
});

test('proposed assignments and other employees do not count toward capacity', () => {
  const proposed = asg({ id: '66666666-6666-4666-8666-666666666666', project_id: 'other', allocation_pct: 90, status: 'proposed', start_date: '2025-06-01', end_date: null, pricing_line: 'X' });
  const someoneElse = asg({ id: '77777777-7777-4777-8777-777777777777', project_id: 'other', allocation_pct: 90, employee_id: 'zzz', start_date: '2025-06-01', end_date: null, pricing_line: 'X' });
  assert.deepEqual(assign({}, [proposed, someoneElse]).warnings, []);
});

test('line already staffed warns', () => {
  const taken = asg({ id: '66666666-6666-4666-8666-666666666666', employee_id: 'zzz' });
  assert.ok(assign({}, [taken]).warnings.includes('This profile line already has someone assigned.'));
});

test('dates outside the project window are an error', () => {
  assert.deepEqual(assign({ start_date: '2025-12-01' }), { error: 'Assignment dates must be within the project window.' });
  assert.deepEqual(assign({ end_date: '2027-01-31' }), { error: 'Assignment dates must be within the project window.' });
  assert.deepEqual(assign({ end_date: null }), { error: 'Assignment dates must be within the project window.' });
});

test('dates before employment are an error', () => {
  assert.deepEqual(assign({ employee: { ...employee, start_date: '2026-02-01' } }), { error: 'Assignment dates must fit employment dates.' });
});

test('allocation must be a whole number from 1 to 100', () => {
  assert.ok('error' in assign({ allocation_pct: 0 }));
  assert.ok('error' in assign({ allocation_pct: 101 }));
  assert.ok('error' in assign({ allocation_pct: 12.5 }));
});

test('update keeps unchanged fields, carries expected_version and rationale', () => {
  const a = asg();
  const p = buildAssignmentProposal({ action: 'update', employee, project: project(), assignment: a, allocation_pct: 50, rationale: 'Client asked for half-time.' }, [a]);
  assert.equal(p.verb, 'Update');
  assert.deepEqual(p.execute.command, {
    kind: 'update_assignment', assignment_id: a.id, expected_version: 3, allocation_pct: 50,
    start_date: '2026-02-02', end_date: '2026-06-30', position: 'Data Engineer', status: 'confirmed',
    rationale: 'Client asked for half-time.', pricing_line: 'Data Engineer',
  });
  const r = field(p, 'Rationale');
  assert.equal(r.editable, 'note');
  assert.equal(r.value, 'Client asked for half-time.');
  assert.equal(p.id, `update_assignment:${employee.id}:${a.id}`);
});

test('update does not count the edited assignment against capacity or line', () => {
  const a = asg();
  const p = buildAssignmentProposal({ action: 'update', employee, project: project(), assignment: a, allocation_pct: 100, rationale: 'Full time.' }, [a]);
  assert.deepEqual(p.warnings, []);
});

test('update can clear the end date and rejects out-of-window dates', () => {
  const a = asg();
  const ok = buildAssignmentProposal({ action: 'update', employee, project: { ...project(), end_date: null }, assignment: a, end_date: null, rationale: 'Open.' }, [a]);
  assert.equal(ok.execute.command.end_date, null);
  const bad = buildAssignmentProposal({ action: 'update', employee, project: project(), assignment: a, end_date: '2027-03-01', rationale: 'Long.' }, [a]);
  assert.deepEqual(bad, { error: 'Assignment dates must be within the project window.' });
});

test('end carries end_date, expected_version and rationale', () => {
  const a = asg();
  const p = buildAssignmentProposal({ action: 'end', employee, project: project(), assignment: a, end_date: '2026-04-30', rationale: 'Mission finished early.' }, [a]);
  assert.equal(p.verb, 'End');
  assert.deepEqual(p.execute.command, { kind: 'end_assignment', assignment_id: a.id, expected_version: 3, end_date: '2026-04-30', rationale: 'Mission finished early.' });
  assert.equal(field(p, 'Rationale').editable, 'note');
  assert.equal(field(p, 'End date').value, '30 Apr');
});

test('end before the assignment start is an error', () => {
  const a = asg();
  assert.ok('error' in buildAssignmentProposal({ action: 'end', employee, project: project(), assignment: a, end_date: '2026-01-31', rationale: 'x' }, [a]));
});

test('no command contains request_id and every proposal passes the schema', () => {
  const a = asg();
  const all = [
    assign(),
    assign({}, [], project([{ name: 'A', tjm: 1 }, { name: 'B', tjm: 2 }])),
    buildAssignmentProposal({ action: 'update', employee, project: project(), assignment: a, allocation_pct: 40, rationale: 'r' }, [a]),
    buildAssignmentProposal({ action: 'end', employee, project: project(), assignment: a, end_date: '2026-04-30', rationale: 'r' }, [a]),
  ];
  for (const p of all) {
    assert.ok(!('request_id' in p.execute.command));
    assert.doesNotThrow(() => proposalSchema.parse(p));
  }
});
