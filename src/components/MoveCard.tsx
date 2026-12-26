import { Link } from 'react-router-dom';
import { posterUrl } from '../App';
import type { Move } from '../types';
import StatusBadge from './StatusBadge';

export default function MoveCard({
  move,
  clipCount,
  dimReady,
}: {
  move: Move;
  clipCount: number;
  /** Fade Ready moves among the rest. Off when only Ready moves are showing. */
  dimReady: boolean;
}) {
  const poster = posterUrl(move);
  return (
    <Link to={`/move/${move.id}`} className={dimReady && move.status === 'ready' ? 'card card-ready' : 'card'}>
      <div className="card-thumb" style={poster ? { backgroundImage: `url(${poster})` } : undefined}>
        {!poster && <span className="card-thumb-empty">♪</span>}
        {clipCount > 0 && <span className="card-clipcount">{clipCount} clip{clipCount > 1 ? 's' : ''}</span>}
      </div>
      <div className="card-body">
        <span className="card-name">{move.name}</span>
        <StatusBadge status={move.status} />
      </div>
    </Link>
  );
}
