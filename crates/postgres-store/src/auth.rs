//! ´mod:module:auth´
//!
//! Authentication and onboarding state: invite links, accounts and their
//! applications, credentials, refresh-token sessions, key backups, and
//! device locks (auth.md; data-model.md "Authentication state").
//!
//! Auth gates the service, never the graph — nothing here is authoritative
//! about any record.

use chrono::{DateTime, Utc};
use common::l1::handshake::canonical_dep_list;
use common::l1::identifier::ActId;
use sqlx::{PgConnection, PgExecutor, PgPool};
use uuid::Uuid;

pub mod constraints {
    //! ´mod:module:constraints´
    //!
    //! The unique-constraint names this module's callers turn into
    //! refusals.
    //!
    //! PostgreSQL names the constraint, not the column, in a
    //! `unique_violation`: the error's `column_name` field is populated
    //! for a not-null violation and left empty for this one (PostgreSQL
    //! "Error and Notice Message Fields"). So the name is the only handle
    //! a refusal has, and two of these are names PostgreSQL chose
    //! implicitly for an inline `UNIQUE` — nothing in a migration writes
    //! them down. The others are standalone unique indexes and have no
    //! constraint row at all; the error carries the index's name just the
    //! same. A rename would silently turn a clean refusal into a 500,
    //! which is what `tests/schema.rs` pins.

    pub const ACTORS_HANDLE: &str = "actors_handle_key";
    pub const ACTORS_PUBKEY: &str = "actors_actor_pubkey_key";
    pub const ACTORS_ADDRESS: &str = "actors_realization_address_key";
    pub const CREDENTIALS_EMAIL: &str = "user_credentials_email_key";
    /// One open application per account and approver — the
    /// WAITING_ON_VIEWER refusal of a second stage.
    pub const APPLICATIONS_ONE_OPEN_PER_APPROVER: &str =
        "auth_applications_one_open_per_approver_idx";

    /// Every name a refusal in this module depends on — what the schema
    /// test walks.
    pub const ALL: [&str; 5] = [
        ACTORS_HANDLE,
        ACTORS_PUBKEY,
        ACTORS_ADDRESS,
        CREDENTIALS_EMAIL,
        APPLICATIONS_ONE_OPEN_PER_APPROVER,
    ];
}

/// One invite link (data-model.md `auth_invite_links`): pure service-side
/// staging UX — nothing binds until the inviter's priced approval.
#[derive(Debug, Clone)]
pub struct InviteLink {
    pub id: Uuid,
    pub inviter_id: Uuid,
    pub single_use: bool,
    pub created_at: DateTime<Utc>,
    pub expires_at: DateTime<Utc>,
    pub revoked_at: Option<DateTime<Utc>>,
}

/// The account state gating acting through CoGra (auth.md "Account
/// states"): service state on the credentials row, never a graph fact.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum AccountState {
    Guest,
    Applicant,
    Member,
}

impl AccountState {
    pub fn as_str(self) -> &'static str {
        match self {
            AccountState::Guest => "guest",
            AccountState::Applicant => "applicant",
            AccountState::Member => "member",
        }
    }

    pub fn parse(s: &str) -> Option<Self> {
        Some(match s {
            "guest" => AccountState::Guest,
            "applicant" => AccountState::Applicant,
            "member" => AccountState::Member,
            _ => return None,
        })
    }
}

fn decode_account_state(s: &str) -> Result<AccountState, sqlx::Error> {
    AccountState::parse(s)
        .ok_or_else(|| sqlx::Error::Decode(format!("unknown account_state {s:?}").into()))
}

/// One application attempt (data-model.md `auth_applications`): the
/// staging provenance and approval/landing bookkeeping of an account in
/// the applicant state — one path, in one member's queue. The joined
/// proof fields (`handle`, `email_verified`, `key_attached`) come off the
/// account rows — they are what approvability reads.
#[derive(Debug, Clone)]
pub struct Application {
    pub id: Uuid,
    pub account_id: Uuid,
    /// Whose queue the row sits in: the invite link's issuer, or the
    /// member who took the account up from its ask link.
    pub approver_id: Uuid,
    /// Exactly one of the two provenance ids is set.
    pub invite_link_id: Option<Uuid>,
    pub ask_link_id: Option<Uuid>,
    pub handle: String,
    pub email_verified: bool,
    pub key_attached: bool,
    pub approved_at: Option<DateTime<Utc>>,
    /// The approver's close (auth.md "Rejection"): set instead of
    /// `approved_at`, never alongside it.
    pub rejected_at: Option<DateTime<Utc>>,
    pub landed_at: Option<DateTime<Utc>>,
    pub created_at: DateTime<Utc>,
}

/// Why a session was revoked (auth.md "Reuse detection"): only a
/// `Rotated` token's replay can signal theft — `Owner` and `Security`
/// revocations replay benignly from signed-out devices.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum RevokedReason {
    Rotated,
    Owner,
    Security,
}

impl RevokedReason {
    pub fn as_str(self) -> &'static str {
        match self {
            RevokedReason::Rotated => "rotated",
            RevokedReason::Owner => "owner",
            RevokedReason::Security => "security",
        }
    }

    pub fn parse(s: &str) -> Option<Self> {
        Some(match s {
            "rotated" => RevokedReason::Rotated,
            "owner" => RevokedReason::Owner,
            "security" => RevokedReason::Security,
            _ => return None,
        })
    }
}

fn decode_revoked_reason(s: &str) -> Result<RevokedReason, sqlx::Error> {
    RevokedReason::parse(s)
        .ok_or_else(|| sqlx::Error::Decode(format!("unknown revoked_reason {s:?}").into()))
}

/// One refresh-token session row (auth.md "Sessions"). A rotated row
/// links its successor and carries the successor's token sealed under
/// the consumed token — openable only by presenting that raw token,
/// never from the database alone.
#[derive(Debug, Clone)]
pub struct Session {
    pub id: Uuid,
    pub user_id: Uuid,
    pub created_at: DateTime<Utc>,
    pub last_used_at: Option<DateTime<Utc>>,
    pub expires_at: DateTime<Utc>,
    pub device_label: Option<String>,
    pub revoked_at: Option<DateTime<Utc>>,
    pub revoked_reason: Option<RevokedReason>,
    pub successor_id: Option<Uuid>,
    pub successor_enc: Option<Vec<u8>>,
}

/// The account half of a user-kind actor (data-model.md
/// `user_credentials`).
#[derive(Debug, Clone)]
pub struct Credentials {
    pub actor_id: Uuid,
    pub email: String,
    pub password_hash: String,
    pub account_state: AccountState,
    pub email_verified_at: Option<DateTime<Utc>>,
}

/// Maps one user_credentials row onto the struct, decoding the account
/// state — the one mapping in this module that cannot be a `query_as!`,
/// because `account_state` is TEXT in the column and an enum in the
/// struct and the decode is fallible.
macro_rules! credentials_from_row {
    ($r:expr) => {
        Ok(Credentials {
            actor_id: $r.actor_id,
            email: $r.email,
            password_hash: $r.password_hash,
            account_state: decode_account_state(&$r.account_state)?,
            email_verified_at: $r.email_verified_at,
        })
    };
}

/// Maps one auth_invite_links row (a sqlx anonymous record) onto the
/// struct — the queries all select the same field set.
macro_rules! invite_link_from_row {
    ($r:expr) => {
        InviteLink {
            id: $r.id,
            inviter_id: $r.inviter_id,
            single_use: $r.single_use,
            created_at: $r.created_at,
            expires_at: $r.expires_at,
            revoked_at: $r.revoked_at,
        }
    };
}

pub async fn create_invite_link(
    pool: &PgPool,
    id: Uuid,
    inviter_id: Uuid,
    single_use: bool,
    expires_at: DateTime<Utc>,
) -> Result<InviteLink, sqlx::Error> {
    sqlx::query!(
        "INSERT INTO auth_invite_links (id, inviter_id, single_use, expires_at)
         VALUES ($1, $2, $3, $4)
         RETURNING id, inviter_id, single_use, created_at, expires_at, revoked_at",
        id,
        inviter_id,
        single_use,
        expires_at,
    )
    .fetch_one(pool)
    .await
    .map(|r| invite_link_from_row!(r))
}

pub async fn invite_link(pool: &PgPool, id: Uuid) -> Result<Option<InviteLink>, sqlx::Error> {
    Ok(sqlx::query!(
        "SELECT id, inviter_id, single_use, created_at, expires_at, revoked_at
         FROM auth_invite_links WHERE id = $1",
        id,
    )
    .fetch_optional(pool)
    .await?
    .map(|r| invite_link_from_row!(r)))
}

pub async fn invite_links_for(
    pool: &PgPool,
    inviter_id: Uuid,
) -> Result<Vec<InviteLink>, sqlx::Error> {
    Ok(sqlx::query!(
        "SELECT id, inviter_id, single_use, created_at, expires_at, revoked_at
         FROM auth_invite_links WHERE inviter_id = $1
         ORDER BY created_at DESC",
        inviter_id,
    )
    .fetch_all(pool)
    .await?
    .into_iter()
    .map(|r| invite_link_from_row!(r))
    .collect())
}

/// Revokes the issuer's own link; false when the link is not theirs (or
/// does not exist).
pub async fn revoke_invite_link(
    pool: &PgPool,
    id: Uuid,
    inviter_id: Uuid,
) -> Result<bool, sqlx::Error> {
    Ok(sqlx::query!(
        "UPDATE auth_invite_links SET revoked_at = NOW()
         WHERE id = $1 AND inviter_id = $2 AND revoked_at IS NULL",
        id,
        inviter_id,
    )
    .execute(pool)
    .await?
    .rows_affected()
        == 1)
}

/// Whether the link can stage a new applicant now: live, and — for a
/// single-use link — its one slot not yet used (invitations.md §4 "Link
/// modes"). Account creation uses the link up for good (auth.md
/// "Invite-link generation"), so the slot is the link's own `used_at`
/// stamp, written by [`register_account`], rather than the application
/// row: an applicant's deletion and the reaper both remove that row, and
/// neither gives the slot back. The one reckoning — registration,
/// `inviteLinkCheck` and `InviteLink.usable` all read it here.
pub async fn invite_link_usable<'e>(
    executor: impl PgExecutor<'e>,
    id: Uuid,
) -> Result<bool, sqlx::Error> {
    sqlx::query_scalar!(
        r#"SELECT EXISTS(
               SELECT 1 FROM auth_invite_links l
               WHERE l.id = $1
                 AND l.revoked_at IS NULL
                 AND l.expires_at > NOW()
                 AND (NOT l.single_use OR l.used_at IS NULL)
           ) AS "usable!""#,
        id,
    )
    .fetch_one(executor)
    .await
}

/// The outcome of a registration against the two uniqueness constraints
/// (auth.md "Registration collision").
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum RegisterOutcome {
    Created,
    /// The link stopped being usable before the application row could be
    /// written — a concurrent registration took its single-use slot.
    InviteUnusable,
    HandleTaken,
    EmailInUse,
}

/// Registers an account through an invite link, in one transaction
/// (auth.md §Application step 2): the actor row (no key yet), the
/// credentials in the applicant state, the first profile version
/// (display name = handle until the owner edits), the account's ask link
/// (auth.md "The ask link"), its acceptance of the Terms version in force
/// (auth.md "Accepting the Terms"), that its holder passed the age check
/// (auth.md "The age check": the caller ran it), and the application row
/// against the link, in its issuer's queue. A dead account — never
/// verified and past `dead_before` — holding the handle or email is
/// deleted first, so the experience never depends on the reaper's
/// schedule; a frozen one is not dead ([`reap_unverified_accounts`]), so
/// its handle and email stay taken.
///
/// The link row is locked for the transaction and its usability read
/// again under the lock, so two registrations racing for one single-use
/// slot queue there: the second reads the first's committed `used_at`
/// stamp and refuses (PostgreSQL "Explicit Locking", row-level locks
/// under Read Committed). The stamp is the first registration's instant;
/// a multi-use link keeps it too, as the time it was first used.
#[expect(
    clippy::too_many_arguments,
    reason = "the arguments are the values of the one registration the transaction writes, and a struct would only repeat them"
)]
pub async fn register_account(
    pool: &PgPool,
    account_id: Uuid,
    application_id: Uuid,
    invite_link_id: Uuid,
    handle: &str,
    email: &str,
    password_hash: &str,
    verification_token_hash: &[u8],
    dead_before: DateTime<Utc>,
) -> Result<RegisterOutcome, sqlx::Error> {
    let mut tx = pool.begin().await?;
    let Some(issuer) = sqlx::query_scalar!(
        "SELECT inviter_id FROM auth_invite_links WHERE id = $1 FOR UPDATE",
        invite_link_id,
    )
    .fetch_optional(&mut *tx)
    .await?
    else {
        return Ok(RegisterOutcome::InviteUnusable);
    };
    if !invite_link_usable(&mut *tx, invite_link_id).await? {
        return Ok(RegisterOutcome::InviteUnusable);
    }
    let dead: Vec<Uuid> = sqlx::query_scalar!(
        "SELECT c.actor_id FROM user_credentials c
         JOIN actors a ON a.id = c.actor_id
         WHERE c.email_verified_at IS NULL
           AND c.created_at < $1
           AND (a.handle = $2 OR c.email = $3)
         ORDER BY c.actor_id
         FOR UPDATE OF c",
        dead_before,
        handle,
        email,
    )
    .fetch_all(&mut *tx)
    .await?;
    let dead = crate::freeze::not_frozen(&mut tx, &dead).await?;
    delete_account_rows(&mut tx, &dead).await?;

    let inserted = sqlx::query!(
        "INSERT INTO actors (id, kind, handle) VALUES ($1, 'user', $2)",
        account_id,
        handle,
    )
    .execute(&mut *tx)
    .await;
    if let Some(outcome) = refused_unique(inserted)? {
        return Ok(outcome);
    }
    let inserted = sqlx::query!(
        "INSERT INTO user_credentials
             (actor_id, email, password_hash, account_state,
              email_verification_token_hash)
         VALUES ($1, $2, $3, 'applicant', $4)",
        account_id,
        email,
        password_hash,
        verification_token_hash,
    )
    .execute(&mut *tx)
    .await;
    if let Some(outcome) = refused_unique(inserted)? {
        return Ok(outcome);
    }
    sqlx::query!(
        "INSERT INTO actor_profile_versions (actor_id, display_name)
         VALUES ($1, $2)",
        account_id,
        handle,
    )
    .execute(&mut *tx)
    .await?;
    sqlx::query!(
        "INSERT INTO auth_ask_links (account_id) VALUES ($1)",
        account_id,
    )
    .execute(&mut *tx)
    .await?;
    crate::legal::accept_at_registration(&mut tx, account_id).await?;
    sqlx::query!(
        "INSERT INTO auth_age_checks (user_id) VALUES ($1)",
        account_id,
    )
    .execute(&mut *tx)
    .await?;
    sqlx::query!(
        "INSERT INTO auth_applications (id, account_id, approver_id, invite_link_id)
         VALUES ($1, $2, $3, $4)",
        application_id,
        account_id,
        issuer,
        invite_link_id,
    )
    .execute(&mut *tx)
    .await?;
    sqlx::query!(
        "UPDATE auth_invite_links SET used_at = COALESCE(used_at, NOW()) WHERE id = $1",
        invite_link_id,
    )
    .execute(&mut *tx)
    .await?;
    tx.commit().await?;
    Ok(RegisterOutcome::Created)
}

/// Maps a unique-constraint violation onto the registration outcome it
/// refuses with; passes every other result through.
fn refused_unique(
    result: Result<sqlx::postgres::PgQueryResult, sqlx::Error>,
) -> Result<Option<RegisterOutcome>, sqlx::Error> {
    match result {
        Ok(_) => Ok(None),
        Err(sqlx::Error::Database(e)) if e.is_unique_violation() => match e.constraint() {
            Some(constraints::ACTORS_HANDLE) => Ok(Some(RegisterOutcome::HandleTaken)),
            Some(constraints::CREDENTIALS_EMAIL) => Ok(Some(RegisterOutcome::EmailInUse)),
            _ => Err(sqlx::Error::Database(e)),
        },
        Err(e) => Err(e),
    }
}

/// Deletes accounts whole — staged writes, profile versions, credentials,
/// and the actor row, whose FK cascades take sessions, applications,
/// backups, and the other user-scoped rows. Staged writes go first: their
/// actor FK does not cascade. Only ever called for accounts nothing of
/// which can reach L1 — the reaper's never-verified ones (auth.md
/// "Reaper") and an applicant none of whose approvals was sent, deleting
/// itself ([`delete_applicant_account`]).
async fn delete_account_rows(conn: &mut PgConnection, ids: &[Uuid]) -> Result<(), sqlx::Error> {
    if ids.is_empty() {
        return Ok(());
    }
    sqlx::query!("DELETE FROM staged_writes WHERE actor_id = ANY($1)", ids)
        .execute(&mut *conn)
        .await?;
    sqlx::query!(
        "DELETE FROM actor_profile_versions WHERE actor_id = ANY($1)",
        ids,
    )
    .execute(&mut *conn)
    .await?;
    sqlx::query!("DELETE FROM user_credentials WHERE actor_id = ANY($1)", ids)
        .execute(&mut *conn)
        .await?;
    sqlx::query!("DELETE FROM actors WHERE id = ANY($1)", ids)
        .execute(&mut *conn)
        .await?;
    Ok(())
}

/// Maps one application row (a sqlx anonymous record, account rows
/// joined) onto the struct — the queries all select the same field set.
macro_rules! application_from_row {
    ($r:expr) => {
        Application {
            id: $r.id,
            account_id: $r.account_id,
            approver_id: $r.approver_id,
            invite_link_id: $r.invite_link_id,
            ask_link_id: $r.ask_link_id,
            handle: $r.handle,
            email_verified: $r.email_verified,
            key_attached: $r.key_attached,
            approved_at: $r.approved_at,
            rejected_at: $r.rejected_at,
            landed_at: $r.landed_at,
            created_at: $r.created_at,
        }
    };
}

pub async fn application(pool: &PgPool, id: Uuid) -> Result<Option<Application>, sqlx::Error> {
    Ok(sqlx::query!(
        r#"SELECT ap.id, ap.account_id, ap.approver_id, ap.invite_link_id, ap.ask_link_id,
                  a.handle,
                  (c.email_verified_at IS NOT NULL) AS "email_verified!",
                  (a.actor_pubkey IS NOT NULL) AS "key_attached!",
                  ap.approved_at, ap.rejected_at, ap.landed_at, ap.created_at
           FROM auth_applications ap
           JOIN actors a ON a.id = ap.account_id
           JOIN user_credentials c ON c.actor_id = ap.account_id
           WHERE ap.id = $1"#,
        id,
    )
    .fetch_optional(pool)
    .await?
    .map(|r| application_from_row!(r)))
}

/// The account's current application — the applicant's own view of its
/// progress (`User.application`); None when the account has none.
///
/// With several paths open the precedence decides which one the account
/// reads (seam 099 ruling 66): the landed path; else the approved-not-
/// landed path with the earliest live vouch; else the newest waiting path;
/// else the newest closed one. A member reads the path the ceremony
/// completed through; an applicant reads the vouch in play when there is
/// one, the newest open queue entry when there is not, and the latest
/// close only when nothing else is left.
pub async fn current_application_for(
    pool: &PgPool,
    account_id: Uuid,
) -> Result<Option<Application>, sqlx::Error> {
    Ok(sqlx::query!(
        r#"SELECT ap.id, ap.account_id, ap.approver_id, ap.invite_link_id, ap.ask_link_id,
                  a.handle,
                  (c.email_verified_at IS NOT NULL) AS "email_verified!",
                  (a.actor_pubkey IS NOT NULL) AS "key_attached!",
                  ap.approved_at, ap.rejected_at, ap.landed_at, ap.created_at
           FROM auth_applications ap
           JOIN actors a ON a.id = ap.account_id
           JOIN user_credentials c ON c.actor_id = ap.account_id
           WHERE ap.account_id = $1
           ORDER BY
               CASE WHEN ap.landed_at IS NOT NULL THEN 0
                    WHEN ap.approved_at IS NOT NULL THEN 1
                    WHEN ap.rejected_at IS NULL THEN 2
                    ELSE 3 END,
               CASE WHEN ap.landed_at IS NULL THEN ap.approved_at END ASC NULLS LAST,
               ap.created_at DESC
           LIMIT 1"#,
        account_id,
    )
    .fetch_optional(pool)
    .await?
    .map(|r| application_from_row!(r)))
}

/// The inviter's approval queue for one link, newest first. A row whose
/// account landed through another path has left the queue (seam 099
/// ruling 67): it is filtered here, at the read, and nothing marks it.
/// So has every unlanded row of an account whose deletion executed — a
/// deleted account leaves the vouch surfaces; a landed row stays, since a
/// landed vouch is history.
pub async fn applications_for_link(
    pool: &PgPool,
    invite_link_id: Uuid,
) -> Result<Vec<Application>, sqlx::Error> {
    Ok(sqlx::query!(
        r#"SELECT ap.id, ap.account_id, ap.approver_id, ap.invite_link_id, ap.ask_link_id,
                  a.handle,
                  (c.email_verified_at IS NOT NULL) AS "email_verified!",
                  (a.actor_pubkey IS NOT NULL) AS "key_attached!",
                  ap.approved_at, ap.rejected_at, ap.landed_at, ap.created_at
           FROM auth_applications ap
           JOIN actors a ON a.id = ap.account_id
           JOIN user_credentials c ON c.actor_id = ap.account_id
           WHERE ap.invite_link_id = $1
             AND NOT EXISTS (SELECT 1 FROM auth_applications o
                             WHERE o.account_id = ap.account_id
                               AND o.landed_at IS NOT NULL AND o.id <> ap.id)
             AND (ap.landed_at IS NOT NULL
                  OR NOT EXISTS (SELECT 1 FROM auth_account_deletions d
                                 WHERE d.user_id = ap.account_id
                                   AND d.executed_at IS NOT NULL))
           ORDER BY ap.created_at DESC"#,
        invite_link_id,
    )
    .fetch_all(pool)
    .await?
    .into_iter()
    .map(|r| application_from_row!(r))
    .collect())
}

/// One approver's approval queue across both ends of the funnel
/// (api-spec `approvalQueue`): the applications waiting on their vouch,
/// staged through their invite links or taken up from ask links, oldest
/// first. Waiting only — neither approved nor rejected. A row whose
/// account landed through another path has left the queue (seam 099
/// ruling 67), and so has one whose account's deletion executed: both
/// are filtered here, at the read, and nothing marks them. A deletion
/// confirmed but still in its grace can be cancelled, so its account
/// stays in the queue until the deletion executes.
pub async fn approval_queue(
    pool: &PgPool,
    approver: Uuid,
) -> Result<Vec<Application>, sqlx::Error> {
    Ok(sqlx::query!(
        r#"SELECT ap.id, ap.account_id, ap.approver_id, ap.invite_link_id, ap.ask_link_id,
                  a.handle,
                  (c.email_verified_at IS NOT NULL) AS "email_verified!",
                  (a.actor_pubkey IS NOT NULL) AS "key_attached!",
                  ap.approved_at, ap.rejected_at, ap.landed_at, ap.created_at
           FROM auth_applications ap
           JOIN actors a ON a.id = ap.account_id
           JOIN user_credentials c ON c.actor_id = ap.account_id
           WHERE ap.approver_id = $1
             AND ap.approved_at IS NULL
             AND ap.rejected_at IS NULL
             AND ap.landed_at IS NULL
             AND NOT EXISTS (SELECT 1 FROM auth_applications o
                             WHERE o.account_id = ap.account_id
                               AND o.landed_at IS NOT NULL)
             AND NOT EXISTS (SELECT 1 FROM auth_account_deletions d
                             WHERE d.user_id = ap.account_id
                               AND d.executed_at IS NOT NULL)
           ORDER BY ap.created_at ASC, ap.id ASC"#,
        approver,
    )
    .fetch_all(pool)
    .await?
    .into_iter()
    .map(|r| application_from_row!(r))
    .collect())
}

/// The account's own ask link (auth.md "The ask link"); None for an
/// account that never applied — the genesis cast.
pub async fn ask_link_of(pool: &PgPool, account_id: Uuid) -> Result<Option<Uuid>, sqlx::Error> {
    sqlx::query_scalar!(
        "SELECT id FROM auth_ask_links WHERE account_id = $1",
        account_id,
    )
    .fetch_optional(pool)
    .await
}

/// What an ask link answers before anything is written (api-spec
/// `askLinkCheck`).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct AskLinkState {
    /// The asking account's handle.
    pub handle: String,
    /// The account is a member: the ceremony landed, the link retired.
    pub landed: bool,
    /// An application of the account is open in the viewer's own queue —
    /// waiting, or approved with the viewer's vouch in flight. Always
    /// false without a viewer.
    pub open_with_viewer: bool,
}

/// Reads an ask link for `viewer` (or anonymously); None when the id
/// names no link, or its account's deletion executed — a deleted account
/// leaves the vouch surfaces, and [`stage_application`] reads it as
/// unknown too. The two flags are exactly [`stage_application`]'s other
/// refusals, so the check gates the staging call it precedes.
pub async fn ask_link_state(
    pool: &PgPool,
    id: Uuid,
    viewer: Option<Uuid>,
) -> Result<Option<AskLinkState>, sqlx::Error> {
    Ok(sqlx::query!(
        r#"SELECT a.handle,
                  (c.account_state = 'member') AS "landed!",
                  EXISTS (SELECT 1 FROM auth_applications ap
                          WHERE ap.account_id = k.account_id
                            AND ap.approver_id = $2
                            AND ap.rejected_at IS NULL
                            AND ap.landed_at IS NULL) AS "open_with_viewer!"
           FROM auth_ask_links k
           JOIN actors a ON a.id = k.account_id
           JOIN user_credentials c ON c.actor_id = k.account_id
           WHERE k.id = $1
             AND NOT EXISTS (SELECT 1 FROM auth_account_deletions d
                             WHERE d.user_id = k.account_id
                               AND d.executed_at IS NOT NULL)"#,
        id,
        viewer,
    )
    .fetch_optional(pool)
    .await?
    .map(|r| AskLinkState {
        handle: r.handle,
        landed: r.landed,
        open_with_viewer: r.open_with_viewer,
    }))
}

/// The outcome of taking up an ask link.
#[derive(Debug, Clone)]
pub enum StageOutcome {
    /// The account now waits in the approver's queue on this row.
    Staged(Application),
    /// The id names no ask link, or its account is gone or its deletion
    /// executed.
    Unknown,
    /// The account is a member: landing retired the link.
    Landed,
    /// An application of the account is already open in the approver's
    /// queue — waiting, or approved with their vouch in flight.
    OpenWithApprover,
}

/// Takes up an ask link (auth.md "The ask link"): stages its account as a
/// waiting application in `approver`'s queue — a queue entry and nothing
/// else; approval is the ordinary act. No approvability is required, and
/// a live application in another member's queue never refuses (EC-R3:
/// several members may be asked at once).
///
/// Runs under the account lock ([`lock_account`]), so a stage and a
/// landing serialize: a stage never writes a waiting row beside a landing
/// that already happened. The one-open-per-approver rule is the partial
/// unique index, so two stages by the same member race to exactly one
/// row and the loser reads [`StageOutcome::OpenWithApprover`].
pub async fn stage_application(
    pool: &PgPool,
    application_id: Uuid,
    ask_link: Uuid,
    approver: Uuid,
) -> Result<StageOutcome, sqlx::Error> {
    let mut tx = pool.begin().await?;
    let Some(account_id) = sqlx::query_scalar!(
        "SELECT account_id FROM auth_ask_links WHERE id = $1",
        ask_link,
    )
    .fetch_optional(&mut *tx)
    .await?
    else {
        return Ok(StageOutcome::Unknown);
    };
    if !lock_account(&mut tx, account_id).await? {
        return Ok(StageOutcome::Unknown);
    }
    let account = sqlx::query!(
        r#"SELECT c.account_state = 'member' AS "member!",
                  EXISTS(SELECT 1 FROM auth_account_deletions d
                         WHERE d.user_id = c.actor_id AND d.executed_at IS NOT NULL)
                      AS "deleted!"
           FROM user_credentials c WHERE c.actor_id = $1"#,
        account_id,
    )
    .fetch_one(&mut *tx)
    .await?;
    if account.deleted {
        return Ok(StageOutcome::Unknown);
    }
    if account.member {
        return Ok(StageOutcome::Landed);
    }
    let inserted = sqlx::query!(
        "INSERT INTO auth_applications (id, account_id, approver_id, ask_link_id)
         VALUES ($1, $2, $3, $4)",
        application_id,
        account_id,
        approver,
        ask_link,
    )
    .execute(&mut *tx)
    .await;
    match inserted {
        Ok(_) => {}
        Err(sqlx::Error::Database(e))
            if e.is_unique_violation()
                && e.constraint() == Some(constraints::APPLICATIONS_ONE_OPEN_PER_APPROVER) =>
        {
            return Ok(StageOutcome::OpenWithApprover);
        }
        Err(e) => return Err(e),
    }
    tx.commit().await?;
    application(pool, application_id)
        .await?
        .map(StageOutcome::Staged)
        .ok_or_else(|| sqlx::Error::RowNotFound)
}

/// Marks the email channel proven (auth.md §Application step 4).
/// Single-use, and dead accounts — past `dead_before`, never verified —
/// cannot verify: they are already replaceable.
///
/// A carve-out change's link is never an ordinary verification token,
/// even though it sits in the same column: it was mailed to the new
/// address, so it must not verify the old one — whatever state its
/// change is in (`apply_email_change` is its only way in).
///
/// The proof is one of the two approvability proofs, so the verification
/// writes APPLICATION_APPROVABLE in its own transaction when it completes
/// the pair (`notifications::write_approvable`). The update holds the
/// credentials row — the account lock — so a key attached at the same
/// moment serializes with it and exactly one of the two sees both proofs.
pub async fn verify_account_email(
    pool: &PgPool,
    verification_token_hash: &[u8],
    dead_before: DateTime<Utc>,
) -> Result<Option<Uuid>, sqlx::Error> {
    let mut tx = pool.begin().await?;
    let verified = sqlx::query_scalar!(
        "UPDATE user_credentials
         SET email_verified_at = NOW()
         WHERE email_verification_token_hash = $1
           AND email_verified_at IS NULL
           AND created_at >= $2
           AND NOT EXISTS (SELECT 1 FROM auth_email_changes
                           WHERE new_email_token_hash = $1)
         RETURNING actor_id",
        verification_token_hash,
        dead_before,
    )
    .fetch_optional(&mut *tx)
    .await?;
    if let Some(account) = verified {
        crate::notifications::write_approvable(&mut tx, account).await?;
    }
    tx.commit().await?;
    Ok(verified)
}

/// The live, unverified account holding an email — the resend target.
pub async fn unverified_account_by_email(
    pool: &PgPool,
    email: &str,
    dead_before: DateTime<Utc>,
) -> Result<Option<Uuid>, sqlx::Error> {
    sqlx::query_scalar!(
        "SELECT actor_id FROM user_credentials
         WHERE email = $1 AND email_verified_at IS NULL AND created_at >= $2",
        email,
        dead_before,
    )
    .fetch_optional(pool)
    .await
}

/// Replaces the verification token for a resend — the raw token never
/// persists, so a resend mints a fresh secret.
pub async fn rotate_verification_token(
    pool: &PgPool,
    account_id: Uuid,
    new_token_hash: &[u8],
) -> Result<(), sqlx::Error> {
    sqlx::query!(
        "UPDATE user_credentials SET email_verification_token_hash = $2
         WHERE actor_id = $1 AND email_verified_at IS NULL",
        account_id,
        new_token_hash,
    )
    .execute(pool)
    .await?;
    Ok(())
}

/// The outcome of a key attach against the actor-identity uniqueness
/// indexes (auth.md §Application step 3): an address binds at most one
/// account.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum AttachOutcome {
    Attached,
    /// The key or its derived address is already bound to a different
    /// account. The unique indexes are the enforcement, so a concurrent
    /// duplicate attach cannot slip through a check-then-write gap.
    KeyInUse,
    /// The account is not an applicant whose address is still unfunded.
    Refused,
}

/// Attaches the device-minted actor identity — the key ceremony's server
/// half (auth.md §Application step 3). Replaceable while the account is
/// an applicant whose address is unfunded; `Refused` once a funding row
/// names the account or its attached address — the burn binds the
/// address, and swapping the key would strand it — or when the account is
/// not an applicant at all; `KeyInUse` when the key is bound to a
/// different account.
///
/// Runs under the account lock the admission staging holds
/// ([`lock_account`]), so an attach cannot slip between the staging's
/// read of the address and its funding claim: it waits, then finds the
/// funding row. A funding row that outlived a deleted account names only
/// its address, so a fresh account may attach that key — and is then
/// bound by it, and never funded again.
///
/// The first attach is the other approvability proof: when it completes
/// the pair it writes APPLICATION_APPROVABLE in the same transaction
/// (`notifications::write_approvable`). A replacement never does — the
/// account was already as approvable as it gets.
pub async fn attach_actor_key(
    pool: &PgPool,
    account_id: Uuid,
    actor_pubkey: &[u8],
    address: &str,
) -> Result<AttachOutcome, sqlx::Error> {
    let mut tx = pool.begin().await?;
    lock_account(&mut tx, account_id).await?;
    let first_key = sqlx::query_scalar!(
        r#"SELECT actor_pubkey IS NULL AS "first!" FROM actors WHERE id = $1"#,
        account_id,
    )
    .fetch_optional(&mut *tx)
    .await?
    .unwrap_or(false);
    let updated = sqlx::query!(
        "UPDATE actors a
         SET actor_pubkey = $2, realization_address = $3
         FROM user_credentials c
         WHERE a.id = $1 AND c.actor_id = a.id
           AND a.kind = 'user'
           AND c.account_state = 'applicant'
           AND NOT EXISTS(
               SELECT 1 FROM auth_admission_fundings f
               WHERE f.account_id = a.id OR f.address = a.realization_address
           )",
        account_id,
        actor_pubkey,
        address,
    )
    .execute(&mut *tx)
    .await;
    let outcome = match updated {
        Ok(r) if r.rows_affected() == 1 => AttachOutcome::Attached,
        Ok(_) => AttachOutcome::Refused,
        Err(sqlx::Error::Database(e)) if e.is_unique_violation() => match e.constraint() {
            Some(constraints::ACTORS_PUBKEY | constraints::ACTORS_ADDRESS) => {
                AttachOutcome::KeyInUse
            }
            _ => return Err(sqlx::Error::Database(e)),
        },
        Err(e) => return Err(e),
    };
    if outcome == AttachOutcome::Attached {
        if first_key {
            crate::notifications::write_approvable(&mut tx, account_id).await?;
        }
        tx.commit().await?;
    }
    Ok(outcome)
}

/// Marks the inviter's priced approval — the `approved_at IS NULL AND
/// rejected_at IS NULL` predicate is the concurrency gate against a
/// duplicate approval and against a concurrent rejection
/// ([`reject_application`] gates on the same pair, so exactly one of the
/// two marks lands). Refused (None) unless the application is still
/// waiting and approvable: email verified and key attached, both enforced
/// here as well as validated by the caller (auth.md §Application). No
/// clock gates it — an application waits on a vouch with no timer
/// (auth.md "Expiry"). A path whose account already landed — through any
/// path — is past every decision: it left its queue at the landing. So is
/// a path whose account's deletion executed: the caller holds the account
/// lock the executor's claim takes, so a claim and this mark serialize —
/// the account is either deleted and refused here, or approved first and
/// then deleted, when its landing answers [`Landing::Deleted`].
///
/// `approved_at` means "this path has a live vouch since": the caller
/// records the vouch ([`record_vouch`]) under the account lock before
/// releasing it, and clears the mark ([`unmark_unvouched`]) if the
/// sequence fails before the vouch exists.
pub async fn approve_application(pool: &PgPool, id: Uuid) -> Result<Option<Uuid>, sqlx::Error> {
    sqlx::query_scalar!(
        "UPDATE auth_applications ap
         SET approved_at = NOW()
         FROM actors a, user_credentials c
         WHERE ap.id = $1 AND a.id = ap.account_id AND c.actor_id = ap.account_id
           AND ap.approved_at IS NULL
           AND ap.rejected_at IS NULL
           AND ap.landed_at IS NULL
           AND c.account_state = 'applicant'
           AND c.email_verified_at IS NOT NULL
           AND a.actor_pubkey IS NOT NULL
           AND NOT EXISTS (SELECT 1 FROM auth_applications o
                           WHERE o.account_id = ap.account_id AND o.landed_at IS NOT NULL)
           AND NOT EXISTS (SELECT 1 FROM auth_account_deletions d
                           WHERE d.user_id = ap.account_id AND d.executed_at IS NOT NULL)
         RETURNING ap.account_id",
        id,
    )
    .fetch_optional(pool)
    .await
}

/// Closes one application in `approver`'s queue (auth.md "Rejection"):
/// sets `rejected_at` and nothing else — the row, the account and its
/// key all stay. The row is in the queue of its approver, whichever end
/// of the funnel staged it. The waiting predicate is the concurrency gate
/// against a concurrent approval or a second rejection, mirroring
/// [`approve_application`]'s. False when the row is not waiting in that
/// queue — unknown, foreign, approved, already rejected, or left the
/// queue when its account landed through another path alike; the caller
/// reads the row to name which. A close tells its applicant
/// (APPLICATION_REJECTED, written in the same transaction).
pub async fn reject_application(
    pool: &PgPool,
    id: Uuid,
    approver: Uuid,
) -> Result<bool, sqlx::Error> {
    let mut tx = pool.begin().await?;
    let closed = sqlx::query_scalar!(
        "UPDATE auth_applications ap
         SET rejected_at = NOW()
         WHERE ap.id = $1 AND ap.approver_id = $2
           AND ap.approved_at IS NULL
           AND ap.rejected_at IS NULL
           AND ap.landed_at IS NULL
           AND NOT EXISTS (SELECT 1 FROM auth_applications o
                           WHERE o.account_id = ap.account_id AND o.landed_at IS NOT NULL)
         RETURNING ap.id",
        id,
        approver,
    )
    .fetch_optional(&mut *tx)
    .await?;
    if let Some(closed) = closed {
        crate::notifications::write_rejected(&mut tx, &[closed]).await?;
    }
    tx.commit().await?;
    Ok(closed.is_some())
}

/// Closes every application still waiting through one of `approver`'s
/// invite links (auth.md "Rejection", "A flood is closed by the link"),
/// returning how many closed; None when the link is unknown or not
/// theirs. Approved, already-rejected and landed-elsewhere rows are
/// passed over, so a queue
/// that moves under the sweep never defeats it, and a revoked link still
/// sweeps — revocation stops new staging only. Each closed row is an
/// ordinary rejection, under the same waiting predicate
/// [`reject_application`] gates on, and tells its own applicant.
pub async fn reject_link_applications(
    pool: &PgPool,
    invite_link_id: Uuid,
    approver: Uuid,
) -> Result<Option<u64>, sqlx::Error> {
    let owned = sqlx::query_scalar!(
        r#"SELECT EXISTS(
               SELECT 1 FROM auth_invite_links WHERE id = $1 AND inviter_id = $2
           ) AS "owned!""#,
        invite_link_id,
        approver,
    )
    .fetch_one(pool)
    .await?;
    if !owned {
        return Ok(None);
    }
    let mut tx = pool.begin().await?;
    let closed = sqlx::query_scalar!(
        "UPDATE auth_applications ap
         SET rejected_at = NOW()
         WHERE ap.invite_link_id = $1 AND ap.approver_id = $2
           AND ap.approved_at IS NULL
           AND ap.rejected_at IS NULL
           AND ap.landed_at IS NULL
           AND NOT EXISTS (SELECT 1 FROM auth_applications o
                           WHERE o.account_id = ap.account_id AND o.landed_at IS NOT NULL)
         RETURNING ap.id",
        invite_link_id,
        approver,
    )
    .fetch_all(&mut *tx)
    .await?;
    crate::notifications::write_rejected(&mut tx, &closed).await?;
    tx.commit().await?;
    Ok(Some(closed.len() as u64))
}

/// Locks the account for the caller's transaction — the serialization
/// point of the admission staging sequence (auth.md "Funding"): every
/// approval of any of the account's paths, the status-poll repair hook,
/// and the key attach queue here, so the funding claim and the staged
/// Registration happen once per account however they race. The lock is the
/// account's credentials row, which every path of the account shares —
/// an application-row lock would let two paths of one account stage past
/// each other. False when the account is gone.
pub async fn lock_account(conn: &mut PgConnection, account_id: Uuid) -> Result<bool, sqlx::Error> {
    Ok(sqlx::query_scalar!(
        "SELECT actor_id FROM user_credentials WHERE actor_id = $1 FOR UPDATE",
        account_id,
    )
    .fetch_optional(conn)
    .await?
    .is_some())
}

/// One address's admission funding (`auth_admission_fundings`): the
/// guard row the first funder inserts, and how far its burn has come.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct AdmissionFunding {
    pub address: String,
    pub account_id: Option<Uuid>,
    pub triggered_by: Option<Uuid>,
    pub amount_micro: i64,
    /// The seam idempotency key every request for this burn reuses.
    pub request_key: Uuid,
    /// The realization's ticket, once a request was answered.
    pub ticket: Option<String>,
    pub requested_at: DateTime<Utc>,
    pub attempts: i32,
    pub settled_at: Option<DateTime<Utc>>,
    pub failed_at: Option<DateTime<Utc>>,
}

/// Claims the admission funding of an address: inserts its guard row,
/// answering the fresh request key to the inserter and None to everyone
/// else. Only the inserter requests the burn — the address's one burn,
/// whichever path, retry, poll or re-registration reaches here.
pub async fn claim_admission_funding(
    pool: &PgPool,
    address: &str,
    account_id: Uuid,
    triggered_by: Option<Uuid>,
    amount_micro: i64,
) -> Result<Option<Uuid>, sqlx::Error> {
    sqlx::query_scalar!(
        "INSERT INTO auth_admission_fundings
             (address, account_id, triggered_by, amount_micro, request_key)
         VALUES ($1, $2, $3, $4, gen_random_uuid())
         ON CONFLICT (address) DO NOTHING
         RETURNING request_key",
        address,
        account_id,
        triggered_by,
        amount_micro,
    )
    .fetch_optional(pool)
    .await
}

/// Records a settled funding the operator credited directly — the genesis
/// bootstrap's cast — so the guard covers every funded address. A no-op
/// when the address already has a row.
pub async fn record_settled_funding(
    pool: &PgPool,
    address: &str,
    account_id: Option<Uuid>,
    amount_micro: i64,
) -> Result<(), sqlx::Error> {
    sqlx::query!(
        "INSERT INTO auth_admission_fundings
             (address, account_id, amount_micro, request_key, settled_at)
         VALUES ($1, $2, $3, gen_random_uuid(), NOW())
         ON CONFLICT (address) DO NOTHING",
        address,
        account_id,
        amount_micro,
    )
    .execute(pool)
    .await?;
    Ok(())
}

/// The funding row of an address, if it was ever claimed.
pub async fn admission_funding(
    pool: &PgPool,
    address: &str,
) -> Result<Option<AdmissionFunding>, sqlx::Error> {
    sqlx::query_as!(
        AdmissionFunding,
        "SELECT address, account_id, triggered_by, amount_micro, request_key, ticket,
                requested_at, attempts, settled_at, failed_at
         FROM auth_admission_fundings WHERE address = $1",
        address,
    )
    .fetch_optional(pool)
    .await
}

/// Which of `addresses` already have a funding row — the pricing read of
/// an approval batch, whose funding rate limit is spent only by the entries
/// that would claim a fresh one.
pub async fn funded_addresses(
    pool: &PgPool,
    addresses: &[String],
) -> Result<Vec<String>, sqlx::Error> {
    sqlx::query_scalar!(
        "SELECT address FROM auth_admission_fundings WHERE address = ANY($1)",
        addresses,
    )
    .fetch_all(pool)
    .await
}

/// The fundings whose burn has neither settled nor failed, oldest first —
/// the settlement pass's work list.
pub async fn pending_admission_fundings(
    pool: &PgPool,
) -> Result<Vec<AdmissionFunding>, sqlx::Error> {
    sqlx::query_as!(
        AdmissionFunding,
        "SELECT address, account_id, triggered_by, amount_micro, request_key, ticket,
                requested_at, attempts, settled_at, failed_at
         FROM auth_admission_fundings
         WHERE settled_at IS NULL AND failed_at IS NULL
         ORDER BY requested_at",
    )
    .fetch_all(pool)
    .await
}

/// Counts one burn request sent under the funding's key, recording the
/// ticket when the realization answered with one.
pub async fn record_funding_request(
    pool: &PgPool,
    address: &str,
    ticket: Option<&str>,
) -> Result<(), sqlx::Error> {
    sqlx::query!(
        "UPDATE auth_admission_fundings
         SET attempts = attempts + 1, ticket = COALESCE($2, ticket)
         WHERE address = $1",
        address,
        ticket,
    )
    .execute(pool)
    .await?;
    Ok(())
}

/// Stamps a funding settled — once; true when this call settled it.
pub async fn mark_funding_settled(pool: &PgPool, address: &str) -> Result<bool, sqlx::Error> {
    Ok(sqlx::query!(
        "UPDATE auth_admission_fundings SET settled_at = NOW()
         WHERE address = $1 AND settled_at IS NULL AND failed_at IS NULL",
        address,
    )
    .execute(pool)
    .await?
    .rows_affected()
        == 1)
}

/// Stamps a funding failed — the realization refused the burn for good.
/// The row stays: the address is still never funded twice.
pub async fn mark_funding_failed(pool: &PgPool, address: &str) -> Result<bool, sqlx::Error> {
    Ok(sqlx::query!(
        "UPDATE auth_admission_fundings SET failed_at = NOW()
         WHERE address = $1 AND settled_at IS NULL AND failed_at IS NULL",
        address,
    )
    .execute(pool)
    .await?
    .rows_affected()
        == 1)
}

/// Records one vouch decision on a path: the act id of the Opinion the
/// decision prepared for the voucher to sign (seam 099 ruling 71 — the
/// vouch is recognised by recorded act id only). Runs under the account
/// lock, after [`approve_application`] marked the path, so the mark and
/// its live vouch are never seen apart by another lock holder.
pub async fn record_vouch(
    pool: &PgPool,
    application_id: Uuid,
    voucher_id: Uuid,
    act_id: &str,
) -> Result<Uuid, sqlx::Error> {
    sqlx::query_scalar!(
        "INSERT INTO auth_application_vouches (application_id, voucher_id, act_id)
         VALUES ($1, $2, $3)
         RETURNING id",
        application_id,
        voucher_id,
        act_id,
    )
    .fetch_one(pool)
    .await
}

/// Clears the approval mark of one path that has no live or landed vouch
/// — an approval whose sequence failed after the mark. The path waits
/// again. True when it cleared.
pub async fn unmark_unvouched(pool: &PgPool, application_id: Uuid) -> Result<bool, sqlx::Error> {
    Ok(sqlx::query!(
        "UPDATE auth_applications ap SET approved_at = NULL
         WHERE ap.id = $1 AND ap.approved_at IS NOT NULL AND ap.landed_at IS NULL
           AND NOT EXISTS (SELECT 1 FROM auth_application_vouches v
                           WHERE v.application_id = ap.id AND v.lapsed_at IS NULL)",
        application_id,
    )
    .execute(pool)
    .await?
    .rows_affected()
        == 1)
}

/// Clears every approval mark of the account whose path holds no live or
/// landed vouch — a lapse, or an approval that died between its mark and
/// its vouch. Sound only under the account lock: an approval in flight
/// holds that lock from its mark to its vouch, so a lock holder never
/// sees a mark whose vouch is merely late.
pub async fn heal_unvouched_marks(
    conn: &mut PgConnection,
    account_id: Uuid,
) -> Result<u64, sqlx::Error> {
    Ok(sqlx::query!(
        "UPDATE auth_applications ap SET approved_at = NULL
         WHERE ap.account_id = $1 AND ap.approved_at IS NOT NULL AND ap.landed_at IS NULL
           AND NOT EXISTS (SELECT 1 FROM auth_application_vouches v
                           WHERE v.application_id = ap.id AND v.lapsed_at IS NULL)",
        account_id,
    )
    .execute(conn)
    .await?
    .rows_affected())
}

/// Live vouches whose Opinion can no longer land: its staged write was
/// collected (expired, or reaped) and the mirror does not hold it. Paired
/// with the account each belongs to, for [`lapse_vouches`].
pub async fn vouches_to_lapse(pool: &PgPool) -> Result<Vec<(Uuid, Uuid)>, sqlx::Error> {
    Ok(sqlx::query!(
        "SELECT v.id, ap.account_id
         FROM auth_application_vouches v
         JOIN auth_applications ap ON ap.id = v.application_id
         WHERE v.lapsed_at IS NULL AND v.landed_at IS NULL
           AND NOT EXISTS (SELECT 1 FROM mirror_records m WHERE m.record_id = v.act_id)
           AND NOT EXISTS (SELECT 1 FROM staged_writes s
                           WHERE s.act_id = v.act_id AND s.state <> 'expired')",
    )
    .fetch_all(pool)
    .await?
    .into_iter()
    .map(|r| (r.id, r.account_id))
    .collect())
}

/// Lapses the account's vouches among `vouch_ids` that still cannot land,
/// then returns their paths to waiting (`approved_at` cleared) where no
/// live vouch remains — under the account lock, so a lapse never races an
/// approval of the same account. Returns the vouches lapsed.
pub async fn lapse_vouches(
    pool: &PgPool,
    account_id: Uuid,
    vouch_ids: &[Uuid],
) -> Result<u64, sqlx::Error> {
    let mut tx = pool.begin().await?;
    if !lock_account(&mut tx, account_id).await? {
        return Ok(0);
    }
    let lapsed = sqlx::query!(
        "UPDATE auth_application_vouches v SET lapsed_at = NOW()
         WHERE v.id = ANY($1) AND v.lapsed_at IS NULL AND v.landed_at IS NULL
           AND NOT EXISTS (SELECT 1 FROM mirror_records m WHERE m.record_id = v.act_id)
           AND NOT EXISTS (SELECT 1 FROM staged_writes s
                           WHERE s.act_id = v.act_id AND s.state <> 'expired')",
        vouch_ids,
    )
    .execute(&mut *tx)
    .await?
    .rows_affected();
    heal_unvouched_marks(&mut tx, account_id).await?;
    tx.commit().await?;
    Ok(lapsed)
}

/// Accounts with a vouch whose Opinion is in the mirror but not yet
/// booked as landed — every account the landing predicate has something
/// new to decide for. Read from the mirror rather than from this pass's
/// promotions, so a late landing, a reaped staged write, or a rebuild is
/// never missed. An account whose deletion executed is no candidate: it
/// never lands (ruling PR-22), so it has nothing to decide.
pub async fn landing_candidates(pool: &PgPool) -> Result<Vec<Uuid>, sqlx::Error> {
    sqlx::query_scalar!(
        r#"SELECT DISTINCT ap.account_id AS "account_id!"
           FROM auth_application_vouches v
           JOIN auth_applications ap ON ap.id = v.application_id
           JOIN mirror_records m ON m.record_id = v.act_id
           WHERE v.landed_at IS NULL
             AND NOT EXISTS (
                 SELECT 1 FROM auth_account_deletions d
                 WHERE d.user_id = ap.account_id AND d.executed_at IS NOT NULL
             )"#,
    )
    .fetch_all(pool)
    .await
}

/// What one landing evaluation did.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Landing {
    /// The ceremony completed: the account is a member, through this path,
    /// on this voucher's edge.
    Landed {
        application_id: Uuid,
        voucher_id: Uuid,
        /// How many acts carried with the application the landing
        /// released into the batch the device now signs.
        released: u64,
    },
    /// The account was already a member; this many later vouch-Opinions
    /// were booked as landed — ordinary Opinions now (EC-R3).
    Recorded(u64),
    /// A fact is still missing: the Registration, or a confirmed vouch.
    Waiting,
    /// The account's deletion executed. Deletion is final: nothing lands,
    /// is released or is booked for it, and a late vouch's edge only
    /// stands on the graph (ruling PR-22).
    Deleted,
}

/// The landing predicate for one account (EC-R2, EC-R3), decided from
/// mirror facts and recorded act ids alone, under the account lock:
///
/// 1. **Registration fact:** a `registration_family` record by the
///    account's address is in the mirror. Any such record will do: a
///    chained Registration (a profile update) asserts the admission one
///    as its parent and cannot land before it.
/// 2. **Vouch fact:** among the account's recorded vouch acts in the
///    mirror, the earliest by the key of record `(epoch, position)` is the
///    first edge, and it wins — whichever path it was decided on, lapsed
///    or not (the GC is not final).
///
/// With both, and the account still an applicant, one transaction books
/// the winning vouch and its path landed, flips the account to member, and
/// releases the acts carried with the application as one batch (seam 099
/// ruling 73): each gains the dependencies `[admission Registration,
/// winning vouch]`, its list kept in the canonical order the host accepts
/// (formed by `common::l1::handshake::canonical_dep_list`, the one
/// definition of that order, which the database cannot sort by text), and
/// moves to `awaiting_pre_sign` for the device to sign
/// without a prompt, its GC window starting now. Nothing outside this
/// transaction can ever release them, so the batch is released exactly
/// once, by the landing that completes the ceremony. The same
/// transaction tells the winning vouch's approver (INVITE_LANDED) — that
/// approver only (EC-R3).
/// Every other path leaves its queue by the read-side filter (seam 099
/// ruling 67), so nothing more is written for them. Later vouch-Opinions
/// that confirm are booked landed as ordinary Opinions. Idempotent and
/// safe under concurrent ingestion: the lock serializes evaluations, the
/// second finds the member, and the one-landed-path index is the backstop.
/// An account whose deletion executed answers [`Landing::Deleted`] and
/// nothing is written; the execution's claim takes the same account
/// lock, so the two serialize.
pub async fn evaluate_landing(
    pool: &PgPool,
    account_id: Uuid,
    registration_family: &str,
) -> Result<Landing, sqlx::Error> {
    let mut tx = pool.begin().await?;
    if !lock_account(&mut tx, account_id).await? {
        return Ok(Landing::Waiting);
    }
    let account = sqlx::query!(
        r#"SELECT c.account_state, a.realization_address,
                  EXISTS(
                      SELECT 1 FROM auth_account_deletions d
                      WHERE d.user_id = c.actor_id AND d.executed_at IS NOT NULL
                  ) AS "deleted!"
           FROM user_credentials c JOIN actors a ON a.id = c.actor_id
           WHERE c.actor_id = $1"#,
        account_id,
    )
    .fetch_one(&mut *tx)
    .await?;
    if account.deleted {
        return Ok(Landing::Deleted);
    }
    let mut outcome = Landing::Waiting;
    if account.account_state == "applicant"
        && let Some(address) = account.realization_address
    {
        let registration = sqlx::query_scalar!(
            "SELECT record_id FROM mirror_records WHERE family = $1 AND author = $2
             ORDER BY epoch, position LIMIT 1",
            registration_family,
            address,
        )
        .fetch_optional(&mut *tx)
        .await?;
        let first_edge = sqlx::query!(
            "SELECT v.id, v.application_id, v.voucher_id, v.act_id
             FROM auth_application_vouches v
             JOIN auth_applications ap ON ap.id = v.application_id
             JOIN mirror_records m ON m.record_id = v.act_id
             WHERE ap.account_id = $1
             ORDER BY m.epoch, m.position, m.record_id
             LIMIT 1",
            account_id,
        )
        .fetch_optional(&mut *tx)
        .await?;
        if let (Some(registration), Some(edge)) = (registration, first_edge) {
            land_through(&mut tx, account_id, edge.application_id, Some(edge.id)).await?;
            crate::notifications::write_landed(
                &mut tx,
                edge.application_id,
                edge.voucher_id,
                account_id,
                &registration,
            )
            .await?;
            let carried = sqlx::query!(
                "SELECT id, deps FROM staged_writes
                 WHERE actor_id = $1 AND state = 'carried'
                 FOR UPDATE",
                account_id,
            )
            .fetch_all(&mut *tx)
            .await?;
            for write in &carried {
                let deps = released_deps(&write.deps, &registration, &edge.act_id);
                sqlx::query!(
                    "UPDATE staged_writes
                     SET state = 'awaiting_pre_sign',
                         deps = $2,
                         prepared_epoch = (SELECT last_epoch FROM mirror_epoch_cursor),
                         updated_at = NOW()
                     WHERE id = $1",
                    write.id,
                    &deps,
                )
                .execute(&mut *tx)
                .await?;
            }
            outcome = Landing::Landed {
                application_id: edge.application_id,
                voucher_id: edge.voucher_id,
                released: carried.len() as u64,
            };
        }
    }
    let recorded = sqlx::query!(
        "UPDATE auth_application_vouches v SET landed_at = NOW()
         FROM auth_applications ap, user_credentials c
         WHERE ap.id = v.application_id AND c.actor_id = ap.account_id
           AND ap.account_id = $1 AND c.account_state <> 'applicant'
           AND v.landed_at IS NULL
           AND EXISTS (SELECT 1 FROM mirror_records m WHERE m.record_id = v.act_id)",
        account_id,
    )
    .execute(&mut *tx)
    .await?
    .rows_affected();
    tx.commit().await?;
    if outcome == Landing::Waiting && recorded > 0 {
        outcome = Landing::Recorded(recorded);
    }
    Ok(outcome)
}

/// A carried write's dependency list with the landing's two dependencies
/// added, as the canonical list the host accepts. A list holding an
/// identifier that does not parse has no canonical order; it is released
/// in byte order with duplicates collapsed, so that row's own handshake
/// refuses it and the rest of the landing stands.
fn released_deps(carried: &[String], registration: &str, vouch: &str) -> Vec<String> {
    let all = || {
        carried
            .iter()
            .map(String::as_str)
            .chain([registration, vouch])
    };
    match all().map(ActId::parse).collect::<Result<Vec<_>, _>>() {
        Ok(deps) => canonical_dep_list(deps)
            .iter()
            .map(ActId::to_string)
            .collect(),
        Err(_) => all()
            .map(str::to_owned)
            .collect::<std::collections::BTreeSet<_>>()
            .into_iter()
            .collect(),
    }
}

/// The landing write: books `vouch` and its path landed — the path keeps
/// an approval mark, since a lapsed vouch landing late lands a path whose
/// mark was cleared — and flips the account to member. Nothing moves; the
/// credentials have been the account's since registration.
async fn land_through(
    conn: &mut PgConnection,
    account_id: Uuid,
    application_id: Uuid,
    vouch: Option<Uuid>,
) -> Result<(), sqlx::Error> {
    if let Some(vouch) = vouch {
        sqlx::query!(
            "UPDATE auth_application_vouches SET landed_at = NOW()
             WHERE id = $1 AND landed_at IS NULL",
            vouch,
        )
        .execute(&mut *conn)
        .await?;
    }
    sqlx::query!(
        "UPDATE auth_applications
         SET landed_at = NOW(), approved_at = COALESCE(approved_at, NOW())
         WHERE id = $1 AND landed_at IS NULL",
        application_id,
    )
    .execute(&mut *conn)
    .await?;
    sqlx::query!(
        "UPDATE user_credentials SET account_state = 'member'
         WHERE actor_id = $1 AND account_state = 'applicant'",
        account_id,
    )
    .execute(&mut *conn)
    .await?;
    Ok(())
}

/// Lands an account through one path with no vouch fact behind it — for
/// rigs that put an account in the landed state without running the
/// ceremony. Production landing is [`evaluate_landing`]'s alone. False
/// when the account is not an applicant or another path already landed.
pub async fn land_path_directly(pool: &PgPool, application_id: Uuid) -> Result<bool, sqlx::Error> {
    let mut tx = pool.begin().await?;
    let Some(account_id) = sqlx::query_scalar!(
        "SELECT ap.account_id FROM auth_applications ap
         JOIN user_credentials c ON c.actor_id = ap.account_id
         WHERE ap.id = $1 AND c.account_state = 'applicant'
           AND NOT EXISTS (SELECT 1 FROM auth_applications o
                           WHERE o.account_id = ap.account_id AND o.landed_at IS NOT NULL)",
        application_id,
    )
    .fetch_optional(&mut *tx)
    .await?
    else {
        return Ok(false);
    };
    lock_account(&mut tx, account_id).await?;
    land_through(&mut tx, account_id, application_id, None).await?;
    tx.commit().await?;
    Ok(true)
}

/// The issuer of the invite link the account registered through — the
/// lender of the borrowed view (G2), for the whole ladder: applicant days
/// and member-until-first-Opinion. None for accounts without an
/// application trace (genesis actors).
///
/// The registration path is the account's first application row through
/// an invite link: `register` writes it with the account, and every later
/// path is staged after — from the account's ask link, never through a
/// link, so a newer ask-link path never moves the lender.
pub async fn link_issuer_of(
    pool: &PgPool,
    account_id: Uuid,
) -> Result<Option<ActorIdentity>, sqlx::Error> {
    sqlx::query_as!(
        ActorIdentity,
        "SELECT i.id, i.kind, i.handle, i.actor_pubkey, i.realization_address, i.created_at
         FROM auth_applications ap
         JOIN auth_invite_links l ON l.id = ap.invite_link_id
         JOIN actors i ON i.id = l.inviter_id
         WHERE ap.account_id = $1
         ORDER BY ap.created_at ASC, ap.id ASC LIMIT 1",
        account_id,
    )
    .fetch_optional(pool)
    .await
}

/// The member whose vouch-Opinion admitted the account — the first edge
/// by the mirror's causal key, the same fact the landing predicate decided
/// on, so a rebuild names the same member. None before landing. An account
/// landed before vouches were recorded names its landed path's approver.
/// Feeds `invitedBy` and the reciprocation question: the vouch-back
/// target is whoever actually vouched.
pub async fn admitting_voucher_of(
    pool: &PgPool,
    account_id: Uuid,
) -> Result<Option<ActorIdentity>, sqlx::Error> {
    sqlx::query_as!(
        ActorIdentity,
        r#"SELECT i.id AS "id!", i.kind AS "kind!", i.handle AS "handle!", i.actor_pubkey,
                  i.realization_address, i.created_at AS "created_at!"
           FROM actors i
           WHERE i.id = COALESCE(
               (SELECT v.voucher_id
                FROM auth_application_vouches v
                JOIN auth_applications ap ON ap.id = v.application_id
                JOIN mirror_records m ON m.record_id = v.act_id
                WHERE ap.account_id = $1
                ORDER BY m.epoch, m.position, m.record_id
                LIMIT 1),
               (SELECT ap.approver_id
                FROM auth_applications ap
                WHERE ap.account_id = $1 AND ap.landed_at IS NOT NULL))
             AND EXISTS (SELECT 1 FROM auth_applications ap
                         WHERE ap.account_id = $1 AND ap.landed_at IS NOT NULL)"#,
        account_id,
    )
    .fetch_optional(pool)
    .await
}

/// The given records that are the vouch which landed an account — the
/// Opinion behind that account's [`admitting_voucher_of`], chosen by the
/// same rule (api-spec.md `RecordAct.VOUCH`).
///
/// An approval prepares its vouch-Opinion as an ordinary Opinion toward
/// the applicant's Profile; what makes it the vouch is the ceremony's own
/// book, `auth_application_vouches`, keyed by the act id it prepared — the
/// graph carries the record, CoGra's application ledger carries which
/// record it was. Of an account's vouches, the first to land is the one
/// that vouched it in (auth.md "Approval and landing"); every other
/// vouch-Opinion confirms as an ordinary Opinion (EC-R3), and so does any
/// vouch of an account that has not landed.
pub async fn admitting_vouch_records(
    pool: &PgPool,
    record_ids: &[String],
) -> Result<std::collections::HashSet<String>, sqlx::Error> {
    Ok(sqlx::query_scalar!(
        r#"SELECT first.act_id AS "act_id!"
           FROM (
               SELECT DISTINCT ON (ap.account_id) v.act_id
               FROM auth_application_vouches v
               JOIN auth_applications ap ON ap.id = v.application_id
               JOIN mirror_records m ON m.record_id = v.act_id
               WHERE ap.account_id IN (
                         SELECT asked.account_id
                         FROM auth_application_vouches given
                         JOIN auth_applications asked ON asked.id = given.application_id
                         WHERE given.act_id = ANY($1))
                 AND EXISTS (SELECT 1 FROM auth_applications landed
                             WHERE landed.account_id = ap.account_id
                               AND landed.landed_at IS NOT NULL)
               ORDER BY ap.account_id, m.epoch, m.position, m.record_id
           ) first
           WHERE first.act_id = ANY($1)"#,
        record_ids,
    )
    .fetch_all(pool)
    .await?
    .into_iter()
    .collect())
}

/// One account a member vouched in: the account, and where and when the
/// vouch that landed it stands in the published order.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct VouchedIn {
    pub account_id: Uuid,
    /// The vouch record's key of record `(epoch, position)`.
    pub epoch: i64,
    pub position: i64,
    /// The vouch record's epoch's asserted instant — `Record.landedAt`.
    /// None only if the mirror lacks the instant of an epoch it ingested.
    pub vouched_at: Option<DateTime<Utc>>,
}

/// One page of the accounts `voucher` vouched in, newest vouch first —
/// the inverse of [`admitting_voucher_of`], chosen by the same rule: of an
/// account's approval vouches the first to land, of an account that
/// landed (api-spec.md `User.vouchedIn`). `cursor` is a vouch record's
/// key of record; walking forward reads toward older vouches, walking
/// backward toward newer ones, returned in the same newest-first order.
pub async fn vouched_in_by(
    pool: &PgPool,
    voucher: Uuid,
    cursor: Option<(i64, i64)>,
    backward: bool,
    limit: i64,
) -> Result<Vec<VouchedIn>, sqlx::Error> {
    let (epoch, position) = match cursor {
        Some((e, p)) => (Some(e), Some(p)),
        None => (None, None),
    };
    let mut rows = sqlx::query_as!(
        VouchedIn,
        r#"SELECT first.account_id AS "account_id!", first.epoch AS "epoch!",
                  first.position AS "position!", e.asserted_at AS "vouched_at?"
           FROM (
               SELECT DISTINCT ON (ap.account_id)
                      ap.account_id, v.voucher_id, m.epoch, m.position
               FROM auth_application_vouches v
               JOIN auth_applications ap ON ap.id = v.application_id
               JOIN mirror_records m ON m.record_id = v.act_id
               WHERE ap.account_id IN (
                         SELECT asked.account_id
                         FROM auth_application_vouches given
                         JOIN auth_applications asked ON asked.id = given.application_id
                         WHERE given.voucher_id = $1)
                 AND EXISTS (SELECT 1 FROM auth_applications landed
                             WHERE landed.account_id = ap.account_id
                               AND landed.landed_at IS NOT NULL)
               ORDER BY ap.account_id, m.epoch, m.position, m.record_id
           ) first
           LEFT JOIN mirror_epochs e ON e.epoch = first.epoch
           WHERE first.voucher_id = $1
             AND ($2::bigint IS NULL
                  OR ($4 AND (first.epoch, first.position) > ($2, $3::bigint))
                  OR (NOT $4 AND (first.epoch, first.position) < ($2, $3::bigint)))
           ORDER BY
               CASE WHEN $4 THEN first.epoch END ASC,
               CASE WHEN $4 THEN first.position END ASC,
               first.epoch DESC, first.position DESC
           LIMIT $5"#,
        voucher,
        epoch,
        position,
        backward,
        limit,
    )
    .fetch_all(pool)
    .await?;
    if backward {
        rows.reverse();
    }
    Ok(rows)
}

/// The live vouch of one path, if any: the voucher and the act id.
pub async fn live_vouch(
    pool: &PgPool,
    application_id: Uuid,
) -> Result<Option<(Uuid, String)>, sqlx::Error> {
    Ok(sqlx::query!(
        "SELECT voucher_id, act_id FROM auth_application_vouches
         WHERE application_id = $1 AND lapsed_at IS NULL AND landed_at IS NULL",
        application_id,
    )
    .fetch_optional(pool)
    .await?
    .map(|r| (r.voucher_id, r.act_id)))
}

/// Whether the account's deletion executed (erasure.md §6) — a deletion
/// still in its grace can be cancelled and does not count.
pub async fn account_deletion_executed(
    pool: &PgPool,
    account_id: Uuid,
) -> Result<bool, sqlx::Error> {
    sqlx::query_scalar!(
        r#"SELECT EXISTS(
               SELECT 1 FROM auth_account_deletions
               WHERE user_id = $1 AND executed_at IS NOT NULL
           ) AS "exists!""#,
        account_id,
    )
    .fetch_one(pool)
    .await
}

/// Whether the account landed — through any path.
pub async fn account_landed(pool: &PgPool, account_id: Uuid) -> Result<bool, sqlx::Error> {
    sqlx::query_scalar!(
        r#"SELECT EXISTS(
               SELECT 1 FROM auth_applications WHERE account_id = $1 AND landed_at IS NOT NULL
           ) AS "exists!""#,
        account_id,
    )
    .fetch_one(pool)
    .await
}

/// Whether the reciprocation latch is set on the account's landed
/// application row (auth.md "Reciprocation is the joiner's own act") —
/// once true, the mirror is not queried again.
pub async fn reciprocation_latched(pool: &PgPool, account_id: Uuid) -> Result<bool, sqlx::Error> {
    sqlx::query_scalar!(
        r#"SELECT EXISTS(
               SELECT 1 FROM auth_applications
               WHERE account_id = $1 AND landed_at IS NOT NULL
                 AND reciprocated_at IS NOT NULL
           ) AS "exists!""#,
        account_id,
    )
    .fetch_one(pool)
    .await
}

/// Sets the reciprocation latch — the derived cache of the mirror's
/// permanent back-edge (auth.md "Reciprocation is the joiner's own
/// act"); idempotent, the `IS NULL` predicate is the concurrency gate.
pub async fn latch_reciprocated(pool: &PgPool, account_id: Uuid) -> Result<bool, sqlx::Error> {
    Ok(sqlx::query!(
        "UPDATE auth_applications
         SET reciprocated_at = NOW()
         WHERE account_id = $1 AND landed_at IS NOT NULL
           AND reciprocated_at IS NULL",
        account_id,
    )
    .execute(pool)
    .await?
    .rows_affected()
        == 1)
}

/// What the account's landed application row records about the
/// vouch-back: the first-opinion latch (the borrowed view's end) and the
/// prompt's dismissal. None for an account with no landed application —
/// an applicant, or a genesis actor that never applied.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct LandedVouchState {
    pub first_opinion_latched: bool,
    pub vouch_back_dismissed: bool,
}

/// Reads the account's [`LandedVouchState`].
pub async fn landed_vouch_state(
    pool: &PgPool,
    account_id: Uuid,
) -> Result<Option<LandedVouchState>, sqlx::Error> {
    Ok(sqlx::query!(
        r#"SELECT first_opinion_at IS NOT NULL AS "first_opinion_latched!",
                  vouch_back_dismissed_at IS NOT NULL AS "vouch_back_dismissed!"
           FROM auth_applications
           WHERE account_id = $1 AND landed_at IS NOT NULL
           ORDER BY created_at DESC LIMIT 1"#,
        account_id,
    )
    .fetch_optional(pool)
    .await?
    .map(|row| LandedVouchState {
        first_opinion_latched: row.first_opinion_latched,
        vouch_back_dismissed: row.vouch_back_dismissed,
    }))
}

/// Sets the first-opinion latch — the derived cache of the member's
/// first live Opinion (a non-inert netted bundle) confirming in the
/// mirror, which ends the borrowed view for good. The caller latches
/// only on a landed live Opinion: an in-flight one can still expire, and
/// an expiry with nothing landed returns the borrowing. Idempotent; the
/// `IS NULL` predicate is the concurrency gate.
pub async fn latch_first_opinion(pool: &PgPool, account_id: Uuid) -> Result<bool, sqlx::Error> {
    Ok(sqlx::query!(
        "UPDATE auth_applications
         SET first_opinion_at = NOW()
         WHERE account_id = $1 AND landed_at IS NOT NULL
           AND first_opinion_at IS NULL",
        account_id,
    )
    .execute(pool)
    .await?
    .rows_affected()
        == 1)
}

/// Puts the vouch-back prompt away for good (auth.md "Reciprocation is
/// the joiner's own act"). Idempotent: a repeat keeps the first
/// dismissal's time. False when the account has no landed application —
/// there is no prompt to put away.
pub async fn dismiss_vouch_back(pool: &PgPool, account_id: Uuid) -> Result<bool, sqlx::Error> {
    Ok(sqlx::query!(
        "UPDATE auth_applications
         SET vouch_back_dismissed_at = COALESCE(vouch_back_dismissed_at, NOW())
         WHERE account_id = $1 AND landed_at IS NOT NULL",
        account_id,
    )
    .execute(pool)
    .await?
    .rows_affected()
        > 0)
}

/// The reaper (auth.md "Reaper"): deletes never-verified accounts past
/// their bound, whole — freeing handle and email. Verified accounts are
/// never reaped; deletion is legitimate exactly because nothing has
/// touched L1. Nor is an account under a freeze of either kind, which
/// refuses the holder the verification that would keep it (auth.md "A
/// frozen account"): the rows are locked before the freezes are read, so
/// one placed meanwhile either is seen here or finds the account gone.
pub async fn reap_unverified_accounts(
    pool: &PgPool,
    dead_before: DateTime<Utc>,
) -> Result<u64, sqlx::Error> {
    let mut tx = pool.begin().await?;
    let dead: Vec<Uuid> = sqlx::query_scalar!(
        "SELECT actor_id FROM user_credentials
         WHERE email_verified_at IS NULL AND created_at < $1
         ORDER BY actor_id
         FOR UPDATE",
        dead_before,
    )
    .fetch_all(&mut *tx)
    .await?;
    let dead = crate::freeze::not_frozen(&mut tx, &dead).await?;
    let count = dead.len() as u64;
    delete_account_rows(&mut tx, &dead).await?;
    tx.commit().await?;
    Ok(count)
}

/// What one secret sweep removed, per table.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub struct SweptSecrets {
    pub refresh_tokens: u64,
    pub password_resets: u64,
    pub email_changes: u64,
    pub account_deletions: u64,
}

impl SweptSecrets {
    pub fn total(&self) -> u64 {
        self.refresh_tokens + self.password_resets + self.email_changes + self.account_deletions
    }
}

/// Deletes spent bearer-secret rows past their retention bound.
///
/// Four tables here store a token hash and keep the row after the token
/// stops being usable: a refresh token past expiry or revocation, a reset
/// link past use or expiry, an email change once it ended — applied,
/// canceled, or run out — and an account deletion that ended without
/// executing — cancelled, superseded, or never opened. None of them is
/// evidence of anything once the window closes, and a hash that no
/// longer answers any question is only a hash left lying around, so the
/// row goes. An executed deletion stays: the erasure engine reads it.
///
/// The two windows are different because the tables are. A refresh
/// token's revoked row is what reuse detection recognises a replayed
/// token by (auth.md "Refresh rotation"), so it is kept long enough for
/// that answer to still be worth giving — 30 days. A reset link proves
/// nothing once consumed, an ended email change only tells a late link
/// what ended it, and an ended deletion's link answers exactly what an
/// unknown one does, so all three go on the short window; after it, a
/// stale change link reads as unknown.
///
/// `auth_invite_links` and `auth_applications` are deliberately not
/// swept: neither declares a secret column, and both are the provenance
/// record of how an account came to exist — who invited whom, which
/// application landed. They go only with the account itself, when a
/// pre-member account is deleted whole (the reaper, or an applicant
/// deleting itself), and never by age.
pub async fn sweep_spent_secrets(
    pool: &PgPool,
    refresh_grace_secs: f64,
    single_use_grace_secs: f64,
) -> Result<SweptSecrets, sqlx::Error> {
    let mut tx = pool.begin().await?;
    let refresh_tokens = sqlx::query!(
        "DELETE FROM auth_refresh_tokens
         WHERE expires_at < now() - make_interval(secs => $1)
            OR revoked_at < now() - make_interval(secs => $1)",
        refresh_grace_secs,
    )
    .execute(&mut *tx)
    .await?
    .rows_affected();
    let password_resets = sqlx::query!(
        "DELETE FROM auth_password_resets
         WHERE expires_at < now() - make_interval(secs => $1)
            OR used_at < now() - make_interval(secs => $1)",
        single_use_grace_secs,
    )
    .execute(&mut *tx)
    .await?
    .rows_affected();
    let email_changes = sqlx::query!(
        "DELETE FROM auth_email_changes
         WHERE expires_at < now() - make_interval(secs => $1)
            OR applied_at < now() - make_interval(secs => $1)
            OR cancelled_at < now() - make_interval(secs => $1)",
        single_use_grace_secs,
    )
    .execute(&mut *tx)
    .await?
    .rows_affected();
    let account_deletions = sqlx::query!(
        "DELETE FROM auth_account_deletions
         WHERE executed_at IS NULL
           AND (cancelled_at < now() - make_interval(secs => $1)
                OR superseded_at < now() - make_interval(secs => $1)
                OR (confirmed_at IS NULL
                    AND token_expires_at < now() - make_interval(secs => $1)))",
        single_use_grace_secs,
    )
    .execute(&mut *tx)
    .await?
    .rows_affected();
    tx.commit().await?;
    Ok(SweptSecrets {
        refresh_tokens,
        password_resets,
        email_changes,
        account_deletions,
    })
}

/// The login an email names. An executed deletion's credentials row holds
/// no address, so nothing ever names it.
pub async fn credentials_by_email(
    pool: &PgPool,
    email: &str,
) -> Result<Option<Credentials>, sqlx::Error> {
    sqlx::query!(
        r#"SELECT actor_id, email AS "email!", password_hash AS "password_hash!",
                  account_state, email_verified_at
           FROM user_credentials WHERE email = $1 AND password_hash IS NOT NULL"#,
        email,
    )
    .fetch_optional(pool)
    .await?
    .map(|r| credentials_from_row!(r))
    .transpose()
}

/// The account's login — None for an account that has none: gone, or
/// executed, whose credentials row stays redacted in place (erasure.md
/// §2). Every gate that reads it therefore treats an executed account as
/// signed out.
pub async fn credentials_by_actor(
    executor: impl PgExecutor<'_>,
    actor_id: Uuid,
) -> Result<Option<Credentials>, sqlx::Error> {
    sqlx::query!(
        r#"SELECT actor_id, email AS "email!", password_hash AS "password_hash!",
                  account_state, email_verified_at
           FROM user_credentials WHERE actor_id = $1 AND password_hash IS NOT NULL"#,
        actor_id,
    )
    .fetch_optional(executor)
    .await?
    .map(|r| credentials_from_row!(r))
    .transpose()
}

/// Rotates the password hash and stamps when it was set, in one
/// statement — the age Settings reads can never disagree with the hash.
///
/// One step of [`reset_password`] and [`change_password`], which end the
/// sessions with it; a flow calls those.
pub async fn update_password_hash(
    executor: impl PgExecutor<'_>,
    actor_id: Uuid,
    password_hash: &str,
) -> Result<(), sqlx::Error> {
    sqlx::query!(
        "UPDATE user_credentials SET password_hash = $2, password_changed_at = NOW()
         WHERE actor_id = $1",
        actor_id,
        password_hash,
    )
    .execute(executor)
    .await?;
    Ok(())
}

/// When the account's password was last set — at registration, a reset
/// or a change.
pub async fn password_changed_at(
    pool: &PgPool,
    actor_id: Uuid,
) -> Result<Option<DateTime<Utc>>, sqlx::Error> {
    sqlx::query_scalar!(
        "SELECT password_changed_at FROM user_credentials WHERE actor_id = $1",
        actor_id,
    )
    .fetch_optional(pool)
    .await
}

/// Inserts a fresh session row (the raw token never persists — only its
/// hash; auth.md "Refresh token").
pub async fn insert_session(
    pool: &PgPool,
    id: Uuid,
    user_id: Uuid,
    token_hash: &[u8],
    expires_at: DateTime<Utc>,
    device_label: Option<&str>,
) -> Result<(), sqlx::Error> {
    sqlx::query!(
        "INSERT INTO auth_refresh_tokens
             (id, user_id, token_hash, expires_at, device_label)
         VALUES ($1, $2, $3, $4, $5)",
        id,
        user_id,
        token_hash,
        expires_at,
        device_label,
    )
    .execute(pool)
    .await?;
    Ok(())
}

/// Maps one auth_refresh_tokens row (a sqlx anonymous record) onto the
/// struct — the queries all select the same field set. Fallible: the
/// stored revoked_reason must decode.
macro_rules! session_from_row {
    ($r:expr) => {
        Ok(Session {
            id: $r.id,
            user_id: $r.user_id,
            created_at: $r.created_at,
            last_used_at: $r.last_used_at,
            expires_at: $r.expires_at,
            device_label: $r.device_label,
            revoked_at: $r.revoked_at,
            revoked_reason: $r
                .revoked_reason
                .as_deref()
                .map(decode_revoked_reason)
                .transpose()?,
            successor_id: $r.successor_id,
            successor_enc: $r.successor_enc,
        })
    };
}

pub async fn session_by_token_hash(
    pool: &PgPool,
    token_hash: &[u8],
) -> Result<Option<Session>, sqlx::Error> {
    sqlx::query!(
        "SELECT id, user_id, created_at, last_used_at, expires_at,
                device_label, revoked_at, revoked_reason,
                successor_id, successor_enc
         FROM auth_refresh_tokens WHERE token_hash = $1",
        token_hash,
    )
    .fetch_optional(pool)
    .await?
    .map(|r| session_from_row!(r))
    .transpose()
}

pub async fn session(pool: &PgPool, id: Uuid) -> Result<Option<Session>, sqlx::Error> {
    sqlx::query!(
        "SELECT id, user_id, created_at, last_used_at, expires_at,
                device_label, revoked_at, revoked_reason,
                successor_id, successor_enc
         FROM auth_refresh_tokens WHERE id = $1",
        id,
    )
    .fetch_optional(pool)
    .await?
    .map(|r| session_from_row!(r))
    .transpose()
}

/// Rotation (auth.md "Refresh token"): consumes the presented row and
/// mints its successor in one transaction — every successful refresh
/// invalidates the old token, bounding a stolen token to a single use.
/// The consumed row links the successor and stores it sealed under the
/// consumed token (`successor_enc`), so a grace-window replay can be
/// answered idempotently; that link is set after the insert, since the
/// foreign key needs the successor row to exist. Returns false when a
/// concurrent refresh consumed the row first — the caller re-reads and
/// takes the replay path instead of erroring.
///
/// It runs under the account's session-chain lock
/// ([`lock_session_chains`]), as every revocation does: a revocation that
/// raced a rotation would otherwise miss the successor, which its
/// statement's snapshot cannot see.
pub async fn rotate_session(
    pool: &PgPool,
    user_id: Uuid,
    old_id: Uuid,
    new_id: Uuid,
    new_token_hash: &[u8],
    new_expires_at: DateTime<Utc>,
    successor_enc: &[u8],
) -> Result<bool, sqlx::Error> {
    let mut tx = pool.begin().await?;
    lock_session_chains(&mut tx, user_id).await?;
    let Some(row) = sqlx::query!(
        "UPDATE auth_refresh_tokens
         SET revoked_at = NOW(), last_used_at = NOW(),
             revoked_reason = 'rotated'
         WHERE id = $1 AND revoked_at IS NULL
         RETURNING user_id, device_label",
        old_id,
    )
    .fetch_optional(&mut *tx)
    .await?
    else {
        return Ok(false);
    };
    sqlx::query!(
        "INSERT INTO auth_refresh_tokens
             (id, user_id, token_hash, expires_at, device_label)
         VALUES ($1, $2, $3, $4, $5)",
        new_id,
        row.user_id,
        new_token_hash,
        new_expires_at,
        row.device_label.as_deref(),
    )
    .execute(&mut *tx)
    .await?;
    sqlx::query!(
        "UPDATE auth_refresh_tokens
         SET successor_id = $2, successor_enc = $3
         WHERE id = $1",
        old_id,
        new_id,
        successor_enc,
    )
    .execute(&mut *tx)
    .await?;
    tx.commit().await?;
    Ok(true)
}

/// Active sessions for the session list — unexpired and unrevoked.
pub async fn sessions_for(pool: &PgPool, user_id: Uuid) -> Result<Vec<Session>, sqlx::Error> {
    sqlx::query!(
        "SELECT id, user_id, created_at, last_used_at, expires_at,
                device_label, revoked_at, revoked_reason,
                successor_id, successor_enc
         FROM auth_refresh_tokens
         WHERE user_id = $1 AND revoked_at IS NULL AND expires_at > NOW()
         ORDER BY created_at DESC",
        user_id,
    )
    .fetch_all(pool)
    .await?
    .into_iter()
    .map(|r| session_from_row!(r))
    .collect()
}

/// The advisory-lock class of the session-chain lock: the first key of
/// the two-key `pg_advisory_xact_lock`, so the lock shares no key space
/// with any other advisory lock (PostgreSQL "Advisory Locks").
const SESSION_CHAIN_LOCK_CLASS: i32 = 0x5e55_1011;

/// Serializes, for the caller's transaction, every write to one
/// account's session chains: rotation, each revocation, and the deletion
/// claim's.
///
/// A rotation consumes its row and inserts the successor; a revocation's
/// `UPDATE … WHERE revoked_at IS NULL` that waited on the consumed row
/// re-checks only the rows its snapshot saw (PostgreSQL "Transaction
/// Isolation", Read Committed), so without this the successor slips past
/// it and the session lives on. An advisory lock rather than the
/// account's credentials row: approvals hold that row across a call to
/// the boundary, and a refresh must not wait on one.
///
/// The second key is 32 bits of the account id; two accounts that share
/// them only serialize, which costs nothing but a wait.
pub async fn lock_session_chains(
    conn: &mut PgConnection,
    user_id: Uuid,
) -> Result<(), sqlx::Error> {
    let bytes = user_id.as_bytes();
    let key = i32::from_be_bytes([bytes[12], bytes[13], bytes[14], bytes[15]]);
    sqlx::query_scalar!(
        r#"SELECT 1 AS "locked!" FROM pg_advisory_xact_lock($1, $2)"#,
        SESSION_CHAIN_LOCK_CLASS,
        key,
    )
    .fetch_one(conn)
    .await?;
    Ok(())
}

/// Revokes one of the user's sessions and returns the row it revoked;
/// None when the session is not theirs or has already ended. Always
/// owner-initiated — sign-out and the session list are the only callers.
///
/// The id may name any token of the session's chain: a device whose
/// access token predates its last rotation, or a session list read
/// before the other device refreshed, names a rotated row. The chain is
/// followed to the token that is still live, under the session-chain lock
/// so no rotation can move it meanwhile.
pub async fn revoke_session(
    pool: &PgPool,
    id: Uuid,
    user_id: Uuid,
) -> Result<Option<Uuid>, sqlx::Error> {
    let mut tx = pool.begin().await?;
    lock_session_chains(&mut tx, user_id).await?;
    let revoked = sqlx::query_scalar!(
        r#"WITH RECURSIVE chain AS (
               SELECT id, successor_id, revoked_reason
               FROM auth_refresh_tokens WHERE id = $1 AND user_id = $2
             UNION ALL
               SELECT t.id, t.successor_id, t.revoked_reason
               FROM auth_refresh_tokens t JOIN chain c ON t.id = c.successor_id
               WHERE c.revoked_reason = 'rotated'
           )
           UPDATE auth_refresh_tokens
           SET revoked_at = NOW(), revoked_reason = 'owner'
           WHERE id IN (SELECT id FROM chain) AND revoked_at IS NULL
           RETURNING id"#,
        id,
        user_id,
    )
    .fetch_optional(&mut *tx)
    .await?;
    tx.commit().await?;
    Ok(revoked)
}

/// Revokes every session except the one `keep` belongs to (password
/// change, "revoke all others"). Pass None to revoke all (reset, reuse
/// detection). The reason decides how a later replay of the revoked
/// tokens is read (auth.md "Reuse detection").
///
/// `keep` may name a rotated token of the kept session's chain, as
/// [`revoke_session`]'s id may; the chain's live token is what survives.
pub async fn revoke_sessions(
    pool: &PgPool,
    user_id: Uuid,
    keep: Option<Uuid>,
    reason: RevokedReason,
) -> Result<u64, sqlx::Error> {
    let mut tx = pool.begin().await?;
    let revoked = revoke_sessions_on(&mut tx, user_id, keep, reason).await?;
    tx.commit().await?;
    Ok(revoked)
}

/// [`revoke_sessions`] on the caller's transaction, which holds the
/// session-chain lock from here to its end.
async fn revoke_sessions_on(
    conn: &mut PgConnection,
    user_id: Uuid,
    keep: Option<Uuid>,
    reason: RevokedReason,
) -> Result<u64, sqlx::Error> {
    lock_session_chains(&mut *conn, user_id).await?;
    let revoked = sqlx::query!(
        r#"WITH RECURSIVE kept AS (
               SELECT id, successor_id, revoked_reason
               FROM auth_refresh_tokens WHERE id = $2 AND user_id = $1
             UNION ALL
               SELECT t.id, t.successor_id, t.revoked_reason
               FROM auth_refresh_tokens t JOIN kept k ON t.id = k.successor_id
               WHERE k.revoked_reason = 'rotated'
           )
           UPDATE auth_refresh_tokens
           SET revoked_at = NOW(), revoked_reason = $3
           WHERE user_id = $1 AND revoked_at IS NULL
             AND id NOT IN (SELECT id FROM kept)"#,
        user_id,
        keep,
        reason.as_str(),
    )
    .execute(conn)
    .await?
    .rows_affected();
    Ok(revoked)
}

/// The live token of the session an access token names, while the
/// account still has a login: the chain from `session_id` followed
/// through its rotations to the token that is neither revoked nor
/// expired. None once the session was revoked for any reason, ran out,
/// or went with its account, and once the account's deletion executed.
///
/// The request's viewer resolution reads it on every request that
/// carries a bearer (auth.md "Access token"), so it is one statement of
/// primary-key steps — one per rotation since the access token was
/// minted, which its fifteen-minute life keeps to one or two — plus the
/// credentials row by its key.
pub async fn live_session(
    executor: impl PgExecutor<'_>,
    session_id: Uuid,
    user_id: Uuid,
) -> Result<Option<Uuid>, sqlx::Error> {
    sqlx::query_scalar!(
        r#"WITH RECURSIVE chain AS (
               SELECT id, successor_id, revoked_at, revoked_reason, expires_at
               FROM auth_refresh_tokens WHERE id = $1 AND user_id = $2
             UNION ALL
               SELECT t.id, t.successor_id, t.revoked_at, t.revoked_reason, t.expires_at
               FROM auth_refresh_tokens t JOIN chain c ON t.id = c.successor_id
               WHERE c.revoked_reason = 'rotated'
           )
           SELECT c.id AS "id!" FROM chain c
           WHERE c.revoked_at IS NULL AND c.expires_at > NOW()
             AND EXISTS (
                 SELECT 1 FROM user_credentials
                 WHERE actor_id = $2 AND password_hash IS NOT NULL
             )"#,
        session_id,
        user_id,
    )
    .fetch_optional(executor)
    .await
}

/// Stamps the account's reuse-detection mark (auth.md "Reuse
/// detection"). A later detection overwrites an undelivered one — the
/// notice carries the latest incident. No-op for a vanished account.
pub async fn mark_reuse_detected(pool: &PgPool, user_id: Uuid) -> Result<(), sqlx::Error> {
    sqlx::query!(
        "UPDATE user_credentials SET reuse_detected_at = NOW() WHERE actor_id = $1",
        user_id,
    )
    .execute(pool)
    .await?;
    Ok(())
}

/// Takes the account's pending reuse-detection mark: returns the
/// detection time and clears it, so the notice is delivered exactly
/// once. Lock-then-clear in one statement — a concurrent taker blocks
/// on the row lock and re-evaluates the `IS NOT NULL` predicate against
/// the committed row (READ COMMITTED), so it takes nothing.
///
/// The clear rides a data-modifying `WITH`, which PostgreSQL runs to
/// completion whether or not the primary query reads its output, and
/// which cannot see the sibling's effect — so the value returned is the
/// detection time and not the NULL just written. A plain
/// `UPDATE … RETURNING reuse_detected_at` would return the new value:
/// `RETURNING old.column` is PostgreSQL 18, and this runs on 16.
pub async fn take_reuse_detected(
    pool: &PgPool,
    user_id: Uuid,
) -> Result<Option<DateTime<Utc>>, sqlx::Error> {
    sqlx::query_scalar!(
        r#"
        WITH marked AS (
            SELECT actor_id, reuse_detected_at
            FROM user_credentials
            WHERE actor_id = $1 AND reuse_detected_at IS NOT NULL
            FOR UPDATE
        ), cleared AS (
            UPDATE user_credentials c
            SET reuse_detected_at = NULL
            FROM marked m
            WHERE c.actor_id = m.actor_id
        )
        SELECT reuse_detected_at AS "reuse_detected_at!" FROM marked
        "#,
        user_id,
    )
    .fetch_optional(pool)
    .await
}

pub async fn create_password_reset(
    pool: &PgPool,
    id: Uuid,
    user_id: Uuid,
    token_hash: &[u8],
    expires_at: DateTime<Utc>,
) -> Result<(), sqlx::Error> {
    sqlx::query!(
        "INSERT INTO auth_password_resets (id, user_id, token_hash, expires_at)
         VALUES ($1, $2, $3, $4)",
        id,
        user_id,
        token_hash,
        expires_at,
    )
    .execute(pool)
    .await?;
    Ok(())
}

/// Whether a reset token is live — known, unused and unexpired — the very
/// predicate [`consume_password_reset`] takes it under, read without
/// writing: nothing is consumed, and the answer names no account.
pub async fn password_reset_live(pool: &PgPool, token_hash: &[u8]) -> Result<bool, sqlx::Error> {
    sqlx::query_scalar!(
        r#"SELECT EXISTS(
               SELECT 1 FROM auth_password_resets
               WHERE token_hash = $1 AND used_at IS NULL AND expires_at > NOW()
           ) AS "live!""#,
        token_hash,
    )
    .fetch_one(pool)
    .await
}

/// The login email of a live reset token's account — the predicate
/// [`password_reset_live`] reads, read without writing. None when the
/// token is unknown, expired or already used, one answer for all three.
pub async fn password_reset_live_email(
    pool: &PgPool,
    token_hash: &[u8],
) -> Result<Option<String>, sqlx::Error> {
    sqlx::query_scalar!(
        r#"SELECT c.email AS "email!" FROM auth_password_resets r
         JOIN user_credentials c ON c.actor_id = r.user_id
         WHERE r.token_hash = $1 AND r.used_at IS NULL AND r.expires_at > NOW()"#,
        token_hash,
    )
    .fetch_optional(pool)
    .await
}

/// Consumes a live reset token, returning its account. None when the
/// token is unknown, expired, or already used.
///
/// One step of [`reset_password`]; a flow calls that, so no link is spent
/// without the password it was spent for.
pub async fn consume_password_reset(
    executor: impl PgExecutor<'_>,
    token_hash: &[u8],
) -> Result<Option<Uuid>, sqlx::Error> {
    sqlx::query_scalar!(
        "UPDATE auth_password_resets SET used_at = NOW()
         WHERE token_hash = $1 AND used_at IS NULL AND expires_at > NOW()
         RETURNING user_id",
        token_hash,
    )
    .fetch_optional(executor)
    .await
}

/// Resets the password through a live link: spends the link, rotates the
/// hash and ends every session, in one transaction (architecture.md
/// "Atomicity"). A fault at any step leaves the link live, the old hash
/// and every session standing. False when the link is unknown, expired or
/// already used; nothing is written then.
///
/// The account is read off the link and locked ([`lock_account`]) before
/// the link itself: an executing deletion holds the credentials row when
/// it deletes the account's links, so the other order would be a lock
/// cycle. The consumption then decides, under the lock, whether the link
/// still stands.
///
/// The hash arrives computed, so no lock waits on the hashing; the caller
/// asks [`password_reset_live`] before it pays for one.
pub async fn reset_password(
    pool: &PgPool,
    token_hash: &[u8],
    password_hash: &str,
) -> Result<bool, sqlx::Error> {
    let mut tx = pool.begin().await?;
    let Some(user_id) = sqlx::query_scalar!(
        "SELECT user_id FROM auth_password_resets
         WHERE token_hash = $1 AND used_at IS NULL AND expires_at > NOW()",
        token_hash,
    )
    .fetch_optional(&mut *tx)
    .await?
    else {
        return Ok(false);
    };
    if !lock_account(&mut tx, user_id).await?
        || consume_password_reset(&mut *tx, token_hash)
            .await?
            .is_none()
    {
        return Ok(false);
    }
    update_password_hash(&mut *tx, user_id, password_hash).await?;
    revoke_sessions_on(&mut tx, user_id, None, RevokedReason::Security).await?;
    tx.commit().await?;
    Ok(true)
}

/// What a password change did. Only [`Changed`](Self::Changed) wrote.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum PasswordChange {
    Changed,
    /// The session is not live any more: a reset, another change or its
    /// owner ended it, or the account was deleted.
    SessionEnded,
    /// The account is under this freeze, which refuses it.
    Frozen(crate::freeze::FreezeKind),
    /// The password the caller verified is not the account's any more.
    Superseded,
}

/// Changes the password from a live session: rotates the hash and ends
/// every session but the one `keep` belongs to, in one transaction
/// (architecture.md "Atomicity"). A fault at either step leaves the old
/// hash and every session standing.
///
/// The caller verified the old password against `verified_hash`, and the
/// session and the gate before that, all without a lock. What it learned
/// is asked again here under the account lock, which a reset, another
/// change, a freeze and an executing deletion all take. The session alone
/// would not do: a change keeps the session it came from, so two changes
/// racing from one session both find it live.
pub async fn change_password(
    pool: &PgPool,
    user_id: Uuid,
    keep: Uuid,
    verified_hash: &str,
    password_hash: &str,
) -> Result<PasswordChange, sqlx::Error> {
    let mut tx = pool.begin().await?;
    if !lock_account(&mut tx, user_id).await? {
        return Ok(PasswordChange::SessionEnded);
    }
    lock_session_chains(&mut tx, user_id).await?;
    if live_session(&mut *tx, keep, user_id).await?.is_none() {
        return Ok(PasswordChange::SessionEnded);
    }
    if let Some(freeze) = crate::freeze::standing(&mut *tx, user_id).await? {
        return Ok(PasswordChange::Frozen(freeze.kind));
    }
    let current = credentials_by_actor(&mut *tx, user_id).await?;
    if current.is_none_or(|c| c.password_hash != verified_hash) {
        return Ok(PasswordChange::Superseded);
    }
    update_password_hash(&mut *tx, user_id, password_hash).await?;
    revoke_sessions_on(&mut tx, user_id, Some(keep), RevokedReason::Security).await?;
    tx.commit().await?;
    Ok(PasswordChange::Changed)
}

/// One email change (data-model.md `auth_email_changes`) — the two-sided
/// proof of auth.md "Email change", or the unverified carve-out's
/// one-sided one.
#[derive(Debug, Clone)]
pub struct EmailChange {
    pub id: Uuid,
    pub user_id: Uuid,
    pub new_email: String,
    /// False on the unverified carve-out: no code exists, and the new
    /// address's verification link is the whole proof.
    pub requires_code: bool,
    pub original_confirmed_at: Option<DateTime<Utc>>,
    pub new_verified_at: Option<DateTime<Utc>>,
    pub failed_attempts: i32,
    pub code_disabled_at: Option<DateTime<Utc>>,
    pub cancelled_at: Option<DateTime<Utc>>,
    pub applied_at: Option<DateTime<Utc>>,
    pub created_at: DateTime<Utc>,
    pub expires_at: DateTime<Utc>,
    /// Whether the change ran out before anything else ended it — read
    /// against the database clock, the one the guards below use.
    pub ran_out: bool,
}

/// What ended a change. A change ends once, so at most one holds; a
/// cancel stamped on an already run-out change (a supersede) still
/// reads as run out, because that is what ended it first.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum EmailChangeEnd {
    Applied,
    Canceled,
    RanOut,
}

impl EmailChange {
    /// None while the change is live.
    pub fn end(&self) -> Option<EmailChangeEnd> {
        if self.applied_at.is_some() {
            Some(EmailChangeEnd::Applied)
        } else if self.ran_out {
            Some(EmailChangeEnd::RanOut)
        } else if self.cancelled_at.is_some() {
            Some(EmailChangeEnd::Canceled)
        } else {
            None
        }
    }

    /// The current-address code is still owed.
    pub fn code_owed(&self) -> bool {
        self.requires_code && self.original_confirmed_at.is_none()
    }

    /// The new address's link is still owed.
    pub fn link_owed(&self) -> bool {
        self.new_verified_at.is_none()
    }
}

/// Maps one auth_email_changes row onto the struct — the queries all
/// select the same field set.
macro_rules! email_change_from_row {
    ($r:expr) => {
        EmailChange {
            id: $r.id,
            user_id: $r.user_id,
            new_email: $r.new_email,
            requires_code: $r.requires_code,
            original_confirmed_at: $r.original_confirmed_at,
            new_verified_at: $r.new_verified_at,
            failed_attempts: $r.failed_attempts,
            code_disabled_at: $r.code_disabled_at,
            cancelled_at: $r.cancelled_at,
            applied_at: $r.applied_at,
            created_at: $r.created_at,
            expires_at: $r.expires_at,
            ran_out: $r.ran_out,
        }
    };
}

/// The fresh secrets a request arms.
#[derive(Debug, Clone, Copy)]
pub struct EmailChangeSecrets<'a> {
    pub original_code_hash: &'a [u8],
    pub new_email_token_hash: &'a [u8],
}

/// Opens an email change, ending any change still standing as canceled
/// (one per account), and answers whether the change needs the
/// current-address code.
///
/// Which path a change takes is read here, under the account's row lock,
/// not by the caller: a verify landing between the caller's read and
/// this write would otherwise open a codeless change on a verified
/// account. On the unverified carve-out the code is not stored, and the
/// new address's token becomes the account's verification token — the
/// replaced address's link dies in the same write (auth.md "The
/// unverified carve-out").
pub async fn open_email_change(
    pool: &PgPool,
    id: Uuid,
    user_id: Uuid,
    new_email: &str,
    secrets: EmailChangeSecrets<'_>,
    expires_at: DateTime<Utc>,
) -> Result<bool, sqlx::Error> {
    let mut tx = pool.begin().await?;
    let verified = sqlx::query_scalar!(
        r#"SELECT email_verified_at IS NOT NULL AS "verified!"
           FROM user_credentials WHERE actor_id = $1 FOR UPDATE"#,
        user_id,
    )
    .fetch_one(&mut *tx)
    .await?;
    sqlx::query!(
        "UPDATE auth_email_changes SET cancelled_at = NOW()
         WHERE user_id = $1 AND cancelled_at IS NULL AND applied_at IS NULL",
        user_id,
    )
    .execute(&mut *tx)
    .await?;
    let code_hash = verified.then_some(secrets.original_code_hash);
    sqlx::query!(
        "INSERT INTO auth_email_changes
             (id, user_id, new_email, requires_code, original_code_hash,
              new_email_token_hash, expires_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7)",
        id,
        user_id,
        new_email,
        verified,
        code_hash,
        secrets.new_email_token_hash,
        expires_at,
    )
    .execute(&mut *tx)
    .await?;
    if !verified {
        sqlx::query!(
            "UPDATE user_credentials SET email_verification_token_hash = $2
             WHERE actor_id = $1 AND email_verified_at IS NULL",
            user_id,
            secrets.new_email_token_hash,
        )
        .execute(&mut *tx)
        .await?;
    }
    tx.commit().await?;
    Ok(verified)
}

/// The change a new-side token belongs to, whatever its state and
/// whoever owns it — the caller answers ownership first.
pub async fn email_change_by_token(
    pool: &PgPool,
    new_email_token_hash: &[u8],
) -> Result<Option<EmailChange>, sqlx::Error> {
    Ok(sqlx::query!(
        r#"SELECT id, user_id, new_email, requires_code, original_confirmed_at,
                  new_verified_at, failed_attempts, code_disabled_at,
                  cancelled_at, applied_at, created_at, expires_at,
                  expires_at <= COALESCE(cancelled_at, NOW()) AS "ran_out!"
           FROM auth_email_changes WHERE new_email_token_hash = $1"#,
        new_email_token_hash,
    )
    .fetch_optional(pool)
    .await?
    .map(|r| email_change_from_row!(r)))
}

/// The account's newest change, whatever its state.
pub async fn latest_email_change(
    pool: &PgPool,
    user_id: Uuid,
) -> Result<Option<EmailChange>, sqlx::Error> {
    Ok(sqlx::query!(
        r#"SELECT id, user_id, new_email, requires_code, original_confirmed_at,
                  new_verified_at, failed_attempts, code_disabled_at,
                  cancelled_at, applied_at, created_at, expires_at,
                  expires_at <= COALESCE(cancelled_at, NOW()) AS "ran_out!"
           FROM auth_email_changes WHERE user_id = $1
           ORDER BY created_at DESC, id DESC LIMIT 1"#,
        user_id,
    )
    .fetch_optional(pool)
    .await?
    .map(|r| email_change_from_row!(r)))
}

/// The account's live change — unended and inside its window — if any.
pub async fn pending_email_change(
    pool: &PgPool,
    user_id: Uuid,
) -> Result<Option<EmailChange>, sqlx::Error> {
    Ok(sqlx::query!(
        r#"SELECT id, user_id, new_email, requires_code, original_confirmed_at,
                  new_verified_at, failed_attempts, code_disabled_at,
                  cancelled_at, applied_at, created_at, expires_at,
                  FALSE AS "ran_out!"
           FROM auth_email_changes
           WHERE user_id = $1 AND cancelled_at IS NULL AND applied_at IS NULL
             AND expires_at > NOW()"#,
        user_id,
    )
    .fetch_optional(pool)
    .await?
    .map(|r| email_change_from_row!(r)))
}

/// Marks a live change's new address proven. Idempotent: an already
/// proven side keeps its first stamp. False when the change is no
/// longer live.
pub async fn confirm_email_change_link(pool: &PgPool, id: Uuid) -> Result<bool, sqlx::Error> {
    Ok(sqlx::query!(
        "UPDATE auth_email_changes
         SET new_verified_at = COALESCE(new_verified_at, NOW())
         WHERE id = $1 AND cancelled_at IS NULL AND applied_at IS NULL
           AND expires_at > NOW()",
        id,
    )
    .execute(pool)
    .await?
    .rows_affected()
        == 1)
}

/// What one code submission did to a live change's code side.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum CodeSubmission {
    /// The code matched and the change's code side is now proven.
    Confirmed(Uuid),
    /// The change's code side was already proven by this same code — a
    /// retry.
    AlreadyConfirmed(Uuid),
    /// The code did not match; the wrong-try count is not yet at the cap.
    Wrong,
    /// The code is disabled — by this wrong try reaching the cap, or by
    /// an earlier one. Even the right code answers this until a fresh
    /// code is minted.
    Disabled,
    /// No live change with a code is pending.
    NotLive,
}

/// Submits a code against the account's live change, counting a wrong
/// one; the try that reaches `cap` disables the code and already answers
/// `Disabled`, so the reader learns the code died at the moment it did.
///
/// The row is locked for the read-compare-write, so two concurrent
/// wrong tries cannot both read the count below the cap. Once the side
/// is proven, a spent code is not a guess: neither a retry nor a stray
/// press counts toward the cap.
pub async fn submit_email_change_code(
    pool: &PgPool,
    user_id: Uuid,
    code_hash: &[u8],
    cap: i32,
) -> Result<CodeSubmission, sqlx::Error> {
    let mut tx = pool.begin().await?;
    let Some(row) = sqlx::query!(
        "SELECT id, original_code_hash, original_confirmed_at, code_disabled_at
         FROM auth_email_changes
         WHERE user_id = $1 AND requires_code
           AND cancelled_at IS NULL AND applied_at IS NULL AND expires_at > NOW()
         FOR UPDATE",
        user_id,
    )
    .fetch_optional(&mut *tx)
    .await?
    else {
        return Ok(CodeSubmission::NotLive);
    };
    let matches = row.original_code_hash.as_deref() == Some(code_hash);
    let outcome = if row.code_disabled_at.is_some() {
        CodeSubmission::Disabled
    } else if row.original_confirmed_at.is_some() {
        if matches {
            CodeSubmission::AlreadyConfirmed(row.id)
        } else {
            CodeSubmission::Wrong
        }
    } else if matches {
        sqlx::query!(
            "UPDATE auth_email_changes SET original_confirmed_at = NOW() WHERE id = $1",
            row.id,
        )
        .execute(&mut *tx)
        .await?;
        CodeSubmission::Confirmed(row.id)
    } else {
        let disabled = sqlx::query_scalar!(
            r#"UPDATE auth_email_changes
               SET failed_attempts = failed_attempts + 1,
                   code_disabled_at = CASE WHEN failed_attempts + 1 >= $2
                                           THEN NOW() END
               WHERE id = $1
               RETURNING code_disabled_at IS NOT NULL AS "disabled!""#,
            row.id,
            cap,
        )
        .fetch_one(&mut *tx)
        .await?;
        if disabled {
            CodeSubmission::Disabled
        } else {
            CodeSubmission::Wrong
        }
    };
    tx.commit().await?;
    Ok(outcome)
}

/// The fresh secrets a resend offers; only the owed sides take theirs.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub struct ResentSides {
    /// A fresh code replaced the old one and re-armed the wrong-try count.
    pub code: bool,
    /// A fresh link token replaced the old one.
    pub link: bool,
}

/// Re-arms a live change's owed sides with fresh secrets; a proven side
/// is never reset (auth.md "Email change" — Resend mails the owed
/// side only). A fresh code clears the wrong-try count and the disable.
/// On the carve-out the fresh link token is the account's verification
/// token too, so the previous link dies with it. Answers which sides
/// took a fresh secret — none when no live change is pending.
pub async fn resend_email_change(
    pool: &PgPool,
    user_id: Uuid,
    secrets: EmailChangeSecrets<'_>,
) -> Result<ResentSides, sqlx::Error> {
    let mut tx = pool.begin().await?;
    let Some(row) = sqlx::query!(
        "SELECT id, requires_code, original_confirmed_at, new_verified_at
         FROM auth_email_changes
         WHERE user_id = $1 AND cancelled_at IS NULL AND applied_at IS NULL
           AND expires_at > NOW()
         FOR UPDATE",
        user_id,
    )
    .fetch_optional(&mut *tx)
    .await?
    else {
        return Ok(ResentSides::default());
    };
    let sides = ResentSides {
        code: row.requires_code && row.original_confirmed_at.is_none(),
        link: row.new_verified_at.is_none(),
    };
    if sides.code {
        sqlx::query!(
            "UPDATE auth_email_changes
             SET original_code_hash = $2, failed_attempts = 0, code_disabled_at = NULL
             WHERE id = $1",
            row.id,
            secrets.original_code_hash,
        )
        .execute(&mut *tx)
        .await?;
    }
    if sides.link {
        sqlx::query!(
            "UPDATE auth_email_changes SET new_email_token_hash = $2 WHERE id = $1",
            row.id,
            secrets.new_email_token_hash,
        )
        .execute(&mut *tx)
        .await?;
        if !row.requires_code {
            sqlx::query!(
                "UPDATE user_credentials SET email_verification_token_hash = $2
                 WHERE actor_id = $1 AND email_verified_at IS NULL",
                user_id,
                secrets.new_email_token_hash,
            )
            .execute(&mut *tx)
            .await?;
        }
    }
    tx.commit().await?;
    Ok(sides)
}

/// Calls off the account's live change: both secrets die with it, the
/// address stays, and the row stays so a later link names the cancel.
/// False when nothing was pending.
pub async fn cancel_email_change(pool: &PgPool, user_id: Uuid) -> Result<bool, sqlx::Error> {
    Ok(sqlx::query!(
        "UPDATE auth_email_changes SET cancelled_at = NOW()
         WHERE user_id = $1 AND cancelled_at IS NULL AND applied_at IS NULL
           AND expires_at > NOW()",
        user_id,
    )
    .execute(pool)
    .await?
    .rows_affected()
        == 1)
}

/// The outcome of applying a change against the email uniqueness
/// constraint (auth.md "Email change").
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum EmailChangeApply {
    /// This call moved the address.
    Applied,
    /// The change is live but a side is still owed.
    NotReady,
    /// The change already ended — applied, canceled, or run out.
    Ended(EmailChangeEnd),
    /// The proven change collides with another account's email; the
    /// change stays live, so a retry within the window can still apply
    /// it if the address frees up.
    EmailInUse,
}

/// Applies a change once every side it needs is proven: the address
/// moves, the change is stamped applied, and — on the carve-out, where
/// the new address's link is the verification link — the account is
/// verified in the same step. A carve-out change on an account already
/// past its unverified bound (`dead_before`) does not apply: that
/// account can no longer verify, as `verify_account_email` holds. The
/// carve-out's verification is an approvability proof, so completing the
/// pair writes APPLICATION_APPROVABLE here as `verify_account_email` does.
pub async fn apply_email_change(
    pool: &PgPool,
    id: Uuid,
    dead_before: DateTime<Utc>,
) -> Result<EmailChangeApply, sqlx::Error> {
    let mut tx = pool.begin().await?;
    let Some(row) = sqlx::query!(
        r#"SELECT user_id, new_email, requires_code, original_confirmed_at,
                  new_verified_at, cancelled_at, applied_at,
                  expires_at <= COALESCE(cancelled_at, NOW()) AS "ran_out!"
           FROM auth_email_changes WHERE id = $1 FOR UPDATE"#,
        id,
    )
    .fetch_optional(&mut *tx)
    .await?
    else {
        return Ok(EmailChangeApply::NotReady);
    };
    if row.applied_at.is_some() {
        return Ok(EmailChangeApply::Ended(EmailChangeEnd::Applied));
    }
    if row.ran_out {
        return Ok(EmailChangeApply::Ended(EmailChangeEnd::RanOut));
    }
    if row.cancelled_at.is_some() {
        return Ok(EmailChangeApply::Ended(EmailChangeEnd::Canceled));
    }
    let code_side = !row.requires_code || row.original_confirmed_at.is_some();
    if !code_side || row.new_verified_at.is_none() {
        return Ok(EmailChangeApply::NotReady);
    }
    let was_unverified = sqlx::query_scalar!(
        r#"SELECT email_verified_at IS NULL AS "unverified!"
           FROM user_credentials WHERE actor_id = $1 FOR UPDATE"#,
        row.user_id,
    )
    .fetch_optional(&mut *tx)
    .await?
    .unwrap_or(false);
    let moved = sqlx::query!(
        "UPDATE user_credentials
         SET email = $2,
             email_verified_at = COALESCE(email_verified_at, NOW())
         WHERE actor_id = $1
           AND ($3 OR (email_verified_at IS NULL AND created_at >= $4))",
        row.user_id,
        row.new_email,
        row.requires_code,
        dead_before,
    )
    .execute(&mut *tx)
    .await;
    match moved {
        Ok(r) if r.rows_affected() == 1 => {}
        Ok(_) => return Ok(EmailChangeApply::NotReady),
        Err(sqlx::Error::Database(e))
            if e.is_unique_violation()
                && e.constraint() == Some(constraints::CREDENTIALS_EMAIL) =>
        {
            return Ok(EmailChangeApply::EmailInUse);
        }
        Err(e) => return Err(e),
    }
    sqlx::query!(
        "UPDATE auth_email_changes SET applied_at = NOW() WHERE id = $1",
        id,
    )
    .execute(&mut *tx)
    .await?;
    if was_unverified {
        crate::notifications::write_approvable(&mut tx, row.user_id).await?;
    }
    tx.commit().await?;
    Ok(EmailChangeApply::Applied)
}

/// A standing account-deletion request (data-model.md
/// `auth_account_deletions`; auth.md "Self-service deletion"): requested,
/// and confirmed once its link was opened — only then with a deadline.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct AccountDeletion {
    pub id: Uuid,
    pub user_id: Uuid,
    /// The content-level opt-in. Monotone: once true it stays true.
    pub include_content: bool,
    pub requested_at: DateTime<Utc>,
    /// The unopened link's end; meaningless once confirmed.
    pub token_expires_at: DateTime<Utc>,
    pub confirmed_at: Option<DateTime<Utc>>,
    /// The grace period's deadline, fixed at confirmation.
    pub scheduled_for: Option<DateTime<Utc>>,
}

/// What a deletion request did.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum DeletionRequest {
    /// A new request stands, with its own link; any unconfirmed one before
    /// it was superseded.
    Opened,
    /// A confirmed deletion was already in its grace, and the request
    /// changed nothing: it is not superseded, its deadline does not move,
    /// and no link is minted.
    InGrace(AccountDeletion),
    /// The account's path is not [`DeletionPath::ByLink`] — re-read under
    /// the account lock, so an approval that funded the address after the
    /// caller's own read is seen here.
    WrongPath(DeletionPath),
}

/// Opens an account-deletion request with a fresh link, superseding an
/// unconfirmed one still standing (auth.md: at most one request stands).
/// None when the account is gone.
///
/// A confirmed deletion in its grace is never superseded — that would
/// silently un-confirm it — and answers [`DeletionRequest::InGrace`]
/// instead. The account's credentials row is locked first, so two
/// requests serialize, and the standing row is then locked: a confirm
/// racing this request either lands first and is seen here, or finds its
/// row superseded. Under that same lock the account's
/// [`deletion_path`] is re-derived and must still be `ByLink`.
pub async fn open_account_deletion(
    pool: &PgPool,
    id: Uuid,
    user_id: Uuid,
    deletion_token_hash: &[u8],
    include_content: bool,
    token_expires_at: DateTime<Utc>,
) -> Result<Option<DeletionRequest>, sqlx::Error> {
    let mut tx = pool.begin().await?;
    if !lock_account(&mut tx, user_id).await? {
        return Ok(None);
    }
    match deletion_path(&mut tx, user_id).await? {
        None => return Ok(None),
        Some(DeletionPath::ByLink) => {}
        Some(path) => return Ok(Some(DeletionRequest::WrongPath(path))),
    }
    if let Some(standing) = lock_standing_deletion(&mut tx, user_id).await? {
        if standing.confirmed_at.is_some() {
            return Ok(Some(DeletionRequest::InGrace(standing)));
        }
        sqlx::query!(
            "UPDATE auth_account_deletions SET superseded_at = NOW() WHERE id = $1",
            standing.id,
        )
        .execute(&mut *tx)
        .await?;
    }
    sqlx::query!(
        "INSERT INTO auth_account_deletions
             (id, user_id, deletion_token_hash, include_content, token_expires_at)
         VALUES ($1, $2, $3, $4, $5)",
        id,
        user_id,
        deletion_token_hash,
        include_content,
        token_expires_at,
    )
    .execute(&mut *tx)
    .await?;
    tx.commit().await?;
    Ok(Some(DeletionRequest::Opened))
}

/// The account's standing deletion, requested or confirmed, its row locked
/// for the caller's transaction. The account lock comes first. A confirm
/// takes this lock alone, so it either committed before and is read here,
/// or waits.
pub(crate) async fn lock_standing_deletion(
    conn: &mut PgConnection,
    user_id: Uuid,
) -> Result<Option<AccountDeletion>, sqlx::Error> {
    sqlx::query_as!(
        AccountDeletion,
        "SELECT id, user_id, include_content, requested_at, token_expires_at,
                confirmed_at, scheduled_for
         FROM auth_account_deletions
         WHERE user_id = $1
           AND cancelled_at IS NULL AND superseded_at IS NULL AND executed_at IS NULL
         FOR UPDATE",
        user_id,
    )
    .fetch_optional(conn)
    .await
}

/// Confirms a deletion by its link — or re-opens a confirmed one inside
/// its grace. The first confirmation fixes the deadline `grace_secs` from
/// now; a re-open never moves it. `include_content` true upgrades the
/// request to the content sweep, false never downgrades it.
///
/// None for every dead link alike — unknown, superseded, cancelled,
/// executed, or unopened past its lifetime: they all answer the one code
/// (api-spec.md `DELETION_TOKEN_INVALID`). One statement, so the guard and
/// the write see the same row: a cancel or a supersede committed first
/// leaves nothing to confirm.
pub async fn confirm_account_deletion(
    pool: &PgPool,
    deletion_token_hash: &[u8],
    include_content: bool,
    grace_secs: f64,
) -> Result<Option<AccountDeletion>, sqlx::Error> {
    sqlx::query_as!(
        AccountDeletion,
        "UPDATE auth_account_deletions
         SET confirmed_at = COALESCE(confirmed_at, NOW()),
             scheduled_for = COALESCE(scheduled_for, NOW() + make_interval(secs => $2)),
             include_content = include_content OR $3
         WHERE deletion_token_hash = $1
           AND cancelled_at IS NULL AND superseded_at IS NULL AND executed_at IS NULL
           AND (confirmed_at IS NOT NULL OR token_expires_at > NOW())
         RETURNING id, user_id, include_content, requested_at, token_expires_at,
                   confirmed_at, scheduled_for",
        deletion_token_hash,
        grace_secs,
        include_content,
    )
    .fetch_optional(pool)
    .await
}

/// Ends the account's standing deletion, requested or confirmed — its link
/// dies with it. True when one stood. The executor (erasure.md §6) claims
/// its rows under a lock, so a cancel and an execution serialize: a cancel
/// that waits on an executing row finds it executed and ends nothing.
pub async fn cancel_account_deletion(
    executor: impl sqlx::PgExecutor<'_>,
    user_id: Uuid,
) -> Result<bool, sqlx::Error> {
    Ok(sqlx::query!(
        "UPDATE auth_account_deletions SET cancelled_at = NOW()
         WHERE user_id = $1
           AND cancelled_at IS NULL AND superseded_at IS NULL AND executed_at IS NULL",
        user_id,
    )
    .execute(executor)
    .await?
    .rows_affected()
        > 0)
}

/// The account's confirmed deletion in its grace, if any — a requested,
/// unconfirmed one has no status.
pub async fn confirmed_account_deletion(
    pool: &PgPool,
    user_id: Uuid,
) -> Result<Option<AccountDeletion>, sqlx::Error> {
    sqlx::query_as!(
        AccountDeletion,
        "SELECT id, user_id, include_content, requested_at, token_expires_at,
                confirmed_at, scheduled_for
         FROM auth_account_deletions
         WHERE user_id = $1 AND confirmed_at IS NOT NULL
           AND cancelled_at IS NULL AND superseded_at IS NULL AND executed_at IS NULL",
        user_id,
    )
    .fetch_optional(pool)
    .await
}

/// How the account is deleted from here — the one derivation behind
/// `User.deletionPath` and both deletion verbs (ruling OS-15). Computed
/// once, server-side, so no client re-derives it and a verb cannot
/// disagree with the read.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum DeletionPath {
    /// `deleteApplicantAccount` answers: an applicant none of whose
    /// signed approvals was sent to Layer 1 — funded or not, nothing of it
    /// can be ordered.
    Immediate,
    /// `requestAccountDeletion` answers: a member, or an applicant whose
    /// Registration is in the mirror — it has a node, so only the husk
    /// path may remove it (design item 69).
    ByLink,
    /// Neither verb answers: an applicant whose Registration was sent and
    /// has not landed — a Layer-1 fact on its way.
    Locked,
}

/// Derives the account's [`DeletionPath`], top-down; None when the
/// account is gone.
///
/// 1. A member is `ByLink`.
/// 2. An applicant whose Registration is registered is `ByLink`: a
///    `registration` record by its address is in `mirror_records`, the
///    landing predicate's own first fact ([`evaluate_landing`]).
/// 3. An applicant one of whose staged writes may have reached the host
///    is `Locked`: a send of its approval is open
///    (`approval_sends_open > 0`), the host's acceptance is recorded
///    (`approved_at`), or it landed. The relay marks a send in a committed
///    write before every call to the host and refuses to mark a row that
///    is gone (`staged::mark_approval_sent`), and the GC keeps every row
///    either column names (`staged::reap_expired`), so this is true from
///    the first moment the approval may be out. A held approval — the
///    admission Registration's, waiting for its funding to settle — has
///    sent nothing and does not count.
/// 4. Any other applicant is `Immediate`, funded or not: the funding row
///    and the burn beneath L1 stay with the address, and nothing of the
///    account can be ordered.
///
/// A verb runs this inside its own transaction under [`lock_account`],
/// holding the account's staged rows `FOR UPDATE`
/// ([`delete_applicant_account`]), so a send cannot be marked between the
/// read and the write: one marked first reads `Locked`, one marked after
/// finds the row gone and sends nothing.
///
/// The reserved Guest state has neither verb, so it reads `Locked`.
pub async fn deletion_path(
    conn: &mut PgConnection,
    account_id: Uuid,
) -> Result<Option<DeletionPath>, sqlx::Error> {
    let Some(account) = sqlx::query!(
        "SELECT c.account_state, a.realization_address
         FROM user_credentials c JOIN actors a ON a.id = c.actor_id
         WHERE c.actor_id = $1",
        account_id,
    )
    .fetch_optional(&mut *conn)
    .await?
    else {
        return Ok(None);
    };
    match decode_account_state(&account.account_state)? {
        AccountState::Member => return Ok(Some(DeletionPath::ByLink)),
        AccountState::Guest => return Ok(Some(DeletionPath::Locked)),
        AccountState::Applicant => {}
    }
    let registered = sqlx::query_scalar!(
        r#"SELECT EXISTS(
               SELECT 1 FROM mirror_records WHERE author = $1 AND family = $2
           ) AS "exists!""#,
        account.realization_address,
        common::l1::census::Family::Registration.as_str(),
    )
    .fetch_one(&mut *conn)
    .await?;
    if registered {
        return Ok(Some(DeletionPath::ByLink));
    }
    let sent = sqlx::query_scalar!(
        r#"SELECT EXISTS(
               SELECT 1 FROM staged_writes
               WHERE actor_id = $1
                 AND (approval_sends_open > 0
                      OR approved_at IS NOT NULL
                      OR state = 'landed')
           ) AS "exists!""#,
        account_id,
    )
    .fetch_one(&mut *conn)
    .await?;
    Ok(Some(if sent {
        DeletionPath::Locked
    } else {
        DeletionPath::Immediate
    }))
}

/// What an applicant's deletion did.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ApplicantDeletion {
    /// The account is gone, whole.
    Deleted,
    /// No such account — already deleted.
    Gone,
    /// The account's path is not [`DeletionPath::Immediate`]: a member, or
    /// an applicant whose Registration landed, takes the mailed path
    /// ([`DeletionPath::ByLink`]); one whose Registration was sent waits
    /// for it to land ([`DeletionPath::Locked`]).
    WrongPath(DeletionPath),
    /// The account is under this freeze, which refuses it.
    Frozen(crate::freeze::FreezeKind),
}

/// Deletes an applicant account at once and whole (auth.md
/// "Self-service deletion"): its staged writes — the admission
/// Registration if an approval staged one, and the acts carried with the
/// application — then profile versions, credentials and the actor row,
/// whose cascades take sessions, applications with their vouch rows, the
/// ask link, key backups and challenges, device locks and every other
/// user-scoped row. Nothing of it reached L1: none of its signed
/// approvals was sent, so nothing of it can be ordered.
///
/// A vouch made for the account leaves with it. The voucher's Opinion
/// depends on the account's Registration, which can now never be
/// ordered, so the Opinion is expired here, in the same transaction — the
/// GC's own dependency rule (`staged::expire_due`), which would not fire
/// for a dependency that is deleted rather than expired. What stays is
/// what the account cannot take back: the address's funding row, its
/// `account_id` cleared by the foreign key, so the address is never
/// funded again; the burn beneath L1; the voucher's spent rate limits.
///
/// It answers only on [`DeletionPath::Immediate`], read by
/// [`deletion_path`] under, in this order: the account lock every
/// approval takes ([`lock_account`]), under which a freeze refuses it; the session-chain lock
/// ([`lock_session_chains`]), so a rotation in flight finishes first —
/// it holds its token row and then needs the actor row, which the
/// cascade below would otherwise meet the other way round; the account's staged rows, which
/// the relay's send mark (`staged::mark_approval_sent`) contends for, so
/// a send marked first reads `Locked` and one marked after finds the row
/// gone and sends nothing; the voucher Opinions depending on them; and
/// the actor row, which every staged write's actor FK contends for. The
/// staged rows come before the actor row because recording a vouch
/// Opinion's acceptance holds that row while it writes a notification
/// keyed to this actor (`staged::record_relaying`). An approval either
/// commits first, and its unsent Registration is deleted here, or waits
/// on the account lock and finds the account gone.
///
/// Email and handle are freed with the account; its single-use invite
/// slot is not: a single-use invite is consumed for good at account
/// creation (jakob, round-3 ruling), and [`invite_link_usable`] reads the
/// link's own `used_at` stamp, which outlives the account.
pub async fn delete_applicant_account(
    pool: &PgPool,
    account_id: Uuid,
) -> Result<ApplicantDeletion, sqlx::Error> {
    let mut tx = pool.begin().await?;
    if !lock_account(&mut tx, account_id).await? {
        return Ok(ApplicantDeletion::Gone);
    }
    if let Some(freeze) = crate::freeze::standing(&mut *tx, account_id).await? {
        return Ok(ApplicantDeletion::Frozen(freeze.kind));
    }
    lock_session_chains(&mut tx, account_id).await?;
    let acts = sqlx::query_scalar!(
        "SELECT act_id FROM staged_writes WHERE actor_id = $1 FOR UPDATE",
        account_id,
    )
    .fetch_all(&mut *tx)
    .await?;
    sqlx::query!(
        "SELECT id FROM staged_writes
         WHERE deps && $1::text[] AND actor_id <> $2
         FOR UPDATE",
        &acts,
        account_id,
    )
    .fetch_all(&mut *tx)
    .await?;
    sqlx::query!("SELECT id FROM actors WHERE id = $1 FOR UPDATE", account_id)
        .fetch_optional(&mut *tx)
        .await?;
    match deletion_path(&mut tx, account_id).await? {
        None => return Ok(ApplicantDeletion::Gone),
        Some(DeletionPath::Immediate) => {}
        Some(path) => return Ok(ApplicantDeletion::WrongPath(path)),
    }
    expire_dependents(&mut tx, &acts, account_id).await?;
    delete_account_rows(&mut tx, &[account_id]).await?;
    tx.commit().await?;
    Ok(ApplicantDeletion::Deleted)
}

/// Expires every other actor's write that depends on one of `acts` — the
/// deleted account's — and is still live, taking whatever it had on
/// screen while pending with it, as the GC's expiry does. Run where the
/// account's writes are deleted: those can never be ordered, and the host
/// orders no act ahead of its dependencies. A write that depends on one
/// expired here is expired by the next GC pass, by the GC's own rule.
async fn expire_dependents(
    tx: &mut sqlx::Transaction<'_, sqlx::Postgres>,
    acts: &[String],
    account_id: Uuid,
) -> Result<(), sqlx::Error> {
    if acts.is_empty() {
        return Ok(());
    }
    let expired = sqlx::query!(
        "UPDATE staged_writes
         SET state = 'expired',
             expired_epoch = (SELECT last_epoch FROM mirror_epoch_cursor),
             updated_at = NOW()
         WHERE deps && $1::text[] AND actor_id <> $2
           AND state NOT IN ('landed', 'expired', 'carried')
         RETURNING node_id, pre_signed_at",
        acts,
        account_id,
    )
    .fetch_all(&mut **tx)
    .await?;
    let (nodes, instants): (Vec<Uuid>, Vec<_>) = expired
        .into_iter()
        .filter_map(|w| w.node_id.zip(w.pre_signed_at))
        .unzip();
    crate::content::discard_pending_many(tx, &nodes, &instants)
        .await
        .map_err(|crate::content::ContentError::Storage(e)| e)
}

/// Renames the account in the one actor namespace. False on a uniqueness
/// collision (surfaced as HANDLE_TAKEN).
pub async fn change_handle(
    pool: &PgPool,
    user_id: Uuid,
    handle: &str,
) -> Result<bool, sqlx::Error> {
    match sqlx::query!(
        "UPDATE actors SET handle = $2 WHERE id = $1 AND kind = 'user'",
        user_id,
        handle,
    )
    .execute(pool)
    .await
    {
        Ok(r) => Ok(r.rows_affected() == 1),
        Err(sqlx::Error::Database(e))
            if e.is_unique_violation() && e.constraint() == Some(constraints::ACTORS_HANDLE) =>
        {
            Ok(false)
        }
        Err(e) => Err(e),
    }
}

/// Stores a client-encrypted key-backup blob — one row per account,
/// replacement overwrites (data-model.md `auth_key_backups`).
pub async fn upload_key_backup(
    pool: &PgPool,
    user_id: Uuid,
    blob: &[u8],
) -> Result<(), sqlx::Error> {
    sqlx::query!(
        "INSERT INTO auth_key_backups (user_id, blob) VALUES ($1, $2)
         ON CONFLICT (user_id)
         DO UPDATE SET blob = EXCLUDED.blob, created_at = NOW()",
        user_id,
        blob,
    )
    .execute(pool)
    .await?;
    Ok(())
}

/// Whether a blob is already stored — the difference between enabling
/// backup and destroying the previous one, which is what the
/// replacement notice hangs on (auth.md "Key recovery").
pub async fn has_key_backup(pool: &PgPool, user_id: Uuid) -> Result<bool, sqlx::Error> {
    sqlx::query_scalar!(
        r#"SELECT EXISTS(SELECT 1 FROM auth_key_backups WHERE user_id = $1) AS "exists!""#,
        user_id,
    )
    .fetch_one(pool)
    .await
}

/// Issues the upload challenge, replacing any live one — a client that
/// asks twice keeps only the newest.
pub async fn issue_key_backup_challenge(
    pool: &PgPool,
    user_id: Uuid,
    challenge: &[u8],
    expires_at: DateTime<Utc>,
) -> Result<(), sqlx::Error> {
    sqlx::query!(
        "INSERT INTO auth_key_backup_challenges (user_id, challenge, expires_at)
         VALUES ($1, $2, $3)
         ON CONFLICT (user_id)
         DO UPDATE SET challenge = EXCLUDED.challenge, expires_at = EXCLUDED.expires_at",
        user_id,
        challenge,
        expires_at,
    )
    .execute(pool)
    .await?;
    Ok(())
}

/// Spends the challenge: true only if this exact one was live for the
/// account. The delete is the single-use guarantee, and doing it in one
/// statement is what keeps two concurrent uploads from both spending it.
pub async fn consume_key_backup_challenge(
    pool: &PgPool,
    user_id: Uuid,
    challenge: &[u8],
    now: DateTime<Utc>,
) -> Result<bool, sqlx::Error> {
    let spent = sqlx::query_scalar!(
        "DELETE FROM auth_key_backup_challenges
          WHERE user_id = $1 AND challenge = $2 AND expires_at > $3
          RETURNING user_id",
        user_id,
        challenge,
        now,
    )
    .fetch_optional(pool)
    .await?;
    Ok(spent.is_some())
}

pub async fn latest_key_backup(
    pool: &PgPool,
    user_id: Uuid,
) -> Result<Option<Vec<u8>>, sqlx::Error> {
    sqlx::query_scalar!(
        "SELECT blob FROM auth_key_backups WHERE user_id = $1",
        user_id,
    )
    .fetch_optional(pool)
    .await
}

/// When the account's stored backup was made — the newest one, the only
/// one recovery serves; a replacement restamps it.
pub async fn key_backup_created_at(
    pool: &PgPool,
    user_id: Uuid,
) -> Result<Option<DateTime<Utc>>, sqlx::Error> {
    sqlx::query_scalar!(
        "SELECT MAX(created_at) FROM auth_key_backups WHERE user_id = $1",
        user_id,
    )
    .fetch_one(pool)
    .await
}

/// What issuing a device lock came to.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum IssueLockOutcome {
    Issued,
    /// The account already holds its cap of live locks; nothing stored.
    AtCap,
    /// The account is gone.
    NoAccount,
}

/// How many device locks the account holds — the count the live cap in
/// [`issue_device_lock`] is held against, read before an issue spends its
/// rate limit so a refusal at the cap spends none.
pub async fn device_locks_held(pool: &PgPool, user_id: Uuid) -> Result<i64, sqlx::Error> {
    sqlx::query_scalar!(
        r#"SELECT COUNT(*) AS "held!" FROM auth_device_locks WHERE user_id = $1"#,
        user_id,
    )
    .fetch_one(pool)
    .await
}

/// Stores a fresh device lock (data-model.md `auth_device_locks`) under
/// the account's live-lock cap. The count and the insert run under the
/// account's credentials-row lock, so two issues racing at one below the
/// cap cannot both pass it. A freeze takes the same lock and the row's
/// instant is read under it, so a lock issued after a hold began is never
/// taken for one made before ([`crate::freeze::keeps_shut`]).
pub async fn issue_device_lock(
    pool: &PgPool,
    user_id: Uuid,
    id: Uuid,
    secret: &[u8],
    cap: i64,
) -> Result<IssueLockOutcome, sqlx::Error> {
    let mut tx = pool.begin().await?;
    if !lock_account(&mut tx, user_id).await? {
        return Ok(IssueLockOutcome::NoAccount);
    }
    let live = sqlx::query_scalar!(
        r#"SELECT COUNT(*) AS "live!" FROM auth_device_locks WHERE user_id = $1"#,
        user_id,
    )
    .fetch_one(&mut *tx)
    .await?;
    if live >= cap {
        return Ok(IssueLockOutcome::AtCap);
    }
    sqlx::query!(
        "INSERT INTO auth_device_locks (id, user_id, secret, created_at)
         VALUES ($1, $2, $3, clock_timestamp())",
        id,
        user_id,
        secret,
    )
    .execute(&mut *tx)
    .await?;
    tx.commit().await?;
    Ok(IssueLockOutcome::Issued)
}

/// The secret of one of the account's locks, stamping the release; None
/// for an unknown id or another account's. A release never spends the
/// row — a lost response must not destroy the only way back into the
/// device's custody.
pub async fn release_device_lock(
    pool: &PgPool,
    user_id: Uuid,
    id: Uuid,
) -> Result<Option<Vec<u8>>, sqlx::Error> {
    sqlx::query_scalar!(
        "UPDATE auth_device_locks SET released_at = NOW()
          WHERE id = $1 AND user_id = $2
          RETURNING secret",
        id,
        user_id,
    )
    .fetch_optional(pool)
    .await
}

/// Deletes one of the account's locks; whether one went. Another
/// account's lock is never reached, whatever id is named.
pub async fn discard_device_lock(
    pool: &PgPool,
    user_id: Uuid,
    id: Uuid,
) -> Result<bool, sqlx::Error> {
    Ok(sqlx::query!(
        "DELETE FROM auth_device_locks WHERE id = $1 AND user_id = $2",
        id,
        user_id,
    )
    .execute(pool)
    .await?
    .rows_affected()
        == 1)
}

/// The account's cross-device preferences (data-model.md
/// `user_preferences`). An account that never set one has no row and
/// reads every field at its default.
#[derive(Debug, Clone, Copy, PartialEq, Default)]
pub struct Preferences {
    pub content_filtering_severity_level: Option<i16>,
    /// The `(attribution, provenance)` pair new posts start from; None
    /// reads as public domain.
    pub default_license: Option<(f64, f64)>,
    pub has_seen_onboarding: bool,
}

pub async fn preferences(pool: &PgPool, user_id: Uuid) -> Result<Preferences, sqlx::Error> {
    Ok(sqlx::query!(
        "SELECT content_filtering_severity_level, default_license_attribution,
                default_license_provenance, has_seen_onboarding
         FROM user_preferences WHERE user_id = $1",
        user_id,
    )
    .fetch_optional(pool)
    .await?
    .map(|r| Preferences {
        content_filtering_severity_level: r.content_filtering_severity_level,
        default_license: r
            .default_license_attribution
            .zip(r.default_license_provenance),
        has_seen_onboarding: r.has_seen_onboarding,
    })
    .unwrap_or_default())
}

/// One preference write: each field is left as it is (None), or set to
/// the given value, where an inner None restores the default — the
/// absent-versus-null distinction of the GraphQL input.
#[derive(Debug, Clone, Copy, Default)]
pub struct PreferencesUpdate {
    pub content_filtering_severity_level: Option<Option<i16>>,
    pub default_license: Option<Option<(f64, f64)>>,
    pub has_seen_onboarding: Option<bool>,
}

/// Applies a preference write and answers the stored preferences after
/// it. The row is created on first write; an absent field keeps what the
/// row held, read and written in the one statement.
pub async fn set_preferences(
    pool: &PgPool,
    user_id: Uuid,
    update: PreferencesUpdate,
) -> Result<Preferences, sqlx::Error> {
    let (set_level, level) = match update.content_filtering_severity_level {
        Some(value) => (true, value),
        None => (false, None),
    };
    let (set_license, license) = match update.default_license {
        Some(value) => (true, value),
        None => (false, None),
    };
    let r = sqlx::query!(
        r#"INSERT INTO user_preferences AS p
               (user_id, content_filtering_severity_level, default_license_attribution,
                default_license_provenance, has_seen_onboarding)
           VALUES ($1, $3, $5, $6, COALESCE($7, FALSE))
           ON CONFLICT (user_id) DO UPDATE SET
               content_filtering_severity_level = CASE WHEN $2
                   THEN EXCLUDED.content_filtering_severity_level
                   ELSE p.content_filtering_severity_level END,
               default_license_attribution = CASE WHEN $4
                   THEN EXCLUDED.default_license_attribution
                   ELSE p.default_license_attribution END,
               default_license_provenance = CASE WHEN $4
                   THEN EXCLUDED.default_license_provenance
                   ELSE p.default_license_provenance END,
               has_seen_onboarding = COALESCE($7, p.has_seen_onboarding)
           RETURNING content_filtering_severity_level, default_license_attribution,
                     default_license_provenance, has_seen_onboarding"#,
        user_id,
        set_level,
        level,
        set_license,
        license.map(|(a, _)| a),
        license.map(|(_, o)| o),
        update.has_seen_onboarding,
    )
    .fetch_one(pool)
    .await?;
    Ok(Preferences {
        content_filtering_severity_level: r.content_filtering_severity_level,
        default_license: r
            .default_license_attribution
            .zip(r.default_license_provenance),
        has_seen_onboarding: r.has_seen_onboarding,
    })
}

/// The identity association of one actor row. The key halves are None
/// for a user-kind actor between registration and the key ceremony's
/// attach (auth.md §Application); always present for the other kinds.
#[derive(Debug, Clone)]
pub struct ActorIdentity {
    pub id: Uuid,
    pub kind: String,
    pub handle: String,
    pub actor_pubkey: Option<Vec<u8>>,
    pub realization_address: Option<String>,
    /// When the account row was written — the authoring instant of the
    /// Profile this actor fronts, which precedes its landing.
    pub created_at: chrono::DateTime<chrono::Utc>,
}

pub async fn actor_identity(
    executor: impl PgExecutor<'_>,
    id: Uuid,
) -> Result<Option<ActorIdentity>, sqlx::Error> {
    sqlx::query_as!(
        ActorIdentity,
        "SELECT id, kind, handle, actor_pubkey, realization_address, created_at FROM actors WHERE id = $1",
        id,
    )
    .fetch_optional(executor)
    .await
}

/// Handle lookup — one namespace across kinds, so a handle resolves to
/// exactly one actor (api-spec.md "Queries"). The caller normalizes
/// (handles are stored case-folded, auth.md "Handle and email format").
pub async fn actor_identity_by_handle(
    pool: &PgPool,
    handle: &str,
) -> Result<Option<ActorIdentity>, sqlx::Error> {
    sqlx::query_as!(
        ActorIdentity,
        "SELECT id, kind, handle, actor_pubkey, realization_address, created_at
         FROM actors WHERE handle = $1",
        handle,
    )
    .fetch_optional(pool)
    .await
}

/// The actor fronting an address atom — the mirror's author strings
/// resolve to accounts through this (None for system actors and
/// unknown addresses).
pub async fn actor_identity_by_address(
    pool: &PgPool,
    address: &str,
) -> Result<Option<ActorIdentity>, sqlx::Error> {
    sqlx::query_as!(
        ActorIdentity,
        "SELECT id, kind, handle, actor_pubkey, realization_address, created_at
         FROM actors WHERE realization_address = $1",
        address,
    )
    .fetch_optional(pool)
    .await
}

/// Every actor among `addresses`, in one round trip — the batched
/// twin of [`actor_identity_by_address`], for a read holding many
/// addresses at once (a page of mentions resolving their profiles).
/// An address nothing answers to is simply absent from the result.
pub async fn actor_identities_by_addresses(
    pool: &PgPool,
    addresses: &[String],
) -> Result<Vec<ActorIdentity>, sqlx::Error> {
    sqlx::query_as!(
        ActorIdentity,
        "SELECT id, kind, handle, actor_pubkey, realization_address, created_at
         FROM actors WHERE realization_address = ANY($1)",
        addresses,
    )
    .fetch_all(pool)
    .await
}

/// Every actor among `ids`, in one round trip — the batched twin of
/// [`actor_identity`], for a page resolving the authors of what it
/// serves. An id nothing answers to is simply absent from the result.
pub async fn actor_identities_by_ids(
    pool: &PgPool,
    ids: &[Uuid],
) -> Result<Vec<ActorIdentity>, sqlx::Error> {
    sqlx::query_as!(
        ActorIdentity,
        "SELECT id, kind, handle, actor_pubkey, realization_address, created_at
         FROM actors WHERE id = ANY($1)",
        ids,
    )
    .fetch_all(pool)
    .await
}

#[cfg(test)]
mod enum_tests {
    use super::{AccountState, RevokedReason};

    /// Both enums are stored as their own strings and decoded back by a
    /// second, independent list. A typo in either half is a decode that
    /// fails at runtime and nowhere earlier.
    ///
    /// Every account state decodes back to the variant that wrote it.
    /// ´claim:auth:an-account-state-round-trips-through-its-column´
    #[test]
    fn account_states_round_trip_through_their_column_form() {
        for state in [
            AccountState::Guest,
            AccountState::Applicant,
            AccountState::Member,
        ] {
            assert_eq!(AccountState::parse(state.as_str()), Some(state));
        }
        assert_eq!(AccountState::parse("Member"), None);
        assert_eq!(AccountState::parse(""), None);
    }

    /// Every revocation reason decodes back to the variant that wrote it.
    /// ´claim:auth:a-revocation-reason-round-trips-through-its-column´
    #[test]
    fn revoked_reasons_round_trip_through_their_column_form() {
        for reason in [
            RevokedReason::Rotated,
            RevokedReason::Owner,
            RevokedReason::Security,
        ] {
            assert_eq!(RevokedReason::parse(reason.as_str()), Some(reason));
        }
        assert_eq!(RevokedReason::parse("rotate"), None);
    }
}
