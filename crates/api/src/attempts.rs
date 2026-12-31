//! ´mod:module:attempts´
//!
//! The attempt rate limit (auth.md "Rate limiting"; api-spec.md "Every
//! operation is charged an attempt first"): every GraphQL root field, and
//! every part a resumable upload sends, spends one unit of its caller's
//! attempt rate limit before it does any work of its own — before a
//! validation read, a password hash, a mail or a call to Layer 1.
//!
//! Every operation belongs to exactly one of three classes, read, check
//! and write ([`CLASSES`]), and each class has its own limit per minute
//! and per hour. A refused attempt costs one unit of this limit and
//! nothing else: the per-act rate limits (the signing rate limit) are
//! still charged last, inside the operation, so a gesture this limit or
//! the gesture's own validation refuses never spends a unit of them.
//! Neither limit is the budget, which names only what an act costs to
//! land on Layer 1.
//!
//! **The key is the signed-in account.** A request without a live session
//! is keyed by its network address only when the deployment says so
//! ([`AnonymousKey::Address`]); the default leaves anonymous callers to the
//! per-IP limits of the auth operations until the production proxy passes
//! on each caller's real address, when the deployment switches it on
//! (`docs/open-questions.md` Q75).
//!
//! **The state is in memory**, governor's keyed GCRA cells (one per key
//! and class, per window): a refusal is decided without touching the
//! database, so a caller past the limit adds no load to the store it is
//! being kept from. The state is per process and starts empty at a
//! restart; the deployment is one api process, and a restart hands each
//! account at most one fresh allowance of a limit sized far above honest
//! use. The limits a person must never get back by waiting for a restart
//! — the signing, mail and auth rate limits — stay in Postgres
//! ([`crate::ratelimit`]).

use std::net::IpAddr;
use std::num::NonZeroU32;
use std::sync::Arc;

use anyhow::Context as _;
use async_graphql::extensions::{
    Extension, ExtensionContext, ExtensionFactory, NextPrepareRequest, NextResolve, ResolveInfo,
};
use async_graphql::{
    ErrorExtensionValues, PathSegment, Request, ServerError, ServerResult, Value, Variables,
};
use governor::clock::{Clock, DefaultClock};
use governor::middleware::NoOpMiddleware;
use governor::state::keyed::DashMapStateStore;
use governor::{Quota, RateLimiter};
use uuid::Uuid;

use crate::auth::Viewer;
use crate::ratelimit::RequestIp;

/// What an operation does, for the attempt rate limit.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum AttemptClass {
    /// Reads state and changes nothing.
    Read,
    /// Tests something the caller holds — a password, a code, a token or
    /// a link — and answers whether it holds.
    Check,
    /// Changes state: a record, a row, a file, a mail, or an act sent to
    /// Layer 1.
    Write,
}

/// The root type an operation hangs off.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Root {
    Query,
    Mutation,
}

/// Every operation of the api schema and its class — the one table the
/// limit reads. `every_schema_operation_has_exactly_one_class` compares it
/// with the exported `schema.graphql` both ways, so an operation added
/// without a class, or a class left behind by a removed operation, fails
/// the build.
pub const CLASSES: &[(Root, &str, AttemptClass)] = {
    use AttemptClass::{Check, Read, Write};
    use Root::{Mutation, Query};
    &[
        (Query, "actor", Read),
        (Query, "appVersions", Read),
        (Query, "askLinkCheck", Check),
        (Query, "borrowedView", Read),
        (Query, "comment", Read),
        (Query, "emailChangeLinkCheck", Check),
        (Query, "feed", Read),
        (Query, "feedRanking", Read),
        (Query, "feedSlice", Read),
        (Query, "feedTrace", Read),
        (Query, "hashtag", Read),
        (Query, "health", Read),
        (Query, "hostPublicKey", Read),
        (Query, "inviteLinkCheck", Check),
        (Query, "legalDocument", Read),
        (Query, "me", Read),
        (Query, "mediaAttachment", Read),
        (Query, "networkParameters", Read),
        (Query, "node", Read),
        (Query, "nodes", Read),
        (Query, "ownPublishedPlacement", Read),
        (Query, "passwordResetLink", Check),
        (Query, "passwordResetLinkCheck", Check),
        (Query, "post", Read),
        (Query, "posts", Read),
        (Query, "record", Read),
        (Query, "records", Read),
        (Query, "referenceCandidates", Read),
        (Query, "search", Read),
        (Query, "stagedWrite", Read),
        (Query, "user", Read),
        (Mutation, "abortMediaUpload", Write),
        (Mutation, "acceptTerms", Write),
        (Mutation, "approveActs", Write),
        (Mutation, "approveApplicants", Write),
        (Mutation, "attachActorKey", Write),
        (Mutation, "beginMediaUpload", Write),
        (Mutation, "cancelAccountDeletion", Write),
        (Mutation, "cancelEmailChange", Write),
        (Mutation, "changeHandle", Write),
        (Mutation, "changePassword", Check),
        (Mutation, "completeMediaUpload", Write),
        (Mutation, "confirmAccountDeletion", Check),
        (Mutation, "confirmEmailChange", Check),
        (Mutation, "confirmPasswordReset", Check),
        (Mutation, "createInviteLink", Write),
        (Mutation, "createKeyBackupChallenge", Write),
        (Mutation, "deleteApplicantAccount", Write),
        (Mutation, "discardDeviceLock", Write),
        (Mutation, "dismissVouchBack", Write),
        (Mutation, "hideActor", Write),
        (Mutation, "issueDeviceLock", Write),
        (Mutation, "logIn", Check),
        (Mutation, "markNotificationRead", Write),
        (Mutation, "markNotificationsSeen", Write),
        (Mutation, "markSeen", Write),
        (Mutation, "prepareComment", Write),
        (Mutation, "prepareCommentEdit", Write),
        (Mutation, "preparePost", Write),
        (Mutation, "preparePostEdit", Write),
        (Mutation, "prepareProfileUpdate", Write),
        (Mutation, "prepareReference", Write),
        (Mutation, "prepareReferenceWithdrawal", Write),
        (Mutation, "prepareSeverance", Write),
        (Mutation, "prepareStance", Write),
        (Mutation, "prepareTag", Write),
        (Mutation, "refreshSession", Check),
        (Mutation, "register", Write),
        (Mutation, "rejectApplication", Write),
        (Mutation, "rejectLinkApplications", Write),
        (Mutation, "releaseDeviceLock", Check),
        (Mutation, "removeBookmark", Write),
        (Mutation, "removeContent", Write),
        (Mutation, "requestAccountDeletion", Write),
        (Mutation, "requestEmailChange", Check),
        (Mutation, "requestPasswordReset", Write),
        (Mutation, "resendEmailChange", Write),
        (Mutation, "resendVerificationEmail", Write),
        (Mutation, "revokeInviteLink", Write),
        (Mutation, "revokeOtherSessions", Write),
        (Mutation, "revokeSession", Write),
        (Mutation, "sendReport", Write),
        (Mutation, "setBookmark", Write),
        (Mutation, "setPreferences", Write),
        (Mutation, "stageApplicant", Write),
        (Mutation, "submitProposals", Write),
        (Mutation, "unhideActor", Write),
        (Mutation, "uploadKeyBackup", Write),
        (Mutation, "uploadMedia", Write),
        (Mutation, "verifyEmail", Check),
        (Mutation, "withdrawActs", Write),
    ]
};

/// The operations charged one unit per entry rather than one per call:
/// the operation, its input argument's list field. Each entry of these
/// lists is its own call to Layer 1 (a seal, an approval) or its own
/// admission, so a call carrying a thousand entries asks the server for a
/// thousand units of work, which a unit per call would price as one.
///
/// `withdrawActs` is one unit per call: its list is held to the longest
/// batch and taken in one transaction, with no call to Layer 1, though it
/// reads each withdrawn write back on its own. Every other list an
/// operation takes is served by one batched statement and priced by the
/// query complexity budget, so those are one unit per call too.
pub const PER_ENTRY: &[(&str, &str)] = &[
    ("approveActs", "approvals"),
    ("approveApplicants", "approvals"),
    ("submitProposals", "proposals"),
];

/// The class of a root field, or None for a name the table does not hold.
/// Introspection's own root fields are reads.
pub fn class_of(root: Root, name: &str) -> Option<AttemptClass> {
    if name.starts_with("__") {
        return Some(AttemptClass::Read);
    }
    CLASSES
        .iter()
        .find(|(r, n, _)| *r == root && *n == name)
        .map(|(_, _, class)| *class)
}

/// Whose attempt a request is.
#[derive(Debug, Clone, PartialEq, Eq, Hash)]
pub enum AttemptKey {
    /// A signed-in caller: the account.
    Account(Uuid),
    /// A caller without a live session, under [`AnonymousKey::Address`].
    Address(IpAddr),
}

/// How a request without a live session is keyed.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum AnonymousKey {
    /// Not charged: the auth operations' own per-IP limits are its only
    /// rate limits.
    Off,
    /// Keyed by the client address `CLIENT_IP_SOURCE` derives.
    Address,
}

/// One class's figures, each a GCRA quota (governor's `Quota::per_minute`
/// and `Quota::per_hour`): up to `per_minute` attempts at once, refilled
/// evenly at `per_minute` a minute, and the same for the hour.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct ClassLimit {
    pub per_minute: NonZeroU32,
    pub per_hour: NonZeroU32,
}

impl ClassLimit {
    const fn new(per_minute: u32, per_hour: u32) -> Self {
        match (NonZeroU32::new(per_minute), NonZeroU32::new(per_hour)) {
            (Some(per_minute), Some(per_hour)) => Self {
                per_minute,
                per_hour,
            },
            _ => panic!("a class limit is positive"),
        }
    }
}

/// The attempt rate limit's figures, env-tunable through
/// `RATE_LIMIT_ATTEMPT_*` (development.md).
///
/// The read and check defaults are about ten times the heaviest honest
/// use counted from the two clients, the write default about three times
/// (the figures and the flows they were counted from are in auth.md
/// "Rate limiting"): a person using the app as fast as it lets them never
/// meets them, and a script repeating one operation does.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct AttemptLimits {
    pub read: ClassLimit,
    pub check: ClassLimit,
    pub write: ClassLimit,
    pub anonymous: AnonymousKey,
}

impl Default for AttemptLimits {
    fn default() -> Self {
        Self {
            read: ClassLimit::new(2_400, 30_000),
            check: ClassLimit::new(60, 200),
            write: ClassLimit::new(300, 5_000),
            anonymous: AnonymousKey::Off,
        }
    }
}

impl AttemptLimits {
    /// Figures no test can trip by accident.
    pub const GENEROUS: Self = Self {
        read: ClassLimit::new(u32::MAX, u32::MAX),
        check: ClassLimit::new(u32::MAX, u32::MAX),
        write: ClassLimit::new(u32::MAX, u32::MAX),
        anonymous: AnonymousKey::Off,
    };

    /// The defaults, with each `RATE_LIMIT_ATTEMPT_*` that is set read
    /// over its figure.
    pub fn from_env() -> anyhow::Result<Self> {
        Self::from_lookup(|var| std::env::var(var).ok())
    }

    /// [`Self::from_env`] over any lookup, so the parse is testable
    /// without touching the process environment.
    pub fn from_lookup(lookup: impl Fn(&str) -> Option<String>) -> anyhow::Result<Self> {
        let mut limits = Self::default();
        for (var, figure) in [
            (
                "RATE_LIMIT_ATTEMPT_READ_PER_MINUTE",
                &mut limits.read.per_minute,
            ),
            (
                "RATE_LIMIT_ATTEMPT_READ_PER_HOUR",
                &mut limits.read.per_hour,
            ),
            (
                "RATE_LIMIT_ATTEMPT_CHECK_PER_MINUTE",
                &mut limits.check.per_minute,
            ),
            (
                "RATE_LIMIT_ATTEMPT_CHECK_PER_HOUR",
                &mut limits.check.per_hour,
            ),
            (
                "RATE_LIMIT_ATTEMPT_WRITE_PER_MINUTE",
                &mut limits.write.per_minute,
            ),
            (
                "RATE_LIMIT_ATTEMPT_WRITE_PER_HOUR",
                &mut limits.write.per_hour,
            ),
        ] {
            if let Some(raw) = lookup(var) {
                *figure = raw
                    .trim()
                    .parse()
                    .with_context(|| format!("{var} must be a positive integer"))?;
            }
        }
        if let Some(raw) = lookup("RATE_LIMIT_ATTEMPT_ANONYMOUS") {
            limits.anonymous = match raw.trim() {
                "off" => AnonymousKey::Off,
                "address" => AnonymousKey::Address,
                other => anyhow::bail!(
                    "RATE_LIMIT_ATTEMPT_ANONYMOUS must be 'off' or 'address', got '{other}'"
                ),
            };
        }
        Ok(limits)
    }

    fn class(&self, class: AttemptClass) -> ClassLimit {
        match class {
            AttemptClass::Read => self.read,
            AttemptClass::Check => self.check,
            AttemptClass::Write => self.write,
        }
    }
}

type Cells<C> = RateLimiter<
    AttemptKey,
    DashMapStateStore<AttemptKey>,
    C,
    NoOpMiddleware<<C as Clock>::Instant>,
>;

/// One class's two windows.
struct ClassCells<C: Clock> {
    minute: Cells<C>,
    hour: Cells<C>,
    limit: ClassLimit,
}

impl<C: Clock + Clone> ClassCells<C> {
    fn new(limit: ClassLimit, clock: &C) -> Self {
        Self {
            minute: RateLimiter::dashmap_with_clock(
                Quota::per_minute(limit.per_minute),
                clock.clone(),
            ),
            hour: RateLimiter::dashmap_with_clock(Quota::per_hour(limit.per_hour), clock.clone()),
            limit,
        }
    }

    /// Spends `units` from the minute window, then from the hour window;
    /// whether both had room. A charge longer than a window's whole limit
    /// spends that whole window instead, so a batch an honest client may
    /// send still passes once the window is full, and a caller sending
    /// such batches gets at most one through per window.
    fn charge(&self, key: &AttemptKey, units: u32) -> bool {
        let spend = |cells: &Cells<C>, cap: NonZeroU32| {
            let n = NonZeroU32::new(units.min(cap.get())).unwrap_or(NonZeroU32::MIN);
            matches!(cells.check_key_n(key, n), Ok(Ok(())))
        };
        spend(&self.minute, self.limit.per_minute) && spend(&self.hour, self.limit.per_hour)
    }

    fn retain_recent(&self) {
        for cells in [&self.minute, &self.hour] {
            cells.retain_recent();
            cells.shrink_to_fit();
        }
    }
}

struct Inner<C: Clock> {
    read: ClassCells<C>,
    check: ClassCells<C>,
    write: ClassCells<C>,
    anonymous: AnonymousKey,
}

/// The attempt rate limit's live state, shared by the GraphQL schema and
/// the upload part route. Cloning shares the state.
pub struct AttemptLimiter<C: Clock = DefaultClock> {
    inner: Arc<Inner<C>>,
}

impl<C: Clock> Clone for AttemptLimiter<C> {
    fn clone(&self) -> Self {
        Self {
            inner: Arc::clone(&self.inner),
        }
    }
}

impl<C: Clock> std::fmt::Debug for AttemptLimiter<C> {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("AttemptLimiter")
            .field("read", &self.inner.read.limit)
            .field("check", &self.inner.check.limit)
            .field("write", &self.inner.write.limit)
            .field("anonymous", &self.inner.anonymous)
            .finish()
    }
}

impl AttemptLimiter {
    /// A limiter on the system clock.
    pub fn new(limits: AttemptLimits) -> Self {
        Self::with_clock(limits, &DefaultClock::default())
    }
}

impl<C: Clock + Clone> AttemptLimiter<C> {
    /// A limiter on the given clock — a fake one in tests.
    pub fn with_clock(limits: AttemptLimits, clock: &C) -> Self {
        Self {
            inner: Arc::new(Inner {
                read: ClassCells::new(limits.class(AttemptClass::Read), clock),
                check: ClassCells::new(limits.class(AttemptClass::Check), clock),
                write: ClassCells::new(limits.class(AttemptClass::Write), clock),
                anonymous: limits.anonymous,
            }),
        }
    }

    fn cells(&self, class: AttemptClass) -> &ClassCells<C> {
        match class {
            AttemptClass::Read => &self.inner.read,
            AttemptClass::Check => &self.inner.check,
            AttemptClass::Write => &self.inner.write,
        }
    }

    /// Spends `units` attempts of `class` for `key`; whether they fit.
    pub fn charge(&self, key: &AttemptKey, class: AttemptClass, units: u32) -> bool {
        self.cells(class).charge(key, units)
    }

    /// The key a request is charged under: its account when it carries a
    /// live session, its address when anonymous callers are keyed so, and
    /// none — not charged — otherwise.
    pub fn key_for(&self, viewer: Option<&Viewer>, ip: Option<IpAddr>) -> Option<AttemptKey> {
        match (viewer, self.inner.anonymous, ip) {
            (Some(viewer), _, _) => Some(AttemptKey::Account(viewer.user_id)),
            (None, AnonymousKey::Address, Some(ip)) => Some(AttemptKey::Address(ip)),
            (None, _, _) => None,
        }
    }

    /// Drops every cell indistinguishable from a fresh one, so the state
    /// holds only keys seen within their windows.
    pub fn retain_recent(&self) {
        for class in [AttemptClass::Read, AttemptClass::Check, AttemptClass::Write] {
            self.cells(class).retain_recent();
        }
    }
}

/// The periodic sweep of idle cells — the in-memory twin of the throttle
/// rows' GC ([`crate::ratelimit::gc_loop`]).
pub async fn gc_loop(limiter: AttemptLimiter, interval_secs: u64) {
    let mut ticker = tokio::time::interval(std::time::Duration::from_secs(interval_secs));
    ticker.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Delay);
    loop {
        ticker.tick().await;
        limiter.retain_recent();
    }
}

/// The message every attempt refusal carries — the one every other rate
/// limit refusal carries.
pub const REFUSAL_MESSAGE: &str = "rate limited; retry later";

/// The variables of a request that may carry a per-entry operation, kept
/// for the resolve hook, which sees the document but not the variables.
struct EntryVariables(Variables);

/// The schema extension that charges every root field (async-graphql's
/// documented extension mechanism; its `resolve` hook runs before each
/// field's resolver, aliases included, and root fields are the ones whose
/// path has no parent).
pub struct AttemptRateLimit(pub AttemptLimiter);

impl ExtensionFactory for AttemptRateLimit {
    fn create(&self) -> Arc<dyn Extension> {
        Arc::new(AttemptCharge(self.0.clone()))
    }
}

struct AttemptCharge(AttemptLimiter);

#[async_graphql::async_trait::async_trait]
impl Extension for AttemptCharge {
    async fn prepare_request(
        &self,
        ctx: &ExtensionContext<'_>,
        mut request: Request,
        next: NextPrepareRequest<'_>,
    ) -> ServerResult<Request> {
        if PER_ENTRY
            .iter()
            .any(|(operation, _)| request.query.contains(operation))
        {
            let variables = request.variables.clone();
            request.data.insert(EntryVariables(variables));
        }
        next.run(ctx, request).await
    }

    async fn resolve(
        &self,
        ctx: &ExtensionContext<'_>,
        info: ResolveInfo<'_>,
        next: NextResolve<'_>,
    ) -> ServerResult<Option<Value>> {
        if info.path_node.parent.is_none() {
            let viewer = ctx.data_opt::<Option<Viewer>>().and_then(Option::as_ref);
            let ip = ctx.data_opt::<RequestIp>().map(|RequestIp(ip)| *ip);
            if let Some(key) = self.0.key_for(viewer, ip) {
                let root = if info.parent_type == "Mutation" {
                    Root::Mutation
                } else {
                    Root::Query
                };
                let class = class_of(root, info.name).unwrap_or_else(|| {
                    tracing::error!(
                        field = info.name,
                        "a root field has no attempt class; charged as a write"
                    );
                    AttemptClass::Write
                });
                let units = entry_units(ctx, &info);
                let prepaid = info.name == "uploadMedia"
                    && ctx
                        .data_opt::<crate::UploadDoorCharges>()
                        .is_some_and(crate::UploadDoorCharges::take_attempt);
                if !prepaid && !self.0.charge(&key, class, units) {
                    return Err(refusal(info.alias.unwrap_or(info.name)));
                }
            }
        }
        next.run(ctx, info).await
    }
}

/// How many units a root field spends: its entry count for a per-entry
/// operation, one otherwise — and one whenever the count cannot be read,
/// which validation has already made impossible for a list it admitted.
fn entry_units(ctx: &ExtensionContext<'_>, info: &ResolveInfo<'_>) -> u32 {
    let Some((_, list)) = PER_ENTRY.iter().find(|(op, _)| *op == info.name) else {
        return 1;
    };
    let empty = Variables::default();
    let variables = ctx
        .data_opt::<EntryVariables>()
        .map_or(&empty, |EntryVariables(v)| v);
    let Some(input) = info.field.get_argument("input") else {
        return 1;
    };
    let Ok(input) = input
        .node
        .clone()
        .into_const_with(|name| variables.get(&name).cloned().ok_or(()))
    else {
        return 1;
    };
    match input {
        Value::Object(fields) => match fields.get(*list) {
            Some(Value::List(entries)) => u32::try_from(entries.len()).unwrap_or(u32::MAX).max(1),
            _ => 1,
        },
        _ => 1,
    }
}

/// The refusal of a root field past its class's limit: the in-band
/// `RATE_LIMITED` every rate limit answers, on the field's own path.
fn refusal(response_key: &str) -> ServerError {
    let mut error = ServerError::new(REFUSAL_MESSAGE, None);
    error.path = vec![PathSegment::Field(response_key.to_owned())];
    let mut extensions = ErrorExtensionValues::default();
    extensions.set("code", "RATE_LIMITED");
    error.extensions = Some(extensions);
    error
}

#[cfg(test)]
mod tests {
    use std::collections::BTreeSet;
    use std::time::Duration;

    use async_graphql::parser::types::{TypeKind, TypeSystemDefinition};
    use governor::clock::FakeRelativeClock;

    use super::*;

    fn small(per_minute: u32, per_hour: u32) -> AttemptLimits {
        let class = ClassLimit::new(per_minute, per_hour);
        AttemptLimits {
            read: class,
            check: class,
            write: class,
            anonymous: AnonymousKey::Off,
        }
    }

    fn account() -> AttemptKey {
        AttemptKey::Account(Uuid::new_v4())
    }

    /// Every root field of the exported schema has exactly one class, and
    /// the table names no operation the schema does not have.
    ///
    /// Every operation of the api schema is assigned exactly one attempt class, in one table checked against the exported schema.
    /// ´claim:attempts:every-operation-has-one-class´
    #[test]
    fn every_schema_operation_has_exactly_one_class() {
        let sdl = std::fs::read_to_string(
            std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../../schema.graphql"),
        )
        .expect("schema.graphql is committed");
        let document = async_graphql::parser::parse_schema(&sdl).expect("the SDL parses");
        let mut schema_fields = BTreeSet::new();
        for definition in &document.definitions {
            let TypeSystemDefinition::Type(ty) = definition else {
                continue;
            };
            let root = match ty.node.name.node.as_str() {
                "Query" => Root::Query,
                "Mutation" => Root::Mutation,
                _ => continue,
            };
            let TypeKind::Object(object) = &ty.node.kind else {
                continue;
            };
            for field in &object.fields {
                schema_fields.insert((root as u8, field.node.name.node.to_string()));
            }
        }
        let mut table = BTreeSet::new();
        for (root, name, _) in CLASSES {
            assert!(
                table.insert((*root as u8, (*name).to_owned())),
                "{name} is classed twice"
            );
        }
        let unclassed: Vec<_> = schema_fields.difference(&table).collect();
        let stale: Vec<_> = table.difference(&schema_fields).collect();
        assert!(
            unclassed.is_empty(),
            "operations without a class: {unclassed:?}"
        );
        assert!(stale.is_empty(), "classes for no operation: {stale:?}");
        for (operation, _) in PER_ENTRY {
            assert_eq!(
                class_of(Root::Mutation, operation),
                Some(AttemptClass::Write)
            );
        }
    }

    /// A class refuses past its minute limit, and the refusal leaves the
    /// other classes and other accounts untouched.
    ///
    /// Each class refuses past its own limit per account, independently of the other classes and accounts.
    /// ´claim:attempts:a-class-refuses-past-its-limit´
    #[test]
    fn a_class_refuses_past_its_minute_limit_alone() {
        let clock = FakeRelativeClock::default();
        let limiter = AttemptLimiter::with_clock(small(3, 100), &clock);
        let me = account();
        for _ in 0..3 {
            assert!(limiter.charge(&me, AttemptClass::Write, 1));
        }
        assert!(!limiter.charge(&me, AttemptClass::Write, 1));
        assert!(limiter.charge(&me, AttemptClass::Read, 1));
        assert!(limiter.charge(&me, AttemptClass::Check, 1));
        assert!(limiter.charge(&account(), AttemptClass::Write, 1));
        clock.advance(Duration::from_secs(20));
        assert!(
            limiter.charge(&me, AttemptClass::Write, 1),
            "a third of a minute frees one"
        );
    }

    /// The hour window binds a caller the minute window lets through.
    ///
    /// The hour window binds a caller that stays under the minute window.
    /// ´claim:attempts:the-hour-window-binds-a-steady-caller´
    #[test]
    fn the_hour_window_binds_a_steady_caller() {
        let clock = FakeRelativeClock::default();
        let limiter = AttemptLimiter::with_clock(small(10, 12), &clock);
        let me = account();
        for _ in 0..10 {
            assert!(limiter.charge(&me, AttemptClass::Read, 1));
        }
        clock.advance(Duration::from_secs(60));
        assert!(limiter.charge(&me, AttemptClass::Read, 1));
        assert!(limiter.charge(&me, AttemptClass::Read, 1));
        assert!(!limiter.charge(&me, AttemptClass::Read, 1));
    }

    /// A batch longer than a window spends the whole window and passes
    /// only when the window is full; a shorter one spends one unit per
    /// entry.
    ///
    /// A per-entry charge longer than a window spends the whole window, so one such batch passes per window.
    /// ´claim:attempts:a-batch-past-the-window-spends-it-whole´
    #[test]
    fn a_batch_longer_than_the_window_spends_it_whole() {
        let clock = FakeRelativeClock::default();
        let limiter = AttemptLimiter::with_clock(small(10, 1_000), &clock);
        let me = account();
        assert!(limiter.charge(&me, AttemptClass::Write, 4));
        assert!(
            !limiter.charge(&me, AttemptClass::Write, 50),
            "six left, not ten"
        );
        clock.advance(Duration::from_secs(60));
        assert!(limiter.charge(&me, AttemptClass::Write, 50));
        assert!(!limiter.charge(&me, AttemptClass::Write, 1));
    }

    /// Without a session nothing is charged unless the deployment keys
    /// anonymous callers by address.
    ///
    /// An anonymous caller is charged only when the deployment keys anonymous callers by address.
    /// ´claim:attempts:anonymous-is-keyed-only-when-switched-on´
    #[test]
    fn an_anonymous_caller_is_keyed_only_when_switched_on() {
        let ip: IpAddr = [192, 0, 2, 7].into();
        let viewer = Viewer {
            user_id: Uuid::new_v4(),
            session_id: Uuid::new_v4(),
        };
        let off = AttemptLimiter::new(AttemptLimits::default());
        assert_eq!(off.key_for(None, Some(ip)), None);
        assert_eq!(
            off.key_for(Some(&viewer), Some(ip)),
            Some(AttemptKey::Account(viewer.user_id))
        );
        let on = AttemptLimiter::new(AttemptLimits {
            anonymous: AnonymousKey::Address,
            ..AttemptLimits::default()
        });
        assert_eq!(on.key_for(None, Some(ip)), Some(AttemptKey::Address(ip)));
        assert_eq!(
            on.key_for(Some(&viewer), Some(ip)),
            Some(AttemptKey::Account(viewer.user_id))
        );
    }

    /// The env figures read over the defaults; a zero, a word or an
    /// unknown anonymous key refuses to start.
    ///
    /// The attempt limits read their figures from RATE_LIMIT_ATTEMPT_* over the defaults and refuse a zero or a malformed value.
    /// ´claim:attempts:figures-read-from-env´
    #[test]
    fn the_env_figures_read_over_the_defaults() {
        let read = |pairs: &'static [(&'static str, &'static str)]| {
            AttemptLimits::from_lookup(|var| {
                pairs
                    .iter()
                    .find(|(k, _)| *k == var)
                    .map(|(_, v)| (*v).to_owned())
            })
        };
        assert_eq!(read(&[]).expect("defaults"), AttemptLimits::default());
        let set = read(&[
            ("RATE_LIMIT_ATTEMPT_WRITE_PER_MINUTE", "7"),
            ("RATE_LIMIT_ATTEMPT_ANONYMOUS", "address"),
        ])
        .expect("set");
        assert_eq!(set.write.per_minute.get(), 7);
        assert_eq!(set.anonymous, AnonymousKey::Address);
        assert!(read(&[("RATE_LIMIT_ATTEMPT_READ_PER_HOUR", "0")]).is_err());
        assert!(read(&[("RATE_LIMIT_ATTEMPT_CHECK_PER_MINUTE", "many")]).is_err());
        assert!(read(&[("RATE_LIMIT_ATTEMPT_ANONYMOUS", "socket")]).is_err());
    }

    /// The sweep keeps a key still inside its window and drops one whose
    /// cells are as good as fresh.
    ///
    /// The sweep drops only cells indistinguishable from fresh ones.
    /// ´claim:attempts:the-sweep-drops-only-fresh-cells´
    #[test]
    fn the_sweep_drops_only_fresh_cells() {
        let clock = FakeRelativeClock::default();
        let limiter = AttemptLimiter::with_clock(small(10, 100), &clock);
        let me = account();
        assert!(limiter.charge(&me, AttemptClass::Read, 10));
        limiter.retain_recent();
        assert_eq!(limiter.inner.read.minute.len(), 1);
        clock.advance(Duration::from_secs(3_601));
        limiter.retain_recent();
        assert_eq!(limiter.inner.read.minute.len(), 0);
        assert_eq!(limiter.inner.read.hour.len(), 0);
    }
}
