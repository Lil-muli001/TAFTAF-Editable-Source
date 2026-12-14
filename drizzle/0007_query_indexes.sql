CREATE INDEX inquiries_listing_created ON inquiries(listing_id,created_at);
--> statement-breakpoint
CREATE INDEX listings_status_id ON listings(status,id);
