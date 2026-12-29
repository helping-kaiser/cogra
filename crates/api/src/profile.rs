//! ´mod:module:profile´
//!
//! Profile authoring and promotion — slice 2.1 (api-spec.md "Content
//! authoring" `prepareProfileUpdate`; substrate.md §9; user.md §4).
//!
//! Prepare-side: build the parallel-Registration gesture — L1's own
//! profile-update idiom, payload only, never identity — chained behind
//! the current head and staged through the ordinary write path.
//!
//! Pre-commitment: the update's merged `actor_profile_versions` row is
//! written the moment the author signs, marked pending, and every reader
//! is served it from then on — an update is its author's content from the
//! signature, not from the landing (substrate.md §6).
//!
//! Confirm-side: promote landed profile updates into carriage and drop
//! the pending row's mark, stamping the record's landing coordinates.

use common::envelope::CograProfile;
use common::l1::census::Family;
use common::l1::identifier::{ActId, NodeId};
use postgres_store::{PgPool, content as content_store, mirror, profile, staged};
use uuid::Uuid;

use crate::ingest::{Landing, PromotionFailure, to_retry};
use crate::l1::L1Boundary;
use crate::prepare::{self, Gesture, PrepareError, Staging, Target};
use crate::ratelimit::SigningClass;

/// The longest a display name may run (user.md §4), Unicode scalar
/// values like every character cap on this surface.
pub const MAX_DISPLAY_NAME_CHARS: usize = 50;

/// The longest a bio may run (user.md §4), Unicode scalar values.
pub const MAX_BIO_CHARS: usize = 500;

/// The longest a website URL may run (user.md §4), Unicode scalar
/// values — wide enough for the URLs the field actually carries
/// (RFC 3986 sets no practical ceiling of its own).
pub const MAX_WEBSITE_URL_CHARS: usize = 2048;

#[derive(Debug, thiserror::Error)]
pub enum ProfileError {
    #[error("{message}")]
    BadInput {
        field: &'static str,
        message: String,
    },
    /// A profile picture was refused; the path names the offending field.
    /// The display name is one CoGra reserves ([`crate::reserved`]) and
    /// not the one the author already holds.
    #[error("the display name is reserved")]
    DisplayNameReserved,
    #[error(transparent)]
    Media(#[from] crate::media::GalleryError),
    #[error(transparent)]
    Prepare(#[from] PrepareError),
    /// The profile update being materialized was reaped by a redaction
    /// after its leg was recorded. Nothing was staged.
    #[error("the staged write was reaped by a redaction")]
    Reaped,
    #[error(transparent)]
    Storage(#[from] sqlx::Error),
    #[error("internal: {0}")]
    Internal(String),
}

impl From<crate::media::GalleryPlanError> for ProfileError {
    fn from(e: crate::media::GalleryPlanError) -> Self {
        match e {
            crate::media::GalleryPlanError::BadInput(e) => Self::Media(e),
            crate::media::GalleryPlanError::Internal(m) => Self::Internal(m),
        }
    }
}

impl From<staged::StagedError> for ProfileError {
    fn from(e: staged::StagedError) -> Self {
        match e {
            staged::StagedError::Storage(e) => Self::Storage(e),
            e => Self::Internal(e.to_string()),
        }
    }
}

impl From<mirror::MirrorError> for ProfileError {
    fn from(e: mirror::MirrorError) -> Self {
        match e {
            mirror::MirrorError::Storage(e) => Self::Storage(e),
            e => Self::Internal(e.to_string()),
        }
    }
}

impl From<content_store::ContentError> for ProfileError {
    fn from(e: content_store::ContentError) -> Self {
        match e {
            content_store::ContentError::Storage(e) => Self::Storage(e),
        }
    }
}

/// A profile update's field set: `None` = untouched; `Some("")` =
/// cleared (api-spec.md — the wire form of the per-field newest-wins
/// fold). The display name refuses the clear — a profile always shows
/// a name.
pub struct ProfileUpdateDraft {
    pub display_name: Option<String>,
    pub bio: Option<String>,
    pub website_url: Option<String>,
    /// The avatar — the profile's one image — three-valued: `None`
    /// untouched, `Some(None)` cleared back to the monogram,
    /// `Some(Some(id))` replaced. The text fields above are two-valued and
    /// encode their clear as the empty string; a picture has no empty
    /// string, so the two shapes stay apart rather than one pretending to
    /// be the other.
    pub avatar_media_id: Option<Option<Uuid>>,
}

/// A profile text field's length against its own cap. `None` (untouched)
/// and `Some("")` (the clear sentinel) both pass through unchecked — the
/// cap bounds what an author writes, not the absence of a write.
fn checked_profile_len(
    field: &'static str,
    label: &str,
    value: Option<String>,
    max: usize,
) -> Result<Option<String>, ProfileError> {
    match &value {
        Some(text) if !text.is_empty() && text.chars().count() > max => {
            Err(ProfileError::BadInput {
                field,
                message: format!("the {label} is longer than {max} characters"),
            })
        }
        _ => Ok(value),
    }
}

/// Refuses a display name CoGra reserves, before anything is staged or
/// signed (copy-voice.md "Reserved names").
///
/// An account that already holds the reserved name — a system account the
/// bootstrap seeded, or a name that stood before the reserve — keeps it:
/// the same name, once folded, re-saved over its landed profile passes.
async fn refuse_reserved_display_name(
    pool: &PgPool,
    viewer: Uuid,
    name: &str,
) -> Result<(), ProfileError> {
    if !crate::reserved::is_reserved_display_name(name) {
        return Ok(());
    }
    let held = profile::landed_profile(pool, viewer)
        .await?
        .is_some_and(|p| {
            crate::reserved::fold_display_name(&p.display_name)
                == crate::reserved::fold_display_name(name)
        });
    if held {
        Ok(())
    } else {
        Err(ProfileError::DisplayNameReserved)
    }
}

/// Prepares a profile update: a parallel Registration toward the
/// author's own Profile at the census-fixed `(1, 1)` (edges.md §2),
/// chained behind the current head — the backend populates the causal
/// parent and serializes updates per (node, author), so CoGra's own
/// clients never author a branch (substrate.md §9). An earlier update the
/// author never signed is superseded rather than serialized behind: it can
/// no longer be signed, so the chain stays unbranched without it holding
/// the profile until GC.
///
/// That chain roots in the anchoring admission Registration, which landed
/// before the account became a member — so a missing head is not an empty
/// profile history but a diverged mirror, and is refused as an internal
/// fault.
pub async fn prepare_profile_update<B: L1Boundary>(
    pool: &PgPool,
    boundary: &B,
    staging: Staging,
    viewer: Uuid,
    draft: ProfileUpdateDraft,
) -> Result<prepare::Prepared, ProfileError> {
    if draft.display_name.is_none()
        && draft.bio.is_none()
        && draft.website_url.is_none()
        && draft.avatar_media_id.is_none()
    {
        return Err(ProfileError::BadInput {
            field: "input",
            message: "an update must change at least one field".into(),
        });
    }
    if draft.display_name.as_deref() == Some("") {
        return Err(ProfileError::BadInput {
            field: "displayName",
            message: "the display name cannot be cleared".into(),
        });
    }
    let display_name = checked_profile_len(
        "displayName",
        "display name",
        draft.display_name,
        MAX_DISPLAY_NAME_CHARS,
    )?;
    if let Some(name) = &display_name {
        refuse_reserved_display_name(pool, viewer, name).await?;
    }
    let bio = checked_profile_len("bio", "bio", draft.bio, MAX_BIO_CHARS)?;
    let website_url = checked_profile_len(
        "websiteUrl",
        "website URL",
        draft.website_url,
        MAX_WEBSITE_URL_CHARS,
    )?;
    let address = crate::nodes::required_address(pool, viewer)
        .await
        .map_err(|e| ProfileError::Internal(e.to_string()))?;
    let prof = NodeId::Prof(address.clone());
    let prof_string = prof.to_string();
    let current_epoch = mirror::last_ingested_epoch(pool).await?;
    staged::supersede_unsigned_targeting(
        pool,
        viewer,
        Family::Registration,
        &prof_string,
        current_epoch,
    )
    .await?;
    if staged::has_pending_targeting(pool, viewer, Family::Registration, &prof_string).await? {
        return Err(update_in_flight());
    }
    let head = mirror::chain_head(pool, &address, Family::Registration, &prof_string)
        .await?
        .ok_or_else(|| {
            ProfileError::Internal("profile chain head missing from the mirror".into())
        })?;
    let parent = ActId::parse(&head)
        .map_err(|e| ProfileError::Internal(format!("chain head unparseable: {e}")))?;
    let avatar =
        crate::media::plan_profile_image(pool, viewer, "avatarMediaId", draft.avatar_media_id)
            .await?;
    let payload = CograProfile {
        node: viewer,
        display_name,
        bio,
        website_url,
        avatar,
    }
    .encode_for_prepare()
    .map_err(|e| ProfileError::Internal(format!("payload not admissible: {e}")))?;
    prepare::check_write_rule(
        boundary,
        pool,
        &staging,
        viewer,
        &address,
        &[(SigningClass::Edit, 1)],
    )
    .await?;
    let prepared = prepare::prepare_chained(
        boundary,
        pool,
        staging.gc_after_epochs,
        viewer,
        Gesture {
            author: address,
            family: Family::Registration,
            middle: None,
            target: Target::Node(prof),
            p_d: 1.0,
            p_i: 1.0,
            settlement_ref: None,
            license: None,
            asserted_parents: vec![parent],
            deps: vec![],
            payload,
            node: Some(viewer),
        },
    )
    .await
    .map_err(|e| match e {
        PrepareError::EditInFlight => update_in_flight(),
        e => e.into(),
    })?;
    Ok(prepared)
}

/// The refusal a second profile update meets while the first is in
/// flight — the same answer from the early guard and from the one on the
/// staging transaction (`prepare::prepare_chained`).
fn update_in_flight() -> ProfileError {
    ProfileError::BadInput {
        field: "input",
        message: "a profile update is already in flight".into(),
    }
}

/// Pre-commitment materialization of a profile update (substrate.md §6;
/// architecture.md "The write path"): from the moment the author signs,
/// the merged version row exists and every reader is served it, marked
/// pending — the profile-side branch of `content::stage_pending`.
///
/// The row is the update merged onto the **current** profile, its pending
/// version included: an update is a delta along its chain, and the fold is
/// newest-wins per field (user.md §3). The backend serializes profile
/// updates per author ([`prepare_profile_update`]), so a pending row
/// beside this write's own can only be its predecessor's, whose write
/// has landed but whose row the ingestion pass has not promoted yet — the
/// record this update chains behind, whose fields stand until this one
/// replaces them. Merging onto the landed profile instead would restate
/// what that predecessor changed. A retried pre-sign merges onto its own
/// row, which yields the same fields, and collides with it rather than
/// adding a second.
///
/// An unchained Registration is the admission (or a genesis cast): its
/// payload is not a profile update and onboarding owns it, so there is
/// nothing to stage. A chained one is always prepared with its actor as
/// the staged node — the key expiry discards the row by — and one
/// without it is a fault, not a quiet success, for the reason
/// `content::stage_pending` gives.
///
/// The row is built from bytes loaded before the leg was recorded, so
/// the transaction first takes the staged row's share lock and refuses a
/// write a redaction has reaped since as [`ProfileError::Reaped`]
/// (`staged::lock_unreaped`). An account deletion takes the staged row
/// before it blanks the profile rows, so the two lock in the same order.
pub async fn stage_pending(
    pool: &PgPool,
    write: &staged::StagedWrite,
    created_at: chrono::DateTime<chrono::Utc>,
) -> Result<(), ProfileError> {
    if write.proposal.body.asserted_parents.is_empty() {
        return Ok(());
    }
    if write.node_id != Some(write.actor_id) {
        return Err(ProfileError::Internal(
            "a profile update is staged without its actor as node".into(),
        ));
    }
    let update = CograProfile::decode_payload(&write.proposal.payload)
        .map_err(|e| ProfileError::Internal(format!("staged payload not admissible: {e}")))?;
    let base = profile::current_profile(pool, write.actor_id).await?;
    let merged = merge_update(pool, write.actor_id, update, base).await?;
    let mut tx = pool
        .begin()
        .await
        .map_err(|e| ProfileError::Internal(e.to_string()))?;
    match staged::lock_unreaped(&mut tx, write.id).await {
        Ok(()) => {}
        Err(staged::StagedError::Reaped(_)) => return Err(ProfileError::Reaped),
        Err(e) => return Err(e.into()),
    }
    profile::insert_profile_version(
        &mut tx,
        write.actor_id,
        &merged.display_name,
        merged.bio.as_deref(),
        merged.avatar_id,
        merged.website_url.as_deref(),
        None,
        created_at,
    )
    .await?;
    tx.commit()
        .await
        .map_err(|e| ProfileError::Internal(e.to_string()))?;
    Ok(())
}

/// Confirm-side promotion: for every landed profile update, move the
/// payload into permanent carriage and land its version row. The
/// admission Registration (and the genesis casts) are unchained and
/// handled by onboarding; their payloads still move into carriage here.
/// A failure leaves the record un-promoted — the mirror governs, and the
/// next pass re-runs the promotion ([`land_stranded`]) — and is returned
/// rather than swallowed, so the ingestion pass reports what did not
/// follow.
pub async fn land_promoted(
    pool: &PgPool,
    promoted: &[staged::PromotedWrite],
) -> Vec<PromotionFailure> {
    let mut failures = Vec::new();
    for write in promoted {
        if write.family != Family::Registration.as_str() {
            continue;
        }
        if let Err(e) = land_one(pool, write, Landing::Confirm).await {
            failures.push(PromotionFailure::of("profile", write, e));
        }
    }
    failures
}

/// Re-runs the promotion of every landed profile update whose version row
/// is still pending — one an earlier pass marked landed and never
/// promoted, because the promotion failed or the pass ended first
/// (`staged::landed_with_pending_profile`). Confirm drops the mark and
/// stamps the record's coordinates (data-model.md "Actor profiles"); a row
/// left pending would instead outrank every later landed version, since
/// the current-profile read puts pending first, and nothing else ever
/// selects it again.
///
/// A landed update that owns no version row at all is promoted here too
/// (`staged::landed_without_profile_row`): one that landed after its
/// pending row expired, whose insert never committed, so the profile
/// never shows a record that stands on L1. Its landing runs the insert
/// branch ([`Landing::Rebuild`]).
///
/// `promoted` is this pass's own confirmations, left out
/// (`ingest::to_retry`). A failure here rides the outcome like any
/// promotion's and is retried by the next pass.
pub async fn land_stranded(
    pool: &PgPool,
    promoted: &[staged::PromotedWrite],
) -> Result<Vec<PromotionFailure>, ProfileError> {
    let stranded = staged::landed_with_pending_profile(pool).await?;
    let unwritten = staged::landed_without_profile_row(pool).await?;
    let mut failures = Vec::new();
    for (writes, landing_by) in [(stranded, Landing::Retry), (unwritten, Landing::Rebuild)] {
        for write in to_retry(&writes, promoted) {
            if let Err(e) = land_one(pool, write, landing_by).await {
                failures.push(PromotionFailure::of("profile", write, e));
            }
        }
    }
    Ok(failures)
}

/// Promotes one landed profile update.
///
/// The version row is normally already on screen from the pre-commitment
/// ([`stage_pending`]), so landing writes the record's coordinates onto it
/// and drops its pending mark; the coordinates are what order it against
/// the other versions, so two updates by one actor are ordered by their
/// records rather than by which promotion happened to run first. The
/// insert branch is the uncommon path: an update that landed without a
/// pending row of its own — a mirror rebuild, a write staged before
/// pending profile rows existed, or one landing after its pending row
/// expired. The carriage row's lock, taken before any version row is
/// touched, makes two passes promoting one write run one after the other
/// — an update always has its carriage row by then — and since
/// landed rows are not unique on the authoring instant, the insert first
/// asks whether a row already carries it — the other pass's — and appends
/// nothing then.
///
/// The merge is copy-forward (data-model.md "Display-content
/// versioning"): the newest version row alone renders the profile, so a
/// present-but-empty field clears and an absent one keeps what stands. An
/// empty display name never leaves prepare, and one arriving here is
/// therefore a fault rather than a clear.
///
/// Not every landed `Family::Registration` is a profile update: the
/// admission and genesis payloads share the family. A profile update
/// always asserts its chain parent (substrate.md §9) and those are
/// unchained, so that structural fact is the discriminator — the same one
/// `onboarding::ensure_admission_staged` uses for the mirror-image
/// decision. Sniffing the payload's leading bytes instead would
/// re-assert `common::envelope`'s wire framing here, and a change to that
/// framing would silently reclassify every profile update as an admission
/// payload and return `Ok(())` for all of them.
///
/// An unchained Registration writes no profile version, but its payload —
/// the admission Registration carries the handle — still moves into
/// carriage like any landed payload: the staged row is not a payload's
/// permanent home, and a redaction reaps it.
///
/// A Registration whose staged payload a redaction reaped before the
/// record arrived lands reduced: a carriage row holding nothing, and no
/// version row, since there is no update left to apply — the pending row
/// built from the removed bytes goes with them. A redaction that reduced
/// the act while it was being promoted has the last word the same way: no
/// version row stands on bytes it removed.
///
/// The authoring instant, like `sealed`, is set by the pre-sign leg, so a
/// landed update missing it is the same internal fault its sibling is.
///
/// The update is read under the read/ingest admission
/// ([`CograProfile::read_payload`]), as content's landing reads its payload.
async fn land_one(
    pool: &PgPool,
    write: &staged::PromotedWrite,
    landing_by: Landing,
) -> Result<(), ProfileError> {
    let staged_row = match staged::load_promotable(pool, write.id).await? {
        staged::Promotable::Full(row) => row
            .into_landing()
            .ok_or_else(|| ProfileError::Internal("landed write without sealed parts".into()))?,
        staged::Promotable::Custodied(row) => *row,
        staged::Promotable::Reaped(reaped) => {
            let mut tx = pool
                .begin()
                .await
                .map_err(|e| ProfileError::Internal(e.to_string()))?;
            content_store::insert_reduced_act_payload(
                &mut tx,
                &write.act_id,
                Some(reaped.reaped_at),
            )
            .await?;
            if !reaped.body.asserted_parents.is_empty()
                && let Some(created_at) = reaped.pre_signed_at
            {
                content_store::discard_pending(&mut tx, write.actor_id, created_at).await?;
            }
            tx.commit()
                .await
                .map_err(|e| ProfileError::Internal(e.to_string()))?;
            return Ok(());
        }
    };
    let payload = &staged_row.payload;
    let carried = staged_row.carried_pair();
    if staged_row.body.asserted_parents.is_empty() {
        if payload.is_empty() {
            return Ok(());
        }
        let mut tx = pool
            .begin()
            .await
            .map_err(|e| ProfileError::Internal(e.to_string()))?;
        content_store::insert_act_payload(&mut tx, &write.act_id, carried).await?;
        tx.commit()
            .await
            .map_err(|e| ProfileError::Internal(e.to_string()))?;
        return Ok(());
    }
    let update = CograProfile::read_payload(payload)
        .map_err(|e| ProfileError::Internal(format!("landed payload not admissible: {e}")))?
        .fields;
    let created_at = staged_row.pre_signed_at.ok_or_else(|| {
        ProfileError::Internal("landed update without an authoring instant".into())
    })?;
    let meta = mirror::record_meta(pool, &write.act_id)
        .await?
        .ok_or_else(|| ProfileError::Internal("promoted record missing from mirror".into()))?;
    let landing = meta.landing();
    let base = profile::landed_profile(pool, write.actor_id).await?;
    let merged = merge_update(pool, write.actor_id, update, base).await?;
    let mut tx = pool
        .begin()
        .await
        .map_err(|e| ProfileError::Internal(e.to_string()))?;
    content_store::insert_act_payload(&mut tx, &write.act_id, carried).await?;
    if content_store::lock_act_payload(&mut tx, &write.act_id)
        .await?
        .is_some_and(|carriage| carriage.reduced)
    {
        content_store::discard_pending(&mut tx, write.actor_id, created_at).await?;
        tx.commit()
            .await
            .map_err(|e| ProfileError::Internal(e.to_string()))?;
        return Ok(());
    }
    if !profile::land_profile_version(&mut tx, write.actor_id, created_at, landing).await?
        && landing_by.inserts()
        && !profile::has_version_at(&mut tx, write.actor_id, created_at).await?
    {
        profile::insert_profile_version(
            &mut tx,
            write.actor_id,
            &merged.display_name,
            merged.bio.as_deref(),
            merged.avatar_id,
            merged.website_url.as_deref(),
            Some(landing),
            created_at,
        )
        .await?;
    }
    tx.commit()
        .await
        .map_err(|e| ProfileError::Internal(e.to_string()))?;
    Ok(())
}

/// A profile update merged onto a base version — the full field set its
/// version row carries.
struct MergedProfile {
    display_name: String,
    bio: Option<String>,
    avatar_id: Option<Uuid>,
    website_url: Option<String>,
}

/// Merges an update onto the version its caller builds it on, copy-forward:
/// what the update leaves absent keeps the base's value. The pre-commitment
/// builds on the current profile ([`stage_pending`]); the landing's insert
/// branch on the landed one ([`land_one`]), since the pending row it would
/// otherwise find is never its own.
///
/// The update must name its own actor: the payload's node is the binding,
/// and a version row written under another actor would put one person's
/// words on another's profile.
async fn merge_update(
    pool: &PgPool,
    actor_id: Uuid,
    update: CograProfile,
    base: Option<profile::ProfileVersion>,
) -> Result<MergedProfile, ProfileError> {
    if update.node != actor_id {
        return Err(ProfileError::Internal(
            "profile payload names a different actor".into(),
        ));
    }
    let base = base
        .ok_or_else(|| ProfileError::Internal("actor without a seeded profile version".into()))?;
    let display_name = match update.display_name {
        None => base.display_name,
        Some(name) if name.is_empty() => {
            return Err(ProfileError::Internal(
                "a profile update clears the display name".into(),
            ));
        }
        Some(name) => name,
    };
    let avatar_id = merge_image(
        crate::media::resolve_profile_image(pool, actor_id, &update.avatar).await?,
        base.avatar_id,
    );
    Ok(MergedProfile {
        display_name,
        bio: merge_optional(&update.bio, &base.bio),
        avatar_id,
        website_url: merge_optional(&update.website_url, &base.website_url),
    })
}

/// An update's optional display field against the current version:
/// absent keeps, empty clears to NULL, text replaces.
fn merge_optional(update: &Option<String>, current: &Option<String>) -> Option<String> {
    match update {
        None => current.clone(),
        Some(s) if s.is_empty() => None,
        Some(s) => Some(s.clone()),
    }
}

/// An update's image slot against the current version: absent keeps,
/// cleared writes NULL, an asset replaces.
///
/// A slot the payload set but whose asset CoGra no longer holds resolves
/// to `Some(None)` and therefore clears — the honest answer, since the
/// picture the record named is not there to show. The record stands
/// either way; what CoGra can render is a carriage question.
fn merge_image(update: Option<Option<Uuid>>, current: Option<Uuid>) -> Option<Uuid> {
    match update {
        None => current,
        Some(chosen) => chosen,
    }
}
