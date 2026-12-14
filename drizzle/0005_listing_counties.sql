ALTER TABLE listings ADD COLUMN county TEXT;
--> statement-breakpoint
CREATE INDEX listings_county_status ON listings(county,status);
