import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useActiveUser } from '../../../data/ActiveUserProvider';
import { useFocusedData, useStore } from '../../../data/hooks';
import type { BoardSymbol } from '../../../data/models';
import { fillMissingPictures } from '../../../data/seed';
import { bestPictogram } from '../../../lib/arasaac';
import { confirm, notify } from '../../../lib/confirm';
import { cachePictogram } from '../../../lib/images';
import { colors, minTarget } from '../../../lib/theme';
import { SymbolImage } from '../../../components/SymbolImage';
import { Button, Choice, Field, Muted, Screen, Section } from '../../../components/ui';

const COLUMN_CHOICES = ['2', '3', '4', '5', '6', '8'];

/** Edit one board: name, grid size, and the order and content of its pictures. */
export default function EditBoard() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const store = useStore();
  const { user, settings, refresh } = useActiveUser();
  const { data, reload } = useFocusedData(
    async (s) => {
      const board = await s.getBoard(id);
      const symbols = await s.listSymbols(id);
      const boards = board ? await s.listBoards(board.ownerUserId) : [];
      return { board, symbols, boardNames: new Map(boards.map((b) => [b.id, b.name])) };
    },
    [id],
  );
  const [nameDraft, setName] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const name = nameDraft ?? data?.board?.name ?? '';

  const board = data?.board;
  if (data && (!board || board.deletedAt)) {
    return (
      <Screen>
        <Muted>This board no longer exists.</Muted>
      </Screen>
    );
  }

  const describe = (s: BoardSymbol) => {
    if (s.action === 'navigate')
      return `Opens board: ${data?.boardNames.get(s.targetBoardId ?? '') ?? 'missing'}`;
    if (s.action === 'open_url') return `Opens: ${s.targetUrl ?? ''}`;
    return `Says: “${(s.speechText ?? '').trim() || s.label}”`;
  };

  const findPictures = async () => {
    setBusy(true);
    try {
      const n = await fillMissingPictures(
        store,
        [id],
        (label) => bestPictogram(label, settings.language),
        (pid) => void cachePictogram(pid),
      );
      await reload();
      notify(
        'Pictures',
        n > 0
          ? `Added ${n} picture${n === 1 ? '' : 's'} from ARASAAC.`
          : 'No matches found, or the device is offline.',
      );
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    if (!board) return;
    const ok = await confirm(
      `Delete “${board.name}”?`,
      'Its pictures are removed too. Pictures on other boards that opened it will just speak.',
    );
    if (!ok) return;
    await store.deleteBoard(board.id);
    await refresh();
    router.back();
  };

  const missing = data?.symbols.filter((s) => s.imageSource === 'none').length ?? 0;

  return (
    <Screen>
      <Stack.Screen options={{ title: board?.name ?? 'Edit board' }} />
      <Section title="Board">
        <View style={styles.inline}>
          <View style={{ flex: 1 }}>
            <Field label="Name" value={name} onChangeText={setName} />
          </View>
          <Button
            label="Save"
            compact
            disabled={!name.trim() || name.trim() === board?.name}
            onPress={async () => {
              await store.updateBoard(id, { name: name.trim() });
              setName(null);
              await reload();
            }}
          />
        </View>
        <Choice
          label="Pictures per row"
          value={String(board?.columns ?? 4)}
          options={COLUMN_CHOICES.map((c) => ({ value: c, label: c }))}
          onChange={async (c) => {
            await store.updateBoard(id, { columns: Number(c) });
            await reload();
          }}
        />
        <Button
          label="Try this board"
          onPress={() => router.push({ pathname: '/board/[id]', params: { id } })}
        />
      </Section>

      <Section title={`Pictures (${data?.symbols.length ?? 0})`}>
        <Button
          label="Add a picture"
          variant="primary"
          onPress={() =>
            router.push({ pathname: '/carer/symbol/[id]', params: { id: 'new', boardId: id } })
          }
        />
        {missing > 0 && (
          <Button
            label={
              busy
                ? 'Looking…'
                : `Find ARASAAC pictures for ${missing} word-only tile${missing === 1 ? '' : 's'}`
            }
            onPress={findPictures}
            disabled={busy}
          />
        )}
        {data?.symbols.map((s, i) => (
          <View key={s.id} style={styles.row}>
            <Pressable
              style={styles.rowMain}
              accessibilityRole="button"
              accessibilityLabel={`Edit ${s.label}`}
              onPress={() => router.push({ pathname: '/carer/symbol/[id]', params: { id: s.id } })}
            >
              <View
                style={[styles.thumb, { backgroundColor: s.backgroundColor ?? colors.surface }]}
              >
                <SymbolImage symbol={s} style={styles.thumbImage} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.label}>{s.label}</Text>
                <Text style={styles.detail} numberOfLines={1}>
                  {describe(s)}
                </Text>
              </View>
            </Pressable>
            <Button
              label="↑"
              compact
              accessibilityLabel={`Move ${s.label} earlier`}
              disabled={i === 0}
              onPress={async () => {
                await store.moveSymbol(s.id, -1);
                await reload();
              }}
            />
            <Button
              label="↓"
              compact
              accessibilityLabel={`Move ${s.label} later`}
              disabled={i === (data?.symbols.length ?? 0) - 1}
              onPress={async () => {
                await store.moveSymbol(s.id, 1);
                await reload();
              }}
            />
          </View>
        ))}
      </Section>

      {user && <Button label="Delete this board" variant="danger" onPress={remove} />}
    </Screen>
  );
}

const styles = StyleSheet.create({
  inline: { flexDirection: 'row', alignItems: 'flex-end', gap: 8 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  rowMain: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    minHeight: minTarget,
    padding: 6,
    borderRadius: 10,
    borderWidth: 2,
    borderColor: colors.border,
  },
  thumb: {
    width: 52,
    height: 52,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 3,
  },
  thumbImage: { flex: 1 },
  label: { fontSize: 18, fontWeight: '700', color: colors.text },
  detail: { fontSize: 14, color: colors.muted },
});
