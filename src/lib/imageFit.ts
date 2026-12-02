import type { BoardSymbol, ImageFit } from '../data/models';

export const isPhotoSource = (source: BoardSymbol['imageSource']) =>
  source === 'camera' || source === 'library';

/**
 * How a picture sits in its tile. Photos fill the tile by default (a photo
 * shrunk inside a white border is hard to recognise); symbols are drawn to
 * be seen whole, so they are never cropped unless a carer asks.
 */
export const effectiveFit = (s: Pick<BoardSymbol, 'imageSource' | 'imageFit'>): ImageFit =>
  s.imageFit ?? (isPhotoSource(s.imageSource) ? 'cover' : 'contain');
