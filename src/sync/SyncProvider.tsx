/**
 * Connects the local store to the backend: tracks the signed-in account,
 * runs sync in the background, listens for live changes, and surfaces live
 * tap alerts on carers' devices.
 *
 * With no backend configured, or nobody signed in, the app behaves exactly
 * like the single-device MVP.
 */
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { AppState } from 'react-native';
import { router } from 'expo-router';
import type { RealtimeChannel, Session, SupabaseClient } from '@supabase/supabase-js';
import { useActiveUser } from '../data/ActiveUserProvider';
import { useDb, useStore } from '../data/hooks';
import { readImageBytes, saveImageBytes } from '../lib/images';
import { SyncEngine, type AdoptState, LIVE_TAP_MS } from './engine';
import { getSupabase } from './supabase';
import { SupabaseRemote } from './supabaseRemote';
import {
  disablePush,
  enablePush,
  onAlertOpened,
  setUpNotificationHandling,
  type PushResult,
} from './push';
import type { PulledTap } from './types';

export type DeviceMode = 'talk' | 'care';

export interface LiveAlert {
  id: string;
  personId: string;
  personName: string;
  text: string;
  at: number;
}

export interface Account {
  id: string;
  email: string;
  displayName: string;
}

type Status = 'off' | 'signed-out' | 'needs-choice' | 'idle' | 'syncing' | 'offline';

interface SyncValue {
  sb: SupabaseClient | null;
  account: Account | null;
  status: Status;
  adoptState: AdoptState | null;
  lastSyncedAt: number | null;
  lastError: string | null;
  mode: DeviceMode;
  /** False until the saved mode has been read. */
  modeReady: boolean;
  setMode(mode: DeviceMode): Promise<void>;
  syncNow(): Promise<void>;
  /** Call after a press is logged, to send it to carers straight away. */
  tapLogged(): void;
  /** Answer the first-sign-in question: upload people on this device, or remove them. */
  choose(keepLocal: boolean): Promise<void>;
  signOut(): Promise<void>;
  alerts: LiveAlert[];
  dismissAlert(id: string): void;
  push: PushResult | null;
  enableAlerts(): Promise<PushResult>;
}

const Ctx = createContext<SyncValue | null>(null);

const BACKGROUND_SYNC_MS = 60_000;
const DIRTY_CHECK_MS = 10_000;
const MAX_ALERTS = 20;

const toAccount = (s: Session | null): Account | null =>
  s
    ? {
        id: s.user.id,
        email: s.user.email ?? '',
        displayName: (s.user.user_metadata?.display_name as string | undefined) ?? '',
      }
    : null;

export function SyncProvider({ children }: { children: ReactNode }) {
  const store = useStore();
  const db = useDb();
  const { contentChanged, reset } = useActiveUser();
  const sb = useMemo(() => getSupabase(), []);
  const engine = useMemo(
    () =>
      sb
        ? new SyncEngine(db, store, new SupabaseRemote(sb), {
            read: readImageBytes,
            save: saveImageBytes,
          })
        : null,
    [sb, db, store],
  );

  const [session, setSession] = useState<Session | null>(null);
  const [adoptFor, setAdoptFor] = useState<{ accountId: string; state: AdoptState } | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [offline, setOffline] = useState(false);
  const [lastSyncedAt, setLastSyncedAt] = useState<number | null>(null);
  const [lastError, setLastError] = useState<string | null>(null);
  const [mode, setModeState] = useState<DeviceMode>('talk');
  const [modeReady, setModeReady] = useState(false);
  const [alerts, setAlerts] = useState<LiveAlert[]>([]);
  const [push, setPush] = useState<PushResult | null>(null);
  const deviceId = useRef<string | null>(null);
  const account = toAccount(session);
  const accountId = account?.id ?? null;
  const adoptState = adoptFor && adoptFor.accountId === accountId ? adoptFor.state : null;
  const ready = !!engine && !!accountId && adoptState?.kind === 'ready';

  useEffect(() => {
    void store.getMeta('device_mode').then((m) => {
      setModeState(m === 'care' ? 'care' : 'talk');
      setModeReady(true);
    });
    void store.deviceId().then((id) => (deviceId.current = id));
    if (engine) void engine.lastSyncedAt().then(setLastSyncedAt);
  }, [store, engine]);

  // Session
  useEffect(() => {
    if (!sb) return;
    void sb.auth.getSession().then(({ data }) => setSession(data.session));
    const { data } = sb.auth.onAuthStateChange((_event, s) => setSession(s));
    return () => data.subscription.unsubscribe();
  }, [sb]);

  // Does this device's data belong to the signed-in account?
  useEffect(() => {
    if (!engine || !accountId) return;
    void engine.adoptState(accountId).then((state) => setAdoptFor({ accountId, state }));
  }, [engine, accountId]);

  const syncNow = useCallback(async () => {
    if (!engine || !ready) return;
    setSyncing(true);
    try {
      const report = await engine.sync();
      const networkDown = report.errors.some((e) => /network|fetch|failed to fetch/i.test(e));
      setOffline(networkDown);
      setLastError(report.errors.length && !networkDown ? report.errors[0]! : null);
      if (report.errors.length) console.warn('Sync finished with problems', report.errors);
      if (report.pulled > 0 || report.images > 0) contentChanged();
      setLastSyncedAt(await engine.lastSyncedAt());
    } finally {
      setSyncing(false);
    }
  }, [engine, ready, contentChanged]);

  // Background sync: at start, every minute, when the app comes back, and soon after local edits.
  const syncRef = useRef(syncNow);
  useEffect(() => {
    syncRef.current = syncNow;
  }, [syncNow]);
  useEffect(() => {
    if (!ready) return;
    void syncRef.current();
    const full = setInterval(() => void syncRef.current(), BACKGROUND_SYNC_MS);
    const dirty = setInterval(async () => {
      const pending = await db.first<{ n: number }>(
        `SELECT (SELECT COUNT(*) FROM boards WHERE dirty = 1)
              + (SELECT COUNT(*) FROM symbols WHERE dirty = 1)
              + (SELECT COUNT(*) FROM users WHERE dirty = 1 AND role = 'communicator') AS n`,
      );
      if ((pending?.n ?? 0) > 0) void syncRef.current();
    }, DIRTY_CHECK_MS);
    const app = AppState.addEventListener('change', (s) => {
      if (s === 'active') void syncRef.current();
    });
    return () => {
      clearInterval(full);
      clearInterval(dirty);
      app.remove();
    };
  }, [ready, db]);

  const tapLogged = useCallback(() => {
    if (!engine || !ready) return;
    engine.pushTaps().catch((e) => console.warn('Could not send tap', e));
  }, [engine, ready]);

  // Live changes from other devices.
  const modeRef = useRef(mode);
  useEffect(() => {
    modeRef.current = mode;
  }, [mode]);
  useEffect(() => {
    if (!sb || !engine || !ready) return;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const soon = () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => void syncRef.current(), 1500);
    };
    const onTap = async (tap: PulledTap) => {
      await engine.applyLiveTap(tap);
      contentChanged();
      const fromHere = tap.device_id === deviceId.current;
      if (modeRef.current !== 'care' || fromHere || Date.now() - tap.occurred_at > LIVE_TAP_MS)
        return;
      const person = await store.getUser(tap.person_id);
      setAlerts((list) =>
        [
          {
            id: tap.id,
            personId: tap.person_id,
            personName: person?.displayName ?? 'Someone',
            text: tap.spoken_text,
            at: tap.occurred_at,
          },
          ...list.filter((a) => a.id !== tap.id),
        ].slice(0, MAX_ALERTS),
      );
    };
    const channel: RealtimeChannel = sb
      .channel(`talk2me-${accountId}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'people' }, soon)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'boards' }, soon)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'symbols' }, soon)
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'tap_events' },
        (p) => void onTap(p.new as PulledTap).catch((e) => console.warn('Live tap', e)),
      )
      .subscribe();
    return () => {
      if (timer) clearTimeout(timer);
      void sb.removeChannel(channel);
    };
  }, [sb, engine, ready, accountId, store, contentChanged]);

  // Opening a push alert goes to the dashboard.
  useEffect(() => {
    setUpNotificationHandling();
    return onAlertOpened((personId) =>
      router.push(
        personId
          ? { pathname: '/carer/dashboard', params: { person: personId } }
          : '/carer/dashboard',
      ),
    );
  }, []);

  const enableAlerts = useCallback(async () => {
    if (!sb) return 'not-configured' as const;
    const result = await enablePush(sb, await store.deviceId());
    setPush(result);
    return result;
  }, [sb, store]);

  const setMode = useCallback(
    async (next: DeviceMode) => {
      await store.setMeta('device_mode', next);
      setModeState(next);
      if (next === 'talk' && sb && accountId) {
        await disablePush(sb, await store.deviceId()).catch(() => undefined);
        setPush(null);
      }
    },
    [store, sb, accountId],
  );

  const choose = useCallback(
    async (keepLocal: boolean) => {
      if (!engine || !accountId) return;
      await engine.adopt(accountId, keepLocal);
      setAdoptFor({ accountId, state: await engine.adoptState(accountId) });
      if (!keepLocal) reset();
    },
    [engine, accountId, reset],
  );

  const signOut = useCallback(async () => {
    if (!sb || !engine) return;
    await disablePush(sb, await store.deviceId()).catch(() => undefined);
    await engine.forget();
    await sb.auth.signOut().catch(() => undefined);
    setAlerts([]);
    setPush(null);
    setLastSyncedAt(null);
    reset();
  }, [sb, engine, store, reset]);

  const dismissAlert = useCallback(
    (id: string) => setAlerts((list) => list.filter((a) => a.id !== id)),
    [],
  );

  const status: Status = !sb
    ? 'off'
    : !accountId
      ? 'signed-out'
      : adoptState && adoptState.kind !== 'ready'
        ? 'needs-choice'
        : syncing
          ? 'syncing'
          : offline
            ? 'offline'
            : 'idle';

  const value: SyncValue = {
    sb,
    account,
    status,
    adoptState,
    lastSyncedAt,
    lastError,
    mode,
    modeReady,
    setMode,
    syncNow,
    tapLogged,
    choose,
    signOut,
    alerts,
    dismissAlert,
    push,
    enableAlerts,
  };
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useSync(): SyncValue {
  const v = useContext(Ctx);
  if (!v) throw new Error('useSync outside SyncProvider');
  return v;
}
