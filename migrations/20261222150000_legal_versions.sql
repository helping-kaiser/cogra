-- The Terms and Privacy Policy as versions, and who accepted which Terms
-- version (data-model.md "Legal texts", "Authentication state"; auth.md
-- "Accepting the Terms").

CREATE TABLE legal_versions (
    document     TEXT        NOT NULL CHECK (document IN ('terms', 'privacy_policy')),
    version      INTEGER     NOT NULL CHECK (version > 0),
    announced_at TIMESTAMPTZ NOT NULL,
    applies_from TIMESTAMPTZ NOT NULL,
    PRIMARY KEY (document, version),
    CONSTRAINT legal_versions_announced_before_applying
        CHECK (applies_from >= announced_at)
);

COMMENT ON COLUMN legal_versions.version IS
    'The version''s number within its document: 1, 2, 3, in the order announced.';

CREATE TABLE legal_texts (
    document TEXT    NOT NULL,
    version  INTEGER NOT NULL,
    language TEXT    NOT NULL CHECK (language ~ '^[a-z]{2,3}(-[A-Za-z0-9]{2,8})*$'),
    body     TEXT    NOT NULL CHECK (body <> ''),
    PRIMARY KEY (document, version, language),
    FOREIGN KEY (document, version) REFERENCES legal_versions (document, version)
);

COMMENT ON COLUMN legal_texts.language IS 'The text''s language as a BCP 47 tag.';
COMMENT ON COLUMN legal_texts.body IS
    'Markdown, sections from the second heading level down; the page supplies the title.';

-- Only the Terms are ever accepted, so the document is fixed; it is a
-- column so that the foreign key can name the version's whole key.
CREATE TABLE auth_terms_acceptances (
    user_id     UUID        NOT NULL REFERENCES actors(id) ON DELETE CASCADE,
    document    TEXT        NOT NULL DEFAULT 'terms' CHECK (document = 'terms'),
    version     INTEGER     NOT NULL,
    accepted_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (user_id, version),
    FOREIGN KEY (document, version) REFERENCES legal_versions (document, version)
);

-- The first version of each document, in force from here on. The text is
-- a placeholder: the final text replaces it before release, by a later
-- migration.
INSERT INTO legal_versions (document, version, announced_at, applies_from)
VALUES ('terms', 1, NOW(), NOW()),
       ('privacy_policy', 1, NOW(), NOW());

INSERT INTO legal_texts (document, version, language, body)
VALUES
    ('terms', 1, 'en',
     E'## Placeholder\n\nThis is placeholder text. It is not the CoGra Terms and has no legal effect.\n\n## What stands here later\n\nThe final CoGra Terms replace this text before release.\n'),
    ('privacy_policy', 1, 'en',
     E'## Placeholder\n\nThis is placeholder text. It is not the CoGra Privacy Policy and has no legal effect.\n\n## What stands here later\n\nThe final CoGra Privacy Policy replaces this text before release.\n');

-- Backfill: an account registered before versions existed counts as
-- having accepted the first Terms version when it registered. An account
-- whose deletion executed keeps no acceptance, so it gets none.
INSERT INTO auth_terms_acceptances (user_id, version, accepted_at)
SELECT c.actor_id, 1, c.created_at
FROM user_credentials c
WHERE NOT EXISTS (
    SELECT 1 FROM auth_account_deletions d
    WHERE d.user_id = c.actor_id AND d.executed_at IS NOT NULL
);
