import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { openDatabase } from '../db/expoDb';
import type { Db } from '../db/types';
import { Store } from './store';

type State =
  | { status: 'loading' }
  | { status: 'ready'; store: Store; db: Db }
  | { status: 'error'; error: Error };

const StoreContext = createContext<State>({ status: 'loading' });

/** Opens and migrates the local database once, then shares the Store. */
export function StoreProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<State>({ status: 'loading' });
  useEffect(() => {
    let cancelled = false;
    openDatabase()
      .then((db) => !cancelled && setState({ status: 'ready', store: new Store(db), db }))
      .catch((e: unknown) => !cancelled && setState({ status: 'error', error: e as Error }));
    return () => {
      cancelled = true;
    };
  }, []);
  return <StoreContext.Provider value={state}>{children}</StoreContext.Provider>;
}

export function useStoreState(): State {
  return useContext(StoreContext);
}
