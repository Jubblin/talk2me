import {
  buildMessages,
  chunk,
  deadTokens,
  isLive,
  LIVE_WINDOW_MS,
} from '../supabase/functions/notify-carers/messages';
import { createLock } from '../src/sync/lock';
import { ago } from '../src/lib/time';

const tap = {
  id: 't1',
  person_id: 'sam',
  spoken_text: 'I want a drink',
  occurred_at: 1_000_000,
  device_id: 'tablet',
};

describe('notify-carers messages', () => {
  const members = [
    { person_id: 'sam', account_id: 'ann', notify: true, notify_preview: true },
    { person_id: 'sam', account_id: 'ben', notify: true, notify_preview: false },
    { person_id: 'sam', account_id: 'cat', notify: false, notify_preview: true },
    { person_id: 'alex', account_id: 'dan', notify: true, notify_preview: true },
  ];
  const tokens = [
    { token: 'ann-phone', account_id: 'ann', device_id: 'ann-phone' },
    // Ann's account is also signed in on Sam's tablet: never alert the device that spoke.
    { token: 'tablet', account_id: 'ann', device_id: 'tablet' },
    { token: 'ben-phone', account_id: 'ben', device_id: 'ben-phone' },
    { token: 'cat-phone', account_id: 'cat', device_id: 'cat-phone' },
    { token: 'dan-phone', account_id: 'dan', device_id: 'dan-phone' },
  ];

  it('alerts each carer device that opted in, except the one that spoke', () => {
    const msgs = buildMessages([tap], members, tokens, { sam: 'Sam' });
    expect(msgs.map((m) => m.to)).toEqual(['ann-phone', 'ben-phone']);
    expect(msgs[0]).toMatchObject({
      title: 'Sam',
      body: '“I want a drink”',
      channelId: 'taps',
      data: { personId: 'sam', tapId: 't1' },
    });
  });

  it('leaves the words out for carers who turned previews off', () => {
    const ben = buildMessages([tap], members, tokens, { sam: 'Sam' }).find(
      (m) => m.to === 'ben-phone',
    );
    expect(ben?.body).not.toContain('drink');
  });

  it('sends a token one alert per tap even if two accounts share it', () => {
    const shared = [
      { token: 'shared', account_id: 'ann', device_id: 'x' },
      { token: 'shared', account_id: 'ben', device_id: 'x' },
    ];
    expect(buildMessages([tap], members, shared, {})).toHaveLength(1);
  });

  it('only treats recent taps as live', () => {
    expect(isLive(tap, tap.occurred_at + 1000)).toBe(true);
    expect(isLive(tap, tap.occurred_at + LIVE_WINDOW_MS + 1)).toBe(false);
  });

  it('chunks and finds dead tokens', () => {
    expect(chunk([1, 2, 3, 4, 5], 2)).toEqual([[1, 2], [3, 4], [5]]);
    expect(
      deadTokens(
        [{ to: 'a' }, { to: 'b' }],
        [{ status: 'ok' }, { status: 'error', details: { error: 'DeviceNotRegistered' } }],
      ),
    ).toEqual(['b']);
  });
});

describe('createLock', () => {
  it('runs tasks one at a time and survives failures', async () => {
    const lock = createLock();
    const order: string[] = [];
    const slow = lock(async () => {
      await new Promise((r) => setTimeout(r, 10));
      order.push('a');
    });
    const failing = lock(async () => {
      order.push('b');
      throw new Error('x');
    });
    const fast = lock(async () => {
      order.push('c');
    });
    await Promise.allSettled([slow, failing, fast]);
    expect(order).toEqual(['a', 'b', 'c']);
    await expect(failing).rejects.toThrow('x');
  });
});

describe('ago', () => {
  it('reads naturally', () => {
    const now = 10_000_000;
    expect(ago(now - 10_000, now)).toBe('just now');
    expect(ago(now - 5 * 60_000, now)).toBe('5 min ago');
    expect(ago(now - 3 * 3_600_000, now)).toBe('3 h ago');
  });
});
