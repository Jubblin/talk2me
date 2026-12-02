import initSqlJs from 'sql.js';
import type { Db, SqlParams } from '../src/db/types';

/** In-memory SQLite for Node tests, behind the same Db interface the app uses. */
export async function createTestDb(): Promise<Db> {
  const SQL = await initSqlJs();
  const raw = new SQL.Database();
  raw.exec('PRAGMA foreign_keys = ON');
  const all = async <T>(sql: string, params: SqlParams = []): Promise<T[]> => {
    const stmt = raw.prepare(sql);
    try {
      stmt.bind(params);
      const rows: T[] = [];
      while (stmt.step()) rows.push(stmt.getAsObject() as T);
      return rows;
    } finally {
      stmt.free();
    }
  };
  return {
    exec: async (sql) => {
      raw.exec(sql);
    },
    run: async (sql, params = []) => {
      raw.run(sql, params);
    },
    all,
    first: async (sql, params) => (await all<never>(sql, params))[0] ?? null,
    transaction: async (task) => {
      raw.exec('BEGIN');
      try {
        await task();
        raw.exec('COMMIT');
      } catch (e) {
        raw.exec('ROLLBACK');
        throw e;
      }
    },
  };
}
