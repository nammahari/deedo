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
