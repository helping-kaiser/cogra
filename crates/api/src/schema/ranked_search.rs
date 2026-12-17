//! ´mod:module:ranked-search´
//!
//! `search(order: RANKED)` (api-spec.md "Search", "Order"; ranked-feed-api
//! §4.8): the matches inside the viewer's slice, ordered by the server's
//! ranker pod, then every other match behind the seam in the matcher's own
//! order.
//!
//! **The candidate bound.** A globally ranked tier cannot come from
//! re-ranking page by page, so the ranker is handed every candidate at
//! once — and the candidates are the matches inside the viewer's slice at
//! the pinned epoch. The slice is viewer-bounded, so the candidate set is
//! too, however many matches the query has. The pod's `rankSearch` orders
//! them; a candidate no live path reaches is absent from its answer and
//! stands behind the seam with the out-of-slice matches.
//!
//! **The relay computes nothing.** The ranked head is the pod's order. The
//! one rearrangement here is the query's own: its tiers — sections, and
//! the exact match first inside each (ExploreSearch.md:5, "each tier
//! ordered by the reader's ranker") — a stable partition that keeps the
//! pod's order inside each tier and compares no score.
//!
//! **One seam per section.** A result is people, then topics, then
//! content, under ranking too: each section is its ranked head, then its
//! own rest behind the seam in the matcher's order — tier, then newest
//! first — minus what the head holds. An out-of-slice person still
//! stands before any content. A capped people or topics section
//! ([`crate::search::PEOPLE_SECTION_CAP`],
//! [`crate::search::TOPICS_SECTION_CAP`]) serves its first few in that
//! same order: the ranked ones first, then the rest behind the seam. A
//! section is capped only where another section stands beside it, as
//! under `NEWEST` ([`super::query::others_stand`]).
//!
//! **Paging reuses the pin.** The first page pins the mirror cursor; the
//! opaque cursor carries that epoch, and every later page recomputes the
//! head at it. A ranking re-run at one epoch over one candidate set is
//! identical (miner-api.md "The operation"), so the order never
//! reshuffles across pages and no server state is kept.

use std::collections::{HashMap, HashSet};

use async_graphql::connection::Edge;
use async_graphql::{Context, Enum, ErrorExtensions};
use base64::Engine;
use base64::engine::general_purpose::STANDARD as B64;
use common::hashtag_uuid;
use common::l1::handshake::{EMPTY_BOUNDARY, FIRST_EPOCH};
use postgres_store::search::{
    SECTION_PEOPLE, SECTION_TOPICS, SECTIONS, SearchCursor, SearchHit, SearchRequest, Window,
    section_of,
};
use postgres_store::{PgPool, auth as store, mirror, slice};
use uuid::Uuid;

use super::query::bad_input;
use super::types::{SearchConnection, SearchConnectionFields, SearchEdgeFields};
use crate::ranker_pod::{
    PodError, PodSearchRanking, RankSearchVariables, RankerClient,
    SearchFriendAuthorReorder as FriendAuthorReorder, SearchRankParams as RankParams,
};
use crate::search::{PEOPLE_SECTION_CAP, TOPICS_SECTION_CAP};

/// How a read orders what it serves: by the viewer's ranker, or by time.
#[derive(Enum, Copy, Clone, Debug, PartialEq, Eq, Default)]
pub enum ReadOrder {
    /// The viewer's ranker orders what their slice reaches; the rest
    /// follows behind, newest first.
    Ranked,
    /// Newest first, viewer-independent.
    #[default]
    Newest,
}

fn internal(message: impl Into<String>) -> async_graphql::Error {
    async_graphql::Error::new(message).extend_with(|_, e| e.set("code", "INTERNAL"))
}

fn storage(e: impl std::fmt::Display) -> async_graphql::Error {
    tracing::error!(error = %e, "ranked search read failed");
    internal("the read failed")
}

/// A position in a ranked result: the pin it was read at, and a slot in
/// the ranked head or a keyset position in the tail behind the seam.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum RankedCursor {
    Head { epoch: i64, slot: usize },
    Tail { epoch: i64, at: SearchCursor },
}

impl RankedCursor {
    fn epoch(self) -> i64 {
        match self {
            Self::Head { epoch, .. } | Self::Tail { epoch, .. } => epoch,
        }
    }

    /// The cursor as the wire carries it: opaque per the Relay spec.
    pub fn encode(self) -> String {
        B64.encode(match self {
            Self::Head { epoch, slot } => format!("ranked:{epoch}:h:{slot}"),
            Self::Tail { epoch, at } => format!(
                "ranked:{epoch}:t:{}:{}:{}",
                at.tier,
                at.created_at.timestamp_micros(),
                at.node_id
            ),
        })
    }

    /// A wire cursor back to its position; None for anything a ranked
    /// search did not issue. A pin is an epoch (from 1) or the empty
    /// boundary 0, which a search pins before the mirror holds any epoch.
    pub fn decode(raw: &str) -> Option<Self> {
        let text = String::from_utf8(B64.decode(raw).ok()?).ok()?;
        let parts: Vec<&str> = text.split(':').collect();
        match parts.as_slice() {
            ["ranked", epoch, "h", slot] => Some(Self::Head {
                epoch: epoch.parse().ok().filter(|e: &i64| *e >= EMPTY_BOUNDARY)?,
                slot: slot.parse().ok()?,
            }),
            ["ranked", epoch, "t", tier, micros, id] => {
                let tier: i32 = tier.parse().ok()?;
                if !crate::search::tier_ok(tier) {
                    return None;
                }
                Some(Self::Tail {
                    epoch: epoch.parse().ok().filter(|e: &i64| *e >= EMPTY_BOUNDARY)?,
                    at: SearchCursor {
                        tier,
                        created_at: chrono::DateTime::from_timestamp_micros(micros.parse().ok()?)?,
                        node_id: Uuid::parse_str(id).ok()?,
                    },
                })
            }
            _ => None,
        }
    }
}

/// One row of a ranked page, before hydration.
struct Row {
    hit: SearchHit,
    cursor: RankedCursor,
    /// The ranker's score; None past the seam.
    score: Option<f64>,
}

/// Where a ranked walk stands: inside a section's head, from or up to a
/// slot, or inside a section's tail, past or before a keyset position.
#[derive(Debug, Clone, Copy)]
enum Stand {
    Head {
        section: i32,
        slot: usize,
    },
    Tail {
        section: i32,
        at: Option<SearchCursor>,
    },
}

/// One page of `search(order: RANKED)` for `viewer`. `cursor` is the
/// decoded `after` (forward) or `before` (backward).
///
/// The result is, section by section, the section's head, then its tail:
/// a walk runs inside one part and crosses into the next when its page
/// has room left. It reads one row past the page, which tells whether
/// another page exists.
pub async fn page(
    ctx: &Context<'_>,
    request: SearchRequest,
    viewer: Uuid,
    cursor: Option<RankedCursor>,
    backward: bool,
    limit: i64,
) -> async_graphql::Result<SearchConnection> {
    let pool = ctx.data::<PgPool>()?;
    let ranker = ctx.data::<RankerClient>()?;
    let mirror_cursor = mirror::last_ingested_epoch(pool).await.map_err(storage)?;
    let pin = match cursor {
        Some(c) if c.epoch() > mirror_cursor => return Err(bad_input("invalid cursor")),
        Some(c) => c.epoch(),
        None => mirror_cursor,
    };
    let mut head = ranked_head(pool, ranker, &request, viewer, pin).await?;
    let head_ids: Vec<Uuid> = head.iter().map(|(hit, _)| hit.node_id).collect();
    let more_people = super::query::people_cap(pool, &request, None)
        .await
        .map_err(storage)?
        .is_some_and(|cap| cap.more);
    let more_topics = super::query::topics_cap(pool, &request, None)
        .await
        .map_err(storage)?
        .is_some_and(|cap| cap.more);
    let people = if more_people {
        Some(
            section_cap(
                pool,
                &request,
                &mut head,
                &head_ids,
                SECTION_PEOPLE,
                PEOPLE_SECTION_CAP,
            )
            .await?,
        )
    } else {
        None
    };
    let topics = if more_topics {
        Some(
            section_cap(
                pool,
                &request,
                &mut head,
                &head_ids,
                SECTION_TOPICS,
                TOPICS_SECTION_CAP,
            )
            .await?,
        )
    } else {
        None
    };
    let take = usize::try_from(limit).unwrap_or(0) + 1;
    let store_limit = |n: usize| i64::try_from(n).unwrap_or(i64::MAX);
    let head_row = |slot: usize| {
        let (hit, score) = &head[slot];
        Row {
            hit: hit.clone(),
            cursor: RankedCursor::Head { epoch: pin, slot },
            score: Some(*score),
        }
    };
    let head_bounds = |section: i32| {
        (
            head.partition_point(|(hit, _)| section_of(hit.tier) < section),
            head.partition_point(|(hit, _)| section_of(hit.tier) <= section),
        )
    };
    let tail_page = |section: i32, at: Option<SearchCursor>, backward: bool, limit: i64| {
        let window = Window {
            excluding: &head_ids,
            section: Some(section),
            people: people.as_deref(),
            topics: topics.as_deref(),
            ..Window::default()
        };
        tail_rows(&request, pool, window, pin, at, backward, limit)
    };
    let slot_section = |slot: usize| {
        head.get(slot)
            .or(head.last())
            .map_or(0, |(hit, _)| section_of(hit.tier))
    };

    let mut rows: Vec<Row> = Vec::new();
    if backward {
        let mut stand = match cursor {
            None => Stand::Tail {
                section: SECTIONS - 1,
                at: None,
            },
            Some(RankedCursor::Head { slot, .. }) => Stand::Head {
                section: slot_section(slot),
                slot: slot.min(head.len()),
            },
            Some(RankedCursor::Tail { at, .. }) => Stand::Tail {
                section: section_of(at.tier),
                at: Some(at),
            },
        };
        let mut reversed: Vec<Row> = Vec::new();
        while reversed.len() < take {
            match stand {
                Stand::Tail { section, at } => {
                    let room = store_limit(take - reversed.len());
                    let mut got = tail_page(section, at, true, room).await?;
                    got.reverse();
                    reversed.extend(got);
                    stand = Stand::Head {
                        section,
                        slot: head_bounds(section).1,
                    };
                }
                Stand::Head { section, slot } => {
                    let start = head_bounds(section).0;
                    let room = take - reversed.len();
                    reversed.extend(
                        (start.max(slot.saturating_sub(room))..slot.max(start))
                            .rev()
                            .map(head_row),
                    );
                    if section == 0 {
                        break;
                    }
                    stand = Stand::Tail {
                        section: section - 1,
                        at: None,
                    };
                }
            }
        }
        reversed.reverse();
        rows = reversed;
    } else {
        let mut stand = match cursor {
            None => Stand::Head {
                section: 0,
                slot: 0,
            },
            Some(RankedCursor::Head { slot, .. }) => Stand::Head {
                section: slot_section(slot),
                slot: slot.saturating_add(1),
            },
            Some(RankedCursor::Tail { at, .. }) => Stand::Tail {
                section: section_of(at.tier),
                at: Some(at),
            },
        };
        while rows.len() < take {
            match stand {
                Stand::Head { section, slot } => {
                    let (start, end) = head_bounds(section);
                    let room = take - rows.len();
                    let from = slot.clamp(start, end);
                    rows.extend((from..end.min(from.saturating_add(room))).map(head_row));
                    stand = Stand::Tail { section, at: None };
                }
                Stand::Tail { section, at } => {
                    let room = store_limit(take - rows.len());
                    rows.extend(tail_page(section, at, false, room).await?);
                    if section + 1 >= SECTIONS {
                        break;
                    }
                    stand = Stand::Head {
                        section: section + 1,
                        slot: 0,
                    };
                }
            }
        }
    }

    let has_more = rows.len() >= take;
    if has_more {
        if backward {
            rows.remove(0);
        } else {
            rows.pop();
        }
    }
    let (has_previous, has_next) = if backward {
        (has_more, cursor.is_some())
    } else {
        (cursor.is_some(), has_more)
    };

    let mut placed: HashMap<Uuid, (RankedCursor, Option<f64>)> = rows
        .iter()
        .map(|row| (row.hit.node_id, (row.cursor, row.score)))
        .collect();
    let hydrated = super::query::hydrate(pool, rows.into_iter().map(|r| r.hit).collect()).await?;
    let mut connection = SearchConnection::with_additional_fields(
        has_previous,
        has_next,
        SearchConnectionFields {
            request: Some(request),
            more_people: Some(more_people),
            more_topics: Some(more_topics),
        },
    );
    connection
        .edges
        .extend(hydrated.into_iter().filter_map(|(hit, result)| {
            let (cursor, score) = placed.remove(&hit.node_id)?;
            Some(Edge::with_additional_fields(
                cursor.encode(),
                result,
                SearchEdgeFields { score },
            ))
        }));
    Ok(connection)
}

/// The members a capped `section` serves under ranking — its first `cap`
/// in the ranked result's own order: its ranked head, then its rest
/// behind the seam. The head keeps only those members, and the tail reads
/// them through its window. `head_ids` is the whole head before the cap:
/// a capped-away member must not reappear behind the seam.
async fn section_cap(
    pool: &PgPool,
    request: &SearchRequest,
    head: &mut Vec<(SearchHit, f64)>,
    head_ids: &[Uuid],
    section: i32,
    cap: usize,
) -> async_graphql::Result<Vec<Uuid>> {
    let mut served: Vec<Uuid> = head
        .iter()
        .filter(|(hit, _)| section_of(hit.tier) == section)
        .map(|(hit, _)| hit.node_id)
        .take(cap)
        .collect();
    if served.len() < cap {
        let window = Window {
            excluding: head_ids,
            section: Some(section),
            ..Window::default()
        };
        let room = (cap - served.len()) as i64;
        let rest = request
            .find_in(pool, window, None, false, room)
            .await
            .map_err(storage)?;
        served.extend(rest.into_iter().map(|hit| hit.node_id));
    }
    head.retain(|(hit, _)| section_of(hit.tier) != section || served.contains(&hit.node_id));
    Ok(served)
}

/// One walk of a section's tail behind its seam: the matcher's order
/// minus the head, at `pin`.
async fn tail_rows(
    request: &SearchRequest,
    pool: &PgPool,
    window: Window<'_>,
    pin: i64,
    at: Option<SearchCursor>,
    backward: bool,
    limit: i64,
) -> async_graphql::Result<Vec<Row>> {
    Ok(request
        .find_in(pool, window, at, backward, limit)
        .await
        .map_err(storage)?
        .into_iter()
        .map(|hit| Row {
            cursor: RankedCursor::Tail {
                epoch: pin,
                at: hit.cursor(),
            },
            hit,
            score: None,
        })
        .collect())
}

/// The ranked head at `pin`: the in-slice candidates in the pod's order,
/// partitioned by the query's exact-match tier, each with its score.
/// Empty, with no pod call, when the viewer resolves to no rankable actor
/// or no match lies in their slice: search must still find, so every
/// match then stands behind the seam.
async fn ranked_head(
    pool: &PgPool,
    ranker: &RankerClient,
    request: &SearchRequest,
    viewer: Uuid,
    pin: i64,
) -> async_graphql::Result<Vec<(SearchHit, f64)>> {
    if pin < FIRST_EPOCH {
        return Ok(Vec::new());
    }
    let Some(address) = store::actor_identity(pool, viewer)
        .await
        .map_err(storage)?
        .and_then(|identity| identity.realization_address)
    else {
        return Ok(Vec::new());
    };
    let reach = slice::reach(pool, &address, pin).await.map_err(storage)?;
    let mut in_slice: Vec<Uuid> = slice::node_rows(pool, &reach)
        .await
        .map_err(storage)?
        .into_values()
        .map(|row| row.id)
        .collect();
    in_slice.extend(
        reach
            .iter()
            .filter_map(|node| node.strip_prefix("name:"))
            .map(hashtag_uuid),
    );
    if in_slice.is_empty() {
        return Ok(Vec::new());
    }
    let window = Window {
        within: Some(&in_slice),
        ..Window::default()
    };
    let candidates = request
        .find_in(pool, window, None, false, i64::MAX)
        .await
        .map_err(storage)?;
    if candidates.is_empty() {
        return Ok(Vec::new());
    }

    let answer = match ranker
        .rank_search(RankSearchVariables {
            viewer,
            candidates: candidates.iter().map(|hit| hit.node_id).collect(),
            params: RankParams {
                kinds: None,
                topic: None,
                gamma: None,
                dust_floor: None,
                recency_half_life_epochs: None,
                friend_author_reorder: Some(FriendAuthorReorder {
                    enabled: false,
                    freshness_threshold_epochs: None,
                    placement: None,
                }),
                settling: None,
            },
            as_of_epoch: Some(pin),
        })
        .await
    {
        Ok(answer) => answer,
        Err(PodError::NotFound) => return Ok(Vec::new()),
        Err(PodError::BadInput(message)) => {
            tracing::error!(
                %viewer,
                pod_message = %message,
                "the ranker pod refused the ranked-search request as bad input: a relay bug"
            );
            return Err(internal("the ranking failed"));
        }
        Err(e) => {
            tracing::error!(%viewer, error = %e, "the ranker pod produced no search ranking");
            return Err(internal("the ranking failed"));
        }
    };
    head_of(answer, pin, candidates).map_err(|malformed| {
        tracing::error!(%viewer, %malformed, "pod search answer malformed");
        internal("the ranking failed")
    })
}

/// The pod's answer as the ranked head: each entry joined to the match it
/// ranks, in the pod's order, then stably partitioned by tier. An `Err`
/// names what is malformed: an answer at another epoch than the pin, an
/// entry that was never a candidate, or one ranked twice.
fn head_of(
    answer: PodSearchRanking,
    pin: i64,
    candidates: Vec<SearchHit>,
) -> Result<Vec<(SearchHit, f64)>, String> {
    if answer.as_of_epoch != pin {
        return Err(format!(
            "ranked epoch {} where {pin} was pinned",
            answer.as_of_epoch
        ));
    }
    let mut by_id: HashMap<Uuid, SearchHit> = candidates
        .into_iter()
        .map(|hit| (hit.node_id, hit))
        .collect();
    let mut seen = HashSet::new();
    let mut head = answer
        .entries
        .into_iter()
        .map(|entry| {
            if !seen.insert(entry.target_id) {
                return Err(format!("{} ranked twice", entry.target_id));
            }
            let hit = by_id
                .remove(&entry.target_id)
                .ok_or_else(|| format!("{} was never a candidate", entry.target_id))?;
            Ok((hit, entry.score))
        })
        .collect::<Result<Vec<_>, String>>()?;
    head.sort_by_key(|(hit, _)| hit.tier);
    Ok(head)
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A ranked cursor carries its pin and its place, and decodes back to both; a cursor a ranked search did not issue decodes to nothing.
    /// ´claim:search:a-ranked-cursor-carries-its-pin´
    #[test]
    fn a_ranked_cursor_round_trips_with_its_pin() {
        let head = RankedCursor::Head { epoch: 7, slot: 12 };
        assert_eq!(RankedCursor::decode(&head.encode()), Some(head));
        let at = SearchCursor {
            tier: 1,
            created_at: chrono::DateTime::from_timestamp_micros(1_791_354_394_123_456)
                .expect("instant"),
            node_id: Uuid::new_v4(),
        };
        let tail = RankedCursor::Tail { epoch: 3, at };
        assert_eq!(RankedCursor::decode(&tail.encode()), Some(tail));
        let boundary = RankedCursor::Tail { epoch: 0, at };
        assert_eq!(
            RankedCursor::decode(&boundary.encode()),
            Some(boundary),
            "a pin at the empty boundary, before the mirror holds an epoch"
        );
        for foreign in [
            "not base64!",
            &B64.encode("ranked:-1:h:0"),
            &B64.encode("ranked:2:h:x"),
            &B64.encode("ranked:2:t:6:0:00000000-0000-0000-0000-000000000000"),
            &B64.encode("search:0:0:00000000-0000-0000-0000-000000000000"),
        ] {
            assert_eq!(RankedCursor::decode(foreign), None, "{foreign}");
        }
    }
}
