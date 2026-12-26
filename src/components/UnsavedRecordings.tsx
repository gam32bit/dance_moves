import { useState } from 'react';
import { formatBytes } from '../db';
import {
  discard,
  retry,
  saveToPhone,
  useHeldRecordings,
  type HeldRecording,
} from '../unsaved';

const HEADINGS: Record<HeldRecording['state'], string> = {
  slow: 'Still saving',
  failed: 'Not saved',
  retrying: 'Saving again…',
  saved: 'Saved',
};

function Held({ recording: h }: { recording: HeldRecording }) {
  const [copied, setCopied] = useState(false);

  return (
    <div className={`unsaved unsaved-${h.state}`}>
      <strong>{HEADINGS[h.state]}</strong>
      <span>
        Your {h.what} ({formatBytes(h.blob.size)})
      </span>
      {h.state !== 'saved' && (
        <>
          {h.state === 'failed' && <span className="error">{h.why}</span>}
          <span className="muted">
            {copied
              ? 'Check that the video is in your Downloads. Once it is, it’s safe to dismiss this or reload the app.'
              : h.state === 'failed'
                ? 'The video is only held while the app stays open. If trying again doesn’t work, save it to your phone before you close or reload the app.'
                : 'This is taking longer than usual. You can carry on, but keep the app open. If it never finishes, save it to your phone, then reload the app.'}
          </span>
          {h.diagnostics && <span className="muted unsaved-diagnostics">{h.diagnostics}</span>}
          <div className="unsaved-actions">
            {(h.state === 'failed' || h.state === 'retrying') && (
              <button
                className="btn btn-primary btn-sm"
                disabled={h.state === 'retrying'}
                onClick={() => retry(h.id)}
              >
                Try again
              </button>
            )}
            <button
              className="btn btn-sm"
              onClick={() => {
                saveToPhone(h);
                setCopied(true);
              }}
            >
              Save to phone
            </button>
            <button
              className="btn btn-ghost btn-sm"
              disabled={h.state === 'retrying'}
              onClick={() => {
                // A write that's still going can't be called back, only no longer waited for.
                const question =
                  h.state === 'slow'
                    ? `Stop waiting for your ${h.what}? If it does finish saving, it will still show up in the app.`
                    : `Discard your ${h.what}? The video will be gone.`;
                if (confirm(question)) discard(h.id);
              }}
            >
              {h.state === 'slow' ? 'Stop waiting' : 'Discard'}
            </button>
          </div>
        </>
      )}
    </div>
  );
}

/** Recordings that haven't reached the database yet. Stays up on every page until each one is dealt with. */
export default function UnsavedRecordings() {
  const held = useHeldRecordings();
  return (
    <div role="status" className="toast-group">
      {held.map((h) => (
        <Held key={h.id} recording={h} />
      ))}
    </div>
  );
}
