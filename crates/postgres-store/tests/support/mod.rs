//! ´mod:module:support´
//!
//! What the store's suites share: a seeded actor, a fixed clock, and the
//! migration runner the migration tests stop halfway.
#![allow(
    dead_code,
    reason = "compiled per test binary; each suite uses a subset"
)]

use postgres_store::{PgPool, genesis};
use uuid::Uuid;

/// A fixed instant, `secs` after the fixtures' epoch.
pub fn at(secs: i64) -> chrono::DateTime<chrono::Utc> {
    chrono::DateTime::from_timestamp(1_800_000_000 + secs, 0).expect("in range")
}

/// Seeds one user actor, its address derived from the handle.
pub async fn actor(pool: &PgPool, handle: &str) -> Uuid {
    actor_at(pool, handle, &format!("addr-{handle}")).await
}

/// Seeds one user actor at `address`. The key is derived from the handle
/// so that every actor gets a distinct one, as the schema requires
/// (data-model.md "Actors").
pub async fn actor_at(pool: &PgPool, handle: &str, address: &str) -> Uuid {
    let id = Uuid::new_v4();
    let mut conn = pool.acquire().await.expect("conn");
    genesis::insert_actor(
        &mut conn,
        id,
        "user",
        handle,
        format!("pk-{handle}").as_bytes(),
        address,
    )
    .await
    .expect("actor row");
    id
}

/// Applies every workspace migration whose file name `wanted` selects, in
/// order, one file to a transaction as sqlx applies them.
pub async fn apply_migrations(pool: &PgPool, wanted: impl Fn(&str) -> bool) {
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
