BEGIN;

-- Editable examples are kept out of the payroll ledger entirely.
CREATE TABLE IF NOT EXISTS salary_demos (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  worker_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  owner_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  work_month VARCHAR(7) NOT NULL,
  total NUMERIC(12,2) NOT NULL CHECK (total > 0 AND total <= 500000),
  demo_channel TEXT NOT NULL CHECK (demo_channel IN ('Cash salary','bKash','Nagad','Visa','Mastercard')),
  status TEXT NOT NULL CHECK (status IN ('simulated','failed','cancelled')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT statement_timestamp()
);

CREATE INDEX IF NOT EXISTS salary_demos_business ON salary_demos(business_id, worker_id);
CREATE INDEX IF NOT EXISTS salary_demos_worker ON salary_demos(worker_id);

COMMIT;
