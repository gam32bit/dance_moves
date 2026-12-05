import { useLiveQuery } from 'dexie-react-hooks';
import { db, getMeta, setMeta, uid } from '../db';
import { blobDuration } from '../media';
import type { Activity } from '../types';

/** The note `addMoveFromCut` gives a clip cut from a session. Those count as freestyle, not training. */
export const CUT_CLIP_NOTE = 'Cut from a session';

/** Battle round and practice timer lengths. Logged entries carry these as their minutes. */
export const ROUND_MS = 3 * 60 * 1000;
export const PRACTICE_MS = 5 * 60 * 1000;

// Clip and session entries are keyed by the row they came from, so the
// one-time backfill and a backup import can re-add them without duplicates.
export const clipActivity = (clipId: string, at: number): Activity => ({
  id: `clip:${clipId}`,
  kind: 'clip',
  at,
});
export const sessionActivity = (sessionId: string, at: number): Activity => ({
  id: `session:${sessionId}`,
  kind: 'session',
  at,
});

export async function logBattleRound(): Promise<void> {
  await db.activity.add({
    id: `battle:${uid()}`,
    kind: 'battle',
    at: Date.now(),
    seconds: ROUND_MS / 1000,
  });
}

/** A move page's practice timer ran out: counts as training time. */
export async function logPracticeTimer(): Promise<void> {
  await db.activity.add({
    id: `timer:${uid()}`,
    kind: 'clip',
    at: Date.now(),
    seconds: PRACTICE_MS / 1000,
  });
}

/**
 * Measure a just-saved video and store its length on its log entry. Not part of
 * the save itself: scanning a long recording can take a while, and the save
 * must not wait on it or fail because of it. A failure leaves the length unknown.
 */
export function recordLength(activityId: string, blob: Blob): void {
  void blobDuration(blob)
    .then((seconds) => (seconds ? db.activity.update(activityId, { seconds }) : 0))
    .catch(() => {});
}

/** Every entry in [from, to), oldest first. */
export function useActivity(from: number, to: number): Activity[] | undefined {
  return useLiveQuery(
    () => db.activity.where('at').between(from, to, true, false).toArray(),
    [from, to],
  );
}

/**
 * Seeds the log from what was already on the device before it existed: practice
 * clips (minus cut ones) and any sessions not yet purged. Battle rounds left no
 * trace, so they start from zero. Runs once per device.
 */
export async function backfillActivity(): Promise<void> {
  if (await getMeta<boolean>('activityBackfilled')) return;
  const entries: Activity[] = [];
  // Rows hold Blob handles, not the video bytes, so walking them is cheap.
  await db.clips.each((c) => {
    if (c.note !== CUT_CLIP_NOTE) entries.push(clipActivity(c.id, c.recordedAt));
  });
  const coll = () => db.sessions.orderBy('recordedAt');
  const [times, ids] = await Promise.all([coll().keys(), coll().primaryKeys()]);
  ids.forEach((id, i) => entries.push(sessionActivity(String(id), Number(times[i]))));
  await db.activity.bulkPut(entries);
  await setMeta('activityBackfilled', true);
}

/**
 * Give entries logged before lengths were recorded their minutes, where the
 * video is still on the device. Only touches entries with no length, one at a
 * time, so it is safe to cut short and start again. Runs once per device
 * (`force` after a backup import, whose older entries may lack lengths).
 */
export async function fillMissingLengths(force = false): Promise<void> {
  if (!force && (await getMeta<boolean>('activityLengthsFilled'))) return;
  const missing = await db.activity.filter((a) => a.seconds == null).toArray();
  for (const a of missing) {
    let seconds: number | null = null;
    const [prefix, ref] = splitId(a.id);
    if (prefix === 'battle') {
      seconds = ROUND_MS / 1000;
    } else if (prefix === 'clip' || prefix === 'session') {
      const row = await (prefix === 'clip' ? db.clips.get(ref) : db.sessions.get(ref));
      if (row) seconds = await blobDuration(row.blob);
    }
    if (seconds) await db.activity.update(a.id, { seconds });
  }
  await setMeta('activityLengthsFilled', true);
}

function splitId(id: string): [string, string] {
  const i = id.indexOf(':');
  return [id.slice(0, i), id.slice(i + 1)];
}
