import * as Linking from 'expo-linking';

/** Open a website or another app. Resolves false if nothing could handle it. */
export async function openLink(url: string): Promise<boolean> {
  try {
    await Linking.openURL(url);
    return true;
  } catch {
    return false;
  }
}
