import { ensureStarterContent, fillMissingPictures } from '../src/data/seed';
import { makeStore } from './helpers';

jest.mock('expo-crypto', () => ({ randomUUID: () => 'unused' }));

describe('starter content', () => {
  it('creates a usable home board once, with folders that link to real boards', async () => {
    const { store } = await makeStore();
    const boards = await ensureStarterContent(store);
    expect(boards).toHaveLength(3);
    expect(await ensureStarterContent(store)).toEqual([]);

    const user = (await store.getActiveUser())!;
    expect(user.homeBoardId).toBe(boards[0]);
    const home = await store.listSymbols(user.homeBoardId!);
    const folders = home.filter((s) => s.action === 'navigate');
    expect(folders.map((f) => f.targetBoardId).sort()).toEqual([boards[1], boards[2]].sort());
    expect(home.map((s) => s.label)).toContain('Help');
  });

  it('fills in pictures for word-only tiles and skips misses', async () => {
    const { store } = await makeStore();
    const [home] = await ensureStarterContent(store);
    const lookup = async (label: string) => (label === 'Yes' ? { id: 1, keyword: 'yes' } : null);
    const cached: number[] = [];
    expect(await fillMissingPictures(store, [home!], lookup, (id) => cached.push(id))).toBe(1);
    const yes = (await store.listSymbols(home!)).find((s) => s.label === 'Yes');
    expect(yes).toMatchObject({ imageSource: 'arasaac', imageRef: '1' });
    expect(cached).toEqual([1]);
    // Already has a picture: not looked up again.
    expect(await fillMissingPictures(store, [home!], lookup)).toBe(0);
  });
});
