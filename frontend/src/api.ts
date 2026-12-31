// Every request to the API goes through request(), which adds the token, retries
// when it's safe, and keeps a log that the page shows under "What the API just did".
import type { Transfer } from './money';

export interface Person { id: number; name: string }
export interface Group { id: number; name: string; members: Person[] }
export interface Share { user_id: number; amount_cents: number }
export type SplitType = 'equal' | 'exact' | 'percent';
export interface Expense {
  id: number; description: string; amount_cents: number; paid_by: number;
  split_type: SplitType; created_at: string; shares: Share[];
}
export interface Payment extends Transfer { id: number; created_at: string }
export interface Balance { user_id: number; name: string; net_cents: number }
export interface NewExpense {
  description: string; amount_cents: number; paid_by: number; split_type: SplitType;
  participants?: number[]; shares?: Record<number, number>;
}

export class ApiError extends Error {
  constructor(message: string, readonly status: number) { super(message); }
}

export interface Call { id: number; method: string; path: string; status: number | null; ms: number }

let calls: Call[] = [];
let slow = 0;
const listeners = new Set<() => void>();
const announce = () => listeners.forEach((listener) => listener());
export const activity = {
  subscribe(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener); }; },
  getCalls: () => calls,
  /** True while a request is taking long enough that the server is probably waking up. */
  isSlow: () => slow > 0,
};

interface Options { token?: string; body?: unknown; key?: string }

async function request<T>(method: string, path: string, { token, body, key }: Options = {}): Promise<T> {
  const headers: Record<string, string> = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (key) headers['Idempotency-Key'] = key;
  // A dropped connection leaves us unsure whether the server got the request.
  // Reads are safe to repeat. Writes are too when they carry an idempotency key,
  // because the API answers a repeat with the first result instead of doing it again.
  const tries = method === 'GET' || key ? 3 : 1;

  const started = performance.now();
  let isSlow = false;
  const slowTimer = setTimeout(() => { isSlow = true; slow += 1; announce(); }, 3000);
  let response: Response | undefined;
  try {
    for (let attempt = 1; !response; attempt += 1) {
      try {
        response = await fetch(path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
      } catch {
        if (attempt >= tries) throw new ApiError("Can't reach the server. Check your connection and try again.", 0);
        await new Promise((resolve) => setTimeout(resolve, 600 * attempt));
      }
    }
  } finally {
    const ms = Math.round(performance.now() - started);
    clearTimeout(slowTimer);
    if (isSlow) slow -= 1;
    calls = [{ id: (calls[0]?.id ?? 0) + 1, method, path, status: response?.status ?? null, ms }, ...calls].slice(0, 30);
    announce();
  }

  if (response.status === 204) return undefined as T;
  const data: unknown = await response.json().catch(() => null);
  if (!response.ok) throw new ApiError(explain(data, response.status), response.status);
  return data as T;
}

function explain(data: unknown, status: number): string {
  const detail = (data as { detail?: unknown } | null)?.detail;
  if (typeof detail === 'string') return detail.charAt(0).toUpperCase() + detail.slice(1);
  if (Array.isArray(detail) && detail[0]?.msg) return String(detail[0].msg);
  return status >= 500 ? 'The server had a problem. Try again in a moment.' : 'That request was not accepted.';
}

export const api = {
  signUp: (name: string, email: string) =>
    request<Person & { token: string }>('POST', '/users', { body: { name, email } }),
  createGroup: (token: string, name: string) => request<Group>('POST', '/groups', { token, body: { name } }),
  addMember: (token: string, group: number, email: string) =>
    request<Group>('POST', `/groups/${group}/members`, { token, body: { email } }),
  group: (token: string, group: number) => request<Group>('GET', `/groups/${group}`, { token }),
  expenses: (token: string, group: number) => request<Expense[]>('GET', `/groups/${group}/expenses?limit=200`, { token }),
  payments: (token: string, group: number) => request<Payment[]>('GET', `/groups/${group}/settlements?limit=200`, { token }),
  balances: (token: string, group: number) => request<Balance[]>('GET', `/groups/${group}/balances`, { token }),
  settleUp: (token: string, group: number) => request<Transfer[]>('GET', `/groups/${group}/settle-up`, { token }),
  addExpense: (token: string, group: number, body: NewExpense, key: string) =>
    request<Expense>('POST', `/groups/${group}/expenses`, { token, body, key }),
  deleteExpense: (token: string, group: number, id: number) =>
    request<void>('DELETE', `/groups/${group}/expenses/${id}`, { token }),
  addPayment: (token: string, group: number, body: Transfer, key: string) =>
    request<Payment>('POST', `/groups/${group}/settlements`, { token, body, key }),
  deletePayment: (token: string, group: number, id: number) =>
    request<void>('DELETE', `/groups/${group}/settlements/${id}`, { token }),
};

// The API identifies people by email. This demo only asks for names, so it makes
// up an address that can't belong to anyone (example.com is reserved for this).
const madeUpEmail = () => `demo-${crypto.randomUUID()}@example.com`;

/** Signs everyone up and puts them in a group. The first person's token opens it later. */
export async function createGroupWithPeople(groupName: string, names: string[]): Promise<{ group: Group; token: string }> {
  const [first, ...others] = names;
  const owner = await api.signUp(first!, madeUpEmail());
  let group = await api.createGroup(owner.token, groupName);
  for (const name of others) group = await addPerson(owner.token, group.id, name);
  return { group, token: owner.token };
}

export async function addPerson(token: string, groupId: number, name: string): Promise<Group> {
  const email = madeUpEmail();
  await api.signUp(name, email);
  return api.addMember(token, groupId, email);
}

/** Tells the page whenever anyone changes the group, on any device. */
export function watchGroup(token: string, group: number, onChange: () => void): () => void {
  let socket: WebSocket | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let stopped = false;
  let failures = 0;

  const open = () => {
    if (stopped || document.hidden) return;
    const scheme = location.protocol === 'https:' ? 'wss' : 'ws';
    socket = new WebSocket(`${scheme}://${location.host}/groups/${group}/ws?token=${encodeURIComponent(token)}`);
    socket.onopen = () => {
      if (failures > 0) onChange(); // catch up on anything missed while disconnected
      failures = 0;
    };
    socket.onmessage = onChange;
    socket.onclose = () => {
      failures += 1;
      clearTimeout(timer);
      timer = setTimeout(open, Math.min(30_000, 1000 * 2 ** failures));
    };
  };
  // A hidden tab hangs up, so it doesn't keep the free server awake all day.
  const onVisibility = () => {
    clearTimeout(timer);
    if (document.hidden) socket?.close();
    else { failures = 1; open(); }
  };
  document.addEventListener('visibilitychange', onVisibility);
  open();
  return () => {
    stopped = true;
    clearTimeout(timer);
    document.removeEventListener('visibilitychange', onVisibility);
    socket?.close();
  };
}
