import { useRef, useState, type FormEvent } from 'react';
import type { NewExpense, Person, SplitType } from '../api';
import { evenSplit, formatMoney, parseMoney } from '../money';

interface Props { people: Person[]; onAdd: (expense: NewExpense, key: string) => Promise<void> }

const SPLITS: { type: SplitType; label: string }[] = [
  { type: 'equal', label: 'Evenly' },
  { type: 'exact', label: 'By amount' },
  { type: 'percent', label: 'By percent' },
];
const MAX_CENTS = 10_000_000;

export function AddExpense({ people, onAdd }: Props) {
  const [description, setDescription] = useState('');
  const [amount, setAmount] = useState('');
  const [payer, setPayer] = useState(people[0]!.id);
  const [split, setSplit] = useState<SplitType>('equal');
  const [left, setLeft] = useState<number[]>([]); // people taken out of an even split
  const [parts, setParts] = useState<Record<number, string>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  // The same key is sent if this form is submitted again after a failure, so the
  // API can tell "the same expense again" from "another expense like it".
  const key = useRef(crypto.randomUUID());
  const first = useRef<HTMLInputElement>(null);

  const cents = parseMoney(amount);
  const sharing = people.filter((p) => !left.includes(p.id));

  /** The part of the request that says how to split, or what's still missing. */
  function shares(): Pick<NewExpense, 'participants' | 'shares'> | string {
    if (split === 'equal') return sharing.length ? { participants: sharing.map((p) => p.id) } : 'Pick at least one person to split it with.';
    const values: Record<number, number> = {};
    for (const person of people) {
      const text = parts[person.id]?.trim();
      if (!text) continue;
      const value = split === 'exact' ? parseMoney(text) : Number(text.replace('%', ''));
      if (value === null || !Number.isFinite(value) || value < 0) return `Check ${person.name}'s ${split === 'exact' ? 'amount' : 'percent'}.`;
      if (value > 0) values[person.id] = value;
    }
    const total = Object.values(values).reduce((sum, v) => sum + v, 0);
    if (split === 'exact' && total !== cents) return `The amounts add up to ${formatMoney(total)}, not ${formatMoney(cents ?? 0)}.`;
    if (split === 'percent' && Math.abs(total - 100) > 1e-9) return `The percentages add up to ${+total.toFixed(2)}%, not 100%.`;
    return { shares: values };
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (cents === null || cents === 0) return setError('Enter an amount like 24.50.');
    if (cents > MAX_CENTS) return setError(`The most you can add at once is ${formatMoney(MAX_CENTS)}.`);
    const how = shares();
    if (typeof how === 'string') return setError(how);
    setBusy(true);
    setError('');
    try {
      await onAdd({ description: description.trim(), amount_cents: cents, paid_by: payer, split_type: split, ...how }, key.current);
      key.current = crypto.randomUUID();
      setDescription(''); setAmount(''); setParts({}); setLeft([]); setSplit('equal');
      first.current?.focus({ preventScroll: true });
    } catch (e) {
      setError((e as Error).message);
    }
    setBusy(false);
  }

  /** Any edit makes it a different expense, so it needs a new key. */
  const edit = <T,>(set: (value: T) => void) => (value: T) => { key.current = crypto.randomUUID(); setError(''); set(value); };

  return (
    <section className="panel panel-form" aria-labelledby="add-title">
      <h2 id="add-title">Add an expense</h2>
      <form className="form" onSubmit={submit}>
        <div className="pair">
          <label>What was it?
            <input ref={first} value={description} onChange={(e) => edit(setDescription)(e.target.value)} placeholder="Dinner" maxLength={200} required pattern=".*\S.*" />
          </label>
          <label>How much?
            <span className="money"><input value={amount} onChange={(e) => edit(setAmount)(e.target.value)} inputMode="decimal" placeholder="0.00" required /></span>
          </label>
        </div>

        <fieldset>
          <legend>Who paid?</legend>
          <div className="choices">
            {people.map((p) => (
              <label className="choice" key={p.id}>
                <input type="radio" name="payer" checked={payer === p.id} onChange={() => edit(setPayer)(p.id)} />{p.name}
              </label>
            ))}
          </div>
        </fieldset>

        <fieldset>
          <legend>How should it be split?</legend>
          <div className="choices">
            {SPLITS.map(({ type, label }) => (
              <label className="choice" key={type}>
                <input type="radio" name="split" checked={split === type} onChange={() => { edit(setSplit)(type); setParts({}); }} />{label}
              </label>
            ))}
          </div>
        </fieldset>

        {split === 'equal' ? (
          <fieldset>
            <legend>Who's sharing it?</legend>
            <div className="choices">
              {people.map((p) => (
                <label className="choice" key={p.id}>
                  <input type="checkbox" checked={!left.includes(p.id)}
                    onChange={(e) => edit(setLeft)(e.target.checked ? left.filter((id) => id !== p.id) : [...left, p.id])} />{p.name}
                </label>
              ))}
            </div>
            <p className="small" aria-live="polite">{cents && sharing.length ? evenly(cents, sharing.length) : 'Tap a name to leave someone out.'}</p>
          </fieldset>
        ) : (
          <fieldset>
            <legend>{split === 'exact' ? "What's each person's share?" : "What's each person's percent?"}</legend>
            <div className="parts">
              {people.map((p) => (
                <label key={p.id}>{p.name}
                  <span className={split === 'exact' ? 'money' : 'percent'}>
                    <input inputMode="decimal" placeholder="0" value={parts[p.id] ?? ''}
                      onChange={(e) => edit(setParts)({ ...parts, [p.id]: e.target.value })} />
                  </span>
                </label>
              ))}
            </div>
          </fieldset>
        )}

        {error && <p className="error" role="alert">{error}</p>}
        <button className="button" disabled={busy}>{busy ? 'Adding…' : 'Add expense'}</button>
      </form>
    </section>
  );
}

function evenly(cents: number, people: number): string {
  const { each, extraCents } = evenSplit(cents, people);
  if (extraCents === 0) return `That's ${formatMoney(each)} each.`;
  return `That's ${formatMoney(each)} each, and ${extraCents === 1 ? 'one person pays' : `${extraCents} people pay`} 1¢ more so it adds up exactly.`;
}
