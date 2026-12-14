CREATE TABLE admin_accounts (
  id TEXT PRIMARY KEY NOT NULL,
  name TEXT NOT NULL CHECK(length(name) BETWEEN 2 AND 100),
  username TEXT NOT NULL UNIQUE CHECK(length(username) BETWEEN 3 AND 40 AND username=lower(username)),
  email TEXT NOT NULL UNIQUE CHECK(length(email) BETWEEN 3 AND 254 AND email=lower(email)),
  role TEXT NOT NULL CHECK(role IN ('admin','super_admin')),
  password_hash TEXT NOT NULL,
  must_change_password INTEGER NOT NULL CHECK(must_change_password IN (0,1)),
  created_by TEXT REFERENCES admin_accounts(id),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
--> statement-breakpoint
CREATE UNIQUE INDEX admin_accounts_one_super_admin ON admin_accounts(role) WHERE role='super_admin';
--> statement-breakpoint
CREATE TABLE admin_sessions (
  token_hash TEXT PRIMARY KEY NOT NULL,
  account_id TEXT NOT NULL REFERENCES admin_accounts(id) ON DELETE CASCADE,
  expires_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE INDEX admin_sessions_account ON admin_sessions(account_id);
--> statement-breakpoint
CREATE INDEX admin_sessions_expiry ON admin_sessions(expires_at);
--> statement-breakpoint
CREATE TABLE admin_login_limits (
  key TEXT PRIMARY KEY NOT NULL,
  expires_at INTEGER NOT NULL,
  attempts INTEGER NOT NULL
);
--> statement-breakpoint
CREATE INDEX admin_login_limits_expiry ON admin_login_limits(expires_at);
