/**
 * Open a link in a new tab so the board stays open behind it. (expo-linking
 * on web navigates the current tab, which would close the user's board.)
 */
export async function openLink(url: string): Promise<boolean> {
  const win = globalThis.open?.(url, '_blank', 'noopener,noreferrer');
  // With noopener, browsers return null even on success, so only a throw means failure.
  return win !== undefined;
}
