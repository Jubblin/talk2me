/**
 * Minimal database surface the app depends on.
 *
 * It mirrors a subset of expo-sqlite's async API so the real adapter is a thin
 * wrapper, and tests can run against an in-memory SQLite (sql.js) in Node.
 */
export type SqlValue = string | number | null;
export type SqlParams = SqlValue[];

export interface Db {
  /** Run one or more statements with no parameters and no result. */
  exec(sql: string): Promise<void>;
  /** Run a single statement with parameters. */
  run(sql: string, params?: SqlParams): Promise<void>;
  /** Return every row of a query. */
  all<T>(sql: string, params?: SqlParams): Promise<T[]>;
  /** Return the first row of a query, or null. */
  first<T>(sql: string, params?: SqlParams): Promise<T | null>;
  /** Run `task` inside a transaction; roll back if it throws. */
  transaction(task: () => Promise<void>): Promise<void>;
}
