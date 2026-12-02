import { migrate } from '../src/db/migrate';
import { Store } from '../src/data/store';
import { SyncEngine, TAP_HISTORY_MS } from '../src/sync/engine';
import { createTestDb } from './sqljsDb';
import { FakeServer, memoryImages } from './fakeRemote';
import type { RemoteSymbol } from '../src/sync/types';

jest.mock('expo-crypto', () => ({ randomUUID: () => 'unused' }));

const ANN = 'account-ann';
const BEN = 'account-ben';

/** One shared clock for every device, starting at a realistic time. */
let t = Date.UTC(2026, 11, 2, 9);
const clock = () => t;
const tick = (ms = 1000) => (t += ms);

async function device(server: FakeServer, name: string, account: string | null) {
  let n = 0;
  const id = () => `${name}-${++n}`;
  const db = await createTestDb();
  await migrate(db);
  const store = new Store(db, id, clock);
  const remote = server.client(account);
  const images = memoryImages();
  const engine = new SyncEngine(db, store, remote, images.io, clock, id);
  if (account) await engine.adopt(account, true);
  return { db, store, remote, images, engine };
}

async function seedPerson(store: Store, name = 'Sam') {
  const person = await store.createUser({ displayName: name, role: 'communicator' });
  const board = await store.createBoard({ ownerUserId: person.id, name: 'Home' });
  await store.setHomeBoard(person.id, board.id);
  const drink = await store.addSymbol({
    boardId: board.id,
    label: 'Drink',
    speechText: 'I want a drink',
  });
  const help = await store.addSymbol({ boardId: board.id, label: 'Help' });
  return { person, board, drink, help };
}

const ok = (report: { errors: string[] }) => expect(report.errors).toEqual([]);

describe('SyncEngine', () => {
  it('copies a person, boards and symbols to another device on the same account', async () => {
    const server = new FakeServer();
    const a = await device(server, 'a', ANN);
    const b = await device(server, 'b', ANN);
    const { person, board } = await seedPerson(a.store);

    const pushed = await a.engine.sync();
    ok(pushed);
    expect(pushed.pushed).toBe(4);
    expect(await a.store.dirtyRows('symbols')).toHaveLength(0);
    expect(server.members.get(person.id)?.get(ANN)).toBe('admin');

    ok(await b.engine.sync());
    const copy = await b.store.getUser(person.id);
    expect(copy).toMatchObject({ displayName: 'Sam', homeBoardId: board.id, dirty: false });
    expect((await b.store.listSymbols(board.id)).map((s) => s.label)).toEqual(['Drink', 'Help']);
    expect(await b.store.dirtyRows('boards')).toHaveLength(0);
  });

  it('syncs edits and deletes both ways, and a second run moves nothing', async () => {
    const server = new FakeServer();
    const a = await device(server, 'a', ANN);
    const b = await device(server, 'b', ANN);
    const { board, drink, help } = await seedPerson(a.store);
    await a.engine.sync();
    await b.engine.sync();

    tick();
    await b.store.updateSymbol(drink.id, { label: 'Water' });
    await b.store.softDelete('symbols', help.id);
    ok(await b.engine.sync());
    ok(await a.engine.sync());
    expect((await a.store.listSymbols(board.id)).map((s) => s.label)).toEqual(['Water']);

    const again = await a.engine.sync();
    ok(again);
    expect(again.pushed).toBe(0);
    expect(again.pulled).toBe(0);
  });

  it('syncs a board grid layout and a photo fit to other devices', async () => {
    const server = new FakeServer();
    const a = await device(server, 'a', ANN);
    const b = await device(server, 'b', ANN);
    const { board, drink } = await seedPerson(a.store);
    await a.engine.sync();
    await b.engine.sync();
    expect(await b.store.getBoard(board.id)).toMatchObject({ rows: null, spacing: 'medium' });

    tick();
    await a.store.updateBoard(board.id, { columns: 3, rows: 3, spacing: 'large' });
    await a.store.updateSymbol(drink.id, { imageFit: 'contain' });
    ok(await a.engine.sync());
    ok(await b.engine.sync());
    expect(await b.store.getBoard(board.id)).toMatchObject({
      columns: 3,
      rows: 3,
      spacing: 'large',
    });
    expect((await b.store.getSymbol(drink.id))?.imageFit).toBe('contain');
  });

  it('resolves an offline conflict by keeping the later edit everywhere', async () => {
    const server = new FakeServer();
    const a = await device(server, 'a', ANN);
    const b = await device(server, 'b', ANN);
    const { board, drink } = await seedPerson(a.store);
    await a.engine.sync();
    await b.engine.sync();

    tick();
    await a.store.updateSymbol(drink.id, { label: 'Juice' }); // earlier edit
    tick();
    await b.store.updateSymbol(drink.id, { label: 'Tea' }); // later edit
    ok(await b.engine.sync());
    // A's older edit is refused by the server, stays dirty, then is replaced on pull.
    ok(await a.engine.sync());
    expect((await a.store.getSymbol(drink.id))?.label).toBe('Tea');
    expect((await a.store.getSymbol(drink.id))?.dirty).toBe(false);
    ok(await b.engine.sync());
    expect((await b.store.listSymbols(board.id))[0]?.label).toBe('Tea');
  });

  it('keeps a newer local edit when an older server change arrives', async () => {
    const server = new FakeServer();
    const a = await device(server, 'a', ANN);
    const b = await device(server, 'b', ANN);
    const { drink } = await seedPerson(a.store);
    await a.engine.sync();
    await b.engine.sync();

    tick();
    await a.store.updateSymbol(drink.id, { label: 'Juice' });
    await a.engine.sync();
    tick();
    await b.store.updateSymbol(drink.id, { label: 'Tea' });
    // B pulls A's older change after its own newer edit: B's edit must survive.
    server.offline = false;
    ok(await b.engine.sync());
    expect((await b.store.getSymbol(drink.id))?.label).toBe('Tea');
    ok(await a.engine.sync());
    expect((await a.store.getSymbol(drink.id))?.label).toBe('Tea');
  });

  it('uploads a photo once and downloads it on other devices', async () => {
    const server = new FakeServer();
    const a = await device(server, 'a', ANN);
    const b = await device(server, 'b', ANN);
    const { person, drink } = await seedPerson(a.store);
    a.images.files.set('local:symbols/cup.jpg', new Uint8Array([1, 2, 3]));
    await a.store.updateSymbol(drink.id, {
      imageSource: 'camera',
      imageRef: 'local:symbols/cup.jpg',
    });

    ok(await a.engine.sync());
    expect(server.uploads).toBe(1);
    const path = [...server.files.keys()][0]!;
    expect(path.startsWith(`${person.id}/`)).toBe(true);
    expect((server.tables.symbols.get(drink.id) as RemoteSymbol | undefined)?.image_ref).toBe(
      `storage:${path}`,
    );
    // The device that took the photo keeps its own file.
    expect((await a.store.getSymbol(drink.id))?.imageRef).toBe('local:symbols/cup.jpg');

    const report = await b.engine.sync();
    ok(report);
    expect(report.images).toBe(1);
    const ref = (await b.store.getSymbol(drink.id))!.imageRef!;
    expect(b.images.files.get(ref)).toEqual(new Uint8Array([1, 2, 3]));

    // Nothing moves again, on either device.
    ok(await a.engine.sync());
    ok(await b.engine.sync());
    expect(server.uploads).toBe(1);
    expect(server.downloads).toBe(1);
    expect((await a.store.getSymbol(drink.id))?.imageRef).toBe('local:symbols/cup.jpg');

    // Changing the photo uploads a new file.
    tick();
    b.images.files.set('mem:new', new Uint8Array([9]));
    await b.store.updateSymbol(drink.id, { imageRef: 'mem:new' });
    ok(await b.engine.sync());
    expect(server.uploads).toBe(2);
    ok(await a.engine.sync());
    const aRef = (await a.store.getSymbol(drink.id))!.imageRef!;
    expect(a.images.files.get(aRef)).toEqual(new Uint8Array([9]));
  });

  it('leaves a symbol dirty when its photo cannot be uploaded, and finishes later', async () => {
    const server = new FakeServer();
    const a = await device(server, 'a', ANN);
    const { drink } = await seedPerson(a.store);
    await a.store.updateSymbol(drink.id, { imageSource: 'library', imageRef: 'missing.jpg' });
    const report = await a.engine.sync();
    expect(report.errors.some((e) => e.startsWith('photo'))).toBe(true);
    expect((await a.store.getSymbol(drink.id))?.dirty).toBe(true);
    a.images.files.set('missing.jpg', new Uint8Array([7]));
    ok(await a.engine.sync());
    expect((await a.store.getSymbol(drink.id))?.dirty).toBe(false);
  });

  it('uploads taps, alerts carers only for live ones, and shares history', async () => {
    const server = new FakeServer();
    const a = await device(server, 'a', ANN);
    const { person, drink, help } = await seedPerson(a.store);
    await a.engine.sync();

    await a.store.logTap(person.id, help); // old press, made offline
    tick(10 * 60 * 1000);
    const live = await a.store.logTap(person.id, drink);
    expect(await a.engine.pushTaps()).toBe(2);
    expect(server.notified).toEqual([live.id]);
    expect(await a.store.unsyncedTaps()).toHaveLength(0);
    expect(server.taps.get(live.id)?.spoken_text).toBe('I want a drink');

    // A carer's phone on the same account sees the history.
    const phone = await device(server, 'phone', ANN);
    ok(await phone.engine.sync());
    expect((await phone.store.listTaps(person.id)).map((x) => x.spokenText)).toEqual([
      'I want a drink',
      'Help',
    ]);
  });

  it('does not upload taps for a person that has not reached the server yet', async () => {
    const server = new FakeServer();
    const a = await device(server, 'a', ANN);
    const { person, drink } = await seedPerson(a.store);
    await a.store.logTap(person.id, drink);
    expect(await a.engine.pushTaps()).toBe(0);
    ok(await a.engine.sync()); // pushes the person, then the tap
    expect(server.taps.size).toBe(1);
  });

  it('gives a newly invited carer the full history, and removes it when they leave', async () => {
    const server = new FakeServer();
    const a = await device(server, 'a', ANN);
    const ben = await device(server, 'ben', BEN);
    const { person, board, drink } = await seedPerson(a.store);
    await a.store.logTap(person.id, drink);
    await a.engine.sync();

    // Ben has his own person and has synced before being linked to Sam.
    await seedPerson(ben.store, 'Alex');
    ok(await ben.engine.sync());
    tick(TAP_HISTORY_MS / 2);
    // Unrelated activity moves the cursors past Sam's old rows.
    ok(await ben.engine.sync());
    expect(await ben.store.getUser(person.id)).toBeNull();

    server.addMember(person.id, BEN);
    ok(await ben.engine.sync());
    expect((await ben.store.getUser(person.id))?.displayName).toBe('Sam');
    expect(await ben.store.listSymbols(board.id)).toHaveLength(2);
    expect(await ben.store.listTaps(person.id)).toHaveLength(1);

    server.removeMember(person.id, BEN);
    ok(await ben.engine.sync());
    expect(await ben.store.getUser(person.id)).toBeNull();
    expect(await ben.store.listTaps(person.id)).toHaveLength(0);
    expect((await ben.store.listUsers()).map((u) => u.displayName)).toEqual(['Alex']);
  });

  it('cannot write to a person it is not a carer for', async () => {
    const server = new FakeServer();
    const a = await device(server, 'a', ANN);
    const ben = await device(server, 'ben', BEN);
    const { person, drink } = await seedPerson(a.store);
    await a.engine.sync();
    server.addMember(person.id, BEN);
    await ben.engine.sync();
    server.removeMember(person.id, BEN);
    // Ben edits offline after losing access: the edit is refused and the person removed.
    tick();
    await ben.store.updateSymbol(drink.id, { label: 'Hacked' });
    const report = await ben.engine.sync();
    expect(report.errors.some((e) => e.includes('row-level security'))).toBe(true);
    expect((server.tables.symbols.get(drink.id) as RemoteSymbol | undefined)?.label).toBe('Drink');
    expect(await ben.store.getUser(person.id)).toBeNull();
  });

  it('keeps working offline and catches up when back online', async () => {
    const server = new FakeServer();
    const a = await device(server, 'a', ANN);
    const { board } = await seedPerson(a.store);
    server.offline = true;
    const report = await a.engine.sync();
    expect(report.errors.length).toBeGreaterThan(0);
    expect(await a.engine.lastSyncedAt()).toBeNull();
    await a.store.addSymbol({ boardId: board.id, label: 'Outside' });
    expect(await a.store.listSymbols(board.id)).toHaveLength(3);

    server.offline = false;
    ok(await a.engine.sync());
    expect(server.tables.symbols.size).toBe(3);
    expect(await a.engine.lastSyncedAt()).toBe(t);
  });

  it('asks before uploading people already on a device, and can remove them instead', async () => {
    const server = new FakeServer();
    const a = await device(server, 'a', null);
    await seedPerson(a.store);
    expect(await a.engine.adoptState(ANN)).toEqual({ kind: 'first', localPeople: 1 });
    expect((await a.engine.sync()).errors).toEqual(['not-ready']);

    await a.engine.adopt(ANN, false);
    expect(await a.store.listUsers()).toHaveLength(0);
    expect(await a.engine.adoptState(ANN)).toEqual({ kind: 'ready' });
    expect(await a.engine.adoptState(BEN)).toEqual({ kind: 'other-account' });
  });

  it('forgets everything on sign-out but keeps the device id', async () => {
    const server = new FakeServer();
    const a = await device(server, 'a', ANN);
    const deviceId = await a.store.deviceId();
    await seedPerson(a.store);
    await a.engine.sync();
    await a.engine.forget();
    expect(await a.store.listUsers()).toHaveLength(0);
    expect(await a.store.getMeta('sync:account')).toBeNull();
    expect(await a.store.getMeta('device_id')).toBe(deviceId);
  });

  it('pages through large pulls', async () => {
    const server = new FakeServer();
    const a = await device(server, 'a', ANN);
    const { board } = await seedPerson(a.store);
    for (let i = 0; i < 1200; i++) await a.store.addSymbol({ boardId: board.id, label: `W${i}` });
    ok(await a.engine.sync());
    const b = await device(server, 'b', ANN);
    ok(await b.engine.sync());
    expect(await b.store.listSymbols(board.id)).toHaveLength(1202);
  });
});
