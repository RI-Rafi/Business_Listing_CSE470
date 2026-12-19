BEGIN;

ALTER TABLE feature_requests
  ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'working', 'rejected', 'completed')),
  ADD COLUMN IF NOT EXISTS admin_message VARCHAR(2000);

COMMIT;
