import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import type { User } from './models';
import { readSettings, type UserSettings } from './settings';
import { ensureStarterContent, fillMissingPictures } from './seed';
import { useStore } from './hooks';
import { bestPictogram } from '../lib/arasaac';
import { cachePictogram } from '../lib/images';

interface ActiveUserValue {
  user: User | null;
  settings: UserSettings;
  loading: boolean;
  /** Bumped when content changes in the background, so open screens reload. */
  contentVersion: number;
  /** Re-read the active user after a change in the carer area. */
  refresh(): Promise<void>;
  switchTo(userId: string): Promise<void>;
  /** Tell open screens that content changed (e.g. after a sync). */
  contentChanged(): void;
  /** Start again after the local data was replaced (sign-out, account switch). */
  reset(): void;
}

const Ctx = createContext<ActiveUserValue | null>(null);

/**
 * Tracks which communicator is using the device. On first run it creates a
 * starter user and boards, then looks up pictures for them in the background.
 */
export function ActiveUserProvider({ children }: { children: ReactNode }) {
  const store = useStore();
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [contentVersion, setContentVersion] = useState(0);
  const [epoch, setEpoch] = useState(0);

  const refresh = useCallback(async () => {
    setUser(await store.getActiveUser());
  }, [store]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      // A carer's own phone does not need a starter vocabulary of its own.
      const isCarerDevice = (await store.getMeta('device_mode')) === 'care';
      const seeded = isCarerDevice ? [] : await ensureStarterContent(store);
      if (!cancelled) {
        await refresh();
        setLoading(false);
      }
      if (seeded.length) {
        const lang = readSettings(await store.getActiveUser()).language;
        await fillMissingPictures(
          store,
          seeded,
          (label) => bestPictogram(label, lang),
          (id) => void cachePictogram(id),
        );
        if (!cancelled) setContentVersion((v) => v + 1);
      }
    })().catch((e) => {
      console.warn('Starter content failed', e);
      if (!cancelled) setLoading(false);
    });
    return () => {
      cancelled = true;
    };
  }, [store, refresh, epoch]);

  const switchTo = useCallback(
    async (userId: string) => {
      await store.setActiveUser(userId);
      await refresh();
    },
    [store, refresh],
  );

  const contentChanged = useCallback(() => {
    setContentVersion((v) => v + 1);
    void refresh();
  }, [refresh]);

  const reset = useCallback(() => {
    setLoading(true);
    setUser(null);
    setEpoch((e) => e + 1);
    setContentVersion((v) => v + 1);
  }, []);

  const value = useMemo<ActiveUserValue>(
    () => ({
      user,
      settings: readSettings(user),
      loading,
      contentVersion,
      refresh,
      switchTo,
      contentChanged,
      reset,
    }),
    [user, loading, contentVersion, refresh, switchTo, contentChanged, reset],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useActiveUser(): ActiveUserValue {
  const v = useContext(Ctx);
  if (!v) throw new Error('useActiveUser outside ActiveUserProvider');
  return v;
}
