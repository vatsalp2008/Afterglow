// Room snapshots on disk (ADR 0018): one row per room, holding its whole Yjs document as
// an update, and when it last changed. Node's built-in SQLite, so the server needs no
// native module; rooms nobody has changed for the TTL are deleted by `sweep`.

import { DatabaseSync } from 'node:sqlite';

export interface RoomRow {
  state: Uint8Array;
  updatedAt: number;
}

export class RoomStore {
  private readonly db: DatabaseSync;

  /** `path` is a file, or ':memory:' for tests. */
  constructor(path: string) {
    this.db = new DatabaseSync(path);
    this.db.exec(`
      PRAGMA journal_mode = WAL;
      CREATE TABLE IF NOT EXISTS rooms (
        name TEXT PRIMARY KEY,
        state BLOB NOT NULL,
        updated_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS rooms_updated_at ON rooms (updated_at);
    `);
  }

  load(name: string): RoomRow | null {
    const row = this.db.prepare('SELECT state, updated_at FROM rooms WHERE name = ?').get(name) as
      { state: Uint8Array; updated_at: number } | undefined;
    return row ? { state: row.state, updatedAt: row.updated_at } : null;
  }

  save(name: string, state: Uint8Array, now: number): void {
    this.db
      .prepare(
        `INSERT INTO rooms (name, state, updated_at) VALUES (?, ?, ?)
         ON CONFLICT (name) DO UPDATE SET state = excluded.state, updated_at = excluded.updated_at`,
      )
      .run(name, state, now);
  }

  /** Deletes rooms last changed before `now - ttlMs`, except those named in `keep`. Returns how many went. */
  sweep(now: number, ttlMs: number, keep: ReadonlySet<string> = new Set()): number {
    const old = this.db.prepare('SELECT name FROM rooms WHERE updated_at < ?').all(now - ttlMs) as Array<{
      name: string;
    }>;
    const remove = this.db.prepare('DELETE FROM rooms WHERE name = ?');
    let removed = 0;
    for (const { name } of old) {
      if (keep.has(name)) continue;
      remove.run(name);
      removed++;
    }
    return removed;
  }

  count(): number {
    return (this.db.prepare('SELECT COUNT(*) AS n FROM rooms').get() as { n: number }).n;
  }

  close(): void {
    this.db.close();
  }
}
