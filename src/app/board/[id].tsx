import { useCallback, useMemo, useRef, useState } from 'react';
import {
  FlatList,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
  type LayoutChangeEvent,
} from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useActiveUser } from '../../data/ActiveUserProvider';
import { useSync } from '../../sync/SyncProvider';
import { useFocusedData, useStore } from '../../data/hooks';
import type { BoardSymbol } from '../../data/models';
import { createTapGate, pressSymbol, spokenTextOf } from '../../data/press';
import { gridLayout } from '../../lib/gridLayout';
import { openLink } from '../../lib/openLink';
import { speak } from '../../lib/speech';
import { colors, minTarget } from '../../lib/theme';
import { SymbolTile } from '../../components/SymbolTile';

/** Spacing of the bar and spoken-text strip (the grid's own gap is set per board). */
const GAP = 8;
const HOLD_MS = 1500;

/** The communicator's view: a grid of symbols. Tap to speak, open a board, or open a link. */
export default function BoardScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const store = useStore();
  const { user, settings, contentVersion } = useActiveUser();
  const { tapLogged } = useSync();
  const { data } = useFocusedData(
    async (s) => {
      const board = await s.getBoard(id);
      return { board, symbols: board && !board.deletedAt ? await s.listSymbols(id) : [] };
    },
    [id, contentVersion],
  );
  const [area, setArea] = useState({ width: 0, height: 0 });
  const [lastSpoken, setLastSpoken] = useState('');
  const [holdHint, setHoldHint] = useState(false);
  const gate = useRef(createTapGate()).current;

  const onPress = useCallback(
    (symbol: BoardSymbol) => {
      if (!gate(settings.tapDelayMs)) return;
      setLastSpoken(spokenTextOf(symbol));
      pressSymbol(symbol, {
        speak: (text) => speak(text, settings),
        // Saved locally first, then sent to carers straight away when online.
        log: (s) => (user ? store.logTap(user.id, s).then(tapLogged) : Promise.resolve()),
        goToBoard: (boardId) => router.push({ pathname: '/board/[id]', params: { id: boardId } }),
        openUrl: (url) => void openLink(url),
        onError: (e) => console.warn('Could not log tap', e),
      });
    },
    [gate, store, user, settings, tapLogged],
  );

  const board = data?.board;
  const grid = useMemo(
    () =>
      gridLayout({
        width: area.width,
        height: area.height,
        columns: board?.columns ?? 4,
        rows: board?.rows ?? null,
        spacing: board?.spacing ?? 'medium',
      }),
    [area.width, area.height, board?.columns, board?.rows, board?.spacing],
  );
  const { columns, gap, tileWidth, tileHeight } = grid;
  const rowHeight = tileHeight + gap;

  const renderItem = useCallback(
    ({ item }: { item: BoardSymbol }) => (
      <View style={{ marginLeft: gap, marginTop: gap }}>
        <SymbolTile
          symbol={item}
          width={tileWidth}
          height={tileHeight}
          showLabel={settings.showLabels}
          onPress={onPress}
        />
      </View>
    ),
    [gap, tileWidth, tileHeight, settings.showLabels, onPress],
  );
  const getItemLayout = useMemo(
    () => (_: unknown, index: number) => {
      const row = Math.floor(index / columns);
      return { length: rowHeight, offset: rowHeight * row, index };
    },
    [rowHeight, columns],
  );

  const home = user?.homeBoardId;
  const canGoBack = router.canGoBack();
  const goHome = () => {
    if (!home || home === id) return;
    // Pop back to the home board if it is in the history, so the stack stays short.
    router.dismissTo({ pathname: '/board/[id]', params: { id: home } });
  };

  return (
    <SafeAreaView style={styles.root} edges={['top', 'left', 'right']}>
      <View style={styles.bar}>
        <BarButton label="Home" glyph="⌂" onPress={goHome} disabled={!home || home === id} />
        <BarButton label="Back" glyph="←" onPress={() => router.back()} disabled={!canGoBack} />
        <Text style={styles.title} numberOfLines={1} accessibilityRole="header">
          {data?.board?.name ?? ''}
        </Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Carer settings"
          accessibilityHint="Press and hold to open"
          delayLongPress={HOLD_MS}
          onLongPress={() => router.push('/carer')}
          onPress={() => {
            setHoldHint(true);
            setTimeout(() => setHoldHint(false), 2500);
          }}
          style={styles.barButton}
        >
          <Text style={styles.barGlyph}>⚙</Text>
        </Pressable>
      </View>
      {holdHint && (
        <Text style={styles.hint} accessibilityLiveRegion="polite">
          Carers: press and hold ⚙ to edit
        </Text>
      )}

      <Pressable
        style={styles.spoken}
        onPress={() => lastSpoken && speak(lastSpoken, settings)}
        accessibilityRole="button"
        accessibilityLabel={lastSpoken ? `Say again: ${lastSpoken}` : 'Nothing said yet'}
      >
        <Text style={styles.spokenText} numberOfLines={2}>
          {lastSpoken || ' '}
        </Text>
        {!!lastSpoken && <Text style={styles.repeat}>🔊</Text>}
      </Pressable>

      <View
        style={styles.grid}
        onLayout={(e: LayoutChangeEvent) => {
          const { width, height } = e.nativeEvent.layout;
          setArea({ width, height });
        }}
      >
        {data && !data.board && (
          <Text style={styles.empty}>This board was removed. Press Home to go back.</Text>
        )}
        {data?.board && data.symbols.length === 0 && (
          <Text style={styles.empty}>This board is empty. A carer can add pictures from ⚙.</Text>
        )}
        {tileWidth > 0 && tileHeight > 0 && (
          <FlatList
            key={columns}
            data={data?.symbols ?? []}
            keyExtractor={(s) => s.id}
            numColumns={columns}
            renderItem={renderItem}
            getItemLayout={getItemLayout}
            initialNumToRender={columns * 6}
            maxToRenderPerBatch={columns * 2}
            windowSize={5}
            removeClippedSubviews={Platform.OS === 'android'}
            // A board with a set number of rows moves a whole row at a time,
            // so tiles never sit half off the screen.
            snapToInterval={grid.rows ? rowHeight : undefined}
            decelerationRate={grid.rows ? 'fast' : 'normal'}
            contentContainerStyle={{ paddingBottom: grid.rows ? gap : GAP * 2 }}
          />
        )}
      </View>
    </SafeAreaView>
  );
}

function BarButton(props: { label: string; glyph: string; onPress(): void; disabled?: boolean }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={props.label}
      accessibilityState={{ disabled: !!props.disabled }}
      disabled={props.disabled}
      onPress={props.onPress}
      style={[styles.barButton, props.disabled && { opacity: 0.35 }]}
    >
      <Text style={styles.barGlyph}>{props.glyph}</Text>
      <Text style={styles.barLabel}>{props.label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  bar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 8,
    paddingVertical: 6,
    backgroundColor: colors.bar,
  },
  barButton: {
    minWidth: minTarget,
    minHeight: minTarget,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 10,
    backgroundColor: 'rgba(255,255,255,0.12)',
    paddingHorizontal: 8,
  },
  barGlyph: { color: colors.barText, fontSize: 24, fontWeight: '700' },
  barLabel: { color: colors.barText, fontSize: 12, fontWeight: '600' },
  title: { flex: 1, color: colors.barText, fontSize: 22, fontWeight: '800', textAlign: 'center' },
  hint: { backgroundColor: '#FEF0C7', padding: 8, textAlign: 'center', fontSize: 16 },
  spoken: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: minTarget,
    marginHorizontal: GAP,
    marginTop: GAP,
    paddingHorizontal: 14,
    borderRadius: 12,
    backgroundColor: colors.surface,
    borderWidth: 2,
    borderColor: colors.border,
  },
  spokenText: { flex: 1, fontSize: 24, fontWeight: '700', color: colors.text },
  repeat: { fontSize: 24 },
  grid: { flex: 1 },
  empty: { fontSize: 18, color: colors.muted, textAlign: 'center', padding: 24 },
});
