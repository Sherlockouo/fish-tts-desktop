/**
 * DB Client — window.api batch wrappers
 * §11: Renderer never accesses DB directly. All data via IPC batch.
 */

interface BatchQuery {
  type: 'select' | 'run';
  sql: string;
  params: unknown[];
}

interface RunResult {
  changes: number;
  lastInsertRowid: number | bigint;
}

/**
 * §11: Batch IPC wrapper — single round-trip for multiple queries.
 * All DB access goes through this client, which uses window.api (contextBridge).
 */
class DbClient {
  /**
   * §11: Batch — Never N sequential IPC calls. Batch into one round-trip.
   */
  async batch(queries: BatchQuery[]): Promise<unknown[][]> {
    return window.api.dbBatch(queries) as Promise<unknown[][]>;
  }

  /**
   * Single SELECT convenience
   */
  async select<T = unknown>(sql: string, params: unknown[] = []): Promise<T[]> {
    return window.api.dbSelect(sql, params) as Promise<T[]>;
  }

  /**
   * Single INSERT/UPDATE/DELETE convenience
   */
  async run(sql: string, params: unknown[] = []): Promise<RunResult> {
    return window.api.dbRun(sql, params) as Promise<RunResult>;
  }
}

export const dbClient = new DbClient();
