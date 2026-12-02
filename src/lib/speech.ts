import * as Speech from 'expo-speech';
import type { UserSettings } from '../data/settings';

/** Speak now, cutting off anything still being said so taps feel instant. */
export function speak(
  text: string,
  settings: Pick<UserSettings, 'speechRate' | 'voiceId' | 'language'>,
) {
  void Speech.stop();
  Speech.speak(text, {
    language: settings.language,
    rate: settings.speechRate,
    voice: settings.voiceId ?? undefined,
  });
}

export interface VoiceOption {
  id: string;
  name: string;
  language: string;
}

/** Installed voices for a language (e.g. "en" matches en-GB and en-US). */
export async function voicesFor(language: string): Promise<VoiceOption[]> {
  try {
    const all = await Speech.getAvailableVoicesAsync();
    const prefix = language.slice(0, 2).toLowerCase();
    return all
      .filter((v) => v.language.toLowerCase().startsWith(prefix))
      .map((v) => ({ id: v.identifier, name: v.name, language: v.language }))
      .sort((a, b) => a.language.localeCompare(b.language) || a.name.localeCompare(b.name));
  } catch {
    return [];
  }
}
