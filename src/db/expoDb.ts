import * as SQLite from 'expo-sqlite';
import type { Db } from './types';
import { migrate } from './migrate';

export const DATABASE_NAME = 'talk2me.db';

/** Wrap an expo-sqlite connection in the app's Db interface. */
export function fromExpo(conn: SQLite.SQLiteDatabase): Db {
  return {
    exec: (sql) => conn.execAsync(sql),
    run: async (sql, params = []) => {
      await conn.runAsync(sql, params);
    },
    all: (sql, params = []) => conn.getAllAsync(sql, params),
    first: (sql, params = []) => conn.getFirstAsync(sql, params),
    transaction: (task) => conn.withTransactionAsync(task),
  };
}

/** Open the on-device database (native SQLite, or wasm/OPFS on web) and migrate it. */
export async function openDatabase(name = DATABASE_NAME): Promise<Db> {
  const conn = await SQLite.openDatabaseAsync(name);
  // WAL keeps writes cheap on slow flash storage; foreign keys catch bad references.
  await conn.execAsync('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');
  const db = fromExpo(conn);
  await migrate(db);
  return db;
}
