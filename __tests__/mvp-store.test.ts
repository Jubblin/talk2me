import { makeStore } from './helpers';

jest.mock('expo-crypto', () => ({ randomUUID: () => 'unused' }));

async function boardWith(labels: string[]) {
  const ctx = await makeStore();
  const user = await ctx.store.createUser({ displayName: 'Sam', role: 'communicator' });
  const board = await ctx.store.createBoard({ ownerUserId: user.id, name: 'Home' });
  const symbols = [];
  for (const label of labels) symbols.push(await ctx.store.addSymbol({ boardId: board.id, label }));
  return { ...ctx, user, board, symbols };
}

const labels = async (store: Awaited<ReturnType<typeof boardWith>>['store'], boardId: string) =>
  (await store.listSymbols(boardId)).map((s) => s.label);

describe('Store (MVP editing)', () => {
  it('appends new symbols after the last one', async () => {
    const { store, board, symbols } = await boardWith(['A', 'B', 'C']);
    expect(symbols.map((s) => s.position)).toEqual([0, 1, 2]);
    await store.softDelete('symbols', symbols[2]!.id);
    const d = await store.addSymbol({ boardId: board.id, label: 'D' });
    expect(d.position).toBe(2);
  });

  it('updates only the fields given and marks the row dirty', async () => {
    const { store, symbols, tick } = await boardWith(['Drink']);
    const before = symbols[0]!;
    await store.markSynced('symbols', before.id, 1, before.updatedAt);
    tick();
    await store.updateSymbol(before.id, {
      speechText: 'I want a drink',
      imageSource: 'arasaac',
      imageRef: '2248',
    });
    const after = (await store.getSymbol(before.id))!;
    expect(after).toMatchObject({
      label: 'Drink',
      speechText: 'I want a drink',
      imageSource: 'arasaac',
      imageRef: '2248',
      dirty: true,
    });
    expect(after.updatedAt).toBeGreaterThan(before.updatedAt);
  });

  it('moves symbols and keeps positions contiguous', async () => {
    const { store, board, symbols } = await boardWith(['A', 'B', 'C', 'D']);
    await store.moveSymbol(symbols[3]!.id, -1);
    expect(await labels(store, board.id)).toEqual(['A', 'B', 'D', 'C']);
    await store.moveSymbol(symbols[0]!.id, -1); // already first: no-op
    await store.moveSymbol(symbols[0]!.id, 1);
    expect(await labels(store, board.id)).toEqual(['B', 'A', 'D', 'C']);
    expect((await store.listSymbols(board.id)).map((s) => s.position)).toEqual([0, 1, 2, 3]);
  });

  it('deleting a board removes its symbols, unlinks folders and clears the home board', async () => {
    const { store, user, board } = await boardWith(['Yes']);
    const food = await store.createBoard({ ownerUserId: user.id, name: 'Food' });
    await store.addSymbol({ boardId: food.id, label: 'Apple' });
    const link = await store.addSymbol({
      boardId: board.id,
      label: 'Food',
      action: 'navigate',
      targetBoardId: food.id,
    });
    await store.setHomeBoard(user.id, food.id);

    await store.deleteBoard(food.id);

    expect(await store.listBoards(user.id)).toHaveLength(1);
    expect(await store.listSymbols(food.id)).toEqual([]);
    expect(await store.getSymbol(link.id)).toMatchObject({ action: 'speak', targetBoardId: null });
    expect((await store.getUser(user.id))?.homeBoardId).toBeNull();
  });

  it('updates board name and clamps columns', async () => {
    const { store, board } = await boardWith([]);
    await store.updateBoard(board.id, { name: 'Main', columns: 40 });
    expect(await store.getBoard(board.id)).toMatchObject({ name: 'Main', columns: 12 });
  });

  it('stores a board grid layout and marks it for sync', async () => {
    const { store, board } = await boardWith([]);
    expect(board).toMatchObject({ rows: null, spacing: 'medium' });
    await store.updateBoard(board.id, { columns: 2, rows: 2, spacing: 'large' });
    expect(await store.getBoard(board.id)).toMatchObject({
      columns: 2,
      rows: 2,
      spacing: 'large',
      dirty: true,
    });
    await store.updateBoard(board.id, { rows: null });
    expect((await store.getBoard(board.id))?.rows).toBeNull();
    await store.updateBoard(board.id, { rows: 99 });
    expect((await store.getBoard(board.id))?.rows).toBe(12);
  });

  it('stores how a photo fills its tile', async () => {
    const { store, board } = await boardWith([]);
    const s = await store.addSymbol({
      boardId: board.id,
      label: 'Mum',
      imageSource: 'camera',
      imageRef: 'local:symbols/mum.jpg',
    });
    expect(s.imageFit).toBeNull();
    await store.updateSymbol(s.id, { imageFit: 'contain' });
    expect((await store.getSymbol(s.id))?.imageFit).toBe('contain');
  });

  it('remembers the active user and falls back to a communicator', async () => {
    const { store, user } = await boardWith([]);
    expect((await store.getActiveUser())?.id).toBe(user.id);
    const other = await store.createUser({ displayName: 'Alex', role: 'communicator' });
    await store.setActiveUser(other.id);
    expect((await store.getActiveUser())?.id).toBe(other.id);
    await store.softDelete('users', other.id);
    expect((await store.getActiveUser())?.id).toBe(user.id);
  });

  it('stores user settings as JSON', async () => {
    const { store, user } = await boardWith([]);
    await store.updateUser(user.id, { displayName: 'Sammy', settings: { speechRate: 0.7 } });
    expect(await store.getUser(user.id)).toMatchObject({
      displayName: 'Sammy',
      settings: { speechRate: 0.7 },
    });
  });

  it('summarises usage from the tap log', async () => {
    const { store, user, symbols, tick } = await boardWith(['Yes', 'No']);
    await store.logTap(user.id, symbols[0]!);
    tick(10);
    await store.logTap(user.id, symbols[1]!);
    tick(10);
    await store.logTap(user.id, symbols[1]!);
    const usage = await store.symbolUsage(user.id, 0);
    expect(usage.map((u) => [u.spokenText, u.count])).toEqual([
      ['No', 2],
      ['Yes', 1],
    ]);
    expect(await store.symbolUsage(user.id, 1_000_000)).toEqual([]);
  });
});
