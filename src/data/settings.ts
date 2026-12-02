import type { User } from './models';

/** Per-communicator preferences, stored in users.settings_json. */
export interface UserSettings {
  /** Speech rate, 1 is normal. */
  speechRate: number;
  /** Platform voice identifier; null uses the system default. */
  voiceId: string | null;
  /** BCP-47 language for speech and picture search. */
  language: string;
  /** Show the word under each picture. */
  showLabels: boolean;
  /** Ignore repeat presses within this many ms (helps with tremor). */
  tapDelayMs: number;
}

export const defaultSettings: UserSettings = {
  speechRate: 1,
  voiceId: null,
  language: 'en',
  showLabels: true,
  tapDelayMs: 400,
};

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));

/** Read settings with defaults, ignoring malformed or out-of-range values. */
export function readSettings(user: Pick<User, 'settings'> | null | undefined): UserSettings {
  const s = (user?.settings ?? {}) as Partial<Record<keyof UserSettings, unknown>>;
  return {
    speechRate:
      typeof s.speechRate === 'number' ? clamp(s.speechRate, 0.5, 2) : defaultSettings.speechRate,
    voiceId: typeof s.voiceId === 'string' && s.voiceId ? s.voiceId : null,
    language:
      typeof s.language === 'string' && /^[a-z]{2,3}(-[A-Za-z0-9]+)*$/.test(s.language)
        ? s.language
        : defaultSettings.language,
    showLabels: typeof s.showLabels === 'boolean' ? s.showLabels : defaultSettings.showLabels,
    tapDelayMs:
      typeof s.tapDelayMs === 'number' ? clamp(s.tapDelayMs, 0, 3000) : defaultSettings.tapDelayMs,
  };
}
