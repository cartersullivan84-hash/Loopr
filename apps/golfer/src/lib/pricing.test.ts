// Same cases as supabase/tests/pricing_test.sql so the app and server can't drift. Run: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { caddiePrice, isWeekendOrHoliday } from './pricing.ts';

const cases: [string, number, 9 | 18, 'single' | 'double', boolean, boolean, number][] = [
  ['Seven Bridges 18 weekday', 129, 18, 'single', false, false, 64.5],
  ['Belmont 18 hits $48 minimum', 31, 18, 'single', false, false, 48],
  ['Belmont 9 hits $30 minimum', 31, 9, 'single', false, false, 30],
  ['Seven Bridges 9 = half of 18', 129, 9, 'single', false, false, 32.25],
  ['Belmont double bag', 31, 18, 'double', false, false, 80],
  ['Belmont weekend', 31, 18, 'single', true, false, 63],
  ['Belmont weekend outing', 31, 18, 'single', true, true, 88],
];
for (const [label, fee, holes, bag, wk, outing, want] of cases) {
  test(label, () => assert.equal(caddiePrice(fee, holes, bag, wk, outing).rate, want));
}
test('25/75 split', () => {
  const p = caddiePrice(31, 18, 'single', false, false);
  assert.equal(p.ownerCut, 12);
  assert.equal(p.caddieShare, 36);
});
test('weekend and holiday detection', () => {
  assert.equal(isWeekendOrHoliday('2027-05-01', []), true); // Saturday
  assert.equal(isWeekendOrHoliday('2027-05-03', []), false); // Monday
  assert.equal(isWeekendOrHoliday('2027-05-31', ['2027-05-31']), true); // Memorial Day
});
