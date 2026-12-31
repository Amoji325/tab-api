// The sample trip. The home page draws it straight from here, and "Try a sample
// trip" creates a real copy through the API.
import { api, createGroupWithPeople, type Person } from './api';
import { directPaybacks, evenSplit, type Transfer } from './money';

const NAMES = ['Maya', 'Leo', 'Priya', 'Sam', 'Noor'];
const COSTS = [
  { description: 'Lake cabin, 2 nights', amount_cents: 42000, payer: 0, sharedBy: [0, 1, 2, 3, 4] },
  { description: 'Groceries', amount_cents: 9640, payer: 1, sharedBy: [0, 1, 2, 3, 4] },
  { description: 'Gas', amount_cents: 5235, payer: 2, sharedBy: [0, 1, 2, 3, 4] },
  { description: 'Boat rental (Maya stayed in)', amount_cents: 24000, payer: 3, sharedBy: [1, 2, 3, 4] },
  { description: 'Pizza night', amount_cents: 7425, payer: 4, sharedBy: [0, 1, 2, 3, 4] },
];

export const samplePeople: Person[] = NAMES.map((name, id) => ({ id, name }));

const sampleCosts = COSTS.map(({ amount_cents, payer, sharedBy }) => {
  const { each, extraCents } = evenSplit(amount_cents, sharedBy.length);
  return { paid_by: payer, amount_cents, shares: sharedBy.map((id, i) => ({ user_id: id, amount_cents: each + (i < extraCents ? 1 : 0) })) };
});

export const sampleDirect: Transfer[] = directPaybacks(sampleCosts);

export const sampleBalances: Record<number, number> = Object.fromEntries(samplePeople.map(({ id }) => [id,
  sampleCosts.reduce((net, c) => net + (c.paid_by === id ? c.amount_cents : 0)
    - (c.shares.find((s) => s.user_id === id)?.amount_cents ?? 0), 0)]));

/** What the API's settle-up answers for this trip. */
export const samplePlan: Transfer[] = [
  { from_user: 2, to_user: 0, amount_cents: 13625 },
  { from_user: 4, to_user: 0, amount_cents: 11435 },
  { from_user: 1, to_user: 3, amount_cents: 5140 },
  { from_user: 1, to_user: 0, amount_cents: 4080 },
];

export async function createSampleTrip() {
  const { group, token } = await createGroupWithPeople('Weekend at the lake', NAMES);
  const id = (index: number) => group.members.find((m) => m.name === NAMES[index])!.id;
  for (const cost of COSTS) {
    await api.addExpense(token, group.id, {
      description: cost.description, amount_cents: cost.amount_cents, paid_by: id(cost.payer),
      split_type: 'equal', participants: cost.sharedBy.map(id),
    }, crypto.randomUUID());
  }
  return { group, token };
}
