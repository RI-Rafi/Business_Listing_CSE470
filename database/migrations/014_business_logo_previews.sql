-- Keep the original upload for future edits and derive the display image once.
ALTER TABLE businesses ADD COLUMN IF NOT EXISTS logo_preview BYTEA;
