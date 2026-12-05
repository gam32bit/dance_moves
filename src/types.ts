export type MoveStatus = 'not_started' | 'in_progress' | 'ready';

export const STATUS_LABELS: Record<MoveStatus, string> = {
  not_started: 'Not Started',
  in_progress: 'In Progress',
  ready: 'Ready',
};

export const STATUS_ORDER: MoveStatus[] = ['not_started', 'in_progress', 'ready'];

export interface Move {
  id: string;
  name: string;
  notes: string;
  status: MoveStatus;
  /** Filename in /clips for a bundled seed clip, or null for a user-created move. */
  seedClip: string | null;
  poster: string | null;
  /** Practice clip shown in place of the seed clip; falls back to it when unset or deleted. */
  mainClipId?: string | null;
  /**
   * Frame captured in-app, as a JPEG data URL. Kept apart from `poster`, which
   * seed.ts rewrites from the clip index on every launch, and a string rather
   * than a Blob so it survives the JSON backup.
   */
  still?: string | null;
  createdAt: number;
  sortIndex: number;
}

export interface Clip {
  id: string;
  moveId: string;
  blob: Blob;
  mime: string;
  note: string;
  recordedAt: number;
  source: 'recorded' | 'uploaded';
}

export interface ClipIndexEntry {
  clip: string;
  poster: string | null;
  originalName: string;
  defaultName: string;
}

/**
 * A long freestyle recording that moves get cut out of. Deliberately
 * temporary: purged after a week, and left out of the JSON backup.
 */
export interface Session {
  id: string;
  blob: Blob;
  mime: string;
  recordedAt: number;
  source: 'recorded' | 'uploaded';
}

export type ActivityKind = 'clip' | 'session' | 'battle';

/**
 * One practice event, for the Progress calendar. Kept apart from the clips and
 * sessions themselves so the history survives deleting a clip or a session
 * expiring. `clip` means training: a practice clip saved on a move page (not
 * one cut from a session, which is freestyle) or a move page's practice timer
 * running out (id `timer:…`).
 */
export interface Activity {
  id: string;
  kind: ActivityKind;
  at: number;
  /**
   * How long it lasted: the video's length for a clip or session, the timer's
   * for a battle round or practice timer. Missing until measured, and for good
   * on entries whose video was gone before lengths were recorded.
   */
  seconds?: number;
}
