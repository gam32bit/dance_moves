import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useActivity } from '../hooks/useActivity';
import { formatMinutes } from '../media';
import type { ActivityKind } from '../types';

/** Dot segments always run in this order, so each colour keeps its place. */
const KINDS: ActivityKind[] = ['clip', 'session', 'battle'];

const LABELS: Record<ActivityKind, string> = {
  clip: 'training',
  session: 'sessions',
  battle: 'battle rounds',
};

/** For entries logged before lengths were recorded, which can only be counted. */
const COUNT_LABELS: Record<ActivityKind, [string, string]> = {
  clip: ['training clip', 'training clips'],
  session: ['session', 'sessions'],
  battle: ['battle round', 'battle rounds'],
};

const KEY_LABELS: Record<ActivityKind, string> = {
  clip: 'Training (clips + practice timer)',
  session: 'Freestyle Session',
  battle: 'Battle Round',
};

/**
 * Lightest, middle and darkest of each colour. A day's shade sits on this scale by
 * its minutes compared with that colour's longest day in the month shown.
 */
const SHADES: Record<ActivityKind, [string, string, string]> = {
  clip: ['#a9c8ff', '#5b93ff', '#2557e0'],
  session: ['#ffb0b0', '#ff6363', '#d42a2a'],
  battle: ['#fff0a0', '#ffd23f', '#d99a00'],
};

const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));

/** Blend two hex colours; f = 0 gives a, 1 gives b. */
function mix(a: string, b: string, f: number): string {
  const [x, y] = [rgb(a), rgb(b)];
  return `rgb(${x.map((v, i) => Math.round(v + (y[i] - v) * f)).join(', ')})`;
}

/** `max` is the kind's longest day this month; unknown-length days come out lightest. */
function shade(kind: ActivityKind, seconds: number, max: number): string {
  const t = max > 0 ? Math.min(seconds / max, 1) : 0;
  const [light, mid, dark] = SHADES[kind];
  return t < 0.5 ? mix(light, mid, t * 2) : mix(mid, dark, (t - 0.5) * 2);
}

/** One kind's day: total known seconds, plus entries whose length was never recorded. */
interface Tally {
  seconds: number;
  unknown: number;
}
type Day = Partial<Record<ActivityKind, Tally>>;
type Maxes = Partial<Record<ActivityKind, number>>;

const dayKey = (d: Date) => `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;

/** One equal slice per kind done that day; a single kind is a solid dot. */
function dotBackground(day: Day, maxes: Maxes): string | undefined {
  const present = KINDS.filter((k) => day[k]);
  if (present.length === 0) return undefined;
  const c = (k: ActivityKind) => shade(k, day[k]!.seconds, maxes[k] ?? 0);
  if (present.length === 1) return c(present[0]);
  const step = 360 / present.length;
  const stops = present.map((k, i) => {
    return `${c(k)} ${i * step}deg ${(i + 1) * step}deg`;
  });
  return `conic-gradient(${stops.join(', ')})`;
}

function describe(day: Day): string {
  const parts = KINDS.filter((k) => day[k]).map((k) => {
    const { seconds, unknown } = day[k]!;
    const n = `${unknown} ${COUNT_LABELS[k][unknown === 1 ? 0 : 1]}`;
    if (seconds === 0) return `${n} (length unknown)`;
    return `${formatMinutes(seconds)} ${LABELS[k]}${unknown ? ` (+${n} of unknown length)` : ''}`;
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

  const byDay = new Map<string, Day>();
  for (const a of activity ?? []) {
    const key = dayKey(new Date(a.at));
    const day = byDay.get(key) ?? {};
    const tally = (day[a.kind] ??= { seconds: 0, unknown: 0 });
    if (a.seconds == null) tally.unknown += 1;
    else tally.seconds += a.seconds;
    byDay.set(key, day);
  }

  // Each colour's longest day this month sets the dark end of its scale.
  const maxes: Maxes = {};
  for (const day of byDay.values()) {
    for (const k of KINDS) {
      const secs = day[k]?.seconds ?? 0;
      if (secs > (maxes[k] ?? 0)) maxes[k] = secs;
    }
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
          const bg = dotBackground(byDay.get(key) ?? {}, maxes);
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
            <span
              className="cal-key-scale"
              style={{ background: `linear-gradient(to right, ${SHADES[k].join(', ')})` }}
            />
            <span>
              {KEY_LABELS[k]}
              {maxes[k] ? <span className="muted"> · darkest {formatMinutes(maxes[k]!)}</span> : null}
            </span>
          </div>
        ))}
        <p className="muted cal-key-note">
          Shades are relative to this month: the darkest dot of each colour is your longest
          day of it, and the rest are lighter in proportion.
        </p>
      </div>
    </div>
  );
}
