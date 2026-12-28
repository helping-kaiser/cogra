//! ´mod:module:redaction´
//!
//! Honest deletion's substrate (data-model.md "The retention archive",
//! "Act payload carriage"): redacting one act archives its content as one
//! unit and removes every copy of the payload CoGra holds, so "reduced"
//! is true everywhere at once.
//!
//! The deletion engines — account erasure, single-post removal — decide
//! *which* acts to redact and own the display tombstones; this module is
//! what each of them calls per act. It never decides scope.
//!
//! **One transaction per act.** The archive unit, the carriage reduction,
//! the staged reap and the media hold commit together or not at all, so
//! no committed state holds an archive row without the reduction or a
//! reduction without its archive row. The original removes the private
//! value "atomically with" the payload (layer1-interface.md "Custody
//! across phases"); the archive is what keeps that removal from being
//! evidence destruction, so it moves in the same step.
//!
//! **The substrate's copy goes after.** The stand-in is a separate
//! system behind the seam, so its residue — the custody of an act that
//! never reached acceptance — is dropped across [`L1Boundary`] once the
//! Postgres side committed. A crash between the two leaves that residue
//! for the retry, which is idempotent on both sides; nothing on the
//! Postgres side is ever undone by it.

use common::envelope::{CograContent, CograProfile, MediaAsset};
use common::l1::proposal::SubmissionError;
use common::l1::wire::encode_proposal;
use postgres_store::retention::{self, NewUnit};
use postgres_store::{PgPool, content as content_store, media as media_store, mirror, staged};
use serde_json::json;
use sqlx::{PgConnection, Postgres, Transaction};
use uuid::Uuid;

use crate::l1::{BoundaryError, L1Boundary};
use crate::media::MediaAreas;
use crate::media::areas as media_areas;

/// Why a redaction could not run.
#[derive(Debug, thiserror::Error)]
pub enum RedactionError {
    /// The act is carried with an application. A carried act never
    /// reached Layer 1 or a reader; it is deleted with its account, never
    /// archived or reaped.
    #[error("act {0} is carried with an application; it is deleted, not redacted")]
    Carried(String),
    /// Under [`Unsealed::Archive`], a payload that fits neither kind of
    /// unit: nothing witnesses it, it carries no signature, and it is no
    /// draft either. Nothing was changed. No path writes such a row.
    #[error("a payload has neither a witness nor a signature, so it was kept")]
    Unarchivable,
    #[error("substrate: {0}")]
    Boundary(#[from] BoundaryError),
    #[error("storage: {0}")]
    Storage(String),
}

impl From<sqlx::Error> for RedactionError {
    fn from(e: sqlx::Error) -> Self {
        Self::Storage(e.to_string())
    }
}

impl From<content_store::ContentError> for RedactionError {
    fn from(e: content_store::ContentError) -> Self {
        Self::Storage(e.to_string())
    }
}

impl From<staged::StagedError> for RedactionError {
    fn from(e: staged::StagedError) -> Self {
        Self::Storage(e.to_string())
    }
}

impl From<mirror::MirrorError> for RedactionError {
    fn from(e: mirror::MirrorError) -> Self {
        Self::Storage(e.to_string())
    }
}

/// One act to redact.
#[derive(Debug, Clone, Copy)]
pub struct Redaction<'a> {
    /// The act's author — the account whose media the envelope names.
    pub actor_id: Uuid,
    pub act_id: &'a str,
    /// The archive's trigger, e.g. `user-account-deletion`.
    pub reason: &'a str,
    /// The initiator: the requesting account, or the authorizing act.
    pub redacted_by: &'a str,
}

/// What a redaction does with an act its author signed and the host never
/// sealed. Its words can have been on screen, and it has no witness.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Unsealed {
    /// Reap it unarchived: it never reached Layer 1 and never lands. What
    /// an author's own removal does, and a holder's own deletion.
    Reap,
    /// Archive it as an unsealed unit, held by its author's signature,
    /// before it is reaped, and refuse a payload that fits neither kind of
    /// unit. What every removal by CoGra does. A draft nobody signed was
    /// never on screen and is reaped unarchived here too.
    Archive,
}

/// What one act's redaction did, for the caller's log and its
/// reconciler.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct Redacted {
    /// The unit this call archived. None when there was nothing left to
    /// archive: the act was already redacted, or carried no bytes.
    pub archived: Option<Uuid>,
    /// The carriage row was missing and the landed staged row still held
    /// the payload, so this call promoted it before anything was reaped.
    /// A row an ingestion committed after this transaction's first read
    /// is found, not promoted, and does not count.
    pub promoted_first: bool,
    /// This call left the carriage `reduced`: it moved a full row there,
    /// or recorded the reduced row of an act carried only in its sealed
    /// staged copy.
    pub reduced: bool,
    /// This call reaped the staged row's payload, salt and content nonce.
    pub staged_reaped: bool,
    /// The assets whose last live placement this redaction removed.
    pub held_media: Vec<Uuid>,
    /// The held assets whose bytes this call moved out of the live store
    /// into the operator-only one. One missing from here is retried by
    /// the reconciler (`media::areas::settle_held`).
    pub held_moved: Vec<Uuid>,
}

/// Redacts every listed act, drops the substrate's residue for all of
/// them in one call, then moves the bytes of every asset the redactions
/// held out of the live store.
///
/// Each act is its own transaction, so a failure part-way leaves every
/// earlier act fully redacted and every later one untouched; re-running
/// the same list completes it, because each step is idempotent.
///
/// **The bytes go last.** A blob move and a Postgres commit are not one
/// transaction, so the hold commits first and the move follows (data-model.md
/// "Media areas"). A move that fails leaves the asset held with its bytes
/// still in the live store, which the reconciler retries; it never fails
/// the redaction, which has already committed.
pub async fn redact<B: L1Boundary>(
    boundary: &B,
    pool: &PgPool,
    areas: &MediaAreas,
    redactions: &[Redaction<'_>],
) -> Result<Vec<Redacted>, RedactionError> {
    let mut done = Vec::with_capacity(redactions.len());
    for r in redactions {
        done.push(redact_act(pool, r).await?);
    }
    let act_ids: Vec<String> = redactions.iter().map(|r| r.act_id.to_string()).collect();
    release(boundary, pool, areas, &act_ids, &mut done).await?;
    Ok(done)
}

/// What follows the Postgres commits of a set of redactions: the
/// substrate's residue of every act is dropped in one call, then the bytes
/// of every asset the redactions held move out of the live store — each
/// recorded on the act that held it.
///
/// Both are idempotent, and neither undoes a commit: a crash here leaves
/// the residue for a retry and the bytes for the media reconciler.
pub async fn release<B: L1Boundary>(
    boundary: &B,
    pool: &PgPool,
    areas: &MediaAreas,
    act_ids: &[String],
    done: &mut [Redacted],
) -> Result<(), RedactionError> {
    boundary.drop_carriage(act_ids).await?;
    for act in done.iter_mut() {
        act.held_moved = media_areas::hold_all(pool, areas, &act.held_media).await;
    }
    Ok(())
}

/// The Postgres half of one act's redaction, in one transaction — see
/// [`reduce_in`] for the steps. An unsealed act is reaped. An engine that
/// writes more in the same transaction (a removal's display tombstones)
/// calls [`reduce_in`] and [`Reduced::hold_in`] itself instead.
pub async fn redact_act(pool: &PgPool, r: &Redaction<'_>) -> Result<Redacted, RedactionError> {
    let mut tx = pool.begin().await?;
    let done = reduce_in(&mut tx, r, Unsealed::Reap)
        .await?
        .hold_in(&mut tx)
        .await?;
    tx.commit().await?;
    Ok(done)
}

/// One act reduced inside a caller's transaction, its media hold still to
/// run: [`Reduced::hold_in`] is the transaction's last statement, so the
/// hold sees every tombstone the caller wrote after the reduction.
#[derive(Debug)]
#[must_use = "the media hold has not run; call hold_in before committing"]
pub struct Reduced {
    done: Redacted,
    media: Vec<Uuid>,
}

impl Reduced {
    /// Step 5: holds each asset the act's envelope named whose last live
    /// placement is now gone, on the same transaction.
    pub async fn hold_in(
        mut self,
        tx: &mut Transaction<'_, Postgres>,
    ) -> Result<Redacted, RedactionError> {
        self.done.held_media = retention::hold_unplaced(tx, &self.media).await?;
        Ok(self.done)
    }
}

/// Steps 1–4 of one act's redaction on the caller's transaction:
///
/// 1. **Promote first.** An act whose landed staged row is still the only
///    copy of its payload — the admission Registration's handle, before
///    promotion carried it — gets its carriage row from that copy before
///    anything is reaped, or the reap would erase it with no archive.
/// 2. **Archive** the unit: envelope, content nonce, content salt, the
///    witness, and the media the envelope names (data-model.md "The
///    retention archive") — from the carriage while it is full. An act
///    that has not landed is archived from its staged copy once sealed,
///    since it can still land later; a copy never sealed has no witness,
///    never reached Layer 1 and can never land, so it is not archived.
///    Under [`Unsealed::Archive`] one its author signed is archived as an
///    unsealed unit, decided under the staged row's lock.
///    An act already reduced, or one that never carried bytes, archives
///    nothing.
/// 3. **Reduce** the carriage row: payload, content nonce and salt to
///    NULL, state `reduced`. An act carried so far only in its sealed
///    staged copy gets its carriage row recorded `reduced` here: the row
///    is the record's payload mark, and a record landing later must read
///    marked from its first read, as one landing first and reduced after.
/// 4. **Reap** the staged row: payload, content salt and content nonce to
///    NULL. A full-empty payload is left as it is (see
///    [`staged::reap_payload`]).
///
/// The carriage row is read again once the staged row is locked, when the
/// first read found none. The GC's custody move ([`staged::reap_expired`])
/// writes carriage under the staged row's lock. If it committed while this
/// transaction waited for that lock, the first read saw no carriage row
/// and the copy holds no pair; the second read finds the moved pair.
///
/// Every read runs on that transaction's connection: an engine holding
/// one pooled connection for the transaction never waits on a second one
/// for a read, which a pool under concurrent redactions would never hand
/// out. Step 5, the hold, is [`Reduced::hold_in`]; the `l1_acts` copy is
/// dropped, and the held bytes moved, after the commit ([`release`]).
pub async fn reduce_in(
    tx: &mut Transaction<'_, Postgres>,
    r: &Redaction<'_>,
    unsealed: Unsealed,
) -> Result<Reduced, RedactionError> {
    let carriage = content_store::lock_act_payload(tx, r.act_id).await?;
    let copy = staged::lock_copy(tx, r.act_id).await?;
    let carriage = match carriage {
        None if copy.is_some() => content_store::lock_act_payload(tx, r.act_id).await?,
        carriage => carriage,
    };
    if let Some(copy) = &copy
        && copy.state == staged::StagedState::Carried.as_str()
    {
        return Err(RedactionError::Carried(r.act_id.to_string()));
    }

    let mut done = Redacted::default();
    let carried_before = carriage.is_some();
    let carriage = match (carriage, &copy) {
        (Some(c), _) => Some(c),
        (None, Some(copy)) if copy.state == staged::StagedState::Landed.as_str() => {
            match (&copy.payload, &copy.content_nonce, &copy.content_salt) {
                (Some(payload), Some(nonce), Some(salt)) if !payload.is_empty() => {
                    done.promoted_first = content_store::insert_act_payload(
                        tx,
                        r.act_id,
                        content_store::CarriedPair {
                            payload,
                            content_nonce: nonce,
                            content_salt: salt,
                        },
                    )
                    .await?;
                    Some(content_store::ActPayload {
                        payload: Some(payload.clone()),
                        content_nonce: Some(nonce.clone()),
                        content_salt: Some(salt.clone()),
                        reduced: false,
                        reduced_at: None,
                    })
                }
                _ => None,
            }
        }
        (None, _) => None,
    };

    let source = match &carriage {
        Some(c) => c.payload.clone().map(|p| Source {
            envelope: p,
            content_nonce: c.content_nonce.clone(),
            content_salt: c.content_salt.clone(),
        }),
        None => copy.as_ref().and_then(|s| {
            s.payload.clone().map(|p| Source {
                envelope: p,
                content_nonce: s.content_nonce.clone(),
                content_salt: s.content_salt.clone(),
            })
        }),
    };
    let witness = match source.as_ref().filter(|s| !s.envelope.is_empty()) {
        None => None,
        Some(_) => match mirror::payload_witness(tx, r.act_id).await? {
            Some(witness) => Some(witness),
            None => copy.as_ref().and_then(|s| s.content_commitment.clone()),
        },
    };
    let mut media_ids = Vec::new();
    let carries_bytes = source.as_ref().is_some_and(|s| !s.envelope.is_empty());
    if carries_bytes && witness.is_none() && unsealed == Unsealed::Archive {
        match &copy {
            Some(copy) if holds_signed_bytes(copy) => {
                let (unit, media) = archive_unsealed(tx, r, copy).await?;
                done.archived = unit;
                media_ids = media;
            }
            Some(copy) if carriage.is_none() && is_draft(copy) => {}
            _ => return Err(RedactionError::Unarchivable),
        }
    }
    if let (Some(source), Some(witness)) = (source, witness) {
        let media = unit_media(tx, r.actor_id, &source.envelope).await?;
        media_ids = media.iter().map(|m| m.media_id).collect();
        let data = json!({
            "unit": UNIT_FORMAT,
            "act_id": r.act_id,
            "envelope": hex::encode(&source.envelope),
            "content_nonce": source.content_nonce.as_deref().map(hex::encode),
            "content_salt": source.content_salt.as_deref().map(hex::encode),
            "witness": hex::encode(&witness),
            "media": media.iter().map(UnitMedia::to_json).collect::<Vec<_>>(),
        });
        done.archived = retention::insert_unit(
            tx,
            &NewUnit {
                original_id: r.act_id,
                original_type: retention::ACT_PAYLOAD,
                original_data: data,
                redaction_reason: r.reason,
                redacted_by: r.redacted_by,
                media: &media_ids,
            },
        )
        .await?;
    }

    done.reduced = content_store::reduce_act_payload(tx, r.act_id).await?;
    let sealed_copy = copy
        .as_ref()
        .is_some_and(|s| s.content_commitment.is_some());
    if !carried_before && !done.promoted_first && carries_bytes && sealed_copy {
        content_store::insert_reduced_act_payload(tx, r.act_id, None).await?;
        done.reduced = true;
    }
    done.staged_reaped = staged::reap_payload(tx, r.act_id).await? > 0;
    Ok(Reduced {
        done,
        media: media_ids,
    })
}

/// Whether a staged copy holds its payload and its author's first
/// signature. The content nonce comes with the signature and leaves with
/// the payload (the `staged_writes_pre_signed_leg_whole` constraint).
fn holds_signed_bytes(copy: &staged::StagedCopy) -> bool {
    copy.payload.is_some() && copy.content_nonce.is_some()
}

/// Whether a staged copy is a draft its author never signed: prepared, or
/// expired before any signature came.
fn is_draft(copy: &staged::StagedCopy) -> bool {
    copy.content_nonce.is_none()
        && [
            staged::StagedState::AwaitingPreSign,
            staged::StagedState::Expired,
        ]
        .iter()
        .any(|state| copy.state == state.as_str())
}

/// Archives an act its author signed and the host never sealed, on the
/// redaction's transaction, returning the unit and the media it
/// references. The unit holds the proposal in its wire encoding with the
/// whole signature leg, so the pre-commitment recomputes from the unit
/// alone, and what checking the signature gave.
///
/// The row is held by [`staged::lock_copy`], so what is read here is what
/// the reap takes.
async fn archive_unsealed(
    tx: &mut Transaction<'_, Postgres>,
    r: &Redaction<'_>,
    copy: &staged::StagedCopy,
) -> Result<(Option<Uuid>, Vec<Uuid>), RedactionError> {
    let write = staged::load_in(tx, copy.id).await?;
    let (Some(leg), Some(signed_at)) = (&write.pre_signed, write.pre_signed_at) else {
        return Err(RedactionError::Unarchivable);
    };
    let signed = leg.pre_signed(&write.proposal);
    let check = signature_check(signed.submission().verify_pre_commitment());
    let media = unit_media(tx, r.actor_id, &write.proposal.payload).await?;
    let media_ids: Vec<Uuid> = media.iter().map(|m| m.media_id).collect();
    let data = json!({
        "unit": UNSEALED_UNIT_FORMAT,
        "act_id": r.act_id,
        "envelope": hex::encode(&write.proposal.payload),
        "proposal": hex::encode(encode_proposal(&write.proposal)),
        "author_pubkey": hex::encode(&leg.author_pubkey),
        "content_nonce": hex::encode(&leg.content_nonce),
        "dependency_nonce": hex::encode(&leg.dependency_nonce),
        "pre_signature": hex::encode(&leg.pre_signature),
        "pre_signed_at": signed_at,
        "found_in": copy.state,
        "signature_check": check,
        "media": media.iter().map(UnitMedia::to_json).collect::<Vec<_>>(),
    });
    let unit = retention::insert_unit(
        tx,
        &NewUnit {
            original_id: r.act_id,
            original_type: retention::UNSEALED_ACT_PAYLOAD,
            original_data: data,
            redaction_reason: r.reason,
            redacted_by: r.redacted_by,
            media: &media_ids,
        },
    )
    .await?;
    Ok((unit, media_ids))
}

/// The word an unsealed unit records for the check of its signature. A key
/// that does not parse or is not the author's leaves nothing to check the
/// signature under. The pre-commitment is formed here from the same
/// fields, so its own mismatch cannot come up.
fn signature_check(checked: Result<(), SubmissionError>) -> &'static str {
    match checked {
        Ok(()) => "valid",
        Err(SubmissionError::PreSignature) => "invalid",
        Err(SubmissionError::AuthorKey | SubmissionError::PreCommitment) => "uncheckable",
    }
}

/// The archive unit's format version (data-model.md "The retention
/// archive"). Unit 2 holds the content pair — envelope and content nonce —
/// and the content salt: the nonce and envelope reproduce the content
/// pre-digest, and the salt with it opens the witness over the act
/// identifier and the record's pre-commitment.
pub const UNIT_FORMAT: u64 = 2;

/// The format version of an unsealed act's unit, counted for its own
/// `original_type` ([`retention::UNSEALED_ACT_PAYLOAD`]).
pub const UNSEALED_UNIT_FORMAT: u64 = 1;

/// What a unit is archived from: the carriage while it is full, else the
/// staged copy.
struct Source {
    envelope: Vec<u8>,
    content_nonce: Option<Vec<u8>>,
    content_salt: Option<Vec<u8>>,
}

/// One asset an archived envelope names: both digests the record
/// witnesses, and the asset row and object key that hold the bytes.
#[derive(Debug, Clone)]
struct UnitMedia {
    role: &'static str,
    rendition_digest: Vec<u8>,
    upload_digest: Option<Vec<u8>>,
    media_id: Uuid,
    storage_key: String,
}

impl UnitMedia {
    fn to_json(&self) -> serde_json::Value {
        json!({
            "role": self.role,
            "rendition_digest": hex::encode(&self.rendition_digest),
            "upload_digest": self.upload_digest.as_deref().map(hex::encode),
            "media_id": self.media_id,
            "storage_key": self.storage_key,
        })
    }
}

/// The media an envelope names, resolved to the author's assets: every
/// manifest entry and every cover, or a profile update's avatar. R and U
/// are read from the manifest (keys 0 and 5); a cover is named by its
/// rendition digest alone. A digest that resolves to no asset is left out
/// — the unit references objects, and there is none to reference — and a
/// payload that is not a content or profile envelope (the admission
/// Registration's handle) names none. The carriage is read under the
/// read/ingest admission, so a payload a newer format wrote still names
/// the media it carries.
async fn unit_media(
    conn: &mut PgConnection,
    author: Uuid,
    envelope: &[u8],
) -> Result<Vec<UnitMedia>, RedactionError> {
    let named: Vec<MediaAsset> = if let Ok(content) = CograContent::read_payload(envelope) {
        content.fields.media
    } else if let Ok(profile) = CograProfile::read_payload(envelope) {
        profile.fields.avatar.flatten().into_iter().collect()
    } else {
        Vec::new()
    };
    let mut wanted: Vec<Named> = Vec::new();
    for asset in &named {
        wanted.push(Named {
            role: "asset",
            rendition: asset.digest.to_vec(),
            upload: asset.upload_digest.map(|u| u.to_vec()),
        });
        if let Some(cover) = asset.cover {
            wanted.push(Named {
                role: "cover",
                rendition: cover.to_vec(),
                upload: None,
            });
        }
    }
    if wanted.is_empty() {
        return Ok(Vec::new());
    }
    let digests: Vec<Vec<u8>> = wanted.iter().map(|n| n.rendition.clone()).collect();
    let rows = media_store::named_assets(conn, author, &digests).await?;
    let mut media: Vec<UnitMedia> = Vec::new();
    for n in wanted {
        let Some(row) = rows.iter().find(|row| row.digest == n.rendition) else {
            continue;
        };
        if media.iter().any(|m| m.media_id == row.id) {
            continue;
        }
        media.push(UnitMedia {
            role: n.role,
            rendition_digest: n.rendition,
            upload_digest: n.upload,
            media_id: row.id,
            storage_key: row.storage_key.clone(),
        });
    }
    Ok(media)
}

/// One digest an envelope names, before it is resolved to an asset.
struct Named {
    role: &'static str,
    rendition: Vec<u8>,
    upload: Option<Vec<u8>>,
}
