/**
 * Pure logic for the notify-carers function, kept free of Deno and network
 * code so it can be unit tested with the app's Jest setup.
 */

export interface TapRow {
  id: string;
  person_id: string;
  spoken_text: string;
  occurred_at: number;
  device_id: string;
}

export interface MemberRow {
  person_id: string;
  account_id: string;
  notify: boolean;
  notify_preview: boolean;
}

export interface TokenRow {
  token: string;
  account_id: string;
  device_id: string;
}

export interface ExpoMessage {
  to: string;
  title: string;
  body: string;
  sound: 'default';
  priority: 'high';
  /** Android channel created by the app for tap alerts. */
  channelId: 'taps';
  /** Groups a person's alerts together on iOS. */
  threadId?: string;
  data: { personId: string; tapId: string };
}

/** Presses older than this are history being synced after a time offline, not live alerts. */
export const LIVE_WINDOW_MS = 2 * 60 * 1000;

export function isLive(tap: Pick<TapRow, 'occurred_at'>, nowMs: number): boolean {
  return nowMs - tap.occurred_at <= LIVE_WINDOW_MS && tap.occurred_at - nowMs <= LIVE_WINDOW_MS;
}

/**
 * One push message per tap for every device of every carer who wants alerts,
 * except the device the tap came from. Words are left out for carers who
 * turned previews off, because lock screens can be seen by anyone nearby.
 */
export function buildMessages(
  taps: TapRow[],
  members: MemberRow[],
  tokens: TokenRow[],
  names: Record<string, string>,
): ExpoMessage[] {
  const out: ExpoMessage[] = [];
  for (const tap of taps) {
    const name = names[tap.person_id] || 'Someone';
    for (const m of members) {
      if (m.person_id !== tap.person_id || !m.notify) continue;
      for (const t of tokens) {
        if (t.account_id !== m.account_id || t.device_id === tap.device_id) continue;
        out.push({
          to: t.token,
          title: name,
          body: m.notify_preview
            ? `“${tap.spoken_text}”`
            : 'Pressed a picture. Open Talk2Me to see.',
          sound: 'default',
          priority: 'high',
          channelId: 'taps',
          threadId: tap.person_id,
          data: { personId: tap.person_id, tapId: tap.id },
        });
      }
    }
  }
  // One device can be registered under two carers' accounts only if both
  // signed in on it; never alert the same token twice for one tap.
  const seen = new Set<string>();
  return out.filter((m) => {
    const key = `${m.to}|${m.data.tapId}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

export function chunk<T>(items: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

/** Tokens Expo says are no longer registered, to delete. */
export function deadTokens(
  sent: Pick<ExpoMessage, 'to'>[],
  tickets: { status: string; details?: { error?: string } }[],
): string[] {
  return tickets.flatMap((t, i) =>
    t.status === 'error' && t.details?.error === 'DeviceNotRegistered' && sent[i]
      ? [sent[i].to]
      : [],
  );
}
