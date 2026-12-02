import { memo } from 'react';
import { Image } from 'expo-image';
import type { StyleProp, ImageStyle } from 'react-native';
import type { BoardSymbol, ImageFit } from '../data/models';
import { imageUriFor } from '../lib/images';

type Props = {
  symbol: Pick<BoardSymbol, 'imageSource' | 'imageRef'>;
  style: StyleProp<ImageStyle>;
  /** contain shows the whole picture; cover fills the space and crops the edges. */
  fit?: ImageFit;
};

/** A symbol's picture. expo-image decodes off the UI thread and caches on disk. */
export const SymbolImage = memo(function SymbolImage({ symbol, style, fit = 'contain' }: Props) {
  const uri = imageUriFor(symbol);
  if (!uri) return null;
  return (
    <Image
      source={{ uri }}
      style={style}
      contentFit={fit}
      contentPosition="center"
      cachePolicy="memory-disk"
      recyclingKey={uri}
      transition={0}
      accessible={false}
    />
  );
});
