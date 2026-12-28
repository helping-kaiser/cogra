//! The migration that clears the picture descriptions still stored on
//! removed versions (data-model.md "Display-content versioning"): it
//! empties the text on every tombstoned version's placements and leaves
//! every other row as it stands. Requires a live Postgres (`make up`).
//!
//! The test replays the migration set by hand up to the migration under
//! test, the way sqlx applies each: one file, one transaction.

use std::path::{Path, PathBuf};

use sqlx::PgPool;

const UNDER_TEST: &str = "20261224000000_removed_descriptions.sql";

fn migrations() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR")).join("../../migrations")
}

async fn apply(pool: &PgPool, path: &Path) {
    let text = std::fs::read_to_string(path).expect("a readable migration");
    let mut tx = pool.begin().await.expect("begin");
    sqlx::raw_sql(&text)
        .execute(&mut *tx)
        .await
        .unwrap_or_else(|e| panic!("{}: {e}", path.display()));
    tx.commit().await.expect("commit");
}

/// Applies every migration that precedes the one under test, in order.
async fn migrate_to_just_before(pool: &PgPool) {
    let mut files: Vec<PathBuf> = std::fs::read_dir(migrations())
        .expect("the migrations directory")
        .filter_map(|entry| entry.ok().map(|e| e.path()))
        .filter(|path| {
            path.file_name()
                .and_then(|n| n.to_str())
                .is_some_and(|n| n.ends_with(".sql") && n < UNDER_TEST)
        })
        .collect();
    files.sort();
    for path in files {
        apply(pool, &path).await;
    }
}

/// A post and a comment, each with a removed version, a superseded one
/// and a current one, and one described picture on every version. The
/// removed versions are as a removal left them before their descriptions
/// went too: words gone, reason set, text on the placement.
const LEFTOVERS: &str = "
INSERT INTO actors (id, kind, handle)
VALUES ('00000000-0000-0000-0000-00000000000a', 'user', 'ada');
INSERT INTO media_attachments
    (id, author_id, digest, digest_algo, storage_key, mime_type, size_bytes,
     state, scale)
VALUES ('00000000-0000-0000-0000-00000000000b',
        '00000000-0000-0000-0000-00000000000a',
        '\\x01', 'sha256', 'b.webp', 'image/webp', 1, 'ready', 'post');

INSERT INTO posts (id, author_id, l1_node_id, license)
VALUES ('00000000-0000-0000-0000-00000000000c',
        '00000000-0000-0000-0000-00000000000a', 'post-node', 'a=0;o=0');
INSERT INTO post_versions (post_id, content, redaction_reason, created_at)
VALUES ('00000000-0000-0000-0000-00000000000c', '', 'user-content-removal', '2026-01-01Z'),
       ('00000000-0000-0000-0000-00000000000c', '', NULL, '2026-01-02Z'),
       ('00000000-0000-0000-0000-00000000000c', '', NULL, '2026-01-03Z');
INSERT INTO post_attachments
    (post_version_id, attachment_id, display_order, is_cover, alt_text)
SELECT version_id, '00000000-0000-0000-0000-00000000000b', 0, TRUE,
       'post ' || EXTRACT(DAY FROM created_at AT TIME ZONE 'UTC')
FROM post_versions;

INSERT INTO comments (id, target_id, target_type, author_id, l1_node_id, license)
VALUES ('00000000-0000-0000-0000-00000000000d',
        '00000000-0000-0000-0000-00000000000c', 'post',
        '00000000-0000-0000-0000-00000000000a', 'comment-node', 'a=0;o=0');
INSERT INTO comment_versions (comment_id, content, redaction_reason, created_at)
VALUES ('00000000-0000-0000-0000-00000000000d', '', 'user-account-deletion', '2026-01-01Z'),
       ('00000000-0000-0000-0000-00000000000d', 'words', NULL, '2026-01-02Z'),
       ('00000000-0000-0000-0000-00000000000d', 'words', NULL, '2026-01-03Z');
INSERT INTO comment_attachments
    (comment_version_id, attachment_id, display_order, alt_text)
SELECT version_id, '00000000-0000-0000-0000-00000000000b', 0,
       'comment ' || EXTRACT(DAY FROM created_at AT TIME ZONE 'UTC')
FROM comment_versions;
";

/// Every placement's description, posts before comments, oldest version
/// first.
async fn descriptions(pool: &PgPool) -> Vec<Option<String>> {
    sqlx::query_scalar(
        "SELECT alt_text FROM (
             SELECT 0 AS side, post_version_id AS version, alt_text FROM post_attachments
             UNION ALL
             SELECT 1, comment_version_id, alt_text FROM comment_attachments
         ) placements ORDER BY side, version",
    )
    .fetch_all(pool)
    .await
    .expect("placements")
}

/// On a database that holds removed versions with their descriptions, the
/// migration empties those and no others, deletes no placement, and says
/// the same when it runs over its own result.
///
/// The migration clears the descriptions left on removed versions, and only those.
/// ´claim:migrations:left-over-descriptions-are-cleared´
#[sqlx::test(migrations = false)]
async fn the_migration_clears_the_descriptions_of_removed_versions_alone(pool: PgPool) {
    migrate_to_just_before(&pool).await;
    sqlx::raw_sql(LEFTOVERS)
        .execute(&pool)
        .await
        .expect("seeds");
    let some = |text: &str| Some(text.to_string());
    assert_eq!(
        descriptions(&pool).await,
        vec![
            some("post 1"),
            some("post 2"),
            some("post 3"),
            some("comment 1"),
            some("comment 2"),
            some("comment 3"),
        ]
    );

    let cleared = vec![
        None,
        some("post 2"),
        some("post 3"),
        None,
        some("comment 2"),
        some("comment 3"),
    ];
    let under_test = migrations().join(UNDER_TEST);
    apply(&pool, &under_test).await;
    assert_eq!(descriptions(&pool).await, cleared);
    apply(&pool, &under_test).await;
    assert_eq!(descriptions(&pool).await, cleared);
}
