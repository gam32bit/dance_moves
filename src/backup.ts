import { db, getMeta, setMeta } from './db';
import { FIRST_BATCH } from './seed';
import type { Activity, Clip, Move } from './types';
import { CUT_CLIP_NOTE, clipActivity, fillMissingLengths } from './hooks/useActivity';

export interface BackupFile {
  format: 'dance-moves-backup';
  version: 1;
  exportedAt: string;
  moves: Move[];
  clips: Array<Omit<Clip, 'blob'> & { blobBase64: string }>;
  /** Progress history. Absent in backups made before the Progress page. */
  activity?: Activity[];
  /** Bundled clips the device had been offered (see seed.ts). Absent in backups before Dec 26 2026. */
  seededClips?: string[];
}

/** `meta` key: when this device last exported (or was restored from) a backup, and its size. */
export const LAST_BACKUP = 'lastBackup';

export interface LastBackup {
  at: number;
  bytes: number;
}

/**
 * A backup is read back as one string, and Chrome's limit for one is about 537
 * million characters. A file past this can be written but not opened again.
 */
export const MAX_RESTORE_BYTES = 536_000_000;

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve((r.result as string).split(',')[1] ?? '');
    r.onerror = () => reject(r.error);
    r.readAsDataURL(blob);
  });
}

function base64ToBlob(b64: string, mime: string): Blob {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new Blob([bytes], { type: mime });
}

export async function exportBackup(): Promise<LastBackup> {
  const at = Date.now();
  const moves = await db.moves.toArray();
  const activity = await db.activity.toArray();
  const seededClips = (await getMeta<string[]>('seededClips')) ?? [];
  const ids = await db.clips.orderBy('recordedAt').primaryKeys();

  // Assembled as Blob parts rather than one JSON.stringify of everything: a few
  // hundred MB of video base64-encodes into a single string that exceeds the
  // engine's max string length, so the old version failed on exactly the
  // libraries big enough to be worth backing up.
  const parts: BlobPart[] = [
    `{"format":"dance-moves-backup","version":1,"exportedAt":${JSON.stringify(
      new Date(at).toISOString(),
    )},"moves":${JSON.stringify(moves)},"activity":${JSON.stringify(
      activity,
    )},"seededClips":${JSON.stringify(seededClips)},"clips":[`,
  ];

  let first = true;
  for (const id of ids) {
    const clip = await db.clips.get(id as string);
    if (!clip) continue;
    const { blob, ...rest } = clip;
    const entry = { ...rest, blobBase64: await blobToBase64(blob) };
    parts.push((first ? '' : ',') + JSON.stringify(entry));
    first = false;
  }
  parts.push(']}');

  const file = new Blob(parts, { type: 'application/json' });
  const url = URL.createObjectURL(file);
  const a = document.createElement('a');
  a.href = url;
  a.download = `dance-moves-backup-${new Date().toISOString().slice(0, 10)}.json`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  // Revoking immediately can cancel the download before it starts.
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
  const last: LastBackup = { at, bytes: file.size };
  await setMeta(LAST_BACKUP, last);
  return last;
}

/** Open a backup file without changing anything. Throws a message fit to show. */
export async function readBackup(file: File): Promise<BackupFile> {
  // Not being able to open a file and the file being broken need different
  // messages: only the second is a reason to go looking for another backup.
  let text: string;
  try {
    text = await file.text();
  } catch (err) {
    console.error('[dance-moves] Open backup:', err);
    const mb = Math.round(file.size / 1e6);
    throw new Error(
      file.size > MAX_RESTORE_BYTES
        ? `This backup is ${mb} MB, too big for the browser to open. Nothing was changed. Keep the file: the videos in it are fine.`
        : `The phone couldn't open this file (${mb} MB). Nothing was changed. Keep the file, close other apps and try again.`,
    );
  }
  let data: BackupFile | null = null;
  try {
    data = JSON.parse(text);
  } catch (err) {
    console.error('[dance-moves] Read backup:', err);
  }
  if (
    data?.format !== 'dance-moves-backup' ||
    !Array.isArray(data.moves) ||
    !Array.isArray(data.clips) ||
    Number.isNaN(Date.parse(data.exportedAt))
  ) {
    throw new Error("That file isn't a complete Dance Moves backup. Nothing was changed.");
  }
  return data;
}

export interface BackupComparison {
  exportedAt: number;
  backup: { moves: number; clips: number };
  here: { moves: number; clips: number };
  /** On this device but not in the backup, so gone if it is restored. */
  lost: { moves: number; clips: number };
}

/** What restoring this backup would swap, so the user can decide with the facts. */
export async function compareWithDevice(data: BackupFile): Promise<BackupComparison> {
  const moveIds = new Set(data.moves.map((m) => m.id));
  const clipIds = new Set(data.clips.map((c) => c.id));
  // A bundled move gets a new id on every install, so on a wiped phone only its
  // clip's filename says it's the same move.
  const seedClips = new Set(data.moves.map((m) => m.seedClip).filter(Boolean));
  const moves = await db.moves.toArray();
  // Keys only: never loads the videos.
  const clips = await db.clips.toCollection().primaryKeys();
  const withClips = new Set(await db.clips.orderBy('moveId').uniqueKeys());
  /** A bundled move nobody has done anything with isn't a loss: the app can make it again. */
  const untouched = (m: Move) =>
    !!m.seedClip &&
    m.status === 'not_started' &&
    !m.notes &&
    !m.still &&
    !m.mainClipId &&
    /^Move \d+$/.test(m.name) &&
    !withClips.has(m.id);
  return {
    exportedAt: Date.parse(data.exportedAt),
    backup: { moves: data.moves.length, clips: data.clips.length },
    here: { moves: moves.length, clips: clips.length },
    lost: {
      moves: moves.filter(
        (m) => !moveIds.has(m.id) && !(m.seedClip && seedClips.has(m.seedClip)) && !untouched(m),
      ).length,
      clips: clips.filter((id) => !clipIds.has(id)).length,
    },
  };
}

/** Replace this device's moves and clips with the backup's. All or nothing. */
export async function restoreBackup(data: BackupFile, bytes: number): Promise<void> {
  const clips: Clip[] = data.clips.map(({ blobBase64, ...rest }) => ({
    ...rest,
    blob: base64ToBlob(blobBase64, rest.mime),
  }));
  // History is merged rather than replaced: it records what happened, so
  // nothing on this device should vanish because an older backup lacked it.
  const activity =
    data.activity ??
    clips.filter((c) => c.note !== CUT_CLIP_NOTE).map((c) => clipActivity(c.id, c.recordedAt));
  const last: LastBackup = { at: Date.parse(data.exportedAt), bytes };
  await db.transaction('rw', db.moves, db.clips, db.activity, db.meta, async () => {
    await db.moves.clear();
    await db.clips.clear();
    await db.moves.bulkAdd(data.moves);
    await db.clips.bulkAdd(clips);
    // A backup from before lengths were logged must not wipe the ones measured here.
    const existing = await db.activity.bulkGet(activity.map((a) => a.id));
    await db.activity.bulkPut(
      activity.map((a, i) => {
        const seconds = a.seconds ?? existing[i]?.seconds;
        return seconds == null ? a : { ...a, seconds };
      }),
    );
    await setMeta(LAST_BACKUP, last);
    // Which bundled clips count as already offered must match the moves being
    // restored. Otherwise clips added to the app after the backup was made are
    // wiped here and never offered again. Older backups don't say, so anything
    // newer than the first release that isn't in one is offered once more.
    await setMeta('seededClips', data.seededClips ?? [
      ...new Set([...FIRST_BATCH, ...data.moves.flatMap((m) => m.seedClip ?? [])]),
    ]);
  });
  // Older backups carry no lengths; measure the clips that just came in.
  void fillMissingLengths(true).catch(() => {});
}
