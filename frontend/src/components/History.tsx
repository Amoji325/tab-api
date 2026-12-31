import type { Expense, Payment, Person } from '../api';
import { formatMoney, listNames } from '../money';

interface Props {
  people: Person[]; expenses: Expense[]; payments: Payment[];
  onDeleteExpense: (expense: Expense) => void; onUndoPayment: (payment: Payment) => void;
}

export function History({ people, expenses, payments, onDeleteExpense, onUndoPayment }: Props) {
  const name = (id: number) => people.find((p) => p.id === id)?.name ?? 'Someone';
  const items = [
    ...expenses.map((expense) => ({ when: expense.created_at, key: `e${expense.id}`, expense, payment: undefined })),
    ...payments.map((payment) => ({ when: payment.created_at, key: `p${payment.id}`, expense: undefined, payment })),
  ].sort((a, b) => Date.parse(b.when) - Date.parse(a.when));

  return (
    <section className="history" aria-labelledby="history-title">
      <h2 id="history-title">What's happened so far</h2>
      {items.length === 0 && <p>Nothing yet. Add the first expense and it will show up here.</p>}
      <ul className="rows">
        {items.map(({ key, expense, payment }) => (
          <li key={key}>
            {payment ? (
              <div className="history-line">
                <span><b>{name(payment.from_user)} paid {name(payment.to_user)} back</b></span>
                <span className="amount">{formatMoney(payment.amount_cents)}</span>
                <button type="button" className="link" onClick={() => onUndoPayment(payment)}>Undo</button>
              </div>
            ) : (
              <details>
                <summary className="history-line">
                  <span><b>{expense.description}</b> <span className="quiet">{name(expense.paid_by)} paid, {splitWords(expense)}</span></span>
                  <span className="amount">{formatMoney(expense.amount_cents)}</span>
                </summary>
                <ul className="shares">
                  {expense.shares.map((s) => <li key={s.user_id}>{name(s.user_id)}'s share <span className="amount">{formatMoney(s.amount_cents)}</span></li>)}
                </ul>
                <SpareCents expense={expense} name={name} />
                <button type="button" className="link link-danger" onClick={() => onDeleteExpense(expense)}>Delete this expense</button>
              </details>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

function splitWords({ split_type, shares }: Expense): string {
  if (shares.length === 1) return 'for one person';
  return split_type === 'equal' ? `split ${shares.length} ways` : `split by ${split_type === 'exact' ? 'amount' : 'percent'}`;
}

function SpareCents({ expense, name }: { expense: Expense; name: (id: number) => string }) {
  const low = Math.min(...expense.shares.map((s) => s.amount_cents));
  const extra = expense.shares.filter((s) => s.amount_cents > low);
  if (expense.split_type !== 'equal' || extra.length === 0) return null;
  return (
    <p className="small">
      {formatMoney(expense.amount_cents)} doesn't divide evenly by {expense.shares.length}, so{' '}
      {listNames(extra.map((s) => name(s.user_id)))} {extra.length === 1 ? 'covers' : 'each cover'} an extra cent.
    </p>
  );
}
