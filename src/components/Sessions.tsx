import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { formatBytes, storageDiagnostics, storageEstimate } from '../db';
import { describeError, guard, reportError, withTimeout } from '../errors';
import { addSession, deleteSession, retentionLabel, useSessionList } from '../hooks/useSessions';
import { formatMinutes } from '../media';
import ClipRecorder from './ClipRecorder';
import FavoriteButton from './FavoriteButton';
import Modal from './Modal';

/** A long freestyle can run a while; this stops one left recording in a bag. */
const SESSION_MAX_SECONDS = 30 * 60;

/** Writing a several-hundred-MB recording to disk takes longer than a short clip. */
const SAVE_TIMEOUT_MS = 120_000;

/**
 * Sessions are only a source to cut from, so they don't need full quality.
 * About 11 MB a minute, so a 20-minute session is roughly 225 MB.
 */
const SESSION_BITRATE = 1_500_000;

/**
 * The session list got slow on the phone after about a dozen long recordings
 * (several GB). Warn well before that, or when the device itself is nearly full.
 */
const STORAGE_WARN_BYTES = 2e9;
const STORAGE_WARN_FRACTION = 0.8;

export default function Sessions() {
  const sessions = useSessionList();
  const [adding, setAdding] = useState(false);
  const [saving, setSaving] = useState(false);
  const [storage, setStorage] = useState<{ usage: number; quota: number } | null>(null);

  // Kept apart from the list query so the list never waits on it. Re-runs
  // whenever a session is added or deleted.
  useEffect(() => {
    let live = true;
    void storageEstimate().then((est) => live && setStorage(est));
    return () => {
      live = false;
    };
  }, [sessions]);

  const storageFull =
    storage !== null &&
    (storage.usage >= STORAGE_WARN_BYTES || storage.usage >= storage.quota * STORAGE_WARN_FRACTION);

  async function handleCapture(blob: Blob, source: 'recorded' | 'uploaded') {
    if (blob.size === 0) return;
    setSaving(true);
    try {
      await withTimeout(SAVE_TIMEOUT_MS, () => addSession(blob, source));
      setAdding(false);
    } catch (err) {
      const why = await storageDiagnostics();
      reportError('Save session', new Error(`${describeError(err)} (${why})`));
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="page">
      <header className="topbar">
        <Link to="/" className="btn btn-ghost">‹ Gallery</Link>
        <button className="btn btn-primary" onClick={() => setAdding(true)}>+ New session</button>
      </header>

      <h1 className="page-title">Sessions</h1>
      <p className="muted">
        Record a long freestyle, then cut the moves you like out of it into the gallery.
        Sessions delete themselves after 7 days unless you star them.
      </p>

      {storage && (
        <p className={storageFull ? 'storage-warning' : 'muted'}>
          This app is using {formatBytes(storage.usage)} on this phone.
          {storageFull &&
            ' That’s getting full, which can make the app slow — delete sessions you’ve finished cutting from.'}
        </p>
      )}

      {sessions === undefined && <p className="muted">Loading…</p>}
      {sessions?.length === 0 && <p className="muted">No sessions yet.</p>}

      <ul className="session-list">
        {sessions?.map((s) => (
          <li key={s.id} className="session-row">
            <Link to={`/session/${s.id}`} className="session-link">
              <span>
                {new Date(s.recordedAt).toLocaleString(undefined, {
                  weekday: 'short',
                  month: 'short',
                  day: 'numeric',
                  hour: 'numeric',
                  minute: '2-digit',
                })}
                {s.seconds != null && ` · ${formatMinutes(s.seconds)}`}
              </span>
              <span className="muted">{retentionLabel(s.recordedAt, s.favorite)}</span>
            </Link>
            <FavoriteButton id={s.id} favorite={s.favorite} />
            <button
              className="btn btn-ghost btn-sm"
              onClick={() => {
                if (confirm('Delete this session? Moves already cut from it stay.')) {
                  void guard('Delete session', () => deleteSession(s.id));
                }
              }}
            >
              Delete
            </button>
          </li>
        ))}
      </ul>

      {adding && (
        <Modal title="New session" onClose={() => !saving && setAdding(false)}>
          <ClipRecorder
            onCapture={handleCapture}
            saving={saving}
            maxSeconds={SESSION_MAX_SECONDS}
            uploadOpensCamera={false}
            videoBitsPerSecond={SESSION_BITRATE}
          />
        </Modal>
      )}
    </div>
  );
}
