import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parisDate } from '../apps/admin/server/assistant/dates.ts';

test('parisDate gives the Paris calendar day, not the UTC one', () => {
  // 23:30Z is already the next day in Paris (UTC+1 in winter, UTC+2 in summer).
  assert.equal(parisDate(new Date('2026-11-15T23:30:00Z')), '2026-11-16');
  assert.equal(parisDate(new Date('2026-07-31T22:30:00Z')), '2026-08-01');
  assert.equal(parisDate(new Date('2026-11-15T12:00:00Z')), '2026-11-15');
});
