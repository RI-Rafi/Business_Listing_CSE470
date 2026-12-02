BEGIN;

ALTER TABLE businesses ADD COLUMN IF NOT EXISTS website_url TEXT;

DO $$ BEGIN
  CREATE TYPE shop_event_type AS ENUM (
    'impression',
    'business_click',
    'shop_visit',
    'website_view',
    'interaction',
    'grocery_order'
  );
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

CREATE TABLE IF NOT EXISTS shop_analytics_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  session_id VARCHAR(120),
  event_type shop_event_type NOT NULL,
  source VARCHAR(60) NOT NULL DEFAULT 'businesses_page',
  metadata JSONB NOT NULL DEFAULT '{}'::JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_shop_analytics_business_type_created
  ON shop_analytics_events(business_id, event_type, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_shop_analytics_created
  ON shop_analytics_events(created_at DESC);

COMMIT;
