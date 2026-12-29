# Layers · `spec:primitive:layers`

CoGra is **append-only everywhere that matters**. Every piece of
authored or expressed state is layered rather than overwritten,
and the current state is always an interpretation — the top
layer, a declared fold — over a fully preserved history. That is
one principle, uniform across the substrate; the stores differ
only in **what they write down per change**: the shared graph
appends a whole record, CoGra's overlay appends just the changed
property value, Postgres appends a version row. Appending a
parallel record and adding a layer on a property are the same
act at different storage granularity — same result, same
intention.

---

## Append-only vocabulary

"Append-only" in CoGra names one principle in three
representations:

1. **Whole-record layers** — the shared graph's parallel records
   (§2).
2. **Per-property layers** — CoGra's overlay nodes (§3).
3. **Versioned-row Postgres display content** — see
   [§4](#4-layers-on-postgres-side-display-content).

Other docs link the word "append-only" to this section as a
shared alias.

---

## 1. Why layers everywhere

The append-only principle isn't about any one store — it's about
never erasing what was. Transparency and auditability matter more
than the convenience of being able to "delete" something.

Concrete consequences:

- You cannot hide that you disliked a post in the past; you can
  only append counter-records that change your current net stance,
  and the whole bundle stays public.
- You cannot hide that you used to be in a chat; your Participant
  and Leave records are permanent, and the membership fold reads
  them all.
- You cannot hide that your profile used to say something else; a
  profile edit is a parallel Registration record, and the prior
  payloads remain published.
- You cannot delete a message you sent; its record and witness are
  permanent. Content can leave through the authorized redaction
  paths (§5) — but only whole-record, only one-way, and never
  silently.

---

## 2. Layers on the shared graph

On L1 a layer takes the form of a **parallel record**: revising a
stance appends a new record to the author's bundle toward the
same target, and the bundle *is* that stance's layer stack — a
public `≺`-chain, no record ever deleted, merged, superseded, or
rewritten. The store appends the whole record rather than a delta,
but the read is identical to any other layer stack: the full
history is preserved, and "current" is a declared interpretation
over it — L1's own two bundle reads, or CoGra's per-surface read
rules
([graph-model.md §3](graph-model.md#3-revision-and-current-state)).
How history is *presented* — edit timelines, current-vs-past
views — is CoGra display logic derived from the bundle, never
separately stored state.

The one one-way transition CoGra applies to a record is **payload
reduction** — CoGra's deletion mechanism (§5). The structural
record is invariant across it.

---

## 3. Layers on overlay nodes

Overlay nodes — CoGra's own graph state
([nodes.md §3](nodes.md#3-overlay-node-types-cogras-graph)) — can
change over time: a Proposal's tally state, a network
parameter, a CollectiveMember's role. These changes add layers to
the **specific property** that changed: instead of appending a
copy of the node with one value different, the store appends just
the changed value — a storage economy, not a different history
model.

### Per-property layering

Each layer carries `(value, timestamp)`; a property's current
value is its top layer, and history is preserved per field,
independent of other fields. Consumers can address a specific past
layer **by timestamp** — "read property X as-of T" returns the
layer on X with the largest timestamp ≤ T. Per-node serialized
writes make timestamps strictly monotonic per node, so a single timestamp
pins the node's full state at that moment — no per-property index
needed. Concrete storage shape in
[data-model.md "Overlay state and layered properties"](../implementation/data-model.md#overlay-state-and-layered-properties).

### What properties belong on overlay nodes

Only what CoGra's machinery **actually reads** — governed
parameters the ranker and backend consume, role state a tally
weighs, membership properties a traversal follows. Display content
(names, descriptions, bodies) lives in Postgres, not on overlay
nodes; the layering rule still applies there, as version rows
(§4).

### Derived caches do not layer

Values derived from other state are rebuilt from the source of
truth, never layered. The source of truth includes history, not
just current state — a cache may be a fold over past events
(`Chat.epoch` is one; see
[chats.md](../instances/chats.md)). Layering a cache would
duplicate history that already lives in the source data.

---

## 4. Layers on Postgres-side display content

Display content — message bodies, post text, profile text —
lives in Postgres (see
[data-model.md](../implementation/data-model.md)). The same
principle in relational form: an edit writes a **new version
row**, not an overwrite. Readers see the current version by
default; past versions stay accessible to anyone who wants the
history.

A parent's gallery is display content like the rest: its
attachment rows are keyed on the version row and follow the
winning version exactly as the text does. A media asset carries
no version rows even so. Its bytes never change — a different crop
is a new asset — and its one mutable field, the description, is
witnessed per record: every act's payload envelope snapshots it,
so what each post published is kept in the records rather than in
rows beside them.

Named carve-outs to append-only exist only on the Postgres side
and only for operational state, not history:

- `user_bookmarks` — per-viewer bookmark list; removing a
  bookmark is a genuine row delete.
- `user_hidden_actors` — per-viewer hide list; unhiding is a
  genuine row delete.
- `chat_read_state` — per-viewer chat-read pointer; UPSERTed in
  place as the user reads further.
- `user_preferences` — per-user settings row, overwritten in
  place; a setting's current value is operational state, not
  history.
- `user_view_log` — per-viewer seen-list; never compacted while the
  account stands, deleted outright when its owner deletes the
  account.

Every entry is operational state private to the viewer.
Additions to this list require a named exception added here.

Implementation specifics (schema, version columns, how queries
pick the current version) belong in
[data-model.md](../implementation/data-model.md). The **rule**
lives here: Postgres display content is append-only too.

---

## 5. Deletion policy

### Redaction vs severance — two different vocabularies

**Invariant:** Redaction and severance describe two different
mechanisms with two different scopes; they are not interchangeable.

- **Redaction** — removal of *content* from a record under the
  authorization paths below. Whole-record, one-way, leaves the
  visible mark described in this section.
- **Severance** — an author netting their own stance bundle toward
  a target to `(0, 0)` by appending counter-records — routing-inert
  for every consumer of the standing projection
  ([graph-model.md §3](graph-model.md#3-revision-and-current-state),
  [feed-ranking.md](feed-ranking.md)). Touches no content; each
  counter-record is itself a priced act.

This section covers redaction only.

### Payload removal — the redaction mechanism

Every L1 record carries a content commitment to an optional payload
— the content bytes, which Layer 1 never reads
([layer1-interface.md §8.4](layer1-interface.md#84-the-act-record-and-payload-carriage)).
Whether a record presents **full** or **reduced** is the observation
of whoever holds its content pair — for the records CoGra carries,
CoGra's carriage. Redaction is **payload removal**: the payload, the
private value beside it — its content nonce — and the content salt
are removed from carriage together, and the record drops to its
reduced projection. Two L1 facts and one rule of CoGra's own fix
the mechanism's shape:

- **Removal erases, never rewrites.** The content commitment is
  binding — no second payload is consistent with it — so a record
  can lose its content but never carry substituted content
  (``post:graph:separable-act-projections``). Redaction granularity
  is therefore **the record**: there is no partial rewrite, no
  per-field marker, no edited-down version.
- **The transition is monotone — CoGra's own rule.** CoGra's
  carriage moves payload state toward reduced only: a record enters
  carriage **full** or **full-empty** (the canonical zero-length
  payload, private value present) and can only drop to **reduced**.
  For the state names CoGra follows the Layer 1 standard
  ``def:graph:act-payload-state``. Redaction is irreversible in
  CoGra's carriage; restoring content means authoring a new record.
  Three things rest on the rule: the irreversible `illegal` removal
  ([moderation.md §1](../instances/moderation.md#1-the-two-classification-paths)),
  the visible mark below, and the erasure promise to users
  ([erasure.md §1](../instances/erasure.md#1-per-content-removal)).
  It binds CoGra's own storage: Layer 1 does not prevent another
  holder that kept a copy of the content pair from serving it.
- **Removal is scoring-neutral.** Later availability of an opening
  changes no L1 closure value — standing, title, weights, and epoch
  replay are the same with or without the content pair
  (``prop:graph:removable-projection-invariance``). Redaction never
  changes what a record *does*; it changes what it *shows*.

**Who removes.** The payload controller of an act is its author —
CoGra follows the Layer 1 standard
``def:graph:act-payload-controller``: a hyper-edge carries one act
payload, owned by its initiating author; there is no per-leg
controller. CoGra runs centralized
append with decentralized carriage, one of the four combinations of
``rem:graph:act-payload-custody-phases``: Layer 1 tracks only the
witness, and the content pair — the payload and its content nonce —
lives in CoGra's carriage with the content salt; the host never
receives it. CoGra as the carriage service also executes removals
under its published policy — the authorization paths below. CoGra
exposes no other removal path.

**The visible mark.** The invariant "never erase silently" is
carried by a pair: the **immutable structural record** the
substrate keeps — author, endpoints, time, witness, all permanent
and public — plus the **monotone reduced-only payload state**
CoGra's carriage records. Anyone can see that a record existed, who authored it,
and that its content was removed and can never be quietly
replaced.

### Postgres and media surfaces

Redaction touches every surface the content lives on, in the same
action:

- The Postgres display row is **tombstoned** — a new version row
  marking the removal, `redaction_reason` set. The tombstone
  itself stays.
- Media assets in blob storage are removed. Their digests remain
  committed in the (now removed) witnessed payload — the envelope
  goes with the whole-record removal, and the surviving witness
  reveals nothing. The public evidence is the reduced payload
  state itself.
- Each redacted original is moved to the
  [retention archive](retention-archive.md) with a per-row legal
  hold; archive content is hard-deleted at hold expiry
  (immediately in cases like content that is illegal to retain at
  all).

Implementation specifics belong in
[data-model.md](../implementation/data-model.md).

### Scope of the invariant

Three surfaces, three rules:

- **Invariant — the shared graph: no record is ever removed.** No API
  path, no act of the operator and no court order deletes a record.
  The only permitted transition is the payload reduction above, and it
  leaves the structural record intact.
- **CoGra's stores: almost nothing is removed.** The overlay is
  append-only layered (§3); the mirror is a rebuildable cache of
  L1 records; Postgres display content is append-only versioned,
  with redaction tombstones that themselves stay. The named
  carve-outs (§4) are limited to per-viewer operational state and
  arrangement rows.
- **Frontends, miners, indexers, and off-graph systems: not
  governed by this invariant.** Whatever they cache, summarize,
  or discard is their concern. The shared graph is the canonical
  record; downstream consumers keep or drop their copies on their
  own contracts.

"Deletion" in CoGra always means payload removal to the reduced
projection plus the Postgres tombstone — nothing else.

### The operating principle

**Invariant:** No silent deletion. Every redaction leaves a
visible record that the change happened — the reduced projection
on the graph side, the tombstone version row on the Postgres
side. A reader can always tell that something was there and was
removed, even when they cannot see the original content.

Community-level mechanisms (severance, down-ranking, social
feedback) handle most bad content without invoking redaction. The
exception exists because append-only alone cannot solve "this
content is still illegal and still findable."

### Authorization paths

This section defines the redaction *mechanism*; the
*authorization* — who decides what gets redacted, by what process
— runs through separate instance docs by scope. Five paths exist
today:

- **Illegal content.** Network-level governance per
  [moderation](../instances/moderation.md): any User can author a
  Proposal classifying a record as `'illegal'`; threshold-cross
  requires the critical-tier mod gate and a community quorum, and
  the verdict is materialized by the moderation system actor. The
  cascade then executes the redaction defined above.
- **Per-content removal.** The author of a record can remove its
  payload — a single record or a whole revision chain — per
  [erasure.md §1](../instances/erasure.md#1-per-content-removal):
  immediate, permanent, always archived under a legal hold first.
- **Account deletion.** A User can request that their whole
  account be removed from public view, per
  [erasure.md §2](../instances/erasure.md#2-account-deletion-two-redaction-levels)
  — identity-level by default, content-level on opt-in.
- **Account deletion by CoGra.** For a rules case or a legal case
  CoGra's operator deletes a frozen account, with every post and
  comment it wrote, per
  [erasure.md §5](../instances/erasure.md#5-the-self-service-triggers).
  The account and every piece removed with it are marked as removed
  by CoGra; a piece that already wears a mark keeps it.
- **Removal of one post or comment by CoGra.** For a rules case or
  a legal case CoGra's operator removes the payload of a single
  post or comment — its whole revision chain — per
  [erasure.md §5](../instances/erasure.md#5-the-self-service-triggers):
  permanent, always archived first. The piece is marked as removed
  by CoGra, unless it already wears a mark.

External pressure (court orders, legal demands) enters as an
ordinary Proposal; the principle, and the two paths the operator
keeps beside it, live in
[governance.md §7 "External demands enter as Proposals"](governance.md#external-demands-enter-as-proposals).
Court-ordered user-anonymization is a separate path planned in
erasure.md, also routed through Proposals.

Disposition of the redacted original (preserve vs. destroy) is
the same mechanism in every path — the
[retention archive](retention-archive.md) — with per-row hold
values set per case.

### Side note on long-term storage

Growth concerns live per store. The shared graph's record growth
is L1's own concern — every record is priced, so volume has a
floor cost. CoGra's overlay layers and Postgres version rows grow
with use, but typical behavior bounds them tightly: properties
change rarely, and the cases with genuine accumulation are
precisely the ones where preserving the full history is the
value. Compaction-friendly approaches that don't break the
no-silent-deletion principle (e.g., a rollup summarizing a window
of past versions while leaving a visible marker) are an
implementation-time decision contingent on real data, not a
design-time one.
