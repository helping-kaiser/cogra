-- The Imprint as the third legal document (data-model.md "Legal texts").

ALTER TABLE legal_versions
    DROP CONSTRAINT legal_versions_document_check,
    ADD CONSTRAINT legal_versions_document_check
        CHECK (document IN ('terms', 'privacy_policy', 'imprint'));

-- Its first version, in force from here on: one text, German first and
-- English after it, tagged with BCP 47's `mul` (multiple languages). The
-- text is a placeholder and names nobody: the confirmed text replaces it
-- before release, by a later migration.
INSERT INTO legal_versions (document, version, announced_at, applies_from)
VALUES ('imprint', 1, NOW(), NOW());

INSERT INTO legal_texts (document, version, language, body)
VALUES
    ('imprint', 1, 'mul',
     E'## Platzhalter\n\nPlatzhaltertext. Der Text dieser Seite wird noch geschrieben.\n\n## Placeholder\n\nPlaceholder text. The text of this page is being written.\n');
