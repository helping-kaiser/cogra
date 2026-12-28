//! ´mod:module:rows´
//!
//! Store-row fixtures: people, posts, comments and assets written
//! straight through the store, for read suites that need rows to list
//! and no signed act behind them.

use postgres_store::content::{self, LandingOrder};
use postgres_store::{PgPool, genesis};
use uuid::Uuid;

/// A fixed instant, `secs` after the fixtures' epoch.
pub fn at(secs: i64) -> chrono::DateTime<chrono::Utc> {
    chrono::DateTime::from_timestamp(1_800_000_000 + secs, 0).expect("in range")
}

/// The landing order of a row authored at `secs`: one epoch per second.
pub fn landed(secs: i64) -> LandingOrder {
    LandingOrder {
        landed_epoch: secs + 1,
        position: 1,
    }
}

/// A keyed person with no account and no profile version.
pub async fn person(pool: &PgPool, handle: &str) -> Uuid {
    let id = Uuid::new_v4();
    let mut conn = pool.acquire().await.expect("conn");
    genesis::insert_actor(
        &mut conn,
        id,
        "user",
        handle,
        format!("pk-{handle}").as_bytes(),
        &format!("addr-{handle}"),
    )
    .await
    .expect("actor");
    id
}

/// A [`person`] with a profile version whose display name is the handle.
pub async fn person_named(pool: &PgPool, handle: &str) -> Uuid {
    let id = person(pool, handle).await;
    let mut conn = pool.acquire().await.expect("conn");
    genesis::insert_profile_version(&mut conn, id, handle, None)
        .await
        .expect("profile");
    id
}

/// A post authored at `secs`: landed, or still pending when `pending`,
/// under the sensitive mark given.
pub async fn post_with(
    pool: &PgPool,
    author: Uuid,
    secs: i64,
    title: &str,
    pending: bool,
    mark: Option<&common::envelope::SensitiveMark>,
) -> Uuid {
    let id = Uuid::new_v4();
    let mut tx = pool.begin().await.expect("tx");
    content::insert_post(
        &mut tx,
        id,
        author,
        &format!("mint:act:{id}:0:publish"),
        "a=0;o=0",
        (!pending).then(|| landed(secs)),
        at(secs),
        Some(title),
        None,
        "x",
        mark,
    )
    .await
    .expect("post");
    tx.commit().await.expect("commit");
    id
}

/// A landed, unmarked post authored at `secs`.
pub async fn post(pool: &PgPool, author: Uuid, secs: i64, title: &str) -> Uuid {
    post_with(pool, author, secs, title, false, None).await
}

/// A comment on `target` (a post, or a comment for a reply), authored and
/// landed at `secs`.
pub async fn comment_at(
    pool: &PgPool,
    author: Uuid,
    target: Uuid,
    target_type: &str,
    secs: i64,
) -> Uuid {
    let id = Uuid::new_v4();
    let mut tx = pool.begin().await.expect("tx");
    content::insert_comment(
        &mut tx,
        id,
        target,
        target_type,
        author,
        &format!("mint:act:{id}:0:review"),
        "a=0;o=0",
        Some(landed(secs)),
        at(secs),
        "a comment",
        None,
    )
    .await
    .expect("comment");
    tx.commit().await.expect("commit");
    id
}

/// A [`comment_at`] second 5, for suites the instant does not matter to.
pub async fn comment(pool: &PgPool, author: Uuid, target: Uuid, target_type: &str) -> Uuid {
    comment_at(pool, author, target, target_type, 5).await
}

/// An image asset row of this author's, without the byte pipeline, its
/// digest filled with `fill`: what binds it to a manifest is that
/// digest. `ratio` is the stored aspect ratio.
pub async fn asset(pool: &PgPool, author: Uuid, fill: u8, ratio: &str) -> Uuid {
    let id = Uuid::new_v4();
    postgres_store::media::insert(
        pool,
        id,
        author,
        &[fill; 32],
        "sha256",
        &format!("{id}.webp"),
        "image/webp",
        1024,
        &serde_json::json!({ "v": 1, "aspect_ratio": ratio }),
        postgres_store::media::MediaScale::Post,
    )
    .await
    .expect("asset row");
    id
}
