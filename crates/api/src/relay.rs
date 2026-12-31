//! ´mod:module:relay´
//!
//! The relay legs o the write path — steps 3 and 5 of substrate.md §6:
//! submit the device's pre-signed proposal to the seal, store the sealed
//! verified act, relay the approval witness (holding an admission
//! Registration's until its funding settles), and — driven off the
//! ingestion pass — promote staged writes whose records land.
//!
//! The relay confers nothing: both signatures cover the act, so nothing
//! here can alter or author one (architecture.md "The write path").

use common::l1::census::Family;
use common::l1::crypto;
use common::l1::handshake::ApprovalWitness;
use common::l1::identifier::{ActId, NodeId};
use common::l1::proposal::SealedAct;
use postgres_store::PgPool;
use postgres_store::staged::{self, PreSignedParts, StagedState, Withdrawal};
use uuid::Uuid;

use crate::l1::{BoundaryError, L1Boundary};
use crate::media::MediaAreas;
use crate::media::areas::{MoveError, ensure_carried_published};

#[derive(Debug, thiserror::Error)]
pub enum RelayError {
    /// The submitted signature (or the proposal it covers) did not verify
    /// on the substrate — surfaced per act (api-spec.md
    /// `SIGNATURE_INVALID`). Nothing was sealed into a verified act
    /// (layer1-interface.md §8.2), so the device may fix and retry.
    #[error("signature invalid: {0}")]
    SignatureInvalid(String),
    /// The content pair failed a carriage check (layer1-interface.md
    /// §8.2, "Entropy custody" and "Verified act"): CoGra carries the
    /// pair, and never relays an act whose pair it cannot carry. Refused
    /// as `BAD_INPUT` before anything reached the host: no act was formed
    /// and the pre-commitment was not recorded.
    #[error("carriage refused: {0}")]
    Carriage(String),
    /// The staged write lost its sealed act — a relay crash between seal
    /// and store, or a re-seal the substrate refuses as a conflict because
    /// it already sealed the act. Unrecoverable either way, because the
    /// host salts cannot be re-fetched. The write is expired; the device
    /// re-prepares under a fresh sequence value.
    #[error("staged write {0} lost its seal; re-prepare")]
    Wedged(Uuid),
    /// A resubmission whose pre-commitment differs from the one recorded
    /// or sealed. Returning the stored act would tell a re-signing client
    /// that its new bytes were sealed, and recording them over a leg in
    /// `sealing` would pair one leg's nonces with the other's salts.
    /// Refused; only a byte-identical replay is answered idempotently.
    #[error("staged write {0}: resubmitted pre-commitment differs from the sealed one")]
    ReplayMismatch(Uuid),
    /// The pre-commitment was recorded but its display rows could not be
    /// put on screen. The write is intact and a retry of the leg heals it;
    /// serving the content as if it were invisible is not an option.
    #[error("staged content could not be made readable: {0}")]
    Staging(#[from] crate::content::ContentError),
    #[error(transparent)]
    Staged(#[from] staged::StagedError),
    #[error(transparent)]
    Boundary(BoundaryError),
    /// The admission funding a Registration's relay waits on could not
    /// be read; the device's retry of the leg runs it again.
    #[error("admission funding: {0}")]
    Funding(String),
    /// A write the landing released names media whose bytes are not yet
    /// verified in the live store: the move has not happened, or did not
    /// verify. Nothing was recorded, so the device keeps its material and
    /// its next submit runs the move again.
    #[error("staged write {id}: its media is not published yet: {reason}")]
    CarriedMediaUnpublished { id: Uuid, reason: String },
    /// The carried media gate could not read the write or its assets.
    #[error("carried media: {0}")]
    CarriedMedia(String),
    /// The server durably took the approval — its send was marked, or it
    /// was held for the settlement pass — and the failure that followed is
    /// not the host's definite refusal: the host may hold the approval and
    /// order the act. Never "did not work": the write reads
    /// `APPROVAL_UNCONFIRMED` (or `RELAYING`) and the device must not
    /// re-prepare it (api-spec.md "The write flow").
    #[error("staged write {id}: the approval's outcome is unknown: {reason}")]
    OutcomeUnknown { id: Uuid, reason: String },
}

fn wrong_state(write: &staged::StagedWrite, expected: &str) -> RelayError {
    RelayError::Staged(staged::StagedError::WrongState {
        id: write.id,
        expected: expected.to_string(),
        actual: write.state.as_str().to_string(),
        withdrawn: write.withdrawn_at.is_some(),
    })
}

/// The carried landing's sign gate (data-model.md "Media areas"): before
/// a write the landing released accepts its pre-signature, every asset it
/// names is moved from the carried store to the live store and confirmed
/// there, so a carried post never lands naming bytes nobody can fetch.
///
/// Only a released carried write is gated — one still `carried` is not
/// the device's to sign, and the seal leg refuses it without moving
/// anything. A write naming no media passes at once: an Opinion's or an
/// Affinity's payload carries none, nor does a words-only post. Every
/// refusal is retryable — nothing is recorded, and the next submit
/// resumes the move from wherever it stopped.
pub async fn gate_carried_media(
    pool: &PgPool,
    areas: &MediaAreas,
    write: &staged::StagedWrite,
) -> Result<(), RelayError> {
    let released = matches!(
        write.state,
        StagedState::AwaitingPreSign | StagedState::Sealing
    );
    if !write.carried || !released {
        return Ok(());
    }
    match ensure_carried_published(pool, areas, write.id).await {
        Ok(true) => Ok(()),
        Ok(false) => Err(RelayError::CarriedMediaUnpublished {
            id: write.id,
            reason: "a named asset is not a ready live asset of its author's".into(),
        }),
        Err(MoveError::Storage(m)) => Err(RelayError::CarriedMedia(m)),
        Err(e) => Err(RelayError::CarriedMediaUnpublished {
            id: write.id,
            reason: e.to_string(),
        }),
    }
}

/// The carriage checks on the content pair, before anything is recorded
/// or relayed (layer1-interface.md §8.2): CoGra carries the pair, so the
/// checks the host makes only when it holds the pair are CoGra's. The
/// content nonce is exactly [`crypto::SALT_LEN`] bytes — the published
/// generation rule (`common::l1::proposal::PreSigned::sign`) — and is not
/// the dependency nonce: the host holds the dependency nonce for the
/// row's life, so a content nonce equal to it would let anyone reading
/// the host's rows test payload guesses against P, and only the carrier
/// can see the two side by side. The dependency nonce is held to the same
/// length. The payload is within M_payload, read through the seam as
/// prepare reads it. Non-reuse needs the store and is checked where the
/// leg is recorded (`staged::record_pre_signed`).
fn check_carriage(
    write: &staged::StagedWrite,
    pre: &PreSignedParts,
    max_payload: usize,
) -> Result<(), RelayError> {
    let refuse = |why: String| Err(RelayError::Carriage(why));
    if pre.content_nonce.len() != crypto::SALT_LEN {
        return refuse(format!(
            "the content nonce is {} bytes, not {}",
            pre.content_nonce.len(),
            crypto::SALT_LEN
        ));
    }
    if pre.dependency_nonce.len() != crypto::SALT_LEN {
        return refuse(format!(
            "the dependency nonce is {} bytes, not {}",
            pre.dependency_nonce.len(),
            crypto::SALT_LEN
        ));
    }
    if pre.content_nonce == pre.dependency_nonce {
        return refuse("the content nonce repeats the dependency nonce".into());
    }
    let len = write.proposal.payload.len();
    if len > max_payload {
        return refuse(format!(
            "the payload exceeds M_payload ({len} > {max_payload})"
        ));
    }
    Ok(())
}

/// Relay leg 1 — seal: check and store the device's pre-commitment, submit
/// through the boundary, and store the host-sealed verified act. Returns
/// the sealed act for the device's approval step. Re-submission after a
/// lost response is idempotent: an already-sealed write returns its stored
/// act — but only for the exact pre-commitment that was sealed; differing
/// bytes are refused (`ReplayMismatch`).
///
/// The content pair is checked first ([`check_carriage`], then the
/// content nonce's non-reuse as the leg is recorded), and a failure
/// refuses the leg as [`RelayError::Carriage`] with nothing recorded and
/// nothing sent to the host. The host then receives the proposal without
/// the pair: the content pre-digest is formed here, from the staged
/// payload and the content nonce, never taken from the device.
///
/// The pre-commitment is the anchor: from it on, the content is the
/// author's, readable by everyone and marked pending (substrate.md §6).
/// Staging it therefore fails the whole leg rather than degrading to
/// invisible content, and the device's retry re-runs both steps
/// idempotently. Staging can also fail deterministically — a comment
/// whose parent was discarded between prepare and pre-sign fails every
/// retry — so the write is handed back to `awaiting_pre_sign` instead of
/// being left in `sealing`, where it would wedge until GC and block the
/// author's next edit of the node.
///
/// A redaction can reap the write between the recorded leg and its
/// staging. Staging then refuses it under the staged row's lock, writes
/// no display row from the removed bytes, and the leg is handed back and
/// answered as reaped, as when the reap came before the leg.
///
/// A write the landing released passes [`gate_carried_media`] before it
/// reaches this leg; `submitProposals` runs the gate.
pub async fn submit_pre_signed<B: L1Boundary>(
    boundary: &B,
    pool: &PgPool,
    id: Uuid,
    pre: PreSignedParts,
) -> Result<SealedAct, RelayError> {
    let write = staged::load(pool, id).await?;
    match write.state {
        StagedState::AwaitingPreSign | StagedState::Sealing => {}
        StagedState::AwaitingApproval | StagedState::Relaying => {
            if write.pre_signed.as_ref() != Some(&pre) {
                return Err(RelayError::ReplayMismatch(id));
            }
            return write.sealed_act().ok_or(RelayError::Wedged(id));
        }
        _ => return Err(wrong_state(&write, "awaiting_pre_sign")),
    }
    let max_payload = boundary
        .max_payload_bytes()
        .await
        .map_err(RelayError::Boundary)?;
    check_carriage(&write, &pre, max_payload)?;
    let pre_signed_at = match staged::record_pre_signed(pool, id, &pre).await {
        Ok(at) => at,
        Err(staged::StagedError::ContentNonceReused(_)) => {
            return Err(RelayError::Carriage(
                "the content nonce was already used for another act".into(),
            ));
        }
        Err(staged::StagedError::PreSignMismatch(_)) => return Err(RelayError::ReplayMismatch(id)),
        Err(e) => return Err(e.into()),
    };
    if let Err(e) = crate::content::stage_pending(pool, &write, pre_signed_at).await {
        if let Err(revert) = staged::revert_to_pre_sign(pool, id).await {
            tracing::error!(
                staged = %id,
                error = %revert,
                "staging failed and the revert failed too; the write stays in sealing"
            );
        }
        return Err(match e {
            crate::content::ContentError::Reaped => {
                RelayError::Staged(staged::StagedError::Reaped(id))
            }
            e => RelayError::Staging(e),
        });
    }
    let submission = pre.pre_signed(&write.proposal).submission();
    match boundary.seal(submission).await {
        Ok(act) => {
            staged::record_sealed(pool, id, &act).await?;
            Ok(act)
        }
        Err(BoundaryError::Formation(m)) | Err(BoundaryError::Authentication(m)) => {
            staged::revert_to_pre_sign(pool, id).await?;
            Err(RelayError::SignatureInvalid(m))
        }
        Err(BoundaryError::Conflict(_)) => {
            staged::expire_one(pool, id, write.prepared_epoch).await?;
            Err(RelayError::Wedged(id))
        }
        Err(e) => {
            staged::revert_to_pre_sign(pool, id).await?;
            Err(RelayError::Boundary(e))
        }
    }
}

/// Relay leg 2 — approve: relay the device's approval witness; only an
/// approved act is orderable. Landing stays asynchronous — the ingestion
/// pass confirms it (architecture.md "Record ingestion"). Retry from
/// `relaying` is accepted: the substrate's approve is idempotent.
///
/// The send is marked on the row before the host is called
/// ([`staged::mark_approval_sent`]), so a crash or an unknown outcome
/// after the host took the approval leaves a write the GC never expires,
/// and the write reads `APPROVAL_UNCONFIRMED`
/// ([`staged::approval_left`]); only a definite refusal takes the mark
/// back. A failure before the mark sent nothing and is answered as
/// itself. Every failure after it that is not a definite refusal is
/// [`RelayError::OutcomeUnknown`] — the host's transport or storage
/// failure, and a failure to record an acceptance the host gave.
///
/// The mark stores the approval bytes, and the ingestion pass re-sends
/// them until the stop rule ends it ([`resend_approvals`]), so an unknown
/// outcome settles without the device. The witness is checked first,
/// exactly as the host would check it ([`check_witness`]): the server
/// stores and re-sends only bytes that verify over the act, so a bad
/// signature is refused before anything is marked, stored or sent.
///
/// The one leg the relay holds: an unchained admission Registration whose
/// address's funding has not settled (auth.md "Funding"). Its witness is
/// checked here, stored with the write in `relaying`, and relayed by the
/// settlement pass once the burn settles — so the act is never orderable
/// before its author can pay for it, and the device, which already reads
/// `relaying` as "the backend drives it", needs nothing more. Leg 1 is
/// never held: the seal checks no solvency (layer1-interface.md §8.2).
///
/// The funding is read again once the hold is stored: a settlement pass
/// that ran between the first read and the hold found no hold to relay.
/// Whichever side sees both facts relays, and relaying twice is
/// idempotent, so no hold is stranded by the race. Once the hold is
/// stored the settlement pass will send it, so a failure after the hold
/// is [`RelayError::OutcomeUnknown`] too, unless it is a definite refusal.
pub async fn submit_approval<B: L1Boundary>(
    boundary: &B,
    pool: &PgPool,
    id: Uuid,
    approval_signature: Vec<u8>,
) -> Result<(), RelayError> {
    let write = staged::load(pool, id).await?;
    match write.state {
        StagedState::AwaitingApproval | StagedState::Relaying => {}
        _ => return Err(wrong_state(&write, "awaiting_approval")),
    }
    if waits_for_funding(boundary, pool, &write).await? {
        check_witness(&write, &approval_signature)?;
        staged::hold_approval(pool, id, &approval_signature).await?;
        let settled = !waits_for_funding(boundary, pool, &write)
            .await
            .map_err(|e| taken_then_failed(id, e))?;
        if settled {
            relay_held(boundary, pool, id, approval_signature)
                .await
                .map_err(|e| match e {
                    RelayError::SignatureInvalid(_)
                    | RelayError::Boundary(_)
                    | RelayError::OutcomeUnknown { .. } => e,
                    e => taken_then_failed(id, e),
                })?;
        }
        return Ok(());
    }
    check_witness(&write, &approval_signature)?;
    staged::mark_approval_sent(pool, id, &approval_signature, RESEND_FIRST_DELAY_SECS).await?;
    let witness = ApprovalWitness {
        act_id: write.proposal.body.act_id(),
        approval_signature,
    };
    match boundary.approve(witness).await {
        Ok(()) => staged::record_relaying(pool, id)
            .await
            .map_err(|e| taken_then_failed(id, e)),
        Err(e) => Err(approval_failed(pool, id, e).await),
    }
}

/// A failure after the server durably took the approval — its send
/// marked, or it held — that is not the host's definite refusal: the
/// outcome is unknown, never "did not work".
fn taken_then_failed(id: Uuid, e: impl std::fmt::Display) -> RelayError {
    RelayError::OutcomeUnknown {
        id,
        reason: e.to_string(),
    }
}

/// Settles a send the host did not accept, and names the failure. Only a
/// definite refusal takes the send's mark back: the host answered and
/// named why it would not take the approval — the witness does not verify
/// (`Authentication`), the act is unknown to it (`UnknownAct`), or it
/// refused the act's formation or identifier (`Formation`, `Conflict`).
/// A `Substrate` failure (storage, transport, a timeout) leaves the
/// outcome unknown, so the mark stands, the GC never expires the write
/// (data-model.md "Staged writes") and the answer is
/// [`RelayError::OutcomeUnknown`].
///
/// A definite refusal is answered as the refusal even when taking the mark
/// back fails: the host took nothing, and the mark that stands only makes
/// the write read `APPROVAL_UNCONFIRMED`, the safe side, until the same
/// approval sent again is answered.
async fn approval_failed(pool: &PgPool, id: Uuid, e: BoundaryError) -> RelayError {
    let refusal = match definite_refusal(e) {
        Ok(refusal) => refusal,
        Err(m) => return RelayError::OutcomeUnknown { id, reason: m },
    };
    if let Err(unmarked) = staged::approval_refused(pool, id).await {
        tracing::error!(
            staged = %id,
            error = %unmarked,
            "the host refused the approval and its send's mark could not be taken back"
        );
    }
    match refusal {
        BoundaryError::Authentication(m) => RelayError::SignatureInvalid(m),
        refusal => RelayError::Boundary(refusal),
    }
}

/// The relay's view of [crate::onboarding::awaits_funding].
async fn waits_for_funding<B: L1Boundary>(
    boundary: &B,
    pool: &PgPool,
    write: &staged::StagedWrite,
) -> Result<bool, RelayError> {
    crate::onboarding::awaits_funding(pool, boundary, write)
        .await
        .map_err(|e| RelayError::Funding(e.to_string()))
}

/// Verifies a witness the relay is about to hold, exactly as the host
/// would at approve: a held witness is relayed later by a pass the device
/// never hears from, so a bad signature must be refused now, while the
/// device can still fix it. The rule is the host's own
/// (`common::l1::handshake::approval_form_of`), with the write's mark of an
/// act sealed before the approval covered the act alone — the same mark
/// the host keeps, set by the same switch.
fn check_witness(write: &staged::StagedWrite, approval_signature: &[u8]) -> Result<(), RelayError> {
    let act = write.sealed_act().ok_or(RelayError::Wedged(write.id))?;
    let author_pubkey = write
        .pre_signed
        .as_ref()
        .map(|p| p.author_pubkey.as_slice())
        .ok_or(RelayError::Wedged(write.id))?;
    if crypto::verifying_key_from_bytes(author_pubkey).is_none() {
        return Err(RelayError::SignatureInvalid(
            "the sealed act's author key is malformed".into(),
        ));
    }
    let witness = ApprovalWitness {
        act_id: write.proposal.body.act_id(),
        approval_signature: approval_signature.to_vec(),
    };
    if act
        .approval_form_of(author_pubkey, &witness, write.sealed_before_switch())
        .is_some()
    {
        Ok(())
    } else {
        Err(RelayError::SignatureInvalid(
            "approval witness does not verify over the act".into(),
        ))
    }
}

/// Withdraws an author's own staged stances ([`staged::withdraw`]). A
/// withdrawn vouch lapses here as an expired one does, by the ingestion
/// pass's own step, so its path waits again with the answer rather than a
/// pass later. That step logs its failures and the next pass retries it.
pub async fn withdraw(
    pool: &PgPool,
    actor_id: Uuid,
    ids: &[Uuid],
) -> Result<Withdrawal, staged::StagedError> {
    let withdrawal = staged::withdraw(pool, actor_id, ids).await?;
    if let Withdrawal::Withdrawn(writes) = &withdrawal
        && writes.iter().any(|w| {
            w.proposal.body.family == Family::Opinion
                && matches!(w.proposal.body.target, NodeId::Prof(_))
        })
    {
        crate::onboarding::lapse_dead_vouches(pool).await;
    }
    Ok(withdrawal)
}

/// Relays a held approval leg and clears the hold — the settlement pass's
/// half of the admission Registration's relay, and the hold's own re-check
/// when the funding settled under it. Idempotent: the substrate's approve
/// is, and the hold is cleared only for the witness that was relayed.
///
/// The send's mark moves the witness out of the hold and stores it as the
/// send's bytes ([`staged::mark_approval_sent`]): from then on it is a
/// sent approval like any other, and an unknown outcome is left to the
/// re-send step and its back-off ([`resend_approvals`]), not to the
/// settlement pass. A definite refusal clears a hold a retry stored again
/// meanwhile too ([`staged::refuse_held_approval`]): the host will not
/// take that witness.
pub async fn relay_held<B: L1Boundary>(
    boundary: &B,
    pool: &PgPool,
    id: Uuid,
    approval_signature: Vec<u8>,
) -> Result<(), RelayError> {
    let write = staged::load(pool, id).await?;
    let witness = ApprovalWitness {
        act_id: write.proposal.body.act_id(),
        approval_signature: approval_signature.clone(),
    };
    staged::mark_approval_sent(pool, id, &approval_signature, RESEND_FIRST_DELAY_SECS)
        .await
        .map_err(|e| taken_then_failed(id, e))?;
    match boundary.approve(witness).await {
        Ok(()) => {
            staged::release_held_approval(pool, id, &approval_signature)
                .await
                .map_err(|e| taken_then_failed(id, e))?;
            tracing::info!(staged = %id, "held admission Registration relayed after its funding settled");
            Ok(())
        }
        Err(e) => {
            let failed = approval_failed(pool, id, e).await;
            if !matches!(failed, RelayError::OutcomeUnknown { .. }) {
                staged::refuse_held_approval(pool, id, &approval_signature)
                    .await
                    .map_err(|e| taken_then_failed(id, e))?;
            }
            Err(failed)
        }
    }
}

/// The first re-send delay after a send, in seconds: the default
/// ingestion interval (`L1_INGEST_INTERVAL_SECS`, development.md). The
/// pass runs no more often, so a shorter delay would be read no sooner,
/// and an answer the device's own call is still waiting for has that long
/// to arrive before the server asks again.
pub const RESEND_FIRST_DELAY_SECS: i32 = 2;

/// The longest re-send delay, in seconds, that the doubling back-off
/// reaches: an unreachable host is asked about every write at most every
/// five minutes, and a host that returns is heard from within five
/// minutes of its return (the implementation loop's figure, 2026-12-11).
pub const RESEND_MAX_DELAY_SECS: i32 = 300;

/// The host's answer to one send of an approval.
#[derive(Debug)]
pub enum HostAnswer {
    Accepted,
    /// A definite refusal ([`definite_refusal`]).
    Refused(BoundaryError),
    /// No answer the server can read: the outcome is unknown.
    Unknown(String),
}

impl HostAnswer {
    pub fn of(result: Result<(), BoundaryError>) -> Self {
        match result {
            Ok(()) => HostAnswer::Accepted,
            Err(e) => match definite_refusal(e) {
                Ok(refusal) => HostAnswer::Refused(refusal),
                Err(unknown) => HostAnswer::Unknown(unknown),
            },
        }
    }
}

/// Splits the host's failures into a definite refusal (`Ok`) and an
/// unknown outcome (`Err`, with its reason). Definite: the host answered
/// and named why it would not take the approval — the witness does not
/// verify (`Authentication`), the act is unknown to it (`UnknownAct`), or
/// it refused the act's formation or identifier (`Formation`,
/// `Conflict`). Unknown: a `Substrate` failure (storage, transport, a
/// timeout).
///
/// Ruled 2026-12-11, point (c): a refusal that could lift later (on the
/// planned network: the charge not covered, a policy refusal) is a
/// definite refusal like any other — the stand-in gives none at approve,
/// and nothing new is built for one.
fn definite_refusal(e: BoundaryError) -> Result<BoundaryError, String> {
    match e {
        BoundaryError::Substrate(m) => Err(m),
        refusal => Ok(refusal),
    }
}

/// What the row records about a write holding approval bytes — the facts
/// the stop rule decides on.
///
/// Ruled 2026-12-11, point (a): the author's account is not among them.
/// A write whose author's account was deleted or frozen meanwhile is
/// re-sent like any other: the approval is the person's signed will, and
/// the host knows no accounts. Nor is a redaction's reap among them —
/// the reduction a member's deletion runs on every in-flight act: the
/// re-send reads only the act identifier and the stored bytes, both kept
/// by the reap, and a reduced act that lands lands reduced, its words
/// gone, as any redacted act lands (data-model.md "Redacting an act").
/// A freeze stops the account from approving anything further (auth.md
/// "A frozen account"); it takes back nothing already approved.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct ResendFate {
    pub state: Option<StagedState>,
    /// Bytes of a send are stored (not only a hold).
    pub sent: bool,
    pub approved: bool,
    pub sends_open: i32,
    pub kept: bool,
}

impl From<&staged::ResendCandidate> for ResendFate {
    fn from(c: &staged::ResendCandidate) -> Self {
        Self {
            state: StagedState::parse(&c.state),
            sent: c.sent_signature.is_some(),
            approved: c.approved,
            sends_open: c.sends_open,
            kept: c.kept,
        }
    }
}

/// Why the server stopped re-sending a write's approval and deleted its
/// bytes.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ResendStop {
    /// The host accepted the approval: this re-send's answer, or an
    /// acceptance the row records.
    Accepted,
    /// The host definitely refused it: this re-send's answer, or refusals
    /// that took back every send the row recorded.
    Refused,
    /// The act landed.
    Landed,
    /// The write expired (its act can no longer be ordered) or the GC
    /// kept its row as the act's structure.
    Expired,
}

/// The stop rule — the one place that decides when the server stops
/// re-sending a write's approval and deletes the bytes: given what the
/// row records, and the host's answer to a re-send when there was one.
/// `None` keeps the bytes: re-send when due, and back off after an
/// unknown outcome.
///
/// Today, on the stand-in, the rule is "until the host answers": it
/// holds an accepted act itself until a close orders it, so an
/// acceptance or a definite refusal ends the re-send, as do the act
/// landing and the write expiring. A redaction's reap stops nothing
/// (see [`ResendFate`]).
///
/// At the swap the rule becomes "until the act shows up in an epoch": the
/// planned network's acceptance (a receipt) promises no holding into
/// later epochs, so `Accepted` stops nothing and only the landing (or a
/// refusal that cannot change) ends it (s-R report §4.1, §4.8).
///
/// Ruled 2026-12-11, point (b): the rule has no time arm of CoGra's —
/// the bytes are kept as long as it keeps them, and no longer. A later
/// cleanup rule may bound it.
pub fn resend_stop(fate: &ResendFate, answer: Option<&HostAnswer>) -> Option<ResendStop> {
    match answer {
        Some(HostAnswer::Accepted) => return Some(ResendStop::Accepted),
        Some(HostAnswer::Refused(_)) => return Some(ResendStop::Refused),
        Some(HostAnswer::Unknown(_)) | None => {}
    }
    match fate.state {
        Some(StagedState::Landed) => return Some(ResendStop::Landed),
        Some(StagedState::Expired) => return Some(ResendStop::Expired),
        _ => {}
    }
    if fate.kept {
        Some(ResendStop::Expired)
    } else if fate.approved {
        Some(ResendStop::Accepted)
    } else if fate.sent && fate.sends_open == 0 {
        Some(ResendStop::Refused)
    } else {
        None
    }
}

/// What one re-send step did. Every failure is retried by the next pass.
#[derive(Debug, Default)]
pub struct ResendOutcome {
    /// Writes whose approval this step re-sent and the host accepted.
    pub accepted: Vec<Uuid>,
    /// Writes whose approval this step re-sent and the host refused.
    pub refused: Vec<Uuid>,
    /// Writes whose re-send got no answer; each waits out its back-off.
    pub unknown: Vec<Uuid>,
    /// Writes whose bytes the stop rule deleted without a re-send.
    pub stopped: Vec<(Uuid, ResendStop)>,
    pub errors: Vec<String>,
}

impl ResendOutcome {
    fn is_idle(&self) -> bool {
        self.accepted.is_empty()
            && self.refused.is_empty()
            && self.unknown.is_empty()
            && self.stopped.is_empty()
            && self.errors.is_empty()
    }
}

/// The re-send step of the ingestion pass (architecture.md "The write
/// path" step 4): every write holding approval bytes is put to the stop
/// rule ([`resend_stop`]); one it stops loses its bytes, and one it keeps
/// is re-sent — the same witness, to the same host — once its back-off
/// has run out. The host's answer is recorded exactly as a device's relay
/// of the same approval records it: an acceptance moves the write to
/// `relaying` ([`staged::record_relaying`]), a definite refusal takes a
/// send's mark back ([`staged::approval_refused`]); either stops the
/// re-send. An unknown outcome leaves the bytes for the next due pass.
///
/// A re-send opens no send of its own: it asks again about the sends the
/// row already records, under their mark, with their bytes. The claim
/// commits the next delay before the host is called
/// ([`staged::claim_resend`]), so two passes never send the same write at
/// once and a crash costs one delay. A device re-sending the same
/// approval meanwhile is harmless: the host's approve is idempotent, and
/// each answer is recorded as itself. A pass that did anything logs its
/// wall time; no signature is logged.
pub async fn resend_approvals<B: L1Boundary>(boundary: &B, pool: &PgPool) -> ResendOutcome {
    let started = std::time::Instant::now();
    let mut outcome = ResendOutcome::default();
    match staged::resend_candidates(pool).await {
        Ok(candidates) => {
            for candidate in candidates {
                if let Err(e) = resend_one(boundary, pool, &candidate, &mut outcome).await {
                    outcome
                        .errors
                        .push(format!("re-send of staged {}: {e}", candidate.id));
                }
            }
        }
        Err(e) => outcome.errors.push(format!("re-send candidates: {e}")),
    }
    for error in &outcome.errors {
        tracing::error!(error = %error, "approval re-send step failed; the next pass retries it");
    }
    if !outcome.is_idle() {
        tracing::info!(
            accepted = outcome.accepted.len(),
            refused = outcome.refused.len(),
            unknown = outcome.unknown.len(),
            stopped = outcome.stopped.len(),
            errors = outcome.errors.len(),
            elapsed_ms = started.elapsed().as_millis() as u64,
            "approval re-send step"
        );
    }
    outcome
}

async fn resend_one<B: L1Boundary>(
    boundary: &B,
    pool: &PgPool,
    candidate: &staged::ResendCandidate,
    outcome: &mut ResendOutcome,
) -> Result<(), RelayError> {
    let id = candidate.id;
    if let Some(stop) = resend_stop(&ResendFate::from(candidate), None) {
        if staged::stop_resending(pool, id, Some(&candidate.version)).await? {
            outcome.stopped.push((id, stop));
        }
        return Ok(());
    }
    let Some(signature) = candidate.sent_signature.clone() else {
        return Ok(());
    };
    if !candidate.due
        || !staged::claim_resend(pool, id, &candidate.version, RESEND_MAX_DELAY_SECS).await?
    {
        return Ok(());
    }
    let act_id = ActId::parse(&candidate.act_id)
        .map_err(|e| staged::StagedError::Corrupt(id, e.to_string()))?;
    let answer = HostAnswer::of(
        boundary
            .approve(ApprovalWitness {
                act_id,
                approval_signature: signature,
            })
            .await,
    );
    match &answer {
        HostAnswer::Accepted => match staged::record_relaying(pool, id).await {
            Ok(())
            | Err(staged::StagedError::WrongState { .. } | staged::StagedError::NotFound(_)) => {
                outcome.accepted.push(id);
            }
            Err(e) => return Err(e.into()),
        },
        HostAnswer::Refused(refusal) => {
            staged::approval_refused(pool, id).await?;
            tracing::warn!(staged = %id, refusal = %refusal, "the host refused a re-sent approval");
            outcome.refused.push(id);
        }
        HostAnswer::Unknown(reason) => {
            tracing::warn!(staged = %id, reason = %reason, "a re-sent approval got no answer; it is sent again after its back-off");
            outcome.unknown.push(id);
            return Ok(());
        }
    }
    if resend_stop(&ResendFate::from(candidate), Some(&answer)).is_some() {
        staged::stop_resending(pool, id, None).await?;
    }
    Ok(())
}

#[cfg(test)]
mod resend_stop_tests {
    use super::*;

    fn open_send() -> ResendFate {
        ResendFate {
            state: Some(StagedState::AwaitingApproval),
            sent: true,
            approved: false,
            sends_open: 1,
            kept: false,
        }
    }

    /// A send still open on a live write keeps its bytes until an answer:
    /// an unknown outcome stops nothing, and either answer of the host
    /// stops it.
    ///
    /// An open send is re-sent until the host answers it.
    /// ´claim:relay:an-open-send-is-re-sent-until-the-host-answers´
    #[test]
    fn an_open_send_is_resent_until_the_host_answers() {
        let fate = open_send();
        assert_eq!(resend_stop(&fate, None), None);
        assert_eq!(
            resend_stop(&fate, Some(&HostAnswer::Unknown("timed out".into()))),
            None
        );
        assert_eq!(
            resend_stop(&fate, Some(&HostAnswer::Accepted)),
            Some(ResendStop::Accepted)
        );
        assert_eq!(
            resend_stop(
                &fate,
                Some(&HostAnswer::Refused(BoundaryError::UnknownAct("a".into())))
            ),
            Some(ResendStop::Refused)
        );
    }

    /// What the row records stops the re-send without asking the host: the
    /// act landed, the write expired or was kept, an acceptance is recorded, or refusals took every send back.
    ///
    /// The row's own record of an end stops the re-send without a send.
    /// ´claim:relay:the-row-s-own-end-stops-the-re-send´
    #[test]
    fn the_rows_own_end_stops_the_resend() {
        let with = |f: fn(&mut ResendFate)| {
            let mut fate = open_send();
            f(&mut fate);
            resend_stop(&fate, None)
        };
        assert_eq!(
            with(|f| f.state = Some(StagedState::Landed)),
            Some(ResendStop::Landed)
        );
        assert_eq!(
            with(|f| f.state = Some(StagedState::Expired)),
            Some(ResendStop::Expired)
        );
        assert_eq!(with(|f| f.kept = true), Some(ResendStop::Expired));
        assert_eq!(with(|f| f.approved = true), Some(ResendStop::Accepted));
        assert_eq!(with(|f| f.sends_open = 0), Some(ResendStop::Refused));
        assert_eq!(
            with(|f| f.state = Some(StagedState::Relaying)),
            None,
            "a write moved to relaying by a hold still has its send open"
        );
    }

    /// A hold that was never sent is the settlement pass's, not the
    /// re-send's: no open send is no refusal for it, and only an end of
    /// the write itself deletes it.
    ///
    /// A hold never sent is deleted only when its write ends.
    /// ´claim:relay:a-hold-never-sent-is-deleted-only-when-its-write-ends´
    #[test]
    fn a_hold_never_sent_is_deleted_only_when_its_write_ends() {
        let mut hold = ResendFate {
            state: Some(StagedState::Relaying),
            sent: false,
            approved: false,
            sends_open: 0,
            kept: false,
        };
        assert_eq!(resend_stop(&hold, None), None);
        hold.state = Some(StagedState::Landed);
        assert_eq!(resend_stop(&hold, None), Some(ResendStop::Landed));
    }

    /// The host's failures split as the device's relay splits them: only
    /// a transport or storage failure leaves the outcome unknown.
    ///
    /// Only a substrate failure is an unknown outcome; every other failure is a definite refusal.
    /// ´claim:relay:only-a-substrate-failure-is-an-unknown-outcome´
    #[test]
    fn only_a_substrate_failure_is_an_unknown_outcome() {
        assert!(matches!(HostAnswer::of(Ok(())), HostAnswer::Accepted));
        assert!(matches!(
            HostAnswer::of(Err(BoundaryError::Substrate("down".into()))),
            HostAnswer::Unknown(_)
        ));
        for refusal in [
            BoundaryError::Authentication("a".into()),
            BoundaryError::UnknownAct("a".into()),
            BoundaryError::Formation("a".into()),
            BoundaryError::Conflict("a".into()),
        ] {
            assert!(matches!(
                HostAnswer::of(Err(refusal)),
                HostAnswer::Refused(_)
            ));
        }
    }
}
