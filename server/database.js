import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

import { conflict } from './errors.js';

export class ShiftStore {
  constructor(databasePath) {
    if (databasePath !== ':memory:') {
      fs.mkdirSync(path.dirname(path.resolve(databasePath)), { recursive: true });
    }

    this.database = new DatabaseSync(databasePath);
    this.database.exec('PRAGMA foreign_keys = ON');
    this.database.exec('PRAGMA busy_timeout = 5000');
    if (databasePath !== ':memory:') this.database.exec('PRAGMA journal_mode = WAL');
    this.migrate();
  }

  migrate() {
    this.database.exec(`
      CREATE TABLE IF NOT EXISTS shifts (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_name TEXT NOT NULL,
        started_at TEXT NOT NULL,
        ended_at TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        CHECK (ended_at IS NULL OR ended_at >= started_at)
      );

      DROP INDEX IF EXISTS shifts_one_active_per_user;

      CREATE UNIQUE INDEX IF NOT EXISTS shifts_one_active
        ON shifts ((1))
        WHERE ended_at IS NULL;

      CREATE INDEX IF NOT EXISTS shifts_started_at
        ON shifts (started_at);
    `);
  }

  close() {
    this.database.close();
  }

  checkHealth() {
    return this.database.prepare('SELECT 1 AS healthy').get().healthy === 1;
  }

  activeShift(_userName) {
    return mapShift(
      this.database
        .prepare(`
          SELECT id, user_name, started_at, ended_at, created_at, updated_at
          FROM shifts
          WHERE ended_at IS NULL
          LIMIT 1
        `)
        .get()
    );
  }

  clockIn(userName, startedAt) {
    this.database.exec('BEGIN IMMEDIATE');
    try {
      const active = this.activeShift(userName);
      if (active) {
        throw conflict('ALREADY_CLOCKED_IN', `${userName} is already clocked in.`, {
          activeShiftId: active.id,
          clockedInAt: active.startedAt
        });
      }

      const result = this.database
        .prepare(`
          INSERT INTO shifts (user_name, started_at, ended_at, created_at, updated_at)
          VALUES (?, ?, NULL, ?, ?)
        `)
        .run(userName, startedAt, startedAt, startedAt);
      const shift = this.shiftById(Number(result.lastInsertRowid));
      this.database.exec('COMMIT');
      return shift;
    } catch (error) {
      this.database.exec('ROLLBACK');
      if (error?.code === 'SQLITE_CONSTRAINT_UNIQUE') {
        throw conflict('ALREADY_CLOCKED_IN', `${userName} is already clocked in.`);
      }
      throw error;
    }
  }

  clockOut(userName, expectedShiftId, endedAt, recordedAt) {
    this.database.exec('BEGIN IMMEDIATE');
    try {
      const active = this.activeShift(userName);
      if (!active || active.id !== expectedShiftId) {
        throw conflict('NOT_CLOCKED_IN', `${userName} is not clocked in.`);
      }

      this.database
        .prepare(`
          UPDATE shifts
          SET ended_at = ?, updated_at = ?
          WHERE id = ? AND ended_at IS NULL
        `)
        .run(endedAt, recordedAt, expectedShiftId);
      const shift = this.shiftById(expectedShiftId);
      this.database.exec('COMMIT');
      return shift;
    } catch (error) {
      this.database.exec('ROLLBACK');
      throw error;
    }
  }

  shiftById(id) {
    return mapShift(
      this.database
        .prepare(`
          SELECT id, user_name, started_at, ended_at, created_at, updated_at
          FROM shifts
          WHERE id = ?
        `)
        .get(id)
    );
  }

  overlappingShifts(_userName, rangeStart, rangeEnd) {
    return this.database
      .prepare(`
        SELECT id, user_name, started_at, ended_at, created_at, updated_at
        FROM shifts
        WHERE started_at < ?
          AND (ended_at IS NULL OR ended_at > ?)
        ORDER BY started_at ASC
      `)
      .all(rangeEnd, rangeStart)
      .map(mapShift);
  }

  recentShifts(_userName, limit) {
    return this.database
      .prepare(`
        SELECT id, user_name, started_at, ended_at, created_at, updated_at
        FROM shifts
        ORDER BY started_at DESC
        LIMIT ?
      `)
      .all(limit)
      .map(mapShift);
  }
}

function mapShift(row) {
  if (!row) return null;
  return {
    id: Number(row.id),
    userName: row.user_name,
    startedAt: row.started_at,
    endedAt: row.ended_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at
  };
}
