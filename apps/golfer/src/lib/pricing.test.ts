// Same cases as supabase/tests/pricing_test.sql so the app and server can't drift. Run: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { caddiePrice, demandAdd, forecaddiePrice, isWeekendOrHoliday, withDemand } from './pricing.ts';

const caddie: [string, number, 9 | 18, 'single' | 'double', boolean, boolean, number][] = [
  ['Seven Bridges single = 73% of 129', 129, 18, 'single', false, false, 94.17],
  ['Belmont single = 73% of 31, no minimum', 31, 18, 'single', false, false, 22.63],
  ['Seven Bridges double = 110% of 129', 129, 18, 'double', false, false, 141.9],
  ['Seven Bridges 9 holes single', 129, 9, 'single', false, false, 47.09],
  ['Belmont single weekend +15', 31, 18, 'single', true, false, 37.63],
  ['Belmont single weekend outing +40', 31, 18, 'single', true, true, 62.63],
];
for (const [label, fee, holes, bag, wk, outing, want] of caddie) {
  test(label, () => assert.equal(caddiePrice(fee, holes, bag, wk, outing).rate, want));
}
test('forecaddie 40% + 12% per extra golfer', () => {
  assert.deepEqual([1, 2, 3, 4].map((g) => forecaddiePrice(129, 18, g, false, false).rate), [51.6, 67.08, 82.56, 98.04]);
});
test('forecaddie needs 1-4 golfers', () => assert.throws(() => forecaddiePrice(31, 18, 5, false, false)));
test('25/75 split', () => {
  const p = caddiePrice(129, 18, 'single', false, false);
  assert.equal(p.ownerCut, 23.54);
  assert.equal(p.caddieShare, 70.63);
});
test('weekend and holiday detection', () => {
  assert.equal(isWeekendOrHoliday('2027-05-01', []), true);
  assert.equal(isWeekendOrHoliday('2027-05-03', []), false);
  assert.equal(isWeekendOrHoliday('2027-05-31', ['2027-05-31']), true);
});

test('in-demand caddies cost a couple of dollars more', () => {
  assert.equal(demandAdd(5.0, 186), 4); // Dominick: top rated
  assert.equal(demandAdd(4.85, 61), 2); // Ryan: popular
  assert.equal(demandAdd(4.7, 22), 0);
  assert.equal(demandAdd(null, 0), 0); // new caddie
  const p = withDemand(caddiePrice(31, 18, 'single', false, false), 4);
  assert.equal(p.rate, 26.63);
  assert.equal(p.ownerCut, 6.66);
  assert.equal(p.caddieShare, 19.97);
});
