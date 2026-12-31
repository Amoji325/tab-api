import { useRef, useState, type FormEvent } from 'react';
import { createGroupWithPeople } from '../api';
import { saveGroup } from '../saved';
import { Logo } from './Logo';

const EXAMPLES = ['Your name', 'A friend', 'Another friend'];

export function NewGroup() {
  const [name, setName] = useState('');
  const [people, setPeople] = useState(['', '', '']);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const list = useRef<HTMLFieldSetElement>(null);

  function addRow() {
    setPeople([...people, '']);
    requestAnimationFrame(() => list.current?.querySelector<HTMLInputElement>('label:last-of-type input')?.focus());
  }

  async function create(event: FormEvent) {
    event.preventDefault();
    const names = people.map((p) => p.trim()).filter(Boolean);
    if (names.length < 2) return setError('Add at least two people.');
    if (new Set(names.map((n) => n.toLowerCase())).size < names.length) {
      return setError('Two people have the same name. Add a last initial so you can tell them apart.');
    }
    setBusy(true);
    setError('');
    try {
      const { group, token } = await createGroupWithPeople(name.trim(), names);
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
      <main className="narrow">
        <h1>Start a group</h1>
        <form className="form" onSubmit={create}>
          <label>What's it for?
            <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Beach trip" maxLength={100} required autoFocus />
          </label>
          <fieldset ref={list}>
            <legend>Who's in it?</legend>
            {people.map((person, i) => (
              <label key={i}><span className="sr-only">Person {i + 1}</span>
                <input value={person} maxLength={40} placeholder={EXAMPLES[i] ?? 'Name'}
                  onChange={(e) => setPeople(people.map((p, j) => (j === i ? e.target.value : p)))} />
              </label>
            ))}
            {people.length < 12 && <button type="button" className="link" onClick={addRow}>Add another person</button>}
          </fieldset>
          {error && <p className="error" role="alert">{error}</p>}
          <button className="button" disabled={busy}>{busy ? 'Creating the group…' : 'Create group'}</button>
          <p className="small">This is a public demo, so use made-up names. Groups can be cleared at any time.</p>
        </form>
      </main>
    </>
  );
}
