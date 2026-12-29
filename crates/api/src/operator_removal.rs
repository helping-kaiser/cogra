//! ´mod:module:operator-removal´
//!
//! The executor of CoGra's own removal of one post or comment (erasure.md
//! §5): it carries out the orders the operator's command writes
//! (`postgres_store::content_removal`).
//!
//! Each order runs the engine of an author's own removal over the piece's
//! whole revision chain ([`crate::removal::remove_authored_chain`]) under
//! CoGra's name and the order's cause: archive unit first, then the
//! reduction, the reap, the tombstones and the media hold, one transaction
//! per act. An act its author signed and the host never sealed is archived
//! as an unsealed unit ([`Unsealed::Archive`]).
//!
//! **An open order is run until it is done.** Every step is idempotent, so
//! a run a crash or an error cut short is run again from the start at the
//! next tick. The order ends only once nothing of the piece is left, its
//! pictures included ([`store::finish`], which holds them itself). An act
//! removed before keeps the mark it has.
//!
//! **An order that does not end is named.** Past [`OVERDUE_INTERVALS`] of
//! the loop's interval the log warns of it at every tick, by class and
//! count, and the operator's `show` says so.

use std::collections::BTreeMap;
use std::time::Duration;

use postgres_store::PgPool;
use postgres_store::content_removal::{self as store, Order};
use postgres_store::removal::PLATFORM_REMOVER;
use uuid::Uuid;

use crate::boot::env_positive_secs;
use crate::l1::L1Boundary;
use crate::media::{MediaAreas, areas as media_areas};
use crate::nodes::{self, AddressError};
use crate::redaction::{RedactionError, Unsealed};
use crate::removal::{self, RemovalError, Trigger};

/// After how many of the loop's intervals an open order is overdue.
pub const OVERDUE_INTERVALS: u32 = 5;

/// The class of an order whose run did all it could and left something.
const LEFT_OVER: &str = "a part still stands";

/// The seconds between two ticks, as the server is configured: the
/// executors of deletions and of orders share it.
pub fn interval_secs() -> anyhow::Result<u64> {
    env_positive_secs("ACCOUNT_DELETION_INTERVAL_SECS", 60)
}

/// How old an open order is before it is overdue.
pub fn overdue_after(interval_secs: u64) -> Duration {
    Duration::from_secs(interval_secs).saturating_mul(OVERDUE_INTERVALS)
}

/// How long an order has been open.
pub fn open_for(order: &Order) -> Duration {
    (chrono::Utc::now() - order.ordered_at)
        .to_std()
        .unwrap_or_default()
}

/// Why a run stopped. Its order stays open, and the next tick runs it
/// again.
#[derive(Debug, thiserror::Error)]
pub enum RunError {
    #[error("address: {0}")]
    Address(#[from] AddressError),
    #[error("removal: {0}")]
    Removal(#[from] RemovalError),
    #[error("storage: {0}")]
    Storage(#[from] sqlx::Error),
}

impl RunError {
    /// The kind of failure, for the log. The error's own text can carry an
    /// act or a row by its id, which no log line of a removal names.
    fn class(&self) -> &'static str {
        match self {
            Self::Address(AddressError::Missing) => "the author has no address",
            Self::Address(AddressError::Storage(_)) | Self::Storage(_) => STORAGE,
            Self::Removal(e) => removal_class(e),
        }
    }
}

/// The class of a failure of the database.
pub(crate) const STORAGE: &str = "storage";

/// The class of a failed redaction, as the log names it.
pub(crate) fn redaction_class(e: &RedactionError) -> &'static str {
    match e {
        RedactionError::Unarchivable => "a payload fits no archive unit",
        RedactionError::Boundary(_) => "substrate",
        RedactionError::Carried(_) => "an act is carried",
        RedactionError::Storage(_) => STORAGE,
    }
}

/// The class of a failed removal, as the log names it.
pub(crate) fn removal_class(e: &RemovalError) -> &'static str {
    match e {
        RemovalError::Redaction(e) => redaction_class(e),
        RemovalError::Carried(_) => "an act is carried",
        RemovalError::NotFound | RemovalError::NotAuthor | RemovalError::OutOfScope(_) => {
            "the piece is out of scope"
        }
        RemovalError::Storage(_) => STORAGE,
    }
}

/// What one tick did, each piece by its id.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct Tick {
    /// Pieces gone, their orders ended.
    pub finished: Vec<Uuid>,
    /// Pieces of which something still stands after the run; run again at
    /// the next tick.
    pub still_read: Vec<Uuid>,
    /// Pieces whose run failed part-way; run again at the next tick.
    pub failed: Vec<Uuid>,
    /// The orders still open after the tick and older than the tick's
    /// bound, counted by the class of what stopped them.
    pub overdue: BTreeMap<&'static str, usize>,
}

/// One executor tick: runs every open order, oldest first. One order's
/// failure is logged and never blocks the others. An order left open that
/// is older than `overdue_after` is counted.
pub async fn tick<B: L1Boundary>(
    boundary: &B,
    pool: &PgPool,
    areas: &MediaAreas,
    overdue_after: Duration,
) -> Result<Tick, sqlx::Error> {
    let mut done = Tick::default();
    for order in store::open(pool).await? {
        let class = match run(boundary, pool, areas, &order).await {
            Ok(true) => {
                done.finished.push(order.content_id);
                continue;
            }
            Ok(false) => {
                done.still_read.push(order.content_id);
                LEFT_OVER
            }
            Err(e) => {
                let class = e.class();
                tracing::error!(
                    class,
                    "a removal by CoGra stopped part-way; the next tick runs it again"
                );
                done.failed.push(order.content_id);
                class
            }
        };
        if open_for(&order) > overdue_after {
            *done.overdue.entry(class).or_default() += 1;
        }
    }
    Ok(done)
}

/// Runs one order; whether nothing of the piece is left. The bytes of what
/// the end held move after its commit, and a failed move is the media
/// reconciler's.
async fn run<B: L1Boundary>(
    boundary: &B,
    pool: &PgPool,
    areas: &MediaAreas,
    order: &Order,
) -> Result<bool, RunError> {
    let address = nodes::required_address(pool, order.author_id).await?;
    let trigger = Trigger {
        reason: order.cause.removal_reason(),
        redacted_by: PLATFORM_REMOVER,
        unsealed: Unsealed::Archive,
    };
    removal::remove_authored_chain(
        boundary,
        pool,
        areas,
        order.author_id,
        &address,
        order.kind.family(),
        &order.node_id,
        trigger,
    )
    .await?;
    let end = store::finish(pool, order).await?;
    media_areas::hold_all(pool, areas, &end.held).await;
    Ok(end.ended)
}

/// The executor's loop: one [`tick`] every `interval_secs`.
pub async fn executor_loop<B: L1Boundary>(
    boundary: B,
    pool: PgPool,
    areas: MediaAreas,
    interval_secs: u64,
) {
    tracing::info!(interval_secs, "executor of CoGra's removals active");
    let overdue_after = overdue_after(interval_secs);
    let mut ticker = tokio::time::interval(Duration::from_secs(interval_secs));
    ticker.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Delay);
    loop {
        ticker.tick().await;
        match tick(&boundary, &pool, &areas, overdue_after).await {
            Ok(t) if t == Tick::default() => {}
            Ok(t) => {
                tracing::info!(
                    finished = t.finished.len(),
                    still_read = t.still_read.len(),
                    failed = t.failed.len(),
                    "removals by CoGra executed"
                );
                for (class, orders) in &t.overdue {
                    tracing::warn!(class, orders, "removals by CoGra are not finishing");
                }
            }
            Err(_) => tracing::error!(
                class = STORAGE,
                "the executor tick of CoGra's removals failed"
            ),
        }
    }
}
