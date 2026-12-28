//! ´mod:module:deletion´
//!
//! Account deletion's execution (erasure.md §5 step 4, §6): the deadline
//! executor that carries out a confirmed deletion once its seven-day grace
//! has passed, leaving the L1 husk — every record, the standing, the
//! title, the actor's key and address — with the names and words gone. A
//! deletion by CoGra (auth.md "Deletion by CoGra") arrives claimed, and
//! the same tick finishes it as it finishes an interrupted one.
//!
//! **Three motions, each resumable** (the store half is
//! `postgres_store::deletion`):
//!
//! 1. **Claim** — one transaction, the point of no return: `executed_at`
//!    is stamped and the identity association forgotten (credentials
//!    redacted in place, sessions revoked, secrets, key backups, device
//!    locks and carried acts deleted). A cancel that loses the race to it
//!    finds nothing standing.
//! 2. **Redact** — every Registration act of the account, and with the
//!    content opt-in every post and comment chain it wrote, each act in
//!    its own transaction through the redaction substrate
//!    ([`crate::redaction`]): archive unit first, then the carriage
//!    reduction, the staged reap, the display tombstones and the media
//!    hold. The substrate's residue and the held bytes go after each
//!    commit.
//! 3. **Close** — the private per-user state, the profile tombstone and,
//!    last, the handle's redacted form, which marks the execution done.
//!
//! A crash anywhere between the claim and the close leaves an executed
//! row whose account still carries its handle; the next tick finishes it
//! before it claims anything new. Every step is idempotent, so finishing
//! is re-running from the start.
//!
//! **A deletion by CoGra destroys nothing unarchived.** An act its author
//! signed and the host has not sealed has no witness to archive it by, so
//! such a deletion leaves it, removes everything else, and stays open: the
//! next tick finds the act sealed, or failed or expired with its display
//! rows gone. The holder's own deletion waits for no seal.
//!
//! **Nothing is authored, severed or deleted on the graph.** Payloads drop
//! to their reduced projection, Postgres rows are tombstoned or blanked in
//! place, and every removal leaves its mark: the reduced payload state,
//! the profile tombstone, the content tombstones read `by: ACCOUNT`, or
//! `by: PLATFORM` when CoGra deleted the account.

use common::l1::census::Family;
use postgres_store::PgPool;
use postgres_store::deletion::{self as store, Execution};
use uuid::Uuid;

use crate::l1::L1Boundary;
use crate::media::MediaAreas;
use crate::media::areas as media_areas;
use crate::redaction::{self, Redacted, Redaction, RedactionError, Unsealed};
use crate::removal::{self, RemovalError, Trigger};

/// How many due deletions one tick claims. A deletion redacts every act
/// of its account one transaction at a time, so a tick stays bounded and
/// the next tick takes the rest; resumed executions are not counted.
pub const CLAIMS_PER_TICK: i64 = 16;

/// The content families the content-level sweep removes: posts and
/// comments. Send (chat messages) is the third content family erasure.md
/// names; the MVP writes none.
const CONTENT_FAMILIES: [Family; 2] = [Family::Publish, Family::Review];

/// Why an execution could not finish. The claim has committed by then, so
/// the account is executed either way, and the next tick resumes it.
#[derive(Debug, thiserror::Error)]
pub enum ExecutionError {
    #[error("redaction: {0}")]
    Redaction(#[from] RedactionError),
    #[error("removal: {0}")]
    Removal(#[from] RemovalError),
    #[error("storage: {0}")]
    Storage(#[from] sqlx::Error),
}

/// What one tick did.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct Tick {
    /// Executions finished this tick that an earlier run had left open.
    pub resumed: Vec<Uuid>,
    /// Deletions claimed and finished this tick.
    pub executed: Vec<Uuid>,
    /// Accounts whose execution waits for an act to be sealed; resumed
    /// next tick.
    pub waiting: Vec<Uuid>,
    /// Accounts whose execution failed part-way; resumed next tick.
    pub failed: Vec<Uuid>,
}

/// What finishing one execution did.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct Finished {
    /// The Registration acts reduced, oldest first.
    pub registration_acts: Vec<String>,
    /// The content acts the sweep removed.
    pub content_acts: Vec<String>,
    /// The acts left whole because the host has not sealed them. With one
    /// here the execution is not closed, and the next tick resumes it.
    pub waiting: Vec<String>,
    /// The profile tombstone was appended by this run.
    pub tombstoned: bool,
}

/// One executor tick: finish every execution an earlier run left open,
/// then claim and finish up to [`CLAIMS_PER_TICK`] due deletions. One
/// account's failure is logged and never blocks the others.
pub async fn tick<B: L1Boundary>(
    boundary: &B,
    pool: &PgPool,
    areas: &MediaAreas,
) -> Result<Tick, sqlx::Error> {
    let mut done = Tick::default();
    for execution in store::incomplete(pool).await? {
        match finish(boundary, pool, areas, &execution).await {
            Ok(run) if !run.waiting.is_empty() => done.waiting.push(execution.user_id),
            Ok(_) => done.resumed.push(execution.user_id),
            Err(e) => {
                tracing::error!(account = %execution.user_id, error = %e, "resuming an account deletion failed");
                done.failed.push(execution.user_id);
            }
        }
    }
    for user_id in store::due(pool, CLAIMS_PER_TICK).await? {
        let Some(execution) = store::claim(pool, user_id).await? else {
            continue;
        };
        match finish(boundary, pool, areas, &execution).await {
            Ok(run) if !run.waiting.is_empty() => done.waiting.push(user_id),
            Ok(_) => done.executed.push(user_id),
            Err(e) => {
                tracing::error!(account = %user_id, error = %e, "an account deletion stopped part-way; the next tick resumes it");
                done.failed.push(user_id);
            }
        }
    }
    Ok(done)
}

/// Runs a claimed execution to its end: the identity level, the content
/// level when opted into, then the close. A deletion by CoGra is not closed
/// while an act of it waits for its seal ([`Finished::waiting`]). Safe to
/// run again on an execution already finished, or half-finished, by an
/// earlier run.
pub async fn finish<B: L1Boundary>(
    boundary: &B,
    pool: &PgPool,
    areas: &MediaAreas,
    execution: &Execution,
) -> Result<Finished, ExecutionError> {
    let mut finished = Finished::default();
    if let Some(address) = execution.address.as_deref() {
        let redacted_by = execution.redacted_by();
        let trigger = Trigger {
            reason: execution.reason(),
            redacted_by: &redacted_by,
            unsealed: match execution.cause {
                Some(_) => Unsealed::Wait,
                None => Unsealed::Reap,
            },
        };
        let user_id = execution.user_id;
        redact_identity(
            boundary,
            pool,
            areas,
            user_id,
            address,
            trigger,
            &mut finished,
        )
        .await?;
        if execution.include_content {
            sweep_content(
                boundary,
                pool,
                areas,
                user_id,
                address,
                trigger,
                &mut finished,
            )
            .await?;
        }
        if !finished.waiting.is_empty() {
            return Ok(finished);
        }
    }
    let closed = store::close(pool, execution).await?;
    media_areas::hold_all(pool, areas, &closed.held_media).await;
    finished.tombstoned = closed.tombstoned;
    Ok(finished)
}

/// The identity level (erasure.md §2): every Registration act of the
/// account — the admission Registration with its handle, every profile
/// update, landed or in flight — reduced in its own transaction, its
/// profile rows blanked before the media hold so the avatar leaves the
/// live store once nothing shows it. An act that waits for its seal is
/// left whole and the others go on.
async fn redact_identity<B: L1Boundary>(
    boundary: &B,
    pool: &PgPool,
    areas: &MediaAreas,
    user_id: Uuid,
    address: &str,
    trigger: Trigger<'_>,
    finished: &mut Finished,
) -> Result<(), ExecutionError> {
    let acts = store::registration_acts(pool, user_id, address).await?;
    let mut done: Vec<Redacted> = Vec::with_capacity(acts.len());
    for act in acts {
        let r = Redaction {
            actor_id: user_id,
            act_id: &act.act_id,
            reason: trigger.reason,
            redacted_by: trigger.redacted_by,
        };
        let mut tx = pool.begin().await?;
        let reduced = match redaction::reduce_in(&mut tx, &r, trigger.unsealed).await {
            Err(RedactionError::Unsealed(act)) => {
                finished.waiting.push(act);
                continue;
            }
            reduced => reduced?,
        };
        store::blank_profile_rows(&mut tx, user_id, &act.rows, trigger.reason).await?;
        done.push(reduced.hold_in(&mut tx).await?);
        tx.commit().await?;
        finished.registration_acts.push(act.act_id);
    }
    redaction::release(
        boundary,
        pool,
        areas,
        &finished.registration_acts,
        &mut done,
    )
    .await?;
    Ok(())
}

/// The content level (erasure.md §2 "Content-level"): every post and
/// comment chain the account wrote, removed whole under the deletion's
/// reason, so each reads `by: ACCOUNT`, or `by: PLATFORM` when CoGra
/// deleted the account. A chain that waits for a seal is left whole and
/// the others go on.
async fn sweep_content<B: L1Boundary>(
    boundary: &B,
    pool: &PgPool,
    areas: &MediaAreas,
    user_id: Uuid,
    address: &str,
    trigger: Trigger<'_>,
    finished: &mut Finished,
) -> Result<(), ExecutionError> {
    let nodes = store::authored_content_nodes(pool, user_id, address, &CONTENT_FAMILIES).await?;
    for n in nodes {
        let Some(family) = Family::parse(&n.family) else {
            continue;
        };
        let removed = removal::remove_authored_chain(
            boundary, pool, areas, user_id, address, family, &n.node, trigger,
        )
        .await;
        match removed {
            Ok(removed) => finished.content_acts.extend(removed.acts),
            Err(e) => match e.unsealed() {
                Some(act) => finished.waiting.push(act.to_string()),
                None => return Err(e.into()),
            },
        }
    }
    Ok(())
}

/// The deadline executor's loop: one [`tick`] every `interval_secs`.
pub async fn executor_loop<B: L1Boundary>(
    boundary: B,
    pool: PgPool,
    areas: MediaAreas,
    interval_secs: u64,
) {
    let mut ticker = tokio::time::interval(std::time::Duration::from_secs(interval_secs));
    ticker.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Delay);
    loop {
        ticker.tick().await;
        match tick(&boundary, &pool, &areas).await {
            Ok(t) if t == Tick::default() => {}
            Ok(t) => tracing::info!(
                executed = t.executed.len(),
                resumed = t.resumed.len(),
                waiting = t.waiting.len(),
                failed = t.failed.len(),
                "account deletions executed"
            ),
            Err(e) => tracing::error!(error = %e, "the account-deletion executor tick failed"),
        }
    }
}
