import { useCallback, useEffect, useState } from 'react';
import { StyleSheet, Switch, Text, View } from 'react-native';
import { router } from 'expo-router';
import { useActiveUser } from '../../data/ActiveUserProvider';
import { useSync } from '../../sync/SyncProvider';
import {
  createInvite,
  friendlyError,
  getAlertPrefs,
  listCarers,
  removeCarer,
  setAlertPrefs,
  type AlertPrefs,
  type Carer,
} from '../../sync/account';
import { confirm } from '../../lib/confirm';
import { colors } from '../../lib/theme';
import { Button, Muted, Screen, Section } from '../../components/ui';

/** Who cares for the active person: invite carers, remove them, and set my alerts. */
export default function SharingScreen() {
  const { user } = useActiveUser();
  const sync = useSync();
  const [carers, setCarers] = useState<Carer[] | null>(null);
  const [prefs, setPrefs] = useState<AlertPrefs | null>(null);
  const [code, setCode] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const synced = !!user?.serverVersion;
  const { sb } = sync;

  const fetchAll = useCallback(async () => {
    if (!sb || !user || !synced) return null;
    return { carers: await listCarers(sb, user.id), prefs: await getAlertPrefs(sb, user.id) };
  }, [sb, user, synced]);

  const load = useCallback(
    () =>
      fetchAll().then(
        (r) => {
          if (!r) return;
          setCarers(r.carers);
          setPrefs(r.prefs);
          setError(null);
        },
        (e) => setError(friendlyError(e)),
      ),
    [fetchAll],
  );

  useEffect(() => {
    let live = true;
    fetchAll().then(
      (r) => {
        if (!live || !r) return;
        setCarers(r.carers);
        setPrefs(r.prefs);
      },
      (e) => live && setError(friendlyError(e)),
    );
    return () => {
      live = false;
    };
  }, [fetchAll]);

  if (!sync.account || sync.status === 'needs-choice') {
    return (
      <Screen>
        <Section title="Carers">
          <Muted>Sign in to share {user?.displayName ?? 'this person'} with other carers.</Muted>
          <Button label="Sign in" variant="primary" onPress={() => router.push('/carer/account')} />
        </Section>
      </Screen>
    );
  }
  if (!user) return <Screen>{null}</Screen>;
  if (!synced) {
    return (
      <Screen>
        <Section title="Carers">
          <Muted>{user.displayName} has not been uploaded to your account yet.</Muted>
          <Button
            label="Sync now"
            variant="primary"
            onPress={async () => {
              await sync.syncNow();
            }}
          />
        </Section>
      </Screen>
    );
  }

  const me = carers?.find((c) => c.isMe);
  const isAdmin = me?.role === 'admin';
  const admins = carers?.filter((c) => c.role === 'admin').length ?? 0;

  const savePrefs = async (next: AlertPrefs) => {
    if (!sb) return;
    setPrefs(next);
    try {
      await setAlertPrefs(sb, user.id, next);
    } catch (e) {
      setError(friendlyError(e));
    }
  };

  return (
    <Screen>
      {error && (
        <Text style={styles.error} accessibilityRole="alert">
          {error}
        </Text>
      )}
      <Section title={`${user.displayName}’s carers`}>
        {carers === null && <Muted>Loading…</Muted>}
        {carers?.map((c) => (
          <View key={c.accountId} style={styles.row}>
            <View style={{ flex: 1 }}>
              <Text style={styles.name}>
                {c.displayName}
                {c.isMe ? ' (you)' : ''}
              </Text>
              <Muted>{c.role === 'admin' ? 'Admin: can invite and remove carers' : 'Carer'}</Muted>
            </View>
            {(isAdmin || c.isMe) && !(c.role === 'admin' && admins === 1) && (
              <Button
                label={c.isMe ? 'Leave' : 'Remove'}
                compact
                variant="danger"
                onPress={async () => {
                  const ok = await confirm(
                    c.isMe ? `Stop caring for ${user.displayName}?` : `Remove ${c.displayName}?`,
                    c.isMe
                      ? `${user.displayName}’s boards and activity will be removed from your devices.`
                      : `They will no longer see ${user.displayName}’s boards or activity.`,
                    c.isMe ? 'Leave' : 'Remove',
                  );
                  if (!ok || !sb) return;
                  try {
                    await removeCarer(sb, user.id, c.accountId);
                    if (c.isMe) {
                      await sync.syncNow();
                      router.dismissTo('/');
                    } else await load();
                  } catch (e) {
                    setError(friendlyError(e));
                  }
                }}
              />
            )}
          </View>
        ))}
      </Section>

      {isAdmin && (
        <Section title="Invite a carer">
          <Muted>
            Make a code and give it to the carer. They sign in to Talk2Me and enter it under
            Account. Each code works once, within 7 days.
          </Muted>
          {code && (
            <Text
              style={styles.code}
              selectable
              accessibilityLabel={`Code ${code.split('').join(' ')}`}
            >
              {code.slice(0, 4)} {code.slice(4)}
            </Text>
          )}
          <Button
            label={code ? 'Make another code' : 'Make an invite code'}
            variant="primary"
            onPress={async () => {
              if (!sb) return;
              try {
                setCode(await createInvite(sb, user.id));
              } catch (e) {
                setError(friendlyError(e));
              }
            }}
          />
        </Section>
      )}

      {prefs && (
        <Section title="My alerts for this person">
          <View style={styles.row}>
            <Text style={styles.label}>Alert me when {user.displayName} presses a picture</Text>
            <Switch
              accessibilityLabel="Alerts"
              value={prefs.notify}
              onValueChange={(v) => void savePrefs({ ...prefs, notify: v })}
            />
          </View>
          <View style={styles.row}>
            <Text style={styles.label}>Show the words in the alert</Text>
            <Switch
              accessibilityLabel="Show the words in the alert"
              value={prefs.notifyPreview}
              disabled={!prefs.notify}
              onValueChange={(v) => void savePrefs({ ...prefs, notifyPreview: v })}
            />
          </View>
          <Muted>
            Alerts can appear on a locked screen. Turn words off if others might see your phone.
          </Muted>
        </Section>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  name: { fontSize: 18, fontWeight: '700', color: colors.text },
  label: { flex: 1, fontSize: 17, color: colors.text },
  code: {
    fontSize: 40,
    fontWeight: '800',
    letterSpacing: 4,
    textAlign: 'center',
    color: colors.text,
    fontVariant: ['tabular-nums'],
  },
  error: { fontSize: 16, color: colors.danger },
});
