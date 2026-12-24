//! ´mod:module:topics´
//!
//! The current-topics fold (hashtag.md §4): newest-wins per
//! (author, content, Type) bundle, a winner at `(0,0)` read as withdrawn.
//!
//! A Tag is a standing claim, not an event, so an author's latest record
//! in a bundle is their current claim and the earlier ones are history
//! (graph-model.md §4). Withdrawal is *declared* — re-tagging at
//! `(r, c) = (0, 0)` — rather than netted: the census bounds Tag
//! confidence to c ∈ [0, 1], so no counter-record could net an accumulated
//! bundle back down. That is why this module picks a winner instead of
//! summing, and why the zero-check happens *after* the pick: a newer
//! `(0,0)` has to be able to hide an older claim. A winner at zero on one
//! parameter only is routing-inert but still a claim, and stays.
//!
//! # Which column carries relevance
//!
//! A Tag is a hyper-edge whose act tuple is (relevance, confidence), and
//! the census transposes it on the T-leg (layer1-interface.md §9.6;
//! `common::l1::census::leg_params`). The two halves of the write path
//! therefore store the same claim in *opposite* columns:
//!
//! | half                        | relevance | confidence |
//! |-----------------------------|-----------|------------|
//! | landed T-leg (mirror)       | `p_i`     | `p_d`      |
//! | staged write (act tuple)    | `p_d`     | `p_i`      |
//!
//! Reading the wrong one silently swaps every claim's relevance for its
//! confidence — a fold that still returns rows, just wrong ones. The
//! transposition guard in tests/topics.rs is what holds this table honest.
//!
//! Only T-legs are read. The A-leg (author → content) carries the same act
//! and adds nothing a topic read needs; the author comes from the parent
//! record, which is authoritative for it.

use sqlx::PgPool;

/// The fold view a topics read takes — see [`crate::view::PendingView`],
/// which every fold with a pending half shares.
pub use crate::view::PendingView as TopicView;

/// Which Tag records a topic read admits — feed-ranking.md §4's channel
/// test, the same test that decides which records a viewer's topic feed
/// surfaces.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum TagChannel {
    /// Content-intrinsic only: the tag's author is the content's author.
    /// This channel needs no forward-path weight, so it is the one a
    /// build without the ranker can evaluate correctly (D8).
    AuthorOwned,
    /// Every author's current claims — hashtag.md §4's union. A third
    /// party's tag reaches a viewer only through the tagger, at the
    /// viewer's forward-path weight, so this channel is honest only once
    /// the ranker can apply that gate.
    AnyAuthor,
}

/// One current topic claim on a node.
#[derive(Debug, Clone, PartialEq)]
pub struct TopicClaim {
    /// The Type's canonical name — the `name(s)` atom, lowercase, no `#`.
    pub name: String,
    /// The claiming author's address atom.
    pub author: String,
    /// Relevance `r ∈ [−1, 1]`.
    pub relevance: f64,
    /// Confidence `c ∈ [0, 1]`. Never zero together with relevance: the
    /// fold reads `(0,0)` as withdrawn.
    pub confidence: f64,
    /// True when the winning record is still in flight.
    pub pending: bool,
}

/// One node currently tagged with a Type.
#[derive(Debug, Clone, PartialEq)]
pub struct TaggedNode {
    /// The tagged node's L1 identifier, verbatim — `posts.l1_node_id` and
    /// `comments.l1_node_id` store the same string.
    pub node: String,
    /// The claiming author's address atom.
    pub author: String,
    pub relevance: f64,
    pub confidence: f64,
    pub pending: bool,
}

#[derive(Debug, thiserror::Error)]
pub enum TopicsError {
    /// A stored Tag T-leg whose terminal target is not a `name(s)`
    /// identifier. Formation forbids it (`census::endpoint_check`), so
    /// this means the mirror itself is corrupt.
    #[error("tag leg targets `{0}`, which is not a Type identifier")]
    NotATypeTarget(String),
    #[error(transparent)]
    Storage(#[from] sqlx::Error),
}

/// Strips the `name:` constructor, leaving the canonical name.
fn type_name(target: &str) -> Result<String, TopicsError> {
    target
        .strip_prefix("name:")
        .map(str::to_string)
        .ok_or_else(|| TopicsError::NotATypeTarget(target.to_string()))
}

/// The current topics of one node, as one author declares them.
///
/// The bundle key is (author, content, Type); this read fixes the first
/// two, so the newest record per Type is the whole fold. Verdict marks are
/// excluded — The Moderator's `(0,0)` + payload Tag declares no topic
/// (hashtag.md §6) — and so is any bundle whose winner sits at `(0,0)`.
///
/// `author` is the content's own author for the chip row (D8): the
/// content-intrinsic channel, the one that needs no forward-path weight.
///
/// # The two halves filter on different actors
///
/// The landed half selects on `author`; the pending half selects on the
/// actor named by `view`, because a staged write is visible only to
/// whoever staged it. Every returned claim is then attributed to
/// `author`. So a call whose viewer is not the content's author, made
/// with [`TopicView::IncludingPending`], mixes the viewer's own in-flight
/// tags into the author's chip row under the author's name. Count pending
/// only when the two actors are the same one — `crates/api`'s
/// `topic_claims` gates on exactly that.
pub async fn topics_of(
    pool: &PgPool,
    node: &str,
    author: &str,
    view: TopicView<'_>,
) -> Result<Vec<TopicClaim>, TopicsError> {
    let (with_pending, pending_actor) = view.params();
    let rows = sqlx::query!(
        r#"WITH candidates AS (
               SELECT l.target                AS target,
                      l.p_i                   AS relevance,
                      l.p_d                   AS confidence,
                      FALSE                   AS pending,
                      r.epoch                 AS epoch,
                      r.position              AS position,
                      NULL::timestamptz       AS authored_at
               FROM mirror_record_legs l
               JOIN mirror_records r ON r.record_id = l.record_id
               WHERE l.leg = 't' AND l.family = 'tag'
                 AND l.source = $1
                 AND r.author = $2
                 AND NOT r.payload_marked
                 AND NOT l.census_unknown
             UNION ALL
               SELECT s.target, s.p_d, s.p_i, TRUE, 0, 0, s.pre_signed_at
               FROM staged_writes s
               WHERE $3
                 AND s.family = 'tag'
                 AND s.middle = $1
                 AND s.author = $4
                 AND octet_length(s.payload) = 0
                 AND s.pre_signed_at IS NOT NULL
                 AND s.state NOT IN ('landed', 'expired')
           ),
           winners AS (
               SELECT DISTINCT ON (target) *
               FROM candidates
               ORDER BY target, pending DESC,
                        epoch DESC, position DESC,
                        authored_at DESC
           )
           SELECT target       AS "target!",
                  relevance    AS "relevance!",
                  confidence   AS "confidence!",
                  pending      AS "pending!"
           FROM winners
           WHERE NOT (relevance = 0 AND confidence = 0)
           ORDER BY target"#,
        node,
        author,
        with_pending,
        pending_actor,
    )
    .fetch_all(pool)
    .await?;

    rows.into_iter()
        .map(|r| {
            Ok(TopicClaim {
                name: type_name(&r.target)?,
                author: author.to_string(),
                relevance: r.relevance,
                confidence: r.confidence,
                pending: r.pending,
            })
        })
        .collect()
}

/// The act ids of one author's Tag records still in flight in one
/// (author, content, Type) bundle, in staging order — the pending half of
/// [`topics_of`] for that one Type.
///
/// Every Tag of a bundle supersedes the earlier ones under newest-wins, so
/// a further Tag declares these as dependencies: an earlier record landing
/// after it would otherwise become the newest and stand again.
pub async fn in_flight_of_bundle(
    pool: &PgPool,
    node: &str,
    author: &str,
    type_target: &str,
) -> Result<Vec<String>, TopicsError> {
    Ok(sqlx::query_scalar!(
        r#"SELECT act_id AS "act_id!"
           FROM staged_writes
           WHERE family = 'tag'
             AND middle = $1
             AND author = $2
             AND target = $3
             AND octet_length(payload) = 0
             AND pre_signed_at IS NOT NULL
             AND state NOT IN ('landed', 'expired')
           ORDER BY seq"#,
        node,
        author,
        type_target,
    )
    .fetch_all(pool)
    .await?)
}

/// The nodes currently tagged with one Type, newest claim first.
///
/// `canonical_name` is the bare name; the Type identifier is built from
/// it here. `channel` decides whose tags count — see [`TagChannel`], and
/// note that admitting `AnyAuthor` publishes third-party claims with no
/// forward-path gate on them.
///
/// The author-owned gate reads the middle's own author out of its
/// identifier: a minted node names its genesis act, a Profile names its
/// actor's atom, and an atom cannot contain a colon — which is what makes
/// that split unambiguous (`common::l1::identifier`).
///
/// The gate's `ELSE NULL` is the deliberate half of that rule, not an
/// oversight: the grammar's other two constructors are `addr:` (an
/// Actor) and `name:` (a Type). A Type is a commons anchored vacuously
/// and has no author at all, so it can carry no author-owned claim.
/// Whether an Actor node can be tagged — and so whether `addr:` should
/// resolve to its own atom the way `prof:` does — is a seam question for
/// the census, not a rule this fold gets to invent, so the class stays
/// excluded until the seam answers. Excluded either way, but stated.
pub async fn tagged_with(
    pool: &PgPool,
    canonical_name: &str,
    channel: TagChannel,
    view: TopicView<'_>,
    limit: u32,
) -> Result<Vec<TaggedNode>, TopicsError> {
    let target = format!("name:{canonical_name}");
    let (with_pending, pending_actor) = view.params();
    let author_owned = channel == TagChannel::AuthorOwned;
    let rows = sqlx::query!(
        r#"WITH candidates AS (
               SELECT l.source                AS node,
                      r.author                AS author,
                      l.p_i                   AS relevance,
                      l.p_d                   AS confidence,
                      FALSE                   AS pending,
                      r.epoch                 AS epoch,
                      r.position              AS position,
                      NULL::timestamptz       AS authored_at
               FROM mirror_record_legs l
               JOIN mirror_records r ON r.record_id = l.record_id
               WHERE l.leg = 't' AND l.family = 'tag'
                 AND l.target = $1
                 AND NOT r.payload_marked
                 AND NOT l.census_unknown
                 AND (NOT $2 OR r.author = CASE
                         WHEN l.source LIKE 'mint:act:%' THEN split_part(l.source, ':', 3)
                         WHEN l.source LIKE 'prof:%'     THEN split_part(l.source, ':', 2)
                         ELSE NULL
                     END)
             UNION ALL
               SELECT s.middle, s.author, s.p_d, s.p_i, TRUE, 0, 0, s.pre_signed_at
               FROM staged_writes s
               WHERE $3
                 AND s.family = 'tag'
                 AND s.target = $1
                 AND s.author = $4
                 AND s.middle IS NOT NULL
                 AND octet_length(s.payload) = 0
                 AND s.pre_signed_at IS NOT NULL
                 AND s.state NOT IN ('landed', 'expired')
                 AND (NOT $2 OR s.author = CASE
                         WHEN s.middle LIKE 'mint:act:%' THEN split_part(s.middle, ':', 3)
                         WHEN s.middle LIKE 'prof:%'     THEN split_part(s.middle, ':', 2)
                         ELSE NULL
                     END)
           ),
           winners AS (
               SELECT DISTINCT ON (author, node) *
               FROM candidates
               ORDER BY author, node, pending DESC,
                        epoch DESC, position DESC,
                        authored_at DESC
           )
           SELECT node        AS "node!",
                  author      AS "author!",
                  relevance   AS "relevance!",
                  confidence  AS "confidence!",
                  pending     AS "pending!"
           FROM winners
           WHERE NOT (relevance = 0 AND confidence = 0)
           ORDER BY pending DESC, epoch DESC, position DESC,
                    authored_at DESC, node
           LIMIT $5"#,
        target,
        author_owned,
        with_pending,
        pending_actor,
        i64::from(limit),
    )
    .fetch_all(pool)
    .await?;

    Ok(rows
        .into_iter()
        .map(|r| TaggedNode {
            node: r.node,
            author: r.author,
            relevance: r.relevance,
            confidence: r.confidence,
            pending: r.pending,
        })
        .collect())
}

/// How many rows [`tagged_with`] would serve with no limit, less the ones
/// CoGra carries no display row for, which the topic page drops: the same
/// fold, channel and view, counted in the database.
///
/// A display row is what the page's own lookup answers by: an actor for a
/// Profile, a post or a comment with a version for a minted node.
pub async fn tagged_count(
    pool: &PgPool,
    canonical_name: &str,
    channel: TagChannel,
    view: TopicView<'_>,
) -> Result<i64, TopicsError> {
    let target = format!("name:{canonical_name}");
    let (with_pending, pending_actor) = view.params();
    let author_owned = channel == TagChannel::AuthorOwned;
    Ok(sqlx::query_scalar!(
        r#"WITH candidates AS (
               SELECT l.source                AS node,
                      r.author                AS author,
                      l.p_i                   AS relevance,
                      l.p_d                   AS confidence,
                      FALSE                   AS pending,
                      r.epoch                 AS epoch,
                      r.position              AS position,
                      NULL::timestamptz       AS authored_at
               FROM mirror_record_legs l
               JOIN mirror_records r ON r.record_id = l.record_id
               WHERE l.leg = 't' AND l.family = 'tag'
                 AND l.target = $1
                 AND NOT r.payload_marked
                 AND NOT l.census_unknown
                 AND (NOT $2 OR r.author = CASE
                         WHEN l.source LIKE 'mint:act:%' THEN split_part(l.source, ':', 3)
                         WHEN l.source LIKE 'prof:%'     THEN split_part(l.source, ':', 2)
                         ELSE NULL
                     END)
             UNION ALL
               SELECT s.middle, s.author, s.p_d, s.p_i, TRUE, 0, 0, s.pre_signed_at
               FROM staged_writes s
               WHERE $3
                 AND s.family = 'tag'
                 AND s.target = $1
                 AND s.author = $4
                 AND s.middle IS NOT NULL
                 AND octet_length(s.payload) = 0
                 AND s.pre_signed_at IS NOT NULL
                 AND s.state NOT IN ('landed', 'expired')
                 AND (NOT $2 OR s.author = CASE
                         WHEN s.middle LIKE 'mint:act:%' THEN split_part(s.middle, ':', 3)
                         WHEN s.middle LIKE 'prof:%'     THEN split_part(s.middle, ':', 2)
                         ELSE NULL
                     END)
           ),
           winners AS (
               SELECT DISTINCT ON (author, node) *
               FROM candidates
               ORDER BY author, node, pending DESC,
                        epoch DESC, position DESC,
                        authored_at DESC
           )
           SELECT COUNT(*) AS "count!"
           FROM winners w
           WHERE NOT (w.relevance = 0 AND w.confidence = 0)
             AND (EXISTS (SELECT 1 FROM actors a
                          WHERE w.node LIKE 'prof:%'
                            AND a.realization_address = substr(w.node, 6))
                  OR EXISTS (SELECT 1 FROM posts p
                             JOIN post_versions v ON v.post_id = p.id
                             WHERE p.l1_node_id = w.node)
                  OR EXISTS (SELECT 1 FROM comments c
                             JOIN comment_versions v ON v.comment_id = c.id
                             WHERE c.l1_node_id = w.node))"#,
        target,
        author_owned,
        with_pending,
        pending_actor,
    )
    .fetch_one(pool)
    .await?)
}

/// The first row [`tagged_with`] would serve whose thing was not removed:
/// the same fold, channel, view and order. `None` when nothing carries the
/// Type, and when everything carrying it was removed.
///
/// A post or a comment is removed when its current version is redacted,
/// whoever removed it — the mark `Post.removal` and `Comment.removal` read
/// — and an account when its deletion has closed over the handle
/// (`deletion::redacted_handle`). A node with no display row is stepped
/// past too: there is nothing to name.
pub async fn newest_unremoved(
    pool: &PgPool,
    canonical_name: &str,
    channel: TagChannel,
    view: TopicView<'_>,
) -> Result<Option<TaggedNode>, TopicsError> {
    let target = format!("name:{canonical_name}");
    let (with_pending, pending_actor) = view.params();
    let author_owned = channel == TagChannel::AuthorOwned;
    let row = sqlx::query!(
        r#"WITH candidates AS (
               SELECT l.source                AS node,
                      r.author                AS author,
                      l.p_i                   AS relevance,
                      l.p_d                   AS confidence,
                      FALSE                   AS pending,
                      r.epoch                 AS epoch,
                      r.position              AS position,
                      NULL::timestamptz       AS authored_at
               FROM mirror_record_legs l
               JOIN mirror_records r ON r.record_id = l.record_id
               WHERE l.leg = 't' AND l.family = 'tag'
                 AND l.target = $1
                 AND NOT r.payload_marked
                 AND NOT l.census_unknown
                 AND (NOT $2 OR r.author = CASE
                         WHEN l.source LIKE 'mint:act:%' THEN split_part(l.source, ':', 3)
                         WHEN l.source LIKE 'prof:%'     THEN split_part(l.source, ':', 2)
                         ELSE NULL
                     END)
             UNION ALL
               SELECT s.middle, s.author, s.p_d, s.p_i, TRUE, 0, 0, s.pre_signed_at
               FROM staged_writes s
               WHERE $3
                 AND s.family = 'tag'
                 AND s.target = $1
                 AND s.author = $4
                 AND s.middle IS NOT NULL
                 AND octet_length(s.payload) = 0
                 AND s.pre_signed_at IS NOT NULL
                 AND s.state NOT IN ('landed', 'expired')
                 AND (NOT $2 OR s.author = CASE
                         WHEN s.middle LIKE 'mint:act:%' THEN split_part(s.middle, ':', 3)
                         WHEN s.middle LIKE 'prof:%'     THEN split_part(s.middle, ':', 2)
                         ELSE NULL
                     END)
           ),
           winners AS (
               SELECT DISTINCT ON (author, node) *
               FROM candidates
               ORDER BY author, node, pending DESC,
                        epoch DESC, position DESC,
                        authored_at DESC
           )
           SELECT w.node        AS "node!",
                  w.author      AS "author!",
                  w.relevance   AS "relevance!",
                  w.confidence  AS "confidence!",
                  w.pending     AS "pending!"
           FROM winners w
           WHERE NOT (w.relevance = 0 AND w.confidence = 0)
             AND (EXISTS (SELECT 1 FROM actors a
                          WHERE w.node LIKE 'prof:%'
                            AND a.realization_address = substr(w.node, 6)
                            AND a.handle <> 'redacted-user-' || a.id::text)
                  OR EXISTS (SELECT 1 FROM posts p
                             WHERE p.l1_node_id = w.node
                               AND (SELECT v.redaction_reason IS NULL
                                    FROM post_versions v WHERE v.post_id = p.id
                                    ORDER BY pending DESC,
                                             landed_epoch DESC NULLS LAST,
                                             position DESC NULLS LAST,
                                             created_at DESC, version_id DESC
                                    LIMIT 1))
                  OR EXISTS (SELECT 1 FROM comments c
                             WHERE c.l1_node_id = w.node
                               AND (SELECT v.redaction_reason IS NULL
                                    FROM comment_versions v WHERE v.comment_id = c.id
                                    ORDER BY pending DESC,
                                             landed_epoch DESC NULLS LAST,
                                             position DESC NULLS LAST,
                                             created_at DESC, version_id DESC
                                    LIMIT 1)))
           ORDER BY w.pending DESC, w.epoch DESC, w.position DESC,
                    w.authored_at DESC, w.node
           LIMIT 1"#,
        target,
        author_owned,
        with_pending,
        pending_actor,
    )
    .fetch_optional(pool)
    .await?;

    Ok(row.map(|r| TaggedNode {
        node: r.node,
        author: r.author,
        relevance: r.relevance,
        confidence: r.confidence,
        pending: r.pending,
    }))
}

#[cfg(test)]
mod name_tests {
    use super::{TopicsError, type_name};

    /// A Tag's terminal target is a Type identifier and nothing else.
    /// Formation forbids the alternatives, so a target that is not one
    /// means the mirror is corrupt — which is a refusal, never a name
    /// with a stray prefix left on it.
    ///
    /// Only a Type identifier yields a name; every other target refuses.
    /// ´claim:topics:only-a-type-identifier-yields-a-name´
    #[test]
    fn only_a_type_identifier_yields_a_name() {
        assert_eq!(
            type_name("name:bot-defense").expect("a name"),
            "bot-defense"
        );
        assert_eq!(type_name("name:").expect("a name"), "");
        assert!(matches!(
            type_name("prof:alice"),
            Err(TopicsError::NotATypeTarget(t)) if t == "prof:alice"
        ));
        assert!(matches!(
            type_name("bot-defense"),
            Err(TopicsError::NotATypeTarget(_))
        ));
    }
}
