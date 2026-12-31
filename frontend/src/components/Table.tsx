// The round table: everyone sits around it, and each line is a payment someone
// has to make. "direct" is everyone paying each other back; "plan" is Tab's list.
import type { CSSProperties } from 'react';
import type { Person } from '../api';
import { formatMoney, type Transfer } from '../money';

export type View = 'direct' | 'plan';

interface Props {
  people: Person[];
  balances: Record<number, number>;
  transfers: Transfer[];
  view: View;
  /** Shown in the middle when there are no payments to draw. */
  empty: string;
}

const CENTER = 50;
const TABLE_RADIUS = 31;
const PLATE_RADIUS = 6.4;

type Point = { x: number; y: number };
type Seat = Point & { above: boolean; sideways: number };

function seatsAround(people: Person[]): Map<number, Seat> {
  return new Map(people.map((person, i) => {
    const angle = -Math.PI / 2 + (2 * Math.PI * i) / people.length;
    return [person.id, {
      x: CENTER + TABLE_RADIUS * Math.cos(angle),
      y: CENTER + TABLE_RADIUS * Math.sin(angle),
      above: Math.sin(angle) < -0.01,
      sideways: Math.cos(angle), // -1 is the far left, 1 the far right
    }];
  }));
}

/** A gentle curve between two seats that bends toward the middle of the table. */
function curve(from: Point, to: Point) {
  const middle = { x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 };
  const bend = { x: middle.x + (CENTER - middle.x) * 0.45, y: middle.y + (CENTER - middle.y) * 0.45 };
  const toward = (a: Point, b: Point, distance: number) => {
    const length = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    return { x: a.x + ((b.x - a.x) / length) * distance, y: a.y + ((b.y - a.y) / length) * distance };
  };
  const start = toward(from, bend, PLATE_RADIUS + 0.8);
  const end = toward(to, bend, PLATE_RADIUS + 2.6);
  const at = (t: number): Point => ({
    x: (1 - t) ** 2 * start.x + 2 * (1 - t) * t * bend.x + t ** 2 * end.x,
    y: (1 - t) ** 2 * start.y + 2 * (1 - t) * t * bend.y + t ** 2 * end.y,
  });
  const angle = (Math.atan2(end.y - bend.y, end.x - bend.x) * 180) / Math.PI;
  return { path: `M${start.x} ${start.y}Q${bend.x} ${bend.y} ${end.x} ${end.y}`, end, angle, at };
}

/** Picks a spot along each line for its amount, so that amounts don't cover each other. */
function spots(lines: { at: (t: number) => Point }[]): Point[] {
  const placed: Point[] = [];
  for (const line of lines) {
    const options = [0.42, 0.32, 0.52, 0.24, 0.6].map(line.at);
    const gap = (a: Point) => Math.min(...placed.map((b) => Math.max(Math.abs(a.x - b.x) / 19, Math.abs(a.y - b.y) / 7.5)));
    placed.push(options.find((o) => gap(o) >= 1) ?? options.toSorted((a, b) => gap(b) - gap(a))[0]!);
  }
  return placed;
}

const place = ({ x, y }: Point): CSSProperties => ({ left: `${x}%`, top: `${y}%` });

export function Table({ people, balances, transfers, view, empty }: Props) {
  const seats = seatsAround(people);
  const lines = transfers.flatMap((t) => {
    const from = seats.get(t.from_user);
    const to = seats.get(t.to_user);
    return from && to ? [{ ...t, ...curve(from, to) }] : [];
  });
  const crowded = people.length > 7;
  // Past a handful of lines the amounts would hide the table. The list beside it has them all.
  const amounts = view === 'plan' && lines.length <= 6 ? spots(lines) : [];
  return (
    <div className={`table ${crowded ? 'table-crowded' : ''}`}>
      <svg viewBox="0 0 100 100" aria-hidden="true">
        <circle cx={CENTER} cy={CENTER} r={TABLE_RADIUS} fill="var(--cobalt)" />
        <circle cx={CENTER} cy={CENTER} r={TABLE_RADIUS - 1.6} fill="none" stroke="var(--cobalt-light)" strokeWidth="0.35" />
        {/* The key makes the lines draw themselves again when the picture changes. */}
        <g key={view} className={`lines lines-${view}`}>
          {lines.map((line) => (
            <g key={`${line.from_user}-${line.to_user}-${line.amount_cents}`}>
              <path d={line.path} pathLength={1} />
              <polygon points="0,-1.7 3,0 0,1.7" transform={`translate(${line.end.x} ${line.end.y}) rotate(${line.angle})`} />
            </g>
          ))}
        </g>
      </svg>
      {lines.length === 0 && <p className="table-empty">{empty}</p>}
      {lines.slice(0, amounts.length).map((line, i) => (
        <span className="chip" key={`${line.from_user}-${line.to_user}-${line.amount_cents}`} style={place(amounts[i]!)} aria-hidden="true">
          {formatMoney(line.amount_cents)}
        </span>
      ))}
      <ul className="seats" aria-label="Where everyone stands">
        {people.map((person) => {
          const seat = seats.get(person.id)!;
          const net = balances[person.id] ?? 0;
          return (
            <li key={person.id} style={place(seat)} className={seat.above ? 'label-above' : 'label-below'}>
              <span className="plate" aria-hidden="true">{initials(person.name)}</span>
              <span className="seat-label" style={{ translate: `${-50 + seat.sideways * 28}% 0` }}>
                <b>{person.name}</b> <Standing net={net} short={crowded} />
              </span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function Standing({ net, short }: { net: number; short: boolean }) {
  if (net === 0) return <span className="even">even</span>;
  if (short) {
    return (
      <span className={net > 0 ? 'back' : 'owes'}>
        <span className="sr-only">{net > 0 ? 'gets back' : 'owes'}</span>
        <span aria-hidden="true">{net > 0 ? '+' : '−'}</span>{formatMoney(Math.abs(net))}
      </span>
    );
  }
  return net > 0
    ? <span className="back">gets back {formatMoney(net)}</span>
    : <span className="owes">owes {formatMoney(-net)}</span>;
}

const initials = (name: string) =>
  name.trim().split(/\s+/).slice(0, 2).map((word) => [...word][0]?.toUpperCase() ?? '').join('');
