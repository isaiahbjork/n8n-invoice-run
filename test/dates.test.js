import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addDays, daysBetween, isFirstWeekday, previousPeriod, periodLabel, formatDate } from '../src/dates.js';

test('calendar arithmetic on plain dates', () => {
  assert.equal(addDays('2026-10-25', 14), '2026-11-08'); // across the October clock change
  assert.equal(addDays('2026-12-25', 7), '2027-01-01');
  assert.equal(daysBetween('2026-10-01', '2026-11-01'), 31);
  assert.equal(previousPeriod('2027-01-04'), '2026-12');
  assert.equal(periodLabel('2026-10'), 'October 2026');
  assert.equal(formatDate('2026-11-02'), '2 Nov 2026');
  assert.throws(() => addDays('2026-02-30x', 1), /not a YYYY-MM-DD date/);
});

test('the schedule bills on the first weekday of the month', () => {
  assert.equal(isFirstWeekday('2026-11-01'), false); // Sunday
  assert.equal(isFirstWeekday('2026-11-02'), true); // Monday
  assert.equal(isFirstWeekday('2026-10-01'), true); // Thursday
  assert.equal(isFirstWeekday('2026-10-02'), false);
  assert.equal(isFirstWeekday('2026-08-03'), true); // 1 Aug 2026 is a Saturday
});
