import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { router } from 'expo-router';
import { useActiveUser } from '../../data/ActiveUserProvider';
import { useSync, type DeviceMode } from '../../sync/SyncProvider';
import { acceptInvite, friendlyError, signIn, signUp } from '../../sync/account';
import { confirm } from '../../lib/confirm';
import { colors } from '../../lib/theme';
import { Button, Choice, Field, Muted, Screen, Section } from '../../components/ui';
import { SyncStatus } from '../../components/SyncStatus';

const pushMessages = {
  enabled: 'Alerts are on for this device.',
  denied: 'Notifications are blocked. Allow them for Talk2Me in the device settings.',
  unsupported:
    'This device cannot get push alerts (simulators and web browsers). You still see alerts while Talk2Me is open.',
  'not-configured':
    'Push alerts are not set up in this build yet. You still see alerts while Talk2Me is open.',
} as const;

/** Sign in, choose what this device is for, join a person with a code, sign out. */
export default function AccountScreen() {
  const sync = useSync();
  const { switchTo, contentChanged } = useActiveUser();

  if (sync.status === 'off') {
    return (
      <Screen>
        <Section title="Account">
          <Muted>
            This copy of Talk2Me is not connected to a server, so everything stays on this device.
          </Muted>
        </Section>
      </Screen>
    );
  }
  if (!sync.account) return <SignInForm />;
  if (sync.status === 'needs-choice') return <FirstSync />;
  return <SignedIn switchTo={switchTo} contentChanged={contentChanged} />;
}

function SignInForm() {
  const { sb } = useSync();
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ text: string; error: boolean } | null>(null);

  const submit = async () => {
    if (!sb) return;
    setBusy(true);
    setMessage(null);
    try {
      if (creating) {
        const mustConfirm = await signUp(sb, email, password, name);
        if (mustConfirm) {
          setMessage({
            text: 'Account created. Open the link we emailed you, then sign in here.',
            error: false,
          });
          setCreating(false);
        }
      } else {
        await signIn(sb, email, password);
      }
    } catch (e) {
      setMessage({ text: friendlyError(e), error: true });
    } finally {
      setBusy(false);
    }
  };

  const valid =
    /\S+@\S+\.\S+/.test(email.trim()) &&
    password.length >= (creating ? 10 : 1) &&
    (!creating || name.trim().length > 0);

  return (
    <Screen>
      <Section title={creating ? 'Create a carer account' : 'Sign in'}>
        <Muted>
          Sign in to share boards between devices and get alerts when someone presses a picture.
          Talk2Me keeps working without signing in.
        </Muted>
        <Choice
          label="I want to"
          value={creating ? 'create' : 'signin'}
          options={[
            { value: 'signin', label: 'Sign in' },
            { value: 'create', label: 'Create an account' },
          ]}
          onChange={(v) => setCreating(v === 'create')}
        />
        {creating && (
          <Field
            label="Your name (other carers see this)"
            value={name}
            onChangeText={setName}
            autoComplete="name"
          />
        )}
        <Field
          label="Email"
          value={email}
          onChangeText={setEmail}
          autoCapitalize="none"
          autoComplete="email"
          keyboardType="email-address"
          inputMode="email"
        />
        <Field
          label={creating ? 'Password (at least 10 characters)' : 'Password'}
          value={password}
          onChangeText={setPassword}
          secureTextEntry
          autoComplete={creating ? 'new-password' : 'current-password'}
          onSubmitEditing={() => valid && void submit()}
        />
        {message && (
          <Text
            style={[styles.message, message.error && { color: colors.danger }]}
            accessibilityRole={message.error ? 'alert' : undefined}
          >
            {message.text}
          </Text>
        )}
        <Button
          label={busy ? 'Please wait…' : creating ? 'Create account' : 'Sign in'}
          variant="primary"
          disabled={!valid || busy}
          onPress={submit}
        />
      </Section>
    </Screen>
  );
}

function FirstSync() {
  const { adoptState, choose, signOut } = useSync();
  const [busy, setBusy] = useState(false);
  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    try {
      await fn();
    } finally {
      setBusy(false);
    }
  };
  if (adoptState?.kind === 'other-account') {
    return (
      <Screen>
        <Section title="This device has someone else’s data">
          <Muted>
            The people and boards on this device belong to a different account. To use your account
            here, they will be removed from this device (they stay safe in the other account).
          </Muted>
          <Button
            label="Remove and continue"
            variant="danger"
            disabled={busy}
            onPress={() => run(() => choose(false))}
          />
          <Button label="Sign out instead" disabled={busy} onPress={() => run(signOut)} />
        </Section>
      </Screen>
    );
  }
  const n = adoptState?.kind === 'first' ? adoptState.localPeople : 0;
  return (
    <Screen>
      <Section title="Add this device’s people to your account?">
        <Muted>
          {n === 1 ? 'There is 1 person' : `There are ${n} people`} on this device who are not in
          your account yet. Add them to share their boards and activity with your other devices and
          with carers you invite. Choose remove for a carer’s own phone that only needs the
          dashboard.
        </Muted>
        <Button
          label="Add them to my account"
          variant="primary"
          disabled={busy}
          onPress={() => run(() => choose(true))}
        />
        <Button
          label="Remove them from this device"
          disabled={busy}
          onPress={async () => {
            if (
              await confirm(
                'Remove people from this device?',
                'Their boards and activity on this device will be deleted.',
                'Remove',
              )
            )
              await run(() => choose(false));
          }}
        />
      </Section>
    </Screen>
  );
}

function SignedIn({
  switchTo,
  contentChanged,
}: {
  switchTo(id: string): Promise<void>;
  contentChanged(): void;
}) {
  const sync = useSync();
  const [code, setCode] = useState('');
  const [joinMessage, setJoinMessage] = useState<{ text: string; error: boolean } | null>(null);
  const [pushMessage, setPushMessage] = useState<string | null>(null);
  const account = sync.account!;

  const join = async () => {
    if (!sync.sb) return;
    setJoinMessage(null);
    try {
      const personId = await acceptInvite(sync.sb, code);
      setCode('');
      await sync.syncNow();
      contentChanged();
      if (sync.mode === 'talk') await switchTo(personId);
      setJoinMessage({ text: 'Done. You are now one of their carers.', error: false });
    } catch (e) {
      setJoinMessage({ text: friendlyError(e), error: true });
    }
  };

  return (
    <Screen>
      <Section title="Account">
        <Text style={styles.who}>
          {account.displayName ? `${account.displayName} · ` : ''}
          {account.email}
        </Text>
        <SyncStatus />
        <Button
          label="Sync now"
          compact
          disabled={sync.status === 'syncing'}
          onPress={sync.syncNow}
        />
      </Section>

      <Section title="This device is for">
        <Choice<DeviceMode>
          label="Use"
          value={sync.mode}
          options={[
            { value: 'talk', label: 'Talking (a person’s own device)' },
            { value: 'care', label: 'Caring (dashboard and alerts)' },
          ]}
          onChange={(m) => void sync.setMode(m)}
        />
        {sync.mode === 'care' ? (
          <>
            <Muted>
              This device opens on the dashboard and shows what people say as they say it.
            </Muted>
            <Button
              label="Turn on alerts on this device"
              onPress={async () => setPushMessage(pushMessages[await sync.enableAlerts()])}
            />
            {(pushMessage || sync.push) && <Muted>{pushMessage ?? pushMessages[sync.push!]}</Muted>}
            <Button
              label="Open dashboard"
              variant="primary"
              onPress={() => router.push('/carer/dashboard')}
            />
          </>
        ) : (
          <Muted>
            This device opens on the person’s board. Each press is sent to their carers.
          </Muted>
        )}
      </Section>

      <Section title="Join someone with a code">
        <Muted>Another carer can make a code under Carer settings › Carers.</Muted>
        <View style={styles.inline}>
          <View style={{ flex: 1 }}>
            <Field
              label="Invite code"
              value={code}
              onChangeText={(v) => setCode(v.toUpperCase())}
              autoCapitalize="characters"
              autoCorrect={false}
              placeholder="e.g. 7KQ2 MZ4D"
              onSubmitEditing={join}
            />
          </View>
          <Button label="Join" compact disabled={code.trim().length < 8} onPress={join} />
        </View>
        {joinMessage && (
          <Text style={[styles.message, joinMessage.error && { color: colors.danger }]}>
            {joinMessage.text}
          </Text>
        )}
      </Section>

      <Button
        label="Sign out"
        variant="danger"
        onPress={async () => {
          if (
            await confirm(
              'Sign out?',
              'People, boards and activity for this account are removed from this device. Anything not yet synced is lost.',
              'Sign out',
            )
          ) {
            await sync.signOut();
            router.dismissTo('/');
          }
        }}
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  who: { fontSize: 18, fontWeight: '700', color: colors.text },
  message: { fontSize: 16, color: colors.text },
  inline: { flexDirection: 'row', alignItems: 'flex-end', gap: 8 },
});
