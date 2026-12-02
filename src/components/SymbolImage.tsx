import { memo } from 'react';
import { Image } from 'expo-image';
import type { StyleProp, ImageStyle } from 'react-native';
import type { BoardSymbol } from '../data/models';
import { imageUriFor } from '../lib/images';

type Props = {
  symbol: Pick<BoardSymbol, 'imageSource' | 'imageRef'>;
  style: StyleProp<ImageStyle>;
};

/** A symbol's picture. expo-image decodes off the UI thread and caches on disk. */
export const SymbolImage = memo(function SymbolImage({ symbol, style }: Props) {
  const uri = imageUriFor(symbol);
  if (!uri) return null;
  return (
    <Image
      source={{ uri }}
      style={style}
      contentFit="contain"
      cachePolicy="memory-disk"
      recyclingKey={uri}
      transition={0}
      accessible={false}
    />
  );
});
