import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { posterUrl } from '../App';
import { useMoves } from '../hooks/useMoves';
import { useStalled } from '../hooks/useStalled';
import { formatCountdown, useCountdown } from '../hooks/useCountdown';
import { ROUND_MS, logBattleRound } from '../hooks/useActivity';
import { guard } from '../errors';
import type { Move } from '../types';
import Readout from './Readout';

function MoveTile({
  move,
  className,
  onClick,
}: {
  move: Move;
  className: string;
  onClick: () => void;
}) {
  const poster = posterUrl(move);
  return (
    <button type="button" className={className} onClick={onClick}>
      <div
        className="card-thumb"
        style={poster ? { backgroundImage: `url(${poster})` } : undefined}
      >
        {!poster && <span className="card-thumb-empty">♪</span>}
      </div>
      <div className="card-body">
        <span className="card-name">{move.name}</span>
      </div>
    </button>
  );
}

export default function BattleRound() {
  const moves = useMoves();
  const stalled = useStalled(moves === undefined);
  const { remaining, running, done, start, cancel } = useCountdown(ROUND_MS);

  // A round counts on the Progress page only if the timer ran out, not if it was stopped.
  useEffect(() => {
    if (done) void guard('Log battle round', logBattleRound);
  }, [done]);

  // Session state only — a reload, or a trip back to the gallery, starts fresh.
  const [hitIds, setHitIds] = useState<string[]>([]);

  const ready = moves?.filter((m) => m.status === 'ready') ?? [];
  const remainingMoves = ready.filter((m) => !hitIds.includes(m.id));
  // Ordered by when they were tapped, so the most recent mis-tap is easiest to find.
  const hitMoves = hitIds
    .map((id) => ready.find((m) => m.id === id))
    .filter((m): m is Move => m !== undefined);

  function newSession() {
    cancel();
    setHitIds([]);
  }

  return (
    <div className="page">
      <header className="topbar">
        <Link to="/" className="btn btn-ghost">‹ Gallery</Link>
        {ready.length > 0 && (
          <span className="battle-left">
            {remainingMoves.length} of {ready.length} left
          </span>
        )}
        {hitIds.length > 0 && (
          <button className="btn btn-ghost" onClick={newSession}>
            New session
          </button>
        )}
      </header>

      <div className="battle-timer">
        <Readout
          className={`round-readout${running ? ' timer-running' : done ? ' round-done' : ''}`}
          text={done ? 'Time!' : formatCountdown(remaining)}
        />
        {running ? (
          <button className="btn" onClick={cancel}>
            Stop
          </button>
        ) : (
          <button className="btn btn-primary" onClick={start}>
            {done ? 'Next round' : 'Start round'}
          </button>
        )}
      </div>

      {!moves && !stalled && <p className="muted">Loading…</p>}
      {!moves && stalled && (
        <div className="stalled">
          <p className="error">
            Your moves are taking too long to load. The database may be blocked
            by another copy of the app in a different tab.
          </p>
          <button className="btn btn-primary" onClick={() => location.reload()}>
            Reload
          </button>
        </div>
      )}

      {moves && ready.length === 0 && (
        <p className="muted">
          No moves are marked Ready yet. Mark a few in the <Link to="/">gallery</Link> and
          they'll show up here to work into your rounds.
        </p>
      )}

      {moves && ready.length > 0 && remainingMoves.length === 0 && (
        <p className="muted">You hit everything. Start a new session to go again.</p>
      )}

      <div className="grid">
        {remainingMoves.map((move) => (
          <MoveTile
            key={move.id}
            move={move}
            className="card battle-tile"
            onClick={() => setHitIds((ids) => [...ids, move.id])}
          />
        ))}
      </div>

      {hitMoves.length > 0 && (
        <>
          <div className="section-head">
            <h2>Done ({hitMoves.length})</h2>
            <span className="muted">Tap to put one back</span>
          </div>
          <div className="grid grid-done">
            {hitMoves.map((move) => (
              <MoveTile
                key={move.id}
                move={move}
                className="card battle-tile battle-tile-done"
                onClick={() => setHitIds((ids) => ids.filter((id) => id !== move.id))}
              />
            ))}
          </div>
        </>
      )}
    </div>
  );
}
