-- An account CoGra deletes itself (auth.md "Deletion by CoGra"): the same
-- row the holder's own deletion has, so the same executor finishes it,
-- with the cause the operator named. Such a deletion mails no link and has
-- no grace, so its row carries no token and is claimed as it is written:
-- it never waits, never expires and cannot be cancelled. It always takes
-- the content.
--
-- `cause` is NULL on the holder's own deletion. Who at CoGra carried it
-- out is recorded nowhere.
ALTER TABLE auth_account_deletions
    ALTER COLUMN deletion_token_hash DROP NOT NULL,
    ADD COLUMN cause TEXT CHECK (cause IN ('rules', 'legal')),
    ADD CONSTRAINT auth_account_deletions_link_iff_holders
        CHECK ((cause IS NULL) = (deletion_token_hash IS NOT NULL)),
    ADD CONSTRAINT auth_account_deletions_platform_runs_at_once
        CHECK (cause IS NULL OR (executed_at IS NOT NULL AND include_content));
