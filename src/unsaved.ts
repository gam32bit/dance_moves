// Every new recording is saved through here. A recording exists only in memory
// until the database has it, so one that fails to save (or is slow to) is held
// in this module, outside any page or dialog: closing the dialog, swiping to
// another move or pressing Back can't lose it. `UnsavedRecordings` shows what's
// held and offers a retry and a copy to the phone's own storage.

import { useSyncExternalStore } from 'react';
import { storageDiagnostics, uid } from './db';
import { describeError } from './errors';

/** After this the save goes on in the background and the user can carry on. */
const SLOW_MS = 15_000;

/** How long "Saved" stays up once a held recording makes it. */
const SAVED_NOTICE_MS = 4_000;

interface Recording {
  /** What it is, mid-sentence: "practice clip for “Move 23”". */
  what: string;
  blob: Blob;
  /**
   * Must be safe to run again after it has failed: ids and times are made
   * before the first try, so a retry writes the same rows.
   */
  save: () => Promise<unknown>;
}

export interface HeldRecording extends Recording {
  id: string;
  at: number;
  /** `slow`: the write hasn't answered and may still finish, so no second one is started. */
  state: 'slow' | 'failed' | 'retrying' | 'saved';
  why: string;
  /** Storage state at the time, since these failures only happen on the phone. */
  diagnostics?: string;
}

let held: HeldRecording[] = [];
const listeners = new Set<() => void>();

function setHeld(next: HeldRecording[]) {
  held = next;
  for (const fn of listeners) fn();
}
const isHeld = (id: string) => held.some((h) => h.id === id);
const patch = (id: string, change: Partial<HeldRecording>) =>
  setHeld(held.map((h) => (h.id === id ? { ...h, ...change } : h)));
const drop = (id: string) => setHeld(held.filter((h) => h.id !== id));

/**
 * Save a new recording. Resolves to true once it's stored; false if it is now
 * held here instead, in which case the caller has nothing left to do.
 */
export function saveRecording(recording: Recording): Promise<boolean> {
  const id = uid();
  atRisk.add(id);
  watchUnload();
  return attempt(id, recording);
}

async function attempt(id: string, recording: Recording): Promise<boolean> {
  const write = (async () => void (await recording.save()))();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const slow = new Promise<'slow'>((resolve) => {
    timer = setTimeout(() => resolve('slow'), SLOW_MS);
  });
  try {
    if ((await Promise.race([write, slow])) !== 'slow') {
      landed(id);
      return true;
    }
    hold(id, recording, 'slow', '');
    write.then(
      () => landed(id),
      // Not if it was discarded while the write was pending.
      (err) => isHeld(id) && fail(id, recording, err),
    );
  } catch (err) {
    fail(id, recording, err);
  } finally {
    clearTimeout(timer);
  }
  return false;
}

function fail(id: string, recording: Recording, err: unknown) {
  console.error('[dance-moves] Save recording:', err);
  // Reloading is the usual cure for a closed database, but it would lose the recording.
  hold(id, recording, 'failed', describeError(err).replace(/ Reload the app\.$/, ''));
}

function hold(id: string, recording: Recording, state: HeldRecording['state'], why: string) {
  if (isHeld(id)) patch(id, { state, why });
  else setHeld([...held, { ...recording, id, at: Date.now(), state, why }]);
  // Added afterwards: asking about storage can itself hang when storage is stuck.
  void storageDiagnostics().then((diagnostics) => patch(id, { diagnostics }));
}

function landed(id: string) {
  atRisk.delete(id);
  watchUnload();
  if (!isHeld(id)) return;
  patch(id, { state: 'saved' });
  setTimeout(() => drop(id), SAVED_NOTICE_MS);
}

export function retry(id: string): void {
  const h = held.find((x) => x.id === id);
  if (h?.state !== 'failed') return;
  patch(id, { state: 'retrying' });
  void attempt(id, h);
}

export function discard(id: string): void {
  atRisk.delete(id);
  watchUnload();
  drop(id);
}

const EXTENSIONS: Array<[RegExp, string]> = [
  [/webm/, 'webm'],
  [/quicktime/, 'mov'],
  [/matroska/, 'mkv'],
  [/3gpp/, '3gp'],
];

/** Download a held recording as an ordinary video file. */
export function saveToPhone(h: HeldRecording): void {
  const ext = EXTENSIONS.find(([re]) => re.test(h.blob.type))?.[1] ?? 'mp4';
  const d = new Date(h.at);
  const two = (n: number) => String(n).padStart(2, '0');
  const stamp = `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}-${two(d.getHours())}${two(d.getMinutes())}${two(d.getSeconds())}`;
  const url = URL.createObjectURL(h.blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `dance-${stamp}.${ext}`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  // Revoking immediately can cancel the download before it starts.
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

export function useHeldRecordings(): HeldRecording[] {
  return useSyncExternalStore(
    (fn) => {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    () => held,
  );
}

// --- Asking before the page goes away with a recording in it. This also catches
// the reload the app does by itself when a new version arrives.

const atRisk = new Set<string>();

function onBeforeUnload(e: BeforeUnloadEvent) {
  e.preventDefault();
}

/** Listening only while needed: a permanent listener keeps the page out of the browser's back cache. */
function watchUnload() {
  window.removeEventListener('beforeunload', onBeforeUnload);
  if (atRisk.size > 0) window.addEventListener('beforeunload', onBeforeUnload);
}

/** For the length of a recording in progress. Returns the function that ends it. */
export function warnBeforeLeaving(): () => void {
  const id = uid();
  atRisk.add(id);
  watchUnload();
  return () => {
    atRisk.delete(id);
    watchUnload();
  };
}
