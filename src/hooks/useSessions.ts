import { useLiveQuery } from 'dexie-react-hooks';
import { db, uid } from '../db';
import type { Clip, Session } from '../types';
import { createMove, updateMove } from './useMoves';
import { recordLength, sessionActivity } from './useActivity';

/** Sessions delete themselves this long after they were recorded. */
export const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;

export interface SessionSummary {
  id: string;
  recordedAt: number;
  favorite: boolean;
  /** Video length, from the session's practice-log entry. Missing until measured, or if it couldn't be. */
  seconds?: number;
}

/**
 * Newest first, without loading any video. Reads the recordedAt index and its
 * primary keys only — full rows would pull every long recording into memory.
 * Lengths come from the activity log, which `addSession` measures after saving;
 * reading it in here makes a new session's length appear once that finishes.
 */
export function useSessionList(): SessionSummary[] | undefined {
  return useLiveQuery(async () => {
    const coll = () => db.sessions.orderBy('recordedAt').reverse();
    const [times, ids, favs] = await Promise.all([
      coll().keys(),
      coll().primaryKeys(),
      db.sessionFavorites.toCollection().primaryKeys(),
    ]);
    const starred = new Set(favs);
    const logged = await db.activity.bulkGet(ids.map((id) => `session:${String(id)}`));
    return ids.map((id, i) => ({
      id: String(id),
      recordedAt: Number(times[i]),
      favorite: starred.has(String(id)),
      seconds: logged[i]?.seconds,
    }));
  });
}

/** `undefined` while loading, `null` when there is no such session. */
export function useSession(id: string | undefined): Session | null | undefined {
  return useLiveQuery(
    async () => (id ? ((await db.sessions.get(id)) ?? null) : null),
    [id],
  );
}

/** A session row for a new recording. Made once, before the first try at saving it, so a retry writes the same row. */
export function newSession(blob: Blob, source: Session['source']): Session {
  return { id: uid(), blob, mime: blob.type || 'video/mp4', recordedAt: Date.now(), source };
}

export async function addSession(session: Session): Promise<void> {
  // Logged with the session, since the session itself is deleted after a week.
  await db.transaction('rw', db.sessions, db.activity, async () => {
    await db.sessions.put(session);
    await db.activity.put(sessionActivity(session.id, session.recordedAt));
  });
  recordLength(`session:${session.id}`, session.blob);
}

export async function deleteSession(id: string): Promise<void> {
  await db.transaction('rw', db.sessions, db.sessionFavorites, async () => {
    await db.sessions.delete(id);
    await db.sessionFavorites.delete(id);
  });
}

export function useIsFavorite(id: string | undefined): boolean | undefined {
  return useLiveQuery(
    async () => (id ? (await db.sessionFavorites.get(id)) !== undefined : false),
    [id],
  );
}

export async function setFavorite(id: string, favorite: boolean): Promise<void> {
  if (favorite) await db.sessionFavorites.put({ id });
  else await db.sessionFavorites.delete(id);
}

/** Starred sessions are kept until deleted by hand. Keys only — never loads the videos. */
export async function purgeOldSessions(): Promise<void> {
  await db.transaction('rw', db.sessions, db.sessionFavorites, async () => {
    const expired = await db.sessions
      .where('recordedAt')
      .below(Date.now() - SESSION_TTL_MS)
      .primaryKeys();
    const starred = new Set(await db.sessionFavorites.toCollection().primaryKeys());
    await db.sessions.bulkDelete(expired.filter((id) => !starred.has(id)));
  });
}

export function daysLeft(recordedAt: number): number {
  return Math.max(0, Math.ceil((recordedAt + SESSION_TTL_MS - Date.now()) / 86_400_000));
}

export function retentionLabel(recordedAt: number, favorite: boolean): string {
  if (favorite) return 'starred · kept';
  const left = daysLeft(recordedAt);
  return left <= 1 ? 'deletes within a day' : `deletes in ${left} days`;
}

/**
 * Turn a clip cut from a session into a gallery move (with the id in
 * `clip.moveId`): the cut becomes the move's main clip and the picked frame its
 * thumbnail. One transaction, so a failure can't leave a move with no video.
 * Does nothing if the move is already there: a save that timed out may have
 * finished before the user tried again.
 */
export async function addMoveFromCut(name: string, clip: Clip, still: string): Promise<void> {
  await db.transaction('rw', db.moves, db.clips, async () => {
    if (await db.moves.get(clip.moveId)) return;
    await createMove(name, clip.moveId);
    await db.clips.put(clip);
    await updateMove(clip.moveId, { mainClipId: clip.id, still });
  });
}
