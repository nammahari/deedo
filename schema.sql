CREATE TABLE IF NOT EXISTS orgs (
    id              INTEGER PRIMARY KEY,
    slug            TEXT NOT NULL UNIQUE,
    name            TEXT NOT NULL,
    address         TEXT NOT NULL DEFAULT '',
    pan             TEXT NOT NULL DEFAULT '',
    -- 80G Unique Registration Number (URN) and its date of issue.
    urn_80g         TEXT NOT NULL DEFAULT '',
    urn_80g_date    TEXT NOT NULL DEFAULT '',
    email           TEXT NOT NULL DEFAULT '',
    phone           TEXT NOT NULL DEFAULT '',
    city            TEXT NOT NULL DEFAULT '',
    about           TEXT NOT NULL DEFAULT '',
    receipt_prefix  TEXT NOT NULL DEFAULT 'R',
    receipt_seq     INTEGER NOT NULL DEFAULT 0,
    rzp_key_id      TEXT NOT NULL DEFAULT '',
    rzp_secret      TEXT NOT NULL DEFAULT '',   -- encrypted
    rzp_hook_secret TEXT NOT NULL DEFAULT '',   -- encrypted
    created_at      TEXT NOT NULL DEFAULT (datetime('now'))
);

-- A user signs in with an emailed code. org_id is empty until onboarding creates the organisation.
CREATE TABLE IF NOT EXISTS users (
    id          INTEGER PRIMARY KEY,
    org_id      INTEGER REFERENCES orgs(id) ON DELETE CASCADE,
    email       TEXT NOT NULL UNIQUE,
    name        TEXT NOT NULL DEFAULT '',
    created_at  TEXT NOT NULL DEFAULT (datetime('now'))
);

-- One pending sign-in code per email, stored as an HMAC, never in plain text.
CREATE TABLE IF NOT EXISTS login_codes (
    email       TEXT PRIMARY KEY,
    code_hash   TEXT NOT NULL,
    expires_at  INTEGER NOT NULL,
    attempts    INTEGER NOT NULL DEFAULT 0,
    sent_at     INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS sessions (
    token       TEXT PRIMARY KEY,
    user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    expires_at  INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS donations (
    id              INTEGER PRIMARY KEY,
    org_id          INTEGER NOT NULL REFERENCES orgs(id) ON DELETE CASCADE,
    status          TEXT NOT NULL DEFAULT 'pending', -- pending, paid
    amount          INTEGER NOT NULL,                -- paise
    mode            TEXT NOT NULL,                   -- electronic, cheque, cash, kind
    type            TEXT NOT NULL DEFAULT 'others',  -- others, corpus, specific
    donor_name      TEXT NOT NULL,
    donor_email     TEXT NOT NULL DEFAULT '',
    donor_phone     TEXT NOT NULL DEFAULT '',
    donor_address   TEXT NOT NULL DEFAULT '',
    id_type         TEXT NOT NULL DEFAULT '',        -- pan, aadhaar, passport, voter, dl, ration, taxid
    id_number       TEXT NOT NULL DEFAULT '',
    reference       TEXT NOT NULL DEFAULT '',        -- cheque no. or note for offline donations
    rzp_order_id    TEXT UNIQUE,
    rzp_payment_id  TEXT,
    receipt_no      TEXT,
    receipt_token   TEXT NOT NULL,
    eligible_80g    INTEGER NOT NULL DEFAULT 1,
    paid_at         TEXT,
    created_at      TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_donations_org ON donations(org_id, status, paid_at);

CREATE TABLE IF NOT EXISTS reports (
    id          INTEGER PRIMARY KEY,
    org_id      INTEGER NOT NULL REFERENCES orgs(id) ON DELETE CASCADE,
    title       TEXT NOT NULL,
    period_from TEXT NOT NULL,
    period_to   TEXT NOT NULL,
    body        TEXT NOT NULL,   -- markdown written by the model
    created_at  TEXT NOT NULL DEFAULT (datetime('now'))
);

-- v2 (also in migrations/0003_v2.sql)
ALTER TABLE orgs ADD COLUMN plan TEXT NOT NULL DEFAULT 'free';             -- free, pro, growth
ALTER TABLE orgs ADD COLUMN urn_80g_type TEXT NOT NULL DEFAULT 'regular';  -- regular, provisional
ALTER TABLE orgs ADD COLUMN urn_80g_from TEXT NOT NULL DEFAULT '';
ALTER TABLE orgs ADD COLUMN urn_80g_to TEXT NOT NULL DEFAULT '';
ALTER TABLE orgs ADD COLUMN urn_alert_sent TEXT NOT NULL DEFAULT '';        -- the urn_80g_to it was sent for
ALTER TABLE orgs ADD COLUMN fcra INTEGER NOT NULL DEFAULT 0;
ALTER TABLE orgs ADD COLUMN fcra_no TEXT NOT NULL DEFAULT '';
ALTER TABLE orgs ADD COLUMN signatory TEXT NOT NULL DEFAULT '';
ALTER TABLE orgs ADD COLUMN signatory_title TEXT NOT NULL DEFAULT '';
ALTER TABLE orgs ADD COLUMN logo_key TEXT NOT NULL DEFAULT '';              -- R2 keys of uploads
ALTER TABLE orgs ADD COLUMN signature_key TEXT NOT NULL DEFAULT '';
ALTER TABLE orgs ADD COLUMN seal_key TEXT NOT NULL DEFAULT '';
ALTER TABLE orgs ADD COLUMN brand_color TEXT NOT NULL DEFAULT '';
ALTER TABLE orgs ADD COLUMN brand_font TEXT NOT NULL DEFAULT '';
ALTER TABLE orgs ADD COLUMN langs TEXT NOT NULL DEFAULT 'en';               -- comma separated
ALTER TABLE orgs ADD COLUMN thanks_note TEXT NOT NULL DEFAULT '';
ALTER TABLE orgs ADD COLUMN wa_receipts INTEGER NOT NULL DEFAULT 0;
ALTER TABLE orgs ADD COLUMN wa_phone_id TEXT NOT NULL DEFAULT '';          -- Growth: their own number
ALTER TABLE orgs ADD COLUMN wa_token TEXT NOT NULL DEFAULT '';             -- encrypted
ALTER TABLE orgs ADD COLUMN form_heading TEXT NOT NULL DEFAULT '';
ALTER TABLE orgs ADD COLUMN form_amounts TEXT NOT NULL DEFAULT '500,1000,2500';
ALTER TABLE orgs ADD COLUMN form_other INTEGER NOT NULL DEFAULT 1;
ALTER TABLE orgs ADD COLUMN monthly INTEGER NOT NULL DEFAULT 0;             -- offer monthly giving
ALTER TABLE orgs ADD COLUMN ai_year TEXT NOT NULL DEFAULT '';
ALTER TABLE orgs ADD COLUMN ai_used INTEGER NOT NULL DEFAULT 0;

ALTER TABLE donations ADD COLUMN refunded_at TEXT NOT NULL DEFAULT '';
ALTER TABLE donations ADD COLUMN refund_id TEXT NOT NULL DEFAULT '';
ALTER TABLE donations ADD COLUMN revised_at TEXT NOT NULL DEFAULT '';
ALTER TABLE donations ADD COLUMN international INTEGER NOT NULL DEFAULT 0;
ALTER TABLE donations ADD COLUMN rzp_sub_id TEXT NOT NULL DEFAULT '';
ALTER TABLE donations ADD COLUMN monthly INTEGER NOT NULL DEFAULT 0;

-- Append-only history of each donation. Rows are never updated or deleted.
CREATE TABLE IF NOT EXISTS events (
    id          INTEGER PRIMARY KEY,
    org_id      INTEGER NOT NULL REFERENCES orgs(id) ON DELETE CASCADE,
    donation_id INTEGER REFERENCES donations(id) ON DELETE CASCADE,
    kind        TEXT NOT NULL,       -- paid, receipt_sent, edited, revised, refunded, form114_sent ...
    detail      TEXT NOT NULL DEFAULT '',
    actor       TEXT NOT NULL DEFAULT '',
    created_at  TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_events_donation ON events(donation_id, id);
CREATE TRIGGER IF NOT EXISTS events_no_update BEFORE UPDATE ON events BEGIN SELECT RAISE(ABORT, 'events are append-only'); END;
CREATE TRIGGER IF NOT EXISTS events_no_delete BEFORE DELETE ON events BEGIN SELECT RAISE(ABORT, 'events are append-only'); END;

-- Form 114 certificates uploaded from the income tax portal, one per donor PAN.
CREATE TABLE IF NOT EXISTS certificates (
    id          INTEGER PRIMARY KEY,
    org_id      INTEGER NOT NULL REFERENCES orgs(id) ON DELETE CASCADE,
    fy          TEXT NOT NULL,
    file_name   TEXT NOT NULL,
    r2_key      TEXT NOT NULL,
    pan         TEXT NOT NULL DEFAULT '',
    donor_name  TEXT NOT NULL DEFAULT '',
    donor_email TEXT NOT NULL DEFAULT '',
    donor_phone TEXT NOT NULL DEFAULT '',
    amount      INTEGER NOT NULL DEFAULT 0,
    sent_at     TEXT NOT NULL DEFAULT '',
    created_at  TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_certs_org ON certificates(org_id, fy);

-- Custom designs on Growth: the donation form and the receipt, each as blocks and as HTML.
CREATE TABLE IF NOT EXISTS designs (
    org_id      INTEGER NOT NULL REFERENCES orgs(id) ON DELETE CASCADE,
    kind        TEXT NOT NULL,       -- form, receipt
    blocks      TEXT NOT NULL DEFAULT '',   -- JSON, used by the visual editor
    html        TEXT NOT NULL DEFAULT '',   -- template, used when set
    updated_by  TEXT NOT NULL DEFAULT '',
    updated_at  TEXT NOT NULL DEFAULT '',
    PRIMARY KEY (org_id, kind)
);

-- "Connect with Razorpay" (OAuth). Tokens are encrypted with SECRET_KEY, like the API keys.
ALTER TABLE orgs ADD COLUMN rzp_account_id TEXT NOT NULL DEFAULT '';
ALTER TABLE orgs ADD COLUMN rzp_access TEXT NOT NULL DEFAULT '';
ALTER TABLE orgs ADD COLUMN rzp_refresh TEXT NOT NULL DEFAULT '';
ALTER TABLE orgs ADD COLUMN rzp_public_token TEXT NOT NULL DEFAULT '';
ALTER TABLE orgs ADD COLUMN rzp_token_exp INTEGER NOT NULL DEFAULT 0;
ALTER TABLE orgs ADD COLUMN rzp_connected_by TEXT NOT NULL DEFAULT '';
ALTER TABLE orgs ADD COLUMN rzp_connected_at TEXT NOT NULL DEFAULT '';
ALTER TABLE orgs ADD COLUMN rzp_revoked_at TEXT NOT NULL DEFAULT '';
CREATE INDEX IF NOT EXISTS idx_orgs_rzp_account ON orgs(rzp_account_id);

ALTER TABLE orgs ADD COLUMN plan_until TEXT NOT NULL DEFAULT '';      -- last paid day; '' means no end (set by hand)
ALTER TABLE orgs ADD COLUMN plan_reminded TEXT NOT NULL DEFAULT '';   -- "<plan_until>:<days>" of the last renewal reminder
ALTER TABLE orgs ADD COLUMN gstin TEXT NOT NULL DEFAULT '';
ALTER TABLE orgs ADD COLUMN bill_state TEXT NOT NULL DEFAULT '';      -- place of supply for GST

CREATE TABLE IF NOT EXISTS invoices (
    id              INTEGER PRIMARY KEY AUTOINCREMENT,
    org_id          INTEGER NOT NULL REFERENCES orgs(id) ON DELETE CASCADE,
    no              TEXT NOT NULL DEFAULT '',   -- given when paid: MTPL/DD/2026-27/0001
    fy              TEXT NOT NULL DEFAULT '',
    plan            TEXT NOT NULL,
    period_from     TEXT NOT NULL,
    period_to       TEXT NOT NULL,
    base            INTEGER NOT NULL,           -- paise
    credit          INTEGER NOT NULL DEFAULT 0, -- unused part of the previous plan
    taxable         INTEGER NOT NULL,
    cgst            INTEGER NOT NULL DEFAULT 0,
    sgst            INTEGER NOT NULL DEFAULT 0,
    igst            INTEGER NOT NULL DEFAULT 0,
    total           INTEGER NOT NULL,
    bill_name       TEXT NOT NULL DEFAULT '',
    bill_address    TEXT NOT NULL DEFAULT '',
    bill_state      TEXT NOT NULL DEFAULT '',
    gstin           TEXT NOT NULL DEFAULT '',
    status          TEXT NOT NULL DEFAULT 'pending',  -- pending, paid
    rzp_order_id    TEXT NOT NULL DEFAULT '',
    rzp_payment_id  TEXT NOT NULL DEFAULT '',
    created_at      TEXT NOT NULL DEFAULT (datetime('now')),
    paid_at         TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS idx_invoices_org ON invoices(org_id, status);
CREATE INDEX IF NOT EXISTS idx_invoices_order ON invoices(rzp_order_id);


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
