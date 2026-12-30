-- Refunds, receipt history, compliance details, plans, branding and designs.
-- Run once on databases created before this change:
--   wrangler d1 execute deedo --remote --file migrations/0003_v2.sql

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
