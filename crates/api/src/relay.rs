//! ´mod:module:relay´
//!
//! The relay legs of the write path — steps 3 and 5 of substrate.md §6:
//! submit the device's pre-signed proposal to the seal, store the sealed
//! verified act, relay the approval witness (holding an admission
//! Registration's until its funding settles), and — driven off the
//! ingestion pass — promote staged writes whose records land.
//!
//! The relay confers nothing: both signatures cover the act, so nothing
//! here can alter or author one (architecture.md "The write path").

use common::l1::crypto;
use common::l1::handshake::ApprovalWitness;
use common::l1::proposal::SealedAct;
use postgres_store::PgPool;
use postgres_store::staged::{self, PreSignedParts, StagedState};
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

fn wrong_state(id: Uuid, expected: &str, actual: StagedState) -> RelayError {
    RelayError::Staged(staged::StagedError::WrongState {
        id,
        expected: expected.to_string(),
        actual: actual.as_str().to_string(),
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
        other => return Err(wrong_state(id, "awaiting_pre_sign", other)),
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
        other => return Err(wrong_state(id, "awaiting_approval", other)),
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
    let witness = ApprovalWitness {
        act_id: write.proposal.body.act_id(),
        approval_signature,
    };
    staged::mark_approval_sent(pool, id).await?;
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
    let refusal = match e {
        BoundaryError::Substrate(m) => return RelayError::OutcomeUnknown { id, reason: m },
        refusal => refusal,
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

/// Relays a held approval leg and clears the hold — the settlement pass's
/// half of the admission Registration's relay, and the hold's own re-check
/// when the funding settled under it. Idempotent: the substrate's approve
/// is, and the hold is cleared only for the witness that was relayed.
///
/// A definite refusal clears the hold too ([`staged::refuse_held_approval`]):
/// the host will not take that witness, and a hold left standing would be
/// relayed again on every settlement pass. An unknown outcome keeps it, so
/// the next pass sends the same witness again.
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
    staged::mark_approval_sent(pool, id)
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
