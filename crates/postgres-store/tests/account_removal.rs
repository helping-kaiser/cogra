//! The mark a deleted account wears, as the store reads it
//! (data-model.md "Display-content versioning"; erasure.md §2): which
//! version row says who deleted the account and when, and which rows never
//! may. Requires Postgres (`make up`).

use chrono::{DateTime, Utc};
use postgres_store::deletion::redacted_handle;
use postgres_store::genesis;
use postgres_store::removal::{ACCOUNT_REMOVAL, PlatformCause, Removal, account_removals};
use sqlx::PgPool;
use uuid::Uuid;

const AUTHORED: i64 = 1_790_000_000;
const EXECUTED: i64 = 1_790_500_000;
const CLOSED: i64 = 1_790_500_002;

fn at(seconds: i64) -> DateTime<Utc> {
    DateTime::from_timestamp(seconds, 0).expect("in range")
}

/// An account with one profile version row, authored at `AUTHORED`.
async fn account(pool: &PgPool, handle: &str) -> Uuid {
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
    version(pool, id, None, AUTHORED).await;
    id
}

async fn version(pool: &PgPool, id: Uuid, reason: Option<&str>, created: i64) {
    sqlx::query(
        "INSERT INTO actor_profile_versions (actor_id, display_name, redaction_reason, created_at)
         VALUES ($1, '', $2, $3)",
    )
    .bind(id)
    .bind(reason)
    .bind(at(created))
    .execute(pool)
    .await
    .expect("version");
}

/// The claim's stamp, and the blanking of every row the account has.
async fn claimed(pool: &PgPool, id: Uuid) {
    sqlx::query(
        "INSERT INTO auth_account_deletions
             (user_id, deletion_token_hash, token_expires_at,
              confirmed_at, scheduled_for, executed_at)
         VALUES ($1, $2, $3, $3, $3, $3)",
    )
    .bind(id)
    .bind(id.as_bytes().to_vec())
    .bind(at(EXECUTED))
    .execute(pool)
    .await
    .expect("deletion");
    sqlx::query("UPDATE actor_profile_versions SET redaction_reason = $2 WHERE actor_id = $1")
        .bind(id)
        .bind(ACCOUNT_REMOVAL)
        .execute(pool)
        .await
        .expect("blanked");
}

async fn redact_handle(pool: &PgPool, id: Uuid) {
    sqlx::query("UPDATE actors SET handle = $2 WHERE id = $1")
        .bind(id)
        .bind(redacted_handle(id))
        .execute(pool)
        .await
        .expect("handle");
}

/// One read for many accounts. A closed deletion answers its tombstone's
/// reason and instant, and the newest instant before it. Absent are the
/// account that stands, the one whose close has not come, the one no
/// tombstone was written for, and the one whose tombstone names another
/// reason: their blanked rows carry the deletion's reason, but the
/// instants they were authored at.
///
/// An account's removal is read off its deletion's tombstone alone.
/// ´claim:deletion:the-mark-is-read-off-the-tombstone-alone´
#[sqlx::test(migrations = "../../migrations")]
async fn an_account_removal_is_read_off_the_tombstone_alone(pool: PgPool) {
    let deleted = account(&pool, "deleted").await;
    claimed(&pool, deleted).await;
    version(&pool, deleted, Some(ACCOUNT_REMOVAL), CLOSED).await;
    redact_handle(&pool, deleted).await;

    let standing = account(&pool, "standing").await;

    let unfinished = account(&pool, "unfinished").await;
    claimed(&pool, unfinished).await;
    version(&pool, unfinished, Some(ACCOUNT_REMOVAL), CLOSED).await;

    let unmarked = account(&pool, "unmarked").await;
    claimed(&pool, unmarked).await;
    redact_handle(&pool, unmarked).await;

    let other_reason = account(&pool, "other_reason").await;
    claimed(&pool, other_reason).await;
    version(&pool, other_reason, Some("policy"), CLOSED).await;
    redact_handle(&pool, other_reason).await;

    let ids = [deleted, standing, unfinished, unmarked, other_reason];
    let removals = account_removals(&pool, &ids).await.expect("reads");

    assert_eq!(removals.len(), 1, "{removals:?}");
    assert_eq!(
        removals.get(&deleted),
        Some(&Removal {
            reason: ACCOUNT_REMOVAL.to_string(),
            at: at(CLOSED),
            updated_at: Some(at(AUTHORED)),
        })
    );
}

/// A deletion CoGra carried out is an account's removal like the person's
/// own, and the store keeps its cause: each reason comes back as it was
/// written, and names its own cause.
///
/// An account CoGra deleted is marked with the reason that names its cause.
/// ´claim:deletion:a-platform-deletion-keeps-its-cause´
#[sqlx::test(migrations = "../../migrations")]
async fn an_account_removal_keeps_the_platforms_cause(pool: PgPool) {
    for cause in [PlatformCause::Rules, PlatformCause::Legal] {
        let deleted = account(&pool, cause.as_str()).await;
        claimed(&pool, deleted).await;
        version(&pool, deleted, Some(cause.removal_reason()), CLOSED).await;
        redact_handle(&pool, deleted).await;

        let removals = account_removals(&pool, &[deleted]).await.expect("reads");
        let reason = removals.get(&deleted).map(|r| r.reason.as_str());
        assert_eq!(reason, Some(cause.removal_reason()));
        assert_eq!(
            reason.and_then(PlatformCause::of_removal_reason),
            Some(cause)
        );
    }
    assert_eq!(PlatformCause::of_removal_reason(ACCOUNT_REMOVAL), None);
}

/// The row of a deletion by CoGra is written claimed, with its cause, the
/// content in it and no link; the holder's own always has a link and
/// never a cause. The table refuses every mixture, whoever writes it.
///
/// The table holds a deletion as the holder's with a link or as CoGra's with a cause, and nothing between.
/// ´claim:deletion:the-table-tells-the-two-deletions-apart´
#[sqlx::test(migrations = "../../migrations")]
async fn the_table_tells_the_two_deletions_apart(pool: PgPool) {
    let user = account(&pool, "sol").await;
    for (link, cause, content, executed, accepted) in [
        (Some(&b"link"[..]), None, false, false, true),
        (None, Some("rules"), true, true, true),
        (None, Some("legal"), true, true, true),
        (None, None, true, true, false),
        (Some(&b"other"[..]), Some("rules"), true, true, false),
        (None, Some("whim"), true, true, false),
        (None, Some("rules"), false, true, false),
        (None, Some("rules"), true, false, false),
    ] {
        let written = sqlx::query(
            "INSERT INTO auth_account_deletions
                 (user_id, deletion_token_hash, cause, include_content, token_expires_at,
                  confirmed_at, scheduled_for, executed_at)
             VALUES ($1, $2, $3, $4, $5, $5, $5, CASE WHEN $6 THEN $5 END)",
        )
        .bind(user)
        .bind(link)
        .bind(cause)
        .bind(content)
        .bind(at(EXECUTED))
        .bind(executed)
        .execute(&pool)
        .await;
        assert_eq!(
            written.is_ok(),
            accepted,
            "{link:?} {cause:?} {content} {executed}: {written:?}"
        );
    }
}
