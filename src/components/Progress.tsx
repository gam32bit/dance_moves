import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useActivity } from '../hooks/useActivity';
import type { ActivityKind } from '../types';

/** Dot segments always run in this order, so each colour keeps its place. */
const KINDS: ActivityKind[] = ['clip', 'session', 'battle'];

const LABELS: Record<ActivityKind, [string, string]> = {
  clip: ['training clip', 'training clips'],
  session: ['session', 'sessions'],
  battle: ['battle round', 'battle rounds'],
};

const KEY_LABELS: Record<ActivityKind, string> = {
  clip: 'Training clip',
  session: 'Session',
  battle: 'Battle round',
};

/** Lightest to darkest: 1, 2–3, 4 or more in a day. */
const SHADES: Record<ActivityKind, [string, string, string]> = {
  clip: ['#a9c8ff', '#5b93ff', '#2557e0'],
  session: ['#ffb0b0', '#ff6363', '#d42a2a'],
  battle: ['#fff0a0', '#ffd23f', '#d99a00'],
};

const shade = (kind: ActivityKind, count: number) =>
  SHADES[kind][count >= 4 ? 2 : count >= 2 ? 1 : 0];

type Counts = Partial<Record<ActivityKind, number>>;

const dayKey = (d: Date) => `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;

/** One equal slice per kind done that day; a single kind is a solid dot. */
function dotBackground(counts: Counts): string | undefined {
  const present = KINDS.filter((k) => counts[k]);
  if (present.length === 0) return undefined;
  if (present.length === 1) return shade(present[0], counts[present[0]]!);
  const step = 360 / present.length;
  const stops = present.map((k, i) => {
    const c = shade(k, counts[k]!);
    return `${c} ${i * step}deg ${(i + 1) * step}deg`;
  });
  return `conic-gradient(${stops.join(', ')})`;
}

function describe(counts: Counts): string {
  const parts = KINDS.filter((k) => counts[k]).map((k) => {
    const n = counts[k]!;
    return `${n} ${LABELS[k][n === 1 ? 0 : 1]}`;
  });
  return parts.length ? parts.join(', ') : 'Nothing logged';
}

export default function Progress() {
  const today = new Date();
  // Months back from the current one; 0 is this month.
  const [back, setBack] = useState(0);
  const [selected, setSelected] = useState<string>(dayKey(today));

  const first = new Date(today.getFullYear(), today.getMonth() - back, 1);
  const next = new Date(first.getFullYear(), first.getMonth() + 1, 1);
  const activity = useActivity(first.getTime(), next.getTime());

  const byDay = new Map<string, Counts>();
  for (const a of activity ?? []) {
    const key = dayKey(new Date(a.at));
    const counts = byDay.get(key) ?? {};
    counts[a.kind] = (counts[a.kind] ?? 0) + 1;
    byDay.set(key, counts);
  }

  const daysInMonth = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate();
  const cells: Array<Date | null> = [
    ...Array<null>(first.getDay()).fill(null),
    ...Array.from(
      { length: daysInMonth },
      (_, i) => new Date(first.getFullYear(), first.getMonth(), i + 1),
    ),
  ];

  const todayKey = dayKey(today);
  const selectedDate = cells.find((d) => d && dayKey(d) === selected) ?? null;

  return (
    <div className="page">
      <header className="topbar">
        <Link to="/" className="btn btn-ghost">‹ Gallery</Link>
      </header>

      <h1 className="page-title">Progress</h1>

      <div className="cal-nav">
        <button className="btn btn-ghost" onClick={() => setBack(back + 1)} aria-label="Previous month">
          ‹
        </button>
        <span className="cal-month">
          {first.toLocaleDateString(undefined, { month: 'long', year: 'numeric' })}
        </span>
        <button
          className="btn btn-ghost"
          onClick={() => setBack(back - 1)}
          disabled={back === 0}
          aria-label="Next month"
        >
          ›
        </button>
      </div>

      <div className="cal-grid">
        {['S', 'M', 'T', 'W', 'T', 'F', 'S'].map((d, i) => (
          <span key={i} className="cal-weekday">{d}</span>
        ))}
        {cells.map((d, i) => {
          if (!d) return <span key={i} />;
          const key = dayKey(d);
          const bg = dotBackground(byDay.get(key) ?? {});
          const cls = ['cal-day'];
          if (key === todayKey) cls.push('cal-today');
          if (key === selected) cls.push('cal-selected');
          return (
            <button key={i} type="button" className={cls.join(' ')} onClick={() => setSelected(key)}>
              <span>{d.getDate()}</span>
              <span className="cal-dot" style={bg ? { background: bg } : undefined} />
            </button>
          );
        })}
      </div>

      <p className="cal-detail">
        {selectedDate ? (
          <>
            <strong>
              {selectedDate.toLocaleDateString(undefined, { weekday: 'long', month: 'short', day: 'numeric' })}
            </strong>
            {' · '}
            {activity ? describe(byDay.get(selected) ?? {}) : 'Loading…'}
          </>
        ) : (
          <span className="muted">Tap a day to see what you did.</span>
        )}
      </p>

      <div className="cal-key">
        {KINDS.map((k) => (
          <div key={k} className="cal-key-row">
            <span className="cal-key-shades">
              {SHADES[k].map((c) => (
                <span key={c} className="cal-dot" style={{ background: c }} />
              ))}
            </span>
            {KEY_LABELS[k]}
          </div>
        ))}
        <p className="muted cal-key-note">Lighter is 1 in a day, darker is 4 or more.</p>
      </div>
    </div>
  );
}
