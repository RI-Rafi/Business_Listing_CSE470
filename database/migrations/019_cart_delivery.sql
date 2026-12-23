BEGIN;

-- Old orders were delivery only and had no delivery fee.
ALTER TABLE orders ADD COLUMN IF NOT EXISTS fulfillment VARCHAR(10) NOT NULL DEFAULT 'delivery'
  CHECK (fulfillment IN ('delivery', 'pickup'));
ALTER TABLE order_items ADD COLUMN IF NOT EXISTS product_name VARCHAR(160);

ALTER TABLE transactions
  ADD COLUMN IF NOT EXISTS delivery_fee NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (delivery_fee >= 0),
  ADD COLUMN IF NOT EXISTS demo_channel VARCHAR(20),
  DROP CONSTRAINT IF EXISTS transactions_check,
  DROP CONSTRAINT IF EXISTS transactions_method_check,
  DROP CONSTRAINT IF EXISTS transactions_status_check;

ALTER TABLE transactions
  ADD CONSTRAINT transactions_check CHECK (total = subtotal + service_charge + delivery_fee),
  ADD CONSTRAINT transactions_method_check CHECK (method IN ('cod', 'sslcommerz', 'demo')),
  ADD CONSTRAINT transactions_status_check CHECK (
    (method = 'demo' AND status IN ('simulated', 'failed', 'cancelled') AND gateway_tran_id IS NULL)
    OR (method <> 'demo' AND status IN ('pending', 'paid', 'failed', 'cancelled'))
  );

CREATE INDEX IF NOT EXISTS transactions_business_created ON transactions(business_id, created_at DESC);
CREATE INDEX IF NOT EXISTS order_items_order_id ON order_items(order_id);

COMMIT;
