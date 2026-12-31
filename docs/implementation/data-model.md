# Data Model — PostgreSQL · `spec:implementation:data-model`

CoGra runs a single store: this document covers the **PostgreSQL
schema** — the L1 record mirror, the overlay, and CoGra's
authoritative L2 state (display content plus the service tables).
[architecture.md](architecture.md) is the system view;
[graph-db-options.md](graph-db-options.md) records why no graph
database is in the stack.

For the graph model itself (records, families, folds), see
[graph-model.md](../primitive/graph-model.md).

## The Boundary Rule

> What a record **is** lives on L1. What it **shows** lives in
> Postgres. What it **weighs** is recomputed from records, never
> stored.

Within the schema, three kinds of state stay apart
([substrate.md §3](../primitive/substrate.md#3-cogras-stores)):

- **Mirror tables** — L1's truth, cached. May lag, never diverge,
  rebuildable from the published ordered sequence, with the payload
  mark read from CoGra's carriage.
- **Overlay tables** — CoGra's own machinery (Proposal state, the
  parameter carrier, role marks), itself derived from public
  records and published fold rules.
- **L2 tables** — what CoGra alone is authoritative for: display
  content, identity association, accounts and applications, the key-custody
  stores, honor ledgers, personal frontend state.

UUIDs are the join key across CoGra's tables; mirrored L1 records
keep L1's own record keys (see "ID Strategy").

---

## The record mirror

The mirror caches accepted L1 records for traversal and folds. Its
schema is deliberately thin here: **layer1-interface.md §8 owns the
record shape**; the mirror stores what the interface defines and
adds only the payload mark, CoGra's reading of its own carriage.
Conventions:

- **Keying.** A mirrored record is keyed by **L1's own record
  identifier, stored verbatim** — the mirror never re-mints
  identity. Hyper-edge legs are child rows keyed (record, leg).
- **Columns.** The fields consumed by traversal, folds, and
  display resolution: family, author, target(s), the two authored
  parameters, tier metadata, the key of record (landing epoch,
  position — what `≺` and newest-wins folds read), the act time the
  record carries (a recomputable summary of that order, deciding no
  precedence), the host-cached edge-projection maturity `τ_e` (an L1
  by-product; `w̃`'s order-derived ingredient), the payload-marked
  flag (set from carriage — "Act payload carriage"), and the
  payload-witness reference.
- **The replay floor.** Beside the payload witness — the content
  commitment — each record keeps what its published record carries
  so that its signatures and its formation verify from it alone, in
  the record's two members: the act's approval — the approved body
  in its canonical encoding, the dependency commitment, the public
  key the record maps the proposal signature and the approval
  signature to, and the approval witness — and the seal attestation
  beside the act — the signed pre-commitment, the formation edition
  each commitment names, the frame version and the host seal
  ([layer1-interface.md §13.3](../primitive/layer1-interface.md#133-the-replay-floor-and-the-declared-cases),
  "Published Epoch Replay Floor";
  [§8.4](../primitive/layer1-interface.md#84-the-act-record-and-payload-carriage),
  "Act envelope"). Each mirrored epoch keeps the approval form its
  package states, which names the message every witness of the
  epoch verifies over: the act alone, or, for the epochs closed
  before that, the verified act and its host seal (where the
  stand-in differs from the interface document:
  [l1-swap.md §3.2](l1-swap.md#32-the-handshake-the-clients-speak)). No record check
  relates that key to the stated Actor. A record holds all of them
  or none: a record mirrored before the package carried them holds
  none until the next ingestion pass fills it from the published
  sequence, through the seam; a record the sequence does not carry
  stays empty, and the server re-reads the sequence for it only once
  per process. Ingestion verifies none of them.
- **Indexes serve the standing query shapes:** by **author**
  (forward expansion — the feed's hop-by-hop frontier queries —
  and per-author bundle folds), by **target** (fold inputs,
  display resolution), by **(family, target, epoch)** (membership,
  edit, and ballot folds — newest-wins reads, resolved within an
  epoch by position), and by **epoch** (ingestion,
  incremental recompute).
- **An epoch cursor** records the last fully-ingested epoch —
  0, the empty boundary, before the first, since epochs and the
  positions within one are numbered from 1
  ([layer1-interface.md §8.3](../primitive/layer1-interface.md#83-temporal-structure));
  ingestion appends records and advances it
  ([architecture.md "Record ingestion"](architecture.md#record-ingestion-the-mirror-contract)).
- **Per epoch, the asserted boundary timestamp** the package
  publishes (layer1-interface.md, the Host Contract) — when the
  epoch's records landed, the wall-clock instant a record's display
  reads (`Record.landedAt`). The host asserts it; it is checkable only
  for consistency with the published duration bounds. The stand-in
  asserts its own close time.
  An ingested epoch missing its instant is filled by the next
  ingestion pass from the published sequence, through the seam.

The contract is the mirror's whole identity: it may lag L1, it
must never diverge, and it can be rebuilt from the published
ordered sequence at any time, with the payload mark read from
CoGra's carriage — mirror state is never precious, and no backup
of it is meaningful.

---

## Overlay state and layered properties

Overlay tables hold CoGra's own machinery — state with no L1 home,
every row derived from public records plus CoGra's published
rules:

- **Proposal state** — per-Proposal lifecycle and the
  epoch-quantized tally, a cache over the ballot records
  ([proposal.md](../instances/proposal.md)).
- **The network parameter carrier** — the operational mirror of
  the charter's parameter schedule, updated when a finalization
  lands ([network.md §4](../primitive/network.md#4-the-overlay-carrier)).
- **Role marks** — `network_role` per account, a cache of the
  Publisher's role Tags and the class labels.

Where an overlay row and the records could disagree, the records
govern; every overlay table is rebuildable by replaying the folds.

**Layered properties** — the append-only history pattern of
[layers.md](../primitive/layers.md), applied where CoGra owns the
store — take the same storage shape as display-content versioning
below: an entity row plus append-only version rows, ordered by the
landing coordinates of the records that promoted them, and history
is the rows themselves. Governed overlay properties (the parameter
carrier) version this way, so the operational cache preserves the
same auditable history the charter schedule carries on L1 — and
preserves its order, which is L1's and not the host's clock. The
carrier's concrete shape:

```sql
-- The network parameter carrier (network.md §4): append-only
-- version rows per governed parameter; the value in force is the
-- one the last finalization to land published; the genesis seed
-- (the Charter payload's values) is the fold's base case,
-- carrying no coordinates because no record stands behind it.
CREATE TABLE network_parameter_versions (
    parameter    TEXT        NOT NULL,
    value        JSONB       NOT NULL,
    landed_epoch BIGINT,
    position     BIGINT,
    created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    version_id   BIGINT      GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    CHECK (num_nonnulls(landed_epoch, position) IN (0, 2))
);
CREATE INDEX network_parameter_versions_current_idx
    ON network_parameter_versions (parameter,
                                   landed_epoch DESC NULLS LAST,
                                   position     DESC NULLS LAST,
                                   created_at DESC, version_id DESC);
```

---

## The payload envelope

Every content-bearing act's payload is a **Peer Content Envelope**
(PCE v0.1.0, the L1 team's draft spec — the adopted normative
format): one deterministic CBOR map in CDE form wrapped in
self-describe tag 55799 (`D9 D9F7`), an integer keyspace, a
four-axis version vector `[package, body, extension-floor,
extension-ceiling]` at key 0 — CoGra produces `[1,1,1,1]` — a
validated text body at key 1, and an extension map at key 2 whose
keys ≥ 100 belong to guilds. The envelope never carries the node's
type (the L1 act fixes it) and conformance is a binary L2 admission
gate at prepare, never a scoring input. Its serialized length is
bounded by `max_payload_bytes`, which is L1's `M_payload`
(``def:graph:act-payload-projection``).

The reserved range (keys 4–99, PCE §4.2) is read two ways. A payload
CoGra authors — the one a device checks before it signs — carries no
reserved key at any declared version: an unordered key in one's own
proposal is a smuggle. On the read/ingest path (a landing, a
redaction reading a carriage) a reserved key is tolerated only when
the envelope declares an `extension_ver` newer than the reader's
(PCE §6 Xceil): the carriage keeps it byte-exact, nothing renders or
re-authors it, and the reading is marked newer-format. At a version
the reader implements, the key is refused as on the signing path —
malformed, not future.

CoGra's fields ride **guild key 49258** (`0xC06A`) as a nested
integer-keyed map — the guild schema:

| Key | Field | Type |
|---|---|---|
| 0 | schema version (`1`) | uint |
| 1 | node id — the L2 UUID the display row shares with the graph | 16-byte bstr |
| 2 | title | tstr |
| 3 | description | tstr |
| 4 | body | tstr |
| 5 | media manifest — one entry per asset, array position carrying gallery order | array of maps |
| 6 | provenance chain — **reserved** ([platform-guidelines.md §5](../instances/platform-guidelines.md#5-license-and-provenance-obligations) plank 4) | — |
| 7 | display name (profile) | tstr |
| 8 | bio (profile) | tstr |
| 9 | website URL (profile) | tstr |
| 10 | payout address (profile) — **assigned**, arrives with the rail ([ledger.md](ledger.md)) | tstr |
| 11 | avatar (profile) — a one-asset slot | array of maps |
| 12 | **retired** — never reallocated | — |
| 13 | the author's own sensitive mark — `1` when marked, key absent when not | uint |
| 14 | the mark's optional public reason, valid only with key 13 | tstr |

Keys 2–6 and 13–14 ride Publish/Review payloads; keys 7–11 ride the
parallel-Registration profile payload ([user.md §4](../primitive/user.md#4-postgres-side-content),
[substrate.md §9](../primitive/substrate.md#9-node-values-and-updates)).

Key 12 is **retired**, not returned to the unallocated pool: a number
that once meant something is never given a second meaning, so a payload
carrying it is refused rather than read as whatever 12 might mean next.

Keys 13 and 14 carry the author's own sensitive mark and its
optional public reason ([moderation.md §1](../instances/moderation.md)).
A mark is presence, so one state has one encoding and two payloads
cannot disagree about the same unmarked post; a reason without the
mark is refused rather than dropped. Witnessing them is what makes
the veil the author's own statement rather than a note the server
keeps, and what lets a rebuilt mirror restore the mark with the
version it belongs to.

A manifest entry is a nested integer-keyed map: key 0 the
**digest** of the bytes (32-byte bstr, SHA-256), key 1 the
**mime** they are to be read as (tstr), key 2 the **alt text**
describing them (tstr, omitted when there is none), key 3 the
**cover digest** for a video (32-byte bstr, omitted on a still and
on a video shown without a poster), key 4 the **cover-taken** mark
(bool, present only alongside key 3, refused otherwise) recording
that the cover is the system's own first frame rather than one the
author chose — absent means chosen, and the only legal in-band
value is `true` — and key 5 the **upload digest** (32-byte bstr,
SHA-256): the device's own hash of the bytes it sent, after its
metadata strip. That is what a reader needs to render honestly —
which bytes, what type, what the picture is of, which still stands
in for a clip that is not playing, and whether that still was
chosen or taken — and what the author handed over. The cover
is witnessed because it is the face the post wears at rest: an
author signs the face as they sign the body, and an edit that
changes it is a new version saying so. Alt text is witnessed
alongside the body
because it is what a blind reader *reads*; everything a server
measured — aspect ratio, size, duration — stays out, so the
author signs nothing they did not author. Gallery order is the
array position, so no index rides that could disagree with the
order it is stored in. The nested map runs the same reserved-key
discipline the outer envelope runs: an unknown key is refused
rather than ignored.

The two digests are one witness in two halves. Key 0 is the
**rendition digest**, the server's hash of the bytes the asset
serves, so a reader can check what it was shown; key 5 is the
**upload digest**, so the record also says what the author's
device sent. They are equal for an asset stored as it arrived and
differ for a clip the server re-encoded — and since the server
keeps no raw original, key 5 is the only trace of the author's own
bytes a re-encode leaves. Both always ride: a prepare refuses an
entry without key 5. A reader tolerates its absence, because
payloads landed before the key existed carry none. Key 5 names the
upload the entry's media id names — the row a merged or retried
upload resolved *from* — while key 0 names the asset it resolved
*to*. A cover carries no upload digest of its own: it is an
uploaded still, stored as it arrived, so its upload digest is the
rendition digest key 3 already carries.

That refusal is what lets both maps grow additively. A new field
is a new key assigned under schema version 1 — manifest keys 3, 4
and 5 each arrived that way — and every reader refuses a key above
the highest it knows, so a reader older than a field refuses the
payload rather than dropping the field and rendering an asset it
did not fully understand.

Key 11 carries the profile's avatar — its one image — as that same
per-asset map, one deep: the same reader renders a gallery and
an avatar, and an avatar's alt text is witnessed like any other
picture's. A profile payload is a delta, so the slot is
three-valued and each state has exactly one encoding: absent
leaves the slot alone, `[]` clears it, `[asset]` sets it. The
content family's manifest refuses an in-band empty for the
opposite reason — a content act carries the complete content
state, so "no gallery" is the absent key and there is no third
state to distinguish.
For a profile payload, key 1 carries the actor's UUID — the key
`actor_profile_versions` shares with the graph's Profile node.
The admission Registration keeps its interim pre-PCE payload
(`[1, handle]` — crates/api `onboarding.rs`): update records are
read individually, never through the chain root, so the anchoring
record's payload format constrains nothing.

The rules: CoGra sets the PCE body (key 1) to `""` — everything
CoGra renders lives in the guild map. A content act — genesis or
edit — **carries the complete content state**: absent and
present-and-empty both render as nothing, because the winning
payload is the whole value
([post.md §4](../instances/post.md#4-editing)). A profile update
carries only the changed fields — absent means untouched,
present-and-empty means cleared
([user.md §4](../primitive/user.md#4-postgres-side-content)).
License qualifiers never ride the envelope: they are structural
fields of the record (public protocol references,
[layer1-interface.md §8.2](../primitive/layer1-interface.md)),
published as the canonical string `a=<degree>;o=<degree>` in the
record's license field, so they survive every payload state. A
degree is a decimal on `[0, 1]` at three-decimal resolution with
trailing zeros trimmed — `a=0;o=0.5` — so the string is one
rendering per point and round-trips exactly. The display rows
cache it; the record is what binds.
Because the L1 payload witness covers the envelope bytes and the
envelope carries the node UUID, the witness is proof of the display
row's binding to its minted node. The spec's §3 text pipeline
(Unicode validation for non-empty PCE bodies) is deliberately not
implemented while the body stays `""`; adopting non-empty bodies
later is a producer-side additive change.

## Act payload carriage

Carriage is the payload bytes' permanent home; Layer 1 keeps the
witness ([layers.md §5](../primitive/layers.md#5-deletion-policy)).
The content commitment is invariant across custody phases and only
carriage migrates
([layer1-interface.md](../primitive/layer1-interface.md), "Custody
across phases"). CoGra runs **centralized append, decentralized
carriage**: the stand-in host operates append, and CoGra's API is
the carrier of the **content pair** — the payload and its content
nonce — of every act it relays. The host never receives the pair
([layer1-interface.md §8.2](../primitive/layer1-interface.md#82-the-write-dependencies-and-the-admission-handshake),
"Verified act"). The API forms the content pre-digest from the
staged payload and the device's content nonce and submits it, as an
opaque value, with the structural body, the dependency list, the
dependency nonce, the pre-commitment and the pre-signature. The host
recomputes the pre-commitment from them and forms the content
commitment over that pre-digest and a salt it draws, so nothing it
verifies, commits to or seals depends on the payload.

The host's acceptance is independent of the pair ("Verified act"),
and the courtesy handshake places the pair's checks with whoever
carries it
([layer1-interface.md §8.2](../primitive/layer1-interface.md#82-the-write-dependencies-and-the-admission-handshake),
"Courtesy Handshake"), so they are the API's **carriage checks**, run
before anything reaches the host
(`relay::check_carriage`, then `staged::record_pre_signed`): the
content nonce and the dependency nonce are each 32 bytes
(`crypto::SALT_LEN`), the content nonce differs from the dependency
nonce, the payload is within M_payload, and the content nonce is not
one its author already used for another act. A failure refuses the
write as `BAD_INPUT`: the pre-commitment is not recorded and
nothing is relayed. The
stand-in applies no nonce policy of its own. Non-reuse is held in
`content_nonce_digests`: SHA-256 over a tag, the author's address
and the nonce, reserved for the act it was first used for, so the
same act re-submitting it is a retry, not a reuse. The digest
outlives the reduction that removes the nonce itself. It is one-way,
and the pre-commitment is formed over the nonce, not its digest, so
it confirms no payload:

```sql
CREATE TABLE content_nonce_digests (
    digest     BYTEA       PRIMARY KEY CHECK (length(digest) = 32),
    act_id     TEXT        NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
```

The host's act row (`l1_acts`) holds neither member of the pair, nor
the content pre-digest. It keeps the dependency nonce with the
dependency list and the dependency salt for the row's life — the
dependency opening an ordering fraud proof reads. It holds the
content salt from the seal until acceptance and then nulls it. CoGra
holds the content salt from the seal on.

Ingestion promotes the content pair and the content salt from the
staged row into `act_payloads`, keyed by the L1 act identifier
verbatim, in the same transaction that inserts the epoch's records
(`content::promote_staged_carriage`, `mirror::ingest_epoch`). It
reads the staged rows `FOR SHARE`, so a redaction of the same act
is ordered before or after the promotion, and its reduction stands. Every
landed non-empty payload is promoted, the admission Registration's
handle included, so the staged row is never a payload's last home.
A genesis act has no staged row. The genesis bootstrap draws both
nonces and keeps them in `genesis_handshake_nonces` before it asks
for the seal, so a run interrupted after the seal recovers its
approval from the custodied key and the kept nonces. It writes each
non-empty genesis payload's carriage the moment the seal returns
its salt, and the content nonce leaves `genesis_handshake_nonces`
in the same transaction: the nonce has one home at a time. An empty
payload has no carriage row, and its content nonce, which conceals
nothing, stays there:

```sql
CREATE TABLE genesis_handshake_nonces (
    act_id           TEXT        PRIMARY KEY,
    content_nonce    BYTEA,
    dependency_nonce BYTEA       NOT NULL,
    created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE act_payloads (
    act_id        TEXT        PRIMARY KEY,  -- L1 act identifier, verbatim
    payload       BYTEA,                    -- the envelope bytes; NULL once reduced
    content_nonce BYTEA,                    -- the pair's nonce; NULL with the payload
    content_salt  BYTEA,                    -- the host-drawn salt; NULL with the payload
    payload_state TEXT        NOT NULL DEFAULT 'full'
        CHECK (payload_state IN ('full', 'reduced')),
    reduced_at    TIMESTAMPTZ,              -- the reduction's moment
    created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT act_payloads_pair_goes_together
        CHECK ((payload IS NULL) = (content_salt IS NULL)
               AND (payload IS NULL) = (content_nonce IS NULL)),
    CONSTRAINT act_payloads_full_is_not_empty
        CHECK (payload IS NULL OR length(payload) > 0),
    CONSTRAINT act_payloads_bytes_absent_iff_reduced
        CHECK ((payload IS NULL) = (payload_state = 'reduced')),
    CONSTRAINT act_payloads_reduced_at_iff_reduced
        CHECK ((reduced_at IS NULL) = (payload_state = 'full'))
);
```

A full row, with the record's pre-commitment, opens the record's
published witness: the payload and the content nonce reproduce the
content pre-digest, and the salt with it opens the content
commitment over the act identifier and the pre-commitment. `payload_state` moves
toward `'reduced'` only. A reduction sets `payload`,
`content_nonce` and `content_salt` to NULL in one statement and
stamps `reduced_at`; the row itself is never deleted. NULL is never
the zero-length string: zero bytes is the canonical empty payload
(`crates/common/src/l1/handshake.rs`), so an emptied row would
claim the act carried nothing. A full-empty payload (an act with no
bytes) has no carriage row. A promotion over a reduced row keeps it
reduced.

**The payload mark** is CoGra's, derived from its own carriage: a
record is payload-marked exactly when its act has a carriage row,
full or reduced. Ingestion reads the mark from the carriage it has
just promoted (`EXISTS` over `act_payloads`), so a record is marked
from its first read. A carriage row written after the record landed
marks it in the same transaction (`content::mark_carried`), so a
mirror rebuild reads the mark the live mirror holds. A redaction of
an act that has been sealed but has not landed records its carriage
row `reduced` ("Redacting an act"), so the record lands reduced and
marked, with no display row built. An act whose approval was sent
and whose write the GC reaped before its record landed has its full
carriage row from the reap ("Staged writes"), so it too is marked
from its first read. An act
whose payload CoGra does not carry reads unmarked: an act sealed on
the stand-in directly (the `l1-dev` CLI), and a CoGra actor's act
written through another
Layer 2 ([open-questions.md Q63](../open-questions.md#q63--the-payload-mark-of-an-act-cogra-does-not-carry)).

### Redacting an act

A redaction of one act (the erasure engines decide which acts;
`crates/api/src/redaction.rs` does each one) is **one transaction**:

1. **Promote first.** If the act landed but its carriage row is
   missing, the landed staged row's content pair is promoted before
   anything is reaped, so nothing is erased without an archive unit.
2. **Archive** the unit (below) — from the carriage while it is full,
   else from a sealed staged copy of an act that has not landed. A
   copy never sealed has no witness. When the author removes, or the
   holder deletes the account, it is reaped with no unit. When CoGra
   removes, a copy that carries its author's first signature is
   archived as an **unsealed unit** (below), whether it is on its way
   to the stand-in, was handed back or has expired. A draft its author
   never signed was never on screen and is reaped with no unit. Bytes
   that are neither and have no witness fail CoGra's removal, which
   keeps them and is tried again at the executor's next tick. Until
   that removal is finished, the staged-write cleanup deletes no act
   of its piece or account.
3. **Reduce** the carriage row: `payload`, `content_nonce` and
   `content_salt` to NULL. An act carried so far only in its sealed
   staged copy gets its carriage row recorded `reduced` here, so a
   record landing later reads marked and reduced from its first read.
4. **Reap** the staged row: `payload`, `content_salt` and
   `content_nonce` to NULL. The content nonce goes with them, because
   with the public pre-commitment it confirms a guessed payload. The
   dependency nonce stays with the rest of the pre-commitment leg: it
   was disclosed to the host with the dependency list and opens no
   content. The content nonce's digest stays in
   `content_nonce_digests`, so the nonce is still refused. A
   full-empty payload is not reaped: its content nonce conceals
   nothing, and its record lands with no carriage row, unmarked.
5. **Hold** each asset the envelope names whose last live placement
   is now gone.

Because all five commit together, no committed state holds an
archive unit without its reduction or a reduction without its unit.
Once the transaction commits, the stand-in's content salt — held
only by an act that never reached acceptance — is dropped across the
seam (`L1Boundary::drop_carriage`); the host keeps the act's
dependency opening. A crash between the two leaves that residue for
the retry, and every step is idempotent. A
carried act is never redacted: it never reached Layer 1 or a
reader, and is deleted with its account.

An engine that writes more for the same act — per-content
removal's display tombstones ("Display-content versioning") — writes
it in the same transaction, between the reap and the hold, so the
hold sees the tombstones and no committed state shows a reduced
act's words. Every read the redaction makes runs on that
transaction's own connection, so an act holds one pooled connection,
never a second one while the first waits.

### The retention archive

The store a redacted act's content outlives its carriage in
([retention-archive.md](../primitive/retention-archive.md)):

```sql
CREATE TABLE retention_archive (
    id               UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
    original_id      TEXT        NOT NULL,
    original_type    TEXT        NOT NULL,
    original_data    JSONB       NOT NULL,   -- schema-on-read
    redaction_reason TEXT        NOT NULL,
    redacted_by      TEXT        NOT NULL,
    redacted_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    legal_hold_until TIMESTAMPTZ,            -- NULL: held until a manual act
    UNIQUE (original_id, original_type, redacted_by)
);

-- The media a unit references; the foreign key keeps every asset a
-- held unit names from being deleted.
CREATE TABLE retention_archive_media (
    archive_id UUID NOT NULL REFERENCES retention_archive(id) ON DELETE CASCADE,
    media_id   UUID NOT NULL REFERENCES media_attachments(id),
    PRIMARY KEY (archive_id, media_id)
);
CREATE INDEX retention_archive_media_media_idx ON retention_archive_media (media_id);
```

A graph-side redaction writes one row per act, `original_type =
'act_payload'` and `original_id` the act identifier. Its
`original_data` is the **unit**, bytes hex-encoded:

```json
{
  "unit": 2,
  "act_id": "act:<author>:<seq>:<family>",
  "envelope": "<the full payload>",
  "content_nonce": "<hex>",
  "content_salt": "<hex>",
  "witness": "<the content commitment>",
  "media": [
    { "role": "asset", "rendition_digest": "<R>", "upload_digest": "<U>",
      "media_id": "<uuid>", "storage_key": "<object key>" },
    { "role": "cover", "rendition_digest": "<R>", "upload_digest": null,
      "media_id": "<uuid>", "storage_key": "<object key>" }
  ]
}
```

The unit re-verifies against the public record on its own: the
envelope and the content nonce reproduce the content pre-digest, the
salt with it opens the content commitment over the act identifier
and the record's pre-commitment, and each media entry names the
bytes by both manifest digests.

An act CoGra removed before the stand-in sealed it is a second kind,
`original_type = 'unsealed_act_payload'`, with its own format number:

```json
{
  "unit": 1,
  "act_id": "act:<author>:<seq>:<family>",
  "envelope": "<the full payload>",
  "proposal": "<the wire encoding of the proposal: body, payload, dependencies>",
  "author_pubkey": "<hex>",
  "content_nonce": "<hex>",
  "dependency_nonce": "<hex>",
  "pre_signature": "<hex>",
  "pre_signed_at": "<the authoring instant>",
  "found_in": "<sealing | awaiting_pre_sign | expired>",
  "signature_check": "<valid | invalid | uncheckable>",
  "media": []
}
```

It has no witness and no salt, and no public record names the act. The
proposal and both nonces reproduce the pre-commitment, and the
signature is checked over it under the author's key.
`signature_check` is what that check gave at the removal: `invalid`
when the signature does not verify, `uncheckable` when the key does not
parse or is not the author's. The words are on screen before the
stand-in makes that check, so an unsealed copy can hold a signature
nobody had verified. `media` is the same list as above.

A unit **references** media; it never copies blob
bytes. One asset can sit in several placements, so it is held
(`media_attachments.held_at`) only when its **last** live placement
is redacted, and until then it keeps serving the others. A live
placement is the orphan sweep's placement set, where a post,
comment or profile version stops counting once it is tombstoned or
its act's carriage is reduced (the SQL function
`media_live_placed`).

The MVP runs no hard-delete job: `legal_hold_until` is NULL and a
unit is held until a manual operator act. That act deletes the row
and its references in one transaction, together with exactly the
objects no other held unit references and no live placement shows
(`retention::hard_delete_unit`). The orphan sweep never takes a
held asset or one a unit references.

### Media areas

Where an asset's bytes physically sit is its **area**
(`media_attachments.area`), one of three stores of the media
service:

- **live** — the bucket every `MediaAttachment.url` is minted into,
  world-readable by design. Every piece of content carries a
  license, and the license is the evidence against misuse, not an
  access control.
- **held** — the operator-only bucket a deleted asset's bytes leave
  the live one for: no anonymous policy and no serving route, reached
  by the operator from the host alone. Once deleted, the bytes are
  out of every reader's reach — no old link, no guessed key, no
  crawl reaches them.
- **carried** — the non-public bucket an applicant's carried media
  waits in for the whole application-to-admission window, served to
  its author alone. At the landing the bytes move to the live
  bucket, and the move is confirmed good **before** the carried
  batch signs: a failed move refuses the sign, retryably, so a post
  never lands naming bytes nobody can fetch.

Every move is the same verified copy: the bytes are written to the
destination, read back, and hashed against the rendition digest R
the record witnesses; only then does the row's area change. A copy
that does not verify is deleted and the asset stays where it was.
Each move is retryable and resumes from wherever a crash left it,
since a destination already holding R counts as moved.

The **held move** follows the hold, after the redaction commits —
a blob write and a Postgres commit are not one transaction. Under
the asset's row lock it re-checks that no live placement shows the
asset (`media_live_placed`), because the hold can go stale between
the redaction and the move; it deletes the live copy before the row
reads `held`, so no committed state says held while a public copy
remains. A move that fails leaves the asset held in the live area,
and the media reaper's every tick retries it. The manual hard
delete names each released object's area, which is where the
operator act deletes it from.

The **carried move** is `media::areas::publish_carried`, and the
carried batch's sign gate reads
`media::areas::carried_media_published`: true exactly when every
asset the carried write names resolves to a ready asset of its
author's whose bytes are live. A name that resolves to no asset
fails closed. The gate runs at the seal leg (`submitProposals`,
`relay::gate_carried_media`): before a released carried write
records its pre-commitment, the submit runs the move and reads the
predicate back, and anything short of true refuses as
`CARRIED_MEDIA_UNPUBLISHED`, a refusal the clients do not treat as
terminal, so they keep the handshake material and re-send. A write
naming no media passes at once. The orphan sweep takes only
live-area assets: carried media has no placement until its landing
writes one.

## Staged writes

The write path stages before it lands
([architecture.md "The write path"](architecture.md#the-write-path)):
a staged act — the canonical proposal, joined by the device's
pre-commitment and the host-sealed verified act as the handshake
advances — is one `staged_writes` row from **prepare** until
**confirm**. Staged payload bytes and both nonces ride the row;
ingestion copies the content pair and its salt into `act_payloads`,
which owns permanent payload storage ("Act payload carriage"). A content write's or profile update's display
rows appear earlier, at the pre-commitment signature, carrying a
pending mark ("Content nodes" below); promotion on confirm drops that mark and drives the
flows built on landing (an applicant's Registration and a
vouch-Opinion both confirming flip their account to member —
[auth.md](auth.md)). The landed mark commits with the epoch's mirror write.
A landed write whose promotion did not complete
— it failed, or the pass ended before it — is promoted by the next
ingestion pass, whether its display rows are still pending or, for a
write that landed with them already gone, missing. Staged state
is L2-operational: it is exempt from append-only history, and a
write the host can no longer order leaves no trace once reaped —
nothing existed on the graph.

Collection is two phases, and they cut different things. **Expiry**
takes the write's pending display rows with it, in the same
transaction: the content leaves every reader's view at once. The
row and its payload stay, invisible, until the **reap** — so a
record that lands between the two still promotes, rebuilding the
display rows under its real landing order.

An author's **withdrawal** is an expiry they order (`withdrawActs`): of
their own plain stance records (an Opinion or Affinity with no payload,
not carried), while the row holds no trace of an approval. It takes all
the named writes or none, under their row locks, and stamps
`withdrawn_at`. Dependents expire with them in the same transaction, and
the reap follows as for any expired write.

The host can still hold an approved act and order it later (its
author cannot pay yet, or a dependency is missing) — an approved act
has no expiry at the host — so **expiry never takes a write whose
approval was sent**: accepted by the host, or sent with no refusal
back — except when a dependency it declares is dead (expired with no
approval sent or accepted, or expired behind such a dependency in
turn): the host can never order it then. The
relay records each send on the row
(`approval_sends_open`) in a committed write before it calls the
host, and only while the write is `awaiting_approval` or `relaying`,
so a write expired first is never sent; the host's answer settles
it — acceptance stamps `approved_at`, and a definite refusal (the
witness does not verify, the act is unknown, or its formation or
identifier is refused) takes the send back. A transport failure, a
timeout or a crash leaves the send standing, and the write is served
as `APPROVAL_UNCONFIRMED` while its state column still reads
`awaiting_approval` (api-spec.md "The write flow"), its content
pending, until the act lands or the same approval sent again is
answered. An accepted write reads `relaying` until it lands. The
acceptance and the move to `relaying` are one transaction. A held
admission approval is sent, and marked, only when its release calls
the host; a hold the host refuses for good is released, and its
write is then collected like any other.

The server sends the same approval again itself. The statement that
marks a send also stores its approval signature
(`sent_approval_signature`) — only one that verifies over the act,
checked as the host checks it — so no crash leaves a send without
the bytes to repeat it; a held approval leaves its hold for this
column at its send. Every ingestion pass puts each write holding
approval bytes to one **stop rule** (`relay::resend_stop`): the host
accepted (the re-send's answer, or `approved_at`), the host
definitely refused (the re-send's answer, or no send left open), the
act landed, or the write expired or was kept. A redaction's reap is no
stop — the one a member's account deletion runs included: the re-send
reads only the act identifier and the stored bytes, and a reduced act
lands reduced ("Redacting an act"). A stopped write's bytes are deleted, held or sent. Any other write
whose back-off has run out is sent the same witness again, and the
answer is recorded as a device's relay records it. The back-off is
per write and lives in the row (`approval_resend_at`,
`approval_resend_delay_secs`): it starts at the pass interval and
doubles to a five-minute cap, so a restart keeps it and an
unreachable host is not asked every pass. A pass claims a due
re-send by committing its next delay under the row version it read,
so two passes never send one write at once. The rule has no time
bound of its own: the bytes stay until it stops.

The reap **keeps the row** of an expired write that holds such an
approval all the same, unless its act carries an empty payload. A kept row (`kept_at`) is the act's structure. A non-empty payload
it still holds **stays in custody**: in the reap's own transaction
its content pair and salt move into `act_payloads`. A record landing
after that reads marked and whole and promotes from the row and the
carriage row; an act that never lands leaves a carriage row that a
redaction reduces like any other. A write a redaction reaped before
the reap is kept the same way, its carriage row already reduced, so
its late record promotes reduced, as a redacted act's landing does.
Every other expired row is deleted, unless an unfinished removal by
CoGra still waits for it ("Redacting an act") — a write never sealed,
sealed but never sent, a held approval never relayed, an approved empty
payload — and a record landing after its deletion has no staged row
left to promote from; it stays in the mirror, unpromoted, and the
failure is logged. An approved empty payload is deleted even while a
send of it is open, and loses nothing by it: a write whose approval
left expires only behind a dead dependency, which the host can never
order, and its expiry is already a stop of the re-send.

```sql
CREATE TABLE staged_writes (
    id             UUID        PRIMARY KEY,
    -- The staging actor. An applicant's staged Registration
    -- stages under their own actor row like any other write —
    -- the account exists from registration (auth.md).
    actor_id       UUID        NOT NULL REFERENCES actors(id),

    -- The canonical proposal, stored losslessly: prepare's exact
    -- proposal is what the device signs and the relay submits.
    act_id           TEXT             NOT NULL UNIQUE,
    author           TEXT             NOT NULL,
    seq              BIGINT           NOT NULL,
    family           TEXT             NOT NULL,
    middle           TEXT,
    target           TEXT             NOT NULL,
    p_d              DOUBLE PRECISION NOT NULL,
    p_i              DOUBLE PRECISION NOT NULL,
    settlement_ref   TEXT,
    license          TEXT,
    asserted_parents TEXT[]           NOT NULL DEFAULT '{}',
    deps             TEXT[]           NOT NULL DEFAULT '{}',
    -- NULL only once a redaction reaped it ("Redacting an act"),
    -- with the content salt and the content nonce, at
    -- payload_reaped_at; or once the GC moved the pair into
    -- act_payloads, at payload_custodied_at.
    payload          BYTEA,
    payload_reaped_at TIMESTAMPTZ,
    payload_custodied_at TIMESTAMPTZ,
    -- When the GC kept the row as the act's structure: custodied,
    -- or reaped by a redaction, with its approval sent.
    kept_at          TIMESTAMPTZ,

    state          TEXT        NOT NULL DEFAULT 'awaiting_pre_sign'
        CHECK (state IN ('carried', 'awaiting_pre_sign', 'sealing',
                         'awaiting_approval', 'relaying', 'landed',
                         'expired')),
    -- Staged as an act carried with an application (auth.md
    -- "Application"): held in 'carried' until the landing merges the
    -- admission Registration and the winning vouch into deps, keeping
    -- the list in canonical order (sorted, duplicate-free), and moves it
    -- to 'awaiting_pre_sign'; the flag stays, marking the batch the
    -- device signs without a prompt.
    carried        BOOLEAN     NOT NULL DEFAULT FALSE,

    -- The device's pre-commitment leg, then the host-sealed
    -- verified act, stored as the relay legs return them. The
    -- content nonce is never sent to the host; the dependency nonce
    -- is disclosed to it with the dependency list.
    author_pubkey    BYTEA,
    content_nonce    BYTEA,
    dependency_nonce BYTEA,
    pre_signature    BYTEA,
    content_salt        BYTEA,
    deps_salt           BYTEA,
    content_commitment  BYTEA,
    deps_commitment     BYTEA,
    host_seal           BYTEA,
    -- Sealed before the approval covered the act alone: the host
    -- takes an approval over the verified act and its seal for such
    -- an act too, and the relay checks a witness it holds by the
    -- same rule (common::l1::handshake::approval_form_of).
    sealed_before_switch BOOLEAN NOT NULL DEFAULT FALSE,

    -- The approval witness of an admission Registration whose
    -- funding has not settled: held here, with the write in
    -- 'relaying', until the ingestion pass relays it (auth.md
    -- "Approval and landing"); its send moves it into
    -- sent_approval_signature.
    held_approval_signature BYTEA,
    -- When the host accepted the approval witness; kept through
    -- expiry, which overwrites the state, for the reap to read.
    approved_at    TIMESTAMPTZ,
    -- Approval relays sent whose outcome is not known: raised before
    -- the host is called, lowered by its answer, left raised by a
    -- crash or a transport failure. A count, so one send's refusal
    -- never takes back another send still in flight.
    approval_sends_open INTEGER NOT NULL DEFAULT 0,
    -- The approval signature of the sends whose outcome the server
    -- has not settled, stored by the statement that marks a send, and
    -- the re-send's back-off: the next attempt and the delay it
    -- advances by. Deleted together at the stop rule.
    sent_approval_signature    BYTEA,
    approval_resend_at         TIMESTAMPTZ,
    approval_resend_delay_secs INTEGER,

    -- The display rows this write owns while pending: node_id is the
    -- L2 UUID the payload envelope carries, recorded at prepare;
    -- pre_signed_at is the authoring instant the content dates from.
    node_id        UUID,
    pre_signed_at  TIMESTAMPTZ,

    prepared_epoch BIGINT      NOT NULL,
    expired_epoch  BIGINT,
    -- When the author withdrew the write; NULL when it is live or
    -- ended any other way.
    withdrawn_at   TIMESTAMPTZ,
    created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT staged_writes_payload_absent_iff_reaped_or_custodied
        CHECK ((payload IS NULL) = (payload_reaped_at IS NOT NULL OR payload_custodied_at IS NOT NULL)),
    CONSTRAINT staged_writes_reaped_or_custodied_not_both
        CHECK (payload_reaped_at IS NULL OR payload_custodied_at IS NULL),
    CONSTRAINT staged_writes_custodied_is_kept
        CHECK (payload_custodied_at IS NULL OR kept_at IS NOT NULL),
    -- A kept row holds no payload and no host seal, keeps the
    -- content commitment, and holds the dependency opening whole (a
    -- row custodied before the opening was kept holds none of it).
    CONSTRAINT staged_writes_kept_structure
        CHECK (kept_at IS NULL
               OR (state IN ('expired', 'landed')
                   AND payload IS NULL
                   AND host_seal IS NULL
                   AND content_commitment IS NOT NULL
                   AND (dependency_nonce IS NULL) = (deps_salt IS NULL)
                   AND (deps_salt IS NULL) = (deps_commitment IS NULL))),
    CONSTRAINT staged_writes_approval_sends_not_negative
        CHECK (approval_sends_open >= 0),
    CONSTRAINT staged_writes_approval_resend_whole
        CHECK ((sent_approval_signature IS NULL) = (approval_resend_at IS NULL)
               AND (approval_resend_at IS NULL) = (approval_resend_delay_secs IS NULL)),
    CONSTRAINT staged_writes_approval_resend_delay_positive
        CHECK (approval_resend_delay_secs > 0),
    CONSTRAINT staged_writes_reaped_conceals
        CHECK (payload IS NOT NULL OR (content_nonce IS NULL AND content_salt IS NULL)),
    CONSTRAINT staged_writes_carried_never_reaped
        CHECK (payload IS NOT NULL OR state <> 'carried'),
    CONSTRAINT staged_writes_pre_signed_leg_whole
        CHECK ((author_pubkey IS NULL) = (dependency_nonce IS NULL)
               AND (author_pubkey IS NULL) = (pre_signature IS NULL)
               AND (payload IS NULL OR (author_pubkey IS NULL) = (content_nonce IS NULL))),
    CONSTRAINT staged_writes_epochs_from_boundary
        CHECK (prepared_epoch >= 0 AND expired_epoch >= 0)
);
```

Lifecycle rules, driven off the ingestion pass:

- **Promotion matches by act identifier.** Every epoch's ingestion
  marks the staged writes whose records landed, in the transaction
  that writes the epoch to the mirror and moves the cursor, so no
  act stands as both in flight and landed. A read that takes the
  mirror and the staged rows in two statements can miss an act whose
  epoch commits between them. Every pass also marks any other staged
  write whose act the mirror holds, whatever its epoch. The mirror
  governs: a record landing after its staged write expired still
  promotes, and one landing after a redaction reaped its payload lands
  reduced, before the reap or past it.
- **GC is two-phase and epoch-denominated.** A write that has not
  landed within `STAGED_WRITE_GC_EPOCHS` epochs of its
  preparation ([development.md](development.md)) is **expired** —
  its pending display rows dropped, state observable, so a device
  polling a lost handshake sees the terminal state rather than a
  vanished id — unless its approval was sent: that write waits for
  its landing or the host's answer, and expires only when a
  dependency it declares is dead. One further window later an
  expired row is reaped: one whose approval was sent keeps the act's structure — the body, the
  dependency list, the actor, node and authoring instant a landing
  builds display rows from, the content commitment a redaction
  archives under while no record has landed, and the dependency
  opening an ordering fraud proof reads (the dependency nonce and
  the dependency salt, against the dependency commitment) with the
  rest of the pre-commitment leg, as a landed or redaction-reaped
  row keeps it — and drops the host seal. Its non-empty payload
  moves into carriage with the content nonce and salt. Every other
  row is deleted. A kept row is no longer listed to its author or
  signable.
- **A write behind a dead dependency expires with it.** When a
  write declares a dependency that expired before any approval of
  it was sent, it expires in the same pass, whatever its own
  window: the relay approves no expired write, so the dependency
  can never be ordered, and neither can anything ordered behind it.
- **A redaction reaps every copy.** A landed row keeps the bytes
  its carriage was promoted from, so a redaction reaps it too
  ("Redacting an act"). A reaped row is no longer listed to its
  author or signable; only its landing still reads it. A lost host seal
  (a relay crash between seal and store) expires the write
  immediately: the salts cannot be re-fetched, so no approval can
  ever be produced — the device re-prepares under a fresh
  sequence value.
- **A carried act waits for the landing.** An applicant's once-each
  post, Opinion and Affinity stay `carried` — author-only, never
  collected — until the account lands; the landing releases them as
  one batch whose GC window starts then. No client stages one
  ([auth.md](auth.md) "Application").
- **An admission Registration's approval waits for its funding.**
  While the address's admission burn has not settled, the approval
  witness is held on the row and the write reads `relaying`; every
  ingestion pass relays the held witnesses whose funding has
  settled.

The author-local act sequence `s_q`
([layer1-interface.md §8.1](../primitive/layer1-interface.md#8-kernel-data-model-authored-acts-projections-and-the-graph))
is allocated at prepare from one counter per L1 author atom —
serving users, applicants, and system actors alike — caught up
against the mirror on every allocation so acts landed outside the
prepare path can never cause identifier reuse:

```sql
CREATE TABLE author_seq_counters (
    author   TEXT   PRIMARY KEY,
    next_seq BIGINT NOT NULL
);
```

The allocation holds the author's counter row until the staging
transaction ends, and an edit's or profile update's in-flight check
runs on that transaction after it: a second prepare by the author
reads the first one's staged write, so concurrent prepares never
stage two edits on one chain head
([api-spec.md "Content authoring"](api-spec.md#content-authoring)).

---

## PostgreSQL Schema

The sections below are the **L2 side** of the store: display
content and the service tables. Display tables know nothing about
records, weights, or ranking — each answers the question: "given a
UUID, what do I render on screen?"

### Display-content versioning

Display content is append-only
([layers.md](../primitive/layers.md)): edits never overwrite. The
schema encodes this as a split per content kind:

- An **entity table** (`posts`, `comments`, …) holds one immutable
  row per node — the UUID shared with the graph, the immutable
  reference columns (`author_id`, containment caches), and
  `created_at`. This row is what foreign keys reference.
- A **versions table** (`post_versions`, …) holds the mutable
  display fields as append-only rows, each keyed by its own
  `version_id` and ordered by the **landing coordinates of the
  record that promoted it** — its key of record `(landed_epoch,
  position)`, the same pair the entity rows carry. The
  **current** value is the version whose record landed last; the
  entity's `updated_at` is derived as that version's `created_at` —
  no stored column.

A **redaction tombstone** marks a version row: its
`redaction_reason` is non-null, its content fields are empty, and
the prior values move to the retention archive
([retention-archive.md](../primitive/retention-archive.md),
[erasure.md](../instances/erasure.md)). A removal tombstones in
two motions, both in the transaction that reduces the act:

- **Every version row of a removed act is blanked in place** —
  content, title, description and the sensitive mark emptied, the
  description of each of its pictures emptied on the junction rows,
  the reason set. The row keeps its landing coordinates and its pending
  mark, so a record that lands after the removal finds its own row
  and lands onto one that shows nothing.
- **The head act appends one tombstone row** whose `created_at` is
  the removed-at instant — the mark's moment, which no blanked row
  can carry. It copies the head version's landing coordinates, so
  over a landed head it is the current version, with an empty
  gallery.

A node is removed when its current version is tombstoned. Its
`updated_at` stays the instant of the newest version before the
head tombstone: a removal is no edit. A deleted account is marked the
same way ([erasure.md §2](../instances/erasure.md#2-account-deletion-two-redaction-levels)):
its profile rows are blanked, and the deletion's last transaction
appends the tombstone whose reason and instant are the account's mark,
and redacts the handle. The rows, their junction rows
and the asset rows all stay; no row is deleted. An author's
own sensitive mark is part of the content state and rides the
version row; a *moderator's* per-field flags and the verdict
vocabulary are operational metadata rows, and the
substrate-visible verdict is the Tag record
([moderation.md](../instances/moderation.md)).

Current-version reads order
`landed_epoch DESC NULLS LAST, position DESC NULLS LAST,
created_at DESC, version_id DESC`
and take the first row per entity, served by the table's
current-version index. `created_at` is display metadata: it decides
only between rows the graph never ordered — a genesis or
registration seed, which precedes every record. A version whose
record has not landed sorts above every landed one, because a
prepared record is its author's content from the moment they sign
it ([substrate.md §6](../primitive/substrate.md)) and it has no
place in the order yet.

### Foundation

`media_attachments` is referenced by the actor profiles (avatars)
and several content tables (chat images, post galleries via
junctions, etc.), so it is defined first. The asset row never
points at a parent — see "Why parents point at attachments" below.

```sql
-- Media attachments: asset metadata only (digest, storage key, mime,
-- size, display options, uploader). Parents (posts, comments,
-- chat messages, items, actor profiles, chats) point at attachments via
-- either a junction table (1:N) or a direct FK column (1:1). The asset
-- row never points at a parent — see "Why parents point at attachments"
-- below.
--
-- An asset row is immutable once it is ready: a re-crop is a new asset
-- (new bytes, new digest). Before that it is `processing` — a video
-- outside the served target, waiting for the ingest worker to re-encode
-- it — and the worker is the only update surface: it settles the row
-- `ready`, pointing it at the rendition's digest, key and size, or
-- `failed` with a reason, exactly once. Prepare refuses anything but a
-- ready asset, so the one moment a digest changes is a moment no
-- envelope can have committed it. The upload
-- carries nothing authored — a description (alt text) is witnessed in
-- the referencing payload's manifest and cached on the junction row
-- per version, so a picture uploads the moment it is picked and is
-- described any time before signing, and correcting a description is
-- a new version of the parent, never a re-upload — the same cost a
-- typo in the body already carries.
--
-- digest is SHA-256 over the stored bytes, computed after metadata
-- stripping so it describes exactly what the store holds and what a
-- reader can recompute from what it was served. digest_algo rides
-- beside it so a future change is a migration rather than a
-- reinterpretation of existing rows.
--
-- storage_key is opaque and server-generated, deliberately not the
-- digest: identical bytes from two authors get two objects, so
-- removing one author's asset can never break the other's. Nothing a
-- client sent reaches a key, which makes traversal unrepresentable
-- rather than defended against. The public URL is minted per read from
-- the media origin's configured base — a stored URL would bake a
-- deployment's address into the row.
--
-- options carries display hints the frontend reads to lay out the
-- container before the media finishes loading. Validated in the
-- service layer (not by a Postgres CHECK), so the shape can grow
-- without DDL coordination. See "media_attachments.options shape"
-- below for the v1 keys and the versioning convention.
--
-- author_id identifies the uploader (FK to actors — declared
-- after actors below). Unlike posts.author_id (a cache of the
-- record's intrinsic author), this column is Postgres-native
-- source of truth — Media is not a graph node, so there is no
-- rebuild-from-records path. Used by the API to enforce that only
-- the uploader's own parents can reference an asset (anti-hijack),
-- and to find an actor's media when redacting their account (see
-- instances/erasure.md).
CREATE TABLE media_attachments (
    id               UUID         PRIMARY KEY DEFAULT gen_random_uuid(),
    author_id        UUID         NOT NULL REFERENCES actors(id),
    digest           BYTEA        NOT NULL,
    digest_algo      TEXT         NOT NULL DEFAULT 'sha256',
    storage_key      TEXT         NOT NULL UNIQUE,
    mime_type        TEXT         NOT NULL,
    size_bytes       BIGINT,
    options          JSONB        NOT NULL DEFAULT '{}'::jsonb,
    -- The ingest state, stated by every insert (no default). `merged`
    -- is a re-encoded upload whose rendition is an asset its author
    -- already holds: it serves nothing, and every read by its id
    -- answers with the asset merged_into names.
    state            TEXT         NOT NULL
        CHECK (state IN ('processing', 'ready', 'failed', 'merged')),
    -- What the author reads when the asset failed; present exactly then.
    failure_reason   TEXT,
    -- The ready asset a merged upload resolves to; present exactly
    -- when merged. A client was handed the upload's id before its
    -- rendition existed, so the row stays and points rather than
    -- becoming a second row for bytes (author_id, digest) already
    -- names.
    merged_into      UUID         REFERENCES media_attachments(id),
    -- The digest of the bytes as they arrived, kept on a re-encoded
    -- asset so a retried upload of the same file finds it after
    -- `digest` has moved to the rendition. Null on an asset stored as
    -- it arrived.
    source_digest    BYTEA,
    -- The ingest queue's claim: a worker leases a processing row and
    -- renews the lease while it works, so a job whose worker died is
    -- claimable again once the lease lapses.
    lease_until      TIMESTAMPTZ,
    attempts         INTEGER      NOT NULL DEFAULT 0,
    -- The tombstone shape every version table uses: redaction removes
    -- the bytes and leaves the mark (primitive/layers.md §5).
    redaction_reason TEXT,
    redacted_at      TIMESTAMPTZ,
    -- When the asset's last live placement was redacted: from then on
    -- it belongs to the retention archive ("The retention archive"
    -- below). NULL while any live placement still shows it.
    held_at          TIMESTAMPTZ,
    -- Which store holds the bytes ("Media areas" above): the
    -- world-readable live bucket, the carried bucket, or the
    -- operator-only held bucket. Changes only once the bytes have
    -- moved and verified; only a held asset can sit in the held area.
    area             TEXT         NOT NULL DEFAULT 'live'
        CHECK (area IN ('live', 'carried', 'held')),
    created_at       TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
    CHECK (area <> 'held' OR held_at IS NOT NULL),
    CHECK ((state = 'failed') = (failure_reason IS NOT NULL)),
    CHECK ((state = 'merged') = (merged_into IS NOT NULL)),
    CHECK (merged_into <> id)
);

-- One live asset per author per digest: a retried upload of the same
-- picture resolves to the row that already exists instead of a second
-- object, and the upload returns that row rather than erroring. A
-- failed asset holds its digest no longer, so the same file can be
-- uploaded again once the cause is gone. The same rule covers the
-- digest a re-encoded asset arrived with. A re-encode whose rendition
-- collides here merges into the asset it collides with; the merged
-- row keeps the digest it arrived with, so a retry of that file
-- finds it and is handed the asset it resolves to. A held asset
-- holds its digest no longer either: its bytes left the live store
-- with the content that showed them, so the same file uploaded again
-- mints a fresh live asset beside it, and a merged row pointing at a
-- held asset is marked held with it.
CREATE UNIQUE INDEX media_attachments_author_digest_key
    ON media_attachments (author_id, digest)
    WHERE state <> 'failed' AND held_at IS NULL;
CREATE UNIQUE INDEX media_attachments_author_source_digest_key
    ON media_attachments (author_id, source_digest)
    WHERE source_digest IS NOT NULL AND state <> 'failed' AND held_at IS NULL;

-- The ingest queue reads the oldest processing row; at rest the index
-- is empty.
CREATE INDEX media_attachments_processing_idx
    ON media_attachments (created_at) WHERE state = 'processing';

-- A merged row references its asset: the orphan sweep probes it and
-- every delete checks it as a foreign key.
CREATE INDEX media_attachments_merged_into_idx
    ON media_attachments (merged_into) WHERE merged_into IS NOT NULL;

-- The held assets whose bytes have not left the live bucket yet — the
-- media reaper's retry list. Empty at rest.
CREATE INDEX media_attachments_held_unmoved_idx
    ON media_attachments (held_at) WHERE held_at IS NOT NULL AND area = 'live';
```

A row's **upload digest** is `COALESCE(source_digest, digest)`:
the digest of the bytes as they arrived, after the metadata
strip. The server keeps no raw original — the ingest worker deletes
it once the rendition is stored — so this is all that remains of
the bytes an author sent. It is what the upload echoes back
(`MediaAttachment.uploadDigest`), which the device holds to its own
hash of the bytes it sent before it attaches anything, and what a
manifest entry naming the row witnesses as key 5. Read through a
named id, it is always the NAMED row's, never the asset a merge
resolved it to: two uploads that re-encoded to one rendition are
two uploads of one asset.

The author-digest index leads with `author_id`, so it serves every
author-keyed lookup — the account-redaction sweep of
[erasure.md](../instances/erasure.md) among them — as a prefix
scan, and no separate author index is carried.

### Actors

One table for every actor kind — users, Collectives, and the
system actors. On L1 they are all the same thing, Actor + Profile;
the L2 differences are bolt-ons (users have a login, Collectives
have custody state, system actors have neither), so the identity
row is shared and the bolt-ons hang off it. One consequence is
deliberate: **handles share one namespace across kinds** — a
mention resolves to exactly one actor.

```sql
-- Actors: one row per actor CoGra serves, any kind. The row
-- carries the identity association — CoGra's row UUID ↔ the
-- actor's public key + address: minted on the device and
-- attached at the logged-in key ceremony for users (auth.md
-- §Application; NULL from registration until the attach — the
-- CHECK keeps the other kinds complete), created at founding for
-- Collectives (collectives.md §2), seeded at genesis for the
-- system actors (network.md §2; system handles are reserved at
-- bootstrap). handle is the mention/lookup name — account state,
-- not display content, so it stays single-current (UNIQUE could
-- not survive version rows). Account-deletion redacts a handle in
-- place to 'redacted-user-{uuid}' per erasure.md — the
-- sanctioned in-place redaction, not an edit path.
CREATE TABLE actors (
    id                  UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
    kind                TEXT        NOT NULL CHECK (kind IN ('user', 'collective', 'system')),
    handle              TEXT        NOT NULL UNIQUE,
    actor_pubkey        BYTEA,
    realization_address TEXT,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CHECK (kind = 'user' OR (actor_pubkey IS NOT NULL AND realization_address IS NOT NULL))
);

-- An address binds at most one account (auth.md §Application):
-- the unique indexes are the race-proof enforcement behind
-- attachActorKey's ACTOR_KEY_IN_USE refusal. Key and address are
-- 1:1 (the address derives from the key), so both columns carry
-- the invariant; NULLs (a user before the ceremony) never collide.
CREATE UNIQUE INDEX actors_actor_pubkey_key ON actors (actor_pubkey);
CREATE UNIQUE INDEX actors_realization_address_key ON actors (realization_address);

-- User credentials: the account half of a user-kind actor — rows
-- exist only for kind = 'user', created at registration together
-- with the actor row (auth.md §Application). account_state is the
-- service state gating acting (auth.md §Account states); landing
-- flips it to 'member'. email_verified_at and the token hash
-- carry the registration verification proof; the reaper deletes
-- never-verified accounts whole, and a registration may replace a
-- dead (never-verified, past-bound) account in place (auth.md
-- "Registration collision"). reuse_detected_at is the pending
-- security notice — stamped by refresh-token reuse detection,
-- read-and-cleared by the next successful login (auth.md "Reuse
-- detection"). password_changed_at is when the password was last
-- set — registration, a reset or a change — stamped in the
-- statement that rotates the hash; Settings reads it as the
-- password's age. An executed account deletion redacts the row in
-- place (erasure.md §2): email, password_hash, the verification
-- token hash and reuse_detected_at go to NULL together, and a row
-- with no password_hash is no login — every credentials read skips
-- it. Nothing references this row; it is a pure bolt-on keyed by
-- the actor.
CREATE TABLE user_credentials (
    actor_id                      UUID        PRIMARY KEY REFERENCES actors(id),
    email                         TEXT        UNIQUE,
    password_hash                 TEXT,
    password_changed_at           TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    account_state                 TEXT        NOT NULL CHECK (account_state IN ('guest', 'applicant', 'member')),
    email_verified_at             TIMESTAMPTZ,
    email_verification_token_hash BYTEA       UNIQUE,
    reuse_detected_at             TIMESTAMPTZ,
    created_at                    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT user_credentials_redacted_together
        CHECK ((email IS NULL) = (password_hash IS NULL))
);

-- Actor profiles: append-only versions of the profile display
-- fields, one shape for every kind (see "Display-content
-- versioning"). A user edits their own via the parallel
-- Registration (prepareProfileUpdate) — the merged version row is
-- written at the pre-commitment signature, marked `pending`, and
-- served to every reader from then on, exactly as a post edit's
-- (post_versions below); confirm drops the mark and stamps the
-- record's landing coordinates (user.md §4), with the envelope
-- carried in act_payloads, and expiry deletes the pending row so
-- the previous version renders again. `created_at` is the
-- update's authoring instant, keyed unique while pending for the
-- pre-sign leg's retry idempotence. Registration seeds the first
-- row with display_name = handle; genesis seeds the system
-- actors'. A Collective's changes land through its governed edit
-- flow (substrate.md §9). The coordinates are what order the
-- landed versions; the seeded first row carries none, since no
-- record stands behind it. The row's own `version_id` is the key,
-- and the last tiebreak between rows sharing one `created_at`.
CREATE TABLE actor_profile_versions (
    actor_id         UUID        NOT NULL REFERENCES actors(id),
    display_name     TEXT        NOT NULL,
    bio              TEXT,
    avatar_id        UUID        REFERENCES media_attachments(id),
    website_url      TEXT,
    redaction_reason TEXT,
    pending          BOOLEAN     NOT NULL DEFAULT FALSE,
    landed_epoch     BIGINT,
    position         BIGINT,
    created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    version_id       BIGINT      GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    CHECK (num_nonnulls(landed_epoch, position) IN (0, 2))
);
CREATE UNIQUE INDEX actor_profile_versions_pending_instant_key
    ON actor_profile_versions (actor_id, created_at)
    WHERE pending;
CREATE INDEX actor_profile_versions_current_idx
    ON actor_profile_versions (actor_id, pending DESC,
                               landed_epoch DESC NULLS LAST,
                               position     DESC NULLS LAST,
                               created_at DESC, version_id DESC);
```

### Content nodes

Every content entity row binds to its minted L1 node through
`l1_node_id` — the mint identifier stored verbatim. The row's UUID
also rides the payload envelope's guild map, so the L1 witness
attests the binding; the column is a verified cache of a graph
fact, same class as `target_id`. The landing-order columns
(`landed_epoch`, `position`) cache the genesis record's key of
record. The key is the chronological listings' sort key — the
record set's own order, never wall clock
([graph-model.md §2](../primitive/graph-model.md)); like every
mirror-derived column they are rebuildable and never
authoritative.

The row is written at the **pre-commitment signature**, not at
confirm: a prepared record is its author's content from the moment
they sign it
([substrate.md §6](../primitive/substrate.md)), so it is a real
display row like any other, readable by everyone, from that moment
on. The landing-order columns are its pending mark — both are
NULL until the genesis record lands, because a pending write has
no key of record yet, and confirm fills them in. They are both null
or both present, never mixed. `created_at` is the authoring instant and
is set once, so the date never jumps at landing.

A pending row is L2-operational, like the staged row it belongs
to: when a prepared act expires unlanded, its pending rows are
deleted with it and nothing is left behind — on the graph nothing
ever existed, so there is nothing to mark. This does not engage
append-only history or the redaction rules: a pending item has no
record and no graph structure. The delete is scoped to the
expiring write's own authoring instant, because a node can carry
the pending rows of more than one write, and it reaches down the
thread: the pending comments hanging under a discarded pending
node go with it, and the pending replies under those.

A comment whose own record lands while its parent never does is
an **orphan**: the comment stays — its record is ordered fact —
and its `target` resolves to null. The thread it was written into
does not exist on the graph, so there is nothing for it to point
at.

```sql
-- Posts: one immutable entity row per post; display fields live on
-- post_versions.
-- The landing-order columns are NULL while the genesis record is
-- pending; DESC index order (which implies NULLS FIRST) is what puts
-- pending entries ahead of the newest landed entry in the listings.
CREATE TABLE posts (
    id           UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
    author_id    UUID        NOT NULL REFERENCES actors(id),
    l1_node_id   TEXT        NOT NULL UNIQUE,
    landed_epoch BIGINT,
    position     BIGINT,
    created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CHECK (num_nonnulls(landed_epoch, position) IN (0, 2))
);

-- Post versions: append-only display content. One row per edit; the
-- rendered post is the version whose edit record landed last, under
-- the same landing coordinates the entity row carries. `pending`
-- marks an edit whose record has not landed: its new text shows
-- immediately, above every landed version, and the row is deleted if
-- the edit expires, leaving the previous version rendered. The
-- coordinates cannot carry that mark themselves, because a NULL also
-- means "no record stands behind this row".
--
-- `(post_id, created_at)` stays unique though the key moves to
-- `version_id`: here `created_at` is one write's pre-commitment
-- instant, and the pre-sign leg's retry idempotence is an ON CONFLICT
-- on exactly that pair.
CREATE TABLE post_versions (
    post_id          UUID        NOT NULL REFERENCES posts(id),
    title            TEXT,       -- optional headline
    description      TEXT,       -- optional short summary / subtitle
    content          TEXT        NOT NULL,
    redaction_reason TEXT,
    -- The author's own sensitive mark, mirrored from guild keys 13/14
    -- of the version's witnessed payload. Versioned with the rest of
    -- the content state, so an edit that omits it writes an unmarked
    -- version and the history keeps both. Its per-field reach is fixed
    -- (moderation.md §1), so no column names a field.
    sensitive        BOOLEAN     NOT NULL DEFAULT FALSE,
    sensitive_reason TEXT,
    pending          BOOLEAN     NOT NULL DEFAULT FALSE,
    landed_epoch     BIGINT,
    position         BIGINT,
    created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    version_id       BIGINT      GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    UNIQUE (post_id, created_at),
    CHECK (sensitive_reason IS NULL OR sensitive),
    CHECK (num_nonnulls(landed_epoch, position) IN (0, 2))
);
CREATE INDEX post_versions_current_idx
    ON post_versions (post_id, pending DESC,
                      landed_epoch DESC NULLS LAST,
                      position     DESC NULLS LAST,
                      created_at DESC, version_id DESC);

-- Comments: responses to any commentable content node.
-- Comments are full nodes in the graph (can be liked, replied to).
-- target_id + target_type identify the parent — Post, Comment, Chat,
-- ChatMessage, or Item per edges.md §2 Containment. See
-- "target_id + target_type — discriminator, not foreign key" below for
-- why there is no SQL FK on this column.
CREATE TABLE comments (
    id           UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
    target_id    UUID        NOT NULL,
    target_type  TEXT        NOT NULL CHECK (target_type IN
                             ('post', 'comment', 'chat', 'chat_message', 'item')),
    author_id    UUID        NOT NULL REFERENCES actors(id),
    l1_node_id   TEXT        NOT NULL UNIQUE,
    landed_epoch BIGINT,
    position     BIGINT,
    created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CHECK (num_nonnulls(landed_epoch, position) IN (0, 2))
);

CREATE TABLE comment_versions (
    comment_id       UUID        NOT NULL REFERENCES comments(id),
    content          TEXT        NOT NULL,
    redaction_reason TEXT,
    -- The author's own sensitive mark; same semantics a post's carries.
    sensitive        BOOLEAN     NOT NULL DEFAULT FALSE,
    sensitive_reason TEXT,
    pending          BOOLEAN     NOT NULL DEFAULT FALSE,
    landed_epoch     BIGINT,
    position         BIGINT,
    created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    version_id       BIGINT      GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    UNIQUE (comment_id, created_at),
    CHECK (sensitive_reason IS NULL OR sensitive),
    CHECK (num_nonnulls(landed_epoch, position) IN (0, 2))
);
CREATE INDEX comment_versions_current_idx
    ON comment_versions (comment_id, pending DESC,
                         landed_epoch DESC NULLS LAST,
                         position     DESC NULLS LAST,
                         created_at DESC, version_id DESC);

-- Chats: conversation containers.
-- Privacy is per-message (chat_messages.content_privacy), not per-chat —
-- a single chat can carry both plaintext and encrypted messages. See
-- chats.md §7. Profile fields (name, description, image) change
-- through the chat's edit carrier under its governed update
-- authority (substrate.md §9); each applied change appends a
-- version.
CREATE TABLE chats (
    id         UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE chat_versions (
    chat_id          UUID        NOT NULL REFERENCES chats(id),
    name             TEXT,       -- optional; any chat may set one
    description      TEXT,
    image_id         UUID        REFERENCES media_attachments(id),
    redaction_reason TEXT,
    landed_epoch     BIGINT,
    position         BIGINT,
    created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    version_id       BIGINT      GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    CHECK (num_nonnulls(landed_epoch, position) IN (0, 2))
);
CREATE INDEX chat_versions_current_idx
    ON chat_versions (chat_id,
                      landed_epoch DESC NULLS LAST,
                      position     DESC NULLS LAST,
                      created_at DESC, version_id DESC);

-- Chat messages: individual messages within a chat.
CREATE TABLE chat_messages (
    id          UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
    chat_id     UUID        NOT NULL REFERENCES chats(id),
    author_id   UUID        NOT NULL REFERENCES actors(id),
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Chat-message versions. content_privacy is per-message and
-- per-version (see chats.md §7): 'plaintext' bodies are readable
-- text; 'encrypted' bodies are ciphertext under the chat's
-- member-derived symmetric key for the epoch the version was
-- authored in. A chat can carry both freely.
--
-- epoch records which key the ciphertext is under (see chats.md §7:
-- chat keys are organized in epochs, advanced on membership change
-- and on passing mid-epoch rotation Proposals). NULL for plaintext
-- rows; NOT NULL for encrypted rows. The frontend uses it to pick
-- the right key. Message bodies never edit (api-spec.md, chats.md
-- §8); version rows arise from redaction only.
CREATE TABLE chat_message_versions (
    chat_message_id  UUID        NOT NULL REFERENCES chat_messages(id),
    content          TEXT        NOT NULL,
    content_privacy  TEXT        NOT NULL DEFAULT 'plaintext'
                                 CHECK (content_privacy IN ('plaintext', 'encrypted')),
    epoch            INTEGER     CHECK (
                                   (content_privacy = 'plaintext' AND epoch IS NULL) OR
                                   (content_privacy = 'encrypted' AND epoch IS NOT NULL
                                                                  AND epoch >= 1)
                                 ),
    redaction_reason TEXT,
    landed_epoch     BIGINT,
    position         BIGINT,
    created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    version_id       BIGINT      GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    CHECK (num_nonnulls(landed_epoch, position) IN (0, 2))
);
CREATE INDEX chat_message_versions_current_idx
    ON chat_message_versions (chat_message_id,
                              landed_epoch DESC NULLS LAST,
                              position     DESC NULLS LAST,
                              created_at DESC, version_id DESC);

-- Items: physical or digital goods (future)
CREATE TABLE items (
    id         UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE item_versions (
    item_id          UUID        NOT NULL REFERENCES items(id),
    name             TEXT        NOT NULL,
    description      TEXT,
    redaction_reason TEXT,
    landed_epoch     BIGINT,
    position         BIGINT,
    created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    version_id       BIGINT      GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    CHECK (num_nonnulls(landed_epoch, position) IN (0, 2))
);
CREATE INDEX item_versions_current_idx
    ON item_versions (item_id,
                      landed_epoch DESC NULLS LAST,
                      position     DESC NULLS LAST,
                      created_at DESC, version_id DESC);

-- Hashtag registry — the L2 naming service for Types
-- (hashtag.md): name lookup + metadata, including the reserved
-- moderation Types seeded at bootstrap (network.md §2).
-- id is derived via UUIDv5 from the canonical name (see "Node identity
-- strategies" below). No DEFAULT — the API must always supply the
-- deterministic UUID; relying on a random fallback would break content-
-- addressing. The CHECK constraint is defense-in-depth: even a buggy
-- backend cannot write a row whose id doesn't match the derivation.
-- Requires the uuid-ossp extension to be loaded; the namespace UUID
-- literal must match the value committed to source per "Node identity
-- strategies".
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

CREATE TABLE hashtags (
    id         UUID        PRIMARY KEY
                           CHECK (id = uuid_generate_v5(
                               -- HASHTAG_NAMESPACE_UUID — fixed at the
                               -- project level, committed to source
                               -- (common::HASHTAG_NAMESPACE).
                               '7c844aef-fe5c-4849-90c2-196cbd8d47c6'::uuid,
                               name)),
    name       TEXT        NOT NULL UNIQUE,  -- stored lowercase, no '#'
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
```

### Content–attachment junctions

Per-parent join tables connecting content nodes to media assets
(see "Why parents point at attachments" below). A post's or
comment's junction rows are keyed on the **version** row, so the
gallery follows the winning version exactly the way the text
does: the manifest a content act witnesses is part of the
complete content state the winning record renders
([post.md §4](../instances/post.md#4-editing)), and a rendering
that could diverge from it would contradict the record. The rows
arrive with their version and go with it — which is what
`ON DELETE CASCADE` says here: the pending-discard path deletes
the version row and the gallery follows without a statement of
its own. The assets themselves are never deleted (redaction
tombstones them in place), so a superseded version keeps its
gallery rows and renders as it stood until it is removed; a removed
version keeps the rows without their descriptions.

```sql
-- Junction: post versions → attachments (ordered, optionally a cover,
-- each entry carrying its witnessed description and, for a video, the
-- poster it is covered by and whether that poster was taken).
-- display_order, is_cover, alt_text, cover_media_id and cover_taken are
-- parent-version facts about the relationship, not properties of the
-- asset — each caches what the version's manifest witnessed (array
-- position; per-asset map keys 2, 3 and 4), which is why the same asset
-- can read differently in two parents and why an edit can change a
-- cover without touching an immutable clip row.
CREATE TABLE post_attachments (
    post_version_id BIGINT   NOT NULL
        REFERENCES post_versions(version_id) ON DELETE CASCADE,
    attachment_id   UUID     NOT NULL REFERENCES media_attachments(id),
    display_order   SMALLINT NOT NULL DEFAULT 0,
    is_cover        BOOLEAN  NOT NULL DEFAULT FALSE,
    alt_text        TEXT,
    cover_media_id  UUID     REFERENCES media_attachments(id)
        CHECK (cover_media_id IS NULL OR cover_media_id <> attachment_id),
    cover_taken     BOOLEAN  NOT NULL DEFAULT FALSE,
    CHECK (NOT cover_taken OR cover_media_id IS NOT NULL),
    PRIMARY KEY (post_version_id, attachment_id)
);

-- Junction: comment versions → attachments (ordered, described, a
-- video carrying its poster and whether it was taken).
CREATE TABLE comment_attachments (
    comment_version_id BIGINT   NOT NULL
        REFERENCES comment_versions(version_id) ON DELETE CASCADE,
    attachment_id      UUID     NOT NULL REFERENCES media_attachments(id),
    display_order      SMALLINT NOT NULL DEFAULT 0,
    alt_text           TEXT,
    cover_media_id     UUID     REFERENCES media_attachments(id)
        CHECK (cover_media_id IS NULL OR cover_media_id <> attachment_id),
    cover_taken        BOOLEAN  NOT NULL DEFAULT FALSE,
    CHECK (NOT cover_taken OR cover_media_id IS NOT NULL),
    PRIMARY KEY (comment_version_id, attachment_id)
);

-- The reverse index the junction design is justified by: "find all
-- parents using attachment X", which ownership tracing on redaction
-- walks and which every media_attachments delete performs as its
-- foreign-key check. The primary key leads with the parent, Postgres
-- has no index skip scan, and no index is created behind a foreign
-- key — so without these both are sequential scans.
CREATE INDEX post_attachments_attachment_idx
    ON post_attachments (attachment_id);
CREATE INDEX comment_attachments_attachment_idx
    ON comment_attachments (attachment_id);

-- The poster's own reverse direction — "which placement uses this asset
-- as its cover?" — which the orphan sweep probes and which every
-- media_attachments delete performs as its foreign-key check. Partial
-- because the column is null on every placement that is not a covered
-- clip, and both only ever look for a value.
CREATE INDEX post_attachments_cover_media_idx
    ON post_attachments (cover_media_id)
    WHERE cover_media_id IS NOT NULL;
CREATE INDEX comment_attachments_cover_media_idx
    ON comment_attachments (cover_media_id)
    WHERE cover_media_id IS NOT NULL;

-- Junction: chat messages → attachments (ordered).
CREATE TABLE chat_message_attachments (
    chat_message_id UUID     NOT NULL REFERENCES chat_messages(id),
    attachment_id   UUID     NOT NULL REFERENCES media_attachments(id),
    display_order   SMALLINT NOT NULL DEFAULT 0,
    PRIMARY KEY (chat_message_id, attachment_id)
);

-- Junction: items → attachments (ordered, optionally a cover).
CREATE TABLE item_attachments (
    item_id       UUID     NOT NULL REFERENCES items(id),
    attachment_id UUID     NOT NULL REFERENCES media_attachments(id),
    display_order SMALLINT NOT NULL DEFAULT 0,
    is_cover      BOOLEAN  NOT NULL DEFAULT FALSE,
    PRIMARY KEY (item_id, attachment_id)
);
```

The chat and item junctions carry no write path yet, and are
still keyed on the entity row. Each is re-keyed on its version
row, and gains its reverse index, in the slice that writes it
([roadmap.md](roadmap.md) slices 5 and 7) — so the index is
measured against the traffic that produced it rather than guessed
at now, and the gallery-follows-the-version rule arrives with the
code that can honor it.

### Search index

The one search matcher's projection
([api-spec.md "Search"](api-spec.md#search)): one row per indexed
field of a node's **current** value — a user actor's `handle` and
`displayName`, a post's `title`, a registered topic's `name`. The
version tables above are append-only with many rows per node, so an
index over them would match superseded titles; this table carries
only what a read serves now. It is a cache over display content and
the registry, rebuildable from them at any time.

Every post whose current version is unredacted has a row; an
untitled post's row carries the empty title, which holds no word and
equals no query, so it is reached only through its author or a topic
it carries — the index, not each read, decides what is findable. A
redacted value has no row — a node whose current version carries a
non-null `redaction_reason` (the explicit skip api-spec.md
"Moderation" names).

**The database maintains the table, by trigger.** Every source of an
indexed value — `actors`, `actor_profile_versions`, `posts`,
`post_versions`, `hashtags` — carries a row-level `AFTER INSERT OR
UPDATE OR DELETE` trigger that re-derives the affected node's rows in
the writing transaction, and a statement-level `AFTER TRUNCATE`
trigger that rebuilds the kind it feeds. One derivation per kind
decides "current", "untitled" and "redacted"; no store function writes
the table. The duty sits in the database because a writer that forgot it
would leave redacted or removed content findable — a silent privacy
leak — and a trigger cannot be forgotten, whoever writes the source.
A transaction-scoped advisory lock per node serializes concurrent
re-derivations, so a redaction racing a rename cannot leave the
renamed rows behind.

This is the repo's only sanctioned trigger pattern, reserved for
erasure-propagation guarantees: a derived copy of content that must
vanish when its source is redacted or removed. Everything else keeps
its logic in the store's functions.

```sql
CREATE EXTENSION IF NOT EXISTS pg_trgm;

CREATE TABLE search_index (
    node_id    UUID        NOT NULL,
    field      TEXT        NOT NULL,   -- handle | display_name | title | name
    kind       TEXT        NOT NULL,   -- user | post | hashtag
    value      TEXT        NOT NULL,
    folded     TEXT        GENERATED ALWAYS AS (lower(value)) STORED,
    words      TSVECTOR    GENERATED ALWAYS AS (
                   CASE WHEN field IN ('title', 'display_name', 'handle')
                        THEN to_tsvector('simple'::regconfig, value)
                   END
               ) STORED,
    author_id  UUID,                   -- posts: the @-cue join
    created_at TIMESTAMPTZ NOT NULL,   -- the node's createdAt; a topic's registry age
    PRIMARY KEY (node_id, field)
);
-- Topic names by substring, and handles and topic names by a cue's
-- prefix: case-insensitive, through the trigram operator class's LIKE
-- support.
CREATE INDEX search_index_names_trgm
    ON search_index USING gin (folded gin_trgm_ops)
    WHERE field <> 'title';
-- Titles, display names and handles under plain text: word-level full
-- text, no stemming, last word as a prefix.
CREATE INDEX search_index_titles_fts
    ON search_index USING gin (words)
    WHERE field = 'title';
CREATE INDEX search_index_display_names_fts
    ON search_index USING gin (words)
    WHERE field = 'display_name';
CREATE INDEX search_index_handles_fts
    ON search_index USING gin (words)
    WHERE field = 'handle';
CREATE INDEX search_index_author_recency
    ON search_index (author_id, created_at DESC)
    WHERE author_id IS NOT NULL;
```

### Personal frontend state

A category of per-viewer tables whose role is to feed the viewing user's
**frontend** (or their delegated miner) — not the graph. They share
three properties:

- **Per-viewer.** Each row belongs to one user.
- **Storage-location-flexible.** This Postgres table is the
  backend-side default for the central frontend. Self-hosted
  clients and on-device caches can keep the same data locally
  and pass it to the calculator as a JSON array; a delegated
  miner holds no copy — the data rides inside each request
  ([miner-api.md "Delegation and trust"](miner-api.md#delegation-and-trust)).
  The shape is the same regardless of where the data came from.
- **Operational, not graph history.** Exempt from the append-only
  rule that governs edges, node properties, and Postgres-side
  display content (see [layers.md](../primitive/layers.md)). These
  tables can be compacted, pruned, or replaced without leaving a
  visible trace — except the seen-list, which never compacts (below).

Instances below: the seen-list (`user_view_log`), the hidden-actors
list (`user_hidden_actors`, frontend-side "don't show me Bob's
content" — see [feed-ranking.md §9.1](../primitive/feed-ranking.md#91-filtering-vs-ranking)),
the chat-read pointer (`chat_read_state`), bookmarks
(`user_bookmarks`), and the notification list with its seen pointer
(`user_notifications`, `user_notification_state` —
[notifications.md](notifications.md)).

```sql
-- View log: per-viewer record of which nodes and topics have been
-- seen, once each — History's feed, and the feed-ranking
-- computation's exclusion set (see feed-ranking.md §9.4). `kind` is
-- read from the L2 registries at write time; History's `kinds`
-- filter and its keyset on (first_seen_at, content_id) route through
-- the two indexes.
CREATE TABLE user_view_log (
    user_id        UUID        NOT NULL REFERENCES actors(id) ON DELETE CASCADE,
    content_id     UUID        NOT NULL,
    first_seen_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    kind           TEXT        NOT NULL
                               CHECK (kind IN ('post', 'comment', 'user', 'hashtag')),
    PRIMARY KEY (user_id, content_id)
);
CREATE INDEX user_view_log_recency_idx
    ON user_view_log (user_id, first_seen_at DESC, content_id DESC);
CREATE INDEX user_view_log_kind_recency_idx
    ON user_view_log (user_id, kind, first_seen_at DESC, content_id DESC);
```

The seen-list is append-only and never compacts
([feed-ranking.md §9.4](../primitive/feed-ranking.md#94-the-already-seen-filter)).

```sql
-- Hidden actors: per-viewer list of actors the viewing user
-- doesn't want in their feed. Applied as a post-rank exclusion
-- filter on the viewing user's side (see feed-ranking.md §9.1; §9
-- for where the filter computes).
CREATE TABLE user_hidden_actors (
    viewer_id   UUID        NOT NULL REFERENCES actors(id) ON DELETE CASCADE,
    hidden_id   UUID        NOT NULL REFERENCES actors(id) ON DELETE CASCADE,
    hidden_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (viewer_id, hidden_id)
);
-- Most recently hidden first, keyset on (hidden_at, hidden_id).
CREATE INDEX user_hidden_actors_recency_idx
    ON user_hidden_actors (viewer_id, hidden_at DESC, hidden_id DESC);

-- Chat read state: per-user, per-chat 'last read' pointer.
-- ChatMessages are timestamp-ordered, so a single TIMESTAMPTZ marks
-- where the user has read up to. Unread = messages with created_at
-- > last_read_at. UPSERTed each time the user reads further; the
-- row's most recent update IS last_read_at, so no separate
-- updated_at column is needed.
CREATE TABLE chat_read_state (
    user_id      UUID        NOT NULL REFERENCES actors(id) ON DELETE CASCADE,
    chat_id      UUID        NOT NULL REFERENCES chats(id),
    last_read_at TIMESTAMPTZ NOT NULL,
    PRIMARY KEY (user_id, chat_id)
);

-- User bookmarks: per-viewer "save this for later" list. Private
-- state, never visible to other actors and never an input to the
-- ranking math (see graph-model.md §3 — bookmarking is a frontend
-- event, not a stance). `kind` is read from the L2 registries at
-- write time — posts, comments and people are saveable — and Saved's
-- keyset on (bookmarked_at, content_id) routes through the index. An
-- unsave deletes the row.
CREATE TABLE user_bookmarks (
    user_id       UUID        NOT NULL REFERENCES actors(id) ON DELETE CASCADE,
    content_id    UUID        NOT NULL,
    bookmarked_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    kind          TEXT        NOT NULL
                              CHECK (kind IN ('post', 'comment', 'user')),
    PRIMARY KEY (user_id, content_id)
);
CREATE INDEX user_bookmarks_recency_idx
    ON user_bookmarks (user_id, bookmarked_at DESC, content_id DESC);

-- Notification rows: per-viewer pointers at acts other actors made
-- that reached the viewer's content, profile or application
-- (notifications.md). Rebuildable from the record mirror and the
-- application registry, never authoritative, kept without a bound.
-- dedup_key makes every writer idempotent — one row per (viewer,
-- act). created_at is when the act reached the viewer: the ingestion
-- pass that observed its landing, or the account transition's
-- commit, so the seen pointer compares like with like.
CREATE TABLE user_notifications (
    id             UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id        UUID        NOT NULL REFERENCES actors(id) ON DELETE CASCADE,
    kind           TEXT        NOT NULL CHECK (kind IN (
                       'comment', 'reply', 'mention', 'citation', 'profile_opinion',
                       'profile_opinion_withdrawn',
                       'application_approvable', 'invite_landed',
                       'application_approved', 'application_rejected')),
    actor_id       UUID        NOT NULL REFERENCES actors(id) ON DELETE CASCADE,
    subject_id     UUID,        -- bare node ids, any class (user_bookmarks' rule)
    context_id     UUID,
    record_id      TEXT,        -- L1 id, verbatim; no FK: the mirror resets
    application_id UUID        REFERENCES auth_applications(id) ON DELETE CASCADE,
    dedup_key      TEXT        NOT NULL,
    created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    read_at        TIMESTAMPTZ,
    CHECK (user_id <> actor_id)
);
CREATE UNIQUE INDEX user_notifications_one_per_act_idx
    ON user_notifications (user_id, dedup_key);
CREATE INDEX user_notifications_recency_idx
    ON user_notifications (user_id, created_at DESC, id DESC);

-- The seen pointer behind the bell: one row per viewer, moving
-- forward only. A row is unseen while its created_at is past seen_at.
CREATE TABLE user_notification_state (
    user_id  UUID        PRIMARY KEY REFERENCES actors(id) ON DELETE CASCADE,
    seen_at  TIMESTAMPTZ NOT NULL
);
```

---

### User preferences

Per-user settings stored backend-side so they cross devices.
**Storage location is not flexible** for this category (unlike the
"Personal frontend state" tables above): iOS App Store rules forbid
in-app changes to mature-content settings, so users adjust them in
the web UI and the setting carries over to mobile clients — which
means the central backend has to be the source of truth.

```sql
-- User preferences: per-user frontend settings the backend persists
-- so they cross devices (see section intro for the App Store
-- rationale).
--
-- content_filtering_severity_level: how aggressive the viewing user wants
-- the sensitive-content filter to be. 0 = show everything,
-- 10 = strictest. NULL = unset (frontend default applies).
-- Sensitive-content classification itself is community-moderated;
-- the moderation mechanism lives in instances/moderation.md.
--
-- default_license_*: the license the composer starts a new post
-- from, set or unset as a pair, each axis on the composer's three
-- readings. NULL = unset (public domain). It seeds the authoring-time
-- declaration and binds nothing.
--
-- has_seen_onboarding: whether the intro was shown — once per
-- account, whichever device signs in first.
--
-- No row = every preference at its default; the first write creates
-- it.
CREATE TABLE user_preferences (
    user_id                          UUID     PRIMARY KEY REFERENCES actors(id) ON DELETE CASCADE,
    content_filtering_severity_level SMALLINT CHECK (
        content_filtering_severity_level IS NULL OR
        (content_filtering_severity_level BETWEEN 0 AND 10)
    ),
    default_license_attribution      DOUBLE PRECISION CHECK (default_license_attribution IN (0, 0.5, 1)),
    default_license_provenance       DOUBLE PRECISION CHECK (default_license_provenance IN (0, 0.5, 1)),
    has_seen_onboarding              BOOLEAN  NOT NULL DEFAULT FALSE,
    CHECK ((default_license_attribution IS NULL) = (default_license_provenance IS NULL))
);
```

---

### Authentication state

Backend-only tables behind CoGra's **service** authentication —
sessions, credentials, application state, the key-custody stores.
Auth gates the service, never the graph: reading the shared graph
requires no row here, and write standing is L1's write rule, not a
session fact ([auth.md](auth.md),
[architecture.md "Write eligibility"](architecture.md#write-eligibility-and-account-states)).

```sql
-- Refresh tokens: one row per active session. The raw token is
-- never persisted — only its SHA-256 hash, so a database read does
-- not yield usable tokens. Rotation, revocation, and reuse-detection
-- semantics live in auth.md §Tokens.
CREATE TABLE auth_refresh_tokens (
    id            UUID         PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id       UUID         NOT NULL REFERENCES actors(id) ON DELETE CASCADE,
    token_hash    BYTEA        NOT NULL UNIQUE,
    created_at    TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
    last_used_at  TIMESTAMPTZ,
    expires_at    TIMESTAMPTZ  NOT NULL,
    device_label  TEXT,
    revoked_at    TIMESTAMPTZ
);
CREATE INDEX auth_refresh_tokens_user_idx
    ON auth_refresh_tokens (user_id, expires_at);

-- Invite links: pure service-side staging UX (invitations.md §4).
-- A link never authors anything and nothing here binds: the
-- inviter's approval is the priced act, and the stance values it
-- commits are chosen there, so no row here carries any. The link
-- URL carries only the row id. Time-gated and single-use (one
-- applicant slot) unless the inviter opens it to multi-use (many
-- applicants stage through the same link until expiry — the queue
-- scales, the vouching never does). A single-use link's slot is
-- used up by the account registered through it, for good: used_at
-- stamps the first registration, and neither rejecting that
-- application, nor deleting or reaping the account, frees it.
-- Revocation sets revoked_at and
-- stops new staging only: applications already staged stay
-- approvable (auth.md "Invite-link generation").
--
-- inviter_id identifies the inviting actor (FK to actors) — the
-- actual actor whose Opinion the approval commits, never a system
-- actor.
CREATE TABLE auth_invite_links (
    id           UUID         PRIMARY KEY DEFAULT gen_random_uuid(),
    inviter_id   UUID         NOT NULL REFERENCES actors(id),
    single_use   BOOLEAN      NOT NULL DEFAULT TRUE,
    created_at   TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
    expires_at   TIMESTAMPTZ  NOT NULL,
    revoked_at   TIMESTAMPTZ,
    used_at      TIMESTAMPTZ
);
CREATE INDEX auth_invite_links_inviter_idx
    ON auth_invite_links (inviter_id);

-- Ask links: the invite link's mirror, held by the applicant
-- (auth.md "The ask link"). The same nothing-binds property — an
-- ask link authors nothing, it routes an applicant to a would-be
-- inviter (invitations.md §4) — and the URL carries only the row
-- id. One row per account, written at registration. It points at a
-- person rather than a slot, so it stands: no expiry, no use
-- count, no revocation column.
CREATE TABLE auth_ask_links (
    id          UUID         PRIMARY KEY DEFAULT gen_random_uuid(),
    account_id  UUID         NOT NULL UNIQUE REFERENCES actors(id) ON DELETE CASCADE,
    created_at  TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

-- Applications: one row per application attempt — the staging
-- provenance and the approval/landing bookkeeping for an account
-- in the applicant state (auth.md §Application). The account
-- itself (actors + user_credentials) exists from registration;
-- this row carries only what is application-scoped. An account may
-- have several rows open at once, each a path in one member's queue.
-- approved_at is "this path has a live vouch since": set by the
-- approver's priced decision (which runs funding + the staged
-- Registration and prepares their Opinion, recorded in
-- auth_application_vouches) and cleared when that vouch lapses;
-- landed_at is set on the one path whose vouch-Opinion confirmed
-- first, once the account's Registration has confirmed too, as
-- account_state flips to 'member'. The account's other paths then
-- leave their queues by a read-side filter — nothing marks them.
-- The joiner's reciprocation is their own client-signed act after
-- landing, not application state.
--
-- approver_id is the actor being asked to vouch — whose queue the
-- row sits in and whose Opinion an approval commits. It is set at
-- staging, from whichever end of the funnel staged the row; the
-- two provenance columns record which end that was, and exactly
-- one of them is set. invite_link_id: the applicant came through
-- that link, and approver_id is its inviter. ask_link_id: a member
-- took the applicant up from the other end (auth.md "The ask
-- link"), and approver_id is that member.
--
-- The row carries no timer: an application waits on a vouch until
-- it is approved or rejected (auth.md "Expiry"), and a link's
-- expiry bounds only registration through it. A rejected
-- application (rejected_at) stops being approvable but deletes
-- nothing; a member taking up the account's ask link stages a new
-- row (stageApplicant, api-spec.md). At most one open application
-- per account and approver — waiting, or approved with its vouch
-- in flight — enforced by a partial unique index; a lapse that
-- returns a path to waiting keeps it open, so it never collides.
-- Never-verified accounts are deleted whole by the reaper,
-- applications included (auth.md "Expiry").
CREATE TABLE auth_applications (
    id              UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
    account_id      UUID        NOT NULL REFERENCES actors(id) ON DELETE CASCADE,
    approver_id     UUID        NOT NULL REFERENCES actors(id),
    invite_link_id  UUID        REFERENCES auth_invite_links(id),
    ask_link_id     UUID        REFERENCES auth_ask_links(id) ON DELETE CASCADE,
    approved_at     TIMESTAMPTZ,
    -- The approver's own close, of this row or of the link's whole
    -- waiting queue (auth.md "Rejection") — set instead of
    -- approved_at, never by a link's revocation.
    rejected_at     TIMESTAMPTZ,
    landed_at       TIMESTAMPTZ,
    -- Latched derived cache of an L1 fact: set when the record
    -- mirror confirms the joiner's reciprocal Opinion toward the
    -- approver (auth.md "Reciprocation is the joiner's own act").
    -- The accepted back-edge is permanent (invitations.md §2), so
    -- the latch cannot diverge; rebuildable from the mirror.
    reciprocated_at TIMESTAMPTZ,
    -- Latched derived cache of an L1 fact: set when the record
    -- mirror confirms the member's first live Opinion (a non-inert
    -- netted bundle), toward any target — the end of the borrowed
    -- view (api-spec.md Query.borrowedView). Only a landed Opinion
    -- latches; an in-flight one can still expire. Rebuildable from
    -- the mirror.
    first_opinion_at TIMESTAMPTZ,
    -- The member's own dismissal of the vouch-back prompt, for good
    -- and on every device (User.vouchBackDismissed). Authoritative L2
    -- account state, viewer-scoped; set only on the landed row.
    vouch_back_dismissed_at TIMESTAMPTZ,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CHECK ((invite_link_id IS NULL) <> (ask_link_id IS NULL))
);
CREATE INDEX auth_applications_approver_idx
    ON auth_applications (approver_id, approved_at);
CREATE INDEX auth_applications_link_idx
    ON auth_applications (invite_link_id, approved_at);
CREATE INDEX auth_applications_account_idx
    ON auth_applications (account_id);
CREATE UNIQUE INDEX auth_applications_one_open_per_approver_idx
    ON auth_applications (account_id, approver_id)
    WHERE rejected_at IS NULL AND landed_at IS NULL;
CREATE UNIQUE INDEX auth_applications_one_landed_idx
    ON auth_applications (account_id) WHERE landed_at IS NOT NULL;

-- One vouch decision on one path and the act id of the
-- voucher-signed Opinion it prepared — the only Opinions the landing
-- predicate counts (auth.md "Approval and landing"). History is kept:
-- a vouch whose staged Opinion was collected unlanded lapses
-- (lapsed_at) and its path waits again, but a lapsed vouch that lands
-- late still counts, because the collection is not final.
CREATE TABLE auth_application_vouches (
    id              UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
    application_id  UUID        NOT NULL REFERENCES auth_applications(id) ON DELETE CASCADE,
    voucher_id      UUID        NOT NULL REFERENCES actors(id),
    act_id          TEXT        NOT NULL UNIQUE,   -- the prepared Opinion's L1 act id
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    lapsed_at       TIMESTAMPTZ,
    landed_at       TIMESTAMPTZ                    -- the Opinion confirmed in the mirror
);
CREATE UNIQUE INDEX auth_application_vouches_live_idx
    ON auth_application_vouches (application_id) WHERE lapsed_at IS NULL AND landed_at IS NULL;
CREATE INDEX auth_application_vouches_application_idx
    ON auth_application_vouches (application_id);

-- The admission funding of one realization address — the idempotent
-- guard against funding it twice (auth.md "Approval and landing").
-- Keyed by ADDRESS, not account: a burn is never removed, and an
-- account deleted and re-registered with the same key must never be
-- funded again, so the row outlives its account (no cascading FK).
-- Only the inserter of the row requests the burn, across the seam,
-- under request_key; every re-request reuses that key, so the
-- realization burns once. The ingestion pass reads each pending
-- burn's settlement and stamps settled_at — or failed_at when the
-- realization refuses it for good, and the row still stands. A row
-- for the account or its attached address binds the key
-- (attachActorKey refuses from then on).
CREATE TABLE auth_admission_fundings (
    address       TEXT        PRIMARY KEY,
    account_id    UUID        REFERENCES actors(id) ON DELETE SET NULL,
    -- The voucher whose approval claimed the row (the funding rate limit's
    -- audit); null for a repair or the genesis cast.
    triggered_by  UUID        REFERENCES actors(id) ON DELETE SET NULL,
    amount_micro  BIGINT      NOT NULL CHECK (amount_micro > 0),
    request_key   UUID        NOT NULL UNIQUE,  -- the seam idempotency key
    ticket        TEXT,                         -- the realization's ticket once requested
    requested_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    attempts      INT         NOT NULL DEFAULT 0,
    settled_at    TIMESTAMPTZ,
    failed_at     TIMESTAMPTZ
);
CREATE INDEX auth_admission_fundings_pending_idx
    ON auth_admission_fundings (requested_at) WHERE settled_at IS NULL AND failed_at IS NULL;
CREATE INDEX auth_admission_fundings_account_idx
    ON auth_admission_fundings (account_id) WHERE account_id IS NOT NULL;

-- Key backups: client-encrypted signing-key blobs (auth.md §Key
-- recovery). Ciphertext under the device-generated recovery code —
-- the server cannot decrypt, verify, or reconstruct anything from
-- a row. Opt-in; one row per account, replacement overwrites —
-- recovery serves only the newest blob, so replaced rows were
-- never readable again. Blobs are capped at 4 KiB at the API;
-- recovery on a new device is login + code.
CREATE TABLE auth_key_backups (
    user_id    UUID        NOT NULL REFERENCES actors(id) ON DELETE CASCADE,
    blob       BYTEA       NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (user_id)
);

-- The upload proof's challenge (auth.md "Key recovery"): storing a
-- blob is authorized by the actor key, not by the session, so the
-- server issues the nonce the client signs. One live challenge per
-- account — issuing replaces, consuming deletes, which is what makes
-- it single-use. Stored in the clear: unlike a reset token it is not
-- a bearer secret, since holding it authorizes nothing without the
-- key, and its properties — freshness and single use — survive
-- disclosure.
CREATE TABLE auth_key_backup_challenges (
    user_id    UUID        PRIMARY KEY REFERENCES actors(id) ON DELETE CASCADE,
    challenge  BYTEA       NOT NULL,
    expires_at TIMESTAMPTZ NOT NULL
);

-- Device locks (auth.md "Device lock"): the server half of a
-- signed-out device's locked custody, one row per (account, device
-- slot), named by a random id the device holds. Stored as given — it
-- must be released, so it cannot be hashed; a row alone opens nothing
-- without the device's ciphertext. Released behind the current
-- password, never spent by a release, never touched by session
-- revocation; account deletion deletes the rows (crypto-erasure of
-- any slot still locked). released_at is diagnostic only (the last
-- release) and decides nothing. Issues are rate-limited, and the live
-- rows per account capped, at the API (auth.md "Rate limiting").
CREATE TABLE auth_device_locks (
    id          UUID        PRIMARY KEY,
    user_id     UUID        NOT NULL REFERENCES actors(id) ON DELETE CASCADE,
    secret      BYTEA       NOT NULL CHECK (octet_length(secret) = 32),
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    released_at TIMESTAMPTZ
);
CREATE INDEX auth_device_locks_user_idx ON auth_device_locks (user_id);

-- System-actor key custody: the backend-custodied signing seeds of
-- the system actors (substrate.md §8 — custody by design), seeded
-- at genesis (network.md §2). The Genesis Moderator's seed sits
-- here too for the bootstrap's crash-repair path — the operator's
-- own account on the operator's own server; real users' keys are
-- device-held and never appear in this table (auth.md).
CREATE TABLE system_actor_keys (
    actor_id     UUID  PRIMARY KEY REFERENCES actors(id),
    signing_seed BYTEA NOT NULL
);

-- Collective co-signing halves: the backend's half of each
-- act-as-eligible member's 2-of-2 split of the collective key
-- (collectives.md §2). The full key never assembles server-side;
-- the backend co-signs only after checking the member's signed
-- instruction against the governance map. member_id is any actor —
-- a Collective can be a member of a Collective, and custody
-- recurses: the member-side half rides that Collective's own
-- custody arrangement. Deleting the row IS the removal semantics —
-- no membership event forces a re-key.
CREATE TABLE collective_cosign_halves (
    collective_id UUID        NOT NULL REFERENCES actors(id),
    member_id     UUID        NOT NULL REFERENCES actors(id),
    key_half      BYTEA       NOT NULL,
    created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (collective_id, member_id)
);

-- Password resets: one row per requested reset. Single-use,
-- short-lived; only the token hash is stored (same rationale as
-- refresh tokens). Completion sets used_at and revokes all the
-- account's refresh tokens per auth.md §Password reset.
CREATE TABLE auth_password_resets (
    id              UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id         UUID        NOT NULL REFERENCES actors(id) ON DELETE CASCADE,
    token_hash      BYTEA       NOT NULL UNIQUE,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    expires_at      TIMESTAMPTZ NOT NULL,
    used_at         TIMESTAMPTZ
);

-- Email changes: the two-sided proof per auth.md §Email change —
-- a 6-digit code mailed to the original address and a link mailed
-- to the new one. The change applies (user_credentials.email
-- updated) only when both sides are confirmed before expires_at.
-- On the unverified carve-out requires_code is false, no code
-- exists, and the new side's token is also the account's
-- verification token. A change ends once — applied_at, cancelled_at
-- (cancel or supersede), or expires_at passing first — and the
-- ended row stays until the spent-secret sweep, so a late link
-- answers by what ended it. At most one live (unended) row per user.
CREATE TABLE auth_email_changes (
    id                    UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id               UUID        NOT NULL REFERENCES actors(id) ON DELETE CASCADE,
    new_email             TEXT        NOT NULL,
    requires_code         BOOLEAN     NOT NULL DEFAULT TRUE,
    original_code_hash    BYTEA,
    new_email_token_hash  BYTEA       NOT NULL UNIQUE,
    original_confirmed_at TIMESTAMPTZ,
    new_verified_at       TIMESTAMPTZ,
    failed_attempts       INT         NOT NULL DEFAULT 0,
    code_disabled_at      TIMESTAMPTZ,
    cancelled_at          TIMESTAMPTZ,
    applied_at            TIMESTAMPTZ,
    created_at            TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    expires_at            TIMESTAMPTZ NOT NULL
);
CREATE UNIQUE INDEX auth_email_changes_one_live_idx
    ON auth_email_changes (user_id)
    WHERE cancelled_at IS NULL AND applied_at IS NULL;

-- Account deletions: the grace-period state per
-- erasure.md §5 — requested, then confirmed by opening the mailed
-- link, cancellable from any logged-in session until the deadline,
-- executed by the worker after it. executed_at is the execution's
-- claim: one transaction, under the account lock and this row's,
-- that stamps it and redacts the credentials, so a cancel either
-- commits first or finds the row executed. The execution is done
-- when the actor's handle reads redacted-user-{uuid}, which its last
-- transaction writes; an executed row whose actor still carries its
-- own handle is resumed. A requested row has no deadline:
-- confirmed_at and scheduled_for are set together, at the first
-- confirmation. A second request supersedes an unconfirmed one
-- (superseded_at); a confirmed one is never superseded, so at most
-- one request stands per user. token_expires_at ends an unopened
-- link 7 days after the request; a confirmed row's token stays valid
-- through the grace for re-opening. include_content records the
-- content-level opt-in (settable at request, confirmation, or a
-- re-open inside the grace; never cleared). A row ends once —
-- cancelled, superseded, executed, or unopened past its link — and
-- every end answers the same DELETION_TOKEN_INVALID; the spent-secret
-- sweep drops the unexecuted ended rows after retention.
--
-- cause is set exactly on a deletion CoGra carried out itself (auth.md
-- "Deletion by CoGra"). Such a row is written claimed, with the content
-- included, every instant the claim's, and no token, since no link was
-- mailed; the executor finishes it like any claimed row.
CREATE TABLE auth_account_deletions (
    id                  UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id             UUID        NOT NULL REFERENCES actors(id) ON DELETE CASCADE,
    deletion_token_hash BYTEA       UNIQUE,
    cause               TEXT        CHECK (cause IN ('rules', 'legal')),
    include_content     BOOLEAN     NOT NULL DEFAULT FALSE,
    requested_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    token_expires_at    TIMESTAMPTZ NOT NULL,
    confirmed_at        TIMESTAMPTZ,
    scheduled_for       TIMESTAMPTZ,
    superseded_at       TIMESTAMPTZ,
    cancelled_at        TIMESTAMPTZ,
    executed_at         TIMESTAMPTZ,
    CHECK ((confirmed_at IS NULL) = (scheduled_for IS NULL)),
    CHECK ((cause IS NULL) = (deletion_token_hash IS NOT NULL)),
    CHECK (cause IS NULL OR (executed_at IS NOT NULL AND include_content))
);
CREATE UNIQUE INDEX auth_account_deletions_one_standing_idx
    ON auth_account_deletions (user_id)
    WHERE cancelled_at IS NULL AND superseded_at IS NULL AND executed_at IS NULL;
CREATE INDEX auth_account_deletions_due_idx
    ON auth_account_deletions (scheduled_for)
    WHERE confirmed_at IS NOT NULL AND cancelled_at IS NULL AND executed_at IS NULL;

-- Which Terms version each account accepted, and when (auth.md
-- "Accepting the Terms"): one row per account and version, written at
-- registration and by acceptTerms, never changed. Accepting a version
-- covers every earlier one, so the highest number is what an account
-- stands on. Rows go with the account. Only the Terms are accepted: the
-- document column is fixed, there so the foreign key names a version's
-- whole key. An accepted_at before the version's announced_at marks an
-- account registered before versions existed.
CREATE TABLE auth_terms_acceptances (
    user_id     UUID        NOT NULL REFERENCES actors(id) ON DELETE CASCADE,
    document    TEXT        NOT NULL DEFAULT 'terms' CHECK (document = 'terms'),
    version     INTEGER     NOT NULL,
    accepted_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (user_id, version),
    FOREIGN KEY (document, version) REFERENCES legal_versions (document, version)
);

-- That an account passed the age check at registration, and when (auth.md
-- "The age check"). The date of birth is stored nowhere, here or in any
-- other table. Written in the registration's transaction, never changed;
-- the row goes with the account. No row means that register did not make
-- the account, or made it before the check existed.
CREATE TABLE auth_age_checks (
    user_id   UUID        PRIMARY KEY REFERENCES actors(id) ON DELETE CASCADE,
    passed_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- The freezes CoGra put on accounts, one row per freeze and kind, and when
-- each began and ended (auth.md "A frozen account"). The row without an end
-- is the one that stands; a hold that becomes an ordinary freeze ends its
-- row and begins another at the same instant. A row is never rewritten to
-- another kind and never deleted while its account exists.
CREATE TABLE auth_account_freezes (
    id       UUID        PRIMARY KEY,
    user_id  UUID        NOT NULL REFERENCES actors(id) ON DELETE CASCADE,
    kind     TEXT        NOT NULL CHECK (kind IN ('ordinary', 'hold')),
    began_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    ended_at TIMESTAMPTZ,
    CONSTRAINT auth_account_freezes_ends_after_it_began
        CHECK (ended_at >= began_at)
);
CREATE UNIQUE INDEX auth_account_freezes_one_standing
    ON auth_account_freezes (user_id) WHERE ended_at IS NULL;
CREATE INDEX auth_account_freezes_user_idx
    ON auth_account_freezes (user_id, began_at);

-- The posts and comments CoGra removed by themselves (erasure.md §5), one
-- row per piece: what was removed, why, in which case, by which operator
-- and when. The operator's command writes the row, and the server's
-- executor finishes it: finished_at is set only once no version of the
-- piece still shows its words, no act of it holds bytes and every picture
-- of it is held or stands in another piece. Never served and never
-- deleted. The case number and the operator take a number and nothing
-- else, so no text about a person fits. content_id references no table,
-- because the cleanup of a write that never landed deletes its post or
-- comment. author_id has no cascade: the row outlives the account's
-- deletion, which keeps the actor. mark_from is a version id of the
-- piece: at the end of the run a mark counts from this id on. It is the
-- mark the piece wore at the order, or the first id a later version could
-- get.
CREATE TABLE content_removals (
    id          UUID        PRIMARY KEY,
    kind        TEXT        NOT NULL CHECK (kind IN ('post', 'comment')),
    content_id  UUID        NOT NULL UNIQUE,
    node_id     TEXT        NOT NULL,
    author_id   UUID        NOT NULL REFERENCES actors(id),
    cause       TEXT        NOT NULL CHECK (cause IN ('rules', 'legal')),
    case_number TEXT        NOT NULL CHECK (case_number ~ '^C-[0-9]{4}-[0-9]{1,5}$'),
    operator    TEXT        NOT NULL CHECK (operator ~ '^op[0-9]{1,3}$'),
    mark_from   BIGINT      NOT NULL,
    ordered_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    finished_at TIMESTAMPTZ CHECK (finished_at >= ordered_at)
);
CREATE INDEX content_removals_open_idx ON content_removals (ordered_at)
    WHERE finished_at IS NULL;

-- Auth-endpoint throttle state (auth.md "Rate limiting"): one row per
-- (scope, opaque_key). No row holds an address: for a limit counted by a
-- mail or network address the key is that address's HMAC-SHA-256 in hex,
-- under a key derived from the session-signing seed; for the others it is
-- the id itself, in clear: the account's, or the invite link id the
-- request named, counted before any link is looked up. Counted limits use
-- window_start + count as a fixed window; the login backoff uses
-- failures + blocked_until, with window_start doubling as the
-- last-activity mark the GC sweep reads; it deletes a row idle for a day.
-- Postgres rather than a cache tier: auth attempts are low-volume,
-- every attempt already reaches the store, and a single atomic upsert
-- makes concurrent attempts race-proof.
CREATE TABLE auth_rate_limits (
    scope         TEXT        NOT NULL,
    opaque_key    TEXT        NOT NULL,
    window_start  TIMESTAMPTZ NOT NULL,
    count         INTEGER     NOT NULL DEFAULT 0,
    failures      INTEGER     NOT NULL DEFAULT 0,
    blocked_until TIMESTAMPTZ,
    PRIMARY KEY (scope, opaque_key)
);
```

---

### Application registry

```sql
-- Versions: one row per release per client component. Lets the API
-- answer "what's the current version of backend/iOS/Android/web?"
-- and "where are the patch notes for version X?". Append-only —
-- each release adds a row; previous rows stay so past patch-note
-- links remain resolvable.
--
-- Written only by the operator's release CLI (`api --bin release`,
-- development.md "The release CLI"), and a component's row only once
-- that component's artifact is live: the web build serving, the
-- Android build available on its store track. A row is what tells a
-- running client a newer version exists.
--
-- notes holds the release's notes, one entry per line in the order
-- written; patch_notes_url is the release's public page.
--
-- released_by is an optional list of actor UUIDs the release credits
-- (community contributors beyond what the upstream repo's commit
-- history captures — e.g. designers, translators, testers). The
-- frontend resolves each id against actors. Display-only, never an
-- input to ranking or economics. NULL when nobody beyond the
-- commit history is being credited.
CREATE TABLE versions (
    component       TEXT        NOT NULL CHECK (component IN
                                ('backend', 'ios', 'android', 'web')),
    version         TEXT        NOT NULL,
    notes           TEXT[]      NOT NULL
                                CHECK (cardinality(notes) >= 1),
    patch_notes_url TEXT        NOT NULL,
    released_by     UUID[],
    released_at     TIMESTAMPTZ NOT NULL,
    PRIMARY KEY (component, version)
);
CREATE INDEX versions_current_idx
    ON versions (component, released_at DESC);
```

---

### Legal texts

```sql
-- The Terms, the Privacy Policy and the Imprint, one row per version.
-- The number counts up within its document, in the order announced.
-- announced_at is the moment the version becomes readable;
-- applies_from is when it comes into force. The version in force is
-- the highest number whose applies_from has passed; the latest is the
-- highest whose announced_at has. Every version stays, so what an
-- account accepted can always be read back.
CREATE TABLE legal_versions (
    document     TEXT        NOT NULL
                             CHECK (document IN ('terms', 'privacy_policy', 'imprint')),
    version      INTEGER     NOT NULL CHECK (version > 0),
    announced_at TIMESTAMPTZ NOT NULL,
    applies_from TIMESTAMPTZ NOT NULL,
    PRIMARY KEY (document, version),
    CHECK (applies_from >= announced_at)
);

-- A version's text, one row per language (a BCP 47 tag). body is
-- Markdown, its sections from the second heading level down; the page
-- supplies the document's title. The text of a version in use never
-- changes: a change is a new version.
CREATE TABLE legal_texts (
    document TEXT    NOT NULL,
    version  INTEGER NOT NULL,
    language TEXT    NOT NULL,
    body     TEXT    NOT NULL CHECK (body <> ''),
    PRIMARY KEY (document, version, language),
    FOREIGN KEY (document, version) REFERENCES legal_versions (document, version)
);
```

Migrations seed version 1 of each document, in force at once, with
placeholder text that says it is one: the Terms and the Privacy Policy
in English, the Imprint in German and in English, one row each. A later
migration puts the final text in its place before release — the one
change a version's text ever takes.

---

### Honor ledgers

Per-community, append-only, membership-gated
([governance.md §11](../primitive/governance.md#11-honor)).
`community_id` is the issuing community's actor UUID — CoGra
itself is guild #1, and every ledger is keyed by its issuer, so
balances are incomparable across communities by construction.
Reads are membership-gated in the service layer: only a member's
session can query their community's ledger, and no slice or
ranking query path touches these tables — the ranker and miner
slice consume only L1 records, so honor structurally cannot enter
them. The single sanctioned feed read is a community's own named
opt-in feed
([feed-ranking.md §10](../primitive/feed-ranking.md#10-the-default-feed-and-named-feeds)).

```sql
-- Honor entries: never updated, never deleted. Freeze-on-expulsion
-- is enforced by the membership check at read and issuance time,
-- not by touching rows — a frozen ledger is inert, not erased.
-- The issuance vocabulary (kinds, amounts, who may issue) is a
-- governed policy owned by governance.md §11; ref_id points at the
-- authorizing record where one exists.
CREATE TABLE honor_entries (
    community_id UUID        NOT NULL,
    member_id    UUID        NOT NULL,
    amount       NUMERIC     NOT NULL,
    kind         TEXT        NOT NULL,
    ref_id       BYTEA,
    created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX honor_entries_member_idx
    ON honor_entries (community_id, member_id, created_at);
```

---

## What Postgres is never authoritative for

- **The graph.** Records, stances, membership, ownership, roles —
  L1's. The mirror and every overlay table are caches; where they
  could disagree with the records, the records govern.
- **Feed ordering / ranking.** Computed at query time by the
  ranker from viewer-rooted paths over records — no materialized
  scores, no popularity counters. Overlay tally caches exist for
  *display* (a Proposal's live count is a frontend courtesy); the
  binding tally is the epoch-quantized fold over ballot records
  ([proposal.md](../instances/proposal.md)).
- **Money.** Balances, escrow, transfers live on the CGT rail;
  the admission balance is the realization's, read as `B_i`. Postgres
  holds pointers and bookkeeping, never amounts that bind.
- **Payload integrity.** The content witness is L1's evidence;
  the carriage tables hold bytes, content nonces and salts that
  verify against it, and deletion is payload removal — the witness and the
  structural record remain.

---

## Notes

### author_id is a cached derivation — except for media_attachments

The `author_id` columns on `posts`, `comments`, and `chat_messages` are
caches: authorship is intrinsic to the signed L1 record
([authorship.md](../primitive/authorship.md)), so the column is a
projection of the mirror. If Postgres ever disagrees with the
records, rebuild from the records.

`media_attachments.author_id` is the **exception**: Media is not a graph
node, so there is no graph-side authorship derivation to cache. The
column is Postgres-native source of truth. If it gets corrupted, the
recovery path is object-storage ACLs / upload logs — not the graph.

### media_attachments.options shape

JSONB display-layout hints. Every row carries a top-level `v`
integer naming the shape revision; service-layer migrations rev
the value and readers fall back when they see a `v` they do not
understand.

**v1 keys** (all optional unless noted):

| Key            | Type             | Purpose                                                  |
|----------------|------------------|----------------------------------------------------------|
| `v`            | integer (req'd)  | Shape revision. `1` for the current shape.               |
| `aspect_ratio` | string `"W:H"`   | Container ratio so layout reserves space before load.    |
| `duration_ms`  | integer          | Media duration in milliseconds (video/audio).            |

Unknown keys are tolerated — a future v2 may add fields a v1 reader
silently ignores. Removing or renaming a key is a `v` bump.

Validation lives in the service layer that writes the row. A
Postgres-side CHECK was rejected as too rigid for a field expected
to evolve.

`duration_ms` is written at ingest from the bytes themselves —
the movie duration an MP4's header states, or the sum of an
animated WebP's frame durations. A single-frame picture has none
to state, so it reads null.

A video's cover (the poster) is a `cover_media_id` foreign key to
`media_attachments` on the **junction row**, beside `alt_text` — a
parent-version fact about the placement, not a property of the
asset, which is why an edit can name a different cover without
touching a clip whose row is immutable once ready. An entry may
not name itself as its own poster. `cover_taken` sits beside it on
the same terms, caching manifest key 4: true when the poster is a
frame taken from the clip rather than a still the author chose, and
never true on a row without a poster. The poster is redacted with its
video and the removal cascade can see the link. The junction-side
`is_cover` is a different concern: it selects which attachment leads
a multi-asset parent.

The orphan sweep counts both junctions' cover columns as references
like any other, so a poster survives as long as a version naming it
— without those probes the sweep would collect the cover of a clip
that is still there.

### User-scoped FKs are defense-in-depth, not deletion mechanics

Every user-scoped table (`auth_refresh_tokens`,
`auth_password_resets`, `auth_email_changes`,
`auth_account_deletions`, `auth_key_backups`,
`auth_key_backup_challenges`, `auth_device_locks`,
`auth_terms_acceptances`, `auth_age_checks`,
`auth_account_freezes`, `user_view_log`,
`user_hidden_actors`, `chat_read_state`, `user_bookmarks`,
`user_notifications`, `user_notification_state`,
`user_preferences`) carries
`user_id REFERENCES actors(id) ON DELETE CASCADE` (`user_hidden_actors`
names it `viewer_id`). That these
rows exist only for user-kind actors is a service-layer fact
(only a login mints them), not a constraint. Account deletion
does **not** remove the `actors` row or its credentials — PII
is redacted in place per
[erasure.md §2](../instances/erasure.md#2-account-deletion-two-redaction-levels)
— so `ON DELETE CASCADE` does not fire on account deletion, which
deletes the user-scoped rows it means to delete explicitly. Two
flows delete an `actors` row, both for accounts with nothing on L1:
the reaper's sweep of never-verified accounts
([auth.md "Reaper"](auth.md#approval-and-landing)) and an unfunded
applicant deleting itself
([auth.md "Self-service deletion"](auth.md#self-service-deletion-handoff-out)).
There the cascade is the whole-account delete they intend; the
non-cascading `staged_writes.actor_id` is deleted first. The FK
exists to prevent orphans from buggy code paths and to give an
operator running an explicit `DELETE` (e.g. emergency cleanup) a
single command that takes the user's private state with them.

Every other actor-reference column (`author_id` everywhere,
`auth_invite_links.inviter_id`) is likewise a real FK to
`actors(id)` — see the next note. `user_hidden_actors.hidden_id`
cascades: a reaped or applicant-deleted account no longer exists to
hide, and a hide of it must not wedge the delete; a member's erasure
keeps its `actors` row, so other readers' hides of a deleted account
stand.
`user_notifications.actor_id` cascades too: an applicant row is the
actor of its approver's APPLICATION_APPROVABLE row, and a
non-cascading FK would wedge the two whole-account deletes above. A
member is erased in place, so rows naming it stand and read the
deleted form.

### author_id — one foreign key, still a cache

Every `author_id` references `actors(id)`: one identity table for
every actor kind means one FK target, and an actor's kind lives on
its row — adding a kind is a `CHECK` change, never schema churn on
the referencing tables.

The FK constrains the cache to existing actors; it does not make
it truth. For posts/comments/chat_messages the column is a cache
of the record's intrinsic author (the note above); for
media_attachments it is Postgres-native truth.

Reads that need the author join once:

```sql
SELECT p.*, a.handle, a.kind
FROM posts p
JOIN actors a ON a.id = p.author_id;
```

### target_id + target_type — discriminator, not foreign key

`comments.target_id` references either `posts.id`, `comments.id`,
`chats.id`, `chat_messages.id`, or `items.id` — see
[edges.md §2 Containment](../primitive/edges.md). A standard SQL
foreign key can't point to five tables, so the table carries a
`target_type` discriminator with a `CHECK` on the same five values
the graph uses.

The records are the source of truth here too: a comment's parent
is the target of its Review record
([comment.md](../instances/comment.md)). Postgres `target_id` is a
cache of the mirror. Same cache-rebuild rule as `author_id`: if
the cache disagrees with the records, rebuild from the records.

This is also why old `posts(id) ON DELETE CASCADE` and a separate
`parent_comment_id` column are gone: content nodes are never
deleted (per [layers.md §5](../primitive/layers.md#5-deletion-policy)),
and reply chains are causal chains of Review records — Postgres
doesn't need a parallel column.

### Why parents point at attachments

Many parent types attach media: posts (galleries), comments,
chat messages, items, plus 1:1 cases (user avatar, collective
avatar, chat picture). The natural query is always parent →
attachments ("show me the media for this post"), never the
reverse. So:

- `media_attachments` holds **asset metadata only** — no parent
  reference on the asset itself. The asset row is a pure asset,
  reusable across the uploader's own parents.
- 1:N parents reference attachments via per-parent **junction
  tables** (`post_attachments`, `comment_attachments`,
  `chat_message_attachments`, `item_attachments`). One row per
  attachment-on-parent. Per-relationship facts (`display_order`,
  `is_cover`) live on the junction, not on the asset.
- 1:1 parents reference attachments via a direct FK column on
  their version rows (`actor_profile_versions.avatar_id`,
  `chat_versions.image_id`).

Junctions cost more rows than an array column would, but each
junction row is FK-enforced, supports per-relationship metadata
without table churn, and makes "find all parents using
attachment X" a normal indexed lookup (relevant for ownership
tracing on account redaction — see
[erasure.md](../instances/erasure.md)). That lookup is indexed
because each junction carries an explicit index on
`attachment_id`: the primary key leads with the parent, and
Postgres neither skip-scans nor indexes a foreign key on its own,
so the reverse direction is a sequential scan until the index is
declared. The same index serves the foreign-key check every
`media_attachments` delete performs, which redaction runs in
bulk.

An asset row is **immutable after upload**. There is no update
surface for one, and a different crop is a new asset rather than
an edit of an old one. A description is not the asset's to hold:
alt text rides the payload envelope and the junction row caches
it per version, so writing or correcting one is a new version of
the parent and the bytes never move again. That is what makes the
served bytes cacheable forever and what lets a reader treat a
digest as a permanent name for them.

**Anti-hijack** is enforced at the API layer: when a parent
references an attachment, the API checks
`attachment.author_id == parent.author_id` before writing the
junction row or FK.
Cross-author re-use of media isn't supported through this path —
sharing someone else's content goes via linking to their post,
not by referencing their asset directly.

---

## ID Strategy

1. UUIDs for L2 rows are generated in the **API layer** (Rust),
   not by the database, and are the join key across CoGra's
   tables and payload fields.
2. Mirrored L1 records keep **L1's own record identifiers**,
   stored verbatim — the mirror never re-mints identity (see "The
   record mirror" above). The `actors` table joins the two worlds:
   row UUID ↔ actor public key + address.
3. Postgres uses `UUID` as the primary key type with a `DEFAULT
   gen_random_uuid()` fallback, but the API always supplies it explicitly.
   (Exception: hashtags drop the DEFAULT — see "Node identity strategies"
   below.)

---

## Node identity strategies

Different node types have different *kinds* of identity. The data model
uses three strategies, chosen per type based on what the node
fundamentally *is*.

### Type 1 — Identity is a canonical string

A node whose existence *is* a string concept. Two creations of the same
string should converge on one node, no matter where in the graph (or
which forked instance) they happen.

- **Hashtag**: a hashtag is its name. `#bot-defense` is one concept; the
  Postgres table forbids two rows with the same canonical name.

For these types, the UUID is **content-addressed**: derived
deterministically from the canonical string via
`UUIDv5(HASHTAG_NAMESPACE, canonical_name)` with a fixed project-scoped
namespace UUID. Same name → same UUID *across any instance or fork*. The
UUID is mathematically redundant with the name, but it remains the
database key and the stable handle CoGra's tables and payloads
carry for the Type ([hashtag.md](../instances/hashtag.md) — the L2
naming service).

The canonical-name normalization (currently for hashtags: lowercase, no
`#`) is **load-bearing**: it determines what counts as "the same"
hashtag. Changing the normalization later would invalidate previously-
minted UUIDs. Treat the normalization as part of the schema, not a UI
affordance.

The namespace UUID is fixed at the project level and **never changes**.
Changing it would break every previously-derived hashtag UUID.
Implementation MUST commit the namespace value to source so all
instances and forks compute identical UUIDs.

The Postgres `hashtags` table enforces the derivation at the schema layer
via `CHECK (id = uuid_generate_v5(namespace, name))` — defense-in-depth
against a buggy service layer. Requires the `uuid-ossp` extension and the
same namespace literal as the source-committed value.

Federation across separated instances of these types requires **no
reconciliation** — instances independently compute the same UUIDs from
the same names by construction.

### Type 2 — Identity is a chosen handle (display label)

A node that has a UNIQUE display handle within an instance, but the
handle is a label, not the deep identity. Two separate humans named
"alice" are two different users; they should not collapse to one node
just because they picked the same handle.

- **Actor** (user, Collective, system actor): identified by
  `actors.id` (UUID). `handle` is UNIQUE per instance across all
  kinds — one namespace, so a mention resolves to exactly one
  actor — but the handle is a label, not the identity: two
  separate humans named "alice" are two different actors and
  never collapse.

UUIDs for these types are **random** (`gen_random_uuid()`). The UNIQUE
constraint on the handle prevents within-instance collision.

Federation across separated instances requires explicit reconciliation
for the handle: instance A's `@alice` and instance B's `@alice` could be
the same person or two different people. A federation protocol must
decide. Tracked as a forward question in
[open-questions.md](../open-questions.md) (Q15).

### Type 3 — Identity is per-creation

A node that is a discrete thing brought into existence at a specific
moment. There is no canonical concept the node "represents"; every
creation is its own node.

- **Post, Comment, ChatMessage**: a piece of content authored at a
  specific time. Two posts with identical text by different authors are
  different posts.
- **Chat**: a conversation container. Two chats with the same title are
  different chats.
- **Item**: a goods entry.
- **Overlay rows** (Proposal): a machinery instance brought into
  existence by one creation act.

UUIDs for these types are **random**, minted in the API layer at
prepare and carried in the payload envelope's guild map — that is
how the graph and Postgres share them, and the L1 witness over the
envelope is what proves the binding ("The payload envelope"
above). There is no UNIQUE constraint on any user-facing field;
identity is the UUID alone. The entity row's `l1_node_id` column
joins the two worlds in the other direction.

Federation across separated instances requires reconciliation only for
*cross-references* (e.g. a post in instance A referenced by content in
instance B). Same Q15 as type 2.

### When adding a new node type

Decide which strategy applies first. The choice determines the schema
(UNIQUE constraint? content-addressed UUID? random UUID with no
constraint?) and the cross-instance behavior (free dedup vs.
reconciliation needed). Recording the strategy alongside the new node
type in [nodes.md](../primitive/nodes.md) keeps the conscious choice
visible to future readers.
