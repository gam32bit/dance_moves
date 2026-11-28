import { useLiveQuery } from 'dexie-react-hooks';
import { db, getMeta, setMeta, uid } from '../db';
import type { Activity } from '../types';

/** The note `addMoveFromCut` gives a clip cut from a session. Those count as freestyle, not training. */
export const CUT_CLIP_NOTE = 'Cut from a session';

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
  await db.activity.add({ id: `battle:${uid()}`, kind: 'battle', at: Date.now() });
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
