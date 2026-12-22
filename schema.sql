-- Saint or Evil schema
CREATE TABLE IF NOT EXISTS confessions (
  public_id     TEXT PRIMARY KEY,
  owner_hash    TEXT NOT NULL,          -- sha256 of the secret owner token
  author_bid    TEXT NOT NULL,          -- sha256 of the author's anonymous browser id
  body          TEXT NOT NULL,
  class         TEXT NOT NULL,          -- ALLOW | SENSITIVE
  status        TEXT NOT NULL,          -- pending | live | quarantined
  needs         INTEGER NOT NULL,       -- strangers the author still has to judge
  show_body     INTEGER NOT NULL DEFAULT 0,
  allow_msgs    INTEGER NOT NULL DEFAULT 0,   -- author opted in to messages
  self_rating   INTEGER,                      -- author's own -5..+5 before strangers decide
  country       TEXT,
  total         INTEGER NOT NULL DEFAULT 0,   -- all responses incl. skips (queue order)
  rate_count    INTEGER NOT NULL DEFAULT 0,
  rate_sum      INTEGER NOT NULL DEFAULT 0,   -- sum of -5..+5
  hist          TEXT NOT NULL DEFAULT '[0,0,0,0,0,0,0,0,0,0,0]',
  forgive_count INTEGER NOT NULL DEFAULT 0,
  condemn_count INTEGER NOT NULL DEFAULT 0,
  reacts        TEXT NOT NULL DEFAULT '{}',
  skip_count    INTEGER NOT NULL DEFAULT 0,
  report_count  INTEGER NOT NULL DEFAULT 0,
  created_at    INTEGER NOT NULL,
  expires_at    INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_queue  ON confessions(status, total);
CREATE INDEX IF NOT EXISTS idx_author ON confessions(author_bid, status);
CREATE INDEX IF NOT EXISTS idx_expiry ON confessions(expires_at);

-- one row per (confession, judge): dedup + the live ticker. Judge is an anonymous hash.
CREATE TABLE IF NOT EXISTS verdicts (
  public_id  TEXT NOT NULL,
  bid        TEXT NOT NULL,
  kind       TEXT NOT NULL,             -- rate | judge | react | skip
  val        TEXT,
  country    TEXT,
  at         INTEGER NOT NULL,
  PRIMARY KEY (public_id, bid)
);
CREATE INDEX IF NOT EXISTS idx_verdict_bid ON verdicts(bid);
CREATE INDEX IF NOT EXISTS idx_verdict_at  ON verdicts(public_id, at);

CREATE TABLE IF NOT EXISTS reports (
  public_id TEXT NOT NULL, bid TEXT NOT NULL, reason TEXT, at INTEGER NOT NULL,
  PRIMARY KEY (public_id, bid)
);

CREATE TABLE IF NOT EXISTS ratelimit (key TEXT NOT NULL, at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS idx_rl ON ratelimit(key, at);

-- anonymous 1:1 conversations, only on confessions whose author opted in
CREATE TABLE IF NOT EXISTS threads (
  id               TEXT PRIMARY KEY,
  public_id        TEXT NOT NULL,
  stranger_bid     TEXT NOT NULL,
  stranger_country TEXT,
  created_at       INTEGER NOT NULL,
  last_at          INTEGER NOT NULL,
  blocked          INTEGER NOT NULL DEFAULT 0,
  owner_unread     INTEGER NOT NULL DEFAULT 0,
  stranger_unread  INTEGER NOT NULL DEFAULT 0,
  UNIQUE (public_id, stranger_bid)
);
CREATE INDEX IF NOT EXISTS idx_threads_bid ON threads(stranger_bid, last_at);
CREATE INDEX IF NOT EXISTS idx_threads_pub ON threads(public_id, last_at);

CREATE TABLE IF NOT EXISTS messages (
  thread_id  TEXT NOT NULL,
  from_owner INTEGER NOT NULL,
  body       TEXT NOT NULL,
  at         INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_messages ON messages(thread_id, at);

CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
INSERT OR IGNORE INTO settings VALUES ('intake_open', '1');
