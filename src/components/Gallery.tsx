import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../db';
import { useMoves } from '../hooks/useMoves';
import { STATUS_LABELS, STATUS_ORDER, type MoveStatus } from '../types';
import { useStalled } from '../hooks/useStalled';
import MoveCard from './MoveCard';
import NewMoveDialog from './NewMoveDialog';
import Settings from './Settings';
import Wordmark from './Wordmark';

/**
 * The status the gallery is filtered to, or null for every move. Kept outside
 * the component, which unmounts whenever a move is opened, so coming back shows
 * the same moves. A fresh launch starts unfiltered.
 */
let lastFilter: MoveStatus | null = null;

export default function Gallery() {
  const moves = useMoves();
  const stalled = useStalled(moves === undefined);
  const [filter, setFilterState] = useState(lastFilter);
  const [showNew, setShowNew] = useState(false);
  const [showSettings, setShowSettings] = useState(false);

  function setFilter(next: MoveStatus | null) {
    lastFilter = next;
    setFilterState(next);
  }

  const shown = filter ? moves?.filter((m) => m.status === filter) : moves;

  // Walk the moveId index only. Loading full rows here pulled every practice
  // video into memory on the gallery, on every write to the clips table.
  const counts = useLiveQuery(
    async () => {
      const m = new Map<string, number>();
      await db.clips.orderBy('moveId').eachKey((key) => {
        const moveId = String(key);
        m.set(moveId, (m.get(moveId) ?? 0) + 1);
      });
      return m;
    },
    [],
    new Map<string, number>(),
  );

  return (
    <div className="page">
      <header className="masthead">
        <h1><Wordmark /></h1>
        <button className="btn btn-ghost" onClick={() => setShowSettings(true)} aria-label="Settings">⚙</button>
      </header>

      <nav className="gallery-nav">
        <Link to="/battle" className="btn btn-primary">Battle Round</Link>
        <Link to="/sessions" className="btn btn-primary">Freestyle Session</Link>
        <Link to="/progress" className="btn btn-progress">Progress</Link>
        <button className="btn btn-new" onClick={() => setShowNew(true)}>
          <span className="btn-new-plus">+</span> New Move
        </button>
      </nav>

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
      {moves && moves.length === 0 && <p className="muted">No moves yet. Add one to get started.</p>}
      {moves && moves.length > 0 && (
        <div className="gallery-filter" role="group" aria-label="Show moves by status">
          <button
            type="button"
            className="filter filter-all"
            aria-pressed={filter === null}
            onClick={() => setFilter(null)}
          >
            <span className="filter-count">{moves.length}</span> All
          </button>
          {STATUS_ORDER.map((s) => (
            <button
              key={s}
              type="button"
              className={`filter filter-${s}`}
              aria-pressed={filter === s}
              // Tapping the one that's on turns it off again.
              onClick={() => setFilter(filter === s ? null : s)}
            >
              <span className="filter-count">{moves.filter((m) => m.status === s).length}</span>{' '}
              {STATUS_LABELS[s]}
            </button>
          ))}
        </div>
      )}
      {filter && moves && moves.length > 0 && shown?.length === 0 && (
        <p className="muted">
          No moves are {STATUS_LABELS[filter]}. Open a move to change its status, or tap All to see
          every move.
        </p>
      )}

      <div className="grid">
        {shown?.map((move) => (
          <MoveCard
            key={move.id}
            move={move}
            clipCount={counts.get(move.id) ?? 0}
            dimReady={filter === null}
          />
        ))}
      </div>

      {showNew && <NewMoveDialog onClose={() => setShowNew(false)} />}
      {showSettings && <Settings onClose={() => setShowSettings(false)} />}
    </div>
  );
}
