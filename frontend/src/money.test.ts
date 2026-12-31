import { describe, expect, it } from 'vitest';
import { directPaybacks, evenSplit, formatMoney, listNames, parseMoney } from './money';

describe('parseMoney', () => {
  it.each([['19.99', 1999], ['$1,234.5', 123450], ['12', 1200], ['.5', 50], ['12.', 1200], ['0', 0]])(
    'reads %s', (text, cents) => expect(parseMoney(text)).toBe(cents));
  it.each(['', '.', '$', '1.999', '-5', 'ten', '1.2.3'])('rejects "%s"', (text) => expect(parseMoney(text)).toBeNull());
});

it('formats cents as dollars', () => expect(formatMoney(123450)).toBe('$1,234.50'));

it('splits evenly without losing a cent', () => {
  const { each, extraCents } = evenSplit(10000, 3);
  expect([each, extraCents]).toEqual([3333, 1]);
  expect(each * 3 + extraCents).toBe(10000);
});

describe('directPaybacks', () => {
  const cost = (paid_by: number, shares: Record<number, number>) => ({
    paid_by, shares: Object.entries(shares).map(([id, c]) => ({ user_id: Number(id), amount_cents: c })),
  });
  it('nets what two people owe each other', () => {
    expect(directPaybacks([cost(1, { 1: 500, 2: 500 }), cost(2, { 1: 200, 2: 200 })]))
      .toEqual([{ from_user: 2, to_user: 1, amount_cents: 300 }]);
  });
  it('drops pairs who are even', () => {
    expect(directPaybacks([cost(1, { 2: 500 }), cost(2, { 1: 500 })])).toEqual([]);
  });
});

it('lists names the way people say them', () => {
  expect(listNames(['Ana'])).toBe('Ana');
  expect(listNames(['Ana', 'Ben', 'Cy'])).toBe('Ana, Ben and Cy');
});
