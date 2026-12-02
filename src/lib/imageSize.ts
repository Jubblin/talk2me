export const MAX_PHOTO_PX = 512;
export const MAX_WEB_PHOTO_PX = 384;

/** Resize so the longer side is at most `max`, or null if already small enough. */
export function resizeFor(
  width: number,
  height: number,
  max: number,
): { width: number } | { height: number } | null {
  if (!width || !height || Math.max(width, height) <= max) return null;
  return width >= height ? { width: max } : { height: max };
}
