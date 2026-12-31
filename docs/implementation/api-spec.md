# API Specification · `spec:implementation:api`

The API is a single GraphQL endpoint served by Axum +
async-graphql.

- **Endpoint**: `POST /graphql`
- **Upload part**: `PUT /media/uploads/{uploadId}/parts/{partNumber}`
  — one part of a resumable upload, the bytes as the raw body. The
  only route carrying anything but GraphQL, and only because a
  multipart envelope per chunk is overhead on the one exchange that
  is pure bytes (see "Resuming a large upload").
- **GraphQL IDE**: `GET /playground` (dev mode only)
- **Health check**: `GET /health`

The schema is specified in sections: the **type system** and
**queries** (the read surface), then the **mutation surface**
(the write gestures). The governing principles below bind both.
The API is CoGra's L2 service surface over the shared graph: it
serves reads from the record mirror and the display stores, and
it runs the write path — prepare, seal, approve, confirm — around
acts only the acting user's device can sign
([architecture.md](architecture.md),
[substrate.md §6](../primitive/substrate.md#6-authoring-path-and-admission)).

---

## Why GraphQL

The data is deeply relational and every view wants a different
slice of it — a feed entry needs the content node, its author,
the viewer's stance records toward it, and inbound-attention
counts all at once; a profile wants none of that but a paginated
authored-content list instead. GraphQL lets a client request
exactly the fields it needs in one round trip, and lets the
server resolve each field lazily — a record-mirror traversal, a
fold, or a display-content lookup only runs when its field is
actually selected. That laziness is load-bearing here, because
the read path spans the mirror, the overlay caches, and the
display tables, and the traversals and folds are the expensive
part.

---

## Governing principles

These are decisions, not defaults — every type, field, and
operation in the rest of the spec is shaped by them.

### Self-documenting through introspection

The schema is the documentation. Names and structure are part of
the contract, not an implementation detail: every type, field,
argument, and enum value carries a description, and the naming is
chosen so the schema reads as prose under introspection. The
target consumer is a human exploring through a GraphQL IDE **with
no frontend in front of them** — the schema must be navigable and
self-explaining on its own. When a name and a shorter name both
fit, the clearer one wins. The exploration surfaces are dev
builds' playground and the checked-in `schema.graphql`; release
builds serve no introspection ("Query budgets" below).

### Idiomatic GraphQL, not REST with selectable fields

GraphQL's value here is a typed, composable object graph and
exact-shape responses — not a REST surface where the only feature
is omitting result fields. Concretely:

- **Entities are object types.** Each field is either a scalar
  **leaf** or a nested **object-type field** that resolves to a
  related type (or a connection). A relationship is a field
  returning the related *type* — `post.author` yields a `User`,
  not an `authorId` string the client must re-fetch.
- **Interfaces and unions** model genuine polymorphism — `Actor`
  spanning `User` and `Collective`, target unions for fields that
  legitimately return one of several types — so a single field
  can carry a typed heterogeneous result.
- **Precise scalars.** Custom scalars carry the invariants the
  domain has — `UUID`, `RecordId`, `DateTime`, and a bounded
  `[-1, +1]` dimension scalar — instead of loose strings and
  floats.
- **Connections** carry every list (see Pagination).

The litmus test: the schema is exact and composable because it is
a graph of types, not because a REST payload made its fields
optional.

### Everything on the graph is public; privacy is cryptographic

Per [graph-model.md §1](../primitive/graph-model.md#1-core-principles),
**every record, every node, and every content body is readable
without an account** — the shared graph is public by L1's own
construction, and CoGra's mirror adds no gate. An unauthenticated
request can compute any actor's view for any reader; accounts gate
*participation* (writing), never *viewing*.

Privacy of content is achieved by **encryption, not access
control**. An encrypted `ChatMessage` returns its ciphertext to
*every* requester exactly like any other field — the server gates
nothing — and only a holder of the chat key can decrypt it
client-side ([chats.md §7](../instances/chats.md#7-encryption-as-the-privacy-mechanism)).
Plaintext messages read like any other content, and chat topology
(the chat, its membership, who-talks-to-whom) is public
regardless. So there is no public/private *shape* split in the
schema: records and content are ordinary public fields, queried
the same way for everyone.

The server-gated set is small and entirely **off-graph state**
(per [data-model.md](data-model.md)): a viewer's personal
frontend state (bookmarks, seen-list, hidden-actors, chat read
pointers), preferences, auth/session state, staged writes, the
key-backup blob — and the **honor ledgers**, whose reads are
membership-gated in the service layer
([data-model.md "Honor ledgers"](data-model.md#honor-ledgers)).
All of it is gated by field-level authorization, not a separate
query namespace — see below.

Moderation adds no hidden set either: `sensitive` content is
returned with its status and the viewer's severity preference so
the **frontend** applies the filter
([moderation.md](../instances/moderation.md)); redacted
(`illegal`) content returns a visible redaction marker in place
of the body — the one case where the API returns something other
than the authored content, and never a silent disappearance.

### Private data is field-level authorization, never a parallel namespace

There is no `me`-prefixed subtree shadowing the public schema —
no `myBookmarks`, `mySessions`. Private data hangs off the same
ordinary types as everything else: `User.bookmarks`,
`User.sessions`, `User.preferences` are fields on the `User`
type, and their resolver returns the data **only when the
authenticated viewer is the eligible owner**, resolving to null
otherwise. One schema; eligibility decides what a field yields,
not which query you call.

The single non-generic entry is `me`: identity discovery —
resolving the request's auth token to the viewer's own node. A
generic query cannot express it because the client does not yet
know its own `id`. `me` returns the ordinary `User`/`Actor` type;
it is an entry point, not a parallel tree.

### The graph is a chronicle; reads expose folds and records

The record set is append-only: nothing on the graph is ever
overwritten or deleted, and revising a stance or a value appends
a **parallel record** to the same-author bundle
([edges.md §1](../primitive/edges.md#1-the-edge-record-and-cogras-two-axes)).
What "current" means is always a **declared fold** over records —
newest-wins for node values
([substrate.md §9](../primitive/substrate.md#9-node-values-and-updates)),
per-author netting for stances, the membership folds for chats
and Collectives. The typed fields below return **fold results**
(a chat's members, an item's owner, a proposal's tally); the raw
chronicle behind every fold is reachable through the generic
record surface (`records`), so any consumer can replay any fold
from public records.

Reads serve pending content. Display content — a post, a comment,
an edit of either, a profile change — is its author's from the
moment they sign it, so node reads, listings and search serve it to
**every** viewer — not only its author — with its pending state
visible and ahead of the newest landed entry
([substrate.md §6](../primitive/substrate.md#6-authoring-path-and-admission)).
Landing is a state content reaches, never the condition of its
being read. Any other act in flight — a tag, a citation, an
Opinion — is served to its author alone.

Consequently there is no destructive verb on graph state: no
`delete`/`unlike`/`unfollow`. A stance is changed by a new
record; severance is netting a bundle to `(0,0)`, not a removal;
an edit is a new update record the fold reads. The only erasure
in the system is **payload removal** (full → reduced), reached
through the moderation flow and the self-service erasure
mutations — `removeContent` and the account-deletion trio below
([erasure.md](../instances/erasure.md)) — or CoGra's own removals,
which no mutation reaches; never through a
generic delete on ordinary writes
([substrate.md §7](../primitive/substrate.md#7-payload-carriage)).

### Viewer context rides the request, not the arguments

Reads need no authentication. A token that a request does present has
to hold: one that does not verify, has expired, or whose session has
ended is refused `UNAUTHENTICATED` on every operation but those
[auth.md "Access token"](auth.md#access-token) names as open, never
served as an anonymous request. When a request *does* carry an auth
token, the resolved viewer lives in the GraphQL execution context
— never passed as a field argument. Its only two jobs are the
field-level authorization above and `me` resolution, plus the one
viewer-relative read, `AskLinkCheck`'s `usable` and `reason`
(through WAITING_ON_VIEWER); it never scopes an
ordinary read. The same query is valid authenticated or
anonymous — authentication only changes what the gated fields
yield. The auth model (staged-applicant admission, JWT access +
rotating refresh tokens, sessions) is specified in
[auth.md](auth.md); this spec consumes it.

### Pagination is Relay cursor connections

Every list, feed, and record set paginates as a Relay-style
connection (`edges { cursor node }`, `pageInfo`, optional
`totalCount`). The append-only graph makes offset pagination
quietly incorrect — items inserted at the head during a scroll
would shift offsets and cause skips or repeats — so cursors,
which point at a fixed position, are the correct primitive. A
consumer fetches the first page with `first:` alone and follows
`pageInfo.endCursor` into `after:` for the next.

> **Naming note.** Relay names its pagination wrapper `edges` /
> `node`. The graph's own central concept is the L1 **record**,
> surfaced as the `Record` type below — so the two vocabularies
> stay apart by construction: `edges` inside a `*Connection` is
> always the pagination wrapper, and the substrate concept is
> always `Record`. The Relay spelling is kept throughout.

**Page sizes are budgeted.** `first`/`last` accept at most 100
(over-asking refuses with a validation error rather than silently
clamping); a connection read with neither argument serves 20. The
caps are part of the query-budget posture below.

**Mirror-ordered reads use keyset cursors.** A cursor over a
record-backed connection encodes the key of record
`(epoch, position)`; pages walk forward with
`first`/`after` or backward with `last`/`before` (one direction
per request), and results always come back in the connection's
declared order. The chronicle, the post listing, and a thread's
top level all serve newest-first; a reply branch serves
oldest-first by default (`Comment.replies(order: ReplyOrder)`) —
the same order read the other way, so its cursors are the same
cursors. A node's landing position is its genesis, so editing a
comment never moves it within its thread.

**Pending entries come first, in their own cursor namespace.** A
pending write has no key of record yet, so it sorts under a sentinel
epoch above every real one and orders among pending entries by
`(authoring instant, node id)` — the instant alone is not unique,
because nothing serializes two authors' signatures apart. Under
`OLDEST_FIRST` they close the page set instead, since they are the
newest; the cursor namespaces are unchanged. A
content cursor carries the entry's own id alongside the key, and
the walk's horizon: the newest landing its first page read. Every
later page of the walk reads the listing as of that horizon — an
entry landed since keeps its place among the pending entries — so
an entry that lands between two pages is served exactly once, in
either direction; a first page reads the listing afresh. Cursors
stay opaque: what rides inside is the server's business, and a
client reads no structure into them. Every content listing takes
`includePending` (default true): false serves only what has landed
on L1 — including, on a landed node carrying an unlanded edit, the
version that landed — for a reader who wants the settled graph. A
person's chronicle (`User.chronicle`) takes it too: the posts and
comments they signed that are still settling lead it, and false
serves their records alone, whose targets read as any node read does
([Q41](../open-questions.md#q41--a-settled-content-serving-mode-for-the-chronicles-targets)).
The record set (`records`) takes no such argument: it has no pending
namespace, so a record is listed exactly when it is ordered fact.

**A page is a snapshot, not a live view.** A listing read computes
one view of the graph and freezes it; refetching is the client's
own explicit act. A page's own changes — a pending entry landing
into its place in the order, an expired one vanishing — appear
only in a refetched page, and the refetched page carries the new
state, never both. Clients neither merge newly pending items into
a page they already hold nor reconcile a held page against a newer
one. What the snapshot fixes is membership and order: a node read
afresh carries its own landing state to every held page showing
it, where the entry stays put.

### Query budgets

Every request is priced in validation, before any resolver runs
(roadmap.md slice 1.1): query **depth** is capped at 15 levels,
and total **complexity** at 70 000 fields. A connection field
costs its requested (or default) page size times the per-item
cost, so a nested full-page-connections query prices
multiplicatively; an author-owned fold list (`topics`,
`references`) takes no page argument and costs a stated bound of
50 rows times the per-row cost, and a **gallery** costs its
parent's write-side cap — ten for a post, four for a comment —
times the per-item cost. A connection's `totalCount` is priced at
zero — it is one aggregate per connection rather than one per
edge, and it is resolved only when asked, so a comment thread that
arrives collapsed behind its count costs the connection's flat fee
and nothing more. A tripped budget is a message-only GraphQL
validation error ("Query is nested too deep." / "Query is too
complex."), with no `extensions.code` — clients treat it as a
generic transport failure.

**The fold bound is enforced, not assumed.** Fifty is the
write-side cap on one author's standing set per artifact, per
fold family — so a fold list cannot serve more rows than it was
priced for, and the budget bounds the rows a request reads rather
than hoping about them. A gallery's bound is enforced the same way,
by the cap prepare refuses past. Complexity counts fields and rows;
it bounds one request's work only where every field's work is a
row count, which is why the reach reads carry a price of their own.

**A request carries at most two reach reads.** `feedSlice`,
`feedRanking`, `feedTrace` and `search` with `order: RANKED` each
walk the viewer's whole reach at the pinned epoch, or relay to the
ranker container, which reads that reach back through the slice:
work that grows with the network, not with the selection, so no row
count prices it. Each costs just over a third of the ceiling
(23 334) on top of its selection, so two fit in one request and a
third — an alias or any mix of the four — is "Query is too
complex." The price reads the request's variables, so an order
bound through `$order` is priced like a literal one. No client
operation carries more than one. How often a client may send them
is the rate limits' matter, not the budget's.

**A list of mixed kinds is priced at the sum of its kinds.** A
selection on a union list prices every row at the cost of every
kind it names, because the calculator adds an inline fragment's
fields into the parent field's cost — a safe bound, and a loose
one, since a row is one kind. A mixed list therefore carries its
rows light, and a client reads whole cards by id in a second
request, each card then priced once for the rows of its kind; the
tag page's tagged content is the instance. Pricing a mixed row at
its dearest kind needs a cost calculator of CoGra's own
([Q73](../open-questions.md#q73--pricing-a-mixed-row-at-its-dearest-kind)).

**The ceilings are measured, not chosen, and re-derived downward
as the corpus shrinks** — a ceiling admits what the clients
actually send, never a legacy high-water mark. Both are derived
from replaying every committed operation of both clients against
the schema; the heaviest is the Android history page at
29 603 complexity and 9 levels, and 1.4× of it (41 445) stays
under the ceiling of 70 000, as the standing test enforces. A
thread arrives at its comments
collapsed behind `totalCount` rather than carrying a page of
replies (Q49): the reader unfolds a branch with its own
`CommentReplies` read, so a post-detail read prices its comments
once, not its comments times a reply page. A standing test
replays the whole corpus under both postures and fails by
operation name on any validation error, a tripped budget or a
document the schema refuses, and re-measures it by bisection
so a document growing *into* the headroom fails before it grows
past the ceiling. Both postures carry the *same* ceilings: a looser dev
budget stops being a preview of release, and a document refused
only in production is the failure this rule exists to prevent.

**The request body is bounded before the parse.** A `/graphql`
body that is not a multipart upload is at most **384 KiB**,
measured the same way. The longest operation either client sends
is about 6 KB with its fragments; the widest content gesture is a
media post at every text cap — 10 740 characters, at most six
bytes each once JSON-encoded — at about 75 KB; and the widest
request of all is a relay carrying the longest batch one prepare
can stage under the shipped signing rate limit ("A list is bounded by
the longest batch"), a thousand entries at about 256 bytes each —
a staged-write id and a base64 pre-commitment blob of two 32-byte nonces
and a 64-byte signature. 384 KiB is the smallest multiple of 64 KiB
above 1.5× that relay, and a standing test re-measures both
requests against it. A multipart upload holds its `operations` and
`map` fields to the same 384 KiB each and the rest of its envelope — boundaries, part
headers, parts it ignores — to 64 KiB, and carries one file after
them, which alone answers to the media transport's own ceiling
(twice the larger upload cap, under "Content authoring"). A body
past its ceiling is refused at the HTTP layer with **413** and
never reaches the GraphQL parse: a declared length is refused
unread, an undeclared one is cut at the ceiling while it streams.

**Uploads need a session at the door.** A multipart body is
parsed only for a verified viewer — the same bearer verification
every authenticated operation gets, the session's liveness
included, done from the headers. Every multipart request is an `uploadMedia`,
which needs a session anyway, and the parse spools the file
before a resolver could refuse it. A multipart request with no
verified viewer gets the answer an unauthenticated `uploadMedia`
always got — `200`, `data: null`, one error coded
`UNAUTHENTICATED` — so both clients refresh and replay as they do
for any expired access token. Its body is never parsed: it is
absorbed and dropped up to the largest request a client sends
(the still cap or the resumable threshold, whichever is larger,
plus the envelope — 10 MiB + 832 KiB at the defaults) so the
answer reaches a client that sends its whole body before reading,
instead of being lost to the connection reset an early close
causes (RFC 9112 §9.6). A body that declares or carries more is
answered at once with `Connection: close`. A signed-in viewer's
body is parsed only once the door has also spent the request's write
attempt (auth.md "The attempt rate limit"), found no freeze on the
account (auth.md "A frozen account"), found the account a
member, and counted the account's upload rate limit; a refusal on any
of them is the one `uploadMedia` itself gives — `RATE_LIMITED`,
`ACCOUNT_FROZEN`,
`EMAIL_NOT_VERIFIED` for an unproven address, `FORBIDDEN` for any
other non-member — in the same `200` shape, its body absorbed the same
way. Both charges stand for the request's `uploadMedia`, which does
not pay them again. The ceilings above, 413 included, are a member's
request to meet. The upload part route keeps the same door: the
bearer and its session, the write attempt, the freeze (a `403` with
`accountFreeze` beside the `code`), the member state and the
session's owner and part number are checked from the path and the
headers, a refused part's body is absorbed up to one part the same
way, and only the session's owner meets the route's body limit.

**Introspection is disabled in release builds** — not secrecy
(the repo is public; the contract travels as the checked-in
`schema.graphql`, which both clients generate from) but
cost-benefit: live introspection buys nothing the checked-in SDL
doesn't already give. It is not a budget matter — the standard
introspection query costs 181, well under any content read; what
it needs is *depth*, 13 `ofType` levels, which is what fixes the
depth cap at 15. Dev builds keep introspection on.

**Feed ranking and cursors.** Ranking never runs in the backend
process
([feed-ranking.md §11](../primitive/feed-ranking.md#11-where-ranking-runs)).
The ranker is standalone: on the viewer's device, or in the server's
own ranker container ([miner-api.md](miner-api.md)). The backend serves
the viewer's weight-bounded subgraph slice (`feedSlice`), relays a
ranking request to the container (`feedRanking`), and hydrates windows
of the ordered result (`feed`). The client holds the result as the
frozen order; its `asOfEpoch` pins the slice it was computed over, so a
later call pinned there reproduces it and no cursor ever re-ranks.

### The HTTP stack bounds the work in flight

Before any GraphQL parse, `/graphql` and the upload part route answer to
three bounds of the HTTP stack itself; `/health` answers to none of
them, so a liveness probe answers while they bite.

- **At most 256 requests in flight**, across both routes together. A
  request past the cap is refused at once, never queued: HTTP **503**
  with `Retry-After: 1`.
- **A request that is not an upload ends within 120 seconds**, body and
  execution together, or is stopped with **503**. Both clients stop
  waiting sooner — after 30 seconds without progress, or 90 seconds for
  an operation that sends mail — so the bound cuts nothing a client
  still waits for. An upload — a multipart `uploadMedia` or a part — is
  exempt: a slow link that keeps moving runs as long as it needs.
- **No request body stalls longer than 60 seconds** between two frames,
  twice the clients' own idle bound; a stalled body ends the request.

An upload refused at the door is absorbed (see "Uploads need a session
at the door") only within the 120 seconds, then answered with the
connection closed. Both 503 answers carry the transport-fault body with
`extensions.code` `UNAVAILABLE` — an HTTP-layer code like the 413
answer's `PAYLOAD_TOO_LARGE`, outside the `ErrorCode` enum because no
GraphQL response carries it; a non-2xx answer reaches both clients as
a failed request, not a GraphQL error. The cap is one for every
caller, so it bounds the process's work, not one caller's share of it;
that is the attempt rate limit's work (next section). The figures are
environment-configurable (development.md, `API_MAX_IN_FLIGHT`,
`API_REQUEST_TIMEOUT_SECS`, `API_BODY_IDLE_TIMEOUT_SECS`). The ranker
container carries the same pair of bounds for its one caller, the api:
80 requests in flight and 30 seconds per request.

### Every operation is charged an attempt first

Every root field a signed-in caller sends — each alias counted — and
every upload part spends one unit of the account's attempt rate limit
before the operation does any work of its own; a multipart
`uploadMedia` spends its unit at the door, before its body is read (auth.md "Rate
limiting" has the classes, the figures and the honest use they were
counted from). The operations divide into reads, checks and writes,
each class with a limit per minute and per hour; the handshake legs
and `approveApplicants` spend one unit per entry. A refused field
answers the transport-tier `RATE_LIMITED` on its own path, in the
`errors` array; a refused part answers HTTP **429** with the part
route's error body, code `RATE_LIMITED`. Neither carries a waiting
time. The operation's own rate limits, the signing rate limit among
them, are charged after its validation, so an attempt refused here
spends none of them. A caller without a live session is not charged
until the deployment keys anonymous callers by address, once the
production proxy passes on each caller's real address
(`RATE_LIMIT_ATTEMPT_ANONYMOUS`, development.md); its refusal then
takes the same form.

### The API prepares and relays; only the device signs

Every graph write is an L1 act signed **twice** by the acting
actor's own key, on their device — the pre-commitment over the
proposal, then the approval witness over the exact act the host
sealed — its body and both commitments; the backend cannot author,
alter, or sign one
([substrate.md §6](../primitive/substrate.md#6-authoring-path-and-admission)).
The mutation surface therefore has three legs:

- **`prepare*` mutations** stage a gesture: the server validates
  it against L2 policy, pre-checks L1's write rule, assembles the
  canonical proposal(s) — act body, payload envelope, dependency
  list — and returns them for the device to check against the
  gesture its user ordered and pre-sign. Nothing has happened on
  the graph yet.
- **`submitProposals`** checks each proposal's content pair as its
  carrier, relays the pre-signed proposals to L1's seal round trip
  without the pair, and returns each host-sealed **verified act**
  for the device to verify — seal, exact body and pre-commitment,
  editions, the content commitment over the content pre-digest it
  recomputes from its own payload and content nonce, the dependency
  commitment over the dependency list — and sign the approval
  witness over the act alone, not its seal.
- **`approveActs`** relays the approval witnesses — only an
  approved act is orderable — and drives retries across epoch
  boundaries. Confirmation is asynchronous: the act is final when
  it appears in the mirror, observed through `stagedWrite` —
  there is no synchronous "write succeeded" response, because
  whether an act lands is L1's fact alone.

Until its approval is sent, an author takes a staged opinion,
walk-back or vouch back with **`withdrawActs`**: one Postgres
transaction, no signing, Layer 1 never asked.

Mutations that touch only L2 state (auth, private viewer state,
media upload) are ordinary synchronous operations — one Postgres
transaction, no signing.

### The write surface is a principled hybrid

Setting a plain stance toward any node is **one** generic prepare
mutation parameterized by target and the two authored parameters —
mirroring the uniform record model rather than minting a verb per
interaction. Gestures that are genuinely their own thing
(authoring a post, founding a chat, opening a campaign) are
standalone named prepares, because they carry flow-specific
payloads, mint nodes, or stage multi-record batches. Operations
are combined only where they are the same gesture — never merged
for the sake of a smaller mutation count, and never split for the
sake of a larger one.

### Errors are tiered — transport faults vs. expected outcomes

A failure surfaces in one of two places, chosen by who must act on it,
never by convenience:

- **Transport faults** — unauthenticated, forbidden, not-found,
  malformed input, rate-limited, internal — ride the GraphQL `errors`
  array with a stable `extensions.code`. The `message` is a
  developer-facing fallback; internal detail stays in the server log
  and never reaches the client, which sees only the `INTERNAL` code.
  Some refusals come before GraphQL at all: a body past its ceiling
  (see "Query budgets") answers HTTP 413, and a request past the
  in-flight cap or the request timeout answers HTTP 503 (see "The HTTP
  stack bounds the work in flight"), never a GraphQL response.
- **Expected business failures** — a bad value or a rule rejection the
  end user should see and act on — are *data*, not transport errors:
  every mutation payload carries `userErrors: [UserError!]!`, each entry
  pairing a `code` to switch on, a developer-facing `message`, and the
  input `field` at fault. The list is empty exactly when the mutation
  succeeded; a non-empty list means the named result field is null. A
  list, not a single value, because one input can fail several ways at
  once (too long *and* disallowed characters), and the client should see
  them together.

A failed **write-rule pre-check** is the canonical expected
failure: an insolvent actor (W1) or one below the wall (W2a) is a
normal, visible account state, not an auth fault — prepare
returns it as a `userError`. No member-facing surface restores
capacity: the operator's `l1-dev burn` raises one account's budget,
and the admission burn is sized so that an account does not run out
while the stand-in runs
([architecture.md "Write eligibility"](architecture.md#write-eligibility-and-account-states)).
The per-account signing rate limit is the third such refusal and
rides the same `WRITE_RULE_FAILED`: there is only so much to sign at
a time, and the person acts on it by waiting (see "The signing rate
limit" under the mutation conventions). A rate limit is CoGra's own
bound and the budget is the act's cost on Layer 1: two things, each
with its own name and its own words, though one code carries both
until the swap. W1 and W2a share the one code, and W2a passes
trivially until the real substrate's stamps arrive at the swap
([roadmap.md "The stand-in and the swap"](roadmap.md#the-stand-in-and-the-swap)),
so until then every write-rule refusal reads the solvency words;
how the refusals reach the surface apart is Q58 in
[open-questions.md](../open-questions.md).

A single `ErrorCode` enum is the one vocabulary across both tiers — the
`extensions.code` on a transport fault and the `code` on a `UserError`
draw from it — so a code means the same thing wherever it appears. This
is the idiomatic-typed-schema principle applied to failure: an expected
outcome belongs in the typed contract introspection exposes, not in a
stringly-typed side channel.

### The spec is the target contract; the schema is what is built

This document declares the whole target API; `schema.graphql` holds
the part built so far. Every query root field, mutation root field,
error code, and union (with its members) in the schema appears here
— the schema is a subset of the spec, and a schema name this
document lacks is a defect. The reverse gap is declared, never
silent: the checked names specified here that the schema does not yet
carry form the **staged list**, kept machine-readably in the
`[api-contract]` table of
[corpus-adoption.toml](../../corpus-adoption.toml), each row naming
the slice or packet that builds it. The corpus linter checks both
sides: a schema name missing from the spec fails; a spec-only name
missing from the staged list fails; a staged name that has reached
the schema without being struck from the list fails. Types and
fields are not compared; they ride the build of the surface that
carries them. A surface leaves the list in the change that lands
its first emitter.

---

## Type system — foundations

The cross-cutting building blocks: scalars, the shared enums and
interfaces, the `Record` type, per-field moderation, and the
pagination wrappers. The concrete node object types build on
these in the sections that follow.

### Scalars

```graphql
"A UUID — CoGra's L2 key, minted in the API layer and shared
 across the Postgres tables and payload fields. Random v4 for most
 kinds; content-addressed v5 for Hashtags (the naming service —
 hashtag.md §1). Node ids are UUIDs; L1 records carry their own
 RecordId."
scalar UUID

"An L1 record identifier, exactly as Layer 1 minted it — stored
 and served verbatim; the mirror never re-mints identity
 (data-model.md \"The record mirror\"). Opaque to clients."
scalar RecordId

"An RFC 3339 / ISO 8601 timestamp. Display-side time; the graph's
 own clock is the epoch index (plain Int fields)."
scalar DateTime

"A signed authored parameter: a float constrained to the closed
 range [-1.0, +1.0]. The range invariant lives in the type rather
 than in a plain Float. (Families outside the stance vocabulary
 restrict the range further per the L1 census — edges.md §1;
 prepare validates per family.) As an input — a user's pick — it
 also lies on the hundredths grid, a multiple of 0.01, and an
 off-grid value is refused at parse time (edges.md §1). As an
 output it is whatever the graph holds."
scalar Dimension
```

### Shared enums

```graphql
"A node's moderation state — the cached max severity across its
 fields. (Per-field status uses FieldModerationStatus.)"
enum ModerationStatus { NORMAL SENSITIVE ILLEGAL }

"The L1 record families CoGra authors — the fixed inventory
 (edges.md §2–§3; the census in layer1-interface.md §9 is
 normative for each family's domain, tier, and parameter roles).
 Binary families relate author → target; hyper-edge families are
 one act with an actor leg into a middle node and a terminal leg
 out of it."
enum RecordFamily {
  # Binary
  REGISTRATION PUBLISH OPINION AFFINITY PARTICIPANT OWNER
  JOIN_REQUEST ACCEPT RATIFY WITHDRAW RESCIND LEAVE
  # Hyper-edge
  REVIEW SEND TAG BID INVITATION DE_INVITE REFERENCE
}

"The kind of a node — used to filter record endpoints by the type
 of node on the far end (e.g. only a User's records that point at
 Posts). PROPOSAL and CAMPAIGN are CoGra's typed views over
 Content anchor nodes; OFFER is the Bid-minted settlement node."
enum NodeKind {
  USER COLLECTIVE
  POST COMMENT CHAT CHAT_MESSAGE ITEM HASHTAG
  PROPOSAL CAMPAIGN OFFER
}

"The sign of an authored parameter, for filtering records by
 valence or by the inert (0) state. POSITIVE: > 0. NEGATIVE: < 0.
 ZERO: exactly 0."
enum Sign { POSITIVE NEGATIVE ZERO }

"A user account's service state (auth.md \"Account states\"): it
 gates acting through CoGra, never reading, and is distinct from
 the mutual-pair membership of invitations.md §2. GUEST is
 reserved — no flow creates one yet."
enum AccountState { GUEST APPLICANT MEMBER }

"The freeze CoGra put on an account (auth.md \"A frozen account\"). Both
 kinds refuse every write and leave the session, the sign-in and the
 reads as they are. Under a HOLD nothing of the account is deleted, and
 a device lock made before the hold stays shut until the hold ends."
enum AccountFreeze { ORDINARY HOLD }

"The one error vocabulary, shared across both error tiers (governing
 principles): the `extensions.code` on a transport fault and the `code` on a
 `UserError` both draw from it. Grows as gestures add expected failures."
enum ErrorCode {
  # Transport faults — carried in errors[].extensions.code
  UNAUTHENTICATED              # a viewer was needed and the request carried no access token, or it presented one that does not hold
  FORBIDDEN                    # authenticated but not eligible (actAs, field-auth)
  EMAIL_NOT_VERIFIED           # acting before the address is proven
  ACCOUNT_FROZEN               # a write of an account CoGra froze; `extensions.accountFreeze` names the kind
  NOT_FOUND                    # an id resolved to nothing
  BAD_INPUT                    # malformed args, or a constraint not modeled as data
  RATE_LIMITED                 # the attempt rate limit every operation spends first (reads, checks, writes), an auth or upload endpoint's per-IP / per-account rate limit (incl. the email change's request and resend mail rate limits, and the report mail rate limit), a re-authentication or login backoff, the device-lock issue rate limit, or a private-viewer-state rate limit (markSeen) — never the signing rate limit
  INTERNAL                     # collapsed server fault; detail is logged, not surfaced

  # Expected business failures — carried in UserError.code
  INVALID_CREDENTIALS          # email / password pair did not match
  INVITE_UNUSABLE              # invite link invalid, expired, revoked, or consumed
  ASK_LINK_UNUSABLE            # ask link unknown, or its applicant is landed or already waiting in your own queue
  HANDLE_TAKEN                 # the requested handle is already in use, or reserved (auth.md "Reserved names")
  DISPLAY_NAME_RESERVED        # the display name is one CoGra reserves (auth.md "Reserved names")
  WEAK_PASSWORD                # under the length floor or in the breach corpus
  EMAIL_IN_USE                 # the email already belongs to an account
  UNDERAGE                     # no account can be created with this date of birth (auth.md "The age check")
  ACTOR_KEY_IN_USE             # the actor key is bound to a different account
  VERIFICATION_TOKEN_INVALID   # email verification token invalid or expired
  EMAIL_CHANGE_EXPIRED         # the email change ran out before both sides landed
  EMAIL_CHANGE_OTHER_ACCOUNT   # the email-change link belongs to a different account than the session's
  EMAIL_CHANGE_CODE_DISABLED   # the current-address code was disabled after too many wrong tries; Resend sends a fresh one
  EMAIL_CHANGE_CANCELED        # the link's email change was called off
  EMAIL_CHANGE_ALREADY_APPLIED # the link's email change already applied
  RESET_TOKEN_INVALID          # password-reset token invalid, expired, or used
  DELETION_TOKEN_INVALID       # the account-deletion link is unknown, superseded, cancelled, expired, or spent
  REFRESH_TOKEN_INVALID        # refresh token invalid, expired, or reuse-detected
  WRITE_RULE_FAILED            # the prepare pre-check: W1 solvency (the act's budget), W2 stamps, or the signing rate limit (with an approval's admission funding rate limit) — today one code; a rate-limit refusal and a budget refusal are two things (Q58)
  STAGED_WRITE_EXPIRED         # the staged write was garbage-collected unlanded, or its author withdrew it
  SIGNATURE_INVALID            # a submitted signature does not verify the record
  CHALLENGE_EXPIRED            # the key-backup upload challenge is unknown, expired, or spent
  CARRIED_MEDIA_UNPUBLISHED    # a released carried write names media not yet published to the live store; retryable
  APPROVAL_OUTCOME_UNKNOWN     # the approval may have reached the host and no answer is recorded; the act may land — never "did not work"
}
```

### Identity and actor interfaces

```graphql
"Anything with a graph identity — implemented by every node type.
 It exists so heterogeneous endpoints (a record's ends, a comment's
 parent) are typed without a sprawling union. It is a type-modeling
 device, not a navigation mandate: typed entry points are free to
 exist and nothing is forced through a single node(id) accessor.
 Where an endpoint's target set is small and closed, a named union
 carries it instead — ReferenceTarget is the citation's."
interface Node {
  id: UUID!
  "When this node was created — when its minting record was
   authored, which on a pending node precedes landing."
  createdAt: DateTime!
  "When this node last changed — its most recent fold-winning
   update record or display-content version; equals createdAt if
   never changed. A payload removal is no change: it never moves
   updatedAt (the mark's own moment is `removal.at`)."
  updatedAt: DateTime!
  "Where this node stands relative to L1 finality — landing is a
   substrate fact about every minted node, so it lives here rather
   than on each content type."
  landing: Landing!
  "Records authored from this node — for an actor, their outgoing
   chronicle; the generic way to read any relationship before named
   convenience views exist. Filter by family, by the kind of node
   on the far end, by parameter sign (e.g. only vouch-positive
   Opinions, or (0,0) update records), payload-marked state, genesis
   (`true`: only the records that anchor their node — a person's
   posts' own Publish records, never the edits — `false`: only the
   rest; `Record.act` GENESIS), and/or a landing-epoch window."
  outgoingRecords(
    family: RecordFamily
    toKind: NodeKind
    pDirectedSign: Sign
    pInterestSign: Sign
    payloadMarked: Boolean
    genesis: Boolean
    sinceEpoch: Int
    untilEpoch: Int
    first: Int, after: String, last: Int, before: String
  ): RecordConnection!
  "Records pointing at this node. Exposed as public topology / an
   inbound-attention surface only — per the feed-ranking model,
   inbound records never shape this node's own feed. Same filters
   as outgoingRecords; fromKind selects the source kind."
  incomingRecords(
    family: RecordFamily
    fromKind: NodeKind
    pDirectedSign: Sign
    pInterestSign: Sign
    payloadMarked: Boolean
    genesis: Boolean
    sinceEpoch: Int
    untilEpoch: Int
    first: Int, after: String, last: Int, before: String
  ): RecordConnection!
}

"Where a node stands relative to L1 finality. PENDING: authored and
 signed, not yet ordered — real content whose place in the order is
 not yet fixed (substrate.md §6). LANDED: the minting act is ordered
 fact. There is no expired state: an expired act's content leaves
 every reader's view."
enum LandingState { PENDING LANDED }

"A node's landing position. `epoch` is the graph's own clock — the
 same integer as the genesis Record's landingEpoch, surfaced on the
 node so a client renders the marker without traversing to a record.
 It is null exactly while `state` is PENDING: a pending write has no
 key of record yet. An unlanded edit leaves its node PENDING, because
 the text on screen is the pending version."
type Landing {
  state: LandingState!
  epoch: Int
}

"An entity that takes actions and authors content: a User or a
 Collective. On L1 both are the same thing — an Actor + Profile
 grounded pair — so the graph refers to actors through this
 interface wherever the User-vs-Collective distinction is not
 load-bearing. Handles share one namespace across kinds: a mention
 resolves to exactly one actor (data-model.md \"Actors\")."
interface Actor implements Node {
  # + Node fields (id, createdAt, updatedAt, outgoingRecords, incomingRecords)
  "The unique mention handle — one namespace across Users,
   Collectives, and system actors. The one required name: a live
   actor always has it, and a profile with nothing else written is
   presented by it. A deleted account serves it as `value: null`,
   status REDACTED (erasure.md §2); the client composes `Deleted
   account` and never prints a raw null."
  handle: ModeratedText!
  "The written name shown above the handle. Optional — `value` is
   null where the actor never wrote one, the same shape every
   optional moderated field takes."
  displayName: ModeratedText!
  avatar: ModeratedMedia!
  websiteUrl: ModeratedText!
  "Network-scope role — the fold over the Publisher's role Tags
   plus the class labels; Collectives carry COLLECTIVE
   automatically and permanently (network.md)."
  networkRole: NetworkRole!
  "The actor's CGT payout address — a witnessed guild-key field of
   their Registration profile payload, public like the rest of the
   profile; a Liquid address, a pointer and never money
   (ledger.md). Null when the actor has never set one. Updated by
   parallel Registration (prepareProfileUpdate)."
  payoutAddress: String
  "Node-level cache: max moderation severity across this actor's fields."
  moderationStatus: ModerationStatus!
  "Outstanding invite links this actor has issued — service-side
   staging state, not graph structure (the public who-invited-whom
   is the mutual Opinion pair — invitations.md §2). Field-level:
   each link's id is the link capability, so this resolves only for
   the issuing actor (or, for a Collective, its authorized
   members); null otherwise."
  inviteLinks(first: Int, after: String, last: Int, before: String): InviteLinkConnection
  "Applications waiting on this actor's vouch — the approval queue
   itself, spanning both ends of the funnel: applicants staged
   through this actor's invite links, and applicants this actor
   took up from an ask link (auth.md). Waiting applications only —
   neither approved nor rejected — oldest first. An application
   whose applicant has landed through another member's vouch leaves
   the queue at that landing: the row is filtered out on read,
   nothing is written, and approving it is BAD_INPUT. An application
   whose applicant's account deletion has executed leaves the same
   way, and approving it is BAD_INPUT `no longer approvable`; a
   deletion still in its grace leaves nothing. Field-level
   like inviteLinks: resolves only for the approving actor (or, for
   a Collective, its authorized members); null otherwise."
  approvalQueue(first: Int, after: String, last: Int, before: String): ApplicationConnection
}

"Network-scope role. MEMBER and MODERATOR are person-accountability
 states materialized as the Publisher's role Tags; COLLECTIVE is a
 class label conferring nothing — no ballots, no activity count, no
 moderator eligibility."
enum NetworkRole { MEMBER MODERATOR COLLECTIVE }
```

### The record

```graphql
"One accepted L1 record, served from the record mirror — the
 uniform substrate fact behind every relationship and stance. The
 mirror may lag L1 and never diverges; where any cached view could
 disagree with records, records govern (architecture.md). A record
 is immutable: revision is a parallel record in the same-author
 bundle, and what \"current\" means is the consumer's declared
 fold."
type Record {
  "L1's own identifier for this record, verbatim."
  id: RecordId!
  family: RecordFamily!
  "What the record did beyond its family — the distinction a
   chronicle row speaks that the family alone does not carry, read
   server-side so no client re-derives it from identifiers or pairs."
  act: RecordAct!
  "The authoring actor — intrinsic to the signed record, never a
   separate edge (authorship.md). Null when no account fronts the
   author's address (system actors), until the actor surface
   grows."
  author: Actor
  "The record's target: the far end of a binary family, or the
   middle node the actor's leg enters on a hyper-edge (a Review's
   parent, a Send's Chat, a Tag's content). Typed when CoGra
   carries a display row for it; targetId always serves the raw
   identifier."
  target: Node
  "The raw L1 identifier of target — always present; the chronicle
   never depends on typed coverage."
  targetId: String!
  "Hyper-edge only: the terminal leg's node — minted by the act
   (Review's Comment, Send's Message, Bid's Offer) or pre-existing
   (Invitation's Profile, Reference's cited target; a Tag's Type,
   which no Node types — `topic` serves it). Null on binary families."
  terminal: Node
  "The raw L1 identifier of terminal; null on binary families."
  terminalId: String
  "The topic the record ends at: the Type its terminal leg reaches —
   a Tag's topic — or, on a binary family, its target's — an Opinion
   or Affinity toward a topic. A Type is a commons, not a node CoGra
   carries a row for, so terminal and target cannot type it; this
   does — the chronicle's and the trace's `#saltmaps` aside. Null
   when the record's far end is no Type."
  topic: Hashtag
  "Act time 𝕋^act: the recomputable summary of the order the record
   carries. It decides no precedence — the key of record
   (landingEpoch, position) orders."
  actTime: Int!
  "Position within the epoch's authoritative order."
  position: Int!
  "The authored directional / valence parameter p_d (frontend
   labels vary by gesture; the math role does not — edges.md §1)."
  pDirected: Dimension!
  "The authored intensity / connection parameter p_i."
  pInterest: Dimension!
  "Whether this record left its author's stance bundle toward the
   target walked back — StanceBundle.severed read as of this
   record: it says something, and the bundle up to and including
   it, in the published order, nets to (0, 0). A record at (0, 0)
   itself is never a walk-back; it says nothing. A row drawing the
   pair without the bundle reads this to tell the two (0, 0)s
   apart. Null on a record that folds into no stance bundle (a
   family other than Opinion and Affinity, payload-marked, or
   census-unknown)."
  severed: Boolean
  "The epoch in which the record landed — the graph's own clock;
   epoch ages read against the public epoch certificates."
  landingEpoch: Int!
  "When the record landed: its epoch's asserted boundary timestamp
   (layer1-interface.md, the Host Contract; checkable only for
   consistency with the published duration bounds). Wall-clock time for
   display — the ages ladder reads it; `landingEpoch` and the causal
   key carry the order."
  landedAt: DateTime!
  "Whether the act carried a non-empty payload: CoGra carries it,
   full or reduced. An empty payload, or one CoGra does not carry,
   reads false (data-model.md \"Act payload carriage\"). Folds read
   a payload-marked record individually, never through the author's
   netted bundle (ballots, edits, membership records —
   substrate.md §9)."
  payloadMarked: Boolean!
  "The payload state: FULL while the content is carried, REDUCED
   after payload removal — the one-way erasure that leaves the
   structural record as the visible mark (substrate.md §7)."
  payloadState: PayloadState!
  "When the payload went REDUCED; null while FULL. The mark's own
   moment — never-erase-silently makes the mark the trace removal
   leaves, and a mark that cannot say when is half a mark. Distinct
   from updatedAt, which documents the fold-winning revision's
   promotion."
  redactedAt: DateTime
  "The content witness reference — L1's evidence that the carried
   payload matches what was committed; verification material, never
   content."
  payloadWitness: String!
  "The authoring actor's raw L1 address — always present. `author`
   resolves it to an account where one fronts it."
  authorId: String!
  "Every leg of the act as Layer 1 published it. A binary family has
   one; a hyper-edge has two (the actor's A leg into the middle node,
   the terminal T leg out of it). `pDirected`/`pInterest` above
   repeat the actor's leg."
  legs: [RecordLeg!]!
}

"One edge projection of an accepted record."
type RecordLeg {
  role: RecordLegRole!
  "Raw L1 identifiers of the leg's ends."
  sourceId: String!
  targetId: String!
  "The leg's rendering of the act's authored parameters."
  pDirected: Dimension!
  pInterest: Dimension!
  "τ_e — the host-cached edge-projection maturity: a non-normative L1
   by-product a distrusting consumer recomputes from the published
   ordered history (layer1-interface.md §8.3)."
  maturity: Float!
  "True when ingestion had no census row for this leg and wrote
   fallback metadata. Every fold skips a marked leg."
  censusUnknown: Boolean!
}

"A leg's role in its record (layer1-interface.md §9): the one leg of a
 binary family, or the actor (A) or terminal (T) leg of a hyper-edge."
enum RecordLegRole { BINARY A T }

"What one record did beyond its family. Every record is exactly one;
 a record that could read as two reads as the first that applies, in
 the order listed."
enum RecordAct {
  "The record that anchors its node: a minting act — the act whose
   terminal target, the binary leg's or the T leg's, is the mint of
   its own identifier (a post's Publish, a comment's Review) — or a
   person's anchoring Registration, the first their author signed.
   Never an edit and never a later Registration."
  GENESIS
  "A record a walk-back signed: the Opinion or Affinity that brought
   its author's bundle toward the target back to (0, 0) from a
   standing that said something, and every record of a severance
   batch that did. An empty sign is never one."
  WALK_BACK
  "A record a citation withdrawal signed: every counter-record that
   netted its author's citation bundle — (author, citing artifact,
   target) — back to (0, 0) from a standing that said something,
   recognised by the same shape as a walk-back's batch."
  WITHDRAWAL
  "The Opinion that vouched someone in: of an account's approval
   vouches, the first to land, which landed the account — the record
   behind User.invitedBy. Any later vouch-Opinion is ORDINARY."
  VOUCH
  "Everything else: an edit, a later Registration, an opinion given,
   a tag, a citation."
  ORDINARY
}

"Payload carriage state — moves one way, full to reduced."
enum PayloadState { FULL REDUCED }

"A page of posts, newest-first: pending entries, then landed
 entries in landing order."
type PostConnection {
  edges: [PostEdge!]!
  pageInfo: PageInfo!
  "How many posts the listing holds, across every page — one per
   post, never an edit, a removed post included — under the filter
   that served the edges."
  totalCount: Int!
}
type PostEdge {
  cursor: String!
  node: Post!
}

"A page of comments in the read's order — newest-first (pending
 entries, then landed entries in landing order) or, for a reply
 branch by default, that sequence reversed."
type CommentConnection {
  edges: [CommentEdge!]!
  pageInfo: PageInfo!
  "How many entries the list holds, across every page, under the
   filter that served the edges."
  totalCount: Int!
}
type CommentEdge {
  cursor: String!
  node: Comment!
}

"A page of records."
type RecordConnection {
  edges: [RecordEdge!]!
  pageInfo: PageInfo!
  "How many records the filter matches, across every page — each
   revision one."
  totalCount: Int
  "How many bundles the filter's records fold into, across every
   page: one author's records in one family toward one target (and,
   on a hyper-edge, one terminal) are one bundle, however often it
   was revised — the count a figure of people reads, where
   totalCount counts each revision. A payload-marked record folds
   through no bundle and counts as its own. Null on a ranking
   slice's records (RankHop.records), which are a reach, not a
   filter. Priced at zero, as totalCount is."
  bundleCount: Int
}
type RecordEdge {
  cursor: String!
  node: Record!
}
```

The `Record` type serves the raw chronicle: same-author revisions
appear as parallel records, and a bundle's net state is the
consumer's fold, not a stored field. Decoded display content never
rides the record — it lives on the typed nodes (a `Post`'s
`content`, a `Chat`'s `name`), resolved from the display store
that carries the payload bytes. `Record` is also the type the
ranking surface consumes — the miner's `RankHop.records` and
bundle audits speak this vocabulary
([miner-api.md](miner-api.md)).

**What a record did** (`Record.act`) is read from the published
records wherever the records decide it. Genesis is per record
([nodes.md §1](../primitive/nodes.md)): a minting act is decidable
from its own two fields, and a person's anchoring Registration is the
first their author signed in the published order — the same genesis
authorship records the ranking slice keys recency on (`SliceNode.genesis`).
A walk-back is the act that lands a bundle that says something at
`(0, 0)` ("The read-side bundle fold" below): a counter-pick landing
there, or a severance batch, every record of it. The batch is
recognised by its shape — the counter-records the sum standing before
it stages — compared whatever order the host published them in,
since a batch's records declare no dependency on one another. A
citation's withdrawal is the same shape on the Reference family: the
counter-records that net an (author, citing artifact, target) bundle
to `(0, 0)` (`prepareReferenceWithdrawal`), read off that bundle
the same way — the record carries no marker of it. Which
vouch landed an account is the application ledger's: the first of
the account's approval vouches to land, the one `User.invitedBy`
names. The `genesis` filter on the record reads keeps exactly the
GENESIS records (`true`) or the rest (`false`), so a count and the
rows it counts never disagree. The profile's figures count bundles,
never records ([open-questions.md Q35](../open-questions.md)): one
person's opinions toward one target are one, however often revised.
`Posts` is `User.posts`' `totalCount` — every post the person
published, a still-settling one and a removed one included, never an
edit: exactly the rows the Posts view lists. `Opinions received` is `incomingRecords(family: OPINION,
payloadMarked: false)`'s `bundleCount` — the people holding an
opinion on the person — and `Opinions given` is
`outgoingRecords(family: OPINION, toKind: USER, payloadMarked:
false)`'s — the people they hold one on: exactly the rows the
opinions page lists, which folds the same unmarked records.

### Per-field moderation

Each user-authored field carries its moderation status co-located
with its value, so a redacted field is never confused with an empty
one. Scalar fields use a wrapper type; `value` is null when the field is
redacted (or unset, where optional), and `status` says which. A
deliberately empty value — a full-empty payload,
[layers.md §5](../primitive/layers.md#5-deletion-policy) — is an
empty string under `NORMAL` status: empty is a value, null never is.

```graphql
"Text carrying its own moderation status. `value` is null when the
 field is redacted, or unset where the field is optional — `status`
 disambiguates."
type ModeratedText {
  value: String
  status: FieldModerationStatus!
}

"A single media asset carrying its own moderation status."
type ModeratedMedia {
  value: MediaAttachment
  status: FieldModerationStatus!
}

"Per-field moderation state. SENSITIVE is the read-side flag the
 frontend filters on. REDACTED means the value is gone and the mark
 remains — and redaction is record-granular: an illegal verdict
 removes the whole record's payload (full → reduced), so every
 field carried by that payload goes REDACTED together
 (moderation.md). Per-field granularity exists for SENSITIVE only."
enum FieldModerationStatus { NORMAL SENSITIVE REDACTED }
```

SENSITIVE reaches these fields from two **independent** marks: a
passed moderation Proposal, and the **author's own mark** at
compose time ("Content authoring" below). The status is their OR,
and neither side can clear the other
([moderation.md](../instances/moderation.md)). They read alike by
design — the same status on the same fields — and a self-mark's
reach is fixed: the body veils as one region and the title stays
NORMAL beside it. `sensitiveReason` on a content node is the
author's own optional line, null for a moderator's verdict; the
author's mark on its own reads `sensitiveSelfMark`.

A media *gallery* (a list) can't wrap generically, so those fields
keep their list and carry a sibling
`attachmentsStatus: FieldModerationStatus!` — **one state for the
whole set**. There is no per-asset sensitivity, because a reader
never sees one: a sensitive post blurs as one region across
media, text and description together, with the title outside it.
A `MediaAttachment`'s own `status` carries redaction only, so the
client can place the "Removed" mark on the picture it belongs to.
Every content-bearing node also keeps the node-level
`moderationStatus: ModerationStatus!` cache — the cheap "is
anything wrong here" check. The
substrate-visible verdict behind these flags is The Moderator's
Tag record toward a named moderation Type; the flags are the
Postgres projection of it
([moderation.md](../instances/moderation.md)).

### Pagination

```graphql
"Relay cursor-pagination metadata."
type PageInfo {
  hasNextPage: Boolean!
  hasPreviousPage: Boolean!
  startCursor: String
  endCursor: String
}
```

Every list is a Relay connection: a `<Element>Connection` with
`edges: [<Element>Edge!]!`, `pageInfo: PageInfo!`, and an optional
`totalCount: Int`; each `<Element>Edge` has `cursor: String!` and
`node: <Element>!`. Connections are materialized per element type
in the sections that use them.

### Error types

The business-failure tier of the error model (governing principles).
`UserError` is the per-payload list every mutation carries; transport
faults need no type, riding the `errors` array with an `extensions.code`.

```graphql
"A recoverable, expected failure of a mutation — a bad value or a
 business-rule rejection the end user should see and act on. A payload's
 `userErrors` is empty exactly when the mutation succeeded; a non-empty
 list means the named result field is null."
type UserError {
  "Developer-facing fallback text; the client localizes off `code`."
  message: String!
  "The stable code the client switches on."
  code: ErrorCode!
  "Path to the offending input field — e.g. [\"declaredGoal\"], or
   [\"attachments\", \"0\", \"mediaId\"] into a nested input; null for a
   whole-operation failure."
  field: [String!]
}
```

---

## Type system — actors and content

The actor nodes and the public content nodes. To keep the listings
readable, interface fields are **implied and omitted** from each
body: the `Node` fields (`id`, `createdAt`, `updatedAt`,
`outgoingRecords`, `incomingRecords`) on every type, and the
`Actor` fields (`handle`, `displayName`, `avatar`, `websiteUrl`,
`networkRole`, `payoutAddress`, `moderationStatus`, `inviteLinks`,
`approvalQueue`)
on the actor types. Only fields beyond the implemented interfaces
are shown.

Two consequences of earlier principles show up throughout:

- **Moderated fields co-locate value and status** — each is a
  `ModeratedText` / `ModeratedMedia` whose `value` is null when
  redacted (or unset, where the field is optional), with `status`
  telling the two apart. A gallery keeps its list plus a sibling
  `attachmentsStatus`.
- **Relationships stay generic** except the fundamental links
  pulled forward as named views: `author` on every authored node,
  `target` on a Comment, `chat` on a ChatMessage, and the
  fold-derived views (`members`, `currentOwner`) whose value is a
  declared fold rather than a record list. Everything else is
  reached through `outgoingRecords` / `incomingRecords` until a
  named view earns its place.

### Supporting display type

```graphql
"A media asset (image / video / audio). Not a graph node — parents
 point at it and it never points back — so it carries no records.
 Bytes live in the media store, verifiable against the digests
 committed in the referencing payload envelope (substrate.md §7)."
type MediaAttachment {
  id: UUID!
  "Absolute, minted per read from the media origin's configured base."
  url: String!
  "The digest the payload envelope commits, lowercase hex."
  digest: String!
  "The algorithm `digest` is under — `sha256` today."
  digestAlgo: String!
  "The upload digest, lowercase hex under `digestAlgo`: the bytes as
   they arrived, after the metadata strip — the server's echo of the
   hash the uploading device took of what it sent, and what a
   placement's manifest witnesses beside `digest` (per-asset map
   key 5). Equal to `digest` for an asset stored as it arrived. It
   belongs to the id this value answers under: read through an upload
   or `mediaAttachment(id)`, the upload the caller named, never the
   asset a merge resolved it to."
  uploadDigest: String!
  mimeType: String!
  "Whether the bytes are final. PROCESSING while the server re-encodes
   an upload to the served target, READY once the stored bytes are the
   ones the asset will always serve, FAILED when it cannot be made
   servable. Prepare refuses anything but READY, so every asset a
   parent carries is READY. While PROCESSING, `url`, `digest` and
   `sizeBytes` describe the bytes as they arrived."
  state: MediaAttachmentState!
  "Why the asset is FAILED, worded for its author; null otherwise."
  failureReason: String
  "Null past 32 bits rather than wrapping: the column is 64-bit."
  sizeBytes: Int
  "The description the referencing version witnessed for this
   placement (the manifest entry's alt text) — a fact about the
   parent–asset relationship, resolved from the version's junction
   row, so the same asset can read differently in two parents.
   Null when undescribed, and null once the asset is removed —
   redaction takes the description with the picture."
  altText: String
  "NORMAL, or REDACTED once the bytes are removed. Never SENSITIVE."
  status: FieldModerationStatus!
  "Layout hints the frontend reads to reserve space before load."
  options: MediaOptions!
  "The poster this placement is covered by — the still a video shows
   before playback and wherever autoplay does not run. Resolved from
   the referencing version's junction row, like `altText`, so an edit
   can name a different cover without touching the video. Null unless
   the placement names one, and outside a placement. A different
   question from the gallery's `isCover`, which selects the attachment
   that leads a multi-asset post; this one says what covers a single
   asset, and it is a real foreign key so the poster is redacted with
   its video (data-model.md)."
  coverMedia: MediaAttachment
  "True when coverMedia is a frame taken from the clip rather than a
   still its author chose — the authoring fact the version's manifest
   witnessed beside the cover (data-model.md, per-asset map key 4).
   Resolved from the junction row like coverMedia, and only ever true
   where the placement names a cover: false on a chosen cover, on a
   placement without one, and outside a placement."
  coverTaken: Boolean!
  "The account that uploaded the asset."
  author: User
  createdAt: DateTime!
}

enum MediaAttachmentState { PROCESSING READY FAILED }

type MediaOptions {
  "The displayed shape after container rotation, as \"W:H\", so layout reserves space pre-load."
  aspectRatio: String
  "Duration in milliseconds; null until video lands."
  durationMs: Int
}
```

`digest` and `digestAlgo` are exposed so the transitive witness is
**checkable rather than asserted**: a reader hashes the bytes it
was served and compares them against the record that carries
them. The algorithm rides beside the digest so a reader never
infers it from a length.

`uploadDigest` is the **upload echo**. The device hashes exactly
the bytes it is about to send — after its own strip and encode —
and holds the upload's answer to that hash before the asset may be
attached: a mismatch means the server recorded other bytes than
were sent (its strip repaired them, or something between changed
them), and the upload fails, retryably, without the asset ever
being named. Every manifest entry then carries both digests, and
the device's intent check holds key 0 to the `digest` it read at
READY and key 5 to its own hash. It is a field rather than a reuse
of `digest` because a retried upload resolves to an existing row
whose `digest` is already the rendition: echoing `digest` would
make a legitimate retry look like a server that kept other bytes.
An upload or `mediaAttachment(id)` read therefore answers under
the id it was asked by — a merged upload reads as the asset it
merged into, under its own id and with its own `uploadDigest`.

`url` is absolute because the bytes come from the media store's
own origin rather than the API's. It is minted per read from a
configured base and never stored on the row — a stored URL would
bake a deployment's address into the data and rot the moment the
store moved.

`status` is the visible mark for a removed asset, carried on the
contract rather than left to a failed fetch: the store answers a
removed object with a 404, which renders as a broken image, and
this field is what lets a client draw the calm "Removed"
placeholder instead of a silent gap.

### Actors

```graphql
"A person on the platform — an L1 Actor + Profile grounded pair
 whose signing key lives on their own device; the server-side
 account (user_credentials) authenticates the service, never the
 graph (auth.md)."
type User implements Node & Actor {
  "The person's raw L1 identifier as a record toward them names it —
   prof:<address>; null for a keyless account. A device binds the
   acts it signs toward this person to it."
  graphId: String
  "Free-text profile bio."
  bio: ModeratedText!
  "The account's deletion, if it was deleted — the visible mark it
   leaves (never erase silently), which stands in the bio's place.
   Readable by everyone. Null while the account stands, a deletion's
   grace period included, while an execution is still running, and on
   a deleted account whose record does not say who deleted it."
  removal: AccountRemoval
  "When the viewer saved this person; null when not kept, or with no
   session. What the profile menus' Save / Unsave row reads."
  viewerBookmarkedAt: DateTime
  "The person's posts — the profile's Posts view and its Posts
   figure: the post listing's own order narrowed to them, pending
   entries first, a removed post included, never an edit."
  posts(first: Int, after: String, last: Int, before: String, includePending: Boolean! = true): PostConnection!
  "The person's comments — the profile's Comments view — whatever
   they answer, in the thread read's newest-first order: pending
   entries first, a removed comment included, never an edit."
  comments(first: Int, after: String, last: Int, before: String, includePending: Boolean! = true): CommentConnection!
  "The person's chronicle — the profile's Everything view: every
   record they authored, newest first in landing order, the posts and
   comments they signed that are still settling ahead of them in the
   content listings' order, each wearing its `landing`. Any other act
   joins once it has landed, as its record; a settling post or comment,
   once landed, stands as its minting record."
  chronicle(first: Int, after: String, last: Int, before: String, includePending: Boolean! = true): ChronicleEntryConnection!

  # Private viewer state — each field resolves only when the authenticated
  # viewer is this User; null otherwise (see "Private viewer state" below).
  "Saved-for-later nodes: the posts, comments and people the viewer
   kept, one mixed list, newest first by `bookmarkedAt`. Paging is
   keyset on `(bookmarkedAt, node id)`, so a save made elsewhere while
   the list is open joins at the next read and never shifts a page.
   Kept things stay in the list whatever becomes of them — removed,
   redacted, a deleted account, or an actor the viewer hid — and read
   through their own status; hiding never narrows it. A kept node that
   no longer resolves — a pending write that never landed — is
   skipped. `query` narrows the list by the one search law (Search
   section) over the saved set alone — the matcher runs on the server,
   so a match is found wherever it stands in the list. Narrowed, the
   list is sectioned as search is — people, then content — newest save
   first inside a section, and paged on its own cursors; a blank or null
   `query` narrows nothing. While saved content matching the query
   stands beside its people, the people section serves only its three
   newest saves, and `hasMorePeople` says whether more match — the See all
   profiles door, which is the same query with only USER in `kinds`.
   `kinds` narrows the list to those kinds, with or without a query
   (null or empty = every kind Saved holds: USER, POST, COMMENT; another
   kind is BAD_INPUT). A query past the search length cap is BAD_INPUT.
   Field-level: viewer-only."
  bookmarks(query: String, kinds: [NodeKind!], first: Int, after: String, last: Int, before: String): BookmarkConnection
  "The seen-list (feed-ranking.md §9.4): every node the viewer has
   seen, once each, newest first by first seeing — the list the
   ranked feed filters by, and History's feed. Re-seeing never moves
   an entry. `kinds` narrows (null or empty = every kind History
   serves: POST, COMMENT, USER, HASHTAG; a kind outside the served set
   is BAD_INPUT, and later slices widen the set), with or without a
   query. `query` narrows the list by the one search law (Search
   section) over the seen set alone — the matcher runs on the server,
   so a match is found wherever it stands in the list. Narrowed, the
   list is sectioned as search is — people, then topics, then content
   — newest first seeing first inside a section, and paged on its own
   cursors; a blank or null `query` narrows nothing. While a seen
   thing of another kind matching the query stands beside its people,
   the people section serves only the three people first seen most
   recently, and
   `hasMorePeople` says whether more match — the See all profiles
   door, which is the same query with only USER in `kinds`. The
   topics section is capped the same way, to the three topics first
   seen most recently, and `hasMoreTags` says whether more match —
   the See all tags door, which is the same query with only HASHTAG
   in `kinds`. A query
   past the search length cap is BAD_INPUT. A hidden actor's posts
   and comments stay out while the actor is hidden, and their own
   profile stays; a removed thing keeps its place and reads its
   removal mark. A thing whose node no longer resolves — a pending
   write that never landed — is skipped. Field-level: viewer-only."
  viewHistory(
    kinds: [NodeKind!]
    query: String
    first: Int, after: String, last: Int, before: String
  ): ViewHistoryConnection
  "Actors this user has hidden from their own feed — a read-side
   comfort applied post-rank on the viewer's side (feed-ranking.md
   §8.2, §9.1); it does not lift the viewer's own records' effect on
   anyone else's feed. Most recently hidden first; keyset on
   `(hiddenAt, actor id)`. Field-level: viewer-only."
  hiddenActors(first: Int, after: String, last: Int, before: String): HiddenActorConnection
  "The people this user vouched in — every account whose admitting
   vouch, the one `invitedBy` names on that account, is this user's
   Opinion (auth.md \"Approval and landing\"). A vouch on an account
   that has not landed, and a later vouch-Opinion on one that has, is
   not one. Newest vouch first, keyset on the vouch record's
   key of record; `vouchedAt` is that record's `landedAt`. The
   admission stands whatever followed it: a stance walked back since,
   or the account deleted since, which reads as every deleted account
   reads. An invalid cursor is BAD_INPUT. Field-level: viewer-only."
  vouchedIn(first: Int, after: String, last: Int, before: String): VouchedInConnection
  "The topics the viewer holds — every Type toward which their netted
   Affinity bundle is not (0, 0): the read-side bundle fold (The
   generic stance) taken across every Type at once, and nothing else.
   A bundle walked back to (0, 0) leaves the list; one at zero on a
   single axis stays, and one held against — negative association —
   stands in it like any other. Strongest first by association: the
   folded pDirected descending, then the name ascending, so the order
   is total; keyset on `(pDirected, name)`. A page is a snapshot: a
   stance the viewer changes while the list is open moves its row at
   the next read. `includePending` carries the meaning and default it
   has on `viewerStance` — the L2 view also folds the viewer's own acts
   in flight, so a follow joins and a walk-back leaves at once. An
   invalid cursor is BAD_INPUT. Your topics reads the list, and
   Explore's door its `totalCount`. Field-level: viewer-only."
  heldTopics(includePending: Boolean! = true, first: Int, after: String, last: Int, before: String): HeldTopicConnection
  "Acts other actors made that reached this user's content, profile or
   application — newest first, one row per act (notifications.md). A
   hidden actor's rows stay out while the actor is hidden. Keyset on
   `(createdAt, id)`: a row arriving while the reader scrolls sorts
   above the open page, so forward paging never shifts. Field-level:
   viewer-only; null otherwise."
  notifications(first: Int, after: String, last: Int, before: String): NotificationConnection
  "Whether a row has arrived since the viewer last opened the list —
   the band's dot. A boolean, never a count; a hidden actor's rows
   never light it. False for any viewer but the account's own."
  hasUnreadNotifications: Boolean!
  "Active authentication sessions, one per refresh token."
  sessions: [Session!]
  "When the password was last set — at registration, a reset or a
   change. Field-level: viewer-only."
  passwordChangedAt: DateTime
  "Cross-device preferences."
  preferences: UserPreferences
  "The viewer's pending staged writes — acts mid-handshake,
   awaiting a signature, the host seal, or confirmation, across
   devices."
  stagedWrites(first: Int, after: String, last: Int, before: String): StagedWriteConnection
  "The client-encrypted key-backup blob, if one was uploaded —
   ciphertext under the recovery code; the server cannot decrypt it
   (auth.md \"Key recovery\")."
  keyBackup: String
  "When the stored key backup was made — the newest, the one
   recovery serves; null when none was uploaded. Field-level:
   viewer-only."
  keyBackupCreatedAt: DateTime
  "The account's attached actor public key (base64), null before the
   key ceremony. The client's repair-attach verifies the device-held
   key against this before offering it, so a device carrying another
   account's key never blind-fires the attach (roadmap.md slice 1.1)."
  actorPubkey: String
  "The account's attached address, null before the key ceremony."
  realizationAddress: String
  "The account's service state — gates acting through CoGra
   (auth.md \"Account states\")."
  accountState: AccountState
  "The freeze standing on the account; null while it is not frozen.
   `register`, `logIn` and `refreshSession` carry it under
   `auth.user`. Field-level: viewer-only."
  accountFreeze: AccountFreeze
  "Whether the account's email is verified — one of the two
   approvability proofs while an application is pending."
  emailVerified: Boolean
  "The account's email address. Field-level: viewer-only."
  email: String
  "The account's email change in flight, if any; null when none is
   pending or the last one ran out. Field-level: viewer-only."
  pendingEmailChange: PendingEmailChange
  "The Terms version waiting for the viewer's acceptance: the one
   CoGra announced last, before the day it applies or after it. Null
   when nothing waits — the viewer accepted it, or none was announced.
   `acceptTerms` takes the version this names. Field-level:
   viewer-only."
  termsToAccept: LegalVersion
  "The account's current application — the applicant's own view of
   its progress; null when the account has none. With several paths
   it is the landed one; else the approved-not-landed one with the
   earliest live vouch; else the newest waiting one; else the newest
   closed one."
  application: Application
  "The account's own ask link — the standing capability that lets
   any member it is handed take up the application (auth.md \"The
   ask link\"). Holding the id is holding the link, so this
   resolves only for the account itself; null for accounts that
   never applied."
  askLink: UUID
  "The member whose vouch-Opinion landed the account first — the
   reciprocation gesture's target (the graph's own record of the
   vouch is that member's Opinion). Null before landing, and for
   accounts without an application trace (genesis actors)."
  invitedBy: Actor
  "Whether the viewer's reciprocal Opinion toward invitedBy exists —
   confirmed in the record mirror (latched on the landed application
   row) or in flight as one of the viewer's signed staged writes. Drives
   the first-login reciprocation prompt (auth.md \"Reciprocation is
   the joiner's own act\"). Vacuously true when invitedBy is null —
   and for any viewer but the account's own: the field exists only
   to drive the viewer's own prompt."
  hasReciprocated: Boolean!
  "Whether the account dismissed the vouch-back prompt — for good,
   on every device (auth.md \"Reciprocation is the joiner's own
   act\"). Vouching back stays reachable from the inviter's profile.
   Field-level: viewer-only; false for any other viewer."
  vouchBackDismissed: Boolean!
  "The account's confirmed deletion in its grace period — the
   Settings band and the pending screen read it. Viewer-only; null
   when none is confirmed (a requested-not-confirmed deletion has no
   status) and once cancelled."
  accountDeletion: AccountDeletion
  "How the viewer's own account is deleted from here — the one
   deletion verb that will answer, or LOCKED while neither will.
   Computed on the server (never re-derived by a client from
   `application.*`). Field-level: viewer-only; null on anyone else's
   account."
  deletionPath: AccountDeletionPath
}

"One entry of a person's chronicle: a record that is ordered fact, or
 a post or a comment they signed that is still settling, read off its
 own `landing`. A union, as the members share no interface."
union ChronicleEntry = Record | Post | Comment

"A group acting through one graph identity (household, band, co-op,
 company, …) — one L1 Actor + Profile like any other; membership is
 a public payload fold, custody is creator-held with per-member
 co-signing (collectives.md)."
type Collective implements Node & Actor {
  "Profile description."
  description: ModeratedText!
  "The social contract — per-action governance rules, carried in
   the Collective's Registration profile payload and amended
   through its own governed flow. Typed in the governance section."
  governance: Governance!
  "Current members — the public membership fold: member iff the
   member-side payload-marked Opinion and the collective-side
   decision-backed recognition both stand, newest records agreeing
   (collectives.md §5). A fold view over records, not stored state."
  members(first: Int, after: String, last: Int, before: String): CollectiveMemberConnection!
}
```

### Content nodes

```graphql
"Text and/or media authored by an actor — the primary public
 surface and the canonical feed-ranking target. Minted by a Publish
 record; edits are ordinary-role Publish + payload records at
 the author's attachment pick (0 unless moved), read by the
 chain-ordered fold — the newest
 record's payload is the whole content state
 (substrate.md §9, post.md §4)."
type Post implements Node {
  "The post's raw L1 identifier — the mint its genesis record
   minted. A device binds the acts it signs about this post to it."
  graphId: String!
  "The act that minted this post, pending included — what
   `removeContent` names. Known from the moment the post is
   prepared: a post still in flight has no Record yet, and its
   genesis act is the record it will be."
  genesisRecordId: RecordId!
  "Optional title / headline."
  title: ModeratedText!
  "Optional short summary or subtitle."
  description: ModeratedText!
  "The words half of the body; value null on a media post, whose
   body is its gallery. Exactly one of content.value and
   attachments carries the body."
  content: ModeratedText!
  "The author's own sensitive mark, alone — not the veil, which is
   the OR of this and a moderator's verdict. An edit switch reads
   this: it is the only one of the two an edit can change."
  sensitiveSelfMark: Boolean!
  "The public reason the author gave for their own sensitive mark;
   null when unmarked, when the mark carries no reason, and when
   the payload has been removed."
  sensitiveReason: String
  author: Actor!
  "The gallery, in the author's order, the first entry the cover."
  attachments: [MediaAttachment!]!
  "Moderation status for the attachment gallery as a whole."
  attachmentsStatus: FieldModerationStatus!
  moderationStatus: ModerationStatus!
  "The node's payload removal, if any — the visible mark removal
   leaves (never erase silently); null while the payload is
   carried."
  removal: Removal
  "The qualifiers the minting Publish record carried."
  license: License!
  "This post's direct comments — genesis Reviews whose actor leg
   enters here — newest-first (a comment's landing position is its
   genesis, so edits never reorder the thread). The named view over
   records(target:, family: REVIEW)."
  comments(first: Int, after: String, last: Int, before: String, includePending: Boolean! = true): CommentConnection!
  "This post's current topics — the author's own declarations, as
   the current-topics fold reads them: newest record per (author,
   content, Type), (0, 0) read as withdrawn (hashtag.md §4).
   Third-party claims wait on the forward-path weight that gates
   them (slice 3)."
  topics(includePending: Boolean! = true): [TopicClaim!]!
  "This post's current citations — quotes, embeds and mentions the
   author built into it, as the current-references fold reads them:
   the (author, artifact, target) bundle summed then clipped, a
   bundle netting to (0, 0) read as withdrawn. The author's own
   citations only; a stranger's citation off this post reaches a
   viewer through the citer, at the forward-path weight that gates
   them (slice 3)."
  references(includePending: Boolean! = true): [ReferenceClaim!]!
  "How many rows `references` serves under the same
   `includePending`, for the same viewer — the number a card's tags
   line prints, read without the rows or their targets. One grouped
   count for a page of cards, priced as one field."
  referenceCount(includePending: Boolean! = true): Int!
  "When the viewer saved this; null when it is not kept, or with no
   session. What the menus' Save / Unsave row reads."
  viewerBookmarkedAt: DateTime
}

"A threaded response — minted by a Review record targeting whatever
 it responds to; reply chains are causal chains of Reviews and
 depth attenuates natively (comment.md)."
type Comment implements Node {
  "The comment's raw L1 identifier — the mint its genesis record
   minted. A device binds the acts it signs about this comment to
   it."
  graphId: String!
  "The act that minted this comment, pending included — what
   `removeContent` names."
  genesisRecordId: RecordId!
  "The body."
  content: ModeratedText!
  "The author's own sensitive mark, alone — the state an edit
   switch reads, for the reasons a post's carries."
  sensitiveSelfMark: Boolean!
  "The author's own sensitive-mark reason; same three nulls a
   post's carries."
  sensitiveReason: String
  author: Actor!
  "The node this comment is on — the Review's parent."
  target: CommentTarget!
  "The post this comment's thread hangs under — the target itself
   for a top-level comment, the thread's post for a reply at any
   depth (replies are uncapped, so a client never walks `target` to
   find it). What a comment row's `on <title>` names and opens."
  post: Post
  "The gallery, in the author's order; a comment gallery has no cover."
  attachments: [MediaAttachment!]!
  "Moderation status for the attachment gallery as a whole."
  attachmentsStatus: FieldModerationStatus!
  moderationStatus: ModerationStatus!
  "The node's payload removal, if any — the same mark a post's
   carries."
  removal: Removal
  "The qualifiers the minting Review record carried."
  license: License!
  "This comment's direct replies, oldest-first by default: landed
   replies in landing order, then pending ones closing the branch."
  replies(order: ReplyOrder! = OLDEST_FIRST, first: Int, after: String, last: Int, before: String, includePending: Boolean! = true): CommentConnection!
  "This comment's current topics — the same fold and the same
   author-owned channel as `Post.topics`; a Comment is Taggable
   like any other content node."
  topics(includePending: Boolean! = true): [TopicClaim!]!
  "This comment's current citations — the same fold and the same
   author-owned channel as `Post.references`; a Comment is a citing
   artifact like any other passive node."
  references(includePending: Boolean! = true): [ReferenceClaim!]!
  "The same count `Post.referenceCount` reads, for this comment's
   `references`."
  referenceCount(includePending: Boolean! = true): Int!
  "When the viewer saved this; null when it is not kept, or with no
   session. What the menus' Save / Unsave row reads."
  viewerBookmarkedAt: DateTime
}

"Reply order within one branch (design: replies read oldest first,
 the thread's top level newest first)."
enum ReplyOrder { OLDEST_FIRST NEWEST_FIRST }

"A content node's payload removal, read off the node itself —
 `Post.removal` and `Comment.removal`. Nodes are never deleted, so
 a removed node still resolves and wears this mark wherever it
 appears: as a citation's target, a History entry, a feed card, a
 kept pick. `at` is the removal's own moment — when the node's
 current version went REDUCED, the instant its head tombstone
 carries; never `updatedAt`, which a removal does not move. `by`
 is read off the tombstone's reason: user-content-removal is
 AUTHOR, user-account-deletion ACCOUNT, platform-rules and
 platform-legal PLATFORM, any other trigger MODERATION. Which of
 the two platform reasons it was is recorded, not served."
type Removal {
  at: DateTime!
  by: RemovalAgent!
}

"Who removed the payload. AUTHOR: `removeContent`. ACCOUNT: the
 author's account deletion with the content sweep. PLATFORM: CoGra
 itself, with this piece alone (erasure.md §5) or with the author's
 whole account (auth.md \"Deletion by CoGra\"). MODERATION: a passed
 moderation verdict (the moderation half, post-MVP). AUTHOR and ACCOUNT both read `Removed by its author`;
 the data keeps them distinct."
enum RemovalAgent { AUTHOR ACCOUNT PLATFORM MODERATION }

"An account's deletion, read off the account itself — `User.removal`,
 the counterpart of a post's or a comment's `Removal`. `at` is the
 deletion's own moment, the instant the profile's tombstone carries;
 never `updatedAt`, which a deletion does not move. `by` is read off
 the tombstone's reason: user-account-deletion is HOLDER,
 platform-rules and platform-legal PLATFORM; which of the two it was
 is recorded, not served. A reason that names no account deletion is
 no mark: the field is null, never a guess."
type AccountRemoval {
  at: DateTime!
  by: AccountRemovalAgent!
}

"Who deleted an account. HOLDER: the person whose account it was.
 PLATFORM: CoGra."
enum AccountRemovalAgent { HOLDER PLATFORM }

"What a Review can respond to — root content, another Comment, a
 conversation, a good, or a person's profile (edges.md §3)."
union CommentTarget = Post | Comment | Chat | ChatMessage | Item | User | Collective
```

Coverage is staged by slice: the exported SDL carries each union
variant, `Node` implementor, and interface field from the slice
that builds its type — the content slice ships Post and Comment
with the id/createdAt/updatedAt core of `Node`, and serves
`Comment.target`, `Record.author`, and record node resolutions as
nullable until the remaining types exist. `moderationStatus` and
the per-field statuses serve constant NORMAL until the moderation
slice stores verdicts.

```graphql

"A conversation container — a first-class public node, minted by
 its founder's own Participant record (the founding payload carries
 name, description, image digests, and the governance map).
 Membership and who-talks-to-whom are public; only encrypted
 message bodies are opaque (chats.md)."
type Chat implements Node {
  "Optional display name — any chat may set one, 1:1 or group."
  name: ModeratedText!
  description: ModeratedText!
  image: ModeratedMedia!
  "The founding actor."
  author: Actor!
  "Per-decision governance — the chat's governance map: eligibility,
   role weights, thresholds, amendment gates. Typed in the
   governance section."
  governance: Governance!
  "Current members — the membership fold over the bundled lineage:
   member iff not banned, and the actor's own ≺-latest
   {Participant, Leave} — keyed on leg role, a move's A-leg is a
   departure — is a Participant strictly ≺-following any recognized
   De-invite, recognized per the chat's admission policy
   (chats.md §4). A fold view, not stored state."
  members(first: Int, after: String, last: Int, before: String): ChatMemberConnection!
  "Current E2EE key epoch — derived from the public membership
   transitions, counted over the bundled lineage (rotation is
   automatic on every membership transition; a linear succession is
   membership-preserving and rotates nothing; governance-routed
   mid-epoch rotation adds one); no counter is stored anywhere
   (chats.md §7)."
  epoch: Int!
  "The requesting user's last-read timestamp in this chat; null when
   anonymous or never read. Field-level, viewer-scoped."
  lastReadAt: DateTime
  "Count of messages newer than the viewer's lastReadAt; null when anonymous."
  unreadCount: Int
  moderationStatus: ModerationStatus!
}

"A single message in a Chat — minted by a Send record; itself a
 first-class node: likeable, commentable, referenceable."
type ChatMessage implements Node {
  "The body. `value` is plaintext when contentPrivacy is PLAINTEXT,
   ciphertext when ENCRYPTED — returned to everyone, decryptable
   only by a holder of the chat key; null when redacted."
  content: ModeratedText!
  contentPrivacy: ContentPrivacy!
  "The chat-key epoch the ciphertext is under; null for plaintext."
  epoch: Int
  author: Actor!
  "The chat this message belongs to."
  chat: Chat!
  attachments: [MediaAttachment!]!
  "Moderation status for the attachment gallery as a whole."
  attachmentsStatus: FieldModerationStatus!
  moderationStatus: ModerationStatus!
}

"Per-message body privacy. A single chat may mix both freely."
enum ContentPrivacy { PLAINTEXT ENCRYPTED }

"A physical or digital good — minted by its genesis Owner record.
 Ownership is L1's settlement machinery: Bid → Accept → Ratify,
 title moving at the epoch certificate; CoGra never authors title
 (items.md)."
type Item implements Node {
  name: ModeratedText!
  description: ModeratedText!
  "The listing actor — the genesis Owner's author."
  author: Actor!
  "The current certified owner — owner^(k), consumed read-only from
   L1's published title certificate; never a CoGra-authored fact."
  currentOwner: Actor!
  attachments: [MediaAttachment!]!
  "Moderation status for the attachment gallery as a whole."
  attachmentsStatus: FieldModerationStatus!
  moderationStatus: ModerationStatus!
}

"A settlement node minted by a Bid — the offer thread's middle
 node, targeted by Withdraw / Rescind control records. Surfaced for
 the marketplace flows; the price is a term on the Bid's payload
 (items.md)."
type Offer implements Node {
  "The Bid that minted this offer."
  bid: Record!
  item: Item!
}

"A topic — on the substrate an L1 Type node: named identity,
 compared by byte equality, anchored vacuously, owned by nobody
 (hashtag.md). CoGra's naming service canonicalizes (one leading
 '#' stripped, ASCII-lowercased) and keys its registry by UUIDv5 of
 the canonical name; a name outside the identifier atom is refused
 at the field that carried it. Authorless and, by CoGra's declared
 traversal policy, a forward-traversal sink: rankable, never
 transit. Content reaches it through Tag records; follows are
 Affinity records; a ChatMessage cites it by Reference.

 Not a `Node`: the interface's createdAt, updatedAt, and landing
 are substrate facts about a minted node, and nothing mints a Type
 — there is nothing to date and nothing to land. Its id is the
 derivation itself, a pure function of the name."
type Hashtag {
  "UUIDv5(HASHTAG_NAMESPACE, name) — the same id on every instance
   and fork."
  id: UUID!
  "Canonical tag, lowercase and without '#'."
  name: ModeratedText!
  moderationStatus: ModerationStatus!
  "The content currently tagged with this topic, newest claim
   first — the current-topics fold read from the Type's side, over
   the content-intrinsic channel: claims whose author is the
   content's own author. A stranger's tag reaches a viewer only
   through the tagger, at the viewer's forward-path weight, and
   that weight is the ranker's (slice 3, feed-ranking.md §4). A
   plain list rather than a connection — the fold is limit-bounded,
   not cursor-bounded, and a Relay connection would promise a
   pagination the read cannot honour."
  taggedContent(limit: Int, includePending: Boolean! = true): [TaggedContent!]!
  "How many things carry this topic: the number of rows
   `taggedContent` would serve under the same `includePending` for
   the same viewer if it took no limit. A removed thing counts,
   since its claim stands. Priced as one field."
  taggedContentCount(includePending: Boolean! = true): Int!
  "The newest thing carrying this topic that was not removed, in
   `taggedContent`'s order and under its view: a post or comment
   whose `removal` is null, or an account that was not deleted. Null
   when nothing carries the topic, and when everything carrying it
   was removed; `taggedContentCount` tells the two apart."
  newestUnremovedContent(includePending: Boolean! = true): TaggedContent
  "The viewer's own Affinity bundle toward this topic — the follow
   control's read, and with `pick` where a candidate would land it."
  viewerStance(pick: StancePickInput, includePending: Boolean! = true): StanceBundle
  "The borrowed view's landed Affinity bundle toward this topic, for
   a request with no session — read-only, what a guest's follow face
   wears; null with a session and where it holds none."
  borrowedStance: BorrowedStance
}

"One node currently tagged with a topic."
type TaggedContent {
  node: Node!
  relevance: Dimension!
  confidence: Dimension!
  pending: Boolean!
}

"One current topic claim on a node — a chip in the chip row. The
 bundle key is (author, content, Type) and the newest record in it
 wins; (0, 0) is a withdrawal and never appears here."
type TopicClaim {
  hashtag: Hashtag!
  "Relevance `r` — how much the topic is the content's."
  relevance: Dimension!
  "Confidence `c` — how firmly the claim is held."
  confidence: Dimension!
  "True while the winning record is still in flight."
  pending: Boolean!
}

"One standing citation from an artifact — a chip in the reference
 row. The bundle key is (author, citing artifact, target) and its
 records *net*: a citation revised twice folds to the sum of all
 three records, clipped to the census range, and a bundle netting
 to (0, 0) is withdrawn and never appears here."
type ReferenceClaim {
  "The cited node, typed. Null when this instance cannot type the
   far end — the fold reads the mirror, which reaches further than
   both the display store and CoGra's own target policy — in which
   case targetId still names it."
  target: ReferenceTarget
  "The cited node's raw L1 identifier, always present: the citation
   stands as a substrate fact whether or not this instance can type
   its far end."
  targetId: String!
  "How load-bearing the cited thing is to this artifact — effort
   `f`, folded and clipped to [-1, 1]."
  relevance: Dimension!
  "Endorsing versus refuting — enthusiasm `e`, folded and clipped.
   Strictly positive on both axes is what makes a mention a vouch."
  support: Dimension!
  "The raw sums before the clip. A withdrawal's counter-records net
   exactly these to (0,0), so a device checks the batch it is asked
   to sign against them."
  rawRelevance: Float!
  rawSupport: Float!
  "How many counter-records withdrawing this citation stages right
   now — the gesture's cost, since each is its own priced act.
   Never zero: a bundle already netted to (0,0) has left the fold.
   Served for the same reason StanceBundle.severanceCost is: a
   removal costing more than one act must say so before it is
   confirmed, and the clipped pair beside it cannot answer that —
   the clip has lost how far past 1 the raw sums reach."
  withdrawalCost: Int!
  "True while any record in the bundle is still in flight."
  pending: Boolean!
}

"One thing the reference finder offers as a citation target. The
 pairing mirrors ReferenceClaim — the typed node for the chip, its
 raw id beside it — with two differences, both following from a
 candidate being a thing about to be *cited* rather than a citation
 already standing. targetId is the L2 UUID rather than the claim's
 L1 identifier string, because ReferenceInput.target takes the L2
 id: the picker hands back exactly what the mutation consumes. And
 target is non-null where a claim's is nullable: a claim is a
 substrate fact that can outrun the display store, while a
 candidate is only ever built from what CoGra can display."
type ReferenceCandidate {
  "The candidate node, typed — the same union a standing citation
   carries, so the picker renders with the components already built
   for the reference row."
  target: ReferenceTarget!
  "The candidate's L2 id: what a ReferenceInput names to cite it."
  targetId: UUID!
}

"What a citation may point at. Quoting, embedding and mentioning
 are one record, and this union *is* the distinction between them:
 a citation whose target is a User is a mention, and one whose
 target is a Post or Comment is a quote or embed — which of those
 two is a render question, not a wire one.

 A Hashtag is absent, and that absence is the contract: a topic is
 tagged, never referenced. The write path refuses a Type target, so
 no citation this instance prepares can have one."
union ReferenceTarget = Post | Comment | User
```

The registry row is written where a record first names the Type,
inside the transaction that stages the act — family-blind, so a
Tag's terminal leg and an Affinity's follow both index the name.
Reads never write one.

### Membership views

The membership folds, surfaced as typed views. These are **fold
results, not nodes**: each row is derived from public records plus
the declared fold rule, cached operationally, and rebuildable —
where a cached row and the records could disagree, the records
govern.

```graphql
"One chat member — a row of the chat membership fold."
type ChatMember {
  member: Actor!
  "Role within the chat — the chat's governance map names the
   vocabulary (admin / chat_mod / member in the reference
   contract); role state rides the governed per-chat flows."
  role: String!
  "The epoch of the Participant record the fold currently reads."
  sinceEpoch: Int!
}
type ChatMemberConnection {
  edges: [ChatMemberEdge!]!
  pageInfo: PageInfo!
  totalCount: Int
}
type ChatMemberEdge {
  cursor: String!
  node: ChatMember!
}

"One collective member — a row of the public membership fold
 (collectives.md §5). Roles are sets; where a gate weighs by role,
 the highest applicable weight counts."
type CollectiveMember {
  "The member — a User, or a Collective (membership recurses)."
  member: Actor!
  roles: [String!]!
  "Ownership stake, when the collective's contract carries one."
  ownershipPct: Float
  "Per-member voting-weight override; null means role-derived."
  votingWeight: Float
  "The epoch of the newest fold-winning record pair."
  sinceEpoch: Int!
}
type CollectiveMemberConnection {
  edges: [CollectiveMemberEdge!]!
  pageInfo: PageInfo!
  totalCount: Int
}
type CollectiveMemberEdge {
  cursor: String!
  node: CollectiveMember!
}
```

### Galleries

A parent's gallery is a **bounded list**, not a connection:

```graphql
attachments: [MediaAttachment!]!
attachmentsStatus: FieldModerationStatus!
```

The write side caps a post at ten attachments and a comment at
four, so the whole gallery is always servable and a page argument
would promise a pagination the read cannot honour. It is the
shape `topics` and `references` carry, for the same reason and
with the same pricing: a fold list takes no page argument and
costs its stated bound, so a gallery inside a nested comment read
adds a bounded cost instead of multiplying by a requested page
size.

The list is the gallery in the author's order and the first entry
is the cover, so the relationship facts a connection edge would
carry need no edge to ride on: order is position, and `isCover`
is the first entry. `isCover` applies to post galleries only; a
comment gallery ignores it and has no cover.

`attachmentsStatus` is the gallery's moderation state — one state
for the whole set, never one per picture. A `MediaAttachment`
carries no sensitivity of its own: sensitivity is a whole-body
state a reader sees as one blur across media, text and
description together.

### Private viewer state

Per-viewer operational state (per [data-model.md](data-model.md)), hung
off the ordinary `User` / `Actor` types as field-level authorization: each
field resolves only when the authenticated viewer is the eligible owner,
and is null otherwise. No `me`-prefixed parallel namespace.

```graphql
"An active authentication session — one per refresh token."
type Session {
  id: UUID!
  "Client-supplied device label, if any."
  deviceLabel: String
  createdAt: DateTime!
  "When the session was last refreshed; null if unused since issue."
  lastUsedAt: DateTime
  expiresAt: DateTime!
  "Whether this is the session that issued the current request."
  isCurrent: Boolean!
}

"A User's cross-device preferences."
type UserPreferences {
  "Sensitive-content filter aggressiveness: 0 (show everything) to 10
   (strictest); null when unset, so the frontend default applies. MVP
   reads it as one threshold: 0 unveils sensitive content wherever the
   account reads (Settings' Always unveil sensitive content); null or
   1–10 keeps the veil. The 0–10 gradient is post-MVP."
  contentFilteringSeverityLevel: Int
  "The license the composer starts a new post from; null when unset, so
   the composer starts at public domain (0/0). It seeds the authoring-time
   declaration and binds nothing: the license is settled per post at its
   genesis signing, and changing this never reaches a post already
   published."
  defaultLicense: License
  "Whether the account has seen the intro — it shows once per
   account, on whichever device signs in first. False until set."
  hasSeenOnboarding: Boolean!
}

"An outstanding invite link issued by an actor — service-side
 staging UX (invitations.md §4, auth.md). Nothing binds at issue
 and the link carries no stance values: the inviter chooses them
 at approval, which is the priced act. Time-gated, single-use
 unless the issuer opened it to multi-use, and revocable —
 revoking stops new staging and leaves staged applications
 approvable (auth.md \"Invite-link generation\"). Its id is the
 link capability, so it is issuer-visible only."
type InviteLink {
  id: UUID!
  "The issuing actor (User or Collective)."
  inviter: Actor!
  "Whether the link admits one applicant slot (single-use) or many
   applicants until expiry (multi-use)."
  singleUse: Boolean!
  createdAt: DateTime!
  expiresAt: DateTime!
  "When the link was revoked; null if still live."
  revokedAt: DateTime
  "Whether the link can stage a new applicant now — the reckoning
   inviteLinkCheck.usable reports."
  usable: Boolean!
  "Applications staged through this link, with their status,
   rejected ones included — this link's share of the issuer's
   approval queue, the whole of which is Actor.approvalQueue."
  applications(first: Int, after: String, last: Int, before: String): ApplicationConnection
}

"An application attempt — the staging provenance and
 approval/landing bookkeeping of an account in the applicant
 state (auth.md \"Application\"). Visible to the actor whose vouch
 it waits on (their approval queue) and to the applying account
 itself (User.application)."
type Application {
  id: UUID!
  "The applying account's handle."
  handle: String!
  "Whether the account has proved its email channel — one of the
   two approvability proofs."
  emailVerified: Boolean!
  "Whether the account has attached its device-minted key and
   address — the other approvability proof."
  keyAttached: Boolean!
  "The applicant's raw L1 identifier, prof:<address>, once the key
   is attached — the node the approver's vouch points at, and what
   the approver's device binds that vouch to. Null before."
  graphId: String
  "The member whose queue this application sits in — whose vouch it
   waits on, or whose vouch is in play: the invite link's issuer for
   the registration application, the member who took it up for an
   ask-link staging (auth.md \"The ask link\"). An account may have
   several open applications, each with its own approver."
  approver: Actor
  "The invite link it came through; null when a member took it up
   through the account's ask link. Field-level: resolves only for
   the link's issuer — its id is the link capability."
  inviteLink: InviteLink
  "Since when this path has a live vouch — its approver's decision,
   whose Opinion has neither landed nor lapsed; null while waiting,
   including after a vouch lapsed. A landed path keeps it."
  approvedAt: DateTime
  "When the approver closed the application without approving it —
   on its own (rejectApplication) or with its link's whole waiting
   queue (rejectLinkApplications); null otherwise. A rejection
   closes this queue entry only: the account persists, and a member
   taking up the account's ask link stages a new application
   (auth.md \"Rejection\")."
  rejectedAt: DateTime
  "When the ceremony completed through this path — the account's
   own Registration and this path's vouch-Opinion both confirmed,
   the vouch the first to land; null otherwise."
  landedAt: DateTime
  createdAt: DateTime!
}
type ApplicationConnection {
  edges: [ApplicationEdge!]!
  pageInfo: PageInfo!
  totalCount: Int
}
type ApplicationEdge {
  cursor: String!
  node: Application!
}

"The Saved list page. Paging is keyset on `(bookmarkedAt, node id)`:
 a save made while the reader scrolls sorts above the open page, so
 forward paging never shifts, and it joins at the next open or pull;
 an unsave never skips the row after it."
type BookmarkConnection {
  edges: [BookmarkEdge!]!
  pageInfo: PageInfo!
  totalCount: Int
  "Whether more saved people match than the people section serves —
   the See all profiles door (Search, The people section). False on a
   list no query narrows."
  hasMorePeople: Boolean!
}
type BookmarkEdge {
  cursor: String!
  node: Node!
  "When the viewer saved this — the list's order, and the time an
   Undo passes back to restore the row's place."
  bookmarkedAt: DateTime!
}

"The seen-list page. Paging is keyset on `(firstSeenAt, node id)`: a
 thing first seen while the reader scrolls sorts above the open page,
 so forward paging never shifts, and it joins at the next open or pull
 (the order History opened in stands frozen)."
type ViewHistoryConnection {
  edges: [ViewHistoryEdge!]!
  pageInfo: PageInfo!
  totalCount: Int
  "Whether more seen people match than the people section serves —
   the See all profiles door (Search, The people section). False on a
   list no query narrows."
  hasMorePeople: Boolean!
  "Whether more seen topics match than the topics section serves —
   the See all tags door (Search, History). False when the section is
   not capped, and on a list no query narrows."
  hasMoreTags: Boolean!
}
"What the seen-list holds: the kinds History serves; later slices
 add members as their kinds join. A union, not `Node`: a Hashtag is
 not a Node, and History serves topics."
union ViewHistoryItem = Post | Comment | User | Hashtag
type ViewHistoryEdge {
  cursor: String!
  node: ViewHistoryItem!
  firstSeenAt: DateTime!
}

type HiddenActorConnection {
  edges: [HiddenActorEdge!]!
  pageInfo: PageInfo!
  totalCount: Int
}
type HiddenActorEdge {
  cursor: String!
  node: Actor!
  hiddenAt: DateTime!
}

"The people the viewer vouched in (`User.vouchedIn`)."
type VouchedInConnection {
  edges: [VouchedInEdge!]!
  pageInfo: PageInfo!
}
"One person the viewer let in, and when the vouch that did it landed."
type VouchedInEdge {
  cursor: String!
  node: Actor!
  vouchedAt: DateTime!
}

"The held-topics page (`User.heldTopics`). `totalCount` is how many
 topics the viewer holds, across every page — the list's length."
type HeldTopicConnection {
  edges: [HeldTopicEdge!]!
  pageInfo: PageInfo!
  totalCount: Int
}
"One held topic, and the viewer's bundle toward it as it stands — the
 row's pair and its pending marker."
type HeldTopicEdge {
  cursor: String!
  node: Hashtag!
  "Association — the folded pDirected, sum-then-clip; the list's order."
  pDirected: Dimension!
  "Attraction — the folded pInterest, sum-then-clip."
  pInterest: Dimension!
  "True while any record in the bundle is still in flight; always false
   in the L1 view."
  pending: Boolean!
}

"Something another actor did that reached the viewer's content,
 profile or application — one row per act (notifications.md). A
 pointer, never a copy: every displayed fact resolves through the
 nodes, record and application below."
type Notification {
  id: UUID!
  kind: NotificationKind!
  "Who acted. For APPLICATION_APPROVABLE this is the applicant
   account — an actor row with a handle and nothing on the graph yet,
   named only to the approver of the path that staged it."
  actor: Actor!
  "What opening the row lands on: the new comment or reply, the
   citing post or comment, the acting actor's profile. Null for
   APPLICATION_APPROVABLE and APPLICATION_REJECTED, whose destinations
   are the invites screen and the viewer's own application state, and
   whenever the node no longer resolves."
  subject: Node
  "The viewer's own node the act reached: the post commented on, the
   comment replied to, the cited post or comment, the viewer's own
   profile for a mention. Null for the two opinion kinds and the four
   application kinds."
  context: Node
  "The landed L1 record behind the act — the row's traceable source,
   and where an opinion row reads its pair. INVITE_LANDED's record is
   the admission Registration. Null for APPLICATION_APPROVABLE,
   APPLICATION_APPROVED and APPLICATION_REJECTED, which are moments in
   an application's life with no record of their own."
  record: Record
  "The application the act concerns — the waiting application for
   APPLICATION_APPROVABLE, the viewer's own path for
   APPLICATION_APPROVED and APPLICATION_REJECTED, the landed path for
   INVITE_LANDED; null for the six record kinds. Resolves while the
   row exists; an application later closed or landed reads in its
   current state."
  application: Application
  "When the act reached the viewer — the moment its landing was
   observed, or the moment the account transition committed."
  createdAt: DateTime!
  "When the viewer opened this row; null while unread."
  readAt: DateTime
}

"The ten addressed acts. A kind is the act plus what it reached,
 which is what a reader needs to know before opening."
enum NotificationKind {
  "A comment on the viewer's post."
  COMMENT
  "A reply to the viewer's comment."
  REPLY
  "A citation whose target is the viewer's profile."
  MENTION
  "A citation whose target is the viewer's post or comment."
  CITATION
  "An opinion whose target is the viewer's profile — a first one or a
   revision."
  PROFILE_OPINION
  "An opinion on the viewer's profile walked back — its author's
   bundle netted to (0, 0). Opens on the author's profile; the earlier
   PROFILE_OPINION row stands."
  PROFILE_OPINION_WITHDRAWN
  "An application waiting in the viewer's queue became approvable —
   email verified and key attached."
  APPLICATION_APPROVABLE
  "An account the viewer vouched for landed — the vouch that
   completed its entry was the viewer's."
  INVITE_LANDED
  "A member vouched for the viewer's application — their signed
   approval."
  APPLICATION_APPROVED
  "The approver closed the viewer's application without approving
   it — that queue entry only; the account and its ask link remain."
  APPLICATION_REJECTED
}

type NotificationConnection {
  edges: [NotificationEdge!]!
  pageInfo: PageInfo!
  totalCount: Int
}
type NotificationEdge {
  cursor: String!
  node: Notification!
}

type InviteLinkConnection {
  edges: [InviteLinkEdge!]!
  pageInfo: PageInfo!
  totalCount: Int
}
type InviteLinkEdge {
  cursor: String!
  node: InviteLink!
}
```

---

## Type system — governance and economics

CoGra's typed views over the L1-anchored governance and campaign
patterns. A `Proposal` or `Campaign` *is* a Content anchor node
with a witnessed terms payload and `(0,0)` structure records; the
types below are the decoded view of that pattern plus the overlay
caches. Everywhere a cached figure appears (a tally, a running
campaign value), the binding truth is the epoch-quantized fold
over the public records — the cache exists for display and
disputes resolve against the records
([data-model.md](data-model.md)).

### Proposal

The L1-anchored proposal pattern
([proposal.md](../instances/proposal.md),
[governance.md](../primitive/governance.md)): the proposer authors
a **Content anchor** (payload = the proposal terms) plus a
**`(0,0)` Reference** from the anchor to the proposal's subject;
**votes are payload-marked ballot Opinions** toward the anchor,
public and permanent, read individually and never through the
netted bundle; **finalization** is the scope's executing
authority's `(0,0)` Opinion + outcome payload. The same pattern
runs at every scope — Network, chat, collective.

```graphql
"A governance proposal — the typed view over its Content anchor.
 Terms are payload-borne and immutable; a revision is a new
 proposal (substrate.md §9)."
type Proposal implements Node {
  "The proposing actor — the anchor's author. Authoring is never a
   vote: the client flow casts the proposer's explicit +1 ballot as
   its own priced act immediately after creation."
  author: Actor!
  "The proposal's subject — named by the anchor's (0,0) Reference,
   replayable public structure."
  target: Node!
  "Which governance instance this proposal runs under — the
   action-key vocabulary of the scope's contract
   (collectives.md §6, chats.md §5, governance.md for Network
   scope). E.g. \"decision:disavow_member\", \"decision:set:name\"."
  actionKey: String!
  "The proposed value, serialized; shape discriminated by
   valueKind. The one moderatable field — it can embed
   user-authored text, so it is reportable like any content; null
   when the anchor payload was redacted."
  proposedValue: ModeratedText!
  "Shape discriminator for proposedValue — \"scalar:string\",
   \"scalar:float\", \"scalar:integer\", \"rule\", or
   \"composite:<action_key>\" (proposal.md)."
  valueKind: String!
  "The rule snapshot ruler: rules are read as-of the anchor's
   landing epoch (proposal.md)."
  anchorEpoch: Int!
  "Every ballot on this proposal — the payload-marked ballot
   Opinions toward the anchor, individually. Filter by stance;
   public and auditable."
  ballots(stance: Sign, first: Int, after: String, last: Int, before: String): RecordConnection!
  "The tally — the epoch-quantized fold over accepted ballots, per
   the scope's published formula (role weights, quorum). Served
   from the overlay cache; the fold over records is binding, and
   live counts are a frontend courtesy."
  tally: ProposalTally!
  status: ProposalStatus!
  "The finalization record — the executing authority's (0,0)
   Opinion + outcome payload (outcome, tally digest); null while
   open. The outcome's public record."
  finalization: Record
}

"A proposal's lifecycle state, derived from the tally fold and the
 finalization record. The first crossing epoch triggers
 finalization. REDACTED lands when the anchor payload is removed
 while still open — the terms can never execute; ballots already
 cast stay on record."
enum ProposalStatus { OPEN PASSED FAILED REDACTED }

"The tally of a proposal — the deterministic function of each
 epoch's accepted ballot set (governance.md). Both sides carry the
 scope's weighting; a petition-style Network tally reads only the
 positive side."
type ProposalTally {
  positiveWeight: Float!
  "Count of distinct ballot authors currently positive."
  positiveCount: Int!
  negativeWeight: Float!
  negativeCount: Int!
  "The epoch whose accepted ballot set this tally folds — the
   cache's freshness mark."
  asOfEpoch: Int!
}
```

### Governance (the social contract)

The per-action rules a Collective or Chat carries — supplied in
the founding payload, amended only through its own governed flow.
Each rule pairs a gate to perform the action (`exec`) with a gate
to amend the rule itself (`amend`). Action keys are constructed
from the gesture, never invented ad hoc
([collectives.md §6](../instances/collectives.md#6-the-social-contract)):
`decision:<operation>[:<role>]` for proposal-routed decisions,
`actas:<gesture>` for outgoing-gesture eligibility, with
class-level fallbacks; dispatch walks most-specific →
class-general → the documented defaults.

```graphql
"A node's social contract — its per-action governance rules. Only
 overrides are declared; undeclared actions fall to the documented
 defaults of the owning doc (collectives.md §6, chats.md §5)."
type Governance {
  rules: [GovernanceRule!]!
}

"The rule for one action key. `exec` governs performing the
 action; `amend` governs changing this rule — self-applying, no
 regress."
type GovernanceRule {
  actionKey: String!
  exec: GovernanceExecGate!
  amend: GovernanceAmendGate!
}

"The voting gate for performing an action: who may vote, how their
 votes are weighted, the passing condition, and whether the action's
 subject is barred from voting on it."
type GovernanceExecGate {
  "Who may vote — a predicate over public state. Role-based in
   every current instance; the role vocabulary is open, so the
   schema carries it as a documented string rather than closing the
   grammar."
  eligibility: String!
  "How each eligible vote is weighted."
  weighting: VoteWeighting!
  "Passing condition — one of the threshold shapes in
   governance.md §2.4. Carried as a documented string; the exact
   serialization is the instance's choice."
  threshold: String!
  "Whether the subject of the action is barred from voting on it."
  excludeSubject: Boolean!
}

"The voting gate for amending a rule — the same shape as
 GovernanceExecGate without `excludeSubject`, since an amendment's
 subject is the rule entry itself, not a member."
type GovernanceAmendGate {
  eligibility: String!
  weighting: VoteWeighting!
  threshold: String!
}

"How each eligible vote is weighted. EQUAL: every eligible voter
 counts 1. ROLE: the flat per-role multiplier in roleWeights —
 roles are sets, the highest applicable weight counts. PROPERTY:
 the weight is read from the named membership property (e.g.
 \"ownership_pct\"), so a PROPERTY gate enfranchises only roles
 that carry it. A per-member voting-weight override, where set,
 wins over the mode."
type VoteWeighting {
  mode: WeightMode!
  "ROLE mode — per-role multipliers; null in other modes."
  roleWeights: [RoleWeight!]
  "PROPERTY mode — membership property read as the weight; null otherwise."
  property: String
}

"How a gate weights eligible votes."
enum WeightMode { EQUAL ROLE PROPERTY }

type RoleWeight {
  role: String!
  weight: Float!
}
```

### Campaign and settlement

The campaign pattern ([economics.md §3](../primitive/economics.md#3-the-campaign-record)):
the advertiser authors a **Content anchor** whose witnessed
payload carries the terms, with a `(0,0)` Reference to each named
anchor and to the target; adjustments land as witnessed payloads
on advertiser-authored `(0,0)` Opinions toward the anchor (newest
per term wins); settlement publishes one witnessed payload on a
`(0,0)` Opinion — the advertiser's when discretionary, the
Publisher's when auto-settlement fires. Money never rides L1 or
this API: the deposit sits in rail-side script escrow, payouts are
**batched pushes** whose explicit outputs match the committed
Merkle tree, and every money fact is read through pointers
([ledger.md](ledger.md)).

```graphql
"A pull-marketing campaign — the typed view over its anchor.
 Immutable after creation: anchors and target (they are the
 campaign's identity). Mutable while open, via adjustment records:
 the window end, declared_goal, the support floor, and the
 escrowed deposit — top-up only, never lowered."
type Campaign implements Node {
  "The advertiser — the anchor's author."
  author: Actor!
  "The named anchor set A — the cluster(s) the campaign buys reach
   into; any passive nodes (Profiles for person-cluster campaigns,
   Types for topic campaigns)."
  anchors: [Node!]!
  "The promoted node C the campaign drives reach toward."
  target: Node!
  "Rail-side escrow pointer; the deposit amount is read through the
   pointer, never stored here (economics.md §3)."
  escrow: String!
  "Campaign window, as epoch indices — auditable from public
   records alone."
  startEpoch: Int!
  endEpoch: Int!
  "The campaign value V at startEpoch — the baseline."
  vStart: Float!
  "The V gain the advertiser is aiming for; strictly positive."
  declaredGoal: Float!
  "The per-campaign support floor χ_c ≥ χ — the advertiser's
   targeting-sharpness and compute-cost dial."
  supportFloor: Float!
  status: CampaignStatus!
  "The running per-epoch V series — published as an operational
   convenience; derivable by anyone from records and certificates,
   and disputes resolve against the records (economics.md §9)."
  progress(first: Int, after: String, last: Int, before: String): CampaignProgressConnection!
  "The settlement view once settled; null while open."
  settlement: Settlement
}

"Campaign lifecycle state. SETTLED: the advertiser published the
 settlement payload; AUTO_SETTLED: the publisher system actor
 published it when the auto-settlement condition fired
 (economics.md §6)."
enum CampaignStatus { OPEN SETTLED AUTO_SETTLED }

"One epoch's campaign value."
type CampaignValuePoint {
  epoch: Int!
  v: Float!
}
type CampaignProgressConnection {
  edges: [CampaignProgressEdge!]!
  pageInfo: PageInfo!
  totalCount: Int
}
type CampaignProgressEdge {
  cursor: String!
  node: CampaignValuePoint!
}

"The settlement view — decoded from the settlement payload on the
 (0,0) Opinion toward the campaign anchor (economics.md §10). The
 payload pins everything needed to recompute the payout tree from
 epoch t*'s records: anyone can verify the split."
type Settlement {
  campaign: Campaign!
  "The settlement record itself — who published (advertiser or the
   Publisher) and when."
  record: Record!
  "Released pool (public scalar result)."
  settledP: Float!
  "Achieved sustained V gain (public result; floored at zero)."
  achievedGain: Float!
  "The attribution epoch t* — eligibility, liveness, magnitudes,
   and payout addresses all read from this one epoch's state."
  tStar: Int!
  "The reserve_share in force, recorded in the payload."
  reserveShare: Float!
  "The support floor χ_c in force, recorded in the payload."
  supportFloor: Float!
  "The payout tree's Merkle root — the public commitment of who is
   owed what. Distribution is push, not claim: the rail pays every
   earner directly at their witnessed payout address in force at
   t*, and non-payment is publicly provable against the outputs
   (ledger.md)."
  merkleRoot: String!
  "One account's payout leaf with its Merkle proof — verifiable
   against merkleRoot client-side; null when the account earned
   nothing. Frontend surface only, never on L1."
  payoutLeaf(account: UUID!): PayoutLeaf
}

"One settlement payout leaf."
type PayoutLeaf {
  account: Actor!
  "CGT amount, as the rail-precision string the leaf commits."
  amount: String!
  "The payout address the tree pinned at t*."
  address: String!
  "The Merkle proof path for client-side verification."
  proof: [String!]!
}
```

### Network parameters

The governed parameter schedule lives on L1 — the charter's
payload-folded schedule, amended by finalization payloads — and
the overlay carrier is the operational cache the backend, ranker,
and miner read ([network.md](../primitive/network.md), the
catalog's owner; this spec deliberately does not restate it).

```graphql
"One governed network parameter, from the operational carrier —
 the cache of the charter's replayable parameter schedule. The
 schedule on L1 is binding; the carrier is rebuildable from it."
type NetworkParameter {
  "The catalog key (network.md), e.g. \"gamma\", \"dust_floor\",
   \"reserve_share\"."
  key: String!
  "The current value, serialized per the parameter's kind."
  value: String!
  "The epoch of the finalization payload this value came from (the
   genesis charter payload for never-amended parameters)."
  asOfEpoch: Int!
}
```

### Honor

Honor ledgers are per-community, append-only, and
**membership-gated**: only a member's session can read their
community's ledger, and no slice or ranking path touches it
([data-model.md "Honor ledgers"](data-model.md#honor-ledgers),
[governance.md §11](../primitive/governance.md#11-honor)). The
read surface is deliberately minimal; issuance vocabulary and
policy are governance's.

```graphql
"One honor-ledger entry — append-only, never updated or deleted.
 Freeze-on-expulsion is the membership check at read time, not a
 row state."
type HonorEntry {
  member: Actor!
  amount: Float!
  "The issuance kind, per the community's governed vocabulary."
  kind: String!
  createdAt: DateTime!
}
type HonorEntryConnection {
  edges: [HonorEntryEdge!]!
  pageInfo: PageInfo!
  totalCount: Int
}
type HonorEntryEdge {
  cursor: String!
  node: HonorEntry!
}
```

### Application versions

The append-only release registry
([data-model.md](data-model.md), Application registry) — what the
current version of each platform component is, and where a given
version's patch notes live. Rows are written by the operator's
release CLI ([development.md](development.md), The release CLI),
and a component's row only once that component's artifact is live.

```graphql
"One release of a platform component, from the append-only
 application registry — operational metadata, never ranked."
type AppVersion {
  component: AppComponent!
  "Human-readable version string; unique per component."
  version: String!
  "The release's notes in plain words, one line per entry, in the
   order written — what a reader can now do. Written when the release
   ships; the same words on every component the release ships on."
  notes: [String!]!
  "The release's public page: its full notes and its code."
  patchNotesUrl: String!
  "Actor ids the release credits beyond the upstream repo's commit
   history (designers, translators, testers) — Users and Collectives
   in one list, resolved via `nodes`. Empty when nobody beyond the
   commit history is credited. Display-only, never an input to
   ranking or economics."
  releasedBy: [UUID!]!
  releasedAt: DateTime!
}

"A platform component with releases in the application registry."
enum AppComponent { BACKEND IOS ANDROID WEB }

type AppVersionConnection {
  edges: [AppVersionEdge!]!
  pageInfo: PageInfo!
  totalCount: Int
}
type AppVersionEdge {
  cursor: String!
  node: AppVersion!
}
```

---

### Legal texts

The Terms, the Privacy Policy and the Imprint, published in numbered
versions
([auth.md "Accepting the Terms"](auth.md#accepting-the-terms),
[data-model.md "Legal texts"](data-model.md#legal-texts)). The text a
reader is shown and the version they accept come from one object, so a
changed text needs no new client.

```graphql
"A document CoGra publishes in versions."
enum LegalDocumentKind {
  "The CoGra Terms, the one document an account accepts."
  TERMS
  "The Privacy Policy: a notice, never accepted."
  PRIVACY_POLICY
  "The Imprint, who runs CoGra: never accepted. Its text is published
   in German and in English, and the page shows both, the German first."
  IMPRINT
}

"The Terms, the Privacy Policy or the Imprint, as the versions that
 matter now. The two versions differ only between a version's
 announcement and the day it applies."
type LegalDocument {
  kind: LegalDocumentKind!
  "The version that applies today — of the Terms, the one a
   registration accepts, so the one a signed-out reader is shown.
   Null while none applies."
  inForce: LegalVersion
  "The version CoGra announced last, in force or not yet — the one a
   signed-in reader is shown, and the only Terms version `acceptTerms`
   takes. Null while none was announced."
  latest: LegalVersion
}

"One announced version of a legal document."
type LegalVersion {
  "The version's number within its document, counting up from 1 — what
   `acceptTerms` names."
  version: Int!
  "When CoGra announced the version."
  announcedAt: DateTime!
  "When the version comes into force; at or after its announcement."
  appliesFrom: DateTime!
  "The version's text, one entry per language it is published in, by
   language tag."
  texts: [LegalText!]!
}

"A legal version's text in one language."
type LegalText {
  "The text's language, a BCP 47 tag such as `en`."
  language: String!
  "The text as Markdown, its sections from the second heading level
   down; the page supplies the document's title."
  body: String!
}
```

---

## Queries

The root `Query` is deliberately small — a handful of entry points;
everything else hangs off the returned nodes through their fields
and the generic record access. Reads need no authentication; `me`
resolves to null when the request carries no access token rather than
erroring, and a token that does not hold is refused on every one of
them but the open ones ([auth.md "Access token"](auth.md#access-token)).

```graphql
type Query {
  "Resolve the request's auth token to the viewer's own User node.
   Null when the request carries no access token; one that does not
   hold is refused. This is the one query a client cannot express
   generically, since it does not yet know its own id."
  me: User

  "The actor whose view this reader browses from — a feed is rooted
   in the viewer's own outgoing stances, so a reader with none is
   served someone else's, and the borrowed-view band names it
   (design/readme.md §13). An anonymous reader borrows the Genesis
   Moderator's view; an applicant keeps the view of the issuer of
   the invite link they registered through — whoever's vouch lands
   them — from the moment the account exists, whatever they stage; a
   landed member keeps that issuer's view until they hold a live
   **Opinion** toward any target, landed or in flight from its
   approval (VouchBack.md:15): one whose netted bundle toward its target has
   neither parameter at zero. An inert Opinion (either parameter
   zero) never ends it, since a feed rooted in routing-inert edges
   ranks nothing; nor does an Affinity (VouchBack.md:19); a live
   Opinion that expires with none landed returns it
   (VouchBack.md:17). An Opinion staged during the application
   signs with the vouch-in batch, so a member who carried a live one
   owns their view from landing on (VouchBack.md:21). From then on the view is their own and the
   field is null — that rule, not missing data."
  borrowedView: Actor

  "Fetch any node by id. The generic accessor for heterogeneous ids
   — e.g. resolving a ranked feed's mixed-type UUID list."
  node(id: UUID!): Node
  "Batch form of `node` — fetch many nodes of any types at once,
   order preserved; an unknown id yields null in its slot."
  nodes(ids: [UUID!]!): [Node]!

  "Look up any actor by id or unique handle — one namespace across
   kinds, so a handle resolves to exactly one actor."
  actor(id: UUID, handle: String): Actor
  user(id: UUID, handle: String): User
  collective(id: UUID, handle: String): Collective
  post(id: UUID!): Post
  comment(id: UUID!): Comment
  chat(id: UUID!): Chat
  chatMessage(id: UUID!): ChatMessage
  item(id: UUID!): Item
  "One topic by name, canonicalized here before anything is looked
   at. Every well-formed name already denotes a Type, whether or
   not a record has referenced it — Types anchor vacuously and
   their ids are a pure function of the name — so this resolves
   without a registry row and without writing one, and a client can
   navigate to an empty topic page from a chip. The follow gesture
   (`prepareStance` toward the Hashtag) is backend-accepted; the
   client control stays hidden until the topic feed lands (slice
   3). Null only for a name the substrate could never carry."
  hashtag(name: String!): Hashtag
  proposal(id: UUID!): Proposal
  campaign(id: UUID!): Campaign

  "One L1 record by its own identifier — the unit of the chronicle."
  record(id: RecordId!): Record

  "Generic record lookup over the mirror — the public chronicle,
   filterable along the mirror's own indexes: by author, by target,
   by terminal leg (a comment's revision chain), by family,
   payload-marked state, genesis (as on outgoingRecords), and/or a
   landing-epoch window
   (data-model.md \"The record mirror\"). Served newest-first in
   landing order — the key of record (epoch, position) — with keyset
   cursors; target matches the binary/actor
   leg's far end. A UUID that resolves to no known node matches
   nothing. The raw material behind every fold this schema serves —
   any consumer can replay any fold from here."
  records(
    author: UUID
    target: UUID
    terminal: UUID
    family: RecordFamily
    payloadMarked: Boolean
    genesis: Boolean
    sinceEpoch: Int
    untilEpoch: Int
    first: Int, after: String, last: Int, before: String
  ): RecordConnection!

  "The chronological listing (roadmap Slice 2): every post,
   newest-first — pending entries, then landed entries in landing
   order, the record set's own order, never wall clock
   (graph-model.md §2). Deliberately not the ranked feed."
  posts(first: Int, after: String, last: Int, before: String, includePending: Boolean! = true): PostConnection!

  "Candidate targets for the reference picker.

   Candidates come from the one search matcher (see Search) — names
   and titles, exact tier first, then newest — narrowed to what
   prepareReference accepts: never a topic, never a keyless
   account. A UUID still names whatever node it addresses, and a
   leading @ narrows to people.

   An empty or unresolvable query yields an empty list, never an
   error. A finder runs on every keystroke, so most of what it is
   asked is a prefix of something the user is still typing —
   failing those would make error noise the normal case.

   A candidate is offerable only if prepareReference would accept
   it: resolution runs through the write path's own resolver, so
   the picker cannot hand back a target the mutation then refuses.
   Two classes narrow for exactly that reason. A topic is never
   offered — it is tagged, not referenced — which is why a
   #-typed query finds nothing and a UUID naming a Type yields no
   candidate. And a keyless account fronts no Profile on the graph,
   so it resolves nowhere for the write path and must not be
   offered here either.

   `kinds` narrows the candidates by the search law — kinds
   subtract (Search): null or empty narrows nothing; otherwise only
   candidates of a listed kind are offered, by words and by id
   alike, and a kind the finder never offers — a topic, or a comment
   by its words, which it carries none of — reads empty, never an
   error. The citation picker's filter rides it."
  referenceCandidates(query: String!, kinds: [NodeKind!], limit: Int): [ReferenceCandidate!]!

  "One staged write by id — the confirm-side observation point of
   the write path. Field-level: resolves only for the staging
   actor's session; null otherwise."
  stagedWrite(id: UUID!): StagedWrite

  "One of the viewer's own uploads, polled like stagedWrite until a
   PROCESSING asset reads READY or FAILED. An upload whose re-encode
   came out as bytes the viewer already holds answers as that asset,
   READY, under the id it was asked by and with its own
   uploadDigest; attaching either id attaches the asset, and the
   manifest witnesses the upload digest of the id attached. Null for
   an unknown id, another account's asset, and without a session."
  mediaAttachment(id: UUID!): MediaAttachment

  "The viewer's earliest published post whose gallery carries any of
   the named uploads — the composer's already-published marker,
   which names the origin, so a later repost never repoints it. A
   named id resolves the way an attachment does, through a merge to
   the asset it became, and the asset matches by its id or its
   rendition digest: a re-picked clip whose re-encode merged into a
   held asset finds the post carrying that asset. Only the viewer's
   own ids name anything and only the viewer's own posts answer, so
   another author's placement of identical bytes never does.
   Published is landed; carried is the post's current version, so an
   edit that took the picture out takes the post off the answer;
   earliest is the published order. Null when nothing matches, for
   an empty list, and without a session. More ids than a post's
   gallery holds is BAD_INPUT."
  ownPublishedPlacement(mediaIds: [UUID!]!): Post

  "The host key the device verifies seals against before approving
   (base64) — realization transparency: every host-added field of a
   verified act is checkable on-device (substrate.md §6)."
  hostPublicKey: String!

  "Anonymous pre-submit check of an invite link, so the app can
   gate the registration form and the key ceremony on a usable
   capability. Null when the id references no link."
  inviteLinkCheck(id: UUID!): InviteLinkCheck

  "Anonymous pre-stage check of an ask link, so a member following
   one sees who is asking before anything is written, and the app
   can gate the staging call. Null when the id references no link,
   or its account's deletion has executed."
  askLinkCheck(id: UUID!): AskLinkCheck

  "Anonymous pre-sign-in check of an email change's new-address link,
   so a device with no session can say what the link is for before
   anything applies (ChangeEmailLinkedSignedOut). It reads and never
   writes: no side is confirmed, consumed or reset. Null when the token
   references no change — unknown, malformed, an original-address code,
   a verification-link token, or a change row a retention sweep has
   dropped all answer null alike. Holding the 256-bit token is the
   proof: it was mailed to `newEmail`, so its holder learns nothing
   about an address they do not already read. For the same reason the
   answer carries nothing about the account the change belongs to —
   no handle, no current address, no id."
  emailChangeLinkCheck(token: String!): EmailChangeLinkCheck

  "Anonymous check of a password-reset link, so the app opens the
   expired-link screen rather than a form that can only fail
   (ResetNew, ResetExpired), and the form can name the account a
   password manager files the new password under. Non-null while the
   link is live — the token known, unused and unexpired — the
   predicate `confirmPasswordReset` consumes it under. It reads and
   never writes: nothing is consumed. Unknown, malformed, used and
   expired all answer null alike. Holding the live 256-bit token is
   the proof: it was mailed to the account and already lets its
   holder set the password, so the address it reveals is no more
   than the link grants. Spends the per-IP token-confirmation rate limit,
   a tripped one answering RATE_LIMITED (auth.md \"Rate limiting\")."
  passwordResetLink(token: String!): PasswordResetLinkCheck

  "The Boolean form of `passwordResetLink`: true exactly where that
   is non-null, carrying nothing about the account. Same rate limit."
  passwordResetLinkCheck(token: String!): Boolean!
    @deprecated(reason: "Use `passwordResetLink`, null exactly where this answers false.")

  "The governed network parameters, from the operational carrier —
   all of them, or the named keys. The catalog is network.md's; the
   charter schedule on L1 is binding. Unknown keys are omitted; an
   empty `keys` list reads empty."
  networkParameters(keys: [String!]): [NetworkParameter!]!

  "A community's honor ledger, newest first — membership-gated:
   resolves only when the authenticated viewer is a member of the
   community (the issuing Collective; CoGra itself is guild #1),
   null otherwise. `member` narrows to one member's entries."
  honorEntries(
    community: UUID!
    member: UUID
    first: Int, after: String, last: Int, before: String
  ): HonorEntryConnection

  "Releases from the application registry, newest first; `component`
   narrows to one platform component. Answers \"what's the current
   version?\" and \"where are version X's patch notes?\". Readable
   anonymously; served in `released_at` order."
  appVersions(
    component: AppComponent
    first: Int, after: String, last: Int, before: String
  ): AppVersionConnection!

  "The Terms, the Privacy Policy or the Imprint as CoGra publishes
   them: the version in force and the one announced last. Readable
   anonymously — the signed-out screens open all three."
  legalDocument(kind: LegalDocumentKind!): LegalDocument!

  "Any actor's weight-bounded relevant subgraph — the raw material a
   ranker orders into a feed: the viewer's own device, the server's
   ranker container, or a delegated miner. Parameterized by the
   `viewer` whose feed is ranked: computing any actor's view for any
   reader is the public-graph default above. Pruned by `dustFloor` (χ)
   and `gamma` — defaults are the governed network parameters — not
   hop-bounded: membership is best-possible path product ∏(γ·w̃) ≥ χ,
   so both travel (miner-api.md \"The slice path\"). `asOfEpoch` pins
   the slice to an earlier epoch (null: the newest ingested); every
   page read at one `asOfEpoch` is the same slice. Null if the id
   resolves to no rankable actor. Serving the slice is the backend's
   whole part in ranking."
  feedSlice(viewer: UUID!, dustFloor: Float, gamma: Float, asOfEpoch: Int): FeedSlice

  "Hydrate a window of a ranking snapshot: the nodes behind the given
   ids, in the given order. At most 100 ids per call (the page budget).
   An id that resolves to nothing hydratable (a pending write that
   expired) is skipped, never an error. The backend serves the order it
   is handed."
  feed(
    orderedIds: [UUID!]!
    first: Int, after: String, last: Int, before: String
  ): FeedConnection!

  "The ranked feed of `viewer`'s view, computed by the server's
   standalone ranker container and relayed (miner-api.md). Ranking never
   runs in the backend process: the backend serves the slice, relays
   this request, and hydrates the result through `feed`. The result is a
   snapshot. The client keeps it as the frozen order (feed-ranking.md
   §9.5) and derives its views from it: order, people, seen and Still
   settling are applied on the device, never asked of the server.
   `asOfEpoch` reports the epoch its scored entries were ranked at, and
   a call pinned there reproduces them; the `asOfEpoch` argument pins
   the slice to an earlier epoch (null ranks as of the newest ingested
   epoch). Null if `viewer` resolves to no rankable actor."
  feedRanking(viewer: UUID!, asOfEpoch: Int, filter: FeedRankFilter): FeedRanking

  "The live trace of one thing in `viewer`'s view: its score and the
   paths behind it, computed now by the server's standalone ranker
   container and relayed (miner-api.md). Paths are never stored, so
   every call is a real fetch at the newest ingested epoch; the read
   takes no pin and reports none, and its figure may differ from a held
   feed's — the reader adopts what the trace finds, and a feed never
   re-orders for it. A target no live path reaches answers with a null
   score and no paths. Null if `viewer` resolves to no rankable actor."
  feedTrace(viewer: UUID!, target: UUID!): FeedTrace

  "Global search across nodes; returns a `SearchResult` per edge. Recall is
   lexical: plain text matches topic names by substring, post titles,
   handles and display names by word (the last word a prefix), and
   brings the posts of every person whose display name matches;
   `@prefix` names people by handle prefix and `#prefix` topics by name
   prefix — bare, the matches lead and everything they reach follows;
   with text, the text searches what they reach. The result is
   sectioned — people, then topics, then content — and inside a section
   an exact match leads, then newest first, viewer-independent — unless
   `order: RANKED`, where the server's ranker container orders each
   section's matches inside `viewer`'s slice, exact matches first, and
   the section's rest follow behind the seam, newest first; ranking
   never runs in the backend process (feed-ranking.md §11).
   `order: RANKED` needs `viewer`. While another section stands beside
   the people — one of its rows matches — the people section serves
   its first three in that order, and `hasMorePeople` says whether
   more match; people standing alone are served whole. The topics
   section is capped the same way behind `hasMoreTags`. Served kinds
   grow with the slices:
   USER, POST, HASHTAG for plain text; COMMENT is always a valid kind
   but is served only under a cue — for plain text it contributes no
   rows, never an error. A `kinds` filter drops sections and keeps the
   rest's semantics. COLLECTIVE, CHAT, CHAT_MESSAGE, ITEM and OFFER join
   with their slices and read empty until then. An empty `kinds` list
   means the same as null (no narrowing). The reader's seen-list never
   narrows a search. Full semantics in the Search section."
  search(
    query: String!
    kinds: [NodeKind!]
    order: ReadOrder = NEWEST
    viewer: UUID
    first: Int, after: String, last: Int, before: String
  ): SearchConnection!

  "Scoped message search within one chat — word-level full-text over
   plaintext bodies, newest first. Encrypted bodies are never
   searchable server-side: the backend holds only ciphertext
   (chats.md §7). Null if the id resolves to no chat."
  chatSearch(
    chatId: UUID!
    query: String!
    first: Int, after: String, last: Int, before: String
  ): ChatMessageConnection

  "Connectivity report for the API process and its store."
  health: Health!
}

type Health {
  "Version of the backend serving this schema."
  backendVersion: String!
  "True when PostgreSQL answers a round-trip probe."
  postgresConnected: Boolean!
  "The last L1 epoch fully ingested into the record mirror. Epochs
   number from 1, so 0 until the first epoch lands; null when the cursor
   could not be read."
  mirrorEpoch: Int
}
```

### Feed

Ranking never runs in the backend process
([feed-ranking.md §11](../primitive/feed-ranking.md#11-where-ranking-runs)).
The backend serves the viewer's weight-bounded subgraph slice; the
standalone ranker — the viewer's device or the server's own ranker
container — orders it. `feedRanking` relays the request to the
container, and `feed` hydrates the resulting ids in order. The ranking
metrics, the parameters, and the contributing paths live with the
ranker, specified in [miner-api.md](miner-api.md). The slice is
generic: one per viewer and epoch, never shaped by a filter.

The slice contract is **raw L1 edge records plus their order
coordinates**: the χ-bounded node set and the accepted records
among those nodes, each with its key of record (landing epoch,
position) and its host-cached edge-projection maturity `τ_e` —
a non-normative L1 by-product a distrusting consumer recomputes
from the published ordered history, which no bounded slice
carries. The ranker folds same-author bundles, derives `w̃`,
extracts, signs, and decays — all itself, exactly and never
sampled, so any consumer can spot-check any ranking claim from
the slice given the shipped maturities. Pre-folded aggregates are
permitted only as a wire optimization that changes nothing
observable
([miner-api.md "The contract"](miner-api.md#the-contract)).

The reader's seen-list is not part of the slice and rides no ranking
request: the ranker ranks seen and unseen content alike, and the
reader's device stands what it has already seen under the feed's
"Already seen" line, in the answer's own order, re-reading its own
record at every change of view. `markSeen` writes
the record History reads (`User.viewHistory`); the feed path never
reads it back. Order, Still settling and the people scope are
device-side too: the answer carries each row's people mark and its
place in both orders. Named opt-in feeds (topic, friends, guild) are
read-side compositions the ranker and frontend build over the same
slice surface — a named feed is presented as what it is and never as
the neutral rank
([feed-ranking.md §10](../primitive/feed-ranking.md#10-the-default-feed-and-named-feeds));
the topic feed narrows the candidates through `FeedRankFilter.topic`,
which no client sends: the clients' feed filter has no topic.

```graphql
"The viewer's relevant subgraph for ranking: the slice's node set and
 the raw accepted records among those nodes, as of one epoch. Downloaded
 by the ranker. The backend computes no order over it. Pages of one
 slice stay consistent when every page is read at the same `asOfEpoch`."
type FeedSlice {
  "The newest epoch whose certificate the slice includes — the base of
   every recency age (feed-ranking.md §5.3). Passing it back as
   `feedSlice(asOfEpoch:)` re-reads the same slice."
  asOfEpoch: Int!
  nodes(first: Int, after: String, last: Int, before: String): SliceNodeConnection!
  records(first: Int, after: String, last: Int, before: String): RecordConnection!
}

"One node of a slice, keyed by its L1 identifier — the identifier every
 record leg names. Persons appear under their profile identifier: a leg
 naming `addr:a` names the same person as `prof:a`."
type SliceNode {
  "The node's raw L1 identifier (an `addr`/`prof`, `name`, or `mint`)."
  graphId: String!
  "CoGra's L2 id, when CoGra carries a row for the node. Null for a node
   CoGra has no row for. Such a node still transits, and is never a
   ranking candidate."
  id: UUID
  "The node's kind, when CoGra carries a row for it. Null exactly when
   `id` is."
  kind: NodeKind
  "The node's genesis authorship record (a mint's own minting record, a
   person's Registration) — the recency fallback's key (feed-ranking.md
   §7), never refreshed by an update. Null for an authorless node (a
   Type)."
  genesis: CausalKey
}

"A record's place in the authoritative order: the key of record
 (epoch, position), compared lexicographically — the landing epoch
 first, then the position in that epoch's published order."
type CausalKey {
  landingEpoch: Int!
  position: Int!
}

type SliceNodeConnection {
  edges: [SliceNodeEdge!]!
  pageInfo: PageInfo!
  totalCount: Int
}
type SliceNodeEdge {
  cursor: String!
  node: SliceNode!
}

"What a feed row can be: the kinds V1.0 ranks. Later slices add
 members as their kinds join."
union FeedItem = Post | Comment | User | Hashtag
type FeedConnection {
  edges: [FeedEdge!]!
  pageInfo: PageInfo!
}
type FeedEdge {
  cursor: String!
  node: FeedItem!
}

"What narrows the ranker's candidates. Only arguments that change what
 the ranker must compute ride here; every other sheet axis is a device
 cut (feed-ranking.md §9.1; miner-api.md:63-64)."
input FeedRankFilter {
  "Rankable kinds in scope. Null means Posts only (feed-ranking.md
   §9.3). An empty list ranks nothing."
  kinds: [NodeKind!]
  "A topic (Hashtag id). Only content reaching the viewer over Tag
   records toward it is a candidate (the topic feed, hashtag.md §5)."
  topic: UUID
}

"One ranking snapshot."
type FeedRanking {
  "The epoch the ranked slice reads as of (FeedSlice.asOfEpoch)."
  asOfEpoch: Int!
  "The landed targets, scored, in RANKED order, best first. A target
   no live path reaches is absent, not zero-scored (feed-ranking.md
   §7). This is the pinned snapshot: a call pinned at `asOfEpoch`
   reproduces it."
  entries: [FeedEntry!]!
  "Content still settling, with its place in both woven orders.
   Carries no score by construction. Read live on every call, never
   part of the pinned snapshot."
  settling: [SettlingEntry!]!
}

"One landed target."
type FeedEntry {
  targetId: UUID!
  kind: NodeKind!
  "S(u, target) — the signed greedy disjoint-sum (feed-ranking.md §6.1)."
  score: Float!
  "The vantage's held opinion of the person behind the row, read at
   `asOfEpoch`. Null when the vantage holds none, or for a Tags row."
  mark: PeopleMark
  "This entry's 0-based index among `entries` in NEWEST order. The
   indices are a permutation of 0..|entries|-1."
  newestIndex: Int!
}

"One settling row."
type SettlingEntry {
  targetId: UUID!
  kind: NodeKind!
  "As FeedEntry.mark: the viewer's held opinion of the row's author."
  mark: PeopleMark
  "The row's 0-based index in the woven RANKED list (`entries` and
   `settling` together)."
  rankedPosition: Int!
  "The row's 0-based index in the woven NEWEST list."
  newestPosition: Int!
}

"How the viewer holds the person behind a row (OS-18 S1): the sign of
 the folded p̄_d of the viewer's own Opinion → Profile bundle toward
 them. SIGNLESS is a held bundle with p̄_d = 0 and p̄_i ≠ 0."
enum PeopleMark { FOR AGAINST SIGNLESS }

"One thing's standing in a viewer's view, as this read found it."
type FeedTrace {
  "S(viewer, target) — the signed greedy disjoint-sum (feed-ranking.md
   §6.1) — as this read found it. Null when no live path reaches the
   target: unreached, unknown, or moved on."
  score: Float
  "The extracted paths behind `score`, in extraction order (strongest
   first); their contributions add up to it. Empty when `score` is
   null."
  paths: [RankPath!]!
}

"One extracted path from the viewer to the target."
type RankPath {
  "The path's nodes, viewer → … → target, persons as one node under
   their profile identifier."
  nodes: [SliceNode!]!
  "The path's hops: hop `i` crosses `nodes[i]` → `nodes[i + 1]`."
  hops: [RankHop!]!
  "σ(π): +1 or −1."
  sign: Int!
  "σ(π)·m(π)·f(Δt): this path's term of the score."
  contribution: Float!
  "m(π) = ∏ γ·w̃ over the hops. For spot-checks; never drawn."
  magnitude: Float!
  "f(Δt) of the path's terminal stance record. For spot-checks; never
   drawn."
  recency: Float!
}

"One folded hop: a per-author bundle netted into an effective edge
 (feed-ranking.md §3.2)."
type RankHop {
  "The bundle's folded directed parameter p̄_d."
  pDirected: Float!
  "The bundle's folded interest parameter p̄_i."
  pInterest: Float!
  "This hop's factor γ·w̃. For spot-checks; never drawn."
  weight: Float!
  "Exactly the fold's member records, in the causal order. The leg a
   member contributes is the one in its `legs` whose ends are the
   hop's, persons folded (`addr:a` is `prof:a`)."
  records: [Record!]!
}

"A generic page of nodes — any mixed-type node list."
type NodeConnection {
  edges: [NodeEdge!]!
  pageInfo: PageInfo!
  totalCount: Int
}
type NodeEdge {
  cursor: String!
  node: Node!
}
```

### Search

Search is two surfaces: a global `search` over names and titles,
and a per-chat `chatSearch` over plaintext message bodies.

**One law, every surface.** The global `search`, Saved's
`User.bookmarks(query:)`, History's `User.viewHistory(query:)` and the
reference finder all run the one matcher below; Saved runs it over the
reader's saved set alone, History over the reader's seen set. The
matcher runs on the server, so a match is found wherever it stands
in a list, never only within what a client has loaded.

**What is indexed.** The global index covers the current value of
the name-class fields and post titles: actor `handle` +
`displayName`, Hashtag `name` (served by the naming-service
registry — [hashtag.md §1](../instances/hashtag.md#1-identity-and-the-naming-service)),
Chat `name`, Item `name`, and Post `title`. Bodies, descriptions,
bios, and attachments are not indexed. An untitled post is never
matched by its words: the name it wears in place of a title (its
first line, or its kind and author for a media post) is display
only, never indexed — so a comment answering it cannot be found
through it either. It is reached only through its author or a topic
it carries. A comment, a chat message and an offer carry no indexed
field of their own and never appear in a plain-text result — casual
conversation doesn't surface to strangers by keyword; per-chat body
search is `chatSearch`'s, and only plaintext bodies are searchable
there — encrypted content never is, since the backend only ever
holds ciphertext
([chats.md §7](../instances/chats.md#7-encryption-as-the-privacy-mechanism)).

**Plain text.** A query with no leading cue matches a Hashtag name by
substring, and a post title, a handle and a display name by word. A
display-name match needs no `@` and brings the person's posts, titled
or not: "Mod" finds "Genesis Moderator" and everything they posted. A
handle match brings only the person — `@` stays the deliberate handle
cue: "gen" finds @genesis, while "enesis" matches no handle and no
display name.

**Cues.** A leading `@prefix` is a person cue: it names every User
whose handle starts with what was typed — never needing the full
handle, never by a display name or a substring. A leading `#prefix`
is a topic cue: it names every Hashtag whose name starts with what
was typed. A bare cue lists its matches first — the exact name
leading — then everything they reach, with no second word required:
under `@`, the Hashtags the matched people tagged their own content
with, then their posts (untitled ones included), comments, chat
messages and offers; under `#`, the posts and comments that carry a
matched topic — whose own author's current claim names it, the tag
page's own set
([hashtag.md §4](../instances/hashtag.md#4-the-current-topics-fold)),
the viewer's own in-flight claims included. A cue with text after it
is a content search inside what its matches reach, and lists no
match itself: `#tag <text>` is the intersection — what carries the
topic, narrowed by the text — and `@handle <text>` is the matched
people's work narrowed by the text. The text matches through the
indexed fields alone: a post by its title; a comment through the
title of the post its thread answers (a reply through its thread's
root post), a message through its chat's name, an offer through its
item's name, joined through authorship; a Hashtag the person tagged
their content with, by name. No body index exists; every join runs
against the same global index above. A scoped message result
reaches any plaintext chat regardless of the viewer's membership —
chats are public reads (the design record: readme §13, "The
indirect kinds are scope-served"). An indirect result carries no
extra field: it is a Comment, or a Hashtag reached through a matched
person's tags (in the MVP's kind set); the title a comment was found
through is its thread root's, reached through `Comment.target`, and
the cue is the caller's own query. A lone `@` or `#`, or a cue that
no handle or topic can begin, reads empty, never an error.

**Kinds subtract.** A `kinds` filter drops sections and keeps the
rest's semantics: a filter that excludes people drops the profiles
and keeps the authored content a person cue or a display-name match
brings; one that keeps only people keeps just the profiles.

**The seen-list never narrows a search.** Search reaches every node
the matcher finds, whether or not the reader has seen it — people and
topics included.

**Match semantics.** Hashtag names match case-insensitively by
substring under plain text; handles and Hashtag names match by prefix
under a cue. Post titles, handles and display names match by word
under plain text: every typed word is required, the last as a prefix,
so a title refines as it is typed; a handle's words are split at its
underscores (`pixel_joiner` holds `pixel` and `joiner`). Chat-message
bodies match by word-level full-text. The index
technology behind those semantics is an implementation choice.

A blank query returns an empty connection, never an error. A query
longer than 640 characters is BAD_INPUT. Only a leading `@` or `#`
is a cue; elsewhere those characters are text.

**Order.** A result is sectioned — people, then topics, then
content — for every query. `NEWEST`, the default, orders each
section exact match first — a result whose matched field equals the
query, or the cue's name, case-insensitively — then newest first,
by the node's `createdAt`; a Hashtag, which carries no date, by its
registry entry's age (not served). Every key is viewer-independent.

`RANKED` orders by `viewer`'s feed score, and ranking never runs in
the backend process
([feed-ranking.md §11](../primitive/feed-ranking.md#11-where-ranking-runs)).
The candidates are the matches inside `viewer`'s slice: a globally
ranked tier cannot come from re-ranking page by page, and the slice
is viewer-bounded, so the candidate set is too, however many matches
the query has. The server's ranker container orders them through its
`rankSearch` operation ([miner-api.md](miner-api.md)). The sections
stand under ranking too: each section is its ranked head — the
ranker's order, the exact match first — then its own rest behind
the seam in the `NEWEST` order, `score` null; every ranked edge
carries its `score`. What the ranker cannot score is a match outside
the slice, or one no live path reaches. A `viewer` that resolves to
no rankable actor ranks nothing, so every match stands behind its
section's seam; with the ranker container unreachable the read is
`INTERNAL`, never an all-seam list. Paging reuses the first page's
pinned epoch, carried inside the opaque cursor, so the order never
reshuffles across pages. The no-AI rule applies to search ranking as
much as to feeds. `chatSearch` is always newest first.

**The people section.** While another section stands beside the
people — at least one of its rows matches the query — the people
section serves at most three people — the first three by the result's
own order: exact match first, then newest under `NEWEST`; the ranked
people first, then the rest behind the seam under `RANKED`. The
connection's `hasMorePeople` says whether more match: the See all
profiles door, which re-queries with only `USER` in `kinds`. People
standing alone — `USER` alone, or the other kinds matching nothing —
are served whole, with `hasMorePeople` false. What stands decides,
not the `kinds` named: plain text with `USER` and `POST` where no post
matches serves every person. `totalCount` counts what the pages serve,
so a capped section counts three. A cue naming many handles would
otherwise stand an endless people list before any content.

**The topics section.** The topics section is capped the same way,
while another section stands beside it, at the first three by the
result's own order, a topic behind the seam counting toward the
three. The connection's `hasMoreTags` says whether more match: the
See all tags door, which re-queries with only `HASHTAG` in `kinds`.
Topics standing alone are served whole, with `hasMoreTags` false.

**Saved.** `User.bookmarks(query:)` narrows the reader's Saved list
by the same law over the saved set: people, then content, newest
save first inside a section; the people section is capped as above,
at its three newest saves, while saved content matching the query
stands beside it, and `kinds` narrows as search's does. A
topic is never saved, so a topic cue narrows Saved to the saved
content carrying a matched topic. A narrowed list pages on cursors of
its own, and its `totalCount` counts the narrowed list. The matcher's
statement itself joins the reader's Saved list, orders by section and
save time and stops at the page, so every narrowed page costs one
statement bounded by the reader's own saves.

**History.** `User.viewHistory(query:)` narrows the reader's
seen-list by the same law over the seen set: people, then topics,
then content, newest first seeing first inside a section; the people
and topics sections are capped as above, at the three first seen most
recently, while a seen thing of another kind matching the query
stands beside them, and `kinds` narrows as search's does. The
connection's `hasMoreTags` says whether more topics match — the See
all tags door, which re-queries with only `HASHTAG` in `kinds`.
Saved has no topics section. The seen-list's own narrowing holds: a hidden actor's posts and comments match nothing
while the actor is hidden, and their profile still does. A narrowed
list pages on cursors of its own, its `totalCount` counts the
narrowed list, and every narrowed page costs one statement bounded by
the reader's own seen-list, as Saved's does.

**Moderation.** `sensitive`-classified fields stay indexed and
matchable; a result carries its per-field status and the frontend
filters by the viewer's severity preference — the same visibility
model as every other read. Redacted fields are excluded from the
index by an explicit rule, not by construction: display-side
redaction appends a tombstone version whose content fields carry
the visible marker
([data-model.md "Display-content versioning"](data-model.md#display-content-versioning))
— e.g. the `redacted-user-{uuid}` handle sentinel — so a current
value still exists to match. The index skips redacted values (a
version row carrying a non-null redaction reason); without that
rule, a query for "redacted" would surface every redacted handle
and title.

```graphql
"What search returns: the kinds it serves; later slices add members
 as their kinds join (Collective, Chat, ChatMessage, Item, Offer)."
union SearchResult = Post | Comment | User | Hashtag

type SearchConnection {
  edges: [SearchEdge!]!
  pageInfo: PageInfo!
  totalCount: Int
  "Whether more people match than the people section serves — the
   See all profiles door (Search, The people section)."
  hasMorePeople: Boolean!
  "Whether more topics match than the topics section serves — the
   See all tags door (Search, The topics section)."
  hasMoreTags: Boolean!
}
type SearchEdge {
  cursor: String!
  node: SearchResult!
  "The viewer's feed score of the result, S(viewer, result)
   (feed-ranking.md §6.1), under `order: RANKED`. Null past the seam —
   a match outside the viewer's slice, or one no live path reaches —
   and on every row under `NEWEST`."
  score: Float
}

"How a read orders what it serves: by the viewer's ranker, or by time."
enum ReadOrder {
  "The viewer's ranker orders what their slice reaches; the rest
   follows behind, newest first."
  RANKED
  "Newest first, viewer-independent."
  NEWEST
}
type ChatMessageConnection {
  edges: [ChatMessageEdge!]!
  pageInfo: PageInfo!
  totalCount: Int
}
type ChatMessageEdge {
  cursor: String!
  node: ChatMessage!
}
```

---

## Mutations

The write surface is the **principled hybrid** fixed in the
governing principles, run through the prepare → pre-sign → seal →
approve → confirm flow. Each group below lists its mutations as an
`extend type Mutation` block beside its inputs — there is no
separate root index to keep in sync.

### Conventions

These bind every mutation below.

- **Two mutation classes.** A **`prepare*`** mutation stages L1
  acts for the device to sign — nothing exists on the graph until
  the handshake completes (pre-sign, seal, approve) and the act
  confirms. Everything else (auth, private viewer state, media
  upload) is an ordinary L2 operation: one Postgres transaction,
  synchronous result.
- **Single input, dedicated payload.** Each mutation takes one
  `input: <Name>Input!` argument and returns a payload type. Every
  `prepare*` mutation returns the shared `PreparePayload` — the
  staged proposals to pre-sign — unless noted; the resulting
  entities are read through normal queries once the acts confirm.
- **A prepare may stage a batch.** A gesture with structure —
  a post with tags and references, a proposal anchor with its
  subject Reference, a Collective founding — returns several
  `PreparedWrite`s in relay order. **Each is its own priced act**
  (one θ-debit each) running its own two-signature handshake, and
  the transport batches freely — one `submitProposals` or
  `approveActs` call carries the whole batch's signatures. The
  product promises the batch lands together or not at all — the
  seals' `They land together, or none does.`, a design guarantee
  (2026-09-30). Today the substrate decides each
  act's landing alone and does not yet back that promise; how CoGra
  keeps it if Layer 1 never lands a batch whole — records marked as
  a bundle of N, never shown until all N land, the mirror still
  mirroring every record — is
  [open-questions.md Q57](../open-questions.md#q57--batch-atomicity-if-layer-1-cannot-back-it).
  The flow state advances per record at confirm. The batch size is
  visible to the client, so the total cost is legible before
  signing.
- **A batch is priced whole before any of it is staged.** Staging
  reserves nothing and a member's every act commits its own
  transaction (an applicant's carried batch commits as one), so
  without a cumulative check a batch could stage part of itself
  and refuse the rest — leaving the author holding half a gesture
  they authored as one. Prepare therefore reads the balance once
  and prices the whole batch — N acts at the current θ — refusing
  it entire before staging a single act. **Best-effort, never a
  reservation**, exactly like the per-act W1 check it generalizes:
  nothing holds the balance, so it can still move between the
  check and the acts landing, and a batch that passes here can
  still take a per-act refusal later. What it buys is that the
  common failure — an author who plainly cannot afford the batch —
  is refused whole and up front rather than discovered halfway
  through.
- **The signing rate limit.** Beside solvency, prepare spends the
  batch from the acting account's signing rate limit — under `actAs`,
  the Collective's actor's — before staging a single act, and a
  batch the rate limit cannot carry is refused entire and spends
  nothing. The unit is the staged act, counted per signing class
  (posts, comments, edits, stances with their severance
  counter-records, claims — Tags and References with their
  withdrawals and a creation batch's topics and citations — and
  approvals), plus a daily backstop over every act. A refusal is a
  `WRITE_RULE_FAILED` userError with no field, never the auth
  endpoints' `RATE_LIMITED`. Only prepare spends: `submitProposals`
  and `approveActs` never spend it, so an act the author
  already signed is never dropped by a transient limit; they spend
  only the attempt rate limit, one write per entry, whose refusal is
  a `RATE_LIMITED` the client retries with the act's material kept.
  Prepare charges the signing rate limit last, after the gesture's own
  validation, so a gesture refused for anything else spends none of
  it; the attempt it spent first stays spent. The
  thresholds are operational, sized so no one acting in earnest
  meets them
  ([development.md](development.md#environment-variables)). An
  approval batch also spends the inviter's **admission funding
  rate limit** — one unit per entry that funds a fresh address, none for
  an applicant already funded — in the same all-or-nothing charge,
  with the same refusal.
- **A list is bounded by the longest batch.** `submitProposals`,
  `approveActs`, `withdrawActs` and `approveApplicants` carry at most as many
  entries as one prepare can stage under the signing rate limit. A
  batch is spent whole from its class's window and the daily
  backstop, so the longest are the netting batches — a severance's
  counter-records (the stance window), a reference withdrawal's
  (the claim window) — and an approval batch (the approval
  window); every other prepare stages at most its minting record
  with ten tags and ten citations. A longer list is refused whole,
  `BAD_INPUT` on the list field, before any entry is read. An
  application named twice in one approval batch is one vouch,
  charged once; named twice with different stances, the repeat is
  refused `BAD_INPUT` at its entry.
- **The viewer is the actor; `actAs` names a Collective acting
  through them.** No mutation takes an author argument — the
  authenticated viewer in the execution context initiates every
  gesture. A prepare whose gesture a Collective can produce takes
  an optional `actAs: UUID`; null — the default — prepares the
  viewer's own record. `actAs` carries intent, never authority:
  the record's author becomes the Collective's actor, prepare
  checks the viewer's eligibility under the Collective's
  `actas:*` rules (content-acts default any-member, governance-acts
  default deny — [collectives.md §4](../instances/collectives.md#4-acting-through-the-collective)),
  and the signing route changes (see "Acting as a Collective").
  Where the target already pins the acting identity — editing
  authored content, leaving a chat one's Collective is in — the
  identity is read off the target and the same eligibility check
  runs. The Network-scope ballot gestures take no `actAs` where
  the scope's rules make them per-User
  ([governance.md](../primitive/governance.md)).
- **Stance prepares write the picked values; severance alone is
  net-state.** A stance record carries exactly the two values the
  author picked — one new edge against the bundle, never a
  derived delta ([stance-control.md "What is being authored"](../../design/guidelines/stance-control.md#what-is-being-authored)). The bundle is a
  read-side per-author fold — `viewerStance` on every stance-able
  node: current standing and where a pick lands it are shown,
  never folded into what is written. The one exception is the
  explicitly named severance gesture, `prepareSeverance`: there
  the client states the intent and the backend assembles the
  counter-records that net the author's bundle to `(0, 0)` —
  netting, never removal. A parameter is capped at `1`, so a
  bundle carrying more conviction than one record can walk back
  nets over several — `⌈max(|Σ_d|, |Σ_i|)⌉` of them, each its own
  priced act
  ([feed-ranking.md §8.1](../primitive/feed-ranking.md#81-the-act)).
  The batch is therefore the gesture's cost, legible before
  signing like any other prepare batch. A bundle an empty sign left
  at `(0, 0)` has nothing to net and walks back in one `(0, 0)`
  record ("The read-side bundle fold"). Severance resolves **one
  family** and nets that family's bundle: severing a person nets
  the Opinion bundle, and a mention of them — a Reference from an
  artifact toward their Profile — is a bundle of its own, keyed by
  the full incidence and withdrawn by
  `prepareReferenceWithdrawal`.
- **Write inputs are raw scalars; moderation is server-assigned.**
  A field read as `ModeratedText` is *written* as a plain `String`:
  the caller never sets a moderation status, so there is no
  `status` on any input. Fields start `NORMAL`; only moderation
  governance moves them.
- **Edits are update records; eligibility is checked at prepare.**
  An edit prepare stages the concept's declared carrier — parallel
  Registration for profiles; elsewhere the node's own minting
  family in its inert setting: Publish at attachment `0` for
  posts — unless the author sends an attachment pick, which the
  record then carries — Review at `(0,0)` for comments, Owner at
  attachment `0` for items
  ([substrate.md §9](../primitive/substrate.md#9-node-values-and-updates)).
  L1 would accept anyone's update-shaped record and let the fold
  ignore it; CoGra's own API refuses to prepare a record its
  published fold would never read — a freelance edit is a wasted
  priced act the service does not manufacture.
- **Proposal-backed actions stage the anchor pattern.** The
  governance prepares each stage a Content anchor (terms payload)
  plus the `(0,0)` Reference to the subject. **Creation is never a
  vote**: the client flow immediately follows with
  `prepareBallot` for the author's explicit `+1` — one more priced
  act, consistent with proposer-pays
  ([governance.md](../primitive/governance.md)). Outcomes
  materialize later, off the tally fold, as the executing
  authority's own records (a finalization Opinion; The Publisher's
  role Tag; the chat authority's De-invite) — never as a cascade
  this API performs for the caller.
- **Authentication.** Every mutation requires an authenticated
  viewer except the entry and recovery gestures: `register`,
  `verifyEmail`, `resendVerificationEmail`, `logIn`,
  `refreshSession`, `requestPasswordReset`,
  `confirmPasswordReset`, and the token-bearing
  `confirmAccountDeletion`. Acting mutations further require the
  `MEMBER` account state — an acting call from a guest or
  applicant account is a transport fault, not a userError: the
  client already gates acting on `User.accountState` and
  `User.emailVerified`, so such a request is a client bug, never a
  state to render. The code says which proof is missing —
  `EMAIL_NOT_VERIFIED` while the address is unproven, `FORBIDDEN`
  otherwise — so a client that reaches the refusal anyway can name
  the one thing the person can do about it. The private-viewer-state
  verbs are not acting: `markSeen`, `markNotificationsSeen`,
  `markNotificationRead`, `setBookmark`, `removeBookmark`, `hideActor`
  and `unhideActor` need a session and no particular account state. They write the viewer's own
  L2 rows and act on nothing, so an applicant's private state — an
  unverified one's included — moves like a member's. `removeContent`
  is not acting either: it needs a session and authorship, no
  account state, because it signs nothing and removes the viewer's
  own payloads.
- **Errors follow the tiered model** (governing principles). A
  `userErrors: [UserError!]!` field is **implied on every payload type
  below and omitted from its body**, exactly as the interface fields
  are implied on the read types; a payload's named result field is null
  whenever `userErrors` is non-empty — the exported SDL therefore
  declares every named result field nullable; the bodies below show
  the populated success shape. Transport faults ride the `errors` array with an
  `extensions.code` and are never repeated per payload. The one carve-out
  carries no `userErrors`: the two deliberately-silent verbs —
  `resendVerificationEmail`, `requestPasswordReset` — always report
  success, so surfacing a failure there would reintroduce the account
  enumeration they exist to prevent.

### What a frozen account may call

While CoGra has frozen an account
([auth.md "A frozen account"](auth.md#a-frozen-account)), either kind
refuses its mutations with the transport code `ACCOUNT_FROZEN`; the
error's `extensions.accountFreeze` is `ORDINARY` or `HOLD`. The refusal
comes after the attempt rate limit and before anything the mutation
reads, account state included. Queries are untouched.

| Mutation | While frozen |
|---|---|
| `logIn`, `refreshSession`, `revokeSession` | open |
| `requestPasswordReset`, `confirmPasswordReset` | open: the way to sign in without the password |
| `register` | open: it makes another account |
| `issueDeviceLock` | open |
| `releaseDeviceLock`, `discardDeviceLock` | open; under `HOLD`, refused for a lock made before the hold |
| `verifyEmail`, `confirmAccountDeletion` | refused for a live link of the frozen account, session or none |
| `resendVerificationEmail` | sends nothing and answers as always |
| `attachActorKey`, `createKeyBackupChallenge`, `uploadKeyBackup` | refused |
| `changePassword`, `changeHandle`, `requestEmailChange`, `resendEmailChange`, `confirmEmailChange`, `cancelEmailChange`, `revokeOtherSessions` | refused |
| `requestAccountDeletion`, `cancelAccountDeletion`, `deleteApplicantAccount` | refused |
| `acceptTerms`, `setPreferences`, `dismissVouchBack` | refused |
| `createInviteLink`, `revokeInviteLink`, `stageApplicant`, `approveApplicants`, `rejectApplication`, `rejectLinkApplications` | refused |
| `preparePost`, `preparePostEdit`, `prepareComment`, `prepareCommentEdit`, `prepareProfileUpdate`, `prepareReference`, `prepareReferenceWithdrawal`, `prepareSeverance`, `prepareStance`, `prepareTag` | refused |
| `submitProposals`, `approveActs`, `withdrawActs` | refused |
| `uploadMedia`, `beginMediaUpload`, `completeMediaUpload`, `abortMediaUpload`, and the part route | refused |
| `removeContent`, `sendReport` | refused |
| `markSeen`, `markNotificationsSeen`, `markNotificationRead`, `setBookmark`, `removeBookmark`, `hideActor`, `unhideActor` | refused |

A mutation the server's table does not name is refused.

### The write flow

The system view is
[architecture.md "The write path"](architecture.md#the-write-path);
these are its API types. A prepare validates, pre-checks the write
rule — solvency, and the per-account signing rate limit (a failure is
a `WRITE_RULE_FAILED` userError — a normal account state, never an
auth fault) — stages
the write, and returns the canonical material.
The device checks every proposal of the batch against the gesture
its user ordered, refusing the whole batch on any difference
([architecture.md "The write path"](architecture.md#the-write-path)),
then draws a fresh content nonce and dependency nonce, forms the
two pre-digests and pre-signs; after `submitProposals` returns the
host-sealed verified act, it verifies the seal, the exact body and
pre-commitment, the editions, the content commitment over its own
content pre-digest and the dependency commitment over the
dependency list before signing the approval witness over the act
alone, not its seal — **the
user never signs blind bytes, at either step**
([substrate.md §6](../primitive/substrate.md#6-authoring-path-and-admission)).
`approveActs` relays the approvals; `stagedWrite` (and
`User.stagedWrites`) observes the asynchronous confirm.

```graphql
"One staged proposal awaiting the pre-commitment signature — the
 canonical material the device verifies and pre-signs."
type PreparedWrite {
  "The staged-write id — the handle for the whole handshake."
  id: UUID!
  family: RecordFamily!
  "The canonical proposal, serialized for pre-signing (base64).
   Covers everything the author asserts — endpoints, parameters,
   payload bytes, dependency list — so the relay cannot alter it;
   the stand-in refuses a key that does not give the stated author,
   so the relay cannot author one unasked (substrate.md §6).
   Deterministic CBOR
   `[1, body, payload, deps]`: the structural body's canonical
   bytes, the payload bytes, and the dependency list as act
   identifiers, strictly ascending in the reference encoding's
   componentwise order (layer1-interface.md, Dependency List
   Order): author by bytes, then sequence as a number, then family
   by bytes. Its envelope version is its own and is 1."
  canonicalProposal: String!
  "Epoch budget: a staged write that never completes the handshake
   and lands is garbage-collected — staged payload included — after
   this many epochs (an operational parameter; data-model.md
   \"Staged writes\"). A carried write is never collected before the
   landing releases it; its window starts then. A write whose
   approval has left for the host is collected only when a dependency
   it declares can never land."
  gcAfterEpochs: Int!
  "Whether the write is carried with its author's application rather
   than staged for signing now — an applicant's once-each post,
   Opinion or Affinity. A carried write is NEVER signed on prepare:
   the landing completes its dependencies, and the device signs it
   then, with the vouch-in batch."
  carried: Boolean!
}

"The shared payload of every prepare* mutation: the staged
 proposals to pre-sign, in relay order. Each is its own priced act."
type PreparePayload {
  writes: [PreparedWrite!]
}

"A staged write's lifecycle. CARRIED: an act an applicant staged
 with their application, held by the server — author-only, never
 collected, surviving the loss of the device — until the account
 lands, when its dependencies are completed and it moves to
 AWAITING_PRE_SIGN for the device to sign with the vouch-in batch.
 AWAITING_PRE_SIGN: prepared, the
 pre-commitment not yet submitted. SEALING: pre-signed and
 submitted; the backend awaits the host-sealed verified act.
 AWAITING_APPROVAL: the sealed act is back and awaits the device's
 approval witness; no approval of it has left for the host.
 APPROVAL_UNCONFIRMED: the approval was sent to the host and no
 answer is recorded — the host may hold it and order the act. It
 reads so from the send on: during the device's own open approveActs
 call, and after a lost answer, when the act's fate is unknown. A
 device never retires or re-prepares a write in this state; the
 server sends the same approval again itself, backing off, until the
 host answers, and the device may send it again too; the answer
 settles it (RELAYING, or a refusal: AWAITING_APPROVAL), and so does
 its landing; the collection expires it only when a dependency it
 declares can never land. RELAYING: approved and submitted for
 ordering;
 the backend drives retries across epoch boundaries — including an
 admission Registration whose funding has not settled, whose
 approval it relays once the burn settles. An approved act is
 collected only when a dependency it declares can never land;
 otherwise it reads RELAYING until it lands. LANDED: the
 accepted act is in the mirror and the staged effects are
 promoted. EXPIRED: garbage-collected without landing — its approval
 never reached the host, the host refused it, or a dependency it
 declares can never land: nothing existed on the graph. A write its
 author withdrew reads EXPIRED too, with withdrawnAt set."
enum StagedWriteState {
  CARRIED
  AWAITING_PRE_SIGN
  SEALING
  AWAITING_APPROVAL
  APPROVAL_UNCONFIRMED
  RELAYING
  LANDED
  EXPIRED
}

"One staged write — the observation point for the handshake and
 the asynchronous confirm. Field-authorized to the staging actor's
 session: the handshake is the author's own business. Staged
 display content is nobody's secret — it reads through the ordinary
 node and listing surfaces from the pre-commitment onward, for every
 viewer; any other staged act is its author's read until it lands.
 The one exception is an act carried with an application:
 it is its author's alone until the landing — no node or listing
 surface serves it, only its author's own stagedWrites and
 stance reads — and it is never pre-committed before the landing
 releases it; from its pre-commitment on it reads like any other."
type StagedWrite {
  id: UUID!
  state: StagedWriteState!
  "Whether the write was carried with its author's application — true
   from staging on. Once the landing releases it (AWAITING_PRE_SIGN)
   it is the vouch-in batch, which the device signs without a prompt."
  carried: Boolean!
  family: RecordFamily!
  "The canonical proposal (base64) — the same bytes prepare
   returned, re-readable after a lost response. A device that
   never saw the prepare (a backend-staged Registration discovered
   on the poll, a crashed client resuming) decodes and pre-signs
   from here. Deterministic CBOR `[1, body, payload, deps]`; its
   envelope version is its own and is 1."
  canonicalProposal: String!
  "The host-sealed verified act once AWAITING_APPROVAL (base64):
   deterministic CBOR `[2, body, preCommitment, preSignature,
   contentCommitment, dependencyCommitment, contentEdition,
   dependencyEdition, contentSalt, dependencySalt, hostSeal]` —
   every host-added field the device verifies before approving,
   with both salts. It carries neither the payload nor a nonce: the
   device checks the seal, equality with what it pre-signed, and
   both commitments against what it holds itself, then signs the
   approval witness over the act it names — the body and both
   commitments. Null in earlier states."
  verifiedAct: String
  "When its author withdrew the write (withdrawActs); the write reads
   EXPIRED. Null for one that is live or ended any other way."
  withdrawnAt: DateTime
  "The accepted record once LANDED; null before."
  record: Record
}
type StagedWriteConnection {
  pageInfo: PageInfo!
  edges: [StagedWriteEdge!]!
}
type StagedWriteEdge {
  cursor: String!
  node: StagedWrite!
}

"One pre-signed proposal heading to the seal round trip."
input ProposalSignatureInput {
  stagedWriteId: UUID!
  "The pre-commitment blob (base64): deterministic CBOR
   `[2, contentNonce, dependencyNonce, preSignature]` — the device's
   content nonce and dependency nonce, 32 bytes each, and its
   pre-commitment signature over the canonical proposal, produced
   with the actor's device-held key. The API carries the content
   nonce beside the payload and never sends it to Layer 1; the
   dependency nonce goes to the host with the dependency list. A
   blob of another version, or malformed, refuses as BAD_INPUT. For
   a co-signed Collective act the signature half is the member-side
   contribution (see \"Acting as a Collective\")."
  signature: String!
  "Collective acts only: the acting member's instruction, signed
   with their OWN key — the operational trigger the backend checks
   against the governance map before contributing its co-signing
   half. Never graph state; on the graph the Collective's actor
   signs alone."
  instructionSignature: String
}

input SubmitProposalsInput {
  proposals: [ProposalSignatureInput!]!
}
type SubmitProposalsPayload {
  stagedWrites: [StagedWrite!]
}

"One approval witness heading to the ordering relay."
input ApprovalSignatureInput {
  stagedWriteId: UUID!
  "The actor's approval-witness signature over the exact verified
   act, host-added commitments included. Collective acts follow
   the same co-signing route as the pre-commitment."
  signature: String!
  "Collective acts only — same rule as on ProposalSignatureInput."
  instructionSignature: String
}

input ApproveActsInput {
  approvals: [ApprovalSignatureInput!]!
}
type ApproveActsPayload {
  stagedWrites: [StagedWrite!]
}

input WithdrawActsInput {
  stagedWriteIds: [UUID!]!
}
type WithdrawActsPayload {
  "Every named write, now EXPIRED with withdrawnAt set; null when any
   was refused, for then none was withdrawn."
  stagedWrites: [StagedWrite!]
}

extend type Mutation {
  "Relay pre-signed proposals to L1's seal round trip.
   Verification failures surface as SIGNATURE_INVALID userErrors
   per proposal. When the seal returns synchronously the payload's
   staged writes are already AWAITING_APPROVAL, verified act
   included; otherwise observe via stagedWrite. Resubmitting a
   proposal already submitted is idempotent only for the exact
   signature first submitted; differing bytes refuse as BAD_INPUT.
   The API carries the content pair, so it checks the pair before
   relaying anything: a content nonce or dependency nonce of the
   wrong length, a content nonce equal to the dependency nonce or
   already used for another of the author's acts, or a payload past
   M_payload refuses the write as BAD_INPUT. Nothing is sent to L1
   and the pre-commitment is not recorded. A carried write
   the landing released signs only once every asset it names is
   published to the live store; the submit runs that move, and one
   whose move has not landed refuses as CARRIED_MEDIA_UNPUBLISHED —
   retryable: nothing is recorded, the next submit resumes the move."
  submitProposals(input: SubmitProposalsInput!): SubmitProposalsPayload!
  "Relay approval witnesses — only an approved act is orderable.
   Landing stays asynchronous; observe via stagedWrite. The answer
   tells the two failures apart: a refusal, or a fault before the
   approval left, is answered by its own code and the act was not
   taken (the write reads AWAITING_APPROVAL); a failure after the
   approval may have reached the host — its transport failing, or
   its acceptance not recorded — is APPROVAL_OUTCOME_UNKNOWN and the
   write reads APPROVAL_UNCONFIRMED. No answer at all is the same
   unknown: read stagedWrite before anything else. Re-sending the
   same approval is idempotent, for the write's whole life: the
   collection expires a write whose approval left only when a
   dependency it declares can never land."
  approveActs(input: ApproveActsInput!): ApproveActsPayload!
  "Withdraw the viewer's own staged opinions, walk-backs and vouches
   while no approval of them was sent: every named write, or none. A
   withdrawn write stops counting at once, and every later signature
   or approval of it is refused before Layer 1 is asked. What declares
   it as a dependency expires with it. A withdrawn vouch returns its
   path to waiting. Each write that stands in the way is refused at
   its place in the list, and then nothing changed: NOT_FOUND for one
   that is not the viewer's or not there; BAD_INPUT for another kind
   of act, one carried with an application, or one that landed;
   STAGED_WRITE_EXPIRED for one already expired or withdrawn, which
   its withdrawnAt tells apart; APPROVAL_OUTCOME_UNKNOWN for one whose
   approval was sent, which may still land: keep its material and read
   stagedWrite."
  withdrawActs(input: WithdrawActsInput!): WithdrawActsPayload!
}
```

#### Acting as a Collective

A record authored by a Collective is signed by the Collective's
key — creator-held, with per-member 2-of-2 co-signing; the backend
never holds a complete key
([collectives.md §2](../instances/collectives.md#2-custody)). The
API shape: prepare with `actAs` stages the record with the
Collective as author; the acting member's device submits it with
their `instructionSignature` (their own key — the client-signed
authoring path applied to the trigger) plus their member-side
signature contribution; the backend verifies the instruction
against the governance map — `actas:*` eligibility, and a passed
decision where the contract requires one — and only then completes
the signature with its half and relays. The creator's device holds
the full key and signs alone. On the shared graph the Collective's
actor signs alone either way: **no per-record member attribution
exists, deliberately** — accountability lives in the social
contract. The split-signature mechanics and their open L1
dependencies are [collectives.md §2](../instances/collectives.md#2-custody)'s;
until the splits ship, backend custody is the documented stopgap
and `signature` is omitted on such acts — the instruction alone
authorizes the backend's stopgap signing.

### The generic stance

```graphql
"Prepare the acting identity's stance toward a node — the one
 generic write for sentiment and connection. The target selects
 the family: Affinity toward a Hashtag (the follow-topic gesture),
 Opinion toward everything else — toward a Profile it is the
 interpersonal stance (and the reciprocation gesture that
 completes the CoGra-join mutual pair — invitations.md §2).
 pDirected / pInterest are written as picked — one new edge
 carrying exactly these values; the bundle is a read-side fold
 (conventions, design.md §8.1). Severance is its own explicit
 gesture, not a value these fields reach. Valid toward any
 passive node; ballots go through prepareBallot. A verified
 applicant with an attached key may call it too, once per family:
 the one Opinion and the one Affinity they carry with their
 application come back as carried writes (PreparedWrite.carried) —
 nothing to sign until the landing — and a second of a family
 refuses with BAD_INPUT (auth.md \"Application\")."
input PrepareStanceInput {
  target: UUID!
  pDirected: Dimension!
  pInterest: Dimension!
  "Act as this Collective (see conventions); null = the viewer's
   own gesture."
  actAs: UUID
}

"Sever the acting identity's bundle toward a node — the explicit
 gesture that nets it to (0, 0). Stages the counter-records the
 current bundle needs, each its own priced act, so the batch length
 is the gesture's cost (conventions). A bundle an empty sign left at
 (0, 0) walks back in one (0, 0) record. Refused when nothing
 stands to walk back — no record, or already severed. Every
 counter-record declares the in-flight records it nets as
 dependencies, so the walk-back of an opinion that never lands
 never lands either."
input PrepareSeveranceInput {
  target: UUID!
  actAs: UUID
}

extend type Mutation {
  prepareStance(input: PrepareStanceInput!): PreparePayload!
  prepareSeverance(input: PrepareSeveranceInput!): PreparePayload!
}
```

**Every passive node class is a stance target**, under this one
control and one fold — Profile, Content, Comment, Chat, Message,
Item, Type, Offer ([nodes.md §1](../primitive/nodes.md); Actor is
the sole active class and is stanced through its Profile). The
kinds whose slices have not landed yet join as those slices land;
none of them gets a different gesture, a different family
selection rule, or a different bundle.

#### The read-side bundle fold

What a pick *writes* is never derived from the bundle; where the
pick *lands* is, and the control has to show it
([stance-control.md "Two numbers, never one"](../../design/guidelines/stance-control.md#two-numbers-never-one)). Every stance-able node carries the
viewer's own bundle as a field, folded by the published rule —
same-author sum-then-clip, keyed (author, target, family), with
payload-marked records excluded
([feed-ranking.md §3.2](../primitive/feed-ranking.md#32-the-fold--per-author-net-stance)).
A hyper family keys its bundles by the full incidence instead: a
citation's is (author, citing artifact, target), so the same author
citing the same target from two posts holds two bundles.

```graphql
"A candidate pick, for projecting where it would land the bundle
 without authoring anything."
input StancePickInput {
  pDirected: Dimension!
  pInterest: Dimension!
}

"Where a bundle stands once a candidate pick folds into it."
type StanceProjection {
  pDirected: Dimension!
  pInterest: Dimension!
  "Either axis at zero — the stance would carry nothing."
  inert: Boolean!
  "Both axes at zero — the pick reaches severance. The landing's
   pair alone: where nothing stands, a pick landing here is an
   empty sign, read beside the bundle's recordCount and severed."
  severed: Boolean!
}

"The viewer's own stance bundle toward one node: the read-side
 per-author fold. Null for a viewer who has none."
type StanceBundle {
  "The raw L1 identifier of the node the bundle points at — the
   target a stance or severance toward it names, which the device
   binds the acts it signs to."
  targetGraphId: String!
  "The folded pair as it stands."
  pDirected: Dimension!
  pInterest: Dimension!
  "The raw sums the fold clips — unbounded, so Float rather than
   Dimension. What a walk back to zero actually walks."
  rawPDirected: Float!
  rawPInterest: Float!
  "How many records the bundle folds, an empty sign's included."
  recordCount: Int!
  "Either axis at zero — the bundle carries nothing on it."
  inert: Boolean!
  "Walked back to nothing: the bundle nets to (0, 0) and its
   newest record said something. False with no record, and false
   at (0, 0) left by an empty sign."
  severed: Boolean!
  "How many records the walk-back would stage right now — the
   gesture's cost: the counter-records that net the sums, or 1 for
   a bundle an empty sign left at (0, 0). Zero with nothing
   standing or already severed."
  severanceCost: Int!
  "Where the supplied pick lands the bundle; null without one."
  projected: StanceProjection
}

"The borrowed view's own landed bundle toward one node, as a
 sessionless reader's face wears it — StanceBundle's readings,
 read-only."
type BorrowedStance {
  pDirected: Dimension!
  pInterest: Dimension!
  recordCount: Int!
  inert: Boolean!
  severed: Boolean!
}
```

**Both sides of the fold are served.** The clip is the read rule,
not the storage — a bundle summing to `2.4` on valence folds to
`1.0`, and the `2.4` is what a walk back to zero actually walks.
Severance is priced off it: `severanceCost` is
`⌈max(|Σ_d|, |Σ_i|)⌉`, which the folded pair alone cannot yield.
The raw sums count what a walk-back nets, which can differ from
what is shown ("Two counts", below).
Clients fold `raw + pick` locally under the drag, so the pad
answers with no round trip
([stance-control.md "Two numbers, never one"](../../design/guidelines/stance-control.md#two-numbers-never-one)).
`projected` folds the pick onto the shown standing, server-side, in
the read that already fetched the bundle. The two differ only while
an act of the viewer's own is signed once and not approved: the
local fold includes that act, `projected` does not.

**Severed is the bundle's history, not its pair.** A bundle at
`(0, 0)` is one of two standings. **Severed** — walked back to
nothing — when the record that brought it there said something: a
counter-pick, a severance batch. **Saying nothing** when that
record was itself `(0, 0)`: an **empty sign**, a `(0, 0)` opinion
signed where nothing stands — no record yet, or a bundle already
severed ([stance-control.md "Severance"](../../design/guidelines/stance-control.md#severance)).
An empty sign is an ordinary record: `recordCount` counts it, the
pair and the raw sums stay `(0, 0)`, `severed` is false, and the
walk-back stays available at `severanceCost` 1 — `prepareSeverance`
stages one `(0, 0)` record for it. So `severed` is read off the
newest record — last in the published order, the viewer's acts in
flight after everything landed — and a bundle with no record is
not severed. Whether a `(0, 0)` record landing over a standing that
already says nothing reads as a walk-back is open
([open-questions.md Q60](../open-questions.md));
it reads as saying nothing. Severance as a gesture is unchanged: a
`(0, 0)` landing over anything standing. `projected.severed` is
the landing's pair alone, and a client tells the two asks apart by
reading it beside `recordCount` and `severed`.

The field is `viewerStance(pick: StancePickInput, includePending:
Boolean! = true)` on every stance-able node. `includePending`
chooses the **L1 view** — only what has landed — or the
**L2 view**, the default, which also counts the viewer's own acts
in flight. The faces at one depth of a document share one batch, a
constant number of reads whatever the page's size.

**Two counts.** In the L2 view a bundle serves two counts of the
viewer's acts in flight, and they differ while an act is signed
once and not approved:

- **What is shown** — `pDirected`, `pInterest`, `recordCount`,
  `inert`, `severed` and `projected` — counts an act from its
  approval. An act that is only pre-signed, or whose approval was
  refused, is not shown; one sent and not yet confirmed
  (`APPROVAL_UNCONFIRMED`) is, and a pick carried with an
  application is from staging.
- **What a walk-back nets** — `rawPDirected`, `rawPInterest` and
  `severanceCost` — counts an act from its first signature, since
  an act signed once can still be approved and land, and a pick
  carried with an application from staging, signed or not.

`prepareSeverance` computes its batch and its refusal from the
second count. The L2 view's raw sums and cost are therefore exactly
what it stages when nothing moves between the read and the prepare,
and a second walk-back of what a first one already nets is refused
while the first is only signed once. The raw sums are
never to be read as what is shown: `rawPDirected` can differ from
`pDirected` by an act not approved yet, not only by the clip. Once
a walk-back and everything it nets are approved, refetching reads
`(0, 0)` at once rather than an epoch later. In the L1 view both
counts are the landed one, while `prepareSeverance` still nets the
acts in flight.

**The borrowed view's stance.** `borrowedStance: BorrowedStance`
sits beside `viewerStance` on every stance-able node and serves a
request with no session what its stance faces wear
([stance-control.md "A guest's view"](../../design/guidelines/stance-control.md#a-guests-view)):
the landed bundle of the borrowed view — the account
`Query.borrowedView` names for that request, the Genesis
Moderator — toward the node, as `{ pDirected, pInterest,
recordCount, inert, severed }`, the readings that account's own
`viewerStance(includePending: false)` gives. It is read-only by
shape: no `targetGraphId`, `severanceCost` or `projected`, nothing
a gesture starts from. It is null with a session, and null where
the borrowed view holds no landed record toward the node — the
hollow face. Only the landed half is served, because a stance in
flight is its own author's read. A sessionless `viewerStance`
stays null. The faces at one depth of a document share one batch:
the vantage and one grouped bundle read, whatever the page's size.

**The author's Publish bundle.** `Post.viewerBacking(includePending:
Boolean! = true): BackingBundle` serves the sum of the Publish
records the viewer authored toward their own post — the genesis
record and every edit — as `{ rawPDirected: Float!, pDirected:
Dimension!, recordCount: Int! }`. `rawPDirected` is the unclipped
sum, `pDirected` the same sum clipped to `[-1, 1]`, `recordCount`
how many records sum. It answers only the post's creator and is
null for every other viewer and for no session. It is the Publish
sibling of `viewerStance`, with the difference that makes it
necessary: `viewerStance` excludes payload-marked records, and
every Publish is payload-marked, so the authoring bundle is
invisible to it. `includePending` defaults to true and chooses
between the L1 view, which folds only what has landed, and the L2
view, which also counts the viewer's own Publish acts in flight.
They count from the pre-commitment onward, where the post itself
starts being served, not from the approval as a shown stance does.

### Content authoring

Creating content stages a batch: the minting record (Publish for
a Post, Review for a Comment, Send for a Message, Owner for an
Item) whose payload envelope carries the body fields and media
digests, plus one Tag record per declared topic and one Reference
record per citation — each its own priced act. The license
declaration is mandatory in every content-creation flow
([platform-guidelines.md](../instances/platform-guidelines.md)):
the qualifiers are structural fields of the minting record —
public protocol references, never envelope content — so they
survive every payload state and drive the render obligations.
Attachments, tags, references, and `actAs` are staged
sub-surfaces: the inputs below are the target contract, and each
arrives with the work that carries it (media with the media
follow-up, `actAs` with collectives).

A Post's title is **at most 100 characters**, trimmed, with blank
folded to absent so `""` and null cannot mean two different
nothings — refused field-level at `["title"]`, on a create and an
edit alike, before a single act is staged. The unit is the
Unicode scalar value, the same one every character cap here
counts in. The number leaves through `client-constants.json`
(`content.titleChars`), so a composer refuses the title the
server would refuse rather than spending the round trip.

A Post's description runs the same trim-and-blank-fold rule as
the title, at its own cap: **at most 500 characters**
(`content.descriptionChars`), refused at `["description"]` on a
create and an edit alike. A Post whose body is words carries no
description: `description` beside a words `content` is refused at
`["description"]` on a create and an edit alike — words beside
media are the description's only place. A Post's words-body — `content`, when
the body is words and not media — is capped separately, wider
than the description since it is the artifact's whole text: **at
most 5000 characters** (`content.postBodyChars`), refused at
`["content"]`. A Comment's body is mandatory and never XOR'd with
media the way a Post's is, so only its length is bounded: **at
most 2000 characters** (`content.commentBodyChars`), refused at
`["content"]` on a create and an edit alike.

The self-mark's public reason is short by design — a content
warning read before the veil lifts, not a second body: **at most
140 characters** (`content.sensitiveReasonChars`), refused at
`["sensitiveReason"]`. All four caps count Unicode scalar values
and are checked before a single act is staged.

A tag batch is checked whole before a single act is staged, each
refusal a field-level `userError` naming the offender: at most
**ten** tags per batch, a named constant; names compared after
canonicalization, so `["rust", "Rust", "#rust"]` is one claim
submitted three times and is refused rather than deduplicated —
silently dropping an act the author asked for, or charging three θ
for one claim the fold reads once, are both worse than saying no;
and confidence outside `[0, 1]`, which the census would refuse as a
formation fault, refused on the `pInterest` path instead. A
malformed batch must not leave half its acts in flight.

A reference batch is checked the same way and carries its own cap:
at most **ten** citations per batch, a named constant, so a
maximal creation batch is 1 minting record + 10 tags + 10
references = **21 priced acts** through one prepare. The cap is
checked first, as a batch — an over-long batch is refused as a
batch, not as whichever of its entries happens to also be
malformed. Then per entry, each refusal a field-level `userError`
rooted at `references.<index>.<field>`: a target nothing answers
to, a parameter outside `[-1, 1]` named on its own `relevance` or
`support` path, and a target already cited by another entry —
compared *after* resolution, so two ids naming the same node are
one citation submitted twice, refused rather than deduplicated.
Two targets are refused outright and are CoGra's API being
narrower than the substrate, which admits both: an artifact
cannot cite itself, and a Type is tagged, never referenced.

Everything the batch could be refused for — the topic names, the
citation targets, and the balance against the batch's whole price
— is checked before the minting record is staged, so a refusal
leaves nothing in flight.

**Fifty stand on an artifact.** The batch caps bound a gesture;
one author's *standing* set on one artifact is capped at **fifty**
references and, separately, fifty topics — named constants, and
CoGra's narrowing over a substrate that admits any number of
records toward any number of targets. The cap counts what the
folds serve, not what was ever authored: a reference bundle netted
to `(0,0)` and a topic withdrawn at `(0,0)` have both left the
set and freed their slots. The standing set is read
pending-inclusive, so an author's own in-flight acts count against
it. Only `prepareReference` and `prepareTag` can reach the cap — a
creation batch mints the artifact it declares about, so its set
starts empty and the batch cap of ten already bounds it — and both
refuse before staging, with a field-level `userError` on `target`
(a citation) or `name` (a topic) telling the author to withdraw
one first. Withdrawing is never refused for want of room: an
un-tag and a citation at `(0,0)` claim no slot, so a full artifact
can always be emptied. Fifty is five full batches, which is what
the widest realistic gesture — mentioning everyone in a group
photo — needs.

```graphql
"One attachment placement within a gallery. Assets are uploaded
 first via uploadMedia; the envelope commits their digests, so
 every asset named here must be READY.

 The list is the gallery in order, so displayOrder states the
 entry's own index and isCover is true on the first entry and
 nowhere else — the envelope carries order as array position and
 has no room for a second, disagreeing index. A value that
 contradicts its position is refused rather than silently
 overridden. isCover applies to post galleries only."
input AttachmentInput {
  "An asset this author uploaded. Cross-author re-use is not
   supported through this path."
  mediaId: UUID!
  displayOrder: Int!
  isCover: Boolean
  "The picture's description — the manifest entry's witnessed alt
   text (data-model.md, per-asset map key 2). Authored here, at
   prepare time, never at upload: it is a fact about this
   placement, so the same asset can read differently in two
   parents, and correcting it is a new version of the parent,
   never a re-upload."
  altText: String
  "The video's poster — an asset this author uploaded, either a frame
   the client cut out of the clip or a picture chosen instead, and
   coverTaken says which. Only a video placement takes one. Authored
   here for the same reason altText is: it is a fact about this
   placement, so changing the cover is a new version of the parent
   rather than a re-upload of the clip."
  coverMediaId: UUID
  "True when the cover is a frame taken from the clip rather than a
   still the author chose; absent or null reads as chosen. The bytes
   cannot say which, so the client states it and the manifest
   witnesses it beside the cover (data-model.md, per-asset map
   key 4). Refused without a coverMediaId, and on a placement that
   is not a video."
  coverTaken: Boolean
}

"A topic declaration — one Tag record toward the canonical Type
 (names are normalized by the naming service; a new name needs no
 creation act, Types anchor vacuously — hashtag.md). Re-tagging a
 name revises the claim — the newest record per (author, content,
 Type) wins, and (0, 0) is the un-tag, read as withdrawn
 (hashtag.md §4)."
input TagInput {
  name: String!
  "Relevance `r`. Required: the server never fills a stance in —
   the UI pre-fills +0.1, the low-defaults value, visibly and sends
   what it shows."
  pDirected: Dimension!
  "Confidence `c`, census-bounded to [0, 1]. Required like
   relevance; the UI pre-fills 1 — an author believes their own
   declaration, and confidence is not a stance whose headroom needs
   preserving."
  pInterest: Dimension!
}

"A citation — one Reference record from the authored artifact to
 the target. Quoting, embedding and mentioning are all this one
 record, and the target's node class is the whole distinction: a
 Reference whose target is a person's Profile *is* a mention.
 Nothing is minted; both endpoints pre-exist.

 A citation carries no note. A payload would make the record
 payload-marked, and payload-marked records are read individually
 and never through the author's netted bundle — so a note would
 silently remove the citation from the very fold that renders it.

 The target may still be in flight — the viewer's own or anyone's:
 reads serve pending content to every viewer, and a citation toward
 a pending node declares that node's minting act as a dependency, so
 the epoch close cannot order the citation ahead of what it cites. A
 target that never lands takes the citation with it: the citation's
 staged write expires (`STAGED_WRITE_EXPIRED`), which the seal reads
 as did-not-land."
input ReferenceInput {
  "The cited node — a post, a comment, or a person's profile.
   External links are body text, never citations: both endpoints of
   a Reference are nodes on the graph."
  target: UUID!
  "How load-bearing the cited thing is to this artifact, `[-1, 1]`.
   Required, like every stance value: the UI pre-fills +0.1 and
   sends what it shows. The census calls this **effort `f`**, and it
   occupies the `pDirected` slot — the same slot relevance occupies
   on a tag."
  relevance: Dimension!
  "Endorsing versus refuting, `[-1, 1]`. Required; the UI pre-fills
   +0.1. The census calls this **enthusiasm `e`**, and it occupies
   the `pInterest` slot. This is the axis that decides whether a
   mention vouches: a citation strictly positive on both axes
   resolves its fold cell to the cited person, and every other
   citation resolves home. Both pre-fills are strictly positive, so
   an untouched mention vouches — weakly, at coefficient
   `√0.01 = 0.1`."
  support: Dimension!
}

"The qualifiers a content node was minted with
 (layer1-interface.md §10 def:content:license-qualifiers): each a
 degree on [0, 1] — attribution `a`, how far a use must credit the
 maker; provenance `o`, how far a use must be tracked publicly and
 left open to audit. Requirements on downstream use, never a
 declaration of how the content was made."
type License {
  attribution: Float!
  provenance: Float!
}

"The mandatory authoring-time declaration (platform-guidelines.md):
 the terms downstream use must meet, as a degree on each axis. The
 composer offers the three readings CoGra publishes — 0, 0.5
 (commercial uses only), and 1. Immutable — genesis-only; edits
 never carry a license."
input LicenseInput {
  attribution: Float!
  provenance: Float!
}

"Author a Post — stages the Publish plus the Tag and Reference
 records. Body fields are plain strings — moderation status is
 server-assigned. Tags and references are explicit structured
 inputs, never parsed from the body, so display content and graph
 structure stay decoupled. A verified applicant with an attached
 key may author one post, carried with their application: the batch
 comes back as carried writes — nothing to sign until the landing —
 and a second post refuses with BAD_INPUT (auth.md \"Application\")."
input PreparePostInput {
  title: String
  description: String
  "The words half of the body. A post's body is words or media,
   never both and never neither: supply content or attachments,
   and put words that belong beside a picture in description.
   Breaking the rule is a field-level refusal on content."
  content: String
  "The gallery, in order. At most 10; the same asset twice is
   refused rather than deduplicated."
  attachments: [AttachmentInput!]
  tags: [TagInput!]
  references: [ReferenceInput!]
  license: LicenseInput!
  "The author's own sensitive mark — the seal's switch. Veils the
   whole body (media, words and description as one region) and
   leaves the title and topics readable. Defaults to false."
  sensitive: Boolean
  "The mark's optional public reason, shown on the veil. Refused
   without sensitive: true; blank counts as none."
  sensitiveReason: String
  "The Publish record's attachment parameter. Required: the server
   never fills a stance in — the UI pre-fills the low-defaults policy
   value (+0.1) visibly and sends what it shows."
  pDirected: Dimension!
  "Act as this Collective (see conventions)."
  actAs: UUID
}

"Edit a Post — stages one ordinary-role Publish + payload record
 at the author's attachment pick carrying the Post's complete new
 content state;
 an omitted title, description, or gallery is a Post without one.
 Only the eligible author's edit is prepared. A tag or a citation
 is its own record rather than a field of this input — which is a
 statement about the records, not about the screen: the edit
 surface stages them beside the edit and seals the whole batch
 under one signature, one act count, all or none. A removed post
 takes no edit: the edit would become its newest version and put
 words back where they were removed, so it is refused
 BAD_INPUT at `id` — at prepare, and again at the pre-sign leg
 for an edit prepared while the removal ran. One edit per post and
 author is in flight (substrate.md §9), prepares arriving at the
 same instant included: an earlier edit the author has not signed
 is superseded — it expires, and its pre-signature answers
 STAGED_WRITE_EXPIRED — and a signed one refuses this edit
 BAD_INPUT at `id`."
input PreparePostEditInput {
  id: UUID!
  title: String
  description: String
  "The words half of the body, under the same exclusive-or a create
   carries."
  content: String
  attachments: [AttachmentInput!]
  "The self-mark the edit leaves standing — complete state like the
   body, so omitting it unmarks the post."
  sensitive: Boolean
  sensitiveReason: String
  "The author's stance pick riding the edit's own record — its
   attachment. Omitted is 0, the inert setting: an unadjusted edit
   moves no stance. A moved pick alone is a legal edit — a
   content-identical new version. pInterest stays census-fixed at 1
   for Publish, so it is no field."
  pDirected: Dimension
}

"Author a Comment — stages the Review (targeting whatever it
 responds to; the terminal leg mints the Comment) plus any Tag and
 Reference records."
input PrepareCommentInput {
  "The node the comment is on (a CommentTarget)."
  target: UUID!
  content: String!
  attachments: [AttachmentInput!]
  tags: [TagInput!]
  references: [ReferenceInput!]
  license: LicenseInput!
  "The author's own sensitive mark. A comment seals through the
   same seal a post does, so it carries the same switch."
  sensitive: Boolean
  sensitiveReason: String
  "Effort and enthusiasm, required: the UI pre-fills +0.1 on both."
  pDirected: Dimension!
  pInterest: Dimension!
  actAs: UUID
}

"Edit a Comment — the same complete-state edit a post's is, with the
 same refusals: a removed comment takes no edit, and one edit per
 comment and author is in flight (both BAD_INPUT at `id`)."
input PrepareCommentEditInput {
  id: UUID!
  content: String!
  attachments: [AttachmentInput!]
  "The self-mark the edit leaves standing, complete like the body."
  sensitive: Boolean
  sensitiveReason: String
}

"One standalone topic declaration on existing content — the gesture
 that adds a topic after creation, and, at (0, 0), the one that
 withdraws it. There is no un-tag mutation: withdrawal is a
 further Tag. Tags are never edit fields; changing a post's topics
 is its own priced act (post.md §3). Tagging is not restricted to
 the content's author — the read side separates the author's own
 declarations from third-party claims. A tag declares the author's
 in-flight tags of the same content and topic as dependencies, so
 an earlier one never lands after it."
input PrepareTagInput {
  "The content being tagged."
  target: UUID!
  name: String!
  "Required, as on TagInput. An un-tag signs both at 0."
  pDirected: Dimension!
  pInterest: Dimension!
}

"One standalone citation on existing content — the gesture that
 adds a quote, embed or mention after publishing, which post.md §3
 and comment.md §3 both promise (\"alongside the Publish or
 later\"). Citations are never edit fields: changing what a post
 cites is its own priced act. Citing is unconstrained by the
 artifact's ownership — anyone may hang a citation off anyone's
 content — and the read side is what separates the carrier
 author's own citations from third-party ones."
input PrepareReferenceInput {
  "The citing artifact — the post or comment the citation hangs
   off."
  artifact: UUID!
  "The cited node. An artifact cannot cite itself."
  target: UUID!
  "Effort `f`, the `pDirected` slot. Required, as on
   ReferenceInput."
  relevance: Dimension!
  "Enthusiasm `e`, the `pInterest` slot. Required, as on
   ReferenceInput."
  support: Dimension!
}

"Withdrawing one citation. Records are never deleted, and
 Reference withdrawal is netting of the author's bundle — not the Tag rule
 beside it, which is a newest-wins (0, 0) only because a
 tag's confidence cannot be netted. Both citation parameters are
 signed, so a withdrawal is the severance shape: the counter-records
 that net the viewer's (artifact, target) bundle to `(0, 0)`. Each
 is its own priced act, so the batch length is the gesture's cost
 — a citation revised upward several times needs more than one
 record to walk back, and quoting that count is why the batch is
 assembled server-side rather than left to a client that would
 author a single negating record and silently under-net.

 The count is knowable before the gesture: `ReferenceClaim.
 withdrawalCost` serves it on the read side, so a client asks for
 confirmation first and prepares only once the author has agreed —
 the same order every other multi-act gesture follows.

 A count read earlier can differ from the batch prepared here — the
 bundle may have moved in between (another device's act staging or
 landing). The prepared `writes` are the truth; a client whose shown
 count differs re-states it before signing. A bundle that netted to
 `(0, 0)` meanwhile refuses at `target`. Every counter-record
 declares the in-flight records it nets as dependencies, so the
 walk-back of a citation that never lands never lands either, and
 is collected with it.

 A citation whose target this instance cannot type is not
 addressable here: the mutation names its target by L2 id, and a
 claim serving only its L1 identifier has none to name. Clients
 exclude such citations from editing."
input PrepareReferenceWithdrawalInput {
  "The citing artifact the citation hangs off."
  artifact: UUID!
  "The cited node whose bundle is netted away."
  target: UUID!
}

Each profile text field answers to its own cap, Unicode scalar
values like every character cap on this surface, checked wherever
a field is present and non-empty — an omitted field or an
explicit clear runs no length check at all: **displayName** at
most 50 characters (`profile.displayNameChars`), **bio** at most
500 (`profile.bioChars`), **websiteUrl** at most 2048
(`profile.websiteUrlChars`) — wide enough for the URLs the field
actually carries. Each is refused field-level at its own path
(`["displayName"]`, `["bio"]`, `["websiteUrl"]`).

"Update the acting identity's profile — stages a parallel
 Registration: L1's own profile-update idiom, payload only, never
 identity (substrate.md §9). Covers the display fields and the
 witnessed payout address (a Liquid address — ledger.md). Omitted
 fields are untouched; an explicit null clears the field,
 displayName included — a profile with no name written is
 presented by its handle. For a Collective's profile, actAs routes
 through its governed edit flow. The handle is L2 account state,
 not profile payload — see changeHandle. One update per author is
 in flight, under the post edit's rule: an unsigned earlier update
 is superseded, and a signed one refuses this update BAD_INPUT at
 `input`."
input PrepareProfileUpdateInput {
  displayName: String
  bio: String
  avatarMediaId: UUID
  websiteUrl: String
  payoutAddress: String
  actAs: UUID
}

"Upload a single media asset. A pure L2 operation — the binary
 rides the GraphQL multipart request as an Upload; the asset's
 digest enters payload envelopes at prepare time. The upload
 carries bytes and nothing authored: descriptions (alt text) ride
 the prepare inputs' AttachmentInput, so a picture can upload the
 moment it is picked and be described any time before signing —
 nothing gates on the other. Layout hints (aspect ratio,
 duration) are derived server-side. A video's cover is not named
 here: like a description, it is a fact about a placement, authored
 on AttachmentInput at prepare."
input UploadMediaInput {
  file: Upload!
  "The parent the asset is headed for, whose cap a clip is sized,
   re-encoded and validated for."
  scale: MediaScale! = POST
}
"Only a video's cap differs between the two: a comment's is half a
 post's."
enum MediaScale { POST COMMENT }
type UploadMediaPayload { media: MediaAttachment! }

"A prepared content write: the staged handshake plus `node` — the
 L2 id the envelope binds to the minted node, and the id the
 content reads serve once the record lands. The client needs it to
 read its own write back; hydrating it through the record chain
 would be hostile. Null when userErrors is non-empty."
type PrepareContentPayload {
  node: UUID
  writes: [PreparedWrite!]
}

extend type Mutation {
  preparePost(input: PreparePostInput!): PrepareContentPayload!
  preparePostEdit(input: PreparePostEditInput!): PrepareContentPayload!
  prepareComment(input: PrepareCommentInput!): PrepareContentPayload!
  prepareTag(input: PrepareTagInput!): PreparePayload!
  prepareReference(input: PrepareReferenceInput!): PreparePayload!
  prepareReferenceWithdrawal(input: PrepareReferenceWithdrawalInput!): PreparePayload!
  prepareCommentEdit(input: PrepareCommentEditInput!): PrepareContentPayload!
  prepareProfileUpdate(input: PrepareProfileUpdateInput!): PreparePayload!
  uploadMedia(input: UploadMediaInput!): UploadMediaPayload!
}
```

**Describing a picture.** A description is a fact about the
placement, not about the asset, so it is authored on
`AttachmentInput` at prepare and never on the upload. Two
consequences the wizard is built on: a picture uploads the moment
it is picked, because nothing about the upload waits on a
description; and the same asset can read differently in two
parents, because each parent states its own.

Correcting a description is an **edit of the parent**, exactly as
correcting a typo in the body is. The manifest the act witnesses
carries the description, promotion writes it onto the version's
junction row, and a superseded version keeps the row it landed
with until it is removed — so `MediaAttachment.altText` resolves
per placement, from the referencing version's row, and a landed
record says what it said. The asset row holds no description at
all and is immutable after upload.

Blank is not a description: a description is trimmed, folded to
absent when it is empty, and capped at **1000 characters** —
refused field-level at `["attachments", "<i>", "altText"]`, at the
same prepare that would otherwise overrun `M_payload` with a
formation error naming only a byte count. Outside a placement
`altText` reads null: a fresh upload has nothing to describe yet,
and `PrepareProfileUpdateInput` authors no description for an
avatar.

**A video and its cover are two contents.** The cover is a picture
asset in its own right — uploaded by the client like any other, held
by the account that uploaded it, and never produced server-side. The
video does not contain it; a placement points at it, exactly as a
placement carries the description it was witnessed with.

That is what makes a cover **changeable at an edit**. The author
uploads a new picture and the edit's `AttachmentInput` names it, so
the attachment's cover pointer swaps when the edit is signed — a new
layer over the same clip, witnessed with the rest of the new version,
with the superseded version keeping the cover it landed with. The
video entity is never altered: its bytes, digest and asset row are
what they were, and a landed record still says what it said. Removing
the clip removes the placement, cover pointer and all; swapping the
clip itself is not an edit but a different body, and the wizard
offers it as removal rather than exchange.

**The author's own sensitive mark.** `sensitive` is the seal's
switch and `sensitiveReason` the line the sheet offers; both ride
the witnessed payload with the body they describe (guild keys
13–14, [data-model.md](data-model.md#the-payload-envelope)), so
the veil a reader is shown is the author's signed statement. Its
reach is fixed, not chosen: `description`, `content` and
`attachmentsStatus` read SENSITIVE together and `title` stays
NORMAL beside them, which is exactly the whole-body veil both
clients already draw. The node-level `moderationStatus` reads
SENSITIVE with them, and `sensitiveReason` serves the line. A
reason without the switch is a field-level `userError` on
`["sensitiveReason"]` rather than a silent drop; a blank reason is
no reason. Because a content act carries the complete content
state, an edit that omits the switch unmarks the content — there
is no withdrawal gesture.

**Two states, and the statuses are their OR.** The author's mark
and a moderator's verdict are independent, and neither side can
clear the other ([moderation.md](../instances/moderation.md)): an
author editing to "not sensitive" cannot lift a verdict, and a
verdict cleared to normal cannot lift the author's mark. Every
status field above reads the OR of the two.

`Post.sensitiveSelfMark` and `Comment.sensitiveSelfMark` expose
the **author's own mark alone** — not the veil. That is what an
edit switch binds to: it is the only one of the two an edit can
change, and a switch bound to the OR would show a moderated post
as self-marked and then claim to unmark something it cannot
touch. A reader draws the veil from the statuses; an author's
edit screen draws its switch from this.

A content edit input carries the whole content state, so its
optional text fields are two-valued: a value renders, omitted or
null renders as nothing. A profile update's fields ride
three-valued — omitted = untouched, explicit null = cleared, a
value = replaced. `isCover` applies to post galleries only;
comment galleries ignore it.

A media gallery on a create/edit input is the **full intended
gallery** for that write: the new current arrangement, referencing
assets already uploaded via `uploadMedia`. The envelope commits
the digests; the bytes stay in CoGra carriage, verifiable against
them ([substrate.md §7](../primitive/substrate.md#7-payload-carriage)).
Messages have no edit surface: Message bodies are not among the
declared updatable values
([substrate.md §9](../primitive/substrate.md#9-node-values-and-updates)).

**The body XOR.** A post's body is words or media, never both and
never neither. `content` is nullable and the rule is enforced
server-side, refusing with a field-level error on `["content"]` —
the same way every other cross-field rule is enforced, because
the API is the contract and a client is not where a rule lives.
A `oneOf` input object would encode the rule in the type system,
and it was checked first and rejected: Apollo Kotlin 4.4.3 marks
`@oneOf` experimental and enforces it only at runtime, so the
typing the feature exists to buy is exactly what it does not
deliver on one of the two codegen paths. On the read side,
`Post.content.value` is null on a media post. A comment keeps
the asymmetry — words plus optional media, because an answer is
words first — but its media obeys the same XOR the post's body
does: up to four pictures, or one video with its cover, never
both kinds.

**Upload and gallery limits.** Uploading mints no record and costs
no θ, so every control on it is an L2 policy limit rather than an
economic one — a gallery of ten photos and a bare text post cost
their author exactly the same single act, and the seal screen
says so.

- **Two stored formats: WebP and MP4.** Both sniffed from the
  bytes, never trusted from the declared content type. A still is
  refused if it does not decode — a file that does not decode is
  not an image whatever its header says — and a video is refused
  unless its video track is **H.264**, the codec every reader
  decodes. Its audio track, if it carries one, may be any codec
  the server's ffmpeg can decode — the ingest transcoder is the
  universal fallback for a client that could not produce AAC
  itself — and every stored video's audio is **AAC**, the pair
  the readers are promised: audio that did not already arrive AAC
  is re-encoded to it (below).
- **Video is served at one target, enforced before signing.**
  The target is the Android composer's: 1080 on the short side,
  H.264 at 4 Mbps scaled down so a long clip fits the upload cap,
  never below 1 Mbps, AAC at 128 kbps. Clients compress to it
  wherever they can; the server probes every upload and re-encodes
  what exceeds it. The probe that validates the upload decides:
  a clip whose short side is within 1080, whose container rate is
  within the target's video-plus-audio budget over the 0.92 cap
  headroom — the overshoot the composer's own plan allows for —
  whose sequence parameter set states 8-bit 4:2:0 standard dynamic
  range, and whose audio is already AAC, is stored as it arrived
  and is `READY` at once, which is every Android upload and every
  compressed web upload. Anything else is stored `PROCESSING` and
  re-encoded with ffmpeg (fast-start, no source metadata): audio is
  always re-encoded to AAC, and the video track is copied unchanged
  when it alone was already within target, or re-encoded to it
  otherwise. Only the rendition is kept, validated by the same
  pipeline an upload runs, and the original is discarded. The
  budget, the re-encode's rate and the rendition's validation all
  use the cap of the destination the upload names (below).
- **HDR is tone-mapped to SDR.** A clip whose SPS states a PQ
  (SMPTE ST 2084) or HLG (ARIB STD-B67) transfer is re-encoded
  through ffmpeg's `zscale` + `tonemap` recipe — linear light at a
  nominal white of 203 cd/m² (ITU-R BT.2408's HDR reference white),
  BT.2020 to BT.709 gamut, the `mobius` curve — into 8-bit 4:2:0
  BT.709, and the rendition states BT.709 in its own VUI. A server
  whose ffmpeg lacks the recipe fails an HDR upload with a
  `failureReason` rather than serving it untone-mapped.
- **Served bytes are witnessed bytes.** The envelope commits an
  asset's digest at prepare, so every change to an asset's bytes
  happens before prepare can see it: **prepare refuses an asset
  that is not `READY`**, at the field that named it —
  `["attachments", "<i>", "mediaId"]`, `coverMediaId`,
  `["avatarMediaId"]`. A client reads the state off the upload's
  own answer and polls `mediaAttachment(id)` until it leaves
  `PROCESSING`; a clip that cannot be made servable reads `FAILED`
  with a `failureReason`, and uploading the file again is a fresh
  attempt. An asset is never re-encoded once it is `READY` — its
  digest may already be witnessed.
- **An author's bytes are one asset, and reusing them never
  refuses.** An upload of bytes its author already holds is
  answered with that asset. A clip that arrives as different bytes
  but re-encodes to a rendition the author already holds — the
  same clip picked twice on a phone that re-encodes every pick —
  resolves to that asset once the re-encode finishes:
  `mediaAttachment` on the upload's id then reads the held asset,
  `READY`, under the upload's own id and with that upload's
  `uploadDigest`, and prepare accepts either id as that asset — the
  manifest witnessing the held asset's rendition beside the upload
  digest of the id named. An asset is reusable across its author's own parents, so
  attaching one that already sits in an earlier post is a second
  placement of it, never a refusal; only the same asset twice in
  one gallery is refused, at `["attachments", "<i>", "mediaId"]`.
- **Animation is a still.** An animated WebP is accepted as the
  picture it is, and **a still GIF converts on the device** — one
  image format reaches the server, and no picture encoder has to
  live in the upload path to make that true. **An animated GIF is refused
  on the device, with words.** Neither client platform has a
  documented way to encode animated WebP, so converting one would
  silently keep a single frame and drop what the author picked;
  refusing says so instead. Nothing about this reaches the server —
  an animated GIF never becomes an upload — but the refusal is part
  of the format contract the clients implement, so it is stated
  here with the rest of it.
- **10 MiB per picture, 100 MiB per video.** The video cap is
  parity with the body rather than with one picture: a post is ten
  pictures or one video, so ten stills at their cap and one video
  at its own are the same hundred megabytes. A video post reaches
  110 MiB with its cover, which is accepted for the friendlier
  round number. Both are refused with a field-level error on
  `["file"]`; the transport's own ceiling is twice the larger,
  because which cap applies is a fact about bytes it has not
  sniffed yet.
- **No duration cap.** A long, low-bitrate video is a legitimate
  thing to publish, and the byte cap already bounds what the store
  holds and what a reader downloads. `durationMs` is probed off
  the container and reported as a fact about the asset, never
  enforced as a limit on it.
- **A body is pictures or one video**, on a comment as on a post. A
  video is the whole body, its poster riding the placement rather
  than a second gallery entry, and an attachment list mixing the two
  is refused at `["attachments", "<i>", "mediaId"]`.
- **A comment's video is capped at 50 MiB**, half a post's, the same
  asymmetry its four pictures against a post's ten already carries;
  the cover rides the still cap either way. **An upload names its
  destination** — `scale: POST | COMMENT` on `uploadMedia` and
  `beginMediaUpload`, POST when omitted — and a clip is sized,
  judged within target, re-encoded and validated against that
  destination's cap. A picture's cap is the same at either, so
  `scale` changes nothing for a still. The parent applies its cap
  again when the attachment is planned, because an asset uploaded
  for a post can be attached to a comment, refusing at
  `["attachments", "<i>", "mediaId"]`.
- **A poster is the uploader's own still.** `coverMediaId` names
  an asset this account uploaded and still holds; a cover that is
  another account's, a video, removed, or absent is refused at
  `["attachments", "<i>", "coverMediaId"]`, as is a cover named on
  an attachment that is not a video.
- **A taken mark qualifies a video's cover.** `coverTaken: true`
  without a `coverMediaId`, or on an attachment that is not a
  video, is refused at `["attachments", "<i>", "coverTaken"]`.
- **A profile picture is the uploader's own still**, so an avatar
  answers to the picture cap and never the video one — the profile
  carries one image, picked and cropped circular 1:1, and no
  profile surface plays a clip. A video, another account's asset, a
  removed one, or an id naming nothing is refused at
  `["avatarMediaId"]`.
- **Ten pictures per post, four per comment — or, at either
  scale, one video with its cover**, checked whole before a single
  act is staged, each refusal naming the offender at
  `["attachments", "<i>", "mediaId"]`. The caps are what make the
  gallery a bounded fold list rather than a connection.
- **1000 characters per description**, refused at
  `["attachments", "<i>", "altText"]`. It multiplies with the
  count cap and the product is what has to fit inside `M_payload`,
  the descriptions riding the envelope with the digests.
- **Sixty uploads per account per hour**
  (`RATE_LIMIT_UPLOAD_PER_ACCOUNT`) — well above the widest
  gallery gesture, well below a script. An upload precedes any
  prepare, so θ gates nothing here and this limit is the only
  thing that does.
- **Metadata is stripped on the device, and checked here.** A phone
  photo carries GPS coordinates and a device serial, and a phone's
  video carries the same; reads are public and unauthenticated, so
  publishing one untouched would publish where its author lives.
  Clients strip before uploading and the server looks again rather
  than trusting that it happened: a picture's `EXIF` and `XMP `
  chunks and a video's `udta`, `meta` and `uuid` boxes are removed
  before the digest is computed, so the digest describes bytes that
  carry nothing identifying. A file that arrives clean is stored
  exactly as it arrived; one whose strip was faulty is **repaired
  rather than refused** — the author did nothing wrong. Neither
  repair re-encodes anything: media is copied through byte for
  byte, and a video's chunk offsets are corrected for what was
  removed ahead of them.

**Resuming a large upload.** `uploadMedia` sends a file in one
request, so one dropped connection costs the whole file — at the
video cap, a hundred megabytes lost to a server that was
unreachable for a second. A file above one part size is uploaded
in pieces instead, through the mechanism the object store already
speaks: S3 multipart upload, whose own guidance is to use it
"over a spotty network… to increase resiliency against network
errors by avoiding upload restarts", retrying only the interrupted
parts rather than the object.

- **Three steps.** `beginMediaUpload` opens a session and returns
  the cut the server dictated; each part rides its own
  `PUT /media/uploads/{uploadId}/parts/{partNumber}` carrying the
  raw bytes and the ordinary `Authorization: Bearer` header;
  `completeMediaUpload` assembles them and returns
  `UploadMediaPayload` — the very payload `uploadMedia` returns,
  so a client reads one answer shape for both paths.
- **The server dictates the cut**, because getting it wrong is
  only discovered at assembly: every part but the last must clear
  the 5 MiB floor S3 puts under a non-final part, so a client that
  guessed smaller would upload a whole file and have the
  completion refuse it. `partSizeBytes` is 8 MiB by default
  (`MEDIA_UPLOAD_PART_SIZE_BYTES`); every part but the last is
  **exactly** that, the last is what remains, and a part of any
  other size is refused. Parts are numbered from 1, S3's own
  convention.
- **Re-sending a part replaces it.** A part number names a
  position, not an attempt — so a client that never heard back
  about a part simply sends it again, and neither the store's bytes
  nor the server's part list can end up describing two attempts.
  Parts may be sent in any order and concurrently.
- **Completion is idempotent.** The blip can land on the
  completion too, so the session remembers the asset it produced
  and a second call is answered with that same asset rather than a
  refusal or a second object.
- **Caps are checked twice, and the declared size is not
  evidence.** `declaredBytes` and `kind` buy an early refusal at
  `["declaredBytes"]` and fix the part arithmetic; what the file
  *is* is decided by sniffing the assembled bytes, and the cap it
  answers to follows from that and from the session's `scale`,
  which the session keeps until completion. A still declared as a
  video is refused at completion by the still cap, so
  under-declaring buys no allowance.
- **One session costs one upload's rate limit**, consumed at
  `beginMediaUpload` and not per part — charging per part would
  price a large file out of an hourly rate limit sized for whole
  pictures.
- **A session expires after 24 hours**
  (`MEDIA_UPLOAD_SESSION_TTL_SECS`), the window an unreferenced
  asset already gets, and the sweep then aborts it and releases its
  parts. `abortMediaUpload` does the same at once, which a
  cancelled compose should call: until an upload is completed or
  aborted the store holds every part it was given and serves them
  to nobody.
- **Refusals report on `uploadId`.** The message is the one a
  single-shot upload gives on `["file"]`, but these inputs have no
  `file` field to name; a missing session, an expired one, and one
  belonging to another account are deliberately one `NOT_FOUND`
  answer, so a session id nobody owns reveals nothing. The part
  route answers in the same vocabulary over plain HTTP —
  `{ "code", "message", "field" }` with `400`, `401`, `403`, `404`
  and `500` carrying it.

Clients should switch at one part size: below 8 MiB a single-shot
`uploadMedia` is one round trip and resumability buys nothing,
while every video and any still near its cap belongs on this path.

```graphql
"Open a resumable upload. The same pure L2 operation uploadMedia
 is — no record, no θ — cut into pieces so a dropped connection
 costs one piece rather than the file."
input BeginMediaUploadInput {
  "How many bytes the client is about to send. It fixes the cut
   and buys an early refusal; it is never evidence about the
   bytes, and a part that does not match the cut is refused."
  declaredBytes: Int!
  "Which cap the early refusal uses. The sniff at completion
   decides what the file actually is."
  kind: MediaUploadKind!
  "The parent the upload is headed for, as on uploadMedia: the
   early refusal and the processing at completion use its cap."
  scale: MediaScale! = POST
}
enum MediaUploadKind { STILL VIDEO }
type MediaUploadSession {
  id: UUID!
  partSizeBytes: Int!
  partCount: Int!
  expiresAt: DateTime!
}
type BeginMediaUploadPayload { upload: MediaUploadSession! }

"Assemble a resumable upload into an asset. Safe to retry: a
 client whose connection dropped waiting for this reply calls it
 again and is handed the same asset."
input CompleteMediaUploadInput {
  uploadId: UUID!
}

"Give up on an upload and release its parts now rather than at
 expiry."
input AbortMediaUploadInput { uploadId: UUID! }
type AbortMediaUploadPayload { aborted: Boolean! }

extend type Mutation {
  beginMediaUpload(input: BeginMediaUploadInput!): BeginMediaUploadPayload!
  completeMediaUpload(input: CompleteMediaUploadInput!): UploadMediaPayload!
  abortMediaUpload(input: AbortMediaUploadInput!): AbortMediaUploadPayload!
}
```

**Media serving.** Bytes are served by the **media origin**, not
by the API: the store is its own service, so `MediaAttachment.url`
is absolute and minted per read from a configured base. Objects
carry `Cache-Control: public, max-age=31536000, immutable`, which
is safe because an asset's bytes are immutable after upload — a
description can change, but nothing the store serves does — and the
store
answers ranged requests natively. A removed object answers 404 —
the visible mark for a redaction rides
`MediaAttachment.status` and the client placeholder it drives,
never a failed fetch.

### Chats

The L1 flow ([chats.md](../instances/chats.md)): the founder's own
Participant mints the Chat; Join Request and Invitation are
proposals, never participation; membership materializes only from
the invitee's **own** Participant; Leave is unilateral and
unconditional. A kick is a passed `decision:disavow_member`
proposal followed by the executing chat authority's De-invite
citing the anchor — the fold recognizes only proposal-backed
De-invites.

```graphql
"Found a Chat — stages the founding Participant; the payload
 carries name, description, image digests, and the governance map."
input PrepareChatInput {
  name: String
  description: String
  imageMediaId: UUID
  "The governance map; defaults to the reference chat contract
   (chats.md §5) if omitted."
  governance: GovernanceInput
  actAs: UUID
}

"Post a message — stages the Send (the terminal leg mints the
 Message). For an encrypted message, `content` is the ciphertext,
 `epoch` names the chat-key epoch it is under, and every
 attachment's bytes are client-encrypted under that same epoch
 key before upload (chats.md §7); for plaintext, `epoch` is null.
 Membership is CoGra's read-side fold policy —
 prepare enforces it as L2 policy."
input PrepareChatMessageInput {
  chat: UUID!
  content: String!
  contentPrivacy: ContentPrivacy!
  epoch: Int
  attachments: [AttachmentInput!]
  references: [ReferenceInput!]
  license: LicenseInput!
  actAs: UUID
}

"Join a Chat — stages the actor's own Participant. Prepared
 directly for openly-admitting chats; for gated chats only when
 backed by an approved Join Request or a standing Invitation, per
 the chat's recognized-membership policy."
input PrepareChatJoinInput {
  chat: UUID!
  actAs: UUID
}

"Ask to join — stages a Join Request (a proposal, never
 participation; ignoring one requires no graph action)."
input PrepareChatJoinRequestInput {
  chat: UUID!
  "Optional message, carried as payload."
  message: String
  actAs: UUID
}

"Invite someone — stages an Invitation (Actor → Chat → invitee's
 Profile): a public, priced vouch that the invitee fits. The
 invitee joins by their own Participant. Census-bounded relevance
 parameter; the message rides the payload."
input PrepareChatInvitationInput {
  chat: UUID!
  invitee: UUID!
  message: String
  pDirected: Dimension!
  pInterest: Dimension!
  actAs: UUID
}

"Leave — stages the unilateral Leave record. A rage-quit is Leave
 plus a separate negative stance; sentiment never rides control
 records."
input PrepareChatLeaveInput {
  chat: UUID!
  actAs: UUID
}

"Execute a passed kick — stages the De-invite (Actor → Chat →
 member's Profile) with the authorizing proposal's anchor cited in
 the payload. Prepared only for the chat authority the per-chat
 contract designates, and only against a passed
 decision:disavow_member proposal; the membership fold ignores
 anything else."
input PrepareDeInviteInput {
  chat: UUID!
  member: UUID!
  "The authorizing proposal."
  proposal: UUID!
  actAs: UUID
}

extend type Mutation {
  prepareChat(input: PrepareChatInput!): PreparePayload!
  prepareChatMessage(input: PrepareChatMessageInput!): PreparePayload!
  prepareChatJoin(input: PrepareChatJoinInput!): PreparePayload!
  prepareChatJoinRequest(input: PrepareChatJoinRequestInput!): PreparePayload!
  prepareChatInvitation(input: PrepareChatInvitationInput!): PreparePayload!
  prepareChatLeave(input: PrepareChatLeaveInput!): PreparePayload!
  prepareDeInvite(input: PrepareDeInviteInput!): PreparePayload!
}
```

Chat metadata has no edit mutation: a chat revises by succession,
never in place — a passed ``decision:set:metadata`` proposal is
executed by the chat's system actor as one succession act whose
founding payload carries the new values
([chats.md §8](../instances/chats.md#8-chat-metadata-and-updates)).
The governance prepares above cover the deciding; the execution is
backend-authored.

Key epochs need no mutation: rotation is automatic on every
membership transition (derived from public records), and the one
governance-routed rotation — mid-epoch, e.g. after a device
compromise — is a `decision:rotate_key` proposal through
`prepareProposal`; on pass, members re-run the key update
off-graph ([chats.md §7](../instances/chats.md#7-encryption-as-the-privacy-mechanism)).
Role changes, message disavowal, and every other chat decision
ride the same proposal machinery under the chat's governance map.

### Collectives

Founding is a device-side ceremony: the creator's device generates
the Collective's key and address (custody starts creator-held —
[collectives.md §2](../instances/collectives.md#2-custody)), the
θ-debits are community-funded, and the prepare stages the batch —
the Collective's Registration (profile + social contract payload,
signed with the new collective key on the creator's device) and
the founder ↔ collective mutual Opinion pair (stance fabric, not
CoGra-join). Membership is the public payload fold
([collectives.md §5](../instances/collectives.md#5-membership--a-public-fold)):
member-side payload-marked `(0,0)` Opinions (join/leave) paired
with collective-side decision-backed recognition records; roles,
stakes, and weight overrides ride the collective-side payloads.

```graphql
"Found a Collective — stages its Registration and the founder ↔
 collective connectivity pair. The handle is reserved in the L2
 namespace at prepare."
input PrepareCollectiveInput {
  handle: String!
  "Optional, as on any profile — a Collective with none written is
   presented by its handle."
  displayName: String
  description: String
  avatarMediaId: UUID
  websiteUrl: String
  "The social contract, carried in the Registration payload."
  governance: GovernanceInput!
  "A Collective founding a sub-Collective acts through actAs."
  actAs: UUID
}

"Declare joining — stages the member-side payload-marked (0,0)
 Opinion toward the Collective's Profile. Membership stands only
 once the collective-side recognition agrees."
input PrepareCollectiveJoinInput {
  collective: UUID!
  actAs: UUID
}

"Declare leaving — the member-side leave payload; unilateral, the
 fold reads the newest member-side record."
input PrepareCollectiveLeaveInput {
  collective: UUID!
  actAs: UUID
}

"The collective-side half of the membership fold — stages the
 decision-backed acceptance or revocation payload toward the
 member's Profile, carrying roles, ownership stake, and weight
 override where the contract defines them. actAs is the Collective
 (a governance-act: default deny, and backed by a passed decision
 where the contract requires one)."
input PrepareCollectiveRecognitionInput {
  "The Collective acting (via actAs semantics — required here)."
  actAs: UUID!
  member: UUID!
  action: RecognitionAction!
  roles: [String!]
  ownershipPct: Float
  votingWeight: Float
  "The authorizing decision's proposal, where the contract
   requires one."
  proposal: UUID
}
enum RecognitionAction { ACCEPT REVOKE }

extend type Mutation {
  prepareCollective(input: PrepareCollectiveInput!): PreparePayload!
  prepareCollectiveJoin(input: PrepareCollectiveJoinInput!): PreparePayload!
  prepareCollectiveLeave(input: PrepareCollectiveLeaveInput!): PreparePayload!
  prepareCollectiveRecognition(input: PrepareCollectiveRecognitionInput!): PreparePayload!
}
```

Profile and contract changes route through the shared machinery:
`prepareProfileUpdate` with `actAs` for display fields (the
governed edit flow), `prepareProposal` for `decision:set:*` and
rule amendments under the contract's own amend gates. Collectives
are never invited to CoGra and have no inviter
([economics.md §7.3](../primitive/economics.md#73-the-inviter-reward)).

### Items and the marketplace

L1's settlement machinery, adopted wholesale
([items.md](../instances/items.md)): the genesis Owner mints the
Item; transfer is the Bid → Accept → Ratify thread (the Bid mints
the Offer node; Withdraw / Rescind cancel); title is `owner^(k)`,
consumed read-only — it moves at the epoch certificate, never at
the Ratify. Money is the one CoGra-side piece: the asking price is
an Item payload field (the edit fold), the offered price is a term
on the Bid payload, and payment settles rail-side through the
fixed-destination two-branch purchase covenant — locked before the
Bid lands, released against the epoch certificate in which the
settlement is recognized
([ledger.md](ledger.md#the-marketplace-rail)).

```graphql
"List a good — stages the genesis Owner (mints the Item; payload
 carries the display fields and digests). The attachment parameter
 is required, as every stance value is; the UI pre-fills the
 low-defaults policy value."
input PrepareItemInput {
  name: String!
  description: String
  attachments: [AttachmentInput!]
  tags: [TagInput!]
  "Citations declared at creation; same rules as on a Post. An Item
   is a passive node like any other, so it cites its source."
  references: [ReferenceInput!]
  license: LicenseInput!
  "CGT amount, rail-precision string; omitted = not offered for
   sale (items.md §6)."
  askingPrice: String
  pDirected: Dimension!
  actAs: UUID
}

"Edit an Item — stages one ordinary-role Owner + payload record at
 attachment 0. The eligible author is the current certified owner
 (owner^(k) as of the record's landing epoch); a superseded
 owner's edit is never prepared."
input PrepareItemEditInput {
  id: UUID!
  name: String
  description: String
  attachments: [AttachmentInput!]
  "Set or change the listing; empty string clears it."
  askingPrice: String
}

"Bid on an Item — stages the Bid (mints the Offer). The price is a
 payload term in CGT, a number the records pin and the rail
 settles — never money on the graph. Census-bounded urgency
 parameter."
input PrepareBidInput {
  item: UUID!
  "CGT amount, rail-precision string."
  price: String!
  "Rail-side escrow pointer; the purchase covenant is already
   locked there — a Bid is funded before it lands (fund-at-Bid,
   ledger.md)."
  escrow: String!
  pDirected: Dimension!
  pInterest: Dimension!
  actAs: UUID
}

"Accept a Bid (seller → buyer, settlement reference to it). Not binding
 alone — the buyer's Ratify commits."
input PrepareAcceptInput {
  offer: UUID!
  actAs: UUID
}

"Ratify (buyer → seller) — the commit. Title moves at the epoch
 certificate; the escrowed payment releases against that same
 certificate."
input PrepareRatifyInput {
  offer: UUID!
  actAs: UUID
}

"Withdraw a Bid (buyer cancel) — a control record. The offer dies
 instantly on L1; the escrow refund follows on the platform's next
 attestation sweep."
input PrepareWithdrawInput {
  offer: UUID!
  actAs: UUID
}

"Rescind an Accept before the commit (seller cancel) — a control
 record."
input PrepareRescindInput {
  offer: UUID!
  actAs: UUID
}

extend type Mutation {
  prepareItem(input: PrepareItemInput!): PreparePayload!
  prepareItemEdit(input: PrepareItemEditInput!): PreparePayload!
  prepareBid(input: PrepareBidInput!): PreparePayload!
  prepareAccept(input: PrepareAcceptInput!): PreparePayload!
  prepareRatify(input: PrepareRatifyInput!): PreparePayload!
  prepareWithdraw(input: PrepareWithdrawInput!): PreparePayload!
  prepareRescind(input: PrepareRescindInput!): PreparePayload!
}
```

For a Collective, settlement signatures (Accept / Ratify) are
governance-acts: default deny, routed through the contract
(``decision:transfer:Item``) so the cascade performs the gesture
only after the internal vote passes.

### Tipping

A tip is a rail transfer plus a public stance
([ledger.md](ledger.md#tipping)). The client reads the target
author's `payoutAddress`, sends the explicit Liquid transfer from
the device-held rail key, then prepares the stance — an Opinion
toward the tipped node whose payload carries the transaction
pointer. The backend validates the target class and checks the
transfer's destination against the author's witnessed payout
address; a target whose author has published no payout address is
not tippable — an expected outcome, not a fault, and the UI's cue
to prompt the recipient.

```graphql
"Tip a node's author — stages the tipper's Opinion toward the
 target, payload carrying the rail-transaction pointer (a pointer,
 never an amount). Valid targets: any authored passive node except
 Chats and Items — Profiles included (the direct person tip), chat
 Messages included (existence and membership are already public
 structure; the body stays ciphertext). Stance parameters are
 required, as every stance value is; the UI pre-fills the
 low-defaults policy value."
input PrepareTipInput {
  target: UUID!
  "Pointer to the executed Liquid transfer; its destination must
   match the target author's witnessed payout address in force."
  txPointer: String!
  pDirected: Dimension!
  pInterest: Dimension!
  actAs: UUID
}

extend type Mutation {
  prepareTip(input: PrepareTipInput!): PreparePayload!
}
```

### Governance and moderation

Every governance gesture is the anchor pattern (see the Proposal
type): these prepares stage the anchor batch; ballots are their
own gesture. Reporting **is** proposing — a report stages a
moderation proposal whose anchor payload carries the reporter's
justification and whose `(0,0)` Reference names the subject; there
is no separate reports store
([moderation.md](../instances/moderation.md)). Verdict
materialization (The Moderator's Tag), role materialization (The
Publisher's Tag), and finalization are the system actors' own
records, never client mutations.

```graphql
"The generic proposal — stages the Content anchor (terms payload)
 and the (0,0) Reference to the subject. The scope and its rules
 follow from the subject and actionKey (Network / chat /
 collective); the anchor's landing epoch is the rule-snapshot
 ruler. Follow with prepareBallot for the author's explicit +1."
input PrepareProposalInput {
  "The proposal's subject node."
  subject: UUID!
  "The governance instance — \"decision:<operation>[:<role>]\" per
   the scope's contract."
  actionKey: String!
  proposedValue: String!
  "Shape discriminator — \"scalar:*\", \"rule\", or
   \"composite:<action_key>\" (proposal.md)."
  valueKind: String!
  actAs: UUID
}

"A ballot — stages the payload-marked ballot Opinion toward the
 proposal's anchor: public, permanent, priced, epoch-quantized.
 Recasting is a new ballot record; the tally reads each author's
 newest. Accepted only while the proposal is OPEN as of the
 current tally fold."
input PrepareBallotInput {
  proposal: UUID!
  "The stance: POSITIVE or NEGATIVE (ZERO is not a ballot)."
  direction: Sign!
  actAs: UUID
}

"Report content — a moderation-classification proposal.
 SENSITIVE and ILLEGAL classify; NORMAL is valid only against a
 standing SENSITIVE classification — an illegal redaction is
 terminal (moderation.md). The justification rides the anchor
 payload."
input PrepareReportInput {
  target: UUID!
  status: ModerationStatus!
  justification: String!
}

"Propose a network-role change (moderator promotion / demotion) —
 a Network-scope proposal; on pass The Publisher materializes the
 role Tag."
input PrepareModeratorRoleChangeInput {
  user: UUID!
  role: NetworkRole!
}

"Amend one governed network parameter — a Network-scope proposal
 targeting the charter schedule; the catalog and buckets are
 network.md's. On pass the finalization payload extends the
 schedule and the operational carrier follows."
input PrepareParameterChangeInput {
  "The catalog key (network.md)."
  parameter: String!
  "The value, serialized per the parameter's kind."
  value: String!
}

"Bump the platform guidelines to a new version and content hash —
 a Network-scope proposal (platform-guidelines.md)."
input PrepareGuidelinesChangeInput {
  version: Int!
  "SHA-256 of the canonical guidelines document (64 hex chars)."
  hash: String!
}

extend type Mutation {
  prepareProposal(input: PrepareProposalInput!): PreparePayload!
  prepareBallot(input: PrepareBallotInput!): PreparePayload!
  prepareReport(input: PrepareReportInput!): PreparePayload!
  prepareModeratorRoleChange(input: PrepareModeratorRoleChangeInput!): PreparePayload!
  prepareParameterChange(input: PrepareParameterChangeInput!): PreparePayload!
  prepareGuidelinesChange(input: PrepareGuidelinesChangeInput!): PreparePayload!
}
```

### Campaigns

The advertiser's gestures around the campaign anchor
([economics.md §3](../primitive/economics.md#3-the-campaign-record)).
The deposit is escrowed on the rail **before** creation — the
anchor payload carries the pointer, and amounts are read through
it, never asserted. Anchors and target are immutable (they are the
campaign's identity); a different targeting is a different
campaign.

```graphql
"Open a campaign — stages the anchor Content (terms payload) and
 its (0,0) References to each named anchor and the target."
input PrepareCampaignInput {
  "The named anchor set — passive nodes (Profiles, Types)."
  anchors: [UUID!]!
  target: UUID!
  "Rail-side escrow pointer; the deposit is already locked there."
  escrow: String!
  "Campaign window, epoch indices."
  startEpoch: Int!
  endEpoch: Int!
  "Strictly positive — the auto-settlement formula divides by it."
  declaredGoal: Float!
  "χ_c ≥ χ; defaults to the network dust floor."
  supportFloor: Float
  "The advertiser; a Collective advertises through actAs."
  actAs: UUID
}

"Adjust an OPEN campaign — stages the (0,0) Opinion whose payload
 carries the changed terms (newest per term wins). Mutable:
 endEpoch (free extension — the anti-bot lever), declaredGoal,
 supportFloor, and the deposit — top-up only, via a fresh escrow
 pointer; never lowered."
input PrepareCampaignAdjustmentInput {
  campaign: UUID!
  endEpoch: Int
  declaredGoal: Float
  supportFloor: Float
  "Escrow pointer covering the topped-up deposit."
  escrowTopUp: String
}

"Settle a campaign discretionarily — stages the advertiser's
 settlement payload Opinion. The advertiser names the attribution
 epoch t* within the window; the backend computes the split from
 epoch t*'s public state (the payload pins settled_P,
 achieved_gain, t*, the shares in force, and the Merkle root, so
 anyone can recompute the tree). Auto-settlement needs no
 mutation — The Publisher authors it when the condition fires.
 The rail then pushes the payouts (ledger.md)."
input PrepareSettlementInput {
  campaign: UUID!
  "The attribution epoch, within the campaign window."
  tStar: Int!
  actAs: UUID
}

extend type Mutation {
  prepareCampaign(input: PrepareCampaignInput!): PreparePayload!
  prepareCampaignAdjustment(input: PrepareCampaignAdjustmentInput!): PreparePayload!
  prepareSettlement(input: PrepareSettlementInput!): PreparePayload!
}
```

### Auth and accounts

The flows are specified in [auth.md](auth.md); this surface
consumes them. Every member arrives through the staged-applicant
flow: a link stages, the inviter's approval is the priced act, the
joiner's own signature grounds the actor
([invitations.md §4](../primitive/invitations.md#4-invite-links-staged-applicants-explicit-approval)).
The genesis member is seeded by the bootstrap around the L1
genesis sequence and never passes through these mutations
([network.md §2](../primitive/network.md#2-creation),
[architecture.md "Genesis bootstrap"](architecture.md#genesis-bootstrap))
— which also seeds the instance's **first** invite link, since
`createInviteLink` requires an authenticated issuer and no account
exists before the genesis member.

Registration creates a real account in the **applicant** state
and returns an ordinary session (`register`); every later step
is session-authorized — there is no applicant token, no parallel
auth surface. The key ceremony is a logged-in step: the device
generates the signing key and address locally and attaches
the public halves (`attachActorKey`) — approval funds a burn to
that address, so the attach is one of the two approvability
proofs (the verified email is the other), and the attached key
is replaceable until the address is funded
([auth.md "Application"](auth.md#application-the-applicant-state)).
Progress is `me`-driven — `User.accountState`,
`User.emailVerified`, `User.application` — and the staged
Registration rides the ordinary staged-write surface: once
approval stages it, the device signs with `submitProposals` /
`approveActs` like any other write. Landing flips the account to
`member` once its own Registration and the first vouch-Opinion on
any of its paths have both confirmed in the mirror — the first to
land, by the key of record, completes the ceremony and closes the other
paths; a vouch that never lands lapses and its path waits again.
Nothing moves, nothing is claimed. Reciprocation — the joiner's own
Opinion toward the Profile of the member who vouched them in,
completing the mutual
pair — is an ordinary graph act after landing (`prepareStance`),
prompted at first login; auth's involvement ends at landing. The
prompt shows when `invitedBy` is set, `hasReciprocated` is false,
and `vouchBackDismissed` is false; `dismissVouchBack` puts it away
for good, as account state.

The same funnel runs the other way from an applicant-held
capability: a member who follows someone's **ask link** sees who is
asking (`askLinkCheck`) and stages them into their own queue
(`stageApplicant`), from where approval is the ordinary path
([auth.md "The ask link"](auth.md#the-ask-link-applicant-side)).

Answering an ask (VouchAsk's Set, or its press-and-hold at the
modest positive +0.10 / +0.10) is `stageApplicant`, then — when the
returned application is approvable (`emailVerified` and
`keyAttached`) — `approveApplicants` with the chosen values, and
the device signs the returned Opinion records. When it is not yet
approvable, only `stageApplicant` runs: nothing is approved,
signed or spent, and the client keeps the chosen values on the
device as a kept approval. The kept approval signs later through
the ordinary `approveApplicants`, once the application reads
approvable. Closing the row is the ordinary `rejectApplication`
and drops the kept values. A key held elsewhere composes the same
way: `stageApplicant`, values kept on the device until the key is
back.

A "don't remember me" account's custody on a shared device is held
under a **device lock** ([auth.md "Device lock"](auth.md#device-lock)):
the server mints a secret per device slot (`issueDeviceLock`),
releases it only behind the account's current password
(`releaseDeviceLock`), and forgets it on request
(`discardDeviceLock`). The device does the locking; the server
never sees what the secret protects.

```graphql
"Register through an invite link. Creates the account — the
 actor row (no key yet) and its credentials, in the applicant
 state — records the application against the link, the account's
 acceptance of the Terms version in force and that the age check
 passed, sends the verification email, and returns an ordinary
 session. Pure L2:
 nothing touches L1 (auth.md §Application)."
input RegisterInput {
  inviteLink: UUID!
  handle: String!
  email: String!
  password: String!
  deviceLabel: String
  "The applicant's date of birth, `YYYY-MM-DD`. Every registration must
   carry it: without it, or with a date that does not exist, the answer
   is BAD_INPUT at `dateOfBirth`. It is checked and forgotten, never
   stored (auth.md \"The age check\")."
  dateOfBirth: String
}
"On refusal, userErrors carries one of INVITE_UNUSABLE,
 HANDLE_TAKEN, EMAIL_IN_USE, WEAK_PASSWORD, UNDERAGE, or BAD_INPUT
 at the field it names — all surfaced at the form, before any later
 step."
type RegisterPayload {
  auth: AuthSession
  "When the account expires unless its email is verified (7 days,
   auth.md \"Expiry\")."
  expiresAt: DateTime
}

input VerifyEmailInput { verificationToken: String! }
"ok is false with a VERIFICATION_TOKEN_INVALID userError when the
 token is invalid or the account expired — a link used, replaced or
 past its time, never saying which. On the unverified carve-out
 (auth.md \"The unverified carve-out\") the token is the pending
 change's link: it applies the new address and verifies in one step,
 and success lands the ordinary Verified landing. A carve-out address
 another account took meanwhile answers EMAIL_IN_USE, ok false, and
 nothing moves."
type VerifyEmailPayload { ok: Boolean! }

"email is the account's current address. While an unverified
 carve-out change is pending, the account's verification link lives
 at the change's new address: the resend rotates that link and mails
 the new address, and the replaced address's link stays dead."
input ResendVerificationEmailInput { email: String! }
"Always succeeds, to avoid revealing whether an account exists."
type ResendVerificationEmailPayload { ok: Boolean! }

"Attach the device-minted actor identity to the viewer's account
 — the key ceremony's server half (auth.md §Application).
 Replaceable until the address is funded; FORBIDDEN once the
 admission burn has bound it. An address binds at most one
 account: a key already bound to a different account refuses with
 an ACTOR_KEY_IN_USE userError."
input AttachActorKeyInput {
  "The device-generated actor public key (the key never leaves the
   device; this is its public half)."
  actorPubkey: String!
  "The device-generated address — the address approval funds."
  realizationAddress: String!
}
type AttachActorKeyPayload { user: User }

"Take up an ask link: stage its applicant as an application in the
 caller's own approval queue — the ask direction's answer to
 register, and a deliberate call rather than a side effect of
 opening the link (auth.md \"The ask link\"). The account already
 exists, so this writes only the queue entry; approving it is the
 ordinary approveApplicants act, with the stance values chosen
 there, and the entry waits with no timer (auth.md \"Expiry\").
 ASK_LINK_UNUSABLE when the id is unknown, the applicant's account
 deletion has executed, the applicant has
 already landed, or an application of theirs already waits in the
 caller's own queue — or sits there approved, the caller's vouch
 still in flight; a live application in another member's queue
 never refuses (several members may be asked at once). The client
 names the case by re-reading askLinkCheck, whose reason carries
 it."
input StageApplicantInput {
  askLink: UUID!
  "Act as this Collective; null = the viewer stages."
  actAs: UUID
}
type StageApplicantPayload { application: Application }

"Approve staged applicants — the inviter's deliberate, priced act:
 per applicant or in batch, each carrying the stance values the
 inviter picks for it. Runs the admission sequence backend-side —
 the funding burn, then the staged Registration — inside the
 approval, guarded so a retried or concurrent approval, on any
 path, can never double-fund: the burn is requested once per
 address and settles asynchronously, and the Registration's relay
 waits for it. Landing waits on the Registration and the first
 vouch-Opinion to confirm, on any path; a vouch that never lands
 lapses, the path waits again, and any member may vouch anew — no
 second burn. An application whose applicant already landed
 refuses with BAD_INPUT, and so does one whose applicant's account
 deletion has executed (`no longer approvable`): it is refused
 before anything is charged, funded or staged, and re-checked under
 the account lock the deletion's execution takes, so the two
 serialize.
 An entry that funds a fresh address spends the inviter's admission
 funding rate limit, priced with the batch: a batch it cannot carry is
 refused whole with WRITE_RULE_FAILED before anything is burned.
 Returns the inviter's own Opinion records to sign — the vouch is
 the inviter's signature, not a server write. Approval requires an
 approvable application — email verified and key attached; an
 already-approved, rejected, or foreign-queue application refuses
 with BAD_INPUT pinned to its entry."
input ApproveApplicantsInput {
  approvals: [ApplicationApprovalInput!]!
}
input ApplicationApprovalInput {
  application: UUID!
  "The inviter's stance toward the joiner, chosen here — approval
   is where the values are picked and where they commit."
  pDirected: Dimension!
  pInterest: Dimension!
}

"Close a staged application without approving it — the approver's
 own gesture, never a side effect of revoking the link the
 applicant arrived through (auth.md \"Rejection\"). It closes this
 queue entry, not the person: the row is marked rejected, the
 account keeps its login, its reads and its attached key, and a
 member taking up the account's ask link opens it again. Nothing
 is deleted, and deletion is never the way out of a
 rejection. Writes the applicant an APPLICATION_REJECTED
 notification, since a refusal they could only infer from a status
 field going quiet would leave them waiting on a queue they have
 left. One person at a time — a decision about someone, which
 reaches them, so the client owns the explicit confirmation;
 closing a whole invite link's waiting queue in one gesture is
 rejectLinkApplications. An already-approved, already-rejected, or
 foreign-queue application refuses with a BAD_INPUT userError
 pinned to `application`; an unknown and a foreign application
 read alike."
input RejectApplicationInput { application: UUID! }
"The application in its closed state."
type RejectApplicationPayload { application: Application }

"Close every application waiting in the viewer's queue through one
 invite link (auth.md \"Rejection\"). Grouped by link because that
 is the shape a flood has: a link handed around stages applicants
 nobody vouched for, and a queue of hundreds is not one anybody
 closes one row at a time. Each entry closes as an ordinary
 rejection — marked rejected, the account keeping its login, its
 reads and its attached key, nothing deleted — and each applicant
 gets their own APPLICATION_REJECTED notification, since the act
 reaches each of them separately. Someone swept up by mistake
 comes back the ordinary way: a member taking up their ask link
 stages a new application (stageApplicant), and the second look
 is the ask link's whole purpose. Scoped to what is waiting —
 applications already approved or rejected are passed over
 rather than refusing the call, because a queue that moves
 under a flood must not defeat the sweep. A revoked link still
 sweeps: revocation stops new staging and leaves the queue
 standing. The client owns the explicit confirmation, which names
 how many applications the sweep closes."
input RejectLinkApplicationsInput { inviteLink: UUID! }
"An unknown or foreign link refuses with a NOT_FOUND userError,
 the same expected outcome revokeInviteLink names; a link with
 nothing waiting succeeds with a zero count."
type RejectLinkApplicationsPayload {
  "How many applications the sweep closed."
  rejectedCount: Int
  "The link, for re-reading its share of the queue."
  inviteLink: InviteLink
}

input LogInInput {
  email: String!
  password: String!
  deviceLabel: String
}

input RefreshSessionInput {
  refreshToken: String!
}

"A fresh access + refresh token pair, the issuing session, and the
 viewer it authenticates — the success result shared by register,
 logIn, and refreshSession. session and user resolve lazily and
 are null only when the row vanished between minting and
 resolution."
type AuthSession {
  accessToken: String!
  refreshToken: String!
  session: Session
  user: User
}

"A session from credentials; auth is null with an INVALID_CREDENTIALS
 userError when the email / password pair did not match. A login
 backoff refuses at the transport with RATE_LIMITED and serves no
 retry-after figure."
type LogInPayload {
  auth: AuthSession
  "The pending refresh-token-reuse security event (auth.md 'Reuse
   detection'), delivered exactly once: the detection time on the
   first successful login after a reuse-detected revocation, null
   otherwise and on every refusal."
  reuseDetectedAt: DateTime
}

"A rotated session; auth is null with a REFRESH_TOKEN_INVALID userError
 when the refresh token is invalid, expired, or was already rotated
 (reuse) — a reuse-detected token also revokes every session (auth.md)."
type RefreshPayload { auth: AuthSession }

input RevokeSessionInput {
  "The session to revoke; the current one if omitted."
  session: UUID
}
type RevokeSessionPayload {
  "The revoked session, in its terminal state."
  session: Session
}
type RevokeSessionsPayload {
  revokedCount: Int
}

input RequestPasswordResetInput { email: String! }
"Always succeeds, to avoid revealing whether an account exists."
type RequestPasswordResetPayload { ok: Boolean! }

input ConfirmPasswordResetInput {
  resetToken: String!
  newPassword: String!
}
"An invalid, expired, or already-used reset token is a
 RESET_TOKEN_INVALID userError pinned to resetToken; a weak
 newPassword is WEAK_PASSWORD."
type ConfirmPasswordResetPayload { ok: Boolean }

"Change the password while authenticated. Re-verifies currentPassword,
 breach-checks newPassword, and revokes the account's other sessions.
 A wrong currentPassword is INVALID_CREDENTIALS at
 [\"currentPassword\"] and counts toward the account's
 re-authentication backoff (auth.md \"Rate limiting\"), shared with
 every verb that re-proves the password inside a session; while it
 is serving a delay the call answers a transport-tier RATE_LIMITED
 before the password is checked."
input ChangePasswordInput {
  currentPassword: String!
  newPassword: String!
}
type ChangePasswordPayload { ok: Boolean }

"Begin an email change (auth.md \"Email change\"). Re-authenticates
 with currentPassword: a wrong one is INVALID_CREDENTIALS at
 [\"currentPassword\"] and nothing is mailed — the caller is already
 signed in, so the refusal leaks nothing. A malformed newEmail is
 BAD_INPUT at [\"newEmail\"]. A newEmail already registered to another
 account reads exactly like success. One change per account: a new
 request supersedes a pending one, whose secrets die and whose link
 then answers EMAIL_CHANGE_CANCELED.
 A verified account gets the two-sided proof: a 6-digit single-use
 numeric code to the current address and a link to newEmail. An
 unverified account (auth.md \"The unverified carve-out\") gets no
 code: newEmail receives the account's verification link, the
 replaced address's verification link dies, and opening the new one
 (verifyEmail) applies the address and verifies in one step; the
 7-day reap window does not restart.
 Requests spend a per-account mail rate limit; a spent one answers a
 transport-tier RATE_LIMITED and nothing is mailed or recorded. The
 rate limit is per account and says nothing about newEmail, so it leaks
 nothing. The password re-proof spends the re-authentication backoff
 changePassword shares, refused the same way."
input RequestEmailChangeInput {
  newEmail: String!
  currentPassword: String!
}
"The change just opened."
type RequestEmailChangePayload { pendingEmailChange: PendingEmailChange }

"An email change awaiting its proofs (auth.md \"Email change\")."
type PendingEmailChange {
  newEmail: String!
  "Whether this change needs the current-address code at all —
   false on the unverified carve-out, where the new address's link
   is the whole proof."
  requiresCode: Boolean!
  "The current-address code has been confirmed (always false when
   requiresCode is false)."
  codeConfirmed: Boolean!
  "The new address's link has been opened."
  linkConfirmed: Boolean!
  expiresAt: DateTime!
}

"Complete an email change. `code` is either side's proof — the
 code mailed to the current (original) address, or the token from
 newEmail's link; either may arrive first. The change applies only
 once both sides have been confirmed.
 A token answers by its owner first: another account's token is
 EMAIL_CHANGE_OTHER_ACCOUNT, is not consumed, and never reveals its
 change's state — holding the 256-bit token is the proof, so naming
 the mismatch leaks nothing. The viewer's own token answers by what
 ended its change (a change ends once): applied →
 EMAIL_CHANGE_ALREADY_APPLIED, canceled → EMAIL_CHANGE_CANCELED,
 ran out → EMAIL_CHANGE_EXPIRED; nothing moves, and the client
 reads the account's current email for the landing.
 A wrong code is VERIFICATION_TOKEN_INVALID at [\"code\"]. The fifth
 wrong code disables the code and already answers
 EMAIL_CHANGE_CODE_DISABLED at [\"code\"]; every later code, the
 right one included, answers the same until resendEmailChange mints
 a fresh one. The change stays live and its link side is
 unaffected. A code against a change that ran out is
 EMAIL_CHANGE_EXPIRED.
 A fully proven change whose newEmail another account took meanwhile
 answers EMAIL_IN_USE and stays live through its window, so a retry
 still learns the reason, or applies once the address frees."
input ConfirmEmailChangeInput {
  code: String!
}
"user carries email and pendingEmailChange, so the client reads which
 side remains."
type ConfirmEmailChangePayload { user: User }

"Re-mail the pending change's owed side(s) with fresh secrets
 (ChangeEmailConfirm's Resend): both while both wait; only the code
 (to the current address) once the link's side is confirmed; only
 the link (to the new address) once the code's side is confirmed.
 A confirmed side is never reset. A fresh code re-arms the wrong-try
 count. Spends the account's mail rate limit like a request — a
 transport-tier RATE_LIMITED when spent, nothing sent. Refused with a
 NOT_FOUND userError when no change is pending."
type ResendEmailChangePayload { pendingEmailChange: PendingEmailChange }

"Call off the pending change; both secrets die; the address stays.
 The change is kept, so its link opened later answers
 EMAIL_CHANGE_CANCELED. With nothing pending there is nothing to call
 off, and the call answers the unchanged account."
type CancelEmailChangePayload { user: User }

"Change the viewer's handle — L2 account state (the mention
 namespace), not graph or profile payload. Subject to the global
 handle rules: 3–30 chars of [a-z0-9_], case-folded, one namespace
 across kinds; the charset keeps the redacted-user-{uuid} sentinel
 unreachable (auth.md)."
input ChangeHandleInput { handle: String! }
type ChangeHandlePayload { user: User }

"Dismiss the vouch-back prompt for good (account state; idempotent).
 FORBIDDEN for an account with no landed application — an applicant
 or a genesis actor: no prompt is ever shown to it, and before
 landing there is no row to keep the dismissal on."
type DismissVouchBackPayload { user: User }

"Issue the challenge an upload must spend (auth.md \"Key
 recovery\"). Server-chosen, 32 bytes, live five minutes, one per
 account, spent on use — a client-chosen nonce would let a
 captured upload be replayed verbatim. FORBIDDEN with no actor
 key attached; asking again discards the previous one."
type KeyBackupChallengePayload {
  "The challenge to sign (base64); null with a refusal."
  challenge: String
  expiresAt: DateTime
}

"Upload (or replace) the client-encrypted key-backup blob —
 ciphertext under the device-generated recovery code; the server
 stores what it cannot decrypt (auth.md \"Key recovery\"). One
 blob per account; blobs over 4 KiB refuse as BAD_INPUT.
 Retrieval is the User.keyBackup field: login + code is the
 recovery.

 Authorized by the actor key, not the session: the signature is
 over the challenge bound to these exact blob bytes, verified
 against the account's attached public key. A bad proof is
 SIGNATURE_INVALID and does not spend the challenge; an unknown,
 expired, or already-spent one is CHALLENGE_EXPIRED. Replacing an
 existing blob mails a notice."
input UploadKeyBackupInput {
  blob: String!
  "The challenge this upload spends, from createKeyBackupChallenge."
  challenge: String!
  "The actor key's signature over the challenge and these blob bytes."
  signature: String!
}
type UploadKeyBackupPayload { ok: Boolean }

"Issue a time-gated invite link. It carries no stance values —
 the inviter picks those at approval, the priced act. expiresAt
 must lie in the future and has no floor: it bounds registration
 through the link and nothing else, so an account registered
 through it keeps its full 7-day verification window and its
 application waits with no timer (auth.md \"Expiry\")."
input CreateInviteLinkInput {
  expiresAt: DateTime!
  "One applicant slot when true; many applicants otherwise.
   Defaults to single-use."
  singleUse: Boolean
  "Act as this Collective; null = the viewer issues."
  actAs: UUID
}
type CreateInviteLinkPayload {
  "The link — its id is the shareable capability."
  inviteLink: InviteLink
}

"Stop a link from staging anyone new. Applications already staged
 through it stay approvable — closing one is rejectApplication and
 closing them all is rejectLinkApplications (auth.md
 \"Invite-link generation\")."
input RevokeInviteLinkInput { inviteLink: UUID! }
"An unknown, foreign, or already-revoked link refuses with a
 NOT_FOUND userError — the userError tier rather than the transport
 tier, because a stale share sheet makes it an expected outcome,
 not a client bug."
type RevokeInviteLinkPayload { inviteLink: InviteLink }

"The anonymous pre-registration view of an invite link (the
 `inviteLinkCheck` query) — enough to gate the registration form
 on a usable capability, and to show who is vouching. Holding the
 id is holding the link."
type InviteLinkCheck {
  "Whether the link can stage a new applicant now — live,
   unexpired, unrevoked, and (single-use) its one slot free."
  usable: Boolean!
  "The issuing actor's handle."
  inviterHandle: String!
  "The issuing actor as a public profile — the face and the name the
   registration form stands under (Join); its handle is
   inviterHandle's value. Nullable as every actor reference is
   (Application.approver)."
  inviter: Actor
  expiresAt: DateTime!
}

"The anonymous pre-stage view of an ask link (the `askLinkCheck`
 query) — who is asking, and whether they can be taken up right
 now. Holding the id is holding the link."
type AskLinkCheck {
  "Whether the link can stage its applicant for this caller now —
   the account is still an applicant and, for an authenticated
   caller, has no application already waiting in the caller's own
   queue, or approved there with the caller's vouch still in flight
   (auth.md \"The ask link\"). A live application in another
   member's queue never blocks it. An ask link itself never
   expires."
  usable: Boolean!
  "The asking account's handle. The profile door for LANDED
   resolves by it."
  applicantHandle: String!
  "Why the link cannot stage right now; null when usable. The
   asker reading their own link needs no value — the client
   compares against its own User.askLink."
  reason: AskLinkUnusableReason
}

"Why an ask link stages nobody for this caller right now (auth.md
 \"The ask link\"). LANDED: the account is a member — the profile
 door replaces the ask. WAITING_ON_VIEWER: an application of the
 account already waits in the authenticated caller's own queue, or
 sits there approved with the caller's vouch still in flight — the
 client opens that row. WAITING_ON_VIEWER is viewer-relative; an
 anonymous call never reads it."
enum AskLinkUnusableReason { LANDED WAITING_ON_VIEWER }

"The anonymous view of an email change's new-address link (the
 `emailChangeLinkCheck` query). Holding the token is holding the link."
type EmailChangeLinkCheck {
  "The address this link confirms — the inbox the link was mailed to."
  newEmail: String!
  "Where the link's change stands, by what ended it if anything did —
   the confirm's own end-state codes (EMAIL_CHANGE_ALREADY_APPLIED /
   _CANCELED / _EXPIRED), read without a session."
  state: EmailChangeLinkState!
}

"PENDING: the change is live in its window (either side may already
 have landed; a taken address still reads PENDING — the collision is
 answered only by the signed-in confirm, EMAIL_IN_USE). APPLIED: the
 change moved the address. CANCELED: called off, or superseded by a
 newer request, while live. EXPIRED: its window closed before both
 sides landed."
enum EmailChangeLinkState { PENDING APPLIED CANCELED EXPIRED }

"The anonymous view of a live password-reset link (the
 `passwordResetLink` query). Holding the token is holding the link."
type PasswordResetLinkCheck {
  "The login email of the account the link resets — the username a
   password manager files the new password under (ResetNew's hidden
   username field). Never in the link."
  email: String!
}

"Remove the payload of a record the viewer authored — the
 per-content self-service erasure path (erasure.md §1). Immediate
 and permanent: the record drops to its reduced projection with
 the author-removed mark, the original moves to the retention
 archive under its legal hold. The client owns the explicit
 permanence confirmation.

 Needs a session, and the viewer must be the record's author
 (FORBIDDEN otherwise). Not MEMBER-gated: it signs nothing and acts
 on nothing — it removes the viewer's own payloads from CoGra's
 stores — so any account that authored the record may remove it.
 Removable content is a post's or a comment's record (Publish,
 Review); any other family, and an act carried with an
 application, answers BAD_INPUT at `record`. An unknown record
 answers NOT_FOUND at `record`. It has no rate limit of its own —
 the author's own content bounds it, and it mails and signs
 nothing — and spends one write attempt (RATE_LIMITED past the
 attempt rate limit).

 Each act is removed in one transaction — archived, reduced, its
 staged copy reaped, its display versions tombstoned and its
 pictures held unless another placement still shows them — so a
 failure part-way leaves every earlier act removed and the rest
 untouched, and a retry completes it. Idempotent: removing a
 removed record answers the same records, still REDUCED, and
 archives nothing new."
input RemoveContentInput {
  "The record to remove — `Post.genesisRecordId` or
   `Comment.genesisRecordId` names the node's own."
  record: RecordId!
  "Also remove every record in the target's revision chain: the
   node's genesis act and every edit its author made toward it,
   landed and in flight alike — an edit still in flight lands
   REDUCED behind the removal. Defaults to false (the single
   record only). Removing \"the post\" is the whole chain
   (erasure.md §1), and the confirm promises every earlier
   version's words, so the product's Remove sends true."
  includeRevisions: Boolean
}
"The removed records that have landed, oldest first, now
 payloadState: REDUCED. An act still in flight has no record yet
 and is not listed; it lands REDUCED. A client re-reads the node
 after success to render its mark."
type RemoveContentPayload { records: [Record!]! }

"Begin account deletion (identity-only by default; opt into
 content-level redaction with includeContent). What remains after
 execution is the L1 husk: structural records, standing, and title
 persist; identity association, private per-user state (the
 notification list among it), display content, and payloads go
 (erasure.md). Answers only on `User.deletionPath == BY_LINK`: a member,
 or an applicant whose Registration has landed, vouched or not; any
 other account refuses FORBIDDEN, re-checked under the account lock.
 The request records its includeContent and mails the confirmation link
 to the verified address; nothing is scheduled until the link is
 opened. A second request supersedes the first: the earlier link
 dies and the new request carries its own includeContent. The mail
 screen's \"Resend the link\" is exactly this re-call with the
 recorded choice. A request while a confirmed deletion is in its
 grace changes nothing: it returns that deletion, never supersedes
 it, mails nothing and never moves the deadline. Requests spend a
 per-account mail rate limit, and a tripped
 rate limit answers a transport-tier RATE_LIMITED, never a silent
 drop — the mail screen claims a message goes, so a silent trip
 would falsify it (auth.md \"Rate limiting\")."
input RequestAccountDeletionInput {
  includeContent: Boolean
}
"Confirming opens the 7-day grace period and fixes the execution
 deadline ([erasure.md §5](../instances/erasure.md#5-the-self-service-triggers)).
 Token-bearing, no session — opening the link confirms. The first
 call fixes scheduledFor at now plus 7 days. A re-call with the
 same token inside the grace is idempotent: it never moves
 scheduledFor, and is how the landing offers the content sweep
 after the confirm. A token that is unknown, superseded,
 cancelled, executed, or an unopened link past its 7-day lifetime
 is a DELETION_TOKEN_INVALID userError pinned to deletionToken —
 the landing reads \"This link doesn't work anymore\". Once
 confirmed, the token stays valid through the grace."
input ConfirmAccountDeletionInput {
  deletionToken: String!
  "Opt into content-level redaction at or after confirmation — the
   second of the two moments canon allows. The election is opt-in
   only: true upgrades an identity-only request, including on a
   re-call inside the grace; null and false never downgrade and
   leave the standing choice unchanged."
  includeContent: Boolean
}
"The result of request, confirm and cancel. accountDeletion is the
 confirmed deletion; null after a request (nothing is confirmed
 until the link is opened) and after a cancel."
type AccountDeletionPayload {
  accountDeletion: AccountDeletion
}

"A confirmed deletion in its grace period — what the Settings band
 and the pending screen read (`User.accountDeletion`). scheduledFor
 is the grace-period deadline, fixed at confirmation."
type AccountDeletion {
  scheduledFor: DateTime!
  includesContent: Boolean!
}

"How the viewer's own account is deleted from here (`User.deletionPath`).
 Derived top-down in one place, which both deletion verbs re-check
 under the account lock: a member is BY_LINK; an applicant whose
 Registration is in the record mirror is BY_LINK; an applicant one of
 whose staged writes may have reached Layer 1 — a send of its approval
 open, the host's acceptance recorded — is LOCKED; any other applicant
 is IMMEDIATE, funded or not. `application.approvedAt` is never an
 input. Whether the account is in its grace is `User.accountDeletion`,
 not this."
enum AccountDeletionPath {
  "deleteApplicantAccount — removed at once (an applicant whose
   Registration was never sent to Layer 1, whether or not an approval
   funded its address)."
  IMMEDIATE
  "requestAccountDeletion, then the mailed link and the seven-day
   grace (a member, or an applicant whose Registration landed: the
   husk path)."
  BY_LINK
  "Neither verb opens: the applicant's Registration was sent and has
   not landed."
  LOCKED
}

"Delete an applicant account at once — DeleteAccount's applicant
 case. Nothing has landed, so nothing waits: account, credentials,
 application, staged acts (an approval's unsent Registration
 included) and any key backup go immediately, like the reaper's
 sweep, every session is revoked, and no mail is sent. A voucher's
 Opinion for the account is expired with it; an approval's funding
 row and burn stay with the address, and nothing is refunded.
 Answers only on `User.deletionPath == IMMEDIATE`, re-checked under
 the account lock with the account's staged writes held: FORBIDDEN
 for a member (members go through requestAccountDeletion), and
 FORBIDDEN for an applicant whose Registration was sent — it is on
 its way to Layer 1, so nothing may vanish under it. DeleteAccount is locked in that window (design
 Settings.md), the client answers the tap itself, and this refusal
 is the backstop; the member path applies once the Registration
 lands. A dedicated verb,
 not a mode of requestAccountDeletion: mail-and-wait and immediate
 hard delete, chosen by account state, would be a hidden mode."
type DeleteApplicantAccountPayload { ok: Boolean }

"The server half of a device lock (auth.md \"Device lock\"): a
 32-byte secret (base64) that encrypts one device's custody for
 this account while it is signed out. Viewer-only; never on a
 refusal."
type DeviceLock {
  "The lock's name, held by the device; unguessable, so it doubles
   as the capability to discard it."
  id: UUID!
  secret: String!
}
"A refused issue stores nothing; RATE_LIMITED rides the transport
 tier."
type IssueDeviceLockPayload { lock: DeviceLock }

"The Terms version the viewer accepts, named by its number, so a page
 left open never accepts a version its text does not show."
input AcceptTermsInput {
  "`LegalVersion.version` of the Terms text shown."
  version: Int!
}
"The viewer's account after the acceptance, for re-reading
 `termsToAccept`; null when refused."
type AcceptTermsPayload { user: User }

input ReleaseDeviceLockInput {
  lock: UUID!
  "The account's current password, re-verified against the stored
   hash."
  password: String!
}
"The lock's secret (base64)."
type ReleaseDeviceLockPayload { secret: String }

input DiscardDeviceLockInput { lock: UUID! }
type DiscardDeviceLockPayload { ok: Boolean }

input SendReportInput {
  "The reported node: a post, a comment, or a person's profile —
   never the reporter's own."
  target: UUID!
}
type SendReportPayload {
  "When the report was sent; null when it was refused."
  reportedAt: DateTime
  userErrors: [UserError!]!
}

extend type Mutation {
  register(input: RegisterInput!): RegisterPayload!
  verifyEmail(input: VerifyEmailInput!): VerifyEmailPayload!
  resendVerificationEmail(input: ResendVerificationEmailInput!): ResendVerificationEmailPayload!
  attachActorKey(input: AttachActorKeyInput!): AttachActorKeyPayload!
  stageApplicant(input: StageApplicantInput!): StageApplicantPayload!
  approveApplicants(input: ApproveApplicantsInput!): PreparePayload!
  rejectApplication(input: RejectApplicationInput!): RejectApplicationPayload!
  rejectLinkApplications(input: RejectLinkApplicationsInput!): RejectLinkApplicationsPayload!
  logIn(input: LogInInput!): LogInPayload!
  refreshSession(input: RefreshSessionInput!): RefreshPayload!
  "Revoke one session (the current one if no id is given). Its
   access token is refused from its next request on (auth.md
   'Access token')."
  revokeSession(input: RevokeSessionInput!): RevokeSessionPayload!
  "Revoke every session except the one making the request; each is
   refused from its next request on."
  revokeOtherSessions: RevokeSessionsPayload!
  requestPasswordReset(input: RequestPasswordResetInput!): RequestPasswordResetPayload!
  confirmPasswordReset(input: ConfirmPasswordResetInput!): ConfirmPasswordResetPayload!
  changePassword(input: ChangePasswordInput!): ChangePasswordPayload!
  requestEmailChange(input: RequestEmailChangeInput!): RequestEmailChangePayload!
  confirmEmailChange(input: ConfirmEmailChangeInput!): ConfirmEmailChangePayload!
  resendEmailChange: ResendEmailChangePayload!
  cancelEmailChange: CancelEmailChangePayload!
  changeHandle(input: ChangeHandleInput!): ChangeHandlePayload!
  "Dismiss the vouch-back prompt for good (account state; idempotent)."
  dismissVouchBack: DismissVouchBackPayload!
  "Accept the Terms version CoGra announced last, before the day it
   applies or after it. Idempotent: a version the viewer already
   accepted answers success and keeps its first time. Any other
   version — an earlier one, or one never announced — is BAD_INPUT at
   [\"version\"] and records nothing: the page re-reads the text. Needs
   a session (UNAUTHENTICATED otherwise) and no particular account
   state — an applicant accepts like a member. L2 only: no record, no
   staged write."
  acceptTerms(input: AcceptTermsInput!): AcceptTermsPayload!
  createKeyBackupChallenge: KeyBackupChallengePayload!
  uploadKeyBackup(input: UploadKeyBackupInput!): UploadKeyBackupPayload!
  "Mint a device lock for the signed-in account. RATE_LIMITED past
   the account's issue rate limit or its live-lock cap (auth.md \"Rate
   limiting\")."
  issueDeviceLock: IssueDeviceLockPayload!
  "Release a lock's secret behind the current password. The
   re-authentication rate limit answers first, then the password, then
   the lock — so lock existence is not probeable without the
   password. A wrong password is an INVALID_CREDENTIALS userError at
   [\"password\"] and spends the re-authentication rate limit
   changePassword shares; another account's or an unknown lock is a
   NOT_FOUND userError at [\"lock\"]. A lock made before a standing
   legal hold is ACCOUNT_FROZEN, behind the right password. Idempotent;
   never spends the lock."
  releaseDeviceLock(input: ReleaseDeviceLockInput!): ReleaseDeviceLockPayload!
  "Delete one of the viewer's locks. Idempotent and silent: an
   unknown id, or another account's, answers the same and touches
   nothing. A lock made before a standing legal hold is ACCOUNT_FROZEN
   and stays."
  discardDeviceLock(input: DiscardDeviceLockInput!): DiscardDeviceLockPayload!
  "Report a post, a comment or a person to CoGra by mail (the MVP's
   report: no report machinery — moderation proposals come with
   slice 8's moderation half). Mails the report address the reporter,
   the reported node's id and the time; writes nothing to the graph
   and keeps no row. Needs a session. Spends a per-account report
   rate limit: a spent one answers a transport-tier RATE_LIMITED and
   nothing is mailed."
  sendReport(input: SendReportInput!): SendReportPayload!
  createInviteLink(input: CreateInviteLinkInput!): CreateInviteLinkPayload!
  revokeInviteLink(input: RevokeInviteLinkInput!): RevokeInviteLinkPayload!
  removeContent(input: RemoveContentInput!): RemoveContentPayload!
  requestAccountDeletion(input: RequestAccountDeletionInput!): AccountDeletionPayload!
  confirmAccountDeletion(input: ConfirmAccountDeletionInput!): AccountDeletionPayload!
  "End the standing deletion, requested or confirmed, from any
   signed-in device until the deadline executes it; its link then
   answers DELETION_TOKEN_INVALID. Idempotent: with nothing standing
   (a second device's cancel, an applicant) it answers
   accountDeletion null and no error."
  cancelAccountDeletion: AccountDeletionPayload!
  deleteApplicantAccount: DeleteApplicantAccountPayload!
}
```

### Private viewer state

Per-viewer operational state in Postgres
([data-model.md](data-model.md)) — each mutation writes only the
authenticated viewer's own state, the write-side mirror of the
field-level authorization on the read surface. None of it touches
the graph.

```graphql
input SetBookmarkInput {
  node: UUID!
  "When the save took place; null means now. Undo passes the removed
   row's own `bookmarkedAt`, so the row returns to its place
   (SavedUndo). Never later than now: BAD_INPUT at [\"bookmarkedAt\"]
   (a few seconds of client clock skew are allowed)."
  bookmarkedAt: DateTime
}
"`bookmark` is null exactly when a userError refused the save, which
 then wrote nothing."
type SetBookmarkPayload { bookmark: BookmarkEdge }
input RemoveBookmarkInput { node: UUID! }
type RemoveBookmarkPayload { ok: Boolean }

input HideActorInput {
  actor: UUID!
  "Restores an earlier hiding's moment — the Undo of an unhide puts
   the row back where it stood. Null means now; a moment after now is
   BAD_INPUT (a few seconds of client clock skew are allowed)."
  hiddenAt: DateTime
}
"Every refusal is transport-tier, so `userErrors` stays empty and
 `hidden` is set on success."
type HideActorPayload { hidden: HiddenActorEdge }
input UnhideActorInput { actor: UUID! }
type UnhideActorPayload { ok: Boolean }

input MarkSeenInput {
  "The nodes the viewer has seen, in the order they were seen."
  nodes: [UUID!]!
}
"`ok` is null exactly when a userError refused the batch, which then
 wrote nothing."
type MarkSeenPayload { ok: Boolean }

input MarkChatReadInput {
  chat: UUID!
  "Read-pointer timestamp; defaults to now."
  at: DateTime
}
type MarkChatReadPayload { chat: Chat! }

input MarkNotificationsSeenInput {
  "The createdAt of the newest row the opened list holds — everything
   at or before it becomes seen. A row that arrived after the list was
   read stays unseen and lights the bell at the next root load. A
   moment after now is BAD_INPUT."
  through: DateTime!
}
"Whether anything is still unseen — a row that arrived after
 `through`."
type MarkNotificationsSeenPayload { hasUnreadNotifications: Boolean! }
input MarkNotificationReadInput { notification: UUID! }
type MarkNotificationReadPayload { notification: Notification! }

"A preference write. An absent field is left as it is; an explicit
 null restores its default."
input SetPreferencesInput {
  "0 (show everything) to 10 (strictest); null restores the default.
   Outside 0–10 is BAD_INPUT. MVP reads it as one threshold: 0 unveils
   sensitive content wherever the account reads (Settings' Always unveil
   sensitive content); null or 1–10 keeps the veil. The 0–10 gradient is
   post-MVP."
  contentFilteringSeverityLevel: Int
  "The license new posts start from; null restores public domain (0/0).
   Both axes take the same three readings the composer publishes —
   0, 0.5 and 1; any other value is BAD_INPUT on that axis."
  defaultLicense: LicenseInput
  "Whether the account has seen the intro; null restores false."
  hasSeenOnboarding: Boolean
}
"`preferences` is null exactly when a userError refused the write,
 which then wrote nothing."
type SetPreferencesPayload {
  preferences: UserPreferences
  userErrors: [UserError!]!
}

extend type Mutation {
  "Keep a post, comment or person in the viewer's Saved list. Any
   other kind of node is BAD_INPUT at [\"node\"]; an id that names
   nothing is NOT_FOUND. Saving a kept node changes nothing and
   returns its edge as it stands (idempotent). Needs a session
   (UNAUTHENTICATED otherwise) and no particular account state — an
   applicant keeps things like a member; this is private viewer state,
   not acting. L2 only: no record, no staged write."
  setBookmark(input: SetBookmarkInput!): SetBookmarkPayload!
  "Drop a node from the viewer's Saved list — a genuine delete.
   Dropping a node that is not kept is ok (idempotent). Needs a
   session; no account state."
  removeBookmark(input: RemoveBookmarkInput!): RemoveBookmarkPayload!
  "Hide an actor from the viewer's own feed. Idempotent: an actor
   already hidden keeps its edge and its moment. Any actor may be
   hidden, a deleted account included; the viewer's own id is
   BAD_INPUT, an id naming no actor NOT_FOUND — both at the transport,
   client bugs no surface renders. Needs a session and no particular
   account state — an applicant hides like a member; this is private
   viewer state, not acting. Nothing reaches the graph or the hidden
   actor."
  hideActor(input: HideActorInput!): HideActorPayload!
  "Unhide an actor — a genuine delete. Idempotent: an actor not
   hidden answers ok. Needs a session; no account state."
  unhideActor(input: UnhideActorInput!): UnhideActorPayload!
  "Record that the viewer has seen nodes — first seeing only: a node
   already on the list is left as it is (re-seeing never counts, never
   moves it). Posts, comments, profiles and topics are seeable. L2
   only; nothing here becomes a graph record.
   At most 100 ids per call (the page budget); more is BAD_INPUT at
   [\"nodes\"]. Ids that name nothing seeable are skipped, never an
   error: a pending write the reader saw may be discarded before it
   lands, and a batch must not fail for it. The ids arrive in the
   order they were seen, and a batch keeps that order. Needs a
   session (UNAUTHENTICATED otherwise) and no particular account
   state — an applicant's seeing counts like a member's; this is
   private viewer state, not acting. A per-account rate limit bounds the
   rate: over it is RATE_LIMITED, and the batch writes nothing."
  markSeen(input: MarkSeenInput!): MarkSeenPayload!
  "Advance the viewer's last-read pointer in a Chat."
  markChatRead(input: MarkChatReadInput!): MarkChatReadPayload!
  "Clear the bell's dot (Notifications opening): the seen pointer
   moves to `through`, never backwards, and row read state is
   untouched. Idempotent; needs a session (UNAUTHENTICATED otherwise)
   and no account state. A `through` after now is BAD_INPUT."
  markNotificationsSeen(input: MarkNotificationsSeenInput!): MarkNotificationsSeenPayload!
  "Mark one row read — the emphasis it keeps until opened. Idempotent:
   a read row keeps its first readAt. An id that is not one of the
   viewer's rows is NOT_FOUND (unknown and foreign read alike). Needs
   a session and no account state."
  markNotificationRead(input: MarkNotificationReadInput!): MarkNotificationReadPayload!
  setPreferences(input: SetPreferencesInput!): SetPreferencesPayload!
}
```

Bookmarks and hidden-actors have explicit removal verbs
(`removeBookmark`, `unhideActor`) because
the "no destructive operation" rule is a *graph* invariant —
private operational state carries no append-only history and no
public visibility, so a remove is a genuine delete of a row, not a
redaction.

**A hidden person's comments leave the viewer's threads.**
`Post.comments` and `Comment.replies` serve no entry by a person the
viewer hides, and each connection's `totalCount` counts exactly the
rows it serves. The branch under such a comment leaves with it, the
viewer's own replies there included. Only the viewer who hid reads
this: every other viewer's thread is unchanged, and a guest has no
hides. A direct read still answers — `node(id:)` serves a hidden
person's comment, its `replies` serve the branch under it by the same
rule, and a profile's `posts` and `comments` list in full. An open
thread is read again after `hideActor` or `unhideActor`.

The seen-list has no remove verb — no clear and no per-item
removal, by decision (2026-10-05). It is append-only with no
compaction ([feed-ranking.md §9.4](../primitive/feed-ranking.md#94-the-already-seen-filter)),
ordered by `firstSeenAt` alone.

### Governance inputs

The write-side mirror of the `Governance` read types. A
`GovernanceInput` is the full social contract supplied at
`prepareChat` / `prepareCollective` (riding the founding payload);
rule amendments travel as `rule`-kind proposal values.

```graphql
input GovernanceInput {
  rules: [GovernanceRuleInput!]!
}

input GovernanceRuleInput {
  actionKey: String!
  exec: GovernanceExecGateInput!
  amend: GovernanceAmendGateInput!
}

input GovernanceExecGateInput {
  eligibility: String!
  weighting: VoteWeightingInput!
  threshold: String!
  excludeSubject: Boolean!
}

input GovernanceAmendGateInput {
  eligibility: String!
  weighting: VoteWeightingInput!
  threshold: String!
}

input VoteWeightingInput {
  mode: WeightMode!
  roleWeights: [RoleWeightInput!]
  property: String
}

input RoleWeightInput {
  role: String!
  weight: Float!
}
```

### Scalars added by the write surface

```graphql
"The GraphQL multipart-request upload scalar — a binary body part
 referenced from a mutation variable. Used only by uploadMedia."
scalar Upload
```
