//! ´mod:module:stance´
//!
//! The generic stance gesture (api-spec.md "The generic stance"): one
//! write for sentiment and connection toward any passive node. The target
//! selects the family — Affinity toward a Type, Opinion toward everything
//! else (edges.md §2).
//!
//! The record carries exactly the values picked: one new edge against the
//! author's bundle, never a delta derived from it (design.md §8.1). Where
//! the bundle lands is a read-side fold the picker shows (`bundle`), never
//! folded into what is written.
//!
//! Severance is the one gesture that does state a net: it walks the bundle
//! to `(0, 0)` with counter-records, each its own priced act
//! (feed-ranking.md §8.1).

use base64::Engine;
use base64::engine::general_purpose::STANDARD as B64;
use common::hashtag::canonicalize;
use common::l1::census::Family;
use common::l1::exact::Decimal;
use common::l1::fold::{BundleSum, Standing};
use common::l1::identifier::{ActId, NodeId};
use postgres_store::stance::{BundleView, HeldCursor};
use postgres_store::{PgPool, stance as stance_store};
use uuid::Uuid;

use crate::l1::L1Boundary;
use crate::nodes::{self, NodeError};
use crate::prepare::{self, Gesture, PrepareError, StageOn, Staging, Target};
use crate::ratelimit::SigningClass;

#[derive(Debug, thiserror::Error)]
pub enum StanceError {
    #[error("{message}")]
    BadInput {
        field: &'static str,
        message: String,
    },
    #[error(transparent)]
    Prepare(#[from] PrepareError),
    #[error(transparent)]
    Storage(#[from] sqlx::Error),
    #[error("internal: {0}")]
    Internal(String),
}

impl From<NodeError> for StanceError {
    fn from(e: NodeError) -> Self {
        match e {
            NodeError::Storage(e) => Self::Storage(e),
            NodeError::Internal(m) => Self::Internal(m),
        }
    }
}

/// A resolved stance target: the node the record points at, and the family
/// the census fixes for that node class.
#[derive(Debug, Clone)]
pub struct StanceTarget {
    pub node: NodeId,
    pub family: Family,
    /// The act minting the node while it is still in flight. A stance on
    /// pending content declares it, so the record lands behind the node or
    /// expires with it, never toward a node that never existed.
    pub awaits: Option<ActId>,
}

/// How a stance names the node it points at.
///
/// Almost every stance target is an L2 id, but a Type is not a minted
/// node: it is anchored vacuously, its id is a pure function of its name,
/// and that derivation is one-way. A topic nobody has tagged yet
/// therefore has no registry row to look an id back up in — and it is
/// followable all the same, because the Type exists the moment the name
/// does. So the topic case names the topic (hashtag.md §2; D4).
#[derive(Debug, Clone)]
pub enum TargetRef {
    Node(Uuid),
    Topic(String),
}

impl TargetRef {
    /// The wire's two spellings: exactly one of them, or the request does
    /// not name a target at all.
    pub fn of(target: Option<Uuid>, topic_name: Option<String>) -> Result<Self, StanceError> {
        match (target, topic_name) {
            (Some(id), None) => Ok(Self::Node(id)),
            (None, Some(name)) => Ok(Self::Topic(name)),
            _ => Err(StanceError::BadInput {
                field: "target",
                message: "provide exactly one of target or topicName".into(),
            }),
        }
    }
}

/// Resolves an API reference to the passive node a stance points at.
///
/// Every passive node class is a stance target under the same control and
/// the same fold; the classes whose slices have not landed yet simply have
/// no id to resolve here. A Type resolves to Affinity — the follow-topic
/// gesture — and everything else to Opinion (api-spec.md "The generic
/// stance").
pub async fn resolve_target(
    pool: &PgPool,
    target: &TargetRef,
) -> Result<StanceTarget, StanceError> {
    let (node, awaits) = match target {
        TargetRef::Topic(raw) => {
            let name = canonicalize(raw).map_err(|e| StanceError::BadInput {
                field: "topicName",
                message: e.to_string(),
            })?;
            let node = NodeId::name(&name).map_err(|e| StanceError::Internal(e.to_string()))?;
            (node, None)
        }
        TargetRef::Node(id) => {
            let resolved = resolve_id(pool, *id).await?;
            (resolved.node, resolved.awaits)
        }
    };
    let family = family_for(&node);
    Ok(StanceTarget {
        node,
        family,
        awaits,
    })
}

/// Resolves an L2 id to the node a stance points at, naming `target` as
/// the offending field when nothing answers to the id.
async fn resolve_id(pool: &PgPool, target: Uuid) -> Result<nodes::ResolvedNode, StanceError> {
    nodes::resolve_target(pool, target)
        .await?
        .ok_or_else(|| StanceError::BadInput {
            field: "target",
            message: "no such stance target".into(),
        })
}

/// The family the target's node class fixes. Domain, mask and tier follow
/// from it — never a caller's choice (edges.md §1).
pub(crate) fn family_for(node: &NodeId) -> Family {
    match node {
        NodeId::Name(_) => Family::Affinity,
        _ => Family::Opinion,
    }
}

/// A bundle read together with the node it points at — the node a stance
/// or severance toward it will name, which the device binds its acts to.
#[derive(Debug, Clone)]
pub struct TargetBundle {
    pub node: NodeId,
    /// What is shown: the viewer's own acts in flight count from the
    /// approval ([`stance_store::standing`]).
    pub standing: Standing,
    /// What a walk-back prepared now would net and be refused by: the
    /// viewer's own acts in flight count from their first signature
    /// ([`stance_store::netted_standing`]). Never what is shown.
    pub netted: Standing,
}

/// The author's bundle toward a target — the read the pad's readout folds
/// (design.md §8.2). Returns the raw sums; the clip is `BundleSum::fold`,
/// and whether the bundle is severed or says nothing is the standing's own
/// reading (`Standing`). Beside the shown standing it returns the one a
/// walk-back nets ([`TargetBundle::netted`]).
pub async fn bundle(
    pool: &PgPool,
    viewer: Uuid,
    target: Uuid,
    include_pending: bool,
) -> Result<TargetBundle, StanceError> {
    let author = author_address(pool, viewer).await?;
    let resolved = resolve_target(pool, &TargetRef::Node(target)).await?;
    read_target_bundle(pool, &author, resolved, include_pending).await
}

/// The viewer's bundle toward a Type named by name — the read behind a
/// topic page's follow control, which has to work on a topic that has
/// never been tagged and so has no id to look up.
pub async fn topic_bundle(
    pool: &PgPool,
    viewer: Uuid,
    canonical_name: &str,
    include_pending: bool,
) -> Result<TargetBundle, StanceError> {
    let author = author_address(pool, viewer).await?;
    let resolved = resolve_target(pool, &TargetRef::Topic(canonical_name.to_string())).await?;
    read_target_bundle(pool, &author, resolved, include_pending).await
}

/// The node a viewer's stance face reads toward: an L2 id, as
/// [`bundle`] takes it, or a topic by its canonical name, as
/// [`topic_bundle`] does.
#[derive(Debug, Clone, PartialEq, Eq, Hash)]
pub enum FaceTarget {
    Node(Uuid),
    Topic(String),
}

/// One stance face a batched read answers: whose bundle, toward what, in
/// which view — every argument [`bundle`] and [`topic_bundle`] take.
///
/// The viewer is part of the key, never a property of whoever batches:
/// a batch can gather the faces of several requests at once, and each
/// face is answered from its own viewer's bundle.
#[derive(Debug, Clone, PartialEq, Eq, Hash)]
pub struct FaceKey {
    pub viewer: Uuid,
    pub target: FaceTarget,
    pub include_pending: bool,
}

/// [`bundle`] and [`topic_bundle`] for many faces, in a constant number
/// of round trips whatever the batch size: the viewers' addresses, the
/// targets ([`nodes::resolve_targets_many`]), then the grouped bundle
/// read ([`stance_store::standings`]).
///
/// A face is present exactly when the single read answers it with a
/// bundle, and absent where the single read refuses it as
/// [`StanceError::BadInput`] or [`StanceError::Internal`]: a viewer
/// without an attached address, an id nothing answers to, a name the
/// substrate could never carry. A storage fault the single read raises as
/// [`StanceError::Storage`] fails the batch.
pub async fn bundles(
    pool: &PgPool,
    keys: &[FaceKey],
) -> Result<std::collections::HashMap<FaceKey, TargetBundle>, StanceError> {
    use std::collections::HashMap;

    let mut viewers: Vec<Uuid> = keys.iter().map(|k| k.viewer).collect();
    viewers.sort_unstable();
    viewers.dedup();
    let authors: HashMap<Uuid, String> =
        match postgres_store::auth::actor_identities_by_ids(pool, &viewers).await {
            Ok(actors) => actors
                .into_iter()
                .filter_map(|actor| actor.realization_address.map(|a| (actor.id, a)))
                .collect(),
            Err(_) => HashMap::new(),
        };
    let keys: Vec<(&FaceKey, &String)> = keys
        .iter()
        .filter_map(|k| Some((k, authors.get(&k.viewer)?)))
        .collect();

    let mut ids: Vec<Uuid> = keys
        .iter()
        .filter_map(|(k, _)| match &k.target {
            FaceTarget::Node(id) => Some(*id),
            FaceTarget::Topic(_) => None,
        })
        .collect();
    ids.sort_unstable();
    ids.dedup();
    let resolved = nodes::resolve_targets_many(pool, &ids).await?;

    let mut faces: Vec<(&FaceKey, NodeId, stance_store::StandingKey)> = Vec::new();
    for (key, author) in keys {
        let node = match &key.target {
            FaceTarget::Node(id) => match resolved.get(id) {
                Some(r) => r.node.clone(),
                None => continue,
            },
            FaceTarget::Topic(raw) => match canonicalize(raw)
                .ok()
                .and_then(|name| NodeId::name(&name).ok())
            {
                Some(node) => node,
                None => continue,
            },
        };
        let standing_key = stance_store::StandingKey {
            author_atom: author.clone(),
            family: family_for(&node),
            target: node.to_string(),
            view: BundleView::from_include_pending(key.include_pending),
        };
        faces.push((key, node, standing_key));
    }
    let standing_keys: Vec<stance_store::StandingKey> =
        faces.iter().map(|(_, _, k)| k.clone()).collect();
    let standings = stance_store::standings(pool, &standing_keys).await?;
    Ok(faces
        .into_iter()
        .filter_map(|(key, node, standing_key)| {
            let read = standings.get(&standing_key)?;
            Some((
                key.clone(),
                TargetBundle {
                    node,
                    standing: read.shown,
                    netted: read.netted,
                },
            ))
        })
        .collect())
}

/// The author's Publish bundle toward their own post: the sums of every
/// Publish record the viewer wrote toward `node`, genesis and edits
/// alike, unclipped. The caller has already established that the viewer
/// is the post's creator; this is the store question only.
pub async fn publish_backing(
    pool: &PgPool,
    viewer: Uuid,
    node: &str,
    include_pending: bool,
) -> Result<BundleSum, StanceError> {
    let author = author_address(pool, viewer).await?;
    stance_store::publish_bundle(
        pool,
        &author,
        node,
        BundleView::from_include_pending(include_pending),
    )
    .await
    .map_err(StanceError::Storage)
}

async fn read_target_bundle(
    pool: &PgPool,
    author: &str,
    resolved: StanceTarget,
    include_pending: bool,
) -> Result<TargetBundle, StanceError> {
    let target = resolved.node.to_string();
    let standing = stance_store::standing(
        pool,
        author,
        resolved.family,
        &target,
        BundleView::from_include_pending(include_pending),
    )
    .await
    .map_err(StanceError::Storage)?;
    let netted = if include_pending {
        stance_store::netted_standing(pool, author, resolved.family, &target)
            .await
            .map_err(StanceError::Storage)?
            .standing
    } else {
        standing
    };
    Ok(TargetBundle {
        node: resolved.node,
        standing,
        netted,
    })
}

async fn author_address(pool: &PgPool, viewer: Uuid) -> Result<String, StanceError> {
    crate::nodes::required_address(pool, viewer)
        .await
        .map_err(|e| StanceError::Internal(e.to_string()))
}

/// Prepares one stance record carrying exactly the picked values.
pub async fn prepare_stance<B: L1Boundary>(
    pool: &PgPool,
    boundary: &B,
    staging: Staging,
    viewer: Uuid,
    target: &TargetRef,
    p_d: f64,
    p_i: f64,
) -> Result<prepare::Prepared, StanceError> {
    in_range(p_d, p_i)?;
    let author = author_address(pool, viewer).await?;
    let resolved = resolve_target(pool, target).await?;
    let on = &mut StageOn::each(pool);
    let gesture = stance_gesture(&author, &resolved, p_d, p_i);
    stage_stance(on, boundary, staging, viewer, gesture).await
}

/// A carried stance's target, resolved before the account lock opens.
pub(crate) struct CarriedTarget {
    resolved: StanceTarget,
    /// The target is the applicant's own profile. Its node is made of the
    /// applicant's address, which a key attach may replace until the lock
    /// is held, so the one resolved here only says that there is one.
    own_profile: bool,
}

impl CarriedTarget {
    pub(crate) fn family(&self) -> Family {
        self.resolved.family
    }

    /// The target of a stance `author` writes, once the author's address
    /// has been read under the lock.
    fn of_author(&self, author: &str) -> StanceTarget {
        let mut target = self.resolved.clone();
        if self.own_profile {
            target.node = NodeId::Prof(author.to_string());
        }
        target
    }
}

/// [`resolve_target`] for the stance `viewer`, an applicant, carries.
pub(crate) async fn resolve_carried_target(
    pool: &PgPool,
    viewer: Uuid,
    target: &TargetRef,
) -> Result<CarriedTarget, StanceError> {
    Ok(CarriedTarget {
        resolved: resolve_target(pool, target).await?,
        own_profile: matches!(target, TargetRef::Node(id) if *id == viewer),
    })
}

/// [`prepare_stance`] for an applicant's carried stance, in the transaction
/// that holds the account lock. The target was resolved before that opened:
/// the lock protects the account, and with it the applicant's own profile
/// ([`CarriedTarget`]), but no other node a stance points at.
pub(crate) async fn prepare_carried_stance<B: L1Boundary>(
    on: &mut StageOn<'_>,
    boundary: &prepare::Carrying<'_, B>,
    staging: Staging,
    viewer: Uuid,
    target: &CarriedTarget,
    p_d: f64,
    p_i: f64,
) -> Result<prepare::Prepared, StanceError> {
    in_range(p_d, p_i)?;
    let author = on
        .required_address(viewer)
        .await
        .map_err(|e| StanceError::Internal(e.to_string()))?;
    let gesture = stance_gesture(&author, &target.of_author(&author), p_d, p_i);
    stage_stance(on, boundary, staging, viewer, gesture).await
}

fn in_range(p_d: f64, p_i: f64) -> Result<(), StanceError> {
    if !(-1.0..=1.0).contains(&p_d) || !(-1.0..=1.0).contains(&p_i) {
        return Err(StanceError::BadInput {
            field: "pDirected",
            message: "stance parameters must lie in [-1, 1]".into(),
        });
    }
    Ok(())
}

/// Prices one stance record and stages it.
async fn stage_stance<B: L1Boundary>(
    on: &mut StageOn<'_>,
    boundary: &B,
    staging: Staging,
    viewer: Uuid,
    gesture: Gesture,
) -> Result<prepare::Prepared, StanceError> {
    prepare::check_write_rule_on(
        boundary,
        on,
        &staging,
        viewer,
        &gesture.author,
        &[(SigningClass::Stance, 1)],
    )
    .await?;
    Ok(prepare::prepare_on(boundary, on, staging.gc_after_epochs, viewer, gesture).await?)
}

/// Prepares the severance gesture: the counter-records that net the
/// author's bundle toward the target to `(0, 0)` — or, for a standing an
/// empty sign left at `(0, 0)`, the one `(0, 0)` record its walk-back
/// costs (`Standing::severance_batch`).
///
/// The batch nets the author's own acts from their first signature
/// ([`stance_store::netted_standing`]), not the shown standing: an act
/// signed once can still be approved and land. So a second walk-back of
/// what a first one already nets is refused, even while the first is only
/// signed once, and a sever approved and refetched reads `(0,0)` at once
/// rather than after the acts land. Each counter-record is its own priced
/// act, so the batch length is the gesture's cost — legible before signing
/// (api-spec.md "Conventions").
///
/// Each counter-record declares the target's minting act while it is in
/// flight and, beside it, every still-in-flight record the batch nets —
/// the citation withdrawal's rule (`references::prepare_reference_withdrawal`).
/// Opinions sum, so landing order never matters, but a counter-record
/// free of what it nets could land while that expires, and the bundle
/// would stand at the negation of an opinion that never landed. If the
/// opinion does not land, neither does its walk-back.
pub async fn prepare_severance<B: L1Boundary>(
    pool: &PgPool,
    boundary: &B,
    staging: Staging,
    viewer: Uuid,
    target: &TargetRef,
) -> Result<Vec<prepare::Prepared>, StanceError> {
    let author = author_address(pool, viewer).await?;
    let resolved = resolve_target(pool, target).await?;
    let netted =
        stance_store::netted_standing(pool, &author, resolved.family, &resolved.node.to_string())
            .await
            .map_err(StanceError::Storage)?;
    let batch = netted.standing.severance_batch();
    if batch.is_empty() {
        return Err(StanceError::BadInput {
            field: "target",
            message: "the bundle toward this target already nets to (0, 0)".into(),
        });
    }
    prepare::check_write_rule(
        boundary,
        pool,
        &staging,
        viewer,
        &author,
        &[(SigningClass::Stance, batch.len())],
    )
    .await?;
    let deps = severance_deps(&resolved.awaits, &netted.in_flight)?;
    let mut prepared = Vec::with_capacity(batch.len());
    for (p_d, p_i) in batch {
        prepared.push(
            prepare::prepare(
                boundary,
                pool,
                staging.gc_after_epochs,
                viewer,
                Gesture {
                    deps: deps.clone(),
                    ..stance_gesture(&author, &resolved, p_d, p_i)
                },
            )
            .await?,
        );
    }
    Ok(prepared)
}

/// The dependencies of a walk-back's counter-records: the target's mint
/// while it is in flight, plus the pending records the batch nets, as
/// [`stance_store::netted_standing`] named them.
fn severance_deps(
    target_awaits: &Option<ActId>,
    in_flight: &[String],
) -> Result<Vec<ActId>, StanceError> {
    let mut awaited = Vec::with_capacity(in_flight.len() + 1);
    awaited.push(target_awaits.clone());
    for act in in_flight {
        let act = ActId::parse(act)
            .map_err(|e| StanceError::Internal(format!("stored act id {act}: {e}")))?;
        awaited.push(Some(act));
    }
    Ok(nodes::deps_awaiting(&[], &awaited))
}

fn stance_gesture(author: &str, resolved: &StanceTarget, p_d: f64, p_i: f64) -> Gesture {
    Gesture {
        author: author.to_string(),
        family: resolved.family,
        middle: None,
        target: Target::Node(resolved.node.clone()),
        p_d,
        p_i,
        settlement_ref: None,
        license: None,
        asserted_parents: vec![],
        deps: nodes::deps_awaiting(&[], [&resolved.awaits]),
        payload: vec![],
        node: None,
    }
}

/// The held-topics list's wire cursor (api-spec.md `User.heldTopics`):
/// the folded association it resumes from, as the exact decimal the order
/// compared, and the canonical name that breaks ties — opaque per the
/// Relay spec.
pub fn encode_held_cursor(cursor: &HeldCursor) -> String {
    B64.encode(format!("held:{}:{}", cursor.association, cursor.name))
}

/// A wire cursor back to its position; None for anything this list did
/// not issue. Both halves are checked before they reach SQL: the
/// association must be a decimal inside the fold's range, and the name a
/// canonical topic name, so a forged cursor is a refusal rather than a
/// failed cast.
pub fn decode_held_cursor(cursor: &str) -> Option<HeldCursor> {
    let text = String::from_utf8(B64.decode(cursor).ok()?).ok()?;
    let rest = text.strip_prefix("held:")?;
    let (association, name) = rest.split_once(':')?;
    if association.len() > MAX_CURSOR_DECIMAL {
        return None;
    }
    let value = association.parse::<Decimal>().ok()?.to_f64();
    if !(-1.0..=1.0).contains(&value) || canonicalize(name).ok()? != name {
        return None;
    }
    Some(HeldCursor {
        association: association.to_string(),
        name: name.to_string(),
    })
}

/// The longest association a cursor may carry. A folded value is a clip
/// of a sum of census parameters, so its text is short; the bound keeps a
/// forged cursor from handing SQL an arbitrarily long numeral.
const MAX_CURSOR_DECIMAL: usize = 64;

#[cfg(test)]
mod tests {
    use super::*;

    /// A held-topics cursor decodes back to its position, and one this list did not issue decodes to nothing.
    /// ´claim:topics:a-held-cursor-round-trips´
    #[test]
    fn a_held_cursor_round_trips_and_a_foreign_one_does_not_decode() {
        for cursor in [
            HeldCursor {
                association: "0.6".into(),
                name: "saltmaps".into(),
            },
            HeldCursor {
                association: "-1".into(),
                name: "a.b-c_d".into(),
            },
        ] {
            assert_eq!(
                decode_held_cursor(&encode_held_cursor(&cursor)),
                Some(cursor)
            );
        }
        for foreign in [
            "not base64!",
            &B64.encode("hidden:0.5:rust"),
            &B64.encode("held:0.5"),
            &B64.encode("held:half:rust"),
            &B64.encode("held:1.5:rust"),
            &B64.encode("held:1e999999:rust"),
            &B64.encode("held:0.5:Rust"),
            &B64.encode("held:0.5:has space"),
            &B64.encode(format!("held:0.{}:rust", "1".repeat(80))),
        ] {
            assert_eq!(decode_held_cursor(foreign), None, "{foreign}");
        }
    }
}
