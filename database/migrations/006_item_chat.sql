BEGIN;

ALTER TABLE conversations
  ADD COLUMN IF NOT EXISTS product_id UUID REFERENCES products(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS customer_id UUID REFERENCES users(id) ON DELETE CASCADE,
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();

CREATE UNIQUE INDEX IF NOT EXISTS idx_conversations_business_product_customer
  ON conversations(business_id, product_id, customer_id)
  WHERE product_id IS NOT NULL AND customer_id IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_conversations_business_customer_general
  ON conversations(business_id, customer_id)
  WHERE product_id IS NULL AND customer_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_conversations_business_updated
  ON conversations(business_id, updated_at DESC);

CREATE INDEX IF NOT EXISTS idx_conversations_customer_updated
  ON conversations(customer_id, updated_at DESC);

COMMIT;
