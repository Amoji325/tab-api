import { useState } from 'react';
import type { Person } from '../api';
import { formatMoney, type Transfer } from '../money';

interface Props {
  people: Person[]; plan: Transfer[]; hasExpenses: boolean;
  onPaid: (transfer: Transfer, key: string) => Promise<void>;
}

export function SettleUp({ people, plan, hasExpenses, onPaid }: Props) {
  const [paying, setPaying] = useState<string>();
  const name = (id: number) => people.find((p) => p.id === id)?.name ?? 'Someone';
  const idOf = (t: Transfer) => `${t.from_user}-${t.to_user}`;

  if (!hasExpenses) return null;
  return (
    <section className="panel" aria-labelledby="settle-title">
      <h2 id="settle-title">
        {plan.length === 0 ? 'Everyone is even' : `${plan.length} payment${plan.length === 1 ? '' : 's'} to settle up`}
      </h2>
      {plan.length === 0 ? <p>Nobody owes anything. Add another expense whenever someone pays.</p> : (
        <ul className="rows">
          {plan.map((t) => (
            <li key={idOf(t)}>
              <span><b>{name(t.from_user)}</b> pays <b>{name(t.to_user)}</b></span>
              <span className="amount">{formatMoney(t.amount_cents)}</span>
              <button type="button" className="button button-small" disabled={paying !== undefined}
                aria-label={`Mark ${name(t.from_user)}'s payment to ${name(t.to_user)} as paid`}
                onClick={async () => { setPaying(idOf(t)); await onPaid(t, crypto.randomUUID()); setPaying(undefined); }}>
                {paying === idOf(t) ? 'Saving…' : 'Mark as paid'}
              </button>
            </li>
          ))}
        </ul>
      )}
      <details>
        <summary>How Tab picks these payments</summary>
        <p>
          For each person, Tab adds up what they paid and subtracts their share of every expense. That shows who
          is ahead and who is behind.
        </p>
        <p>
          Then the person furthest behind pays the person furthest ahead, again and again, until everyone is at
          zero. A group of {people.length} never needs more than {people.length - 1} payment{people.length === 2 ? '' : 's'}.
        </p>
      </details>
    </section>
  );
}
