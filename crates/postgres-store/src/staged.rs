//! ´mod:module:staged´
//!
//! Staged writes (data-model.md "Staged writes"): the L2 row a write
//! occupies from prepare until confirm — the canonical proposal, joined by
//! the pre-commitment and the host-sealed verified act as the handshake
//! advances (architecture.md "The write path").
//!
//! Staged state is operational: exempt from append-only history, cleared
//! and reaped when a write never lands.

use common::l1::census::Family;
use common::l1::crypto;
use common::l1::handshake::{Proposal, StructuralBody};
use common::l1::identifier::{ActId, NodeId};
use common::l1::proposal::{
    CONTENT_EDITION, DEPENDENCY_EDITION, PreSigned, SealedAct, Submission, VerifiedAct,
};
use sqlx::{PgConnection, PgExecutor, PgPool};
use uuid::Uuid;

#[derive(Debug, thiserror::Error)]
pub enum StagedError {
    #[error("staged write {0} not found")]
    NotFound(Uuid),
    #[error("staged write {id} is {actual}, not {expected}")]
    WrongState {
        id: Uuid,
        expected: String,
        actual: String,
        /// Whether the author withdrew the write ([`withdraw`]). Such a
        /// write is `expired` like a collected one, and only this mark
        /// tells the two ends apart.
        withdrawn: bool,
    },
    /// A stored row no longer parses into seam types — operationally
    /// impossible unless the row was edited out-of-band.
    #[error("staged write {0} is corrupt: {1}")]
    Corrupt(Uuid, String),
    /// The write's payload was reaped by a redaction: the row keeps its
    /// structure, but nothing that reopens the content, so it can no
    /// longer be signed, relayed or read back as a proposal.
    #[error("staged write {0} was reaped by a redaction")]
    Reaped(Uuid),
    /// The pre-commitment's content nonce is one its author already used
    /// for another act — a carriage refusal (layer1-interface.md §8.2,
    /// "Entropy custody"). Nothing was recorded.
    #[error("staged write {0}: the content nonce was already used for another act")]
    ContentNonceReused(Uuid),
    /// A pre-commitment leg offered for a write in `sealing` that differs
    /// from the leg already recorded. Only a byte-identical retry runs
    /// again. Nothing was recorded.
    #[error("staged write {0}: the pre-commitment differs from the one being sealed")]
    PreSignMismatch(Uuid),
    #[error(transparent)]
    Storage(#[from] sqlx::Error),
}

impl From<crate::content::ContentError> for StagedError {
    fn from(e: crate::content::ContentError) -> Self {
        match e {
            crate::content::ContentError::Storage(e) => Self::Storage(e),
        }
    }
}

/// Handshake progress, states per api-spec.md "The write flow".
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum StagedState {
    /// Carried with an application: held, author-only, until the
    /// account's landing completes its dependencies and moves it to
    /// `AwaitingPreSign` (auth.md "Application").
    Carried,
    AwaitingPreSign,
    Sealing,
    AwaitingApproval,
    Relaying,
    Landed,
    Expired,
}

impl StagedState {
    pub fn as_str(self) -> &'static str {
        match self {
            StagedState::Carried => "carried",
            StagedState::AwaitingPreSign => "awaiting_pre_sign",
            StagedState::Sealing => "sealing",
            StagedState::AwaitingApproval => "awaiting_approval",
            StagedState::Relaying => "relaying",
            StagedState::Landed => "landed",
            StagedState::Expired => "expired",
        }
    }

    pub fn parse(s: &str) -> Option<Self> {
        Some(match s {
            "carried" => StagedState::Carried,
            "awaiting_pre_sign" => StagedState::AwaitingPreSign,
            "sealing" => StagedState::Sealing,
            "awaiting_approval" => StagedState::AwaitingApproval,
            "relaying" => StagedState::Relaying,
            "landed" => StagedState::Landed,
            "expired" => StagedState::Expired,
            _ => return None,
        })
    }
}

/// One staged write, reconstructed into seam types. The staging actor is
/// one actor row for every writer — an applicant's staged Registration
/// stages under their own account's actor row (auth.md §Application).
#[derive(Debug, Clone)]
pub struct StagedWrite {
    pub id: Uuid,
    pub actor_id: Uuid,
    pub state: StagedState,
    /// Staged as an act carried with an application — true from staging
    /// on, so the batch the landing released stays recognisable after it
    /// leaves the `Carried` state.
    pub carried: bool,
    pub proposal: Proposal,
    pub prepared_epoch: i64,
    /// The L2 node the payload envelope carries, for a write that mints
    /// or edits one — the display rows this write owns while pending.
    pub node_id: Option<Uuid>,
    /// The authoring instant: when the device's pre-commitment was
    /// recorded, which is what the content dates from (substrate.md §6).
    pub pre_signed_at: Option<chrono::DateTime<chrono::Utc>>,
    /// The pre-commitment leg, present from pre-sign submission on.
    pub pre_signed: Option<PreSignedParts>,
    /// The host additions, present from the seal on.
    pub sealed: Option<SealedParts>,
    /// When its author withdrew the write ([`withdraw`]); None for one
    /// that ended any other way.
    pub withdrawn_at: Option<chrono::DateTime<chrono::Utc>>,
}

/// The device's pre-commitment leg: both nonces it drew and its signature
/// over P (layer1-interface.md §8.2, "Proposal pre-commitment"). The
/// content nonce stays on CoGra's side with the payload; the dependency
/// nonce goes to the host with the dependency list.
#[derive(Clone, PartialEq)]
pub struct PreSignedParts {
    pub author_pubkey: Vec<u8>,
    pub content_nonce: Vec<u8>,
    pub dependency_nonce: Vec<u8>,
    pub pre_signature: Vec<u8>,
}

/// `Debug` shows each nonce's length and never its bytes.
impl std::fmt::Debug for PreSignedParts {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        use common::redact::ByteLen;
        f.debug_struct("PreSignedParts")
            .field("author_pubkey", &self.author_pubkey)
            .field("content_nonce", &ByteLen::of(&self.content_nonce))
            .field("dependency_nonce", &ByteLen::of(&self.dependency_nonce))
            .field("pre_signature", &self.pre_signature)
            .finish()
    }
}

#[derive(Debug, Clone)]
pub struct SealedParts {
    pub content_salt: Vec<u8>,
    pub deps_salt: Vec<u8>,
    pub content_commitment: Vec<u8>,
    pub deps_commitment: Vec<u8>,
    pub host_seal: Vec<u8>,
    /// Sealed before the approval covered the act alone: the host takes an
    /// approval in the sealed-act form for it too
    /// (`common::l1::handshake::approval_form_of`).
    pub sealed_before_switch: bool,
}

impl From<&PreSigned> for PreSignedParts {
    /// The leg a pre-signed proposal submits: its key, both nonces and its
    /// signature, without the proposal the staged row already holds.
    fn from(pre: &PreSigned) -> Self {
        Self {
            author_pubkey: pre.author_pubkey.clone(),
            content_nonce: pre.content_nonce.clone(),
            dependency_nonce: pre.dependency_nonce.clone(),
            pre_signature: pre.pre_signature.clone(),
        }
    }
}

impl PreSignedParts {
    /// The leg joined to the proposal it covers — the carrier's whole
    /// pre-signed proposal, content pair included.
    pub fn pre_signed(&self, proposal: &Proposal) -> PreSigned {
        PreSigned {
            proposal: proposal.clone(),
            author_pubkey: self.author_pubkey.clone(),
            content_nonce: self.content_nonce.clone(),
            dependency_nonce: self.dependency_nonce.clone(),
            pre_signature: self.pre_signature.clone(),
        }
    }
}

impl StagedWrite {
    /// The content pair and the host-drawn salt, as carriage holds them —
    /// present once the seal has returned the salt. None before that.
    pub fn carried_pair(&self) -> Option<crate::content::CarriedPair<'_>> {
        Some(crate::content::CarriedPair {
            payload: &self.proposal.payload,
            content_nonce: &self.pre_signed.as_ref()?.content_nonce,
            content_salt: &self.sealed.as_ref()?.content_salt,
        })
    }

    /// What the host receives at the seal leg (layer1-interface.md §8.2,
    /// "Verified act"): the content pre-digest is formed here, from the
    /// staged payload and the device's content nonce, and the pair itself
    /// stays behind. None before the pre-commitment leg.
    pub fn submission(&self) -> Option<Submission> {
        Some(
            self.pre_signed
                .as_ref()?
                .pre_signed(&self.proposal)
                .submission(),
        )
    }

    /// Whether the write's act was sealed before the approval covered the
    /// act alone, so the host takes a sealed-act witness for it too.
    pub fn sealed_before_switch(&self) -> bool {
        self.sealed
            .as_ref()
            .is_some_and(|sealed| sealed.sealed_before_switch)
    }

    /// The host-sealed verified act, once the seal has returned.
    ///
    /// The pre-commitment and the edition tags are not stored: the first is
    /// a function of the proposal and the two nonces this row holds, the
    /// second the handshake's constants. Rebuilding them hides nothing from
    /// the device, because the host seal covers both — a host that sealed
    /// any other value fails the device's seal check on the rebuilt act.
    pub fn sealed_act(&self) -> Option<SealedAct> {
        let pre = self.pre_signed.as_ref()?;
        let s = self.sealed.as_ref()?;
        Some(SealedAct {
            act: VerifiedAct {
                body: self.proposal.body.clone(),
                pre_commitment: pre.pre_signed(&self.proposal).pre_commitment().to_vec(),
                pre_signature: pre.pre_signature.clone(),
                content_commitment: s.content_commitment.clone(),
                dependency_commitment: s.deps_commitment.clone(),
                content_edition: CONTENT_EDITION,
                dependency_edition: DEPENDENCY_EDITION,
            },
            content_salt: s.content_salt.clone(),
            dependency_salt: s.deps_salt.clone(),
            host_seal: s.host_seal.clone(),
        })
    }
}

/// Allocates the author's next act sequence value s_q — actor-chosen,
/// unique, and fixed before submission (layer1-interface.md §8.1). The
/// counter row is created at zero on first use and caught
/// up against the mirror on every allocation, so acts landed outside the
/// prepare path (bootstrap repair, the dev CLI) can never cause identifier
/// reuse. Runs on a connection so prepare composes it with the staged
/// insert in one transaction.
///
/// The catch-up reads the sequence out of the record identifier, which is
/// L1's own string stored verbatim: `act:<author>:<seq>:<family>`, whose
/// third field is the sequence (`common::l1::identifier::ActId`). The
/// digits test is not decoration. An unqualified `::BIGINT` raises on the
/// first row whose third field is not a number, and the raise is not
/// scoped to that row — it fails the allocation, and with it every
/// prepare this author attempts, for as long as the row is in the mirror.
/// A row that is not an act identifier carries no sequence to catch up
/// to, so skipping it is also the right answer; `tests/staged.rs` pins
/// the decomposition against the Rust parser it mirrors.
pub async fn allocate_seq(conn: &mut PgConnection, author: &str) -> Result<i64, StagedError> {
    sqlx::query!(
        "INSERT INTO author_seq_counters (author, next_seq) VALUES ($1, 0)
         ON CONFLICT (author) DO NOTHING",
        author,
    )
    .execute(&mut *conn)
    .await?;
    Ok(sqlx::query_scalar!(
        r#"UPDATE author_seq_counters
           SET next_seq = GREATEST(
                   next_seq,
                   (SELECT COALESCE(MAX(split_part(record_id, ':', 3)::BIGINT) + 1, 0)
                    FROM mirror_records
                    WHERE author = $1
                      AND split_part(record_id, ':', 3) ~ '^[0-9]{1,18}$')
               ) + 1
           WHERE author = $1
           RETURNING next_seq - 1 AS "seq!""#,
        author,
    )
    .fetch_one(&mut *conn)
    .await?)
}

/// Inserts a freshly prepared staged write in `awaiting_pre_sign`. Runs on
/// a connection so prepare composes it with `allocate_seq` in one
/// transaction.
pub async fn insert(
    conn: &mut PgConnection,
    id: Uuid,
    actor_id: Uuid,
    proposal: &Proposal,
    prepared_epoch: i64,
    node_id: Option<Uuid>,
) -> Result<(), StagedError> {
    let body = &proposal.body;
    let seq = i64::try_from(body.seq)
        .map_err(|_| StagedError::Corrupt(id, "seq exceeds the storable range".into()))?;
    let parents: Vec<String> = body.asserted_parents.iter().map(ActId::to_string).collect();
    let deps: Vec<String> = proposal.deps.iter().map(ActId::to_string).collect();
    sqlx::query!(
        "INSERT INTO staged_writes
             (id, actor_id, act_id, author, seq, family,
              middle, target, p_d, p_i, settlement_ref, license,
              asserted_parents, deps, payload, prepared_epoch, node_id)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13,
                 $14, $15, $16, $17)",
        id,
        actor_id,
        body.act_id().to_string(),
        body.author,
        seq,
        body.family.as_str(),
        body.middle.as_ref().map(NodeId::to_string),
        body.target.to_string(),
        body.p_d,
        body.p_i,
        body.settlement_ref.as_ref().map(ActId::to_string),
        body.license.as_deref(),
        &parents,
        &deps,
        &proposal.payload,
        prepared_epoch,
        node_id,
    )
    .execute(conn)
    .await?;
    Ok(())
}

/// Loads one staged write, reconstructed into seam types. A write a
/// redaction reaped is refused as [`StagedError::Reaped`]: it has no
/// proposal left to reconstruct. A row the GC kept is
/// [`StagedError::NotFound`], the answer once the reap has ended the
/// write: the row it left is the act's structure for a late landing
/// ([`reap_expired`]), nothing to sign, relay or list.
pub async fn load(pool: &PgPool, id: Uuid) -> Result<StagedWrite, StagedError> {
    let mut conn = pool.acquire().await?;
    load_in(&mut conn, id).await
}

/// [`load`] on the caller's connection, for a caller that holds the row.
pub async fn load_in(conn: &mut PgConnection, id: Uuid) -> Result<StagedWrite, StagedError> {
    let (promotable, kept) = load_row(conn, id).await?;
    if kept {
        return Err(StagedError::NotFound(id));
    }
    match promotable {
        Promotable::Full(write) => Ok(*write),
        Promotable::Custodied(_) => Err(StagedError::NotFound(id)),
        Promotable::Reaped(_) => Err(StagedError::Reaped(id)),
    }
}

/// A staged write as its landing reads it: whole, reaped by the GC with
/// its pair in carriage, or reaped by a redaction before its record
/// landed.
#[derive(Debug, Clone)]
pub enum Promotable {
    Full(Box<StagedWrite>),
    Custodied(Box<LandingWrite>),
    Reaped(Box<ReapedWrite>),
}

/// What a landing builds from: the act's structure, the display rows the
/// write owned, and its content pair with the salt. A whole staged write
/// gives one once sealed ([`StagedWrite::into_landing`]); a write the GC
/// reaped gives one from its structural row and its carriage row.
#[derive(Debug, Clone)]
pub struct LandingWrite {
    pub id: Uuid,
    pub actor_id: Uuid,
    pub body: StructuralBody,
    pub node_id: Option<Uuid>,
    pub pre_signed_at: Option<chrono::DateTime<chrono::Utc>>,
    pub payload: Vec<u8>,
    pub content_nonce: Vec<u8>,
    pub content_salt: Vec<u8>,
}

impl LandingWrite {
    /// The content pair and salt, as carriage holds them.
    pub fn carried_pair(&self) -> crate::content::CarriedPair<'_> {
        crate::content::CarriedPair {
            payload: &self.payload,
            content_nonce: &self.content_nonce,
            content_salt: &self.content_salt,
        }
    }

    /// The same write as a redaction leaves it, reduced at `reaped_at`.
    pub fn reaped(&self, reaped_at: chrono::DateTime<chrono::Utc>) -> ReapedWrite {
        ReapedWrite {
            id: self.id,
            actor_id: self.actor_id,
            body: self.body.clone(),
            node_id: self.node_id,
            pre_signed_at: self.pre_signed_at,
            reaped_at,
        }
    }
}

impl StagedWrite {
    /// The write as its landing reads it. None before the seal has
    /// returned the content salt.
    pub fn into_landing(self) -> Option<LandingWrite> {
        let content_nonce = self.pre_signed?.content_nonce;
        let content_salt = self.sealed?.content_salt;
        Some(LandingWrite {
            id: self.id,
            actor_id: self.actor_id,
            body: self.proposal.body,
            node_id: self.node_id,
            pre_signed_at: self.pre_signed_at,
            payload: self.proposal.payload,
            content_nonce,
            content_salt,
        })
    }
}

/// What a reaped write keeps: the structure of the act and the display
/// rows it owned, and none of the payload, its content salt or its content
/// nonce.
/// A record landing over it lands reduced (data-model.md "Act payload
/// carriage").
#[derive(Debug, Clone)]
pub struct ReapedWrite {
    pub id: Uuid,
    pub actor_id: Uuid,
    pub body: StructuralBody,
    pub node_id: Option<Uuid>,
    pub pre_signed_at: Option<chrono::DateTime<chrono::Utc>>,
    /// When the redaction reaped the payload — the moment it left, which
    /// the reduced carriage the landing writes records.
    pub reaped_at: chrono::DateTime<chrono::Utc>,
}

/// Loads one staged write for its landing, which is the one reader a
/// reaped write still answers: the record is ordered fact whatever became
/// of the payload, so it has to land. A redaction-reaped write lands
/// reduced, whether or not the GC has kept its row since. A custodied
/// write lands from its carriage row: whole while the row is full,
/// reduced once a redaction reduced it.
pub async fn load_promotable(pool: &PgPool, id: Uuid) -> Result<Promotable, StagedError> {
    let mut conn = pool.acquire().await?;
    Ok(load_row(&mut conn, id).await?.0)
}

/// The row as its landing reads it, and whether the GC kept it.
async fn load_row(conn: &mut PgConnection, id: Uuid) -> Result<(Promotable, bool), StagedError> {
    let row = sqlx::query!(
        "SELECT id, actor_id, act_id, author, seq, family, middle,
                target, p_d, p_i, settlement_ref, license, asserted_parents,
                deps, payload, state, author_pubkey, content_nonce,
                dependency_nonce, pre_signature,
                content_salt, deps_salt, content_commitment, deps_commitment,
                host_seal, sealed_before_switch, prepared_epoch, node_id, pre_signed_at, carried,
                payload_reaped_at, payload_custodied_at, withdrawn_at,
                kept_at IS NOT NULL AS \"kept!\"
         FROM staged_writes WHERE id = $1",
        id,
    )
    .fetch_optional(&mut *conn)
    .await?
    .ok_or(StagedError::NotFound(id))?;
    let kept = row.kept;

    let corrupt = |what: &str| StagedError::Corrupt(id, what.to_string());
    let family = Family::parse(&row.family).ok_or_else(|| corrupt("family"))?;
    let middle = row
        .middle
        .as_deref()
        .map(NodeId::parse)
        .transpose()
        .map_err(|e| StagedError::Corrupt(id, e.to_string()))?;
    let target = NodeId::parse(&row.target).map_err(|e| StagedError::Corrupt(id, e.to_string()))?;
    let parse_ids = |ids: &[String]| -> Result<Vec<ActId>, StagedError> {
        ids.iter()
            .map(|s| ActId::parse(s).map_err(|e| StagedError::Corrupt(id, e.to_string())))
            .collect()
    };
    let body = StructuralBody {
        author: row.author,
        seq: u64::try_from(row.seq).map_err(|_| corrupt("seq"))?,
        family,
        middle,
        target,
        p_d: row.p_d,
        p_i: row.p_i,
        settlement_ref: row
            .settlement_ref
            .as_deref()
            .map(ActId::parse)
            .transpose()
            .map_err(|e| StagedError::Corrupt(id, e.to_string()))?,
        license: row.license,
        asserted_parents: parse_ids(&row.asserted_parents)?,
    };
    let payload = match (row.payload, row.payload_reaped_at, row.payload_custodied_at) {
        (Some(payload), None, None) => payload,
        (None, Some(reaped_at), None) => {
            let reaped = ReapedWrite {
                id: row.id,
                actor_id: row.actor_id,
                body,
                node_id: row.node_id,
                pre_signed_at: row.pre_signed_at,
                reaped_at,
            };
            return Ok((Promotable::Reaped(Box::new(reaped)), kept));
        }
        (None, None, Some(_)) => {
            let carriage = crate::content::act_payload(&mut *conn, &row.act_id)
                .await?
                .ok_or_else(|| corrupt("custodied pair missing from carriage"))?;
            let custodied = LandingWrite {
                id: row.id,
                actor_id: row.actor_id,
                body,
                node_id: row.node_id,
                pre_signed_at: row.pre_signed_at,
                payload: Vec::new(),
                content_nonce: Vec::new(),
                content_salt: Vec::new(),
            };
            let promotable = match carriage {
                crate::content::ActPayload {
                    payload: Some(payload),
                    content_nonce: Some(content_nonce),
                    content_salt: Some(content_salt),
                    ..
                } => Promotable::Custodied(Box::new(LandingWrite {
                    payload,
                    content_nonce,
                    content_salt,
                    ..custodied
                })),
                crate::content::ActPayload {
                    reduced_at: Some(reduced_at),
                    ..
                } => Promotable::Reaped(Box::new(custodied.reaped(reduced_at))),
                _ => return Err(corrupt("custodied carriage")),
            };
            return Ok((promotable, kept));
        }
        _ => return Err(corrupt("payload")),
    };
    let proposal = Proposal {
        body,
        payload,
        deps: parse_ids(&row.deps)?,
    };
    let pre_signed = match (
        row.author_pubkey,
        row.content_nonce,
        row.dependency_nonce,
        row.pre_signature,
    ) {
        (Some(author_pubkey), Some(content_nonce), Some(dependency_nonce), Some(pre_signature)) => {
            Some(PreSignedParts {
                author_pubkey,
                content_nonce,
                dependency_nonce,
                pre_signature,
            })
        }
        (None, None, None, None) => None,
        _ => return Err(corrupt("pre-commitment leg")),
    };
    let sealed = match (
        row.content_salt,
        row.deps_salt,
        row.content_commitment,
        row.deps_commitment,
        row.host_seal,
    ) {
        (
            Some(content_salt),
            Some(deps_salt),
            Some(content_commitment),
            Some(deps_commitment),
            Some(host_seal),
        ) => Some(SealedParts {
            content_salt,
            deps_salt,
            content_commitment,
            deps_commitment,
            host_seal,
            sealed_before_switch: row.sealed_before_switch,
        }),
        (None, None, None, None, None) => None,
        _ => return Err(corrupt("seal leg")),
    };
    let write = StagedWrite {
        id: row.id,
        actor_id: row.actor_id,
        state: StagedState::parse(&row.state).ok_or_else(|| corrupt("state"))?,
        carried: row.carried,
        proposal,
        prepared_epoch: row.prepared_epoch,
        node_id: row.node_id,
        pre_signed_at: row.pre_signed_at,
        pre_signed,
        sealed,
        withdrawn_at: row.withdrawn_at,
    };
    Ok((Promotable::Full(Box::new(write)), kept))
}

/// Whether the actor has signed a staged write of the family toward the
/// target that has not expired — the in-flight half of a graph-derived
/// read (auth.md "Reciprocation is the joiner's own act").
///
/// Signed is the test the shown stance uses (`stance::standing`): the
/// approval reached the host or may have, or the act is carried and signs
/// with the vouch-in batch. A prepare nobody signed and one only
/// pre-committed are not signed; the vouch card leaves at the approval and
/// returns when the write expires (VouchBack.md:66). A landed row still
/// counts — its record is in the mirror anyway.
pub async fn has_signed_targeting(
    pool: &PgPool,
    actor_id: Uuid,
    family: Family,
    target: &str,
) -> Result<bool, StagedError> {
    Ok(sqlx::query_scalar!(
        r#"SELECT EXISTS(
               SELECT 1 FROM staged_writes
               WHERE actor_id = $1 AND family = $2 AND target = $3
                 AND (carried OR state IN ('relaying', 'landed')
                      OR approved_at IS NOT NULL OR approval_sends_open > 0)
                 AND state <> 'expired'
           ) AS "exists!""#,
        actor_id,
        family.as_str(),
        target,
    )
    .fetch_one(pool)
    .await?)
}

/// Whether the actor has an unlanded, unexpired staged write of the
/// family toward the target — the edit-serialization guard (post.md §4:
/// the backend serializes edits per (node, author)). Unlike
/// [`has_signed_targeting`], a landed row does not count: its record is in
/// the mirror and the next edit chains behind it.
///
/// On the pool this is the early answer only: a concurrent prepare can
/// stage its write after this read. The answer that holds is
/// [`chained_edit_in_flight`], on the staging transaction itself.
pub async fn has_pending_targeting(
    pool: &PgPool,
    actor_id: Uuid,
    family: Family,
    target: &str,
) -> Result<bool, StagedError> {
    let mut conn = pool.acquire().await?;
    pending_targeting(&mut conn, actor_id, family, target).await
}

/// The edit-serialization guard on the staging transaction: supersedes
/// the actor's unsigned chained writes of the family toward the target
/// (as [`supersede_unsigned_targeting`]), then answers whether one is
/// still in flight (as [`has_pending_targeting`]) — so a prepare that
/// meets a predecessor here gets exactly the answer it would have got
/// arriving after that predecessor committed.
///
/// Run it after [`allocate_seq`] on the same transaction. That `UPDATE`
/// holds the author's counter row until the transaction ends, so a second
/// prepare by the author waits there until this one commits or rolls back
/// (PostgreSQL "Explicit Locking", row-level locks), and its own guard
/// then reads under a fresh snapshot that includes this one's staged row
/// (Read Committed: each statement sees what committed before it began).
/// The check and the write it guards are one step per author, and with
/// them per (node, author): two prepares can no longer both pass and
/// stage two records declaring the same parent — a branch, which never
/// advances the head (substrate.md §9).
pub async fn chained_edit_in_flight(
    tx: &mut sqlx::Transaction<'_, sqlx::Postgres>,
    actor_id: Uuid,
    family: Family,
    target: &str,
    current_epoch: i64,
) -> Result<bool, StagedError> {
    supersede_unsigned_on(tx, actor_id, family, target, current_epoch).await?;
    pending_targeting(tx, actor_id, family, target).await
}

async fn pending_targeting(
    conn: &mut PgConnection,
    actor_id: Uuid,
    family: Family,
    target: &str,
) -> Result<bool, StagedError> {
    Ok(sqlx::query_scalar!(
        r#"SELECT EXISTS(
               SELECT 1 FROM staged_writes
               WHERE actor_id = $1 AND family = $2 AND target = $3
                 AND state NOT IN ('expired', 'landed')
           ) AS "exists!""#,
        actor_id,
        family.as_str(),
        target,
    )
    .fetch_one(conn)
    .await?)
}

/// Expires the actor's unsigned chained writes of the family toward the
/// target, returning how many — what the edit-serialization guard runs
/// before it asks [`has_pending_targeting`], so a staging nobody signed
/// does not hold the next edit until GC. [`chained_edit_in_flight`] runs
/// the same step on the staging transaction.
///
/// Unsigned means the pre-commitment never reached the server: the write
/// carries no signature of the author's, so it is no edit in flight — it is
/// one a device refused to sign, or a prepare whose response was lost.
/// Expiring it is what keeps the serialization whole: the pre-sign leg moves only a row still in
/// `awaiting_pre_sign`, so a superseded staging can never be signed beside
/// its successor, and the chain never branches. Without it, an abandoned
/// staging would hold the author's next edit until GC expires it, a
/// window counted in epochs.
///
/// Only chained writes (an asserted parent) are touched — the edits and
/// profile updates this guard serializes — and never a carried act, which
/// the server holds for its author until the landing signs it. A write
/// handed back to `awaiting_pre_sign` after a failed seal may hold pending
/// display rows; they leave with it, exactly as at GC.
pub async fn supersede_unsigned_targeting(
    pool: &PgPool,
    actor_id: Uuid,
    family: Family,
    target: &str,
    current_epoch: i64,
) -> Result<u64, StagedError> {
    let mut tx = pool.begin().await?;
    let count = supersede_unsigned_on(&mut tx, actor_id, family, target, current_epoch).await?;
    tx.commit().await?;
    Ok(count)
}

async fn supersede_unsigned_on(
    tx: &mut sqlx::Transaction<'_, sqlx::Postgres>,
    actor_id: Uuid,
    family: Family,
    target: &str,
    current_epoch: i64,
) -> Result<u64, StagedError> {
    let expired = sqlx::query_as!(
        StagedRows,
        "UPDATE staged_writes
         SET state = 'expired', expired_epoch = $4, updated_at = NOW()
         WHERE actor_id = $1 AND family = $2 AND target = $3
           AND state = 'awaiting_pre_sign' AND NOT carried
           AND cardinality(asserted_parents) > 0
         RETURNING node_id, pre_signed_at",
        actor_id,
        family.as_str(),
        target,
        current_epoch,
    )
    .fetch_all(&mut **tx)
    .await?;
    let count = expired.len() as u64;
    discard_pending_content(tx, expired.into_iter()).await?;
    Ok(count)
}

/// An actor's staged writes, newest first (api-spec `User.stagedWrites`).
/// Writes staged in one transaction share its instant, so the sequence
/// value orders them.
///
/// Loads one by one — N+1 by choice: an actor holds a handful of live
/// stagings at slice-1 scale, and `load` owns the row-to-seam parse.
///
/// A write a redaction reaped is not listed: it has no proposal left to
/// sign or show, and the content it carried is exactly what the
/// redaction took out of every reader's reach. Nor is one the GC reaped
/// into carriage: the reap ended the write, and its row is left only for
/// the act's late landing.
pub async fn list_for_actor(
    pool: &PgPool,
    actor_id: Uuid,
) -> Result<Vec<StagedWrite>, StagedError> {
    let ids = sqlx::query_scalar!(
        "SELECT id FROM staged_writes
         WHERE actor_id = $1 AND payload_reaped_at IS NULL
           AND payload_custodied_at IS NULL
         ORDER BY created_at DESC, seq DESC",
        actor_id,
    )
    .fetch_all(pool)
    .await?;
    let mut writes = Vec::with_capacity(ids.len());
    for id in ids {
        writes.push(load(pool, id).await?);
    }
    Ok(writes)
}

/// The refusal a state-guarded write owes when it matched no row.
///
/// A miss has exactly two causes and they are different answers: the row
/// is gone, or the row is somewhere else in the handshake. Every guarded
/// write in this module re-reads the state to tell them apart, and each
/// one that wrote that block out longhand was a chance to answer the
/// second with the first. A caller whose transaction is still open passes
/// it, so the read never waits for another connection of the pool.
async fn missed_transition(executor: impl PgExecutor<'_>, id: Uuid, expected: &str) -> StagedError {
    match sqlx::query!(
        r#"SELECT state, withdrawn_at IS NOT NULL AS "withdrawn!"
           FROM staged_writes WHERE id = $1"#,
        id,
    )
    .fetch_optional(executor)
    .await
    {
        Ok(Some(row)) => StagedError::WrongState {
            id,
            expected: expected.to_string(),
            actual: row.state,
            withdrawn: row.withdrawn,
        },
        Ok(None) => StagedError::NotFound(id),
        Err(e) => StagedError::Storage(e),
    }
}

/// Guarded state transition: `from` → `to`, failing with the actual state
/// when the row is elsewhere in the handshake. Runs on the caller's
/// connection, the read of a failure's state included, so a transition can
/// share a transaction with what it causes.
async fn transition(
    conn: &mut sqlx::PgConnection,
    id: Uuid,
    from: &[StagedState],
    to: StagedState,
) -> Result<(), StagedError> {
    let from_strs: Vec<&str> = from.iter().map(|s| s.as_str()).collect();
    let updated = sqlx::query!(
        "UPDATE staged_writes SET state = $2, updated_at = NOW()
         WHERE id = $1 AND state = ANY($3)",
        id,
        to.as_str(),
        &from_strs as &[&str],
    )
    .execute(&mut *conn)
    .await?
    .rows_affected();
    if updated == 1 {
        return Ok(());
    }
    Err(missed_transition(conn, id, &from_strs.join(" or ")).await)
}

/// Stores the device's pre-commitment leg and moves the write into
/// `sealing`, returning the authoring instant the content dates from.
/// Accepts a retry from `sealing` (a relay that died between recording
/// and sealing) — `pre_signed_at` is set only the first time, so a retry
/// gets back the same instant rather than moving it. The retry must
/// carry the recorded leg byte for byte, because a write in `sealing`
/// may already be at the host under that leg: a different one would put
/// its nonces beside the other leg's salts, and is refused as
/// [`StagedError::PreSignMismatch`]. The caller loaded the write before
/// this transaction's lock, so a redaction may have reaped it since; a
/// reaped write is refused as [`StagedError::Reaped`].
///
/// The content nonce's non-reuse is checked in the same transaction, a
/// carriage obligation (layer1-interface.md §8.2, "Entropy custody"): its
/// digest over the author's address is reserved for this act, and a
/// digest already reserved for another act refuses the leg as
/// [`StagedError::ContentNonceReused`] with nothing recorded. The
/// reservation outlives the leg, the write and the payload's reduction —
/// once used, a content nonce is never this author's again, whatever
/// became of the act it was used for.
pub async fn record_pre_signed(
    pool: &PgPool,
    id: Uuid,
    pre: &PreSignedParts,
) -> Result<chrono::DateTime<chrono::Utc>, StagedError> {
    let mut tx = pool.begin().await?;
    let Some(row) = sqlx::query!(
        "SELECT author, act_id, state, payload IS NULL AS \"reaped!\",
                author_pubkey, content_nonce, dependency_nonce, pre_signature
         FROM staged_writes
         WHERE id = $1 AND state IN ('awaiting_pre_sign', 'sealing')
         FOR UPDATE",
        id,
    )
    .fetch_optional(&mut *tx)
    .await?
    else {
        drop(tx);
        return Err(missed_transition(pool, id, "awaiting_pre_sign or sealing").await);
    };
    if row.reaped {
        return Err(StagedError::Reaped(id));
    }
    if row.state == StagedState::Sealing.as_str() {
        let recorded = (
            row.author_pubkey.as_deref(),
            row.content_nonce.as_deref(),
            row.dependency_nonce.as_deref(),
            row.pre_signature.as_deref(),
        );
        let offered = (
            Some(pre.author_pubkey.as_slice()),
            Some(pre.content_nonce.as_slice()),
            Some(pre.dependency_nonce.as_slice()),
            Some(pre.pre_signature.as_slice()),
        );
        if recorded != offered {
            return Err(StagedError::PreSignMismatch(id));
        }
    }
    let digest = crypto::nonce_digest(&row.author, &pre.content_nonce);
    if !reserve_content_nonce(&mut tx, &digest, &row.act_id).await? {
        return Err(StagedError::ContentNonceReused(id));
    }
    let recorded = sqlx::query_scalar!(
        "UPDATE staged_writes
         SET state = 'sealing', author_pubkey = $2, content_nonce = $3,
             dependency_nonce = $4, pre_signature = $5,
             pre_signed_at = COALESCE(pre_signed_at, NOW()), updated_at = NOW()
         WHERE id = $1
         RETURNING pre_signed_at",
        id,
        &pre.author_pubkey,
        &pre.content_nonce,
        &pre.dependency_nonce,
        &pre.pre_signature,
    )
    .fetch_one(&mut *tx)
    .await?;
    let at = recorded.ok_or_else(|| {
        StagedError::Corrupt(
            id,
            "pre-commitment recorded without an authoring instant".into(),
        )
    })?;
    tx.commit().await?;
    Ok(at)
}

/// Reserves a content nonce's digest for one act, returning whether the
/// digest is this act's: newly reserved, or reserved by the same act
/// before (a retry of its leg). False means another act holds it. The
/// primary key serializes two concurrent reservations of one digest, so
/// exactly one act wins it.
pub async fn reserve_content_nonce(
    conn: &mut PgConnection,
    digest: &[u8; 32],
    act_id: &str,
) -> Result<bool, StagedError> {
    sqlx::query!(
        "INSERT INTO content_nonce_digests (digest, act_id) VALUES ($1, $2)
         ON CONFLICT (digest) DO NOTHING",
        digest.as_slice(),
        act_id,
    )
    .execute(&mut *conn)
    .await?;
    let holder = sqlx::query_scalar!(
        "SELECT act_id FROM content_nonce_digests WHERE digest = $1",
        digest.as_slice(),
    )
    .fetch_one(&mut *conn)
    .await?;
    Ok(holder == act_id)
}

/// Stores the host additions of the sealed verified act and moves the
/// write into `awaiting_approval`.
pub async fn record_sealed(pool: &PgPool, id: Uuid, act: &SealedAct) -> Result<(), StagedError> {
    let updated = sqlx::query!(
        "UPDATE staged_writes
         SET state = 'awaiting_approval', content_salt = $2, deps_salt = $3,
             content_commitment = $4, deps_commitment = $5, host_seal = $6,
             updated_at = NOW()
         WHERE id = $1 AND state = 'sealing'",
        id,
        &act.content_salt,
        &act.dependency_salt,
        &act.act.content_commitment,
        &act.act.dependency_commitment,
        &act.host_seal,
    )
    .execute(pool)
    .await?
    .rows_affected();
    if updated == 1 {
        return Ok(());
    }
    Err(missed_transition(pool, id, StagedState::Sealing.as_str()).await)
}

/// Returns a failed seal to `awaiting_pre_sign` so the device can retry,
/// taking the write's pending display rows with it in the same
/// transaction. The rows were staged against a pre-commitment the
/// substrate refused, so nothing was ever the author's content; leaving
/// them readable would publish a write that failed to seal. A retry of
/// the leg re-stages them — `stage_pending` is idempotent.
pub async fn revert_to_pre_sign(pool: &PgPool, id: Uuid) -> Result<(), StagedError> {
    let mut tx = pool.begin().await?;
    let reverted = sqlx::query_as!(
        StagedRows,
        "UPDATE staged_writes
         SET state = 'awaiting_pre_sign', updated_at = NOW()
         WHERE id = $1 AND state = 'sealing'
         RETURNING node_id, pre_signed_at",
        id,
    )
    .fetch_optional(&mut *tx)
    .await?;
    let Some(staged_rows) = reverted else {
        return Err(missed_transition(&mut *tx, id, StagedState::Sealing.as_str()).await);
    };
    discard_pending_content(&mut tx, std::iter::once(staged_rows)).await?;
    tx.commit().await?;
    Ok(())
}

/// Marks the approval relayed: `awaiting_approval` → `relaying`. Accepts a
/// retry from `relaying` (the substrate's approve is idempotent).
///
/// A relayed vouch Opinion is the moment the voucher's signing is taken,
/// so the same transaction tells the applicant (APPLICATION_APPROVED,
/// `notifications::write_approved`); any other write writes no row, and a
/// retry writes nothing twice.
///
/// The caller runs this once the host has accepted the approval it marked
/// sent ([`mark_approval_sent`]). The approval moment (`mark_approved`)
/// and the transition are one transaction, so no crash leaves an accepted
/// approval on a write that still reads `awaiting_approval` with no send
/// open. The moment is the host's fact and stands even when the
/// transition misses because the GC expired the write, or it landed,
/// between the relay and this call: the transaction then commits the
/// moment alone and the miss is returned.
pub async fn record_relaying(pool: &PgPool, id: Uuid) -> Result<(), StagedError> {
    let mut tx = pool.begin().await?;
    mark_approved_on(&mut tx, id).await?;
    let moved = transition(
        &mut tx,
        id,
        &[StagedState::AwaitingApproval, StagedState::Relaying],
        StagedState::Relaying,
    )
    .await;
    match moved {
        Ok(()) => {}
        Err(missed @ (StagedError::WrongState { .. } | StagedError::NotFound(_))) => {
            tx.commit().await?;
            return Err(missed);
        }
        Err(e) => return Err(e),
    }
    crate::notifications::write_approved(&mut tx, id).await?;
    tx.commit().await?;
    Ok(())
}

/// Holds an approval witness instead of relaying it: the write moves to
/// `relaying` — from the device's side the backend now drives it — with
/// the witness stored beside it until the settlement pass relays it. The
/// relay holds the admission Registration's leg 2 this way while its
/// address's funding is unsettled (auth.md "Funding"). A retry replaces
/// the stored witness.
pub async fn hold_approval(pool: &PgPool, id: Uuid, signature: &[u8]) -> Result<(), StagedError> {
    let updated = sqlx::query!(
        "UPDATE staged_writes
         SET state = 'relaying', held_approval_signature = $2, updated_at = NOW()
         WHERE id = $1 AND state IN ('awaiting_approval', 'relaying')",
        id,
        signature,
    )
    .execute(pool)
    .await?
    .rows_affected();
    if updated == 1 {
        return Ok(());
    }
    Err(missed_transition(pool, id, "awaiting_approval or relaying").await)
}

/// A held approval whose funding has settled: ready to relay.
#[derive(Debug, Clone)]
pub struct HeldApproval {
    pub id: Uuid,
    pub approval_signature: Vec<u8>,
}

/// Every held approval whose author's admission funding has settled —
/// all of them, not only those this pass settled, so a hold stored just
/// after a pass read the settlement is picked up by the next one. Writes
/// the GC expired are left alone: their act can no longer land.
pub async fn held_approvals_ready(pool: &PgPool) -> Result<Vec<HeldApproval>, StagedError> {
    Ok(sqlx::query!(
        r#"SELECT s.id, s.held_approval_signature AS "signature!"
           FROM staged_writes s
           JOIN auth_admission_fundings f ON f.address = s.author
           WHERE s.state = 'relaying'
             AND s.held_approval_signature IS NOT NULL
             AND f.settled_at IS NOT NULL
           ORDER BY s.updated_at"#,
    )
    .fetch_all(pool)
    .await?
    .into_iter()
    .map(|r| HeldApproval {
        id: r.id,
        approval_signature: r.signature,
    })
    .collect())
}

/// Records that an approval is being sent to the host, in a committed
/// write before the call: a crash, a transport error or a timeout after
/// the host took the approval leaves the mark standing, and the GC never
/// expires the write ([`expire_due`]). The host's answer settles the send:
/// [`record_relaying`] or [`release_held_approval`] when it accepted,
/// [`approval_refused`] when it refused.
///
/// The mark is a count of open sends, so a refusal of one send never takes
/// back another send of the same approval still in flight. Only a sealed
/// write in `awaiting_approval` or `relaying` the GC has not kept is
/// marked; any other is refused with its state, and nothing is sent. The
/// state guard and [`expire_due`]'s are one row's two updates, so they
/// serialize: a write marked first is never expired, and one expired first
/// is never sent.
///
/// The same statement stores the approval bytes the send carries, so no
/// crash leaves a mark without the bytes the server re-sends
/// ([`resend_candidates`]). A send that finds a re-send schedule running
/// keeps it — the back-off belongs to the write, not to the sender —
/// and one that finds none starts it `first_delay_secs` from now. A held
/// approval leaves its hold at its send: from then on it is a sent
/// approval like any other.
pub async fn mark_approval_sent(
    pool: &PgPool,
    id: Uuid,
    approval_signature: &[u8],
    first_delay_secs: i32,
) -> Result<(), StagedError> {
    let marked = sqlx::query!(
        "UPDATE staged_writes
         SET approval_sends_open = approval_sends_open + 1,
             sent_approval_signature = $2,
             approval_resend_at = COALESCE(approval_resend_at,
                                           NOW() + make_interval(secs => $3::INTEGER)),
             approval_resend_delay_secs = COALESCE(approval_resend_delay_secs, $3::INTEGER),
             held_approval_signature = NULLIF(held_approval_signature, $2),
             updated_at = NOW()
         WHERE id = $1 AND kept_at IS NULL AND content_commitment IS NOT NULL
           AND state IN ('awaiting_approval', 'relaying')",
        id,
        approval_signature,
        first_delay_secs,
    )
    .execute(pool)
    .await?
    .rows_affected();
    if marked == 1 {
        Ok(())
    } else {
        Err(missed_transition(pool, id, "awaiting_approval or relaying").await)
    }
}

/// Takes one send's mark back: the host definitely refused the approval,
/// so this send leaves nothing it could order.
pub async fn approval_refused(pool: &PgPool, id: Uuid) -> Result<(), StagedError> {
    sqlx::query!(
        "UPDATE staged_writes
         SET approval_sends_open = approval_sends_open - 1, updated_at = NOW()
         WHERE id = $1 AND approval_sends_open > 0",
        id,
    )
    .execute(pool)
    .await?;
    Ok(())
}

/// A write holding approval bytes — sent ([`mark_approval_sent`]) or held
/// ([`hold_approval`]) — as the server's re-send step reads it: the bytes,
/// the facts its stop rule decides on, and the row version the step's
/// next statement guards on.
#[derive(Clone)]
pub struct ResendCandidate {
    pub id: Uuid,
    pub act_id: String,
    pub state: String,
    /// The bytes of a send whose outcome the server has not settled.
    pub sent_signature: Option<Vec<u8>>,
    /// Whether an approval is held for its funding (never sent).
    pub held: bool,
    pub approved: bool,
    pub sends_open: i32,
    pub kept: bool,
    /// Whether the re-send's back-off has run out.
    pub due: bool,
    /// The row's version (`xmin`) at the read.
    pub version: String,
}

/// `Debug` shows the signature's length, never its bytes.
impl std::fmt::Debug for ResendCandidate {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        use common::redact::ByteLen;
        f.debug_struct("ResendCandidate")
            .field("id", &self.id)
            .field("act_id", &self.act_id)
            .field("state", &self.state)
            .field("sent_signature", &ByteLen::of_opt(&self.sent_signature))
            .field("held", &self.held)
            .field("approved", &self.approved)
            .field("sends_open", &self.sends_open)
            .field("kept", &self.kept)
            .field("due", &self.due)
            .finish()
    }
}

/// Every write holding approval bytes, sent or held, due or not: the
/// re-send step decides for each whether its stop rule ends it — and then
/// deletes the bytes — before it asks whether a re-send is due. The read
/// is one partial-index scan of the writes with bytes, which are only
/// those whose answer the server has not yet recorded or cleared.
pub async fn resend_candidates(pool: &PgPool) -> Result<Vec<ResendCandidate>, StagedError> {
    Ok(sqlx::query_as!(
        ResendCandidate,
        r#"SELECT id, act_id, state,
                  sent_approval_signature AS sent_signature,
                  held_approval_signature IS NOT NULL AS "held!",
                  approved_at IS NOT NULL AS "approved!",
                  approval_sends_open AS sends_open,
                  kept_at IS NOT NULL AS "kept!",
                  COALESCE(approval_resend_at <= NOW(), FALSE) AS "due!",
                  xmin::text AS "version!"
           FROM staged_writes
           WHERE sent_approval_signature IS NOT NULL OR held_approval_signature IS NOT NULL
           ORDER BY approval_resend_at NULLS LAST"#,
    )
    .fetch_all(pool)
    .await?)
}

/// Claims one due re-send: advances its back-off — doubled, capped at
/// `max_delay_secs` — in a committed write before the host is asked, so a
/// crash after the claim waits the new delay and a restart keeps it. The
/// claim holds only while the row is the version the step read: of two
/// passes that read it, the first claim changes the version and the
/// second finds nothing to claim (PostgreSQL re-checks an `UPDATE`'s
/// condition on the row version it waited for, "Read Committed Isolation
/// Level"). A row any other statement changed since the read is left for
/// the next pass, which decides on what it then reads.
pub async fn claim_resend(
    pool: &PgPool,
    id: Uuid,
    version: &str,
    max_delay_secs: i32,
) -> Result<bool, StagedError> {
    Ok(sqlx::query!(
        "UPDATE staged_writes
         SET approval_resend_delay_secs = LEAST(approval_resend_delay_secs * 2, $3::INTEGER),
             approval_resend_at = NOW()
                 + make_interval(secs => LEAST(approval_resend_delay_secs * 2, $3::INTEGER)),
             updated_at = NOW()
         WHERE id = $1 AND xmin::text = $2
           AND sent_approval_signature IS NOT NULL AND approval_resend_at <= NOW()",
        id,
        version,
        max_delay_secs,
    )
    .execute(pool)
    .await?
    .rows_affected()
        == 1)
}

/// Deletes a write's approval bytes, sent and held, with the re-send
/// schedule: the re-send step's stop. Given the version the step read,
/// it deletes only while the row is still that version, so a send marked
/// since — whose own answer is not known — keeps its bytes for the next
/// pass to decide on. Without a version it deletes whatever is there: the
/// host's answer to these bytes is the answer to every send of them.
/// Returns whether anything was deleted.
pub async fn stop_resending(
    pool: &PgPool,
    id: Uuid,
    version: Option<&str>,
) -> Result<bool, StagedError> {
    Ok(sqlx::query!(
        "UPDATE staged_writes
         SET sent_approval_signature = NULL, approval_resend_at = NULL,
             approval_resend_delay_secs = NULL, held_approval_signature = NULL,
             updated_at = NOW()
         WHERE id = $1 AND ($2::text IS NULL OR xmin::text = $2)
           AND (sent_approval_signature IS NOT NULL OR held_approval_signature IS NOT NULL)",
        id,
        version,
    )
    .execute(pool)
    .await?
    .rows_affected()
        == 1)
}

/// Whether the write's approval has left for the host, as the row records
/// it now: a send is open ([`mark_approval_sent`]), the host's acceptance
/// is recorded (`mark_approved`), or the write has moved past the
/// approval. This is the fact a write in `awaiting_approval` cannot show
/// on its state alone: between the mark and the recorded answer, and after
/// an answer that never came, the column still reads `awaiting_approval`
/// while the host may hold the approval and order the act.
///
/// A row that is gone answers false: the GC expires and deletes only
/// writes with no send open and no acceptance ([`expire_due`],
/// [`reap_expired`]).
pub async fn approval_left(pool: &PgPool, id: Uuid) -> Result<bool, StagedError> {
    Ok(sqlx::query_scalar!(
        r#"SELECT (approval_sends_open > 0
                   OR approved_at IS NOT NULL
                   OR state IN ('relaying', 'landed')) AS "left!"
           FROM staged_writes WHERE id = $1"#,
        id,
    )
    .fetch_optional(pool)
    .await?
    .unwrap_or(false))
}

/// Records that the host accepted the write's approval: the first moment
/// is kept, whatever state the write is in by now, and the send that
/// carried it is settled in the same statement, so no moment holds
/// neither mark. The GC reads both when it reaps an expired write
/// ([`reap_expired`]): an approved act can still be ordered, so its row
/// is kept.
async fn mark_approved(pool: &PgPool, id: Uuid) -> Result<(), StagedError> {
    let mut conn = pool.acquire().await?;
    mark_approved_on(&mut conn, id).await
}

/// [`mark_approved`] on the caller's connection, so [`record_relaying`]
/// writes the moment in the transaction that moves the state.
async fn mark_approved_on(conn: &mut PgConnection, id: Uuid) -> Result<(), StagedError> {
    sqlx::query!(
        "UPDATE staged_writes
         SET approved_at = COALESCE(approved_at, NOW()),
             approval_sends_open = GREATEST(approval_sends_open - 1, 0)
         WHERE id = $1",
        id,
    )
    .execute(conn)
    .await?;
    Ok(())
}

/// Clears a relayed hold — only the witness that was relayed, so a retry
/// that replaced it in the meantime keeps its own. The host accepted the
/// relayed witness, so the write is marked approved (`mark_approved`).
/// A held witness is marked sent ([`mark_approval_sent`]) only when its
/// relay calls the host; a hold alone sends nothing.
pub async fn release_held_approval(
    pool: &PgPool,
    id: Uuid,
    signature: &[u8],
) -> Result<(), StagedError> {
    mark_approved(pool, id).await?;
    sqlx::query!(
        "UPDATE staged_writes SET held_approval_signature = NULL, updated_at = NOW()
         WHERE id = $1 AND held_approval_signature = $2",
        id,
        signature,
    )
    .execute(pool)
    .await?;
    Ok(())
}

/// Clears a hold the host definitely refused — only the witness that was
/// refused, so a retry that replaced it in the meantime keeps its own. The
/// settlement pass relays every hold it finds ([`held_approvals_ready`]),
/// so a refused hold left in place would be sent again on every pass. The
/// write stays in `relaying` with nothing held; with no send open and no
/// acceptance, the collection expires it at its horizon ([`expire_due`]).
pub async fn refuse_held_approval(
    pool: &PgPool,
    id: Uuid,
    signature: &[u8],
) -> Result<(), StagedError> {
    sqlx::query!(
        "UPDATE staged_writes SET held_approval_signature = NULL, updated_at = NOW()
         WHERE id = $1 AND held_approval_signature = $2",
        id,
        signature,
    )
    .execute(pool)
    .await?;
    Ok(())
}

/// Carries freshly prepared writes with their author's application:
/// `awaiting_pre_sign` → `carried`. The prepare that made them ran as for
/// any write; carrying is what holds them back from signing until the
/// landing completes their dependencies.
///
/// The carry takes the account lock the landing takes
/// ([`crate::auth::lock_account`]) in the caller's transaction, and carries
/// only while the account is an applicant: a carry and the landing that
/// releases the batch serialize, and a carry that comes after the landing
/// carries nothing, where it would otherwise stay carried with nothing
/// left to release it.
pub async fn carry(
    conn: &mut PgConnection,
    account: Uuid,
    ids: &[Uuid],
) -> Result<u64, StagedError> {
    if !crate::auth::lock_account(conn, account).await? {
        return Ok(0);
    }
    Ok(sqlx::query!(
        "UPDATE staged_writes s
         SET state = 'carried', carried = TRUE, updated_at = NOW()
         FROM user_credentials c
         WHERE c.actor_id = $1 AND c.account_state = 'applicant'
           AND s.actor_id = $1 AND s.id = ANY($2) AND s.state = 'awaiting_pre_sign'",
        account,
        ids,
    )
    .execute(&mut *conn)
    .await?
    .rows_affected())
}

/// The families an actor holds carried acts of — the once-each rule's
/// read: an applicant carries at most one post, one Opinion and one
/// Affinity.
pub async fn carried_families(
    executor: impl PgExecutor<'_>,
    actor_id: Uuid,
) -> Result<Vec<String>, StagedError> {
    Ok(sqlx::query_scalar!(
        "SELECT DISTINCT family FROM staged_writes WHERE actor_id = $1 AND state = 'carried'",
        actor_id,
    )
    .fetch_all(executor)
    .await?)
}

/// One staged write promoted by an ingested epoch — the confirm hook for
/// the flows built on top (landing an applicant, promoting display rows).
#[derive(Debug, Clone)]
pub struct PromotedWrite {
    pub id: Uuid,
    pub actor_id: Uuid,
    pub act_id: String,
    pub family: String,
}

/// Confirm: marks every staged write among an epoch's acts as `landed`,
/// returning the promoted rows. Runs inside the ingestion's transaction
/// ([`crate::mirror::ingest_epoch`]), so no committed state holds an
/// act in the mirror while its staged write still counts as in flight. It
/// is that transaction's first write, so each staged row is taken once, at
/// the lock it ends on, rather than shared by the carriage step and then
/// upgraded.
///
/// It cannot deadlock with a redaction, though the two take their rows in
/// opposite orders: the redaction locks the act's carriage row first and
/// the staged row second (`redaction::reduce_in`), and this transaction
/// comes to the carriage row holding the staged one. That rests on three
/// facts: the carriage step is an `INSERT ... ON CONFLICT DO NOTHING`,
/// which does not wait on a committed row that is only locked; a redaction
/// writes the carriage row only once it holds the staged row; and a
/// redaction's transaction takes one act, so it never waits for a second
/// staged row while holding a first. An ingestion statement that updates
/// or locks an existing carriage row, or one transaction redacting several
/// acts, would break it.
///
/// Another transaction that locks several staged rows can still take them
/// in another order than this one (an applicant's deletion does,
/// [`crate::auth::delete_applicant_account`]). PostgreSQL then ends one of
/// the two; an ingestion ended so rolls back whole and the next pass runs
/// it again.
///
/// Matching is by the act identifier — a record landing after its staged
/// write expired still promotes, display rows and all (the mirror governs;
/// late landing wins). The payload it needs is still on the expired row:
/// expiry stops serving the content. Past the reap, the row of a write
/// whose approval was sent is still there ([`reap_expired`]): it promotes
/// whole from its pair in carriage, or reduced when a redaction reaped it.
/// Any other write has no row to match and its record stays unpromoted.
pub(crate) async fn promote_landed(
    conn: &mut PgConnection,
    act_ids: &[String],
) -> Result<Vec<PromotedWrite>, sqlx::Error> {
    sqlx::query_as!(
        PromotedWrite,
        "UPDATE staged_writes
         SET state = 'landed', updated_at = NOW()
         WHERE state <> 'landed' AND act_id = ANY($1)
         RETURNING id, actor_id, act_id, family",
        act_ids,
    )
    .fetch_all(conn)
    .await
}

/// Marks every staged write that is not `landed` while the mirror holds
/// its act, whatever its epoch, returning the marked rows. The mirror
/// governs, and `promote_landed` marks an epoch's writes only while that
/// epoch is ingested, so a row whose mark is missing behind the cursor is
/// found by nothing else: left alone it counts beside its own record in
/// every read that adds the acts in flight.
///
/// Every pass runs this, idle ones included, and landed rows are never
/// collected, so it reads the unlanded rows alone, through
/// `staged_writes_unlanded_idx`, and looks each one up in the mirror.
pub async fn promote_mirrored(pool: &PgPool) -> Result<Vec<PromotedWrite>, StagedError> {
    Ok(sqlx::query_as!(
        PromotedWrite,
        "UPDATE staged_writes s
         SET state = 'landed', updated_at = NOW()
         WHERE s.state <> 'landed'
           AND EXISTS (SELECT 1 FROM mirror_records r WHERE r.record_id = s.act_id)
         RETURNING s.id, s.actor_id, s.act_id, s.family",
    )
    .fetch_all(pool)
    .await?)
}

/// Landed profile updates whose version row is still pending: writes
/// `promote_landed` marked `landed` whose confirm-side promotion never
/// completed — it failed, or the pass that marked them ended before it
/// ran. No later pass marks them again, since they are already landed, so
/// this is how the landing pass finds them.
///
/// Driven from the pending side, which holds only in-flight updates: the
/// row is named by the write's actor and authoring instant, as
/// `profile::land_profile_version` names it.
pub async fn landed_with_pending_profile(pool: &PgPool) -> Result<Vec<PromotedWrite>, StagedError> {
    let rows = sqlx::query!(
        "SELECT s.id, s.actor_id, s.act_id, s.family
         FROM actor_profile_versions v
         JOIN staged_writes s
           ON s.actor_id = v.actor_id AND s.pre_signed_at = v.created_at
         WHERE v.pending
           AND s.state = 'landed'
           AND s.family = $1
           AND cardinality(s.asserted_parents) > 0
         ORDER BY s.act_id",
        Family::Registration.as_str(),
    )
    .fetch_all(pool)
    .await?;
    Ok(rows
        .into_iter()
        .map(|r| PromotedWrite {
            id: r.id,
            actor_id: r.actor_id,
            act_id: r.act_id,
            family: r.family,
        })
        .collect())
}

/// Landed content writes whose display row is still pending: a new post
/// or comment, or an edit of one, that `promote_landed` marked `landed`
/// and whose confirm-side promotion never completed — the twin of
/// [`landed_with_pending_profile`]. Every such write owns a pending
/// version row: a new node's genesis version and an edit's version are
/// both named by the node and the write's authoring instant, as
/// `content::land_post_version` / `land_comment_version` name them, and a
/// new node's entity row lands in the same transaction as that version.
///
/// Driven from the pending versions, joined to the write on its node
/// (`staged_writes_node_idx`), each version table paired with the family
/// that writes it.
pub async fn landed_with_pending_content(pool: &PgPool) -> Result<Vec<PromotedWrite>, StagedError> {
    let rows = sqlx::query!(
        r#"SELECT s.id AS "id!", s.actor_id AS "actor_id!",
                  s.act_id AS "act_id!", s.family AS "family!"
           FROM (SELECT post_id AS node_id, created_at, $1::text AS family
                 FROM post_versions WHERE pending
                 UNION ALL
                 SELECT comment_id, created_at, $2::text
                 FROM comment_versions WHERE pending) v
           JOIN staged_writes s
             ON s.node_id = v.node_id
            AND s.pre_signed_at = v.created_at
            AND s.family = v.family
           WHERE s.state = 'landed'
           ORDER BY s.act_id"#,
        Family::Publish.as_str(),
        Family::Review.as_str(),
    )
    .fetch_all(pool)
    .await?;
    Ok(rows
        .into_iter()
        .map(|r| PromotedWrite {
            id: r.id,
            actor_id: r.actor_id,
            act_id: r.act_id,
            family: r.family,
        })
        .collect())
}

/// Landed profile updates that own no version row at all: a write that
/// landed after expiry took its pending row ([`expire_due`]), so only the
/// promotion's insert branch writes one, and that insert never committed.
/// [`landed_with_pending_profile`] cannot see them, having no pending row
/// to start from.
///
/// A write whose carriage is reduced is left out: its landing builds no
/// row ([`load_promotable`]'s reaped case, or a redaction during the
/// promotion), so nothing is missing.
///
/// Driven from the landed writes, which no index narrows: the read scans
/// `staged_writes` and probes each landed update's instant.
pub async fn landed_without_profile_row(pool: &PgPool) -> Result<Vec<PromotedWrite>, StagedError> {
    let rows = sqlx::query!(
        "SELECT s.id, s.actor_id, s.act_id, s.family
         FROM staged_writes s
         WHERE s.state = 'landed'
           AND s.family = $1
           AND cardinality(s.asserted_parents) > 0
           AND s.pre_signed_at IS NOT NULL
           AND NOT EXISTS (SELECT 1 FROM actor_profile_versions v
                           WHERE v.actor_id = s.actor_id
                             AND v.created_at = s.pre_signed_at)
           AND NOT EXISTS (SELECT 1 FROM act_payloads c
                           WHERE c.act_id = s.act_id AND c.payload_state = 'reduced')
         ORDER BY s.act_id",
        Family::Registration.as_str(),
    )
    .fetch_all(pool)
    .await?;
    Ok(rows
        .into_iter()
        .map(|r| PromotedWrite {
            id: r.id,
            actor_id: r.actor_id,
            act_id: r.act_id,
            family: r.family,
        })
        .collect())
}

/// Landed content writes that own no version row at all — the content
/// twin of [`landed_without_profile_row`]: a new post or comment, or an
/// edit, whose version is named by the write's node and authoring instant
/// as in [`landed_with_pending_content`], and whose pending row was gone
/// when it landed — expiry took it, or the expiry of the node it replies
/// to (`content::discard_pending_many`) — so that only the promotion's
/// insert writes one, and the insert never committed.
pub async fn landed_without_content_row(pool: &PgPool) -> Result<Vec<PromotedWrite>, StagedError> {
    let rows = sqlx::query!(
        "SELECT s.id, s.actor_id, s.act_id, s.family
         FROM staged_writes s
         WHERE s.state = 'landed'
           AND s.family IN ($1, $2)
           AND s.node_id IS NOT NULL
           AND s.pre_signed_at IS NOT NULL
           AND NOT EXISTS (SELECT 1 FROM post_versions v
                           WHERE s.family = $1
                             AND v.post_id = s.node_id
                             AND v.created_at = s.pre_signed_at)
           AND NOT EXISTS (SELECT 1 FROM comment_versions v
                           WHERE s.family = $2
                             AND v.comment_id = s.node_id
                             AND v.created_at = s.pre_signed_at)
           AND NOT EXISTS (SELECT 1 FROM act_payloads c
                           WHERE c.act_id = s.act_id AND c.payload_state = 'reduced')
         ORDER BY s.act_id",
        Family::Publish.as_str(),
        Family::Review.as_str(),
    )
    .fetch_all(pool)
    .await?;
    Ok(rows
        .into_iter()
        .map(|r| PromotedWrite {
            id: r.id,
            actor_id: r.actor_id,
            act_id: r.act_id,
            family: r.family,
        })
        .collect())
}

/// Expires one staged write immediately — the terminal path for a
/// handshake that can never complete (a seal lost before it was stored).
///
/// A write already in a terminal state is refused as `WrongState`, not as
/// `NotFound`: the row is there, and saying otherwise would send a caller
/// looking for a write it is holding. Its one caller is the seal leg, on a
/// write in `sealing`, which no approval has left: [`mark_approval_sent`]
/// marks only a write in `awaiting_approval` or `relaying`.
pub async fn expire_one(pool: &PgPool, id: Uuid, current_epoch: i64) -> Result<(), StagedError> {
    let mut tx = pool.begin().await?;
    let expired = sqlx::query_as!(
        StagedRows,
        "UPDATE staged_writes
         SET state = 'expired', expired_epoch = $2, updated_at = NOW()
         WHERE id = $1 AND state NOT IN ('landed', 'expired')
         RETURNING node_id, pre_signed_at",
        id,
        current_epoch,
    )
    .fetch_optional(&mut *tx)
    .await?;
    let Some(expired) = expired else {
        return Err(missed_transition(&mut *tx, id, "neither landed nor expired").await);
    };
    discard_pending_content(&mut tx, std::iter::once(expired)).await?;
    tx.commit().await?;
    Ok(())
}

/// Why one named write cannot be withdrawn.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum WithdrawRefusal {
    /// No write of this author's by that id: unknown, someone else's, or
    /// one the reap or a redaction ended. One answer for all of them.
    Unknown,
    /// Not a plain stance record: only an opinion, a walk-back or a vouch
    /// is withdrawn.
    NotAStance,
    /// Carried with the author's application, whether or not the landing
    /// has released it.
    Carried,
    /// Its approval was sent, is held for the host, or was accepted: the
    /// act may still be ordered.
    ApprovalLeft,
    /// Already terminal: landed or expired.
    Ended(StagedState),
}

/// What a withdrawal did: every named write, or none.
#[derive(Debug, Clone)]
pub enum Withdrawal {
    /// The withdrawn writes, in the order first named.
    Withdrawn(Vec<StagedWrite>),
    /// Nothing changed; each write that stood in the way, and why.
    Refused(Vec<(Uuid, WithdrawRefusal)>),
}

/// Withdraws an author's own staged stance writes while no approval of them
/// was sent: all of them, or none. The withdrawn writes expire with
/// `withdrawn_at` set, and what declares one of them expires in the same
/// transaction, as behind any dead dependency ([`expire_due`]).
///
/// The named rows are locked in id order, then checked, then changed. The
/// send mark ([`mark_approval_sent`]) updates the same row under a guard on
/// its state, so the two serialize: a write marked first is refused here,
/// and one withdrawn first is never sent.
///
/// The approval counts as left while a hold or a sent approval's bytes are
/// on the row, even after the host's refusal: the re-send step deletes
/// those bytes, and until it did the server could still send them.
pub async fn withdraw(
    pool: &PgPool,
    actor_id: Uuid,
    ids: &[Uuid],
) -> Result<Withdrawal, StagedError> {
    let mut named: Vec<Uuid> = Vec::with_capacity(ids.len());
    for id in ids {
        if !named.contains(id) {
            named.push(*id);
        }
    }
    let mut tx = pool.begin().await?;
    let rows = sqlx::query!(
        r#"SELECT id, state, carried,
                  (family IN ('opinion', 'affinity') AND middle IS NULL
                   AND octet_length(payload) = 0) AS "stance!",
                  (approval_sends_open > 0
                   OR approved_at IS NOT NULL
                   OR held_approval_signature IS NOT NULL
                   OR sent_approval_signature IS NOT NULL) AS "left!"
           FROM staged_writes
           WHERE id = ANY($1) AND actor_id = $2 AND payload IS NOT NULL
           ORDER BY id
           FOR UPDATE"#,
        &named,
        actor_id,
    )
    .fetch_all(&mut *tx)
    .await?;

    let mut refusals = Vec::new();
    for id in &named {
        let refusal = match rows.iter().find(|r| r.id == *id) {
            None => Some(WithdrawRefusal::Unknown),
            Some(r) => {
                let state = StagedState::parse(&r.state)
                    .ok_or_else(|| StagedError::Corrupt(*id, "state".to_string()))?;
                withdraw_refusal(state, r.stance, r.carried, r.left)
            }
        };
        refusals.extend(refusal.map(|refusal| (*id, refusal)));
    }
    if !refusals.is_empty() {
        return Ok(Withdrawal::Refused(refusals));
    }

    let current_epoch =
        sqlx::query_scalar!("SELECT last_epoch FROM mirror_epoch_cursor WHERE singleton")
            .fetch_one(&mut *tx)
            .await?;
    let withdrawn = sqlx::query!(
        "UPDATE staged_writes
         SET state = 'expired', expired_epoch = $2, withdrawn_at = NOW(), updated_at = NOW()
         WHERE id = ANY($1)
         RETURNING act_id, node_id, pre_signed_at",
        &named,
        current_epoch,
    )
    .fetch_all(&mut *tx)
    .await?;
    let dead = withdrawn.iter().map(|w| w.act_id.clone()).collect();
    let mut expired: Vec<StagedRows> = withdrawn
        .into_iter()
        .map(|w| StagedRows {
            node_id: w.node_id,
            pre_signed_at: w.pre_signed_at,
        })
        .collect();
    expired.extend(expire_dependents(&mut tx, current_epoch, dead, false).await?);
    discard_pending_content(&mut tx, expired.into_iter()).await?;

    let mut writes = Vec::with_capacity(named.len());
    for id in named {
        writes.push(load_in(&mut tx, id).await?);
    }
    tx.commit().await?;
    Ok(Withdrawal::Withdrawn(writes))
}

/// Why a write of the author's own cannot be withdrawn, or None when it
/// can. `left` is any trace of an approval on the row.
fn withdraw_refusal(
    state: StagedState,
    stance: bool,
    carried: bool,
    left: bool,
) -> Option<WithdrawRefusal> {
    if !stance {
        return Some(WithdrawRefusal::NotAStance);
    }
    match state {
        StagedState::Landed | StagedState::Expired => Some(WithdrawRefusal::Ended(state)),
        StagedState::Carried => Some(WithdrawRefusal::Carried),
        StagedState::Relaying => Some(WithdrawRefusal::ApprovalLeft),
        StagedState::AwaitingPreSign | StagedState::Sealing | StagedState::AwaitingApproval => {
            if carried {
                Some(WithdrawRefusal::Carried)
            } else if left {
                Some(WithdrawRefusal::ApprovalLeft)
            } else {
                None
            }
        }
    }
}

/// GC, first phase: expires every unlanded staged write prepared at least
/// `gc_after_epochs` epochs ago whose approval never left for the host,
/// taking whatever it had on screen while pending with it in the same
/// transaction. The content leaves every reader's view at once — on the
/// graph nothing ever existed (substrate.md §6) — while the row itself
/// remains until the reap: a device polling a lost handshake sees the
/// terminal state rather than a vanished id, and the payload stays with
/// it, invisible, so a record that lands late can still be promoted.
///
/// The horizon never expires two kinds of write. A carried act, which the
/// server holds for its author until the landing however long that takes
/// (auth.md "Application"). And a write whose approval may have reached
/// the host — a send is open ([`mark_approval_sent`]) or the host's
/// acceptance is recorded (`mark_approved`): an approved act has no
/// expiry at the host, so it may still be ordered, and only its landing
/// or the host's answer to the same approval sent again settles it
/// ([`approval_left`]). A definite refusal takes the send back
/// ([`approval_refused`]), and the write is then expired as any other.
///
/// A write that declares a dependency collected before any approval of it
/// left expires in the same pass, whatever its own horizon and whether or
/// not its own approval left: the relay never approves an expired write,
/// so that dependency can never be ordered, and the host orders no act
/// ahead of its dependencies (layer1-interface.md §8.2). This is the one
/// way a write whose approval left is expired. A walk-back netting such a
/// dependency would otherwise stay pending beside it, and the author's own
/// read would net the walk-back alone — the negation of what it cancelled.
/// The pass repeats until no write moves, and a write it expired is a dead
/// dependency in turn, approved or not, so a chain of dependents goes
/// together.
pub async fn expire_due(
    pool: &PgPool,
    current_epoch: i64,
    gc_after_epochs: i64,
) -> Result<u64, StagedError> {
    let mut tx = pool.begin().await?;
    let mut expired = sqlx::query_as!(
        StagedRows,
        "UPDATE staged_writes
         SET state = 'expired', expired_epoch = $1, updated_at = NOW()
         WHERE state NOT IN ('landed', 'expired', 'carried')
           AND prepared_epoch + $2 <= $1
           AND approved_at IS NULL AND approval_sends_open = 0
         RETURNING node_id, pre_signed_at",
        current_epoch,
        gc_after_epochs,
    )
    .fetch_all(&mut *tx)
    .await?;
    expired.extend(expire_dependents(&mut tx, current_epoch, Vec::new(), true).await?);
    let count = expired.len() as u64;
    discard_pending_content(&mut tx, expired.into_iter()).await?;
    tx.commit().await?;
    Ok(count)
}

/// Expires every live write behind a dead one, until no write moves, and
/// returns the display rows they owned. The dead are the acts named in
/// `dead` and each write this expires. With `sweep` they are also every
/// expired write no approval of which left, which is the collection's
/// question; a withdrawal asks only behind its own acts.
async fn expire_dependents(
    conn: &mut PgConnection,
    current_epoch: i64,
    mut dead: Vec<String>,
    sweep: bool,
) -> Result<Vec<StagedRows>, StagedError> {
    let mut expired = Vec::new();
    loop {
        let dependents = sqlx::query!(
            "UPDATE staged_writes w
             SET state = 'expired', expired_epoch = $1, updated_at = NOW()
             WHERE w.state NOT IN ('landed', 'expired', 'carried')
               AND (w.deps && $2::text[]
                    OR ($3::boolean AND EXISTS (
                        SELECT 1 FROM staged_writes d
                        WHERE d.act_id = ANY (w.deps)
                          AND d.state = 'expired'
                          AND d.approved_at IS NULL
                          AND d.approval_sends_open = 0
                    )))
             RETURNING act_id, node_id, pre_signed_at",
            current_epoch,
            &dead,
            sweep,
        )
        .fetch_all(&mut *conn)
        .await?;
        if dependents.is_empty() {
            return Ok(expired);
        }
        dead = dependents.iter().map(|w| w.act_id.clone()).collect();
        expired.extend(dependents.into_iter().map(|w| StagedRows {
            node_id: w.node_id,
            pre_signed_at: w.pre_signed_at,
        }));
    }
}

/// The display side of expiry: every node an expired write owned loses
/// the pending rows *that write* staged, named by the authoring instant
/// they were written under. A write that puts no display row on screen
/// (an admission Registration, Attach) carries no node id, and one that
/// never reached its pre-commitment staged nothing — neither has anything
/// to discard.
async fn discard_pending_content(
    tx: &mut sqlx::Transaction<'_, sqlx::Postgres>,
    nodes: impl Iterator<Item = StagedRows>,
) -> Result<(), StagedError> {
    let (ids, instants): (Vec<Uuid>, Vec<_>) =
        nodes.filter_map(|s| s.node_id.zip(s.pre_signed_at)).unzip();
    crate::content::discard_pending_many(tx, &ids, &instants).await?;
    Ok(())
}

/// The display rows one staged write owns: the node it minted or edited,
/// and the authoring instant its rows carry.
struct StagedRows {
    node_id: Option<Uuid>,
    pre_signed_at: Option<chrono::DateTime<chrono::Utc>>,
}

/// The staged copy of an act's payload, as a redaction finds it: locked,
/// so nothing promotes or relays it while the redaction archives and
/// reaps it.
#[derive(Clone)]
pub struct StagedCopy {
    pub id: Uuid,
    pub state: String,
    pub carried: bool,
    /// None once reaped.
    pub payload: Option<Vec<u8>>,
    /// None once reaped, and before the pre-commitment leg.
    pub content_nonce: Option<Vec<u8>>,
    pub content_salt: Option<Vec<u8>>,
    pub content_commitment: Option<Vec<u8>>,
}

/// `Debug` shows the lengths of the payload and the content nonce, never
/// their bytes.
impl std::fmt::Debug for StagedCopy {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        use common::redact::ByteLen;
        f.debug_struct("StagedCopy")
            .field("id", &self.id)
            .field("state", &self.state)
            .field("carried", &self.carried)
            .field("payload", &ByteLen::of_opt(&self.payload))
            .field("content_nonce", &ByteLen::of_opt(&self.content_nonce))
            .field("content_salt", &self.content_salt)
            .field("content_commitment", &self.content_commitment)
            .finish()
    }
}

/// One staged act of a revision chain: the act, where its handshake
/// stands, and the authoring instant its display rows carry once signed.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct StagedChainAct {
    pub act_id: String,
    pub state: String,
    pub pre_signed_at: Option<chrono::DateTime<chrono::Utc>>,
}

/// Every staged act of one author's revision chain on one node, in every
/// state: the in-flight half of the chain the mirror's
/// `chain_records` holds the landed half of. The selection is the same
/// one — the node's family, the act's own target the node — so a landed
/// act appears in both and an act still in flight in this one only.
/// Oldest first by authoring sequence.
pub async fn chain_acts(
    conn: &mut PgConnection,
    actor_id: Uuid,
    family: Family,
    node: &str,
) -> Result<Vec<StagedChainAct>, StagedError> {
    Ok(sqlx::query_as!(
        StagedChainAct,
        "SELECT act_id, state, pre_signed_at
         FROM staged_writes
         WHERE actor_id = $1 AND family = $2 AND target = $3
         ORDER BY seq",
        actor_id,
        family.as_str(),
        node,
    )
    .fetch_all(conn)
    .await?)
}

/// One act's staged row, as removal scopes it: the act's family, author
/// and target, and where its handshake stands. None when no row stages
/// the act.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct StagedAct {
    pub act_id: String,
    pub author: String,
    pub family: String,
    pub target: String,
    pub state: String,
    pub pre_signed_at: Option<chrono::DateTime<chrono::Utc>>,
}

/// Reads one act's staged row by its act identifier.
pub async fn staged_act(pool: &PgPool, act_id: &str) -> Result<Option<StagedAct>, StagedError> {
    Ok(sqlx::query_as!(
        StagedAct,
        "SELECT act_id, author, family, target, state, pre_signed_at
         FROM staged_writes WHERE act_id = $1",
        act_id,
    )
    .fetch_optional(pool)
    .await?)
}

/// Holds one staged write `FOR SHARE` on the caller's transaction and
/// refuses it if a redaction has reaped it ([`StagedError::Reaped`]).
///
/// Pre-commitment staging writes display rows from bytes it loaded
/// before this transaction. A redaction can reap the write after its leg
/// was recorded and before staging. The share lock conflicts with the
/// redaction's `FOR UPDATE` ([`lock_copy`]), so a reap committed before
/// staging is seen: this waits for it and then reads the reaped version.
///
/// The reverse order is not covered. When staging holds the lock, the
/// redaction waits for it, but a content removal resolves its display
/// entity before its transaction begins and tombstones only an entity it
/// found, so a post or a revision staged after that resolution survives
/// the reap. A profile version is backstopped by account deletion's
/// [`crate::deletion::close`], which blanks every open version row.
///
/// The caller takes this lock before any other lock in the transaction,
/// so the order matches the redaction's: staged row first, then node or
/// profile rows.
pub async fn lock_unreaped(conn: &mut PgConnection, id: Uuid) -> Result<(), StagedError> {
    let reaped = sqlx::query_scalar!(
        "SELECT payload IS NULL AS \"reaped!\" FROM staged_writes WHERE id = $1 FOR SHARE",
        id,
    )
    .fetch_optional(conn)
    .await?;
    match reaped {
        None => Err(StagedError::NotFound(id)),
        Some(true) => Err(StagedError::Reaped(id)),
        Some(false) => Ok(()),
    }
}

/// Locks and reads the staged write of one act, if any row stages it.
pub async fn lock_copy(
    conn: &mut PgConnection,
    act_id: &str,
) -> Result<Option<StagedCopy>, StagedError> {
    Ok(sqlx::query_as!(
        StagedCopy,
        "SELECT id, state, carried, payload, content_nonce, content_salt, content_commitment
         FROM staged_writes WHERE act_id = $1
         FOR UPDATE",
        act_id,
    )
    .fetch_optional(conn)
    .await?)
}

/// The redaction reap: the staged row of `act_id` keeps its structure and
/// loses the payload, its content salt and its content nonce — the three
/// values that would reopen the content (data-model.md "Staged writes").
/// The dependency nonce stays with the pre-commitment leg: the host holds
/// it beside the dependency list, and it opens no content.
///
/// Every state but `carried` is reaped, landed rows included: promotion
/// only flips the state, so a landed row still holds the bytes the
/// carriage row was promoted from, and leaving them would make the
/// reduction a lie. A carried act is never reaped; it is deleted outright
/// with its account. Idempotent: a reaped row is not touched again, so
/// the reap moment stays the first one.
///
/// A full-empty payload is not reaped. Its content nonce conceals
/// nothing, as with the genesis nonces, and a reaped row could no longer
/// say the payload was empty: the landing would record a reduced carriage
/// row and mark an act that carried no bytes.
pub async fn reap_payload(conn: &mut PgConnection, act_id: &str) -> Result<u64, StagedError> {
    Ok(sqlx::query!(
        "UPDATE staged_writes
         SET payload = NULL, content_salt = NULL, content_nonce = NULL,
             payload_reaped_at = NOW(), updated_at = NOW()
         WHERE act_id = $1 AND state <> 'carried' AND length(payload) > 0",
        act_id,
    )
    .execute(conn)
    .await?
    .rows_affected())
}

/// GC, second phase: reaps expired rows another `gc_after_epochs` epochs
/// after expiry, returning how many it reaped.
///
/// The host can still hold an approved act and order it later. Its
/// author may not be able to pay yet, or a dependency may be missing.
/// [`expire_due`] does not expire such a write; the keeps below serve any
/// expired row that holds one all the same. The reap keeps the row of
/// every write whose approval was sent — accepted by the host
/// (`approved_at`), or sent with no refusal back ([`mark_approval_sent`])
/// — unless its act carries an empty payload. A kept row is the act's
/// structure, and holds what the act's late landing, its redaction and an
/// ordering fraud proof read. The landing reads the body, the author's
/// actor, the node and the authoring instant its display rows carry, and
/// the dependency list its notifications read. The redaction reads the
/// content commitment, its archive's witness while no record has landed.
/// The fraud proof reads the dependency opening: the list, the dependency
/// nonce and the dependency salt, against the dependency commitment, all
/// kept with the rest of the pre-commitment leg. The host seal leaves with
/// the write.
///
/// A kept write with a non-empty payload keeps custody of it: its content
/// pair (payload, content nonce, content salt) moves into carriage. A kept
/// write a redaction already reaped has no pair left; its reduced carriage
/// row is the redaction's. Either way a late landing lands from the row,
/// whole or reduced. Every other expired row is deleted: a write never
/// sealed, sealed but never sent, a held approval never relayed, and an
/// approved empty payload, which carries nothing a landing would need. That
/// last kind can go while its send is still open; nothing rests on the send
/// being closed: the only write whose approval left that expires is one
/// behind a dead dependency, which the host can never order, and the write
/// expiring is already a stop of the server's re-send, whose pass deletes
/// the approval bytes ([`stop_resending`]) — normally long before this
/// reap, which comes `gc_after_epochs` epochs after the expiry.
///
/// The delete waits for a removal by CoGra, which archives what an author
/// signed before it takes it: the acts of a piece whose order is open
/// ([`crate::content_removal`]) and every write of an account whose
/// deletion CoGra claimed and has not finished stay until the run is over.
/// No run waits for a row to be deleted, so none of them stays for good.
///
/// The keeps and the delete are one transaction. The custody move locks
/// each staged row `FOR UPDATE` before it writes carriage, the order a
/// redaction takes ([`lock_copy`]), so the two serialize on the staged row.
/// A redaction that holds the row first reaps it, and then it no longer
/// qualifies for custody. One that comes second finds the pair in
/// carriage. A record already in the mirror whose row is still expired is
/// marked in the same statement, as a late carriage row always marks its
/// record. The delete names what it deletes in its own condition, so a row
/// a redaction or a send reaches between the statements is left for the
/// next pass rather than deleted.
pub async fn reap_expired(
    pool: &PgPool,
    current_epoch: i64,
    gc_after_epochs: i64,
) -> Result<u64, StagedError> {
    let mut tx = pool.begin().await?;
    let reaped = reap_expired_in(&mut tx, current_epoch, gc_after_epochs).await?;
    tx.commit().await?;
    Ok(reaped)
}

/// The reap on the caller's transaction — [`reap_expired`] is this in a
/// transaction of its own.
pub async fn reap_expired_in(
    tx: &mut PgConnection,
    current_epoch: i64,
    gc_after_epochs: i64,
) -> Result<u64, StagedError> {
    let custodied = sqlx::query!(
        "WITH due AS (
             SELECT id, act_id, payload, content_nonce, content_salt
             FROM staged_writes
             WHERE state = 'expired' AND expired_epoch + $2 <= $1
               AND kept_at IS NULL
               AND (approved_at IS NOT NULL OR approval_sends_open > 0)
               AND length(payload) > 0
               AND content_nonce IS NOT NULL AND content_salt IS NOT NULL
             FOR UPDATE
         ), carried AS (
             INSERT INTO act_payloads (act_id, payload, content_nonce, content_salt)
             SELECT act_id, payload, content_nonce, content_salt FROM due
             ON CONFLICT (act_id) DO NOTHING
         ), marked AS (
             UPDATE mirror_records r SET payload_marked = TRUE
             FROM due WHERE r.record_id = due.act_id AND NOT r.payload_marked
         )
         UPDATE staged_writes s
         SET payload = NULL, content_nonce = NULL, content_salt = NULL, host_seal = NULL,
             payload_custodied_at = NOW(), kept_at = NOW(), updated_at = NOW()
         FROM due WHERE s.id = due.id",
        current_epoch,
        gc_after_epochs,
    )
    .execute(&mut *tx)
    .await?
    .rows_affected();
    let kept_reaped = sqlx::query!(
        "UPDATE staged_writes
         SET host_seal = NULL, kept_at = NOW(), updated_at = NOW()
         WHERE state = 'expired' AND expired_epoch + $2 <= $1
           AND kept_at IS NULL
           AND (approved_at IS NOT NULL OR approval_sends_open > 0)
           AND payload_reaped_at IS NOT NULL",
        current_epoch,
        gc_after_epochs,
    )
    .execute(&mut *tx)
    .await?
    .rows_affected();
    let deleted = sqlx::query!(
        "DELETE FROM staged_writes
         WHERE state = 'expired' AND expired_epoch + $2 <= $1
           AND kept_at IS NULL
           AND NOT ((approved_at IS NOT NULL OR approval_sends_open > 0)
                    AND (payload IS NULL OR length(payload) > 0))
           AND NOT EXISTS (
               SELECT 1 FROM content_removals r
               WHERE r.finished_at IS NULL AND r.author_id = staged_writes.actor_id
                 AND r.node_id = staged_writes.target
                 AND staged_writes.family =
                     CASE r.kind WHEN 'post' THEN 'publish' ELSE 'review' END)
           AND NOT EXISTS (
               SELECT 1 FROM auth_account_deletions d
               JOIN actors a ON a.id = d.user_id
               WHERE d.user_id = staged_writes.actor_id
                 AND d.cause IS NOT NULL AND d.executed_at IS NOT NULL
                 AND a.handle <> 'redacted-user-' || a.id::text)",
        current_epoch,
        gc_after_epochs,
    )
    .execute(&mut *tx)
    .await?
    .rows_affected();
    Ok(custodied + kept_reaped + deleted)
}

#[cfg(test)]
mod state_tests {
    use super::StagedState;

    /// Every state the column can hold decodes back to the variant that
    /// wrote it. A one-character typo in either direction is a decode
    /// that fails at runtime and nowhere earlier, and the two halves are
    /// two independent lists.
    ///
    /// Every handshake state decodes back to the variant that wrote it.
    /// ´claim:staged:a-handshake-state-round-trips-through-its-column´
    #[test]
    fn every_state_round_trips_through_its_column_form() {
        for state in [
            StagedState::Carried,
            StagedState::AwaitingPreSign,
            StagedState::Sealing,
            StagedState::AwaitingApproval,
            StagedState::Relaying,
            StagedState::Landed,
            StagedState::Expired,
        ] {
            assert_eq!(StagedState::parse(state.as_str()), Some(state));
        }
        assert_eq!(StagedState::parse("awaiting-pre-sign"), None);
        assert_eq!(StagedState::parse(""), None);
    }
}
