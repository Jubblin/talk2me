import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useActiveUser } from '../../data/ActiveUserProvider';
import { useFocusedData } from '../../data/hooks';
import { colors } from '../../lib/theme';
import { Choice, Muted, Screen, Section } from '../../components/ui';

const DAY = 24 * 60 * 60 * 1000;

const when = (t: number) =>
  new Date(t).toLocaleString(undefined, {
    weekday: 'short',
    hour: '2-digit',
    minute: '2-digit',
    day: 'numeric',
    month: 'short',
  });

/** What the active communicator has said on this device. Every press is logged for later analytics. */
export default function Activity() {
  const { user } = useActiveUser();
  const [range, setRange] = useState('1');
  const { data } = useFocusedData(
    async (s) => {
      if (!user) return null;
      const since = Date.now() - Number(range) * DAY;
      return {
        usage: await s.symbolUsage(user.id, since, 15),
        recent: await s.listTaps(user.id, 50),
      };
    },
    [user?.id, range],
  );

  return (
    <Screen>
      <Muted>
        {user ? `${user.displayName}: ` : ''}every press is saved, and shared with carers&apos;
        devices when signed in.
      </Muted>
      <Section title="Most used">
        <Choice
          label="Period"
          value={range}
          options={[
            { value: '1', label: 'Today' },
            { value: '7', label: '7 days' },
            { value: '30', label: '30 days' },
          ]}
          onChange={setRange}
        />
        {data?.usage.length === 0 && <Muted>Nothing yet.</Muted>}
        {data?.usage.map((u) => (
          <View key={`${u.symbolId}-${u.spokenText}`} style={styles.row}>
            <Text style={styles.text}>{u.spokenText}</Text>
            <Text style={styles.count}>{u.count}×</Text>
          </View>
        ))}
      </Section>
      <Section title="Latest">
        {data?.recent.length === 0 && <Muted>Nothing yet.</Muted>}
        {data?.recent.map((t) => (
          <View key={t.id} style={styles.row}>
            <Text style={styles.text}>{t.spokenText}</Text>
            <Text style={styles.time}>{when(t.occurredAt)}</Text>
          </View>
        ))}
      </Section>
    </Screen>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 12,
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  text: { flex: 1, fontSize: 17, color: colors.text },
  count: { fontSize: 17, fontWeight: '800', color: colors.primary },
  time: { fontSize: 14, color: colors.muted },
});
