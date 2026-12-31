# Architecture · `spec:implementation:architecture`

## Overview

CoGra is a Layer 2 service on **PeerNetworks Layer 1**: a social
platform whose binding facts — actors, content, stances, membership,
ownership — live as records on the shared L1 graph, and whose feed
ranking is driven entirely by that graph and explicit user
interactions, never AI
([substrate.md](../primitive/substrate.md)). What CoGra itself
operates is deliberately small:

- **One database.** A single PostgreSQL instance holds everything
  CoGra stores: the **record mirror** (a rebuildable cache of the
  L1 records CoGra traverses), the **overlay** (Proposal tally
  state and the network parameter carrier — caches over L1
  records and published fold rules), and CoGra's authoritative L2
  state (display content, identity association, honor ledgers,
  staged applicants, operational metadata).
  [data-model.md](data-model.md) is the schema;
  [graph-db-options.md](graph-db-options.md) records why no graph
  database is in the stack.
- **The media service** — a standalone S3-compatible object store
  holding media bytes, verifiable against the digests committed in
  payload envelopes
  ([substrate.md §7](../primitive/substrate.md#7-payload-carriage)).
  Its own service with its own volume and lifecycle: never inside
  the API process, never in Postgres. The API is a client of it
  and readers fetch from its origin directly.
- **The CGT rail** — the chain carrying CoGra's reward economy:
  balances, escrow, transfers, payouts. The graph carries pointers
  to it, never amounts ([ledger.md](ledger.md)).

Two external surfaces complete the picture. **Layer 1** accepts
CoGra's relayed records and publishes the accepted acts per epoch
in their authoritative order `𝒬_k`. **A realization of the burn
primitive** beneath it is read-only: CoGra consumes the admission
balance `B_i` through L1's interface. The two moneys never mix —
admission money is the realization's, reward money is CGT on
CoGra's own rail.

Vocabulary used throughout: **display content** is what UIs render
(bodies, names, galleries); **operational metadata** is what
drives flows without being rendered (staging state, moderation
flags, retention bookkeeping). Both are Postgres rows. Neither is
ever what a record *is* — that is always the L1 record itself.

---

## At a glance

```
┌────────────┐   GraphQL    ┌───────────────────────────────┐
│   Client   │ ───────────► │          API (Axum)           │
│ (holds the │ ◄─────────── │   prepare · relay · serve     │
│ actor key, │              └───────┬───────────────┬───────┘
│   signs)   │                      │               │
└────────────┘              ┌───────▼───────┐  ┌────▼─────┐
                            │  PostgreSQL   │  │  Media   │
                            │ record mirror │  │ service  │
                            │ overlay + L2  │  │ (S3 API) │
                            │     truth     │  └──────────┘
                            └───────▲───────┘
                                    │ ingest accepted records
       relay proposals + approvals  │
                    ┌───────────────┴───────────────┐
                    │     PeerNetworks Layer 1      │──► B_i (burn value,
                    │          (external)           │    read-only)
                    └───────────────────────────────┘

        CGT rail (chain): reward money — the graph and the
        stores hold pointers to it, never amounts (ledger.md).
```

| Concern | Choice |
|---|---|
| Backend language | Rust — latest stable toolchain (`rust-toolchain.toml` tracks `stable`), 2024 edition |
| API | Axum + async-graphql |
| Store | PostgreSQL 19 (SQLx) — record mirror, overlay, L2 truth |
| Media | A standalone S3-compatible object store, digest-verified against payload envelopes |
| Graph substrate | PeerNetworks Layer 1, behind one interface boundary |
| Admission balance | Burn value `B_i` from a realization, consume-only |
| Money store | CGT rail — on-chain ledger ([ledger.md](ledger.md)) |
| Android app | Kotlin + Jetpack Compose ([android.md](android.md)) |
| Web app | Next.js + React + TypeScript ([web.md](web.md)) |
| API contract | exported `schema.graphql` → Apollo Kotlin and GraphQL Code Generator codegen |
| Ranking core | `ranker` crate — one implementation for the ranker container, miner, and device |
| Local dev | Docker Compose |
| CI | GitHub Actions |

---

## Repository layout

One repository holds everything: `crates/` (the Rust backend),
`android/` (the Android app — [android.md](android.md)), `web/`
(the web app — [web.md](web.md)), `docs/` (the design docs), plus
`migrations/` and `docker/`. The monorepo is deliberate:

- **One docs source.** The design docs govern backend and frontend
  alike; a second repo would mean copies that drift.
- **The `ranker` crate is a path dependency** for all three of its
  consumers — ranker container, delegated miner, Android bindings
  ([miner-api.md "Transport"](miner-api.md#transport)) — with no
  publishing step and no cross-repo versioning.
- **Contract changes are atomic.** A spec change, its backend
  implementation, the regenerated `schema.graphql`, and the client
  update land in one PR.

Assistant rules are nested: the root [CLAUDE.md](../../CLAUDE.md)
holds the shared and backend rules; `android/CLAUDE.md` and
`web/CLAUDE.md` hold the platform-specific ones.

---

## Design Principles

### 1. Layer 1 owns the graph

Every binding fact is an L1 record: priced, signed, witnessed,
epoch-stamped, visible to every other L2. Nothing CoGra stores is
authoritative about the graph — the record mirror is a cache (it
may lag, it must never diverge, it is rebuildable from the
published ordered sequence, with the payload mark read from CoGra's
carriage), and the overlay caches published fold rules
(the charter's parameter schedule, Proposal tallies,
`network_role` marks). Where a local table and the L1 record could
disagree, the record governs — and because every binding value is
recomputable from public records, a distrusting participant can
audit CoGra's reads without CoGra's help.

### 2. One store, partitioned by truth relationship

**Invariant** — the decision rule, per
[substrate.md §3](../primitive/substrate.md#3-cogras-stores):
what a record **is** lives on L1; what it **shows** lives in
Postgres; what it **weighs** is recomputed from records. Within
Postgres the schema keeps three kinds of state apart — mirror
tables (L1's truth, cached, the payload mark read from CoGra's
carriage), overlay tables (CoGra's own
machinery, itself derived from public records), and authoritative
L2 tables (identity association, display content, honor ledgers,
staged applicants). Money sits in none of them; payload bytes,
their content nonces and salts sit in the carriage tables, and
media bytes in the media
service ([data-model.md](data-model.md)).

### 3. Writes are client-signed, backend-relayed

The signing key is the actor's own, lives on the device, and never
enters CoGra custody; the backend prepares, relays, and confirms
but cannot author ([substrate.md §6](../primitive/substrate.md#6-authoring-path-and-admission)).
Custody exceptions — system actors and Collective co-signing — are
design facts, not conveniences
([collectives.md §2](../instances/collectives.md#2-custody),
[auth.md](auth.md)). The mechanics are [below](#the-write-path).

### 4. All ranking comes from the graph

**Invariant:** the feed is computed at query time from
viewer-rooted forward paths over L1 records — no materialized
counters, no popularity scores, no algorithm-driven signals
stored anywhere. Inbound
records never shape the viewer's feed; global statistics enter as
tie-breakers only. The algorithm belongs to
[feed-ranking.md](../primitive/feed-ranking.md); this doc covers
only where it runs (per-viewer, off the central hot path).

### 5. The seam is one boundary

All Layer 1 access — relaying signed records, ingesting accepted
records, reading the `B_i` export and the published θ price the
write-rule pre-check estimates against, requesting the admission
fund's burns and reading their settlement — flows through a single
interface in the backend. Nothing else in the codebase speaks to
the substrate. That keeps the substrate swappable behind a stable
contract (the client-direct transport of the decentralized phase
crosses the same seam — [roadmap.md](roadmap.md)) and keeps every
L1 assumption in one auditable place.

---

## Components

### `crates/api`

The public-facing binary. Responsibilities:
- Starts the Axum HTTP server
- Hosts the async-graphql schema at `/graphql`
- Hosts the GraphQL playground at `/playground` (dev only)
- Bounds the work in flight before any GraphQL parse: a cap on
  requests served at once, a total time for every request but an
  upload, and an idle bound on every request body
  ([api-spec.md "The HTTP stack bounds the work in flight"](api-spec.md#the-http-stack-bounds-the-work-in-flight))
- Orchestrates the write path (prepare → seal → approve →
  confirm) and the read paths; owns the L1 boundary interface
- Calls `postgres-store` to fulfill resolvers
- No business logic in resolvers — it orchestrates, it does not
  decide

### `crates/l1-standin`

The substrate behind the seam until PeerNetworks Layer 1 ships
([roadmap.md "The stand-in and the swap"](roadmap.md)).
Implements the host side of the
[layer1-interface.md](../primitive/layer1-interface.md) contract —
formation checks against the edge census, the admission handshake
(verify, salt, seal; approval witness), the authoritative order and
its keys of record, edge-projection maturity, the θ-debit ledger, and
epoch publication — with the two documented simplifications (money
as numbers, standing stubbed). The stand-in mirrors the substrate
contract as the L1 side defines it — where a bilaterally agreed
edition supersedes the mirrored copy, the code follows the
agreement — and enforces nothing CoGra-specific beyond its author
check: it refuses to seal a proposal whose key does not give the
stated author, where Layer 1 leaves which key speaks for an Actor
to the deployment's own rule. CoGra's own restrictions live in L2
prepare and folds, keeping the delta at the swap as small as
possible. It owns its own `l1_*` tables in the shared Postgres
instance: they play L1's role, nothing outside the crate touches
them, and the whole crate is replaced at the swap.

### `crates/postgres-store`

The PostgreSQL access layer. Responsibilities:
- Owns the `sqlx::PgPool`
- Exposes typed Rust functions for every SQL query — mirror,
  overlay, and L2 tables alike
- All SQL strings live here, nowhere else
- Manages migrations via SQLx

### `crates/common`

Shared types with no external dependencies. Responsibilities:
- Domain model structs (record families, envelope fields, account
  state)
- Shared error types
- No database or HTTP logic

### `crates/ranker`

The feed-ranking math as a pure library: `FeedSlice` +
`RankParams` in, ordered `FeedEntry` list out — the logical
contract pinned in [miner-api.md](miner-api.md). No IO, no
connection pools, no GraphQL. It consumes raw L1 edge records and
folds per-author net stances itself
([feed-ranking.md](../primitive/feed-ranking.md)). One
implementation serves every deployment
([miner-api.md "Transport"](miner-api.md#transport)): wrapped by the
standalone ranker container (never run inside `api`), which a
delegated miner also uses, and bound into the Android app via UniFFI.

### `crates/ranker-server`

The standalone ranker container, binary `cogra-ranker`: the `ranker`
crate behind a small GraphQL schema of its own — `rank` and
`rankSearch` at the id level, exported as the checked-in
`ranker-schema.graphql` that the api's relay generates its client
from. It fetches the viewer's slice and the governed ranking
parameters back from the api as any anonymous reader (`API_URL`) and
listens on `RANKER_BIND`. It holds no session, no database handle, no
secret and no state, and it is never a dependency of `api`. Its HTTP
surface carries two of the api's bounds, for its one caller: a cap on
requests served at once and a total time per request
(`RANKER_SERVE_MAX_IN_FLIGHT`, `RANKER_SERVE_TIMEOUT_MS`).

### `android/`

The reference frontend — Kotlin + Jetpack Compose, with the typed
GraphQL client generated from `schema.graphql`. It holds the
member's actor key and performs both signing steps of every
write — pre-commitment and approval ([android.md](android.md)). Stack reasoning, module layout, the
UniFFI binding, and the test story live there.

### `web/`

The second frontend — Next.js + React + TypeScript, with typed
operations generated from the same `schema.graphql`. It serves
everyone the Android app doesn't reach and gives CoGra linkable,
server-rendered pages; the actor key is held in WebCrypto custody
and performs the same two signing steps ([web.md](web.md)). Stack
reasoning, contract mechanics, and the test story live there.

---

## The write path

[substrate.md §6](../primitive/substrate.md#6-authoring-path-and-admission)
owns the flow's semantics — the admission handshake carries two
signatures per act, both by the author's device key; this is the
system view of the five steps:

1. **Prepare** (backend). Validate the gesture against L2 policy
   and envelope conformance, pre-check the write rule (below),
   assemble the canonical proposal — act body, payload envelope,
   dependency list in canonical order (strictly ascending by act
   identifier in the reference encoding's componentwise order —
   author by bytes, then sequence as a number, then family by bytes
   — so duplicate-free, ``def:graph:dependency-list-order``) — and
   store it as a **staged write** (Postgres
   row; payload bytes ride the row until confirm promotes them
   into carriage). Return the
   proposal to the client.
2. **Pre-sign** (client). The device runs the **intent check**
   before the first pre-signature of a batch: it rebuilds, from the
   form state of the gesture, what every act's structural body must
   be — family, author, endpoints, the picked parameters, license,
   asserted parents — and what its payload envelope must decode to,
   read by the device's own decoder: the node it binds to, every
   text field after the server's own normalization, the gallery in
   order with each entry's description, poster and both digests
   (the rendition read at READY, the upload digest the device
   computed), the self-mark, and a profile's fields. It refuses the
   whole batch on any extra, missing, or differing write. A severance-shaped
   batch, whose counter-records the server computes, is checked as a
   property instead: every record toward the shown target, each
   value in range, as many records as the cost shown, and the shown
   raw sums plus the batch netting to exactly `(0, 0)`. The staged
   admission Registration is the one named exemption: the backend stages
   it at approval and the device holds no form for it, so it runs
   the transport checks alone. An act carried with an application
   is checked at its prepare, where its form exists, and the device
   keeps the verified proposal's digest, dependencies excluded; at
   the landing it signs only a proposal that still digests to it,
   the landing's appended dependencies aside. A landing seen on a
   device that holds no such digest refuses the whole released
   batch; no family is exempt. Then the device draws a fresh
   content nonce and dependency nonce, forms the two pre-digests,
   and signs the proposal pre-commitment; the key never leaves it.
3. **Relay and seal** (backend ↔ L1). The backend carries the
   content pair — the payload and its content nonce — so it first
   runs the carriage checks on it (both nonces 32 bytes, the two
   nonces distinct, the content nonce not already used by its
   author, the payload within M_payload) and refuses a failing pair
   before anything reaches L1 ([data-model.md "Act payload
   carriage"](data-model.md#act-payload-carriage)). It submits the
   proposal through the L1 boundary without the pair: the content
   pre-digest it forms from the payload and the content nonce,
   beside the dependency list and the dependency nonce. The L1 host
   runs the act checks — among them a dependency list strictly
   ascending by act identifier and free of the act itself —
   verifies the pre-commitment,
   adds the projection salts, and
   returns the sealed **verified act**, stored on the staged write.
4. **Approve** (client, then backend). The device verifies the
   host seal, the exact returned body and pre-commitment, the
   editions, the content commitment over the content pre-digest it
   recomputes from its own payload and content nonce, and the
   dependency commitment over the dependency list, then signs the
   **approval witness** over the act alone — its body and both
   commitments, not the seal, where the stand-in differs from the
   interface document
   ([l1-swap.md §3.2](l1-swap.md#32-the-handshake-the-clients-speak))
   — only then is the act orderable. The backend checks the approval
   as the host would, relays it and drives retries across epoch
   boundaries. It records on the staged write
   that an approval is being sent, with the approval itself, before
   it calls the host, and only
   the host's definite refusal takes that mark back: a crash or an
   unknown outcome leaves the write marked as possibly orderable,
   and the write reads `APPROVAL_UNCONFIRMED`, never
   `AWAITING_APPROVAL`, until the host's answer is recorded or the
   act lands — the
   acceptance and the `relaying` state in one transaction. A failure
   after the mark that is not a definite refusal is answered as
   `APPROVAL_OUTCOME_UNKNOWN`, apart from every "did not work"
   ([api-spec.md "The write flow"](api-spec.md#the-write-flow)).
   The ingestion pass then sends the stored approval again itself,
   with a per-write back-off from the pass interval to five minutes,
   until its stop rule ends it — today the host's answer, the
   landing or the write's expiry, never a redaction's reap — and deletes
   the stored approval at the stop
   ([data-model.md "Staged writes"](data-model.md#staged-writes)).
   The signing device may send the same approval again beside it:
   the host's approve is idempotent.
   Both signatures cover the
   act, so the relay cannot alter it, and the stand-in refuses to
   seal a proposal whose key does not give the stated author, so
   the relay cannot author one unasked.
5. **Confirm** (ingestion). When the accepted act arrives in the
   mirror, the staged write is promoted: the content pair and its
   salt become permanent carriage, display rows drop their pending mark, flow
   state advances. A staged write that never completes the
   handshake and lands is garbage-collected — staged payload
   included — after a bounded number of epochs (an operational
   parameter, [data-model.md](data-model.md)). Its author ends a
   staged opinion, walk-back or vouch sooner by withdrawing it, until
   its approval is sent. An approved act has
   no expiry at the host, so the collection never takes a write
   whose approval may have reached it: only its landing, or the
   host's answer to the same approval sent again, settles it —
   except when a dependency it declares is dead (expired with no
   approval sent or accepted), for then the host can never order
   it. An
   expired row that holds such an approval all the same keeps its
   structure, with its dependency opening, and its content pair
   moves into carriage; its late record promotes like any other,
   whole or reduced
   ([data-model.md "Staged writes"](data-model.md#staged-writes)).

Staged content is served, not withheld. From the pre-commitment
signature onward a staged write's display rows are readable by
everyone, carrying a pending mark until confirm
([substrate.md §6](../primitive/substrate.md#6-authoring-path-and-admission));
the read paths order them ahead of the newest landed record,
since a pending write has no key of record yet.

### Atomicity

Flows that touch only L2 state run in **one Postgres
transaction** — a single commit boundary; partial-failure
choreography across stores does not exist here. Flows coupled to
an L1 record never pre-commit their effects: everything that
depends on the record landing stays staged until confirm, and
there is no distributed transaction with L1 — whether a record
lands is L1's fact alone, learned through ingestion.

### Write eligibility and account states

Prepare pre-checks the two-gate write rule over the mirror's
current state — W1 solvency, W2a the individual stamp wall, W2b
the averaged door
([substrate.md §6](../primitive/substrate.md#6-authoring-path-and-admission)).
W1 is decided on the exact integers the ledger holds: the balance
and θ cross the seam in micro-units, and a batch's price is their
checked product, so a balance of exactly θ × acts writes
([layer1-interface.md §13.2](../primitive/layer1-interface.md#132-replay-verification-and-verdict-certificates)).
A failed check is a normal, visible account state, not an auth
failure: authentication gates the *service*, write standing gates
the *graph* ([auth.md](auth.md)). The product surfaces the state.
On L1 an insolvent actor (W1) restores capacity by committing
further burns, and the stand-in honours them; CoGra has no
member-facing top-up — the operator's `l1-dev burn`
([development.md](development.md#the-l1-dev-cli)) raises one
account's budget — and the admission burn is sized so that an
account does not run out while the stand-in runs
([development.md](development.md), `ADMISSION_BURN_MICRO`).
Re-crossing the wall (W2a) needs the recomputed standing to pass
it, which neither new burns nor admissible vouch-positive
connections guarantee (``thm:epoch:burn-response``).
Who funds the debits is economics
([economics.md](../primitive/economics.md)).

---

## The read paths

### Record ingestion (the mirror contract)

Per epoch, the backend ingests the accepted ordered act sequence
`𝒬_k` through the L1 boundary and appends it to the mirror
tables — each record with its key of record (epoch, position), the
act time it carries and its replay floor (the act's approval — the
approved body, both commitments, the public key the record maps both
signatures to and the approval witness — and the seal attestation
beside it — the signed pre-commitment, the formation editions, the
frame version and the host seal), each epoch with its approval form
and its asserted boundary timestamp
(the host's assertion, checkable only for consistency with the
published duration bounds) —
advancing a stored epoch cursor. The contract is
exactly the mirror's truth relationship: it may lag L1; it must
never diverge; it is rebuildable from the published sequence,
with the payload mark read from CoGra's carriage, so ingestion
state is never precious. The staged writes whose records the epoch
holds are marked landed in the transaction that appends it and
advances the cursor; every pass also marks a staged write whose
act an earlier epoch already holds. The rest of the confirmation
(§ above) and overlay fold updates (tallies, the parameter
carrier, role marks) are driven off the same ingestion pass.

### Feed query

A personalized feed splits across two locations: the central
backend serves the **data**; the viewing user's device computes
the **ranking**. The split is structural, not an optimization —
per-actor ranking cannot run on the central hot path at any real
user count
([feed-ranking.md §11](../primitive/feed-ranking.md#11-where-ranking-runs)).

1. **Slice** — the backend expands hop-by-hop from the viewing
   user over the indexed record tables, forward-only and bounded
   by the dust floor χ (weight-bounded, not hop-bounded), and
   returns the slice as raw L1 edge records per the slice contract
   ([miner-api.md](miner-api.md)).
2. **Rank** — the client, the server's ranker container, or a
   delegated miner filters and ranks the slice with the `ranker`
   core.
3. **Render** — the client fetches display content for the top-N
   items and batches viewed IDs back to the view log on natural
   checkpoints.

The backend never ranks; ranking and filtering run in the standalone
ranker — on the viewing user's device by default, or in the server's
own ranker container, or at a delegated miner — all running the same
algorithm.

---

## Genesis bootstrap

The L1-side genesis sequence belongs to
[network.md §2](../primitive/network.md#2-creation): the genesis
admission burns, the Genesis Moderator's Registration, the system-actor
and Treasury Registrations, the endorsement Opinions, the Charter,
and the genesis role Tag land as the instance's first accepted
records. The bootstrap is the one write that escapes the
actor-gesture-or-governance rule — the out-of-graph-authority
invariant stated there; every subsequent change runs through
governance.

The bootstrap binary performs the CoGra-side seeding around those
records: the reserved Type keys (content-addressed UUIDv5 via the
naming service — [data-model.md](data-model.md)), the operational
parameter carrier initialized from the Charter's genesis payload,
and the operator account's service rows. It also finishes the
Genesis Moderator as a **person's account** — the operator carries
every global-moderation duty until a second moderator exists, so
the account must be reachable through the product: login
credentials from `GENESIS_EMAIL` / `GENESIS_PASSWORD`, and the
custodied actor seed sealed into a standard key-backup blob whose
recovery code is printed exactly once. From there the operator
uses only ordinary flows — sign in, restore the actor with the
code ([auth.md](auth.md#key-recovery)), invite. The first invite
is staged through the ordinary invite flow once it exists
([auth.md](auth.md)), not by the bootstrap.
It is idempotent and gated on **both** sides — an instance counts
as bootstrapped only when the Charter record is in the mirror
*and* the operator's service rows exist; a re-run completes the
missing half keyed on the recorded identities and writes nothing
once both halves stand. A run interrupted inside the genesis
sequence resumes rather than replays: acts the substrate already
holds are verified identical and skipped (a sealed act's approval
is recovered from the custodied key), burns are credited at most
once, and a substrate whose stored acts differ from the genesis
input is refused as diverged.

---

## Infrastructure

Local development runs PostgreSQL via Docker Compose with named
volumes, so data persists across `make down` / `make up`
([development.md](development.md) has the commands and
environment); CI pins the same engine version, so dev and CI test
against the same store. The L1 substrate sits behind the §5
boundary in every environment.

Production is two instances, prod and staging, on one host today,
each service of each as its own container under systemd (Quadlet
units), with the instance's Caddy as its sole ingress: it
terminates TLS, routes `/graphql` and uploads to the API, serves
`/media` from the live bucket for reads only, and hands everything
else to the web server. Postgres and the media stores sit on an
internal network with no route off the host, and the held bucket
runs as a store instance of its own
([deployment.md](deployment.md)).

The **media service** runs beside it as its own container — MinIO
in development, Garage in production — with its
own volume and its own lifecycle. The API reaches it through a
`BlobStore` trait that speaks the S3 object protocol rather than
a filesystem, because that is the boundary that survives the
store leaving this machine: another host, another provider, or a
federated peer serving its own members' media. Objects are
written before the row that points at them, since an orphaned
object is collectable garbage while a row pointing at nothing is
a render that can never succeed. Storage keys are
server-generated, so nothing a client sent reaches a key and path
traversal is unrepresentable rather than defended against.
Readers fetch bytes from the media origin directly, never through
the API; in development the web dev server proxies `/media/*` to
it so a phone loads media from the same origin it already trusts.
That origin serves one bucket of three: the live bucket,
world-readable by design. Deleted media leaves it for an
operator-only bucket with no anonymous policy and no serving
route, and an applicant's carried media waits in a non-public
bucket until the landing publishes it, verified, before the
carried batch signs ([data-model.md "Media areas"](data-model.md#media-areas)).

The trait carries the store's **multipart upload** beside its
whole-object put, which is what lets a large upload survive a
dropped connection: the parts live in the store between requests,
each is independently retryable, and the server keeps only the
bookkeeping needed to finish the upload later. Assembly is not the
end of the road — the parts gather at a staging key, and the
ordinary pipeline then sniffs, strips, probes and digests those
bytes exactly as it does a single-shot upload's, so how the bytes
arrived never decides what may be stored
([api-spec.md](api-spec.md#content-authoring)).
