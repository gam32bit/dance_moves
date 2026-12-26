import { useCallback, useEffect, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { LAST_BACKUP, type LastBackup } from '../backup';
import { getMeta } from '../db';

/** The last export on this device, null if there never was one, undefined while loading. */
export function useLastBackup(): LastBackup | null | undefined {
  return useLiveQuery(async () => (await getMeta<LastBackup>(LAST_BACKUP)) ?? null, []);
}

/**
 * Whether the browser has promised not to clear this app's data by itself.
 * App.tsx asks on every launch, but the browser may quietly say no, so this
 * reads back the answer. `unknown` means the browser won't say.
 */
export type Protection = 'checking' | 'protected' | 'unprotected' | 'unknown';

export function useStorageProtection(): { protection: Protection; ask: () => Promise<void> } {
  const [protection, setProtection] = useState<Protection>('checking');

  const check = useCallback(async (request: boolean) => {
    try {
      const storage = navigator.storage;
      if (!storage?.persisted) return setProtection('unknown');
      const granted = (await storage.persisted()) || (request && (await storage.persist()));
      setProtection(granted ? 'protected' : 'unprotected');
    } catch {
      setProtection('unknown');
    }
  }, []);

  useEffect(() => void check(false), [check]);
  return { protection, ask: useCallback(() => check(true), [check]) };
}

/** Opened from the home screen icon rather than in a browser tab. */
export function isInstalled(): boolean {
  return window.matchMedia('(display-mode: standalone)').matches;
}
