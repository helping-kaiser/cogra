-- The freezes CoGra put on accounts, one row per freeze and kind, and when
-- each began and ended (auth.md "A frozen account"). The row without an end
-- is the one that stands; a hold that becomes an ordinary freeze ends its
-- row and begins another at the same instant. A row is never rewritten to
-- another kind and never deleted while its account exists.
CREATE TABLE auth_account_freezes (
    id       UUID        PRIMARY KEY,
    user_id  UUID        NOT NULL REFERENCES actors(id) ON DELETE CASCADE,
    kind     TEXT        NOT NULL CHECK (kind IN ('ordinary', 'hold')),
    began_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    ended_at TIMESTAMPTZ,
    CONSTRAINT auth_account_freezes_ends_after_it_began
        CHECK (ended_at >= began_at)
);

CREATE UNIQUE INDEX auth_account_freezes_one_standing
    ON auth_account_freezes (user_id) WHERE ended_at IS NULL;
CREATE INDEX auth_account_freezes_user_idx
    ON auth_account_freezes (user_id, began_at);
