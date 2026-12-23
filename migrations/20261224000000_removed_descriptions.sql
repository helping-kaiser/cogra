-- A picture's description is the author's own text, held on the placement
-- (data-model.md "Display-content versioning"): a tombstoned version keeps
-- its placements and holds no description on them. Rows tombstoned before
-- the removal emptied it still carry the text; this empties those. The
-- version's redaction_reason is the mark, and no row is deleted.

UPDATE post_attachments a
SET alt_text = NULL
FROM post_versions v
WHERE v.version_id = a.post_version_id
  AND v.redaction_reason IS NOT NULL
  AND a.alt_text IS NOT NULL;

UPDATE comment_attachments a
SET alt_text = NULL
FROM comment_versions v
WHERE v.version_id = a.comment_version_id
  AND v.redaction_reason IS NOT NULL
  AND a.alt_text IS NOT NULL;
