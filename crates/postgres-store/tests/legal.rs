//! The legal tables (data-model.md "Legal texts"): who counts as having
//! accepted the first Terms version when versions reach a world with
//! accounts in it, and what the store refuses to hold. Requires Postgres
//! (`make up`).

use chrono::{DateTime, Utc};
use postgres_store::genesis;
use postgres_store::legal::{self, Document};
use sqlx::PgPool;
use uuid::Uuid;

/// The migration under test, by its file name's version.
const LEGAL_VERSIONS: &str = "20261222150000";

/// Applies every workspace migration whose file name `wanted` selects, in
/// order, one file to a transaction as sqlx applies them.
async fn apply_migrations(pool: &PgPool, wanted: impl Fn(&str) -> bool) {
    let dir = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../../migrations");
    let mut names: Vec<String> = std::fs::read_dir(&dir)
        .expect("the migrations directory")
        .filter_map(|entry| entry.ok()?.file_name().into_string().ok())
        .filter(|name| name.ends_with(".sql") && wanted(name))
        .collect();
    names.sort();
    for name in names {
        let text = std::fs::read_to_string(dir.join(&name)).expect("a readable migration");
        let mut tx = pool.begin().await.expect("begin");
        sqlx::raw_sql(&text)
            .execute(&mut *tx)
            .await
            .unwrap_or_else(|e| panic!("{name}: {e}"));
        tx.commit().await.expect("commit");
    }
}

/// An account registered at `registered`.
async fn account(pool: &PgPool, handle: &str, registered: DateTime<Utc>) -> Uuid {
    let id = Uuid::new_v4();
    let mut conn = pool.acquire().await.expect("conn");
    genesis::insert_actor(
        &mut conn,
        id,
        "user",
        handle,
        handle.as_bytes(),
        &format!("address-{handle}"),
    )
    .await
    .expect("actor");
    drop(conn);
    genesis::insert_credentials(pool, id, &format!("{handle}@example.com"), "hash")
        .await
        .expect("credentials");
    sqlx::query("UPDATE user_credentials SET created_at = $2 WHERE actor_id = $1")
        .bind(id)
        .bind(registered)
        .execute(pool)
        .await
        .expect("dates");
    id
}

/// Every account that stood before versions existed accepted the first
/// Terms version when it registered; one whose deletion executed keeps no
/// acceptance; an account made afterwards is not covered by the backfill.
///
/// An account from before versions existed counts as having accepted the first at its registration.
/// ´claim:legal:earlier-accounts-accepted-the-first-version-at-registration´
#[sqlx::test(migrations = false)]
async fn earlier_accounts_accepted_the_first_version_at_registration(pool: PgPool) {
    apply_migrations(&pool, |name| name < LEGAL_VERSIONS).await;
    let registered = DateTime::from_timestamp(1_790_000_000, 0).expect("in range");
    let standing = account(&pool, "standing", registered).await;
    let deleted = account(&pool, "deleted", registered).await;
    sqlx::query(
        "INSERT INTO auth_account_deletions
             (user_id, deletion_token_hash, token_expires_at,
              confirmed_at, scheduled_for, executed_at)
         VALUES ($1, 'token', NOW(), NOW(), NOW(), NOW())",
    )
    .bind(deleted)
    .execute(&pool)
    .await
    .expect("deletion");

    apply_migrations(&pool, |name| name >= LEGAL_VERSIONS).await;
    let later = account(&pool, "later", Utc::now()).await;

    let rows: Vec<(Uuid, i32, DateTime<Utc>)> =
        sqlx::query_as("SELECT user_id, version, accepted_at FROM auth_terms_acceptances")
            .fetch_all(&pool)
            .await
            .expect("rows");
    assert_eq!(rows, vec![(standing, 1, registered)]);
    assert_eq!(
        legal::terms_to_accept(&pool, standing)
            .await
            .expect("reads"),
        None
    );
    let waiting = legal::terms_to_accept(&pool, later).await.expect("reads");
    assert_eq!(
        waiting,
        legal::in_force(&pool, Document::Terms)
            .await
            .expect("reads")
    );
    assert_eq!(waiting.map(|v| v.version), Some(1));
}

/// A version never applies before it is announced.
///
/// The store refuses a version that would apply before its announcement.
/// ´claim:legal:no-version-applies-before-its-announcement´
#[sqlx::test(migrations = "../../migrations")]
async fn no_version_applies_before_its_announcement(pool: PgPool) {
    let refused = sqlx::query(
        "INSERT INTO legal_versions (document, version, announced_at, applies_from)
         VALUES ('terms', 2, NOW(), NOW() - INTERVAL '1 second')",
    )
    .execute(&pool)
    .await
    .expect_err("refuses");
    let constraint = refused
        .as_database_error()
        .and_then(|e| e.constraint())
        .map(str::to_string);
    assert_eq!(
        constraint.as_deref(),
        Some("legal_versions_announced_before_applying")
    );
}

/// The documents are the Terms, the Privacy Policy and the Imprint, each
/// seeded with a version in force; no other name is held.
///
/// The store holds versions of the three legal documents and refuses any other.
/// ´claim:legal:only-the-three-documents-have-versions´
#[sqlx::test(migrations = "../../migrations")]
async fn only_the_three_documents_have_versions(pool: PgPool) {
    let seeded: Vec<(String, i32)> = sqlx::query_as(
        "SELECT document, version FROM legal_versions
         WHERE applies_from <= NOW() ORDER BY document",
    )
    .fetch_all(&pool)
    .await
    .expect("rows");
    assert_eq!(
        seeded,
        ["imprint", "privacy_policy", "terms"].map(|name| (name.to_string(), 1))
    );

    let refused = sqlx::query(
        "INSERT INTO legal_versions (document, version, announced_at, applies_from)
         VALUES ('cookies', 1, NOW(), NOW())",
    )
    .execute(&pool)
    .await
    .expect_err("refuses");
    let constraint = refused
        .as_database_error()
        .and_then(|e| e.constraint())
        .map(str::to_string);
    assert_eq!(constraint.as_deref(), Some("legal_versions_document_check"));
}
