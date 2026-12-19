BEGIN;

-- Only promote the existing account. Public registration cannot grant admin access.
UPDATE users SET role = 'admin', updated_at = NOW()
WHERE email = 'admin@gmail.com' AND role <> 'admin';

CREATE TABLE IF NOT EXISTS feature_requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  requester_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  -- Preserve the shop ID even if its owner deletes the shop later.
  business_id UUID NOT NULL,
  feature_name VARCHAR(120) NOT NULL CHECK (btrim(feature_name) <> ''),
  description VARCHAR(4000) NOT NULL CHECK (btrim(description) <> ''),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  read_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS feature_requests_newest ON feature_requests (created_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS feature_requests_unread ON feature_requests (id) WHERE read_at IS NULL;

COMMIT;
