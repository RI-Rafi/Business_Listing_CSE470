BEGIN;

CREATE TABLE IF NOT EXISTS reminders (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  business_id UUID REFERENCES businesses(id) ON DELETE SET NULL,
  product_id UUID REFERENCES products(id) ON DELETE SET NULL,
  kind VARCHAR(16) NOT NULL DEFAULT 'good' CHECK (kind IN ('good', 'service')),
  title VARCHAR(160) NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  frequency VARCHAR(20) NOT NULL CHECK (frequency IN ('daily', 'weekly', 'biweekly', 'monthly', 'custom_days')),
  interval_days INTEGER CHECK (interval_days IS NULL OR interval_days BETWEEN 1 AND 365),
  time_of_day TIME NOT NULL DEFAULT '09:00',
  timezone VARCHAR(64) NOT NULL DEFAULT 'Asia/Dhaka',
  next_run_at TIMESTAMPTZ NOT NULL,
  last_sent_at TIMESTAMPTZ,
  end_at TIMESTAMPTZ,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_reminders_due
  ON reminders(next_run_at)
  WHERE is_active = TRUE;

CREATE INDEX IF NOT EXISTS idx_reminders_user
  ON reminders(user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS assistant_messages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role VARCHAR(16) NOT NULL CHECK (role IN ('user', 'assistant')),
  content TEXT NOT NULL,
  payload JSONB NOT NULL DEFAULT '{}'::JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_assistant_messages_user
  ON assistant_messages(user_id, created_at DESC);

COMMIT;
