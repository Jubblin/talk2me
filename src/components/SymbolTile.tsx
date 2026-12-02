import { memo } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import type { BoardSymbol } from '../data/models';
import { effectiveFit } from '../lib/imageFit';
import { colors } from '../lib/theme';
import { SymbolImage } from './SymbolImage';

type Props = {
  symbol: BoardSymbol;
  width: number;
  height: number;
  showLabel: boolean;
  onPress?(symbol: BoardSymbol): void;
};

/**
 * Word size for a tile: bigger on bigger tiles, but small enough that the
 * longest word fits on one line, so narrow tiles never split a word ("Mor/e").
 */
export function labelSizeFor(
  label: string,
  width: number,
  height: number,
  scale = 1,
  oneLine = false,
  inset = width < 64 ? 10 : 16,
): number {
  const byTile = Math.round((Math.min(width, height) / 7) * scale);
  const longest = oneLine
    ? Math.max(1, label.length)
    : Math.max(1, ...label.split(/\s+/).map((w) => w.length));
  // Bold UI fonts average about 0.65em per character. Inset is padding plus border.
  const byWord = Math.floor((width - inset) / (longest * 0.65));
  return Math.max(10, Math.min(28 * scale, Math.max(13, byTile), byWord));
}

const hints: Record<BoardSymbol['action'], string | undefined> = {
  speak: undefined,
  navigate: 'Opens another board',
  open_url: 'Opens another app or website',
};

/**
 * One tappable picture. A filled photo runs edge to edge with its word on a
 * band along the bottom; a symbol sits whole with its word underneath.
 * Memoised so a 40-tile board does not re-render on every tap.
 */
export const SymbolTile = memo(function SymbolTile({
  symbol,
  width,
  height,
  showLabel,
  onPress,
}: Props) {
  const hasImage = symbol.imageSource !== 'none' && !!symbol.imageRef;
  const fill = hasImage && effectiveFit(symbol) === 'cover';
  // A caption over a photo is kept to one line so it covers little of the
  // photo, except on narrow tiles where it may wrap rather than be cut off.
  const oneLineCaption = fill && width >= 80;
  // A photo's caption sits inside its colour frame, thinner on narrow tiles.
  const frame = width < 80 ? 3 : 5;
  const labelSize = labelSizeFor(
    symbol.label,
    width,
    height,
    1,
    oneLineCaption,
    fill ? frame * 2 + 6 : undefined,
  );
  const wordOnlySize = labelSizeFor(symbol.label, width, height, 1.4);
  return (
    <Pressable
      onPress={onPress && (() => onPress(symbol))}
      disabled={!onPress}
      accessibilityRole="button"
      accessibilityLabel={symbol.label}
      accessibilityHint={hints[symbol.action]}
      android_ripple={{ color: 'rgba(0,0,0,0.12)' }}
      style={({ pressed }) => [
        styles.tile,
        {
          width,
          height,
          backgroundColor: symbol.backgroundColor ?? colors.surface,
        },
        width < 64 && styles.tight,
        fill && styles.filled,
        symbol.action === 'navigate' && styles.folder,
        // A coloured frame keeps Fitzgerald colour-coding visible round a photo.
        fill && symbol.backgroundColor
          ? { borderColor: symbol.backgroundColor, borderWidth: frame }
          : null,
        pressed && styles.pressed,
      ]}
    >
      {hasImage ? (
        <SymbolImage
          symbol={symbol}
          fit={fill ? 'cover' : 'contain'}
          style={fill ? StyleSheet.absoluteFill : styles.image}
        />
      ) : (
        <View style={styles.textOnly}>
          <Text style={[styles.bigLabel, { fontSize: wordOnlySize }]} numberOfLines={3}>
            {symbol.label}
          </Text>
        </View>
      )}
      {hasImage && showLabel && (
        <Text
          style={[fill ? styles.caption : styles.label, { fontSize: labelSize }]}
          numberOfLines={oneLineCaption ? 1 : 2}
        >
          {symbol.label}
        </Text>
      )}
      {symbol.action !== 'speak' && (
        <Text style={[styles.badge, fill && styles.badgeOnPhoto]} accessible={false}>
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
  tight: { padding: 3 },
  filled: { padding: 0, justifyContent: 'flex-end' },
  folder: { borderColor: '#7A5AF8', borderWidth: 3, borderTopRightRadius: 2 },
  pressed: { opacity: 0.7, transform: [{ scale: 0.97 }] },
  image: { flex: 1, width: '100%' },
  label: { color: colors.text, fontWeight: '700', textAlign: 'center', marginTop: 2 },
  caption: {
    alignSelf: 'stretch',
    color: colors.text,
    backgroundColor: 'rgba(255,255,255,0.9)',
    fontWeight: '800',
    textAlign: 'center',
    paddingHorizontal: 3,
    paddingVertical: 3,
  },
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
  badgeOnPhoto: {
    top: 3,
    right: 3,
    minWidth: 24,
    textAlign: 'center',
    borderRadius: 12,
    overflow: 'hidden',
    backgroundColor: 'rgba(255,255,255,0.9)',
  },
});
