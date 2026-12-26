import { useEffect, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, uid } from '../db';
import type { Clip } from '../types';
import { clipActivity, recordLength } from './useActivity';
import { createMove } from './useMoves';

export function useClips(moveId: string | undefined): Clip[] | undefined {
  return useLiveQuery(
    () =>
      moveId
        ? db.clips.where('moveId').equals(moveId).reverse().sortBy('recordedAt')
        : [],
    [moveId],
  );
}

/** Practice clips are deleted this long after recording, except each move's kept clip. */
export const CLIP_TTL_MS = 7 * 24 * 60 * 60 * 1000;

export function clipRetentionLabel(recordedAt: number): string {
  const left = Math.ceil((recordedAt + CLIP_TTL_MS - Date.now()) / 86_400_000);
  return left <= 1 ? 'deletes within a day' : `deletes in ${left} days`;
}

/**
 * Deletes practice clips older than a week. Kept: each move's main clip, and for
 * a move with neither a main clip nor a bundled seed video, its newest clip, so
 * no move is left with no video. Keys only — never loads the videos.
 */
export async function purgeOldClips(): Promise<void> {
  await db.transaction('rw', db.moves, db.clips, async () => {
    const expired = await db.clips.where('recordedAt').below(Date.now() - CLIP_TTL_MS).primaryKeys();
    if (expired.length === 0) return;
    const keep = new Set<string>();
    const byAge = await db.clips.orderBy('recordedAt').primaryKeys();
    for (const move of await db.moves.toArray()) {
      if (move.mainClipId) keep.add(move.mainClipId);
      if (move.seedClip) continue;
      const own = new Set(await db.clips.where('moveId').equals(move.id).primaryKeys());
      if (move.mainClipId && own.has(move.mainClipId)) continue;
      for (let i = byAge.length - 1; i >= 0; i--) {
        if (own.has(byAge[i])) {
          keep.add(byAge[i]);
          break;
        }
      }
    }
    await db.clips.bulkDelete(expired.filter((id) => !keep.has(id)));
  });
}

/** A clip row for a new recording. Made once, before the first try at saving it, so a retry writes the same row. */
export function newClip(moveId: string, blob: Blob, source: Clip['source'], note = ''): Clip {
  return {
    id: uid(),
    moveId,
    blob,
    mime: blob.type || 'video/mp4',
    note,
    recordedAt: Date.now(),
    source,
  };
}

/** A clip made on a move page: saved and logged as training on the Progress page, together. */
export async function addPracticeClip(clip: Clip): Promise<void> {
  await db.transaction('rw', db.moves, db.clips, db.activity, async () => {
    if (!(await db.moves.get(clip.moveId))) {
      throw new Error('That move has been deleted, so there’s nowhere to put this clip. Save it to your phone instead.');
    }
    await db.clips.put(clip);
    await db.activity.put(clipActivity(clip.id, clip.recordedAt));
  });
  recordLength(`clip:${clip.id}`, clip.blob);
}

/** A new move (with the id in `clip.moveId`) and its first clip. All or nothing, so a failure leaves no empty move. */
export async function addMoveWithClip(name: string, clip: Clip): Promise<void> {
  await db.transaction('rw', db.moves, db.clips, db.activity, async () => {
    await createMove(name, clip.moveId);
    await db.clips.put(clip);
    await db.activity.put(clipActivity(clip.id, clip.recordedAt));
  });
  recordLength(`clip:${clip.id}`, clip.blob);
}

export async function updateClip(id: string, patch: Partial<Clip>): Promise<void> {
  await db.clips.update(id, patch);
}

export async function deleteClip(id: string): Promise<void> {
  await db.clips.delete(id);
}

/** Turn a stored Blob into an object URL that is revoked on unmount. */
export function useBlobUrl(blob: Blob | undefined): string | undefined {
  const [url, setUrl] = useState<string>();
  useEffect(() => {
    if (!blob) {
      // Drop the old URL too; its blob's cleanup below has already revoked it.
      setUrl(undefined);
      return;
    }
    const u = URL.createObjectURL(blob);
    setUrl(u);
    return () => URL.revokeObjectURL(u);
  }, [blob]);
  return url;
}
