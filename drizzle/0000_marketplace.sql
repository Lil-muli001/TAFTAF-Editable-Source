CREATE TABLE IF NOT EXISTS listings (
  id TEXT PRIMARY KEY NOT NULL,
  title TEXT NOT NULL CHECK(length(title) BETWEEN 1 AND 160),
  type TEXT NOT NULL CHECK(type IN ('sale','rent','short_stay')),
  category TEXT NOT NULL CHECK(category IN ('apartment','house','villa','airbnb','land','plot','commercial','office')),
  price REAL NOT NULL CHECK(price > 0),
  period TEXT NOT NULL DEFAULT '' CHECK(period IN ('','month','night')),
  place TEXT NOT NULL,
  city TEXT NOT NULL,
  address TEXT NOT NULL,
  beds INTEGER NOT NULL DEFAULT 0 CHECK(beds >= 0),
  baths INTEGER NOT NULL DEFAULT 0 CHECK(baths >= 0),
  size TEXT NOT NULL DEFAULT '',
  img TEXT NOT NULL DEFAULT '',
  description TEXT NOT NULL,
  amenities TEXT NOT NULL DEFAULT '[]' CHECK(json_valid(amenities)),
  featured INTEGER NOT NULL DEFAULT 0 CHECK(featured IN (0,1)),
  status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','draft','archived')),
  views INTEGER NOT NULL DEFAULT 0 CHECK(views >= 0),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS listings_public_sort ON listings(status,featured,created_at);
CREATE INDEX IF NOT EXISTS listings_category ON listings(status,category);
CREATE INDEX IF NOT EXISTS listings_city ON listings(status,city);

CREATE TABLE IF NOT EXISTS inquiries (
  id TEXT PRIMARY KEY NOT NULL,
  listing_id TEXT NOT NULL REFERENCES listings(id),
  name TEXT NOT NULL CHECK(length(name) BETWEEN 2 AND 100),
  email TEXT NOT NULL CHECK(length(email) <= 254),
  phone TEXT NOT NULL CHECK(length(phone) BETWEEN 7 AND 30),
  message TEXT NOT NULL CHECK(length(message) BETWEEN 5 AND 2000),
  status TEXT NOT NULL DEFAULT 'new' CHECK(status IN ('new','resolved')),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS inquiries_created ON inquiries(created_at);
CREATE INDEX IF NOT EXISTS inquiries_status_created ON inquiries(status,created_at);

CREATE TABLE IF NOT EXISTS page_events (
  id TEXT PRIMARY KEY NOT NULL,
  event_type TEXT NOT NULL CHECK(event_type IN ('view')),
  listing_id TEXT REFERENCES listings(id),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS page_events_type_date ON page_events(event_type,created_at);
CREATE INDEX IF NOT EXISTS page_events_listing ON page_events(listing_id,created_at);

CREATE TABLE IF NOT EXISTS request_limits (
  key TEXT PRIMARY KEY NOT NULL,
  day TEXT NOT NULL,
  requests INTEGER NOT NULL DEFAULT 0 CHECK(requests >= 0)
);

CREATE TABLE IF NOT EXISTS admin_audit (
  id TEXT PRIMARY KEY NOT NULL,
  actor_id TEXT NOT NULL,
  action TEXT NOT NULL,
  listing_id TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS admin_audit_created ON admin_audit(created_at);
