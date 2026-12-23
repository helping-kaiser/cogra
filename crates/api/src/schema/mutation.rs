//! ´mod:module:mutation´
//!
//! The slice-1 mutation surface (api-spec.md "Auth and accounts", "The
//! write flow"): registration and the session-authorized admission
//! steps, sessions and credentials, invite links, and the generic
//! write-path relay legs. Conventions: one `input` argument, a dedicated
//! payload, `userErrors` empty exactly on success — except the two
//! deliberately-silent verbs, which carry no `userErrors` at all.
//! Acting mutations require the MEMBER account state — a transport
//! fault otherwise, never a userError: `EMAIL_NOT_VERIFIED` while the
//! address is unproven, `FORBIDDEN` for every other non-member
//! (api-spec "Authentication"). A frozen account's writes never reach
//! these resolvers ([`crate::write_gate`]); the few whose answer hangs on
//! more than the session ask for the freeze themselves.

use std::sync::Arc;

use async_graphql::{Context, InputObject, Object, SimpleObject, Upload};
use base64::Engine;
use base64::engine::general_purpose::STANDARD as B64;
use chrono::{DateTime, Duration, Utc};
use common::l1::proposal::PreCommitmentBlob;
use common::l1::{crypto, device_lock, key_backup};
use postgres_store::auth::RevokedReason;
use postgres_store::freeze::{self, Freeze, FreezeKind};
use postgres_store::staged::PreSignedParts;
use postgres_store::{PgPool, auth as store, staged};
use rand::RngCore;
use rand::rngs::OsRng;
use uuid::Uuid;

use super::types::{
    AccountDeletion, Application, AuthSession, Dimension, ErrorCode, InviteLink,
    MediaAttachmentType, PendingEmailChange, PreparedWrite, Record, RecordId, Session,
    StagedWriteType, User, UserError, UserPreferences,
};
use crate::auth::{self, AuthConfig, RefreshError, Viewer};
use crate::breach::BreachCorpus;
use crate::l1::StandInBoundary;
use crate::mailer::{Mail, Mailer, WebOrigin};
use crate::media::{self, BlobStore, MediaAreas, MediaConfig, resumable};
use crate::onboarding::{self, OnboardingConfig, OnboardingError};
use crate::prepare::Staging;
use crate::profile::ProfileError;
use crate::ratelimit::{self, RateLimitConfig, RequestIp, Window, scope};
use crate::references::ReferencesError;
use crate::relay::{self, RelayError};
use crate::stance::{self, StanceError};
use crate::write_gate::Refusal;

/// An email change stays live this long, and its code with it (auth.md
/// "Email change"). A day, not an hour: mail can lag, and the two sides
/// may be proven from two inboxes on two devices — the same outage
/// reasoning that gives an unverified account its 7 days.
const EMAIL_CHANGE_TTL_HOURS: i64 = 24;
/// Password-reset tokens stay live this long (auth.md default).
const PASSWORD_RESET_TTL_MINUTES: i64 = 15;
/// An unopened account-deletion link dies this long after its request
/// (auth.md "Self-service deletion", in the email-change family).
const DELETION_LINK_TTL_DAYS: i64 = 7;
/// The grace period a confirmed deletion waits out before it executes
/// (erasure.md §5).
const DELETION_GRACE_DAYS: i64 = 7;
/// Key-backup blob cap (auth.md "Blob format (v1)"): the v1 container is
/// tens of bytes, so 4 KiB leaves format headroom while denying a
/// hostile client unbounded rows.
const MAX_KEY_BACKUP_BYTES: usize = 4096;
/// An upload challenge stays live this long (auth.md "Key recovery") —
/// one signing round trip on the device, not a window worth parking in.
const KEY_BACKUP_CHALLENGE_TTL_MINUTES: i64 = 5;
/// The transport-tier refusal for a request that needed a session.
fn unauthenticated() -> async_graphql::Error {
    use async_graphql::ErrorExtensions;
    async_graphql::Error::new("authentication required").extend_with(
        |_, e: &mut async_graphql::ErrorExtensionValues| {
            e.set("code", "UNAUTHENTICATED");
        },
    )
}

fn viewer(ctx: &Context<'_>) -> async_graphql::Result<Viewer> {
    ctx.data::<Option<Viewer>>()?
        .as_ref()
        .copied()
        .ok_or_else(unauthenticated)
}

/// The transport-tier refusal for an id that names nothing the viewer
/// holds — unknown and foreign alike.
fn not_found(message: &str) -> async_graphql::Error {
    use async_graphql::ErrorExtensions;
    async_graphql::Error::new(message).extend_with(
        |_, e: &mut async_graphql::ErrorExtensionValues| {
            e.set("code", "NOT_FOUND");
        },
    )
}

/// The transport-tier refusal for a throttled auth attempt (auth.md
/// "Rate limiting"). RATE_LIMITED rides the `errors` array, never the
/// payload — which also keeps the silent verbs' payloads shapeless.
fn rate_limited() -> async_graphql::Error {
    use async_graphql::ErrorExtensions;
    async_graphql::Error::new("rate limited; retry later").extend_with(
        |_, e: &mut async_graphql::ErrorExtensionValues| {
            e.set("code", "RATE_LIMITED");
        },
    )
}

/// The current-address half of an email change. The code ends the body
/// after the last `: `, where the dev mailer's reader finds bare tokens.
pub(crate) fn code_mail(to: String, code: &str) -> Mail {
    Mail {
        to,
        subject: "Confirm your CoGra email change".into(),
        body: format!("Your confirmation code (valid {EMAIL_CHANGE_TTL_HOURS} h): {code}"),
    }
}

/// The new-address half of an email change: the change link, or — on the
/// unverified carve-out — the account's verification link, which is the
/// carve-out's whole proof (auth.md "Link URLs").
pub(crate) fn link_mail(to: String, requires_code: bool, web_origin: &str, token: &str) -> Mail {
    let (subject, line, path) = if requires_code {
        (
            "Confirm your new CoGra address",
            "Confirm your new address",
            "email-change",
        )
    } else {
        ("Verify your CoGra email", "Verify your email", "verify")
    };
    Mail {
        to,
        subject: subject.into(),
        body: format!(
            "{line} (valid {EMAIL_CHANGE_TTL_HOURS} h): {web_origin}/{path}?token={token}"
        ),
    }
}

/// The account-deletion confirmation, to the verified address on file
/// (auth.md "Self-service deletion"). The link is the capability
/// (auth.md "Link URLs").
pub(crate) fn deletion_mail(to: String, web_origin: &str, token: &str) -> Mail {
    Mail {
        to,
        subject: "Confirm the deletion of your CoGra account".into(),
        body: format!(
            "Confirm the deletion of your account (link valid {DELETION_LINK_TTL_DAYS} days): {web_origin}/delete-account?token={token}\n\nOpening the link starts a {DELETION_GRACE_DAYS}-day grace period; until it ends, you can cancel from any device."
        ),
    }
}

/// The password-reset link (auth.md "Password reset").
pub(crate) fn reset_mail(to: String, web_origin: &str, token: &str) -> Mail {
    Mail {
        to,
        subject: "Reset your CoGra password".into(),
        body: format!(
            "Reset your password: {web_origin}/reset?token={token}\n\nValid {PASSWORD_RESET_TTL_MINUTES} minutes."
        ),
    }
}

/// The notice that the key backup's recovery code was replaced, to the
/// account's address on file.
pub(crate) fn recovery_code_replaced_mail(to: String) -> Mail {
    Mail {
        to,
        subject: "Your CoGra recovery code was replaced".into(),
        body: "Someone replaced the recovery code on your CoGra \
               account just now. Your previous code no longer opens \
               your key backup.\n\n\
               If that was you, nothing to do — keep the new code safe.\n\n\
               If it wasn't, someone has access to a device holding \
               your actor key. Sign out every session and change your \
               password from Settings."
            .into(),
    }
}

/// The transport-tier refusal of a deletion verb the account's state does
/// not take — a client bug, the client already choosing the verb by the
/// state (api-spec "Authentication").
fn wrong_deletion_path(message: &'static str) -> async_graphql::Error {
    use async_graphql::ErrorExtensions;
    async_graphql::Error::new(message).extend_with(
        |_, e: &mut async_graphql::ErrorExtensionValues| {
            e.set("code", "FORBIDDEN");
        },
    )
}

/// The refusal of a deletion verb the account's [`store::DeletionPath`]
/// does not name — one message per path the verb is not.
fn path_refusal(path: store::DeletionPath) -> async_graphql::Error {
    wrong_deletion_path(match path {
        store::DeletionPath::Immediate => "an applicant deletes through deleteApplicantAccount",
        store::DeletionPath::ByLink => "this account deletes through requestAccountDeletion",
        store::DeletionPath::Locked => "the registration was sent; it can be deleted once it lands",
    })
}

/// Re-proves the current password inside a live session, spending the
/// account's re-authentication rate limit (auth.md "Rate limiting"): a
/// serving backoff refuses as a transport-tier RATE_LIMITED before the
/// password is even checked, a wrong password counts toward the run,
/// and a right one ends it. Answers whether the password matched.
async fn reauthenticate(
    pool: &PgPool,
    limits: &RateLimitConfig,
    account: Uuid,
    credentials: &store::Credentials,
    password: &str,
) -> async_graphql::Result<bool> {
    if ratelimit::reauth_blocked(pool, account).await?.is_some() {
        return Err(rate_limited());
    }
    if auth::verify_password(&credentials.password_hash, password) {
        ratelimit::reauth_succeeded(pool, account).await?;
        Ok(true)
    } else {
        ratelimit::reauth_failed(pool, limits, account).await?;
        Ok(false)
    }
}

/// What a link to an ended email change answers — by what ended it.
fn ended_change(end: store::EmailChangeEnd) -> UserError {
    match end {
        store::EmailChangeEnd::Applied => UserError::new(
            ErrorCode::EmailChangeAlreadyApplied,
            "the change this link belonged to already applied",
        ),
        store::EmailChangeEnd::Canceled => UserError::new(
            ErrorCode::EmailChangeCanceled,
            "the change this link belonged to was canceled",
        ),
        store::EmailChangeEnd::RanOut => UserError::new(
            ErrorCode::EmailChangeExpired,
            "the change ran out before both sides landed",
        ),
    }
}

/// Refuses while a freeze found by the mutation itself stands.
fn refuse_frozen(standing: Option<Freeze>) -> async_graphql::Result<()> {
    match standing {
        Some(freeze) => Err(Refusal::Frozen(freeze.kind).into_error()),
        None => Ok(()),
    }
}

/// Refuses to touch a device lock the account's legal hold keeps shut
/// (auth.md "A frozen account"). Never NOT_FOUND: that answer tells a
/// device its locked key is lost, and it deletes what it holds.
async fn refuse_shut_lock(pool: &PgPool, user_id: Uuid, lock: Uuid) -> async_graphql::Result<()> {
    if freeze::keeps_shut(pool, user_id, lock).await? {
        return Err(Refusal::Frozen(FreezeKind::Hold).into_error());
    }
    Ok(())
}

/// Counts the attempt against a per-IP or per-key window and refuses
/// over the limit. Storage faults propagate — a broken limiter store must
/// not silently disable the limits.
pub(super) async fn guard_window(
    ctx: &Context<'_>,
    scope: &str,
    key: &str,
    window: Window,
) -> async_graphql::Result<()> {
    let pool = ctx.data::<PgPool>()?;
    if !ratelimit::within(pool, scope, key, window).await? {
        return Err(rate_limited());
    }
    Ok(())
}

/// The account's attached actor public key — None between registration
/// and the key ceremony's attach (auth.md §Application).
async fn actor_pubkey(pool: &PgPool, user_id: Uuid) -> async_graphql::Result<Option<Vec<u8>>> {
    Ok(store::actor_identity(pool, user_id)
        .await?
        .and_then(|identity| identity.actor_pubkey))
}

/// The request's derived client IP as a limiter key.
pub(super) fn request_ip(ctx: &Context<'_>) -> async_graphql::Result<String> {
    Ok(ctx.data::<RequestIp>()?.0.to_string())
}

/// What a member's prepare stages under: the GC bound its staged writes
/// report and the signing rate limit its batch spends (api-spec.md
/// "Conventions" — the signing rate limit).
fn staging(ctx: &Context<'_>) -> async_graphql::Result<Staging> {
    Ok(Staging {
        gc_after_epochs: ctx.data::<OnboardingConfig>()?.gc_after_epochs,
        rate_limit: ctx.data::<RateLimitConfig>()?.signing,
    })
}

/// The transport-tier refusal for an acting request from a non-member
/// account — a client bug, never a state to render (api-spec
/// "Authentication").
fn forbidden() -> async_graphql::Error {
    use async_graphql::ErrorExtensions;
    async_graphql::Error::new("member account required").extend_with(
        |_, e: &mut async_graphql::ErrorExtensionValues| {
            e.set("code", "FORBIDDEN");
        },
    )
}

/// The refusal for dismissing the vouch-back prompt from an account with
/// no landed application — an applicant, or a genesis actor that never
/// applied.
///
/// FORBIDDEN rather than an idempotent no-op: the dismissal lives on the
/// landed application row, so before landing it has nowhere to live, and
/// a no-op would answer success while the prompt came back at landing —
/// the intent dropped silently. No such account is ever shown the prompt,
/// so the call is a client bug, which is what the transport-tier refusal
/// is for. Never `EMAIL_NOT_VERIFIED`: proving the address would not make
/// the call valid.
fn no_vouch_back_prompt() -> async_graphql::Error {
    use async_graphql::ErrorExtensions;
    async_graphql::Error::new("no landed application: no vouch-back prompt to dismiss").extend_with(
        |_, e: &mut async_graphql::ErrorExtensionValues| {
            e.set("code", "FORBIDDEN");
        },
    )
}

/// The transport-tier refusal for an acting request whose account has
/// not proven its email yet — the one non-member reason a client can
/// render, because the account is a person waiting on a link rather than
/// a build asking for something it knows it may not have (api-spec
/// "Authentication").
fn email_not_verified() -> async_graphql::Error {
    use async_graphql::ErrorExtensions;
    async_graphql::Error::new("email verification required before acting").extend_with(
        |_, e: &mut async_graphql::ErrorExtensionValues| {
            e.set("code", "EMAIL_NOT_VERIFIED");
        },
    )
}

/// The member gate on acting mutations: the account state is read live
/// at the action site, never from a token claim (auth.md "Account
/// states").
///
/// The refusal names the unverified email where that is what stands in
/// the way. Membership implies a verified address — approval demands the
/// proof — so this only refines an existing refusal: what an account may
/// do is unchanged, and only the code on the refusal it already received
/// becomes specific enough to read.
async fn member_viewer(ctx: &Context<'_>) -> async_graphql::Result<Viewer> {
    let v = viewer(ctx)?;
    let pool = ctx.data::<PgPool>()?;
    let credentials = store::credentials_by_actor(pool, v.user_id)
        .await?
        .ok_or_else(unauthenticated)?;
    if credentials.account_state != store::AccountState::Member {
        return Err(if credentials.email_verified_at.is_none() {
            email_not_verified()
        } else {
            forbidden()
        });
    }
    Ok(v)
}

/// Who is acting on a mutation an applicant may also use: a member acts
/// directly; an applicant carries the act with their application
/// (auth.md "Application").
enum Acting {
    Member(Viewer),
    Applicant(Viewer),
}

/// The gate of the once-each mutations (`preparePost`, `prepareStance`):
/// the member gate, except that a verified applicant passes as an
/// applicant, whose act the mutation carries instead of staging for
/// signing. An unverified account still reads EMAIL_NOT_VERIFIED.
async fn acting_viewer(ctx: &Context<'_>) -> async_graphql::Result<Acting> {
    let v = viewer(ctx)?;
    let pool = ctx.data::<PgPool>()?;
    let credentials = store::credentials_by_actor(pool, v.user_id)
        .await?
        .ok_or_else(unauthenticated)?;
    match credentials.account_state {
        store::AccountState::Member => Ok(Acting::Member(v)),
        _ if credentials.email_verified_at.is_none() => Err(email_not_verified()),
        store::AccountState::Applicant => Ok(Acting::Applicant(v)),
        _ => Err(forbidden()),
    }
}

/// A carried staging that did not open, as the mutation answers it: the
/// account-state refusals at the transport tier, as every acting gate
/// answers them; the once-each rule and a missing key as a userError.
fn carry_refusal(
    operation: &'static str,
    e: onboarding::CarryOpenError,
) -> Result<UserError, async_graphql::Error> {
    use onboarding::CarryRefusal;
    match e {
        onboarding::CarryOpenError::Refused(CarryRefusal::NotApplicant) => Err(forbidden()),
        onboarding::CarryOpenError::Refused(CarryRefusal::EmailNotVerified) => {
            Err(email_not_verified())
        }
        onboarding::CarryOpenError::Refused(CarryRefusal::NoKey) => Ok(UserError::new(
            ErrorCode::BadInput,
            "attach a key before staging an act with the application",
        )),
        onboarding::CarryOpenError::Refused(CarryRefusal::AlreadyCarried(family)) => {
            Ok(UserError::new(
                ErrorCode::BadInput,
                format!("one {family} already waits with the application"),
            ))
        }
        other => Ok(internal(operation, other)),
    }
}

/// A server fault as a mutation answers it. The log line names the
/// mutation by its schema name; the answer says nothing of the cause.
fn internal(operation: &'static str, e: impl std::fmt::Display) -> UserError {
    tracing::error!(operation, error = %e, "mutation internal fault");
    UserError::new(ErrorCode::Internal, "internal error")
}

/// [`internal`] for one entry of a mutation's input list: the log line
/// also says which.
fn internal_at(operation: &'static str, index: usize, e: impl std::fmt::Display) -> UserError {
    tracing::error!(operation, index, error = %e, "mutation internal fault");
    UserError::new(ErrorCode::Internal, "internal error")
}

/// The refusal of a relay or approval list longer than the longest batch
/// one prepare can stage ([`SigningRateLimit::longest_batch`]): refused whole
/// at the list's own field before a single entry is read, because every
/// entry costs store reads and no prepare could have produced the list.
///
/// [`SigningRateLimit::longest_batch`]: crate::ratelimit::SigningRateLimit::longest_batch
fn past_the_longest_batch(len: usize, limits: &RateLimitConfig, field: &str) -> Option<UserError> {
    let longest = limits.signing.longest_batch();
    (len > longest).then(|| {
        UserError::at(
            ErrorCode::BadInput,
            format!("at most {longest} entries per call, got {len}"),
            vec![field.to_string()],
        )
    })
}

fn decode_b64(field: &'static str, value: &str) -> Result<Vec<u8>, UserError> {
    B64.decode(value).map_err(|_| {
        UserError::at(
            ErrorCode::BadInput,
            "not valid base64",
            vec![field.to_string()],
        )
    })
}

/// A refused stance gesture as its payload. Both stance mutations map
/// every refusal the same way, so the mapping lives once.
fn stance_refusal(operation: &'static str, e: StanceError) -> PreparePayload {
    PreparePayload {
        writes: None,
        user_errors: vec![match e {
            StanceError::BadInput { field, message } => {
                UserError::at(ErrorCode::BadInput, message, vec![field.to_string()])
            }
            StanceError::Prepare(e) => {
                UserError::from_onboarding(operation, &OnboardingError::from(e), "")
            }
            e => internal(operation, e),
        }],
    }
}

/// A refused citation gesture as its payload. Both citation mutations map
/// every refusal the same way, so the mapping lives once.
///
/// `BadInput` already carries the path into the input that names the
/// offender — `target`, `artifact`, `relevance`, `support` — so it is
/// forwarded rather than flattened onto a single field.
fn reference_refusal(operation: &'static str, e: ReferencesError) -> PreparePayload {
    PreparePayload {
        writes: None,
        user_errors: vec![match e {
            ReferencesError::BadInput(e) => UserError::at(ErrorCode::BadInput, e.message, e.path),
            ReferencesError::Prepare(e) => {
                UserError::from_onboarding(operation, &OnboardingError::from(e), "")
            }
            e => internal(operation, e),
        }],
    }
}

/// The per-entry refusal of a relayed write, at `[list, index]` — the
/// input list the entry came in (`proposals` on `submitProposals`,
/// `approvals` on `approveActs`): `UserError.field` is the path to the
/// offending input field (api-spec.md "Error types").
fn relay_error(operation: &'static str, e: RelayError, list: &str, index: usize) -> UserError {
    let path = vec![list.to_string(), index.to_string()];
    match e {
        RelayError::SignatureInvalid(m) => UserError::at(ErrorCode::SignatureInvalid, m, path),
        RelayError::Carriage(m) => UserError::at(ErrorCode::BadInput, m, path),
        RelayError::Wedged(_) => UserError::at(
            ErrorCode::StagedWriteExpired,
            "the staged write lost its seal; re-prepare",
            path,
        ),
        RelayError::ReplayMismatch(_) => UserError::at(
            ErrorCode::BadInput,
            "resubmission does not match the pre-commitment already submitted",
            path,
        ),
        RelayError::Staged(staged::StagedError::NotFound(_) | staged::StagedError::Reaped(_)) => {
            UserError::at(ErrorCode::NotFound, "unknown staged write", path)
        }
        RelayError::Staged(staged::StagedError::WrongState { actual, .. })
            if actual == staged::StagedState::Expired.as_str() =>
        {
            UserError::at(
                ErrorCode::StagedWriteExpired,
                "the staged write was garbage-collected unlanded; re-prepare",
                path,
            )
        }
        RelayError::Staged(staged::StagedError::WrongState { actual, .. }) => UserError::at(
            ErrorCode::BadInput,
            format!("staged write is {actual}"),
            path,
        ),
        RelayError::OutcomeUnknown { reason, .. } => {
            tracing::warn!(operation, index, reason = %reason, "an approval's outcome is unknown");
            UserError::at(
                ErrorCode::ApprovalOutcomeUnknown,
                "the approval may have reached the host; its outcome is not recorded",
                path,
            )
        }
        RelayError::CarriedMediaUnpublished { reason, .. } => {
            tracing::warn!(
                operation,
                index,
                reason = %reason,
                "a released carried write waits on its media"
            );
            UserError::at(
                ErrorCode::CarriedMediaUnpublished,
                "the write's media is not published yet; retry",
                path,
            )
        }
        other => internal_at(operation, index, other),
    }
}

/// Register through an invite link (auth.md §Application step 2): the
/// invite capability, the login triple and the date of birth. Creates a
/// real account in the applicant state and returns an ordinary session —
/// there is no applicant token, no parallel auth surface. Pure L2: nothing
/// touches L1.
#[derive(InputObject)]
struct RegisterInput {
    invite_link: Uuid,
    handle: String,
    email: String,
    password: String,
    device_label: Option<String>,
    /// The applicant's date of birth, `YYYY-MM-DD`. Every registration must
    /// carry it: without it, or with a date that does not exist, the answer
    /// is BAD_INPUT at `dateOfBirth`. It is checked and forgotten, never
    /// stored (auth.md "The age check").
    date_of_birth: Option<String>,
}

/// On refusal, `userErrors` carries one of INVITE_UNUSABLE,
/// HANDLE_TAKEN, EMAIL_IN_USE, WEAK_PASSWORD, UNDERAGE, or BAD_INPUT at
/// the field it names — all surfaced at the form, before any later step.
#[derive(SimpleObject)]
struct RegisterPayload {
    auth: Option<AuthSession>,
    /// When the account expires unless its email is verified (7 days,
    /// auth.md "Expiry").
    expires_at: Option<DateTime<Utc>>,
    user_errors: Vec<UserError>,
}

#[derive(InputObject)]
struct VerifyEmailInput {
    verification_token: String,
}

#[derive(SimpleObject)]
struct VerifyEmailPayload {
    /// False with a VERIFICATION_TOKEN_INVALID userError when the token
    /// is invalid or the account expired, and with EMAIL_IN_USE when the
    /// unverified carve-out's address was taken meanwhile.
    ok: bool,
    user_errors: Vec<UserError>,
}

#[derive(InputObject)]
struct ResendVerificationEmailInput {
    email: String,
}

/// Always succeeds, to avoid revealing whether an application exists —
/// one of the two deliberately-silent verbs, so no `userErrors`.
#[derive(SimpleObject)]
struct ResendVerificationEmailPayload {
    ok: bool,
}

/// Attach the device-minted actor identity to the viewer's account — the
/// key ceremony's server half (auth.md §Application step 3). Replaceable
/// while the viewer's application is unapproved; FORBIDDEN once approval
/// has bound the address.
#[derive(InputObject)]
struct AttachActorKeyInput {
    /// The device-generated actor public key (base64) — the key never
    /// leaves the device; this is its public half.
    actor_pubkey: String,
    /// The device-generated address — the address approval funds.
    realization_address: String,
}

#[derive(SimpleObject)]
struct AttachActorKeyPayload {
    user: Option<User>,
    user_errors: Vec<UserError>,
}

#[derive(InputObject)]
struct ApplicationApprovalInput {
    application: Uuid,
    /// The inviter's stance toward the joiner, chosen here — approval is
    /// where the values are picked and where they commit.
    p_directed: Dimension,
    p_interest: Dimension,
}

#[derive(InputObject)]
struct ApproveApplicantsInput {
    approvals: Vec<ApplicationApprovalInput>,
}

#[derive(InputObject)]
struct StageApplicantInput {
    ask_link: Uuid,
}

/// The staged application, waiting in the caller's queue.
#[derive(SimpleObject)]
struct StageApplicantPayload {
    application: Option<Application>,
    user_errors: Vec<UserError>,
}

#[derive(InputObject)]
struct RejectApplicationInput {
    application: Uuid,
}

/// The application in its closed state.
#[derive(SimpleObject)]
struct RejectApplicationPayload {
    application: Option<Application>,
    user_errors: Vec<UserError>,
}

#[derive(InputObject)]
struct RejectLinkApplicationsInput {
    invite_link: Uuid,
}

/// An unknown or foreign link refuses with a NOT_FOUND userError, the
/// same expected outcome revokeInviteLink names; a link with nothing
/// waiting succeeds with a zero count.
#[derive(SimpleObject)]
struct RejectLinkApplicationsPayload {
    /// How many applications the sweep closed.
    rejected_count: Option<i32>,
    /// The link, for re-reading its share of the queue.
    invite_link: Option<InviteLink>,
    user_errors: Vec<UserError>,
}

/// Staged proposals to pre-sign, in relay order. Each is its own priced
/// act running its own two-signature handshake; null when `userErrors`
/// is non-empty.
#[derive(SimpleObject)]
struct PreparePayload {
    writes: Option<Vec<PreparedWrite>>,
    user_errors: Vec<UserError>,
}

/// License qualifiers, mandatory at authoring time and immutable
/// (platform-guidelines.md §5): they ride the structural record as
/// public protocol references, surviving every payload state.
#[derive(InputObject)]
struct LicenseInput {
    /// `a` — how far a use must credit the maker, a degree on `[0, 1]`
    /// (attribution, layer1-interface.md §10). CoGra's composer offers
    /// the three readings it publishes: 0, 0.5 (commercial uses only),
    /// and 1.
    attribution: f64,
    /// `o` — how far a use must be tracked publicly and left open to
    /// audit, a degree on `[0, 1]` (provenance, layer1-interface.md §10),
    /// offered on the same three readings.
    provenance: f64,
}

impl LicenseInput {
    fn to_content(&self) -> Result<crate::content::License, crate::content::ContentError> {
        crate::content::License::checked(self.attribution, self.provenance)
    }
}

/// A topic declaration — one Tag record toward the canonical Type.
/// Names are normalized by the naming service (lowercase, no `#`, ASCII
/// `[a-z0-9._-]`, at most 128 bytes) and a new name needs no creation
/// act: Types anchor vacuously (hashtag.md §1, §2). Re-tagging a name
/// revises the claim — the newest record per (author, content, Type)
/// wins, and `(0,0)` is the un-tag, read as withdrawn (hashtag.md §4).
#[derive(InputObject)]
struct TagInput {
    name: String,
    /// Relevance `r`. Required: the server never fills a stance in — the
    /// UI pre-fills +0.1 visibly and sends what it shows.
    p_directed: Dimension,
    /// Confidence `c`, census-bounded to `[0, 1]`. Required like
    /// relevance; the UI pre-fills 1 — an author believes their own
    /// declaration.
    p_interest: Dimension,
}

impl TagInput {
    fn to_draft(&self) -> crate::topics::TagDraft {
        crate::topics::TagDraft {
            name: self.name.clone(),
            relevance: self.p_directed.0,
            confidence: self.p_interest.0,
        }
    }
}

fn tag_drafts(tags: &Option<Vec<TagInput>>) -> Vec<crate::topics::TagDraft> {
    tags.iter().flatten().map(TagInput::to_draft).collect()
}

/// A citation — one Reference record from the authored artifact to the
/// target. Quoting, embedding and mentioning are all this one record, and
/// the target's node class is the whole distinction: a Reference whose
/// target is a person's Profile *is* a mention. Nothing is minted; both
/// endpoints pre-exist.
///
/// Both parameters are required: the server never fills a stance in.
/// The UI pre-fills +0.1 on both axes and sends what it shows — strictly
/// positive, so an untouched mention vouches, weakly, at coefficient
/// `√0.01 = 0.1`.
///
/// A citation carries no note. A payload would make the record
/// payload-marked, and payload-marked records are read individually and
/// never through the author's netted bundle — so a note would silently
/// remove the citation from the very fold that renders it.
///
/// The target may still be in flight — the viewer's own or anyone's:
/// reads serve pending content to every viewer, and a citation toward a
/// pending node declares that node's minting act as a dependency, so the
/// epoch close cannot order the citation ahead of what it cites. A target
/// that never lands takes the citation with it: the citation's staged
/// write expires (`STAGED_WRITE_EXPIRED`), which the seal reads as
/// did-not-land.
#[derive(InputObject)]
struct ReferenceInput {
    /// The cited node — a post, a comment, or a person's profile.
    /// External links are body text, never citations: both endpoints
    /// of a Reference are nodes on the graph.
    target: Uuid,
    /// How load-bearing the cited thing is to this artifact, `[-1, 1]`.
    /// The census calls this **effort `f`**, and it occupies the
    /// `pDirected` slot — the same slot relevance occupies on a tag.
    relevance: Dimension,
    /// Endorsing versus refuting, `[-1, 1]`. The census calls this
    /// **enthusiasm `e`**, and it occupies the `pInterest` slot. This is
    /// the axis that decides whether a mention vouches: a citation
    /// strictly positive on both axes resolves its fold cell to the cited
    /// person, and every other citation resolves home.
    support: Dimension,
}

impl ReferenceInput {
    fn to_draft(&self) -> crate::references::ReferenceDraft {
        crate::references::ReferenceDraft {
            target: self.target,
            relevance: self.relevance.0,
            support: self.support.0,
        }
    }
}

fn reference_drafts(
    references: &Option<Vec<ReferenceInput>>,
) -> Vec<crate::references::ReferenceDraft> {
    references
        .iter()
        .flatten()
        .map(ReferenceInput::to_draft)
        .collect()
}

/// One attachment placement within a gallery. Assets are uploaded first
/// via `uploadMedia`; the envelope commits their digests, so every asset
/// named here — the attachment and its cover alike — must be READY.
///
/// The list is the gallery in order, so `displayOrder` states the entry's
/// own index and `isCover` is true on the first entry and nowhere else —
/// the payload envelope carries order as array position and has no room
/// for a second, disagreeing index. A value that contradicts its position
/// is refused rather than silently overridden. `isCover` applies to post
/// galleries only; a comment gallery ignores it.
#[derive(InputObject)]
struct AttachmentInput {
    /// An asset **this author uploaded**, and READY. Cross-author re-use
    /// is not supported through this path: sharing someone else's picture
    /// is a link to their post, never a reference to their asset.
    media_id: Uuid,
    display_order: i32,
    is_cover: Option<bool>,
    /// The picture's description — the manifest entry's witnessed alt
    /// text (data-model.md, per-asset map key 2). Authored here, at
    /// prepare time, never at upload: it is a fact about this placement,
    /// so the same asset can read differently in two parents, and
    /// correcting it is a new version of the parent, never a re-upload.
    alt_text: Option<String>,
    /// The video's poster — an asset this author uploaded, either a frame
    /// the client cut out of the clip or a picture chosen instead, and
    /// `coverTaken` says which. Only a video placement takes one, and a
    /// video may always go without.
    ///
    /// Authored here for the same reason `altText` is: it is a fact about
    /// this placement, so changing the cover is a new version of the
    /// parent rather than a re-upload of the clip.
    cover_media_id: Option<Uuid>,
    /// True when the cover is a frame taken from the clip rather than a
    /// still the author chose; absent or null reads as chosen. The bytes
    /// cannot say which, so the author's client states it and the
    /// manifest witnesses it beside the cover (data-model.md, per-asset
    /// map key 4). Refused without a `coverMediaId`, and refused on a
    /// placement that is not a video.
    cover_taken: Option<bool>,
}

impl AttachmentInput {
    fn to_draft(&self) -> crate::media::AttachmentDraft {
        crate::media::AttachmentDraft {
            media_id: self.media_id,
            display_order: self.display_order,
            is_cover: self.is_cover,
            alt_text: self.alt_text.clone(),
            cover_media_id: self.cover_media_id,
            cover_taken: self.cover_taken.unwrap_or(false),
        }
    }
}

fn attachment_drafts(
    attachments: &Option<Vec<AttachmentInput>>,
) -> Vec<crate::media::AttachmentDraft> {
    attachments
        .iter()
        .flatten()
        .map(AttachmentInput::to_draft)
        .collect()
}

/// The seal's two sensitive controls as one draft. They arrive apart
/// because the seal presents them apart — a switch and the sheet it opens
/// — and are reconciled against each other in `content::self_mark`, once,
/// so create and edit refuse the same combination alike.
fn self_mark_draft(
    sensitive: Option<bool>,
    reason: Option<String>,
) -> crate::content::SelfMarkDraft {
    crate::content::SelfMarkDraft {
        sensitive: sensitive.unwrap_or(false),
        reason,
    }
}

/// A post edit's stance pick as the wire carries it: omitted is the inert
/// attachment `0`, which is what every edit stood at before the pick
/// existed — so a client that never sends one keeps authoring the same
/// record.
fn edit_pick(pick: Option<Dimension>) -> f64 {
    pick.map_or(0.0, |d| d.0)
}

/// A new Post: one genesis Publish whose envelope carries the display
/// fields (post.md §1), plus one Tag record per declared topic — each
/// its own priced act. Fields are raw scalars; moderation is
/// server-assigned.
#[derive(InputObject)]
struct PreparePostInput {
    title: Option<String>,
    description: Option<String>,
    /// The words half of the body. A post's body is **words or media**,
    /// never both and never neither: supply `content` or `attachments`,
    /// and put words that belong beside a picture in `description`.
    /// Breaking the rule is a field-level refusal on `content`.
    content: Option<String>,
    license: LicenseInput,
    /// The author's attachment. Required: the server never fills a
    /// stance in — the UI pre-fills +0.1 visibly and sends what it shows.
    /// `pInterest` is census-fixed at 1 for Publish, so it is no field.
    p_directed: Dimension,
    /// Topics declared at creation — explicit structured input, never
    /// parsed from the body, so display content and graph structure stay
    /// decoupled. At most 10 per batch; two names that canonicalize
    /// alike are refused rather than deduplicated.
    tags: Option<Vec<TagInput>>,
    /// Citations declared at creation — quotes, embeds and mentions.
    /// Structured input like tags and for the same reason. At most 10 per
    /// batch; citing the same target twice is refused rather than
    /// deduplicated, and a post cannot cite itself.
    references: Option<Vec<ReferenceInput>>,
    /// The gallery, in order — the full intended arrangement, referencing
    /// assets already uploaded. At most 10; the same asset twice is
    /// refused rather than deduplicated. Attaching mints no record and
    /// adds nothing to the batch's cost.
    attachments: Option<Vec<AttachmentInput>>,
    /// The author's own sensitive mark — the seal's switch. It veils the
    /// **whole body** (media, words and description as one region) and
    /// leaves the title and topics readable, so choosing to look is
    /// informed. Defaults to false.
    sensitive: Option<bool>,
    /// The optional public reason shown on the veil. Refused without
    /// `sensitive: true`; blank counts as none.
    sensitive_reason: Option<String>,
}

/// A Post edit: the complete new content state, the same field set a
/// create carries (post.md §4). An omitted title or description is a
/// Post without one. Identity, creator, and license never edit.
#[derive(InputObject)]
struct PreparePostEditInput {
    id: Uuid,
    title: Option<String>,
    description: Option<String>,
    /// The words half of the body, under the same exclusive-or a create
    /// carries.
    content: Option<String>,
    /// The gallery the edit leaves standing — complete, not a delta.
    /// Reordering pictures is this one act, priced once.
    attachments: Option<Vec<AttachmentInput>>,
    /// The self-mark the edit leaves standing — complete state like the
    /// body, so omitting it or sending false unmarks the post.
    sensitive: Option<bool>,
    /// The reason the edit leaves standing; same rules a create runs.
    sensitive_reason: Option<String>,
    /// The author's stance pick riding the edit's own record — its
    /// attachment. Omitted is `0`, the inert setting: an unadjusted edit
    /// moves no stance. A moved pick alone is a legal edit — a
    /// content-identical new version. `pInterest` stays census-fixed at
    /// 1 for Publish, so it is no field.
    p_directed: Option<Dimension>,
}

/// A new Comment: one genesis Review — A leg to the target, terminal
/// leg minting the Comment (comment.md §1) — plus one Tag record per
/// declared topic. This slice offers the comment box on Posts and
/// Comments.
#[derive(InputObject)]
struct PrepareCommentInput {
    target: Uuid,
    content: String,
    license: LicenseInput,
    /// Enthusiasm and effort. Required: the server never fills a stance
    /// in — the UI pre-fills +0.1 on both visibly and sends what it shows.
    p_directed: Dimension,
    p_interest: Dimension,
    /// Topics declared at creation; same rules as on a Post.
    tags: Option<Vec<TagInput>>,
    /// Citations declared at creation; same rules as on a Post.
    references: Option<Vec<ReferenceInput>>,
    /// The gallery, in order — at most 4. A comment is text **plus**
    /// optional media, deliberately asymmetric to a post's exclusive-or:
    /// an answer is words first.
    attachments: Option<Vec<AttachmentInput>>,
    /// The author's own sensitive mark. A comment seals through the same
    /// seal a post does, so it carries the same switch.
    sensitive: Option<bool>,
    /// The optional public reason shown on the veil.
    sensitive_reason: Option<String>,
}

/// One standalone topic declaration on existing content — the gesture
/// that adds a topic after creation, and, at `(0,0)`, the one that
/// withdraws it. Tags are never edit fields: changing a post's topics is
/// its own priced act (post.md §3). A tag declares the author's in-flight
/// tags of the same content and topic as dependencies, so an earlier one
/// never lands after it.
#[derive(InputObject)]
struct PrepareTagInput {
    /// The content being tagged.
    target: Uuid,
    name: String,
    /// Relevance `r`. Required, as on `TagInput`. An un-tag signs both
    /// parameters at 0.
    p_directed: Dimension,
    /// Confidence `c`, census-bounded to `[0, 1]`. Required, as on
    /// `TagInput`.
    p_interest: Dimension,
}

impl PrepareTagInput {
    fn to_draft(&self) -> crate::topics::TagDraft {
        crate::topics::TagDraft {
            name: self.name.clone(),
            relevance: self.p_directed.0,
            confidence: self.p_interest.0,
        }
    }
}

/// One standalone citation on existing content — the gesture that adds a
/// quote, embed or mention after publishing, which post.md §3 and
/// comment.md §3 both promise ("alongside the Publish or later").
/// Citations are never edit fields: changing what a post cites is its own
/// priced act.
///
/// Citing is unconstrained by the artifact's ownership — anyone may hang
/// a citation off anyone's content — and the read side is what separates
/// the carrier author's own citations from third-party ones.
#[derive(InputObject)]
struct PrepareReferenceInput {
    /// The citing artifact — the post or comment the citation hangs off.
    artifact: Uuid,
    /// The cited node. An artifact cannot cite itself.
    target: Uuid,
    /// Effort `f`, the `pDirected` slot. Required, as on
    /// `ReferenceInput`.
    relevance: Dimension,
    /// Enthusiasm `e`, the `pInterest` slot. Required, as on
    /// `ReferenceInput`.
    support: Dimension,
}

impl PrepareReferenceInput {
    fn to_draft(&self) -> crate::references::ReferenceDraft {
        crate::references::ReferenceDraft {
            target: self.target,
            relevance: self.relevance.0,
            support: self.support.0,
        }
    }
}

/// Withdrawing one citation. Records are never deleted, and a Reference
/// is withdrawn by its author through netting — not the Tag rule beside
/// it, which is newest-wins at `(0,0)` only because a tag's confidence
/// cannot be netted. Both citation parameters are signed, so a withdrawal
/// is the severance shape: counter-records until the bundle reaches
/// `(0, 0)`.
///
/// A count read earlier can differ from the batch prepared here — the
/// bundle may have moved in between (another device's act staging or
/// landing). The prepared `writes` are the truth; a client whose shown
/// count differs re-states it before signing. A bundle that netted to
/// `(0, 0)` meanwhile refuses at `target`. Every counter-record declares
/// the in-flight records it nets as dependencies, so the walk-back of a
/// citation that never lands never lands either.
#[derive(InputObject)]
struct PrepareReferenceWithdrawalInput {
    /// The citing artifact the citation hangs off.
    artifact: Uuid,
    /// The cited node whose bundle is netted away.
    target: Uuid,
}

/// A Comment edit: the complete new body (comment.md §4).
#[derive(InputObject)]
struct PrepareCommentEditInput {
    id: Uuid,
    content: String,
    /// The gallery the edit leaves standing — complete, not a delta.
    attachments: Option<Vec<AttachmentInput>>,
    /// The self-mark the edit leaves standing, complete like the body.
    sensitive: Option<bool>,
    /// The reason the edit leaves standing.
    sensitive_reason: Option<String>,
}

/// A profile update's field set — omitted = untouched, explicit null =
/// cleared, a value = replaced (api-spec.md "Content authoring"). The
/// display name refuses the clear; the handle is L2 account state, not
/// profile payload — see changeHandle.
#[derive(InputObject)]
struct PrepareProfileUpdateInput {
    display_name: async_graphql::MaybeUndefined<String>,
    bio: async_graphql::MaybeUndefined<String>,
    website_url: async_graphql::MaybeUndefined<String>,
    /// The avatar — the profile's one image, an asset this account
    /// uploaded. Explicit null clears it back to the monogram, which is
    /// the designed placeholder rather than a gap.
    avatar_media_id: async_graphql::MaybeUndefined<Uuid>,
}

/// Uploads one asset. Bytes and nothing authored: a description and a
/// video's cover both ride `AttachmentInput` at prepare, so a picture can
/// upload the moment it is picked and be described — or made a clip's
/// poster — any time before signing; nothing gates on the other. Aspect
/// ratio and duration are derived from the bytes.
///
/// `actAs` is not here: a Collective is the only non-user actor there is
/// and Collectives arrive with slice 5, so the uploader is the viewer.
#[derive(InputObject)]
struct UploadMediaInput {
    file: Upload,
    /// The parent the asset is headed for. A comment carries half a
    /// post's video, so a clip is sized, re-encoded and validated for
    /// this destination's cap. POST when omitted.
    #[graphql(default_with = "MediaScale::Post")]
    scale: MediaScale,
}

/// The parent an upload is headed for, whose cap the asset is sized for.
///
/// Only a video's cap differs between the two — a comment carries half a
/// post's — so the destination decides how large a clip may arrive,
/// whether it is within the served target, the rate a re-encode plans
/// for, and what the rendition is validated against. A picture's cap is
/// the same at either. An asset uploaded for one parent can still be
/// attached to the other; the parent's own cap applies again at prepare.
#[derive(async_graphql::Enum, Copy, Clone, Eq, PartialEq)]
enum MediaScale {
    Post,
    Comment,
}

impl From<MediaScale> for media::GalleryKind {
    fn from(scale: MediaScale) -> Self {
        match scale {
            MediaScale::Post => Self::Post,
            MediaScale::Comment => Self::Comment,
        }
    }
}

/// The asset, or the refusal that explains what was wrong with the file.
#[derive(SimpleObject)]
struct UploadMediaPayload {
    media: Option<MediaAttachmentType>,
    user_errors: Vec<UserError>,
}

impl UploadMediaPayload {
    fn refused(error: UserError) -> Self {
        Self {
            media: None,
            user_errors: vec![error],
        }
    }
}

/// What a client is about to send, so an upload that could never be
/// accepted is refused before it costs anyone a megabyte.
///
/// It is never evidence about the bytes. The sniff at completion decides
/// what the file is and which cap it answers to — this only picks the cap
/// the early refusal uses.
#[derive(async_graphql::Enum, Copy, Clone, Eq, PartialEq)]
enum MediaUploadKind {
    Still,
    Video,
}

impl From<MediaUploadKind> for resumable::DeclaredKind {
    fn from(kind: MediaUploadKind) -> Self {
        match kind {
            MediaUploadKind::Still => Self::Still,
            MediaUploadKind::Video => Self::Video,
        }
    }
}

/// Opens a resumable upload for a file too large to risk in one request.
#[derive(InputObject)]
struct BeginMediaUploadInput {
    /// How many bytes the client is about to send. It fixes the cut the
    /// server dictates below and buys an early refusal; it proves
    /// nothing, and a part that does not match the cut is refused.
    declared_bytes: i32,
    kind: MediaUploadKind,
    /// The parent the upload is headed for, as on `uploadMedia`: the early
    /// refusal and the processing at completion both use its cap. POST
    /// when omitted.
    #[graphql(default_with = "MediaScale::Post")]
    scale: MediaScale,
}

/// The cut the server dictated, and how long the client has to send it.
#[derive(SimpleObject)]
struct MediaUploadSession {
    /// Names the session on every part request and at completion.
    id: Uuid,
    /// How large each part must be — every part but the last exactly,
    /// the last one whatever remains. The server dictates it because
    /// getting it wrong is only discovered at assembly.
    part_size_bytes: i32,
    part_count: i32,
    /// After this the server collects the upload and its parts. A client
    /// that has not finished by then starts over.
    expires_at: DateTime<Utc>,
}

#[derive(SimpleObject)]
struct BeginMediaUploadPayload {
    upload: Option<MediaUploadSession>,
    user_errors: Vec<UserError>,
}

/// Assembles a resumable upload into an asset.
#[derive(InputObject)]
struct CompleteMediaUploadInput {
    upload_id: Uuid,
}

/// Gives up on an upload and releases its parts.
#[derive(InputObject)]
struct AbortMediaUploadInput {
    upload_id: Uuid,
}

#[derive(SimpleObject)]
struct AbortMediaUploadPayload {
    aborted: bool,
    user_errors: Vec<UserError>,
}

/// A session refusal as a field error.
///
/// Refused bytes report on `uploadId` rather than on `file`: the message
/// is the one a single-shot upload would give, but the input has no
/// `file` field to hang it on, and a path that names nothing in the
/// input is worse than one that names the upload it was about.
fn session_refusal(operation: &'static str, e: resumable::SessionError) -> UserError {
    match e {
        resumable::SessionError::NotFound => UserError::at(
            ErrorCode::NotFound,
            "no such upload session",
            vec!["uploadId".into()],
        ),
        resumable::SessionError::BadInput(e) => {
            UserError::at(ErrorCode::BadInput, e.message, e.path)
        }
        resumable::SessionError::Refused(e) => {
            UserError::at(ErrorCode::BadInput, e.to_string(), vec!["uploadId".into()])
        }
        resumable::SessionError::Internal(e) => internal(operation, e),
    }
}

/// A prepared content write: the staged batch plus `node` — the L2 id the
/// envelope binds to the minted node, and the id the content reads serve
/// once the record lands. `writes` carries the minting record first, then
/// one Tag record per declared topic and one Reference record per declared
/// citation, each its own priced act. A gallery adds none: attaching
/// media mints nothing, so a twenty-photo post is still one Publish.
/// Null when `userErrors` is non-empty.
#[derive(SimpleObject)]
struct PrepareContentPayload {
    node: Option<Uuid>,
    writes: Option<Vec<PreparedWrite>>,
    user_errors: Vec<UserError>,
}

impl PrepareContentPayload {
    fn ok(prepared: crate::content::PreparedContent) -> Self {
        Self {
            node: Some(prepared.node),
            writes: Some(
                prepared
                    .writes
                    .into_iter()
                    .map(PreparedWrite::from_prepared)
                    .collect(),
            ),
            user_errors: vec![],
        }
    }

    /// An applicant's post, carried with their application: the same batch,
    /// every write marked carried — nothing for the device to sign now.
    fn carried(prepared: crate::content::PreparedContent) -> Self {
        Self {
            node: Some(prepared.node),
            writes: Some(
                prepared
                    .writes
                    .into_iter()
                    .map(PreparedWrite::carried_write)
                    .collect(),
            ),
            user_errors: vec![],
        }
    }

    fn refused(errors: Vec<UserError>) -> Self {
        Self {
            node: None,
            writes: None,
            user_errors: errors,
        }
    }

    fn from_error(operation: &'static str, e: crate::content::ContentError) -> Self {
        use crate::content::ContentError;
        Self::refused(vec![match e {
            ContentError::BadInput { field, message } => {
                UserError::at(ErrorCode::BadInput, message, vec![field.to_string()])
            }
            ContentError::NotFound => UserError::new(ErrorCode::NotFound, "content not found"),
            ContentError::NotCreator => UserError::new(
                ErrorCode::Forbidden,
                "only the creator's edits win the fold",
            ),
            ContentError::Tags(e) => UserError::at(ErrorCode::BadInput, e.message, e.path),
            ContentError::References(e) => UserError::at(ErrorCode::BadInput, e.message, e.path),
            ContentError::Gallery(e) => UserError::at(ErrorCode::BadInput, e.message, e.path),
            ContentError::Prepare(e) => {
                UserError::from_onboarding(operation, &OnboardingError::from(e), "")
            }
            e @ (ContentError::Reaped | ContentError::Internal(_)) => internal(operation, e),
        }])
    }
}

/// A profile-update field from the wire: undefined = untouched, null =
/// cleared, a value = replaced (user.md §4 — empty is a value).
fn edit_field(v: async_graphql::MaybeUndefined<String>) -> Option<String> {
    match v {
        async_graphql::MaybeUndefined::Undefined => None,
        async_graphql::MaybeUndefined::Null => Some(String::new()),
        async_graphql::MaybeUndefined::Value(s) => Some(s),
    }
}

/// A profile-update image slot from the wire. The same three values
/// [`edit_field`] carries, kept as a nested option instead of collapsing
/// the clear onto an empty value: a picture has no empty string to borrow.
fn image_field(v: async_graphql::MaybeUndefined<Uuid>) -> Option<Option<Uuid>> {
    match v {
        async_graphql::MaybeUndefined::Undefined => None,
        async_graphql::MaybeUndefined::Null => Some(None),
        async_graphql::MaybeUndefined::Value(id) => Some(Some(id)),
    }
}

#[derive(InputObject)]
struct LogInInput {
    email: String,
    password: String,
    device_label: Option<String>,
}

#[derive(SimpleObject)]
struct LogInPayload {
    /// Null with an INVALID_CREDENTIALS userError when the email /
    /// password pair did not match.
    auth: Option<AuthSession>,
    /// The pending refresh-token-reuse security event (auth.md "Reuse
    /// detection"), delivered exactly once: set to the detection time
    /// on the first successful login after a reuse-detected revocation,
    /// null otherwise and on every refusal.
    reuse_detected_at: Option<DateTime<Utc>>,
    user_errors: Vec<UserError>,
}

#[derive(InputObject)]
struct RefreshSessionInput {
    refresh_token: String,
}

#[derive(SimpleObject)]
struct RefreshPayload {
    /// A rotated session; null with a REFRESH_TOKEN_INVALID userError
    /// when the token is invalid, expired, or revoked. A just-rotated
    /// token's replay inside the grace window returns the same
    /// successor; outside it, reuse detection revokes every session.
    auth: Option<AuthSession>,
    user_errors: Vec<UserError>,
}

#[derive(InputObject)]
struct RevokeSessionInput {
    /// The session to revoke; the current one if omitted.
    session: Option<Uuid>,
}

#[derive(SimpleObject)]
struct RevokeSessionPayload {
    /// The revoked session, in its terminal state.
    session: Option<Session>,
    user_errors: Vec<UserError>,
}

#[derive(SimpleObject)]
struct RevokeSessionsPayload {
    revoked_count: Option<i32>,
    user_errors: Vec<UserError>,
}

#[derive(InputObject)]
struct RequestPasswordResetInput {
    email: String,
}

/// Always succeeds, to avoid revealing whether an account exists — a
/// silent verb, no `userErrors`.
#[derive(SimpleObject)]
struct RequestPasswordResetPayload {
    ok: bool,
}

#[derive(InputObject)]
struct ConfirmPasswordResetInput {
    reset_token: String,
    new_password: String,
}

#[derive(SimpleObject)]
struct ConfirmPasswordResetPayload {
    ok: Option<bool>,
    user_errors: Vec<UserError>,
}

#[derive(InputObject)]
struct ChangePasswordInput {
    current_password: String,
    new_password: String,
}

#[derive(SimpleObject)]
struct ChangePasswordPayload {
    ok: Option<bool>,
    user_errors: Vec<UserError>,
}

#[derive(InputObject)]
struct RequestEmailChangeInput {
    new_email: String,
    current_password: String,
}

/// The change just opened. A new address already registered to another
/// account reads exactly like success.
#[derive(SimpleObject)]
struct RequestEmailChangePayload {
    pending_email_change: Option<PendingEmailChange>,
    user_errors: Vec<UserError>,
}

#[derive(InputObject)]
struct ConfirmEmailChangeInput {
    /// Either side's proof: the code mailed to the current (original)
    /// address, or the token from the new address's verification link.
    /// The change applies only once both sides have been confirmed.
    code: String,
}

/// `user` carries `email` and `pendingEmailChange`, so the client reads
/// which side remains.
#[derive(SimpleObject)]
struct ConfirmEmailChangePayload {
    user: Option<User>,
    user_errors: Vec<UserError>,
}

/// The pending change after its owed sides went out again.
#[derive(SimpleObject)]
struct ResendEmailChangePayload {
    pending_email_change: Option<PendingEmailChange>,
    user_errors: Vec<UserError>,
}

/// The account after the cancel — its address unchanged and no change
/// pending.
#[derive(SimpleObject)]
struct CancelEmailChangePayload {
    user: Option<User>,
    user_errors: Vec<UserError>,
}

#[derive(InputObject)]
struct ChangeHandleInput {
    handle: String,
}

#[derive(SimpleObject)]
struct ChangeHandlePayload {
    user: Option<User>,
    user_errors: Vec<UserError>,
}

#[derive(SimpleObject)]
struct DismissVouchBackPayload {
    user: Option<User>,
    user_errors: Vec<UserError>,
}

/// The Terms version the viewer accepts, named by its number, so a page
/// left open never accepts a version its text does not show.
#[derive(InputObject)]
struct AcceptTermsInput {
    /// `LegalVersion.version` of the Terms text shown.
    version: i32,
}

/// The viewer's account after the acceptance, for re-reading
/// `termsToAccept`; null when refused.
#[derive(SimpleObject)]
struct AcceptTermsPayload {
    user: Option<User>,
    user_errors: Vec<UserError>,
}

/// A preference write. Every field is optional in the GraphQL sense: an
/// absent field is left as it is; an explicit null restores its default.
#[derive(InputObject)]
struct SetPreferencesInput {
    /// 0 (show everything) to 10 (strictest); null restores the default.
    /// MVP reads it as one threshold: 0 unveils sensitive content wherever
    /// the account reads (Settings' Always unveil sensitive content); null
    /// or 1–10 keeps the veil. The 0–10 gradient is post-MVP.
    content_filtering_severity_level: async_graphql::MaybeUndefined<i32>,
    /// The license new posts start from; null restores public domain
    /// (0/0). Both axes take the same three readings the composer
    /// publishes — 0, 0.5 and 1.
    default_license: async_graphql::MaybeUndefined<LicenseInput>,
    /// Whether the account has seen the intro; null restores false.
    has_seen_onboarding: async_graphql::MaybeUndefined<bool>,
}

#[derive(SimpleObject)]
struct SetPreferencesPayload {
    preferences: Option<UserPreferences>,
    user_errors: Vec<UserError>,
}

/// The three readings a license axis takes in the composer, and so in the
/// default it starts from.
const LICENSE_READINGS: [f64; 3] = [0.0, 0.5, 1.0];

/// A license default on the three readings, or the field it fails on.
fn default_license_pair(license: &LicenseInput) -> Result<(f64, f64), &'static str> {
    let reading = |value: f64| LICENSE_READINGS.contains(&value);
    if !reading(license.attribution) {
        return Err("attribution");
    }
    if !reading(license.provenance) {
        return Err("provenance");
    }
    Ok((license.attribution, license.provenance))
}

#[derive(InputObject)]
struct UploadKeyBackupInput {
    /// The client-encrypted key-backup blob (base64) — ciphertext under
    /// the device-generated recovery code; the server stores what it
    /// cannot decrypt.
    blob: String,
    /// The challenge this upload spends (base64), from
    /// `createKeyBackupChallenge`.
    challenge: String,
    /// The actor key's signature (base64) over the challenge bound to
    /// these exact blob bytes.
    signature: String,
}

#[derive(SimpleObject)]
struct UploadKeyBackupPayload {
    ok: Option<bool>,
    user_errors: Vec<UserError>,
}

#[derive(SimpleObject)]
struct KeyBackupChallengePayload {
    /// The challenge to sign (base64); null with a refusal.
    challenge: Option<String>,
    expires_at: Option<DateTime<Utc>>,
    user_errors: Vec<UserError>,
}

/// The server half of a device lock (auth.md "Device lock"): a 32-byte
/// secret that encrypts one device's custody for this account while it is
/// signed out. Viewer-only; never on a refusal.
#[derive(SimpleObject)]
struct DeviceLock {
    /// The lock's name, held by the device; unguessable, so it doubles as
    /// the capability to discard it.
    id: Uuid,
    /// The secret (base64).
    secret: String,
}

#[derive(InputObject)]
struct SetBookmarkInput {
    node: Uuid,
    /// When the save took place; null means now. Undo passes the removed
    /// row's own `bookmarkedAt`, so the row returns to its place
    /// (SavedUndo). Never later than now: BAD_INPUT at ["bookmarkedAt"].
    bookmarked_at: Option<DateTime<Utc>>,
}

#[derive(SimpleObject)]
struct SetBookmarkPayload {
    bookmark: Option<crate::schema::types::BookmarkEdge>,
    user_errors: Vec<UserError>,
}

#[derive(InputObject)]
struct RemoveBookmarkInput {
    node: Uuid,
}

#[derive(SimpleObject)]
struct RemoveBookmarkPayload {
    ok: Option<bool>,
    user_errors: Vec<UserError>,
}

#[derive(InputObject)]
struct HideActorInput {
    actor: Uuid,
    /// Restores an earlier hiding's moment — the Undo of an unhide puts the
    /// row back where it stood. Null means now; a moment after now is
    /// BAD_INPUT.
    hidden_at: Option<DateTime<Utc>>,
}

#[derive(SimpleObject)]
struct HideActorPayload {
    hidden: Option<crate::schema::types::HiddenActorEdge>,
    user_errors: Vec<UserError>,
}

#[derive(InputObject)]
struct UnhideActorInput {
    actor: Uuid,
}

#[derive(SimpleObject)]
struct UnhideActorPayload {
    ok: Option<bool>,
    user_errors: Vec<UserError>,
}

#[derive(InputObject)]
struct MarkSeenInput {
    /// The nodes the viewer has seen, in the order they were seen.
    nodes: Vec<Uuid>,
}

/// `ok` is null exactly when a userError refused the batch, which then
/// wrote nothing.
#[derive(SimpleObject)]
struct MarkSeenPayload {
    ok: Option<bool>,
    user_errors: Vec<UserError>,
}

#[derive(InputObject)]
struct SendReportInput {
    /// The reported node: a post, a comment, or a person's profile —
    /// never the reporter's own.
    target: Uuid,
}

#[derive(SimpleObject)]
struct SendReportPayload {
    /// When the report was sent; null when it was refused.
    reported_at: Option<DateTime<Utc>>,
    user_errors: Vec<UserError>,
}

/// Remove the payload of a record the viewer authored — the per-content
/// self-service erasure path (erasure.md §1).
#[derive(InputObject)]
struct RemoveContentInput {
    /// A post's or comment's record — `genesisRecordId` names the node's
    /// own; an edit's record names that version.
    record: RecordId,
    /// Also remove every record in the target's revision chain — the
    /// whole post or comment history, every earlier version's words
    /// included. Defaults to false (the single record only); the product's
    /// Remove sends true.
    include_revisions: Option<bool>,
}

#[derive(SimpleObject)]
struct RemoveContentPayload {
    /// The removed records that have landed, now payloadState: REDUCED. An
    /// act still in flight has no record yet; it lands REDUCED.
    records: Vec<Record>,
    user_errors: Vec<UserError>,
}

impl RemoveContentPayload {
    fn refused(error: UserError) -> Self {
        Self {
            records: vec![],
            user_errors: vec![error],
        }
    }
}

#[derive(SimpleObject)]
struct IssueDeviceLockPayload {
    lock: Option<DeviceLock>,
    user_errors: Vec<UserError>,
}

#[derive(InputObject)]
struct ReleaseDeviceLockInput {
    lock: Uuid,
    /// The account's current password, re-verified against the stored
    /// hash.
    password: String,
}

#[derive(SimpleObject)]
struct ReleaseDeviceLockPayload {
    /// The lock's secret (base64); null with a refusal.
    secret: Option<String>,
    user_errors: Vec<UserError>,
}

#[derive(InputObject)]
struct DiscardDeviceLockInput {
    lock: Uuid,
}

#[derive(SimpleObject)]
struct DiscardDeviceLockPayload {
    ok: Option<bool>,
    user_errors: Vec<UserError>,
}

#[derive(InputObject)]
struct RequestAccountDeletionInput {
    /// Opt into content-level redaction; identity-only when absent or
    /// false.
    include_content: Option<bool>,
}

#[derive(InputObject)]
struct ConfirmAccountDeletionInput {
    deletion_token: String,
    /// Opt into content-level redaction at or after confirmation. The
    /// election is opt-in only: true upgrades an identity-only request,
    /// including on a re-call inside the grace; null and false never
    /// downgrade and leave the standing choice unchanged.
    include_content: Option<bool>,
}

/// The result of request, confirm and cancel. accountDeletion is the
/// confirmed deletion; null after a request (nothing is confirmed until
/// the link is opened) and after a cancel.
#[derive(SimpleObject)]
struct AccountDeletionPayload {
    account_deletion: Option<AccountDeletion>,
    user_errors: Vec<UserError>,
}

impl AccountDeletionPayload {
    fn standing(deletion: Option<store::AccountDeletion>) -> Self {
        Self {
            account_deletion: deletion.and_then(AccountDeletion::from_store),
            user_errors: vec![],
        }
    }
}

#[derive(SimpleObject)]
struct DeleteApplicantAccountPayload {
    ok: Option<bool>,
    user_errors: Vec<UserError>,
}

/// Issue a time-gated invite link. It carries no stance values — the
/// inviter picks those at approval, the priced act. expiresAt must lie in
/// the future and has no floor: it bounds registration through the link
/// and nothing else, so an account registered through it keeps its full
/// 7-day verification window and its application waits with no timer
/// (auth.md "Expiry").
#[derive(InputObject)]
struct CreateInviteLinkInput {
    expires_at: DateTime<Utc>,
    /// One applicant slot when true; many applicants otherwise. Defaults
    /// to single-use.
    single_use: Option<bool>,
}

#[derive(SimpleObject)]
struct CreateInviteLinkPayload {
    /// Its id is the shareable capability.
    invite_link: Option<InviteLink>,
    user_errors: Vec<UserError>,
}

#[derive(InputObject)]
struct RevokeInviteLinkInput {
    invite_link: Uuid,
}

#[derive(SimpleObject)]
struct RevokeInviteLinkPayload {
    invite_link: Option<InviteLink>,
    user_errors: Vec<UserError>,
}

#[derive(InputObject)]
struct PrepareStanceInput {
    /// The passive node the stance points at. The target selects the
    /// family: Affinity toward a Type, Opinion toward everything else —
    /// toward a Profile it is the interpersonal stance (and the
    /// reciprocation gesture completing the CoGra-join mutual pair).
    /// Exactly one of `target` and `topicName`.
    target: Option<Uuid>,
    /// A topic by name, for the follow gesture. A Type is anchored
    /// vacuously and its id derives one-way from its name, so a topic
    /// nobody has tagged yet has no id to look up — and is followable
    /// anyway. Naming it here registers the name, as any record that
    /// references it does.
    topic_name: Option<String>,
    /// Written as picked — one new edge carrying exactly these values.
    /// The bundle is a read-side fold (`viewerStance`); severance is its
    /// own gesture, not a value these fields reach.
    p_directed: Dimension,
    p_interest: Dimension,
}

#[derive(InputObject)]
struct PrepareSeveranceInput {
    /// The node to sever the acting identity's bundle toward. Exactly
    /// one of `target` and `topicName`.
    target: Option<Uuid>,
    /// A topic by name — unfollowing is severance toward the Type.
    topic_name: Option<String>,
}

#[derive(InputObject)]
struct ProposalSignatureInput {
    staged_write_id: Uuid,
    /// The pre-commitment blob (base64): the device's content nonce, its
    /// dependency nonce and the pre-commitment signature, produced with the
    /// actor's device-held key. The API carries the content nonce beside
    /// the payload and never sends it to Layer 1.
    signature: String,
}

#[derive(InputObject)]
struct SubmitProposalsInput {
    proposals: Vec<ProposalSignatureInput>,
}

#[derive(SimpleObject)]
struct SubmitProposalsPayload {
    /// Already AWAITING_APPROVAL with the verified act included when the
    /// seal returned synchronously; otherwise observe via `stagedWrite`.
    staged_writes: Option<Vec<StagedWriteType>>,
    user_errors: Vec<UserError>,
}

#[derive(InputObject)]
struct ApprovalSignatureInput {
    staged_write_id: Uuid,
    /// The approval-witness signature over the exact verified act,
    /// host-added commitments included (base64).
    signature: String,
}

#[derive(InputObject)]
struct ApproveActsInput {
    approvals: Vec<ApprovalSignatureInput>,
}

#[derive(SimpleObject)]
struct ApproveActsPayload {
    /// Landing stays asynchronous; observe via `stagedWrite`.
    staged_writes: Option<Vec<StagedWriteType>>,
    user_errors: Vec<UserError>,
}

/// The mutation root.
pub struct Mutation;

#[Object]
impl Mutation {
    /// Register through an invite link: creates the account — the actor
    /// row (no key yet) and its credentials, in the applicant state —
    /// records the application against the link, the account's acceptance
    /// of the Terms version in force and that the age check passed, sends
    /// the verification email, and returns an ordinary session.
    /// Rate-limited per IP and per invite link (auth.md "Rate limiting").
    async fn register(
        &self,
        ctx: &Context<'_>,
        input: RegisterInput,
    ) -> async_graphql::Result<RegisterPayload> {
        let pool = ctx.data::<PgPool>()?;
        let auth_cfg = ctx.data::<AuthConfig>()?;
        let mailer = ctx.data::<Arc<dyn Mailer>>()?;
        let web_origin = ctx.data::<WebOrigin>()?;
        let limits = ctx.data::<RateLimitConfig>()?;
        let corpus = ctx.data::<Arc<dyn BreachCorpus>>()?;
        guard_window(
            ctx,
            scope::REGISTER_IP,
            &request_ip(ctx)?,
            limits.register_ip,
        )
        .await?;
        guard_window(
            ctx,
            scope::REGISTER_LINK,
            &input.invite_link.to_string(),
            limits.register_link,
        )
        .await?;
        match onboarding::register(
            pool,
            auth_cfg,
            mailer.as_ref(),
            corpus.as_ref(),
            &web_origin.0,
            onboarding::RegistrationInput {
                invite_link: input.invite_link,
                handle: input.handle,
                email: input.email,
                password: input.password,
                device_label: input.device_label,
                date_of_birth: input.date_of_birth.map(Into::into),
            },
        )
        .await
        {
            Ok(registered) => Ok(RegisterPayload {
                auth: Some(AuthSession::from_issued(registered.session)),
                expires_at: Some(registered.expires_at),
                user_errors: vec![],
            }),
            Err(e) => Ok(RegisterPayload {
                auth: None,
                expires_at: None,
                user_errors: vec![UserError::from_onboarding("register", &e, "")],
            }),
        }
    }

    /// Proves the login channel. `ok` is false with a
    /// VERIFICATION_TOKEN_INVALID userError when the token is invalid or
    /// the account expired. On the unverified carve-out the token is the
    /// pending change's link: it moves the address and verifies in one
    /// step, or answers EMAIL_IN_USE when the address was taken meanwhile
    /// — pinned to no field, since the address came from the pending
    /// change, not this input. The link of a frozen account is a
    /// transport-tier ACCOUNT_FROZEN and proves nothing.
    async fn verify_email(
        &self,
        ctx: &Context<'_>,
        input: VerifyEmailInput,
    ) -> async_graphql::Result<VerifyEmailPayload> {
        let pool = ctx.data::<PgPool>()?;
        let limits = ctx.data::<RateLimitConfig>()?;
        guard_window(ctx, scope::CONFIRM_IP, &request_ip(ctx)?, limits.confirm_ip).await?;
        let link = auth::hash_of(&input.verification_token);
        refuse_frozen(freeze::of_verification_link(pool, &link).await?)?;
        match onboarding::verify_email(pool, &input.verification_token).await {
            Ok(()) => Ok(VerifyEmailPayload {
                ok: true,
                user_errors: vec![],
            }),
            Err(OnboardingError::EmailInUse) => Ok(VerifyEmailPayload {
                ok: false,
                user_errors: vec![UserError::new(
                    ErrorCode::EmailInUse,
                    "the new address is already registered to another account",
                )],
            }),
            Err(e) => Ok(VerifyEmailPayload {
                ok: false,
                user_errors: vec![UserError::from_onboarding("verifyEmail", &e, "")],
            }),
        }
    }

    /// Attaches the device-minted actor identity to the viewer's account
    /// — the key ceremony's server half. Replaceable until the address is
    /// funded; FORBIDDEN once the admission burn has bound it. An address
    /// binds at most one account: a key already bound to a different
    /// account refuses with an ACTOR_KEY_IN_USE userError.
    async fn attach_actor_key(
        &self,
        ctx: &Context<'_>,
        input: AttachActorKeyInput,
    ) -> async_graphql::Result<AttachActorKeyPayload> {
        let v = viewer(ctx)?;
        let pool = ctx.data::<PgPool>()?;
        let actor_pubkey = match decode_b64("actorPubkey", &input.actor_pubkey) {
            Ok(b) => b,
            Err(e) => {
                return Ok(AttachActorKeyPayload {
                    user: None,
                    user_errors: vec![e],
                });
            }
        };
        match onboarding::attach_actor_key(pool, v.user_id, actor_pubkey, input.realization_address)
            .await
        {
            Ok(()) => Ok(AttachActorKeyPayload {
                user: store::actor_identity(pool, v.user_id)
                    .await?
                    .map(|identity| User::from_viewer(identity, v)),
                user_errors: vec![],
            }),
            Err(OnboardingError::Forbidden) => Err(forbidden()),
            Err(e) => Ok(AttachActorKeyPayload {
                user: None,
                user_errors: vec![UserError::from_onboarding("attachActorKey", &e, "")],
            }),
        }
    }

    /// Always succeeds, to avoid revealing whether an application
    /// exists. The resend rate limit, per submitted address (auth.md "Rate
    /// limiting"), trips silently for the same reason: a visible refusal
    /// would leak exactly what the verb is built to hide. A frozen
    /// account is sent nothing, as silently.
    async fn resend_verification_email(
        &self,
        ctx: &Context<'_>,
        input: ResendVerificationEmailInput,
    ) -> async_graphql::Result<ResendVerificationEmailPayload> {
        let pool = ctx.data::<PgPool>()?;
        let mailer = ctx.data::<Arc<dyn Mailer>>()?;
        let web_origin = ctx.data::<WebOrigin>()?;
        let limits = ctx.data::<RateLimitConfig>()?;
        if let Ok(email) = auth::normalize_email(&input.email)
            && !ratelimit::within(pool, scope::RESEND_EMAIL, &email, limits.resend_email).await?
        {
            return Ok(ResendVerificationEmailPayload { ok: true });
        }
        if let Err(e) =
            onboarding::resend_verification(pool, mailer.as_ref(), &web_origin.0, &input.email)
                .await
        {
            tracing::error!(error = %e, "resend failed silently by design");
        }
        Ok(ResendVerificationEmailPayload { ok: true })
    }

    /// Take up an ask link: stage its applicant as an application in the
    /// caller's own approval queue — the ask direction's answer to
    /// register, and a deliberate call rather than a side effect of
    /// opening the link (auth.md "The ask link"). The account already
    /// exists, so this writes only the queue entry; approving it is the
    /// ordinary approveApplicants act, with the stance values chosen
    /// there, and the entry waits with no timer. ASK_LINK_UNUSABLE when
    /// the id is unknown, the applicant's account deletion has executed,
    /// the applicant has already landed, or an
    /// application of theirs already waits in the caller's own queue — or
    /// sits there approved, the caller's vouch still in flight; a live
    /// application in another member's queue never refuses (several
    /// members may be asked at once). The client names the case by
    /// re-reading askLinkCheck, whose reason carries it.
    async fn stage_applicant(
        &self,
        ctx: &Context<'_>,
        input: StageApplicantInput,
    ) -> async_graphql::Result<StageApplicantPayload> {
        let v = member_viewer(ctx).await?;
        let pool = ctx.data::<PgPool>()?;
        match onboarding::stage_applicant(pool, v.user_id, input.ask_link).await {
            Ok(application) => Ok(StageApplicantPayload {
                application: Some(Application(application)),
                user_errors: vec![],
            }),
            Err(e) => Ok(StageApplicantPayload {
                application: None,
                user_errors: vec![UserError::from_onboarding("stageApplicant", &e, "")],
            }),
        }
    }

    /// Approve staged applicants — the inviter's deliberate, priced act:
    /// per applicant or in batch, each carrying the stance values the
    /// inviter picks for it. Requests the address's funding burn — at most
    /// once per address, however approvals and retries race — and stages
    /// the Registration backend-side, and returns the inviter's own Opinion
    /// records to sign — the vouch is the inviter's signature, not a
    /// server write. The account lands when its own Registration and the
    /// first vouch-Opinion on any of its paths have both confirmed; a vouch
    /// that never lands lapses and its path waits again. Requires an
    /// approvable application: email verified and key attached; an
    /// already-approved, rejected, or foreign-queue application, one
    /// whose applicant already landed, or one whose applicant's account
    /// deletion executed (`no longer approvable`, refused before anything
    /// is charged, funded or staged), refuses with BAD_INPUT pinned to
    /// its entry.
    async fn approve_applicants(
        &self,
        ctx: &Context<'_>,
        input: ApproveApplicantsInput,
    ) -> async_graphql::Result<PreparePayload> {
        let v = member_viewer(ctx).await?;
        let pool = ctx.data::<PgPool>()?;
        let boundary = ctx.data::<StandInBoundary>()?;
        let cfg = ctx.data::<OnboardingConfig>()?;
        let limits = ctx.data::<RateLimitConfig>()?;
        if let Some(refusal) = past_the_longest_batch(input.approvals.len(), limits, "approvals") {
            return Ok(PreparePayload {
                writes: None,
                user_errors: vec![refusal],
            });
        }
        let approvals: Vec<onboarding::Approval> = input
            .approvals
            .iter()
            .map(|a| onboarding::Approval {
                application: a.application,
                p_d: a.p_directed.0,
                p_i: a.p_interest.0,
            })
            .collect();
        match onboarding::approve_applicants(
            pool,
            boundary,
            cfg,
            &limits.signing,
            v.user_id,
            &approvals,
        )
        .await
        {
            Ok(prepared) => Ok(PreparePayload {
                writes: Some(
                    prepared
                        .into_iter()
                        .map(PreparedWrite::from_prepared)
                        .collect(),
                ),
                user_errors: vec![],
            }),
            Err(errors) => Ok(PreparePayload {
                writes: None,
                user_errors: errors
                    .into_iter()
                    .map(|(i, e)| {
                        let mut err = UserError::from_onboarding("approveApplicants", &e, "");
                        let mut path = vec!["approvals".to_string()];
                        path.extend(i.map(|i| i.to_string()));
                        if let Some(inner) = err.field.take() {
                            path.extend(inner);
                        }
                        err.field = Some(path);
                        err
                    })
                    .collect(),
            }),
        }
    }

    /// Close a staged application without approving it — the approver's
    /// own gesture, never a side effect of revoking the link the applicant
    /// arrived through (auth.md "Rejection"). It closes this queue entry,
    /// not the person: the row is marked rejected, and the account keeps
    /// its login, its reads and its attached key. Nothing is deleted. One
    /// person at a time; closing a whole invite link's waiting queue in
    /// one gesture is rejectLinkApplications. An already-approved,
    /// already-rejected, or foreign-queue application refuses with
    /// BAD_INPUT pinned to `application`; an unknown and a foreign
    /// application read alike.
    async fn reject_application(
        &self,
        ctx: &Context<'_>,
        input: RejectApplicationInput,
    ) -> async_graphql::Result<RejectApplicationPayload> {
        let v = member_viewer(ctx).await?;
        let pool = ctx.data::<PgPool>()?;
        match onboarding::reject_application(pool, v.user_id, input.application).await {
            Ok(application) => Ok(RejectApplicationPayload {
                application: Some(Application(application)),
                user_errors: vec![],
            }),
            Err(e) => Ok(RejectApplicationPayload {
                application: None,
                user_errors: vec![UserError::from_onboarding("rejectApplication", &e, "")],
            }),
        }
    }

    /// Close every application waiting in the viewer's queue through one
    /// invite link (auth.md "Rejection"). Each entry closes as an
    /// ordinary rejection — marked rejected, the account keeping its
    /// login, its reads and its attached key, nothing deleted.
    /// Scoped to what is waiting: applications already approved or
    /// rejected are passed over rather than refusing the call. A revoked
    /// link still sweeps: revocation stops new staging and leaves the
    /// queue standing.
    async fn reject_link_applications(
        &self,
        ctx: &Context<'_>,
        input: RejectLinkApplicationsInput,
    ) -> async_graphql::Result<RejectLinkApplicationsPayload> {
        let v = member_viewer(ctx).await?;
        let pool = ctx.data::<PgPool>()?;
        let Some(closed) =
            store::reject_link_applications(pool, input.invite_link, v.user_id).await?
        else {
            return Ok(RejectLinkApplicationsPayload {
                rejected_count: None,
                invite_link: None,
                user_errors: vec![UserError::at(
                    ErrorCode::NotFound,
                    "no such invite link",
                    vec!["inviteLink".to_string()],
                )],
            });
        };
        Ok(RejectLinkApplicationsPayload {
            rejected_count: Some(i32::try_from(closed).unwrap_or(i32::MAX)),
            invite_link: store::invite_link(pool, input.invite_link)
                .await?
                .map(InviteLink),
            user_errors: vec![],
        })
    }

    /// A session from credentials; `auth` is null with an
    /// INVALID_CREDENTIALS userError when the email / password pair did
    /// not match.
    ///
    /// Two rate limits guard it in order — the per-IP window, then the
    /// per-email consecutive-failure backoff (auth.md "Rate limiting").
    /// A missing account still pays for a password hash, so it costs the
    /// same time a wrong password does and the timing tells nothing
    /// apart. Any pending reuse mark is taken and cleared only behind a
    /// verified password, so a refusal can never leak it.
    async fn log_in(
        &self,
        ctx: &Context<'_>,
        input: LogInInput,
    ) -> async_graphql::Result<LogInPayload> {
        let pool = ctx.data::<PgPool>()?;
        let auth_cfg = ctx.data::<AuthConfig>()?;
        let limits = ctx.data::<RateLimitConfig>()?;
        guard_window(ctx, scope::LOGIN_IP, &request_ip(ctx)?, limits.login_ip).await?;
        let refused = || {
            Ok(LogInPayload {
                auth: None,
                reuse_detected_at: None,
                user_errors: vec![UserError::new(
                    ErrorCode::InvalidCredentials,
                    "email / password pair did not match",
                )],
            })
        };
        let Ok(email) = auth::normalize_email(&input.email) else {
            return refused();
        };
        let device_label = match auth::checked_device_label(input.device_label.as_deref()) {
            Ok(label) => label,
            Err(m) => {
                return Ok(LogInPayload {
                    auth: None,
                    reuse_detected_at: None,
                    user_errors: vec![UserError::at(
                        ErrorCode::BadInput,
                        m,
                        vec!["deviceLabel".to_string()],
                    )],
                });
            }
        };
        if ratelimit::login_blocked(pool, &email).await?.is_some() {
            return Err(rate_limited());
        }
        let Some(credentials) = store::credentials_by_email(pool, &email).await? else {
            let _ = auth::verify_password(
                "$argon2id$v=19$m=19456,t=2,p=1$AAAAAAAAAAAAAAAAAAAAAA$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA",
                &input.password,
            );
            ratelimit::login_failed(pool, limits, &email).await?;
            return refused();
        };
        if !auth::verify_password(&credentials.password_hash, &input.password) {
            ratelimit::login_failed(pool, limits, &email).await?;
            return refused();
        }
        ratelimit::login_succeeded(pool, &email).await?;
        let reuse_detected_at = store::take_reuse_detected(pool, credentials.actor_id).await?;
        let issued = auth::issue_session(
            pool,
            auth_cfg,
            credentials.actor_id,
            device_label.as_deref(),
        )
        .await?;
        Ok(LogInPayload {
            auth: Some(AuthSession::from_issued(issued)),
            reuse_detected_at,
            user_errors: vec![],
        })
    }

    /// A rotated session; `auth` is null with a REFRESH_TOKEN_INVALID
    /// userError when the refresh token is invalid, expired, or
    /// revoked. A just-rotated token's replay inside the grace window
    /// returns the same successor; outside it, reuse detection revokes
    /// every session.
    async fn refresh_session(
        &self,
        ctx: &Context<'_>,
        input: RefreshSessionInput,
    ) -> async_graphql::Result<RefreshPayload> {
        let pool = ctx.data::<PgPool>()?;
        let auth_cfg = ctx.data::<AuthConfig>()?;
        match auth::refresh_session(pool, auth_cfg, &input.refresh_token).await {
            Ok(issued) => Ok(RefreshPayload {
                auth: Some(AuthSession::from_issued(issued)),
                user_errors: vec![],
            }),
            Err(RefreshError::Invalid) | Err(RefreshError::Reuse) => Ok(RefreshPayload {
                auth: None,
                user_errors: vec![UserError::new(
                    ErrorCode::RefreshTokenInvalid,
                    "refresh token invalid, expired, or reuse-detected",
                )],
            }),
            Err(e) => Ok(RefreshPayload {
                auth: None,
                user_errors: vec![internal("refreshSession", e)],
            }),
        }
    }

    /// Revoke one session (the current one if no id is given). Its access
    /// token is refused from its next request on, and its refresh token
    /// renews nothing.
    async fn revoke_session(
        &self,
        ctx: &Context<'_>,
        input: RevokeSessionInput,
    ) -> async_graphql::Result<RevokeSessionPayload> {
        let v = viewer(ctx)?;
        let pool = ctx.data::<PgPool>()?;
        let target = input.session.unwrap_or(v.session_id);
        let Some(revoked) = store::revoke_session(pool, target, v.user_id).await? else {
            return Ok(RevokeSessionPayload {
                session: None,
                user_errors: vec![UserError::at(
                    ErrorCode::NotFound,
                    "no such active session",
                    vec!["session".to_string()],
                )],
            });
        };
        Ok(RevokeSessionPayload {
            session: store::session(pool, revoked).await?.map(|row| Session {
                row,
                current_session: Some(v.session_id),
            }),
            user_errors: vec![],
        })
    }

    /// Revoke every session except the one making the request.
    async fn revoke_other_sessions(
        &self,
        ctx: &Context<'_>,
    ) -> async_graphql::Result<RevokeSessionsPayload> {
        let v = viewer(ctx)?;
        let pool = ctx.data::<PgPool>()?;
        let revoked =
            store::revoke_sessions(pool, v.user_id, Some(v.session_id), RevokedReason::Owner)
                .await?;
        Ok(RevokeSessionsPayload {
            revoked_count: Some(revoked as i32),
            user_errors: vec![],
        })
    }

    /// Always succeeds, to avoid revealing whether an account exists. If
    /// one does, a single-use reset link goes to its address (auth.md
    /// "Link URLs").
    ///
    /// The two rate limits differ accordingly (auth.md "Rate limiting"): the
    /// per-IP window refuses visibly, while the per-email one trips
    /// silently, returning the same `ok: true`.
    async fn request_password_reset(
        &self,
        ctx: &Context<'_>,
        input: RequestPasswordResetInput,
    ) -> async_graphql::Result<RequestPasswordResetPayload> {
        let pool = ctx.data::<PgPool>()?;
        let mailer = ctx.data::<Arc<dyn Mailer>>()?;
        let limits = ctx.data::<RateLimitConfig>()?;
        guard_window(ctx, scope::RESET_IP, &request_ip(ctx)?, limits.reset_ip).await?;
        if let Ok(email) = auth::normalize_email(&input.email)
            && ratelimit::within(pool, scope::RESET_EMAIL, &email, limits.reset_email).await?
            && let Some(credentials) = store::credentials_by_email(pool, &email).await?
            && credentials.email_verified_at.is_some()
        {
            let secret = auth::new_secret();
            store::create_password_reset(
                pool,
                Uuid::new_v4(),
                credentials.actor_id,
                &secret.hash,
                Utc::now() + Duration::minutes(PASSWORD_RESET_TTL_MINUTES),
            )
            .await?;
            let web_origin = ctx.data::<WebOrigin>()?;
            mailer
                .send(reset_mail(email, &web_origin.0, &secret.token))
                .await;
        }
        Ok(RequestPasswordResetPayload { ok: true })
    }

    /// Rotates the password and revokes every session — a reset is a
    /// security event.
    async fn confirm_password_reset(
        &self,
        ctx: &Context<'_>,
        input: ConfirmPasswordResetInput,
    ) -> async_graphql::Result<ConfirmPasswordResetPayload> {
        let pool = ctx.data::<PgPool>()?;
        let limits = ctx.data::<RateLimitConfig>()?;
        let corpus = ctx.data::<Arc<dyn BreachCorpus>>()?;
        guard_window(ctx, scope::CONFIRM_IP, &request_ip(ctx)?, limits.confirm_ip).await?;
        if let Err(m) = auth::validate_new_password(corpus.as_ref(), &input.new_password).await {
            return Ok(ConfirmPasswordResetPayload {
                ok: None,
                user_errors: vec![UserError::at(
                    ErrorCode::WeakPassword,
                    m,
                    vec!["newPassword".to_string()],
                )],
            });
        }
        let dead_link = || {
            Ok(ConfirmPasswordResetPayload {
                ok: None,
                user_errors: vec![UserError::at(
                    ErrorCode::ResetTokenInvalid,
                    "reset token invalid, expired, or used",
                    vec!["resetToken".to_string()],
                )],
            })
        };
        let token_hash = auth::hash_of(&input.reset_token);
        if !store::password_reset_live(pool, &token_hash).await? {
            return dead_link();
        }
        let hash = auth::hash_password(&input.new_password)?;
        if !store::reset_password(pool, &token_hash, &hash).await? {
            return dead_link();
        }
        Ok(ConfirmPasswordResetPayload {
            ok: Some(true),
            user_errors: vec![],
        })
    }

    /// Re-verifies the current password, rotates the hash, and revokes
    /// the account's other sessions. The re-proof spends the account's
    /// re-authentication rate limit, shared with every verb that re-proves
    /// the password in a live session: a run of wrong ones backs off as
    /// a visible RATE_LIMITED, and a right one ends the run.
    async fn change_password(
        &self,
        ctx: &Context<'_>,
        input: ChangePasswordInput,
    ) -> async_graphql::Result<ChangePasswordPayload> {
        let v = viewer(ctx)?;
        let pool = ctx.data::<PgPool>()?;
        let limits = ctx.data::<RateLimitConfig>()?;
        let Some(credentials) = store::credentials_by_actor(pool, v.user_id).await? else {
            return Err(unauthenticated());
        };
        if !reauthenticate(
            pool,
            limits,
            v.user_id,
            &credentials,
            &input.current_password,
        )
        .await?
        {
            return Ok(ChangePasswordPayload {
                ok: None,
                user_errors: vec![UserError::at(
                    ErrorCode::InvalidCredentials,
                    "current password did not match",
                    vec!["currentPassword".to_string()],
                )],
            });
        }
        let corpus = ctx.data::<Arc<dyn BreachCorpus>>()?;
        if let Err(m) = auth::validate_new_password(corpus.as_ref(), &input.new_password).await {
            return Ok(ChangePasswordPayload {
                ok: None,
                user_errors: vec![UserError::at(
                    ErrorCode::WeakPassword,
                    m,
                    vec!["newPassword".to_string()],
                )],
            });
        }
        let hash = auth::hash_password(&input.new_password)?;
        store::change_password(pool, v.user_id, v.session_id, &hash).await?;
        Ok(ChangePasswordPayload {
            ok: Some(true),
            user_errors: vec![],
        })
    }

    /// Re-authenticates with the current password, then opens the change
    /// (auth.md "Email change"): a 6-digit code to the current address
    /// and a link to the new one — or, on an unverified account, the
    /// account's verification link to the new address alone. A new
    /// request supersedes a pending one. A new address already
    /// registered to another account reads exactly like success; a wrong
    /// password is INVALID_CREDENTIALS, which leaks nothing to a caller
    /// already signed in. The re-proof spends the account's
    /// re-authentication rate limit, the one changePassword shares. Spends
    /// the account's mail rate limit: a spent one answers RATE_LIMITED
    /// and nothing is mailed or recorded.
    async fn request_email_change(
        &self,
        ctx: &Context<'_>,
        input: RequestEmailChangeInput,
    ) -> async_graphql::Result<RequestEmailChangePayload> {
        let v = viewer(ctx)?;
        let pool = ctx.data::<PgPool>()?;
        let mailer = ctx.data::<Arc<dyn Mailer>>()?;
        let web_origin = ctx.data::<WebOrigin>()?;
        let limits = ctx.data::<RateLimitConfig>()?;
        let Some(credentials) = store::credentials_by_actor(pool, v.user_id).await? else {
            return Err(unauthenticated());
        };
        let refuse = |error: UserError| RequestEmailChangePayload {
            pending_email_change: None,
            user_errors: vec![error],
        };
        if !reauthenticate(
            pool,
            limits,
            v.user_id,
            &credentials,
            &input.current_password,
        )
        .await?
        {
            return Ok(refuse(UserError::at(
                ErrorCode::InvalidCredentials,
                "current password did not match",
                vec!["currentPassword".to_string()],
            )));
        }
        let new_email = match auth::normalize_email(&input.new_email) {
            Ok(email) => email,
            Err(m) => {
                return Ok(refuse(UserError::at(
                    ErrorCode::BadInput,
                    m,
                    vec!["newEmail".to_string()],
                )));
            }
        };
        if !ratelimit::spend_account_window(
            pool,
            scope::EMAIL_CHANGE_REQUEST_ACCOUNT,
            v.user_id,
            limits.email_change_request_account,
        )
        .await?
        {
            return Err(rate_limited());
        }
        let code = auth::new_code();
        let link = auth::new_secret();
        let requires_code = store::open_email_change(
            pool,
            Uuid::new_v4(),
            v.user_id,
            &new_email,
            store::EmailChangeSecrets {
                original_code_hash: &code.hash,
                new_email_token_hash: &link.hash,
            },
            Utc::now() + Duration::hours(EMAIL_CHANGE_TTL_HOURS),
        )
        .await?;
        if requires_code {
            mailer.send(code_mail(credentials.email, &code.token)).await;
        }
        mailer
            .send(link_mail(
                new_email,
                requires_code,
                &web_origin.0,
                &link.token,
            ))
            .await;
        Ok(RequestEmailChangePayload {
            pending_email_change: store::pending_email_change(pool, v.user_id)
                .await?
                .map(PendingEmailChange::from_store),
            user_errors: vec![],
        })
    }

    /// Submits either side's proof; the change applies — and the account
    /// email updates — only once both the original-address code and the
    /// new-address link have been confirmed.
    ///
    /// The new-side token is looked up first, by itself: whose it is
    /// answers before what state its change is in, so another account's
    /// token never reveals that state (EMAIL_CHANGE_OTHER_ACCOUNT, not
    /// consumed). Its own change answers by what ended it — applied,
    /// canceled, run out. Anything else is a code against the viewer's
    /// live change: a wrong one counts toward the cap, and the try that
    /// reaches it already answers EMAIL_CHANGE_CODE_DISABLED. A fully
    /// proven change whose address another account took meanwhile
    /// answers EMAIL_IN_USE and stays live, so a retry inside the window
    /// still learns the real reason, or applies once the address frees.
    async fn confirm_email_change(
        &self,
        ctx: &Context<'_>,
        input: ConfirmEmailChangeInput,
    ) -> async_graphql::Result<ConfirmEmailChangePayload> {
        let v = viewer(ctx)?;
        let pool = ctx.data::<PgPool>()?;
        let limits = ctx.data::<RateLimitConfig>()?;
        guard_window(ctx, scope::CONFIRM_IP, &request_ip(ctx)?, limits.confirm_ip).await?;
        let refuse = |error: UserError| ConfirmEmailChangePayload {
            user: None,
            user_errors: vec![error],
        };
        let wrong_code = || {
            UserError::at(
                ErrorCode::VerificationTokenInvalid,
                "code invalid, expired, or already used",
                vec!["code".to_string()],
            )
        };
        let hash = auth::hash_of(&input.code);
        let change_id = match store::email_change_by_token(pool, &hash).await? {
            Some(change) => {
                if change.user_id != v.user_id {
                    return Ok(refuse(UserError::new(
                        ErrorCode::EmailChangeOtherAccount,
                        "the link belongs to another account",
                    )));
                }
                if let Some(end) = change.end() {
                    return Ok(refuse(ended_change(end)));
                }
                store::confirm_email_change_link(pool, change.id).await?;
                change.id
            }
            None => match store::submit_email_change_code(
                pool,
                v.user_id,
                &hash,
                limits.email_change_code_tries,
            )
            .await?
            {
                store::CodeSubmission::Confirmed(id)
                | store::CodeSubmission::AlreadyConfirmed(id) => id,
                store::CodeSubmission::Wrong => return Ok(refuse(wrong_code())),
                store::CodeSubmission::Disabled => {
                    return Ok(refuse(UserError::at(
                        ErrorCode::EmailChangeCodeDisabled,
                        "the code was disabled after too many wrong tries; resend for a fresh one",
                        vec!["code".to_string()],
                    )));
                }
                store::CodeSubmission::NotLive => {
                    let ran_out = store::latest_email_change(pool, v.user_id)
                        .await?
                        .is_some_and(|c| {
                            c.requires_code && c.end() == Some(store::EmailChangeEnd::RanOut)
                        });
                    return Ok(refuse(if ran_out {
                        ended_change(store::EmailChangeEnd::RanOut)
                    } else {
                        wrong_code()
                    }));
                }
            },
        };
        let user_errors =
            match store::apply_email_change(pool, change_id, onboarding::dead_before()).await? {
                store::EmailChangeApply::Applied | store::EmailChangeApply::NotReady => vec![],
                store::EmailChangeApply::Ended(end) => return Ok(refuse(ended_change(end))),
                store::EmailChangeApply::EmailInUse => vec![UserError::new(
                    ErrorCode::EmailInUse,
                    "the new address is already registered to another account",
                )],
            };
        let user = store::actor_identity(pool, v.user_id)
            .await?
            .map(|identity| User::from_viewer(identity, v));
        Ok(ConfirmEmailChangePayload { user, user_errors })
    }

    /// Re-mails the pending change's owed sides with fresh secrets
    /// (auth.md "Email change"): both while both wait, only the code once
    /// the link landed, only the link once the code did — a proven side
    /// is never reset. A fresh code re-arms the wrong-try cap. Spends the
    /// account's mail rate limit like a request; NOT_FOUND when nothing is
    /// pending. A fully proven change still pending is one waiting out a
    /// collision: nothing is owed, so nothing is sent or charged.
    async fn resend_email_change(
        &self,
        ctx: &Context<'_>,
    ) -> async_graphql::Result<ResendEmailChangePayload> {
        let v = viewer(ctx)?;
        let pool = ctx.data::<PgPool>()?;
        let mailer = ctx.data::<Arc<dyn Mailer>>()?;
        let web_origin = ctx.data::<WebOrigin>()?;
        let limits = ctx.data::<RateLimitConfig>()?;
        let not_found = || ResendEmailChangePayload {
            pending_email_change: None,
            user_errors: vec![UserError::new(
                ErrorCode::NotFound,
                "no email change is pending",
            )],
        };
        let Some(change) = store::pending_email_change(pool, v.user_id).await? else {
            return Ok(not_found());
        };
        if change.code_owed() || change.link_owed() {
            if !ratelimit::spend_account_window(
                pool,
                scope::EMAIL_CHANGE_RESEND_ACCOUNT,
                v.user_id,
                limits.email_change_resend_account,
            )
            .await?
            {
                return Err(rate_limited());
            }
            let code = auth::new_code();
            let link = auth::new_secret();
            let sent = store::resend_email_change(
                pool,
                v.user_id,
                store::EmailChangeSecrets {
                    original_code_hash: &code.hash,
                    new_email_token_hash: &link.hash,
                },
            )
            .await?;
            if sent.code {
                let Some(credentials) = store::credentials_by_actor(pool, v.user_id).await? else {
                    return Err(unauthenticated());
                };
                mailer.send(code_mail(credentials.email, &code.token)).await;
            }
            if sent.link {
                mailer
                    .send(link_mail(
                        change.new_email.clone(),
                        change.requires_code,
                        &web_origin.0,
                        &link.token,
                    ))
                    .await;
            }
        }
        match store::pending_email_change(pool, v.user_id).await? {
            Some(change) => Ok(ResendEmailChangePayload {
                pending_email_change: Some(PendingEmailChange::from_store(change)),
                user_errors: vec![],
            }),
            None => Ok(not_found()),
        }
    }

    /// Calls off the pending change: both secrets die, the address
    /// stays. The change is kept, so a link opened later says it was
    /// canceled. With nothing pending there is nothing to call off, and
    /// the answer is the same account.
    async fn cancel_email_change(
        &self,
        ctx: &Context<'_>,
    ) -> async_graphql::Result<CancelEmailChangePayload> {
        let v = viewer(ctx)?;
        let pool = ctx.data::<PgPool>()?;
        store::cancel_email_change(pool, v.user_id).await?;
        Ok(CancelEmailChangePayload {
            user: store::actor_identity(pool, v.user_id)
                .await?
                .map(|identity| User::from_viewer(identity, v)),
            user_errors: vec![],
        })
    }

    /// Renames the account in the one actor namespace — L2 account
    /// state, not graph or profile payload. Subject to the global handle
    /// rules: 3–30 chars of [a-z0-9_], case-folded. A reserved handle
    /// answers HANDLE_TAKEN, as a held one does, unless it is the
    /// account's own.
    async fn change_handle(
        &self,
        ctx: &Context<'_>,
        input: ChangeHandleInput,
    ) -> async_graphql::Result<ChangeHandlePayload> {
        let v = viewer(ctx)?;
        let pool = ctx.data::<PgPool>()?;
        let handle = match auth::normalize_handle(&input.handle) {
            Ok(h) => h,
            Err(m) => {
                return Ok(ChangeHandlePayload {
                    user: None,
                    user_errors: vec![UserError::at(
                        ErrorCode::BadInput,
                        m,
                        vec!["handle".to_string()],
                    )],
                });
            }
        };
        let kept = crate::reserved::is_reserved_handle(&handle)
            && store::actor_identity(pool, v.user_id)
                .await?
                .is_none_or(|own| own.handle != handle);
        if kept || !store::change_handle(pool, v.user_id, &handle).await? {
            return Ok(ChangeHandlePayload {
                user: None,
                user_errors: vec![UserError::at(
                    ErrorCode::HandleTaken,
                    "handle already taken",
                    vec!["handle".to_string()],
                )],
            });
        }
        Ok(ChangeHandlePayload {
            user: store::actor_identity(pool, v.user_id)
                .await?
                .map(|identity| User::from_viewer(identity, v)),
            user_errors: vec![],
        })
    }

    /// Dismiss the vouch-back prompt for good (account state; idempotent).
    /// FORBIDDEN for an account with no landed application — an applicant
    /// or a genesis actor: no prompt is ever shown to it, and before
    /// landing there is no row to keep the dismissal on.
    async fn dismiss_vouch_back(
        &self,
        ctx: &Context<'_>,
    ) -> async_graphql::Result<DismissVouchBackPayload> {
        let v = viewer(ctx)?;
        let pool = ctx.data::<PgPool>()?;
        if !store::dismiss_vouch_back(pool, v.user_id).await? {
            return Err(no_vouch_back_prompt());
        }
        Ok(DismissVouchBackPayload {
            user: store::actor_identity(pool, v.user_id)
                .await?
                .map(|identity| User::from_viewer(identity, v)),
            user_errors: vec![],
        })
    }

    /// Accept the Terms version CoGra announced last, before the day it
    /// applies or after it. Idempotent: a version the viewer already
    /// accepted answers success and keeps its first time. Any other
    /// version — an earlier one, or one never announced — is BAD_INPUT at
    /// ["version"] and records nothing: the page re-reads the text. Needs a
    /// session (UNAUTHENTICATED otherwise) and no particular account
    /// state — an applicant accepts like a member. L2 only: no record, no
    /// staged write.
    async fn accept_terms(
        &self,
        ctx: &Context<'_>,
        input: AcceptTermsInput,
    ) -> async_graphql::Result<AcceptTermsPayload> {
        let v = viewer(ctx)?;
        let pool = ctx.data::<PgPool>()?;
        if !postgres_store::legal::accept_terms(pool, v.user_id, input.version).await? {
            return Ok(AcceptTermsPayload {
                user: None,
                user_errors: vec![UserError::at(
                    ErrorCode::BadInput,
                    "not the Terms version announced last",
                    vec!["version".to_string()],
                )],
            });
        }
        Ok(AcceptTermsPayload {
            user: store::actor_identity(pool, v.user_id)
                .await?
                .map(|identity| User::from_viewer(identity, v)),
            user_errors: vec![],
        })
    }

    /// Writes the viewer's cross-device preferences. An absent field is
    /// left as it is; an explicit null restores its default. A license
    /// axis off the three published readings, or a filter level outside
    /// 0–10, is BAD_INPUT on that field and writes nothing.
    async fn set_preferences(
        &self,
        ctx: &Context<'_>,
        input: SetPreferencesInput,
    ) -> async_graphql::Result<SetPreferencesPayload> {
        use async_graphql::MaybeUndefined;
        let v = viewer(ctx)?;
        let pool = ctx.data::<PgPool>()?;
        let refuse = |message: &str, field: &[&str]| SetPreferencesPayload {
            preferences: None,
            user_errors: vec![UserError::at(
                ErrorCode::BadInput,
                message,
                field.iter().map(|f| (*f).to_string()).collect(),
            )],
        };
        let level = match input.content_filtering_severity_level {
            MaybeUndefined::Undefined => None,
            MaybeUndefined::Null => Some(None),
            MaybeUndefined::Value(level) => match i16::try_from(level) {
                Ok(level) if (0..=10).contains(&level) => Some(Some(level)),
                _ => {
                    return Ok(refuse(
                        "the filter level is 0 to 10",
                        &["contentFilteringSeverityLevel"],
                    ));
                }
            },
        };
        let license = match &input.default_license {
            MaybeUndefined::Undefined => None,
            MaybeUndefined::Null => Some(None),
            MaybeUndefined::Value(license) => match default_license_pair(license) {
                Ok(pair) => Some(Some(pair)),
                Err(axis) => {
                    return Ok(refuse(
                        "a license axis takes 0, 0.5 or 1",
                        &["defaultLicense", axis],
                    ));
                }
            },
        };
        let onboarding = match input.has_seen_onboarding {
            MaybeUndefined::Undefined => None,
            MaybeUndefined::Null => Some(false),
            MaybeUndefined::Value(seen) => Some(seen),
        };
        let stored = store::set_preferences(
            pool,
            v.user_id,
            store::PreferencesUpdate {
                content_filtering_severity_level: level,
                default_license: license,
                has_seen_onboarding: onboarding,
            },
        )
        .await?;
        Ok(SetPreferencesPayload {
            preferences: Some(UserPreferences::from_store(stored)),
            user_errors: vec![],
        })
    }

    /// Keep a post, comment or person in the viewer's Saved list. Any
    /// other kind of node is BAD_INPUT at ["node"]; an id that names
    /// nothing is NOT_FOUND. Saving a kept node changes nothing and
    /// returns its edge as it stands (idempotent). Needs a session
    /// (UNAUTHENTICATED otherwise) and no particular account state — an
    /// applicant keeps things like a member; this is private viewer
    /// state, not acting. L2 only: no record, no staged write.
    async fn set_bookmark(
        &self,
        ctx: &Context<'_>,
        input: SetBookmarkInput,
    ) -> async_graphql::Result<SetBookmarkPayload> {
        let v = viewer(ctx)?;
        let pool = ctx.data::<PgPool>()?;
        let refused = |message: &str, field: &str| SetBookmarkPayload {
            bookmark: None,
            user_errors: vec![UserError::at(
                ErrorCode::BadInput,
                message,
                vec![field.to_string()],
            )],
        };
        if let Some(at) = input.bookmarked_at
            && !crate::bookmarks::restore_time_ok(at, Utc::now())
        {
            return Ok(refused(
                "a save time may not be later than now",
                "bookmarkedAt",
            ));
        }
        use postgres_store::bookmarks::SaveOutcome;
        let bookmark = match postgres_store::bookmarks::set_bookmark(
            pool,
            v.user_id,
            input.node,
            input.bookmarked_at,
        )
        .await?
        {
            SaveOutcome::Kept(bookmark) => bookmark,
            SaveOutcome::NotSaveable => {
                return Ok(refused(
                    "only a post, a comment or a person can be saved",
                    "node",
                ));
            }
            SaveOutcome::Unknown => return Err(not_found("no such node")),
        };
        let edge = crate::schema::types::hydrate_bookmarks(pool, vec![bookmark])
            .await?
            .pop()
            .ok_or_else(|| not_found("no such node"))?;
        Ok(SetBookmarkPayload {
            bookmark: Some(edge),
            user_errors: vec![],
        })
    }

    /// Drop a node from the viewer's Saved list — a genuine delete.
    /// Dropping a node that is not kept is ok (idempotent). Needs a
    /// session; no account state.
    async fn remove_bookmark(
        &self,
        ctx: &Context<'_>,
        input: RemoveBookmarkInput,
    ) -> async_graphql::Result<RemoveBookmarkPayload> {
        let v = viewer(ctx)?;
        let pool = ctx.data::<PgPool>()?;
        postgres_store::bookmarks::remove_bookmark(pool, v.user_id, input.node).await?;
        Ok(RemoveBookmarkPayload {
            ok: Some(true),
            user_errors: vec![],
        })
    }

    /// Hide an actor from the viewer's own feed. Idempotent: an actor
    /// already hidden keeps its edge and its moment. Any actor may be
    /// hidden, a deleted account included; the viewer's own id is
    /// BAD_INPUT, an id naming no actor NOT_FOUND, a restore moment after
    /// now BAD_INPUT — all at the transport, client bugs no surface renders.
    /// Needs a session and no particular account state — an applicant
    /// hides like a member; this is private viewer state, not acting.
    /// Nothing reaches the graph or the hidden actor.
    async fn hide_actor(
        &self,
        ctx: &Context<'_>,
        input: HideActorInput,
    ) -> async_graphql::Result<HideActorPayload> {
        let v = viewer(ctx)?;
        let pool = ctx.data::<PgPool>()?;
        if input.actor == v.user_id {
            return Err(super::query::bad_input("an account cannot hide itself"));
        }
        if let Some(at) = input.hidden_at
            && !crate::bookmarks::restore_time_ok(at, Utc::now())
        {
            return Err(super::query::bad_input(
                "a hiding moment may not be later than now",
            ));
        }
        let Some(row) =
            postgres_store::hidden::hide(pool, v.user_id, input.actor, input.hidden_at).await?
        else {
            return Err(not_found("no such actor"));
        };
        let edge = crate::schema::types::hydrate_hidden(pool, vec![row])
            .await?
            .pop()
            .ok_or_else(|| not_found("no such actor"))?;
        Ok(HideActorPayload {
            hidden: Some(edge),
            user_errors: vec![],
        })
    }

    /// Unhide an actor — a genuine delete. Idempotent: an actor not hidden
    /// answers ok. Needs a session; no account state.
    async fn unhide_actor(
        &self,
        ctx: &Context<'_>,
        input: UnhideActorInput,
    ) -> async_graphql::Result<UnhideActorPayload> {
        let v = viewer(ctx)?;
        let pool = ctx.data::<PgPool>()?;
        postgres_store::hidden::unhide(pool, v.user_id, input.actor).await?;
        Ok(UnhideActorPayload {
            ok: Some(true),
            user_errors: vec![],
        })
    }

    /// Record that the viewer has seen nodes — first seeing only: a node
    /// already on the list is left as it is (re-seeing never counts,
    /// never moves it). Posts, comments, profiles and topics are
    /// seeable. L2 only; nothing here becomes a graph record.
    ///
    /// At most 100 ids per call (the page budget); more is BAD_INPUT at
    /// `["nodes"]`. Ids that name nothing seeable are skipped, never an
    /// error: a pending write the reader saw may be discarded before it
    /// lands, and a batch must not fail for it. The ids arrive in the
    /// order they were seen, and a batch keeps that order. Needs a
    /// session (UNAUTHENTICATED otherwise) and no particular account
    /// state — an applicant's seeing counts like a member's; this is
    /// private viewer state, not acting. A per-account rate limit bounds the
    /// rate: over it is RATE_LIMITED, and the batch writes nothing.
    async fn mark_seen(
        &self,
        ctx: &Context<'_>,
        input: MarkSeenInput,
    ) -> async_graphql::Result<MarkSeenPayload> {
        let v = viewer(ctx)?;
        let pool = ctx.data::<PgPool>()?;
        let limits = ctx.data::<RateLimitConfig>()?;
        if input.nodes.len() > crate::history::MAX_MARK_SEEN {
            return Ok(MarkSeenPayload {
                ok: None,
                user_errors: vec![UserError::at(
                    ErrorCode::BadInput,
                    format!("at most {} nodes per call", crate::history::MAX_MARK_SEEN),
                    vec!["nodes".to_string()],
                )],
            });
        }
        let ids = crate::history::first_seeings(&input.nodes);
        if !ids.is_empty() {
            if !ratelimit::spend_mark_seen(pool, limits, v.user_id).await? {
                return Err(rate_limited());
            }
            postgres_store::history::mark_seen(pool, v.user_id, &ids).await?;
        }
        Ok(MarkSeenPayload {
            ok: Some(true),
            user_errors: vec![],
        })
    }

    /// Clear the bell's dot (Notifications opening): the seen pointer moves
    /// to `through`, never backwards, and row read state is untouched.
    /// Idempotent; needs a session (UNAUTHENTICATED otherwise) and no
    /// account state — reading one's notifications is private viewer
    /// state, not acting. A `through` after now is BAD_INPUT.
    async fn mark_notifications_seen(
        &self,
        ctx: &Context<'_>,
        input: super::notifications::MarkNotificationsSeenInput,
    ) -> async_graphql::Result<super::notifications::MarkNotificationsSeenPayload> {
        let v = viewer(ctx)?;
        let pool = ctx.data::<PgPool>()?;
        match postgres_store::notifications::mark_seen(pool, v.user_id, input.through).await? {
            postgres_store::notifications::SeenOutcome::Moved { unread } => {
                Ok(super::notifications::MarkNotificationsSeenPayload {
                    has_unread_notifications: Some(unread),
                    user_errors: vec![],
                })
            }
            postgres_store::notifications::SeenOutcome::InTheFuture => Err(
                super::query::bad_input("through lies after every row the list could hold"),
            ),
        }
    }

    /// Mark one row read — the emphasis it keeps until opened. Idempotent:
    /// a read row keeps its first readAt. An id that is not one of the
    /// viewer's rows is NOT_FOUND (unknown and foreign read alike). Needs a
    /// session and no account state.
    async fn mark_notification_read(
        &self,
        ctx: &Context<'_>,
        input: super::notifications::MarkNotificationReadInput,
    ) -> async_graphql::Result<super::notifications::MarkNotificationReadPayload> {
        let v = viewer(ctx)?;
        let pool = ctx.data::<PgPool>()?;
        let Some(row) =
            postgres_store::notifications::mark_read(pool, v.user_id, input.notification).await?
        else {
            return Err(not_found("no such notification"));
        };
        let notification = super::notifications::hydrate(pool, vec![row]).await?.pop();
        Ok(super::notifications::MarkNotificationReadPayload {
            notification,
            user_errors: vec![],
        })
    }

    /// Report a post, a comment or a person to CoGra by mail (the MVP's
    /// report: no report machinery — moderation proposals come with
    /// slice 8's moderation half). Mails the report address the reporter,
    /// the reported node's id and the time; writes nothing to the graph
    /// and keeps no row. Needs a session. Spends a per-account report
    /// rate limit: a spent one answers a transport-tier RATE_LIMITED and
    /// nothing is mailed.
    async fn send_report(
        &self,
        ctx: &Context<'_>,
        input: SendReportInput,
    ) -> async_graphql::Result<SendReportPayload> {
        let v = viewer(ctx)?;
        let pool = ctx.data::<PgPool>()?;
        let mailer = ctx.data::<Arc<dyn Mailer>>()?;
        let limits = ctx.data::<RateLimitConfig>()?;
        let refuse = |code: ErrorCode, message: &str| SendReportPayload {
            reported_at: None,
            user_errors: vec![UserError::at(code, message, vec!["target".to_string()])],
        };
        let Some(target) = postgres_store::report::target(pool, input.target).await? else {
            return Ok(refuse(
                ErrorCode::NotFound,
                "no post, comment or profile has this id",
            ));
        };
        if target.owner == v.user_id {
            return Ok(refuse(ErrorCode::BadInput, "a report names someone else's"));
        }
        let Some(reporter) = store::actor_identity(pool, v.user_id).await? else {
            return Err(unauthenticated());
        };
        if !ratelimit::spend_report(pool, limits, v.user_id).await? {
            return Err(rate_limited());
        }
        let reported_at = Utc::now();
        mailer
            .send(crate::report::report_mail(
                v.user_id,
                &reporter.handle,
                input.target,
                &target.kind,
                reported_at,
            ))
            .await;
        Ok(SendReportPayload {
            reported_at: Some(reported_at),
            user_errors: vec![],
        })
    }

    /// Issues the challenge an upload must spend (auth.md "Key
    /// recovery"). The server picks it: a client-chosen nonce would let
    /// a captured upload be replayed verbatim, which is the whole attack
    /// the proof exists to stop. Asking again discards the previous one.
    async fn create_key_backup_challenge(
        &self,
        ctx: &Context<'_>,
    ) -> async_graphql::Result<KeyBackupChallengePayload> {
        let v = viewer(ctx)?;
        let pool = ctx.data::<PgPool>()?;
        if actor_pubkey(pool, v.user_id).await?.is_none() {
            return Err(forbidden());
        }
        let mut challenge = vec![0u8; key_backup::CHALLENGE_LEN];
        OsRng.fill_bytes(&mut challenge);
        let expires_at = Utc::now() + Duration::minutes(KEY_BACKUP_CHALLENGE_TTL_MINUTES);
        store::issue_key_backup_challenge(pool, v.user_id, &challenge, expires_at).await?;
        Ok(KeyBackupChallengePayload {
            challenge: Some(B64.encode(&challenge)),
            expires_at: Some(expires_at),
            user_errors: vec![],
        })
    }

    /// Upload (or replace) the client-encrypted key-backup blob —
    /// ciphertext under the device-generated recovery code; the server
    /// stores what it cannot decrypt. One blob per account; blobs over
    /// 4 KiB refuse as BAD_INPUT. Retrieval is the `User.keyBackup`
    /// field: login + code is the recovery.
    ///
    /// The upload is signed by the actor key over a server-issued
    /// challenge (auth.md "Key recovery"): a session alone could
    /// otherwise overwrite the blob and silently destroy the account's
    /// recovery path. Replacing an existing blob mails a notice, and so
    /// spends the account's replacement mail rate limit: a spent one
    /// answers a transport-tier RATE_LIMITED, the blob stays as it was
    /// and nothing is mailed. The challenge is consumed before the charge,
    /// so a refusal costs a fresh challenge and never a unit of the rate
    /// limit for an upload that could not have landed.
    ///
    /// An account with no attached key is refused outright: there is
    /// nothing to verify against, and no legitimate caller either, since
    /// the ceremony attaches before it uploads. The signature is checked
    /// before the challenge is spent, so a bad one does not burn it — a
    /// wrong-key client would otherwise need a fresh round trip per
    /// attempt for no security gain.
    async fn upload_key_backup(
        &self,
        ctx: &Context<'_>,
        input: UploadKeyBackupInput,
    ) -> async_graphql::Result<UploadKeyBackupPayload> {
        let v = viewer(ctx)?;
        let pool = ctx.data::<PgPool>()?;
        let mailer = ctx.data::<Arc<dyn Mailer>>()?;
        let refuse = |e: UserError| {
            Ok(UploadKeyBackupPayload {
                ok: None,
                user_errors: vec![e],
            })
        };

        let (blob, challenge, signature) = match (
            decode_b64("blob", &input.blob),
            decode_b64("challenge", &input.challenge),
            decode_b64("signature", &input.signature),
        ) {
            (Ok(blob), Ok(challenge), Ok(signature)) => (blob, challenge, signature),
            (Err(e), _, _) | (_, Err(e), _) | (_, _, Err(e)) => return refuse(e),
        };
        if blob.len() > MAX_KEY_BACKUP_BYTES {
            return refuse(UserError::at(
                ErrorCode::BadInput,
                format!("blob exceeds {MAX_KEY_BACKUP_BYTES} bytes"),
                vec!["blob".to_string()],
            ));
        }

        let Some(pubkey) = actor_pubkey(pool, v.user_id).await? else {
            return Err(forbidden());
        };
        let Some(verifying) = crypto::verifying_key_from_bytes(&pubkey) else {
            return refuse(internal(
                "uploadKeyBackup",
                "the stored actor pubkey is not an Ed25519 key",
            ));
        };
        if !key_backup::verify_upload(&verifying, &challenge, &blob, &signature) {
            return refuse(UserError::at(
                ErrorCode::SignatureInvalid,
                "the upload proof does not verify under the account's actor key",
                vec!["signature".to_string()],
            ));
        }
        if !store::consume_key_backup_challenge(pool, v.user_id, &challenge, Utc::now()).await? {
            return refuse(UserError::at(
                ErrorCode::ChallengeExpired,
                "the challenge is unknown, expired, or already spent",
                vec!["challenge".to_string()],
            ));
        }

        let replaced = store::has_key_backup(pool, v.user_id).await?;
        if replaced {
            let limits = ctx.data::<RateLimitConfig>()?;
            if !ratelimit::spend_key_backup_replace(pool, limits, v.user_id).await? {
                return Err(rate_limited());
            }
        }
        store::upload_key_backup(pool, v.user_id, &blob).await?;
        if replaced && let Some(credentials) = store::credentials_by_actor(pool, v.user_id).await? {
            mailer
                .send(recovery_code_replaced_mail(credentials.email))
                .await;
        }
        Ok(UploadKeyBackupPayload {
            ok: Some(true),
            user_errors: vec![],
        })
    }

    /// Mints a device lock for the signed-in account (auth.md "Device
    /// lock"): a fresh 32-byte secret the device locks this account's
    /// custody under while it is signed out. Issuing writes a row, so it
    /// spends the account's issue rate limit and is held under the account's
    /// live-lock cap; either refusal is a visible RATE_LIMITED, since the
    /// caller is authenticated, and stores nothing.
    async fn issue_device_lock(
        &self,
        ctx: &Context<'_>,
    ) -> async_graphql::Result<IssueDeviceLockPayload> {
        let v = viewer(ctx)?;
        let pool = ctx.data::<PgPool>()?;
        let limits = ctx.data::<RateLimitConfig>()?;
        let cap = i64::from(limits.device_lock_live_cap);
        if store::device_locks_held(pool, v.user_id).await? >= cap
            || !ratelimit::spend_device_lock_issue(pool, limits, v.user_id).await?
        {
            return Err(rate_limited());
        }
        let id = Uuid::new_v4();
        let secret = device_lock::generate_secret();
        match store::issue_device_lock(pool, v.user_id, id, &secret, cap).await? {
            store::IssueLockOutcome::Issued => Ok(IssueDeviceLockPayload {
                lock: Some(DeviceLock {
                    id,
                    secret: B64.encode(secret),
                }),
                user_errors: vec![],
            }),
            store::IssueLockOutcome::AtCap => Err(rate_limited()),
            store::IssueLockOutcome::NoAccount => Err(unauthenticated()),
        }
    }

    /// Releases one of the viewer's locks behind the account's current
    /// password (auth.md "Device lock"). The order is the login's: the
    /// re-authentication rate limit answers first, then the password, and only
    /// a proven password reaches the lock — so without the password, which
    /// locks exist cannot be probed. A wrong password is
    /// INVALID_CREDENTIALS and spends the rate limit changePassword shares;
    /// another account's or an unknown lock is NOT_FOUND. Idempotent: a
    /// release never spends the lock, so a lost response costs nothing.
    /// While a legal hold stands, a lock made before it stays shut: behind
    /// the right password it answers ACCOUNT_FROZEN, and opens again once
    /// the hold ended.
    async fn release_device_lock(
        &self,
        ctx: &Context<'_>,
        input: ReleaseDeviceLockInput,
    ) -> async_graphql::Result<ReleaseDeviceLockPayload> {
        let v = viewer(ctx)?;
        let pool = ctx.data::<PgPool>()?;
        let limits = ctx.data::<RateLimitConfig>()?;
        let Some(credentials) = store::credentials_by_actor(pool, v.user_id).await? else {
            return Err(unauthenticated());
        };
        let refuse = |error: UserError| ReleaseDeviceLockPayload {
            secret: None,
            user_errors: vec![error],
        };
        if !reauthenticate(pool, limits, v.user_id, &credentials, &input.password).await? {
            return Ok(refuse(UserError::at(
                ErrorCode::InvalidCredentials,
                "password did not match",
                vec!["password".to_string()],
            )));
        }
        refuse_shut_lock(pool, v.user_id, input.lock).await?;
        let Some(secret) = store::release_device_lock(pool, v.user_id, input.lock).await? else {
            return Ok(refuse(UserError::at(
                ErrorCode::NotFound,
                "no such device lock",
                vec!["lock".to_string()],
            )));
        };
        Ok(ReleaseDeviceLockPayload {
            secret: Some(B64.encode(secret)),
            user_errors: vec![],
        })
    }

    /// Deletes one of the viewer's locks (auth.md "Device lock").
    /// Idempotent and silent: an unknown id, or another account's, answers
    /// exactly like a deleted one and touches nothing. A lock made before
    /// a legal hold is kept while the hold stands and answers
    /// ACCOUNT_FROZEN: deleting it would destroy what it locks.
    async fn discard_device_lock(
        &self,
        ctx: &Context<'_>,
        input: DiscardDeviceLockInput,
    ) -> async_graphql::Result<DiscardDeviceLockPayload> {
        let v = viewer(ctx)?;
        let pool = ctx.data::<PgPool>()?;
        refuse_shut_lock(pool, v.user_id, input.lock).await?;
        store::discard_device_lock(pool, v.user_id, input.lock).await?;
        Ok(DiscardDeviceLockPayload {
            ok: Some(true),
            user_errors: vec![],
        })
    }

    /// Remove the payload of a record the viewer authored — the
    /// per-content self-service erasure path (erasure.md §1). Immediate
    /// and permanent: each act's payload is archived and reduced, its
    /// display rows tombstoned and its pictures held unless another
    /// placement still shows them, atomically per act; the node keeps its
    /// place, its routing and its replies, and wears the author-removed
    /// mark. Needs a session and authorship, no particular account state:
    /// it signs nothing (erasure.md §1). Idempotent: removing a removed
    /// record answers the same and archives nothing new.
    async fn remove_content(
        &self,
        ctx: &Context<'_>,
        input: RemoveContentInput,
    ) -> async_graphql::Result<RemoveContentPayload> {
        use crate::removal::RemovalError;
        let v = viewer(ctx)?;
        let pool = ctx.data::<PgPool>()?;
        let boundary = ctx.data::<StandInBoundary>()?;
        let areas = ctx.data::<MediaAreas>()?;
        let at_record =
            |code: ErrorCode, message: &str| UserError::at(code, message, vec!["record".into()]);
        let removed = match crate::removal::remove_content(
            boundary,
            pool,
            areas,
            v.user_id,
            &input.record.0,
            input.include_revisions.unwrap_or(false),
        )
        .await
        {
            Ok(removed) => removed,
            Err(RemovalError::NotFound) => {
                return Ok(RemoveContentPayload::refused(at_record(
                    ErrorCode::NotFound,
                    "no record has this identifier",
                )));
            }
            Err(RemovalError::NotAuthor) => {
                return Ok(RemoveContentPayload::refused(at_record(
                    ErrorCode::Forbidden,
                    "only its author removes a record",
                )));
            }
            Err(RemovalError::OutOfScope(family)) => {
                return Ok(RemoveContentPayload::refused(at_record(
                    ErrorCode::BadInput,
                    &format!("a {family} record is not a post or a comment"),
                )));
            }
            Err(RemovalError::Carried(_)) => {
                return Ok(RemoveContentPayload::refused(at_record(
                    ErrorCode::BadInput,
                    "a record carried with an application is deleted with it, not removed",
                )));
            }
            Err(e) => return Ok(RemoveContentPayload::refused(internal("removeContent", e))),
        };
        let mut landed = postgres_store::mirror::records_by_ids(pool, &removed.acts).await?;
        Ok(RemoveContentPayload {
            records: removed
                .acts
                .iter()
                .filter_map(|act| landed.remove(act))
                .map(Record)
                .collect(),
            user_errors: vec![],
        })
    }

    /// Begins account deletion (auth.md "Self-service deletion";
    /// erasure.md §5): records the content-sweep choice and mails the
    /// confirmation link to the verified address; nothing is scheduled
    /// until the link is opened. A second request supersedes the first —
    /// the earlier link dies, the new one carries its own choice — and
    /// is what the mail screen's Resend sends.
    ///
    /// Answers only on `User.deletionPath == BY_LINK`: a member, or an
    /// applicant whose Registration landed. Any other account is FORBIDDEN,
    /// checked before anything is spent and again under the account lock.
    /// While a confirmed deletion is in its grace the request changes
    /// nothing — it returns that deletion, mails nothing, spends nothing,
    /// and never moves the deadline: superseding it would silently
    /// un-confirm it. Otherwise each request spends the account's
    /// deletion mail rate limit, and a spent one answers
    /// RATE_LIMITED with nothing recorded, mailed or superseded.
    async fn request_account_deletion(
        &self,
        ctx: &Context<'_>,
        input: RequestAccountDeletionInput,
    ) -> async_graphql::Result<AccountDeletionPayload> {
        let v = viewer(ctx)?;
        let pool = ctx.data::<PgPool>()?;
        let mailer = ctx.data::<Arc<dyn Mailer>>()?;
        let web_origin = ctx.data::<WebOrigin>()?;
        let limits = ctx.data::<RateLimitConfig>()?;
        let Some(credentials) = store::credentials_by_actor(pool, v.user_id).await? else {
            return Err(unauthenticated());
        };
        match store::deletion_path(&mut *pool.acquire().await?, v.user_id).await? {
            None => return Err(unauthenticated()),
            Some(store::DeletionPath::ByLink) => {}
            Some(path) => return Err(path_refusal(path)),
        }
        if let Some(standing) = store::confirmed_account_deletion(pool, v.user_id).await? {
            return Ok(AccountDeletionPayload::standing(Some(standing)));
        }
        if !ratelimit::spend_account_window(
            pool,
            scope::DELETION_REQUEST_ACCOUNT,
            v.user_id,
            limits.deletion_request_account,
        )
        .await?
        {
            return Err(rate_limited());
        }
        let link = auth::new_secret();
        match store::open_account_deletion(
            pool,
            Uuid::new_v4(),
            v.user_id,
            &link.hash,
            input.include_content.unwrap_or(false),
            Utc::now() + Duration::days(DELETION_LINK_TTL_DAYS),
        )
        .await?
        {
            None => Err(unauthenticated()),
            Some(store::DeletionRequest::InGrace(standing)) => {
                Ok(AccountDeletionPayload::standing(Some(standing)))
            }
            Some(store::DeletionRequest::WrongPath(path)) => Err(path_refusal(path)),
            Some(store::DeletionRequest::Opened) => {
                mailer
                    .send(deletion_mail(credentials.email, &web_origin.0, &link.token))
                    .await;
                Ok(AccountDeletionPayload::standing(None))
            }
        }
    }

    /// Opens the mailed link: confirms the deletion and fixes its deadline
    /// at now plus the grace period. Token-bearing, no session — the link
    /// is the capability. A re-call with the same token inside the grace
    /// never moves the deadline, and can add the content sweep. Every dead
    /// link — unknown, superseded, cancelled, executed, or unopened past
    /// its lifetime — is one DELETION_TOKEN_INVALID at deletionToken. A
    /// live link of a frozen account confirms and changes nothing: it
    /// answers ACCOUNT_FROZEN.
    /// Spends the per-IP confirmation rate limit every token verb shares.
    async fn confirm_account_deletion(
        &self,
        ctx: &Context<'_>,
        input: ConfirmAccountDeletionInput,
    ) -> async_graphql::Result<AccountDeletionPayload> {
        let pool = ctx.data::<PgPool>()?;
        let limits = ctx.data::<RateLimitConfig>()?;
        guard_window(ctx, scope::CONFIRM_IP, &request_ip(ctx)?, limits.confirm_ip).await?;
        let link = auth::hash_of(&input.deletion_token);
        refuse_frozen(freeze::of_deletion_link(pool, &link).await?)?;
        let grace_secs = Duration::days(DELETION_GRACE_DAYS).num_seconds() as f64;
        match store::confirm_account_deletion(
            pool,
            &link,
            input.include_content.unwrap_or(false),
            grace_secs,
        )
        .await?
        {
            Some(confirmed) => Ok(AccountDeletionPayload::standing(Some(confirmed))),
            None => Ok(AccountDeletionPayload {
                account_deletion: None,
                user_errors: vec![UserError::at(
                    ErrorCode::DeletionTokenInvalid,
                    "deletion link unknown, superseded, cancelled, expired, or spent",
                    vec!["deletionToken".to_string()],
                )],
            }),
        }
    }

    /// Ends the account's standing deletion, requested or confirmed, from
    /// any signed-in device until the deadline executes it; its link dies
    /// with it. Idempotent: with nothing standing — two devices cancelling
    /// at once, or an applicant — it answers the same null and no error.
    async fn cancel_account_deletion(
        &self,
        ctx: &Context<'_>,
    ) -> async_graphql::Result<AccountDeletionPayload> {
        let v = viewer(ctx)?;
        let pool = ctx.data::<PgPool>()?;
        store::cancel_account_deletion(pool, v.user_id).await?;
        Ok(AccountDeletionPayload::standing(None))
    }

    /// Deletes an applicant account at once — DeleteAccount's applicant
    /// case: account, credentials, application, staged acts (an unsent
    /// Registration and those carried with the application included), key
    /// backup and device locks go immediately, every session with them,
    /// and no mail is sent. Nothing of it reached L1. A voucher's Opinion
    /// for it is expired with it; an approval's funding and burn stay with
    /// the address. Answers only on `User.deletionPath == IMMEDIATE`,
    /// re-checked under the account lock: FORBIDDEN for a member, who takes
    /// the mailed path, and for an applicant whose Registration was sent —
    /// it is on its way to Layer 1, so nothing may vanish under it; once it
    /// lands, the mailed path applies.
    async fn delete_applicant_account(
        &self,
        ctx: &Context<'_>,
    ) -> async_graphql::Result<DeleteApplicantAccountPayload> {
        let v = viewer(ctx)?;
        let pool = ctx.data::<PgPool>()?;
        match store::delete_applicant_account(pool, v.user_id).await? {
            store::ApplicantDeletion::Deleted => Ok(DeleteApplicantAccountPayload {
                ok: Some(true),
                user_errors: vec![],
            }),
            store::ApplicantDeletion::Gone => Err(unauthenticated()),
            store::ApplicantDeletion::WrongPath(path) => Err(path_refusal(path)),
            store::ApplicantDeletion::Frozen(kind) => Err(Refusal::Frozen(kind).into_error()),
        }
    }

    /// Issues an invite link — pure service-side staging UX; its id is
    /// the shareable capability. Nothing binds at issue and the link
    /// carries no stance values: the approval is the priced act.
    async fn create_invite_link(
        &self,
        ctx: &Context<'_>,
        input: CreateInviteLinkInput,
    ) -> async_graphql::Result<CreateInviteLinkPayload> {
        let v = member_viewer(ctx).await?;
        let pool = ctx.data::<PgPool>()?;
        if input.expires_at <= Utc::now() {
            return Ok(CreateInviteLinkPayload {
                invite_link: None,
                user_errors: vec![UserError::at(
                    ErrorCode::BadInput,
                    "expiry must lie in the future",
                    vec!["expiresAt".to_string()],
                )],
            });
        }
        let link = store::create_invite_link(
            pool,
            Uuid::new_v4(),
            v.user_id,
            input.single_use.unwrap_or(true),
            input.expires_at,
        )
        .await?;
        Ok(CreateInviteLinkPayload {
            invite_link: Some(InviteLink(link)),
            user_errors: vec![],
        })
    }

    /// Revokes one of the viewer's own invite links.
    async fn revoke_invite_link(
        &self,
        ctx: &Context<'_>,
        input: RevokeInviteLinkInput,
    ) -> async_graphql::Result<RevokeInviteLinkPayload> {
        let v = member_viewer(ctx).await?;
        let pool = ctx.data::<PgPool>()?;
        if !store::revoke_invite_link(pool, input.invite_link, v.user_id).await? {
            return Ok(RevokeInviteLinkPayload {
                invite_link: None,
                user_errors: vec![UserError::at(
                    ErrorCode::NotFound,
                    "no such live invite link",
                    vec!["inviteLink".to_string()],
                )],
            });
        }
        Ok(RevokeInviteLinkPayload {
            invite_link: store::invite_link(pool, input.invite_link)
                .await?
                .map(InviteLink),
            user_errors: vec![],
        })
    }

    /// Prepares the viewer's stance toward a node — one new edge carrying
    /// exactly the picked values, never a delta against the bundle
    /// (design.md §8.1). Toward a Profile this is the interpersonal
    /// stance, including the reciprocation gesture. A verified applicant
    /// with an attached key may stage one Opinion and one Affinity: each
    /// comes back carried with the application — nothing to sign until
    /// the landing — and a second of a family refuses with BAD_INPUT.
    async fn prepare_stance(
        &self,
        ctx: &Context<'_>,
        input: PrepareStanceInput,
    ) -> async_graphql::Result<PreparePayload> {
        let acting = acting_viewer(ctx).await?;
        let pool = ctx.data::<PgPool>()?;
        let boundary = ctx.data::<StandInBoundary>()?;
        let staging = staging(ctx)?;
        let target = match stance::TargetRef::of(input.target, input.topic_name) {
            Ok(target) => target,
            Err(e) => return Ok(stance_refusal("prepareStance", e)),
        };
        let v = match acting {
            Acting::Member(v) => v,
            Acting::Applicant(v) => {
                let family = match stance::resolve_target(pool, &target).await {
                    Ok(resolved) => resolved.family,
                    Err(e) => return Ok(stance_refusal("prepareStance", e)),
                };
                let lock = match onboarding::open_carry(pool, v.user_id, family).await {
                    Ok(lock) => lock,
                    Err(e) => {
                        return Ok(PreparePayload {
                            writes: None,
                            user_errors: vec![carry_refusal("prepareStance", e)?],
                        });
                    }
                };
                let prepared = match stance::prepare_stance(
                    pool,
                    &crate::prepare::Carrying(boundary),
                    staging,
                    v.user_id,
                    &target,
                    input.p_directed.0,
                    input.p_interest.0,
                )
                .await
                {
                    Ok(prepared) => prepared,
                    Err(e) => return Ok(stance_refusal("prepareStance", e)),
                };
                if let Err(e) = onboarding::close_carry(lock, &[prepared.id]).await {
                    return Ok(PreparePayload {
                        writes: None,
                        user_errors: vec![carry_refusal("prepareStance", e)?],
                    });
                }
                return Ok(PreparePayload {
                    writes: Some(vec![PreparedWrite::carried_write(prepared)]),
                    user_errors: vec![],
                });
            }
        };
        match stance::prepare_stance(
            pool,
            boundary,
            staging,
            v.user_id,
            &target,
            input.p_directed.0,
            input.p_interest.0,
        )
        .await
        {
            Ok(prepared) => Ok(PreparePayload {
                writes: Some(vec![PreparedWrite::from_prepared(prepared)]),
                user_errors: vec![],
            }),
            Err(e) => Ok(stance_refusal("prepareStance", e)),
        }
    }

    /// Prepares severance toward a node: the counter-records that net the
    /// viewer's bundle to `(0, 0)`. Each is its own priced act, so the
    /// batch length is the gesture's cost — a bundle carrying more
    /// conviction than one record can walk back needs several
    /// (feed-ranking.md §8.1). A bundle an empty sign left at `(0, 0)`
    /// walks back in one `(0, 0)` record; one with nothing standing — no
    /// record, or already severed — is refused. Every counter-record
    /// declares the in-flight records it nets as dependencies, so the
    /// walk-back of an opinion that never lands never lands either.
    async fn prepare_severance(
        &self,
        ctx: &Context<'_>,
        input: PrepareSeveranceInput,
    ) -> async_graphql::Result<PreparePayload> {
        let v = member_viewer(ctx).await?;
        let pool = ctx.data::<PgPool>()?;
        let boundary = ctx.data::<StandInBoundary>()?;
        let staging = staging(ctx)?;
        let target = match stance::TargetRef::of(input.target, input.topic_name) {
            Ok(target) => target,
            Err(e) => return Ok(stance_refusal("prepareSeverance", e)),
        };
        match stance::prepare_severance(pool, boundary, staging, v.user_id, &target).await {
            Ok(prepared) => Ok(PreparePayload {
                writes: Some(
                    prepared
                        .into_iter()
                        .map(PreparedWrite::from_prepared)
                        .collect(),
                ),
                user_errors: vec![],
            }),
            Err(e) => Ok(stance_refusal("prepareSeverance", e)),
        }
    }

    /// Uploads a single media asset.
    ///
    /// A pure L2 operation: it mints no record, authors nothing, and
    /// costs no θ — the asset's digest enters a payload envelope later,
    /// at prepare time, and it is *that* Publish the author pays for. A
    /// twenty-photo post and a text post cost the same.
    ///
    /// The binary rides the multipart request. One file per call, by
    /// design: a client sends its gallery concurrently, and each upload
    /// then retries on its own instead of a ten-photo request failing
    /// whole on the tenth picture.
    ///
    /// Reading the spooled temporary file and decoding the picture are
    /// both blocking work, so they run on the blocking pool — left on
    /// the async runtime, one upload would stall every other request
    /// behind it.
    ///
    /// The asset comes back READY when its bytes are already within the
    /// served target — every still, and every video a client compressed
    /// — and PROCESSING when the server has to re-encode it first. A
    /// PROCESSING asset cannot be attached yet: poll `mediaAttachment`
    /// until it reads READY (or FAILED, with the reason).
    async fn upload_media(
        &self,
        ctx: &Context<'_>,
        input: UploadMediaInput,
    ) -> async_graphql::Result<UploadMediaPayload> {
        let v = member_viewer(ctx).await?;
        let counted_at_the_door = ctx
            .data_opt::<crate::UploadDoorCharges>()
            .is_some_and(crate::UploadDoorCharges::take_upload);
        if !counted_at_the_door {
            let limits = ctx.data::<RateLimitConfig>()?;
            guard_window(
                ctx,
                scope::UPLOAD_ACCOUNT,
                &v.user_id.to_string(),
                limits.upload_account,
            )
            .await?;
        }

        let pool = ctx.data::<PgPool>()?;
        let config = ctx.data::<MediaConfig>()?;
        let blobs = ctx.data::<Arc<dyn BlobStore>>()?;
        let value = input.file.value(ctx)?;
        let size = value.size()?;
        let destination = media::GalleryKind::from(input.scale);
        let caps = config.caps_for(destination);

        let _permit = config.process_permits.acquire().await?;
        let processed = tokio::task::spawn_blocking(move || {
            media::read_upload(value.into_read(), size, caps)
                .map(|read| read.and_then(|bytes| media::process(&bytes, caps)))
        })
        .await??;

        let asset = match processed {
            Ok(asset) => asset,
            Err(e) => {
                return Ok(UploadMediaPayload::refused(UserError::at(
                    ErrorCode::BadInput,
                    e.to_string(),
                    vec!["file".into()],
                )));
            }
        };

        let row =
            match media::store_asset(pool, blobs.as_ref(), v.user_id, destination, asset).await {
                Ok(row) => row,
                Err(media::GalleryPlanError::BadInput(e)) => {
                    return Ok(UploadMediaPayload::refused(UserError::at(
                        ErrorCode::BadInput,
                        e.message,
                        e.path,
                    )));
                }
                Err(media::GalleryPlanError::Internal(e)) => {
                    return Err(super::faults::Fault::new(e).into());
                }
            };
        Ok(UploadMediaPayload {
            media: Some(MediaAttachmentType::asset(row)),
            user_errors: vec![],
        })
    }

    /// Opens a resumable upload.
    ///
    /// The same pure L2 operation `uploadMedia` is — no record, no θ —
    /// cut into pieces so that a connection that drops costs one piece
    /// rather than the whole file. A client that has bytes to spare
    /// keeps using `uploadMedia`; this exists for the file where a
    /// moment's unreachable server would otherwise mean starting over.
    ///
    /// The rate limit is consumed here and only here. One session is one
    /// upload, so it costs what one `uploadMedia` costs; charging per
    /// part instead would price a large file out of an hourly rate limit
    /// sized for whole pictures.
    async fn begin_media_upload(
        &self,
        ctx: &Context<'_>,
        input: BeginMediaUploadInput,
    ) -> async_graphql::Result<BeginMediaUploadPayload> {
        let v = member_viewer(ctx).await?;
        let limits = ctx.data::<RateLimitConfig>()?;
        guard_window(
            ctx,
            scope::UPLOAD_ACCOUNT,
            &v.user_id.to_string(),
            limits.upload_account,
        )
        .await?;

        let pool = ctx.data::<PgPool>()?;
        let config = ctx.data::<MediaConfig>()?;
        let blobs = ctx.data::<Arc<dyn BlobStore>>()?;

        match media::resumable::begin(
            pool,
            blobs.as_ref(),
            config,
            v.user_id,
            i64::from(input.declared_bytes),
            input.kind.into(),
            input.scale.into(),
        )
        .await
        {
            Ok(plan) => Ok(BeginMediaUploadPayload {
                upload: Some(MediaUploadSession {
                    id: plan.session_id,
                    part_size_bytes: i32::try_from(plan.part_size_bytes).unwrap_or(i32::MAX),
                    part_count: i32::try_from(plan.part_count).unwrap_or(i32::MAX),
                    expires_at: plan.expires_at,
                }),
                user_errors: vec![],
            }),
            Err(e) => Ok(BeginMediaUploadPayload {
                upload: None,
                user_errors: vec![session_refusal("beginMediaUpload", e)],
            }),
        }
    }

    /// Assembles a resumable upload and returns the asset it made.
    ///
    /// The payload is `uploadMedia`'s, deliberately: the two paths differ
    /// in how bytes arrive and in nothing else, so a client that can read
    /// one answer can read the other without learning a second shape.
    ///
    /// Safe to retry. A client whose connection dropped waiting for this
    /// reply calls it again and is handed the same asset, because the
    /// session remembers what it produced.
    ///
    /// Like `uploadMedia`, the asset may come back PROCESSING, and is
    /// attachable once `mediaAttachment` reads it READY.
    async fn complete_media_upload(
        &self,
        ctx: &Context<'_>,
        input: CompleteMediaUploadInput,
    ) -> async_graphql::Result<UploadMediaPayload> {
        let v = member_viewer(ctx).await?;
        let pool = ctx.data::<PgPool>()?;
        let config = ctx.data::<MediaConfig>()?;
        let blobs = ctx.data::<Arc<dyn BlobStore>>()?;

        match media::resumable::complete(pool, blobs.as_ref(), config, v.user_id, input.upload_id)
            .await
        {
            Ok(row) => Ok(UploadMediaPayload {
                media: Some(MediaAttachmentType::asset(row)),
                user_errors: vec![],
            }),
            Err(e) => Ok(UploadMediaPayload::refused(session_refusal(
                "completeMediaUpload",
                e,
            ))),
        }
    }

    /// Gives up on a resumable upload.
    ///
    /// Offered so a cancelled compose releases the store's parts now
    /// rather than at expiry: until an upload is completed or aborted the
    /// store holds every part it was given and serves them to nobody.
    async fn abort_media_upload(
        &self,
        ctx: &Context<'_>,
        input: AbortMediaUploadInput,
    ) -> async_graphql::Result<AbortMediaUploadPayload> {
        let v = member_viewer(ctx).await?;
        let pool = ctx.data::<PgPool>()?;
        let blobs = ctx.data::<Arc<dyn BlobStore>>()?;

        match media::resumable::abort(pool, blobs.as_ref(), v.user_id, input.upload_id).await {
            Ok(()) => Ok(AbortMediaUploadPayload {
                aborted: true,
                user_errors: vec![],
            }),
            Err(e) => Ok(AbortMediaUploadPayload {
                aborted: false,
                user_errors: vec![session_refusal("abortMediaUpload", e)],
            }),
        }
    }

    /// Prepares a new Post: one genesis Publish through the ordinary
    /// write path — the returned write pre-signs, seals, and approves
    /// like any other; `node` is the id the post serves under once the
    /// record lands (post.md §1). A verified applicant with an attached
    /// key may stage one post: the batch comes back carried with the
    /// application — nothing to sign until the landing — and a second
    /// post refuses with BAD_INPUT.
    async fn prepare_post(
        &self,
        ctx: &Context<'_>,
        input: PreparePostInput,
    ) -> async_graphql::Result<PrepareContentPayload> {
        let acting = acting_viewer(ctx).await?;
        let pool = ctx.data::<PgPool>()?;
        let boundary = ctx.data::<StandInBoundary>()?;
        let staging = staging(ctx)?;
        let license = match input.license.to_content() {
            Ok(license) => license,
            Err(e) => return Ok(PrepareContentPayload::from_error("preparePost", e)),
        };
        let draft = crate::content::PostDraft {
            title: input.title,
            description: input.description,
            content: input.content,
            license,
            p_directed: input.p_directed.0,
            tags: tag_drafts(&input.tags),
            references: reference_drafts(&input.references),
            attachments: attachment_drafts(&input.attachments),
            sensitive: self_mark_draft(input.sensitive, input.sensitive_reason),
        };
        let v = match acting {
            Acting::Member(v) => v,
            Acting::Applicant(v) => {
                let lock = match onboarding::open_carry(
                    pool,
                    v.user_id,
                    common::l1::census::Family::Publish,
                )
                .await
                {
                    Ok(lock) => lock,
                    Err(e) => {
                        return Ok(PrepareContentPayload::refused(vec![carry_refusal(
                            "preparePost",
                            e,
                        )?]));
                    }
                };
                let prepared = match crate::content::prepare_post(
                    pool,
                    &crate::prepare::Carrying(boundary),
                    staging,
                    v.user_id,
                    draft,
                )
                .await
                {
                    Ok(prepared) => prepared,
                    Err(e) => return Ok(PrepareContentPayload::from_error("preparePost", e)),
                };
                let ids: Vec<Uuid> = prepared.writes.iter().map(|w| w.id).collect();
                if let Err(e) = onboarding::close_carry(lock, &ids).await {
                    return Ok(PrepareContentPayload::refused(vec![carry_refusal(
                        "preparePost",
                        e,
                    )?]));
                }
                return Ok(PrepareContentPayload::carried(prepared));
            }
        };
        match crate::content::prepare_post(pool, boundary, staging, v.user_id, draft).await {
            Ok(prepared) => Ok(PrepareContentPayload::ok(prepared)),
            Err(e) => Ok(PrepareContentPayload::from_error("preparePost", e)),
        }
    }

    /// Prepares a Post edit: an ordinary-role Publish at the author's
    /// picked attachment (default 0, inert) toward the existing node,
    /// chained behind the current head.
    /// Creator-only; one in-flight edit per post and author
    /// (post.md §4).
    async fn prepare_post_edit(
        &self,
        ctx: &Context<'_>,
        input: PreparePostEditInput,
    ) -> async_graphql::Result<PrepareContentPayload> {
        let v = member_viewer(ctx).await?;
        let pool = ctx.data::<PgPool>()?;
        let boundary = ctx.data::<StandInBoundary>()?;
        let staging = staging(ctx)?;
        let draft = crate::content::PostEditDraft {
            id: input.id,
            title: input.title,
            description: input.description,
            content: input.content,
            attachments: attachment_drafts(&input.attachments),
            sensitive: self_mark_draft(input.sensitive, input.sensitive_reason),
            p_directed: edit_pick(input.p_directed),
        };
        match crate::content::prepare_post_edit(pool, boundary, staging, v.user_id, draft).await {
            Ok(prepared) => Ok(PrepareContentPayload::ok(prepared)),
            Err(e) => Ok(PrepareContentPayload::from_error("preparePostEdit", e)),
        }
    }

    /// Prepares a new Comment: one genesis Review whose terminal leg
    /// mints the Comment on the target (comment.md §1).
    async fn prepare_comment(
        &self,
        ctx: &Context<'_>,
        input: PrepareCommentInput,
    ) -> async_graphql::Result<PrepareContentPayload> {
        let v = member_viewer(ctx).await?;
        let pool = ctx.data::<PgPool>()?;
        let boundary = ctx.data::<StandInBoundary>()?;
        let staging = staging(ctx)?;
        let license = match input.license.to_content() {
            Ok(license) => license,
            Err(e) => return Ok(PrepareContentPayload::from_error("prepareComment", e)),
        };
        let draft = crate::content::CommentDraft {
            target: input.target,
            content: input.content,
            license,
            p_directed: input.p_directed.0,
            p_interest: input.p_interest.0,
            tags: tag_drafts(&input.tags),
            references: reference_drafts(&input.references),
            attachments: attachment_drafts(&input.attachments),
            sensitive: self_mark_draft(input.sensitive, input.sensitive_reason),
        };
        match crate::content::prepare_comment(pool, boundary, staging, v.user_id, draft).await {
            Ok(prepared) => Ok(PrepareContentPayload::ok(prepared)),
            Err(e) => Ok(PrepareContentPayload::from_error("prepareComment", e)),
        }
    }

    /// Prepares one standalone Tag on existing content — the gesture
    /// that adds a topic after creation. There is no un-tag mutation:
    /// withdrawing a topic is a further Tag at `(0,0)`, which the
    /// current-topics fold reads as withdrawn (hashtag.md §4). Tagging
    /// is not restricted to the content's author; the read side is what
    /// separates the author's own declarations from third-party claims.
    async fn prepare_tag(
        &self,
        ctx: &Context<'_>,
        input: PrepareTagInput,
    ) -> async_graphql::Result<PreparePayload> {
        let v = member_viewer(ctx).await?;
        let pool = ctx.data::<PgPool>()?;
        let boundary = ctx.data::<StandInBoundary>()?;
        let staging = staging(ctx)?;
        match crate::topics::prepare_tag(
            pool,
            boundary,
            staging,
            v.user_id,
            input.target,
            &input.to_draft(),
        )
        .await
        {
            Ok(prepared) => Ok(PreparePayload {
                writes: Some(vec![PreparedWrite::from_prepared(prepared)]),
                user_errors: vec![],
            }),
            Err(crate::topics::TopicsError::BadInput(e)) => Ok(PreparePayload {
                writes: None,
                user_errors: vec![UserError::at(ErrorCode::BadInput, e.message, e.path)],
            }),
            Err(crate::topics::TopicsError::Prepare(e)) => Ok(PreparePayload {
                writes: None,
                user_errors: vec![UserError::from_onboarding(
                    "prepareTag",
                    &OnboardingError::from(e),
                    "",
                )],
            }),
            Err(e) => Ok(PreparePayload {
                writes: None,
                user_errors: vec![internal("prepareTag", e)],
            }),
        }
    }

    /// Prepares one standalone citation on existing content — a quote,
    /// an embed, or a mention, which are all one record distinguished
    /// only by the target's node class. Citing is not restricted to the
    /// artifact's author; the read side is what separates the carrier
    /// author's own citations from third-party ones.
    async fn prepare_reference(
        &self,
        ctx: &Context<'_>,
        input: PrepareReferenceInput,
    ) -> async_graphql::Result<PreparePayload> {
        let v = member_viewer(ctx).await?;
        let pool = ctx.data::<PgPool>()?;
        let boundary = ctx.data::<StandInBoundary>()?;
        let staging = staging(ctx)?;
        match crate::references::prepare_reference(
            pool,
            boundary,
            staging,
            v.user_id,
            input.artifact,
            &input.to_draft(),
        )
        .await
        {
            Ok(prepared) => Ok(PreparePayload {
                writes: Some(vec![PreparedWrite::from_prepared(prepared)]),
                user_errors: vec![],
            }),
            Err(e) => Ok(reference_refusal("prepareReference", e)),
        }
    }

    /// Prepares the withdrawal of one citation: the counter-records that
    /// net the viewer's `(artifact, target)` citation bundle to `(0, 0)`.
    /// Each is its own priced act, so the batch length is the gesture's
    /// cost — a citation revised upward several times needs more than one
    /// record to walk back, and quoting that count is the whole point of
    /// assembling the batch server-side rather than letting a client
    /// author a single negating record that would silently under-net.
    async fn prepare_reference_withdrawal(
        &self,
        ctx: &Context<'_>,
        input: PrepareReferenceWithdrawalInput,
    ) -> async_graphql::Result<PreparePayload> {
        let v = member_viewer(ctx).await?;
        let pool = ctx.data::<PgPool>()?;
        let boundary = ctx.data::<StandInBoundary>()?;
        let staging = staging(ctx)?;
        match crate::references::prepare_reference_withdrawal(
            pool,
            boundary,
            staging,
            v.user_id,
            input.artifact,
            input.target,
        )
        .await
        {
            Ok(prepared) => Ok(PreparePayload {
                writes: Some(
                    prepared
                        .into_iter()
                        .map(PreparedWrite::from_prepared)
                        .collect(),
                ),
                user_errors: vec![],
            }),
            Err(e) => Ok(reference_refusal("prepareReferenceWithdrawal", e)),
        }
    }

    /// Prepares a Comment edit: an ordinary-role Review at (0,0) — A
    /// leg to the genesis parent, terminal leg to the existing Comment
    /// (comment.md §4).
    async fn prepare_comment_edit(
        &self,
        ctx: &Context<'_>,
        input: PrepareCommentEditInput,
    ) -> async_graphql::Result<PrepareContentPayload> {
        let v = member_viewer(ctx).await?;
        let pool = ctx.data::<PgPool>()?;
        let boundary = ctx.data::<StandInBoundary>()?;
        let staging = staging(ctx)?;
        let draft = crate::content::CommentEditDraft {
            id: input.id,
            content: input.content,
            attachments: attachment_drafts(&input.attachments),
            sensitive: self_mark_draft(input.sensitive, input.sensitive_reason),
        };
        match crate::content::prepare_comment_edit(pool, boundary, staging, v.user_id, draft).await
        {
            Ok(prepared) => Ok(PrepareContentPayload::ok(prepared)),
            Err(e) => Ok(PrepareContentPayload::from_error("prepareCommentEdit", e)),
        }
    }

    /// Prepares an update of the viewer's profile — a parallel
    /// Registration, L1's own profile-update idiom: payload only, never
    /// identity (substrate.md §9). Chained behind the current head; one
    /// in-flight update per profile. A display name CoGra reserves
    /// answers DISPLAY_NAME_RESERVED on `displayName`, unless the account
    /// already holds it.
    async fn prepare_profile_update(
        &self,
        ctx: &Context<'_>,
        input: PrepareProfileUpdateInput,
    ) -> async_graphql::Result<PreparePayload> {
        let v = member_viewer(ctx).await?;
        let pool = ctx.data::<PgPool>()?;
        let boundary = ctx.data::<StandInBoundary>()?;
        let staging = staging(ctx)?;
        let draft = crate::profile::ProfileUpdateDraft {
            display_name: edit_field(input.display_name),
            bio: edit_field(input.bio),
            website_url: edit_field(input.website_url),
            avatar_media_id: image_field(input.avatar_media_id),
        };
        match crate::profile::prepare_profile_update(pool, boundary, staging, v.user_id, draft)
            .await
        {
            Ok(prepared) => Ok(PreparePayload {
                writes: Some(vec![PreparedWrite::from_prepared(prepared)]),
                user_errors: vec![],
            }),
            Err(ProfileError::BadInput { field, message }) => Ok(PreparePayload {
                writes: None,
                user_errors: vec![UserError::at(
                    ErrorCode::BadInput,
                    message,
                    vec![field.to_string()],
                )],
            }),
            Err(e @ ProfileError::DisplayNameReserved) => Ok(PreparePayload {
                writes: None,
                user_errors: vec![UserError::at(
                    ErrorCode::DisplayNameReserved,
                    e.to_string(),
                    vec!["displayName".to_string()],
                )],
            }),
            Err(ProfileError::Media(e)) => Ok(PreparePayload {
                writes: None,
                user_errors: vec![UserError::at(ErrorCode::BadInput, e.message, e.path)],
            }),
            Err(ProfileError::Prepare(e)) => Ok(PreparePayload {
                writes: None,
                user_errors: vec![UserError::from_onboarding(
                    "prepareProfileUpdate",
                    &OnboardingError::from(e),
                    "",
                )],
            }),
            Err(e) => Ok(PreparePayload {
                writes: None,
                user_errors: vec![internal("prepareProfileUpdate", e)],
            }),
        }
    }

    /// Relays the pre-signed proposals to L1's seal round trip. When the
    /// seal returns synchronously the payload's staged writes are
    /// already AWAITING_APPROVAL, verified act included. Verification
    /// failures surface as SIGNATURE_INVALID userErrors per proposal.
    /// Resubmitting a proposal already submitted is idempotent only for
    /// the exact signature first submitted; differing bytes refuse as
    /// BAD_INPUT.
    ///
    /// The API carries the content pair, so it checks the pair before
    /// relaying anything: a content nonce or dependency nonce of the wrong
    /// length, a content nonce equal to the dependency nonce or already
    /// used for another of the author's acts, or a payload past M_payload
    /// refuses the write as BAD_INPUT. Nothing is sent to L1 and the
    /// pre-commitment is not recorded.
    ///
    /// A carried write the landing released signs only once every asset
    /// it names is published to the live store; the submit runs that
    /// move. One whose move has not landed refuses as
    /// CARRIED_MEDIA_UNPUBLISHED, which is retryable: nothing was
    /// recorded, and the next submit resumes the move.
    ///
    /// A keyless account is refused rather than rendered: no staged write
    /// can exist for one, because the Registration stages only after the
    /// attach proof, so a missing key here is a client bug.
    async fn submit_proposals(
        &self,
        ctx: &Context<'_>,
        input: SubmitProposalsInput,
    ) -> async_graphql::Result<SubmitProposalsPayload> {
        let v = viewer(ctx)?;
        let limits = ctx.data::<RateLimitConfig>()?;
        if let Some(refusal) = past_the_longest_batch(input.proposals.len(), limits, "proposals") {
            return Ok(SubmitProposalsPayload {
                staged_writes: None,
                user_errors: vec![refusal],
            });
        }
        let pool = ctx.data::<PgPool>()?;
        let boundary = ctx.data::<StandInBoundary>()?;
        let areas = ctx.data::<MediaAreas>()?;
        let identity = store::actor_identity(pool, v.user_id)
            .await?
            .ok_or_else(unauthenticated)?;
        let author_pubkey = identity.actor_pubkey.ok_or_else(forbidden)?;
        let mut writes = Vec::with_capacity(input.proposals.len());
        let mut user_errors = Vec::new();
        for (i, proposal) in input.proposals.iter().enumerate() {
            let owned = match staged::load(pool, proposal.staged_write_id).await {
                Ok(w) if w.actor_id == v.user_id => w,
                Ok(_) | Err(staged::StagedError::NotFound(_) | staged::StagedError::Reaped(_)) => {
                    user_errors.push(UserError::at(
                        ErrorCode::NotFound,
                        "unknown staged write",
                        vec!["proposals".to_string(), i.to_string()],
                    ));
                    continue;
                }
                Err(e) => {
                    user_errors.push(internal_at("submitProposals", i, e));
                    continue;
                }
            };
            let blob = decode_b64("signature", &proposal.signature).and_then(|raw| {
                PreCommitmentBlob::decode(&raw).map_err(|_| {
                    UserError::at(
                        ErrorCode::BadInput,
                        "not a pre-commitment blob",
                        vec!["proposals".to_string(), i.to_string()],
                    )
                })
            });
            let blob = match blob {
                Ok(b) => b,
                Err(e) => {
                    user_errors.push(e);
                    continue;
                }
            };
            if let Err(e) = relay::gate_carried_media(pool, areas, &owned).await {
                user_errors.push(relay_error("submitProposals", e, "proposals", i));
                continue;
            }
            match relay::submit_pre_signed(
                boundary,
                pool,
                owned.id,
                PreSignedParts {
                    author_pubkey: author_pubkey.clone(),
                    content_nonce: blob.content_nonce,
                    dependency_nonce: blob.dependency_nonce,
                    pre_signature: blob.pre_signature,
                },
            )
            .await
            {
                Ok(_) => match staged::load(pool, owned.id).await {
                    Ok(w) => writes.push(StagedWriteType(w)),
                    Err(e) => user_errors.push(internal_at("submitProposals", i, e)),
                },
                Err(e) => user_errors.push(relay_error("submitProposals", e, "proposals", i)),
            }
        }
        if user_errors.is_empty() {
            Ok(SubmitProposalsPayload {
                staged_writes: Some(writes),
                user_errors,
            })
        } else {
            Ok(SubmitProposalsPayload {
                staged_writes: None,
                user_errors,
            })
        }
    }

    /// Relays the approval witnesses — only an approved act is orderable
    /// — and drives retries across epoch boundaries. Landing stays
    /// asynchronous; observe via `stagedWrite`. An entry whose approval
    /// may have reached the host without a recorded answer refuses as
    /// APPROVAL_OUTCOME_UNKNOWN, never as a code that says it did not
    /// work; re-sending the same approval is idempotent and settles it,
    /// for the write's whole life: the collection expires a write whose
    /// approval left only when a dependency it declares can never land.
    async fn approve_acts(
        &self,
        ctx: &Context<'_>,
        input: ApproveActsInput,
    ) -> async_graphql::Result<ApproveActsPayload> {
        let v = viewer(ctx)?;
        let limits = ctx.data::<RateLimitConfig>()?;
        if let Some(refusal) = past_the_longest_batch(input.approvals.len(), limits, "approvals") {
            return Ok(ApproveActsPayload {
                staged_writes: None,
                user_errors: vec![refusal],
            });
        }
        let pool = ctx.data::<PgPool>()?;
        let boundary = ctx.data::<StandInBoundary>()?;
        let mut writes = Vec::with_capacity(input.approvals.len());
        let mut user_errors = Vec::new();
        for (i, approval) in input.approvals.iter().enumerate() {
            let owned = match staged::load(pool, approval.staged_write_id).await {
                Ok(w) if w.actor_id == v.user_id => w,
                Ok(_) | Err(staged::StagedError::NotFound(_) | staged::StagedError::Reaped(_)) => {
                    user_errors.push(UserError::at(
                        ErrorCode::NotFound,
                        "unknown staged write",
                        vec!["approvals".to_string(), i.to_string()],
                    ));
                    continue;
                }
                Err(e) => {
                    user_errors.push(internal_at("approveActs", i, e));
                    continue;
                }
            };
            let signature = match decode_b64("signature", &approval.signature) {
                Ok(b) => b,
                Err(mut e) => {
                    e.field = Some(vec!["approvals".to_string(), i.to_string()]);
                    user_errors.push(e);
                    continue;
                }
            };
            match relay::submit_approval(boundary, pool, owned.id, signature).await {
                Ok(()) => match staged::load(pool, owned.id).await {
                    Ok(w) => writes.push(StagedWriteType(w)),
                    Err(e) => user_errors.push(relay_error(
                        "approveActs",
                        RelayError::OutcomeUnknown {
                            id: owned.id,
                            reason: format!("relayed, then the write could not be read: {e}"),
                        },
                        "approvals",
                        i,
                    )),
                },
                Err(e) => user_errors.push(relay_error("approveActs", e, "approvals", i)),
            }
        }
        if user_errors.is_empty() {
            Ok(ApproveActsPayload {
                staged_writes: Some(writes),
                user_errors,
            })
        } else {
            Ok(ApproveActsPayload {
                staged_writes: None,
                user_errors,
            })
        }
    }
}
