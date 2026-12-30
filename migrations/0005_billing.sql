-- Plan payments. Organisations pay for Pro and Growth a year at a time through
-- Mahathaan's Razorpay; each payment gets a GST tax invoice from Mahathaan.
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
