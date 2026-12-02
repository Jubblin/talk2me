import { useCallback, useLayoutEffect, useRef, useState } from 'react';
import { useFocusEffect } from 'expo-router';
import { useStoreState } from './StoreProvider';
import type { Store } from './store';
import type { Db } from '../db/types';

/** The ready Store. Screens only mount once the store is open (see the root layout). */
export function useStore(): Store {
  const state = useStoreState();
  if (state.status !== 'ready') throw new Error('Store used before it was ready');
  return state.store;
}

/** The raw database, for the sync engine. */
export function useDb(): Db {
  const state = useStoreState();
  if (state.status !== 'ready') throw new Error('Database used before it was ready');
  return state.db;
}

/**
 * Load data for a screen and reload it whenever the screen regains focus,
 * so edits made on another screen show up when you come back.
 */
export function useFocusedData<T>(
  load: (store: Store) => Promise<T>,
  deps: readonly (string | number | null | undefined)[],
) {
  const store = useStore();
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<Error | null>(null);
  const loadRef = useRef(load);
  useLayoutEffect(() => {
    loadRef.current = load;
  });
  // Reload when any dependency changes; a string key keeps the hook deps static.
  const key = deps.join('|');

  const reload = useCallback(async () => {
    try {
      setData(await loadRef.current(store));
      setError(null);
    } catch (e) {
      setError(e as Error);
    }
    // `key` is the trigger: the latest loader is read from the ref.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [store, key]);

  useFocusEffect(
    useCallback(() => {
      void reload();
    }, [reload]),
  );

  return { data, error, reload };
}
