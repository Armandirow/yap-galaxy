import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { PlayerId, World } from '../shared/types.ts';

export interface Db {
  /** Null when there is no such room; 'broken' when its row cannot be used and must be left alone. */
  load(code: string): World | 'broken' | null;
  save(code: string, world: World, board: string): void;
  findPlayer(tokenHash: string, code: string): PlayerId | null;
  addPlayer(tokenHash: string, code: string, id: PlayerId): void;
  /** The scoreboard row kept beside each room. */
  boards(): { code: string; board: string }[];
  close(): void;
}

const SCHEMA_VERSION = 2;

export function openDb(path: string, now: () => number): Db {
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
  // A backup or a second process may hold the file for a moment; wait rather than fail.
  const db = new DatabaseSync(path, { timeout: 5000 });
  db.exec(`
    PRAGMA journal_mode = WAL;
    CREATE TABLE IF NOT EXISTS rooms(
      code TEXT PRIMARY KEY, schema_version INTEGER, state_json TEXT, board_json TEXT, updated_at INTEGER);
    CREATE TABLE IF NOT EXISTS players(
      token_hash TEXT, room_code TEXT, player_id TEXT, PRIMARY KEY(token_hash, room_code));
  `);
  const select = db.prepare('SELECT schema_version, state_json FROM rooms WHERE code = ?');
  const upsert = db.prepare(`
    INSERT INTO rooms VALUES(?, ?, ?, ?, ?) ON CONFLICT(code) DO UPDATE SET
      schema_version = excluded.schema_version, state_json = excluded.state_json,
      board_json = excluded.board_json, updated_at = excluded.updated_at`);
  const player = db.prepare('SELECT player_id FROM players WHERE token_hash = ? AND room_code = ?');
  const insert = db.prepare('INSERT OR REPLACE INTO players VALUES(?, ?, ?)');
  const boards = db.prepare('SELECT code, board_json AS board FROM rooms');

  return {
    load(code) {
      const row = select.get(code) as { schema_version: number; state_json: string } | undefined;
      if (!row) return null;
      try {
        if (row.schema_version !== SCHEMA_VERSION) throw new Error(`schema version ${row.schema_version}`);
        const world = JSON.parse(row.state_json) as World;
        if (world?.schemaVersion !== SCHEMA_VERSION) throw new Error('not a world');
        return world;
      } catch (error) {
        console.error(`room ${code} cannot be loaded and is left untouched:`, (error as Error).message);
        return 'broken';
      }
    },
    save(code, world, board) {
      upsert.run(code, world.schemaVersion, JSON.stringify(world), board, now());
    },
    findPlayer(tokenHash, code) {
      return (player.get(tokenHash, code) as { player_id: string } | undefined)?.player_id ?? null;
    },
    addPlayer(tokenHash, code, id) {
      insert.run(tokenHash, code, id);
    },
    boards: () => boards.all() as { code: string; board: string }[],
    close: () => db.close(),
  };
}
