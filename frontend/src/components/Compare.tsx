import type { View } from './Table';

interface Props { direct: number; plan: number; view: View; onChange: (view: View) => void }

const payments = (n: number) => `${n} payment${n === 1 ? '' : 's'}`;

/** The switch under the table. */
export function Compare({ direct, plan, view, onChange }: Props) {
  return (
    <div className="compare" role="group" aria-label="Compare ways to settle up">
      <button type="button" aria-pressed={view === 'direct'} onClick={() => onChange('direct')}>
        <b>{payments(direct)}</b> if everyone pays each other back
      </button>
      <button type="button" aria-pressed={view === 'plan'} onClick={() => onChange('plan')}>
        <b>{payments(plan)}</b> with Tab
      </button>
    </div>
  );
}
