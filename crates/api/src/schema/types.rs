//! ´mod:module:types´
//!
//! The GraphQL vocabulary the surface shares (api-spec.md): scalars,
//! enums, the tiered error model, the write-flow objects, and the types
//! of accounts, nodes, records and lists.
//! Every payload's named result field is nullable — null exactly
//! when `userErrors` is non-empty (the conventions section).

use async_graphql::connection::{Connection, Edge};
use async_graphql::dataloader::DataLoader;
use async_graphql::{
    Context, Enum, InputValueError, InputValueResult, Interface, Object, Scalar, ScalarType,
    SimpleObject, Value,
};
use base64::Engine;
use base64::engine::general_purpose::STANDARD as B64;
use chrono::{DateTime, Utc};
use common::hashtag_uuid;
use common::l1::census::Family;
use common::l1::identifier::NodeId;
use common::l1::wire;
use postgres_store::content::ThreadOrder;
use postgres_store::freeze::FreezeKind;
use postgres_store::references::{ReferenceCountKey, ReferenceView};
use postgres_store::topics::{TagChannel, TopicView};
use postgres_store::{
    PgPool, auth as store, mirror, profile as profile_store, references as references_store,
    staged,
    stance::{self as stance_store, BundleView},
    topics as topics_store,
};
use uuid::Uuid;

use super::legal::LegalVersion;
use crate::auth::Viewer;
use crate::l1::StandInBoundary;
use crate::loaders::{
    AccountRemovalLoader, ActorByAddressLoader, ActorByIdLoader, CommentByNodeLoader,
    CommentGalleryLoader, CommentRemovalLoader, MediaByIdLoader, PayloadStateLoader,
    PostByNodeLoader, PostGalleryLoader, PostRemovalLoader, ReferenceCountLoader,
    SeveringRecordLoader,
};
use crate::onboarding::{self, OnboardingConfig, OnboardingError};

/// A stance dimension: a float constrained to the closed range
/// [-1.0, +1.0]. Prepare validates per family.
///
/// As an input it is a user's pick, so it must also lie on the hundredths
/// grid (edges.md §1) — the server half of the grid rule, the clients
/// snapping their picks being the other. This is the one door every
/// user-authored parameter comes through; values the server derives (a
/// severance batch, walking back what is there) and the genesis bootstrap
/// never pass it, which is what lets the records they net against stay as
/// they are. As an output it is whatever the graph holds, off-grid values
/// authored before the rule included.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Dimension(pub f64);

#[Scalar]
impl ScalarType for Dimension {
    fn parse(value: Value) -> InputValueResult<Self> {
        let Value::Number(n) = &value else {
            return Err(InputValueError::expected_type(value));
        };
        let f = n
            .as_f64()
            .ok_or_else(|| InputValueError::expected_type(value.clone()))?;
        if !(-1.0..=1.0).contains(&f) {
            return Err(InputValueError::custom(
                "a Dimension lies in the closed range [-1.0, +1.0]",
            ));
        }
        if !common::l1::exact::on_hundredths_grid(f) {
            return Err(InputValueError::custom(
                "a Dimension lies on the hundredths grid: a multiple of 0.01",
            ));
        }
        Ok(Dimension(f))
    }

    fn to_value(&self) -> Value {
        Value::from(self.0)
    }
}

/// A candidate pick, for projecting where it would land the bundle
/// without authoring anything (design.md §8.2).
#[derive(async_graphql::InputObject)]
pub struct StancePickInput {
    pub p_directed: Dimension,
    pub p_interest: Dimension,
}

/// Where a bundle stands once a candidate pick folds into it.
#[derive(SimpleObject)]
pub struct StanceProjection {
    /// The folded valence after the pick.
    pub p_directed: Dimension,
    /// The folded connection after the pick.
    pub p_interest: Dimension,
    /// Either axis at zero — the stance would carry nothing.
    pub inert: bool,
    /// Both axes at zero — the pick reaches severance. The landing's pair
    /// alone: where nothing stands — the bundle holds no record, or is
    /// already severed — a pick landing at `(0, 0)` is an empty sign, not
    /// a walk-back, so read it beside the bundle's `recordCount` and
    /// `severed`.
    pub severed: bool,
}

/// The viewer's own stance bundle toward one node: the read-side
/// per-author fold (feed-ranking.md §3.2), sum-then-clip over their
/// records toward it. What a pick writes is never derived from this —
/// the bundle is shown, never folded into the value (design.md §8.1).
///
/// Both sides of that fold are served — the clipped pair and the raw
/// sums it came from. Clients recompute the landing locally under the
/// drag, and cost surfaces price severance against the sum, so the
/// history beyond the clip has to reach them (design.md §8.3).
///
/// The raw sums and the severance cost are not the shown standing's: they
/// are what a walk-back prepared now would net, which counts the viewer's
/// own acts from their first signature. Every other field is the shown
/// standing, which counts them from the approval.
pub struct StanceBundle {
    target: String,
    /// What is shown.
    standing: common::l1::fold::Standing,
    /// What a walk-back nets ([`crate::stance::TargetBundle::netted`]).
    netted: common::l1::fold::Standing,
    pick: Option<(f64, f64)>,
}

#[Object]
impl StanceBundle {
    /// The raw L1 identifier of the node this bundle points at — the
    /// target a stance or severance toward it names, which the device
    /// binds the acts it signs to.
    async fn target_graph_id(&self) -> &str {
        &self.target
    }

    /// The folded valence as it stands.
    async fn p_directed(&self) -> Dimension {
        Dimension(self.standing.sum.fold().p_d)
    }

    /// The folded connection as it stands.
    async fn p_interest(&self) -> Dimension {
        Dimension(self.standing.sum.fold().p_i)
    }

    /// The raw valence sum, before the clip — beyond `±1` where the
    /// bundle carries more than the fold shows. Not a `Dimension`: the
    /// sum is unbounded by construction, and clipping it here would
    /// serve the folded number twice.
    async fn raw_p_directed(&self) -> f64 {
        self.netted.sum.p_d
    }

    /// The raw connection sum, before the clip.
    async fn raw_p_interest(&self) -> f64 {
        self.netted.sum.p_i
    }

    /// How many records the bundle folds — every record counts, an
    /// empty sign's `(0, 0)` included.
    async fn record_count(&self) -> i32 {
        self.standing.sum.records.try_into().unwrap_or(i32::MAX)
    }

    /// Either axis at zero — the bundle carries nothing on it.
    async fn inert(&self) -> bool {
        self.standing.sum.fold().is_inert()
    }

    /// Walked back to nothing: the bundle nets to `(0, 0)` and its newest
    /// record said something. False on an empty bundle, and false on one
    /// an empty sign left at `(0, 0)` — over nothing or over a walk-back —
    /// which stands at `(0, 0)` saying nothing. The projection's `severed`
    /// is the landing's pair alone; this is the bundle's history.
    async fn severed(&self) -> bool {
        self.standing.is_severed()
    }

    /// How many records the walk-back would stage right now — the
    /// gesture's cost, since each is its own priced act
    /// (feed-ranking.md §8.1): the counter-records that net the sums, or
    /// 1 for a bundle an empty sign left at `(0, 0)`. Zero when nothing
    /// stands, or the bundle is already severed.
    async fn severance_cost(&self) -> i32 {
        self.netted.severance_cost().try_into().unwrap_or(i32::MAX)
    }

    /// Where the supplied `pick` would land the bundle; null when the
    /// field was asked without one.
    async fn projected(&self) -> Option<StanceProjection> {
        let (p_d, p_i) = self.pick?;
        let net = self.standing.sum.project(p_d, p_i);
        Some(StanceProjection {
            p_directed: Dimension(net.p_d),
            p_interest: Dimension(net.p_i),
            inert: net.is_inert(),
            severed: net.is_severed(),
        })
    }
}

/// The borrowed view's own landed stance toward one node, as a
/// sessionless reader sees it (`design/guidelines/stance-control.md`
/// "A guest's view"; api-spec.md "The generic stance"). The same fold as
/// [`StanceBundle`], served read-only: no node to bind an act to, no
/// severance cost, no projection — nothing a gesture could start from.
pub struct BorrowedStance(common::l1::fold::Standing);

#[Object]
impl BorrowedStance {
    /// The folded valence as it stands.
    async fn p_directed(&self) -> Dimension {
        Dimension(self.0.sum.fold().p_d)
    }

    /// The folded connection as it stands.
    async fn p_interest(&self) -> Dimension {
        Dimension(self.0.sum.fold().p_i)
    }

    /// How many landed records the bundle folds, an empty sign's `(0, 0)`
    /// included.
    async fn record_count(&self) -> i32 {
        self.0.sum.records.try_into().unwrap_or(i32::MAX)
    }

    /// Either axis at zero — the bundle carries nothing on it.
    async fn inert(&self) -> bool {
        self.0.sum.fold().is_inert()
    }

    /// Walked back to nothing: the bundle nets to `(0, 0)` and its newest
    /// record said something — `StanceBundle.severed`'s reading.
    async fn severed(&self) -> bool {
        self.0.is_severed()
    }
}

/// The author's own Publish bundle toward their post: the sum of every
/// Publish-family record they wrote toward it — the genesis record and
/// each edit — before and after the clip. A post's creator authors this
/// bundle and nobody else reads it; it is the Publish sibling of
/// [`StanceBundle`] and counts the payload-marked records that bundle
/// excludes, because every Publish is payload-marked.
pub struct BackingBundle {
    sum: common::l1::fold::BundleSum,
}

#[Object]
impl BackingBundle {
    /// The raw valence sum, before the clip — beyond `±1` where the
    /// records carry more than the fold shows. Not a `Dimension`: the sum
    /// is unbounded by construction.
    async fn raw_p_directed(&self) -> f64 {
        self.sum.p_d
    }

    /// The folded valence: the raw sum clipped to `[-1, 1]`.
    async fn p_directed(&self) -> Dimension {
        Dimension(self.sum.fold().p_d)
    }

    /// How many Publish records the sum folds.
    async fn record_count(&self) -> i32 {
        self.sum.records.try_into().unwrap_or(i32::MAX)
    }
}

/// The actor whose view this account still borrows (`design/readme.md`
/// §13, api-spec.md `Query.borrowedView`): the issuer of the invite link
/// the account registered through, until the member holds a live
/// outgoing Opinion edge — a signed Opinion, toward any target, whose
/// netted bundle is not routing-inert — and nobody after. The lender is the
/// issuer for the whole ladder, whoever's vouch landed the account (G2).
/// Vacuously nobody without an issuer, which is the genesis account's
/// case.
///
/// The ladder, rung by rung:
///
/// - An **applicant** keeps the issuer's view whatever they stage: the
///   probe is not consulted before landing (VouchBack.md:21's carried
///   opinion signs with the vouch-in batch, so it ends the borrowing at
///   landing, not before).
/// - A **landed member** borrows until a live Opinion edge of theirs has
///   landed in the mirror or is signed and in flight (VouchBack.md:15). An
///   edge is live when the bundle of their Opinions toward one target nets
///   to a pair with neither parameter zero (`NetStance::is_inert`
///   false); a member whose Opinions are all inert keeps the borrowed view,
///   because their ranked feed would be empty. An Affinity never ends it
///   (VouchBack.md:19): only the Opinion family is probed.
/// - **Only a landed live Opinion latches.** An in-flight one ends the
///   borrowing without latching, so an expiry with nothing landed returns
///   it (VouchBack.md:17). The latch is the same reads-may-repair cache as
///   the reciprocation latch (auth.md "Reads may repair, never decide"):
///   idempotent, convergent toward a permanent mirror fact, and it keeps
///   the band from flickering back while a mirror rebuild catches up.
///
/// The vouch-back is one Opinion among others here; `hasReciprocated`
/// asks the inviter-targeted question separately ([`has_reciprocated`]),
/// because the prompt and the band no longer share their moment.
///
/// A missing address answers "still borrowing": a keyless account has
/// signed nothing, so no Opinion of its own can exist.
pub(crate) async fn borrowed_vantage(
    ctx: &Context<'_>,
    account: &store::ActorIdentity,
) -> async_graphql::Result<Option<store::ActorIdentity>> {
    let pool = ctx.data::<PgPool>()?;
    let Some(issuer) = store::link_issuer_of(pool, account.id).await? else {
        return Ok(None);
    };
    let Some(landed) = store::landed_vouch_state(pool, account.id).await? else {
        return Ok(Some(issuer));
    };
    if landed.first_opinion_latched {
        return Ok(None);
    }
    let Some(account_address) = &account.realization_address else {
        return Ok(Some(issuer));
    };
    if stance_store::has_live_opinion_from(pool, account_address, BundleView::Landed).await? {
        store::latch_first_opinion(pool, account.id).await?;
        return Ok(None);
    }
    if stance_store::has_live_opinion_from(pool, account_address, BundleView::IncludingPending)
        .await?
    {
        return Ok(None);
    }
    Ok(Some(issuer))
}

/// Whether the account's reciprocal Opinion toward the member who vouched
/// it in exists — confirmed in the mirror (latched on the landed
/// application row) or in flight as one of its signed staged writes (auth.md
/// "Reciprocation is the joiner's own act"). True with no admitting voucher
/// — before landing, or for the genesis account: there is nothing to
/// reciprocate yet.
///
/// A missing address answers false: no Opinion can exist without both,
/// because a keyless account has signed nothing.
pub(crate) async fn has_reciprocated(
    ctx: &Context<'_>,
    account: &store::ActorIdentity,
) -> async_graphql::Result<bool> {
    let pool = ctx.data::<PgPool>()?;
    let Some(inviter) = store::admitting_voucher_of(pool, account.id).await? else {
        return Ok(true);
    };
    if store::reciprocation_latched(pool, account.id).await? {
        return Ok(true);
    }
    let (Some(account_address), Some(inviter_address)) =
        (&account.realization_address, &inviter.realization_address)
    else {
        return Ok(false);
    };
    let source = NodeId::Addr(account_address.clone()).to_string();
    let target = NodeId::Prof(inviter_address.clone()).to_string();
    if mirror::has_opinion_toward(pool, &source, &target).await? {
        store::latch_reciprocated(pool, account.id).await?;
        return Ok(true);
    }
    Ok(staged::has_signed_targeting(pool, account.id, Family::Opinion, &target).await?)
}

/// Resolves the `viewerStance` field shared by every stance-able node.
/// Null for a viewer who has none — an unauthenticated reader, or one
/// whose account has no actor on the graph yet.
///
/// Nothing about the viewer's own stance is an error on a read: a viewer
/// without an attached actor key has no bundle to read, and an id this
/// viewer could not stance has none either. Both answer null.
///
/// Batched through [`crate::loaders::ViewerStanceLoader`], keyed on the
/// session's own viewer, so a page of faces costs a constant number of
/// reads whatever its size.
pub(crate) async fn viewer_stance(
    ctx: &Context<'_>,
    target: crate::stance::FaceTarget,
    pick: Option<StancePickInput>,
    include_pending: bool,
) -> async_graphql::Result<Option<StanceBundle>> {
    let Some(Some(viewer)) = ctx.data_opt::<Option<Viewer>>() else {
        return Ok(None);
    };
    let loader = ctx.data::<DataLoader<crate::loaders::ViewerStanceLoader>>()?;
    let key = crate::stance::FaceKey {
        viewer: viewer.user_id,
        target,
        include_pending,
    };
    Ok(loader.load_one(key).await?.map(|read| StanceBundle {
        target: read.node.to_string(),
        standing: read.standing,
        netted: read.netted,
        pick: pick.map(|p| (p.p_directed.0, p.p_interest.0)),
    }))
}

/// Resolves the `borrowedStance` field shared by every stance-able node:
/// the borrowed view's landed bundle toward `node`, for a request with no
/// session — the vantage `Query.borrowedView` answers it, the Genesis
/// Moderator. Null with a session, for a node with no graph identifier
/// yet, and where the borrowed view holds no landed record toward it.
///
/// Batched through [`crate::loaders::GuestStanceLoader`], so a page of
/// faces costs two reads whatever its size.
pub(crate) async fn borrowed_stance(
    ctx: &Context<'_>,
    node: Option<NodeId>,
) -> async_graphql::Result<Option<BorrowedStance>> {
    if !matches!(ctx.data_opt::<Option<Viewer>>(), None | Some(None)) {
        return Ok(None);
    }
    let Some(node) = node else {
        return Ok(None);
    };
    let loader =
        ctx.data::<async_graphql::dataloader::DataLoader<crate::loaders::GuestStanceLoader>>()?;
    Ok(loader.load_one(node.to_string()).await?.map(BorrowedStance))
}

/// Resolves the `viewerBookmarkedAt` field shared by every saveable node:
/// when the viewer kept it, null when not kept or with no session.
/// Batched through [`crate::loaders::BookmarkLoader`], so a page of cards
/// costs one read.
pub(crate) async fn viewer_bookmarked_at(
    ctx: &Context<'_>,
    node: Uuid,
) -> async_graphql::Result<Option<DateTime<Utc>>> {
    let Some(Some(viewer)) = ctx.data_opt::<Option<Viewer>>() else {
        return Ok(None);
    };
    let loader =
        ctx.data::<async_graphql::dataloader::DataLoader<crate::loaders::BookmarkLoader>>()?;
    Ok(loader.load_one((viewer.user_id, node)).await?)
}

/// One shared error vocabulary across both tiers: transport faults ride
/// the GraphQL errors array; expected outcomes ride `userErrors`.
#[derive(Enum, Debug, Clone, Copy, PartialEq, Eq)]
#[graphql(rename_items = "SCREAMING_SNAKE_CASE")]
pub enum ErrorCode {
    /// The request needed an authenticated viewer and had none, or it
    /// presented an access token that does not hold.
    Unauthenticated,
    /// The viewer is not eligible for the field or gesture.
    Forbidden,
    /// The viewer's email is not yet verified; acting is gated until it
    /// is.
    EmailNotVerified,
    /// CoGra froze the viewer's account, which refuses every write; the
    /// session lives on. The error's `accountFreeze` extension names the
    /// kind as `User.accountFreeze` does.
    AccountFrozen,
    /// The referenced object does not exist.
    NotFound,
    /// Malformed input; `field` names the offender.
    BadInput,
    /// The attempt rate limit every operation spends first (per account:
    /// reads, checks and writes), an auth or upload endpoint's per-IP /
    /// per-account rate limit, a re-authentication or login backoff, the
    /// device-lock issue rate limit, a private-viewer-state rate limit
    /// (markSeen), or the report mail rate limit — never the signing rate
    /// limit. No refusal serves a retry-after figure.
    RateLimited,
    /// Collapsed server fault; detail is logged, not surfaced.
    Internal,
    /// The email / password pair did not match.
    InvalidCredentials,
    /// Invite link invalid, expired, revoked, or consumed.
    InviteUnusable,
    /// Ask link unknown, or its applicant is landed or already waiting in
    /// your own queue.
    AskLinkUnusable,
    /// The handle is already held in the one actor namespace, or is one
    /// CoGra reserves.
    HandleTaken,
    /// The display name is one CoGra reserves.
    DisplayNameReserved,
    /// Under the length floor or in the breach corpus.
    WeakPassword,
    /// The email already belongs to an account.
    EmailInUse,
    /// No account can be created with this date of birth.
    Underage,
    /// The actor key is already bound to a different account.
    ActorKeyInUse,
    /// The email-verification token is invalid or expired.
    VerificationTokenInvalid,
    /// The email change ran out before both sides landed.
    EmailChangeExpired,
    /// The email-change link belongs to a different account than the
    /// session's.
    EmailChangeOtherAccount,
    /// The current-address code was disabled after too many wrong tries;
    /// a resend sends a fresh one.
    EmailChangeCodeDisabled,
    /// The link's email change was called off.
    EmailChangeCanceled,
    /// The link's email change already applied.
    EmailChangeAlreadyApplied,
    /// The password-reset token is invalid, expired, or already used.
    ResetTokenInvalid,
    /// The account-deletion link is unknown, superseded, cancelled,
    /// expired, or spent.
    DeletionTokenInvalid,
    /// Refresh token invalid, expired, or reuse-detected.
    RefreshTokenInvalid,
    /// The prepare pre-check: W1 solvency (the act's budget), W2 stamps,
    /// or the signing rate limit. One code today; a rate-limit refusal and
    /// a budget refusal are two things (open-questions.md Q58).
    WriteRuleFailed,
    /// The staged write was garbage-collected unlanded, or its author
    /// withdrew it.
    StagedWriteExpired,
    /// A submitted signature does not verify the record.
    SignatureInvalid,
    /// The key-backup upload challenge is unknown, expired, or spent.
    ChallengeExpired,
    /// A carried write the landing released names media not yet
    /// published to the live store. Retryable: nothing was recorded, and
    /// the next submit resumes the move.
    CarriedMediaUnpublished,
    /// The approval may have reached the host, but no answer from it is
    /// recorded: the act may still be ordered and land. Not a refusal —
    /// the write reads APPROVAL_UNCONFIRMED or RELAYING; keep the
    /// material, and re-send the same approval or read the write before
    /// anything else.
    ApprovalOutcomeUnknown,
}

/// The refusals that end a two-signature handshake for good, so the
/// device may drop the material it was holding (api-spec.md "The write
/// flow").
///
/// The server decides this, not the clients: it is the server that knows
/// which of its own refusals a retry could ever clear. Everything absent
/// from this list — a `RateLimited` backoff, an `Internal` fault, an
/// `Unauthenticated` that a refresh heals, a code a build does not yet
/// know — leaves the handshake resumable, which is why the list is
/// stated positively rather than as its complement.
pub const TERMINAL_WRITE_REFUSALS: [ErrorCode; 6] = [
    ErrorCode::SignatureInvalid,
    ErrorCode::StagedWriteExpired,
    ErrorCode::NotFound,
    ErrorCode::BadInput,
    ErrorCode::Forbidden,
    ErrorCode::WriteRuleFailed,
];

/// How many times a device re-reads a staged write waiting for the host
/// seal before giving up and leaving the write to `resume`.
///
/// A budget about the server's own latency belongs to the server: the
/// stand-in seals inside the submit call, so this bounded poll covers
/// only the asynchronous contract a real Layer 1 is allowed to take.
pub const SEAL_POLL_ATTEMPTS: u32 = 5;

/// The wait between the attempts [`SEAL_POLL_ATTEMPTS`] budgets.
pub const SEAL_POLL_INTERVAL_MS: u64 = 1_000;

/// An expected business outcome, carried as data on the mutation payload
/// — the list is empty exactly when the mutation succeeded.
#[derive(SimpleObject, Debug, Clone)]
pub struct UserError {
    /// Developer-facing description of the refusal, for logs and
    /// debugging. Clients localize off `code`, never off this string.
    pub message: String,
    pub code: ErrorCode,
    /// Path into the nested input naming the offending field; null for a
    /// whole-operation failure.
    pub field: Option<Vec<String>>,
}

impl UserError {
    pub fn new(code: ErrorCode, message: impl Into<String>) -> Self {
        Self {
            message: message.into(),
            code,
            field: None,
        }
    }

    pub fn at(code: ErrorCode, message: impl Into<String>, path: Vec<String>) -> Self {
        Self {
            message: message.into(),
            code,
            field: Some(path),
        }
    }

    /// Maps a flow refusal onto the shared vocabulary, rooted at `root`.
    /// `operation` is the mutation's schema name, for the log line of a
    /// server fault.
    pub fn from_onboarding(operation: &'static str, e: &OnboardingError, root: &str) -> Self {
        let path = |f: &str| {
            if root.is_empty() {
                Some(vec![f.to_string()])
            } else {
                Some(vec![root.to_string(), f.to_string()])
            }
        };
        match e {
            OnboardingError::InviteUnusable => {
                UserError::new(ErrorCode::InviteUnusable, e.to_string())
            }
            OnboardingError::AskLinkUnusable => {
                UserError::new(ErrorCode::AskLinkUnusable, e.to_string())
            }
            OnboardingError::HandleTaken => UserError {
                message: e.to_string(),
                code: ErrorCode::HandleTaken,
                field: path("handle"),
            },
            OnboardingError::WeakPassword(m) => UserError {
                message: m.clone(),
                code: ErrorCode::WeakPassword,
                field: path("password"),
            },
            OnboardingError::BadInput { field, message } => UserError {
                message: message.clone(),
                code: ErrorCode::BadInput,
                field: path(field),
            },
            OnboardingError::EmailInUse => UserError {
                message: e.to_string(),
                code: ErrorCode::EmailInUse,
                field: path("email"),
            },
            OnboardingError::Underage => UserError {
                message: e.to_string(),
                code: ErrorCode::Underage,
                field: path("dateOfBirth"),
            },
            OnboardingError::ActorKeyInUse => UserError {
                message: e.to_string(),
                code: ErrorCode::ActorKeyInUse,
                field: path("actorPubkey"),
            },
            OnboardingError::VerificationTokenInvalid => {
                UserError::new(ErrorCode::VerificationTokenInvalid, e.to_string())
            }
            OnboardingError::Forbidden => UserError::new(ErrorCode::Forbidden, e.to_string()),
            OnboardingError::WriteRule { .. }
            | OnboardingError::BatchWriteRule { .. }
            | OnboardingError::SigningRateLimit
            | OnboardingError::FundingRateLimit => {
                UserError::new(ErrorCode::WriteRuleFailed, e.to_string())
            }
            OnboardingError::SignatureInvalid(_) => {
                UserError::new(ErrorCode::SignatureInvalid, e.to_string())
            }
            OnboardingError::StagedWriteExpired => {
                UserError::new(ErrorCode::StagedWriteExpired, e.to_string())
            }
            OnboardingError::Auth(_)
            | OnboardingError::Storage(_)
            | OnboardingError::Internal(_) => {
                tracing::error!(operation, error = %e, "onboarding internal fault");
                UserError::new(ErrorCode::Internal, "internal error")
            }
        }
    }
}

/// The record families of the L1 edge census (layer1-interface.md §9).
#[derive(Enum, Debug, Clone, Copy, PartialEq, Eq)]
#[graphql(rename_items = "SCREAMING_SNAKE_CASE")]
pub enum RecordFamily {
    Registration,
    Publish,
    Opinion,
    Affinity,
    Participant,
    Owner,
    JoinRequest,
    Accept,
    Ratify,
    Withdraw,
    Rescind,
    Leave,
    Tag,
    Review,
    Bid,
    Invitation,
    DeInvite,
    Send,
    Reference,
}

impl RecordFamily {
    pub fn from_family(f: Family) -> Self {
        match f {
            Family::Registration => Self::Registration,
            Family::Publish => Self::Publish,
            Family::Opinion => Self::Opinion,
            Family::Affinity => Self::Affinity,
            Family::Participant => Self::Participant,
            Family::Owner => Self::Owner,
            Family::JoinRequest => Self::JoinRequest,
            Family::Accept => Self::Accept,
            Family::Ratify => Self::Ratify,
            Family::Withdraw => Self::Withdraw,
            Family::Rescind => Self::Rescind,
            Family::Leave => Self::Leave,
            Family::Tag => Self::Tag,
            Family::Review => Self::Review,
            Family::Bid => Self::Bid,
            Family::Invitation => Self::Invitation,
            Family::DeInvite => Self::DeInvite,
            Family::Send => Self::Send,
            Family::Reference => Self::Reference,
        }
    }

    pub fn from_str_lossy(s: &str) -> Self {
        Family::parse(s).map_or(Self::Opinion, Self::from_family)
    }

    pub fn as_family(self) -> Family {
        match self {
            Self::Registration => Family::Registration,
            Self::Publish => Family::Publish,
            Self::Opinion => Family::Opinion,
            Self::Affinity => Family::Affinity,
            Self::Participant => Family::Participant,
            Self::Owner => Family::Owner,
            Self::JoinRequest => Family::JoinRequest,
            Self::Accept => Family::Accept,
            Self::Ratify => Family::Ratify,
            Self::Withdraw => Family::Withdraw,
            Self::Rescind => Family::Rescind,
            Self::Leave => Family::Leave,
            Self::Tag => Family::Tag,
            Self::Review => Family::Review,
            Self::Bid => Family::Bid,
            Self::Invitation => Family::Invitation,
            Self::DeInvite => Family::DeInvite,
            Self::Send => Family::Send,
            Self::Reference => Family::Reference,
        }
    }
}

/// The kind of a node — used to filter record endpoints by the type
/// of node on the far end (e.g. only a User's records that point at
/// Posts). PROPOSAL and CAMPAIGN are CoGra's typed views over
/// Content anchor nodes; OFFER is the Bid-minted settlement node.
#[derive(Enum, Debug, Clone, Copy, PartialEq, Eq)]
#[graphql(rename_items = "SCREAMING_SNAKE_CASE")]
pub enum NodeKind {
    User,
    Collective,
    Post,
    Comment,
    Chat,
    ChatMessage,
    Item,
    Hashtag,
    Proposal,
    Campaign,
    Offer,
}

impl NodeKind {
    pub fn as_store(self) -> mirror::NodeKind {
        match self {
            Self::User => mirror::NodeKind::User,
            Self::Collective => mirror::NodeKind::Collective,
            Self::Post => mirror::NodeKind::Post,
            Self::Comment => mirror::NodeKind::Comment,
            Self::Chat => mirror::NodeKind::Chat,
            Self::ChatMessage => mirror::NodeKind::ChatMessage,
            Self::Item => mirror::NodeKind::Item,
            Self::Hashtag => mirror::NodeKind::Hashtag,
            Self::Proposal => mirror::NodeKind::Proposal,
            Self::Campaign => mirror::NodeKind::Campaign,
            Self::Offer => mirror::NodeKind::Offer,
        }
    }
}

/// The sign of an authored parameter, for filtering records by
/// valence or by the inert (0) state. POSITIVE: > 0. NEGATIVE: < 0.
/// ZERO: exactly 0.
#[derive(Enum, Debug, Clone, Copy, PartialEq, Eq)]
#[graphql(rename_items = "SCREAMING_SNAKE_CASE")]
pub enum Sign {
    Positive,
    Negative,
    Zero,
}

impl Sign {
    pub fn as_store(self) -> mirror::Sign {
        match self {
            Self::Positive => mirror::Sign::Positive,
            Self::Negative => mirror::Sign::Negative,
            Self::Zero => mirror::Sign::Zero,
        }
    }
}

/// Handshake progress of a staged write (api-spec "The write flow").
#[derive(Enum, Debug, Clone, Copy, PartialEq, Eq)]
#[graphql(rename_items = "SCREAMING_SNAKE_CASE")]
pub enum StagedWriteState {
    /// Carried with the author's application: held by the server, seen by
    /// the author alone, never signed before the account lands — the
    /// landing completes its dependencies and moves it to AWAITING_PRE_SIGN
    /// for the device to sign with the vouch-in batch.
    Carried,
    /// Prepared; the pre-commitment not yet submitted.
    AwaitingPreSign,
    /// Pre-signed and submitted; the backend awaits the host-sealed
    /// verified act.
    Sealing,
    /// The sealed act is back and awaits the device's approval witness.
    /// No approval of it has left for the host: nothing can be ordered.
    AwaitingApproval,
    /// The approval witness was sent to the host and no answer is
    /// recorded: the host may hold it, and the act may still be ordered
    /// and land. While the device's own approveActs call is still open
    /// this is that call in progress; after a lost answer the act's fate
    /// is unknown. Never retire or re-prepare the write in this state:
    /// the server sends the same approval again itself, backing off,
    /// until the host answers, and the device may send it again too;
    /// the answer settles it (RELAYING, or a refusal: AWAITING_APPROVAL),
    /// and so does its landing. The collection expires it only when a
    /// dependency it declares can never land.
    ApprovalUnconfirmed,
    /// Approved and submitted for ordering; the backend drives retries
    /// across epoch boundaries — including relaying the approval of an
    /// admission Registration whose funding has not settled yet, once it
    /// does. An approved act is collected only when a dependency it
    /// declares can never land; otherwise it reads RELAYING until it lands.
    Relaying,
    /// The accepted act is in the mirror and the staged effects are
    /// promoted.
    Landed,
    /// Garbage-collected without landing: its approval never reached the
    /// host, the host refused it, or a dependency it declares can never
    /// land — nothing existed on the graph. A write its author withdrew
    /// reads so too, with `withdrawnAt` set.
    Expired,
}

impl StagedWriteState {
    pub fn from_store(s: staged::StagedState) -> Self {
        match s {
            staged::StagedState::Carried => Self::Carried,
            staged::StagedState::AwaitingPreSign => Self::AwaitingPreSign,
            staged::StagedState::Sealing => Self::Sealing,
            staged::StagedState::AwaitingApproval => Self::AwaitingApproval,
            staged::StagedState::Relaying => Self::Relaying,
            staged::StagedState::Landed => Self::Landed,
            staged::StagedState::Expired => Self::Expired,
        }
    }
}

/// One accepted record of the shared graph, as the mirror carries it —
/// the unit of the chronicle (api-spec.md "The record"). Decoded display
/// content never rides the record; it lives on the typed nodes.
pub struct Record(pub mirror::RecordFull);

#[Object]
impl Record {
    /// L1's own record identifier, verbatim.
    async fn id(&self) -> RecordId {
        RecordId(self.0.record_id.clone())
    }

    async fn family(&self) -> RecordFamily {
        RecordFamily::from_str_lossy(&self.0.family)
    }

    /// What the record did beyond its family (`RecordAct`): a genesis, a
    /// walk-back, a citation withdrawal, the vouch that landed an account,
    /// or ordinary.
    async fn act(&self, ctx: &Context<'_>) -> async_graphql::Result<RecordAct> {
        Ok(ctx
            .data::<DataLoader<crate::loaders::RecordActLoader>>()?
            .load_one(self.0.record_id.clone())
            .await?
            .unwrap_or(RecordAct::Ordinary))
    }

    /// The authoring account. Null when no account fronts the author's
    /// address — system actors, until the actor surface grows.
    async fn author(&self, ctx: &Context<'_>) -> async_graphql::Result<Option<User>> {
        let pool = ctx.data::<PgPool>()?;
        let address = &self.0.author;
        Ok(store::actor_identity_by_address(pool, address)
            .await?
            .map(|identity| User {
                identity,
                viewer_session: None,
            }))
    }

    /// The far end of a binary act, or the middle node the actor's leg
    /// enters on a hyper act (a Review's parent). Resolved as a typed
    /// node when CoGra carries one for it; `targetId` is always the raw
    /// identifier.
    async fn target(&self, ctx: &Context<'_>) -> async_graphql::Result<Option<Node>> {
        match self.0.target() {
            Some(leg) => resolve_node_id(ctx, &leg.target).await,
            None => Ok(None),
        }
    }

    /// The raw L1 identifier of `target`.
    async fn target_id(&self) -> Option<String> {
        self.0.target().map(|leg| leg.target.clone())
    }

    /// The terminal leg's node — hyper acts only; minted by the act
    /// when the record is a genesis (a Review's Comment).
    async fn terminal(&self, ctx: &Context<'_>) -> async_graphql::Result<Option<Node>> {
        match self.0.terminal() {
            Some(leg) => resolve_node_id(ctx, &leg.target).await,
            None => Ok(None),
        }
    }

    /// The raw L1 identifier of `terminal`; null on binary families.
    async fn terminal_id(&self) -> Option<String> {
        self.0.terminal().map(|leg| leg.target.clone())
    }

    /// The topic the record ends at: the Type its terminal leg reaches —
    /// a Tag's topic — or, on a binary family, its target's — an Opinion
    /// or Affinity toward a topic. A Type is a commons, not a node CoGra
    /// carries a row for, so `terminal` and `target` cannot type it; this
    /// does. Null when the record's far end is no Type.
    async fn topic(&self) -> Option<HashtagType> {
        let far_end = self.0.terminal().or_else(|| self.0.target())?;
        match NodeId::parse(&far_end.target) {
            Ok(NodeId::Name(name)) => Some(HashtagType { name }),
            _ => None,
        }
    }

    /// The authored directed parameter, as the actor's leg renders it.
    async fn p_directed(&self) -> Dimension {
        Dimension(self.0.target().map_or(0.0, |leg| leg.p_d))
    }

    /// The authored interest parameter, as the actor's leg renders it.
    async fn p_interest(&self) -> Dimension {
        Dimension(self.0.target().map_or(0.0, |leg| leg.p_i))
    }

    /// Whether this record left its author's stance bundle toward the
    /// target walked back to nothing — `StanceBundle.severed` read as of
    /// this record: it says something, and every record of the bundle up
    /// to and including it, in the published order, nets to `(0, 0)`. A
    /// row drawing the pair without the bundle reads it to speak a
    /// walk-back; a record at `(0, 0)` itself is never one — it says
    /// nothing. Null on a record that folds into no stance bundle: a
    /// family other than Opinion and Affinity, a payload-marked record, a
    /// leg with no census spec.
    async fn severed(&self, ctx: &Context<'_>) -> async_graphql::Result<Option<bool>> {
        Ok(ctx
            .data::<DataLoader<SeveringRecordLoader>>()?
            .load_one(self.0.record_id.clone())
            .await?)
    }

    /// The landing epoch.
    async fn landing_epoch(&self) -> i64 {
        self.0.epoch
    }

    /// When the record landed: its epoch's asserted boundary timestamp
    /// (layer1-interface.md, the Host Contract; checkable only for
    /// consistency with the published duration bounds). Wall-clock time for
    /// display; the key of record (`landingEpoch`, `position`) carries the
    /// order.
    async fn landed_at(&self, ctx: &Context<'_>) -> async_graphql::Result<DateTime<Utc>> {
        ctx.data::<DataLoader<crate::loaders::EpochInstantLoader>>()?
            .load_one(self.0.epoch)
            .await?
            .ok_or_else(|| {
                tracing::error!(
                    epoch = self.0.epoch,
                    record = %self.0.record_id,
                    "a mirrored record's epoch has no asserted instant"
                );
                super::refusal::internal("the record's landing instant is missing")
            })
    }

    /// Act time 𝕋^act: the recomputable summary of the order the record
    /// carries. It decides no precedence — the key of record
    /// (`landingEpoch`, `position`) orders.
    async fn act_time(&self) -> i64 {
        self.0.act_time
    }

    /// Position within the epoch's authoritative order.
    async fn position(&self) -> i64 {
        self.0.position
    }

    /// Whether the act carried a non-empty payload: CoGra carries it, full
    /// or reduced. An empty payload, or one CoGra does not carry, reads
    /// false.
    async fn payload_marked(&self) -> bool {
        self.0.payload_marked
    }

    /// FULL until the payload controller removes; a reduced record
    /// keeps its structure and witness forever (layers.md §5).
    async fn payload_state(&self, ctx: &Context<'_>) -> async_graphql::Result<PayloadState> {
        Ok(if self.redacted_at(ctx).await?.is_some() {
            PayloadState::Reduced
        } else {
            PayloadState::Full
        })
    }

    /// When the payload went REDUCED; null while FULL. The mark's own
    /// moment — a mark that cannot say when is half a mark. Distinct from
    /// a node's `updatedAt`, which a removal never moves.
    async fn redacted_at(&self, ctx: &Context<'_>) -> async_graphql::Result<Option<DateTime<Utc>>> {
        Ok(ctx
            .data::<DataLoader<PayloadStateLoader>>()?
            .load_one(self.0.record_id.clone())
            .await?)
    }

    /// The content commitment (base64) — the payload bytes in carriage
    /// verify against it.
    async fn payload_witness(&self) -> String {
        B64.encode(&self.0.payload_witness)
    }

    /// The authoring actor's raw L1 address — always present. `author`
    /// resolves it to an account where one fronts it.
    async fn author_id(&self) -> String {
        self.0.author.clone()
    }

    /// Every leg of the act as Layer 1 published it. A binary family has
    /// one; a hyper-edge has two (the actor's A leg into the middle node,
    /// the terminal T leg out of it). `pDirected`/`pInterest` above
    /// repeat the actor's leg.
    async fn legs(&self) -> Vec<RecordLegType> {
        self.0.legs.iter().cloned().map(RecordLegType).collect()
    }
}

/// What one record did beyond its family — the distinction a chronicle row
/// speaks that the family alone does not carry, read server-side so no
/// client re-derives it from identifiers or pairs. Every record is exactly
/// one; a record that could read as two reads as the first that applies,
/// in the order listed.
#[derive(Enum, Debug, Clone, Copy, PartialEq, Eq)]
#[graphql(rename_items = "SCREAMING_SNAKE_CASE")]
pub enum RecordAct {
    /// The record that anchors its node: a minting act — the act whose
    /// terminal target, the binary leg's or the T leg's, is the mint of its
    /// own identifier (a post's Publish, a comment's Review) — or a
    /// person's anchoring Registration, the first their author signed.
    /// Never an edit and never a later Registration, which are ORDINARY.
    Genesis,
    /// A record a walk-back signed: the Opinion or Affinity that brought
    /// its author's bundle toward the target back to `(0, 0)` from a
    /// standing that said something, and every record of a severance batch
    /// that did — the batch the sum before it stages. An empty sign is
    /// never one.
    WalkBack,
    /// A record a citation withdrawal signed: every counter-record that
    /// netted its author's citation bundle — (author, citing artifact,
    /// target) — back to `(0, 0)` from a standing that said something,
    /// recognised by the same shape as a walk-back's batch.
    Withdrawal,
    /// The Opinion that vouched someone in: of an account's approval
    /// vouches, the first to land, which landed the account — the record
    /// behind `User.invitedBy`. Any later vouch-Opinion is ORDINARY.
    Vouch,
    /// Everything else: an edit, a later Registration, an opinion given, a
    /// tag, a citation.
    Ordinary,
}

/// A leg's role in its record (layer1-interface.md §9): the one leg of a
/// binary family, or the actor (A) or terminal (T) leg of a hyper-edge.
#[derive(Enum, Debug, Clone, Copy, PartialEq, Eq)]
#[graphql(rename_items = "SCREAMING_SNAKE_CASE")]
pub enum RecordLegRole {
    Binary,
    A,
    T,
}

/// One edge projection of an accepted record.
pub struct RecordLegType(pub mirror::RecordLeg);

#[Object(name = "RecordLeg")]
impl RecordLegType {
    async fn role(&self) -> RecordLegRole {
        match self.0.leg.as_str() {
            "a" => RecordLegRole::A,
            "t" => RecordLegRole::T,
            _ => RecordLegRole::Binary,
        }
    }

    /// Raw L1 identifier of the leg's source end.
    async fn source_id(&self) -> &str {
        &self.0.source
    }

    /// Raw L1 identifier of the leg's target end.
    async fn target_id(&self) -> &str {
        &self.0.target
    }

    /// The leg's rendering of the act's authored directed parameter.
    async fn p_directed(&self) -> Dimension {
        Dimension(self.0.p_d)
    }

    /// The leg's rendering of the act's authored interest parameter.
    async fn p_interest(&self) -> Dimension {
        Dimension(self.0.p_i)
    }

    /// τ_e — the host-cached edge-projection maturity: a non-normative L1
    /// by-product a distrusting consumer recomputes from the published
    /// ordered history (layer1-interface.md §8.3).
    async fn maturity(&self) -> f64 {
        self.0.tau
    }

    /// True when ingestion had no census row for this leg and wrote
    /// fallback metadata. Every fold skips a marked leg.
    async fn census_unknown(&self) -> bool {
        self.0.census_unknown
    }
}

/// One staged proposal for the device to verify and pre-sign. Each is
/// its own priced act running its own two-signature handshake.
pub struct PreparedWrite {
    pub id: Uuid,
    pub family: RecordFamily,
    pub proposal: common::l1::Proposal,
    pub gc_after_epochs: i64,
    pub carried: bool,
}

impl PreparedWrite {
    pub fn from_prepared(p: crate::prepare::Prepared) -> Self {
        Self {
            id: p.id,
            family: RecordFamily::from_family(p.proposal.body.family),
            proposal: p.proposal,
            gc_after_epochs: p.gc_after_epochs,
            carried: false,
        }
    }

    /// A write an applicant staged, carried with their application: not
    /// for the device to sign now.
    pub fn carried_write(p: crate::prepare::Prepared) -> Self {
        Self {
            carried: true,
            ..Self::from_prepared(p)
        }
    }
}

#[Object]
impl PreparedWrite {
    /// The handle for the whole handshake.
    async fn id(&self) -> Uuid {
        self.id
    }

    async fn family(&self) -> RecordFamily {
        self.family
    }

    /// The canonical proposal, serialized for pre-signing (base64). It
    /// carries everything the author asserts — endpoints, parameters,
    /// dependency list, payload bytes. The device checks it against the
    /// gesture its user ordered and recomputes every signing base from
    /// it: the user never signs blind bytes. Deterministic CBOR
    /// `[1, body, payload, deps]`: the structural body's canonical bytes,
    /// the payload bytes, and the dependency list as act identifiers,
    /// strictly ascending in Layer 1's componentwise order: author by
    /// bytes, then sequence as a number, then family by bytes. Its
    /// envelope version is its own and is 1.
    async fn canonical_proposal(&self) -> String {
        B64.encode(wire::encode_proposal(&self.proposal))
    }

    /// A staged write that never completes the handshake and lands is
    /// garbage-collected — staged payload included — after this many
    /// epochs (an operational parameter; data-model.md "Staged writes").
    /// A carried write is never collected before the landing releases it;
    /// its window starts then. A write whose approval has left for the
    /// host is collected only when a dependency it declares can never land.
    async fn gc_after_epochs(&self) -> i64 {
        self.gc_after_epochs
    }

    /// Whether the write is carried with the author's application rather
    /// than staged for signing now: an applicant's once-each post,
    /// Opinion or Affinity. A carried write is NEVER signed by the device
    /// on prepare — its dependencies are completed at the account's
    /// landing, and the device signs it then, with the vouch-in batch.
    async fn carried(&self) -> bool {
        self.carried
    }
}

/// An act mid-handshake, from prepare until confirm or collection.
/// Field-authorized to the staging actor's session.
pub struct StagedWriteType(pub staged::StagedWrite);

#[Object(name = "StagedWrite")]
impl StagedWriteType {
    async fn id(&self) -> Uuid {
        self.0.id
    }

    /// Where the handshake stands. A write whose approval has left for the
    /// host reads APPROVAL_UNCONFIRMED until the host's answer is recorded,
    /// never AWAITING_APPROVAL.
    async fn state(&self, ctx: &Context<'_>) -> async_graphql::Result<StagedWriteState> {
        if self.0.state != staged::StagedState::AwaitingApproval {
            return Ok(StagedWriteState::from_store(self.0.state));
        }
        let pool = ctx.data::<PgPool>()?;
        Ok(if staged::approval_left(pool, self.0.id).await? {
            StagedWriteState::ApprovalUnconfirmed
        } else {
            StagedWriteState::AwaitingApproval
        })
    }

    /// Whether the write was carried with the author's application —
    /// true from staging on. Once the landing releases it (state
    /// AWAITING_PRE_SIGN) it is the vouch-in batch, which the device signs
    /// without a prompt.
    async fn carried(&self) -> bool {
        self.0.carried
    }

    async fn family(&self) -> RecordFamily {
        RecordFamily::from_family(self.0.proposal.body.family)
    }

    /// The canonical proposal the handshake covers (base64) — the same
    /// bytes prepare returned, re-readable after a lost response:
    /// deterministic CBOR `[1, body, payload, deps]`. Its envelope
    /// version is its own and is 1.
    async fn canonical_proposal(&self) -> String {
        B64.encode(wire::encode_proposal(&self.0.proposal))
    }

    /// The host-sealed verified act once the seal has returned (base64):
    /// every host-added field the device verifies before approving, with
    /// both salts. It carries neither the payload nor a nonce — the device
    /// checks the commitments against what it holds itself. Null in
    /// earlier states.
    async fn verified_act(&self) -> Option<String> {
        self.0.sealed_act().map(|act| B64.encode(act.encode()))
    }

    /// When its author withdrew the write (`withdrawActs`); the write reads
    /// EXPIRED. Null for one that is live or ended any other way.
    async fn withdrawn_at(&self) -> Option<DateTime<Utc>> {
        self.0.withdrawn_at
    }

    /// The accepted record once LANDED; null before.
    async fn record(&self, ctx: &Context<'_>) -> async_graphql::Result<Option<Record>> {
        if self.0.state != staged::StagedState::Landed {
            return Ok(None);
        }
        let pool = ctx.data::<PgPool>()?;
        let act_id = self.0.proposal.body.act_id().to_string();
        let row = postgres_store::mirror::record_full(pool, &act_id).await?;
        Ok(row.map(Record))
    }
}

/// A user account's service state (auth.md "Account states"): it gates
/// acting through CoGra, never reading, and is distinct from the
/// mutual-pair membership of invitations.md §2. GUEST is reserved — no
/// flow creates one yet.
#[derive(Enum, Debug, Clone, Copy, PartialEq, Eq)]
#[graphql(rename_items = "SCREAMING_SNAKE_CASE")]
pub enum AccountState {
    Guest,
    Applicant,
    Member,
}

impl AccountState {
    pub fn from_store(s: store::AccountState) -> Self {
        match s {
            store::AccountState::Guest => Self::Guest,
            store::AccountState::Applicant => Self::Applicant,
            store::AccountState::Member => Self::Member,
        }
    }
}

/// The freeze CoGra put on an account (auth.md "A frozen account"). Both
/// kinds refuse every write and leave the session, the sign-in and the
/// reads as they are.
#[derive(Enum, Debug, Clone, Copy, PartialEq, Eq)]
#[graphql(rename_items = "SCREAMING_SNAKE_CASE")]
pub enum AccountFreeze {
    /// The holder can still reach their key.
    Ordinary,
    /// The account is kept as it is: nothing of it is deleted, and a device
    /// lock made before the hold stays shut until the hold ends.
    Hold,
}

impl AccountFreeze {
    pub fn from_store(kind: FreezeKind) -> Self {
        match kind {
            FreezeKind::Ordinary => Self::Ordinary,
            FreezeKind::Hold => Self::Hold,
        }
    }
}

/// An active authentication session — one per refresh token.
pub struct Session {
    pub row: store::Session,
    pub current_session: Option<Uuid>,
}

#[Object]
impl Session {
    async fn id(&self) -> Uuid {
        self.row.id
    }

    /// Short user-readable origin of the session, e.g. derived from the
    /// device at login.
    async fn device_label(&self) -> Option<&str> {
        self.row.device_label.as_deref()
    }

    async fn created_at(&self) -> DateTime<Utc> {
        self.row.created_at
    }

    /// Null if unused since issue.
    async fn last_used_at(&self) -> Option<DateTime<Utc>> {
        self.row.last_used_at
    }

    async fn expires_at(&self) -> DateTime<Utc> {
        self.row.expires_at
    }

    /// Whether this is the session that issued the current request.
    async fn is_current(&self) -> bool {
        self.current_session == Some(self.row.id)
    }
}

/// A fresh access + refresh token pair, the issuing session, and the
/// viewer it authenticates — the success result shared by register,
/// logIn, and refreshSession.
pub struct AuthSession {
    pub access_token: String,
    pub refresh_token: String,
    pub session_id: Uuid,
    pub user_id: Uuid,
}

#[Object]
impl AuthSession {
    /// The bearer token for `Authorization: Bearer <token>`; 15-minute
    /// lifetime.
    async fn access_token(&self) -> &str {
        &self.access_token
    }

    /// The rotating refresh token. Every refresh consumes it and issues
    /// a successor — replace the stored copy on every refresh.
    async fn refresh_token(&self) -> &str {
        &self.refresh_token
    }

    /// The issuing session.
    async fn session(&self, ctx: &Context<'_>) -> async_graphql::Result<Option<Session>> {
        let pool = ctx.data::<PgPool>()?;
        Ok(store::session(pool, self.session_id)
            .await?
            .map(|row| Session {
                row,
                current_session: Some(self.session_id),
            }))
    }

    /// The viewer the pair authenticates.
    async fn user(&self, ctx: &Context<'_>) -> async_graphql::Result<Option<User>> {
        let pool = ctx.data::<PgPool>()?;
        Ok(store::actor_identity(pool, self.user_id)
            .await?
            .map(|identity| User {
                identity,
                viewer_session: Some(self.session_id),
            }))
    }
}

impl AuthSession {
    pub fn from_issued(s: crate::auth::IssuedSession) -> Self {
        Self {
            access_token: s.access_token,
            refresh_token: s.refresh_token,
            session_id: s.session_id,
            user_id: s.user_id,
        }
    }
}

/// An actor in the one handle namespace — a mention resolves to exactly
/// one actor. Interface coverage grows with the slices
/// (api-spec.md "Actors").
#[derive(Interface)]
#[graphql(
    field(name = "id", ty = "Uuid"),
    field(name = "handle", ty = "String"),
    field(
        name = "display_name",
        ty = "ModeratedText",
        desc = "The current display name (the newest profile version)."
    )
)]
pub enum Actor {
    User(User),
}

/// A person on the platform. The server-side account (credentials,
/// sessions) authenticates the service, never the graph; the account
/// state says whether it already fronts a full actor (auth.md).
pub struct User {
    pub identity: store::ActorIdentity,
    /// The requesting session when this User IS the viewer — gates the
    /// private fields.
    pub viewer_session: Option<Uuid>,
}

impl User {
    pub fn from_viewer(identity: store::ActorIdentity, viewer: Viewer) -> Self {
        Self {
            identity,
            viewer_session: Some(viewer.session_id),
        }
    }

    /// The graph identifiers this actor answers to. An Actor and its
    /// Profile are one anchoring under two identifiers
    /// (layer1-interface.md §8.1) — the author's own leg is always
    /// `addr:a`, while a mention or an invitation points at `prof:a` —
    /// so a traversal rooted at a person follows both or misses half its
    /// own chronicle. Empty for a keyless account: it fronts nothing on
    /// the graph yet.
    fn graph_anchor(&self) -> Vec<String> {
        match self.identity.realization_address.as_deref() {
            Some(address) => vec![
                NodeId::Addr(address.to_string()).to_string(),
                NodeId::Prof(address.to_string()).to_string(),
            ],
            None => Vec::new(),
        }
    }

    /// The account's deletion as its tombstone records it. A living account
    /// is known by its handle and costs no read.
    async fn account_removal(
        &self,
        ctx: &Context<'_>,
    ) -> async_graphql::Result<Option<postgres_store::removal::Removal>> {
        let id = self.identity.id;
        let deleted = self.identity.handle == postgres_store::deletion::redacted_handle(id);
        node_removal::<AccountRemovalLoader>(ctx, deleted, id).await
    }

    fn is_viewer(&self, ctx: &Context<'_>) -> bool {
        match (self.viewer_session, ctx.data_opt::<Option<Viewer>>()) {
            (Some(_), _) => true,
            (None, Some(Some(v))) => v.user_id == self.identity.id,
            _ => false,
        }
    }

    fn viewer_session_id(&self, ctx: &Context<'_>) -> Option<Uuid> {
        self.viewer_session.or_else(|| {
            ctx.data_opt::<Option<Viewer>>()
                .and_then(|v| v.as_ref())
                .filter(|v| v.user_id == self.identity.id)
                .map(|v| v.session_id)
        })
    }

    async fn profile(
        &self,
        ctx: &Context<'_>,
    ) -> async_graphql::Result<Option<profile_store::ProfileVersion>> {
        let pool = ctx.data::<PgPool>()?;
        Ok(profile_store::current_profile(pool, self.identity.id).await?)
    }
}

#[Object]
impl User {
    async fn id(&self) -> Uuid {
        self.identity.id
    }

    /// The person's raw L1 identifier as a record toward them names it —
    /// `prof:<address>`. A device binds the acts it signs toward this
    /// person to it. Null for a keyless account, which fronts nothing
    /// on the graph yet.
    async fn graph_id(&self) -> Option<String> {
        self.identity
            .realization_address
            .as_deref()
            .map(|address| NodeId::Prof(address.to_string()).to_string())
    }

    /// When this node was created — when the account row that fronts the
    /// Profile was written, which precedes the Registration record
    /// landing.
    async fn created_at(&self) -> DateTime<Utc> {
        self.identity.created_at
    }

    /// The current profile version's authoring instant — the update's
    /// pre-commitment signature, pending or landed alike, so the date
    /// never jumps when the update lands; equals `createdAt` for an actor
    /// whose profile has never changed. The account's deletion is no
    /// update and never moves it.
    async fn updated_at(&self, ctx: &Context<'_>) -> async_graphql::Result<DateTime<Utc>> {
        let Some(profile) = self.profile(ctx).await? else {
            return Ok(self.identity.created_at);
        };
        let removal = self.account_removal(ctx).await?;
        Ok(updated_at(
            self.identity.created_at,
            profile.created_at,
            removal.as_ref(),
        ))
    }

    /// Where this actor's Profile stands relative to L1 finality. A
    /// Profile is minted by its own Registration record, so it pends
    /// between the key ceremony — which is where the address is bound —
    /// and that record landing; and, like any node, an unlanded update
    /// leaves it pending, because the profile on screen is the pending
    /// version.
    async fn landing(&self, ctx: &Context<'_>) -> async_graphql::Result<Landing> {
        const PENDING: Landing = Landing {
            state: LandingState::Pending,
            epoch: None,
        };
        let Some(address) = self.identity.realization_address.as_deref() else {
            return Ok(PENDING);
        };
        let pool = ctx.data::<PgPool>()?;
        let node = NodeId::Prof(address.to_string()).to_string();
        let Some(epoch) = mirror::minting_epoch(pool, Family::Registration, &node).await? else {
            return Ok(PENDING);
        };
        if self.profile(ctx).await?.is_some_and(|p| p.pending) {
            return Ok(PENDING);
        }
        Ok(Landing {
            state: LandingState::Landed,
            epoch: Some(epoch),
        })
    }

    /// Records authored from this node — for an actor, their outgoing
    /// chronicle; the generic way to read any relationship before named
    /// convenience views exist. Filter by family, by the kind of node
    /// on the far end, by parameter sign (e.g. only vouch-positive
    /// Opinions, or (0,0) update records), payload-marked state, genesis
    /// (`true`: only the records that anchor their node — a person's
    /// posts' own Publish records, never the edits), and/or a
    /// landing-epoch window.
    #[graphql(complexity = "connection_cost(first, last, child_complexity)")]
    #[expect(
        clippy::too_many_arguments,
        reason = "each argument is a GraphQL field argument the Node interface declares; grouping them into a struct would change the published contract"
    )]
    async fn outgoing_records(
        &self,
        ctx: &Context<'_>,
        family: Option<RecordFamily>,
        to_kind: Option<NodeKind>,
        p_directed_sign: Option<Sign>,
        p_interest_sign: Option<Sign>,
        payload_marked: Option<bool>,
        genesis: Option<bool>,
        since_epoch: Option<i64>,
        until_epoch: Option<i64>,
        first: Option<i32>,
        after: Option<String>,
        last: Option<i32>,
        before: Option<String>,
    ) -> async_graphql::Result<RecordConnection> {
        node_records(
            ctx,
            self.graph_anchor(),
            mirror::Direction::Outgoing,
            NodeRecordsArgs {
                family,
                far_kind: to_kind,
                p_directed_sign,
                p_interest_sign,
                payload_marked,
                genesis,
                since_epoch,
                until_epoch,
                first,
                after,
                last,
                before,
            },
        )
        .await
    }

    /// Records pointing at this node. Exposed as public topology / an
    /// inbound-attention surface only — per the feed-ranking model,
    /// inbound records never shape this node's own feed. Same filters
    /// as outgoingRecords; fromKind selects the source kind.
    #[graphql(complexity = "connection_cost(first, last, child_complexity)")]
    #[expect(
        clippy::too_many_arguments,
        reason = "each argument is a GraphQL field argument the Node interface declares; grouping them into a struct would change the published contract"
    )]
    async fn incoming_records(
        &self,
        ctx: &Context<'_>,
        family: Option<RecordFamily>,
        from_kind: Option<NodeKind>,
        p_directed_sign: Option<Sign>,
        p_interest_sign: Option<Sign>,
        payload_marked: Option<bool>,
        genesis: Option<bool>,
        since_epoch: Option<i64>,
        until_epoch: Option<i64>,
        first: Option<i32>,
        after: Option<String>,
        last: Option<i32>,
        before: Option<String>,
    ) -> async_graphql::Result<RecordConnection> {
        node_records(
            ctx,
            self.graph_anchor(),
            mirror::Direction::Incoming,
            NodeRecordsArgs {
                family,
                far_kind: from_kind,
                p_directed_sign,
                p_interest_sign,
                payload_marked,
                genesis,
                since_epoch,
                until_epoch,
                first,
                after,
                last,
                before,
            },
        )
        .await
    }

    /// The person's posts — the profile's Posts view and its `Posts`
    /// figure: every post they published, newest-first in the post
    /// listing's own order — pending entries first, then landed ones in
    /// landing order — a removed post included, never an edit.
    /// `totalCount` counts exactly what the pages serve.
    /// `includePending: false` serves only what has landed on L1.
    #[graphql(complexity = "connection_cost(first, last, child_complexity)")]
    async fn posts(
        &self,
        ctx: &Context<'_>,
        after: Option<String>,
        before: Option<String>,
        first: Option<i32>,
        last: Option<i32>,
        #[graphql(default = true)] include_pending: bool,
    ) -> async_graphql::Result<PostConnection> {
        let page = keyset_page(first, after, last, before)?;
        posts_connection(ctx, Some(self.identity.id), page, include_pending).await
    }

    /// The person's comments — the profile's Comments view: every comment
    /// they made, whatever it answers, newest-first in the thread read's
    /// own order — pending entries first, then landed ones in landing
    /// order — a removed comment included, never an edit.
    /// `includePending: false` serves only what has landed on L1.
    #[graphql(complexity = "connection_cost(first, last, child_complexity)")]
    async fn comments(
        &self,
        ctx: &Context<'_>,
        after: Option<String>,
        before: Option<String>,
        first: Option<i32>,
        last: Option<i32>,
        #[graphql(default = true)] include_pending: bool,
    ) -> async_graphql::Result<CommentConnection> {
        let page = keyset_page(first, after, last, before)?;
        authored_comments_connection(ctx, self.identity.id, page, include_pending).await
    }

    /// The person's chronicle — the profile's Everything view: every
    /// record they authored, newest-first in landing order, the posts
    /// and comments they signed that are still settling ahead of them in
    /// the content listings' own order, each wearing its `landing`. Any
    /// other act joins once it has landed, as its record.
    /// `includePending: false` serves the records alone.
    #[graphql(complexity = "connection_cost(first, last, child_complexity)")]
    async fn chronicle(
        &self,
        ctx: &Context<'_>,
        after: Option<String>,
        before: Option<String>,
        first: Option<i32>,
        last: Option<i32>,
        #[graphql(default = true)] include_pending: bool,
    ) -> async_graphql::Result<ChronicleEntryConnection> {
        let page = keyset_page(first, after, last, before)?;
        let Some(address) = self.identity.realization_address.as_deref() else {
            return Ok(chronicle_connection(
                postgres_store::content::Listing {
                    items: Vec::new(),
                    horizon: None,
                },
                &page,
            ));
        };
        let pool = ctx.data::<PgPool>()?;
        let rows = postgres_store::content::chronicle(
            pool,
            self.identity.id,
            address,
            content_cursor(page.cursor),
            page.backward,
            page.limit + 1,
            include_pending,
        )
        .await?;
        Ok(chronicle_connection(rows, &page))
    }

    /// The account's name in the one actor namespace: 3–30 characters of
    /// [a-z0-9_], case-folded.
    async fn handle(&self) -> String {
        self.identity.handle.clone()
    }

    /// The current display name (the newest profile version). Registration
    /// seeds every user's first version row, so the handle stands in only
    /// for actors predating that invariant.
    async fn display_name(&self, ctx: &Context<'_>) -> async_graphql::Result<ModeratedText> {
        Ok(match self.profile(ctx).await? {
            Some(p) => {
                ModeratedText::from_version(Some(p.display_name), p.redaction_reason.is_some())
            }
            None => ModeratedText::from_version(Some(self.identity.handle.clone()), false),
        })
    }

    /// The profile biography (the newest profile version); value null
    /// when never set.
    async fn bio(&self, ctx: &Context<'_>) -> async_graphql::Result<ModeratedText> {
        Ok(match self.profile(ctx).await? {
            Some(p) => ModeratedText::from_version(p.bio, p.redaction_reason.is_some()),
            None => ModeratedText::from_version(None, false),
        })
    }

    /// The account's deletion, if it was deleted — the visible mark it
    /// leaves (never erase silently), which stands in the bio's place.
    /// Readable by everyone. Null while the account stands, a deletion's
    /// grace period included, and on a deleted account whose record does
    /// not say who deleted it.
    async fn removal(&self, ctx: &Context<'_>) -> async_graphql::Result<Option<AccountRemoval>> {
        Ok(self
            .account_removal(ctx)
            .await?
            .and_then(AccountRemoval::from_store))
    }

    /// The profile picture — the profile's one image (the newest profile
    /// version); null for an account that has never set one, which is the
    /// monogram circle — the designed placeholder, not a gap.
    async fn avatar(
        &self,
        ctx: &Context<'_>,
    ) -> async_graphql::Result<Option<MediaAttachmentType>> {
        let Some(id) = self.profile(ctx).await?.and_then(|p| p.avatar_id) else {
            return Ok(None);
        };
        profile_image(ctx, id).await
    }

    /// The profile's website link (the newest profile version); value
    /// null when never set.
    async fn website_url(&self, ctx: &Context<'_>) -> async_graphql::Result<ModeratedText> {
        Ok(match self.profile(ctx).await? {
            Some(p) => ModeratedText::from_version(p.website_url, p.redaction_reason.is_some()),
            None => ModeratedText::from_version(None, false),
        })
    }

    /// Active authentication sessions, one per refresh token.
    /// Field-level: resolves only for the account's own viewer; null
    /// otherwise.
    async fn sessions(&self, ctx: &Context<'_>) -> async_graphql::Result<Option<Vec<Session>>> {
        if !self.is_viewer(ctx) {
            return Ok(None);
        }
        let pool = ctx.data::<PgPool>()?;
        let current = self.viewer_session_id(ctx);
        Ok(Some(
            store::sessions_for(pool, self.identity.id)
                .await?
                .into_iter()
                .map(|row| Session {
                    row,
                    current_session: current,
                })
                .collect(),
        ))
    }

    /// Saved-for-later nodes: the posts, comments and people the viewer
    /// kept, one mixed list, newest first by `bookmarkedAt`. Paging is
    /// keyset on `(bookmarkedAt, node id)`, so a save made elsewhere
    /// while the list is open joins at the next read and never shifts a
    /// page. Kept things stay in the list whatever becomes of them —
    /// removed, redacted, a deleted account, or an actor the viewer hid —
    /// and read through their own status; hiding never narrows it. A kept
    /// node that no longer resolves — a pending write that never landed —
    /// is skipped. `query` narrows the list by the one search law
    /// (Search section) over the saved set alone — the matcher runs on
    /// the server, so a match is found wherever it stands in the list.
    /// Narrowed, the list is sectioned as search is — people, then
    /// content — newest save first inside a section, and paged on its own
    /// cursors; a blank or null `query` narrows nothing. While saved
    /// content matching the query stands beside its people, the people
    /// section serves only its three newest saves, and
    /// `hasMorePeople` says whether more match — the "See all profiles"
    /// door, which is the same query with `kinds: [USER]`. `kinds`
    /// narrows the list to those kinds, with or without a query (null or
    /// empty = every kind Saved holds: USER, POST, COMMENT; another kind
    /// is BAD_INPUT). A query past the search length cap is BAD_INPUT.
    /// Field-level: viewer-only.
    #[graphql(complexity = "connection_cost(first, last, child_complexity)")]
    #[expect(
        clippy::too_many_arguments,
        reason = "each argument is a GraphQL field argument the schema declares; grouping them into a struct would change the published contract"
    )]
    async fn bookmarks(
        &self,
        ctx: &Context<'_>,
        query: Option<String>,
        kinds: Option<Vec<NodeKind>>,
        first: Option<i32>,
        after: Option<String>,
        last: Option<i32>,
        before: Option<String>,
    ) -> async_graphql::Result<Option<BookmarkConnection>> {
        if !self.is_viewer(ctx) {
            return Ok(None);
        }
        let pool = ctx.data::<PgPool>()?;
        validate_page_args(first, last, after.as_deref(), before.as_deref())?;
        let kinds = saved_kinds(kinds.as_deref())?;
        let parsed = crate::search::parse(query.as_deref().unwrap_or("")).map_err(|_| {
            super::refusal::bad_input(format!(
                "query may be at most {} characters",
                crate::search::MAX_QUERY_CHARS
            ))
        })?;
        if parsed != crate::search::Parsed::Blank {
            return self
                .narrowed_bookmarks(ctx, parsed, &kinds, first, after, last, before)
                .await
                .map(Some);
        }
        let store_kinds = saved_store_kinds(&kinds);
        let backward = last.is_some() || before.is_some();
        let cursor = match if backward { &before } else { &after } {
            Some(raw) => Some(
                crate::bookmarks::decode_cursor(raw)
                    .ok_or_else(|| super::refusal::bad_input("invalid cursor"))?,
            ),
            None => None,
        };
        let limit = i64::from(last.or(first).unwrap_or(DEFAULT_PAGE_SIZE));
        let mut kept = postgres_store::bookmarks::bookmarks(
            pool,
            self.identity.id,
            &store_kinds,
            cursor,
            backward,
            limit + 1,
        )
        .await?;
        let (has_previous, has_next) = trim_page(&mut kept, limit, backward, cursor.is_some());
        let mut connection = BookmarkConnection::with_additional_fields(
            has_previous,
            has_next,
            BookmarkConnectionFields {
                viewer: self.identity.id,
                kinds: store_kinds,
                narrowed: None,
                more_people: Some(false),
            },
        );
        connection
            .edges
            .extend(hydrate_bookmarks(pool, kept).await?);
        Ok(Some(connection))
    }

    /// Actors this user has hidden from their own feed — a read-side
    /// comfort applied post-rank on the viewer's side (feed-ranking.md
    /// §8.2, §9.1); it does not lift the viewer's own records' effect on
    /// anyone else's feed. Most recently hidden first; keyset on
    /// `(hiddenAt, actor id)`. Field-level: viewer-only.
    #[graphql(complexity = "connection_cost(first, last, child_complexity)")]
    async fn hidden_actors(
        &self,
        ctx: &Context<'_>,
        first: Option<i32>,
        after: Option<String>,
        last: Option<i32>,
        before: Option<String>,
    ) -> async_graphql::Result<Option<HiddenActorConnection>> {
        if !self.is_viewer(ctx) {
            return Ok(None);
        }
        let pool = ctx.data::<PgPool>()?;
        validate_page_args(first, last, after.as_deref(), before.as_deref())?;
        let backward = last.is_some() || before.is_some();
        let cursor = match if backward { &before } else { &after } {
            Some(raw) => Some(
                crate::hidden::decode_cursor(raw)
                    .ok_or_else(|| super::refusal::bad_input("invalid cursor"))?,
            ),
            None => None,
        };
        let limit = i64::from(last.or(first).unwrap_or(DEFAULT_PAGE_SIZE));
        let mut hidden = postgres_store::hidden::hidden_actors(
            pool,
            self.identity.id,
            cursor,
            backward,
            limit + 1,
        )
        .await?;
        let (has_previous, has_next) = trim_page(&mut hidden, limit, backward, cursor.is_some());
        let mut connection = HiddenActorConnection::with_additional_fields(
            has_previous,
            has_next,
            HiddenActorConnectionFields {
                viewer: self.identity.id,
            },
        );
        connection.edges.extend(hydrate_hidden(pool, hidden).await?);
        Ok(Some(connection))
    }

    /// The people this user vouched in — every account whose admitting
    /// vouch, the one `invitedBy` names on that account, is this user's
    /// Opinion (auth.md "Approval and landing"). A vouch on an account
    /// that has not landed, and a later vouch-Opinion on one that has, is
    /// not one. Newest vouch first, keyset on the vouch record's
    /// key of record; `vouchedAt` is that record's `landedAt`. The
    /// admission stands whatever followed it: a stance walked back since,
    /// or the account deleted since, which reads as every deleted account
    /// reads. An invalid cursor is BAD_INPUT. Field-level: viewer-only.
    #[graphql(complexity = "connection_cost(first, last, child_complexity)")]
    async fn vouched_in(
        &self,
        ctx: &Context<'_>,
        first: Option<i32>,
        after: Option<String>,
        last: Option<i32>,
        before: Option<String>,
    ) -> async_graphql::Result<Option<VouchedInConnection>> {
        if !self.is_viewer(ctx) {
            return Ok(None);
        }
        let pool = ctx.data::<PgPool>()?;
        let page = keyset_page(first, after, last, before)
            .map_err(|e| super::refusal::bad_input(e.message))?;
        let rows = store::vouched_in_by(
            pool,
            self.identity.id,
            page.cursor.map(|key| key.order()),
            page.backward,
            page.limit + 1,
        )
        .await?;
        hydrate_vouched_in(pool, rows, &page).await.map(Some)
    }

    /// The topics the viewer holds — every Type toward which their netted
    /// Affinity bundle is not `(0, 0)`, the read-side bundle fold taken
    /// across every Type at once, and nothing else: a bundle walked back
    /// to `(0, 0)` leaves the list, and one held against stands in it like
    /// any other. Strongest first by association — the folded `pDirected`
    /// descending, then the name ascending; keyset on `(pDirected,
    /// name)`. `includePending` carries the meaning and default it has on
    /// `viewerStance`. An invalid cursor is BAD_INPUT. Field-level:
    /// viewer-only.
    #[graphql(complexity = "connection_cost(first, last, child_complexity)")]
    async fn held_topics(
        &self,
        ctx: &Context<'_>,
        #[graphql(default = true)] include_pending: bool,
        first: Option<i32>,
        after: Option<String>,
        last: Option<i32>,
        before: Option<String>,
    ) -> async_graphql::Result<Option<HeldTopicConnection>> {
        if !self.is_viewer(ctx) {
            return Ok(None);
        }
        let pool = ctx.data::<PgPool>()?;
        validate_page_args(first, last, after.as_deref(), before.as_deref())?;
        let backward = last.is_some() || before.is_some();
        let cursor = match if backward { &before } else { &after } {
            Some(raw) => Some(
                crate::stance::decode_held_cursor(raw)
                    .ok_or_else(|| super::refusal::bad_input("invalid cursor"))?,
            ),
            None => None,
        };
        let view = BundleView::from_include_pending(include_pending);
        let Some(author) = self.identity.realization_address.clone() else {
            return Ok(Some(HeldTopicConnection::with_additional_fields(
                false,
                false,
                HeldTopicConnectionFields { author: None, view },
            )));
        };
        let limit = i64::from(last.or(first).unwrap_or(DEFAULT_PAGE_SIZE));
        let mut held =
            stance_store::held_topics(pool, &author, view, cursor.as_ref(), backward, limit + 1)
                .await?;
        let (has_previous, has_next) = trim_page(&mut held, limit, backward, cursor.is_some());
        let mut connection = HeldTopicConnection::with_additional_fields(
            has_previous,
            has_next,
            HeldTopicConnectionFields {
                author: Some(author),
                view,
            },
        );
        connection.edges.extend(held.into_iter().map(|topic| {
            let net = topic.sum.fold();
            Edge::with_additional_fields(
                crate::stance::encode_held_cursor(&topic.cursor()),
                HashtagType { name: topic.name },
                HeldTopicEdgeFields {
                    p_directed: Dimension(net.p_d),
                    p_interest: Dimension(net.p_i),
                    pending: topic.pending,
                },
            )
        }));
        Ok(Some(connection))
    }

    /// When the viewer saved this person; null when not kept, or with no
    /// session. What the profile menus' Save / Unsave row reads.
    async fn viewer_bookmarked_at(
        &self,
        ctx: &Context<'_>,
    ) -> async_graphql::Result<Option<DateTime<Utc>>> {
        viewer_bookmarked_at(ctx, self.identity.id).await
    }

    /// The seen-list (feed-ranking.md §9.4): every node the viewer has
    /// seen, once each, newest first by first seeing — the list the
    /// ranked feed filters by, and History's feed. Re-seeing never moves
    /// an entry. `kinds` narrows (null or empty = every kind History
    /// serves: POST, COMMENT, USER, HASHTAG; a kind outside the served
    /// set is BAD_INPUT, and later slices widen the set), with or without
    /// a query. `query` narrows the list by the one search law (Search
    /// section) over the seen set alone — the matcher runs on the server,
    /// so a match is found wherever it stands in the list. Narrowed, the
    /// list is sectioned as search is — people, then topics, then content
    /// — newest first seeing first inside a section, and paged on its
    /// own cursors; a blank or null `query` narrows nothing. While a seen
    /// thing of another kind matching the query stands beside its people,
    /// the people section serves only the three people first seen most
    /// recently, and
    /// `hasMorePeople` says whether more match — the "See all profiles"
    /// door, which is the same query with `kinds: [USER]`. The topics
    /// section is capped the same way, to the three topics first seen
    /// most recently, and `hasMoreTags` says whether more match — the
    /// "See all tags" door, which is the same query with `kinds: [HASHTAG]`.
    /// A query past the search length cap is BAD_INPUT. A hidden actor's
    /// posts and comments stay out while the actor is hidden, and their
    /// own profile stays; a removed thing keeps its place and reads its
    /// removal mark; a thing whose node no longer resolves — a pending
    /// write that never landed — is skipped. Paging is keyset on `(firstSeenAt, node id)`,
    /// so a thing first seen while the reader scrolls sorts above the
    /// open page and never shifts the next one. Field-level: viewer-only.
    #[graphql(complexity = "connection_cost(first, last, child_complexity)")]
    #[expect(
        clippy::too_many_arguments,
        reason = "each argument is a GraphQL field argument the schema declares; grouping them into a struct would change the published contract"
    )]
    async fn view_history(
        &self,
        ctx: &Context<'_>,
        kinds: Option<Vec<NodeKind>>,
        query: Option<String>,
        first: Option<i32>,
        after: Option<String>,
        last: Option<i32>,
        before: Option<String>,
    ) -> async_graphql::Result<Option<ViewHistoryConnection>> {
        if !self.is_viewer(ctx) {
            return Ok(None);
        }
        let pool = ctx.data::<PgPool>()?;
        validate_page_args(first, last, after.as_deref(), before.as_deref())?;
        let served = history_kinds(kinds.as_deref())?;
        let parsed = crate::search::parse(query.as_deref().unwrap_or("")).map_err(|_| {
            super::refusal::bad_input(format!(
                "query may be at most {} characters",
                crate::search::MAX_QUERY_CHARS
            ))
        })?;
        if parsed != crate::search::Parsed::Blank {
            return self
                .narrowed_history(ctx, parsed, &served, first, after, last, before)
                .await
                .map(Some);
        }
        let kinds = history_store_kinds(&served);
        let backward = last.is_some() || before.is_some();
        let cursor = match if backward { &before } else { &after } {
            Some(raw) => Some(
                crate::history::decode_cursor(raw)
                    .ok_or_else(|| super::refusal::bad_input("invalid cursor"))?,
            ),
            None => None,
        };
        let limit = i64::from(last.or(first).unwrap_or(DEFAULT_PAGE_SIZE));
        let mut entries = postgres_store::history::view_history(
            pool,
            self.identity.id,
            &kinds,
            cursor,
            backward,
            limit + 1,
        )
        .await?;
        let (has_previous, has_next) = trim_page(&mut entries, limit, backward, cursor.is_some());
        let mut connection = ViewHistoryConnection::with_additional_fields(
            has_previous,
            has_next,
            ViewHistoryConnectionFields {
                viewer: self.identity.id,
                kinds,
                narrowed: None,
                more_people: Some(false),
                more_topics: Some(false),
            },
        );
        connection.edges.extend(
            hydrate_history(
                pool,
                entries
                    .into_iter()
                    .map(|entry| {
                        let cursor = crate::history::encode_cursor(entry.cursor());
                        (entry, cursor)
                    })
                    .collect(),
            )
            .await?,
        );
        Ok(Some(connection))
    }

    /// Acts other actors made that reached this user's content, profile or
    /// application — newest first, one row per act (notifications.md). A
    /// hidden actor's rows stay out while the actor is hidden. Keyset on
    /// `(createdAt, id)`: a row arriving while the reader scrolls sorts
    /// above the open page, so forward paging never shifts. Field-level:
    /// viewer-only; null otherwise.
    #[graphql(complexity = "connection_cost(first, last, child_complexity)")]
    async fn notifications(
        &self,
        ctx: &Context<'_>,
        first: Option<i32>,
        after: Option<String>,
        last: Option<i32>,
        before: Option<String>,
    ) -> async_graphql::Result<Option<super::notifications::NotificationConnection>> {
        if !self.is_viewer(ctx) {
            return Ok(None);
        }
        Ok(Some(
            super::notifications::page(ctx, self.identity.id, first, after, last, before).await?,
        ))
    }

    /// Whether a row has arrived since the viewer last opened the list —
    /// the band's dot. A boolean, never a count; a hidden actor's rows
    /// never light it. False for any viewer but the account's own.
    async fn has_unread_notifications(&self, ctx: &Context<'_>) -> async_graphql::Result<bool> {
        if !self.is_viewer(ctx) {
            return Ok(false);
        }
        let pool = ctx.data::<PgPool>()?;
        Ok(postgres_store::notifications::has_unread(pool, self.identity.id).await?)
    }

    /// Acts mid-handshake — awaiting a signature, the host seal, or
    /// confirmation — across devices. Field-level: viewer-only.
    #[graphql(complexity = "connection_cost(first, last, child_complexity)")]
    async fn staged_writes(
        &self,
        ctx: &Context<'_>,
        after: Option<String>,
        before: Option<String>,
        first: Option<i32>,
        last: Option<i32>,
    ) -> async_graphql::Result<Option<KeysetConnection<StagedWriteType>>> {
        if !self.is_viewer(ctx) {
            return Ok(None);
        }
        let pool = ctx.data::<PgPool>()?;
        let writes = staged::list_for_actor(pool, self.identity.id).await?;
        Ok(Some(
            offset_connection(writes, after, before, first, last, StagedWriteType).await?,
        ))
    }

    /// The client-encrypted key-backup blob, if one was uploaded —
    /// ciphertext under the recovery code; the server cannot decrypt it.
    /// Field-level: viewer-only.
    async fn key_backup(&self, ctx: &Context<'_>) -> async_graphql::Result<Option<String>> {
        if !self.is_viewer(ctx) {
            return Ok(None);
        }
        let pool = ctx.data::<PgPool>()?;
        Ok(store::latest_key_backup(pool, self.identity.id)
            .await?
            .map(|blob| B64.encode(blob)))
    }

    /// The account's attached actor public key (base64), null before
    /// the key ceremony. The client's repair-attach verifies the
    /// device-held key against this before offering it, so a device
    /// carrying another account's key never blind-fires the attach
    /// (roadmap.md slice 1.1). Field-level: viewer-only.
    async fn actor_pubkey(&self, ctx: &Context<'_>) -> Option<String> {
        if !self.is_viewer(ctx) {
            return None;
        }
        self.identity.actor_pubkey.as_ref().map(|k| B64.encode(k))
    }

    /// The account's attached address, null before the key ceremony.
    /// Field-level: viewer-only.
    async fn realization_address(&self, ctx: &Context<'_>) -> Option<String> {
        if !self.is_viewer(ctx) {
            return None;
        }
        self.identity.realization_address.clone()
    }

    /// The member whose vouch-Opinion landed the account first — the
    /// target of the reciprocation gesture; the graph's own record of the
    /// vouch is that member's Opinion. Null before landing, and for
    /// accounts without an application trace (genesis actors).
    /// Field-level: viewer-only.
    async fn invited_by(&self, ctx: &Context<'_>) -> async_graphql::Result<Option<Actor>> {
        if !self.is_viewer(ctx) {
            return Ok(None);
        }
        let pool = ctx.data::<PgPool>()?;
        Ok(store::admitting_voucher_of(pool, self.identity.id)
            .await?
            .map(|identity| {
                Actor::User(User {
                    identity,
                    viewer_session: None,
                })
            }))
    }

    /// The viewer's own stance bundle toward this person's Profile, and
    /// — with `pick` — where a candidate stance would land it. Null for
    /// a viewer with no bundle to read. `includePending: false` folds
    /// only what has landed on L1.
    async fn viewer_stance(
        &self,
        ctx: &Context<'_>,
        pick: Option<StancePickInput>,
        #[graphql(default = true)] include_pending: bool,
    ) -> async_graphql::Result<Option<StanceBundle>> {
        viewer_stance(
            ctx,
            crate::stance::FaceTarget::Node(self.identity.id),
            pick,
            include_pending,
        )
        .await
    }

    /// The borrowed view's own landed stance toward this person's
    /// Profile, for a request with no session — read-only, what a guest's
    /// face wears. Null with a session, for an account with no Profile
    /// on the graph, and where the borrowed view holds none.
    async fn borrowed_stance(
        &self,
        ctx: &Context<'_>,
    ) -> async_graphql::Result<Option<BorrowedStance>> {
        let node = self.identity.realization_address.clone().map(NodeId::Prof);
        borrowed_stance(ctx, node).await
    }

    /// Whether the viewer's reciprocal Opinion toward invitedBy exists —
    /// confirmed in the record mirror (latched on the landed application
    /// row) or in flight as one of the viewer's signed staged writes. Drives
    /// the first-login reciprocation prompt (auth.md "Reciprocation is
    /// the joiner's own act"). Vacuously true when invitedBy is null —
    /// and for any viewer but the account's own: the field exists only
    /// to drive the viewer's own prompt. False needs both addresses to
    /// exist: without them no Opinion can, because a keyless viewer has
    /// signed nothing.
    async fn has_reciprocated(&self, ctx: &Context<'_>) -> async_graphql::Result<bool> {
        if !self.is_viewer(ctx) {
            return Ok(true);
        }
        has_reciprocated(ctx, &self.identity).await
    }

    /// Whether the account dismissed the vouch-back prompt — for good,
    /// on every device (auth.md "Reciprocation is the joiner's own act").
    /// Vouching back stays reachable from the inviter's profile.
    /// Field-level: viewer-only; false for any other viewer.
    async fn vouch_back_dismissed(&self, ctx: &Context<'_>) -> async_graphql::Result<bool> {
        if !self.is_viewer(ctx) {
            return Ok(false);
        }
        let pool = ctx.data::<PgPool>()?;
        Ok(store::landed_vouch_state(pool, self.identity.id)
            .await?
            .is_some_and(|state| state.vouch_back_dismissed))
    }

    /// The account's confirmed deletion in its grace period — the
    /// Settings band and the pending screen read it. Viewer-only; null
    /// when none is confirmed (a requested-not-confirmed deletion has no
    /// status) and once cancelled.
    async fn account_deletion(
        &self,
        ctx: &Context<'_>,
    ) -> async_graphql::Result<Option<AccountDeletion>> {
        if !self.is_viewer(ctx) {
            return Ok(None);
        }
        let pool = ctx.data::<PgPool>()?;
        Ok(store::confirmed_account_deletion(pool, self.identity.id)
            .await?
            .and_then(AccountDeletion::from_store))
    }

    /// How the viewer's own account is deleted from here — the one
    /// deletion verb that will answer, or LOCKED while neither will.
    /// Viewer-only: null on anyone else's account.
    async fn deletion_path(
        &self,
        ctx: &Context<'_>,
    ) -> async_graphql::Result<Option<AccountDeletionPath>> {
        if !self.is_viewer(ctx) {
            return Ok(None);
        }
        let pool = ctx.data::<PgPool>()?;
        Ok(
            store::deletion_path(&mut *pool.acquire().await?, self.identity.id)
                .await?
                .map(AccountDeletionPath::from_store),
        )
    }

    /// The account's service state — gates acting through CoGra (auth.md
    /// "Account states"). Field-level: viewer-only.
    async fn account_state(
        &self,
        ctx: &Context<'_>,
    ) -> async_graphql::Result<Option<AccountState>> {
        if !self.is_viewer(ctx) {
            return Ok(None);
        }
        let pool = ctx.data::<PgPool>()?;
        Ok(store::credentials_by_actor(pool, self.identity.id)
            .await?
            .map(|c| AccountState::from_store(c.account_state)))
    }

    /// The freeze standing on the account; null while it is not frozen.
    /// The sign-in's own answer carries it too, under `auth.user`.
    /// Field-level: viewer-only.
    async fn account_freeze(
        &self,
        ctx: &Context<'_>,
    ) -> async_graphql::Result<Option<AccountFreeze>> {
        if !self.is_viewer(ctx) {
            return Ok(None);
        }
        let pool = ctx.data::<PgPool>()?;
        Ok(postgres_store::freeze::standing(pool, self.identity.id)
            .await?
            .map(|f| AccountFreeze::from_store(f.kind)))
    }

    /// Whether the account's email is verified — one of the two
    /// approvability proofs while an application is pending. Field-level:
    /// viewer-only.
    async fn email_verified(&self, ctx: &Context<'_>) -> async_graphql::Result<Option<bool>> {
        if !self.is_viewer(ctx) {
            return Ok(None);
        }
        let pool = ctx.data::<PgPool>()?;
        Ok(store::credentials_by_actor(pool, self.identity.id)
            .await?
            .map(|c| c.email_verified_at.is_some()))
    }

    /// The account's email address. Field-level: viewer-only.
    async fn email(&self, ctx: &Context<'_>) -> async_graphql::Result<Option<String>> {
        if !self.is_viewer(ctx) {
            return Ok(None);
        }
        let pool = ctx.data::<PgPool>()?;
        Ok(store::credentials_by_actor(pool, self.identity.id)
            .await?
            .map(|c| c.email))
    }

    /// The account's email change in flight, if any; null when none is
    /// pending or the last one ran out. Field-level: viewer-only.
    async fn pending_email_change(
        &self,
        ctx: &Context<'_>,
    ) -> async_graphql::Result<Option<PendingEmailChange>> {
        if !self.is_viewer(ctx) {
            return Ok(None);
        }
        let pool = ctx.data::<PgPool>()?;
        Ok(store::pending_email_change(pool, self.identity.id)
            .await?
            .map(PendingEmailChange::from_store))
    }

    /// When the password was last set — at registration, a reset or a
    /// change. Field-level: viewer-only.
    async fn password_changed_at(
        &self,
        ctx: &Context<'_>,
    ) -> async_graphql::Result<Option<DateTime<Utc>>> {
        if !self.is_viewer(ctx) {
            return Ok(None);
        }
        let pool = ctx.data::<PgPool>()?;
        Ok(store::password_changed_at(pool, self.identity.id).await?)
    }

    /// When the stored key backup was made — the newest, the one
    /// recovery serves; null when none was uploaded. Field-level:
    /// viewer-only.
    async fn key_backup_created_at(
        &self,
        ctx: &Context<'_>,
    ) -> async_graphql::Result<Option<DateTime<Utc>>> {
        if !self.is_viewer(ctx) {
            return Ok(None);
        }
        let pool = ctx.data::<PgPool>()?;
        Ok(store::key_backup_created_at(pool, self.identity.id).await?)
    }

    /// Cross-device preferences. Field-level: viewer-only.
    async fn preferences(
        &self,
        ctx: &Context<'_>,
    ) -> async_graphql::Result<Option<UserPreferences>> {
        if !self.is_viewer(ctx) {
            return Ok(None);
        }
        let pool = ctx.data::<PgPool>()?;
        Ok(Some(UserPreferences::from_store(
            store::preferences(pool, self.identity.id).await?,
        )))
    }

    /// The Terms version waiting for the viewer's acceptance: the one
    /// CoGra announced last, before the day it applies or after it. Null
    /// when nothing waits — the viewer accepted it, or none was announced.
    /// `acceptTerms` takes the version this names. Field-level:
    /// viewer-only.
    async fn terms_to_accept(
        &self,
        ctx: &Context<'_>,
    ) -> async_graphql::Result<Option<LegalVersion>> {
        if !self.is_viewer(ctx) {
            return Ok(None);
        }
        let pool = ctx.data::<PgPool>()?;
        Ok(
            postgres_store::legal::terms_to_accept(pool, self.identity.id)
                .await?
                .map(LegalVersion::terms),
        )
    }

    /// The account's current application — the applicant's own view of
    /// its progress; null when the account has none. With several paths
    /// the read prefers the landed path, then the approved-not-landed path
    /// with the earliest live vouch, then the newest waiting path, then
    /// the newest closed one. Reading it is the admission flow's repair
    /// hook: while some path holds a live vouch and the account has not
    /// landed, a staged Registration that was lost or collected re-stages
    /// here, on the poll — the Registration only, never anyone's Opinion
    /// (auth.md "Approval and landing"). Field-level: viewer-only.
    async fn application(&self, ctx: &Context<'_>) -> async_graphql::Result<Option<Application>> {
        if !self.is_viewer(ctx) {
            return Ok(None);
        }
        let pool = ctx.data::<PgPool>()?;
        let Some(application) = store::current_application_for(pool, self.identity.id).await?
        else {
            return Ok(None);
        };
        if application.approved_at.is_some() && application.landed_at.is_none() {
            let boundary = ctx.data::<StandInBoundary>()?;
            let cfg = ctx.data::<OnboardingConfig>()?;
            if let Err(e) =
                onboarding::ensure_admission_staged(pool, boundary, cfg, self.identity.id).await
            {
                tracing::error!(error = %e, "staged-registration repair failed");
            }
        }
        Ok(Some(Application(application)))
    }

    /// The account's own ask link — the standing capability that lets any
    /// member it is handed take up the application (auth.md "The ask
    /// link"). Holding the id is holding the link, so this resolves only
    /// for the account itself; null for accounts that never applied.
    async fn ask_link(&self, ctx: &Context<'_>) -> async_graphql::Result<Option<Uuid>> {
        if !self.is_viewer(ctx) {
            return Ok(None);
        }
        let pool = ctx.data::<PgPool>()?;
        Ok(store::ask_link_of(pool, self.identity.id).await?)
    }

    /// Applications waiting on this account's vouch — the approval queue
    /// itself, spanning both ends of the funnel: applicants staged through
    /// its invite links, and applicants it took up from an ask link
    /// (auth.md). Waiting applications only — neither approved nor
    /// rejected — oldest first. An application whose applicant has landed
    /// through another member's vouch leaves the queue at that landing: the
    /// row is filtered out on read, nothing is written, and approving it is
    /// BAD_INPUT. An application whose applicant's account deletion has
    /// executed leaves the same way, and approving it is BAD_INPUT `no
    /// longer approvable`; a deletion still in its grace leaves nothing.
    /// Field-level: resolves only for the approving account.
    #[graphql(complexity = "connection_cost(first, last, child_complexity)")]
    async fn approval_queue(
        &self,
        ctx: &Context<'_>,
        after: Option<String>,
        before: Option<String>,
        first: Option<i32>,
        last: Option<i32>,
    ) -> async_graphql::Result<Option<KeysetConnection<Application>>> {
        if !self.is_viewer(ctx) {
            return Ok(None);
        }
        let pool = ctx.data::<PgPool>()?;
        let rows = store::approval_queue(pool, self.identity.id).await?;
        Ok(Some(
            offset_connection(rows, after, before, first, last, Application).await?,
        ))
    }

    /// The account's invite links — service-side staging state, not
    /// graph structure. Field-level: each link's id is the link
    /// capability, so this resolves only for the issuing actor.
    #[graphql(complexity = "connection_cost(first, last, child_complexity)")]
    async fn invite_links(
        &self,
        ctx: &Context<'_>,
        after: Option<String>,
        before: Option<String>,
        first: Option<i32>,
        last: Option<i32>,
    ) -> async_graphql::Result<Option<KeysetConnection<InviteLink>>> {
        if !self.is_viewer(ctx) {
            return Ok(None);
        }
        let pool = ctx.data::<PgPool>()?;
        let links = store::invite_links_for(pool, self.identity.id).await?;
        Ok(Some(
            offset_connection(links, after, before, first, last, InviteLink).await?,
        ))
    }
}

/// An email change awaiting its proofs (auth.md "Email change").
#[derive(SimpleObject, Debug, Clone)]
pub struct PendingEmailChange {
    pub new_email: String,
    /// Whether this change needs the current-address code at all — false
    /// on the unverified carve-out, where the new address's link is the
    /// whole proof.
    pub requires_code: bool,
    /// The current-address code has been confirmed (always false when
    /// requiresCode is false).
    pub code_confirmed: bool,
    /// The new address's link has been opened.
    pub link_confirmed: bool,
    pub expires_at: DateTime<Utc>,
}

impl PendingEmailChange {
    pub fn from_store(change: store::EmailChange) -> Self {
        Self {
            requires_code: change.requires_code,
            code_confirmed: change.requires_code && change.original_confirmed_at.is_some(),
            link_confirmed: change.new_verified_at.is_some(),
            expires_at: change.expires_at,
            new_email: change.new_email,
        }
    }
}

/// A confirmed deletion in its grace period — what the Settings band and
/// the pending screen read (`User.accountDeletion`). scheduledFor is the
/// grace-period deadline, fixed at confirmation.
#[derive(SimpleObject, Debug, Clone)]
pub struct AccountDeletion {
    pub scheduled_for: DateTime<Utc>,
    pub includes_content: bool,
}

impl AccountDeletion {
    /// None for a request not yet confirmed: it has no deadline, and no
    /// status to read.
    pub fn from_store(deletion: store::AccountDeletion) -> Option<Self> {
        Some(Self {
            scheduled_for: deletion.scheduled_for?,
            includes_content: deletion.include_content,
        })
    }
}

/// How the viewer's own account is deleted from here (`User.deletionPath`,
/// ruling OS-15): the one deletion verb that will answer, or LOCKED while
/// neither will. Computed on the server by `store::deletion_path`; clients
/// never re-derive it from `application.*`.
#[derive(Enum, Debug, Clone, Copy, PartialEq, Eq)]
#[graphql(rename_items = "SCREAMING_SNAKE_CASE")]
pub enum AccountDeletionPath {
    /// deleteApplicantAccount — removed at once (an applicant whose
    /// Registration was never sent to Layer 1, whether or not an approval
    /// funded its address).
    Immediate,
    /// requestAccountDeletion, then the mailed link and the seven-day
    /// grace (a member, or an applicant whose Registration landed: item
    /// 69's husk path).
    ByLink,
    /// Neither verb opens: the applicant's Registration was sent and has
    /// not landed.
    Locked,
}

impl AccountDeletionPath {
    pub fn from_store(path: store::DeletionPath) -> Self {
        match path {
            store::DeletionPath::Immediate => Self::Immediate,
            store::DeletionPath::ByLink => Self::ByLink,
            store::DeletionPath::Locked => Self::Locked,
        }
    }
}

/// A User's cross-device preferences.
#[derive(SimpleObject)]
pub struct UserPreferences {
    /// Sensitive-content filter aggressiveness: 0 (show everything) to
    /// 10 (strictest); null when unset, so the frontend default applies.
    /// MVP reads it as one threshold: 0 unveils sensitive content wherever
    /// the account reads (Settings' Always unveil sensitive content); null
    /// or 1–10 keeps the veil. The 0–10 gradient is post-MVP.
    pub content_filtering_severity_level: Option<i32>,
    /// The license the composer starts a new post from; null when unset,
    /// so the composer starts at public domain (0/0). It seeds the
    /// authoring-time declaration and binds nothing: the license is
    /// settled per post at its genesis signing, and changing this never
    /// reaches a post already published.
    pub default_license: Option<License>,
    /// Whether the account has seen the intro — it shows once per
    /// account, on whichever device signs in first. False until set.
    pub has_seen_onboarding: bool,
}

impl UserPreferences {
    pub fn from_store(preferences: store::Preferences) -> Self {
        Self {
            content_filtering_severity_level: preferences
                .content_filtering_severity_level
                .map(i32::from),
            default_license: preferences
                .default_license
                .map(|(attribution, provenance)| License {
                    attribution,
                    provenance,
                }),
            has_seen_onboarding: preferences.has_seen_onboarding,
        }
    }
}

/// The anonymous view of an email change's new-address link (the
/// `emailChangeLinkCheck` query). Holding the token is holding the link.
#[derive(SimpleObject)]
pub struct EmailChangeLinkCheck {
    /// The address this link confirms — the inbox the link was mailed to.
    pub new_email: String,
    /// Where the link's change stands, by what ended it if anything did —
    /// the confirm's own end-state codes (EMAIL_CHANGE_ALREADY_APPLIED /
    /// _CANCELED / _EXPIRED), read without a session.
    pub state: EmailChangeLinkState,
}

/// PENDING: the change is live in its window (either side may already
/// have landed; a taken address still reads PENDING — the collision is
/// answered only by the signed-in confirm, EMAIL_IN_USE). APPLIED: the
/// change moved the address. CANCELED: called off, or superseded by a
/// newer request, while live. EXPIRED: its window closed before both
/// sides landed.
#[derive(Enum, Debug, Clone, Copy, PartialEq, Eq)]
#[graphql(rename_items = "SCREAMING_SNAKE_CASE")]
pub enum EmailChangeLinkState {
    Pending,
    Applied,
    Canceled,
    Expired,
}

impl EmailChangeLinkState {
    pub fn of(end: Option<store::EmailChangeEnd>) -> Self {
        match end {
            None => Self::Pending,
            Some(store::EmailChangeEnd::Applied) => Self::Applied,
            Some(store::EmailChangeEnd::Canceled) => Self::Canceled,
            Some(store::EmailChangeEnd::RanOut) => Self::Expired,
        }
    }
}

/// The anonymous view of a live password-reset link (the
/// `passwordResetLink` query). Holding the token is holding the link.
#[derive(SimpleObject)]
pub struct PasswordResetLinkCheck {
    /// The login email of the account the link resets — the username a
    /// password manager files the new password under. Never in the link.
    pub email: String,
}

/// The anonymous pre-submit view of an invite link — enough for the app
/// to gate the registration form and key ceremony on a usable capability,
/// and to show who is vouching. Holding the id is holding the link.
#[derive(SimpleObject)]
pub struct InviteLinkCheck {
    /// Whether the link can stage a new applicant now — live, unexpired,
    /// unrevoked, and (single-use) its one slot free.
    pub usable: bool,
    /// The issuing actor's handle.
    pub inviter_handle: String,
    /// The issuing actor as a public profile — the face and the name the
    /// registration form stands under; its handle is `inviterHandle`'s
    /// value. Nullable as every actor reference is (`Application.approver`).
    pub inviter: Option<Actor>,
    pub expires_at: DateTime<Utc>,
}

/// The anonymous pre-stage view of an ask link (the `askLinkCheck`
/// query) — who is asking, and whether they can be taken up right now.
/// Holding the id is holding the link.
#[derive(SimpleObject)]
pub struct AskLinkCheck {
    /// Whether the link can stage its applicant for this caller now — the
    /// account is still an applicant and, for an authenticated caller, has
    /// no application already waiting in the caller's own queue, or
    /// approved there with the caller's vouch still in flight (auth.md
    /// "The ask link"). A live application in another member's queue
    /// never blocks it. An ask link itself never expires.
    pub usable: bool,
    /// The asking account's handle. The profile door for LANDED resolves
    /// by it.
    pub applicant_handle: String,
    /// Why the link cannot stage right now; null when usable. The asker
    /// reading their own link needs no value — the client compares
    /// against its own User.askLink.
    pub reason: Option<AskLinkUnusableReason>,
}

impl AskLinkCheck {
    /// The check's answer from the link's state — one predicate with
    /// `stageApplicant`'s refusals, so the check gates the call exactly.
    ///
    /// DRIFT(EC-R3): `VouchAskUnusable.md:17` is drawn but unreachable —
    /// no WAITING_ELSEWHERE value exists; retired by design item 58.
    ///
    /// DRIFT(#126 lapse): `VouchAsk.md:17` draws WAITING_ON_VIEWER as a row
    /// standing in Invites; a row approved with the caller's vouch still
    /// in flight reads it too, but stands in no queue — undrawn.
    pub fn from_store(state: store::AskLinkState) -> Self {
        let reason = if state.landed {
            Some(AskLinkUnusableReason::Landed)
        } else if state.open_with_viewer {
            Some(AskLinkUnusableReason::WaitingOnViewer)
        } else {
            None
        };
        Self {
            usable: reason.is_none(),
            applicant_handle: state.handle,
            reason,
        }
    }
}

/// Why an ask link stages nobody for this caller right now (auth.md "The
/// ask link"). LANDED: the account is a member — the profile door
/// replaces the ask. WAITING_ON_VIEWER: an application of the account
/// already waits in the authenticated caller's own queue, or sits there
/// approved with the caller's vouch still in flight — the client opens
/// that row. WAITING_ON_VIEWER is viewer-relative; an anonymous call never
/// reads it.
#[derive(Enum, Debug, Clone, Copy, PartialEq, Eq)]
#[graphql(rename_items = "SCREAMING_SNAKE_CASE")]
pub enum AskLinkUnusableReason {
    Landed,
    WaitingOnViewer,
}

/// An invite link: pure service-side staging UX. Nothing binds at issue
/// and the link carries no stance values — the inviter chooses them at
/// approval, which is the priced act.
pub struct InviteLink(pub store::InviteLink);

#[Object]
impl InviteLink {
    /// The shareable capability: the URL carries only this id, so it is
    /// issuer-visible only.
    async fn id(&self) -> Uuid {
        self.0.id
    }

    /// The issuing actor.
    async fn inviter(&self, ctx: &Context<'_>) -> async_graphql::Result<Option<Actor>> {
        let pool = ctx.data::<PgPool>()?;
        Ok(store::actor_identity(pool, self.0.inviter_id)
            .await?
            .map(|identity| {
                Actor::User(User {
                    identity,
                    viewer_session: None,
                })
            }))
    }

    /// One applicant slot (single-use) or many applicants until expiry
    /// (multi-use).
    async fn single_use(&self) -> bool {
        self.0.single_use
    }

    async fn created_at(&self) -> DateTime<Utc> {
        self.0.created_at
    }

    async fn expires_at(&self) -> DateTime<Utc> {
        self.0.expires_at
    }

    /// Null if still live.
    async fn revoked_at(&self) -> Option<DateTime<Utc>> {
        self.0.revoked_at
    }

    /// Whether the link can stage a new applicant now — the reckoning
    /// inviteLinkCheck.usable reports.
    async fn usable(&self, ctx: &Context<'_>) -> async_graphql::Result<bool> {
        let pool = ctx.data::<PgPool>()?;
        Ok(store::invite_link_usable(pool, self.0.id).await?)
    }

    /// The inviter's approval queue: applications staged through this
    /// link, with their status, rejected ones included. An applicant whose
    /// account deletion executed leaves it, unless their application
    /// landed.
    #[graphql(complexity = "connection_cost(first, last, child_complexity)")]
    async fn applications(
        &self,
        ctx: &Context<'_>,
        after: Option<String>,
        before: Option<String>,
        first: Option<i32>,
        last: Option<i32>,
    ) -> async_graphql::Result<KeysetConnection<Application>> {
        let pool = ctx.data::<PgPool>()?;
        let rows = store::applications_for_link(pool, self.0.id).await?;
        offset_connection(rows, after, before, first, last, Application).await
    }
}

/// An application attempt — the invite-link provenance and
/// approval/landing bookkeeping of an account in the applicant state
/// (auth.md "Application"). Visible to the issuing inviter (their
/// approval queue) and to the applying account itself
/// (`User.application`).
pub struct Application(pub store::Application);

#[Object]
impl Application {
    async fn id(&self) -> Uuid {
        self.0.id
    }

    /// The applying account's handle.
    async fn handle(&self) -> &str {
        &self.0.handle
    }

    /// Whether the account has proved its email channel — one of the two
    /// approvability proofs.
    async fn email_verified(&self) -> bool {
        self.0.email_verified
    }

    /// Whether the account has attached its device-minted key and
    /// address — the other approvability proof.
    async fn key_attached(&self) -> bool {
        self.0.key_attached
    }

    /// The applicant's raw L1 identifier, `prof:<address>`, once the key
    /// is attached — the node the approver's vouch points at, and what
    /// the approver's device binds the vouch it signs to. Null before
    /// the key ceremony.
    async fn graph_id(&self, ctx: &Context<'_>) -> async_graphql::Result<Option<String>> {
        if !self.0.key_attached {
            return Ok(None);
        }
        let pool = ctx.data::<PgPool>()?;
        Ok(store::actor_identity(pool, self.0.account_id)
            .await?
            .and_then(|identity| identity.realization_address)
            .map(|address| NodeId::Prof(address).to_string()))
    }

    /// The member whose queue this application sits in — whose vouch it
    /// waits on, or whose vouch is in play: the invite link's issuer for
    /// the registration application, the member who took it up for an
    /// ask-link staging (auth.md "The ask link"). An account may have
    /// several open applications, each with its own approver. Visible
    /// wherever the application is.
    async fn approver(&self, ctx: &Context<'_>) -> async_graphql::Result<Option<Actor>> {
        let pool = ctx.data::<PgPool>()?;
        Ok(store::actor_identity(pool, self.0.approver_id)
            .await?
            .map(|identity| {
                Actor::User(User {
                    identity,
                    viewer_session: None,
                })
            }))
    }

    /// The invite link it came through; null when a member took it up
    /// through the account's ask link. Field-level: resolves only for the
    /// link's issuer — its id is the link capability.
    async fn invite_link(&self, ctx: &Context<'_>) -> async_graphql::Result<Option<InviteLink>> {
        let Some(link_id) = self.0.invite_link_id else {
            return Ok(None);
        };
        let Some(Some(viewer)) = ctx.data_opt::<Option<Viewer>>() else {
            return Ok(None);
        };
        let pool = ctx.data::<PgPool>()?;
        Ok(store::invite_link(pool, link_id)
            .await?
            .filter(|link| link.inviter_id == viewer.user_id)
            .map(InviteLink))
    }

    /// Since when this path has a live vouch — its approver's decision,
    /// whose Opinion has not landed or lapsed; null while waiting,
    /// including after a vouch lapsed. A landed path keeps it.
    async fn approved_at(&self) -> Option<DateTime<Utc>> {
        self.0.approved_at
    }

    /// When the approver closed the application without approving it —
    /// on its own (rejectApplication) or with its link's whole waiting
    /// queue (rejectLinkApplications); null otherwise. A rejection closes
    /// this queue entry only: the account persists, and a member taking up
    /// the account's ask link stages a new application (auth.md
    /// "Rejection").
    async fn rejected_at(&self) -> Option<DateTime<Utc>> {
        self.0.rejected_at
    }

    /// When the ceremony completed through this path — the account's own
    /// Registration and this path's vouch-Opinion both confirmed, the
    /// vouch the first to land; null otherwise.
    async fn landed_at(&self) -> Option<DateTime<Utc>> {
        self.0.landed_at
    }

    async fn created_at(&self) -> DateTime<Utc> {
        self.0.created_at
    }
}

/// The page-size ceiling every connection enforces (api-spec.md
/// "Pagination"): `first`/`last` above it refuse rather than silently
/// clamp, so a client asking for more than it can get finds out.
pub const MAX_PAGE_SIZE: i32 = 100;
/// The page size when neither `first` nor `last` is given — an
/// unqualified list read stays cheap.
pub const DEFAULT_PAGE_SIZE: i32 = 20;

/// The complexity a connection field charges (schema/mod.rs
/// `QueryBudgets`): the requested — or default — page size times the
/// per-item cost, plus one for the field itself. Out-of-range arguments
/// price at the cap; the resolver's own validation refuses them.
pub fn connection_cost(first: Option<i32>, last: Option<i32>, child_complexity: usize) -> usize {
    let requested = first
        .or(last)
        .unwrap_or(DEFAULT_PAGE_SIZE)
        .clamp(0, MAX_PAGE_SIZE);
    requested as usize * child_complexity + 1
}

/// Builds an offset-cursor connection over an already-loaded, ordered
/// list — small operational lists only; mirror-ordered reads use the
/// keyset helpers below. Pages are budgeted: `first`/`last` at most
/// [`MAX_PAGE_SIZE`], [`DEFAULT_PAGE_SIZE`] when neither is given.
pub async fn offset_connection<T, G>(
    items: Vec<T>,
    after: Option<String>,
    before: Option<String>,
    first: Option<i32>,
    last: Option<i32>,
    wrap: impl Fn(T) -> G,
) -> async_graphql::Result<KeysetConnection<G>>
where
    G: async_graphql::OutputType,
{
    use async_graphql::connection::query;
    validate_page_args(first, last, after.as_deref(), before.as_deref())?;
    let first = match (first, last) {
        (None, None) => Some(DEFAULT_PAGE_SIZE),
        (first, _) => first,
    };
    query(
        after,
        before,
        first,
        last,
        |after: Option<String>, before, first, last| async move {
            let decode =
                |c: Option<String>| -> Option<usize> { c.and_then(|s| s.parse::<usize>().ok()) };
            let len = items.len();
            let mut start = decode(after).map_or(0, |i| (i + 1).min(len));
            let mut end = decode(before).map_or(len, |i| i.min(len)).max(start);
            if let Some(first) = first {
                end = end.min(start + first);
            }
            if let Some(last) = last {
                start = start.max(end.saturating_sub(last));
            }
            let mut connection = Connection::new(start > 0, end < len);
            connection.edges.extend(
                items
                    .into_iter()
                    .enumerate()
                    .skip(start)
                    .take(end - start)
                    .map(|(i, item)| Edge::new(i.to_string(), wrap(item))),
            );
            Ok::<_, async_graphql::Error>(connection)
        },
    )
    .await
}

/// An L1 record identifier, exactly as Layer 1 minted it — stored and
/// served verbatim (api-spec.md "Scalars").
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct RecordId(pub String);

/// The act a minted node's identifier names: `mint:<act>` is the node the
/// act minted (layer1-interface.md §8.1), so the genesis record of a post
/// or comment is its graph id with the prefix taken off — known before
/// the record lands, since the act identifier is allocated at prepare.
fn genesis_record(l1_node_id: &str) -> String {
    l1_node_id
        .strip_prefix("mint:")
        .unwrap_or(l1_node_id)
        .to_string()
}

#[Scalar]
impl ScalarType for RecordId {
    fn parse(value: Value) -> InputValueResult<Self> {
        match value {
            Value::String(s) => Ok(RecordId(s)),
            v => Err(InputValueError::expected_type(v)),
        }
    }

    fn to_value(&self) -> Value {
        Value::String(self.0.clone())
    }
}

/// Per-field moderation state (api-spec.md "Per-field moderation").
/// SENSITIVE is the read-side flag; REDACTED means the value is gone
/// and the mark remains — record-granular, so every field carried by a
/// removed payload goes REDACTED together.
#[derive(Enum, Debug, Clone, Copy, PartialEq, Eq)]
#[graphql(rename_items = "SCREAMING_SNAKE_CASE")]
pub enum FieldModerationStatus {
    Normal,
    Sensitive,
    Redacted,
}

/// Node-level moderation cache — the cheap "is anything wrong here"
/// check; the substrate-visible verdict is the Tag record behind it
/// (moderation.md). SENSITIVE here is the author's own mark; moderator
/// verdicts reach it with the moderation slice (api-spec.md "Content
/// nodes").
#[derive(Enum, Debug, Clone, Copy, PartialEq, Eq)]
#[graphql(rename_items = "SCREAMING_SNAKE_CASE")]
pub enum ModerationStatus {
    Normal,
    Sensitive,
    Illegal,
}

/// An act payload's one-way state (layer1-interface.md §8.4): FULL
/// until the controller removes, REDUCED forever after.
#[derive(Enum, Debug, Clone, Copy, PartialEq, Eq)]
#[graphql(rename_items = "SCREAMING_SNAKE_CASE")]
pub enum PayloadState {
    Full,
    Reduced,
}

/// Who removed a node's payload. AUTHOR: `removeContent`. ACCOUNT: the
/// author's account deletion with the content sweep. PLATFORM: CoGra
/// itself, with this piece alone or with the author's whole account.
/// MODERATION: a passed moderation verdict.
/// AUTHOR and ACCOUNT both read `Removed by its author`; the data keeps
/// them distinct.
#[derive(Enum, Debug, Clone, Copy, PartialEq, Eq)]
#[graphql(rename_items = "SCREAMING_SNAKE_CASE")]
pub enum RemovalAgent {
    Author,
    Account,
    Platform,
    Moderation,
}

impl RemovalAgent {
    /// The agent a tombstone's reason names (retention-archive.md §1):
    /// the two self-service reasons by name, the two platform reasons as
    /// one agent, every other reason a moderation trigger.
    fn of(reason: &str) -> Self {
        match reason {
            postgres_store::removal::AUTHOR_REMOVAL => Self::Author,
            postgres_store::removal::ACCOUNT_REMOVAL => Self::Account,
            _ if by_cogra(reason) => Self::Platform,
            _ => Self::Moderation,
        }
    }
}

/// Whether a tombstone's reason says CoGra removed it. Which of the two
/// causes it was is recorded and never served, so every answer goes
/// through here and none tells them apart.
fn by_cogra(reason: &str) -> bool {
    postgres_store::removal::PlatformCause::of_removal_reason(reason).is_some()
}

/// A content node's payload removal, read off the node itself —
/// `Post.removal` and `Comment.removal`. Nodes are never deleted, so a
/// removed node still resolves and wears this mark wherever it appears.
#[derive(SimpleObject, Debug, Clone)]
pub struct Removal {
    /// When the payload was removed — the removal's own instant.
    pub at: DateTime<Utc>,
    pub by: RemovalAgent,
}

/// Who deleted an account. HOLDER: the person whose account it was.
/// PLATFORM: CoGra.
#[derive(Enum, Debug, Clone, Copy, PartialEq, Eq)]
#[graphql(rename_items = "SCREAMING_SNAKE_CASE")]
pub enum AccountRemovalAgent {
    Holder,
    Platform,
}

impl AccountRemovalAgent {
    /// Who the deletion's recorded reason names. None for a reason that
    /// names nobody: who deleted an account is never guessed.
    fn of(reason: &str) -> Option<Self> {
        match reason {
            postgres_store::removal::ACCOUNT_REMOVAL => Some(Self::Holder),
            _ if by_cogra(reason) => Some(Self::Platform),
            _ => None,
        }
    }
}

/// An account's deletion, read off the account itself — `User.removal`,
/// the counterpart of a post's or a comment's `Removal`. The account still
/// resolves, and wears this mark where its bio stood.
#[derive(SimpleObject, Debug, Clone)]
pub struct AccountRemoval {
    /// When the account was deleted — the deletion's own instant.
    pub at: DateTime<Utc>,
    pub by: AccountRemovalAgent,
}

impl AccountRemoval {
    fn from_store(removal: postgres_store::removal::Removal) -> Option<Self> {
        Some(Self {
            at: removal.at,
            by: AccountRemovalAgent::of(&removal.reason)?,
        })
    }
}

/// A node's removal mark and the `updatedAt` it keeps, read once per
/// removed node through its loader. None for a node whose current version
/// is not tombstoned.
async fn node_removal<L>(
    ctx: &Context<'_>,
    redacted: bool,
    id: Uuid,
) -> async_graphql::Result<Option<postgres_store::removal::Removal>>
where
    L: async_graphql::dataloader::Loader<
            Uuid,
            Value = postgres_store::removal::Removal,
            Error = crate::loaders::LoadError,
        >,
{
    if !redacted {
        return Ok(None);
    }
    Ok(ctx.data::<DataLoader<L>>()?.load_one(id).await?)
}

/// The mark a removed node wears: its tombstone's instant and agent.
fn removal_mark(removal: Option<postgres_store::removal::Removal>) -> Option<Removal> {
    removal.map(|r| Removal {
        at: r.at,
        by: RemovalAgent::of(&r.reason),
    })
}

/// The `updatedAt` of a node: its current version's instant — or, on a
/// removed node, the instant of the newest version before its tombstone,
/// since a removal is no edit and never moves it.
fn updated_at(
    created_at: DateTime<Utc>,
    version_created_at: DateTime<Utc>,
    removal: Option<&postgres_store::removal::Removal>,
) -> DateTime<Utc> {
    removal
        .and_then(|r| r.updated_at)
        .unwrap_or(version_created_at)
        .max(created_at)
}

/// The license qualifiers a content node was minted with (§5 of
/// platform-guidelines.md; layer1-interface.md §10) — set by the creator
/// when the node entered the graph, immutable thereafter, and surviving
/// payload removal. Both are duties on *downstream use*, never a
/// statement about how the content was made.
#[derive(SimpleObject)]
pub struct License {
    /// `a` — the degree to which a use must credit the maker, on
    /// `[0, 1]` (attribution, layer1-interface.md §10). CoGra publishes
    /// three readings: 0 no credit owed, 0.5 credit on commercial uses
    /// only, 1 credit on every use.
    pub attribution: f64,
    /// `o` — the degree to which a use must be tracked publicly and
    /// left open to audit, on `[0, 1]` (provenance, layer1-interface.md
    /// §10). CoGra publishes three readings: 0 no record owed, 0.5 a
    /// public record of commercial uses only, 1 a public record of every
    /// use.
    pub provenance: f64,
}

impl License {
    /// The pair the display row's canonical string carries. An
    /// unparseable string is an invariant break, not a licensing
    /// choice — the read fails rather than inventing a weaker or
    /// stronger pair than the record published.
    fn of(canonical: &str) -> async_graphql::Result<Self> {
        let license = crate::content::License::parse(canonical)
            .ok_or_else(|| super::faults::Fault::new("license qualifiers are unreadable"))?;
        Ok(Self {
            attribution: license.attribution,
            provenance: license.provenance,
        })
    }
}

/// Text carrying its own moderation status. `value` is null when the
/// field is redacted, or unset where the field is optional — `status`
/// disambiguates; empty is a value, null never is.
#[derive(SimpleObject)]
pub struct ModeratedText {
    pub value: Option<String>,
    pub status: FieldModerationStatus,
}

impl ModeratedText {
    /// A display field under the row's redaction state: a tombstoned
    /// version row serves REDACTED with null values (layers.md §5).
    fn from_version(value: Option<String>, redacted: bool) -> Self {
        if redacted {
            Self {
                value: None,
                status: FieldModerationStatus::Redacted,
            }
        } else {
            Self {
                value,
                status: FieldModerationStatus::Normal,
            }
        }
    }

    /// A body field under the row's redaction state *and* the sensitive
    /// marks on it. The value still travels — SENSITIVE is a read-side
    /// filter, not a removal (moderation.md §1) — and the client veils it.
    ///
    /// Redaction wins where both apply: a removed value has nothing left
    /// to warn about, and `illegal` takes precedence over `sensitive`
    /// (moderation.md §1).
    fn veiled(value: Option<String>, redacted: bool, marks: SensitiveMarks) -> Self {
        let text = Self::from_version(value, redacted);
        if marks.veiled() && text.status == FieldModerationStatus::Normal {
            Self {
                status: FieldModerationStatus::Sensitive,
                ..text
            }
        } else {
            text
        }
    }
}

/// Where a node stands relative to L1 finality. PENDING: authored and
/// signed, not yet ordered — real content whose place in the order is
/// not yet fixed (substrate.md §6). LANDED: the minting act is ordered
/// fact. There is no expired state: an expired act's content leaves
/// every reader's view.
#[derive(Enum, Debug, Clone, Copy, PartialEq, Eq)]
#[graphql(rename_items = "SCREAMING_SNAKE_CASE")]
pub enum LandingState {
    Pending,
    Landed,
}

/// A node's landing position. `epoch` is the graph's own clock and is
/// null exactly while `state` is PENDING — a pending write has no causal
/// key yet (architecture.md "The write path").
#[derive(SimpleObject, Debug, Clone, Copy, PartialEq, Eq)]
pub struct Landing {
    pub state: LandingState,
    pub epoch: Option<i64>,
}

impl Landing {
    /// A node lands when its own minting record does *and* nothing it
    /// carries is still settling: an unlanded edit leaves the node
    /// pending, because the text on screen is the pending version.
    fn of(order: Option<postgres_store::content::LandingOrder>, version_pending: bool) -> Self {
        match order {
            Some(o) if !version_pending => Self {
                state: LandingState::Landed,
                epoch: Some(o.landed_epoch),
            },
            _ => Self {
                state: LandingState::Pending,
                epoch: None,
            },
        }
    }
}

/// The primary public-content surface: an L1 Content node minted by
/// its author's Publish record, rendered from the display store
/// (post.md).
pub struct PostType(pub postgres_store::content::Post);

#[Object(name = "Post")]
impl PostType {
    async fn id(&self) -> Uuid {
        self.0.id
    }

    /// The post's raw L1 identifier — the `mint` its genesis record
    /// minted, and the identifier every record toward it names. A
    /// device binds the acts it signs about this post to it.
    async fn graph_id(&self) -> &str {
        &self.0.l1_node_id
    }

    /// When this node was created — when its minting record was
    /// authored, which on a pending node precedes landing.
    async fn created_at(&self) -> DateTime<Utc> {
        self.0.created_at
    }

    /// The most recent fold-winning update's promotion; equals
    /// `createdAt` if never changed. A removal is no update: a removed
    /// post keeps the instant of its last version.
    async fn updated_at(&self, ctx: &Context<'_>) -> async_graphql::Result<DateTime<Utc>> {
        let removal =
            node_removal::<PostRemovalLoader>(ctx, self.0.redaction_reason.is_some(), self.0.id)
                .await?;
        Ok(updated_at(
            self.0.created_at,
            self.0.version_created_at,
            removal.as_ref(),
        ))
    }

    /// The act that minted this post — what `removeContent` names to
    /// remove it, pending included: a post in flight has no record yet,
    /// and its genesis act is the record it will be.
    async fn genesis_record_id(&self) -> RecordId {
        RecordId(genesis_record(&self.0.l1_node_id))
    }

    /// The post's payload removal, if any — the visible mark removal
    /// leaves (never erase silently); null while the payload is carried.
    async fn removal(&self, ctx: &Context<'_>) -> async_graphql::Result<Option<Removal>> {
        Ok(removal_mark(
            node_removal::<PostRemovalLoader>(ctx, self.0.redaction_reason.is_some(), self.0.id)
                .await?,
        ))
    }

    /// Where this post stands relative to L1 finality.
    async fn landing(&self) -> Landing {
        Landing::of(self.0.order, self.0.version_pending)
    }

    /// Records authored from this node — for an actor, their outgoing
    /// chronicle; the generic way to read any relationship before named
    /// convenience views exist. Filter by family, by the kind of node
    /// on the far end, by parameter sign (e.g. only vouch-positive
    /// Opinions, or (0,0) update records), payload-marked state, genesis
    /// (`true`: only the records that anchor their node — a person's
    /// posts' own Publish records, never the edits), and/or a
    /// landing-epoch window.
    #[graphql(complexity = "connection_cost(first, last, child_complexity)")]
    #[expect(
        clippy::too_many_arguments,
        reason = "each argument is a GraphQL field argument the Node interface declares; grouping them into a struct would change the published contract"
    )]
    async fn outgoing_records(
        &self,
        ctx: &Context<'_>,
        family: Option<RecordFamily>,
        to_kind: Option<NodeKind>,
        p_directed_sign: Option<Sign>,
        p_interest_sign: Option<Sign>,
        payload_marked: Option<bool>,
        genesis: Option<bool>,
        since_epoch: Option<i64>,
        until_epoch: Option<i64>,
        first: Option<i32>,
        after: Option<String>,
        last: Option<i32>,
        before: Option<String>,
    ) -> async_graphql::Result<RecordConnection> {
        node_records(
            ctx,
            vec![self.0.l1_node_id.clone()],
            mirror::Direction::Outgoing,
            NodeRecordsArgs {
                family,
                far_kind: to_kind,
                p_directed_sign,
                p_interest_sign,
                payload_marked,
                genesis,
                since_epoch,
                until_epoch,
                first,
                after,
                last,
                before,
            },
        )
        .await
    }

    /// Records pointing at this node. Exposed as public topology / an
    /// inbound-attention surface only — per the feed-ranking model,
    /// inbound records never shape this node's own feed. Same filters
    /// as outgoingRecords; fromKind selects the source kind.
    #[graphql(complexity = "connection_cost(first, last, child_complexity)")]
    #[expect(
        clippy::too_many_arguments,
        reason = "each argument is a GraphQL field argument the Node interface declares; grouping them into a struct would change the published contract"
    )]
    async fn incoming_records(
        &self,
        ctx: &Context<'_>,
        family: Option<RecordFamily>,
        from_kind: Option<NodeKind>,
        p_directed_sign: Option<Sign>,
        p_interest_sign: Option<Sign>,
        payload_marked: Option<bool>,
        genesis: Option<bool>,
        since_epoch: Option<i64>,
        until_epoch: Option<i64>,
        first: Option<i32>,
        after: Option<String>,
        last: Option<i32>,
        before: Option<String>,
    ) -> async_graphql::Result<RecordConnection> {
        node_records(
            ctx,
            vec![self.0.l1_node_id.clone()],
            mirror::Direction::Incoming,
            NodeRecordsArgs {
                family,
                far_kind: from_kind,
                p_directed_sign,
                p_interest_sign,
                payload_marked,
                genesis,
                since_epoch,
                until_epoch,
                first,
                after,
                last,
                before,
            },
        )
        .await
    }

    async fn title(&self) -> ModeratedText {
        ModeratedText::from_version(self.0.title.clone(), self.0.redaction_reason.is_some())
    }

    async fn description(&self) -> ModeratedText {
        ModeratedText::veiled(
            self.0.description.clone(),
            self.0.redaction_reason.is_some(),
            SensitiveMarks::of(self.0.sensitive),
        )
    }

    /// The words half of the body; **value null on a media post**, whose
    /// body is its gallery. A post's body is words or media and never
    /// both, so exactly one of `content.value` and `attachments` carries
    /// it. Words that belong beside a picture are the `description`.
    async fn content(&self) -> ModeratedText {
        ModeratedText::veiled(
            Some(self.0.content.clone()).filter(|c| !c.is_empty()),
            self.0.redaction_reason.is_some(),
            SensitiveMarks::of(self.0.sensitive),
        )
    }

    /// The author's **own** sensitive mark, alone — not the veil.
    ///
    /// The body statuses carry the veil, which is the OR of this mark and
    /// a moderator's verdict. An edit switch must read this field
    /// instead: it is the author's own state, the only one an edit can
    /// change, and a switch bound to the OR would show a moderated post
    /// as self-marked and then silently claim to unmark it
    /// (moderation.md §1).
    async fn sensitive_self_mark(&self) -> bool {
        self.0.sensitive
    }

    /// The public reason the author gave for their own sensitive mark —
    /// null when the post is unmarked, when the mark carries no reason,
    /// and when the payload has been removed. Shown on the veil, so a
    /// reader chooses whether to look knowing what they would look at
    /// (design/readme.md §13).
    async fn sensitive_reason(&self) -> Option<String> {
        self.0
            .redaction_reason
            .is_none()
            .then(|| self.0.sensitive_reason.clone())
            .flatten()
    }

    /// The gallery, in the author's order, the first entry the cover.
    ///
    /// A bounded list rather than a connection: the write side caps a post
    /// at ten attachments, so the whole gallery is always servable and a
    /// page argument would promise a pagination this read cannot honour —
    /// the same shape `topics` and `references` carry, for the same
    /// reason.
    ///
    /// Empty on a removed post: redaction is record-granular, so the
    /// pictures go with the words whichever tombstoned version is current.
    #[graphql(complexity = "gallery_cost(crate::media::MAX_POST_ATTACHMENTS, child_complexity)")]
    async fn attachments(
        &self,
        ctx: &Context<'_>,
    ) -> async_graphql::Result<Vec<MediaAttachmentType>> {
        if self.0.redaction_reason.is_some() {
            return Ok(Vec::new());
        }
        post_gallery(ctx, self.0.version_id).await
    }

    /// The gallery's moderation state — one state for the whole set, not
    /// one per picture.
    async fn attachments_status(&self) -> FieldModerationStatus {
        attachments_status(
            self.0.redaction_reason.is_some(),
            SensitiveMarks::of(self.0.sensitive),
        )
    }

    async fn author(&self, ctx: &Context<'_>) -> async_graphql::Result<Option<User>> {
        author_user(ctx, self.0.author_id).await
    }

    /// The license qualifiers the minting Publish record carried.
    async fn license(&self) -> async_graphql::Result<License> {
        License::of(&self.0.license)
    }

    async fn moderation_status(&self) -> ModerationStatus {
        node_moderation_status(SensitiveMarks::of(self.0.sensitive))
    }

    /// This post's direct comments — genesis Reviews whose A leg
    /// enters here — newest-first: pending entries, then landed entries
    /// in landing order (a comment's landing position is its genesis, so
    /// edits never reorder the thread), keyset-paginated.
    /// `includePending: false` serves only what has landed on L1.
    #[graphql(complexity = "connection_cost(first, last, child_complexity)")]
    async fn comments(
        &self,
        ctx: &Context<'_>,
        after: Option<String>,
        before: Option<String>,
        first: Option<i32>,
        last: Option<i32>,
        #[graphql(default = true)] include_pending: bool,
    ) -> async_graphql::Result<CommentConnection> {
        let page = ThreadPage {
            target: self.0.id,
            order: ThreadOrder::NewestFirst,
            include_pending,
        };
        comments_connection(ctx, page, after, before, first, last).await
    }

    /// This post's current topics — the author's own declarations, as
    /// the current-topics fold reads them: newest record per (author,
    /// content, Type), a winner at `(0,0)` read as withdrawn (hashtag.md
    /// §4).
    ///
    /// Third-party topic claims are deliberately absent: they reach a
    /// viewer only through the tagger, at a forward-path weight the
    /// ranker computes, and the ranker arrives in slice 3.
    /// `includePending: false` serves only what has landed on L1; the
    /// pending half is the viewer's own in-flight tags on their own
    /// content.
    #[graphql(complexity = "fold_cost(child_complexity)")]
    async fn topics(
        &self,
        ctx: &Context<'_>,
        #[graphql(default = true)] include_pending: bool,
    ) -> async_graphql::Result<Vec<TopicClaim>> {
        topic_claims(ctx, &self.0.l1_node_id, self.0.author_id, include_pending).await
    }

    /// This post's current citations — quotes, embeds and mentions the
    /// author built into it, as the current-references fold reads them:
    /// the (author, artifact, target) bundle summed then clipped, a
    /// bundle netting to `(0, 0)` read as withdrawn.
    ///
    /// The author's own citations only. A stranger's citation off this
    /// post reaches a viewer through the citer, at a forward-path weight
    /// the ranker computes, and the ranker arrives in slice 3.
    /// `includePending: false` serves only what has landed on L1; the
    /// pending half is the viewer's own in-flight citations on their own
    /// content.
    #[graphql(complexity = "fold_cost(child_complexity)")]
    async fn references(
        &self,
        ctx: &Context<'_>,
        #[graphql(default = true)] include_pending: bool,
    ) -> async_graphql::Result<Vec<ReferenceClaim>> {
        reference_claims(ctx, &self.0.l1_node_id, self.0.author_id, include_pending).await
    }

    /// How many rows `references` serves under the same `includePending`
    /// for the same viewer — the number a card prints, without the rows or
    /// their targets. Priced as one field.
    async fn reference_count(
        &self,
        ctx: &Context<'_>,
        #[graphql(default = true)] include_pending: bool,
    ) -> async_graphql::Result<i32> {
        reference_count_of(ctx, &self.0.l1_node_id, self.0.author_id, include_pending).await
    }

    /// The viewer's own stance bundle toward this post, and — with
    /// `pick` — where a candidate stance would land it. Null for a
    /// viewer with no bundle to read. `includePending: false` folds
    /// only what has landed on L1.
    async fn viewer_stance(
        &self,
        ctx: &Context<'_>,
        pick: Option<StancePickInput>,
        #[graphql(default = true)] include_pending: bool,
    ) -> async_graphql::Result<Option<StanceBundle>> {
        viewer_stance(
            ctx,
            crate::stance::FaceTarget::Node(self.0.id),
            pick,
            include_pending,
        )
        .await
    }

    /// The borrowed view's own landed stance toward this post, for a
    /// request with no session — read-only, what a guest's face wears.
    /// Null with a session, and where the borrowed view holds none.
    async fn borrowed_stance(
        &self,
        ctx: &Context<'_>,
    ) -> async_graphql::Result<Option<BorrowedStance>> {
        borrowed_stance(ctx, NodeId::parse(&self.0.l1_node_id).ok()).await
    }

    /// The viewer's own Publish bundle toward this post — the raw sum of
    /// the records they authored it with, and the clip of that sum.
    /// Answers only the post's creator; null for every other viewer and
    /// for no session. Unlike `viewerStance`, it counts payload-marked
    /// records, since every Publish is one. `includePending: false`
    /// folds only what has landed on L1.
    async fn viewer_backing(
        &self,
        ctx: &Context<'_>,
        #[graphql(default = true)] include_pending: bool,
    ) -> async_graphql::Result<Option<BackingBundle>> {
        let Some(Some(viewer)) = ctx.data_opt::<Option<Viewer>>() else {
            return Ok(None);
        };
        if viewer.user_id != self.0.author_id {
            return Ok(None);
        }
        let pool = ctx.data::<PgPool>()?;
        let read = crate::stance::publish_backing(
            pool,
            viewer.user_id,
            &self.0.l1_node_id,
            include_pending,
        )
        .await;
        match read {
            Ok(sum) => Ok(Some(BackingBundle { sum })),
            Err(crate::stance::StanceError::Internal(_)) => Ok(None),
            Err(e) => Err(e.into()),
        }
    }

    /// When the viewer saved this post; null when not kept, or with no
    /// session. What the menus' Save / Unsave row reads.
    async fn viewer_bookmarked_at(
        &self,
        ctx: &Context<'_>,
    ) -> async_graphql::Result<Option<DateTime<Utc>>> {
        viewer_bookmarked_at(ctx, self.0.id).await
    }
}

/// The universal threading primitive: an L1 Comment node minted by the
/// terminal leg of its author's Review record (comment.md).
pub struct CommentType(pub postgres_store::content::Comment);

#[Object(name = "Comment")]
impl CommentType {
    async fn id(&self) -> Uuid {
        self.0.id
    }

    /// The comment's raw L1 identifier — the `mint` its genesis record
    /// minted, and the identifier every record toward it names. A
    /// device binds the acts it signs about this comment to it.
    async fn graph_id(&self) -> &str {
        &self.0.l1_node_id
    }

    /// When this node was created — when its minting record was
    /// authored, which on a pending node precedes landing.
    async fn created_at(&self) -> DateTime<Utc> {
        self.0.created_at
    }

    /// The most recent fold-winning update's promotion; equals
    /// `createdAt` if never changed. A removal is no update.
    async fn updated_at(&self, ctx: &Context<'_>) -> async_graphql::Result<DateTime<Utc>> {
        let removal =
            node_removal::<CommentRemovalLoader>(ctx, self.0.redaction_reason.is_some(), self.0.id)
                .await?;
        Ok(updated_at(
            self.0.created_at,
            self.0.version_created_at,
            removal.as_ref(),
        ))
    }

    /// The act that minted this comment — what `removeContent` names to
    /// remove it, pending included.
    async fn genesis_record_id(&self) -> RecordId {
        RecordId(genesis_record(&self.0.l1_node_id))
    }

    /// The comment's payload removal, if any — the same mark a post's
    /// carries. Its replies keep their parent and stay readable.
    async fn removal(&self, ctx: &Context<'_>) -> async_graphql::Result<Option<Removal>> {
        Ok(removal_mark(
            node_removal::<CommentRemovalLoader>(ctx, self.0.redaction_reason.is_some(), self.0.id)
                .await?,
        ))
    }

    /// Where this comment stands relative to L1 finality.
    async fn landing(&self) -> Landing {
        Landing::of(self.0.order, self.0.version_pending)
    }

    /// Records authored from this node — for an actor, their outgoing
    /// chronicle; the generic way to read any relationship before named
    /// convenience views exist. Filter by family, by the kind of node
    /// on the far end, by parameter sign (e.g. only vouch-positive
    /// Opinions, or (0,0) update records), payload-marked state, genesis
    /// (`true`: only the records that anchor their node — a person's
    /// posts' own Publish records, never the edits), and/or a
    /// landing-epoch window.
    #[graphql(complexity = "connection_cost(first, last, child_complexity)")]
    #[expect(
        clippy::too_many_arguments,
        reason = "each argument is a GraphQL field argument the Node interface declares; grouping them into a struct would change the published contract"
    )]
    async fn outgoing_records(
        &self,
        ctx: &Context<'_>,
        family: Option<RecordFamily>,
        to_kind: Option<NodeKind>,
        p_directed_sign: Option<Sign>,
        p_interest_sign: Option<Sign>,
        payload_marked: Option<bool>,
        genesis: Option<bool>,
        since_epoch: Option<i64>,
        until_epoch: Option<i64>,
        first: Option<i32>,
        after: Option<String>,
        last: Option<i32>,
        before: Option<String>,
    ) -> async_graphql::Result<RecordConnection> {
        node_records(
            ctx,
            vec![self.0.l1_node_id.clone()],
            mirror::Direction::Outgoing,
            NodeRecordsArgs {
                family,
                far_kind: to_kind,
                p_directed_sign,
                p_interest_sign,
                payload_marked,
                genesis,
                since_epoch,
                until_epoch,
                first,
                after,
                last,
                before,
            },
        )
        .await
    }

    /// Records pointing at this node. Exposed as public topology / an
    /// inbound-attention surface only — per the feed-ranking model,
    /// inbound records never shape this node's own feed. Same filters
    /// as outgoingRecords; fromKind selects the source kind.
    #[graphql(complexity = "connection_cost(first, last, child_complexity)")]
    #[expect(
        clippy::too_many_arguments,
        reason = "each argument is a GraphQL field argument the Node interface declares; grouping them into a struct would change the published contract"
    )]
    async fn incoming_records(
        &self,
        ctx: &Context<'_>,
        family: Option<RecordFamily>,
        from_kind: Option<NodeKind>,
        p_directed_sign: Option<Sign>,
        p_interest_sign: Option<Sign>,
        payload_marked: Option<bool>,
        genesis: Option<bool>,
        since_epoch: Option<i64>,
        until_epoch: Option<i64>,
        first: Option<i32>,
        after: Option<String>,
        last: Option<i32>,
        before: Option<String>,
    ) -> async_graphql::Result<RecordConnection> {
        node_records(
            ctx,
            vec![self.0.l1_node_id.clone()],
            mirror::Direction::Incoming,
            NodeRecordsArgs {
                family,
                far_kind: from_kind,
                p_directed_sign,
                p_interest_sign,
                payload_marked,
                genesis,
                since_epoch,
                until_epoch,
                first,
                after,
                last,
                before,
            },
        )
        .await
    }

    async fn content(&self) -> ModeratedText {
        ModeratedText::veiled(
            Some(self.0.content.clone()),
            self.0.redaction_reason.is_some(),
            SensitiveMarks::of(self.0.sensitive),
        )
    }

    /// The author's own sensitive mark, alone — the state an edit switch
    /// reads, for the reasons a post's carries.
    async fn sensitive_self_mark(&self) -> bool {
        self.0.sensitive
    }

    /// The public reason the author gave for their own sensitive mark;
    /// same three nulls a post's carries.
    async fn sensitive_reason(&self) -> Option<String> {
        self.0
            .redaction_reason
            .is_none()
            .then(|| self.0.sensitive_reason.clone())
            .flatten()
    }

    /// The gallery, in the author's order — at most four, and no cover: a
    /// comment's media supports its words rather than replacing them, so
    /// nothing here leads the way a post's first picture does.
    #[graphql(complexity = "gallery_cost(crate::media::MAX_COMMENT_ATTACHMENTS, child_complexity)")]
    async fn attachments(
        &self,
        ctx: &Context<'_>,
    ) -> async_graphql::Result<Vec<MediaAttachmentType>> {
        if self.0.redaction_reason.is_some() {
            return Ok(Vec::new());
        }
        comment_gallery(ctx, self.0.version_id).await
    }

    /// The gallery's moderation state — one state for the whole set.
    async fn attachments_status(&self) -> FieldModerationStatus {
        attachments_status(
            self.0.redaction_reason.is_some(),
            SensitiveMarks::of(self.0.sensitive),
        )
    }

    async fn author(&self, ctx: &Context<'_>) -> async_graphql::Result<Option<User>> {
        author_user(ctx, self.0.author_id).await
    }

    /// The license qualifiers the minting Review record carried.
    async fn license(&self) -> async_graphql::Result<License> {
        License::of(&self.0.license)
    }

    /// The node this comment is on — the genesis Review's parent.
    async fn target(&self, ctx: &Context<'_>) -> async_graphql::Result<Option<CommentTarget>> {
        let pool = ctx.data::<PgPool>()?;
        Ok(match self.0.target_type.as_str() {
            "post" => postgres_store::content::post(pool, self.0.target_id)
                .await?
                .map(|p| CommentTarget::Post(PostType(p))),
            "comment" => postgres_store::content::comment(pool, self.0.target_id)
                .await?
                .map(|c| CommentTarget::Comment(CommentType(c))),
            _ => None,
        })
    }

    /// The post this comment's thread hangs under — the target itself for
    /// a top-level comment, the thread's post for a reply at any depth.
    /// Null when the chain ends at no post the server holds.
    async fn post(&self, ctx: &Context<'_>) -> async_graphql::Result<Option<PostType>> {
        let loader = ctx.data::<DataLoader<crate::loaders::ThreadPostLoader>>()?;
        Ok(loader.load_one(self.0.id).await?.map(PostType))
    }

    async fn moderation_status(&self) -> ModerationStatus {
        node_moderation_status(SensitiveMarks::of(self.0.sensitive))
    }

    /// This comment's direct replies, in `order` — oldest-first by
    /// default: landed entries in landing order, then pending entries,
    /// which are the newest and so close the branch. `NEWEST_FIRST`
    /// reads the same sequence the other way, pending entries leading.
    /// Cursors are shared between the two orders. `includePending:
    /// false` serves only what has landed on L1.
    #[graphql(complexity = "connection_cost(first, last, child_complexity)")]
    #[expect(
        clippy::too_many_arguments,
        reason = "each argument is a GraphQL field argument of `replies`; grouping them into a struct would change the published contract"
    )]
    async fn replies(
        &self,
        ctx: &Context<'_>,
        #[graphql(default)] order: ReplyOrder,
        after: Option<String>,
        before: Option<String>,
        first: Option<i32>,
        last: Option<i32>,
        #[graphql(default = true)] include_pending: bool,
    ) -> async_graphql::Result<CommentConnection> {
        let page = ThreadPage {
            target: self.0.id,
            order: order.into(),
            include_pending,
        };
        comments_connection(ctx, page, after, before, first, last).await
    }

    /// This comment's current topics — the same fold and the same
    /// author-owned channel as `Post.topics`; a Comment is Taggable
    /// like any other passive node.
    #[graphql(complexity = "fold_cost(child_complexity)")]
    async fn topics(
        &self,
        ctx: &Context<'_>,
        #[graphql(default = true)] include_pending: bool,
    ) -> async_graphql::Result<Vec<TopicClaim>> {
        topic_claims(ctx, &self.0.l1_node_id, self.0.author_id, include_pending).await
    }

    /// This comment's current citations — the same fold and the same
    /// author-owned channel as `Post.references`; a Comment is a citing
    /// artifact like any other passive node.
    #[graphql(complexity = "fold_cost(child_complexity)")]
    async fn references(
        &self,
        ctx: &Context<'_>,
        #[graphql(default = true)] include_pending: bool,
    ) -> async_graphql::Result<Vec<ReferenceClaim>> {
        reference_claims(ctx, &self.0.l1_node_id, self.0.author_id, include_pending).await
    }

    /// How many rows `references` serves under the same `includePending`
    /// for the same viewer — the same count `Post.referenceCount` reads.
    /// Priced as one field.
    async fn reference_count(
        &self,
        ctx: &Context<'_>,
        #[graphql(default = true)] include_pending: bool,
    ) -> async_graphql::Result<i32> {
        reference_count_of(ctx, &self.0.l1_node_id, self.0.author_id, include_pending).await
    }

    /// The viewer's own stance bundle toward this comment, and — with
    /// `pick` — where a candidate stance would land it. Null for a
    /// viewer with no bundle to read. `includePending: false` folds
    /// only what has landed on L1.
    async fn viewer_stance(
        &self,
        ctx: &Context<'_>,
        pick: Option<StancePickInput>,
        #[graphql(default = true)] include_pending: bool,
    ) -> async_graphql::Result<Option<StanceBundle>> {
        viewer_stance(
            ctx,
            crate::stance::FaceTarget::Node(self.0.id),
            pick,
            include_pending,
        )
        .await
    }

    /// The borrowed view's own landed stance toward this comment, for a
    /// request with no session — read-only, what a guest's face wears.
    /// Null with a session, and where the borrowed view holds none.
    async fn borrowed_stance(
        &self,
        ctx: &Context<'_>,
    ) -> async_graphql::Result<Option<BorrowedStance>> {
        borrowed_stance(ctx, NodeId::parse(&self.0.l1_node_id).ok()).await
    }

    /// When the viewer saved this comment; null when not kept, or with no
    /// session. What the comment menus' Save / Unsave row reads.
    async fn viewer_bookmarked_at(
        &self,
        ctx: &Context<'_>,
    ) -> async_graphql::Result<Option<DateTime<Utc>>> {
        viewer_bookmarked_at(ctx, self.0.id).await
    }
}

/// A topic — on the substrate an L1 Type node: named identity, compared
/// by byte equality, anchored vacuously, owned by nobody. CoGra's naming
/// service canonicalizes (lowercase, no `#`, ASCII `[a-z0-9._-]`, at
/// most 128 bytes) and keys its registry by UUIDv5 of the canonical
/// name. Content reaches it through Tag records; follows are Affinity
/// records.
///
/// Deliberately **not** a `Node`. `Node` promises `createdAt`,
/// `updatedAt` and `landing` — substrate facts about a *minted* node —
/// and a Type has no minting record, no author, and never pends: it
/// exists as soon as some accepted record names it. There is nothing
/// here to date and nothing to land, so the interface is not implemented
/// rather than answered with fictions.
///
/// A `Hashtag` is served for any well-formed name, whether or not any
/// record has yet referenced it: reads never write the registry.
pub struct HashtagType {
    /// The canonical name — what `common::hashtag::canonicalize` returns.
    pub name: String,
}

#[Object(name = "Hashtag")]
impl HashtagType {
    /// The content-addressed id: `UUIDv5(HASHTAG_NAMESPACE, name)`. A
    /// pure function of the name, identical on every instance and fork.
    async fn id(&self) -> Uuid {
        hashtag_uuid(&self.name)
    }

    /// The canonical tag — lowercase, without `#`.
    async fn name(&self) -> ModeratedText {
        ModeratedText::from_version(Some(self.name.clone()), false)
    }

    /// Constant NORMAL until the moderation slice stores verdicts; the
    /// substrate-visible verdict is The Moderator's Tag behind it.
    async fn moderation_status(&self) -> ModerationStatus {
        ModerationStatus::Normal
    }

    /// The content currently tagged with this topic, newest claim first
    /// — the current-topics fold read from the Type's side.
    ///
    /// Only the *content-intrinsic* channel this slice: claims whose
    /// author is the content's own author. A stranger's tag reaches a
    /// viewer only through the tagger, at the viewer's forward-path
    /// weight, and that weight is the ranker's — slice 3
    /// (feed-ranking.md §4).
    ///
    /// A plain list rather than a connection: the fold this reads is
    /// limit-bounded, not cursor-bounded, and a Relay connection would
    /// promise a pagination the read cannot honour.
    /// `includePending: false` serves only what has landed on L1.
    ///
    /// A claim whose node CoGra carries no display row for is dropped:
    /// the fold is over the mirror, which reaches further than the
    /// display store, and there is nothing for this surface to render.
    #[graphql(complexity = "list_cost(limit, child_complexity)")]
    async fn tagged_content(
        &self,
        ctx: &Context<'_>,
        limit: Option<i32>,
        #[graphql(default = true)] include_pending: bool,
    ) -> async_graphql::Result<Vec<TaggedContent>> {
        let pool = ctx.data::<PgPool>()?;
        let limit = list_limit(limit)?;
        let viewer = viewer_address(ctx).await?;
        let rows = topics_store::tagged_with(
            pool,
            &self.name,
            TagChannel::AuthorOwned,
            TopicView::from_include_pending(include_pending, viewer.as_deref()),
            limit,
        )
        .await?;
        let mut out = Vec::with_capacity(rows.len());
        for row in rows {
            if let Some(node) = resolve_node_id(ctx, &row.node).await? {
                out.push(TaggedContent {
                    node,
                    relevance: Dimension(row.relevance),
                    confidence: Dimension(row.confidence),
                    pending: row.pending,
                });
            }
        }
        Ok(out)
    }

    /// How many things carry this topic: the number of rows
    /// `taggedContent` would serve under the same `includePending` for the
    /// same viewer if it took no limit. A thing whose payload was removed
    /// counts, since its claim stands. Priced as one field.
    async fn tagged_content_count(
        &self,
        ctx: &Context<'_>,
        #[graphql(default = true)] include_pending: bool,
    ) -> async_graphql::Result<i32> {
        let pool = ctx.data::<PgPool>()?;
        let viewer = viewer_address(ctx).await?;
        let count = topics_store::tagged_count(
            pool,
            &self.name,
            TagChannel::AuthorOwned,
            TopicView::from_include_pending(include_pending, viewer.as_deref()),
        )
        .await?;
        Ok(i32::try_from(count).unwrap_or(i32::MAX))
    }

    /// The newest thing carrying this topic that was not removed, as
    /// `taggedContent` orders and serves it under the same
    /// `includePending` for the same viewer. Null when nothing carries the
    /// topic, and when everything carrying it was removed;
    /// `taggedContentCount` tells the two apart.
    async fn newest_unremoved_content(
        &self,
        ctx: &Context<'_>,
        #[graphql(default = true)] include_pending: bool,
    ) -> async_graphql::Result<Option<TaggedContent>> {
        let pool = ctx.data::<PgPool>()?;
        let viewer = viewer_address(ctx).await?;
        let Some(row) = topics_store::newest_unremoved(
            pool,
            &self.name,
            TagChannel::AuthorOwned,
            TopicView::from_include_pending(include_pending, viewer.as_deref()),
        )
        .await?
        else {
            return Ok(None);
        };
        Ok(resolve_node_id(ctx, &row.node)
            .await?
            .map(|node| TaggedContent {
                node,
                relevance: Dimension(row.relevance),
                confidence: Dimension(row.confidence),
                pending: row.pending,
            }))
    }

    /// The viewer's own Affinity bundle toward this topic — the follow
    /// control's read — and, with `pick`, where a candidate would land
    /// it. Null for a viewer with no bundle to read.
    async fn viewer_stance(
        &self,
        ctx: &Context<'_>,
        pick: Option<StancePickInput>,
        #[graphql(default = true)] include_pending: bool,
    ) -> async_graphql::Result<Option<StanceBundle>> {
        viewer_stance(
            ctx,
            crate::stance::FaceTarget::Topic(self.name.clone()),
            pick,
            include_pending,
        )
        .await
    }

    /// The borrowed view's own landed Affinity bundle toward this topic,
    /// for a request with no session — read-only, what a guest's follow
    /// face wears. Null with a session, and where the borrowed view holds
    /// none.
    async fn borrowed_stance(
        &self,
        ctx: &Context<'_>,
    ) -> async_graphql::Result<Option<BorrowedStance>> {
        borrowed_stance(ctx, NodeId::name(&self.name).ok()).await
    }
}

/// One current topic claim on a node — a chip in the chip row. The
/// bundle key is (author, content, Type) and the newest record in it
/// wins; `(0,0)` is a withdrawal and never appears here.
#[derive(SimpleObject)]
pub struct TopicClaim {
    pub hashtag: HashtagType,
    /// Relevance `r` — how much the topic is the content's.
    pub relevance: Dimension,
    /// Confidence `c` — how firmly the claim is held.
    pub confidence: Dimension,
    /// True while the winning record is still in flight.
    pub pending: bool,
}

/// One node currently tagged with a topic.
#[derive(SimpleObject)]
pub struct TaggedContent {
    pub node: Node,
    pub relevance: Dimension,
    pub confidence: Dimension,
    pub pending: bool,
}

/// What a citation may point at. Quoting, embedding and mentioning are
/// one record, and this union *is* the distinction between them: a
/// citation whose target is a `User` is a mention, and one whose target
/// is a `Post` or `Comment` is a quote or embed — which of those two is
/// a render question, not a wire one.
///
/// A `Hashtag` is absent, and that absence is the contract: a topic is
/// tagged, never referenced. The write path refuses a Type target,
/// so no citation this instance prepares can have one.
#[derive(async_graphql::Union)]
pub enum ReferenceTarget {
    Post(PostType),
    Comment(CommentType),
    Profile(User),
}

impl ReferenceTarget {
    /// The kind a `kinds` filter names this target by.
    pub fn kind(&self) -> NodeKind {
        match self {
            Self::Post(_) => NodeKind::Post,
            Self::Comment(_) => NodeKind::Comment,
            Self::Profile(_) => NodeKind::User,
        }
    }
}

/// One standing citation from an artifact — a chip in the reference row.
///
/// The bundle key is (author, citing artifact, target) and its records
/// *net*: a citation revised twice folds to the sum of all three records,
/// clipped to the census range, and a bundle netting to `(0, 0)` is
/// withdrawn and never appears here.
/// The fold's own row, carried untyped: what the far end resolves to is
/// the resolver's question, and the contract's own words for this type
/// sit on the `#[Object]` impl below.
pub struct ReferenceClaim {
    pub target_id: String,
    pub relevance: Dimension,
    pub support: Dimension,
    pub raw_relevance: f64,
    pub raw_support: f64,
    pub withdrawal_cost: i32,
    pub pending: bool,
}

/// One standing citation from an artifact — a chip in the reference row.
///
/// The bundle key is (author, citing artifact, target) and its records
/// *net*: a citation revised twice folds to the sum of all three records,
/// clipped to the census range, and a bundle netting to `(0, 0)` is
/// withdrawn and never appears here.
#[Object]
impl ReferenceClaim {
    /// The cited node, typed. Null when this instance cannot type the far
    /// end — the fold reads the mirror, which reaches further than both
    /// the display store and CoGra's own target policy — in which case
    /// `targetId` still names it.
    async fn target(&self, ctx: &Context<'_>) -> async_graphql::Result<Option<ReferenceTarget>> {
        resolve_reference_target(ctx, &self.target_id).await
    }

    /// The cited node's raw L1 identifier, always present: the citation
    /// stands as a substrate fact whether or not this instance can type
    /// its far end.
    async fn target_id(&self) -> &str {
        &self.target_id
    }

    /// How load-bearing the cited thing is to this artifact — effort `f`,
    /// folded and clipped to `[-1, 1]`.
    async fn relevance(&self) -> Dimension {
        self.relevance
    }

    /// Endorsing versus refuting — enthusiasm `e`, folded and clipped.
    /// Strictly positive on both axes is what makes a mention a vouch.
    async fn support(&self) -> Dimension {
        self.support
    }

    /// The raw relevance sum, before the clip — beyond `±1` where the
    /// bundle carries more than the fold shows. A withdrawal's
    /// counter-records net exactly these sums to zero, so a device
    /// checks the batch it is asked to sign against them. Not a
    /// `Dimension`, for the reason `StanceBundle.rawPDirected` is not.
    async fn raw_relevance(&self) -> f64 {
        self.raw_relevance
    }

    /// The raw support sum, before the clip.
    async fn raw_support(&self) -> f64 {
        self.raw_support
    }

    /// How many counter-records withdrawing this citation stages right
    /// now — the gesture's cost, since each is its own priced act
    /// (D11). Never zero: a bundle already netted to `(0, 0)` has left
    /// the fold and is not served here.
    ///
    /// Served for the same reason `StanceBundle.severanceCost` is: a
    /// removal that costs more than one act must be able to say so
    /// *before* it is confirmed. The clipped `relevance` and `support`
    /// beside it cannot answer this — the clip has already lost how far
    /// past `1` the raw sums reach.
    async fn withdrawal_cost(&self) -> i32 {
        self.withdrawal_cost
    }

    /// True while any record in the bundle is still in flight.
    async fn pending(&self) -> bool {
        self.pending
    }
}

/// One thing the reference finder offers as a citation target.
///
/// The pairing mirrors `ReferenceClaim` — the typed node for the chip,
/// its raw id beside it — with two deliberate differences, both following
/// from a candidate being a thing about to be *cited* rather than a
/// citation already standing.
///
/// `targetId` is the L2 `Uuid` rather than the claim's L1 identifier
/// string, because `ReferenceInput.target` takes the L2 id: the picker
/// hands back exactly what the mutation consumes, with nothing for the
/// client to translate.
///
/// `target` is non-null where a claim's is nullable. A claim is a
/// substrate fact that can outrun the display store, so its far end may
/// be untypeable; a candidate is only ever built *from* what CoGra can
/// display, and one it could not render would be unofferable anyway.
#[derive(SimpleObject)]
pub struct ReferenceCandidate {
    /// The candidate node, typed — the same union a standing citation
    /// carries, so the picker renders with the components already built
    /// for the reference row.
    pub target: ReferenceTarget,
    /// The candidate's L2 id: what a `ReferenceInput` names to cite it.
    pub target_id: Uuid,
}

/// The `limit` a topic list accepts: at most [`MAX_PAGE_SIZE`],
/// [`DEFAULT_PAGE_SIZE`] when unset. Over-asking refuses rather than
/// silently clamping, the same contract the connections carry.
pub(super) fn list_limit(limit: Option<i32>) -> async_graphql::Result<u32> {
    let limit = limit.unwrap_or(DEFAULT_PAGE_SIZE);
    if !(0..=MAX_PAGE_SIZE).contains(&limit) {
        return Err(super::refusal::bad_input(format!(
            "limit must lie in 0..={MAX_PAGE_SIZE}"
        )));
    }
    Ok(limit as u32)
}

/// What a `limit`-bounded list field charges, priced like a connection.
pub(super) fn list_cost(limit: Option<i32>, child_complexity: usize) -> usize {
    let requested = limit.unwrap_or(DEFAULT_PAGE_SIZE).clamp(0, MAX_PAGE_SIZE);
    requested as usize * child_complexity + 1
}

/// The row count an author-owned fold list is *budgeted* at
/// ([`fold_cost`]).
///
/// `Post.topics`, `Post.references` and their `Comment` twins take no
/// page argument, so there is no requested size to price: the fold
/// returns whatever the author has standing. What makes that priceable
/// is the write side — `references::MAX_LIVE_REFERENCES_PER_ARTIFACT`
/// and `topics::MAX_LIVE_TOPICS_PER_ARTIFACT`, both 50, refuse the
/// gesture that would push a standing set past this many (D22). So the
/// bound is enforced rather than assumed, and it is stated here as one
/// number because both fold families carry the same cap.
pub const FOLD_LIST_BOUND: i32 = 50;

/// What an author-owned fold list charges: [`FOLD_LIST_BOUND`] rows times
/// the per-row cost, plus one for the field itself.
///
/// Separate from [`list_cost`], whose contract is a `limit`-bounded list:
/// passing it `None` charges [`DEFAULT_PAGE_SIZE`], which reads as a page
/// size on a field that has no page. The two happen to agree today; they
/// answer different questions, and a change to the pagination default
/// must not silently reprice the folds.
pub(super) fn fold_cost(child_complexity: usize) -> usize {
    FOLD_LIST_BOUND as usize * child_complexity + 1
}

/// What a gallery charges: its parent's write-side cap times the per-item
/// cost, plus one for the field itself.
///
/// A gallery takes no page argument, for the reason `topics` and
/// `references` take none: the list is bounded by what the write side
/// admits, so there is nothing to page through and a connection would
/// promise a pagination the read cannot honour. Pricing it at the cap is
/// what keeps a nested read finite — a paginated gallery inside a
/// twenty-comment detail read would have multiplied its requested page
/// size across every comment on the page.
///
/// The bound is `media::MAX_POST_ATTACHMENTS` or
/// `media::MAX_COMMENT_ATTACHMENTS`, enforced at prepare, so it is the
/// same number in both directions rather than a hope about read sizes.
pub(super) fn gallery_cost(bound: usize, child_complexity: usize) -> usize {
    bound * child_complexity + 1
}

/// One profile picture by the direct foreign key the version row holds,
/// through the loader that already answers for assets by id.
///
/// A page is capped at `MAX_PAGE_SIZE` posts, every post resolves its
/// author, and every author resolves an avatar — so a hundred distinct
/// authors is a hundred asset reads, the same fan-out a gallery has one
/// level in. A row the FK names but the store no longer holds reads null
/// rather than failing the profile.
async fn profile_image(
    ctx: &Context<'_>,
    id: Uuid,
) -> async_graphql::Result<Option<MediaAttachmentType>> {
    Ok(ctx
        .data::<DataLoader<MediaByIdLoader>>()?
        .load_one(id)
        .await?
        .map(MediaAttachmentType::asset))
}

/// One node's gallery, in gallery order, through the loader that batches
/// every gallery on a page into one query.
async fn post_gallery(
    ctx: &Context<'_>,
    version_id: i64,
) -> async_graphql::Result<Vec<MediaAttachmentType>> {
    Ok(ctx
        .data::<DataLoader<PostGalleryLoader>>()?
        .load_one(version_id)
        .await?
        .unwrap_or_default()
        .into_iter()
        .map(MediaAttachmentType::placement)
        .collect())
}

/// The comment side of [`post_gallery`].
async fn comment_gallery(
    ctx: &Context<'_>,
    version_id: i64,
) -> async_graphql::Result<Vec<MediaAttachmentType>> {
    Ok(ctx
        .data::<DataLoader<CommentGalleryLoader>>()?
        .load_one(version_id)
        .await?
        .unwrap_or_default()
        .into_iter()
        .map(MediaAttachmentType::placement)
        .collect())
}

/// The two sensitive marks a body can carry (moderation.md §1).
///
/// They are **independent states**, and that is the whole point: the
/// author's own mark is their statement about their own content, a
/// moderator's verdict is the platform's. Neither side can clear the
/// other. An author who edits to "not sensitive" cannot lift a
/// moderator's veil, and a moderator who decides a post is ordinary
/// cannot lift the author's — both readings end in a veil, because what
/// a reader is shown is the **OR** of the two.
///
/// They never share a cell. The author's mark lives on the version row
/// it describes, witnessed in the payload alongside the body it veils;
/// a verdict lives in the moderation slice's own store. One side writing
/// therefore cannot overwrite the other by construction rather than by
/// care.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct SensitiveMarks {
    /// The author's own mark, witnessed in the payload (guild keys
    /// 13–14) and stored on the version row.
    pub self_mark: bool,
    /// A moderator's verdict.
    pub moderation: bool,
}

impl SensitiveMarks {
    /// The marks on one content version.
    ///
    /// `moderation` reads false until the moderation slice stores
    /// verdicts. It is a field rather than a constant folded into the
    /// author's mark so that slice supplies a value here and no read
    /// logic anywhere else changes.
    fn of(self_mark: bool) -> Self {
        Self {
            self_mark,
            moderation: false,
        }
    }

    /// What a reader is shown: either mark veils.
    fn veiled(self) -> bool {
        self.self_mark || self.moderation
    }
}

/// The gallery's own moderation state, beside the list rather than on the
/// items in it.
///
/// A list cannot wrap in `ModeratedText` the way a scalar field does, so
/// the status rides alongside — and it is one state for the whole gallery
/// because that is what a reader is shown: a sensitive verdict blurs the
/// body as a unit, media and text and description together, never one
/// picture inside a set.
fn attachments_status(redacted: bool, marks: SensitiveMarks) -> FieldModerationStatus {
    match (redacted, marks.veiled()) {
        (true, _) => FieldModerationStatus::Redacted,
        (false, true) => FieldModerationStatus::Sensitive,
        (false, false) => FieldModerationStatus::Normal,
    }
}

/// The node-level cache behind the veil — the cheap "is anything wrong
/// here" check a client reads before deciding to fetch the body at all
/// (api-spec.md "Per-field moderation").
fn node_moderation_status(marks: SensitiveMarks) -> ModerationStatus {
    if marks.veiled() {
        ModerationStatus::Sensitive
    } else {
        ModerationStatus::Normal
    }
}

/// The requesting viewer's address, when they have one. Pending rows
/// are only ever *their own* acts: a staged write is not on the graph,
/// so nobody else may see it.
pub(crate) async fn viewer_address(ctx: &Context<'_>) -> async_graphql::Result<Option<String>> {
    let Some(Some(viewer)) = ctx.data_opt::<Option<Viewer>>() else {
        return Ok(None);
    };
    Ok(ctx
        .data::<DataLoader<ActorByIdLoader>>()?
        .load_one(viewer.user_id)
        .await?
        .and_then(|identity| identity.realization_address))
}

/// The chip row shared by every taggable content node: the content
/// author's own current topics.
///
/// The pending half counts only when the viewer *is* the author —
/// `topics_of` attributes every row it returns to the author it was
/// asked about, and an in-flight act belongs to whoever staged it.
async fn topic_claims(
    ctx: &Context<'_>,
    l1_node_id: &str,
    author_id: Uuid,
    include_pending: bool,
) -> async_graphql::Result<Vec<TopicClaim>> {
    let pool = ctx.data::<PgPool>()?;
    let Some(author) = ctx
        .data::<DataLoader<ActorByIdLoader>>()?
        .load_one(author_id)
        .await?
        .and_then(|identity| identity.realization_address)
    else {
        return Ok(Vec::new());
    };
    let viewer = viewer_address(ctx).await?;
    let counts_pending = include_pending && viewer.as_deref() == Some(author.as_str());
    let rows = topics_store::topics_of(
        pool,
        l1_node_id,
        &author,
        TopicView::from_include_pending(counts_pending, Some(author.as_str())),
    )
    .await?;
    Ok(rows
        .into_iter()
        .map(|row| TopicClaim {
            hashtag: HashtagType { name: row.name },
            relevance: Dimension(row.relevance),
            confidence: Dimension(row.confidence),
            pending: row.pending,
        })
        .collect())
}

/// The reference row shared by every citing artifact: the carrier
/// author's own current citations.
///
/// Only the content-intrinsic channel this slice — the citations the
/// carrier's own author built into it, which need no forward-path weight
/// because any path reaching the carrier already reached its author.
/// Every other author's citation reaches a viewer only through *that*
/// author, at a weight the ranker computes, and the ranker arrives in
/// slice 3.
///
/// The pending half counts only when the viewer *is* the author, for the
/// same reason it does on the topic row: `references_of` attributes every
/// row it returns to the author it was asked about, and an in-flight act
/// belongs to whoever staged it.
///
/// The rows come back untyped: `ReferenceClaim.target` is a resolver, and
/// that is what closes the N+1. async-graphql resolves list elements
/// concurrently, so every claim on a page reaches the loaders inside one
/// batching window and the whole page's far ends come back in a handful
/// of queries (`crate::loaders`). Typing them here instead would put the
/// same reads in a sequential loop, which no loader can batch.
async fn reference_claims(
    ctx: &Context<'_>,
    l1_node_id: &str,
    author_id: Uuid,
    include_pending: bool,
) -> async_graphql::Result<Vec<ReferenceClaim>> {
    let pool = ctx.data::<PgPool>()?;
    let Some((author, counts_pending)) = citing_view(ctx, author_id, include_pending).await? else {
        return Ok(Vec::new());
    };
    let rows = references_store::references_of(
        pool,
        l1_node_id,
        &author,
        ReferenceView::from_include_pending(counts_pending, Some(author.as_str())),
    )
    .await?;

    Ok(rows
        .into_iter()
        .map(|row| ReferenceClaim {
            target_id: row.target,
            relevance: Dimension(row.relevance),
            support: Dimension(row.support),
            raw_relevance: row.raw_relevance,
            raw_support: row.raw_support,
            withdrawal_cost: row.withdrawal_cost.try_into().unwrap_or(i32::MAX),
            pending: row.pending,
        })
        .collect())
}

/// Whose bundles a citing artifact's reference row reads, and whether
/// their in-flight acts count: the carrier's author, and pending only when
/// the viewer is that author and asked for it. `None` for an author with
/// no address — nothing of theirs can stand on the graph.
///
/// Shared by [`reference_claims`] and [`reference_count_of`], so the list
/// and its count are always read under the same view.
async fn citing_view(
    ctx: &Context<'_>,
    author_id: Uuid,
    include_pending: bool,
) -> async_graphql::Result<Option<(String, bool)>> {
    let Some(author) = ctx
        .data::<DataLoader<ActorByIdLoader>>()?
        .load_one(author_id)
        .await?
        .and_then(|identity| identity.realization_address)
    else {
        return Ok(None);
    };
    let viewer = viewer_address(ctx).await?;
    let counts_pending = include_pending && viewer.as_deref() == Some(author.as_str());
    Ok(Some((author, counts_pending)))
}

/// How many rows [`reference_claims`] serves for the same artifact,
/// viewer and `includePending`, through the loader that counts a whole
/// page of cards in one grouped read.
async fn reference_count_of(
    ctx: &Context<'_>,
    l1_node_id: &str,
    author_id: Uuid,
    include_pending: bool,
) -> async_graphql::Result<i32> {
    let Some((author, with_pending)) = citing_view(ctx, author_id, include_pending).await? else {
        return Ok(0);
    };
    let count = ctx
        .data::<DataLoader<ReferenceCountLoader>>()?
        .load_one(ReferenceCountKey {
            artifact: l1_node_id.to_string(),
            author,
            with_pending,
        })
        .await?
        .unwrap_or(0);
    Ok(i32::try_from(count).unwrap_or(i32::MAX))
}

/// Types one citation's far end from its raw L1 identifier.
///
/// The identifier's own grammar carries the class, so this dispatches on
/// it rather than probing every table: `prof:` is a person, `name:` a
/// Type, and a minted identifier is content.
///
/// A Type types as nothing. The mirror reaches further than
/// CoGra's own policy — the substrate admits a Type-target Reference
/// that this instance would refuse to prepare, and a record authored
/// elsewhere can land in the mirror regardless — so the fold may hand
/// one here. It degrades the way any untypeable far end does: `target`
/// null, `targetId` still naming it. The citation stands as a substrate
/// fact; CoGra simply serves no topic chip for it.
pub(super) async fn resolve_reference_target(
    ctx: &Context<'_>,
    l1_node_id: &str,
) -> async_graphql::Result<Option<ReferenceTarget>> {
    match NodeId::parse(l1_node_id) {
        Ok(NodeId::Prof(address)) => Ok(ctx
            .data::<DataLoader<ActorByAddressLoader>>()?
            .load_one(address)
            .await?
            .map(|identity| {
                ReferenceTarget::Profile(User {
                    identity,
                    viewer_session: None,
                })
            })),
        Ok(NodeId::Name(_)) => Ok(None),
        _ => Ok(match resolve_node_id(ctx, l1_node_id).await? {
            Some(Node::Post(post)) => Some(ReferenceTarget::Post(post)),
            Some(Node::Comment(comment)) => Some(ReferenceTarget::Comment(comment)),
            Some(Node::Profile(user)) => Some(ReferenceTarget::Profile(user)),
            None => None,
        }),
    }
}

/// Every graph-backed thing with an identity and a lifecycle
/// (api-spec.md "Identity and actor interfaces"). Posts, comments and
/// users implement it today; further node types join as their slices
/// land.
///
/// The `duplicated_attributes` allow answers a named clippy false
/// positive (rust-clippy #12537): the lint misfires on derive-helper
/// fields that share a value, and `createdAt` and `updatedAt` genuinely
/// have the same GraphQL type.
#[expect(
    clippy::duplicated_attributes,
    reason = "a named clippy false positive (rust-clippy #12537): the lint misfires on derive-helper fields that share a value"
)]
#[derive(Interface)]
#[graphql(
    field(name = "id", ty = "Uuid", desc = "The node's L2 id."),
    field(
        name = "created_at",
        ty = "DateTime<Utc>",
        desc = "When this node was created — when its minting record was authored, which on a pending node precedes landing."
    ),
    field(
        name = "updated_at",
        ty = "DateTime<Utc>",
        desc = "The most recent fold-winning update's promotion; equals createdAt if never changed."
    ),
    field(
        name = "landing",
        ty = "Landing",
        desc = "Where this node stands relative to L1 finality — landing is a substrate fact about every minted node."
    ),
    field(
        name = "outgoing_records",
        ty = "RecordConnection",
        desc = "Records authored from this node — for an actor, their outgoing chronicle; the generic way to read any relationship before named convenience views exist. Filter by family, by the kind of node on the far end, by parameter sign (e.g. only vouch-positive Opinions, or (0,0) update records), payload-marked state, genesis (`true`: only the records that anchor their node — a person's posts' own Publish records, never the edits), and/or a landing-epoch window.",
        arg(name = "family", ty = "Option<RecordFamily>"),
        arg(name = "to_kind", ty = "Option<NodeKind>"),
        arg(name = "p_directed_sign", ty = "Option<Sign>"),
        arg(name = "p_interest_sign", ty = "Option<Sign>"),
        arg(name = "payload_marked", ty = "Option<bool>"),
        arg(name = "genesis", ty = "Option<bool>"),
        arg(name = "since_epoch", ty = "Option<i64>"),
        arg(name = "until_epoch", ty = "Option<i64>"),
        arg(name = "first", ty = "Option<i32>"),
        arg(name = "after", ty = "Option<String>"),
        arg(name = "last", ty = "Option<i32>"),
        arg(name = "before", ty = "Option<String>")
    ),
    field(
        name = "incoming_records",
        ty = "RecordConnection",
        desc = "Records pointing at this node. Exposed as public topology / an inbound-attention surface only — per the feed-ranking model, inbound records never shape this node's own feed. Same filters as outgoingRecords; fromKind selects the source kind.",
        arg(name = "family", ty = "Option<RecordFamily>"),
        arg(name = "from_kind", ty = "Option<NodeKind>"),
        arg(name = "p_directed_sign", ty = "Option<Sign>"),
        arg(name = "p_interest_sign", ty = "Option<Sign>"),
        arg(name = "payload_marked", ty = "Option<bool>"),
        arg(name = "genesis", ty = "Option<bool>"),
        arg(name = "since_epoch", ty = "Option<i64>"),
        arg(name = "until_epoch", ty = "Option<i64>"),
        arg(name = "first", ty = "Option<i32>"),
        arg(name = "after", ty = "Option<String>"),
        arg(name = "last", ty = "Option<i32>"),
        arg(name = "before", ty = "Option<String>")
    )
)]
pub enum Node {
    Post(PostType),
    Comment(CommentType),
    /// A person's Profile — the node a mention targets. A Reference
    /// never targets an Actor; it targets the Profile the actor fronts,
    /// which is why the variant carries a `User` rather than an actor
    /// abstraction.
    Profile(User),
}

/// The filter and page arguments both node-anchored record fields take
/// (api-spec `Node.outgoingRecords` / `incomingRecords`). Carried as one
/// value because the pair is declared once on the interface and
/// implemented on every node type: a per-type argument list would be
/// three places for the contract to drift.
pub(crate) struct NodeRecordsArgs {
    pub family: Option<RecordFamily>,
    /// The kind of the node at the far end of the anchoring leg —
    /// `toKind` walking out, `fromKind` walking in.
    pub far_kind: Option<NodeKind>,
    pub p_directed_sign: Option<Sign>,
    pub p_interest_sign: Option<Sign>,
    pub payload_marked: Option<bool>,
    /// Only genesis records (`true`), only the rest (`false`), or both.
    pub genesis: Option<bool>,
    pub since_epoch: Option<i64>,
    pub until_epoch: Option<i64>,
    pub first: Option<i32>,
    pub after: Option<String>,
    pub last: Option<i32>,
    pub before: Option<String>,
}

/// The one resolver behind `outgoingRecords` and `incomingRecords` on
/// every node type: the same mirror filter, the same keyset machinery,
/// and the same connection the top-level `records` query is built from —
/// anchored on the node instead of on a client-named id.
///
/// `anchor_ids` is the set of identifiers the node answers to, which is
/// one for a minted node and two for an actor (`addr:a` and `prof:a` are
/// one anchoring — layer1-interface.md §8.1). An actor with no address
/// yet answers to nothing on the graph, so the empty set serves an empty
/// page rather than an error, the contract an unresolvable id already
/// carries on `records`.
pub(crate) async fn node_records(
    ctx: &Context<'_>,
    anchor_ids: Vec<String>,
    direction: mirror::Direction,
    args: NodeRecordsArgs,
) -> async_graphql::Result<RecordConnection> {
    let pool = ctx.data::<PgPool>()?;
    let page = keyset_page(args.first, args.after, args.last, args.before)?;
    if anchor_ids.is_empty() {
        return Ok(record_connection(Vec::new(), &page, None));
    }
    let filter = mirror::RecordFilter {
        family: args.family.map(|f| f.as_family().as_str().to_string()),
        payload_marked: args.payload_marked,
        since_epoch: args.since_epoch,
        until_epoch: args.until_epoch,
        anchor: Some(mirror::NodeAnchor {
            ids: anchor_ids,
            direction,
            far_kind: args.far_kind.map(NodeKind::as_store),
        }),
        p_directed_sign: args.p_directed_sign.map(Sign::as_store),
        p_interest_sign: args.p_interest_sign.map(Sign::as_store),
        genesis: args.genesis,
        ..Default::default()
    };
    let rows = mirror::records(
        pool,
        &filter,
        page.cursor.map(|c| c.order()),
        page.backward,
        page.limit + 1,
    )
    .await?;
    Ok(record_connection(rows, &page, Some(filter)))
}

/// A record's place in the chronicle's keyset: the causal key alone.
/// Records carry no L2 id, so the cursor's id slot stays empty.
pub(crate) fn record_cursor(r: &mirror::RecordFull) -> CursorKey {
    CursorKey {
        epoch: r.epoch,
        position: r.position,
        id: None,
        horizon: None,
    }
}

/// What a Review can respond to (comment.md §1). Every passive node
/// type is Reviewable on the substrate; the variants grow with the
/// slices that carry them — slice 2 offers Posts and Comments.
#[derive(async_graphql::Union)]
pub enum CommentTarget {
    Post(PostType),
    Comment(CommentType),
}

/// What search returns: the kinds it serves. Later slices add members as
/// their kinds join (Collective, Chat, ChatMessage, Item, Offer).
///
/// A union rather than the `Node` interface because a `Hashtag` is
/// deliberately not a `Node` — it has nothing to date and nothing to land
/// — and search serves topics (GraphQL spec §3.8, *Unions*).
#[derive(async_graphql::Union)]
pub enum SearchResult {
    Post(PostType),
    Comment(CommentType),
    User(User),
    Hashtag(HashtagType),
}

/// What the seen-list holds: the kinds History serves; later slices add
/// members as their kinds join. A union, not `Node`: a Hashtag is not a
/// Node, and History serves topics (GraphQL spec §3.8, *Unions*).
#[derive(async_graphql::Union)]
pub enum ViewHistoryItem {
    Post(PostType),
    Comment(CommentType),
    User(User),
    Hashtag(HashtagType),
}

/// Names the seen-list connection `ViewHistoryConnection`, as the
/// contract does.
pub struct ViewHistoryConnectionName;

impl async_graphql::connection::ConnectionNameType for ViewHistoryConnectionName {
    fn type_name<T: async_graphql::OutputType>() -> String {
        "ViewHistoryConnection".to_string()
    }
}

/// Names the seen-list edge `ViewHistoryEdge`.
pub struct ViewHistoryEdgeName;

impl async_graphql::connection::EdgeNameType for ViewHistoryEdgeName {
    fn type_name<T: async_graphql::OutputType>() -> String {
        "ViewHistoryEdge".to_string()
    }
}

/// `ViewHistoryEdge`'s own field: when the viewer first saw the thing.
#[derive(SimpleObject)]
pub struct ViewHistoryEdgeFields {
    /// When the viewer first saw this thing — the list's order, newest
    /// first. Re-seeing never moves it.
    pub first_seen_at: DateTime<Utc>,
}

/// One thing on the seen-list.
pub type ViewHistoryEdge =
    Edge<String, ViewHistoryItem, ViewHistoryEdgeFields, ViewHistoryEdgeName>;

/// A page of the viewer's seen-list.
pub type ViewHistoryConnection = Connection<
    String,
    ViewHistoryItem,
    ViewHistoryConnectionFields,
    ViewHistoryEdgeFields,
    ViewHistoryConnectionName,
    ViewHistoryEdgeName,
    async_graphql::connection::DisableNodesField,
>;

/// `ViewHistoryConnection`'s connection-level fields: the viewer and the
/// kinds that served the edges, and — on a list narrowed by a query —
/// the search request it was narrowed by (None when that request could
/// match nothing), so the count runs only when asked and under exactly
/// the predicate the pages ran. `more_people` and `more_topics` are the
/// people and topics caps' answers when the page already read them.
pub struct ViewHistoryConnectionFields {
    viewer: Uuid,
    kinds: Vec<String>,
    narrowed: Option<Option<postgres_store::search::SearchRequest>>,
    more_people: Option<bool>,
    more_topics: Option<bool>,
}

#[Object]
impl ViewHistoryConnectionFields {
    /// How many things the viewer's seen-list serves, across every page —
    /// narrowed by `query` and `kinds` when given, less the people and
    /// topics a capped section leaves behind its door. Priced at zero like
    /// every connection count; saturates at [`i32::MAX`].
    #[graphql(complexity = 0)]
    async fn total_count(&self, ctx: &Context<'_>) -> async_graphql::Result<Option<i32>> {
        let pool = ctx.data::<PgPool>()?;
        let total = match &self.narrowed {
            None => {
                postgres_store::history::count_view_history(pool, self.viewer, &self.kinds).await
            }
            Some(None) => Ok(0),
            Some(Some(request)) => {
                super::query::served_count(
                    pool,
                    request,
                    Some(postgres_store::search::ReaderList::History(self.viewer)),
                )
                .await
            }
        }?;
        Ok(Some(i32::try_from(total).unwrap_or(i32::MAX)))
    }

    /// Whether more seen people match than the people section serves —
    /// the "See all profiles" door. While a seen thing of another kind
    /// matching the query stands beside its people, the people section
    /// serves the three people first seen most recently; people standing
    /// alone, as under `kinds: [USER]`, are served whole. False when the
    /// section is not capped, and on a list no query narrows.
    async fn has_more_people(&self, ctx: &Context<'_>) -> async_graphql::Result<bool> {
        if let Some(more) = self.more_people {
            return Ok(more);
        }
        let Some(Some(request)) = &self.narrowed else {
            return Ok(false);
        };
        let pool = ctx.data::<PgPool>()?;
        Ok(super::query::people_cap(
            pool,
            request,
            Some(postgres_store::search::ReaderList::History(self.viewer)),
        )
        .await?
        .is_some_and(|cap| cap.more))
    }

    /// Whether more seen topics match than the topics section serves —
    /// the "See all tags" door. While a seen thing of another kind
    /// matching the query stands beside its topics, the topics section
    /// serves the three topics first seen most recently; topics standing
    /// alone, as under `kinds: [HASHTAG]`, are served whole. False when
    /// the section is not capped, and on a list no query narrows.
    async fn has_more_tags(&self, ctx: &Context<'_>) -> async_graphql::Result<bool> {
        if let Some(more) = self.more_topics {
            return Ok(more);
        }
        let Some(Some(request)) = &self.narrowed else {
            return Ok(false);
        };
        let pool = ctx.data::<PgPool>()?;
        Ok(super::query::topics_cap(
            pool,
            request,
            Some(postgres_store::search::ReaderList::History(self.viewer)),
        )
        .await?
        .is_some_and(|cap| cap.more))
    }
}

/// The kinds a `viewHistory(kinds:)` argument serves: null or empty
/// narrows nothing; a kind History does not serve is BAD_INPUT.
fn history_kinds(
    kinds: Option<&[NodeKind]>,
) -> async_graphql::Result<Vec<crate::history::HistoryKind>> {
    use crate::history::HistoryKind;
    let served = |kind: NodeKind| match kind {
        NodeKind::Post => Some(HistoryKind::Post),
        NodeKind::Comment => Some(HistoryKind::Comment),
        NodeKind::User => Some(HistoryKind::User),
        NodeKind::Hashtag => Some(HistoryKind::Hashtag),
        _ => None,
    };
    match kinds {
        None | Some([]) => Ok(HistoryKind::ALL.to_vec()),
        Some(kinds) => kinds
            .iter()
            .map(|kind| {
                served(*kind).ok_or_else(|| {
                    super::refusal::bad_input("History serves POST, COMMENT, USER and HASHTAG only")
                })
            })
            .collect(),
    }
}

/// History kinds as the seen-list's rows name them.
fn history_store_kinds(kinds: &[crate::history::HistoryKind]) -> Vec<String> {
    kinds.iter().map(|k| k.as_store().to_string()).collect()
}

/// History kinds as the search request's `kinds` names them.
fn history_node_kinds(kinds: &[crate::history::HistoryKind]) -> Vec<NodeKind> {
    use crate::history::HistoryKind;
    kinds
        .iter()
        .map(|kind| match kind {
            HistoryKind::Post => NodeKind::Post,
            HistoryKind::Comment => NodeKind::Comment,
            HistoryKind::User => NodeKind::User,
            HistoryKind::Hashtag => NodeKind::Hashtag,
        })
        .collect()
}

impl User {
    /// `viewHistory(query:)` with a query that is not blank: the search
    /// request the query makes — the one `search` builds, over the
    /// `kinds` asked of History — served from the viewer's seen-list by
    /// the matcher's own statement, which joins the list, orders by
    /// section and first seeing and stops at the page
    /// (`search::ReaderList::History`). The people section is capped as
    /// search's is ([`super::query::people_cap`]), by newest first seeing,
    /// and so is the topics section ([`super::query::topics_cap`]).
    #[expect(
        clippy::too_many_arguments,
        reason = "the resolver's own page arguments, passed through as it received them"
    )]
    async fn narrowed_history(
        &self,
        ctx: &Context<'_>,
        parsed: crate::search::Parsed<'_>,
        kinds: &[crate::history::HistoryKind],
        first: Option<i32>,
        after: Option<String>,
        last: Option<i32>,
        before: Option<String>,
    ) -> async_graphql::Result<ViewHistoryConnection> {
        let pool = ctx.data::<PgPool>()?;
        let backward = last.is_some() || before.is_some();
        let cursor = match if backward { &before } else { &after } {
            Some(raw) => Some(
                crate::history::decode_match_cursor(raw)
                    .ok_or_else(|| super::refusal::bad_input("invalid cursor"))?,
            ),
            None => None,
        };
        let limit = i64::from(last.or(first).unwrap_or(DEFAULT_PAGE_SIZE));
        let node_kinds = history_node_kinds(kinds);
        let request =
            super::query::search_request(ctx, parsed, Some(node_kinds.as_slice())).await?;
        let list = Some(postgres_store::search::ReaderList::History(
            self.identity.id,
        ));
        let past_people =
            !backward && cursor.is_some_and(|c| c.section > postgres_store::search::SECTION_PEOPLE);
        let cap = match &request {
            Some(request) if !past_people => super::query::people_cap(pool, request, list).await?,
            _ => None,
        };
        let past_topics =
            !backward && cursor.is_some_and(|c| c.section > postgres_store::search::SECTION_TOPICS);
        let topics_cap = match &request {
            Some(request) if !past_topics => super::query::topics_cap(pool, request, list).await?,
            _ => None,
        };
        let window = postgres_store::search::Window {
            list,
            people: cap.as_ref().map(|cap| cap.served.as_slice()),
            topics: topics_cap.as_ref().map(|cap| cap.served.as_slice()),
            ..postgres_store::search::Window::default()
        };
        let mut hits = match &request {
            Some(request) => {
                request
                    .find_in(
                        pool,
                        window,
                        cursor.map(postgres_store::history::HistoryMatchCursor::as_search_cursor),
                        backward,
                        limit + 1,
                    )
                    .await?
            }
            None => Vec::new(),
        };
        let (has_previous, has_next) = trim_page(&mut hits, limit, backward, cursor.is_some());
        let mut connection = ViewHistoryConnection::with_additional_fields(
            has_previous,
            has_next,
            ViewHistoryConnectionFields {
                viewer: self.identity.id,
                kinds: history_store_kinds(kinds),
                more_people: cap.as_ref().map(|cap| cap.more),
                more_topics: topics_cap.as_ref().map(|cap| cap.more),
                narrowed: Some(request),
            },
        );
        connection.edges.extend(
            hydrate_history(
                pool,
                hits.into_iter()
                    .map(|hit| {
                        let cursor = crate::history::encode_match_cursor(
                            postgres_store::history::HistoryMatchCursor::of_hit(&hit),
                        );
                        let entry = postgres_store::history::SeenEntry {
                            content_id: hit.node_id,
                            kind: hit.kind,
                            first_seen_at: hit.created_at,
                            name: hit.name,
                        };
                        (entry, cursor)
                    })
                    .collect(),
            )
            .await?,
        );
        Ok(connection)
    }
}

/// The seen-list entries as edges, typed, in list order, each with its
/// cursor given: a narrowed list pages on cursors of its own. An entry
/// whose thing vanished between the read and the load is dropped rather
/// than served empty.
async fn hydrate_history(
    pool: &PgPool,
    entries: Vec<(postgres_store::history::SeenEntry, String)>,
) -> async_graphql::Result<Vec<ViewHistoryEdge>> {
    let ids_of = |kinds: &[&str]| -> Vec<Uuid> {
        entries
            .iter()
            .map(|(e, _)| e)
            .filter(|e| kinds.contains(&e.kind.as_str()))
            .map(|e| e.content_id)
            .collect()
    };
    let content = crate::nodes::resolve_content_many(pool, &ids_of(&["post", "comment"])).await?;
    let mut users: std::collections::HashMap<Uuid, store::ActorIdentity> =
        store::actor_identities_by_ids(pool, &ids_of(&["user"]))
            .await?
            .into_iter()
            .map(|identity| (identity.id, identity))
            .collect();
    Ok(entries
        .into_iter()
        .filter_map(|(entry, cursor)| {
            let item = match entry.kind.as_str() {
                "post" => match content.get(&entry.content_id) {
                    Some(crate::nodes::ContentNode::Post(post)) => {
                        ViewHistoryItem::Post(PostType(post.clone()))
                    }
                    _ => return None,
                },
                "comment" => match content.get(&entry.content_id) {
                    Some(crate::nodes::ContentNode::Comment(comment)) => {
                        ViewHistoryItem::Comment(CommentType(comment.clone()))
                    }
                    _ => return None,
                },
                "user" => ViewHistoryItem::User(User {
                    identity: users.remove(&entry.content_id)?,
                    viewer_session: None,
                }),
                "hashtag" => ViewHistoryItem::Hashtag(HashtagType {
                    name: entry.name.clone()?,
                }),
                _ => return None,
            };
            Some(Edge::with_additional_fields(
                cursor,
                item,
                ViewHistoryEdgeFields {
                    first_seen_at: entry.first_seen_at,
                },
            ))
        })
        .collect())
}

/// Names the Saved connection `BookmarkConnection`, as the contract does,
/// rather than after its node type (`NodeConnection`).
pub struct BookmarkConnectionName;

impl async_graphql::connection::ConnectionNameType for BookmarkConnectionName {
    fn type_name<T: async_graphql::OutputType>() -> String {
        "BookmarkConnection".to_string()
    }
}

/// Names the Saved edge `BookmarkEdge`.
pub struct BookmarkEdgeName;

impl async_graphql::connection::EdgeNameType for BookmarkEdgeName {
    fn type_name<T: async_graphql::OutputType>() -> String {
        "BookmarkEdge".to_string()
    }
}

/// `BookmarkEdge`'s own field: when the viewer kept the thing.
#[derive(SimpleObject)]
pub struct BookmarkEdgeFields {
    /// When the viewer saved this thing — the list's order, newest
    /// first, and the time an Undo passes back to restore its place.
    pub bookmarked_at: DateTime<Utc>,
}

/// One kept thing on the Saved list.
pub type BookmarkEdge = Edge<String, Node, BookmarkEdgeFields, BookmarkEdgeName>;

/// A page of the viewer's Saved list.
pub type BookmarkConnection = Connection<
    String,
    Node,
    BookmarkConnectionFields,
    BookmarkEdgeFields,
    BookmarkConnectionName,
    BookmarkEdgeName,
    async_graphql::connection::DisableNodesField,
>;

/// `BookmarkConnection`'s connection-level fields: the viewer whose list
/// served the edges and the kinds it was narrowed to, and — on a list
/// narrowed by a query — the search request it was narrowed by (None
/// when that request could match nothing), so the count runs only when
/// asked and under exactly the predicate the pages ran. `more_people` is
/// the people cap's answer when the page already read it.
pub struct BookmarkConnectionFields {
    viewer: Uuid,
    kinds: Vec<String>,
    narrowed: Option<Option<postgres_store::search::SearchRequest>>,
    more_people: Option<bool>,
}

#[Object]
impl BookmarkConnectionFields {
    /// How many things the viewer's Saved list serves, across every page
    /// — narrowed by `query` and `kinds` when given, less the people a
    /// capped people section leaves behind its door. Priced at zero like
    /// every connection count; saturates at [`i32::MAX`].
    #[graphql(complexity = 0)]
    async fn total_count(&self, ctx: &Context<'_>) -> async_graphql::Result<Option<i32>> {
        let pool = ctx.data::<PgPool>()?;
        let total = match &self.narrowed {
            None => {
                postgres_store::bookmarks::count_bookmarks(pool, self.viewer, &self.kinds).await
            }
            Some(None) => Ok(0),
            Some(Some(request)) => {
                super::query::served_count(
                    pool,
                    request,
                    Some(postgres_store::search::ReaderList::Saved(self.viewer)),
                )
                .await
            }
        }?;
        Ok(Some(i32::try_from(total).unwrap_or(i32::MAX)))
    }

    /// Whether more saved people match than the people section serves —
    /// the "See all profiles" door. While saved content matching the
    /// query stands beside its people, the people section serves its
    /// three newest saves; people standing alone, as under
    /// `kinds: [USER]`, are served whole. False when the section is not
    /// capped, and on a list no query narrows.
    async fn has_more_people(&self, ctx: &Context<'_>) -> async_graphql::Result<bool> {
        if let Some(more) = self.more_people {
            return Ok(more);
        }
        let Some(Some(request)) = &self.narrowed else {
            return Ok(false);
        };
        let pool = ctx.data::<PgPool>()?;
        Ok(super::query::people_cap(
            pool,
            request,
            Some(postgres_store::search::ReaderList::Saved(self.viewer)),
        )
        .await?
        .is_some_and(|cap| cap.more))
    }
}

/// The kinds a `kinds` argument narrows Saved to, in the list's own
/// order: null or empty narrows nothing; a kind Saved never holds is
/// BAD_INPUT.
fn saved_kinds(kinds: Option<&[NodeKind]>) -> async_graphql::Result<Vec<NodeKind>> {
    const HELD: [NodeKind; 3] = [NodeKind::User, NodeKind::Post, NodeKind::Comment];
    match kinds {
        None | Some([]) => Ok(HELD.to_vec()),
        Some(kinds) => {
            if kinds.iter().any(|kind| !HELD.contains(kind)) {
                return Err(super::refusal::bad_input(
                    "Saved holds USER, POST and COMMENT only",
                ));
            }
            Ok(HELD
                .into_iter()
                .filter(|held| kinds.contains(held))
                .collect())
        }
    }
}

/// Saved kinds as the list's rows name them.
fn saved_store_kinds(kinds: &[NodeKind]) -> Vec<String> {
    kinds
        .iter()
        .filter_map(|kind| match kind {
            NodeKind::User => Some("user"),
            NodeKind::Post => Some("post"),
            NodeKind::Comment => Some("comment"),
            _ => None,
        })
        .map(str::to_string)
        .collect()
}

impl User {
    /// `bookmarks(query:)` with a query that is not blank: the search
    /// request the query makes — the one `search` builds, over the
    /// `kinds` asked of Saved — served from the viewer's Saved list by
    /// the matcher's own statement, which joins the list, orders by
    /// section and save time and stops at the page
    /// (`search::ReaderList::Saved`). The people section is capped as
    /// search's is ([`super::query::people_cap`]), by newest save.
    #[expect(
        clippy::too_many_arguments,
        reason = "the resolver's own page arguments, passed through as it received them"
    )]
    async fn narrowed_bookmarks(
        &self,
        ctx: &Context<'_>,
        parsed: crate::search::Parsed<'_>,
        kinds: &[NodeKind],
        first: Option<i32>,
        after: Option<String>,
        last: Option<i32>,
        before: Option<String>,
    ) -> async_graphql::Result<BookmarkConnection> {
        let pool = ctx.data::<PgPool>()?;
        let backward = last.is_some() || before.is_some();
        let cursor = match if backward { &before } else { &after } {
            Some(raw) => Some(
                crate::bookmarks::decode_match_cursor(raw)
                    .ok_or_else(|| super::refusal::bad_input("invalid cursor"))?,
            ),
            None => None,
        };
        let limit = i64::from(last.or(first).unwrap_or(DEFAULT_PAGE_SIZE));
        let request = super::query::search_request(ctx, parsed, Some(kinds)).await?;
        let list = Some(postgres_store::search::ReaderList::Saved(self.identity.id));
        let past_people =
            !backward && cursor.is_some_and(|c| c.section > postgres_store::search::SECTION_PEOPLE);
        let cap = match &request {
            Some(request) if !past_people => super::query::people_cap(pool, request, list).await?,
            _ => None,
        };
        let window = postgres_store::search::Window {
            list,
            people: cap.as_ref().map(|cap| cap.served.as_slice()),
            ..postgres_store::search::Window::default()
        };
        let mut hits = match &request {
            Some(request) => {
                request
                    .find_in(
                        pool,
                        window,
                        cursor.map(postgres_store::bookmarks::SavedMatchCursor::as_search_cursor),
                        backward,
                        limit + 1,
                    )
                    .await?
            }
            None => Vec::new(),
        };
        let (has_previous, has_next) = trim_page(&mut hits, limit, backward, cursor.is_some());
        let mut connection = BookmarkConnection::with_additional_fields(
            has_previous,
            has_next,
            BookmarkConnectionFields {
                viewer: self.identity.id,
                kinds: saved_store_kinds(kinds),
                more_people: cap.as_ref().map(|cap| cap.more),
                narrowed: Some(request),
            },
        );
        connection.edges.extend(
            hydrate_bookmarks_with(
                pool,
                hits.into_iter()
                    .map(|hit| {
                        let cursor = crate::bookmarks::encode_match_cursor(
                            postgres_store::bookmarks::SavedMatchCursor::of_hit(&hit),
                        );
                        let bookmark = postgres_store::bookmarks::Bookmark {
                            content_id: hit.node_id,
                            kind: hit.kind,
                            bookmarked_at: hit.created_at,
                        };
                        (bookmark, cursor)
                    })
                    .collect(),
            )
            .await?,
        );
        Ok(connection)
    }
}

/// Kept things as edges, typed, in list order: one batched read per
/// kind. A thing that vanished between the read and the load is dropped
/// rather than served empty.
pub(crate) async fn hydrate_bookmarks(
    pool: &PgPool,
    kept: Vec<postgres_store::bookmarks::Bookmark>,
) -> async_graphql::Result<Vec<BookmarkEdge>> {
    hydrate_bookmarks_with(
        pool,
        kept.into_iter()
            .map(|bookmark| {
                let cursor = crate::bookmarks::encode_cursor(bookmark.cursor());
                (bookmark, cursor)
            })
            .collect(),
    )
    .await
}

/// [`hydrate_bookmarks`] with each edge's cursor given: a narrowed list
/// pages on cursors of its own.
async fn hydrate_bookmarks_with(
    pool: &PgPool,
    kept: Vec<(postgres_store::bookmarks::Bookmark, String)>,
) -> async_graphql::Result<Vec<BookmarkEdge>> {
    let ids_of = |kinds: &[&str]| -> Vec<Uuid> {
        kept.iter()
            .map(|(b, _)| b)
            .filter(|b| kinds.contains(&b.kind.as_str()))
            .map(|b| b.content_id)
            .collect()
    };
    let content = crate::nodes::resolve_content_many(pool, &ids_of(&["post", "comment"])).await?;
    let mut users: std::collections::HashMap<Uuid, store::ActorIdentity> =
        store::actor_identities_by_ids(pool, &ids_of(&["user"]))
            .await?
            .into_iter()
            .map(|identity| (identity.id, identity))
            .collect();
    Ok(kept
        .into_iter()
        .filter_map(|(bookmark, cursor)| {
            let node = match bookmark.kind.as_str() {
                "post" => match content.get(&bookmark.content_id) {
                    Some(crate::nodes::ContentNode::Post(post)) => {
                        Node::Post(PostType(post.clone()))
                    }
                    _ => return None,
                },
                "comment" => match content.get(&bookmark.content_id) {
                    Some(crate::nodes::ContentNode::Comment(comment)) => {
                        Node::Comment(CommentType(comment.clone()))
                    }
                    _ => return None,
                },
                "user" => Node::Profile(User {
                    identity: users.remove(&bookmark.content_id)?,
                    viewer_session: None,
                }),
                _ => return None,
            };
            Some(Edge::with_additional_fields(
                cursor,
                node,
                BookmarkEdgeFields {
                    bookmarked_at: bookmark.bookmarked_at,
                },
            ))
        })
        .collect())
}

/// Names the hidden-actors connection `HiddenActorConnection`, as the
/// contract does.
pub struct HiddenActorConnectionName;

impl async_graphql::connection::ConnectionNameType for HiddenActorConnectionName {
    fn type_name<T: async_graphql::OutputType>() -> String {
        "HiddenActorConnection".to_string()
    }
}

/// Names the hidden-actors edge `HiddenActorEdge`.
pub struct HiddenActorEdgeName;

impl async_graphql::connection::EdgeNameType for HiddenActorEdgeName {
    fn type_name<T: async_graphql::OutputType>() -> String {
        "HiddenActorEdge".to_string()
    }
}

/// `HiddenActorEdge`'s own field: when the viewer hid the actor.
#[derive(SimpleObject)]
pub struct HiddenActorEdgeFields {
    /// When the viewer hid this actor — the list's order, newest first,
    /// and the moment an Undo of an unhide passes back to restore its place.
    pub hidden_at: DateTime<Utc>,
}

/// One hidden actor.
pub type HiddenActorEdge = Edge<String, Actor, HiddenActorEdgeFields, HiddenActorEdgeName>;

/// A page of the viewer's hidden actors.
pub type HiddenActorConnection = Connection<
    String,
    Actor,
    HiddenActorConnectionFields,
    HiddenActorEdgeFields,
    HiddenActorConnectionName,
    HiddenActorEdgeName,
    async_graphql::connection::DisableNodesField,
>;

/// Names the held-topics connection `HeldTopicConnection`, as the contract
/// does, rather than after its node type (`HashtagConnection`).
pub struct HeldTopicConnectionName;

impl async_graphql::connection::ConnectionNameType for HeldTopicConnectionName {
    fn type_name<T: async_graphql::OutputType>() -> String {
        "HeldTopicConnection".to_string()
    }
}

/// Names the held-topics edge `HeldTopicEdge`.
pub struct HeldTopicEdgeName;

impl async_graphql::connection::EdgeNameType for HeldTopicEdgeName {
    fn type_name<T: async_graphql::OutputType>() -> String {
        "HeldTopicEdge".to_string()
    }
}

/// `HeldTopicEdge`'s own fields: the viewer's bundle toward the topic as it
/// stands — what the row's pair and its pending marker read.
#[derive(SimpleObject)]
pub struct HeldTopicEdgeFields {
    /// Association — the folded `pDirected`, sum-then-clip. The list's
    /// order, strongest first.
    pub p_directed: Dimension,
    /// Attraction — the folded `pInterest`, sum-then-clip.
    pub p_interest: Dimension,
    /// True while any record in the bundle is still in flight; always
    /// false in the L1 view.
    pub pending: bool,
}

/// One held topic.
pub type HeldTopicEdge = Edge<String, HashtagType, HeldTopicEdgeFields, HeldTopicEdgeName>;

/// A page of the topics the viewer holds.
pub type HeldTopicConnection = Connection<
    String,
    HashtagType,
    HeldTopicConnectionFields,
    HeldTopicEdgeFields,
    HeldTopicConnectionName,
    HeldTopicEdgeName,
    async_graphql::connection::DisableNodesField,
>;

/// `HeldTopicConnection`'s connection-level fields: whose bundles the list
/// folded and in which view, so the count runs only when asked. No author
/// is a keyless account, which holds nothing.
pub struct HeldTopicConnectionFields {
    author: Option<String>,
    view: BundleView,
}

#[Object]
impl HeldTopicConnectionFields {
    /// How many topics the viewer holds, across every page — the count
    /// Explore's Your topics door reads, which is this list's length.
    /// Priced at zero like every connection count; saturates at
    /// [`i32::MAX`].
    #[graphql(complexity = 0)]
    async fn total_count(&self, ctx: &Context<'_>) -> async_graphql::Result<Option<i32>> {
        let Some(author) = &self.author else {
            return Ok(Some(0));
        };
        let pool = ctx.data::<PgPool>()?;
        let total = stance_store::count_held_topics(pool, author, self.view).await?;
        Ok(Some(i32::try_from(total).unwrap_or(i32::MAX)))
    }
}

/// `HiddenActorConnection`'s connection-level fields: the viewer whose list
/// served the edges, so the count runs only when asked.
pub struct HiddenActorConnectionFields {
    viewer: Uuid,
}

#[Object]
impl HiddenActorConnectionFields {
    /// How many actors the viewer has hidden, across every page — the
    /// settings row's count. Priced at zero like every connection count;
    /// saturates at [`i32::MAX`].
    #[graphql(complexity = 0)]
    async fn total_count(&self, ctx: &Context<'_>) -> async_graphql::Result<Option<i32>> {
        let pool = ctx.data::<PgPool>()?;
        let total = postgres_store::hidden::count_hidden(pool, self.viewer).await?;
        Ok(Some(i32::try_from(total).unwrap_or(i32::MAX)))
    }
}

/// Hidden actors as edges, typed, in list order, through the actor
/// registry (a keyless applicant is still an actor) — never
/// `nodes::resolve_target`, which reads an unkeyed account as nothing.
pub(crate) async fn hydrate_hidden(
    pool: &PgPool,
    hidden: Vec<postgres_store::hidden::HiddenActor>,
) -> async_graphql::Result<Vec<HiddenActorEdge>> {
    let ids: Vec<Uuid> = hidden.iter().map(|h| h.actor_id).collect();
    let mut actors: std::collections::HashMap<Uuid, store::ActorIdentity> =
        store::actor_identities_by_ids(pool, &ids)
            .await?
            .into_iter()
            .map(|identity| (identity.id, identity))
            .collect();
    Ok(hidden
        .into_iter()
        .filter_map(|row| {
            let identity = actors.remove(&row.actor_id)?;
            Some(Edge::with_additional_fields(
                crate::hidden::encode_cursor(row.cursor()),
                Actor::User(User {
                    identity,
                    viewer_session: None,
                }),
                HiddenActorEdgeFields {
                    hidden_at: row.hidden_at,
                },
            ))
        })
        .collect())
}

/// Names the vouched-in connection `VouchedInConnection`, as the contract
/// does.
pub struct VouchedInConnectionName;

impl async_graphql::connection::ConnectionNameType for VouchedInConnectionName {
    fn type_name<T: async_graphql::OutputType>() -> String {
        "VouchedInConnection".to_string()
    }
}

/// Names the vouched-in edge `VouchedInEdge`.
pub struct VouchedInEdgeName;

impl async_graphql::connection::EdgeNameType for VouchedInEdgeName {
    fn type_name<T: async_graphql::OutputType>() -> String {
        "VouchedInEdge".to_string()
    }
}

/// `VouchedInEdge`'s own field: when the vouch landed.
#[derive(SimpleObject)]
pub struct VouchedInEdgeFields {
    /// When the viewer's vouch that let this person in landed — the vouch
    /// record's `landedAt`. The list's order is that record's place in
    /// the published order, newest first.
    pub vouched_at: DateTime<Utc>,
}

/// One person the viewer vouched in.
pub type VouchedInEdge = Edge<String, Actor, VouchedInEdgeFields, VouchedInEdgeName>;

/// A page of the people the viewer vouched in.
pub type VouchedInConnection = Connection<
    String,
    Actor,
    async_graphql::connection::EmptyFields,
    VouchedInEdgeFields,
    VouchedInConnectionName,
    VouchedInEdgeName,
    async_graphql::connection::DisableNodesField,
>;

/// A page of vouched-in rows, fetched with `limit + 1`, as a connection:
/// each account through the actor registry, as [`hydrate_hidden`] reads
/// one, so an account deleted since still resolves as its husk.
async fn hydrate_vouched_in(
    pool: &PgPool,
    mut rows: Vec<store::VouchedIn>,
    page: &KeysetPage,
) -> async_graphql::Result<VouchedInConnection> {
    let (has_previous, has_next) =
        trim_page(&mut rows, page.limit, page.backward, page.cursor.is_some());
    let ids: Vec<Uuid> = rows.iter().map(|r| r.account_id).collect();
    let mut actors: std::collections::HashMap<Uuid, store::ActorIdentity> =
        store::actor_identities_by_ids(pool, &ids)
            .await?
            .into_iter()
            .map(|identity| (identity.id, identity))
            .collect();
    let mut connection = VouchedInConnection::new(has_previous, has_next);
    for row in rows {
        let Some(identity) = actors.remove(&row.account_id) else {
            continue;
        };
        let vouched_at = row.vouched_at.ok_or_else(|| {
            tracing::error!(
                epoch = row.epoch,
                account = %row.account_id,
                "a vouch record's epoch has no asserted instant"
            );
            super::refusal::internal("the vouch's landing instant is missing")
        })?;
        connection.edges.push(Edge::with_additional_fields(
            encode_landing_cursor(CursorKey {
                epoch: row.epoch,
                position: row.position,
                id: None,
                horizon: None,
            }),
            Actor::User(User {
                identity,
                viewer_session: None,
            }),
            VouchedInEdgeFields { vouched_at },
        ));
    }
    Ok(connection)
}

/// Names the search connection `SearchConnection`, as the contract does,
/// rather than after its node type (`SearchResultConnection`).
pub struct SearchConnectionName;

impl async_graphql::connection::ConnectionNameType for SearchConnectionName {
    fn type_name<T: async_graphql::OutputType>() -> String {
        "SearchConnection".to_string()
    }
}

/// Names the search edge `SearchEdge` (see [`SearchConnectionName`]).
pub struct SearchEdgeName;

impl async_graphql::connection::EdgeNameType for SearchEdgeName {
    fn type_name<T: async_graphql::OutputType>() -> String {
        "SearchEdge".to_string()
    }
}

/// A page of search results.
pub type SearchConnection = Connection<
    String,
    SearchResult,
    SearchConnectionFields,
    SearchEdgeFields,
    SearchConnectionName,
    SearchEdgeName,
    async_graphql::connection::DisableNodesField,
>;

/// `SearchEdge`'s own field.
#[derive(SimpleObject)]
pub struct SearchEdgeFields {
    /// The viewer's feed score of the result, S(viewer, result)
    /// (feed-ranking.md §6.1), under `order: RANKED`. Null past the seam —
    /// a match outside the viewer's slice, or one no live path reaches —
    /// and on every row under `NEWEST`.
    pub score: Option<f64>,
}

/// `SearchConnection`'s connection-level fields. It holds the match
/// request that served the edges, so the count is resolved under exactly
/// that predicate and only when asked. `None` is a request that matched
/// nothing without asking the store — a blank query, a scope naming no
/// one, a kind filter naming no served kind — whose count is zero
/// without a query. `more_people` and `more_topics` are the people and
/// topics caps' answers when the page already read them; otherwise each
/// is read when asked.
pub struct SearchConnectionFields {
    pub(crate) request: Option<postgres_store::search::SearchRequest>,
    pub(crate) more_people: Option<bool>,
    pub(crate) more_topics: Option<bool>,
}

#[Object]
impl SearchConnectionFields {
    /// How many nodes the query serves in total, across every page,
    /// independent of the cursor: every match, less the people and topics
    /// a capped section leaves behind its door. Priced at zero like every
    /// connection count; saturates at [`i32::MAX`].
    #[graphql(complexity = 0)]
    async fn total_count(&self, ctx: &Context<'_>) -> async_graphql::Result<Option<i32>> {
        let Some(request) = &self.request else {
            return Ok(Some(0));
        };
        let pool = ctx.data::<PgPool>()?;
        let total = super::query::served_count(pool, request, None).await?;
        Ok(Some(i32::try_from(total).unwrap_or(i32::MAX)))
    }

    /// Whether more people match than the people section serves — the
    /// "See all profiles" door. Where another section stands beside the
    /// people — one of its rows matches — the people section serves its
    /// first three by the result's own order; people standing alone, as
    /// under `kinds: [USER]`, are served whole. False when the section is
    /// not capped.
    async fn has_more_people(&self, ctx: &Context<'_>) -> async_graphql::Result<bool> {
        if let Some(more) = self.more_people {
            return Ok(more);
        }
        let Some(request) = &self.request else {
            return Ok(false);
        };
        let pool = ctx.data::<PgPool>()?;
        Ok(super::query::people_cap(pool, request, None)
            .await?
            .is_some_and(|cap| cap.more))
    }

    /// Whether more topics match than the topics section serves — the
    /// "See all tags" door. Where another section stands beside the
    /// topics — one of its rows matches — the topics section serves its
    /// first three by the result's own order; topics standing alone, as
    /// under `kinds: [HASHTAG]`, are served whole. False when the section
    /// is not capped.
    async fn has_more_tags(&self, ctx: &Context<'_>) -> async_graphql::Result<bool> {
        if let Some(more) = self.more_topics {
            return Ok(more);
        }
        let Some(request) = &self.request else {
            return Ok(false);
        };
        let pool = ctx.data::<PgPool>()?;
        Ok(super::query::topics_cap(pool, request, None)
            .await?
            .is_some_and(|cap| cap.more))
    }
}

async fn author_user(ctx: &Context<'_>, author_id: Uuid) -> async_graphql::Result<Option<User>> {
    Ok(ctx
        .data::<DataLoader<ActorByIdLoader>>()?
        .load_one(author_id)
        .await?
        .map(|identity| User {
            identity,
            viewer_session: None,
        }))
}

/// Resolves a raw L1 node identifier to a typed node, when CoGra
/// carries a display row for it.
///
/// The Profile arm is what makes a mention render: a Reference toward a
/// person targets their Profile, so without it `Record.terminal` served
/// null for every mention on the chronicle. `prof:` is answered from the
/// identifier's own grammar rather than by probing, since an address is
/// not something the content tables could answer to.
pub async fn resolve_node_id(
    ctx: &Context<'_>,
    l1_node_id: &str,
) -> async_graphql::Result<Option<Node>> {
    if let Ok(NodeId::Prof(address)) = NodeId::parse(l1_node_id) {
        return Ok(ctx
            .data::<DataLoader<ActorByAddressLoader>>()?
            .load_one(address)
            .await?
            .map(|identity| {
                Node::Profile(User {
                    identity,
                    viewer_session: None,
                })
            }));
    }
    if let Some(post) = ctx
        .data::<DataLoader<PostByNodeLoader>>()?
        .load_one(l1_node_id.to_string())
        .await?
    {
        return Ok(Some(Node::Post(PostType(post))));
    }
    if let Some(comment) = ctx
        .data::<DataLoader<CommentByNodeLoader>>()?
        .load_one(l1_node_id.to_string())
        .await?
    {
        return Ok(Some(Node::Comment(CommentType(comment))));
    }
    Ok(None)
}

/// Connections over mirror-ordered reads carry no `nodes` shortcut —
/// the connection convention is edges + pageInfo (api-spec.md
/// "Pagination"). `F` carries connection-level fields, which
/// async-graphql flattens beside `edges`.
pub type KeysetConnectionWith<G, F> = Connection<
    String,
    G,
    F,
    async_graphql::connection::EmptyFields,
    async_graphql::connection::DefaultConnectionName,
    async_graphql::connection::DefaultEdgeName,
    async_graphql::connection::DisableNodesField,
>;

pub type KeysetConnection<G> = KeysetConnectionWith<G, async_graphql::connection::EmptyFields>;

/// A chronicle connection: the record page plus the match's own count.
pub type RecordConnection = KeysetConnectionWith<Record, RecordConnectionFields>;

/// `RecordConnection`'s connection-level fields, holding the filter that
/// served the edges rather than a computed number — the count is one
/// aggregate per connection, run only when asked, which is the pricing
/// api-spec.md "Pagination" declares it under.
///
/// `None` is a read that resolved to nothing at all: an id naming no
/// known node, or an actor with no address yet. Those serve an empty
/// page rather than an error, and their count is zero without a query —
/// counting under a filter whose narrowing clause was dropped would
/// report the whole chronicle.
pub struct RecordConnectionFields {
    filter: Option<mirror::RecordFilter>,
    /// Set when the page is a ranking slice's records rather than a
    /// chronicle filter's: the slice's reached set and its pin.
    slice: Option<(std::sync::Arc<Vec<String>>, i64)>,
}

#[Object]
impl RecordConnectionFields {
    /// How many records this filter matches in total, across every page,
    /// independent of the cursor — the count behind an inbound-count
    /// line, which reads it to know whether to draw at all.
    ///
    /// Nullable as the spec declares it. It answers with a number on
    /// every read the mirror can serve; the null is the contract's room
    /// for a count some future backing cannot state, not a case this
    /// implementation produces. The value saturates at [`i32::MAX`]:
    /// GraphQL's `Int` is 32-bit, and saturating beats failing the read.
    #[graphql(complexity = 0)]
    async fn total_count(&self, ctx: &Context<'_>) -> async_graphql::Result<Option<i32>> {
        let pool = ctx.data::<PgPool>()?;
        if let Some((reach, as_of_epoch)) = &self.slice {
            let total = postgres_store::slice::count_records(pool, reach, *as_of_epoch).await?;
            return Ok(Some(i32::try_from(total).unwrap_or(i32::MAX)));
        }
        let Some(filter) = &self.filter else {
            return Ok(Some(0));
        };
        let total = mirror::count_records(pool, filter).await?;
        Ok(Some(i32::try_from(total).unwrap_or(i32::MAX)))
    }

    /// How many bundles this filter's records fold into, across every
    /// page: one author's records in one family toward one target (and,
    /// on a hyper-edge, one terminal) are one bundle, however often it was
    /// revised — the count a figure of people reads, where `totalCount`
    /// counts each revision. A payload-marked record folds through no
    /// bundle and counts as its own. Null on a ranking slice's records,
    /// which are a reach, not a filter.
    ///
    /// Saturates at [`i32::MAX`] as `totalCount` does.
    #[graphql(complexity = 0)]
    async fn bundle_count(&self, ctx: &Context<'_>) -> async_graphql::Result<Option<i32>> {
        if self.slice.is_some() {
            return Ok(None);
        }
        let Some(filter) = &self.filter else {
            return Ok(Some(0));
        };
        let pool = ctx.data::<PgPool>()?;
        let total = mirror::count_bundles(pool, filter).await?;
        Ok(Some(i32::try_from(total).unwrap_or(i32::MAX)))
    }
}

/// A page of records, carrying the filter that produced it so the count
/// can be resolved under exactly the same predicate.
pub(crate) fn record_connection(
    rows: Vec<mirror::RecordFull>,
    page: &KeysetPage,
    filter: Option<mirror::RecordFilter>,
) -> RecordConnection {
    keyset_connection_with(
        rows,
        page,
        record_cursor,
        Record,
        RecordConnectionFields {
            filter,
            slice: None,
        },
    )
}

/// One entry of a person's chronicle (`User.chronicle`): a record that is
/// ordered fact, or a post or a comment they signed that is still
/// settling, read off its own `landing`. Once it lands, the post or
/// comment stands on the chronicle as its minting record. A union, as
/// the list's members share no interface (GraphQL spec §3.8, *Unions*).
#[derive(async_graphql::Union)]
pub enum ChronicleEntry {
    Record(Record),
    Post(PostType),
    Comment(CommentType),
}

impl From<postgres_store::content::ChronicleEntry> for ChronicleEntry {
    fn from(entry: postgres_store::content::ChronicleEntry) -> Self {
        use postgres_store::content::ChronicleEntry as Stored;
        match entry {
            Stored::Record(r) => Self::Record(Record(r)),
            Stored::Post(p) => Self::Post(PostType(p)),
            Stored::Comment(c) => Self::Comment(CommentType(c)),
        }
    }
}

/// A chronicle page.
pub type ChronicleEntryConnection = KeysetConnection<ChronicleEntry>;

/// A page of the chronicle, each entry under the content listings'
/// cursor: its place in the walk, for a settling entry its id, and the
/// walk's horizon.
fn chronicle_connection(
    listing: postgres_store::content::Listing<postgres_store::content::ChronicleEntry>,
    page: &KeysetPage,
) -> ChronicleEntryConnection {
    let horizon = listing.horizon;
    keyset_connection(
        listing.items,
        page,
        |e| listing_cursor_key(e, horizon),
        ChronicleEntry::from,
    )
}

/// A page of a ranking slice's records, counted over the same slice.
pub(crate) fn slice_record_connection(
    rows: Vec<mirror::RecordFull>,
    page: &KeysetPage,
    reach: std::sync::Arc<Vec<String>>,
    as_of_epoch: i64,
) -> RecordConnection {
    keyset_connection_with(
        rows,
        page,
        record_cursor,
        Record,
        RecordConnectionFields {
            filter: None,
            slice: Some((reach, as_of_epoch)),
        },
    )
}

/// A thread connection: the comment page plus the thread's own count.
pub type CommentConnection = KeysetConnectionWith<CommentType, CommentConnectionFields>;

/// `CommentConnection`'s connection-level fields. It holds the read's
/// coordinates rather than a computed number so the count is resolved
/// only when asked — a caller that pages a thread without selecting
/// `totalCount` never runs the aggregate.
///
/// The count is priced at zero because it is one aggregate per
/// connection, not one per edge, and [`connection_cost`] charges
/// `requested × child_complexity` over a child complexity that is a flat
/// sum across the whole selection set. Zero is the only weight that
/// survives that multiplication unscaled. The count itself saturates at
/// [`i32::MAX`]: GraphQL's `Int` is 32-bit, no thread is that deep, and
/// saturating beats failing the read.
pub struct CommentConnectionFields {
    scope: CommentScope,
    include_pending: bool,
}

/// Whose comments a comment connection lists: one target's direct
/// children (a thread), or one person's comments (a profile's Comments
/// view).
#[derive(Debug, Clone, Copy)]
enum CommentScope {
    Thread { target: Uuid, reader: Option<Uuid> },
    Author(Uuid),
}

#[Object]
impl CommentConnectionFields {
    /// How many entries this list holds in total, across every page —
    /// the count behind a "view n replies" affordance, independent of
    /// the cursor. Counted under the same filter that served the edges:
    /// by default pending entries beside landed ones,
    /// `includePending: false` only what has landed on L1.
    #[graphql(complexity = 0)]
    async fn total_count(&self, ctx: &Context<'_>) -> async_graphql::Result<i32> {
        let pool = ctx.data::<PgPool>()?;
        let total = match self.scope {
            CommentScope::Thread { target, reader } => {
                postgres_store::content::count_comments_for_target(
                    pool,
                    postgres_store::content::Thread {
                        target,
                        reader,
                        include_pending: self.include_pending,
                    },
                )
                .await?
            }
            CommentScope::Author(author) => {
                postgres_store::content::count_comments_by_author(
                    pool,
                    author,
                    self.include_pending,
                )
                .await?
            }
        };
        Ok(i32::try_from(total).unwrap_or(i32::MAX))
    }
}

/// A post listing: the post page plus the listing's own count.
pub type PostConnection = KeysetConnectionWith<PostType, PostConnectionFields>;

/// `PostConnection`'s connection-level fields: the listing's coordinates,
/// so the count runs only when asked and under the walk's own filter —
/// priced at zero for [`CommentConnectionFields`]' reason.
pub struct PostConnectionFields {
    author: Option<Uuid>,
    include_pending: bool,
}

#[Object]
impl PostConnectionFields {
    /// How many posts this listing holds in total, across every page,
    /// independent of the cursor — one per post, never an edit, a removed
    /// post included. Counted under the same filter that served the
    /// edges: by default pending entries beside landed ones,
    /// `includePending: false` only what has landed on L1.
    #[graphql(complexity = 0)]
    async fn total_count(&self, ctx: &Context<'_>) -> async_graphql::Result<i32> {
        let pool = ctx.data::<PgPool>()?;
        let total =
            postgres_store::content::count_posts(pool, self.author, self.include_pending).await?;
        Ok(i32::try_from(total).unwrap_or(i32::MAX))
    }
}

/// A page of the post listing — every post (`author` None) or one
/// person's — in the listing's two cursor namespaces.
pub(crate) async fn posts_connection(
    ctx: &Context<'_>,
    author: Option<Uuid>,
    page: KeysetPage,
    include_pending: bool,
) -> async_graphql::Result<PostConnection> {
    let pool = ctx.data::<PgPool>()?;
    let cursor = content_cursor(page.cursor);
    let listing = match author {
        None => {
            postgres_store::content::list_posts(
                pool,
                cursor,
                page.backward,
                page.limit + 1,
                include_pending,
            )
            .await?
        }
        Some(author) => {
            postgres_store::content::list_posts_by_author(
                pool,
                author,
                cursor,
                page.backward,
                page.limit + 1,
                include_pending,
            )
            .await?
        }
    };
    let horizon = listing.horizon;
    Ok(keyset_connection_with(
        listing.items,
        &page,
        |p| listing_cursor_key(p, horizon),
        PostType,
        PostConnectionFields {
            author,
            include_pending,
        },
    ))
}

/// A page of one person's comments, newest-first, pending entries ahead.
async fn authored_comments_connection(
    ctx: &Context<'_>,
    author: Uuid,
    page: KeysetPage,
    include_pending: bool,
) -> async_graphql::Result<CommentConnection> {
    let pool = ctx.data::<PgPool>()?;
    let listing = postgres_store::content::comments_by_author(
        pool,
        author,
        content_cursor(page.cursor),
        page.backward,
        page.limit + 1,
        include_pending,
    )
    .await?;
    let horizon = listing.horizon;
    Ok(keyset_connection_with(
        listing.items,
        &page,
        |c| listing_cursor_key(c, horizon),
        CommentType,
        CommentConnectionFields {
            scope: CommentScope::Author(author),
            include_pending,
        },
    ))
}

/// A keyset cursor: the landing-order key, plus — on content
/// connections — the entry's own id. Cursors are opaque per the Relay
/// spec, so what rides inside is the server's to choose; the id is what
/// lets a pending entry that has since landed be found again instead of
/// served twice (api-spec.md "Pagination"). A listing that pages across
/// the settling and landed namespaces also carries its walk's horizon
/// (`ContentCursor::horizon`), the key of record its first page was read
/// as of.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct CursorKey {
    pub epoch: i64,
    pub position: i64,
    pub id: Option<Uuid>,
    pub horizon: Option<(i64, i64)>,
}

impl CursorKey {
    /// The key of record `(epoch, position)`, for the record-backed reads
    /// that paginate on it alone.
    pub fn order(&self) -> (i64, i64) {
        (self.epoch, self.position)
    }
}

/// The store's listing cursor, from the wire cursor.
pub(crate) fn content_cursor(
    key: Option<CursorKey>,
) -> Option<postgres_store::content::ContentCursor> {
    use postgres_store::content::{ContentCursor, LandingOrder};
    let order = |(landed_epoch, position)| LandingOrder {
        landed_epoch,
        position,
    };
    key.map(|k| ContentCursor {
        order: order((k.epoch, k.position)),
        id: k.id,
        horizon: k.horizon.map(order),
    })
}

/// The wire cursor of one listing entry, served by a walk under
/// `horizon`: its place in that walk, its id, and the horizon.
pub(crate) fn listing_cursor_key<T: postgres_store::content::Listed>(
    entry: &T,
    horizon: Option<postgres_store::content::LandingOrder>,
) -> CursorKey {
    let cursor = postgres_store::content::ContentCursor::of(entry, horizon);
    CursorKey {
        epoch: cursor.order.landed_epoch,
        position: cursor.order.position,
        id: cursor.id,
        horizon: cursor.horizon.map(|h| (h.landed_epoch, h.position)),
    }
}

/// A validated keyset page request: the exclusive cursor, the walk
/// direction, and the page size (default 20, max 100 — over-asking
/// refuses).
pub struct KeysetPage {
    pub cursor: Option<CursorKey>,
    pub backward: bool,
    pub limit: i64,
}

/// The page arguments every connection field accepts, checked once
/// (api-spec.md "Pagination"), and refused as `BAD_INPUT` wherever the
/// field — one rule set, one answer, whichever connection a client hits.
pub fn validate_page_args(
    first: Option<i32>,
    last: Option<i32>,
    after: Option<&str>,
    before: Option<&str>,
) -> async_graphql::Result<()> {
    if first.is_some_and(|n| n > MAX_PAGE_SIZE) || last.is_some_and(|n| n > MAX_PAGE_SIZE) {
        return Err(super::refusal::bad_input(format!(
            "first/last may be at most {MAX_PAGE_SIZE}"
        )));
    }
    if first.is_some_and(|n| n < 0) || last.is_some_and(|n| n < 0) {
        return Err(super::refusal::bad_input("first/last must be non-negative"));
    }
    if (first.is_some() || after.is_some()) && (last.is_some() || before.is_some()) {
        return Err(super::refusal::bad_input(
            "paginate forward (first/after) or backward (last/before), not both",
        ));
    }
    Ok(())
}

pub fn keyset_page(
    first: Option<i32>,
    after: Option<String>,
    last: Option<i32>,
    before: Option<String>,
) -> async_graphql::Result<KeysetPage> {
    validate_page_args(first, last, after.as_deref(), before.as_deref())?;
    let backward = last.is_some() || before.is_some();
    let cursor = match if backward { &before } else { &after } {
        Some(s) => Some(decode_landing_cursor(s)?),
        None => None,
    };
    let limit = i64::from(
        last.or(first)
            .unwrap_or(DEFAULT_PAGE_SIZE)
            .clamp(0, MAX_PAGE_SIZE),
    );
    Ok(KeysetPage {
        cursor,
        backward,
        limit,
    })
}

pub fn encode_landing_cursor(key: CursorKey) -> String {
    let CursorKey {
        epoch,
        position,
        id,
        horizon,
    } = key;
    match (id, horizon) {
        (Some(id), None) => B64.encode(format!("{epoch}:{position}:{id}")),
        (None, None) => B64.encode(format!("{epoch}:{position}")),
        (id, Some((he, hp))) => {
            let id = id.map_or_else(|| HORIZON_NO_ID.to_string(), |id| id.to_string());
            B64.encode(format!("{epoch}:{position}:{id}:{he}:{hp}"))
        }
    }
}

/// The id slot of a cursor that carries a horizon but names no entry id
/// (a record's place in the chronicle).
const HORIZON_NO_ID: &str = "-";

/// The wire form is `epoch:position[:id]`, the key of record and the
/// optional entry id, or `epoch:position:id:he:hp` with the walk's horizon
/// (`-` in the id slot when there is none). A cursor without the trailing
/// id is accepted and paginates on the key alone; one without a horizon
/// pages as it did before the horizon was carried. Anything else is
/// refused as an invalid cursor — a cursor is opaque, so a client holding
/// one the server no longer reads restarts the walk.
fn decode_landing_cursor(cursor: &str) -> async_graphql::Result<CursorKey> {
    let invalid = || super::refusal::bad_input("invalid cursor");
    let raw = B64.decode(cursor).map_err(|_| invalid())?;
    let text = String::from_utf8(raw).map_err(|_| invalid())?;
    let parts: Vec<&str> = text.split(':').collect();
    let [epoch, position, rest @ ..] = parts.as_slice() else {
        return Err(invalid());
    };
    let parse_id = |id: &str| Uuid::parse_str(id).map_err(|_| invalid());
    let (id, horizon) = match rest {
        [] => (None, None),
        [id] => (Some(parse_id(id)?), None),
        [id, he, hp] => {
            let id = match *id {
                HORIZON_NO_ID => None,
                id => Some(parse_id(id)?),
            };
            let horizon = (
                he.parse().map_err(|_| invalid())?,
                hp.parse().map_err(|_| invalid())?,
            );
            (id, Some(horizon))
        }
        _ => return Err(invalid()),
    };
    Ok(CursorKey {
        epoch: epoch.parse().map_err(|_| invalid())?,
        position: position.parse().map_err(|_| invalid())?,
        id,
        horizon,
    })
}

/// Builds a keyset connection from a page of items fetched with
/// `limit + 1` (the extra row proves another page exists). Items arrive
/// in display order; the extra row sits at the display-order end the
/// walk reached last — trailing on a forward walk, leading on a
/// backward one.
pub fn keyset_connection<T, G>(
    items: Vec<T>,
    page: &KeysetPage,
    cursor_of: impl Fn(&T) -> CursorKey,
    wrap: impl Fn(T) -> G,
) -> KeysetConnection<G>
where
    G: async_graphql::OutputType,
{
    keyset_connection_with(
        items,
        page,
        cursor_of,
        wrap,
        async_graphql::connection::EmptyFields,
    )
}

/// Drops the extra row of a page fetched with `limit + 1`, at the end the
/// walk was heading for, and says whether there was one.
pub(super) fn trim_extra<T>(items: &mut Vec<T>, limit: i64, backward: bool) -> bool {
    let has_more = items.len() as i64 > limit;
    if has_more {
        if backward {
            items.remove(0);
        } else {
            items.pop();
        }
    }
    has_more
}

/// [`trim_extra`], with the page's two flags as (has previous, has next):
/// walking forward, a cursor means a previous page and the extra row a
/// next one; walking backward, the other way round.
pub(super) fn trim_page<T>(
    items: &mut Vec<T>,
    limit: i64,
    backward: bool,
    has_cursor: bool,
) -> (bool, bool) {
    let has_more = trim_extra(items, limit, backward);
    if backward {
        (has_more, has_cursor)
    } else {
        (has_cursor, has_more)
    }
}

/// [`keyset_connection`], carrying connection-level fields beside the
/// edges.
pub fn keyset_connection_with<T, G, F>(
    mut items: Vec<T>,
    page: &KeysetPage,
    cursor_of: impl Fn(&T) -> CursorKey,
    wrap: impl Fn(T) -> G,
    additional_fields: F,
) -> KeysetConnectionWith<G, F>
where
    G: async_graphql::OutputType,
    F: async_graphql::ObjectType,
{
    let (has_previous, has_next) =
        trim_page(&mut items, page.limit, page.backward, page.cursor.is_some());
    let mut connection =
        KeysetConnectionWith::with_additional_fields(has_previous, has_next, additional_fields);
    connection.edges.extend(
        items
            .into_iter()
            .map(|item| Edge::new(encode_landing_cursor(cursor_of(&item)), wrap(item))),
    );
    connection
}

/// Reply order within one branch of a thread (comment.md §2).
///
/// A branch reads oldest-first, as a conversation does; a thread's top
/// level reads newest-first and takes no order argument
/// (`Post.comments`).
#[derive(Enum, Debug, Clone, Copy, Default, PartialEq, Eq)]
#[graphql(rename_items = "SCREAMING_SNAKE_CASE")]
pub enum ReplyOrder {
    /// Landed replies in landing order, then pending ones — the newest —
    /// closing the branch.
    #[default]
    OldestFirst,
    /// The same sequence read the other way: pending replies lead.
    NewestFirst,
}

impl From<ReplyOrder> for ThreadOrder {
    fn from(order: ReplyOrder) -> Self {
        match order {
            ReplyOrder::OldestFirst => Self::OldestFirst,
            ReplyOrder::NewestFirst => Self::NewestFirst,
        }
    }
}

/// What a thread read is over: whose children, in which order, and
/// whether the unlanded ones are served.
struct ThreadPage {
    target: Uuid,
    order: ThreadOrder,
    include_pending: bool,
}

/// The shared comments/replies read: a target's direct children, in the
/// requested order over the landing keys.
///
/// The connection's paging bookkeeping (`hasNextPage`, the overfetched
/// row's trim) reads the page's own direction; the store returns rows in
/// the requested order, so the same bookkeeping holds for either order.
async fn comments_connection(
    ctx: &Context<'_>,
    thread: ThreadPage,
    after: Option<String>,
    before: Option<String>,
    first: Option<i32>,
    last: Option<i32>,
) -> async_graphql::Result<CommentConnection> {
    let pool = ctx.data::<PgPool>()?;
    let page = keyset_page(first, after, last, before)?;
    let reader = match ctx.data_opt::<Option<Viewer>>() {
        Some(Some(viewer)) => Some(viewer.user_id),
        _ => None,
    };
    let listing = postgres_store::content::comments_for_target(
        pool,
        postgres_store::content::Thread {
            target: thread.target,
            reader,
            include_pending: thread.include_pending,
        },
        content_cursor(page.cursor),
        page.backward,
        page.limit + 1,
        thread.order,
    )
    .await?;
    let horizon = listing.horizon;
    Ok(keyset_connection_with(
        listing.items,
        &page,
        |c| listing_cursor_key(c, horizon),
        CommentType,
        CommentConnectionFields {
            scope: CommentScope::Thread {
                target: thread.target,
                reader,
            },
            include_pending: thread.include_pending,
        },
    ))
}

/// Layout hints the frontend reads to reserve space before load, so a
/// gallery never jumps as its pictures arrive. Derived by the server from
/// the bytes, never supplied — `durationMs` reads a video's length, an
/// animated still's when its frames state one, and null on a single-frame
/// picture.
#[derive(SimpleObject, Debug, Clone, Default)]
pub struct MediaOptions {
    /// The displayed aspect ratio, after container rotation — derived by
    /// the server from the bytes, never supplied.
    pub aspect_ratio: Option<String>,
    pub duration_ms: Option<i32>,
}

/// Where an uploaded asset stands between its upload and its first use
/// (api-spec.md "Upload and gallery limits").
#[derive(Enum, Debug, Clone, Copy, PartialEq, Eq)]
#[graphql(rename_items = "SCREAMING_SNAKE_CASE")]
pub enum MediaAttachmentState {
    /// Uploaded; the server is re-encoding it to the served target. Not
    /// attachable yet — poll `mediaAttachment` until it is READY.
    Processing,
    /// The bytes are final and `digest` names them.
    Ready,
    /// The upload could not be made servable; `failureReason` says why.
    /// Uploading the file again is a fresh attempt.
    Failed,
}

impl MediaAttachmentState {
    pub fn from_store(state: postgres_store::media::AssetState) -> Self {
        match state {
            postgres_store::media::AssetState::Processing => Self::Processing,
            postgres_store::media::AssetState::Ready => Self::Ready,
            postgres_store::media::AssetState::Failed => Self::Failed,
        }
    }
}

/// A media asset. Not a graph node — parents point at it and it never
/// points back — so it carries no records. Bytes live in the media
/// service, verifiable against the digest committed in the referencing
/// payload envelope.
///
/// The asset row is the whole of it except `altText`, `coverMedia` and
/// `coverTaken`, which are facts about the *placement* rather than about
/// the bytes: a gallery entry carries the description, the poster and the
/// poster's provenance its version's manifest witnessed, and the same
/// asset can read differently in two parents (data-model.md "Media
/// attachments"). Outside a placement — a fresh upload, a profile picture
/// — there is neither a description nor a poster to serve.
pub struct MediaAttachmentType {
    pub asset: postgres_store::media::MediaAttachment,
    pub alt_text: Option<String>,
    pub cover_media_id: Option<Uuid>,
    pub cover_taken: bool,
}

impl MediaAttachmentType {
    /// The asset outside any placement: a fresh upload, or a profile
    /// picture the profile update input authors no description for.
    pub fn asset(asset: postgres_store::media::MediaAttachment) -> Self {
        Self {
            asset,
            alt_text: None,
            cover_media_id: None,
            cover_taken: false,
        }
    }

    /// One gallery entry: the asset, and the description, poster and
    /// taken mark this version's junction row cached from its manifest.
    fn placement(entry: postgres_store::media::GalleryEntry) -> Self {
        Self {
            asset: entry.asset,
            alt_text: entry.alt_text,
            cover_media_id: entry.cover_media_id,
            cover_taken: entry.cover_taken,
        }
    }
}

#[Object(name = "MediaAttachment")]
impl MediaAttachmentType {
    async fn id(&self) -> Uuid {
        self.asset.id
    }

    /// Absolute, and minted per read from the media origin's configured
    /// base rather than stored on the row: the origin is a deployment
    /// fact, and a baked URL would rot the moment the store moved.
    async fn url(&self, ctx: &Context<'_>) -> async_graphql::Result<String> {
        let config = ctx.data::<crate::media::MediaConfig>()?;
        Ok(crate::media::public_url(
            &config.base_url,
            &self.asset.storage_key,
        ))
    }

    /// The digest the payload envelope commits, lowercase hex. Exposed so
    /// the transitive witness is checkable rather than asserted: a reader
    /// can hash the bytes it was served and compare them against the
    /// record that carries them.
    async fn digest(&self) -> String {
        hex::encode(&self.asset.digest)
    }

    /// The algorithm `digest` is under — `sha256` today. It rides beside
    /// the digest so a reader never infers it from a length.
    async fn digest_algo(&self) -> &str {
        &self.asset.digest_algo
    }

    /// The upload digest, lowercase hex under `digestAlgo`: the digest of
    /// the bytes as they arrived, after the metadata strip. It is the
    /// server's echo of the hash the uploading device took of the bytes it
    /// sent, and what a placement's manifest witnesses beside `digest`
    /// (manifest key 5). Equal to `digest` for an asset stored as it
    /// arrived; the bytes before a re-encode for one that was not.
    ///
    /// It belongs to the id this value answers under. Read through
    /// `uploadMedia`, `completeMediaUpload` or `mediaAttachment(id)`, that
    /// is the upload the caller named — never the asset a merge resolved
    /// it to, whose own upload sent other bytes.
    async fn upload_digest(&self) -> String {
        hex::encode(&self.asset.upload_digest)
    }

    async fn mime_type(&self) -> &str {
        &self.asset.mime_type
    }

    /// Whether the bytes are final. An upload the server has to re-encode
    /// first reads PROCESSING, and prepare refuses it until it reads
    /// READY — the envelope commits `digest`, so it may only ever commit
    /// one that will not change. Every asset a parent carries is READY.
    ///
    /// While PROCESSING, `url`, `digest` and `sizeBytes` describe the
    /// bytes as they arrived; at READY they describe the rendition, the
    /// only bytes the asset will ever serve from then on.
    async fn state(&self) -> MediaAttachmentState {
        MediaAttachmentState::from_store(self.asset.state)
    }

    /// Why the asset is FAILED, worded for its author. Null in every
    /// other state.
    async fn failure_reason(&self) -> Option<&str> {
        self.asset.failure_reason.as_deref()
    }

    /// The stored size. `Int` is 32-bit per the GraphQL specification
    /// while the column is 64-bit, so a value past that range reads null
    /// rather than wrapping into a wrong number — unreachable under the
    /// upload cap, and the honest answer if the cap ever moves.
    async fn size_bytes(&self) -> Option<i32> {
        self.asset.size_bytes.and_then(|n| i32::try_from(n).ok())
    }

    /// The description the referencing version witnessed for this
    /// placement — resolved from that version's junction row, never from
    /// the asset, which holds none. Null when undescribed, and null in a
    /// context that is not a placement at all: a fresh upload has nothing
    /// to describe yet, and a profile picture is named beside a display
    /// name rather than described.
    ///
    /// Null once the asset is removed, too: alt text is what a blind
    /// reader *reads*, so redaction takes it with the picture rather than
    /// leaving a description of bytes that are gone.
    async fn alt_text(&self) -> Option<&str> {
        if self.asset.redacted_at.is_some() {
            return None;
        }
        self.alt_text.as_deref()
    }

    /// NORMAL, or REDACTED once the bytes are removed — the visible mark
    /// the design requires, carried on the contract rather than left to a
    /// failed fetch. The store answers a removed object with a 404, which
    /// reads as a broken image; this field is what lets a client render
    /// the calm "Removed" placeholder instead of a silent gap.
    ///
    /// Never SENSITIVE. Sensitivity is a whole-body state a reader sees as
    /// one blur across media, text and description together, and it is
    /// carried by the parent's `attachmentsStatus` and field statuses —
    /// per-asset sensitivity was ruled against, one image blurring alone
    /// being the UI the product does not want.
    async fn status(&self) -> FieldModerationStatus {
        if self.asset.redacted_at.is_some() {
            FieldModerationStatus::Redacted
        } else {
            FieldModerationStatus::Normal
        }
    }

    async fn options(&self) -> MediaOptions {
        MediaOptions {
            aspect_ratio: self
                .asset
                .options
                .get("aspect_ratio")
                .and_then(|v| v.as_str())
                .map(str::to_string),
            duration_ms: self
                .asset
                .options
                .get("duration_ms")
                .and_then(|v| v.as_i64())
                .and_then(|n| i32::try_from(n).ok()),
        }
    }

    /// The poster this placement is covered by — the still a video shows
    /// before playback, and the frame that stands in wherever autoplay
    /// does not run.
    ///
    /// Resolved from the referencing version's junction row, like
    /// `altText`, so an edit can name a different cover without touching
    /// an immutable clip row. Null unless the placement names one, and
    /// null outside a placement. It is a distinct question from the
    /// gallery's `isCover`, which asks which attachment *leads* a
    /// multi-asset post rather than what covers a single one.
    ///
    /// The poster answers with its own `status`, so a removed cover reads
    /// REDACTED here exactly as it would anywhere else — the mark travels
    /// on the asset rather than being restated by whatever points at it.
    async fn cover_media(
        &self,
        ctx: &Context<'_>,
    ) -> async_graphql::Result<Option<MediaAttachmentType>> {
        let Some(id) = self.cover_media_id else {
            return Ok(None);
        };
        Ok(ctx
            .data::<DataLoader<MediaByIdLoader>>()?
            .load_one(id)
            .await?
            .map(MediaAttachmentType::asset))
    }

    /// True when `coverMedia` is a frame taken from the clip rather than a
    /// still its author chose — the authoring fact the version's manifest
    /// witnessed beside the cover (data-model.md, per-asset map key 4).
    ///
    /// Resolved from the junction row, like `coverMedia`, and only ever
    /// true where the placement names a cover: false on a chosen cover,
    /// on a placement without one, and outside a placement.
    async fn cover_taken(&self) -> bool {
        self.cover_taken
    }

    /// The account that uploaded the asset.
    async fn author(&self, ctx: &Context<'_>) -> async_graphql::Result<Option<User>> {
        author_user(ctx, self.asset.author_id).await
    }

    async fn created_at(&self) -> DateTime<Utc> {
        self.asset.created_at
    }
}

#[cfg(test)]
mod page_tests {
    use super::{
        B64, CursorKey, MAX_PAGE_SIZE, decode_landing_cursor, encode_landing_cursor,
        validate_page_args,
    };
    use base64::Engine as _;
    use uuid::Uuid;

    /// The cursor carries the key of record `(epoch, position)` and the
    /// entry id, and nothing else: a cursor round-trips whole, with or
    /// without the id, and the key orders by position inside an epoch
    /// whatever act time the records carried. A cursor in the earlier
    /// three-component form — `epoch:act time:position[:id]` — is refused
    /// as an invalid cursor, so a client holding one restarts the walk
    /// rather than resuming from a misread key.
    ///
    /// A cursor carries (epoch, position) and an optional id, round-trips whole, and an old act-time cursor is refused.
    /// ´claim:pagination:the-cursor-carries-the-key-of-record´
    #[test]
    fn the_cursor_carries_the_key_of_record() {
        let id = Uuid::from_u128(0x0123_4567_89ab_cdef_0123_4567_89ab_cdef);
        let plain = CursorKey {
            epoch: 7,
            position: 3,
            id: None,
            horizon: None,
        };
        for key in [
            CursorKey {
                id: Some(id),
                ..plain
            },
            plain,
        ] {
            let wire = encode_landing_cursor(key);
            assert_eq!(decode_landing_cursor(&wire).expect("round-trips"), key);
        }
        assert_eq!(
            B64.decode(encode_landing_cursor(plain)).expect("base64"),
            b"7:3"
        );
        let earlier = plain;
        let later = CursorKey {
            position: 4,
            ..plain
        };
        assert!(later.order() > earlier.order());
        for old in [format!("7:900:3:{id}"), "7:900:3".to_string()] {
            let refused = decode_landing_cursor(&B64.encode(old.as_bytes()))
                .expect_err("an act-time cursor is refused");
            assert_eq!(refused.message, "invalid cursor", "{old}");
        }
    }

    /// A listing cursor carries its walk's horizon and round-trips it, with
    /// or without an entry id; a cursor issued before the horizon was
    /// carried still decodes, horizon-less, and a malformed horizon is
    /// refused like any other malformed cursor.
    ///
    /// A listing cursor round-trips its walk's horizon, and a cursor without one still decodes.
    /// ´claim:pagination:a-listing-cursor-carries-its-walks-horizon´
    #[test]
    fn a_listing_cursor_carries_its_walks_horizon() {
        let id = Uuid::from_u128(0x0123_4567_89ab_cdef_0123_4567_89ab_cdef);
        let settling = CursorKey {
            epoch: i64::MAX,
            position: 1_800_000_000_000_000,
            id: Some(id),
            horizon: Some((4, 2)),
        };
        let record = CursorKey {
            epoch: 4,
            position: 1,
            id: None,
            horizon: Some((4, 2)),
        };
        for key in [settling, record] {
            let wire = encode_landing_cursor(key);
            assert_eq!(decode_landing_cursor(&wire).expect("round-trips"), key);
        }
        assert_eq!(
            B64.decode(encode_landing_cursor(record)).expect("base64"),
            b"4:1:-:4:2"
        );
        let before_the_horizon = B64.encode(format!("{}:7:{id}", i64::MAX).as_bytes());
        assert_eq!(
            decode_landing_cursor(&before_the_horizon)
                .expect("an older cursor still decodes")
                .horizon,
            None
        );
        for bad in ["4:1:-:4", "4:1:-:x:2", "4:1:nope:4:2"] {
            let refused = decode_landing_cursor(&B64.encode(bad.as_bytes()))
                .expect_err("a malformed horizon is refused");
            assert_eq!(refused.message, "invalid cursor", "{bad}");
        }
    }

    /// The two connection helpers share this, so a client hitting an
    /// offset list and a client hitting a keyset list are refused the
    /// same input in the same words.
    ///
    /// The page arguments are refused by one rule: over the cap, negative, or mixing the two directions.
    /// ´claim:pagination:one-rule-refuses-the-page-arguments´
    #[test]
    fn the_page_arguments_are_refused_by_one_rule() {
        assert!(validate_page_args(Some(10), None, None, None).is_ok());
        assert!(validate_page_args(None, Some(10), None, Some("c")).is_ok());
        assert!(validate_page_args(None, None, None, None).is_ok());

        assert!(validate_page_args(Some(MAX_PAGE_SIZE + 1), None, None, None).is_err());
        assert!(validate_page_args(None, Some(MAX_PAGE_SIZE + 1), None, None).is_err());
        assert!(validate_page_args(Some(-1), None, None, None).is_err());
        assert!(validate_page_args(None, Some(-1), None, None).is_err());
        assert!(
            validate_page_args(Some(10), None, None, Some("c")).is_err(),
            "first with before mixes the directions"
        );
        assert!(validate_page_args(Some(10), Some(10), None, None).is_err());
        assert!(validate_page_args(None, Some(10), Some("c"), None).is_err());
    }
}

#[cfg(test)]
mod sensitive_tests {
    use super::*;

    /// Every combination of the two marks, so neither direction can be
    /// asserted by accident. The two off-diagonal rows are the ruling:
    /// an author who unmarks a moderated post is still veiled, and a
    /// moderator who finds a self-marked post ordinary is too.
    ///
    /// Either sensitive mark veils and neither clears the other, so an author's unmark cannot lift a moderator's veil and a moderator's clear cannot lift the author's.
    /// ´claim:moderation:either-mark-veils-and-neither-clears-the-other´
    #[test]
    fn either_mark_veils_and_neither_clears_the_other() {
        let marks = |self_mark, moderation| SensitiveMarks {
            self_mark,
            moderation,
        };

        assert!(!marks(false, false).veiled(), "neither mark, no veil");
        assert!(marks(true, false).veiled(), "the author's mark alone");
        assert!(
            marks(false, true).veiled(),
            "a moderator's verdict alone — an author editing to \
             'not sensitive' does not lift it"
        );
        assert!(
            marks(true, true).veiled(),
            "both, and a moderator clearing theirs would still leave \
             the author's"
        );

        for (redacted, self_mark, moderation, expected) in [
            (false, false, false, FieldModerationStatus::Normal),
            (false, true, false, FieldModerationStatus::Sensitive),
            (false, false, true, FieldModerationStatus::Sensitive),
            (false, true, true, FieldModerationStatus::Sensitive),
            (true, false, true, FieldModerationStatus::Redacted),
            (true, true, false, FieldModerationStatus::Redacted),
        ] {
            assert_eq!(
                attachments_status(redacted, marks(self_mark, moderation)),
                expected,
                "redacted={redacted} self={self_mark} moderation={moderation}"
            );
        }
    }

    /// The node-level cache and the body fields read the same OR, so a
    /// client that checks the cheap flag before fetching the body is
    /// never told two different things.
    ///
    /// The node-level status and the body fields read the same OR of the two marks, so the cheap check never disagrees with the body.
    /// ´claim:moderation:the-node-status-and-the-body-agree´
    #[test]
    fn the_node_status_and_the_body_read_one_state() {
        for (self_mark, moderation) in [(true, false), (false, true), (true, true)] {
            let marks = SensitiveMarks {
                self_mark,
                moderation,
            };
            assert_eq!(node_moderation_status(marks), ModerationStatus::Sensitive);
            assert_eq!(
                ModeratedText::veiled(Some("body".into()), false, marks).status,
                FieldModerationStatus::Sensitive,
            );
        }

        let neither = SensitiveMarks {
            self_mark: false,
            moderation: false,
        };
        assert_eq!(node_moderation_status(neither), ModerationStatus::Normal);
        assert_eq!(
            ModeratedText::veiled(Some("body".into()), false, neither).status,
            FieldModerationStatus::Normal,
        );
    }

    /// The author's own mark is what an edit switch reads, and it is not
    /// the veil: a moderated post the author never marked reads
    /// `sensitiveSelfMark: false` while its body reads SENSITIVE. A
    /// switch bound to the veil would show that post as self-marked and
    /// then claim to unmark something it cannot touch.
    ///
    /// The author's own mark is separable from the veil, so a moderated post the author never marked reads an unset switch beside a sensitive body.
    /// ´claim:moderation:the-self-mark-is-separable-from-the-veil´
    #[test]
    fn the_self_mark_is_readable_apart_from_the_veil() {
        let moderated_only = SensitiveMarks {
            self_mark: false,
            moderation: true,
        };
        assert!(moderated_only.veiled(), "the reader sees a veil");
        assert!(
            !moderated_only.self_mark,
            "and the author's own switch is off — the two are not one \
             value read twice"
        );
    }
}
