import { useEffect } from 'react';
import { formatCountdown, useCountdown } from '../hooks/useCountdown';
import { PRACTICE_MS, logPracticeTimer } from '../hooks/useActivity';
import { guard } from '../errors';

export default function PracticeTimer() {
  const { remaining, running, done, start, cancel } = useCountdown(PRACTICE_MS);

  // Counts as training time on the Progress page only if it ran out, not if stopped.
  useEffect(() => {
    if (done) void guard('Log practice time', logPracticeTimer);
  }, [done]);

  return (
    <div className="practice-timer">
      <span className={running ? 'timer-readout timer-running' : 'timer-readout'}>
        {done ? 'Time!' : formatCountdown(remaining)}
      </span>
      {running ? (
        <button className="btn btn-sm" onClick={cancel}>
          Stop
        </button>
      ) : (
        <button className="btn btn-primary btn-sm" onClick={start}>
          {done ? 'Practice 5 more' : 'Practice 5 min'}
        </button>
      )}
    </div>
  );
}
