import { useEffect, useState } from 'react';
import { createSampleTrip, sampleBalances, sampleDirect, samplePeople, samplePlan } from '../sample';
import { savedGroups, saveGroup } from '../saved';
import { Compare } from './Compare';
import { Logo } from './Logo';
import { Table, type View } from './Table';

export function Home() {
  const [view, setView] = useState<View>('direct');
  const [touched, setTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const groups = savedGroups();

  // Show the tangle first, then untangle it once. After that it's up to the visitor.
  useEffect(() => {
    if (touched) return;
    const timer = setTimeout(() => setView('plan'), 2200);
    return () => clearTimeout(timer);
  }, [touched]);

  async function trySample() {
    setBusy(true);
    setError('');
    try {
      const { group, token } = await createSampleTrip();
      saveGroup({ id: group.id, name: group.name, token });
      location.hash = `#/g/${group.id}`;
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }

  return (
    <>
      <header className="bar"><Logo /></header>
      <main>
        <section className="hero">
          <div className="hero-words">
            <h1>Who owes who?<br />Tab works it out.</h1>
            <p className="lead">
              Add what everyone paid on a trip, for the apartment or at dinner. Tab splits each cost and gives
              you a short list of payments that makes everyone even.
            </p>
            <div className="actions">
              <button type="button" className="button" onClick={trySample} disabled={busy}>
                {busy ? 'Setting up the trip…' : 'Try a sample trip'}
              </button>
              <a className="button button-quiet" href="#/new">Start your own group</a>
            </div>
            {error && <p className="error" role="alert">{error}</p>}
            <p className="small">No sign-up. This is a public demo, so use made-up names.</p>
            {groups.length > 0 && (
              <nav className="recent" aria-label="Your groups">
                <h2>Your groups</h2>
                <ul>{groups.map((g) => <li key={g.id}><a href={`#/g/${g.id}`}>{g.name}</a></li>)}</ul>
              </nav>
            )}
          </div>
          <div className="hero-table">
            <Table people={samplePeople} balances={sampleBalances} view={view} empty=""
              transfers={view === 'plan' ? samplePlan : sampleDirect} />
            <Compare direct={sampleDirect.length} plan={samplePlan.length} view={view}
              onChange={(next) => { setTouched(true); setView(next); }} />
          </div>
        </section>

        <section className="band">
          <div className="band-inner">
            <h2>How it works</h2>
            <ol className="steps">
              <li>
                <h3>Add your people</h3>
                <p>Name the group and type everyone's first name.</p>
              </li>
              <li>
                <h3>Log who paid</h3>
                <p>Maya pays $420.00 for a cabin for five, so each person's share is $84.00.</p>
              </li>
              <li>
                <h3>Settle up</h3>
                <p>Tab tells each person who to pay and how much. Mark payments as paid until everyone is even.</p>
              </li>
            </ol>
          </div>
        </section>

        <section className="details">
          <h2>Small things it gets right</h2>
          <dl>
            <div>
              <dt>Every cent adds up</dt>
              <dd>$100.00 split three ways leaves a spare cent. Tab gives it to one person, so the shares always match the bill.</dd>
            </div>
            <div>
              <dt>A double tap won't charge twice</dt>
              <dd>If your connection drops and the app sends an expense again, Tab spots the repeat and counts it once.</dd>
            </div>
            <div>
              <dt>Everyone sees the same numbers</dt>
              <dd>Share a group's link and open it on another phone. New expenses show up there right away.</dd>
            </div>
          </dl>
        </section>
      </main>
      <footer>
        <p>
          Built by Amogh Belur. This page is written in React and TypeScript, and runs on an API built with
          Python, FastAPI and PostgreSQL.
        </p>
        <p><a href="https://github.com/Amoji325/tab-api">Source code</a> <a href="/docs">API reference</a></p>
      </footer>
    </>
  );
}
