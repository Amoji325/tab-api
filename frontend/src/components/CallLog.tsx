import { useSyncExternalStore } from 'react';
import { activity, type Call } from '../api';

// What each request means, for people who don't read API paths.
const MEANINGS: [method: string, path: RegExp, meaning: string][] = [
  ['POST', /^\/users$/, 'Sign someone up'],
  ['POST', /^\/groups$/, 'Create the group'],
  ['POST', /\/members$/, 'Add a person'],
  ['POST', /\/expenses$/, 'Save an expense and split it'],
  ['DELETE', /\/expenses\/\d+$/, 'Delete an expense'],
  ['POST', /\/settlements$/, 'Save a payment'],
  ['DELETE', /\/settlements\/\d+$/, 'Undo a payment'],
  ['GET', /\/expenses/, 'Get the expenses'],
  ['GET', /\/settlements/, 'Get the payments so far'],
  ['GET', /\/balances$/, 'Work out where everyone stands'],
  ['GET', /\/settle-up$/, 'Work out who should pay who'],
  ['GET', /^\/groups\/\d+$/, 'Get the group and its people'],
];
const meaning = (call: Call) => MEANINGS.find(([m, path]) => m === call.method && path.test(call.path))?.[2] ?? '';

export function CallLog() {
  const calls = useSyncExternalStore(activity.subscribe, activity.getCalls);
  return (
    <details className="calls">
      <summary>What the API just did (for developers)</summary>
      <p>Every button on this page sends a request to the Tab API. These are the latest ones, newest first. The <a href="/docs">API reference</a> lists them all.</p>
      <div className="scroll">
        <table>
          <thead><tr><th>What it does</th><th>Request</th><th>Status</th><th>Time</th></tr></thead>
          <tbody>
            {calls.slice(0, 15).map((call) => (
              <tr key={call.id}>
                <td>{meaning(call)}</td><td><code>{call.method} {call.path.split('?')[0]}</code></td>
                <td>{call.status ?? 'failed'}</td><td>{call.ms} ms</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </details>
  );
}
