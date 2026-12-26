import { useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { uid } from '../db';
import { describeError, guard, reportError, withTimeout } from '../errors';
import { CUT_CLIP_NOTE } from '../hooks/useActivity';
import { newClip, useBlobUrl } from '../hooks/useClips';
import { nextMoveName, useMoves } from '../hooks/useMoves';
import {
  addMoveFromCut,
  deleteSession,
  retentionLabel,
  useIsFavorite,
  useSession,
} from '../hooks/useSessions';
import { canCut, cutSegment, ensureDuration, formatTime } from '../media';
import FavoriteButton from './FavoriteButton';
import Modal from './Modal';
import StillPicker from './StillPicker';

/** Where the move to cut usually is: near the end of the session. */
const JUMP_BACK_SECONDS = 30;

/** A cut is short, and the session is still there to cut again. */
const SAVE_TIMEOUT_MS = 30_000;

interface Cut {
  blob: Blob;
  name: string;
}

export default function SessionEditor() {
  const { id } = useParams();
  const session = useSession(id);
  const favorite = useIsFavorite(id) ?? false;
  const moves = useMoves();
  const navigate = useNavigate();
  const src = useBlobUrl(session?.blob ?? undefined);
  const videoRef = useRef<HTMLVideoElement>(null);

  const [start, setStart] = useState<number | null>(null);
  const [end, setEnd] = useState<number | null>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const [cut, setCut] = useState<Cut | null>(null);
  const [added, setAdded] = useState<{ id: string; name: string }[]>([]);
  // ensureDuration ends by seeking to 0, so a jump made before it finishes would be undone.
  const [durationReady, setDurationReady] = useState(false);

  if (session === undefined) {
    return <div className="page"><p className="muted">Loading…</p></div>;
  }
  if (session === null) {
    return (
      <div className="page">
        <p className="muted">
          This session is gone — unstarred sessions delete themselves after 7 days.{' '}
          <Link to="/sessions">Back to sessions</Link>
        </p>
      </div>
    );
  }

  const cutting = progress !== null;
  const length = start !== null && end !== null ? end - start : null;
  const valid = length !== null && length > 0.2;

  function here(): number {
    return videoRef.current?.currentTime ?? 0;
  }

  function jumpNearEnd() {
    const v = videoRef.current;
    if (!v || !Number.isFinite(v.duration)) return;
    v.currentTime = Math.max(0, v.duration - JUMP_BACK_SECONDS);
  }

  async function startCut() {
    const v = videoRef.current;
    if (!v || start === null || end === null) return;
    setProgress(0);
    try {
      const blob = await cutSegment(v, start, end, setProgress);
      setCut({ blob, name: nextMoveName(moves ?? []) });
    } catch (err) {
      reportError('Cut move', new Error(describeError(err)));
    } finally {
      setProgress(null);
    }
  }

  return (
    <div className="page">
      <header className="topbar">
        <Link to="/sessions" className="btn btn-ghost">‹ Sessions</Link>
        <span className="muted">{retentionLabel(session.recordedAt, favorite)}</span>
        <div className="topbar-actions">
          <FavoriteButton id={session.id} favorite={favorite} />
          <button
            className="btn btn-ghost"
            onClick={async () => {
              if (confirm('Delete this session? Moves already cut from it stay.')) {
                const ok = await guard('Delete session', () =>
                  deleteSession(session.id).then(() => true),
                );
                if (ok !== undefined) navigate('/sessions');
              }
            }}
          >
            Delete
          </button>
        </div>
      </header>

      {src && (
        <video
          ref={videoRef}
          src={src}
          controls={!cutting}
          playsInline
          muted
          preload="auto"
          className="hero-video"
          onLoadedMetadata={(e) =>
            void ensureDuration(e.currentTarget).then(() => setDurationReady(true))
          }
        />
      )}

      <button
        className="btn cut-jump"
        disabled={!durationReady || cutting}
        onClick={jumpNearEnd}
      >
        Jump to last {JUMP_BACK_SECONDS}s
      </button>

      {!canCut() && (
        <p className="error">This browser can’t cut clips out of a video. Open the app in Chrome.</p>
      )}

      <p className="muted">
        Pause where a move starts and tap <b>Mark start</b>, then where it ends and tap <b>Mark end</b>.
      </p>
      <div className="cut-marks">
        <button className="btn" disabled={cutting} onClick={() => setStart(here())}>
          Mark start
        </button>
        <span className="cut-time">{start === null ? '–' : formatTime(start)}</span>
        <button className="btn" disabled={cutting} onClick={() => setEnd(here())}>
          Mark end
        </button>
        <span className="cut-time">{end === null ? '–' : formatTime(end)}</span>
      </div>
      {length !== null && length <= 0.2 && (
        <p className="error">The end needs to be after the start.</p>
      )}

      <button
        className="btn btn-primary cut-go"
        disabled={!valid || cutting || !canCut()}
        onClick={() => void startCut()}
      >
        {cutting
          ? `Cutting… ${progress!.toFixed(1)} / ${length!.toFixed(1)}s`
          : valid
            ? `Cut move (${length!.toFixed(1)}s)`
            : 'Cut move'}
      </button>

      {added.length > 0 && (
        <div className="cut-added">
          <h2>Added to the gallery</h2>
          <ul>
            {added.map((m) => (
              <li key={m.id}>
                <Link to={`/move/${m.id}`}>{m.name}</Link>
              </li>
            ))}
          </ul>
        </div>
      )}

      {cut && (
        <CutDialog
          cut={cut}
          onClose={() => setCut(null)}
          onAdded={(moveId, name) => {
            setAdded((a) => [...a, { id: moveId, name }]);
            setCut(null);
            setStart(null);
            setEnd(null);
          }}
        />
      )}
    </div>
  );
}

function CutDialog({
  cut,
  onClose,
  onAdded,
}: {
  cut: Cut;
  onClose: () => void;
  onAdded: (moveId: string, name: string) => void;
}) {
  const url = useBlobUrl(cut.blob);
  const [name, setName] = useState(cut.name);
  const [saving, setSaving] = useState(false);
  // Kept across tries, so trying again after a timeout can't add the move twice.
  const [clip] = useState(() => newClip(uid(), cut.blob, 'recorded', CUT_CLIP_NOTE));

  async function save(still: string) {
    setSaving(true);
    try {
      const finalName = name.trim() || cut.name;
      await withTimeout(SAVE_TIMEOUT_MS, () => addMoveFromCut(finalName, clip, still));
      onAdded(clip.moveId, finalName);
    } catch (err) {
      reportError('Add move', err);
      setSaving(false);
    }
  }

  return (
    <Modal title="New move" onClose={() => !saving && onClose()}>
      <label className="field">
        <span>Name</span>
        <input value={name} onChange={(e) => setName(e.target.value)} />
      </label>
      <p className="muted">Pick the frame you’ll recognise it by in the gallery.</p>
      {url && (
        <StillPicker
          src={url}
          onPick={save}
          busy={saving}
          pickLabel={saving ? 'Adding…' : 'Add to gallery with this thumbnail'}
        />
      )}
    </Modal>
  );
}
