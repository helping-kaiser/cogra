//! ´mod:module:topics´
//!
//! Topic declarations — the Tag act (hashtag.md §3; edges.md §3): a
//! hyper-edge Actor → content → Type, one priced act per topic, staged
//! either inside a content-creation batch or on its own.
//!
//! A Tag's act tuple is (relevance, confidence): `p_d = r`, `p_i = c`,
//! and the census transposes it on the T-leg (layer1-interface.md §9.6).
//! The gesture builder here writes the act tuple, never a leg rendering —
//! the transposition is the census's, and duplicating it would be the
//! single easiest thing in this slice to get backwards.
//!
//! Everything a client can get wrong is refused *before* anything is
//! staged, as a field-level `userError` (api-spec.md "Conventions"): a
//! malformed batch must not leave half its acts in flight, and a θ-priced
//! act must never be staged on input the fold would then ignore.
//!
//! There is no creation gesture for a Type and no un-tag gesture: a Type
//! exists as soon as an accepted record names it, and un-tagging is a
//! further Tag at `(0,0)`, which the current-topics fold reads as
//! withdrawn (hashtag.md §2, §4).

use common::hashtag::{HashtagNameError, canonicalize};
use common::l1::census::Family;
use common::l1::identifier::{ActId, NodeId};
use postgres_store::{PgPool, topics as topics_store};
use uuid::Uuid;

use crate::l1::L1Boundary;
use crate::prepare::{self, Gesture, PrepareError, StageOn, Staging, Target};
use crate::ratelimit::SigningClass;

/// Tags per creation batch (D18). Each tag is its own priced act, so an
/// N-tag post is an N+1-act batch through one prepare, one device signing
/// loop, and one approve: θ prices the author's cost, but not the
/// prepare-side work an unbounded batch demands of the server.
pub const MAX_TAGS_PER_BATCH: usize = 10;

/// Topics one author may have *standing* on one artifact (D22).
///
/// [`MAX_TAGS_PER_BATCH`] bounds a gesture; this bounds the set a gesture
/// accumulates into. Both fold families carry the same cap for the same
/// reason: the read side prices an author-owned fold list at a stated
/// bound, and a standing set past that bound is server work nothing
/// charged for. L1 admits any number of Tag records; the narrowing is
/// CoGra's.
///
/// "Standing" is what the current-topics fold serves, so a topic withdrawn
/// at `(0,0)` has left the set and freed its slot.
pub const MAX_LIVE_TOPICS_PER_ARTIFACT: usize = 50;

/// A field-level refusal, carrying the path into the input that names the
/// offender (api-spec.md "Conventions" — `userErrors[].field`).
#[derive(Debug, thiserror::Error)]
#[error("{message}")]
pub struct TagError {
    pub path: Vec<String>,
    pub message: String,
}

impl TagError {
    fn at(path: Vec<String>, message: impl Into<String>) -> Self {
        Self {
            path,
            message: message.into(),
        }
    }
}

#[derive(Debug, thiserror::Error)]
pub enum TopicsError {
    #[error(transparent)]
    BadInput(#[from] TagError),
    #[error(transparent)]
    Prepare(#[from] PrepareError),
    #[error("internal: {0}")]
    Internal(String),
}

/// One topic declaration as the wire carries it: a raw name plus the
/// parameter pair the user chose. Both are required — the server writes
/// what was signed for and fills nothing in.
#[derive(Debug, Clone)]
pub struct TagDraft {
    pub name: String,
    pub relevance: f64,
    pub confidence: f64,
}

/// A checked declaration: the canonical Type name and the act tuple that
/// will be written verbatim.
#[derive(Debug, Clone, PartialEq)]
pub struct PlannedTag {
    pub name: String,
    pub relevance: f64,
    pub confidence: f64,
}

impl PlannedTag {
    /// The un-tag: a declaration at `(0,0)`, which the current-topics fold
    /// reads as withdrawn (hashtag.md §4).
    pub fn is_withdrawal(&self) -> bool {
        self.relevance == 0.0 && self.confidence == 0.0
    }
}

/// The message a name refusal carries. The three variants exist to make
/// the refusal actionable — "too long" and "not an atom" want different
/// fixes from an author (D3: refused, never encoded).
fn name_message(e: &HashtagNameError) -> String {
    e.to_string()
}

/// Checks one declaration, returning the offending leaf field on refusal.
///
/// Relevance needs no range check of its own: `Dimension` already bounds
/// the wire to `[-1, 1]`, which is the census's whole range for `r`.
/// Confidence is narrower than its scalar — `c ∈ [0, 1]` — so it is
/// checked here rather than left to `params_check`, whose refusal is a
/// formation fault and would surface as an internal-shaped error (D12).
fn check(draft: &TagDraft) -> Result<PlannedTag, (&'static str, String)> {
    let name = canonicalize(&draft.name).map_err(|e| ("name", name_message(&e)))?;
    let relevance = draft.relevance;
    let confidence = draft.confidence;
    if !(0.0..=1.0).contains(&confidence) {
        return Err(("pInterest", "tag confidence must lie in [0, 1]".to_string()));
    }
    Ok(PlannedTag {
        name,
        relevance,
        confidence,
    })
}

/// Checks a standalone declaration, with the refusal rooted at the
/// mutation input's own fields.
pub fn plan_one(draft: &TagDraft) -> Result<PlannedTag, TagError> {
    check(draft).map_err(|(field, message)| TagError::at(vec![field.to_string()], message))
}

/// Checks a whole creation batch before a single act is staged.
///
/// The cap is checked first: an over-long batch is refused as a batch,
/// not as whichever of its entries happens to also be malformed. Names
/// are compared *after* canonicalization, so `["rust", "Rust", "#rust"]`
/// is one claim submitted three times — refused rather than deduplicated,
/// because silently dropping two acts an author asked for is exactly the
/// helpfulness the write path exists to avoid, and staging all three
/// charges three θ for one claim the fold reads once (D17).
pub fn plan_batch(drafts: &[TagDraft]) -> Result<Vec<PlannedTag>, TagError> {
    if drafts.len() > MAX_TAGS_PER_BATCH {
        return Err(TagError::at(
            vec!["tags".to_string()],
            format!(
                "at most {MAX_TAGS_PER_BATCH} tags per batch, got {}",
                drafts.len()
            ),
        ));
    }
    let mut planned: Vec<PlannedTag> = Vec::with_capacity(drafts.len());
    for (i, draft) in drafts.iter().enumerate() {
        let tag = check(draft).map_err(|(field, message)| TagError::at(path(i, field), message))?;
        if planned.iter().any(|p| p.name == tag.name) {
            return Err(TagError::at(
                path(i, "name"),
                format!("`{}` is declared twice in this batch", tag.name),
            ));
        }
        planned.push(tag);
    }
    Ok(planned)
}

fn path(index: usize, field: &str) -> Vec<String> {
    vec!["tags".to_string(), index.to_string(), field.to_string()]
}

/// The Tag gesture: the A-leg's act tuple toward the middle, terminating
/// at the Type. `deps` orders the act behind the record that mints its
/// middle while that record is in flight — staged in the same batch, or
/// already pending when the tag is added later — and, for a tag added
/// later, behind the author's earlier records of its bundle still in flight.
pub fn tag_gesture(
    author: &str,
    middle: NodeId,
    tag: &PlannedTag,
    deps: Vec<ActId>,
) -> Result<Gesture, TopicsError> {
    let target = NodeId::name(&tag.name)
        .map_err(|e| TopicsError::Internal(format!("canonical name is not an atom: {e}")))?;
    Ok(Gesture {
        author: author.to_string(),
        family: Family::Tag,
        middle: Some(middle),
        target: Target::Node(target),
        p_d: tag.relevance,
        p_i: tag.confidence,
        settlement_ref: None,
        license: None,
        asserted_parents: vec![],
        deps,
        payload: vec![],
        node: None,
    })
}

/// Where a batch of Tag acts attaches: who declares them, the node they
/// enter, and the acts they must not be ordered ahead of.
#[derive(Debug, Clone, Copy)]
pub struct TagSite<'a> {
    /// The declaring author's address atom.
    pub author: &'a str,
    /// The middle node — the content the claims are about.
    pub middle: &'a NodeId,
    pub deps: &'a [ActId],
}

/// Stages one Tag act per declared topic, all at the same site.
///
/// The registry row for each name is written by `prepare` itself, inside
/// the transaction that stages the act (D5) — this function never writes
/// a name of its own, beyond fixing the order a shared transaction takes
/// them in ([`StageOn::name_topics`]).
pub async fn stage_tags<B: L1Boundary>(
    on: &mut StageOn<'_>,
    boundary: &B,
    gc_after_epochs: i64,
    viewer: Uuid,
    site: TagSite<'_>,
    planned: &[PlannedTag],
) -> Result<Vec<prepare::Prepared>, TopicsError> {
    on.name_topics(planned.iter().map(|tag| tag.name.as_str()).collect())
        .await?;
    let mut staged = Vec::with_capacity(planned.len());
    for tag in planned {
        let gesture = tag_gesture(site.author, site.middle.clone(), tag, site.deps.to_vec())?;
        staged.push(prepare::prepare_on(boundary, on, gc_after_epochs, viewer, gesture).await?);
    }
    Ok(staged)
}

/// The refusal message when a batch would leave the author standing past
/// [`MAX_LIVE_TOPICS_PER_ARTIFACT`] topics on one artifact, or `None` when
/// it fits (D22). The caller roots the path.
///
/// `live` is the current-topics fold's own view, read pending-inclusive —
/// otherwise fifty staged tags would sail through one after another while
/// none of them had landed.
///
/// A declaration claims a slot only when it names a topic the author is
/// not already standing on *and* is not the un-tag. Both conditions are
/// exact under newest-wins: the record being staged is the one the fold
/// will read, so its own pair decides whether the topic stands, and
/// `(0,0)` is the un-tag — a pair at zero on one parameter only is still a
/// claim (hashtag.md §4) and takes its slot like any other.
fn over_the_standing_cap(live: &[String], planned: &[PlannedTag]) -> Option<String> {
    let claiming = planned
        .iter()
        .filter(|t| !t.is_withdrawal() && !live.contains(&t.name))
        .count();
    (live.len() + claiming > MAX_LIVE_TOPICS_PER_ARTIFACT).then(|| {
        format!(
            "at most {MAX_LIVE_TOPICS_PER_ARTIFACT} topics may stand on one \
             artifact at once; withdraw one first"
        )
    })
}

/// The author's standing topics on one artifact, as the fold serves them.
async fn live_names(
    pool: &PgPool,
    author: &str,
    middle: &NodeId,
) -> Result<Vec<String>, TopicsError> {
    Ok(topics_store::topics_of(
        pool,
        &middle.to_string(),
        author,
        topics_store::TopicView::IncludingPending { actor: author },
    )
    .await
    .map_err(|e| TopicsError::Internal(e.to_string()))?
    .into_iter()
    .map(|claim| claim.name)
    .collect())
}

/// Prepares one standalone Tag — the gesture that adds a topic to
/// existing content, and, at `(0,0)`, the one that withdraws it
/// (post.md §3; hashtag.md §4). Tagging is unconstrained by authorship:
/// the content's author declares its topics, anyone else makes a
/// third-party claim, and the read side is what gates the difference.
///
/// The standing cap is checked here and not on the creation path because a
/// creation batch mints the artifact it tags: its set starts empty, and
/// [`MAX_TAGS_PER_BATCH`] already bounds it well under
/// [`MAX_LIVE_TOPICS_PER_ARTIFACT`]. This is the only gesture that can
/// reach the cap, and it is refused before anything is staged.
///
/// The Tag declares the author's earlier records of the same bundle that
/// are still in flight, beside the content's mint: under newest-wins an
/// earlier tag or withdrawal landing after this one would become the
/// newest and undo it. If an earlier record never lands, neither does
/// this one — the citation withdrawal's rule
/// (`references::prepare_reference_withdrawal`).
pub async fn prepare_tag<B: L1Boundary>(
    pool: &PgPool,
    boundary: &B,
    staging: Staging,
    viewer: Uuid,
    target: Uuid,
    draft: &TagDraft,
) -> Result<prepare::Prepared, TopicsError> {
    let tag = plan_one(draft)?;
    let middle = taggable_node(pool, target).await?;
    let author = author_address(pool, viewer).await?;
    let live = live_names(pool, &author, &middle.node).await?;
    if let Some(message) = over_the_standing_cap(&live, std::slice::from_ref(&tag)) {
        return Err(TagError::at(vec!["name".to_string()], message).into());
    }
    let earlier = bundle_in_flight(pool, &author, &middle.node, &tag).await?;
    let deps = crate::nodes::deps_awaiting(&earlier, [&middle.awaits]);
    let gesture = tag_gesture(&author, middle.node, &tag, deps)?;
    prepare::check_write_rule(
        boundary,
        pool,
        &staging,
        viewer,
        &author,
        &[(SigningClass::Claim, 1)],
    )
    .await?;
    Ok(prepare::prepare(boundary, pool, staging.gc_after_epochs, viewer, gesture).await?)
}

/// The author's in-flight records of the (author, content, Type) bundle a
/// Tag joins, as the dependencies it declares.
async fn bundle_in_flight(
    pool: &PgPool,
    author: &str,
    middle: &NodeId,
    tag: &PlannedTag,
) -> Result<Vec<ActId>, TopicsError> {
    let target = NodeId::name(&tag.name)
        .map_err(|e| TopicsError::Internal(format!("canonical name is not an atom: {e}")))?;
    topics_store::in_flight_of_bundle(pool, &middle.to_string(), author, &target.to_string())
        .await
        .map_err(|e| TopicsError::Internal(e.to_string()))?
        .iter()
        .map(|act| {
            ActId::parse(act)
                .map_err(|e| TopicsError::Internal(format!("stored act id {act}: {e}")))
        })
        .collect()
}

/// The minted node a tag's middle leg enters, with its minting act while
/// that is in flight — a tag on still-pending content lands behind it or
/// expires with it. The Taggable classes the substrate admits are wider
/// than this (layer1-interface.md §9); the classes with an API surface to
/// tag are the content nodes this slice carries.
async fn taggable_node(
    pool: &PgPool,
    target: Uuid,
) -> Result<crate::nodes::ResolvedNode, TopicsError> {
    crate::nodes::resolve_content_target(pool, target)
        .await
        .map_err(|e| TopicsError::Internal(e.to_string()))?
        .ok_or_else(|| TagError::at(vec!["target".to_string()], "no such taggable content").into())
}

async fn author_address(pool: &PgPool, viewer: Uuid) -> Result<String, TopicsError> {
    crate::nodes::required_address(pool, viewer)
        .await
        .map_err(|e| TopicsError::Internal(e.to_string()))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn draft(name: &str) -> TagDraft {
        TagDraft {
            name: name.to_string(),
            relevance: 0.1,
            confidence: 1.0,
        }
    }

    /// The draft carries no optional parameter, so a tag is planned with exactly the pair the user signed for and nothing the server filled in.
    /// ´claim:topics:parameters-are-written-as-sent´
    #[test]
    fn the_parameters_are_written_exactly_as_sent() {
        let planned = plan_one(&TagDraft {
            name: "#Rust".to_string(),
            relevance: -0.4,
            confidence: 0.3,
        })
        .expect("legal");
        assert_eq!(planned.name, "rust", "the name is canonicalized first");
        assert_eq!(planned.relevance, -0.4);
        assert_eq!(planned.confidence, 0.3);
    }

    /// A malformed topic name is refused against the name field the client sent.
    /// ´claim:topics:an-illegal-name-names-its-field´
    #[test]
    fn an_illegal_name_names_the_name_field() {
        for bad in ["", "#", "has space", "münchen", &"a".repeat(129)] {
            let e = plan_one(&draft(bad)).expect_err("refused");
            assert_eq!(e.path, vec!["name".to_string()], "for {bad:?}");
        }
    }

    /// Tag confidence is narrower than the scalar carrying it, and a value outside the census range is refused against the census-slot field the input spells it by.
    /// ´claim:topics:confidence-is-narrower-than-its-scalar´
    #[test]
    fn confidence_outside_the_census_range_names_pinterest() {
        let mut d = draft("rust");
        d.confidence = -0.5;
        let e = plan_one(&d).expect_err("refused");
        assert_eq!(e.path, vec!["pInterest".to_string()]);
    }

    /// Tag confidence accepts the whole census range, both ends included.
    /// ´claim:topics:confidence-takes-its-whole-range´
    #[test]
    fn the_whole_confidence_range_is_accepted() {
        for c in [0.0, 0.5, 1.0] {
            let mut d = draft("rust");
            d.confidence = c;
            assert_eq!(plan_one(&d).expect("legal").confidence, c);
        }
    }

    /// Relevance zero is legal — half of the (0,0) un-tag, or a routing-inert claim — never a malformed one.
    /// ´claim:topics:relevance-zero-is-legal´
    #[test]
    fn relevance_zero_is_the_un_tag_and_is_legal() {
        let mut d = draft("rust");
        d.relevance = 0.0;
        assert_eq!(plan_one(&d).expect("legal").relevance, 0.0);
    }

    /// Negative relevance is legal, the tag family carrying disagreement as readily as assent.
    /// ´claim:topics:negative-relevance-is-legal´
    #[test]
    fn negative_relevance_is_legal() {
        let mut d = draft("rust");
        d.relevance = -1.0;
        assert_eq!(plan_one(&d).expect("legal").relevance, -1.0);
    }

    /// A tag batch caps at ten entries: ten are admitted and eleven refused.
    /// ´claim:topics:the-batch-caps-at-ten´
    #[test]
    fn the_batch_cap_admits_ten_and_refuses_eleven() {
        let at_cap: Vec<TagDraft> = (0..MAX_TAGS_PER_BATCH)
            .map(|i| draft(&format!("t{i}")))
            .collect();
        assert_eq!(
            plan_batch(&at_cap).expect("legal").len(),
            MAX_TAGS_PER_BATCH
        );

        let over: Vec<TagDraft> = (0..MAX_TAGS_PER_BATCH + 1)
            .map(|i| draft(&format!("t{i}")))
            .collect();
        let e = plan_batch(&over).expect_err("refused");
        assert_eq!(e.path, vec!["tags".to_string()]);
    }

    /// An over-long batch is refused as a batch even when it also carries
    /// a malformed name: the whole-batch fault is the one to report.
    ///
    /// The batch cap is decided before the entries are, so an over-long batch reports the whole-batch fault even when it also carries a malformed one.
    /// ´claim:topics:the-batch-cap-precedes-the-entries´
    #[test]
    fn the_cap_is_checked_before_the_entries() {
        let mut over: Vec<TagDraft> = (0..MAX_TAGS_PER_BATCH + 1)
            .map(|i| draft(&format!("t{i}")))
            .collect();
        over[0] = draft("not an atom");
        let e = plan_batch(&over).expect_err("refused");
        assert_eq!(e.path, vec!["tags".to_string()]);
    }

    fn standing(n: usize) -> Vec<String> {
        (0..n).map(|i| format!("t{i}")).collect()
    }

    fn tag(name: &str, relevance: f64) -> PlannedTag {
        PlannedTag {
            name: name.to_string(),
            relevance,
            confidence: 1.0,
        }
    }

    /// The boundary itself: the fiftieth topic is the last one the
    /// artifact carries, and the fifty-first is refused.
    ///
    /// The standing set caps at fifty topics: the fiftieth is carried and the fifty-first refused.
    /// ´claim:topics:the-standing-set-caps-at-fifty´
    #[test]
    fn the_standing_cap_admits_the_fiftieth_topic_and_refuses_the_next() {
        let fresh = [tag("fresh", 0.1)];
        assert!(
            over_the_standing_cap(&standing(MAX_LIVE_TOPICS_PER_ARTIFACT - 1), &fresh).is_none(),
            "the set reaches exactly the cap"
        );
        let refusal = over_the_standing_cap(&standing(MAX_LIVE_TOPICS_PER_ARTIFACT), &fresh)
            .expect("refused");
        assert!(refusal.contains("withdraw one first"), "{refusal}");
    }

    /// The un-tag: a further Tag at `(0,0)`.
    fn withdrawal(name: &str) -> PlannedTag {
        PlannedTag {
            name: name.to_string(),
            relevance: 0.0,
            confidence: 0.0,
        }
    }

    /// The cap counts what stands: an un-tag is a further Tag at `(0,0)`,
    /// the fold drops it, and its slot comes back.
    ///
    /// The standing cap counts what stands, so a topic withdrawn at (0,0) hands its slot back.
    /// ´claim:topics:the-standing-cap-counts-what-stands´
    #[test]
    fn an_untagged_topic_frees_its_slot_under_the_standing_cap() {
        let mut live = standing(MAX_LIVE_TOPICS_PER_ARTIFACT);
        live.pop();
        assert!(over_the_standing_cap(&live, &[tag("fresh", 0.1)]).is_none());
    }

    /// Withdrawing is never refused for want of room — a full artifact
    /// must stay un-taggable, or the cap would trap the author inside it.
    ///
    /// An un-tag is admitted on a full artifact, so the cap can never trap an author inside it.
    /// ´claim:topics:the-cap-never-traps-the-author´
    #[test]
    fn the_un_tag_is_admitted_at_the_standing_cap() {
        let live = standing(MAX_LIVE_TOPICS_PER_ARTIFACT);
        assert!(over_the_standing_cap(&live, &[withdrawal("fresh")]).is_none());
        assert!(
            over_the_standing_cap(&live, &[withdrawal("t3")]).is_none(),
            "un-tagging a standing topic is what frees a slot"
        );
    }

    /// A declaration at zero on one parameter only is a claim, not the
    /// un-tag (hashtag.md §4): it takes a slot like any other, so a full
    /// artifact refuses it.
    ///
    /// A tag at zero on one parameter only is a claim and takes a standing slot.
    /// ´claim:topics:a-one-axis-zero-tag-is-a-claim´
    #[test]
    fn a_one_axis_zero_tag_takes_a_standing_slot() {
        let live = standing(MAX_LIVE_TOPICS_PER_ARTIFACT);
        assert!(over_the_standing_cap(&live, &[tag("fresh", 0.0)]).is_some());
        let at_zero_confidence = PlannedTag {
            confidence: 0.0,
            ..tag("fresh", 0.4)
        };
        assert!(over_the_standing_cap(&live, &[at_zero_confidence]).is_some());
        assert!(!tag("fresh", 0.0).is_withdrawal());
        assert!(withdrawal("fresh").is_withdrawal());
    }

    /// Re-declaring a topic the author already stands on claims no slot —
    /// newest-wins replaces the winner rather than adding a chip.
    ///
    /// (´claim:topics:the-standing-cap-counts-what-stands´)
    #[test]
    fn re_declaring_a_standing_topic_claims_no_further_slot() {
        let live = standing(MAX_LIVE_TOPICS_PER_ARTIFACT);
        assert!(over_the_standing_cap(&live, &[tag("t7", 0.9)]).is_none());
    }

    /// Two names that canonicalize to one topic are refused as the duplicate they are.
    /// ´claim:topics:canonical-duplicates-are-refused´
    #[test]
    fn names_colliding_after_canonicalization_are_refused() {
        let batch = [draft("rust"), draft("Rust")];
        let e = plan_batch(&batch).expect_err("refused");
        assert_eq!(
            e.path,
            vec!["tags".to_string(), "1".to_string(), "name".to_string()],
            "the later declaration is the offender"
        );
        assert!(e.message.contains("rust"), "{}", e.message);
    }

    /// (´claim:topics:canonical-duplicates-are-refused´)
    #[test]
    fn the_sigil_does_not_make_a_name_distinct() {
        let batch = [draft("rust"), draft("#rust")];
        assert!(plan_batch(&batch).is_err());
    }

    /// An entry-level refusal carries the index of the entry that caused it.
    /// ´claim:topics:an-entry-refusal-carries-its-index´
    #[test]
    fn a_batch_entry_refusal_carries_its_index() {
        let batch = [draft("ok"), draft("also-ok"), draft("nope!")];
        let e = plan_batch(&batch).expect_err("refused");
        assert_eq!(
            e.path,
            vec!["tags".to_string(), "2".to_string(), "name".to_string()]
        );
    }

    /// An empty tag batch plans to no acts at all rather than to a refusal.
    /// ´claim:topics:an-empty-batch-plans-to-nothing´
    #[test]
    fn an_empty_batch_plans_to_nothing() {
        assert!(plan_batch(&[]).expect("legal").is_empty());
    }

    /// The census transposes on the T-leg, so the gesture must carry
    /// `(r, c)` for that transposition to land where the fold reads it.
    ///
    /// The Tag gesture writes the act tuple, the census transposing it on the terminal leg for the fold to read back.
    /// ´claim:topics:the-gesture-writes-the-act-tuple´
    #[test]
    fn the_gesture_writes_the_act_tuple_never_a_leg_rendering() {
        let tag = PlannedTag {
            name: "rust".into(),
            relevance: -0.25,
            confidence: 0.75,
        };
        let middle = NodeId::parse("mint:act:alice:0:publish").expect("node");
        let g = tag_gesture("alice", middle.clone(), &tag, vec![]).expect("gesture");
        assert_eq!(g.p_d, -0.25, "p_d carries relevance");
        assert_eq!(g.p_i, 0.75, "p_i carries confidence");
        assert_eq!(g.family, Family::Tag);
        assert_eq!(g.middle, Some(middle));
        assert!(matches!(g.target, Target::Node(NodeId::Name(ref n)) if n == "rust"));
        assert!(g.payload.is_empty(), "a topic claim carries no payload");
    }

    /// The planned gesture is a well-formed Tag, down to the family, the legs and the parameters the census fixes.
    /// ´claim:topics:the-planned-gesture-is-well-formed´
    #[test]
    fn the_gesture_is_a_well_formed_tag() {
        let tag = PlannedTag {
            name: "rust".into(),
            relevance: 1.0,
            confidence: 0.0,
        };
        let middle = NodeId::parse("mint:act:alice:0:publish").expect("node");
        let g = tag_gesture("alice", middle, &tag, vec![]).expect("gesture");
        g.family.params_check(g.p_d, g.p_i).expect("params");
        let target = match &g.target {
            Target::Node(n) => n.clone(),
            Target::OwnMint => panic!("a tag never targets its own mint"),
        };
        g.family
            .endpoint_check(
                "alice",
                &NodeId::Addr("alice".into()),
                g.middle.as_ref(),
                &target,
            )
            .expect("endpoints");
    }
}
