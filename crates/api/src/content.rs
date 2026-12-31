//! ´mod:module:content´
//!
//! Content authoring and promotion — slice 2 (post.md, comment.md,
//! api-spec.md "Content authoring").
//!
//! Prepare-side: build the Publish / Review gestures with Peer Content
//! Envelope payloads and stage them through the ordinary write path.
//! Confirm-side: promote landed content records into carriage and display
//! rows (architecture.md "The write path" step 5).
//!
//! Nothing here is authoritative about the graph — the display rows and
//! their landing-order columns are projections of the mirror, and the
//! envelope bytes verify against the L1 witness.

use common::envelope::{CograContent, SensitiveMark};
use common::l1::census::Family;
use common::l1::identifier::{ActId, NodeId};
use postgres_store::content::LandingOrder;
use postgres_store::{PgPool, content as content_store, mirror, staged};
use uuid::Uuid;

use crate::ingest::{Landing, PromotionFailure, to_retry};
use crate::l1::L1Boundary;
use crate::media::{
    self, AttachmentDraft, GalleryError, GalleryKind, GalleryPlanError, PlannedGallery,
};
use crate::nodes;
use crate::prepare::{self, Gesture, PrepareError, StageOn, Staging, Target};
use crate::ratelimit::SigningClass;
use crate::references::{self, ReferenceDraft, ReferenceError, ReferencesError};
use crate::topics::{self, TagDraft, TagError, TopicsError};

/// The low-defaults stance value (invitations.md §3) that the clients'
/// wizards and pads pre-fill: defaults sit low so stronger stances stay
/// expressible. Exported to both clients as `stance.tapDefault`.
///
/// The server never applies it. A user signs only values they chose and
/// saw, so every stance dimension is a required wire field, and a value
/// the server filled in after the fact would be a signature over
/// something nobody picked.
pub const TAP_DEFAULT_STANCE: f64 = 0.1;

/// The longest title a Post carries (post.md §1), counted in Unicode
/// scalar values — the unit every character cap on this surface counts
/// in, `MAX_ALT_TEXT_CHARS` included.
///
/// Named rather than inline because both clients enforce it before a
/// round trip: the number leaves here through `client-constants.json`,
/// so a composer refuses the title the server would refuse instead of
/// spending the round trip to find out.
pub const MAX_TITLE_CHARS: usize = 100;

/// The longest description a Post carries (post.md §1), Unicode scalar
/// values like every cap on this surface. The words beside a picture,
/// so its ceiling sits well below the words-only body's.
pub const MAX_DESCRIPTION_CHARS: usize = 500;

/// The longest a Post's words-body may run (post.md §1) when the body
/// is words and not media, Unicode scalar values.
pub const MAX_POST_BODY_CHARS: usize = 5000;

/// The longest a Comment's body may run (comment.md §1), Unicode scalar
/// values. A comment's body is mandatory and never XOR'd with its
/// media, so this bounds the text a comment always carries.
pub const MAX_COMMENT_BODY_CHARS: usize = 2000;

/// The longest a self-mark's public reason may run (post.md §1), Unicode
/// scalar values — short by design: the reason is a content warning
/// read before the veil is lifted, not a second body.
pub const MAX_SENSITIVE_REASON_CHARS: usize = 140;

/// The resolution the canonical string renders and the wire accepts:
/// three decimal places. A degree is a judgment, not a measurement, so
/// the grid is coarse enough to be readable and fine enough that no
/// tier CoGra publishes needs rounding.
const AXIS_STEPS: f64 = 1000.0;

/// License qualifiers, declared at authoring time and immutable
/// (post.md §1; platform-guidelines.md §5). Both axes are degrees on
/// `[0, 1]` — attribution `a` and provenance `o` (layer1-interface.md
/// §10); neither is a switch. The pair rides
/// the structural record as public protocol references
/// (layer1-interface.md §8.2) — never the envelope, so it survives every
/// payload state.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct License {
    pub attribution: f64,
    pub provenance: f64,
}

impl License {
    /// Public Domain, `(a, o) = (0, 0)`: the unique point of zero
    /// severity, where a use carries no downstream obligation whatever
    /// (layer1-interface.md §10). CoGra's default license.
    pub const PUBLIC_DOMAIN: Self = Self {
        attribution: 0.0,
        provenance: 0.0,
    };

    /// Checks a caller-supplied pair and snaps each axis to the
    /// published grid. Refuses anything off the square or finer than the
    /// grid, rather than silently publishing bytes the author did not
    /// choose.
    pub fn checked(attribution: f64, provenance: f64) -> Result<Self, ContentError> {
        Ok(Self {
            attribution: axis("license.attribution", attribution)?,
            provenance: axis("license.provenance", provenance)?,
        })
    }

    /// The canonical structural string CoGra publishes
    /// (data-model.md "License qualifiers"): `a=<degree>;o=<degree>`,
    /// each degree a decimal on `[0, 1]` with trailing zeros trimmed.
    pub fn canonical(&self) -> String {
        format!(
            "a={};o={}",
            render_axis(self.attribution),
            render_axis(self.provenance)
        )
    }

    /// The pair a canonical string encodes; None when the string is not
    /// a well-formed license at all. The read side has no license of its
    /// own to fall back on — a record's own bytes are the only source.
    ///
    /// Deliberately more permissive than [`checked`](Self::checked): the
    /// writing side enforces the three-decimal grid, and this side does
    /// not. A landed record's bytes are fact whatever the grid says, and
    /// a reader that refused an off-grid value would serve nothing for a
    /// record that exists rather than serving what it says. Note that a
    /// value off the grid does not survive `canonical()` unchanged —
    /// `0.0005` renders as `0.001` — so parse-then-render is idempotent
    /// only on the grid CoGra publishes on.
    pub fn parse(canonical: &str) -> Option<Self> {
        let (a, o) = canonical.split_once(';')?;
        let attribution = parse_axis(a.strip_prefix("a=")?)?;
        let provenance = parse_axis(o.strip_prefix("o=")?)?;
        Some(Self {
            attribution,
            provenance,
        })
    }
}

fn axis(field: &'static str, value: f64) -> Result<f64, ContentError> {
    if !value.is_finite() || !(0.0..=1.0).contains(&value) {
        return Err(ContentError::BadInput {
            field,
            message: "a license axis is a degree on [0, 1]".into(),
        });
    }
    let steps = value * AXIS_STEPS;
    if (steps - steps.round()).abs() > 1e-6 {
        return Err(ContentError::BadInput {
            field,
            message: "a license axis carries at most three decimal places".into(),
        });
    }
    Ok(steps.round() / AXIS_STEPS)
}

fn render_axis(value: f64) -> String {
    let rendered = format!("{value:.3}");
    rendered
        .trim_end_matches('0')
        .trim_end_matches('.')
        .to_owned()
}

fn parse_axis(value: &str) -> Option<f64> {
    let parsed: f64 = value.parse().ok()?;
    (parsed.is_finite() && (0.0..=1.0).contains(&parsed)).then_some(parsed)
}

#[cfg(test)]
mod license_tests {
    use super::{AXIS_STEPS, ContentError, License};

    /// Each published licence tier renders to its own canonical string.
    /// ´claim:content:a-tier-renders-canonically´
    #[test]
    fn canonical_renders_the_published_tiers() {
        let cases = [
            (0.0, 0.0, "a=0;o=0"),
            (0.5, 0.0, "a=0.5;o=0"),
            (1.0, 0.5, "a=1;o=0.5"),
            (1.0, 1.0, "a=1;o=1"),
        ];
        for (attribution, provenance, expected) in cases {
            let license = License {
                attribution,
                provenance,
            };
            assert_eq!(license.canonical(), expected);
        }
    }

    /// Every point of the licence grid parses back to the value its canonical rendering came from.
    /// ´claim:content:the-licence-grid-round-trips´
    #[test]
    fn canonical_round_trips_across_the_whole_grid() {
        for steps in 0..=1000 {
            let license = License::checked(
                f64::from(steps) / AXIS_STEPS,
                f64::from(1000 - steps) / AXIS_STEPS,
            )
            .expect("every grid point is a license");
            assert_eq!(License::parse(&license.canonical()), Some(license));
        }
    }

    /// Every licence string the retired ladder ever published still parses, so no landed record becomes unreadable.
    /// ´claim:content:published-licence-strings-stay-readable´
    #[test]
    fn every_string_the_retired_ladder_published_still_parses() {
        for a in ["0", "1"] {
            for o in ["0", "0.5", "1"] {
                let ladder = format!("a={a};o={o}");
                let parsed = License::parse(&ladder).expect("a ladder string is a float pair");
                assert_eq!(parsed.canonical(), ladder);
            }
        }
    }

    /// A licence string this instance never published is refused rather than guessed at.
    /// ´claim:content:an-unpublished-licence-string-is-refused´
    #[test]
    fn parse_refuses_what_cogra_never_published() {
        for bad in [
            "a=0",
            "a=0;o",
            "o=0;a=0",
            "a=;o=0",
            "a=2;o=0",
            "a=-0.5;o=0",
            "a=0;o=NONE",
            "",
        ] {
            assert!(License::parse(bad).is_none(), "{bad} parsed");
        }
    }

    /// An off-grid axis is a value the writing side refuses and the
    /// reading side accepts, because a landed record's bytes are fact
    /// whatever the grid says. Rendering it does not round-trip, which
    /// is the cost of that choice and is stated here rather than left
    /// to be discovered.
    ///
    /// A licence finer than the published grid is refused on the way in and read back as written on the way out.
    /// ´claim:content:an-off-grid-licence-reads-back-as-written´
    #[test]
    fn parse_reads_an_off_grid_axis_the_writer_would_refuse() {
        assert!(
            License::checked(0.0005, 0.0).is_err(),
            "the writing side holds the grid"
        );
        let read = License::parse("a=0.0005;o=0").expect("a landed record's own bytes");
        assert_eq!(read.attribution, 0.0005);
        assert_eq!(
            read.canonical(),
            "a=0.001;o=0",
            "off the grid, parse-then-render is not idempotent"
        );
    }

    /// The checked constructor admits every licence the square defines.
    /// ´claim:content:the-licence-square-is-admitted-whole´
    #[test]
    fn checked_accepts_the_whole_square() {
        assert_eq!(
            License::checked(0.25, 0.75).expect("interior points are licenses"),
            License {
                attribution: 0.25,
                provenance: 0.75,
            }
        );
    }

    /// A licence a degree off the square or off the grid entirely is refused at construction.
    /// ´claim:content:a-licence-off-the-square-is-refused´
    #[test]
    fn checked_refuses_degrees_off_the_square_or_off_the_grid() {
        for (a, o) in [
            (-0.1, 0.0),
            (1.1, 0.0),
            (0.0, f64::NAN),
            (0.0, f64::INFINITY),
            (0.0, 0.0005),
        ] {
            assert!(
                matches!(License::checked(a, o), Err(ContentError::BadInput { .. })),
                "({a}, {o}) was accepted"
            );
        }
    }
}

#[derive(Debug, thiserror::Error)]
pub enum ContentError {
    #[error("{message}")]
    BadInput {
        field: &'static str,
        message: String,
    },
    /// The referenced content does not exist.
    #[error("not found")]
    NotFound,
    /// The viewer is not the creator — edit eligibility (post.md §4).
    #[error("only the creator's edits win the fold")]
    NotCreator,
    /// A topic declaration in the creation batch was refused; the path
    /// names the offending entry.
    #[error(transparent)]
    Tags(#[from] TagError),
    /// A citation in the creation batch was refused; the path names the
    /// offending entry.
    #[error(transparent)]
    References(#[from] ReferenceError),
    /// An attachment in the gallery was refused; the path names the
    /// offending entry.
    #[error(transparent)]
    Gallery(#[from] GalleryError),
    #[error(transparent)]
    Prepare(#[from] PrepareError),
    /// The staged write being materialized was reaped by a redaction
    /// after its leg was recorded. Nothing was staged.
    #[error("the staged write was reaped by a redaction")]
    Reaped,
    #[error(transparent)]
    Storage(#[from] sqlx::Error),
    #[error("internal: {0}")]
    Internal(String),
}

impl From<GalleryPlanError> for ContentError {
    fn from(e: GalleryPlanError) -> Self {
        match e {
            GalleryPlanError::BadInput(e) => Self::Gallery(e),
            GalleryPlanError::Internal(m) => Self::Internal(m),
        }
    }
}

impl From<TopicsError> for ContentError {
    fn from(e: TopicsError) -> Self {
        match e {
            TopicsError::BadInput(e) => Self::Tags(e),
            TopicsError::Prepare(e) => Self::Prepare(e),
            TopicsError::Internal(m) => Self::Internal(m),
        }
    }
}

impl From<ReferencesError> for ContentError {
    fn from(e: ReferencesError) -> Self {
        match e {
            ReferencesError::BadInput(e) => Self::References(e),
            ReferencesError::Prepare(e) => Self::Prepare(e),
            ReferencesError::Storage(e) => Self::Storage(e),
            ReferencesError::Internal(m) => Self::Internal(m),
        }
    }
}

impl From<content_store::ContentError> for ContentError {
    fn from(e: content_store::ContentError) -> Self {
        match e {
            content_store::ContentError::Storage(e) => Self::Storage(e),
        }
    }
}

impl From<staged::StagedError> for ContentError {
    fn from(e: staged::StagedError) -> Self {
        match e {
            staged::StagedError::Storage(e) => Self::Storage(e),
            e => Self::Internal(e.to_string()),
        }
    }
}

impl From<mirror::MirrorError> for ContentError {
    fn from(e: mirror::MirrorError) -> Self {
        match e {
            mirror::MirrorError::Storage(e) => Self::Storage(e),
            e => Self::Internal(e.to_string()),
        }
    }
}

pub struct PostDraft {
    pub title: Option<String>,
    pub description: Option<String>,
    /// The words half of the body. A post's body is words **or** media,
    /// never both — words beside a picture go in the description — so this
    /// is absent exactly when the gallery carries the body.
    pub content: Option<String>,
    pub license: License,
    /// The author's attachment, exactly as the user chose it — never
    /// optional, so no path can reach the minting record without one.
    pub p_directed: f64,
    /// The topics declared at creation. Explicit structured input, never
    /// parsed from the body, so display content and graph structure stay
    /// decoupled (api-spec.md "Content authoring").
    pub tags: Vec<TagDraft>,
    /// The citations declared at creation — quotes, embeds and mentions
    /// alike, since the target's class is the whole distinction (D2).
    /// Structured input for the same reason tags are, and for one more: a
    /// mention resolves at render time against the actor's *current*
    /// handle, which a name frozen into the body could not do
    /// (erasure.md §3).
    pub references: Vec<ReferenceDraft>,
    /// The gallery at creation — the full intended arrangement,
    /// referencing assets already uploaded. Attaching mints no record and
    /// costs no θ: the digests ride the Publish that is already being
    /// paid for.
    pub attachments: Vec<AttachmentDraft>,
    /// The author's own sensitive mark and its optional public reason,
    /// as the seal's switch sends them. Validated together by
    /// [`self_mark`].
    pub sensitive: SelfMarkDraft,
}

/// The self-mark as the write surface carries it: the switch and the
/// sheet's reason, still unvalidated against each other.
///
/// The two arrive apart because that is how the seal presents them — one
/// switch, one optional line — and are reconciled once, in [`self_mark`],
/// so create and edit refuse the same combination for the same reason.
#[derive(Default)]
pub struct SelfMarkDraft {
    pub sensitive: bool,
    pub reason: Option<String>,
}

/// An edit's complete field set: the payload is the Post's whole new
/// content state, so an absent title or description is a Post without
/// one (post.md §4).
pub struct PostEditDraft {
    pub id: Uuid,
    pub title: Option<String>,
    pub description: Option<String>,
    pub content: Option<String>,
    /// The gallery the edit leaves standing — the complete arrangement,
    /// not a delta. Reordering five pictures is this one act, priced once:
    /// the order is written with the rest of the post, and per-picture
    /// pricing has never existed.
    pub attachments: Vec<AttachmentDraft>,
    /// The self-mark the edit leaves standing. Complete state like the
    /// rest: an edit that sends `sensitive: false` unmarks the post.
    pub sensitive: SelfMarkDraft,
    /// The author's stance pick riding the edit's own record: its
    /// attachment, `0` (inert) unless the author moved it. `p_i` is
    /// census-fixed at 1, as on the genesis.
    pub p_directed: f64,
}

pub struct CommentDraft {
    pub target: Uuid,
    pub content: String,
    pub license: License,
    /// Effort and enthusiasm, exactly as the user chose them.
    pub p_directed: f64,
    pub p_interest: f64,
    /// The topics declared at creation — a Comment is Taggable like any
    /// other passive node (layer1-interface.md §9).
    pub tags: Vec<TagDraft>,
    /// The citations declared at creation — a Comment is a citing
    /// artifact like any other passive node (comment.md §3).
    pub references: Vec<ReferenceDraft>,
    /// The gallery at creation. A comment is text **plus** optional media,
    /// deliberately asymmetric to a post's XOR: an answer is words first.
    pub attachments: Vec<AttachmentDraft>,
    /// The author's own sensitive mark. A comment seals through the same
    /// seal a post does (design/readme.md §13), so it carries the same
    /// switch.
    pub sensitive: SelfMarkDraft,
}

pub struct CommentEditDraft {
    pub id: Uuid,
    pub content: String,
    /// The gallery the edit leaves standing, complete.
    pub attachments: Vec<AttachmentDraft>,
    /// The self-mark the edit leaves standing, complete like the body.
    pub sensitive: SelfMarkDraft,
}

/// A prepared content write: the staged batch plus the L2 node id the
/// envelope carries (the display row's UUID once it lands).
///
/// Creating content stages a *batch* — the minting record plus one Tag
/// record per declared topic, each its own priced act (api-spec.md
/// "Content authoring"). The minting record is always `writes[0]`; the
/// device signs the whole batch through one handshake loop, so the batch
/// length is what makes the gesture's cost legible before signing.
pub struct PreparedContent {
    pub node: Uuid,
    pub writes: Vec<prepare::Prepared>,
}

impl PreparedContent {
    fn single(node: Uuid, prepared: prepare::Prepared) -> Self {
        Self {
            node,
            writes: vec![prepared],
        }
    }
}

fn stance_range(field: &'static str, v: f64) -> Result<(), ContentError> {
    if (-1.0..=1.0).contains(&v) {
        Ok(())
    } else {
        Err(ContentError::BadInput {
            field,
            message: "stance parameters must lie in [-1, 1]".into(),
        })
    }
}

/// The post body's exclusive-or (Q45(1)): a body is **words or media**,
/// one picture, a set, or one video with a cover — never both, and never
/// neither. Words beside media are a description, which stays optional
/// alongside the title.
///
/// Returns the words the version row stores: the author's text, or the
/// empty string for a media body. Empty is how "this post has no words"
/// is stored and how the read side answers a null `content` value — the
/// same rule the envelope runs, where absent and present-and-empty both
/// render as nothing.
///
/// A comment does not come through here: its body is text plus optional
/// media, and the asymmetry is the design's, not an oversight.
fn post_body(content: Option<String>, gallery: &PlannedGallery) -> Result<String, ContentError> {
    let words = content.filter(|c| !c.trim().is_empty());
    if let Some(words) = &words
        && words.chars().count() > MAX_POST_BODY_CHARS
    {
        return Err(ContentError::BadInput {
            field: "content",
            message: format!("the body is longer than {MAX_POST_BODY_CHARS} characters"),
        });
    }
    let has_media = !gallery.attachment_ids.is_empty();
    match (words, has_media) {
        (Some(_), true) => Err(ContentError::BadInput {
            field: "content",
            message: "a post's body is words or media, not both — words beside media \
                      go in the description"
                .into(),
        }),
        (None, false) => Err(ContentError::BadInput {
            field: "content",
            message: "a post needs a body: words or at least one attachment".into(),
        }),
        (Some(words), false) => Ok(words),
        (None, true) => Ok(String::new()),
    }
}

/// A words body carries no description (K8.1/D4): a description is how
/// words stand BESIDE pictures, so words beside words would only ask the
/// reader which of the two is the post. `body` is `post_body`'s answer —
/// empty exactly for a media body — and `description` is already
/// blank-folded, so a whitespace-only one never refuses.
///
/// Create and edit both come through here, so an edit cannot land the
/// pair a create would have refused.
fn description_beside(body: &str, description: Option<&str>) -> Result<(), ContentError> {
    if body.is_empty() || description.is_none() {
        return Ok(());
    }
    Err(ContentError::BadInput {
        field: "description",
        message: "a post whose body is words carries no description — words beside media \
                  are the description's only place"
            .into(),
    })
}

/// The title as the envelope will carry it: trimmed, length-checked, and
/// blank folded to absent so `""` and null cannot mean two different
/// nothings — the same rule the body and the self-mark's reason run.
///
/// Create and edit both come through here, so an edit cannot land a title
/// a create would have refused.
fn checked_title(raw: Option<String>) -> Result<Option<String>, ContentError> {
    match raw.as_deref().map(str::trim) {
        Some(title) if title.chars().count() > MAX_TITLE_CHARS => Err(ContentError::BadInput {
            field: "title",
            message: format!("the title is longer than {MAX_TITLE_CHARS} characters"),
        }),
        Some(title) if !title.is_empty() => Ok(Some(title.to_string())),
        _ => Ok(None),
    }
}

/// The description as the envelope will carry it: the same trim,
/// length-check and blank-fold `checked_title` runs, at the
/// description's own cap.
///
/// Create and edit both come through here, so an edit cannot land a
/// description a create would have refused.
fn checked_description(raw: Option<String>) -> Result<Option<String>, ContentError> {
    match raw.as_deref().map(str::trim) {
        Some(description) if description.chars().count() > MAX_DESCRIPTION_CHARS => {
            Err(ContentError::BadInput {
                field: "description",
                message: format!(
                    "the description is longer than {MAX_DESCRIPTION_CHARS} characters"
                ),
            })
        }
        Some(description) if !description.is_empty() => Ok(Some(description.to_string())),
        _ => Ok(None),
    }
}

/// A comment's body, length-checked at its own cap. A comment's body is
/// mandatory — never XOR'd with media the way a post's is — so this only
/// bounds the length; emptiness is enforced upstream of this surface.
///
/// Create and edit both come through here, so an edit cannot land a
/// body a create would have refused.
fn checked_comment_body(content: String) -> Result<String, ContentError> {
    if content.chars().count() > MAX_COMMENT_BODY_CHARS {
        return Err(ContentError::BadInput {
            field: "content",
            message: format!("the comment is longer than {MAX_COMMENT_BODY_CHARS} characters"),
        });
    }
    Ok(content)
}

/// The author's self-mark as the envelope carries it, or a refusal.
///
/// A reason without the switch is refused rather than dropped: the author
/// wrote a warning nobody would ever be shown, and silently discarding it
/// would sign a state they did not intend. A blank reason is no reason —
/// the same rule the body runs, where absent and present-and-empty both
/// render as nothing.
fn self_mark(draft: SelfMarkDraft) -> Result<Option<SensitiveMark>, ContentError> {
    let reason = draft.reason.filter(|r| !r.trim().is_empty());
    if let Some(reason) = &reason
        && reason.chars().count() > MAX_SENSITIVE_REASON_CHARS
    {
        return Err(ContentError::BadInput {
            field: "sensitiveReason",
            message: format!("the reason is longer than {MAX_SENSITIVE_REASON_CHARS} characters"),
        });
    }
    match (draft.sensitive, reason) {
        (false, Some(_)) => Err(ContentError::BadInput {
            field: "sensitiveReason",
            message: "a reason needs the mark it explains — set sensitive to true".into(),
        }),
        (false, None) => Ok(None),
        (true, reason) => Ok(Some(SensitiveMark { reason })),
    }
}

/// The refusal of an edit on a removed post or comment (api-spec.md
/// `preparePostEdit`): the edit would become the node's newest version and
/// put words back where they were removed — the removed node
/// shows no Edit and no menu (bhv/Removed.md, bhv/CommentRemoved.md).
fn removed_takes_no_edit() -> ContentError {
    ContentError::BadInput {
        field: "id",
        message: "removed content takes no edit".into(),
    }
}

/// The refusal a second edit of one node meets while the first is in
/// flight — the same answer from the early guard and from the one on the
/// staging transaction (`prepare::prepare_chained`).
fn edit_in_flight() -> ContentError {
    ContentError::BadInput {
        field: "id",
        message: "an edit of this content is already in flight".into(),
    }
}

/// Maps a chained edit's prepare refusal, giving the in-flight one its
/// field-level answer.
fn edit_prepare_refusal(e: PrepareError) -> ContentError {
    match e {
        PrepareError::EditInFlight => edit_in_flight(),
        e => e.into(),
    }
}

async fn author_address(pool: &PgPool, viewer: Uuid) -> Result<String, ContentError> {
    nodes::required_address(pool, viewer)
        .await
        .map_err(|e| ContentError::Internal(e.to_string()))
}

/// Prepares a new Post: one genesis Publish whose envelope carries the
/// display fields (post.md §1), plus one Tag act per declared topic and
/// one Reference act per declared citation. The attachment is written as
/// the user chose it; `p_i` is census-fixed at 1.
///
/// Everything the batch could be refused for is checked before the
/// minting record is staged — the topic names, the citation targets, and
/// the balance against the batch's whole price. A refusal therefore
/// leaves nothing in flight, which is what "a malformed batch must not
/// leave half its acts in flight" means once a batch can reach 21 acts
/// (api-spec.md "Conventions"; D19).
pub async fn prepare_post<B: L1Boundary>(
    pool: &PgPool,
    boundary: &B,
    staging: Staging,
    viewer: Uuid,
    draft: PostDraft,
) -> Result<PreparedContent, ContentError> {
    let planned = plan_post(pool, viewer, draft).await?;
    prepare_planned_post(&mut StageOn::each(pool), boundary, staging, viewer, planned).await
}

/// A post draft whose input holds: every field checked, every citation
/// resolved and the gallery read.
pub(crate) struct PlannedPost {
    p_d: f64,
    title: Option<String>,
    description: Option<String>,
    body: String,
    license: License,
    tags: Vec<topics::PlannedTag>,
    citations: Vec<references::PlannedReference>,
    gallery: PlannedGallery,
    mark: Option<SensitiveMark>,
}

/// Checks a post's input, the half of [`prepare_post`] that asks nothing
/// about its author's account. An applicant's carried post is planned
/// before the account lock opens; the lock protects none of what this reads.
pub(crate) async fn plan_post(
    pool: &PgPool,
    viewer: Uuid,
    draft: PostDraft,
) -> Result<PlannedPost, ContentError> {
    let p_d = draft.p_directed;
    stance_range("pDirected", p_d)?;
    let title = checked_title(draft.title)?;
    let description = checked_description(draft.description)?;
    let tags = topics::plan_batch(&draft.tags)?;
    let citations = references::plan_batch(pool, &draft.references).await?;
    let gallery = media::plan_gallery(pool, viewer, GalleryKind::Post, &draft.attachments).await?;
    let body = post_body(draft.content, &gallery)?;
    description_beside(&body, description.as_deref())?;
    let mark = self_mark(draft.sensitive)?;
    Ok(PlannedPost {
        p_d,
        title,
        description,
        body,
        license: draft.license,
        tags,
        citations,
        gallery,
        mark,
    })
}

/// [`prepare_post`] from a plan, where the caller says which transaction
/// the batch joins.
pub(crate) async fn prepare_planned_post<B: L1Boundary>(
    on: &mut StageOn<'_>,
    boundary: &B,
    staging: Staging,
    viewer: Uuid,
    planned: PlannedPost,
) -> Result<PreparedContent, ContentError> {
    let gc_after_epochs = staging.gc_after_epochs;
    let PlannedPost {
        p_d,
        title,
        description,
        body,
        license,
        tags,
        citations,
        gallery,
        mark,
    } = planned;
    let address = on
        .required_address(viewer)
        .await
        .map_err(|e| ContentError::Internal(e.to_string()))?;
    prepare::check_write_rule_on(
        boundary,
        on,
        &staging,
        viewer,
        &address,
        &batch_acts(SigningClass::Post, &tags, &citations),
    )
    .await?;
    let node = Uuid::new_v4();
    let payload = CograContent {
        node,
        title,
        description,
        body: Some(body),
        media: gallery.manifest,
        sensitive: mark,
    }
    .encode_for_prepare()
    .map_err(|e| ContentError::Internal(format!("payload not admissible: {e}")))?;
    let prepared = prepare::prepare_on(
        boundary,
        on,
        gc_after_epochs,
        viewer,
        Gesture {
            author: address.clone(),
            family: Family::Publish,
            middle: None,
            target: Target::OwnMint,
            p_d,
            p_i: 1.0,
            settlement_ref: None,
            license: Some(license.canonical()),
            asserted_parents: vec![],
            deps: vec![],
            payload,
            node: Some(node),
        },
    )
    .await?;
    let tag_writes = stage_tags(
        on,
        boundary,
        gc_after_epochs,
        viewer,
        &address,
        &prepared,
        &tags,
    )
    .await?;
    let reference_writes = stage_references(
        on,
        boundary,
        gc_after_epochs,
        viewer,
        &address,
        &prepared,
        &citations,
    )
    .await?;
    let mut writes = vec![prepared];
    writes.extend(tag_writes);
    writes.extend(reference_writes);
    Ok(PreparedContent { node, writes })
}

/// The priced acts a creation batch stages, per signing class: the minting
/// record, plus one claim per topic and one per citation (api-spec.md
/// "Content authoring").
///
/// Their sum is the number D19's pre-check prices, and the number the
/// composer shows as "creates N signed actions" — one gesture to the
/// author, N θ-debits to the substrate.
fn batch_acts(
    minting: SigningClass,
    tags: &[topics::PlannedTag],
    citations: &[references::PlannedReference],
) -> [(SigningClass, usize); 2] {
    [
        (minting, 1),
        (
            SigningClass::Claim,
            tags.len() + references::act_count(citations),
        ),
    ]
}

/// The tag half of a creation batch: one Tag per topic, each entering the
/// node the minting record mints.
///
/// The middle is read off the minting record's own target rather than
/// recomputed — for a genesis act that target *is* the node's identifier,
/// and it only exists once prepare has allocated the sequence value. Each
/// Tag declares the minting act as a dependency so the epoch close cannot
/// order a topic claim ahead of the node it claims about
/// (`l1-standin::close` selects only acts whose deps already stand).
async fn stage_tags<B: L1Boundary>(
    on: &mut StageOn<'_>,
    boundary: &B,
    gc_after_epochs: i64,
    viewer: Uuid,
    address: &str,
    minting: &prepare::Prepared,
    tags: &[topics::PlannedTag],
) -> Result<Vec<prepare::Prepared>, ContentError> {
    if tags.is_empty() {
        return Ok(Vec::new());
    }
    let middle = minting.proposal.body.target.clone();
    let deps = vec![minting.proposal.body.act_id()];
    let site = topics::TagSite {
        author: address,
        middle: &middle,
        deps: &deps,
    };
    Ok(topics::stage_tags(on, boundary, gc_after_epochs, viewer, site, tags).await?)
}

/// The citation half of a creation batch: one Reference per cited target,
/// each hung off the node the minting record mints.
///
/// The middle comes off the minting record's own target for the same
/// reason the tags' does — for a genesis act that target *is* the node's
/// identifier, and it exists only once prepare has allocated the sequence
/// value. Each citation declares the minting act as a dependency, so the
/// epoch close cannot order a citation ahead of the artifact it cites
/// from; a still-pending *target* adds its own minting act beside it, in
/// `references::reference_gesture` (D17).
async fn stage_references<B: L1Boundary>(
    on: &mut StageOn<'_>,
    boundary: &B,
    gc_after_epochs: i64,
    viewer: Uuid,
    address: &str,
    minting: &prepare::Prepared,
    citations: &[references::PlannedReference],
) -> Result<Vec<prepare::Prepared>, ContentError> {
    if citations.is_empty() {
        return Ok(Vec::new());
    }
    let middle = minting.proposal.body.target.clone();
    let deps = vec![minting.proposal.body.act_id()];
    let site = references::ReferenceSite {
        author: address,
        middle: &middle,
        deps: &deps,
    };
    Ok(
        references::stage_references(on, boundary, gc_after_epochs, viewer, site, citations)
            .await?,
    )
}

/// Prepares a Post edit: an ordinary-role Publish toward the existing
/// Content node at the author's picked attachment — `0`, inert, unless
/// moved — chained behind the current head (post.md §4; substrate.md
/// §9). Eligibility (creator only) and serialization (one in-flight edit
/// per node and author) are enforced here — the API refuses to prepare a
/// record its fold would never read (api-spec.md "Conventions").
///
/// Nothing compares the new state with the standing one: a
/// content-identical edit whose only change is the pick is a real
/// version like any other.
pub async fn prepare_post_edit<B: L1Boundary>(
    pool: &PgPool,
    boundary: &B,
    staging: Staging,
    viewer: Uuid,
    draft: PostEditDraft,
) -> Result<PreparedContent, ContentError> {
    let p_d = draft.p_directed;
    stance_range("pDirected", p_d)?;
    let post = content_store::post(pool, draft.id)
        .await?
        .ok_or(ContentError::NotFound)?;
    if post.author_id != viewer {
        return Err(ContentError::NotCreator);
    }
    if post.redaction_reason.is_some() {
        return Err(removed_takes_no_edit());
    }
    let title = checked_title(draft.title)?;
    let description = checked_description(draft.description)?;
    let gallery = media::plan_gallery(pool, viewer, GalleryKind::Post, &draft.attachments).await?;
    let body = post_body(draft.content, &gallery)?;
    description_beside(&body, description.as_deref())?;
    let mark = self_mark(draft.sensitive)?;
    let address = author_address(pool, viewer).await?;
    let node =
        chained_edit_target(pool, viewer, Family::Publish, &post.l1_node_id, &address).await?;
    prepare::check_write_rule(
        boundary,
        pool,
        &staging,
        viewer,
        &address,
        &[(SigningClass::Edit, 1)],
    )
    .await?;
    let payload = CograContent {
        node: post.id,
        title,
        description,
        body: Some(body),
        media: gallery.manifest,
        sensitive: mark,
    }
    .encode_for_prepare()
    .map_err(|e| ContentError::Internal(format!("payload not admissible: {e}")))?;
    let prepared = prepare::prepare_chained(
        boundary,
        pool,
        staging.gc_after_epochs,
        viewer,
        Gesture {
            author: address,
            family: Family::Publish,
            middle: None,
            target: Target::Node(node.target),
            p_d,
            p_i: 1.0,
            settlement_ref: None,
            license: None,
            asserted_parents: vec![node.parent],
            deps: vec![],
            payload,
            node: Some(post.id),
        },
    )
    .await
    .map_err(edit_prepare_refusal)?;
    Ok(PreparedContent::single(post.id, prepared))
}

/// Prepares a new Comment: one genesis Review — A leg to the parent,
/// terminal leg minting the Comment (comment.md §1) — plus one Tag act
/// per declared topic and one Reference act per declared citation. This
/// slice offers the comment box on Posts and Comments (which parents the
/// UI offers is product policy, never a substrate limit — comment.md §1).
///
/// The same whole-batch discipline as `prepare_post`: everything
/// refusable is refused before the minting record is staged.
///
/// A reply to a still-pending parent declares the parent's minting act
/// as a dependency, so it lands behind its parent or expires with it —
/// never as a reply to a parent that never existed.
pub async fn prepare_comment<B: L1Boundary>(
    pool: &PgPool,
    boundary: &B,
    staging: Staging,
    viewer: Uuid,
    draft: CommentDraft,
) -> Result<PreparedContent, ContentError> {
    let gc_after_epochs = staging.gc_after_epochs;
    let p_d = draft.p_directed;
    let p_i = draft.p_interest;
    stance_range("pDirected", p_d)?;
    stance_range("pInterest", p_i)?;
    let content = checked_comment_body(draft.content)?;
    let tags = topics::plan_batch(&draft.tags)?;
    let citations = references::plan_batch(pool, &draft.references).await?;
    let gallery =
        media::plan_gallery(pool, viewer, GalleryKind::Comment, &draft.attachments).await?;
    let mark = self_mark(draft.sensitive)?;
    let parent = parent_node(pool, draft.target).await?;
    let address = author_address(pool, viewer).await?;
    prepare::check_write_rule(
        boundary,
        pool,
        &staging,
        viewer,
        &address,
        &batch_acts(SigningClass::Comment, &tags, &citations),
    )
    .await?;
    let node = Uuid::new_v4();
    let payload = CograContent {
        node,
        title: None,
        description: None,
        body: Some(content),
        media: gallery.manifest,
        sensitive: mark,
    }
    .encode_for_prepare()
    .map_err(|e| ContentError::Internal(format!("payload not admissible: {e}")))?;
    let prepared = prepare::prepare(
        boundary,
        pool,
        gc_after_epochs,
        viewer,
        Gesture {
            author: address.clone(),
            family: Family::Review,
            middle: Some(parent.node),
            target: Target::OwnMint,
            p_d,
            p_i,
            settlement_ref: None,
            license: Some(draft.license.canonical()),
            asserted_parents: vec![],
            deps: nodes::deps_awaiting(&[], [&parent.awaits]),
            payload,
            node: Some(node),
        },
    )
    .await?;
    let tag_writes = stage_tags(
        &mut StageOn::each(pool),
        boundary,
        gc_after_epochs,
        viewer,
        &address,
        &prepared,
        &tags,
    )
    .await?;
    let reference_writes = stage_references(
        &mut StageOn::each(pool),
        boundary,
        gc_after_epochs,
        viewer,
        &address,
        &prepared,
        &citations,
    )
    .await?;
    let mut writes = vec![prepared];
    writes.extend(tag_writes);
    writes.extend(reference_writes);
    Ok(PreparedContent { node, writes })
}

/// Prepares a Comment edit: an ordinary-role Review at (0,0) — A leg to
/// the genesis parent, terminal leg to the existing Comment
/// (comment.md §4).
///
/// An edit awaits no parent mint: it chains behind its landed genesis
/// (`asserted_parents`), and the genesis already declared the parent's.
pub async fn prepare_comment_edit<B: L1Boundary>(
    pool: &PgPool,
    boundary: &B,
    staging: Staging,
    viewer: Uuid,
    draft: CommentEditDraft,
) -> Result<PreparedContent, ContentError> {
    let comment = content_store::comment(pool, draft.id)
        .await?
        .ok_or(ContentError::NotFound)?;
    if comment.author_id != viewer {
        return Err(ContentError::NotCreator);
    }
    if comment.redaction_reason.is_some() {
        return Err(removed_takes_no_edit());
    }
    let content = checked_comment_body(draft.content)?;
    let gallery =
        media::plan_gallery(pool, viewer, GalleryKind::Comment, &draft.attachments).await?;
    let mark = self_mark(draft.sensitive)?;
    let address = author_address(pool, viewer).await?;
    let node =
        chained_edit_target(pool, viewer, Family::Review, &comment.l1_node_id, &address).await?;
    let parent = parent_node(pool, comment.target_id).await?.node;
    prepare::check_write_rule(
        boundary,
        pool,
        &staging,
        viewer,
        &address,
        &[(SigningClass::Edit, 1)],
    )
    .await?;
    let payload = CograContent {
        node: comment.id,
        title: None,
        description: None,
        body: Some(content),
        media: gallery.manifest,
        sensitive: mark,
    }
    .encode_for_prepare()
    .map_err(|e| ContentError::Internal(format!("payload not admissible: {e}")))?;
    let prepared = prepare::prepare_chained(
        boundary,
        pool,
        staging.gc_after_epochs,
        viewer,
        Gesture {
            author: address,
            family: Family::Review,
            middle: Some(parent),
            target: Target::Node(node.target),
            p_d: 0.0,
            p_i: 0.0,
            settlement_ref: None,
            license: None,
            asserted_parents: vec![node.parent],
            deps: vec![],
            payload,
            node: Some(comment.id),
        },
    )
    .await
    .map_err(edit_prepare_refusal)?;
    Ok(PreparedContent::single(comment.id, prepared))
}

struct ChainedTarget {
    target: NodeId,
    parent: ActId,
}

/// The edit-chain plumbing shared by both edit prepares: refuse a
/// second in-flight edit per (node, author), and assert the current
/// chain head as the causal parent (substrate.md §9 "Chain root" — the
/// backend populates the parent and serializes edits, so CoGra's own
/// clients never author a branch). An earlier edit the author never
/// signed is superseded rather than serialized behind: it can no longer be
/// signed, so the chain stays unbranched without it holding the node
/// until GC.
///
/// The display row exists, so the genesis record landed: a missing chain
/// head is therefore a diverged mirror — an operational fault, not user
/// input.
async fn chained_edit_target(
    pool: &PgPool,
    viewer: Uuid,
    family: Family,
    l1_node_id: &str,
    author: &str,
) -> Result<ChainedTarget, ContentError> {
    let current_epoch = mirror::last_ingested_epoch(pool).await?;
    staged::supersede_unsigned_targeting(pool, viewer, family, l1_node_id, current_epoch).await?;
    if staged::has_pending_targeting(pool, viewer, family, l1_node_id).await? {
        return Err(edit_in_flight());
    }
    let head = mirror::chain_head(pool, author, family, l1_node_id)
        .await?
        .ok_or_else(|| ContentError::Internal("edit chain head missing from the mirror".into()))?;
    let target = NodeId::parse(l1_node_id)
        .map_err(|e| ContentError::Internal(format!("stored node id unparseable: {e}")))?;
    let parent = ActId::parse(&head)
        .map_err(|e| ContentError::Internal(format!("chain head unparseable: {e}")))?;
    Ok(ChainedTarget { target, parent })
}

/// Resolves a comment target UUID to its minted node — a Post or Comment
/// this slice — with the act minting it while that is still in flight.
async fn parent_node(pool: &PgPool, target: Uuid) -> Result<nodes::ResolvedNode, ContentError> {
    nodes::resolve_content_target(pool, target)
        .await
        .map_err(|e| ContentError::Internal(e.to_string()))?
        .ok_or_else(|| ContentError::BadInput {
            field: "target",
            message: "target is not commentable content".into(),
        })
}

/// Pre-commitment materialization (substrate.md §6; architecture.md
/// "The write path"): from the moment the author signs, a content write's
/// display rows exist and read to everyone, marked pending. A profile
/// update — a chained Registration — materializes its version row the
/// same way ([`crate::profile::stage_pending`]). A write that mints or
/// edits nothing — the admission Registration, Opinion, Attach — has
/// nothing to materialize and returns quietly.
///
/// `created_at` is the authoring instant the pre-sign leg recorded — the
/// caller has it from `record_pre_signed`, so nothing here reloads the
/// row it was just handed.
///
/// Idempotent, because the pre-sign leg accepts a retry: the entity row
/// is inserted only once, and a version row keyed by the same authoring
/// instant collides with itself.
///
/// A write whose family says it mints or edits content but which carries
/// no node id is a fault, not a quiet success. Every mint-capable gesture
/// is built with `node: Some(..)`, so the two disagreeing means the
/// staged row is wrong — and reporting that as success is exactly what
/// `relay::submit_pre_signed`'s own doc says must not happen: the
/// pre-commitment is recorded, the seal proceeds, and no display row is
/// ever created.
///
/// An edit's pending row goes onto a node a removal may be taking down at
/// this moment, so it is written under the node's share lock: either the
/// removal already holds the node and the edit is refused as removed
/// content takes none, or this row lands first and the removal's own look
/// under its lock sweeps it.
///
/// The rows are built from bytes loaded before the leg was recorded, and
/// a redaction may have reaped the write since. So the transaction first
/// takes the staged row's share lock and refuses a reaped write as
/// [`ContentError::Reaped`] (`staged::lock_unreaped`), before the node
/// lock: a redaction takes the staged row first too, so the two never
/// wait on each other in opposite orders.
pub async fn stage_pending(
    pool: &PgPool,
    write: &staged::StagedWrite,
    created_at: chrono::DateTime<chrono::Utc>,
) -> Result<(), ContentError> {
    let body = &write.proposal.body;
    let family = match body.family {
        Family::Publish => ContentFamily::Post,
        Family::Review => ContentFamily::Comment,
        Family::Registration => {
            return crate::profile::stage_pending(pool, write, created_at)
                .await
                .map_err(|e| match e {
                    crate::profile::ProfileError::Reaped => ContentError::Reaped,
                    e => ContentError::Internal(e.to_string()),
                });
        }
        _ => return Ok(()),
    };
    if write.node_id.is_none() {
        return Err(ContentError::Internal(
            "a mint-family staged write carries no node id".into(),
        ));
    }
    let content = CograContent::decode_payload(&write.proposal.payload)
        .map_err(|e| ContentError::Internal(format!("staged payload not admissible: {e}")))?;
    let (target, is_genesis) = genesis_shape(body);
    let shape = match (family, is_genesis) {
        (ContentFamily::Post, true) => ContentShape::MintPost,
        (ContentFamily::Post, false) => ContentShape::EditPost(
            content_store::post(pool, content.node)
                .await?
                .ok_or(ContentError::NotFound)?
                .id,
        ),
        (ContentFamily::Comment, true) => ContentShape::MintComment,
        (ContentFamily::Comment, false) => ContentShape::EditComment(
            content_store::comment(pool, content.node)
                .await?
                .ok_or(ContentError::NotFound)?
                .id,
        ),
    };
    let gallery = media::resolve_manifest(pool, write.actor_id, &content.media).await?;
    let parent = parent_of_mint(pool, family, is_genesis, body).await;

    let mut tx = pool
        .begin()
        .await
        .map_err(|e| ContentError::Internal(e.to_string()))?;
    lock_unreaped(&mut tx, write.id).await?;
    let edited = match shape {
        ContentShape::EditPost(id) => Some(postgres_store::removal::ContentNode::Post(id)),
        ContentShape::EditComment(id) => Some(postgres_store::removal::ContentNode::Comment(id)),
        _ => None,
    };
    if let Some(node) = edited
        && !postgres_store::removal::lock_unremoved(&mut tx, node)
            .await
            .map_err(|e| ContentError::Internal(e.to_string()))?
    {
        return Err(removed_takes_no_edit());
    }
    write_display_rows(
        &mut tx,
        shape,
        &DisplayWrite {
            actor_id: write.actor_id,
            target: &target,
            landing: None,
            created_at,
            content: &content,
            gallery: &gallery,
            body,
        },
        parent,
    )
    .await?;
    tx.commit()
        .await
        .map_err(|e| ContentError::Internal(e.to_string()))?;
    Ok(())
}

/// Takes the staged row's share lock on the staging transaction and
/// refuses a reaped write; see [`stage_pending`].
async fn lock_unreaped(
    tx: &mut sqlx::Transaction<'_, sqlx::Postgres>,
    id: Uuid,
) -> Result<(), ContentError> {
    match staged::lock_unreaped(tx, id).await {
        Ok(()) => Ok(()),
        Err(staged::StagedError::Reaped(_)) => Err(ContentError::Reaped),
        Err(e) => Err(ContentError::Internal(e.to_string())),
    }
}

/// What a content write does to the display rows: mint a node, or add a
/// version to the node an edit names.
///
/// The `(family, genesis)` square was matched out twice — once on the
/// pre-commitment path and once on the landing path — and each time
/// ended in a wildcard defended by `unreachable!`, because `Family` stays
/// wide across the narrowing that makes the fifth case impossible.
/// Naming the four cases makes the match exhaustive, and carrying the
/// edited row's id inside the edit variants removes the `Option` an
/// edit would otherwise have to unwrap.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum ContentFamily {
    Post,
    Comment,
}

enum ContentShape {
    MintPost,
    EditPost(Uuid),
    MintComment,
    EditComment(Uuid),
}

/// The display-row fields a content write carries, gathered once.
///
/// `landing` is what separates the two paths: a pre-commitment write has
/// no landing order yet, and a landed one does.
struct DisplayWrite<'a> {
    actor_id: Uuid,
    target: &'a str,
    landing: Option<LandingOrder>,
    created_at: chrono::DateTime<chrono::Utc>,
    content: &'a CograContent,
    gallery: &'a [postgres_store::media::GalleryPlacement],
    body: &'a common::l1::handshake::StructuralBody,
}

/// Writes the display rows a content write materializes, and hangs its
/// gallery off them.
///
/// One matrix for both promotion paths. They wrote the same four shapes
/// with the same arguments and differed only in the landing order riding
/// along and in the "already there?" guard the landing path tries first
/// — so the guard stays with the landing path and the writes live here.
///
/// `parent` is what [`parent_of_mint`] read before the transaction opened;
/// only a minted comment asks for it, and only then does its failure count.
async fn write_display_rows(
    tx: &mut sqlx::Transaction<'_, sqlx::Postgres>,
    shape: ContentShape,
    write: &DisplayWrite<'_>,
    parent: Option<Result<CommentParent, ContentError>>,
) -> Result<(), ContentError> {
    let content = write.content;
    match shape {
        ContentShape::MintPost => {
            let version = content_store::insert_post(
                tx,
                content.node,
                write.actor_id,
                write.target,
                record_license(write.body)?,
                write.landing,
                write.created_at,
                clear_to_null(&content.title),
                clear_to_null(&content.description),
                content.body.as_deref().unwrap_or_default(),
                content.sensitive.as_ref(),
            )
            .await?;
            attach_post(tx, version, write.gallery).await
        }
        ContentShape::EditPost(post_id) => {
            let version = content_store::insert_post_version(
                tx,
                post_id,
                clear_to_null(&content.title),
                clear_to_null(&content.description),
                content.body.as_deref().unwrap_or_default(),
                content.sensitive.as_ref(),
                write.landing,
                write.created_at,
            )
            .await?;
            attach_post(tx, version, write.gallery).await
        }
        ContentShape::MintComment => {
            let (target_id, target_type) = parent.ok_or_else(|| {
                ContentError::Internal("a new comment's parent was not read".into())
            })??;
            let version = content_store::insert_comment(
                tx,
                content.node,
                target_id,
                target_type,
                write.actor_id,
                write.target,
                record_license(write.body)?,
                write.landing,
                write.created_at,
                content.body.as_deref().unwrap_or_default(),
                content.sensitive.as_ref(),
            )
            .await?;
            attach_comment(tx, version, write.gallery).await
        }
        ContentShape::EditComment(comment_id) => {
            let version = content_store::insert_comment_version(
                tx,
                comment_id,
                content.body.as_deref().unwrap_or_default(),
                content.sensitive.as_ref(),
                write.landing,
                write.created_at,
            )
            .await?;
            attach_comment(tx, version, write.gallery).await
        }
    }
}

/// Whether a mint-family write targets the mint of its own act — the
/// genesis shape (nodes.md §1) — alongside the target string both paths
/// need. Derived once: the two paths recomputed it identically, and a
/// drift between them would file an edit where a mint belongs.
fn genesis_shape(body: &common::l1::handshake::StructuralBody) -> (String, bool) {
    let own_mint = NodeId::Mint(ActId {
        author: body.author.clone(),
        seq: body.seq,
        family: body.family,
    })
    .to_string();
    let target = body.target.to_string();
    let is_genesis = target == own_mint;
    (target, is_genesis)
}

/// Hangs a gallery off a post version row, when one was written.
///
/// A `None` version is a write whose rows were already there — a retried
/// pre-sign, or a promotion of a record already staged — and its gallery
/// is already there with them. Re-inserting would be harmless (the
/// junction insert is idempotent), but there is no version id to insert
/// against, and inventing one by re-reading the winning version would be a
/// different question than the one asked.
async fn attach_post(
    tx: &mut sqlx::Transaction<'_, sqlx::Postgres>,
    version: Option<i64>,
    gallery: &[postgres_store::media::GalleryPlacement],
) -> Result<(), ContentError> {
    if let Some(version) = version {
        postgres_store::media::attach_to_post_version(tx, version, gallery).await?;
    }
    Ok(())
}

/// The comment side of [`attach_post`].
async fn attach_comment(
    tx: &mut sqlx::Transaction<'_, sqlx::Postgres>,
    version: Option<i64>,
    gallery: &[postgres_store::media::GalleryPlacement],
) -> Result<(), ContentError> {
    if let Some(version) = version {
        postgres_store::media::attach_to_comment_version(tx, version, gallery).await?;
    }
    Ok(())
}

/// A content record's canonical license string. Declaration is mandatory
/// at authoring time (platform-guidelines.md §5), so a content record
/// reaching promotion without one is a broken record — not a
/// public-domain one, which is a choice only its author can make.
fn record_license(body: &common::l1::handshake::StructuralBody) -> Result<&str, ContentError> {
    body.license
        .as_deref()
        .ok_or_else(|| ContentError::Internal("content record without license qualifiers".into()))
}

/// A comment's parent as the display store names it: its id and its kind.
type CommentParent = (Uuid, &'static str);

/// The parent of a write that mints a comment, `None` for any other write.
/// Both promotion paths read it before they open their transaction, which
/// then never waits for a second connection of the pool. The failure is
/// kept rather than raised: the checks under the transaction's locks answer
/// first, and a landing that finds its row on screen needs no parent.
async fn parent_of_mint(
    pool: &PgPool,
    family: ContentFamily,
    is_genesis: bool,
    body: &common::l1::handshake::StructuralBody,
) -> Option<Result<CommentParent, ContentError>> {
    match (family, is_genesis) {
        (ContentFamily::Comment, true) => Some(comment_parent(pool, body).await),
        _ => None,
    }
}

/// A genesis Review's parent as the display store names it — the A leg's
/// node, pending or landed alike (a pending comment on a pending post is
/// two staged writes and one thread).
async fn comment_parent(
    pool: &PgPool,
    body: &common::l1::handshake::StructuralBody,
) -> Result<CommentParent, ContentError> {
    let parent = body
        .middle
        .as_ref()
        .ok_or_else(|| ContentError::Internal("review without a parent leg".into()))?
        .to_string();
    if let Some(post) = content_store::post_by_node(pool, &parent).await? {
        Ok((post.id, "post"))
    } else if let Some(comment) = content_store::comment_by_node(pool, &parent).await? {
        Ok((comment.id, "comment"))
    } else {
        Err(ContentError::Internal(
            "comment parent has no display row".into(),
        ))
    }
}

/// Confirm-side promotion (architecture.md "The write path" step 5):
/// for every landed content record, move the payload into permanent
/// carriage and drop the display rows' pending mark. A failure leaves
/// the record un-promoted — the mirror governs, and the next pass re-runs
/// the promotion ([`land_stranded`]) — and is returned rather than
/// swallowed, so the ingestion pass reports what did not follow.
pub async fn land_promoted(
    pool: &PgPool,
    promoted: &[staged::PromotedWrite],
) -> Vec<PromotionFailure> {
    let mut failures = Vec::new();
    for write in promoted {
        let Some(family) = content_family(write) else {
            continue;
        };
        if let Err(e) = land_one(pool, write, family, Landing::Confirm).await {
            failures.push(PromotionFailure::of("content", write, e));
        }
    }
    failures
}

/// Re-runs the promotion of every landed content write whose display row
/// is still pending — a new post or comment, or an edit, that an earlier
/// pass marked landed and never promoted, because the promotion failed or
/// the pass ended first (`staged::landed_with_pending_content`). Promotion
/// on confirm drops the pending mark (data-model.md "Staged writes"); a
/// row left pending would instead sit in the pending band of every
/// listing, or, for an edit, outrank every later landed version, since the
/// reads put pending first — and nothing else ever selects it again.
///
/// A landed write that owns no display row at all is promoted here too
/// (`staged::landed_without_content_row`): one that landed with its
/// pending rows already gone, whose insert never committed. Its record
/// stands on L1 and in the mirror while no reader ever sees it, and
/// nothing else selects it again. Its landing runs the insert branch
/// ([`Landing::Rebuild`]), which keys on the node and the authoring
/// instant and so never writes a second row.
///
/// `promoted` is this pass's own confirmations, left out
/// (`ingest::to_retry`). A failure here rides the outcome like any
/// promotion's and is retried by the next pass.
pub async fn land_stranded(
    pool: &PgPool,
    promoted: &[staged::PromotedWrite],
) -> Result<Vec<PromotionFailure>, ContentError> {
    let stranded = staged::landed_with_pending_content(pool).await?;
    let unwritten = staged::landed_without_content_row(pool).await?;
    let mut failures = Vec::new();
    for (writes, landing_by) in [(stranded, Landing::Retry), (unwritten, Landing::Rebuild)] {
        for write in to_retry(&writes, promoted) {
            let Some(family) = content_family(write) else {
                continue;
            };
            if let Err(e) = land_one(pool, write, family, landing_by).await {
                failures.push(PromotionFailure::of("content", write, e));
            }
        }
    }
    Ok(failures)
}

/// The content family a landed write promotes as, if it is content.
fn content_family(write: &staged::PromotedWrite) -> Option<ContentFamily> {
    match Family::parse(&write.family) {
        Some(Family::Publish) => Some(ContentFamily::Post),
        Some(Family::Review) => Some(ContentFamily::Comment),
        _ => None,
    }
}

/// Promotes one landed content record into carriage and display rows.
///
/// An expired write still carries its payload — expiry stops serving the
/// content — so a record landing in that window promotes like any other,
/// and the insert branches rebuild the display rows expiry took down, this
/// time under the real landing order. Past the reap, a write whose
/// approval was sent lands the same way from the row the GC kept and the
/// pair it moved into carriage ([`staged::reap_expired`]), or reduced when
/// a redaction emptied it first; any other write has no row left to load.
///
/// Those insert branches are otherwise the uncommon path: the rows are
/// normally already on screen from the pre-commitment, so landing only
/// writes the causal key onto them, and the `land_*` guard below is what
/// tries that first. An insert means a record landed without a pending
/// row of its own — a mirror rebuild, or a write staged before pending
/// rows existed. A retry ([`Landing::Retry`]) never takes one: it was
/// chosen for a pending row it still owned, so finding none means another
/// pass promoted it, and appending would only duplicate that. A rebuild
/// ([`Landing::Rebuild`]) takes it like a confirm.
///
/// The authoring instant, like `sealed`, is set by the pre-sign leg, so a
/// landed write missing it is the same internal fault its sibling is:
/// substituting `Utc::now()` would stamp the content with its promotion
/// time and leave no mark that it did.
///
/// The payload is read under the read/ingest admission
/// ([`CograContent::read_payload`]): a record a newer format wrote lands
/// with the fields this reader knows, and its carriage keeps the rest
/// byte-exact.
///
/// A write a redaction reaped lands reduced ([`land_reduced`]), and so
/// does one a redaction reached between the load and the carriage insert:
/// that redaction already promoted, archived and reduced the carriage, and
/// building display rows from the bytes loaded before it would re-publish
/// what it removed. The insert keeps the reduced row, and the read after
/// it is what notices.
///
/// The rows the promotion hangs from — the node an edit names, the parent
/// of a comment — are read before the transaction opens, and a failure of
/// theirs is raised where the promotion needs the row: a write that lands
/// reduced, or whose row is already on screen, does not.
async fn land_one(
    pool: &PgPool,
    write: &staged::PromotedWrite,
    family: ContentFamily,
    landing_by: Landing,
) -> Result<(), ContentError> {
    let staged_row = match staged::load_promotable(pool, write.id).await? {
        staged::Promotable::Full(row) => row
            .into_landing()
            .ok_or_else(|| ContentError::Internal("landed write without sealed parts".into()))?,
        staged::Promotable::Custodied(row) => *row,
        staged::Promotable::Reaped(reaped) => {
            return land_reduced(pool, write, family, &reaped).await;
        }
    };
    let payload = &staged_row.payload;
    let carried = staged_row.carried_pair();
    let content = CograContent::read_payload(payload)
        .map_err(|e| ContentError::Internal(format!("landed payload not admissible: {e}")))?
        .fields;
    let meta = mirror::record_meta(pool, &write.act_id)
        .await?
        .ok_or_else(|| ContentError::Internal("promoted record missing from mirror".into()))?;
    let landing = meta.landing();
    let body = &staged_row.body;
    let (target, is_genesis) = genesis_shape(body);

    let created_at = staged_row.pre_signed_at.ok_or_else(|| {
        ContentError::Internal("landed write without an authoring instant".into())
    })?;
    let gallery = media::resolve_manifest(pool, write.actor_id, &content.media).await?;
    let edited = match (family, is_genesis) {
        (_, true) => Ok(None),
        (ContentFamily::Post, false) => content_store::post_by_node(pool, &target)
            .await
            .map(|post| post.map(|p| p.id)),
        (ContentFamily::Comment, false) => content_store::comment_by_node(pool, &target)
            .await
            .map(|comment| comment.map(|c| c.id)),
    };
    let parent = parent_of_mint(pool, family, is_genesis, body).await;

    let mut tx = pool
        .begin()
        .await
        .map_err(|e| ContentError::Internal(e.to_string()))?;
    content_store::insert_act_payload(&mut tx, &write.act_id, carried).await?;
    if let Some(reduced_at) = content_store::lock_act_payload(&mut tx, &write.act_id)
        .await?
        .filter(|carriage| carriage.reduced)
        .and_then(|carriage| carriage.reduced_at)
    {
        drop(tx);
        return land_reduced(pool, write, family, &staged_row.reaped(reduced_at)).await;
    }

    let shape = match (family, is_genesis) {
        (ContentFamily::Post, true) => {
            if content_store::land_post(&mut tx, content.node, landing).await? {
                content_store::land_post_version(&mut tx, content.node, created_at, landing)
                    .await?;
                None
            } else {
                Some(ContentShape::MintPost)
            }
        }
        (ContentFamily::Post, false) => {
            let post = edited?
                .ok_or_else(|| ContentError::Internal("edited post has no display row".into()))?;
            if content_store::land_post_version(&mut tx, post, created_at, landing).await? {
                None
            } else {
                Some(ContentShape::EditPost(post))
            }
        }
        (ContentFamily::Comment, true) => {
            if content_store::land_comment(&mut tx, content.node, landing).await? {
                content_store::land_comment_version(&mut tx, content.node, created_at, landing)
                    .await?;
                None
            } else {
                Some(ContentShape::MintComment)
            }
        }
        (ContentFamily::Comment, false) => {
            let comment = edited?.ok_or_else(|| {
                ContentError::Internal("edited comment has no display row".into())
            })?;
            if content_store::land_comment_version(&mut tx, comment, created_at, landing).await? {
                None
            } else {
                Some(ContentShape::EditComment(comment))
            }
        }
    };
    if let Some(shape) = shape.filter(|_| landing_by.inserts()) {
        write_display_rows(
            &mut tx,
            shape,
            &DisplayWrite {
                actor_id: write.actor_id,
                target: &target,
                landing: Some(landing),
                created_at,
                content: &content,
                gallery: &gallery,
                body,
            },
            parent,
        )
        .await?;
    }
    tx.commit()
        .await
        .map_err(|e| ContentError::Internal(e.to_string()))?;
    Ok(())
}

/// Lands a content record whose staged payload a redaction reaped before
/// the record arrived (data-model.md "Act payload carriage").
///
/// The record is ordered fact and lands whatever became of the bytes, but
/// there are none to promote and none to decode, so it lands **reduced**:
/// a carriage row in `reduced` holding nothing, and the landing order
/// written onto whatever display rows the write still owns. No display
/// row is built — there is no content to build one from — and the rows
/// that exist show what the redaction's own tombstones made of them.
async fn land_reduced(
    pool: &PgPool,
    write: &staged::PromotedWrite,
    family: ContentFamily,
    reaped: &staged::ReapedWrite,
) -> Result<(), ContentError> {
    let meta = mirror::record_meta(pool, &write.act_id)
        .await?
        .ok_or_else(|| ContentError::Internal("promoted record missing from mirror".into()))?;
    let landing = meta.landing();
    let (target, is_genesis) = genesis_shape(&reaped.body);
    let edited = match (family, is_genesis) {
        (_, true) => None,
        (ContentFamily::Post, false) => content_store::post_by_node(pool, &target)
            .await?
            .map(|p| p.id),
        (ContentFamily::Comment, false) => content_store::comment_by_node(pool, &target)
            .await?
            .map(|c| c.id),
    };
    let mut tx = pool
        .begin()
        .await
        .map_err(|e| ContentError::Internal(e.to_string()))?;
    content_store::insert_reduced_act_payload(&mut tx, &write.act_id, Some(reaped.reaped_at))
        .await?;
    if let Some(created_at) = reaped.pre_signed_at {
        match (family, is_genesis, reaped.node_id, edited) {
            (ContentFamily::Post, true, Some(node), _) => {
                if content_store::land_post(&mut tx, node, landing).await? {
                    content_store::land_post_version(&mut tx, node, created_at, landing).await?;
                }
            }
            (ContentFamily::Comment, true, Some(node), _) => {
                if content_store::land_comment(&mut tx, node, landing).await? {
                    content_store::land_comment_version(&mut tx, node, created_at, landing).await?;
                }
            }
            (ContentFamily::Post, false, _, Some(post)) => {
                content_store::land_post_version(&mut tx, post, created_at, landing).await?;
            }
            (ContentFamily::Comment, false, _, Some(comment)) => {
                content_store::land_comment_version(&mut tx, comment, created_at, landing).await?;
            }
            _ => {}
        }
    }
    tx.commit()
        .await
        .map_err(|e| ContentError::Internal(e.to_string()))?;
    Ok(())
}

/// A snapshot's optional display field: absent or empty stores NULL,
/// text stores itself.
fn clear_to_null(field: &Option<String>) -> Option<&str> {
    field.as_deref().filter(|s| !s.is_empty())
}

#[cfg(test)]
mod promotion_tests {
    use common::l1::handshake::StructuralBody;

    use super::*;

    fn body(seq: u64, family: Family, target: NodeId) -> StructuralBody {
        StructuralBody {
            author: "test-author".into(),
            seq,
            family,
            middle: None,
            target,
            p_d: 0.1,
            p_i: 1.0,
            settlement_ref: None,
            license: None,
            asserted_parents: vec![],
        }
    }

    fn mint(author: &str, seq: u64, family: Family) -> NodeId {
        NodeId::Mint(ActId {
            author: author.to_string(),
            seq,
            family,
        })
    }

    /// The genesis shape decides whether a landed record mints a node or
    /// adds a version to one, and it is the same derivation on both
    /// promotion paths — so a write whose target is its own mint is
    /// genesis, and one naming any other node is an edit. The cases
    /// below vary each component of the identifier in turn: the same
    /// author and family at a different sequence, the same author and
    /// sequence under a different family, and a different author.
    ///
    /// A write targeting the mint of its own act is the genesis shape; one naming another node is an edit.
    /// ´claim:content:the-genesis-shape-is-the-self-mint´
    #[test]
    fn the_genesis_shape_is_the_self_mint() {
        let author = "test-author";

        let genesis = body(3, Family::Publish, mint(author, 3, Family::Publish));
        let (target, is_genesis) = genesis_shape(&genesis);
        assert!(is_genesis);
        assert_eq!(target, mint(author, 3, Family::Publish).to_string());

        let edit = body(4, Family::Publish, mint(author, 3, Family::Publish));
        assert!(!genesis_shape(&edit).1);

        let across_families = body(3, Family::Review, mint(author, 3, Family::Publish));
        assert!(!genesis_shape(&across_families).1);

        let other_author = body(3, Family::Publish, mint("someone-else", 3, Family::Publish));
        assert!(!genesis_shape(&other_author).1);
    }
}
