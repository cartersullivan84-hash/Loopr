// Mirror of the server's caddie_price() so the app can show a live price.
// The server always recomputes the price when the booking is made.

export type Bag = 'single' | 'double';

export type Price = {
  base: number;
  weekendAdd: number;
  outingAdd: number;
  rate: number;
  ownerCut: number;
  caddieShare: number;
};

const round2 = (n: number) => Math.round(n * 100) / 100;

export function caddiePrice(greenFee18: number, holes: 9 | 18, bag: Bag, weekendOrHoliday: boolean, outing: boolean): Price {
  let base = Math.max(48, round2(greenFee18 / 2));
  if (holes === 9) base = Math.max(30, round2(base / 2));
  if (bag === 'double') base = round2(Math.round(base * 1.67 * 2) / 2);
  const weekendAdd = weekendOrHoliday ? 15 : 0;
  const outingAdd = outing ? 25 : 0;
  const rate = round2(base + weekendAdd + outingAdd);
  const ownerCut = round2(rate * 0.25);
  return { base, weekendAdd, outingAdd, rate, ownerCut, caddieShare: round2(rate - ownerCut) };
}

/** Saturday/Sunday or a listed holiday, for the date the golfer picked (YYYY-MM-DD). */
export function isWeekendOrHoliday(day: string, holidays: string[]): boolean {
  const [y, m, d] = day.split('-').map(Number);
  const dow = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  return dow === 0 || dow === 6 || holidays.includes(day);
}

export const money = (n: number) => `$${n % 1 === 0 ? n.toFixed(0) : n.toFixed(2)}`;
