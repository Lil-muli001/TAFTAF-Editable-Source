CREATE TABLE contact_messages (
  id TEXT PRIMARY KEY NOT NULL,
  name TEXT NOT NULL CHECK(length(name) BETWEEN 2 AND 100),
  email TEXT NOT NULL CHECK(length(email) BETWEEN 3 AND 254),
  subject TEXT NOT NULL CHECK(length(subject) BETWEEN 3 AND 120),
  message TEXT NOT NULL CHECK(length(message) BETWEEN 5 AND 3000),
  email_status TEXT NOT NULL CHECK(email_status IN ('dashboard','pending','accepted','failed')),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
--> statement-breakpoint
CREATE INDEX contact_messages_created ON contact_messages(created_at);
