-- Keep each photo identifiable even after its gallery position is reused.
ALTER TABLE product_photos ADD COLUMN IF NOT EXISTS id UUID NOT NULL DEFAULT gen_random_uuid();
CREATE UNIQUE INDEX IF NOT EXISTS product_photos_id_idx ON product_photos (id);
