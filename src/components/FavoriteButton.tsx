import { guard } from '../errors';
import { setFavorite } from '../hooks/useSessions';

/** Star a session to keep it past the 7-day cleanup, e.g. one worth rewatching. */
export default function FavoriteButton({ id, favorite }: { id: string; favorite: boolean }) {
  return (
    <button
      className={favorite ? 'btn btn-ghost btn-sm star star-on' : 'btn btn-ghost btn-sm star'}
      aria-pressed={favorite}
      aria-label={favorite ? 'Unstar session' : 'Star session'}
      title={favorite ? 'Starred — kept until you delete it' : 'Star to keep it'}
      onClick={() => void guard('Star session', () => setFavorite(id, !favorite))}
    >
      {favorite ? '★' : '☆'}
    </button>
  );
}
