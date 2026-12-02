import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { useActiveUser } from '../../data/ActiveUserProvider';
import { useFocusedData } from '../../data/hooks';
import type { TapEvent } from '../../data/models';
import type { SymbolUsage } from '../../data/store';
import { useSync } from '../../sync/SyncProvider';
import { colors, minTarget } from '../../lib/theme';
import { ago, startOfToday } from '../../lib/time';
import { Button, Muted, Screen, Section } from '../../components/ui';
import { SyncStatus } from '../../components/SyncStatus';

interface PersonCard {
  id: string;
  name: string;
  last: TapEvent | null;
  today: number;
  top: SymbolUsage[];
}

/**
 * The carer's overview of everyone they look after: what each person said
 * last, how much today, and their most used words. Updates live.
 */
export default function Dashboard() {
  const { person } = useLocalSearchParams<{ person?: string }>();
  const { contentVersion, switchTo } = useActiveUser();
  const sync = useSync();
  const [, setNow] = useState(0);

  // Keep "5 min ago" fresh.
  useEffect(() => {
    const t = setInterval(() => setNow((n) => n + 1), 30_000);
    return () => clearInterval(t);
  }, []);

  const { data } = useFocusedData<PersonCard[]>(
    async (s) => {
      const since = startOfToday();
      const people = (await s.listUsers()).filter((u) => u.role === 'communicator');
      const cards = await Promise.all(
        people.map(async (u) => ({
          id: u.id,
          name: u.displayName,
          last: (await s.listTaps(u.id, 1))[0] ?? null,
          today: await s.countTaps(u.id, since),
          top: await s.symbolUsage(u.id, since, 3),
        })),
      );
      // Most recently active first.
      return cards.sort((a, b) => (b.last?.occurredAt ?? 0) - (a.last?.occurredAt ?? 0));
    },
    [contentVersion],
  );

  const open = async (id: string) => {
    await switchTo(id);
    router.push('/carer/activity');
  };

  return (
    <Screen>
      <View style={styles.header}>
        <View style={{ flex: 1 }}>
          <SyncStatus />
        </View>
        <Button label="Settings" compact onPress={() => router.push('/carer')} />
      </View>

      {!sync.account && sync.status !== 'off' && (
        <Section title="See everyone in one place">
          <Muted>
            Sign in with the same account on each person’s device to see what they say here, live.
          </Muted>
          <Button label="Sign in" variant="primary" onPress={() => router.push('/carer/account')} />
        </Section>
      )}

      {data?.length === 0 && (
        <Section title="No one yet">
          <Muted>
            Ask a carer who looks after someone for an invite code, then enter it under Settings ›
            Account.
          </Muted>
        </Section>
      )}

      {data?.map((p) => (
        <Pressable
          key={p.id}
          onPress={() => void open(p.id)}
          accessibilityRole="button"
          accessibilityLabel={`${p.name}. ${
            p.last ? `Last said ${p.last.spokenText}, ${ago(p.last.occurredAt)}.` : 'Nothing yet.'
          } ${p.today} today. Open activity.`}
          style={[styles.card, person === p.id && styles.cardFocus]}
        >
          <View style={styles.cardHead}>
            <Text style={styles.name}>{p.name}</Text>
            <Text style={styles.count}>{p.today} today</Text>
          </View>
          {p.last ? (
            <>
              <Text style={styles.last} numberOfLines={2}>
                “{p.last.spokenText}”
              </Text>
              <Muted>{ago(p.last.occurredAt)}</Muted>
            </>
          ) : (
            <Muted>Nothing said yet.</Muted>
          )}
          {p.top.length > 0 && (
            <View style={styles.chips}>
              {p.top.map((u) => (
                <Text key={`${u.symbolId}-${u.spokenText}`} style={styles.chip} numberOfLines={1}>
                  {u.spokenText} · {u.count}
                </Text>
              ))}
            </View>
          )}
        </Pressable>
      ))}
    </Screen>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  card: {
    gap: 6,
    padding: 16,
    minHeight: minTarget,
    borderRadius: 14,
    backgroundColor: colors.surface,
    borderWidth: 2,
    borderColor: colors.border,
  },
  cardFocus: { borderColor: colors.focus },
  cardHead: { flexDirection: 'row', justifyContent: 'space-between', gap: 12 },
  name: { fontSize: 20, fontWeight: '800', color: colors.text, flex: 1 },
  count: { fontSize: 16, fontWeight: '700', color: colors.primary },
  last: { fontSize: 24, fontWeight: '800', color: colors.text },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 4 },
  chip: {
    fontSize: 14,
    color: colors.text,
    backgroundColor: colors.bg,
    borderRadius: 12,
    paddingHorizontal: 10,
    paddingVertical: 4,
    overflow: 'hidden',
  },
});
