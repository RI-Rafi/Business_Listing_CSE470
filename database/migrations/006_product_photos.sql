CREATE TABLE IF NOT EXISTS product_photos (
  product_id UUID NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  position SMALLINT NOT NULL CHECK (position BETWEEN 1 AND 3),
  content_type TEXT NOT NULL CHECK (content_type IN ('image/jpeg', 'image/png', 'image/webp')),
  image_data BYTEA NOT NULL CHECK (octet_length(image_data) BETWEEN 1 AND 8388608),
  PRIMARY KEY (product_id, position)
);
