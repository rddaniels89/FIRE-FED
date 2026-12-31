-- Admin page: the action record, and how to make an account an admin
-- Run this SQL in your Supabase SQL Editor. Safe to run repeatedly.

-- Every action taken from /admin is written here before it runs, and updated
-- with how it ended. Without this table the page still loads, but every action
-- is refused, so nothing can change an account without leaving a record.
CREATE TABLE IF NOT EXISTS admin_actions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
  admin_user_id UUID NOT NULL,
  action TEXT NOT NULL,
  -- Not a foreign key: the record of a deletion has to outlive the account.
  -- No email is stored, so a deleted person's address does not linger here.
  target_user_id UUID NOT NULL,
  outcome TEXT NOT NULL DEFAULT 'started' CHECK (outcome IN ('started', 'done', 'failed')),
  detail TEXT
);

CREATE INDEX IF NOT EXISTS admin_actions_created_at_idx ON admin_actions(created_at DESC);

ALTER TABLE admin_actions ENABLE ROW LEVEL SECURITY;

-- Intentionally no policies: only the server, using the service role key, reads
-- or writes this table.

COMMENT ON TABLE admin_actions IS 'Record of every action taken from the admin page.';

NOTIFY pgrst, 'reload schema';

-- Make one account an admin. Replace the address, then run this statement.
-- app_metadata cannot be changed by the user, unlike user_metadata.
--
--   UPDATE auth.users
--   SET raw_app_meta_data = COALESCE(raw_app_meta_data, '{}'::jsonb) || '{"is_admin": true}'::jsonb
--   WHERE email = 'you@example.com';
--
-- Take it away again:
--
--   UPDATE auth.users
--   SET raw_app_meta_data = raw_app_meta_data - 'is_admin'
--   WHERE email = 'you@example.com';
