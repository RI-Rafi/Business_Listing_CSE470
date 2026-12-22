BEGIN;

CREATE TABLE IF NOT EXISTS product_history (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  product_id UUID REFERENCES products(id) ON DELETE SET NULL,
  product_name VARCHAR(160) NOT NULL,
  changed_by UUID REFERENCES users(id) ON DELETE SET NULL,
  change_type VARCHAR(32) NOT NULL CHECK (change_type IN ('created', 'price_change', 'stock_change', 'price_and_stock')),
  change_source VARCHAR(48) NOT NULL DEFAULT 'owner_edit',
  old_price NUMERIC(12, 2),
  new_price NUMERIC(12, 2),
  old_stock INTEGER,
  new_stock INTEGER,
  stock_delta INTEGER,
  note TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_product_history_business
  ON product_history(business_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_product_history_product
  ON product_history(product_id, created_at DESC);

CREATE TABLE IF NOT EXISTS user_activities (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID REFERENCES businesses(id) ON DELETE CASCADE,
  user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  session_id VARCHAR(120),
  product_id UUID REFERENCES products(id) ON DELETE SET NULL,
  activity_type VARCHAR(64) NOT NULL,
  entity_type VARCHAR(32),
  entity_id UUID,
  summary VARCHAR(240) NOT NULL DEFAULT '',
  metadata JSONB NOT NULL DEFAULT '{}'::JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_user_activities_business
  ON user_activities(business_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_user_activities_type
  ON user_activities(activity_type, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_user_activities_user
  ON user_activities(user_id, created_at DESC);

-- Baseline snapshot for existing active products that have no history rows yet.
INSERT INTO product_history (
  business_id, product_id, product_name, changed_by, change_type, change_source,
  old_price, new_price, old_stock, new_stock, stock_delta, note, created_at
)
SELECT p.business_id,
       p.id,
       p.name,
       b.owner_id,
       'created',
       'baseline',
       NULL,
       p.price,
       NULL,
       p.stock_quantity,
       p.stock_quantity,
       'Initial baseline snapshot',
       p.created_at
FROM products p
JOIN businesses b ON b.id = p.business_id
WHERE p.is_active = TRUE
  AND NOT EXISTS (
    SELECT 1 FROM product_history ph WHERE ph.product_id = p.id
  );

COMMIT;
