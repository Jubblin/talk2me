import type { BoardSymbol } from './models';
import { normaliseUrl } from '../lib/links';

export interface PressEffects {
  speak(text: string): void;
  /** Record the press; must not throw synchronously. Errors are reported, not raised. */
  log(symbol: BoardSymbol): Promise<unknown>;
  goToBoard(boardId: string): void;
  openUrl(url: string): void;
  onError?(error: unknown): void;
}

export type PressOutcome = 'spoke' | 'navigated' | 'opened' | 'ignored';

/** What a symbol says out loud: its speech text, or its label. */
export const spokenTextOf = (s: Pick<BoardSymbol, 'speechText' | 'label'>) =>
  (s.speechText ?? '').trim() || s.label.trim();

/**
 * Handle a press on a symbol. Speech starts first so the user hears it
 * immediately; logging runs in the background and never blocks or breaks
 * speech; navigation and links happen after.
 */
export function pressSymbol(symbol: BoardSymbol, fx: PressEffects): PressOutcome {
  const text = spokenTextOf(symbol);
  if (text) fx.speak(text);
  fx.log(symbol).catch((e) => fx.onError?.(e));

  if (symbol.action === 'navigate' && symbol.targetBoardId) {
    fx.goToBoard(symbol.targetBoardId);
    return 'navigated';
  }
  if (symbol.action === 'open_url' && symbol.targetUrl) {
    const url = normaliseUrl(symbol.targetUrl);
    if (url) {
      fx.openUrl(url);
      return 'opened';
    }
  }
  return text ? 'spoke' : 'ignored';
}

/**
 * Drop presses that come too soon after the previous one, so a shaky or
 * repeated touch does not speak twice.
 */
export function createTapGate(clock: () => number = Date.now) {
  let last = -Infinity;
  return (delayMs: number): boolean => {
    const t = clock();
    if (t - last < delayMs) return false;
    last = t;
    return true;
  };
}
