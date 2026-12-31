//! ´mod:module:onboarding´
//!
//! The applicant-as-account admission flow (auth.md "Account lifecycle";
//! invitations.md §4): link → registration (a real account + session) →
//! the key ceremony as a logged-in attach → any number of open paths, each
//! a member's queue entry → a vouch decision on a path: the admission burn
//! requested across the seam, settling asynchronously, the staged
//! Registration, and the voucher's Opinion, recorded by act id → the
//! Registration signed on the device, its approval leg relayed once the
//! burn settles → landing, when the Registration and the first
//! vouch-Opinion have both confirmed, flips the account to member.
//!
//! The backend orchestrates and relays; the applicant's own signatures
//! ground the actor, so nothing here can author for anyone.

use chrono::{DateTime, Duration, Utc};
use common::l1::census::Family;
use common::l1::crypto;
use common::l1::encoding::Encoder;
use common::l1::handshake::{BurnSettlement, BurnTicket, Micro};
use common::l1::identifier::NodeId;
use postgres_store::{PgPool, auth as store, staged};
use uuid::Uuid;

use crate::age::{AgeRefusal, DateOfBirth};
use crate::auth::{self, AuthConfig, IssuedSession};
use crate::l1::L1Boundary;
use crate::mailer::{Mailer, letters};
use crate::prepare::{self, Gesture, PrepareError, StageOn, Target};
use crate::ratelimit::{SigningClass, SigningRateLimit};
use crate::relay::RelayError;

/// A never-verified account expires this long after registration
/// (auth.md "Expiry"); past the bound it is dead — reapable, and
/// replaceable in place by a registration claiming its handle or email.
pub const UNVERIFIED_TTL_DAYS: i64 = 7;

/// The moment before which a never-verified account counts as dead.
pub(crate) fn dead_before() -> DateTime<Utc> {
    Utc::now() - Duration::days(UNVERIFIED_TTL_DAYS)
}

/// Operational knobs of the admission flow.
#[derive(Clone)]
pub struct OnboardingConfig {
    /// The community-funded admission burn per approved applicant, in
    /// micro-units (`ADMISSION_BURN_MICRO`, development.md). An
    /// operational value until the economics slice wires the subsidy
    /// machinery; sized like the genesis cast's funding by default, so
    /// that no account runs out while the stand-in runs: 10^14 µ buys
    /// about 1.99 billion acts at the reference θ (50,186 µ), and an i64
    /// balance holds 92,233 such credits before it would overflow.
    pub admission_burn_micro: i64,
    /// The staged-write GC bound the prepare legs report.
    pub gc_after_epochs: i64,
}

impl Default for OnboardingConfig {
    fn default() -> Self {
        Self {
            admission_burn_micro: 100_000_000_000_000,
            gc_after_epochs: crate::ingest::DEFAULT_GC_AFTER_EPOCHS,
        }
    }
}

/// Flow refusals, named by their api-spec `ErrorCode`.
#[derive(Debug, thiserror::Error)]
pub enum OnboardingError {
    #[error("invite link invalid, expired, revoked, or consumed")]
    InviteUnusable,
    /// The ask link stages nobody for this caller: unknown, its account
    /// landed, or an application of it already open in the caller's
    /// queue. The client names the case by re-reading `askLinkCheck`.
    #[error("ask link unknown, or its applicant is landed or already waiting in your own queue")]
    AskLinkUnusable,
    #[error("handle already taken")]
    HandleTaken,
    #[error("the email already belongs to an account")]
    EmailInUse,
    /// The date of birth is under the minimum age. The message names
    /// neither an age nor a date (auth.md "The age check").
    #[error("the account can't be created")]
    Underage,
    #[error("{0}")]
    WeakPassword(String),
    /// A `BAD_INPUT` refusal pinned to a field path.
    #[error("{message}")]
    BadInput {
        field: &'static str,
        message: String,
    },
    /// The viewer's account state does not permit the gesture — a
    /// transport-tier FORBIDDEN at the mutation layer (api-spec
    /// "Authentication").
    #[error("the account state does not permit this")]
    Forbidden,
    /// The submitted key is already bound to a different account — an
    /// address binds at most one account (auth.md §Application step 3).
    #[error("the key already belongs to another account")]
    ActorKeyInUse,
    #[error("verification token invalid or expired")]
    VerificationTokenInvalid,
    #[error("write rule: balance {balance} below the act price {theta}")]
    WriteRule { balance: Micro, theta: Micro },
    /// The write rule priced over a whole batch (D19) — the same account
    /// state, quoted as the gesture the author authored.
    #[error(
        "write rule: balance {balance} cannot carry this batch — {acts} acts at the act price {theta}"
    )]
    BatchWriteRule {
        balance: Micro,
        theta: Micro,
        acts: usize,
    },
    /// The account's signing rate limit cannot carry the gesture right now —
    /// a write-rule refusal the author waits out.
    #[error("write rule: the signing rate limit cannot carry this batch right now")]
    SigningRateLimit,
    /// An approval batch that would fund fresh addresses did not fit the
    /// voucher's rate limits — the signing rate limit and the admission funding
    /// rate limit are charged as one, so either may be the one that is full.
    /// The same write-rule refusal, waited out the same way.
    #[error(
        "write rule: the signing rate limit or the admission funding rate limit cannot carry this batch right now"
    )]
    FundingRateLimit,
    #[error("signature invalid: {0}")]
    SignatureInvalid(String),
    #[error("staged write expired; the flow re-stages on next poll")]
    StagedWriteExpired,
    #[error(transparent)]
    Auth(#[from] auth::AuthError),
    #[error(transparent)]
    Storage(#[from] sqlx::Error),
    #[error("internal: {0}")]
    Internal(String),
}

impl From<PrepareError> for OnboardingError {
    fn from(e: PrepareError) -> Self {
        match e {
            PrepareError::WriteRule { balance, theta } => {
                OnboardingError::WriteRule { balance, theta }
            }
            PrepareError::BatchWriteRule {
                balance,
                theta,
                acts,
            } => OnboardingError::BatchWriteRule {
                balance,
                theta,
                acts,
            },
            PrepareError::SigningRateLimit => OnboardingError::SigningRateLimit,
            PrepareError::Formation(m) => OnboardingError::BadInput {
                field: "input",
                message: m,
            },
            other => OnboardingError::Internal(other.to_string()),
        }
    }
}

impl From<RelayError> for OnboardingError {
    fn from(e: RelayError) -> Self {
        match e {
            RelayError::SignatureInvalid(m) => OnboardingError::SignatureInvalid(m),
            RelayError::Wedged(_) => OnboardingError::StagedWriteExpired,
            other => OnboardingError::Internal(other.to_string()),
        }
    }
}

/// The registration form (api-spec `register`): the invite capability,
/// the login triple and the date of birth.
#[derive(Debug, Clone)]
pub struct RegistrationInput {
    pub invite_link: Uuid,
    pub handle: String,
    pub email: String,
    pub password: String,
    pub device_label: Option<String>,
    /// `YYYY-MM-DD`; a form without one is refused.
    pub date_of_birth: Option<DateOfBirth>,
}

/// A registered account: an ordinary session, plus when the account
/// expires unless its email is verified.
pub struct RegisteredAccount {
    pub session: IssuedSession,
    pub expires_at: DateTime<Utc>,
}

/// Registers a real account through an invite link (auth.md §Application
/// step 2): the actor row (no key yet), the credentials in the applicant
/// state, and the application row, then an ordinary session. Handle and
/// email conflicts surface here, at the form. Pure L2 — nothing touches
/// L1.
///
/// A reserved handle ([`crate::reserved`]) is refused as a held one is,
/// at the same point in the flow, so every earlier refusal answers first
/// for both alike and the client cannot tell the two causes apart.
///
/// The two clocks are independent (auth.md "Expiry"): the link's expiry
/// bounds registration through it, the account dies unverified on its own
/// clock, and the application row carries none. The verification mail
/// carries the link URL (auth.md "Link URLs").
///
/// The age check answers first, before the password is looked up or any
/// store is read, and the date of birth goes no further than it: from here
/// on only the fact that the check passed is left.
pub async fn register(
    pool: &PgPool,
    auth_cfg: &AuthConfig,
    mailer: &dyn Mailer,
    corpus: &dyn crate::breach::BreachCorpus,
    web_origin: &str,
    input: RegistrationInput,
) -> Result<RegisteredAccount, OnboardingError> {
    check_age(input.date_of_birth.as_ref())?;
    let handle = auth::normalize_handle(&input.handle).map_err(|m| OnboardingError::BadInput {
        field: "handle",
        message: m.to_string(),
    })?;
    let email = auth::normalize_email(&input.email).map_err(|m| OnboardingError::BadInput {
        field: "email",
        message: m.to_string(),
    })?;
    auth::validate_new_password(corpus, &input.password)
        .await
        .map_err(OnboardingError::WeakPassword)?;
    let device_label = auth::checked_device_label(input.device_label.as_deref()).map_err(|m| {
        OnboardingError::BadInput {
            field: "deviceLabel",
            message: m.to_string(),
        }
    })?;
    if !store::invite_link_usable(pool, input.invite_link).await? {
        return Err(OnboardingError::InviteUnusable);
    }
    let link = store::invite_link(pool, input.invite_link)
        .await?
        .ok_or(OnboardingError::InviteUnusable)?;

    let password_hash = auth::hash_password(&input.password)?;
    if crate::reserved::is_reserved_handle(&handle) {
        return Err(OnboardingError::HandleTaken);
    }
    let verification = auth::new_secret();
    let account_id = Uuid::new_v4();
    let outcome = store::register_account(
        pool,
        account_id,
        Uuid::new_v4(),
        link.id,
        &handle,
        &email,
        &password_hash,
        &verification.hash,
        dead_before(),
    )
    .await?;
    match outcome {
        store::RegisterOutcome::Created => {}
        store::RegisterOutcome::InviteUnusable => return Err(OnboardingError::InviteUnusable),
        store::RegisterOutcome::HandleTaken => return Err(OnboardingError::HandleTaken),
        store::RegisterOutcome::EmailInUse => return Err(OnboardingError::EmailInUse),
    }

    mailer
        .send(letters::signup_verification_mail(
            email,
            web_origin,
            &verification.token,
        ))
        .await;
    let session = auth::issue_session(pool, auth_cfg, account_id, device_label.as_deref()).await?;
    Ok(RegisteredAccount {
        session,
        expires_at: Utc::now() + Duration::days(UNVERIFIED_TTL_DAYS),
    })
}

/// The age check of a registration, on the server's UTC date (auth.md "The
/// age check").
fn check_age(date_of_birth: Option<&DateOfBirth>) -> Result<(), OnboardingError> {
    let refused = |message: String| OnboardingError::BadInput {
        field: "dateOfBirth",
        message,
    };
    let Some(date_of_birth) = date_of_birth else {
        return Err(refused("a date of birth is required".into()));
    };
    date_of_birth
        .check(Utc::now().date_naive())
        .map_err(|refusal| match refusal {
            AgeRefusal::NotADate => refused(refusal.to_string()),
            AgeRefusal::Underage => OnboardingError::Underage,
        })
}

/// Proves the account's address. On the unverified carve-out the token
/// is the pending change's link, so opening it also moves the address —
/// in one step, colliding as EmailInUse when another account took the
/// address meanwhile (auth.md "The unverified carve-out"). A carve-out
/// link whose change ended, or a link the change replaced, is just an
/// invalid token: the landing never says which.
pub async fn verify_email(pool: &PgPool, token: &str) -> Result<(), OnboardingError> {
    let hash = auth::hash_of(token);
    if let Some(change) = store::email_change_by_token(pool, &hash).await? {
        if change.requires_code || change.end().is_some() {
            return Err(OnboardingError::VerificationTokenInvalid);
        }
        store::confirm_email_change_link(pool, change.id).await?;
        return match store::apply_email_change(pool, change.id, dead_before()).await? {
            store::EmailChangeApply::Applied => Ok(()),
            store::EmailChangeApply::EmailInUse => Err(OnboardingError::EmailInUse),
            store::EmailChangeApply::NotReady | store::EmailChangeApply::Ended(_) => {
                Err(OnboardingError::VerificationTokenInvalid)
            }
        };
    }
    store::verify_account_email(pool, &hash, dead_before())
        .await?
        .map(|_| ())
        .ok_or(OnboardingError::VerificationTokenInvalid)
}

/// Deliberately silent: succeeds whether or not an account exists, so
/// the verb reveals nothing (api-spec "the two silent verbs").
///
/// While an unverified carve-out change is pending, the account's
/// verification link lives at the new address (auth.md "The unverified
/// carve-out"), so the resend rotates that link and mails the new
/// address; the replaced address gets nothing and its link stays dead.
/// A frozen account is sent nothing: its link would verify nothing
/// (auth.md "A frozen account").
///
/// The carve-out has no code side, so the code hash the store is offered
/// is never written.
pub async fn resend_verification(
    pool: &PgPool,
    mailer: &dyn Mailer,
    web_origin: &str,
    email: &str,
) -> Result<(), OnboardingError> {
    let Ok(email) = auth::normalize_email(email) else {
        return Ok(());
    };
    let Some(account_id) = store::unverified_account_by_email(pool, &email, dead_before()).await?
    else {
        return Ok(());
    };
    if postgres_store::freeze::standing(pool, account_id)
        .await?
        .is_some()
    {
        return Ok(());
    }
    let fresh = auth::new_secret();
    let to = match store::pending_email_change(pool, account_id).await? {
        Some(change) if !change.requires_code => {
            let sent = store::resend_email_change(
                pool,
                account_id,
                store::EmailChangeSecrets {
                    original_code_hash: &fresh.hash,
                    new_email_token_hash: &fresh.hash,
                },
            )
            .await?;
            if !sent.link {
                return Ok(());
            }
            change.new_email
        }
        _ => {
            store::rotate_verification_token(pool, account_id, &fresh.hash).await?;
            email
        }
    };
    mailer
        .send(letters::resend_verification_mail(
            to,
            web_origin,
            &fresh.token,
        ))
        .await;
    Ok(())
}

/// Attaches the device-minted actor identity to the viewer's account
/// (auth.md §Application step 3; the mutation doc carries the contract).
/// ActorKeyInUse guards against a duplicate Registration wedging the
/// second admission behind an unlandable record.
///
/// The ceremony's two outputs must cohere: the submitted address has
/// to be the one the submitted public key controls. Approval funds an
/// admission burn to that address, and funding one the key cannot spend
/// from would strand the admission (substrate.md §6) — which is also why
/// the key is replaceable only until the address is funded.
pub async fn attach_actor_key(
    pool: &PgPool,
    account_id: Uuid,
    actor_pubkey: Vec<u8>,
    address: String,
) -> Result<(), OnboardingError> {
    let verifying =
        crypto::verifying_key_from_bytes(&actor_pubkey).ok_or(OnboardingError::BadInput {
            field: "actorPubkey",
            message: "not a valid public key".into(),
        })?;
    if crypto::address_of(&verifying) != address {
        return Err(OnboardingError::BadInput {
            field: "realizationAddress",
            message: "address does not belong to the submitted key".into(),
        });
    }
    match store::attach_actor_key(pool, account_id, &actor_pubkey, &address).await? {
        store::AttachOutcome::Attached => Ok(()),
        store::AttachOutcome::KeyInUse => Err(OnboardingError::ActorKeyInUse),
        store::AttachOutcome::Refused => Err(OnboardingError::Forbidden),
    }
}

/// A refusal from an approval batch, and where it belongs: an entry's
/// index, or `None` when the batch as a whole is refused and no single
/// entry is at fault.
pub type ApprovalFault = (Option<usize>, OnboardingError);

/// One approval: the application plus the stance values the inviter
/// picks for it and commits.
#[derive(Debug, Clone)]
pub struct Approval {
    pub application: Uuid,
    pub p_d: f64,
    pub p_i: f64,
}

/// Approves applications: marks each approval, runs the admission
/// sequence backend-side (the funding claim and burn request + staged
/// Registration), and prepares the inviter's own Opinion records — the
/// vouch is the inviter's signature, never a server write (api-spec
/// `approveApplicants`).
///
/// Every entry is validated before any is executed, and the whole batch
/// is put to the write rule — the inviter's balance, signing rate limit, and
/// admission funding rate limit — before any of it is staged or burned (D19):
/// an inviter who cannot afford five vouches is refused five rather than
/// discovering it on the third. Failures after that pass are per-entry:
/// the approvals that already executed stand, and their repair path is
/// the applicant's own status poll.
///
/// An application named twice is one vouch: a repeat with the same
/// stance is dropped before anything is read or priced, so it is charged
/// once; a repeat with a different stance is refused at the repeat, since
/// keeping either pick would silently drop the other.
pub async fn approve_applicants<B: L1Boundary>(
    pool: &PgPool,
    boundary: &B,
    cfg: &OnboardingConfig,
    limits: &SigningRateLimit,
    inviter: Uuid,
    approvals: &[Approval],
) -> Result<Vec<prepare::Prepared>, Vec<ApprovalFault>> {
    let mut errors = Vec::new();
    let mut first_naming: std::collections::HashMap<Uuid, &Approval> =
        std::collections::HashMap::with_capacity(approvals.len());
    let mut unique: Vec<(usize, &Approval)> = Vec::with_capacity(approvals.len());
    for (i, approval) in approvals.iter().enumerate() {
        match first_naming.get(&approval.application) {
            None => {
                first_naming.insert(approval.application, approval);
                unique.push((i, approval));
            }
            Some(seen) if seen.p_d == approval.p_d && seen.p_i == approval.p_i => {}
            Some(_) => errors.push((
                Some(i),
                OnboardingError::BadInput {
                    field: "application",
                    message: "the application is named twice with different stances".into(),
                },
            )),
        }
    }
    if !errors.is_empty() {
        return Err(errors);
    }

    let mut applications = Vec::with_capacity(unique.len());
    for &(i, approval) in &unique {
        match validate_approval(pool, inviter, approval).await {
            Ok(application) => applications.push(application),
            Err(e) => errors.push((Some(i), e)),
        }
    }
    if !errors.is_empty() {
        return Err(errors);
    }

    if let Err(e) = price_batch(pool, boundary, limits, inviter, &applications).await {
        return Err(vec![(None, e)]);
    }

    let mut prepared = Vec::with_capacity(unique.len());
    for (&(i, approval), application) in unique.iter().zip(applications) {
        match approve_one(pool, boundary, cfg, inviter, approval, &application).await {
            Ok(opinion) => prepared.push(opinion),
            Err(e) => {
                errors.push((Some(i), e));
            }
        }
    }
    if errors.is_empty() {
        Ok(prepared)
    } else {
        Err(errors)
    }
}

fn unknown_application() -> OnboardingError {
    OnboardingError::BadInput {
        field: "application",
        message: "unknown application".into(),
    }
}

/// The application, when it sits in `approver`'s queue — the row's own
/// approver, whichever end of the funnel staged it: the invite link's
/// issuer, or the member who took the account up from its ask link. An
/// account with several open paths is approvable on each by that path's
/// approver only.
///
/// The approval queue is approver-visible only, so someone else's queue
/// reads as an unknown application rather than a refusal — the two are
/// deliberately indistinguishable to the caller.
async fn queued_application(
    pool: &PgPool,
    approver: Uuid,
    id: Uuid,
) -> Result<store::Application, OnboardingError> {
    let application = store::application(pool, id)
        .await?
        .ok_or_else(unknown_application)?;
    if application.approver_id != approver {
        return Err(unknown_application());
    }
    Ok(application)
}

/// Refuses an application its approver has already answered, naming the
/// answer: approved (landed included) or rejected (api-spec
/// `approveApplicants`, `rejectApplication`).
fn still_waiting(application: &store::Application) -> Result<(), OnboardingError> {
    let answered = if application.approved_at.is_some() {
        "already approved"
    } else if application.rejected_at.is_some() {
        "already rejected"
    } else {
        return Ok(());
    };
    Err(OnboardingError::BadInput {
        field: "application",
        message: answered.into(),
    })
}

/// Refuses a path whose account already landed through another path: it
/// left its queue at the landing (seam 099 ruling 67), and no decision on
/// it means anything any more.
async fn not_landed_elsewhere(
    pool: &PgPool,
    application: &store::Application,
) -> Result<(), OnboardingError> {
    if store::account_landed(pool, application.account_id).await? {
        return Err(OnboardingError::BadInput {
            field: "application",
            message: "the applicant has already landed".into(),
        });
    }
    Ok(())
}

/// The refusal of an application that is waiting yet can no longer be
/// approved — its account's deletion executed, or the gate refused it for
/// a reason the row does not show.
fn no_longer_approvable() -> OnboardingError {
    OnboardingError::BadInput {
        field: "application",
        message: "no longer approvable".into(),
    }
}

/// Refuses a path whose account's deletion executed: a deleted account
/// left every vouch surface, and an approval would fund and stage a
/// Registration no device can ever sign. A deletion still in its grace
/// can be cancelled, so it refuses nothing.
async fn not_deleted(
    pool: &PgPool,
    application: &store::Application,
) -> Result<(), OnboardingError> {
    if store::account_deletion_executed(pool, application.account_id).await? {
        return Err(no_longer_approvable());
    }
    Ok(())
}

/// Names why a gated mark found the row no longer waiting — the loser of
/// a race against an approval, a rejection, a landing or an executed
/// deletion reads the winner's answer.
async fn answered_meanwhile(pool: &PgPool, id: Uuid) -> OnboardingError {
    match store::application(pool, id).await {
        Ok(Some(application)) => match still_waiting(&application) {
            Err(answered) => answered,
            Ok(()) => match not_landed_elsewhere(pool, &application).await {
                Err(landed) => landed,
                Ok(()) => no_longer_approvable(),
            },
        },
        Ok(None) => unknown_application(),
        Err(e) => e.into(),
    }
}

/// Takes up an ask link (auth.md "The ask link"): stages its applicant
/// as a waiting application in the caller's own queue — the ask
/// direction's answer to `register`, a deliberate call and never a side
/// effect of opening the link. It writes only the queue entry: no
/// approvability is required, nothing is approved, signed or spent, and
/// the entry waits with no timer. A live application in another member's
/// queue never refuses (EC-R3).
pub async fn stage_applicant(
    pool: &PgPool,
    approver: Uuid,
    ask_link: Uuid,
) -> Result<store::Application, OnboardingError> {
    match store::stage_application(pool, Uuid::new_v4(), ask_link, approver).await? {
        store::StageOutcome::Staged(application) => Ok(application),
        store::StageOutcome::Unknown
        | store::StageOutcome::Landed
        | store::StageOutcome::OpenWithApprover => Err(OnboardingError::AskLinkUnusable),
    }
}

/// Closes one application in the approver's own queue without approving
/// it (auth.md "Rejection"): the row is marked rejected and nothing else
/// changes. The account keeps its login, its reads and its attached key,
/// and a single-use invite link it came through stays used up.
///
/// An unknown and a foreign application read alike; an approved or
/// already-rejected one refuses, naming which. The store's waiting
/// predicate is the concurrency gate, so a rejection racing an approval
/// leaves exactly one of the two marks.
pub async fn reject_application(
    pool: &PgPool,
    approver: Uuid,
    id: Uuid,
) -> Result<store::Application, OnboardingError> {
    let application = queued_application(pool, approver, id).await?;
    still_waiting(&application)?;
    if !store::reject_application(pool, application.id, approver).await? {
        return Err(answered_meanwhile(pool, application.id).await);
    }
    store::application(pool, application.id)
        .await?
        .ok_or_else(|| OnboardingError::Internal("application vanished at rejection".into()))
}

/// Checks one approval is the inviter's to make and still live.
async fn validate_approval(
    pool: &PgPool,
    inviter: Uuid,
    approval: &Approval,
) -> Result<store::Application, OnboardingError> {
    if !(-1.0..=1.0).contains(&approval.p_d) || !(-1.0..=1.0).contains(&approval.p_i) {
        return Err(OnboardingError::BadInput {
            field: "pDirected",
            message: "stance parameters must lie in [-1, 1]".into(),
        });
    }
    let application = queued_application(pool, inviter, approval.application).await?;
    still_waiting(&application)?;
    not_landed_elsewhere(pool, &application).await?;
    not_deleted(pool, &application).await?;
    if !application.email_verified {
        return Err(OnboardingError::BadInput {
            field: "application",
            message: "email not verified".into(),
        });
    }
    if !application.key_attached {
        return Err(OnboardingError::BadInput {
            field: "application",
            message: "no key attached".into(),
        });
    }
    Ok(application)
}

/// Executes one validated approval: marks it, runs the admission
/// sequence, prepares the inviter's vouching Opinion, and records the
/// vouch by that Opinion's act id — the act the landing predicate waits
/// for (EC-R2; seam 099 ruling 71).
///
/// Marking is the concurrency gate — a concurrent duplicate approval or
/// rejection loses on the waiting guard, before any burn. The whole
/// sequence holds the account lock, so decisions on any of the account's
/// paths serialize: one funding, one admission Registration, and every
/// vouch's Opinion depends on that one Registration — the edges race only
/// on L1, where the first to land wins. Holding the lock from mark to
/// vouch is also what lets every other lock holder treat a mark with no
/// vouch as dead. A sequence that fails after the mark clears it again,
/// so the path waits rather than reading approved with nothing in play.
///
/// An account deleted since its validation is refused before anything is
/// funded or staged: one deleted whole (an unfunded applicant) has no
/// credentials row left to lock and reads as an unknown application; a
/// husk whose deletion executed fails the mark's gate, which re-checks it
/// under this lock, and reads `no longer approvable`. The batch was
/// already priced, and nothing refunds the entry's unit.
///
/// The Opinion depends on the Registration, so it orders after the anchor
/// it vouches for (invitations.md §2), and it is signable at once whether
/// or not the burn has settled: the Registration's relay waits for the
/// funding, not the vouch.
async fn approve_one<B: L1Boundary>(
    pool: &PgPool,
    boundary: &B,
    cfg: &OnboardingConfig,
    inviter: Uuid,
    approval: &Approval,
    application: &store::Application,
) -> Result<prepare::Prepared, OnboardingError> {
    let mut lock = pool.begin().await?;
    if !store::lock_account(&mut lock, application.account_id).await? {
        return Err(unknown_application());
    }
    let Some(account_id) = store::approve_application(pool, application.id).await? else {
        return Err(answered_meanwhile(pool, application.id).await);
    };
    let vouched = vouch(
        pool,
        boundary,
        cfg,
        inviter,
        approval,
        application.id,
        account_id,
    )
    .await;
    if vouched.is_err()
        && let Err(e) = store::unmark_unvouched(pool, application.id).await
    {
        tracing::error!(
            application = %application.id,
            error = %e,
            "a failed approval's mark could not be cleared; the next lock holder heals it"
        );
    }
    lock.commit().await?;
    vouched
}

/// The marked half of [`approve_one`], under its lock: stage, prepare the
/// Opinion, record the vouch.
async fn vouch<B: L1Boundary>(
    pool: &PgPool,
    boundary: &B,
    cfg: &OnboardingConfig,
    inviter: Uuid,
    approval: &Approval,
    application_id: Uuid,
    account_id: Uuid,
) -> Result<prepare::Prepared, OnboardingError> {
    let registration =
        stage_admission_locked(pool, boundary, cfg, account_id, Some(inviter)).await?;
    let applicant_address = actor_address(pool, account_id).await?;
    let inviter_address = actor_address(pool, inviter).await?;
    let opinion = prepare::prepare(
        boundary,
        pool,
        cfg.gc_after_epochs,
        inviter,
        Gesture {
            author: inviter_address,
            family: Family::Opinion,
            middle: None,
            target: Target::Node(NodeId::Prof(applicant_address)),
            p_d: approval.p_d,
            p_i: approval.p_i,
            settlement_ref: None,
            license: None,
            asserted_parents: vec![],
            deps: vec![registration.proposal.body.act_id()],
            payload: vec![],
            node: None,
        },
    )
    .await?;
    store::record_vouch(
        pool,
        application_id,
        inviter,
        &opinion.proposal.body.act_id().to_string(),
    )
    .await?;
    Ok(opinion)
}
/// The inviter's own vouches, put to the write rule as one gesture (D19):
/// the batch's solvency, then its signing rate limit and its admission
/// funding rate limit, charged as one.
///
/// The funding rate limit counts only the entries that would claim a fresh
/// funding row — an applicant whose address is already funded costs the
/// fund nothing. The count is read before the claims, so a concurrent
/// approval that funds one of these addresses first can only make it an
/// overcharge, never an outflow the rate limit did not count.
async fn price_batch<B: L1Boundary>(
    pool: &PgPool,
    boundary: &B,
    limits: &SigningRateLimit,
    inviter: Uuid,
    applications: &[store::Application],
) -> Result<(), OnboardingError> {
    let address = actor_address(pool, inviter).await?;
    prepare::check_batch_solvency(boundary, &address, applications.len()).await?;

    let mut applicants = Vec::with_capacity(applications.len());
    for application in applications {
        let applicant = actor_address(pool, application.account_id).await?;
        if !applicants.contains(&applicant) {
            applicants.push(applicant);
        }
    }
    let funded = store::funded_addresses(pool, &applicants).await?;
    let fresh = applicants.iter().filter(|a| !funded.contains(a)).count();

    let fits = crate::ratelimit::spend_signing_and_funding(
        pool,
        limits,
        inviter,
        &[(SigningClass::Approval, applications.len())],
        fresh,
    )
    .await?;
    match (fits, fresh) {
        (true, _) => Ok(()),
        (false, 0) => Err(OnboardingError::SigningRateLimit),
        (false, _) => Err(OnboardingError::FundingRateLimit),
    }
}

/// The attached address of an actor row; Internal when the actor is
/// missing or keyless — callers only reach here past the attach proof.
async fn actor_address(pool: &PgPool, actor_id: Uuid) -> Result<String, OnboardingError> {
    crate::nodes::required_address(pool, actor_id)
        .await
        .map_err(|e| OnboardingError::Internal(e.to_string()))
}

/// The interim Registration payload until the Peer Content Envelope
/// arrives with the content slice: version + display name (= handle at
/// landing, decision D9).
fn registration_payload(handle: &str) -> Vec<u8> {
    let mut e = Encoder::new();
    e.array(2);
    e.uint(1);
    e.text(handle);
    e.finish()
}

/// Idempotently brings an approved application to "staged and funded":
/// the address's admission funding (claimed, and its burn requested
/// across the seam) and the staged Registration, staged under the
/// applicant's own actor row. Also the repair path — a crash between
/// approval and staging heals on the applicant's next status poll
/// (`User.application`), which passes no `trigger`.
///
/// Reachable concurrently from every approval of the account and from
/// that poll; serialized on the **account** (`store::lock_account`), so
/// the sequence runs at most once at a time per account whichever path
/// it comes through. The transaction exists only to hold that lock — the
/// writes below it commit on their own connections — so a loser queues
/// there and then finds the winner's work: the staged admission row, and
/// the funding row.
///
/// Only the unchained Registration counts as the admission one. A profile
/// update is also `Family::Registration` but always asserts its chain
/// parent (substrate.md §9), so it must neither satisfy the
/// already-staged check nor hide the admission row behind itself.
///
/// The funding guard is the address's funding row, never the B_i read: a
/// realization that settles a burn after a delay publishes a balance that
/// reads zero while the burn is pending, so a guard on B_i would burn
/// again on every retry and poll in that window. Only the inserter of the
/// row requests the burn; a request lost to a crash or a transient
/// realization error leaves the row ticketless, and the settlement pass
/// re-requests it under the same key, so the realization burns once.
///
/// This is the poll's entry, account-scoped (EC-R2): it runs while the
/// account is an applicant with some path holding a live vouch, whichever
/// path that is, and it re-stages only the Registration — it never
/// prepares anyone's Opinion. Under the lock it first returns to waiting
/// any path whose mark lost its vouch (an approval that died between the
/// two). An approval stages through [`stage_admission_locked`] inside its
/// own hold of the lock instead.
pub async fn ensure_admission_staged<B: L1Boundary>(
    pool: &PgPool,
    boundary: &B,
    cfg: &OnboardingConfig,
    account_id: Uuid,
) -> Result<prepare::Prepared, OnboardingError> {
    let mut lock = pool.begin().await?;
    if !store::lock_account(&mut lock, account_id).await? {
        return Err(OnboardingError::Internal(
            "account vanished at staging".into(),
        ));
    }
    store::heal_unvouched_marks(&mut lock, account_id).await?;
    let Some(current) = store::current_application_for(pool, account_id).await? else {
        return Err(not_vouched());
    };
    if current.approved_at.is_none() || current.landed_at.is_some() {
        return Err(not_vouched());
    }
    let prepared = stage_admission_locked(pool, boundary, cfg, account_id, None).await?;
    lock.commit().await?;
    Ok(prepared)
}

fn not_vouched() -> OnboardingError {
    OnboardingError::BadInput {
        field: "application",
        message: "no live vouch on an applicant's path".into(),
    }
}

/// The admission sequence proper — funding, then the staged Registration
/// — for an account whose lock the caller holds.
async fn stage_admission_locked<B: L1Boundary>(
    pool: &PgPool,
    boundary: &B,
    cfg: &OnboardingConfig,
    account_id: Uuid,
    trigger: Option<Uuid>,
) -> Result<prepare::Prepared, OnboardingError> {
    if let Some(existing) = staged::list_for_actor(pool, account_id)
        .await
        .map_err(|e| OnboardingError::Internal(e.to_string()))?
        .into_iter()
        .find(|w| {
            w.proposal.body.family == Family::Registration
                && w.state != staged::StagedState::Expired
                && w.proposal.body.asserted_parents.is_empty()
        })
    {
        return Ok(prepare::Prepared {
            id: existing.id,
            proposal: existing.proposal,
            gc_after_epochs: cfg.gc_after_epochs,
        });
    }

    let address = actor_address(pool, account_id).await?;
    let handle = store::actor_identity(pool, account_id)
        .await?
        .ok_or_else(|| OnboardingError::Internal("account vanished at staging".into()))?
        .handle;
    if let Some(key) = store::claim_admission_funding(
        pool,
        &address,
        account_id,
        trigger,
        cfg.admission_burn_micro,
    )
    .await?
        && let Some(ticket) =
            request_burn(pool, boundary, &address, cfg.admission_burn_micro, key).await?
    {
        stamp_if_settled(pool, boundary, &address, &ticket).await?;
    }
    let funding = store::admission_funding(pool, &address)
        .await?
        .ok_or_else(|| OnboardingError::Internal("funding row vanished at staging".into()))?;
    if funding.failed_at.is_some() {
        return Err(OnboardingError::Internal(format!(
            "the admission funding of {address} failed on the realization; \
             no Registration is staged that could never be paid for"
        )));
    }

    let prepared = prepare::prepare_funded_admission(
        boundary,
        pool,
        cfg.gc_after_epochs,
        account_id,
        Gesture {
            author: address.clone(),
            family: Family::Registration,
            middle: None,
            target: Target::Node(NodeId::Prof(address)),
            p_d: 1.0,
            p_i: 1.0,
            settlement_ref: None,
            license: None,
            asserted_parents: vec![],
            deps: vec![],
            payload: registration_payload(&handle),
            node: None,
        },
    )
    .await?;
    Ok(prepared)
}

/// Sends one burn request under the funding's key and records it — the
/// attempt always, the ticket when the realization answered. A refused
/// request is logged, not raised: the funding row stands, and the
/// settlement pass re-requests under the same key, so an approval or a
/// poll is never refused for a realization's transient trouble and the
/// realization still burns once.
async fn request_burn<B: L1Boundary>(
    pool: &PgPool,
    boundary: &B,
    address: &str,
    amount_micro: i64,
    key: Uuid,
) -> Result<Option<BurnTicket>, OnboardingError> {
    match boundary
        .request_admission_burn(address, amount_micro, key)
        .await
    {
        Ok(ticket) => {
            store::record_funding_request(pool, address, Some(&ticket.0)).await?;
            Ok(Some(ticket))
        }
        Err(e) => {
            tracing::warn!(
                address,
                error = %e,
                "admission burn request failed; the settlement pass re-requests it under the same key"
            );
            store::record_funding_request(pool, address, None).await?;
            Ok(None)
        }
    }
}

/// Reads a ticket's settlement once and stamps the funding settled if the
/// burn is already pinned — so a realization that settles at once (the
/// stand-in at its default delay) leaves nothing for the relay to hold
/// and no wait on the next ingestion pass. Anything else is left to the
/// settlement pass, which owns the failure stamp and its log line; a
/// failed read here changes nothing.
async fn stamp_if_settled<B: L1Boundary>(
    pool: &PgPool,
    boundary: &B,
    address: &str,
    ticket: &BurnTicket,
) -> Result<bool, OnboardingError> {
    match boundary.burn_settlement(ticket).await {
        Ok(BurnSettlement::Settled { .. }) => {
            store::mark_funding_settled(pool, address).await?;
            Ok(true)
        }
        _ => Ok(false),
    }
}

/// Whether a staged write is an unchained admission Registration whose
/// address's funding exists and has not settled — the one approval leg
/// the relay holds (`relay::submit_approval`). A Registration with no
/// funding row (an address funded outside the admission flow) has
/// nothing to wait on. A row not yet stamped settled is asked of the
/// realization first, so a burn that settled since the last settlement
/// pass relays now rather than one pass later; a failed funding waits for
/// good.
pub(crate) async fn awaits_funding<B: L1Boundary>(
    pool: &PgPool,
    boundary: &B,
    write: &staged::StagedWrite,
) -> Result<bool, OnboardingError> {
    let body = &write.proposal.body;
    if body.family != Family::Registration || !body.asserted_parents.is_empty() {
        return Ok(false);
    }
    let Some(funding) = store::admission_funding(pool, &body.author).await? else {
        return Ok(false);
    };
    if funding.settled_at.is_some() {
        return Ok(false);
    }
    if funding.failed_at.is_some() {
        return Ok(true);
    }
    match &funding.ticket {
        Some(ticket) => {
            Ok(
                !stamp_if_settled(pool, boundary, &body.author, &BurnTicket(ticket.clone()))
                    .await?,
            )
        }
        None => Ok(true),
    }
}

/// What one settlement pass did, carried on the ingest outcome so callers
/// and tests see it rather than only the log.
#[derive(Debug, Default)]
pub struct SettlementOutcome {
    /// Addresses whose funding this pass stamped settled.
    pub settled: Vec<String>,
    /// Addresses whose funding the realization refused for good.
    pub failed: Vec<String>,
    /// Burn requests this pass (re)sent.
    pub requested: usize,
    /// Held admission Registrations whose approval leg this pass relayed.
    pub relayed: Vec<Uuid>,
    /// What went wrong on the way; every item is retried by the next pass.
    pub errors: Vec<String>,
}

impl SettlementOutcome {
    fn is_idle(&self) -> bool {
        self.settled.is_empty()
            && self.failed.is_empty()
            && self.requested == 0
            && self.relayed.is_empty()
            && self.errors.is_empty()
    }
}

/// The settlement pass (auth.md "Funding"), run by every ingestion pass:
///
/// 1. every pending funding's settlement is read across the seam and
///    stamped once the burn is pinned; a funding with no ticket — its
///    request lost to a crash or refused transiently — or whose read
///    errs is re-requested under its own key, so the realization still
///    burns once; a refusal for good is stamped failed and logged at
///    error level, and the applicant's Registration stays held;
/// 2. every held admission Registration whose funding has settled — not
///    only those this pass settled, so a hold stored just after an
///    earlier pass read its funding is never stranded — has its approval
///    leg relayed and its hold cleared.
///
/// Costs one indexed scan of pending rows and one seam call per pending
/// row: O(pending), negligible at friends-cohort scale. A pass that did
/// anything logs its wall time.
pub async fn settle_admission_fundings<B: L1Boundary>(
    boundary: &B,
    pool: &PgPool,
) -> SettlementOutcome {
    let started = std::time::Instant::now();
    let mut outcome = SettlementOutcome::default();
    match store::pending_admission_fundings(pool).await {
        Ok(pending) => {
            for funding in pending {
                if let Err(e) = settle_one(boundary, pool, &funding, &mut outcome).await {
                    outcome
                        .errors
                        .push(format!("funding of {}: {e}", funding.address));
                }
            }
        }
        Err(e) => outcome.errors.push(format!("pending fundings: {e}")),
    }
    match staged::held_approvals_ready(pool).await {
        Ok(held) => {
            for hold in held {
                match crate::relay::relay_held(boundary, pool, hold.id, hold.approval_signature)
                    .await
                {
                    Ok(()) => outcome.relayed.push(hold.id),
                    Err(e) => outcome
                        .errors
                        .push(format!("held approval of staged {}: {e}", hold.id)),
                }
            }
        }
        Err(e) => outcome.errors.push(format!("held approvals: {e}")),
    }
    for error in &outcome.errors {
        tracing::error!(error = %error, "settlement pass step failed; the next pass retries it");
    }
    if !outcome.is_idle() {
        tracing::info!(
            settled = outcome.settled.len(),
            failed = outcome.failed.len(),
            requested = outcome.requested,
            relayed = outcome.relayed.len(),
            errors = outcome.errors.len(),
            elapsed_ms = started.elapsed().as_millis() as u64,
            "admission settlement pass"
        );
    }
    outcome
}

async fn settle_one<B: L1Boundary>(
    boundary: &B,
    pool: &PgPool,
    funding: &store::AdmissionFunding,
    outcome: &mut SettlementOutcome,
) -> Result<(), OnboardingError> {
    let rerequest = |outcome: &mut SettlementOutcome| {
        outcome.requested += 1;
        request_burn(
            pool,
            boundary,
            &funding.address,
            funding.amount_micro,
            funding.request_key,
        )
    };
    let ticket = match &funding.ticket {
        Some(ticket) => BurnTicket(ticket.clone()),
        None => match rerequest(outcome).await? {
            Some(ticket) => ticket,
            None => return Ok(()),
        },
    };
    match boundary.burn_settlement(&ticket).await {
        Ok(BurnSettlement::Settled { pinned_micro }) => {
            if pinned_micro != funding.amount_micro {
                tracing::warn!(
                    address = funding.address,
                    requested = funding.amount_micro,
                    pinned = pinned_micro,
                    "the realization pinned a different amount than was requested"
                );
            }
            if store::mark_funding_settled(pool, &funding.address).await? {
                outcome.settled.push(funding.address.clone());
            }
        }
        Ok(BurnSettlement::Pending) => {}
        Ok(BurnSettlement::Failed(reason)) => {
            if store::mark_funding_failed(pool, &funding.address).await? {
                tracing::error!(
                    address = funding.address,
                    reason,
                    "the realization refused an admission burn; the applicant's Registration stays held"
                );
                outcome.failed.push(funding.address.clone());
            }
        }
        Err(e) => {
            tracing::warn!(
                address = funding.address,
                error = %e,
                "settlement read failed; re-requesting under the same key"
            );
            rerequest(outcome).await?;
        }
    }
    Ok(())
}

/// Why an account may not carry an act with its application.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum CarryRefusal {
    /// Not an applicant — a member acts directly; anyone else not at all.
    NotApplicant,
    /// The email is not proven yet: an unverified account is reaped whole,
    /// and nothing is held for it before it is a person waiting on a vouch.
    EmailNotVerified,
    /// No key attached: the act has no author address to stage under.
    NoKey,
    /// The applicant already carries an act of this kind — once each.
    AlreadyCarried(Family),
}

/// The account lock an applicant's carried staging holds from its gate to
/// its carry, so a staging and the landing that releases the batch never
/// interleave: the landing either sees the act carried, or the staging
/// sees a member and refuses.
///
/// Its transaction is also the one the staging writes in
/// ([`CarryLock::stage_on`]) and [`close_carry`] commits, so no other call
/// of the account's — a withdrawal, a first signature — sees the writes
/// before they are carried. Dropping the lock instead rolls the whole
/// staging back.
pub struct CarryLock {
    lock: sqlx::Transaction<'static, sqlx::Postgres>,
    account: Uuid,
}

impl CarryLock {
    /// Where the gated prepare stages: inside the lock's transaction, from
    /// the estimates `carrying` read before it.
    pub(crate) fn stage_on<'a, B: L1Boundary>(
        &'a mut self,
        carrying: &'a prepare::Carrying<'_, B>,
    ) -> StageOn<'a> {
        StageOn::held(&mut self.lock, carrying.prepared_epoch())
    }
}

/// Opens an applicant's carried staging of one act of `family` (auth.md
/// "Application"; seam 099 rulings 68, 73): under the account lock, the
/// account must be an applicant with a proven email and an attached key,
/// and may carry one act of each kind — a post (its Publish, with the
/// topics and citations it declares), an Opinion, an Affinity. The caller
/// prepares the act through [`prepare::Carrying`] on
/// [`CarryLock::stage_on`] and hands the staged ids to [`close_carry`].
///
/// The gate reads on the lock's own connection, after the lock is taken, so
/// it sees what a landing, a key attach or another carry committed while it
/// waited. Everything the staging reads that the lock does not protect is
/// read by the caller before this opens; its failures are answered after
/// the refusals here.
pub async fn open_carry(
    pool: &PgPool,
    account: Uuid,
    family: Family,
) -> Result<CarryLock, CarryOpenError> {
    let mut lock = pool.begin().await?;
    if !store::lock_account(&mut lock, account).await? {
        return Err(CarryRefusal::NotApplicant.into());
    }
    let credentials = store::credentials_by_actor(&mut *lock, account)
        .await?
        .ok_or(CarryRefusal::NotApplicant)?;
    if credentials.account_state != store::AccountState::Applicant {
        return Err(CarryRefusal::NotApplicant.into());
    }
    if credentials.email_verified_at.is_none() {
        return Err(CarryRefusal::EmailNotVerified.into());
    }
    let keyed = store::actor_identity(&mut *lock, account)
        .await?
        .and_then(|identity| identity.realization_address)
        .is_some();
    if !keyed {
        return Err(CarryRefusal::NoKey.into());
    }
    let carried = staged::carried_families(&mut *lock, account)
        .await
        .map_err(|e| CarryOpenError::Internal(e.to_string()))?;
    if carried.iter().any(|f| f == family.as_str()) {
        return Err(CarryRefusal::AlreadyCarried(family).into());
    }
    Ok(CarryLock { lock, account })
}

/// Carries the writes the gated prepare staged, inside the lock's own
/// transaction, and commits both together, releasing the lock. A carry
/// that takes fewer writes than were staged is a fault, and nothing of the
/// staging is committed.
pub async fn close_carry(carry: CarryLock, ids: &[Uuid]) -> Result<(), CarryOpenError> {
    let CarryLock { mut lock, account } = carry;
    let carried = staged::carry(&mut lock, account, ids)
        .await
        .map_err(|e| CarryOpenError::Internal(e.to_string()))?;
    if carried != ids.len() as u64 {
        return Err(CarryOpenError::Internal(format!(
            "{carried} of {} staged writes were carried",
            ids.len()
        )));
    }
    lock.commit().await?;
    Ok(())
}

/// A carried staging that could not open: refused, or a fault.
#[derive(Debug, thiserror::Error)]
pub enum CarryOpenError {
    #[error("{0:?}")]
    Refused(CarryRefusal),
    #[error(transparent)]
    Storage(#[from] sqlx::Error),
    #[error("internal: {0}")]
    Internal(String),
}

impl From<CarryRefusal> for CarryOpenError {
    fn from(r: CarryRefusal) -> Self {
        CarryOpenError::Refused(r)
    }
}

/// Confirm-side landing (auth.md "Approval and landing"; EC-R2): every
/// account with a recorded vouch-Opinion newly in the mirror is put to the
/// landing predicate (`store::evaluate_landing`) — its own Registration
/// confirmed AND its first vouch-Opinion by causal key confirmed. The
/// candidates come from the mirror itself, not from this pass's
/// promotions, so a late landing, a reaped staged write and a rebuild all
/// reach the same decision. Driven off every ingestion pass. A failure
/// leaves the account as it was — it is decided again on a later pass —
/// and is returned rather than swallowed; its `staged` field names the
/// account, since a landing belongs to no single staged write.
pub async fn land_ready_accounts(pool: &PgPool) -> Vec<crate::ingest::PromotionFailure> {
    let failure = |account: Uuid, e: sqlx::Error| crate::ingest::PromotionFailure {
        stage: "landing",
        staged: account,
        act_id: String::new(),
        error: e.to_string(),
    };
    let candidates = match store::landing_candidates(pool).await {
        Ok(candidates) => candidates,
        Err(e) => return vec![failure(Uuid::nil(), e)],
    };
    let mut failures = Vec::new();
    for account in candidates {
        match store::evaluate_landing(pool, account, Family::Registration.as_str()).await {
            Ok(store::Landing::Landed {
                application_id,
                voucher_id,
                released,
            }) => tracing::info!(
                %account,
                application = %application_id,
                voucher = %voucher_id,
                carried_acts_released = released,
                "the entry ceremony landed"
            ),
            Ok(_) => {}
            Err(e) => failures.push(failure(account, e)),
        }
    }
    failures
}

/// The lapse step (EC-R2 "a fallen ritual"), run by every ingestion pass
/// after the staged-write GC: a vouch whose Opinion was collected unlanded
/// lapses, and its path returns to waiting — the account's node and
/// funding stay, and any member may vouch again with no second burn. A
/// lapsed vouch is not erased: if its Opinion lands late after all, the
/// landing predicate still counts it. Returns the vouches lapsed;
/// failures are logged and retried by the next pass.
pub async fn lapse_dead_vouches(pool: &PgPool) -> u64 {
    let dead = match store::vouches_to_lapse(pool).await {
        Ok(dead) => dead,
        Err(e) => {
            tracing::error!(error = %e, "lapse scan failed; the next pass retries it");
            return 0;
        }
    };
    let mut by_account: std::collections::BTreeMap<Uuid, Vec<Uuid>> = Default::default();
    for (vouch, account) in dead {
        by_account.entry(account).or_default().push(vouch);
    }
    let mut lapsed = 0;
    for (account, vouches) in by_account {
        match store::lapse_vouches(pool, account, &vouches).await {
            Ok(n) => lapsed += n,
            Err(e) => {
                tracing::error!(%account, error = %e, "vouch lapse failed; the next pass retries it");
            }
        }
    }
    if lapsed > 0 {
        tracing::info!(lapsed, "vouches lapsed; their paths wait again");
    }
    lapsed
}
/// How long a revoked or expired refresh token is kept: long enough for
/// reuse detection to still recognise a replayed one.
const REFRESH_TOKEN_RETENTION_SECS: f64 = 30.0 * 24.0 * 60.0 * 60.0;

/// How long a consumed or expired reset link, an ended email change, or
/// an account deletion that ended unexecuted is kept.
/// Nothing reads them after that; only the hash would remain.
const SINGLE_USE_RETENTION_SECS: f64 = 7.0 * 24.0 * 60.0 * 60.0;

/// The account reaper (auth.md "Reaper"): a periodic sweep deleting
/// never-verified accounts past their bound — freeing handle and email.
/// Verified accounts are never reaped.
///
/// The spent-secret sweep rides the same tick. Both collect rows that
/// have stopped answering any question, and a second interval to
/// configure would buy nothing.
pub async fn reaper_loop(pool: PgPool, interval_secs: u64) {
    let mut ticker = tokio::time::interval(std::time::Duration::from_secs(interval_secs));
    ticker.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Delay);
    loop {
        ticker.tick().await;
        match store::reap_unverified_accounts(&pool, dead_before()).await {
            Ok(0) => {}
            Ok(n) => tracing::info!(reaped = n, "never-verified accounts swept"),
            Err(e) => tracing::error!(error = %e, "account reaper failed"),
        }
        match store::sweep_spent_secrets(
            &pool,
            REFRESH_TOKEN_RETENTION_SECS,
            SINGLE_USE_RETENTION_SECS,
        )
        .await
        {
            Ok(swept) if swept.total() == 0 => {}
            Ok(swept) => tracing::info!(
                refresh_tokens = swept.refresh_tokens,
                password_resets = swept.password_resets,
                email_changes = swept.email_changes,
                account_deletions = swept.account_deletions,
                "spent auth secrets swept"
            ),
            Err(e) => tracing::error!(error = %e, "spent-secret sweep failed"),
        }
    }
}
