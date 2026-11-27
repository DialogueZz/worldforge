import { DatabaseSync } from 'node:sqlite';
import { databasePath, prepareStorage } from './storage';

prepareStorage();
const db = new DatabaseSync(databasePath, {
  allowUnknownNamedParameters: true,
  enableForeignKeyConstraints: true,
  timeout: 5000,
});
db.exec('PRAGMA journal_mode = WAL');
const timelineTable = (name: 'timeline_events' | 'timeline_events_upgrade') => `CREATE TABLE IF NOT EXISTS ${name} (
  id INTEGER PRIMARY KEY,
  world_id INTEGER NOT NULL REFERENCES worlds(id) ON DELETE CASCADE,
  entry_id INTEGER REFERENCES entries(id) ON DELETE SET NULL,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  year INTEGER NOT NULL,
  month INTEGER CHECK (month BETWEEN 1 AND 12),
  day INTEGER CHECK (day IS NULL OR (day BETWEEN 1 AND 31 AND month IS NOT NULL))
);`;
db.exec(`
CREATE TABLE IF NOT EXISTS worlds (id INTEGER PRIMARY KEY, name TEXT NOT NULL, description TEXT DEFAULT '', created_at TEXT DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS entries (id INTEGER PRIMARY KEY, world_id INTEGER NOT NULL REFERENCES worlds(id) ON DELETE CASCADE,
  type TEXT NOT NULL, name TEXT NOT NULL, summary TEXT DEFAULT '', content TEXT DEFAULT '', tags TEXT DEFAULT '',
  fields TEXT DEFAULT '{}', is_public INTEGER DEFAULT 1, updated_at TEXT DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS maps (id INTEGER PRIMARY KEY, world_id INTEGER NOT NULL REFERENCES worlds(id) ON DELETE CASCADE,
  name TEXT NOT NULL, image TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS markers (id INTEGER PRIMARY KEY, map_id INTEGER NOT NULL REFERENCES maps(id) ON DELETE CASCADE,
  x REAL NOT NULL, y REAL NOT NULL, label TEXT DEFAULT '', color TEXT DEFAULT '#f59e0b', entry_id INTEGER REFERENCES entries(id) ON DELETE SET NULL);
CREATE TABLE IF NOT EXISTS relations (id INTEGER PRIMARY KEY, world_id INTEGER NOT NULL REFERENCES worlds(id) ON DELETE CASCADE,
  source_id INTEGER NOT NULL REFERENCES entries(id) ON DELETE CASCADE, target_id INTEGER NOT NULL REFERENCES entries(id) ON DELETE CASCADE,
  type TEXT NOT NULL, description TEXT DEFAULT '');
${timelineTable('timeline_events')}
CREATE TABLE IF NOT EXISTS workbenches (
  world_id INTEGER PRIMARY KEY REFERENCES worlds(id) ON DELETE CASCADE,
  revision INTEGER NOT NULL,
  state TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS writing_projects (
  world_id INTEGER PRIMARY KEY REFERENCES worlds(id) ON DELETE CASCADE,
  revision INTEGER NOT NULL,
  state TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS workbench_cards (
  world_id INTEGER NOT NULL REFERENCES worlds(id) ON DELETE CASCADE,
  document_id TEXT NOT NULL,
  entry_id INTEGER NOT NULL UNIQUE REFERENCES entries(id) ON DELETE CASCADE,
  PRIMARY KEY (world_id, document_id)
);
`);

const timelineSchema = db.prepare("SELECT sql FROM sqlite_schema WHERE name = 'timeline_events' AND type = 'table'").get()?.sql;
if (typeof timelineSchema === 'string' && /CHECK\s*\(\s*day BETWEEN 1 AND 31 AND month IS NOT NULL\s*\)/i.test(timelineSchema)) {
  db.exec('BEGIN IMMEDIATE');
  try {
    db.exec(`${timelineTable('timeline_events_upgrade')}
      INSERT INTO timeline_events_upgrade (id, world_id, entry_id, name, description, year, month, day)
        SELECT id, world_id, entry_id, name, description, year, month, day FROM timeline_events;
      DROP TABLE timeline_events;
      ALTER TABLE timeline_events_upgrade RENAME TO timeline_events;
    `);
    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}
db.exec('CREATE INDEX IF NOT EXISTS timeline_events_by_world ON timeline_events(world_id, year, month, day, id)');
export default db;
