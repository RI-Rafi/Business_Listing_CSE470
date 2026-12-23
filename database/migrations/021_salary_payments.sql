BEGIN;

-- A worker can leave and rejoin a shop. Keep receipts tied to their account,
-- even after the owner frees the seat.
CREATE TABLE IF NOT EXISTS salary_payments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES businesses(id),
  owner_id UUID NOT NULL REFERENCES users(id),
  worker_id UUID NOT NULL REFERENCES users(id),
  work_month VARCHAR(7) NOT NULL CHECK (work_month ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
  earned NUMERIC(16,2) NOT NULL CHECK (earned > 0),
  total NUMERIC(16,2) NOT NULL CHECK (total > 0 AND total <= earned),
  currency VARCHAR(3) NOT NULL DEFAULT 'BDT' CHECK (currency = 'BDT'),
  method TEXT NOT NULL CHECK (method IN ('cash','sslcommerz','demo')),
  status TEXT NOT NULL CHECK (status IN ('pending','paid','simulated','failed','cancelled')),
  demo_channel TEXT,
  gateway_tran_id VARCHAR(30) UNIQUE,
  gateway_val_id VARCHAR(50) UNIQUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT statement_timestamp(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT statement_timestamp(),
  CHECK ((method = 'cash') = (status = 'paid')),
  CHECK ((method = 'sslcommerz') = (gateway_tran_id IS NOT NULL)),
  CHECK (method <> 'sslcommerz' OR status <> 'simulated' OR gateway_val_id IS NOT NULL)
);
CREATE INDEX IF NOT EXISTS salary_payments_worker ON salary_payments(worker_id, created_at DESC);
-- Further work in the same month can be paid once the earned total increases.
CREATE UNIQUE INDEX IF NOT EXISTS salary_payments_once
  ON salary_payments(business_id, worker_id, work_month, earned, status)
  WHERE status IN ('paid','simulated');
CREATE UNIQUE INDEX IF NOT EXISTS salary_payments_pending
  ON salary_payments(business_id, worker_id, work_month) WHERE status='pending';

COMMIT;
