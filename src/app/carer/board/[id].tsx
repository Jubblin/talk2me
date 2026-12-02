import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useActiveUser } from '../../../data/ActiveUserProvider';
import { useFocusedData, useStore } from '../../../data/hooks';
import type { Board, BoardSymbol, TileSpacing } from '../../../data/models';
import { fillMissingPictures } from '../../../data/seed';
import { bestPictogram } from '../../../lib/arasaac';
import { confirm, notify } from '../../../lib/confirm';
import { cachePictogram } from '../../../lib/images';
import { colors, minTarget } from '../../../lib/theme';
import { SymbolImage } from '../../../components/SymbolImage';
import { GridPreview } from '../../../components/GridPreview';
import { GRID_PRESETS, describeGrid, gridLayout, presetFor } from '../../../lib/gridLayout';
import { effectiveFit } from '../../../lib/imageFit';
import { Button, Choice, Field, Muted, Screen, Section } from '../../../components/ui';

const COLUMN_CHOICES = ['1', '2', '3', '4', '5', '6', '7', '8', '10', '12'];
const ROW_CHOICES = ['scroll', '1', '2', '3', '4', '5', '6', '8'];
const SPACING_CHOICES: { value: TileSpacing; label: string }[] = [
  { value: 'small', label: 'Small' },
  { value: 'medium', label: 'Medium' },
  { value: 'large', label: 'Large' },
];

/** Grid space on a small, low-end Android phone held upright (360 × 640 screen). */
const SMALL_PHONE = { width: 360, height: 470 };

type Layout = Pick<Board, 'columns' | 'rows' | 'spacing'>;

/** Edit one board: name, grid layout, and the order and content of its pictures. */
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
      </Section>

      {board && (
        <Section title="Grid size">
          <GridEditor
            layout={board}
            onChange={async (patch) => {
              await store.updateBoard(id, patch);
              await reload();
            }}
          />
        </Section>
      )}
      <Button
        label="Try this board"
        onPress={() => router.push({ pathname: '/board/[id]', params: { id } })}
      />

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
                <SymbolImage symbol={s} fit={effectiveFit(s)} style={styles.thumbImage} />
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

/** Presets for quick setup, then fine control of columns, rows and spacing. */
function GridEditor({
  layout,
  onChange,
}: {
  layout: Layout;
  onChange(patch: Partial<Layout>): void;
}) {
  const current = presetFor(layout);
  const small = gridLayout({ ...SMALL_PHONE, ...layout });
  return (
    <>
      <View style={styles.presets} accessibilityRole="radiogroup" accessibilityLabel="Quick sizes">
        {GRID_PRESETS.map((p) => {
          const selected = current?.name === p.name;
          return (
            <Pressable
              key={p.name}
              accessibilityRole="radio"
              accessibilityState={{ selected }}
              accessibilityLabel={`${p.name}: ${p.description}`}
              onPress={() => onChange({ columns: p.columns, rows: p.rows, spacing: p.spacing })}
              style={[styles.preset, selected && styles.presetOn]}
            >
              <GridPreview layout={p} width={64} height={88} />
              <View style={{ flex: 1 }}>
                <Text style={styles.presetName}>{p.name}</Text>
                <Text style={styles.presetDetail}>{p.description}</Text>
              </View>
            </Pressable>
          );
        })}
      </View>

      <View style={styles.custom}>
        <GridPreview layout={layout} width={120} height={168} />
        <View style={{ flex: 1, minWidth: 160 }}>
          <Text style={styles.label}>{describeGrid(layout)}</Text>
          <Muted>
            {layout.rows
              ? 'Tiles stretch so every row fits on the screen. More pictures scroll a row at a time.'
              : 'Square tiles fill the width. More pictures scroll.'}
          </Muted>
          {small.reduced && (
            <Muted>
              {`On a small phone this shows as ${describeGrid(small)}, so tiles stay big enough to press.`}
            </Muted>
          )}
        </View>
      </View>

      <Choice
        label="Pictures per row"
        value={String(layout.columns)}
        options={COLUMN_CHOICES.map((c) => ({ value: c, label: c }))}
        onChange={(c) => onChange({ columns: Number(c) })}
      />
      <Choice
        label="Rows on one screen"
        value={layout.rows ? String(layout.rows) : 'scroll'}
        options={ROW_CHOICES.map((r) => ({ value: r, label: r === 'scroll' ? 'Any (scroll)' : r }))}
        onChange={(r) => onChange({ rows: r === 'scroll' ? null : Number(r) })}
      />
      <Choice
        label="Space between pictures"
        value={layout.spacing}
        options={SPACING_CHOICES}
        onChange={(spacing) => onChange({ spacing })}
      />
    </>
  );
}

const styles = StyleSheet.create({
  presets: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  preset: {
    flexGrow: 1,
    // One per row on a phone, two side by side on a tablet.
    flexBasis: 280,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    minHeight: minTarget,
    padding: 8,
    borderRadius: 12,
    borderWidth: 2,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  presetOn: { borderColor: colors.primary, borderWidth: 4, padding: 6 },
  presetName: { fontSize: 17, fontWeight: '800', color: colors.text },
  presetDetail: { fontSize: 13, color: colors.muted },
  custom: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 14 },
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
