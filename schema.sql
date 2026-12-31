CREATE TABLE IF NOT EXISTS picks (
 week INTEGER PRIMARY KEY CHECK(week BETWEEN 1 AND 52),
 title TEXT NOT NULL, artist TEXT NOT NULL, link TEXT NOT NULL, note TEXT NOT NULL,
 owner INTEGER NOT NULL, updated TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS reviews (
 week INTEGER REFERENCES picks(week), member INTEGER NOT NULL,
 reaction TEXT NOT NULL, track TEXT NOT NULL, updated TEXT NOT NULL,
 PRIMARY KEY(week,member)
);
CREATE TABLE IF NOT EXISTS assignments(week INTEGER PRIMARY KEY, member INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS themes(month TEXT PRIMARY KEY, theme TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS covers(week INTEGER PRIMARY KEY REFERENCES picks(week), jpeg BLOB NOT NULL);

CREATE TABLE IF NOT EXISTS listeners(id TEXT PRIMARY KEY, name TEXT NOT NULL, digest TEXT UNIQUE NOT NULL);
CREATE TABLE IF NOT EXISTS campaigns(id INTEGER PRIMARY KEY, name TEXT NOT NULL, start TEXT NOT NULL, weeks INTEGER NOT NULL, roster TEXT NOT NULL);
INSERT OR IGNORE INTO campaigns VALUES(1,'Album Club 2027','2027-01-04',52,'[0,1,2]');
CREATE TABLE IF NOT EXISTS campaign_tools(
 campaign INTEGER NOT NULL,
 tool TEXT NOT NULL CHECK(tool IN ('wrapped')),
 PRIMARY KEY(campaign,tool)
);
CREATE TABLE IF NOT EXISTS schema_migrations(
 id TEXT PRIMARY KEY
);
INSERT OR IGNORE INTO schema_migrations(id)
 SELECT 'legacy-import' FROM sqlite_master WHERE type='table' AND name='records';
CREATE TABLE IF NOT EXISTS records(campaign INTEGER, week INTEGER, title TEXT, artist TEXT, link TEXT, note TEXT, owner INTEGER, updated TEXT, PRIMARY KEY(campaign,week));
CREATE TABLE IF NOT EXISTS reactions(campaign INTEGER, week INTEGER, member INTEGER, reaction TEXT, track TEXT, updated TEXT, PRIMARY KEY(campaign,week,member));
CREATE TABLE IF NOT EXISTS selectors(campaign INTEGER, week INTEGER, member INTEGER, PRIMARY KEY(campaign,week));
CREATE TABLE IF NOT EXISTS monthly(campaign INTEGER, month TEXT, theme TEXT, PRIMARY KEY(campaign,month));
CREATE TABLE IF NOT EXISTS artwork(campaign INTEGER, week INTEGER, jpeg BLOB, PRIMARY KEY(campaign,week));
CREATE TABLE IF NOT EXISTS release_details(
 campaign INTEGER NOT NULL,
 week INTEGER NOT NULL CHECK(week BETWEEN 1 AND 52),
 release_id TEXT NOT NULL DEFAULT '',
 status TEXT NOT NULL CHECK(status IN ('ready','unavailable','manual')),
 tracks TEXT NOT NULL DEFAULT '[]',
 spotify_url TEXT NOT NULL DEFAULT '',
 spotify_source TEXT NOT NULL DEFAULT '' CHECK(spotify_source IN ('','musicbrainz','manual')),
 apple_music_url TEXT NOT NULL DEFAULT '',
 apple_music_source TEXT NOT NULL DEFAULT '' CHECK(apple_music_source IN ('','musicbrainz','manual')),
 updated TEXT NOT NULL,
 PRIMARY KEY(campaign,week)
);
CREATE TABLE IF NOT EXISTS release_catalog_provenance(
 campaign INTEGER NOT NULL,
 week INTEGER NOT NULL,
 release_id TEXT NOT NULL,
 details TEXT NOT NULL,
 PRIMARY KEY(campaign,week),
 FOREIGN KEY(campaign,week) REFERENCES release_details(campaign,week) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS track_likes(
 campaign INTEGER NOT NULL,
 week INTEGER NOT NULL CHECK(week BETWEEN 1 AND 52),
 member INTEGER NOT NULL CHECK(member>=0),
 track_id TEXT NOT NULL CHECK(length(track_id) BETWEEN 1 AND 80),
 updated TEXT NOT NULL,
 PRIMARY KEY(campaign,week,member,track_id)
);
CREATE TABLE IF NOT EXISTS track_like_marks(
 campaign INTEGER NOT NULL,
 week INTEGER NOT NULL CHECK(week BETWEEN 1 AND 52),
 pick_id TEXT NOT NULL,
 member INTEGER NOT NULL CHECK(member>=0),
 track_id TEXT NOT NULL CHECK(length(track_id) BETWEEN 1 AND 80),
 label TEXT NOT NULL DEFAULT '' CHECK(length(label)<=240),
 updated TEXT NOT NULL,
 PRIMARY KEY(campaign,week,pick_id,member,track_id)
);
CREATE TABLE IF NOT EXISTS pick_heads(
 campaign INTEGER NOT NULL,
 week INTEGER NOT NULL CHECK(week BETWEEN 1 AND 52),
 pick_id TEXT NOT NULL UNIQUE,
 PRIMARY KEY(campaign,week)
);
INSERT OR IGNORE INTO track_like_marks(campaign,week,pick_id,member,track_id,label,updated)
 SELECT l.campaign,l.week,h.pick_id,l.member,l.track_id,'',l.updated
 FROM track_likes l JOIN pick_heads h ON h.campaign=l.campaign AND h.week=l.week
 WHERE NOT EXISTS(SELECT 1 FROM schema_migrations WHERE id='track-like-pick-scope');
INSERT OR IGNORE INTO schema_migrations(id) VALUES('track-like-pick-scope');
CREATE TABLE IF NOT EXISTS album_history_coverage(
 campaign INTEGER PRIMARY KEY,
 coverage_start TEXT,
 unknown_before INTEGER NOT NULL CHECK(unknown_before IN (0,1))
);
CREATE TABLE IF NOT EXISTS campaign_revisions(
 campaign INTEGER PRIMARY KEY,
 revision INTEGER NOT NULL CHECK(revision>=0),
 request_id TEXT
);
CREATE TABLE IF NOT EXISTS album_events(
 id TEXT PRIMARY KEY,
 schema_version INTEGER NOT NULL CHECK(schema_version=1),
 campaign INTEGER NOT NULL,
 scope TEXT NOT NULL CHECK(scope IN ('pick','week','month','campaign')),
 week INTEGER CHECK(week IS NULL OR week BETWEEN 1 AND 52),
 pick_id TEXT,
 replaces_pick_id TEXT,
 sequence INTEGER NOT NULL CHECK(sequence>=1),
 occurred_at TEXT NOT NULL,
 actor_type TEXT NOT NULL CHECK(actor_type IN ('person','system')),
 actor_id TEXT NOT NULL,
 contributor_id TEXT,
 entity_type TEXT NOT NULL CHECK(entity_type IN ('pick','release','reaction','artwork','media','assignment','theme','interaction')),
 entity_id TEXT NOT NULL,
 action TEXT NOT NULL CHECK(action IN ('created','updated','removed','replaced','clicked')),
 request_id TEXT NOT NULL,
 request_hash TEXT NOT NULL,
 changes TEXT NOT NULL,
 UNIQUE(campaign,sequence),
 UNIQUE(campaign,request_id)
);
CREATE INDEX IF NOT EXISTS album_events_campaign_week_sequence
 ON album_events(campaign,week,sequence);
CREATE INDEX IF NOT EXISTS album_events_campaign_sequence
 ON album_events(campaign,sequence);
-- Per-batch commit checks use campaign-scoped tokens and delete them before commit.
CREATE TABLE IF NOT EXISTS history_commits(
 request_id TEXT PRIMARY KEY,
 campaign INTEGER NOT NULL,
 ok INTEGER NOT NULL CONSTRAINT history_commit_ok CHECK(ok=1)
);
CREATE TABLE IF NOT EXISTS media(
 campaign INTEGER NOT NULL,
 id TEXT NOT NULL,
 week INTEGER NOT NULL CHECK(week BETWEEN 1 AND 52),
 caption TEXT NOT NULL,
 credit TEXT NOT NULL,
 PRIMARY KEY(campaign,id)
);
-- Preserve the original tables for rollback. Only import into campaign 1.
INSERT OR IGNORE INTO records SELECT 1,* FROM picks
 WHERE NOT EXISTS(SELECT 1 FROM schema_migrations WHERE id='legacy-import');
INSERT OR IGNORE INTO reactions SELECT 1,* FROM reviews
 WHERE NOT EXISTS(SELECT 1 FROM schema_migrations WHERE id='legacy-import');
INSERT OR IGNORE INTO selectors SELECT 1,* FROM assignments
 WHERE NOT EXISTS(SELECT 1 FROM schema_migrations WHERE id='legacy-import');
INSERT OR IGNORE INTO monthly SELECT 1,* FROM themes
 WHERE NOT EXISTS(SELECT 1 FROM schema_migrations WHERE id='legacy-import');
INSERT OR IGNORE INTO artwork SELECT 1,* FROM covers
 WHERE NOT EXISTS(SELECT 1 FROM schema_migrations WHERE id='legacy-import');
INSERT OR IGNORE INTO schema_migrations(id) VALUES('legacy-import');

-- A row supersedes the original credential, never the listener's identity.
CREATE TABLE IF NOT EXISTS key_state(
 person TEXT PRIMARY KEY,
 status TEXT NOT NULL CHECK(status IN ('active','suspended','revoked')),
 replacement TEXT UNIQUE,
 version INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS owner_recovery(
 id INTEGER PRIMARY KEY CHECK(id=1),
 master_digest TEXT NOT NULL,
 everyday_digest TEXT
);
