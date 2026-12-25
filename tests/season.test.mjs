import test from 'node:test';
import assert from 'node:assert/strict';
import { holidayAt } from '../src/lib/season.js';

test('The holiday display switches at Manila midnight and ends after January 6', () => {
  const at = (utc) => holidayAt(new Date(utc + 'Z'));
  assert.equal(at('2026-11-30T15:59:59'), null);
  assert.deepEqual(at('2026-11-30T16:00:00'), { theme: 'christmas', year: 2027 });
  assert.deepEqual(at('2026-12-24T16:00:00'), { theme: 'christmas', year: 2027 });
  assert.deepEqual(at('2026-12-30T16:00:00'), { theme: 'new-year', year: 2027 });
  assert.deepEqual(at('2027-01-06T15:59:59'), { theme: 'new-year', year: 2027 });
  assert.equal(at('2027-01-06T16:00:00'), null);
  assert.deepEqual(at('2027-12-31T23:00:00'), { theme: 'new-year', year: 2028 });
});
