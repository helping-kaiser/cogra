//! The migration that empties the throttle table (data-model.md
//! `auth_rate_limits`): rows written before it hold plain mail and network
//! addresses, and none survives it. Requires a live Postgres (`make up`).
//!
//! The test replays the migration set by hand up to the migration under
//! test, the way sqlx applies each: one file, one transaction.

use std::path::{Path, PathBuf};

use sqlx::PgPool;

const UNDER_TEST: &str = "20261228000000_rate_limit_opaque_keys.sql";

/// Applies the migrations whose file name `wanted` takes, in order.
async fn apply(pool: &PgPool, wanted: impl Fn(&str) -> bool) {
    let directory = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../migrations");
    let mut files: Vec<PathBuf> = std::fs::read_dir(directory)
        .expect("the migrations directory")
        .filter_map(|entry| entry.ok().map(|e| e.path()))
        .filter(|path| {
            path.file_name()
                .and_then(|n| n.to_str())
                .is_some_and(|n| n.ends_with(".sql") && wanted(n))
        })
        .collect();
    files.sort();
    for path in files {
        let text = std::fs::read_to_string(&path).expect("a readable migration");
        let mut tx = pool.begin().await.expect("begin");
        sqlx::raw_sql(&text)
            .execute(&mut *tx)
            .await
            .unwrap_or_else(|e| panic!("{}: {e}", path.display()));
        tx.commit().await.expect("commit");
    }
}

/// A counted row, a blocking one, and one of an account limit.
///
/// The migration to opaque throttle keys leaves no row that was written before it, and the key column carries its new name.
/// ´claim:migrations:no-plain-throttle-row-survives´
#[sqlx::test(migrations = false)]
async fn the_migration_leaves_no_throttle_row(pool: PgPool) {
    apply(&pool, |name| name < UNDER_TEST).await;
    sqlx::raw_sql(
        "INSERT INTO auth_rate_limits (scope, key, window_start, count, failures, blocked_until)
         VALUES ('login_ip', '203.0.113.77', now(), 3, 0, NULL),
                ('login_email', 'ghost@example.com', now(), 0, 9, now() + interval '1 hour'),
                ('sign_any', '00000000-0000-0000-0000-00000000000a', now(), 1, 0, NULL)",
    )
    .execute(&pool)
    .await
    .expect("rows");

    apply(&pool, |name| name >= UNDER_TEST).await;
    let left: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM auth_rate_limits")
        .fetch_one(&pool)
        .await
        .expect("count");
    assert_eq!(left, 0, "rows written before the migration are left");

    let key_columns: Vec<String> = sqlx::query_scalar(
        "SELECT column_name::text FROM information_schema.columns
         WHERE table_schema = current_schema() AND table_name = 'auth_rate_limits'
           AND column_name LIKE '%key%'",
    )
    .fetch_all(&pool)
    .await
    .expect("columns");
    assert_eq!(key_columns, ["opaque_key"]);
}
