-- Pages: a donation page for one thing, with an optional goal, gift options and monthly giving.
CREATE TABLE IF NOT EXISTS pages (
    id          INTEGER PRIMARY KEY,
    org_id      INTEGER NOT NULL REFERENCES orgs(id) ON DELETE CASCADE,
    slug        TEXT NOT NULL,
    title       TEXT NOT NULL,
    story       TEXT NOT NULL DEFAULT '',
    photo_key   TEXT NOT NULL DEFAULT '',
    status      TEXT NOT NULL DEFAULT 'draft',     -- draft, live, closed
    give        TEXT NOT NULL DEFAULT 'amounts',   -- amounts, gifts
    amounts     TEXT NOT NULL DEFAULT '500,1000,2500',
    other       INTEGER NOT NULL DEFAULT 1,        -- donors may type an amount
    often       TEXT NOT NULL DEFAULT 'once',      -- once, monthly, both; for amounts
    many        INTEGER NOT NULL DEFAULT 1,        -- donors may take more than one of a gift
    goal        INTEGER NOT NULL DEFAULT 0,        -- paise; 0 means no goal
    closes      TEXT NOT NULL DEFAULT '',          -- last day it takes donations
    at_goal     TEXT NOT NULL DEFAULT 'stop',      -- stop, keep
    more_less   TEXT NOT NULL DEFAULT '',          -- what happens if it raises more or less
    created_at  TEXT NOT NULL,
    closed_at   TEXT NOT NULL DEFAULT '',
    UNIQUE (org_id, slug)
);

CREATE TABLE IF NOT EXISTS gifts (
    id          INTEGER PRIMARY KEY,
    page_id     INTEGER NOT NULL REFERENCES pages(id) ON DELETE CASCADE,
    slug        TEXT NOT NULL,                     -- set once, so links on websites keep working
    name        TEXT NOT NULL,
    note        TEXT NOT NULL DEFAULT '',
    amount      INTEGER NOT NULL,                  -- paise
    often       TEXT NOT NULL DEFAULT 'once',      -- once, monthly, both
    photo_key   TEXT NOT NULL DEFAULT '',
    pos         INTEGER NOT NULL DEFAULT 0,
    UNIQUE (page_id, slug)
);

-- What a donation was for. The words are copied in, so receipts never change when a page does.
ALTER TABLE donations ADD COLUMN page_id INTEGER;
ALTER TABLE donations ADD COLUMN purpose TEXT NOT NULL DEFAULT '';
ALTER TABLE donations ADD COLUMN purpose_detail TEXT NOT NULL DEFAULT '';
CREATE INDEX IF NOT EXISTS idx_donations_page ON donations(page_id, status);

-- Monthly gifts, one row per Razorpay subscription, from its first payment on.
CREATE TABLE IF NOT EXISTS subs (
    id          INTEGER PRIMARY KEY,
    org_id      INTEGER NOT NULL REFERENCES orgs(id) ON DELETE CASCADE,
    donation_id INTEGER NOT NULL REFERENCES donations(id) ON DELETE CASCADE,  -- the first payment
    rzp_sub_id  TEXT NOT NULL UNIQUE,
    amount      INTEGER NOT NULL,
    status      TEXT NOT NULL DEFAULT 'active',    -- active, retrying, failed, stopped, ended
    next_on     TEXT NOT NULL DEFAULT '',
    started_at  TEXT NOT NULL,
    changed_at  TEXT NOT NULL,
    stopped_by  TEXT NOT NULL DEFAULT '',
    link_sent   TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS idx_subs_org ON subs(org_id, status);
