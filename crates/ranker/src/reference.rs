//! The plain reference implementation the optimised extraction is pinned
//! against (ranker-core §3.3, §3.5; T-CHAN-DIFF, T-OPT-DIFF).
//!
//! It shares nothing with the production walk but the folded hops: no
//! composite edges, no shared tree, no ancestor pruning. Its Dijkstra runs
//! over states `(node, the hop that arrived)` and checks feed-ranking.md
//! §4's path rule hop by hop, restated here from the document rather than
//! read from the production wiring, and runs from scratch for every
//! candidate and every round.

use std::cmp::Ordering;
use std::collections::{BTreeMap, BTreeSet};

use crate::census::{Family, LegRole};
use crate::extract::Walk;
use crate::graph::{Graph, HopKey, creator, is_type};
use crate::output::FeedEntry;
use crate::rank::{Calibration, compare, path_of};

/// How the path rule lets one hop be crossed.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Step {
    /// Crossed after any arrival that may continue.
    Open,
    /// The A-leg of an act whose author created its middle node (one act,
    /// whole): an arrival over it continues only along the act's own T-leg,
    /// named here when live, and never ends a walk.
    OwnFirst(Option<usize>),
    /// A T-leg crossed only right after the act's own A-leg, named here when
    /// live: a stranger's citation or tag, a stranger's comment edit, every
    /// message and every bid.
    SecondWhole(Option<usize>),
}

/// The step of every hop.
fn steps(g: &Graph) -> Vec<Step> {
    let by_key: BTreeMap<&HopKey, usize> = g
        .hops
        .iter()
        .enumerate()
        .map(|(i, h)| (&h.key, i))
        .collect();
    let partner = |key: &HopKey, role: LegRole| {
        let other = HopKey {
            bundle: key.bundle.clone(),
            role: role.wire_name().to_string(),
        };
        by_key.get(&other).copied()
    };
    g.hops
        .iter()
        .map(|hop| {
            let bundle = &hop.key.bundle;
            let author = Some(bundle.author.as_str());
            let made_middle = creator(&bundle.middle).as_deref() == author;
            match hop.role {
                LegRole::Binary => Step::Open,
                LegRole::A if made_middle => Step::OwnFirst(partner(&hop.key, LegRole::T)),
                LegRole::A => Step::Open,
                LegRole::T => {
                    let open = match hop.family {
                        Family::Reference | Family::Tag => made_middle,
                        Family::Review => creator(&bundle.target).as_deref() == author,
                        _ => false,
                    };
                    if open {
                        Step::Open
                    } else {
                        Step::SecondWhole(partner(&hop.key, LegRole::A))
                    }
                }
            }
        })
        .collect()
}

/// Whether an arrival over `last` may end a walk at its node.
fn may_end(steps: &[Step], last: Option<usize>) -> bool {
    !last.is_some_and(|h| matches!(steps[h], Step::OwnFirst(_)))
}

#[derive(Debug, Clone)]
struct Label {
    cost: f64,
    hops: Vec<usize>,
}

fn better(cost: f64, hops: &[usize], than: &Label) -> bool {
    match cost.total_cmp(&than.cost) {
        Ordering::Less => true,
        Ordering::Greater => false,
        Ordering::Equal => hops < than.hops.as_slice(),
    }
}

type State = (usize, Option<usize>);

/// The best walk to `target` over the residual graph, by per-hop states.
fn best_walk(
    g: &Graph,
    steps: &[Step],
    target: usize,
    blocked: &[bool],
    direct_spent: bool,
) -> Option<Walk> {
    let mut labels: BTreeMap<State, Label> = BTreeMap::new();
    let mut settled: BTreeSet<State> = BTreeSet::new();
    let mut queue: BTreeSet<(OrderedCost, Vec<usize>, State)> = BTreeSet::new();
    let start = (g.root, None);
    labels.insert(
        start,
        Label {
            cost: 0.0,
            hops: Vec::new(),
        },
    );
    queue.insert((OrderedCost(0.0), Vec::new(), start));
    while let Some((_, _, state)) = queue.pop_first() {
        if !settled.insert(state) {
            continue;
        }
        let (node, last) = state;
        if node == target || is_type(&g.nodes[node].graph_id) {
            continue;
        }
        let Some(here) = labels.get(&state).cloned() else {
            continue;
        };
        let only = match last.map(|l| steps[l]) {
            Some(Step::OwnFirst(second)) => Some(second),
            _ => None,
        };
        for (h, hop) in g.hops.iter().enumerate() {
            if hop.source != node || hop.target == g.root || blocked[hop.target] {
                continue;
            }
            if only.is_some_and(|second| second != Some(h)) {
                continue;
            }
            if let Step::SecondWhole(first) = steps[h]
                && (first.is_none() || last != first)
            {
                continue;
            }
            if direct_spent && state == start && hop.target == target {
                continue;
            }
            let next = (hop.target, Some(h));
            if settled.contains(&next) {
                continue;
            }
            let cost = here.cost + hop.cost;
            let mut hops = here.hops.clone();
            hops.push(h);
            let improves = labels.get(&next).is_none_or(|l| better(cost, &hops, l));
            if improves {
                queue.insert((OrderedCost(cost), hops.clone(), next));
                labels.insert(next, Label { cost, hops });
            }
        }
    }
    let best = labels
        .iter()
        .filter(|((node, last), _)| *node == target && may_end(steps, *last))
        .map(|(_, l)| l)
        .min_by(|a, b| a.cost.total_cmp(&b.cost).then_with(|| a.hops.cmp(&b.hops)))?;
    let mut nodes = vec![g.root];
    for &h in &best.hops {
        nodes.push(g.hops[h].target);
    }
    Some(Walk {
        nodes,
        hops: best.hops.clone(),
    })
}

#[derive(Debug, Clone, Copy, PartialEq)]
struct OrderedCost(f64);

impl Eq for OrderedCost {}

impl PartialOrd for OrderedCost {
    fn partial_cmp(&self, other: &Self) -> Option<Ordering> {
        Some(self.cmp(other))
    }
}

impl Ord for OrderedCost {
    fn cmp(&self, other: &Self) -> Ordering {
        self.0.total_cmp(&other.0)
    }
}

/// The reference ranking of the given candidates.
pub(crate) fn rank_reference(g: &Graph, candidates: &[usize], cal: &Calibration) -> Vec<FeedEntry> {
    let steps = steps(g);
    let mut entries = Vec::new();
    for &c in candidates {
        let mut blocked = vec![false; g.nodes.len()];
        let mut direct_spent = false;
        let mut walks = Vec::new();
        while (walks.len() as u64) < u64::from(cal.k) {
            let Some(walk) = best_walk(g, &steps, c, &blocked, direct_spent) else {
                break;
            };
            let m = walk.magnitude(g);
            if m.is_nan() || m <= 0.0 || m < cal.chi {
                break;
            }
            let interior = &walk.nodes[1..walk.nodes.len() - 1];
            if interior.is_empty() {
                direct_spent = true;
            }
            for &n in interior {
                blocked[n] = true;
            }
            walks.push(walk);
        }
        if walks.is_empty() {
            continue;
        }
        let paths: Vec<_> = walks.iter().map(|w| path_of(g, w, cal.half_life)).collect();
        let node = &g.nodes[c];
        let (Some(target_id), Some(kind)) = (node.id.clone(), node.kind) else {
            continue;
        };
        entries.push(FeedEntry {
            target_id,
            target_graph_id: node.graph_id.clone(),
            kind,
            score: paths.iter().fold(0.0, |s, p| s + p.contribution),
            tie_breakers: crate::output::TieBreakers {
                net_stance: None,
                gross_volume: None,
                genesis_epoch_age: node
                    .genesis
                    .map(|k| crate::recency::epoch_age(g.as_of_epoch, k.landing_epoch)),
            },
            paths,
        });
    }
    entries.sort_by(|a, b| compare(g, cal, a, b));
    entries
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::input::RankParams;
    use crate::rank::{calibrate, rank_nodes};
    use crate::testkit::{any_slice, check, network};

    fn every_candidate(g: &Graph) -> Vec<usize> {
        (0..g.nodes.len())
            .filter(|&i| i != g.root && g.nodes[i].id.is_some())
            .collect()
    }

    /// T-CHAN-DIFF and T-OPT-DIFF in one comparison: the composite-edge,
    /// shared-tree, ancestor-pruned extraction against the per-hop,
    /// per-candidate reference, every candidate of every kind, at `k = 8`
    /// and at `k = 2`.
    ///
    /// The optimised extraction equals the plain per-hop, per-candidate reference bit for bit over random slices.
    /// ´claim:reference:the-optimised-extraction-equals-the-reference´
    #[test]
    fn optimised_extraction_equals_the_reference() {
        check(512, any_slice(), |slice| {
            for k in [8, 2] {
                let net = crate::input::NetworkParams { k, ..network() };
                let cal = calibrate(&RankParams::default(), &net).expect("valid");
                let g = Graph::build(&slice, cal.gamma).expect("a generated slice builds");
                let candidates = every_candidate(&g);
                let fast = rank_nodes(&g, &candidates, &cal).expect("ranks");
                let slow = rank_reference(&g, &candidates, &cal);
                proptest::prop_assert_eq!(format!("{fast:?}"), format!("{slow:?}"));
            }
            Ok(())
        });
    }
}
