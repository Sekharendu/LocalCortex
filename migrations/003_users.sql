-- Accounts: people sign in with Firebase Authentication; this table mirrors the ones who
-- have used this install. The id is the Firebase uid (the token's `sub`, an opaque string of
-- up to 128 characters, not a uuid). Everyone who signed up is listed in the Firebase
-- console (Authentication -> Users); this only knows who signed in here.
CREATE TABLE users (
  id            text PRIMARY KEY,
  email         text,
  created_at    timestamptz NOT NULL DEFAULT now(),
  last_seen_at  timestamptz NOT NULL DEFAULT now()
);

-- A Space belongs to one user. Null: from before accounts, or login is turned off
-- (single-user mode). The first user to sign in takes over the null ones.
ALTER TABLE spaces ADD COLUMN user_id text REFERENCES users (id);
CREATE INDEX spaces_user_idx ON spaces (user_id);

-- One General Space per user (and one ownerless one) instead of one overall.
DROP INDEX spaces_one_default_idx;
CREATE UNIQUE INDEX spaces_one_default_per_user_idx ON spaces ((coalesce(user_id, ''))) WHERE is_default;
