//! ´mod:module:freeze´
//!
//! The freezes CoGra puts on accounts (auth.md "A frozen account";
//! data-model.md `auth_account_freezes`): which one stands, how one state
//! becomes another, and what a hold keeps shut. A freeze is CoGra's own
//! account state, never a fact of the graph, and it deletes nothing: a
//! freeze that ended keeps its row.
//!
//! **One lock orders everything that must not race a freeze.** A change
//! of state, the issue of a device lock and each deletion of the account
//! run under the account lock ([`auth::lock_account`]), and the instants a
//! hold is compared by are read under it, so "made before the hold" has
//! one answer.

use chrono::{DateTime, Utc};
use sqlx::PgConnection;
use uuid::Uuid;

use crate::PgPool;
use crate::auth;

/// Which freeze an account is under.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum FreezeKind {
    /// The holder may still reach their key.
    Ordinary,
    /// A legal hold: nothing of the account is deleted, and a device lock
    /// made before it stays shut.
    Hold,
}

impl FreezeKind {
    /// The kind as the table spells it.
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Ordinary => "ordinary",
            Self::Hold => "hold",
        }
    }

    pub fn parse(s: &str) -> Option<Self> {
        Some(match s {
            "ordinary" => Self::Ordinary,
            "hold" => Self::Hold,
            _ => return None,
        })
    }
}

/// One freeze of one kind, from when it began to when it ended.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Freeze {
    pub kind: FreezeKind,
    pub began_at: DateTime<Utc>,
    /// None while it stands.
    pub ended_at: Option<DateTime<Utc>>,
}

/// Maps one freeze row onto the struct; the kind's decode is fallible.
macro_rules! freeze_from_row {
    ($r:expr) => {
        FreezeKind::parse(&$r.kind)
            .map(|kind| Freeze {
                kind,
                began_at: $r.began_at,
                ended_at: $r.ended_at,
            })
            .ok_or_else(|| sqlx::Error::Decode(format!("unknown freeze kind {:?}", $r.kind).into()))
    };
}

/// The freeze standing on the account; None while it is not frozen.
pub async fn standing<'e>(
    executor: impl sqlx::PgExecutor<'e>,
    user_id: Uuid,
) -> Result<Option<Freeze>, sqlx::Error> {
    sqlx::query!(
        "SELECT kind, began_at, ended_at FROM auth_account_freezes
         WHERE user_id = $1 AND ended_at IS NULL",
        user_id,
    )
    .fetch_optional(executor)
    .await?
    .map(|r| freeze_from_row!(r))
    .transpose()
}

/// Every freeze the account was ever under, oldest first.
pub async fn history(pool: &PgPool, user_id: Uuid) -> Result<Vec<Freeze>, sqlx::Error> {
    sqlx::query!(
        "SELECT kind, began_at, ended_at FROM auth_account_freezes
         WHERE user_id = $1
         ORDER BY began_at, ended_at NULLS LAST",
        user_id,
    )
    .fetch_all(pool)
    .await?
    .into_iter()
    .map(|r| freeze_from_row!(r))
    .collect()
}

/// What the operator does to an account.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Act {
    /// Put an ordinary freeze on an account that is not frozen.
    Freeze,
    /// Put the account under a legal hold, from either other state.
    Hold,
    /// Turn a legal hold into an ordinary freeze.
    ReleaseHold,
    /// End whichever freeze stands.
    Unfreeze,
}

/// Where an act leads from the state it met.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Step {
    To(Option<FreezeKind>),
    /// The account is already where the act leads.
    Stay,
    /// Freezing a held account would loosen the hold in passing, so only
    /// the act that names it turns a hold into an ordinary freeze.
    HoldStands,
    /// There is no hold to turn into an ordinary freeze.
    NoHold,
}

fn step(from: Option<FreezeKind>, act: Act) -> Step {
    use FreezeKind::{Hold, Ordinary};
    match (act, from) {
        (Act::Freeze, None) => Step::To(Some(Ordinary)),
        (Act::Freeze, Some(Ordinary)) => Step::Stay,
        (Act::Freeze, Some(Hold)) => Step::HoldStands,
        (Act::Hold, Some(Hold)) => Step::Stay,
        (Act::Hold, _) => Step::To(Some(Hold)),
        (Act::ReleaseHold, Some(Hold)) => Step::To(Some(Ordinary)),
        (Act::ReleaseHold, Some(Ordinary)) => Step::Stay,
        (Act::ReleaseHold, None) => Step::NoHold,
        (Act::Unfreeze, Some(_)) => Step::To(None),
        (Act::Unfreeze, None) => Step::Stay,
    }
}

/// What an act did.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Outcome {
    Changed {
        before: Option<FreezeKind>,
        now: Option<Freeze>,
    },
    /// The account was already there; its row and its instant stay.
    Unchanged(Option<Freeze>),
    /// Refused: a hold stands, and this act does not name it.
    HoldStands(Freeze),
    /// Refused: no hold stands.
    NoHold,
    /// No account with a login has this id: unknown, or its deletion was
    /// carried out.
    NoAccount,
}

/// Carries out `act` on the account, in one transaction under the account
/// lock. A state that ends and the one that follows it share an instant.
/// Repeating an act changes nothing.
pub async fn apply(pool: &PgPool, user_id: Uuid, act: Act) -> Result<Outcome, sqlx::Error> {
    let mut tx = pool.begin().await?;
    if !auth::lock_account(&mut tx, user_id).await? || !has_login(&mut tx, user_id).await? {
        return Ok(Outcome::NoAccount);
    }
    let before = standing(&mut *tx, user_id).await?;
    let to = match (step(before.map(|f| f.kind), act), before) {
        (Step::To(kind), _) => kind,
        (Step::HoldStands, Some(hold)) => return Ok(Outcome::HoldStands(hold)),
        (Step::NoHold, _) => return Ok(Outcome::NoHold),
        (Step::Stay | Step::HoldStands, _) => return Ok(Outcome::Unchanged(before)),
    };
    let at = sqlx::query_scalar!(r#"SELECT clock_timestamp() AS "at!""#)
        .fetch_one(&mut *tx)
        .await?;
    sqlx::query!(
        "UPDATE auth_account_freezes SET ended_at = GREATEST(began_at, $2)
         WHERE user_id = $1 AND ended_at IS NULL",
        user_id,
        at,
    )
    .execute(&mut *tx)
    .await?;
    if let Some(kind) = to {
        sqlx::query!(
            "INSERT INTO auth_account_freezes (id, user_id, kind, began_at)
             VALUES ($1, $2, $3, $4)",
            Uuid::new_v4(),
            user_id,
            kind.as_str(),
            at,
        )
        .execute(&mut *tx)
        .await?;
    }
    let now = standing(&mut *tx, user_id).await?;
    tx.commit().await?;
    Ok(Outcome::Changed {
        before: before.map(|f| f.kind),
        now,
    })
}

/// Whether the account can sign in at all. A deletion's claim takes the
/// password, so it is false from then on.
pub(crate) async fn has_login(conn: &mut PgConnection, user_id: Uuid) -> Result<bool, sqlx::Error> {
    sqlx::query_scalar!(
        r#"SELECT EXISTS(
               SELECT 1 FROM user_credentials
               WHERE actor_id = $1 AND password_hash IS NOT NULL
           ) AS "exists!""#,
        user_id,
    )
    .fetch_one(conn)
    .await
}

/// Of `accounts`, the ones no freeze stands on. A sweep that deletes
/// accounts asks this after it locked their rows, so a freeze either
/// committed first and is seen here, or waits for the sweep.
pub async fn not_frozen(
    conn: &mut PgConnection,
    accounts: &[Uuid],
) -> Result<Vec<Uuid>, sqlx::Error> {
    sqlx::query_scalar!(
        r#"SELECT account AS "account!" FROM UNNEST($1::uuid[]) AS account
           WHERE NOT EXISTS (
               SELECT 1 FROM auth_account_freezes f
               WHERE f.user_id = account AND f.ended_at IS NULL
           )"#,
        accounts,
    )
    .fetch_all(conn)
    .await
}

/// Whether the hold standing on the account keeps one of its locks shut: one made
/// before the hold began. False without a hold, for a lock made under it,
/// and for an unknown lock or another account's.
pub async fn keeps_shut(pool: &PgPool, user_id: Uuid, lock: Uuid) -> Result<bool, sqlx::Error> {
    sqlx::query_scalar!(
        r#"SELECT EXISTS(
               SELECT 1 FROM auth_device_locks l
               JOIN auth_account_freezes f ON f.user_id = l.user_id
               WHERE l.id = $2 AND l.user_id = $1
                 AND f.kind = 'hold' AND f.ended_at IS NULL
                 AND l.created_at < f.began_at
           ) AS "shut!""#,
        user_id,
        lock,
    )
    .fetch_one(pool)
    .await
}

/// The freeze on the account a live account-deletion link belongs to. None
/// for a dead link, whoever it belonged to: the confirm answers those.
pub async fn of_deletion_link(
    pool: &PgPool,
    token_hash: &[u8],
) -> Result<Option<Freeze>, sqlx::Error> {
    sqlx::query!(
        "SELECT f.kind, f.began_at, f.ended_at FROM auth_account_deletions d
         JOIN auth_account_freezes f ON f.user_id = d.user_id AND f.ended_at IS NULL
         WHERE d.deletion_token_hash = $1
           AND d.cancelled_at IS NULL AND d.superseded_at IS NULL AND d.executed_at IS NULL
           AND (d.confirmed_at IS NOT NULL OR d.token_expires_at > NOW())",
        token_hash,
    )
    .fetch_optional(pool)
    .await?
    .map(|r| freeze_from_row!(r))
    .transpose()
}

/// The freeze on the unverified account a verification link belongs to:
/// the registration's own link, or the pending address change's.
pub async fn of_verification_link(
    pool: &PgPool,
    token_hash: &[u8],
) -> Result<Option<Freeze>, sqlx::Error> {
    sqlx::query!(
        "SELECT f.kind, f.began_at, f.ended_at FROM user_credentials c
         JOIN auth_account_freezes f ON f.user_id = c.actor_id AND f.ended_at IS NULL
         WHERE c.email_verified_at IS NULL
           AND (c.email_verification_token_hash = $1
                OR EXISTS (SELECT 1 FROM auth_email_changes e
                           WHERE e.user_id = c.actor_id AND e.new_email_token_hash = $1))
         LIMIT 1",
        token_hash,
    )
    .fetch_optional(pool)
    .await?
    .map(|r| freeze_from_row!(r))
    .transpose()
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Every act from every state: each leads where it names or stays, and
    /// only the act that names a hold turns it into an ordinary freeze.
    ///
    /// An ordinary freeze never loosens a legal hold; only releasing the hold or unfreezing ends it.
    /// ´claim:freeze:an-ordinary-freeze-never-loosens-a-hold´
    #[test]
    fn every_act_from_every_state() {
        use FreezeKind::{Hold, Ordinary};
        for (act, from, expected) in [
            (Act::Freeze, None, Step::To(Some(Ordinary))),
            (Act::Freeze, Some(Ordinary), Step::Stay),
            (Act::Freeze, Some(Hold), Step::HoldStands),
            (Act::Hold, None, Step::To(Some(Hold))),
            (Act::Hold, Some(Ordinary), Step::To(Some(Hold))),
            (Act::Hold, Some(Hold), Step::Stay),
            (Act::ReleaseHold, None, Step::NoHold),
            (Act::ReleaseHold, Some(Ordinary), Step::Stay),
            (Act::ReleaseHold, Some(Hold), Step::To(Some(Ordinary))),
            (Act::Unfreeze, None, Step::Stay),
            (Act::Unfreeze, Some(Ordinary), Step::To(None)),
            (Act::Unfreeze, Some(Hold), Step::To(None)),
        ] {
            assert_eq!(step(from, act), expected, "{act:?} from {from:?}");
        }
    }
}
