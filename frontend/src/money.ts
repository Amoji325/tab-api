// Money is whole cents everywhere, the same as in the API. Only these helpers
// turn cents into dollars and back.

const usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });

export const formatMoney = (cents: number): string => usd.format(cents / 100);

/** "$1,234.5" becomes 123450. Returns null if it isn't a normal amount of money. */
export function parseMoney(text: string): number | null {
  const clean = text.replace(/[$,\s]/g, '');
  const match = /^(\d*)(?:\.(\d{0,2}))?$/.exec(clean);
  if (!match || !/\d/.test(clean)) return null;
  // Built from the digits, not by multiplying, because 19.99 * 100 is 1998.9999999999998.
  return Number(match[1] || '0') * 100 + Number((match[2] ?? '').padEnd(2, '0'));
}

export interface EvenSplit {
  each: number;
  /** How many people pay one cent more so the total is exact. */
  extraCents: number;
}

/** A preview of the API's even split. The API works out the real one. */
export const evenSplit = (cents: number, people: number): EvenSplit => ({
  each: Math.floor(cents / people),
  extraCents: cents % people,
});

export interface Transfer {
  from_user: number;
  to_user: number;
  amount_cents: number;
}

interface SharedCost {
  paid_by: number;
  shares: { user_id: number; amount_cents: number }[];
}

/** What people would pay if each pair settled up directly, without Tab.
 *  This is the "before" picture on the table. */
export function directPaybacks(costs: SharedCost[]): Transfer[] {
  const owed = new Map<string, number>(); // "low-high": cents that low owes high (negative: high owes low)
  for (const cost of costs) {
    for (const share of cost.shares) {
      if (share.user_id === cost.paid_by) continue;
      const [low, high] = [Math.min(share.user_id, cost.paid_by), Math.max(share.user_id, cost.paid_by)];
      const signed = share.user_id === low ? share.amount_cents : -share.amount_cents;
      owed.set(`${low}-${high}`, (owed.get(`${low}-${high}`) ?? 0) + signed);
    }
  }
  return [...owed].filter(([, cents]) => cents !== 0).map(([pair, cents]) => {
    const [low, high] = pair.split('-').map(Number) as [number, number];
    return cents > 0
      ? { from_user: low, to_user: high, amount_cents: cents }
      : { from_user: high, to_user: low, amount_cents: -cents };
  });
}

/** "Ana", "Ana and Ben", "Ana, Ben and Cy" */
export function listNames(names: string[]): string {
  if (names.length < 2) return names.join('');
  return `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`;
}
