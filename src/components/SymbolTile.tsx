import { memo } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import type { BoardSymbol } from '../data/models';
import { colors } from '../lib/theme';
import { SymbolImage } from './SymbolImage';

type Props = {
  symbol: BoardSymbol;
  size: number;
  showLabel: boolean;
  onPress(symbol: BoardSymbol): void;
};

const hints: Record<BoardSymbol['action'], string | undefined> = {
  speak: undefined,
  navigate: 'Opens another board',
  open_url: 'Opens another app or website',
};

/** One tappable picture. Memoised so a 40-tile board does not re-render on every tap. */
export const SymbolTile = memo(function SymbolTile({ symbol, size, showLabel, onPress }: Props) {
  const hasImage = symbol.imageSource !== 'none' && !!symbol.imageRef;
  const labelSize = Math.max(14, Math.min(24, Math.round(size / 7)));
  return (
    <Pressable
      onPress={() => onPress(symbol)}
      accessibilityRole="button"
      accessibilityLabel={symbol.label}
      accessibilityHint={hints[symbol.action]}
      android_ripple={{ color: 'rgba(0,0,0,0.12)' }}
      style={({ pressed }) => [
        styles.tile,
        {
          width: size,
          height: size,
          backgroundColor: symbol.backgroundColor ?? colors.surface,
        },
        symbol.action === 'navigate' && styles.folder,
        pressed && styles.pressed,
      ]}
    >
      {hasImage ? (
        <SymbolImage symbol={symbol} style={styles.image} />
      ) : (
        <View style={styles.textOnly}>
          <Text style={[styles.bigLabel, { fontSize: labelSize * 1.4 }]} numberOfLines={3}>
            {symbol.label}
          </Text>
        </View>
      )}
      {hasImage && showLabel && (
        <Text style={[styles.label, { fontSize: labelSize }]} numberOfLines={2}>
          {symbol.label}
        </Text>
      )}
      {symbol.action !== 'speak' && (
        <Text style={styles.badge} accessible={false}>
          {symbol.action === 'navigate' ? '▸' : '↗'}
        </Text>
      )}
    </Pressable>
  );
});

const styles = StyleSheet.create({
  tile: {
    borderRadius: 14,
    borderWidth: 2,
    borderColor: colors.border,
    padding: 6,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  folder: { borderColor: '#7A5AF8', borderWidth: 3, borderTopRightRadius: 2 },
  pressed: { opacity: 0.7, transform: [{ scale: 0.97 }] },
  image: { flex: 1, width: '100%' },
  label: { color: colors.text, fontWeight: '700', textAlign: 'center', marginTop: 2 },
  textOnly: { flex: 1, justifyContent: 'center', paddingHorizontal: 8 },
  bigLabel: { color: colors.text, fontWeight: '800', textAlign: 'center' },
  badge: {
    position: 'absolute',
    top: 1,
    right: 4,
    fontSize: 16,
    fontWeight: '900',
    color: colors.text,
  },
});
