BEGIN;

CREATE TABLE IF NOT EXISTS transactions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id UUID NOT NULL REFERENCES orders(id),
  customer_id UUID NOT NULL REFERENCES users(id),
  business_id UUID NOT NULL REFERENCES businesses(id),
  subtotal NUMERIC(12, 2) NOT NULL CHECK (subtotal > 0),
  service_charge NUMERIC(12, 2) NOT NULL CHECK (service_charge >= 0),
  total NUMERIC(12, 2) NOT NULL CHECK (total = subtotal + service_charge),
  currency VARCHAR(3) NOT NULL DEFAULT 'BDT',
  method VARCHAR(12) NOT NULL CHECK (method IN ('sslcommerz', 'cod')),
  status VARCHAR(12) NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'paid', 'failed', 'cancelled')),
  gateway_tran_id VARCHAR(30) UNIQUE,
  gateway_val_id VARCHAR(50) UNIQUE,
  -- Keep the invoice readable even if a product or account is renamed.
  product_name VARCHAR(160) NOT NULL,
  business_name VARCHAR(160) NOT NULL,
  customer_name VARCHAR(120) NOT NULL,
  delivery_phone VARCHAR(20) NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS transactions_customer_created ON transactions(customer_id, created_at DESC);
CREATE INDEX IF NOT EXISTS transactions_created ON transactions(created_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS transactions_one_paid_per_order ON transactions(order_id) WHERE status = 'paid';

COMMIT;
