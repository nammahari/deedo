-- Email-code sign-in replaces passwords; users can exist before their organisation.
-- Run once on databases created before this change:
--   wrangler d1 execute deedo --remote --file migrations/0002_email_codes.sql
-- Existing sessions are dropped with the old users table, so everyone signs in again.
CREATE TABLE users_new (
    id          INTEGER PRIMARY KEY,
    org_id      INTEGER REFERENCES orgs(id) ON DELETE CASCADE,
    email       TEXT NOT NULL UNIQUE,
    name        TEXT NOT NULL DEFAULT '',
    created_at  TEXT NOT NULL DEFAULT (datetime('now'))
);
INSERT INTO users_new (id, org_id, email, created_at) SELECT id, org_id, email, created_at FROM users;
DROP TABLE users;
ALTER TABLE users_new RENAME TO users;

CREATE TABLE IF NOT EXISTS login_codes (
    email       TEXT PRIMARY KEY,
    code_hash   TEXT NOT NULL,
    expires_at  INTEGER NOT NULL,
    attempts    INTEGER NOT NULL DEFAULT 0,
    sent_at     INTEGER NOT NULL
);

ALTER TABLE orgs ADD COLUMN city TEXT NOT NULL DEFAULT '';
