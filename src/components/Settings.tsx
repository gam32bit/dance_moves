import { useRef, useState } from 'react';
import {
  MAX_RESTORE_BYTES,
  compareWithDevice,
  exportBackup,
  readBackup,
  restoreBackup,
  type BackupComparison,
  type BackupFile,
} from '../backup';
import { formatBytes } from '../db';
import { describeError } from '../errors';
import { isInstalled, useLastBackup, useStorageProtection } from '../hooks/useBackupStatus';
import Modal from './Modal';

const plural = (n: number, thing: string) => `${n} ${thing}${n === 1 ? '' : 's'}`;
const day = (at: number) =>
  new Date(at).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });

function daysAgo(at: number): string {
  const midnight = (t: number) => new Date(t).setHours(0, 0, 0, 0);
  const days = Math.round((midnight(Date.now()) - midnight(at)) / 86_400_000);
  return days <= 0 ? 'today' : days === 1 ? 'yesterday' : `${days} days ago`;
}

export default function Settings({ onClose }: { onClose: () => void }) {
  const fileRef = useRef<HTMLInputElement>(null);
  const last = useLastBackup();
  const [busy, setBusy] = useState<string>();
  const [msg, setMsg] = useState<string>();
  /** A backup that has been opened and is waiting for a yes. */
  const [pending, setPending] = useState<{
    data: BackupFile;
    bytes: number;
    compared: BackupComparison;
  }>();

  /** One job at a time, with its failure shown here rather than lost. */
  async function run(label: string, job: () => Promise<void>) {
    setBusy(label);
    setMsg(undefined);
    try {
      await job();
    } catch (err) {
      setMsg(describeError(err));
    }
    setBusy(undefined);
  }

  const doExport = () =>
    run('Exporting…', async () => {
      const { bytes } = await exportBackup();
      setMsg(`Exported ${formatBytes(bytes)}. Check that it reached your Downloads.`);
    });

  if (pending) {
    const { exportedAt, backup, here, lost } = pending.compared;
    const losing = [
      lost.moves > 0 && plural(lost.moves, 'move'),
      lost.clips > 0 && plural(lost.clips, 'practice clip'),
    ].filter(Boolean);
    return (
      <Modal title="Replace what’s here?" onClose={() => !busy && setPending(undefined)}>
        <p>
          <strong>This backup</strong> is from {day(exportedAt)} ({daysAgo(exportedAt)}):{' '}
          {plural(backup.moves, 'move')}, {plural(backup.clips, 'practice clip')}.
        </p>
        <p>
          <strong>This phone</strong> has {plural(here.moves, 'move')},{' '}
          {plural(here.clips, 'practice clip')}.
        </p>
        {losing.length > 0 && (
          <p className="storage-warning">
            {losing.join(' and ')} on this phone {lost.moves + lost.clips === 1 ? 'isn’t' : 'aren’t'}{' '}
            in this backup and will be gone for good.
          </p>
        )}
        <p className="muted">
          Names, notes and statuses go back to how they were then. Sessions stay, and Progress
          keeps everything from both. As usual, practice clips over a week old are deleted unless
          they’re a move’s main clip or its only video.
        </p>
        {here.moves + here.clips > 0 && (
          <button className="btn" disabled={!!busy} onClick={doExport}>
            Export what’s here first
          </button>
        )}
        <button
          className="btn btn-danger"
          disabled={!!busy}
          onClick={() =>
            run('Restoring…', async () => {
              await restoreBackup(pending.data, pending.bytes);
              setTimeout(() => location.reload(), 800);
              setMsg('Restored. Reloading…');
            })
          }
        >
          Replace with this backup
        </button>
        <button className="btn btn-ghost" disabled={!!busy} onClick={() => setPending(undefined)}>
          Cancel
        </button>
        {(busy ?? msg) && <p className="muted">{busy ?? msg}</p>}
      </Modal>
    );
  }

  return (
    <Modal title="Settings" onClose={onClose}>
      <StorageProtection />
      <h3 className="settings-head">Backup</h3>
      <p className="muted">
        Everything lives only on this device. Export a backup now and then, and import it on a new
        phone or after a wipe.
      </p>
      {last !== undefined && (
        <p className={last ? undefined : 'error'}>
          {last
            ? `Last backup: ${day(last.at)} (${daysAgo(last.at)}), ${formatBytes(last.bytes)}.`
            : 'No backup recorded yet. Exports from before this update aren’t counted.'}
        </p>
      )}
      {last && last.bytes > MAX_RESTORE_BYTES && (
        <p className="storage-warning">
          That backup is too big for this app to open again. Delete practice clips you don’t need,
          then export a new one.
        </p>
      )}
      <button className="btn btn-primary" disabled={!!busy} onClick={doExport}>
        Export backup
      </button>
      <button className="btn" disabled={!!busy} onClick={() => fileRef.current?.click()}>
        Import backup…
      </button>
      <input
        ref={fileRef}
        type="file"
        accept="application/json"
        hidden
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = ''; // so picking the same file again still counts
          if (!file) return;
          void run('Opening the backup…', async () => {
            const data = await readBackup(file);
            setPending({ data, bytes: file.size, compared: await compareWithDevice(data) });
          });
        }}
      />
      {(busy ?? msg) && <p className="muted">{busy ?? msg}</p>}
    </Modal>
  );
}

function StorageProtection() {
  const { protection, ask } = useStorageProtection();
  const [asked, setAsked] = useState(false);
  if (protection === 'checking') return null;
  return (
    <>
      <h3 className="settings-head">Storage</h3>
      {protection === 'protected' && (
        <p>
          <span className="protect-dot on" /> <strong>Protected.</strong>{' '}
          <span className="muted">
            The browser won’t clear this app’s data by itself. Uninstalling the app or clearing
            its data still will.
          </span>
        </p>
      )}
      {protection === 'unprotected' && (
        <>
          <p>
            <span className="protect-dot" /> <strong>Not protected.</strong>{' '}
            <span className="muted">
              The browser may clear your moves and clips if the phone runs low on space.
              {!isInstalled() && ' Adding the app to your home screen and opening it from there can help.'}
            </span>
          </p>
          <button
            className="btn"
            onClick={() => void ask().then(() => setAsked(true))}
          >
            Ask for protection
          </button>
          {asked && (
            <p className="muted">
              The browser said no for now. It tends to agree once you’ve used the app more, and it’s
              asked again each time you open it. Until then, keep a recent backup.
            </p>
          )}
        </>
      )}
      {protection === 'unknown' && (
        <p className="muted">This browser doesn’t say whether it protects this app’s data. Keep a recent backup.</p>
      )}
    </>
  );
}
