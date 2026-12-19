// The ranking, kept in the SQLite storage of a single Durable Object.
import { DurableObject } from "cloudflare:workers";

export class Ranking extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    this.sql.exec(`
      CREATE TABLE IF NOT EXISTS entries (
        id INTEGER PRIMARY KEY,
        code TEXT NOT NULL UNIQUE,
        score INTEGER NOT NULL, -- in hundredths of a pixel
        name TEXT NOT NULL,
        name_key TEXT NOT NULL,
        post TEXT,
        created_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS entries_rank ON entries (score, created_at, id);`);
  }

  // Returns false when this layout is already there.
  add({ code, score, name, post }) {
    return this.sql.exec(
      `INSERT INTO entries (code, score, name, name_key, post, created_at) VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT (code) DO NOTHING RETURNING id`,
      code, Math.round(score * 100), name, name.toLowerCase(), post, Date.now()).toArray().length > 0;
  }

  best() {
    return this.sql.exec("SELECT code FROM entries ORDER BY score, created_at, id LIMIT 1").toArray()[0]?.code;
  }

  // Was this layout smaller than every earlier one?
  wasRecord(code) {
    return this.sql.exec(`
      SELECT 1 FROM entries AS e WHERE code = ? AND NOT EXISTS (
        SELECT 1 FROM entries AS old WHERE old.score <= e.score AND (old.created_at, old.id) < (e.created_at, e.id))`, code).toArray().length > 0;
  }

  // Each name is listed once, with its best layout and how many it entered.
  // Recent has the latest entries, newest first, whoever made them.
  // History has every layout that set a record, and when the next one took over.
  list() {
    return {
      ranking: this.sql.exec(`
        SELECT code, score / 100.0 AS score, name, post, created_at, entries FROM (
          SELECT *, COUNT(*) OVER (PARTITION BY name_key) AS entries,
            ROW_NUMBER() OVER (PARTITION BY name_key ORDER BY score, created_at, id) AS k FROM entries
        ) AS list WHERE k = 1 ORDER BY list.score, created_at, id LIMIT 100`).toArray(),
      recent: this.sql.exec(`
        SELECT code, score / 100.0 AS score, name, post, created_at FROM entries ORDER BY created_at DESC, id DESC LIMIT 50`).toArray(),
      history: this.sql.exec(`
        SELECT code, score / 100.0 AS score, name, created_at, LEAD(created_at) OVER (ORDER BY created_at, id) AS until FROM (
          SELECT *, MIN(score) OVER (ORDER BY created_at, id ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING) AS best FROM entries
        ) AS list WHERE best IS NULL OR list.score < best ORDER BY created_at DESC, id DESC LIMIT 50`).toArray(),
    };
  }
}
