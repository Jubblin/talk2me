import { migrate } from '../src/db/migrate';
import { Store } from '../src/data/store';
import { createTestDb } from './sqljsDb';

/** A migrated in-memory Store with deterministic ids and a controllable clock. */
export async function makeStore() {
  let n = 0;
  let t = 1_000;
  const db = await createTestDb();
  await migrate(db);
  const store = new Store(
    db,
    () => `id-${++n}`,
    () => t,
  );
  return { db, store, tick: (ms = 1) => (t += ms) };
}
