BEGIN;

CREATE TABLE IF NOT EXISTS assistant_conversations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title VARCHAR(120) NOT NULL DEFAULT 'New chat',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_assistant_conversations_user
  ON assistant_conversations(user_id, updated_at DESC);

ALTER TABLE assistant_messages
  ADD COLUMN IF NOT EXISTS conversation_id UUID REFERENCES assistant_conversations(id) ON DELETE CASCADE;

CREATE INDEX IF NOT EXISTS idx_assistant_messages_conv
  ON assistant_messages(conversation_id, created_at ASC);

-- Backfill any pre-existing unthreaded messages into one legacy thread per user.
DO $$
DECLARE
  rec RECORD;
  new_conv_id UUID;
BEGIN
  FOR rec IN
    SELECT user_id, MIN(created_at) AS first_at, MAX(created_at) AS last_at
    FROM assistant_messages
    WHERE conversation_id IS NULL
    GROUP BY user_id
  LOOP
    INSERT INTO assistant_conversations (user_id, title, created_at, updated_at)
    VALUES (rec.user_id, 'Previous conversation', rec.first_at, rec.last_at)
    RETURNING id INTO new_conv_id;

    UPDATE assistant_messages
    SET conversation_id = new_conv_id
    WHERE user_id = rec.user_id AND conversation_id IS NULL;
  END LOOP;
END $$;

COMMIT;
