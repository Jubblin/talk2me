import { migrate } from '../src/db/migrate';
import { migrations } from '../src/db/schema';
import type { Db } from '../src/db/types';
import { Store } from '../src/data/store';
import { createTestDb } from './sqljsDb';

jest.mock('expo-crypto', () => ({ randomUUID: () => 'unused' }));

function setup() {
  let n = 0;
  let t = 1_000;
  const clock = { tick: (ms = 1) => (t += ms) };
  return {
    clock,
    make: async () => {
      const db = await createTestDb();
      await migrate(db);
      return {
        db,
        store: new Store(
          db,
          () => `id-${++n}`,
          () => t,
        ),
      };
    },
  };
}

describe('migrate', () => {
  it('applies every migration once and is idempotent', async () => {
    const db: Db = await createTestDb();
    expect(await migrate(db)).toBe(migrations.length);
    expect(await migrate(db)).toBe(migrations.length);
    const tables = await db.all<{ name: string }>(
      "SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name",
    );
    expect(tables.map((r) => r.name)).toEqual(['boards', 'meta', 'symbols', 'tap_events', 'users']);
  });

  it('rolls back a failing migration and keeps the old version', async () => {
    const db = await createTestDb();
    await expect(migrate(db, ['CREATE TABLE a (x INTEGER);', 'NOT VALID SQL'])).rejects.toThrow();
    const row = await db.first<{ user_version: number }>('PRAGMA user_version');
    expect(row?.user_version).toBe(1);
  });
});

describe('Store', () => {
  it('creates users, boards and symbols marked dirty for sync', async () => {
    const { make } = setup();
    const { store } = await make();
    const user = await store.createUser({ displayName: 'Sam', role: 'communicator' });
    const board = await store.createBoard({ ownerUserId: user.id, name: 'Home' });
    await store.setHomeBoard(user.id, board.id);
    await store.createSymbol({ boardId: board.id, label: 'Drink', position: 1 });
    await store.createSymbol({ boardId: board.id, label: 'Hello', position: 0 });

    expect((await store.getUser(user.id))?.homeBoardId).toBe(board.id);
    expect((await store.listSymbols(board.id)).map((s) => s.label)).toEqual(['Hello', 'Drink']);
    expect(board).toMatchObject({ dirty: true, serverVersion: null, deletedAt: null, columns: 4 });
    expect(await store.dirtyRows('symbols')).toHaveLength(2);
  });

  it('rejects symbols on a board that does not exist', async () => {
    const { make } = setup();
    const { store } = await make();
    await expect(store.createSymbol({ boardId: 'missing', label: 'x' })).rejects.toThrow();
  });

  it('soft-deletes so the deletion can sync', async () => {
    const { make, clock } = setup();
    const { store } = await make();
    const user = await store.createUser({ displayName: 'Sam', role: 'communicator' });
    const board = await store.createBoard({ ownerUserId: user.id, name: 'Food' });
    clock.tick();
    await store.softDelete('boards', board.id);
    expect(await store.listBoards(user.id)).toEqual([]);
    const tomb = await store.getBoard(board.id);
    expect(tomb?.deletedAt).not.toBeNull();
    expect(tomb?.dirty).toBe(true);
  });

  it('keeps a row dirty if it changed while a push was in flight', async () => {
    const { make, clock } = setup();
    const { store } = await make();
    const user = await store.createUser({ displayName: 'Sam', role: 'communicator' });
    const pushedAt = user.updatedAt;
    clock.tick();
    await store.setHomeBoard(user.id, 'b1');
    await store.markSynced('users', user.id, 7, pushedAt);
    expect((await store.getUser(user.id))?.dirty).toBe(true);

    const latest = (await store.getUser(user.id))!;
    await store.markSynced('users', user.id, 8, latest.updatedAt);
    expect(await store.getUser(user.id)).toMatchObject({ dirty: false, serverVersion: 8 });
  });

  it('logs taps with spoken text and a stable device id, and tracks sync', async () => {
    const { make, clock } = setup();
    const { store } = await make();
    const user = await store.createUser({ displayName: 'Sam', role: 'communicator' });
    const board = await store.createBoard({ ownerUserId: user.id, name: 'Home' });
    const drink = await store.createSymbol({
      boardId: board.id,
      label: 'Drink',
      speechText: 'I would like a drink',
    });
    const hi = await store.createSymbol({ boardId: board.id, label: 'Hello' });

    const a = await store.logTap(user.id, drink);
    clock.tick();
    const b = await store.logTap(user.id, hi);

    expect(a.spokenText).toBe('I would like a drink');
    expect(b.spokenText).toBe('Hello');
    expect(a.deviceId).toBe(b.deviceId);
    expect((await store.listTaps(user.id)).map((e) => e.id)).toEqual([b.id, a.id]);

    expect((await store.unsyncedTaps()).map((e) => e.id)).toEqual([a.id, b.id]);
    await store.markTapsSynced([a.id]);
    expect((await store.unsyncedTaps()).map((e) => e.id)).toEqual([b.id]);
  });
});
