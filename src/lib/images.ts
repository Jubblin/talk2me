/**
 * Symbol pictures on iOS and Android.
 *
 * Photos are shrunk (a 12 MP camera photo would choke a low-end Android
 * grid) and copied into the app's document folder, so they survive the
 * picker's cache being cleared. ARASAAC pictograms are downloaded once so
 * boards work offline.
 *
 * Stored refs are relative (`local:symbols/<id>.jpg`) because the absolute
 * document path on iOS can change between app updates.
 */
import { Directory, File, Paths } from 'expo-file-system';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import type { BoardSymbol } from '../data/models';
import { pictogramUrl } from './arasaac';
import { newId } from './ids';
import { MAX_PHOTO_PX, resizeFor } from './imageSize';

const LOCAL = 'local:';

function folder(name: string): Directory {
  const dir = new Directory(Paths.document, name);
  if (!dir.exists) dir.create({ intermediates: true, idempotent: true });
  return dir;
}

/** Shrink a picked photo, keep a private copy, and return the ref to store. */
export async function savePickedImage(uri: string, width: number, height: number): Promise<string> {
  const ctx = ImageManipulator.manipulate(uri);
  const size = resizeFor(width, height, MAX_PHOTO_PX);
  if (size) ctx.resize(size);
  const rendered = await ctx.renderAsync();
  const saved = await rendered.saveAsync({ format: SaveFormat.JPEG, compress: 0.75 });
  const name = `${newId()}.jpg`;
  await new File(saved.uri).move(new File(folder('symbols'), name));
  return `${LOCAL}symbols/${name}`;
}

/** Remove a photo this app saved. Safe to call with any ref. */
export function deleteSavedImage(ref: string | null): void {
  if (!ref?.startsWith(LOCAL)) return;
  try {
    const file = new File(Paths.document, ref.slice(LOCAL.length));
    if (file.exists) file.delete();
  } catch {
    // Best effort: a stray file is harmless.
  }
}

const cached = new Set<string>();

function pictogramFile(id: string): File {
  return new File(folder('arasaac'), `${id}.png`);
}

/** Download a pictogram for offline use. Never throws. */
export async function cachePictogram(id: string | number): Promise<void> {
  const key = String(id);
  try {
    const file = pictogramFile(key);
    if (!file.exists) await File.downloadFileAsync(pictogramUrl(key), file);
    cached.add(key);
  } catch {
    // Offline: the remote URL (with expo-image's disk cache) is the fallback.
  }
}

/** Something an <Image> can show for a symbol, or null for a text-only tile. */
export function imageUriFor(s: Pick<BoardSymbol, 'imageSource' | 'imageRef'>): string | null {
  if (!s.imageRef || s.imageSource === 'none') return null;
  if (s.imageSource === 'arasaac') {
    const id = s.imageRef;
    if (cached.has(id)) return pictogramFile(id).uri;
    if (pictogramFile(id).exists) {
      cached.add(id);
      return pictogramFile(id).uri;
    }
    void cachePictogram(id);
    return pictogramUrl(id);
  }
  if (s.imageRef.startsWith(LOCAL))
    return new File(Paths.document, s.imageRef.slice(LOCAL.length)).uri;
  return s.imageRef;
}

/** The bytes of a photo this app saved, for uploading. */
export async function readImageBytes(ref: string): Promise<Uint8Array> {
  if (!ref.startsWith(LOCAL)) throw new Error('Not a saved photo');
  return new File(Paths.document, ref.slice(LOCAL.length)).bytes();
}

/** Save a photo downloaded from the backend and return its ref. */
export async function saveImageBytes(bytes: Uint8Array): Promise<string> {
  const name = `${newId()}.jpg`;
  await new File(folder('symbols'), name).write(bytes);
  return `${LOCAL}symbols/${name}`;
}
