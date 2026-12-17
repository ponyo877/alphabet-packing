CREATE TABLE entries (
  id INTEGER PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  score INTEGER NOT NULL, -- in hundredths of a pixel
  name TEXT NOT NULL,
  name_key TEXT NOT NULL,
  post TEXT,
  created_at INTEGER NOT NULL
);
CREATE INDEX entries_rank ON entries (score, created_at, id);
