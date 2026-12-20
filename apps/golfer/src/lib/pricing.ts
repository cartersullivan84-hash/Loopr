// Mirror of the server's pricing (loop_price) so the app can show a live price.
// The server always recomputes the price when the booking is made.
//
// Pricing (Carter, 2026-12-20): a percent of the tee time (the course's green fee per golfer). No minimums.
//   Single bag 73%. Double bag 110%. Forecaddie 40% for 1 golfer + 12% per extra golfer.
//   9 holes uses half the 18-hole green fee. Weekend/holiday +$15, outing +$25.
//   Owners keep 25%, the caddie keeps 75% and all tips.

export type Bag = 'single' | 'double';
export type Service = 'caddie' | 'forecaddie';

export type Price = {
  base: number;
  weekendAdd: number;
  outingAdd: number;
  rate: number;
  ownerCut: number;
  caddieShare: number;
};

export const SINGLE_PCT = 0.73;
export const DOUBLE_PCT = 1.1;
export const FORE_PCT = 0.4;
export const FORE_STEP_PCT = 0.12;

const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

export const teeTime = (greenFee18: number, holes: 9 | 18) => (holes === 9 ? round2(greenFee18 / 2) : greenFee18);

function finish(base: number, weekendOrHoliday: boolean, outing: boolean): Price {
  const weekendAdd = weekendOrHoliday ? 15 : 0;
  const outingAdd = outing ? 25 : 0;
  const rate = round2(base + weekendAdd + outingAdd);
  const ownerCut = round2(rate * 0.25);
  return { base, weekendAdd, outingAdd, rate, ownerCut, caddieShare: round2(rate - ownerCut) };
}

export function caddiePrice(greenFee18: number, holes: 9 | 18, bag: Bag, weekendOrHoliday: boolean, outing: boolean): Price {
  return finish(round2(teeTime(greenFee18, holes) * (bag === 'double' ? DOUBLE_PCT : SINGLE_PCT)), weekendOrHoliday, outing);
}

/** One forecaddie for 1-4 golfers. Add-ons are per group. */
export function forecaddiePrice(greenFee18: number, holes: 9 | 18, golfers: number, weekendOrHoliday: boolean, outing: boolean): Price {
  if (golfers < 1 || golfers > 4) throw new Error('A forecaddie group is 1 to 4 golfers.');
  return finish(round2(teeTime(greenFee18, holes) * (FORE_PCT + FORE_STEP_PCT * (golfers - 1))), weekendOrHoliday, outing);
}

/** Saturday/Sunday or a listed holiday, for the date the golfer picked (YYYY-MM-DD). */
export function isWeekendOrHoliday(day: string, holidays: string[]): boolean {
  const [y, m, d] = day.split('-').map(Number);
  const dow = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  return dow === 0 || dow === 6 || holidays.includes(day);
}

/** In-demand caddies cost a little more (Carter, 2026-12-20). Mirrors demand_add() on the server. */
export function demandAdd(rating: number | null, loops: number): number {
  const r = rating ?? 0;
  if (r >= 4.95 && loops >= 100) return 4;
  if (r >= 4.8 && loops >= 25) return 2;
  return 0;
}
export const demandLabel = (add: number) => (add >= 4 ? 'Top rated' : add >= 2 ? 'Popular' : null);

/** A price with the caddie's demand add-on included (same 75/25 split). */
export function withDemand(p: Price, add: number): Price {
  if (!add) return p;
  const rate = round2(p.rate + add);
  const ownerCut = round2(rate * 0.25);
  return { ...p, rate, ownerCut, caddieShare: round2(rate - ownerCut) };
}

export const money = (n: number) => `$${n % 1 === 0 ? n.toFixed(0) : n.toFixed(2)}`;
