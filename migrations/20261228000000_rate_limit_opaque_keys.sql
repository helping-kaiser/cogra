-- A throttle row holds no address (auth.md "Per-endpoint rate limits"):
-- a limit counted by a mail or a network address is keyed by a hash of it
-- under a key only the server holds. The rows written before that hold
-- plain addresses, so they go, and every limit starts afresh once.
-- TRUNCATE rather than DELETE: it leaves no dead row on disk that still
-- carries one.
TRUNCATE auth_rate_limits;
ALTER TABLE auth_rate_limits RENAME COLUMN key TO opaque_key;
COMMENT ON COLUMN auth_rate_limits.opaque_key IS
    'What the limit counts by: for a mail or network address its keyed hash (HMAC-SHA-256, hex), never the address; for an account or an invite link its random id.';
