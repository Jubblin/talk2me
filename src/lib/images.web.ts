/**
 * Symbol pictures on the web (PWA).
 *
 * There is no app file system on the web, so photos are shrunk further and
 * stored inline as data URIs in the local SQLite database. Pictograms load
 * from ARASAAC and are kept by the browser's HTTP cache.
 */
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import type { BoardSymbol } from '../data/models';
import { pictogramUrl } from './arasaac';
import { MAX_WEB_PHOTO_PX, resizeFor } from './imageSize';

export async function savePickedImage(uri: string, width: number, height: number): Promise<string> {
  const ctx = ImageManipulator.manipulate(uri);
  const size = resizeFor(width, height, MAX_WEB_PHOTO_PX);
  if (size) ctx.resize(size);
  const rendered = await ctx.renderAsync();
  const saved = await rendered.saveAsync({ format: SaveFormat.JPEG, compress: 0.7, base64: true });
  if (!saved.base64) throw new Error('Could not read the picture');
  return `data:image/jpeg;base64,${saved.base64}`;
}

export function deleteSavedImage(_ref: string | null): void {}

export async function cachePictogram(_id: string | number): Promise<void> {}

export function imageUriFor(s: Pick<BoardSymbol, 'imageSource' | 'imageRef'>): string | null {
  if (!s.imageRef || s.imageSource === 'none') return null;
  if (s.imageSource === 'arasaac') return pictogramUrl(s.imageRef);
  return s.imageRef;
}

/** The bytes of a photo stored as a data URI, for uploading. */
export async function readImageBytes(ref: string): Promise<Uint8Array> {
  const comma = ref.indexOf(',');
  if (!ref.startsWith('data:') || comma < 0) throw new Error('Not a saved photo');
  const bin = atob(ref.slice(comma + 1));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

/** Store a downloaded photo inline as a data URI. */
export async function saveImageBytes(bytes: Uint8Array): Promise<string> {
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return `data:image/jpeg;base64,${btoa(bin)}`;
}
