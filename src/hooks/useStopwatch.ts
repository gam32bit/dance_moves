import { useEffect, useRef, useState } from 'react';
import { AudioCtx, chimeAt } from './useCountdown';

/** A chime this late or more (the page was hidden or asleep) is skipped, not played. */
const LATE_MS = 2000;

export function formatElapsed(ms: number): string {
  const total = Math.floor(ms / 1000);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = String(total % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`;
}

export interface Stopwatch {
  /** Milliseconds since Start; after Stop, the length of the run that just ended. */
  elapsed: number;
  running: boolean;
  /** Must be called straight from a tap handler — that gesture is what unlocks audio. */
  start: () => void;
  stop: () => void;
}

/**
 * Counts up from Start and chimes each time it passes a multiple of `intervalMs`.
 * Elapsed time is read off the wall clock, so time spent in another app still
 * counts; chimes due while the page was hidden are skipped rather than played
 * late in a burst. Keeps the screen awake while running, asking again each time
 * the page comes back, since the browser drops the lock whenever it is hidden.
 * `onEnd` gets each run's length: on Stop, or when unmounted mid-run.
 */
export function useStopwatch(intervalMs: number, onEnd: (ms: number) => void): Stopwatch {
  const [startedAt, setStartedAt] = useState<number | null>(null);
  const [elapsed, setElapsed] = useState(0);

  const startedRef = useRef<number | null>(null);
  const ctxRef = useRef<AudioContext | null>(null);
  const wakeLock = useRef<WakeLockSentinel | null>(null);
  /** Intervals already chimed (or skipped) this run. */
  const chimed = useRef(0);
  const onEndRef = useRef(onEnd);
  onEndRef.current = onEnd;

  function requestWakeLock() {
    if (wakeLock.current && !wakeLock.current.released) return;
    void navigator.wakeLock
      ?.request('screen')
      .then((lock) => {
        wakeLock.current = lock;
      })
      .catch(() => {});
  }

  function releaseWakeLock() {
    void wakeLock.current?.release().catch(() => {});
    wakeLock.current = null;
  }

  /** Ends a run if one is going and returns its length; null if none was. */
  function finish(): number | null {
    const from = startedRef.current;
    if (from === null) return null;
    startedRef.current = null;
    releaseWakeLock();
    return Date.now() - from;
  }

  function start() {
    // The tap is the only gesture allowed to unlock audio, so the context is
    // created/resumed here; a closed one (after an unmount) can't be revived.
    if ((!ctxRef.current || ctxRef.current.state === 'closed') && AudioCtx) {
      ctxRef.current = new AudioCtx();
    }
    void ctxRef.current?.resume().catch(() => {});
    requestWakeLock();
    const now = Date.now();
    startedRef.current = now;
    setStartedAt(now);
    setElapsed(0);
  }

  function stop() {
    const ms = finish();
    setStartedAt(null);
    if (ms === null) return;
    setElapsed(ms);
    onEndRef.current(ms);
  }

  useEffect(() => {
    if (startedAt === null) return;
    // Counted afresh on start and when the interval changes mid-run, so the next
    // chime is the next multiple of the current interval.
    chimed.current = Math.floor((Date.now() - startedAt) / intervalMs);

    function tick() {
      const ms = Date.now() - startedAt!;
      setElapsed(ms);
      const due = Math.floor(ms / intervalMs);
      if (due <= chimed.current) return;
      chimed.current = due;
      const ctx = ctxRef.current;
      if (ctx?.state === 'running' && ms - due * intervalMs < LATE_MS) {
        chimeAt(ctx, ctx.currentTime);
      }
    }

    function onVisible() {
      if (document.visibilityState !== 'visible') return;
      requestWakeLock();
      // Allowed without a tap: the Start tap already unlocked audio for this page.
      void ctxRef.current?.resume().catch(() => {});
      tick();
    }

    const id = window.setInterval(tick, 250);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.clearInterval(id);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [startedAt, intervalMs]);

  useEffect(() => {
    return () => {
      const ms = finish();
      if (ms !== null) onEndRef.current(ms);
      void ctxRef.current?.close().catch(() => {});
    };
  }, []);

  return { elapsed, running: startedAt !== null, start, stop };
}
