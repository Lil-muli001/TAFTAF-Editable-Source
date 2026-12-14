ALTER TABLE admin_accounts ADD COLUMN status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','suspended','revoked','deleted'));
--> statement-breakpoint
ALTER TABLE admin_accounts ADD COLUMN contact_email TEXT;
--> statement-breakpoint
ALTER TABLE admin_accounts ADD COLUMN contact_phone TEXT;
--> statement-breakpoint
ALTER TABLE listings ADD COLUMN owner_id TEXT REFERENCES admin_accounts(id);
--> statement-breakpoint
CREATE INDEX listings_owner ON listings(owner_id,created_at);
--> statement-breakpoint
ALTER TABLE admin_audit ADD COLUMN target_account_id TEXT;
--> statement-breakpoint
CREATE INDEX admin_audit_listing_created ON admin_audit(listing_id,action,created_at,id);
--> statement-breakpoint
CREATE INDEX admin_audit_actor_time ON admin_audit(actor_id,created_at);
--> statement-breakpoint
CREATE INDEX admin_audit_target_time ON admin_audit(target_account_id,created_at);
--> statement-breakpoint
CREATE VIEW listing_ownership AS
SELECT l.id AS listing_id, COALESCE(l.owner_id, (
  SELECT a.id FROM admin_accounts a WHERE a.id=(
    SELECT log.actor_id FROM admin_audit log WHERE log.listing_id=l.id AND log.action='listing.created'
    ORDER BY log.created_at,log.id LIMIT 1
  )
)) AS owner_id FROM listings l;
--> statement-breakpoint
ALTER TABLE admin_sessions ADD COLUMN last_active_at INTEGER NOT NULL DEFAULT 0;
--> statement-breakpoint
ALTER TABLE admin_sessions ADD COLUMN device_hash TEXT;
--> statement-breakpoint
CREATE INDEX admin_sessions_activity ON admin_sessions(last_active_at);
--> statement-breakpoint
CREATE TABLE admin_devices (
  account_id TEXT NOT NULL REFERENCES admin_accounts(id) ON DELETE CASCADE,
  device_hash TEXT NOT NULL,
  first_sign_in_at INTEGER NOT NULL,
  last_sign_in_at INTEGER NOT NULL,
  PRIMARY KEY (account_id,device_hash)
);
--> statement-breakpoint
CREATE INDEX admin_devices_last_sign_in ON admin_devices(last_sign_in_at);
