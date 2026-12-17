# Hashtag · `spec:instances:hashtag`

The **Hashtag** is CoGra's topic surface. On the substrate a
hashtag *is* an L1 **Type** node — a named semantic anchor
([substrate-map.md §2](../primitive/substrate-map.md#2-content)).
Type identity is **named**: the node is `name(s)`, compared by
byte equality, anchored vacuously
([layer1-interface.md §9.3](../primitive/layer1-interface.md#93-node-types)).
A Type is a **commons** — nobody authors it, nobody owns it, and
every L2 that references the same byte string touches the same
node. That one fact drives everything else in this doc.

Types are not only hashtags: moderation verdict categories and
role names ride the same node type
([moderation.md](moderation.md),
[network.md](../primitive/network.md)). This doc covers the
mechanism once, from the topic angle.

---

## 1. Identity and the naming service

L1 compares names by **byte equality** and nothing else —
`#BotDefense` and `#botdefense` would be two unrelated Types.
Canonicalization is therefore CoGra's job, the **L2 naming
service**:

- **Normalization.** Tag strings are normalized before any record
  is submitted — one leading `#` stripped, ASCII-lowercased — so
  every CoGra-authored reference to a topic lands on the canonical
  Type.
- **Legality.** A legal name is exactly an L1 identifier atom:
  ASCII `[A-Za-z0-9._-]`, 1 to 128 bytes
  ([layer1-interface.md §8.1](../primitive/layer1-interface.md#81-acts-projections-partition-and-passivity)).
  A string outside that charset names no Type and is refused at
  the field that carried it — never punycoded, percent-encoded, or
  otherwise transformed into a name that is legal: encoding
  changes what a name means while leaving it looking the same, in
  the one identifier meant to stay human-legible.
- **The registry.** CoGra keys its own stores by
  `UUIDv5(HASHTAG_NAMESPACE, canonical_name)` — a deterministic
  function of the name, so the Postgres registry row and every
  cache agree with the L1 identity by construction. The
  namespace UUID and the normalization rule are load-bearing
  schema: changing either strands every previously derived key
  ([data-model.md](../implementation/data-model.md)).
- **Reserved names.** The bootstrap names (`moderator`,
  `illegal`, `sensitive`, `bot-defense`) are seeded CoGra-side
  in the registry with the same content-addressed keys — stable
  regardless of when each name first lands on L1
  ([network.md](../primitive/network.md)).

Cross-instance identity needs no reconciliation at all: the Type
is a commons on the shared graph itself. Two L2s that have never
communicated and tag `bot-defense` are already tagging *the*
`bot-defense` node — by L1's identity algebra, not by any
federation protocol.

---

## 2. Creation

There is no creation gesture. A Type is anchored **vacuously**:
it exists as soon as some accepted record references its name in
an endpoint field, and semantically every reference to a name is
a reference to the same node regardless of which record came
first. No actor authors a Type, no `θ` is paid for the Type
itself — the referencing act (a Tag, an Affinity) is the priced
record. There is nothing to approve, nothing to own, and no
author for account deletion to touch.

---

## 3. Acts around a Type

- **Tagging content** — the **Tag** hyper-edge
  (Actor → content → Type), at creation or later; relevance and
  confidence ride the act
  ([edges.md §3](../primitive/edges.md#3-hyper-edge-families-cogra-authors)).
  Authorship is unconstrained: the content author's tag declares
  the content's own topics, and anyone else's tag is a
  third-party topic claim the feed reads through its author,
  mirroring the reference channels (§5). Tagging is revisable: the
  newest record per (author, content, Type) bundle is the author's
  current claim, and a tag at `(0,0)` withdraws it (§4).
- **Following a topic** — an **Affinity** record (Actor → Type):
  relevance, not verdict — its sign is coherence, never a
  standing vouch. The target selects the family
  ([edges.md §1](../primitive/edges.md#1-the-edge-record-and-cogras-two-axes)),
  so
  the stance gesture toward a Type is Affinity, and it is the
  follow gesture the topic feed reads (§5).
- **Commentary** — Reviews of a Type mint Comments like
  anywhere else and change nothing about the Type: no semantics,
  no tags, no standing, no gates
  ([comment.md](comment.md)).

---

## 4. The current-topics fold

Tag records accumulate; what "current" means is CoGra's declared
read rule
([graph-model.md §3](../primitive/graph-model.md#3-revision-and-current-state)).

**The fold: newest-wins per (author, content, Type) bundle.** A Tag
is a standing claim about how the content relates to the topic, not
an event — the author's latest record in the bundle is their current
claim, and the earlier ones are history
([graph-model.md §4](../primitive/graph-model.md#4-stances-not-events)).

**`(0,0)` reads as withdrawn.** Un-tagging is re-tagging at
`(r, c) = (0, 0)` — an ordinary priced, visible record, never an
erasure. The census bounds Tag confidence to `c ∈ [0, 1]`
([layer1-interface.md §9](../primitive/layer1-interface.md#9-node-and-edge-type-inventory)),
so no counter-record can net accumulated confidence back down: a
net-over-bundle read could not express withdrawal at all. Newest-wins
needs no arithmetic — the withdrawal is declared. A newest tag at
zero on one parameter only is routing-inert but not withdrawn: it
is a claim, not nothing.

**A later tag lands after the earlier ones.** A Tag declares its
author's earlier records of the same bundle that are still in
flight as dependencies, so no earlier tag or withdrawal can land
after it and become the newest. If an earlier one never lands,
neither does the later.

**A content node's current topics are the union of the current
bundles not withdrawn to `(0,0)` across all authors** — the content
author's own declarations and every third-party claim alike, each
still reaching a viewer only through its author (§5).

The moderation verdict mark is this fold at another surface: The
Moderator's Tag toward a moderation Type is `(0,0)` + payload, so it
declares no topic and carries its verdict in the payload (§6).

---

## 5. Feed role

**Types are forward-traversal sinks — CoGra's declared traversal
policy.** A ranking path may end *at* a Type (topics are rankable
targets) but never continues *through* one — even though the L1
census gives Types outgoing legs, CoGra's path set excludes them
as transit ([feed-ranking.md](../primitive/feed-ranking.md)).
That policy is what killed the old hashtag-amplifier fear: a
popular topic aggregates reach for itself, never relays it into
somebody's content.

The **topic feed** is a named opt-in read-side feed: content
surfaced over Tag records toward the viewer's followed
(Affinity) Types, ranked by the same primitive as everything
else. The API serves it (`FeedRankFilter.topic`); no client
offers it. Which tags count is channel-gated like citations: the
content author's own declarations, plus third-party tags whose
authors the viewer actually reaches at forward weight — never
every stranger's
([feed-ranking.md §4](../primitive/feed-ranking.md#4-the-path-set)).
The default feed stays untouched by follows.

---

## 6. Moderation and lifecycle

**A Type's name is unerasable from the shared graph.**
A Type has no records of its own — nothing mints it, no payload
rides it — so there is **nothing to remove**. Its name is not
payload either: the byte string is a structural endpoint
identifier inside every referencing accepted record, and
accepted records are immutable. An offensive tag name therefore
**cannot be erased from the shared graph** — suppression is
read-side, CoGra's own:

- **The verdict mark** is The Moderator's **Tag `(0,0)` +
  payload** toward a named moderation Type — substrate-visible,
  newest per (target, Type)
  ([moderation.md](moderation.md)).
- **Rendering** follows the verdict: an `illegal`-marked topic
  name is not rendered on CoGra surfaces (chips, autocomplete,
  search suggestions); the registry row is tombstoned per
  [moderation.md](moderation.md).
- **`sensitive` is a passive filter on incidental exposure, not
  a block on intentional retrieval.** A viewer whose filtering
  level screens sensitive content sees no topic chip on tagged
  content; typing the exact name still resolves — direct
  retrieval is a deliberate act.

The redaction cascade does not propagate across Tag records in
either direction: marking a topic does not touch the content
tagged with it, and vice versa.

---

## What this doc is not

- **Not the naming-service schema.** The registry-row shape,
  namespace fixity, and key derivation live in
  [data-model.md](../implementation/data-model.md).
- **Not the feed-ranking spec.** How the topic feed composes,
  what "sink" means for the path set, and the opt-in feed
  taxonomy live in
  [feed-ranking.md](../primitive/feed-ranking.md).
- **Not the moderation mechanism.** Verdict flow and tombstone
  mechanics live in [moderation.md](moderation.md).
- **Not the edge catalog.** Tag and Affinity
  semantics with census pointers live in
  [edges.md](../primitive/edges.md).
