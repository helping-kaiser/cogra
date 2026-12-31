//! ´mod:module:prepare´
//!
//! Prepare — step 1 of the write path (substrate.md §6; architecture.md
//! "The write path"): validate the gesture, pre-check L1's write rule,
//! assemble the canonical proposal, and store it as a staged write for
//! the device to sign.
//!
//! This is L2 orchestration in front of the seam: nothing here touches
//! the substrate except the reads the pre-check estimates from.

use std::sync::Arc;

use common::l1::census::Family;
use common::l1::handshake::{AccountBalance, Micro, Proposal, StructuralBody, canonical_dep_list};
use common::l1::identifier::{ActId, NodeId};
use postgres_store::staged;
use postgres_store::{PgPool, hashtag as hashtag_store, mirror};
use sqlx::{Postgres, Transaction};
use uuid::Uuid;

use crate::l1::{BoundaryError, L1Boundary};
use crate::nodes::{self, AddressError};
use crate::ratelimit::{self, SigningClass, SigningRateLimit};

#[derive(Debug, thiserror::Error)]
pub enum PrepareError {
    /// The gesture is not a well-formed act of its family — the same
    /// formation surface the host would refuse, checked before anything
    /// is staged.
    #[error("formation: {0}")]
    Formation(String),
    /// The write-rule pre-check failed — a normal, visible account state,
    /// never an auth fault (architecture.md "Write eligibility").
    #[error("write rule: balance {balance} is below the act price {theta}")]
    WriteRule { balance: Micro, theta: Micro },
    /// The same rule, priced over a whole batch before any of it is
    /// staged (D19).
    #[error(
        "write rule: balance {balance} cannot carry this batch — {acts} acts at the act price {theta}"
    )]
    BatchWriteRule {
        balance: Micro,
        theta: Micro,
        acts: usize,
    },
    /// The account's signing rate limit cannot carry the batch — the third
    /// write-rule refusal, the same surface as solvency (api-spec.md
    /// "Conventions" — the signing rate limit). The author acts on it by
    /// waiting.
    #[error("write rule: the signing rate limit cannot carry this batch right now")]
    SigningRateLimit,
    /// A chained edit met another of its author's toward the same node
    /// still in flight on the staging transaction ([`prepare_chained`]).
    /// Each caller answers it with the refusal its own early guard gives.
    #[error("an edit of this node is already in flight")]
    EditInFlight,
    #[error(transparent)]
    Boundary(#[from] BoundaryError),
    #[error(transparent)]
    Staged(#[from] staged::StagedError),
    /// Shared, because an applicant's carried staging reads the mirror
    /// before it may answer the failure ([`Carrying`]).
    #[error(transparent)]
    Mirror(Arc<mirror::MirrorError>),
    #[error(transparent)]
    Storage(#[from] sqlx::Error),
}

impl From<mirror::MirrorError> for PrepareError {
    fn from(e: mirror::MirrorError) -> Self {
        Self::Mirror(Arc::new(e))
    }
}

/// A gesture's target: a named node, or the mint of the gesture's own
/// act — the genesis shape (nodes.md §1: an act of a mint-capable
/// family whose target equals the mint of its own identifier is the
/// genesis act). Own-mint targets resolve after prepare allocates the
/// sequence value, because the act identifier contains it.
#[derive(Debug, Clone)]
pub enum Target {
    Node(NodeId),
    OwnMint,
}

/// One gesture to prepare: the author-asserted fields of the canonical
/// proposal, minus the sequence value prepare allocates.
#[derive(Debug, Clone)]
pub struct Gesture {
    /// The author's address atom.
    pub author: String,
    pub family: Family,
    /// Middle node for hyper-edge families; None for binary.
    pub middle: Option<NodeId>,
    pub target: Target,
    pub p_d: f64,
    pub p_i: f64,
    pub settlement_ref: Option<ActId>,
    pub license: Option<String>,
    pub asserted_parents: Vec<ActId>,
    pub deps: Vec<ActId>,
    /// Payload bytes — canonical empty is the zero-length string.
    pub payload: Vec<u8>,
    /// The L2 node this gesture mints or edits, when it carries one.
    /// Recorded on the staged row so the write owns its pending display
    /// rows: expiry discards them, confirm lands them.
    pub node: Option<Uuid>,
}

/// The boundary as an applicant's carried staging sees it (auth.md
/// "Application"; seam 099 ruling 73). An act carried with an application
/// is not priced when it is staged — the applicant may hold no funds yet,
/// and the act cannot become orderable before the landing, whose batch it
/// joins — so the write rule's balance read answers "no constraint" here
/// and only here: the largest amount the ledger can hold, which only a
/// price the integers cannot represent exceeds. Every other read, the
/// per-act formation checks, and the signing rate limit the staging spends
/// are the real ones.
///
/// What a prepare estimates from is read once, by [`Carrying::estimate`],
/// before the account lock's transaction opens: the stand-in answers these
/// reads from the server's own pool, and a staging that holds a connection
/// must not wait for another. The lock protects none of them. A read that
/// failed answers its failure where the prepare asks for it, so the refusals
/// under the lock keep their place before it.
pub(crate) struct Carrying<'a, B> {
    boundary: &'a B,
    theta: Result<Micro, BoundaryError>,
    balance: Result<AccountBalance, BoundaryError>,
    max_payload: Result<usize, BoundaryError>,
    prepared_epoch: Result<i64, Arc<mirror::MirrorError>>,
}

impl<'a, B: L1Boundary> Carrying<'a, B> {
    /// Reads the estimates for `account`'s carried staging. It never fails
    /// itself; the failures are kept.
    ///
    /// The balance is asked for the address the account has now. An account
    /// that has none, or whose address cannot be read, has no balance to
    /// ask for: the staging reads the address again under the lock and
    /// answers for it there, and a key attached in between changes nothing
    /// here, since the amount never constrains a carried act.
    pub(crate) async fn estimate(boundary: &'a B, pool: &PgPool, account: Uuid) -> Self {
        let balance = match nodes::address_of(pool, account).await {
            Ok(Some(address)) => boundary.balance(&address).await,
            Ok(None) | Err(_) => Ok(AccountBalance {
                address: String::new(),
                burned_total: Micro::ZERO,
                balance: Micro::ZERO,
                action_count: 0,
            }),
        };
        Self {
            theta: boundary.current_theta().await,
            balance,
            max_payload: boundary.max_payload_bytes().await,
            prepared_epoch: mirror::last_ingested_epoch(pool).await.map_err(Arc::new),
            boundary,
        }
    }

    /// The last epoch the mirror held when the estimates were read.
    pub(crate) fn prepared_epoch(&self) -> &Result<i64, Arc<mirror::MirrorError>> {
        &self.prepared_epoch
    }
}

impl<B: L1Boundary> L1Boundary for Carrying<'_, B> {
    async fn seal(
        &self,
        submission: common::l1::proposal::Submission,
    ) -> Result<common::l1::proposal::SealedAct, BoundaryError> {
        self.boundary.seal(submission).await
    }

    async fn approve(
        &self,
        witness: common::l1::handshake::ApprovalWitness,
    ) -> Result<(), BoundaryError> {
        self.boundary.approve(witness).await
    }

    async fn epochs_since(
        &self,
        after: i64,
    ) -> Result<Vec<common::l1::handshake::EpochPackage>, BoundaryError> {
        self.boundary.epochs_since(after).await
    }

    async fn balance(&self, address: &str) -> Result<AccountBalance, BoundaryError> {
        let published = self.balance.clone()?;
        Ok(AccountBalance {
            address: address.to_string(),
            balance: Micro::MAX,
            ..published
        })
    }

    async fn host_public_key(&self) -> Result<Vec<u8>, BoundaryError> {
        self.boundary.host_public_key().await
    }

    async fn current_theta(&self) -> Result<Micro, BoundaryError> {
        self.theta.clone()
    }

    async fn max_payload_bytes(&self) -> Result<usize, BoundaryError> {
        self.max_payload.clone()
    }

    async fn request_admission_burn(
        &self,
        address: &str,
        amount_micro: i64,
        key: Uuid,
    ) -> Result<common::l1::handshake::BurnTicket, BoundaryError> {
        self.boundary
            .request_admission_burn(address, amount_micro, key)
            .await
    }

    async fn burn_settlement(
        &self,
        ticket: &common::l1::handshake::BurnTicket,
    ) -> Result<common::l1::handshake::BurnSettlement, BoundaryError> {
        self.boundary.burn_settlement(ticket).await
    }

    async fn drop_carriage(&self, act_ids: &[String]) -> Result<u64, BoundaryError> {
        self.boundary.drop_carriage(act_ids).await
    }
}

/// A prepared staged write: the handle for the whole handshake plus the
/// exact proposal the device recomputes and pre-signs.
#[derive(Debug, Clone)]
pub struct Prepared {
    pub id: Uuid,
    pub proposal: Proposal,
    /// The GC bound the staged write lives under (api-spec.md
    /// `PreparedWrite.gcAfterEpochs`).
    pub gc_after_epochs: i64,
}

/// What every member-facing prepare entry point stages under: the GC
/// bound its staged writes report, and the signing rate limit its batch
/// spends from.
#[derive(Debug, Clone, Copy)]
pub struct Staging {
    /// The staged-write GC bound (api-spec.md
    /// `PreparedWrite.gcAfterEpochs`).
    pub gc_after_epochs: i64,
    pub rate_limit: SigningRateLimit,
}

impl Staging {
    /// Staging with a rate limit no test can trip by accident — for rigs
    /// exercising other surfaces.
    pub const fn unlimited(gc_after_epochs: i64) -> Self {
        Self {
            gc_after_epochs,
            rate_limit: SigningRateLimit::UNLIMITED,
        }
    }
}

/// Where a prepare writes. A member's acts each commit a transaction of
/// their own. An applicant's carried staging writes every act of its
/// gesture into the one transaction that holds the account lock
/// (`onboarding::CarryLock`), which also carries them: no other call sees
/// a write of it uncarried, and a failure leaves none behind.
///
/// A held staging has no pool at all: what it reads and charges runs on its
/// own transaction, and what it estimates from was read before that opened
/// ([`Carrying`]). While it holds one connection of the pool it can never
/// wait for a second, which the calls waiting behind its lock may be holding.
pub struct StageOn<'a>(Place<'a>);

enum Place<'a> {
    Each(&'a PgPool),
    Held {
        tx: &'a mut Transaction<'static, Postgres>,
        prepared_epoch: &'a Result<i64, Arc<mirror::MirrorError>>,
    },
}

impl<'a> StageOn<'a> {
    /// Each act in a transaction of its own.
    pub(crate) fn each(pool: &'a PgPool) -> Self {
        Self(Place::Each(pool))
    }

    /// Every act in the caller's transaction, which the caller commits.
    /// The acts are staged under `prepared_epoch`, read before it opened.
    pub(crate) fn held(
        tx: &'a mut Transaction<'static, Postgres>,
        prepared_epoch: &'a Result<i64, Arc<mirror::MirrorError>>,
    ) -> Self {
        Self(Place::Held { tx, prepared_epoch })
    }

    /// The author's address ([`nodes::required_address`]).
    pub(crate) async fn required_address(&mut self, actor: Uuid) -> Result<String, AddressError> {
        match &mut self.0 {
            Place::Each(pool) => nodes::required_address(*pool, actor).await,
            Place::Held { tx, .. } => nodes::required_address(&mut ***tx, actor).await,
        }
    }

    /// Spends the batch from the account's signing rate limit. A held
    /// staging's charge is part of its transaction, so a staging that fails
    /// afterwards gives it back; a member's stands once it is made.
    async fn spend_signing(
        &mut self,
        limits: &SigningRateLimit,
        account: Uuid,
        acts: &[(SigningClass, usize)],
    ) -> Result<bool, sqlx::Error> {
        match &mut self.0 {
            Place::Each(pool) => ratelimit::spend_signing(pool, limits, account, acts).await,
            Place::Held { tx, .. } => ratelimit::spend_signing_on(tx, limits, account, acts).await,
        }
    }

    /// The last ingested epoch, which a staged write records.
    async fn prepared_epoch(&mut self) -> Result<i64, PrepareError> {
        match &mut self.0 {
            Place::Each(pool) => Ok(mirror::last_ingested_epoch(pool).await?),
            Place::Held { prepared_epoch, .. } => {
                (*prepared_epoch).clone().map_err(PrepareError::Mirror)
            }
        }
    }

    /// Writes the registry rows of a batch's topics in name order, when the
    /// batch shares one transaction. A name another open transaction has
    /// just written is waited for, so two batches declaring the same new
    /// names in different orders would otherwise wait on each other. Acts
    /// that commit one by one hold one name at a time and need no order.
    pub(crate) async fn name_topics(&mut self, mut names: Vec<&str>) -> Result<(), PrepareError> {
        if let Place::Held { tx, .. } = &mut self.0 {
            names.sort_unstable();
            for name in names {
                hashtag_store::upsert(tx, name).await?;
            }
        }
        Ok(())
    }
}

/// The write-rule pre-check of a whole gesture, before a single act of it
/// is staged: the batch's solvency (D19), then the account's signing
/// rate limit (api-spec.md "Conventions" — the signing rate limit).
///
/// The rate limit is asked the way solvency is: of the whole batch, up front,
/// so a batch the rate limit would cut is refused entire and the author never
/// holds half a gesture. Callers run this last, after the gesture's own
/// validation, so a gesture refused for anything else spends nothing of it —
/// and a batch the rate limit refuses spends nothing either. The attempt
/// rate limit is the one charged before the gesture ([`crate::attempts`]).
///
/// `acts` lists the gesture's staged acts per signing class; their sum is
/// the count solvency prices.
///
/// Only prepare spends. The handshake legs (`submitProposals`,
/// `approveActs`) never consult the rate limit: they run after the pre-sign,
/// and a transient limit there would drop an act the author already
/// signed.
pub async fn check_write_rule<B: L1Boundary>(
    boundary: &B,
    pool: &PgPool,
    staging: &Staging,
    account: Uuid,
    author: &str,
    acts: &[(SigningClass, usize)],
) -> Result<(), PrepareError> {
    let on = &mut StageOn::each(pool);
    check_write_rule_on(boundary, on, staging, account, author, acts).await
}

/// [`check_write_rule`] where the caller says which transaction the charge
/// joins.
pub(crate) async fn check_write_rule_on<B: L1Boundary>(
    boundary: &B,
    on: &mut StageOn<'_>,
    staging: &Staging,
    account: Uuid,
    author: &str,
    acts: &[(SigningClass, usize)],
) -> Result<(), PrepareError> {
    check_batch_solvency(boundary, author, acts.iter().map(|(_, n)| n).sum()).await?;
    if on.spend_signing(&staging.rate_limit, account, acts).await? {
        Ok(())
    } else {
        Err(PrepareError::SigningRateLimit)
    }
}

/// Prices a whole batch against the author's balance before a single act
/// of it is staged (D19, closing open-questions.md Q43).
///
/// Staging reserves nothing and a member's every act commits its own
/// transaction ([`StageOn`]), so without this a batch of
/// `1 + tags + references` acts can stage part of itself and refuse the
/// rest — leaving the author with some of the gesture they authored and no
/// way to tell which half. The author reads a creation batch as one
/// gesture, so it is priced as one: either the balance carries the whole
/// thing or nothing is staged.
///
/// **Best-effort, never a reservation** — exactly like the per-act W1
/// check it generalizes. The balance is read once here from the last
/// published values, and nothing holds it: a balance can still move
/// between this check and the acts landing, and a batch that passes here
/// can still take a per-act refusal later. What this buys is that the
/// *common* failure — an author who plainly cannot afford 21 acts — is
/// refused whole and up front rather than discovered halfway through.
pub async fn check_batch_solvency<B: L1Boundary>(
    boundary: &B,
    author: &str,
    acts: usize,
) -> Result<(), PrepareError> {
    if acts == 0 {
        return Ok(());
    }
    let theta = boundary.current_theta().await?;
    let balance = boundary.balance(author).await?;
    if affordable(balance.balance, theta, acts) {
        Ok(())
    } else {
        Err(PrepareError::BatchWriteRule {
            balance: balance.balance,
            theta,
            acts,
        })
    }
}

/// The write rule itself (architecture.md "Write eligibility"): a
/// balance carries `acts` acts when it is at least their price.
///
/// One act is the same question with `acts = 1`, so the per-act
/// pre-check and the batch pre-check cannot disagree about the
/// boundary case — a balance exactly equal to the price writes.
///
/// Decided on the ledger's integers, the way the close debits θ act by
/// act (layer1-interface.md §13.2). A price the integers cannot hold
/// exceeds every balance the ledger can, so it does not carry.
fn affordable(balance: Micro, theta: Micro, acts: usize) -> bool {
    theta.times(acts).is_some_and(|price| balance >= price)
}

/// Prepares one gesture: formation checks, the write-rule pre-check, seq
/// allocation, and the staged insert — the staged write comes back in
/// `awaiting_pre_sign` for the device to sign.
///
/// Everything checkable is checked here rather than left to the seal,
/// because a gesture the host refuses has already left a staged row
/// behind for the GC. Formation runs against the same census surface the
/// host enforces (`common::l1::census`), and the payload against the
/// published envelope bound (architecture.md "The write path" step 1).
/// The endpoint check is the one exception to that order: it runs after
/// the target resolves, since an own-mint target needs the allocated
/// sequence value first — a value the counter yields from zero upward, so
/// the clamp before the unsigned cast is a formality. The self-dependency
/// check waits on the same value; the dependency list then enters the
/// proposal in canonical order (`common::l1::handshake::canonical_dep_list`),
/// fixed here, before the device ever sees it to pre-sign.
///
/// The two-gate write rule is an L2 estimate from the last published
/// values (substrate.md §6). W1 — solvency — is real under the stand-in's
/// number-honoring money; W2a and W2b pass trivially until the real
/// substrate brings real stamps, and this is their call site (roadmap.md
/// "The stand-in and the swap").
///
/// A gesture that points at a `name(s)` also writes the naming-service
/// row, in the same transaction that stages the act: a Type exists as
/// soon as an accepted record references its name (hashtag.md §2; D5).
/// That write is family-blind on purpose — a Tag's terminal leg, an
/// Affinity's follow, whichever record names it puts the name into
/// CoGra's index. Reads never write, which is what keeps a vacuously
/// anchored Type resolvable without a row at all.
pub async fn prepare<B: L1Boundary>(
    boundary: &B,
    pool: &PgPool,
    gc_after_epochs: i64,
    actor_id: Uuid,
    gesture: Gesture,
) -> Result<Prepared, PrepareError> {
    prepare_under(
        boundary,
        &mut StageOn::each(pool),
        gc_after_epochs,
        actor_id,
        gesture,
        Solvency::PublishedBalance,
        Chain::Unguarded,
    )
    .await
}

/// [`prepare`] where the caller says which transaction the write joins.
pub(crate) async fn prepare_on<B: L1Boundary>(
    boundary: &B,
    on: &mut StageOn<'_>,
    gc_after_epochs: i64,
    actor_id: Uuid,
    gesture: Gesture,
) -> Result<Prepared, PrepareError> {
    prepare_under(
        boundary,
        on,
        gc_after_epochs,
        actor_id,
        gesture,
        Solvency::PublishedBalance,
        Chain::Unguarded,
    )
    .await
}

/// Prepares a chained edit — a Post or Comment edit, a profile update —
/// with the edit-serialization guard inside the staging transaction
/// (substrate.md §9: CoGra serializes edits per (node, author), so its
/// own clients never author a branch). The guard runs after the sequence
/// allocation has taken the author's counter row, so a second prepare by
/// the author meets it only once this one has committed or rolled back
/// (`staged::chained_edit_in_flight`): an unsigned predecessor is
/// superseded, a signed one refuses as [`PrepareError::EditInFlight`].
///
/// The callers keep their early guard on the pool as well. It answers a
/// sequential second edit before the gallery, write-rule and payload
/// work, in the order the prepare surface always has; this one closes
/// the window between that read and the write.
pub async fn prepare_chained<B: L1Boundary>(
    boundary: &B,
    pool: &PgPool,
    gc_after_epochs: i64,
    actor_id: Uuid,
    gesture: Gesture,
) -> Result<Prepared, PrepareError> {
    prepare_under(
        boundary,
        &mut StageOn::each(pool),
        gc_after_epochs,
        actor_id,
        gesture,
        Solvency::PublishedBalance,
        Chain::Serialized,
    )
    .await
}

/// Whether a prepare runs the edit-serialization guard on its staging
/// transaction.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Chain {
    /// Every act but a chained edit.
    Unguarded,
    /// A chained edit: one in flight per (node, author).
    Serialized,
}

/// Where a prepare's W1 estimate comes from.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Solvency {
    /// The published B_i read — every act but one.
    PublishedBalance,
    /// The caller holds a live admission funding row for the author: the
    /// unchained admission Registration, whose solvency source is the burn
    /// that row requested, not a balance that may not show it yet.
    AdmissionFunded,
}

/// Prepares the unchained admission Registration, whose W1 pre-check is
/// its address's funding row rather than the B_i read (auth.md
/// "Funding"). Under a realization that settles a burn after a delay, the
/// published balance reads zero until the burn pins, so the B_i read would
/// refuse the very act the burn exists to fund — surfacing as the
/// voucher's write-rule refusal. The funding row is an honest L2 estimate
/// instead: θ is far below the admission burn, and the relay holds the
/// Registration's approval leg until the burn settles, so the act is never
/// orderable before its author can pay for it.
///
/// The caller must hold that row, live — claimed or found, not failed —
/// under the account lock (`onboarding::ensure_admission_staged`); every
/// other check of [`prepare`] runs unchanged.
pub(crate) async fn prepare_funded_admission<B: L1Boundary>(
    boundary: &B,
    pool: &PgPool,
    gc_after_epochs: i64,
    actor_id: Uuid,
    gesture: Gesture,
) -> Result<Prepared, PrepareError> {
    prepare_under(
        boundary,
        &mut StageOn::each(pool),
        gc_after_epochs,
        actor_id,
        gesture,
        Solvency::AdmissionFunded,
        Chain::Unguarded,
    )
    .await
}

async fn prepare_under<B: L1Boundary>(
    boundary: &B,
    on: &mut StageOn<'_>,
    gc_after_epochs: i64,
    actor_id: Uuid,
    gesture: Gesture,
    solvency: Solvency,
    chain: Chain,
) -> Result<Prepared, PrepareError> {
    gesture
        .family
        .params_check(gesture.p_d, gesture.p_i)
        .map_err(PrepareError::Formation)?;
    let max_payload = boundary.max_payload_bytes().await?;
    if gesture.payload.len() > max_payload {
        return Err(PrepareError::Formation(format!(
            "payload exceeds M_payload ({} > {max_payload})",
            gesture.payload.len(),
        )));
    }

    if solvency == Solvency::PublishedBalance {
        let theta = boundary.current_theta().await?;
        let balance = boundary.balance(&gesture.author).await?;
        if !affordable(balance.balance, theta, 1) {
            return Err(PrepareError::WriteRule {
                balance: balance.balance,
                theta,
            });
        }
    }

    let prepared_epoch = on.prepared_epoch().await?;
    let (id, proposal) = match &mut on.0 {
        Place::Held { tx, .. } => stage(tx, actor_id, gesture, chain, prepared_epoch).await?,
        Place::Each(pool) => {
            let mut tx = pool.begin().await?;
            let staged = stage(&mut tx, actor_id, gesture, chain, prepared_epoch).await?;
            tx.commit().await?;
            staged
        }
    };
    Ok(Prepared {
        id,
        proposal,
        gc_after_epochs,
    })
}

/// The writing half of a prepare, on the staging transaction: the sequence
/// allocation, the checks that wait on it, the name a target puts into the
/// registry, and the staged insert. An error leaves the transaction to be
/// rolled back, never committed.
async fn stage(
    tx: &mut Transaction<'_, Postgres>,
    actor_id: Uuid,
    gesture: Gesture,
    chain: Chain,
    prepared_epoch: i64,
) -> Result<(Uuid, Proposal), PrepareError> {
    let seq = staged::allocate_seq(tx, &gesture.author).await?;
    let seq = seq.max(0) as u64;
    let act_id = ActId {
        author: gesture.author.clone(),
        seq,
        family: gesture.family,
    };
    let target = match gesture.target {
        Target::Node(node) => node,
        Target::OwnMint => NodeId::Mint(act_id.clone()),
    };
    gesture
        .family
        .endpoint_check(
            &gesture.author,
            &NodeId::Addr(gesture.author.clone()),
            gesture.middle.as_ref(),
            &target,
        )
        .map_err(PrepareError::Formation)?;
    if gesture.deps.contains(&act_id) {
        return Err(PrepareError::Formation(format!(
            "{act_id} names itself as a dependency"
        )));
    }
    if chain == Chain::Serialized
        && staged::chained_edit_in_flight(
            tx,
            actor_id,
            gesture.family,
            &target.to_string(),
            prepared_epoch,
        )
        .await?
    {
        return Err(PrepareError::EditInFlight);
    }
    if let NodeId::Name(name) = &target {
        hashtag_store::upsert(tx, name).await?;
    }
    let proposal = Proposal {
        body: StructuralBody {
            author: gesture.author,
            seq,
            family: gesture.family,
            middle: gesture.middle,
            target,
            p_d: gesture.p_d,
            p_i: gesture.p_i,
            settlement_ref: gesture.settlement_ref,
            license: gesture.license,
            asserted_parents: gesture.asserted_parents,
        },
        payload: gesture.payload,
        deps: canonical_dep_list(gesture.deps),
    };
    let id = Uuid::new_v4();
    staged::insert(tx, id, actor_id, &proposal, prepared_epoch, gesture.node).await?;
    Ok((id, proposal))
}

#[cfg(test)]
mod tests {
    use super::affordable;
    use common::l1::handshake::Micro;

    /// A batch is priced as the sum of its acts, and a balance exactly equal to that price writes.
    /// ´claim:prepare:a-batch-is-priced-as-the-sum-of-its-acts´
    #[test]
    fn a_batch_is_priced_as_the_sum_of_its_acts() {
        let theta = Micro(50_000);
        assert!(
            affordable(Micro(250_000), theta, 5),
            "five acts at 0.05 cost 0.25"
        );
        assert!(affordable(theta, theta, 1), "the boundary case writes");
        assert!(
            affordable(Micro(150_000), theta, 3),
            "0.05 × 3 is exactly 0.15, though not in doubles"
        );
        assert!(
            !affordable(Micro(200_000), theta, 5),
            "four acts' worth cannot carry five"
        );
        assert!(
            !affordable(Micro::MAX, Micro(2), usize::MAX),
            "a price the integers cannot hold carries no batch"
        );
    }

    /// One act priced as a batch is the same answer the per-act write rule gives.
    /// ´claim:prepare:one-act-prices-like-the-per-act-rule´
    #[test]
    fn one_act_prices_like_the_per_act_rule() {
        for (balance, theta) in [
            (Micro(1_000_000), Micro(500_000)),
            (Micro(500_000), Micro(500_000)),
            (Micro(499_999), Micro(500_000)),
            (Micro::ZERO, Micro(100_000)),
        ] {
            assert_eq!(
                affordable(balance, theta, 1),
                balance >= theta,
                "balance {balance} against theta {theta}"
            );
        }
    }
}
