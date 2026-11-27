// SQLite スキーマ (backend/app/db.py と同一構成。ブラウザ版では WAL を使わない)
export const SCHEMA = `
CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT);
CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);

CREATE TABLE IF NOT EXISTS channels (
    id INTEGER PRIMARY KEY, key TEXT NOT NULL UNIQUE, url TEXT, name TEXT NOT NULL,
    name_norm TEXT NOT NULL, name_ts INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS videos (
    id INTEGER PRIMARY KEY, video_id TEXT NOT NULL UNIQUE, title TEXT, title_norm TEXT,
    title_ts INTEGER NOT NULL DEFAULT 0, channel_id INTEGER
);
CREATE TABLE IF NOT EXISTS history (
    id INTEGER PRIMARY KEY, rec_key TEXT NOT NULL UNIQUE, kind TEXT NOT NULL, source TEXT NOT NULL,
    video_ref INTEGER, channel_id INTEGER, url TEXT, ts INTEGER NOT NULL,
    ts_precision TEXT NOT NULL DEFAULT 's', is_extra INTEGER NOT NULL DEFAULT 0, is_ad INTEGER NOT NULL DEFAULT 0,
    details TEXT, tz_label TEXT, ldate TEXT NOT NULL, lhour INTEGER NOT NULL, counted INTEGER NOT NULL DEFAULT 1, import_id INTEGER
);
CREATE INDEX IF NOT EXISTS idx_h_counted_ts ON history(counted, ts);
CREATE INDEX IF NOT EXISTS idx_h_ts         ON history(ts);
CREATE INDEX IF NOT EXISTS idx_h_video      ON history(video_ref, ts);
CREATE INDEX IF NOT EXISTS idx_h_channel    ON history(channel_id, ts);

CREATE TABLE IF NOT EXISTS agg_dh (
    ldate TEXT NOT NULL, lhour INTEGER NOT NULL, n INTEGER NOT NULL, PRIMARY KEY (ldate, lhour)
) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS video_stats (
    video_ref INTEGER PRIMARY KEY, views INTEGER NOT NULL, first_ts INTEGER NOT NULL, last_ts INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_vs_views ON video_stats(views DESC, last_ts DESC);
CREATE INDEX IF NOT EXISTS idx_vs_first ON video_stats(first_ts);
CREATE TABLE IF NOT EXISTS channel_stats (
    channel_id INTEGER PRIMARY KEY, views INTEGER NOT NULL, videos INTEGER NOT NULL,
    first_ts INTEGER NOT NULL, last_ts INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_cs_views ON channel_stats(views DESC, last_ts DESC);
CREATE INDEX IF NOT EXISTS idx_cs_first ON channel_stats(first_ts);

-- 日本語の部分一致用: trigram トークナイザ (3文字以上)。2文字以下は LIKE にフォールバック。
CREATE VIRTUAL TABLE IF NOT EXISTS search_idx USING fts5(title, channel, tokenize='trigram');

CREATE TABLE IF NOT EXISTS import_runs (
    id INTEGER PRIMARY KEY, path TEXT, started_at TEXT, finished_at TEXT, status TEXT, file_size INTEGER,
    total INTEGER DEFAULT 0, inserted INTEGER DEFAULT 0, duplicates INTEGER DEFAULT 0, errors INTEGER DEFAULT 0, message TEXT
);
CREATE TABLE IF NOT EXISTS import_errors (
    id INTEGER PRIMARY KEY, run_id INTEGER, byte_offset INTEGER, reason TEXT, snippet TEXT
);
INSERT OR IGNORE INTO meta(key, value) VALUES('data_version', '1');
`;
