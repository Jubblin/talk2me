import type { BoardSymbol } from '../src/data/models';
import { createTapGate, pressSymbol, spokenTextOf, type PressEffects } from '../src/data/press';
import { readSettings, defaultSettings } from '../src/data/settings';
import { normaliseUrl } from '../src/lib/links';
import { resizeFor } from '../src/lib/imageSize';
import { effectiveFit } from '../src/lib/imageFit';
import { bestPictogram, pictogramUrl, searchPictograms } from '../src/lib/arasaac';

const symbol = (patch: Partial<BoardSymbol> = {}): BoardSymbol => ({
  id: 's1',
  boardId: 'b1',
  label: 'Drink',
  speechText: null,
  imageSource: 'none',
  imageRef: null,
  imageFit: null,
  action: 'speak',
  targetBoardId: null,
  targetUrl: null,
  position: 0,
  backgroundColor: null,
  createdAt: 0,
  updatedAt: 0,
  deletedAt: null,
  dirty: true,
  serverVersion: null,
  ...patch,
});

function effects() {
  const calls: string[] = [];
  const fx: PressEffects = {
    speak: (t) => calls.push(`speak:${t}`),
    log: async (s) => calls.push(`log:${s.id}`),
    goToBoard: (id) => calls.push(`board:${id}`),
    openUrl: (u) => calls.push(`url:${u}`),
    onError: (e) => calls.push(`error:${(e as Error).message}`),
  };
  return { fx, calls };
}

describe('pressSymbol', () => {
  it('speaks first, then logs', () => {
    const { fx, calls } = effects();
    expect(pressSymbol(symbol({ speechText: 'I want a drink' }), fx)).toBe('spoke');
    expect(calls).toEqual(['speak:I want a drink', 'log:s1']);
  });

  it('speaks the folder name and opens the board', () => {
    const { fx, calls } = effects();
    const s = symbol({ label: 'Food', action: 'navigate', targetBoardId: 'b2' });
    expect(pressSymbol(s, fx)).toBe('navigated');
    expect(calls).toEqual(['speak:Food', 'log:s1', 'board:b2']);
  });

  it('opens safe links and refuses script links', () => {
    const ok = effects();
    pressSymbol(symbol({ action: 'open_url', targetUrl: 'https://youtube.com' }), ok.fx);
    expect(ok.calls).toContain('url:https://youtube.com');

    const bad = effects();
    const outcome = pressSymbol(
      symbol({ action: 'open_url', targetUrl: 'javascript:alert(1)' }),
      bad.fx,
    );
    expect(outcome).toBe('spoke');
    expect(bad.calls.some((c) => c.startsWith('url:'))).toBe(false);
  });

  it('reports a failed log without throwing or blocking speech', async () => {
    const { fx, calls } = effects();
    fx.log = () => Promise.reject(new Error('disk full'));
    expect(() => pressSymbol(symbol(), fx)).not.toThrow();
    await Promise.resolve();
    await Promise.resolve();
    expect(calls).toEqual(['speak:Drink', 'error:disk full']);
  });

  it('falls back to the label when speech text is blank', () => {
    expect(spokenTextOf({ label: ' Hi ', speechText: '   ' })).toBe('Hi');
  });
});

describe('createTapGate', () => {
  it('drops presses inside the delay', () => {
    let t = 0;
    const gate = createTapGate(() => t);
    expect(gate(400)).toBe(true);
    t = 300;
    expect(gate(400)).toBe(false);
    t = 700;
    expect(gate(400)).toBe(true);
    expect(gate(0)).toBe(true);
  });
});

describe('normaliseUrl', () => {
  it.each([
    ['https://example.com/a?b=1', 'https://example.com/a?b=1'],
    ['  youtube.com/kids ', 'https://youtube.com/kids'],
    ['spotify:playlist:123', 'spotify:playlist:123'],
    ['whatsapp://send?text=hi', 'whatsapp://send?text=hi'],
    ['javascript:alert(1)', null],
    ['JAVASCRIPT:alert(1)', null],
    ['data:text/html,hi', null],
    ['file:///etc/passwd', null],
    ['https://', null],
    ['hello', null],
    ['', null],
  ])('%s → %s', (input, expected) => {
    expect(normaliseUrl(input)).toBe(expected);
  });
});

describe('readSettings', () => {
  it('fills defaults and clamps bad values', () => {
    expect(readSettings(null)).toEqual(defaultSettings);
    expect(
      readSettings({
        settings: { speechRate: 9, tapDelayMs: -5, language: 'not a lang', showLabels: 'yes' },
      }),
    ).toEqual({ ...defaultSettings, speechRate: 2, tapDelayMs: 0 });
    expect(readSettings({ settings: { language: 'en-GB', voiceId: 'v1' } })).toMatchObject({
      language: 'en-GB',
      voiceId: 'v1',
    });
  });
});

describe('resizeFor', () => {
  it('shrinks the longer side only when needed', () => {
    expect(resizeFor(4000, 3000, 512)).toEqual({ width: 512 });
    expect(resizeFor(3000, 4000, 512)).toEqual({ height: 512 });
    expect(resizeFor(400, 300, 512)).toBeNull();
  });
});

describe('ARASAAC', () => {
  const reply = (status: number, body: unknown) => async () => ({
    ok: status < 400,
    status,
    json: async () => body,
  });

  it('builds image URLs', () => {
    expect(pictogramUrl(2248)).toBe('https://static.arasaac.org/pictograms/2248/2248_300.png');
  });

  it('parses search results and treats 404 as no match', async () => {
    const urls: string[] = [];
    const fetcher = async (url: string) => {
      urls.push(url);
      return reply(200, [
        { _id: 5, keywords: [{ keyword: 'drink' }] },
        { _id: 'bad' },
        { _id: 6 },
      ])();
    };
    expect(await searchPictograms('a drink', 'en-GB', fetcher)).toEqual([
      { id: 5, keyword: 'drink' },
      { id: 6, keyword: 'a drink' },
    ]);
    expect(urls[0]).toBe('https://api.arasaac.org/v1/pictograms/en/search/a%20drink');
    expect(await searchPictograms('zzz', 'en', reply(404, {}))).toEqual([]);
    await expect(searchPictograms('x', 'en', reply(500, {}))).rejects.toThrow('500');
  });

  it('bestPictogram never throws', async () => {
    const offline = () => Promise.reject(new Error('offline'));
    expect(await bestPictogram('drink', 'en', offline)).toBeNull();
    expect(await bestPictogram('drink', 'en', reply(200, [{ _id: 9 }]))).toEqual({
      id: 9,
      keyword: 'drink',
    });
  });
});

describe('effectiveFit', () => {
  it('fills the tile with photos and shows symbols whole, unless the carer chose', () => {
    expect(effectiveFit(symbol({ imageSource: 'camera' }))).toBe('cover');
    expect(effectiveFit(symbol({ imageSource: 'library' }))).toBe('cover');
    expect(effectiveFit(symbol({ imageSource: 'arasaac' }))).toBe('contain');
    expect(effectiveFit(symbol({ imageSource: 'camera', imageFit: 'contain' }))).toBe('contain');
    expect(effectiveFit(symbol({ imageSource: 'arasaac', imageFit: 'cover' }))).toBe('cover');
  });
});
