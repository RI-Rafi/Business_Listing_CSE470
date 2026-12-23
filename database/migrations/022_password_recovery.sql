-- One row per account, created on first recovery or password change.
-- Accounts without a row use session version zero.
CREATE TABLE IF NOT EXISTS account_password_security (
  user_id UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  session_version INTEGER NOT NULL DEFAULT 0,
  code_digest TEXT,
  attempts INTEGER NOT NULL DEFAULT 0,
  sent_at TIMESTAMPTZ,
  send_window TIMESTAMPTZ,
  send_count INTEGER NOT NULL DEFAULT 0
);
