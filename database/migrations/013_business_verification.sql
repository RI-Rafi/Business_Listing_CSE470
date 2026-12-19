BEGIN;

-- Keep current publication and suspension decisions. Reset legacy badges once.
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid='businesses'::regclass
                 AND attname='verification_pending' AND NOT attisdropped) THEN
    ALTER TABLE businesses ADD COLUMN verification_pending BOOLEAN NOT NULL DEFAULT FALSE;
    UPDATE businesses SET is_verified=FALSE WHERE is_verified;
    ALTER TABLE businesses ADD CONSTRAINT verification_pending_private
      CHECK (NOT verification_pending OR (status='pending' AND NOT is_verified));
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS business_verification_codes (
  business_id UUID PRIMARY KEY REFERENCES businesses(id) ON DELETE CASCADE,
  owner_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  email VARCHAR(254) NOT NULL,
  digest TEXT,
  attempts INTEGER NOT NULL DEFAULT 0,
  sent_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  verified_at TIMESTAMPTZ
);

-- Only the latest application is retained. These photos have no public URLs.
CREATE TABLE IF NOT EXISTS business_verifications (
  business_id UUID PRIMARY KEY REFERENCES businesses(id) ON DELETE CASCADE,
  id UUID UNIQUE NOT NULL DEFAULT gen_random_uuid(),
  email VARCHAR(254) NOT NULL,
  verified_at TIMESTAMPTZ NOT NULL,
  license_photo BYTEA NOT NULL,
  shop_photos BYTEA[] NOT NULL CHECK (cardinality(shop_photos) BETWEEN 1 AND 3),
  latitude DOUBLE PRECISION NOT NULL CHECK (latitude BETWEEN -90 AND 90),
  longitude DOUBLE PRECISION NOT NULL CHECK (longitude BETWEEN -180 AND 180),
  accuracy DOUBLE PRECISION CHECK (accuracy >= 0),
  submitted_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  reviewed_at TIMESTAMPTZ,
  reviewed_by UUID REFERENCES users(id) ON DELETE SET NULL,
  rejection_reason VARCHAR(2000)
);

COMMIT;
