import type { Db } from './types';
import { migrations } from './schema';

/** Apply any migrations newer than the database's user_version. Returns the new version. */
export async function migrate(db: Db, steps: readonly string[] = migrations): Promise<number> {
  const row = await db.first<{ user_version: number }>('PRAGMA user_version');
  let version = row?.user_version ?? 0;
  for (const [i, sql] of steps.entries()) {
    if (i < version) continue;
    await db.transaction(async () => {
      await db.exec(sql);
      await db.exec(`PRAGMA user_version = ${i + 1}`);
    });
    version = i + 1;
  }
  return version;
}
