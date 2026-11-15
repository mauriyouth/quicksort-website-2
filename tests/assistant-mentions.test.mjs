import { test } from 'node:test';
import assert from 'node:assert/strict';
import { norm, filterMentions, mentionToken, parseMentionTokens, serialiseMentions, findMentionToken } from '../apps/admin/src/assistant/mentions.ts';

const emp = (id, person_id, full_name) => ({ id, person_id, full_name, email: `${id}@x.fr`, stage: 'active' });
const employees = [
  emp('e1', 'p1', 'Zoe Ama'),
  emp('e2', 'p2', 'Amadou DIALLO'),
  emp('e3', 'p2', 'Amadou DIALLO'),
  emp('e4', 'p3', 'Béatrice Martin'),
];
const projects = [{ id: 'j1', title: 'Amazon migration', status: 'active', clientName: 'Acme' }];

test('norm strips accents and case', () => {
  assert.equal(norm('Amàdou É'), 'amadou e');
});

test('prefix beats substring; employees before projects at equal rank', () => {
  const r = filterMentions('ama', employees, projects);
  assert.deepEqual(r.map((m) => m.label), ['Amadou DIALLO', 'Amazon migration', 'Zoe Ama']);
  assert.equal(r[0].type, 'employee');
});

test('accent-insensitive', () => {
  assert.equal(filterMentions('amàdou', employees, projects)[0].id, 'p2');
  assert.equal(filterMentions('beatrice', employees, projects)[0].label, 'Béatrice Martin');
});

test('several employments of one person give one mention keyed by person_id', () => {
  const r = filterMentions('diallo', employees, []);
  assert.equal(r.length, 1);
  assert.equal(r[0].id, 'p2');
});

test('empty query returns first limit employees', () => {
  const r = filterMentions('', employees, projects, 2);
  assert.deepEqual(r.map((m) => m.id), ['p1', 'p2']);
  assert.ok(r.every((m) => m.type === 'employee'));
});

test('token format and round trip', () => {
  const m = { type: 'employee', id: 'p2', label: 'Amadou DIALLO' };
  assert.equal(mentionToken(m), '@[Amadou DIALLO](employee:p2)');
  const text = `Staff ${mentionToken(m)} on ${mentionToken({ type: 'project', id: 'j1', label: 'Amazon' })} please`;
  const parsed = parseMentionTokens(text);
  assert.equal(parsed.text, 'Staff @Amadou DIALLO on @Amazon please');
  assert.deepEqual(parsed.mentions.map((x) => [x.type, x.id, x.label]), [['employee', 'p2', 'Amadou DIALLO'], ['project', 'j1', 'Amazon']]);
});

test('labels containing ] or ) stay round-trip safe', () => {
  const m = { type: 'project', id: 'j9', label: 'Lot [2] (phase)' };
  const parsed = parseMentionTokens(`x ${mentionToken(m)} y`);
  assert.equal(parsed.mentions.length, 1);
  assert.equal(parsed.mentions[0].id, 'j9');
  assert.equal(parsed.mentions[0].label, 'Lot 2 phase');
  assert.equal(parsed.text, 'x @Lot 2 phase y');
});

test('serialiseMentions matches whole "@Label" tokens, longest label first', () => {
  const sam = { type: 'employee', id: 'p1', label: 'Sam' };
  const rivera = { type: 'employee', id: 'p2', label: 'Sam Rivera' };
  // "@Sam" must not take the prefix of "@Sam Rivera", whichever was picked first.
  const out = serialiseMentions('Leave for @Sam Rivera, and @Sam.', [sam, rivera]);
  assert.equal(out.text, 'Leave for @[Sam Rivera](employee:p2), and @[Sam](employee:p1).');
  assert.deepEqual(out.used, [sam, rivera]);
  // A mention whose exact token is gone (here only "@Sammy" remains) is dropped.
  const gone = serialiseMentions('Ask @Sammy and @Sam Rivera', [sam, rivera]);
  assert.equal(gone.text, 'Ask @Sammy and @[Sam Rivera](employee:p2)');
  assert.deepEqual(gone.used, [rivera]);
  assert.equal(findMentionToken('@Sammy @Sam', 'Sam'), 7);
  assert.equal(findMentionToken('@Sammy', 'Sam'), -1);
});
