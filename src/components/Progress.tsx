import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useActivity } from '../hooks/useActivity';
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
  session: 'Session',
  battle: 'Battle round',
};

/** Lightest to darkest: under 10 minutes, 10–29, 30 or more in a day. */
const SHADES: Record<ActivityKind, [string, string, string]> = {
  clip: ['#a9c8ff', '#5b93ff', '#2557e0'],
  session: ['#ffb0b0', '#ff6363', '#d42a2a'],
  battle: ['#fff0a0', '#ffd23f', '#d99a00'],
};

const MID_MINUTES = 10;
const DARK_MINUTES = 30;

const shade = (kind: ActivityKind, seconds: number) =>
  SHADES[kind][seconds >= DARK_MINUTES * 60 ? 2 : seconds >= MID_MINUTES * 60 ? 1 : 0];

/** One kind's day: total known seconds, plus entries whose length was never recorded. */
interface Tally {
  seconds: number;
  unknown: number;
}
type Day = Partial<Record<ActivityKind, Tally>>;

const dayKey = (d: Date) => `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;

/** One equal slice per kind done that day; a single kind is a solid dot. */
function dotBackground(day: Day): string | undefined {
  const present = KINDS.filter((k) => day[k]);
  if (present.length === 0) return undefined;
  if (present.length === 1) return shade(present[0], day[present[0]]!.seconds);
  const step = 360 / present.length;
  const stops = present.map((k, i) => {
    const c = shade(k, day[k]!.seconds);
    return `${c} ${i * step}deg ${(i + 1) * step}deg`;
  });
  return `conic-gradient(${stops.join(', ')})`;
}

function formatMinutes(seconds: number): string {
  const min = Math.round(seconds / 60);
  if (min < 1) return '<1 min';
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60);
  const m = min % 60;
  return m ? `${h} h ${m} min` : `${h} h`;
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
        <p className="muted cal-key-note">
          Lighter is under {MID_MINUTES} min in a day, darker is {DARK_MINUTES} min or more.
        </p>
      </div>
    </div>
  );
}
