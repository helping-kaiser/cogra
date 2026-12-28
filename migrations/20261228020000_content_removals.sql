-- The posts and comments CoGra removed by themselves (erasure.md §5), one
-- row per piece: what was removed, why, in which case, by which operator
-- and when. The server's executor finishes a row that carries no
-- finished_at. Never served, never changed but for its end, never deleted.
--
-- The case number and the operator accept a number and nothing else, so
-- no text about a person fits. content_id references no table on purpose:
-- the cleanup of a write that never landed deletes its post or comment,
-- and a reference would block it. author_id has no cascade, so the row
-- outlives the account's deletion, which keeps the actor.
--
-- mark_from is a version id of the piece: at the end of the run a mark
-- counts from this id on. It is the mark the piece wore at the order, or
-- the first id a later version could get.
CREATE TABLE content_removals (
    id          UUID        PRIMARY KEY,
    kind        TEXT        NOT NULL CHECK (kind IN ('post', 'comment')),
    content_id  UUID        NOT NULL UNIQUE,
    node_id     TEXT        NOT NULL,
    author_id   UUID        NOT NULL REFERENCES actors(id),
    cause       TEXT        NOT NULL CHECK (cause IN ('rules', 'legal')),
    case_number TEXT        NOT NULL CHECK (case_number ~ '^C-[0-9]{4}-[0-9]{1,5}$'),
    operator    TEXT        NOT NULL CHECK (operator ~ '^op[0-9]{1,3}$'),
    mark_from   BIGINT      NOT NULL,
    ordered_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    finished_at TIMESTAMPTZ CHECK (finished_at >= ordered_at)
);
CREATE INDEX content_removals_open_idx ON content_removals (ordered_at)
    WHERE finished_at IS NULL;
