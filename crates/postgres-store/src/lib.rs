//! PostgreSQL access layer for CoGra's stores.
//!
//! Covers the record mirror, the overlay, and the authoritative L2 state
//! (data-model.md). All of CoGra's SQL lives here and nowhere else; the one
//! exception is the `l1-standin` crate, which owns its own L1-side tables
//! behind the seam.

pub mod auth;
pub mod bookmarks;
pub mod content;
pub mod content_removal;
pub mod deletion;
pub mod freeze;
pub mod genesis;
pub mod hashtag;
pub mod hidden;
pub mod history;
pub mod legal;
pub mod media;
pub mod mirror;
pub mod notifications;
pub mod params;
pub mod profile;
pub mod rate_limit;
pub mod references;
pub mod registry;
pub mod removal;
pub mod report;
pub mod retention;
pub mod search;
pub mod settling;
pub mod slice;
pub mod staged;
pub mod stance;
pub mod topics;
pub mod view;

/// Re-exported so callers don't need a direct sqlx dependency.
pub use sqlx::PgPool;
use sqlx::migrate::{Migrate, MigrateError, Migrator};
use sqlx::postgres::PgPoolOptions;
use std::collections::BTreeMap;

/// The workspace-level migrations, embedded at compile time so the binary
/// can migrate on startup without a checkout of `migrations/` next to it.
pub static MIGRATOR: Migrator = sqlx::migrate!("../../migrations");

/// Opens the PostgreSQL connection pool.
pub async fn connect(database_url: &str) -> Result<PgPool, sqlx::Error> {
    PgPoolOptions::new()
        .max_connections(10)
        .connect(database_url)
        .await
}

/// Applies any pending migrations.
pub async fn run_migrations(pool: &PgPool) -> Result<(), MigrateError> {
    MIGRATOR.run(pool).await
}

/// One side of the comparison: how many migrations it has, and the newest.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct MigrationSet {
    pub count: usize,
    pub newest: Option<i64>,
}

/// How the migrations a database has applied stand to the ones in this
/// binary.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum SchemaMatch {
    Matching,
    /// The binary carries migrations the database has not applied;
    /// `missing` is the first of them.
    Behind {
        missing: i64,
        database: MigrationSet,
        binary: MigrationSet,
    },
    /// The database has applied migrations the binary does not carry;
    /// `unknown` is the first of them.
    Ahead {
        unknown: i64,
        database: MigrationSet,
        binary: MigrationSet,
    },
    /// The database applied another text of the migration than the binary
    /// carries.
    Changed {
        version: i64,
    },
}

/// PostgreSQL's code for a relation that does not exist
/// (<https://www.postgresql.org/docs/current/errcodes-appendix.html>).
const UNDEFINED_TABLE: &str = "42P01";

/// Compares the database's applied migrations with [`MIGRATOR`]'s, and
/// writes nothing: a database without a migrations table has applied none,
/// and gets no table by being asked.
pub async fn compare_migrations(pool: &PgPool) -> Result<SchemaMatch, MigrateError> {
    let mut conn = pool.acquire().await?;
    let applied = match conn.list_applied_migrations().await {
        Err(MigrateError::Execute(sqlx::Error::Database(e)))
            if e.code().as_deref() == Some(UNDEFINED_TABLE) =>
        {
            Vec::new()
        }
        listed => listed?,
    };
    Ok(compare(
        &applied.iter().map(|m| (m.version, &*m.checksum)).collect(),
        &MIGRATOR.iter().map(|m| (m.version, &*m.checksum)).collect(),
    ))
}

/// Compares two sets of versions with their checksums. Only a database
/// that is behind and nothing else reads as behind: migrating is no way
/// out of the other two, and sqlx refuses to migrate in both.
fn compare(applied: &BTreeMap<i64, &[u8]>, carried: &BTreeMap<i64, &[u8]>) -> SchemaMatch {
    let [database, binary] = [applied, carried].map(|side| MigrationSet {
        count: side.len(),
        newest: side.keys().next_back().copied(),
    });
    if let Some(&unknown) = applied.keys().find(|&v| !carried.contains_key(v)) {
        return SchemaMatch::Ahead {
            unknown,
            database,
            binary,
        };
    }
    if let Some((&version, _)) = applied
        .iter()
        .find(|&(v, checksum)| carried.get(v) != Some(checksum))
    {
        return SchemaMatch::Changed { version };
    }
    match carried.keys().find(|&v| !applied.contains_key(v)) {
        Some(&missing) => SchemaMatch::Behind {
            missing,
            database,
            binary,
        },
        None => SchemaMatch::Matching,
    }
}

/// Round-trip probe — `Ok` when PostgreSQL answers `SELECT 1`.
///
/// The error is returned rather than collapsed into a bool: a health
/// check that goes red is worth a reason, and a pool timeout, a TLS
/// failure and a dropped connection are three different operational
/// facts. What to log is the caller's call, not this crate's.
pub async fn ping(pool: &PgPool) -> Result<(), sqlx::Error> {
    sqlx::query_scalar::<_, i32>("SELECT 1")
        .fetch_one(pool)
        .await
        .map(|_| ())
}

#[cfg(test)]
mod tests {
    use super::*;

    type Entry = (i64, &'static [u8]);

    fn compared(applied: &[Entry], carried: &[Entry]) -> SchemaMatch {
        compare(
            &applied.iter().copied().collect(),
            &carried.iter().copied().collect(),
        )
    }

    /// Equal sets match, and a gap below the newest migration is a gap.
    ///
    /// A database is behind only when migrating would bring it to the binary; one with an unknown or a changed migration is told apart first.
    /// ´claim:migrations:a-database-is-behind-only-when-migrating-helps´
    #[test]
    fn a_database_is_behind_only_when_migrating_helps() {
        let (one, two, three): (Entry, Entry, Entry) = ((1, b"a"), (2, b"b"), (3, b"c"));
        let set = |count, newest| MigrationSet { count, newest };

        assert_eq!(compared(&[], &[]), SchemaMatch::Matching);
        assert_eq!(compared(&[one, two], &[one, two]), SchemaMatch::Matching);
        assert_eq!(
            compared(&[], &[one, two]),
            SchemaMatch::Behind {
                missing: 1,
                database: set(0, None),
                binary: set(2, Some(2)),
            }
        );
        assert_eq!(
            compared(&[one, three], &[one, two, three]),
            SchemaMatch::Behind {
                missing: 2,
                database: set(2, Some(3)),
                binary: set(3, Some(3)),
            }
        );
        let ahead = SchemaMatch::Ahead {
            unknown: 3,
            database: set(2, Some(3)),
            binary: set(2, Some(2)),
        };
        assert_eq!(compared(&[one, three], &[one, two]), ahead);
        assert_eq!(compared(&[(1, b"x"), three], &[one, two]), ahead);
        assert_eq!(
            compared(&[(1, b"x")], &[one, two]),
            SchemaMatch::Changed { version: 1 }
        );
    }
}
