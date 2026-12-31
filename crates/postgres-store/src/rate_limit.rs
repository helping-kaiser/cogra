//! ´mod:module:rate-limit´
//!
//! Throttle state — the auth endpoints' limits (auth.md "Rate limiting")
//! and the signing rate limit (api-spec.md "Conventions") — the SQL half of
//! the api crate's ratelimit module.
//!
//! Counted limits, rate-limit charges, and the login backoff share the
//! `auth_rate_limits` table; every state change is an atomic upsert, so
//! concurrent attempts never race.
//!
//! The compiler refuses a plain string as a key:
//!
//! ```compile_fail
//! use postgres_store::{PgPool, rate_limit};
//!
//! fn count(pool: &PgPool) {
//!     let _ = rate_limit::count_in_window(pool, "login_ip", "203.0.113.7", 900.0);
//! }
//! ```
//!
//! An id is one:
//!
//! ```no_run
//! use postgres_store::{PgPool, rate_limit};
//!
//! fn count(pool: &PgPool, link: uuid::Uuid) {
//!     let key = rate_limit::LimitKey::id(link);
//!     let _ = rate_limit::count_in_window(pool, "register_link", &key, 86_400.0);
//! }
//! ```

use std::fmt;

use chrono::{DateTime, Utc};
use sqlx::{Connection, PgConnection, PgPool};
use uuid::Uuid;

/// What a throttle row is keyed by: an id, or the 32 bytes of a digest.
///
/// It is the only key the functions below take, and nothing builds it from
/// text, so the compiler keeps an address typed as a string out of the
/// table. That a digest is a *keyed* one, which a copy of the table cannot
/// be tested against, is up to whoever computes it.
pub struct LimitKey(String);

impl LimitKey {
    /// The key of a limit counted by an account or an invite link.
    pub fn id(id: Uuid) -> Self {
        Self(id.to_string())
    }

    /// The key of a limit counted by something the table must not hold;
    /// stored as lowercase hex.
    pub fn digest(digest: [u8; 32]) -> Self {
        Self(digest.iter().map(|byte| format!("{byte:02x}")).collect())
    }
}

/// Never the key itself, so none ends up in a log.
impl fmt::Debug for LimitKey {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str("LimitKey(..)")
    }
}

/// Counts an attempt against a fixed window and returns the count this
/// attempt landed at: 1 when the window was fresh or expired, else the
/// incremented total. The caller compares against its limit — the
/// attempt is counted either way, so refused attempts keep the window
/// hot.
pub async fn count_in_window(
    pool: &PgPool,
    scope: &str,
    key: &LimitKey,
    window_secs: f64,
) -> Result<i32, sqlx::Error> {
    let row = sqlx::query!(
        r#"
        INSERT INTO auth_rate_limits AS r (scope, opaque_key, window_start, count)
        VALUES ($1, $2, now(), 1)
        ON CONFLICT (scope, opaque_key) DO UPDATE SET
            count = CASE
                WHEN r.window_start <= now() - make_interval(secs => $3)
                THEN 1 ELSE r.count + 1 END,
            window_start = CASE
                WHEN r.window_start <= now() - make_interval(secs => $3)
                THEN now() ELSE r.window_start END
        RETURNING count
        "#,
        scope,
        key.0.as_str(),
        window_secs,
    )
    .fetch_one(pool)
    .await?;
    Ok(row.count)
}

/// One charge against a fixed window: `n` units into the `(scope, key)`
/// window, which holds at most `limit` per `window_secs`.
#[derive(Debug, Clone, Copy)]
pub struct Charge<'a> {
    pub scope: &'a str,
    pub key: &'a LimitKey,
    pub window_secs: f64,
    pub n: i32,
    pub limit: i32,
}

/// Charges every window or none: each charge lands only if its window
/// still has room for all `n` units, and one charge without room rolls
/// the whole set back. Returns whether the set was charged.
///
/// Unlike `count_in_window`, a refusal spends nothing — the charge is a
/// limit the caller waits out, not an attempt being counted against a
/// guesser. Rows are locked in `(scope, key)` order, so two concurrent
/// sets over the same windows cannot deadlock.
pub async fn charge_all_within(pool: &PgPool, charges: &[Charge<'_>]) -> Result<bool, sqlx::Error> {
    let mut conn = pool.acquire().await?;
    charge_all_on(&mut conn, charges).await
}

/// [`charge_all_within`] on the caller's connection. Inside a transaction
/// of the caller's the set is a savepoint of it
/// ([`sqlx::Connection::begin`]): a refusal undoes the set and leaves the
/// caller's transaction as it was, and a set that was charged stands only
/// if the caller commits.
pub async fn charge_all_on(
    conn: &mut PgConnection,
    charges: &[Charge<'_>],
) -> Result<bool, sqlx::Error> {
    let mut ordered = charges.to_vec();
    ordered.sort_by(|a, b| (a.scope, &a.key.0).cmp(&(b.scope, &b.key.0)));
    let mut tx = conn.begin().await?;
    for charge in ordered {
        let charged = sqlx::query_scalar!(
            r#"
            INSERT INTO auth_rate_limits AS r (scope, opaque_key, window_start, count)
            SELECT $1::text, $2::text, now(), $4::int4
            WHERE $4::int4 <= $5::int4
            ON CONFLICT (scope, opaque_key) DO UPDATE SET
                count = CASE
                    WHEN r.window_start <= now() - make_interval(secs => $3::float8)
                    THEN $4::int4 ELSE r.count + $4::int4 END,
                window_start = CASE
                    WHEN r.window_start <= now() - make_interval(secs => $3::float8)
                    THEN now() ELSE r.window_start END
            WHERE CASE
                WHEN r.window_start <= now() - make_interval(secs => $3::float8)
                THEN $4::int4 ELSE r.count + $4::int4 END <= $5::int4
            RETURNING count
            "#,
            charge.scope,
            charge.key.0.as_str(),
            charge.window_secs,
            charge.n,
            charge.limit,
        )
        .fetch_optional(&mut *tx)
        .await?;
        if charged.is_none() {
            tx.rollback().await?;
            return Ok(false);
        }
    }
    tx.commit().await?;
    Ok(true)
}

/// The moment a backoff-scoped key unblocks, when it is currently
/// blocked; None when the key is unknown or free.
pub async fn blocked_until(
    pool: &PgPool,
    scope: &str,
    key: &LimitKey,
) -> Result<Option<DateTime<Utc>>, sqlx::Error> {
    let row = sqlx::query!(
        r#"
        SELECT blocked_until
        FROM auth_rate_limits
        WHERE scope = $1 AND opaque_key = $2 AND blocked_until > now()
        "#,
        scope,
        key.0.as_str(),
    )
    .fetch_optional(pool)
    .await?;
    Ok(row.and_then(|r| r.blocked_until))
}

/// Records one consecutive failure and derives the block in the same
/// statement: from the threshold-th failure on, the delay doubles per
/// failure from `base_secs`, capped at `cap_secs` (auth.md "Rate
/// limiting" — exponential backoff on consecutive failures). Returns
/// the new failure count.
pub async fn record_failure(
    pool: &PgPool,
    scope: &str,
    key: &LimitKey,
    threshold: i32,
    base_secs: f64,
    cap_secs: f64,
) -> Result<i32, sqlx::Error> {
    let row = sqlx::query!(
        r#"
        INSERT INTO auth_rate_limits AS r (scope, opaque_key, window_start, failures, blocked_until)
        VALUES (
            $1, $2, now(), 1,
            CASE WHEN 1 >= $3
                THEN now() + make_interval(secs => least($5, $4 * power(2, (1 - $3)::float8)))
            END
        )
        ON CONFLICT (scope, opaque_key) DO UPDATE SET
            failures = r.failures + 1,
            window_start = now(),
            blocked_until = CASE WHEN r.failures + 1 >= $3
                THEN now() + make_interval(secs => least($5, $4 * power(2, (r.failures + 1 - $3)::float8)))
            END
        RETURNING failures
        "#,
        scope,
        key.0.as_str(),
        threshold,
        base_secs,
        cap_secs,
    )
    .fetch_one(pool)
    .await?;
    Ok(row.failures)
}

/// Clears a backoff key — a successful attempt ends the consecutive
/// run.
pub async fn clear(pool: &PgPool, scope: &str, key: &LimitKey) -> Result<(), sqlx::Error> {
    sqlx::query!(
        "DELETE FROM auth_rate_limits WHERE scope = $1 AND opaque_key = $2",
        scope,
        key.0.as_str(),
    )
    .execute(pool)
    .await?;
    Ok(())
}

/// Sweeps rows idle past the retention bound and not currently
/// blocking — the GC half of the table's lifecycle. Returns the number
/// of rows removed.
pub async fn sweep_idle(pool: &PgPool, idle_secs: f64) -> Result<u64, sqlx::Error> {
    let result = sqlx::query!(
        r#"
        DELETE FROM auth_rate_limits
        WHERE window_start < now() - make_interval(secs => $1)
          AND (blocked_until IS NULL OR blocked_until < now())
        "#,
        idle_secs,
    )
    .execute(pool)
    .await?;
    Ok(result.rows_affected())
}
