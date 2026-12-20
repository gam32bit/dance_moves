import { useEffect, useState } from 'react';
import type { Clip } from '../types';
import { clipRetentionLabel, deleteClip, updateClip, useBlobUrl } from '../hooks/useClips';
import { guard } from '../errors';

function ClipItem({
  clip,
  isMain,
  kept,
  onUseAsMain,
  onMakeMove,
}: {
  clip: Clip;
  isMain: boolean;
  /** Kept past the weekly clean-up as the only video of a move with no main clip. */
  kept: boolean;
  onUseAsMain: () => void;
  onMakeMove: () => void;
}) {
  const url = useBlobUrl(clip.blob);
  const [note, setNote] = useState(clip.note);

  // Adopt the stored note if it changes elsewhere (import, another tab).
  useEffect(() => setNote(clip.note), [clip.note]);
  const date = new Date(clip.recordedAt).toLocaleString(undefined, {
    dateStyle: 'medium',
    timeStyle: 'short',
  });

  return (
    <li className="clip">
      {/* Muted so playing a clip never interrupts music from another app. */}
      {url && <video src={url} controls playsInline muted className="clip-video" />}
      <div className="clip-meta">
        <span className="muted">
          {date} · {clip.source}
          {isMain ? '' : kept ? ' · kept as newest clip' : ` · ${clipRetentionLabel(clip.recordedAt)}`}
        </span>
        <input
          className="clip-note"
          value={note}
          placeholder="Add a note…"
          onChange={(e) => setNote(e.target.value)}
          onBlur={() =>
            note !== clip.note &&
            void guard('Save clip note', () => updateClip(clip.id, { note }))
          }
        />
        <div className="clip-actions">
          {isMain ? (
            <span className="muted">Main clip</span>
          ) : (
            <button className="btn btn-ghost btn-sm" onClick={onUseAsMain}>
              Use as main
            </button>
          )}
          <button className="btn btn-ghost btn-sm" onClick={onMakeMove}>
            Make new move
          </button>
          <button
            className="btn btn-ghost btn-sm"
            onClick={() => void guard('Delete clip', () => deleteClip(clip.id))}
          >
            Delete
          </button>
        </div>
      </div>
    </li>
  );
}

export default function ClipList({
  clips,
  mainClipId,
  keepNewest,
  onUseAsMain,
  onMakeMove,
}: {
  /** Newest first. */
  clips: Clip[];
  mainClipId: string | undefined;
  /** The move has no main clip and no seed video, so its newest clip is never deleted. */
  keepNewest: boolean;
  onUseAsMain: (clipId: string) => void;
  onMakeMove: (clipId: string) => void;
}) {
  if (clips.length === 0) return <p className="muted">No practice clips saved yet.</p>;
  return (
    <ul className="clip-list">
      {clips.map((c, i) => (
        <ClipItem
          key={c.id}
          clip={c}
          isMain={c.id === mainClipId}
          kept={keepNewest && i === 0}
          onUseAsMain={() => onUseAsMain(c.id)}
          onMakeMove={() => onMakeMove(c.id)}
        />
      ))}
    </ul>
  );
}
