import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { addPerson, api, ApiError, watchGroup, type Balance, type Expense, type Group, type Payment } from '../api';
import { directPaybacks, type Transfer } from '../money';
import { forgetGroup, saveGroup, shareLink, type SavedGroup } from '../saved';
import { AddExpense } from './AddExpense';
import { CallLog } from './CallLog';
import { Compare } from './Compare';
import { History } from './History';
import { Logo } from './Logo';
import { SettleUp } from './SettleUp';
import { Table, type View } from './Table';

interface Data { group: Group; expenses: Expense[]; payments: Payment[]; balances: Balance[]; plan: Transfer[] }

/** Loads everything about a group, and loads it again whenever anyone changes it. */
function useGroup({ id, token }: SavedGroup) {
  const [data, setData] = useState<Data>();
  const [error, setError] = useState<Error>();
  const latest = useRef(0);

  const reload = useCallback(async () => {
    const turn = (latest.current += 1);
    try {
      const [group, expenses, payments, balances, plan] = await Promise.all([
        api.group(token, id), api.expenses(token, id), api.payments(token, id),
        api.balances(token, id), api.settleUp(token, id),
      ]);
      // If a newer reload has started, its answer is the one to show.
      if (turn === latest.current) { setData({ group, expenses, payments, balances, plan }); setError(undefined); }
    } catch (e) {
      if (turn === latest.current) setError(e as Error);
    }
  }, [id, token]);

  useEffect(() => {
    void reload();
    // One action can cause several events in a row, so wait a moment and reload once.
    let timer: ReturnType<typeof setTimeout>;
    const stop = watchGroup(token, id, () => { clearTimeout(timer); timer = setTimeout(reload, 120); });
    return () => { clearTimeout(timer); stop(); };
  }, [id, token, reload]);

  return { data, error, reload };
}

export function GroupPage({ saved }: { saved: SavedGroup }) {
  const { data, error, reload } = useGroup(saved);
  const [view, setView] = useState<View>('plan');
  const [message, setMessage] = useState('');
  const share = useRef<HTMLDialogElement>(null);
  const invite = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    if (!message) return;
    const timer = setTimeout(() => setMessage(''), 3500);
    return () => clearTimeout(timer);
  }, [message]);

  const groupName = data?.group.name;
  useEffect(() => {
    if (!groupName) return;
    saveGroup({ ...saved, name: groupName });
    document.title = `${groupName} on Tab`;
    return () => { document.title = 'Tab: who owes who, worked out'; };
  }, [groupName, saved.id, saved.token]);

  const direct = useMemo(() => directPaybacks(data?.expenses ?? []), [data?.expenses]);

  if (!data) {
    return (
      <>
        <header className="bar"><Logo /></header>
        <main className="narrow">{error ? <Problem error={error} id={saved.id} retry={reload} /> : <p>Opening {saved.name}…</p>}</main>
      </>
    );
  }

  const { group, expenses, payments, plan } = data;
  const balances = Object.fromEntries(data.balances.map((b) => [b.user_id, b.net_cents]));
  // The comparison only makes sense before anyone has paid, and when Tab's list is shorter.
  const canCompare = payments.length === 0 && direct.length > plan.length;
  const shown: View = canCompare ? view : 'plan';
  const isSample = group.name === 'Weekend at the lake';

  /** Runs a change, then refreshes. Failures show up as a message. */
  const change = async (action: () => Promise<unknown>, done: string) => {
    try { await action(); setMessage(done); } catch (e) { setMessage((e as Error).message); }
    await reload();
  };

  return (
    <>
      <header className="bar">
        <Logo />
        <div className="bar-actions">
          <button type="button" className="button button-quiet" onClick={() => invite.current?.showModal()}>Add person</button>
          <button type="button" className="button button-quiet" onClick={() => share.current?.showModal()}>Share</button>
        </div>
      </header>
      <main className="group">
        <div className="group-title">
          <h1>{group.name}</h1>
          {isSample && <p>Five friends, five expenses. Try marking a payment as paid, or add an expense and watch the table change.</p>}
        </div>

        <section className="standing" aria-label="Who owes who">
          <Table people={group.members} balances={balances} view={shown} transfers={shown === 'plan' ? plan : direct}
            empty={expenses.length ? 'Everyone is even' : 'Nothing to split yet'} />
          {canCompare && <Compare direct={direct.length} plan={plan.length} view={shown} onChange={setView} />}
        </section>

        <div className="group-side">
          <SettleUp people={group.members} plan={plan} hasExpenses={expenses.length > 0}
            onPaid={(t, key) => change(() => api.addPayment(saved.token, group.id, t, key), 'Marked as paid')} />
          <AddExpense people={group.members}
            onAdd={async (expense, key) => {
              await api.addExpense(saved.token, group.id, expense, key);
              setMessage(`Added ${expense.description}`);
              void reload(); // not awaited, so the form clears before you type the next one
            }} />
        </div>

        <History people={group.members} expenses={expenses} payments={payments}
          onDeleteExpense={(e) => change(() => api.deleteExpense(saved.token, group.id, e.id), `Deleted ${e.description}`)}
          onUndoPayment={(p) => change(() => api.deletePayment(saved.token, group.id, p.id), 'Payment undone')} />
        <CallLog />
      </main>

      <dialog ref={share} aria-labelledby="share-title">
        <h2 id="share-title">Share this group</h2>
        <p>Anyone with this link can see and change the group. Open it on your phone to watch changes show up live.</p>
        <label>Link
          <input readOnly value={shareLink(saved)} onFocus={(e) => e.target.select()} />
        </label>
        <div className="actions">
          <button type="button" className="button" onClick={async () => {
            try { await navigator.clipboard.writeText(shareLink(saved)); setMessage('Link copied'); share.current?.close(); }
            catch { share.current?.querySelector('input')?.select(); }
          }}>Copy link</button>
          <button type="button" className="button button-quiet" onClick={() => share.current?.close()}>Close</button>
        </div>
      </dialog>

      <InviteDialog dialog={invite} taken={group.members.map((m) => m.name)}
        onAdd={async (name) => { await addPerson(saved.token, group.id, name); setMessage(`Added ${name}`); await reload(); }} />

      {message && <p className="toast" role="status">{message}</p>}
    </>
  );
}

function InviteDialog({ dialog, taken, onAdd }: {
  dialog: React.RefObject<HTMLDialogElement | null>; taken: string[]; onAdd: (name: string) => Promise<void>;
}) {
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function submit(event: FormEvent) {
    event.preventDefault();
    const clean = name.trim();
    if (taken.some((t) => t.toLowerCase() === clean.toLowerCase())) return setError(`${clean} is already in this group.`);
    setBusy(true);
    setError('');
    try { await onAdd(clean); setName(''); dialog.current?.close(); } catch (e) { setError((e as Error).message); }
    setBusy(false);
  }

  return (
    <dialog ref={dialog} aria-labelledby="invite-title">
      <form className="form" onSubmit={submit}>
        <h2 id="invite-title">Add a person</h2>
        <p>They'll be included in new expenses. Expenses you've already added don't change.</p>
        <label>Name
          <input value={name} onChange={(e) => setName(e.target.value)} maxLength={40} required pattern=".*\S.*" />
        </label>
        {error && <p className="error" role="alert">{error}</p>}
        <div className="actions">
          <button className="button" disabled={busy}>{busy ? 'Adding…' : 'Add person'}</button>
          <button type="button" className="button button-quiet" onClick={() => dialog.current?.close()}>Cancel</button>
        </div>
      </form>
    </dialog>
  );
}

function Problem({ error, id, retry }: { error: Error; id: number; retry: () => void }) {
  const gone = error instanceof ApiError && (error.status === 401 || error.status === 404);
  return gone ? (
    <>
      <h1>This group is gone</h1>
      <p>This is a demo, and its data gets cleared now and then. You can start a new group any time.</p>
      <p><a className="button" href="#/" onClick={() => forgetGroup(id)}>Go to the home page</a></p>
    </>
  ) : (
    <>
      <h1>The group didn't load</h1>
      <p>{error.message}</p>
      <p><button type="button" className="button" onClick={retry}>Try again</button></p>
    </>
  );
}
