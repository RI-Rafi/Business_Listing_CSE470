BEGIN;

CREATE TABLE IF NOT EXISTS deals (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  product_id UUID REFERENCES products(id) ON DELETE SET NULL,
  kind VARCHAR(20) NOT NULL DEFAULT 'deal',
  title VARCHAR(160) NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  discount_percent NUMERIC(5, 2),
  original_price NUMERIC(12, 2),
  sale_price NUMERIC(12, 2),
  expires_at TIMESTAMPTZ,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT deals_valid_discount CHECK (discount_percent IS NULL OR (discount_percent >= 0 AND discount_percent <= 100)),
  CONSTRAINT deals_valid_kind CHECK (kind IN ('deal', 'restock'))
);

ALTER TABLE notifications
  ADD COLUMN IF NOT EXISTS is_deleted BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS responded_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS response VARCHAR(20),
  ADD COLUMN IF NOT EXISTS expires_at TIMESTAMPTZ;

CREATE INDEX IF NOT EXISTS idx_deals_business_active ON deals(business_id, is_active, expires_at);
CREATE INDEX IF NOT EXISTS idx_notifications_user_inbox ON notifications(user_id, is_deleted, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_notifications_cleanup ON notifications(created_at) WHERE is_deleted = TRUE;

CREATE OR REPLACE FUNCTION delete_old_notifications() RETURNS INTEGER AS $$
DECLARE deleted_count INTEGER;
BEGIN
  DELETE FROM notifications
  WHERE (is_deleted = TRUE AND deleted_at IS NOT NULL AND deleted_at < NOW() - INTERVAL '30 days')
     OR (expires_at IS NOT NULL AND expires_at < NOW());
  GET DIAGNOSTICS deleted_count = ROW_COUNT;
  RETURN deleted_count;
END;
$$ LANGUAGE plpgsql;

COMMIT;
