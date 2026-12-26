import { useLiveQuery } from 'dexie-react-hooks';
import { db, uid } from '../db';
import type { Move, MoveStatus } from '../types';

const rank: Record<MoveStatus, number> = { not_started: 0, in_progress: 1, ready: 2 };

/**
 * All moves grouped by status (Not Started, then In Progress, then Ready).
 * Not Started is a queue, oldest added first; the other two groups show the
 * newest first. `sortIndex` breaks ties: a batch of seed moves can share a
 * creation time.
 */
export function useMoves(): Move[] | undefined {
  return useLiveQuery(async () => {
    const moves = await db.moves.toArray();
    return moves.sort((a, b) => {
      const byStatus = rank[a.status] - rank[b.status];
      if (byStatus) return byStatus;
      const dir = a.status === 'not_started' ? 1 : -1;
      return dir * (a.createdAt - b.createdAt || a.sortIndex - b.sortIndex);
    });
  });
}

/** `undefined` while loading, `null` when there is no such move. */
export function useMove(id: string | undefined): Move | null | undefined {
  return useLiveQuery(
    async () => (id ? ((await db.moves.get(id)) ?? null) : null),
    [id],
  );
}

export async function updateMove(id: string, patch: Partial<Move>): Promise<void> {
  await db.moves.update(id, patch);
}

export async function createMove(name: string, id: string = uid()): Promise<string> {
  const max = await db.moves.orderBy('sortIndex').last();
  await db.moves.add({
    id,
    name: name.trim() || 'New Move',
    notes: '',
    status: 'not_started',
    seedClip: null,
    poster: null,
    createdAt: Date.now(),
    sortIndex: (max?.sortIndex ?? -1) + 1,
  });
  return id;
}

/** One past the highest "Move NN", so a deleted move's number isn't reused. */
export function nextMoveName(moves: { name: string }[]): string {
  const top = moves.reduce((max, m) => {
    const n = /^Move (\d+)$/.exec(m.name);
    return n ? Math.max(max, Number(n[1])) : max;
  }, 0);
  return `Move ${top + 1}`;
}

/**
 * Turn a practice clip into a move of its own: the clip leaves its old move
 * (keeping its id, so its training entry on the Progress page still counts)
 * and becomes the new move's main clip. One transaction, so a failure can't
 * leave an empty move or a clip belonging to nothing.
 */
export async function moveClipToNewMove(clipId: string, name: string): Promise<string> {
  return db.transaction('rw', db.moves, db.clips, async () => {
    const clip = await db.clips.get(clipId);
    if (!clip) throw new Error('That clip is no longer saved.');
    const from = await db.moves.get(clip.moveId);
    const moveId = await createMove(name);
    await db.clips.update(clipId, { moveId });
    await db.moves.update(moveId, { mainClipId: clipId });
    if (from?.mainClipId === clipId) await db.moves.update(from.id, { mainClipId: null });
    return moveId;
  });
}

export async function deleteMove(id: string): Promise<void> {
  await db.transaction('rw', db.moves, db.clips, async () => {
    await db.clips.where('moveId').equals(id).delete();
    await db.moves.delete(id);
  });
}
