CREATE TABLE admin_memberships (
  email TEXT PRIMARY KEY NOT NULL CHECK(length(email) BETWEEN 3 AND 254 AND email = lower(trim(email))),
  added_by TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
