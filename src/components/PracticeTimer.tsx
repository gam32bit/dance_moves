import { useLiveQuery } from 'dexie-react-hooks';
import { getMeta, setMeta } from '../db';
import { formatElapsed, useStopwatch } from '../hooks/useStopwatch';
import { logPracticeTimer } from '../hooks/useActivity';
import { guard } from '../errors';
import Readout from './Readout';

/** Shorter runs (a stray tap) aren't logged on the Progress page. */
const MIN_LOGGED_MS = 60_000;
const CHIME_KEY = 'practiceChimeMinutes';
const DEFAULT_CHIME_MINUTES = 5;

/**
 * Practice stopwatch on a move page. Stopping it, or leaving the move while it
 * runs, logs the time as training on the Progress page.
 */
export default function PracticeTimer() {
  const minutes = useLiveQuery(() => getMeta<number>(CHIME_KEY)) ?? DEFAULT_CHIME_MINUTES;

  const { elapsed, running, start, stop } = useStopwatch(minutes * 60_000, (ms) => {
    if (ms >= MIN_LOGGED_MS) void guard('Log practice time', () => logPracticeTimer(ms / 1000));
  });

  const setMinutes = (n: number) =>
    void guard('Save chime setting', () => setMeta(CHIME_KEY, Math.max(1, n)));

  return (
    <div className="practice-timer">
      <Readout
        className={running ? 'timer-readout timer-running' : 'timer-readout'}
        text={formatElapsed(elapsed)}
      />
      {running ? (
        <button className="btn btn-sm" onClick={stop}>
          Stop
        </button>
      ) : (
        <button className="btn btn-primary btn-sm" onClick={start}>
          Start practice
        </button>
      )}
      <span className="timer-chime">
        <span className="muted">Chime every</span>
        <button
          className="btn btn-ghost btn-sm"
          onClick={() => setMinutes(minutes - 1)}
          disabled={minutes <= 1}
          aria-label="Chime more often"
        >
          −
        </button>
        <span>{minutes} min</span>
        <button
          className="btn btn-ghost btn-sm"
          onClick={() => setMinutes(minutes + 1)}
          aria-label="Chime less often"
        >
          +
        </button>
      </span>
    </div>
  );
}
