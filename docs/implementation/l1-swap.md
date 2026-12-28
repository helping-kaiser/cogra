# The Layer 1 Swap · `plan:implementation:l1-swap`

CoGra runs on the L1 stand-in until PeerNetworks Layer 1 exists, and
then replaces the stand-in with it
([roadmap.md "The stand-in and the swap"](roadmap.md#the-stand-in-and-the-swap)).
This document says how the swap works: area by area, what CoGra does
today, what the planned network does, and what changes in CoGra; then
the order of work and what is still open (§5).

**Basis.** The paper v0.40.0 gives the rules. The L1 team's six
repositories show the network being built on them. Where the paper
leaves a point to the deployment, this document follows what those
repositories state, at these commits:

| Repository | Commit | What it holds for the swap |
|---|---|---|
| `peer-network-rs` | `69badaa8` | the network: act and epoch documents, identity, the host, the public API; it follows the paper v0.40.0 (``def:foundation:specification``) |
| `elements-oracle` | `a35e4446` | the author token, key declarations, burns, the lineage and its markers, the oracle that reads them |
| `descriptor-wallet` | `ed7b1162` | key custody under descriptors for the network's own chain keys |
| `pn-transport` | `cd746dd2` | the document libraries the network's documents are written with, and the GraphQL library its public API is planned on; the network takes both at `86a35256` (`peer-network-rs` `adr/007-crate-decomposition.md` ``amend:decomposition:transport-source``) |
| `pn-common` | `7af12c7d` | shared support crates |
| `pn-numerics` | `34954413` | the checked numerics behind computed values |

Their statements are cited by repository, file and label, for
example `peer-network-rs` `docs/design/act-epoch-concept.md`
``def:actepoch:act``; labels are stable, their line numbers are not.
Paper labels are cited as in
[layer1-interface.md](../primitive/layer1-interface.md), which
reproduces an earlier paper release and keeps its classes:
**closure** binds every epoch, **oracle** binds through the oracle's
reading, **courtesy** binds only a realization that claims that
standard. An item marked *open* is an
[open-questions.md](../open-questions.md) entry, or a step their
design leaves open (§5).

---

## 1 What the swap is

**What is replaced.** The host behind the seam: the `l1-standin`
crate, its `l1_*` tables, the `StandInBoundary` implementation of the
`L1Boundary` trait (`crates/api/src/l1.rs`), and the stand-in-only
surfaces of `l1_standin::DevSubstrate` (§2.2). On the planned network
the author's device forms and signs every document of an act; the
network's host takes the complete set in one hand-in, answers with a
receipt, selects and orders acts into epochs and publishes their
documents; a marker on the network's Elements chain carries each
epoch; burns on that chain fund authors.

**What is not replaced.** The product, the graph model, its families
and the two parameters. Prepare, carriage, display content, the
overlay folds, the media service and the CGT rail
([ledger.md](ledger.md), a chain of CoGra's own, never a Layer 1
surface). The record mirror stays a cache of what the network
publishes. The money law stays: each accepted act takes θ from its
author's burned amount, anyone may burn for anyone, and a burned
amount never moves.

**What moves anyway.** Three choices outside the trait are the
stand-in's and are shared by the server and both clients:

- The cryptographic realization in `crates/common/src/l1/`: Ed25519,
  SHA-256 tagged hashes under `cogra-l1:*` domain tags, deterministic
  CBOR (`crypto.rs`, `encoding.rs`, `proposal/mod.rs`), mirrored in
  `web/src/lib/crypto/` and `android/core/crypto/` and pinned by
  `client-crypto-vectors.json`. The module calls it "scoped to the
  stand-in" (`crypto.rs:3-5`).
- The address an actor has: hex of the first 20 bytes of SHA-256 of
  the public key, "a stand-in convention" (`crypto.rs:134-140`).
- The identifier text form (`act:<author>:<seq>:<family>` and the
  node terms), which every CoGra table keys on verbatim
  (`identifier.rs:12-14`; [data-model.md "The record mirror"](data-model.md#the-record-mirror)).

On the planned network all three change: signatures are BIP-340 over
BLAKE3, an author is named by the hash of an Actor document, and acts
are documents of 32-byte members (§3.1, §3.2).

**What "ready" means.** CoGra is ready to swap when every open item in
§5 that blocks an area has an answer, the network's published values
are known (§4.2 step 1), and the checklist in §4.1 is done, so that
the swap itself is §4.2 alone.

---

## 2 The seam today

### 2.1 The operations of the boundary

The trait in `crates/api/src/l1.rs:71-151` is the whole request-path
seam ([architecture.md §5](architecture.md#5-the-seam-is-one-boundary)).

| Operation | What it does | Behind it on the stand-in | On the planned network |
|---|---|---|---|
| `seal(Submission)` | Relay leg 1: body, dependency list and dependency nonce, content pre-digest, pre-commitment and pre-signature, plus the author's public key; never the content pair. Returns the sealed verified act with both host salts. | Formation against the census, dependency bounds, the address check (§3.1), pre-commitment recomputation, salts, seal; stores the row (`seal.rs:94-221`). | No counterpart: no seal, no host salts. One hand-in of the complete documents returns a receipt (§3.2). |
| `approve(ApprovalWitness)` | Relay leg 2: the act becomes orderable. | Verifies the witness under the key stored at sealing (`seal.rs:301-356`). | No second leg: the one signature travels in the hand-in (§3.2). |
| `epochs_since(after)` | Every published epoch after an integer cursor, in order — ingestion's only input. | Reads its own `l1_epochs`/`l1_acts` (`close.rs:968`). | Epochs have no number; reads name exact claims, beside the last marker-selected epoch (§3.3, §3.8). |
| `balance(address)` | B_i, the residual balance b_i and the action count N_i, in micro-units. | `l1_accounts`, numbers only. | No read returns them; CoGra computes them from the epoch documents (§3.6). |
| `host_public_key()` | The key clients verify seals under (served as `Query.hostPublicKey`). | A seed minted on first use in `l1_host`. | No seal to verify; the host is an ordinary Actor (§3.10). |
| `current_theta()` | The θ the next close charges — the prepare pre-check's price. | The wall controller's burn image (`close.rs:686`). | Computed from the entering state's in-force charge (§3.6). |
| `max_payload_bytes()` | M_payload, read by prepare and the carriage checks. | `StandInConfig::max_payload_bytes`, 64 KiB by default. | The network's profile bound, 65,536 bytes in their act profile (§3.4). |
| `request_admission_burn(address, amount, key)` | The admission fund's burn to an address, idempotent by key. | Records the burn, settles after `settlement_delay_epochs`. | No burn service: the payer builds, signs and places a chain transaction itself (§3.6). |
| `burn_settlement(ticket)` | Pending, Settled or Failed. | Pending or Settled. | No ticket: a burn counts when a marker reaches it (§3.6). |
| `drop_carriage(act_ids)` | Drops the content salt the host still holds for acts that never reached acceptance. | Nulls `l1_acts.content_salt`. | No counterpart: the host holds no CoGra salt (§3.4). |

The trait's error type keeps contract meanings — formation,
authentication, conflict, unknown act, substrate — which the relay
maps to client codes (`relay.rs:249-260`). The planned network
answers a hand-in with three outcomes and eighteen details instead
(§3.2).

### 2.2 What is not the seam

`crates/l1-standin/src/lib.rs:562-597` names what CoGra uses that the
real Layer 1 will not offer:

- **`credit_burn`** — a settled burn credited at once. The genesis
  bootstrap funds its cast with it (`crates/api/src/bootstrap.rs:281`).
  At the swap the cast is funded by placed burns like any admission
  (§3.6).
- **`close_epoch` and `close_loop`** — the stand-in's epoch clock
  (`L1_EPOCH_CLOSE_INTERVAL_SECS`, spawned in `crates/api/src/main.rs`).
  The bootstrap closes an epoch itself to land the genesis acts
  (`bootstrap.rs:386`). At the swap the network's host forms epochs;
  the bootstrap waits for the epoch that carries its acts.
- **`sealed_act`** — reads back a sealed act so an interrupted
  bootstrap resumes (`bootstrap.rs:564`). At the swap the bootstrap
  resumes from what CoGra keeps: every document of an act not yet
  included, resent whole (§3.2).

Further stand-in-only surfaces outside that list:

- **The concrete type.** The GraphQL schema holds `StandInBoundary`
  as its context data, not a type generic over the trait: 28
  references across `schema/mod.rs`, `schema/mutation.rs`,
  `schema/query.rs`, `schema/types.rs`, `bootstrap.rs`, `main.rs` and
  `l1.rs`. The swap replaces each, or the schema is made generic over
  `L1Boundary` first (§4.1).
- **The dev CLI** `crates/api/src/bin/l1-dev.rs` drives the stand-in
  directly (keygen, burn, submit, close, ingest, rebuild).
- **Tests.** 31 test files in `crates/api/tests` and 5 in
  `crates/l1-standin/tests` run against the stand-in. After the swap
  they need a substrate to run against (*open*, §5). Their development
  chain gives test coins to anyone, "not availability, finality or
  production assurance" (`elements-oracle`
  `docs/concepts/devchain/assets-and-grants.md` ``sig:chainassets:coin-ask``;
  `docs/concepts/devchain/README.md` ``cav:devchain:offer``).
- **The migration timeline.** The `l1_*` tables are dropped at the
  swap, but their migrations stay: an applied migration is never
  edited, and `20260820000002_license_float_model.sql` reads `l1_acts`
  to backfill CoGra state, so the swap's own migration drops the
  tables (`close.rs:51-61`).
- **Backups.** On the stand-in the published sequence and the host
  seed live in Postgres, so a dump is the substrate's only copy
  ([deployment.md "Backups"](deployment.md#backups)). Against the
  network, "no backup of the mirror is meaningful" holds, with the
  limits of a rebuild in §3.9.

---

## 3 Area by area

Each area gives, in order: what CoGra does today; what the planned
network does, in the L1 team's words and labels; what changes in
CoGra — data, server, clients, and what a person sees; and what is
open.

### 3.1 Identity and who may sign for an Actor

**CoGra today.** Address, author atom and signing key coincide: the
address is computed from the Ed25519 key (`crypto.rs:134-140`). The
tie is checked in five places:

- the stand-in refuses to seal a proposal whose key does not give the
  stated author (`seal.rs:147-153`);
- the shared submission check does the same (`proposal/mod.rs:333-338`);
- the stand-in verifies the approval under the key stored at sealing
  (`seal.rs:330-342`), and the relay does so before holding a witness
  (`relay.rs`, `check_witness`);
- the key ceremony refuses an address the key does not give
  (`crates/api/src/onboarding.rs:387-397`);
- `actors.actor_pubkey` and `actors.realization_address` are each
  unique, "key and address are 1:1"
  ([data-model.md](data-model.md), the `actors` table).

The address is also what the admission burn funds (auth.md
"Application" step 3), what key export lets a holder act as "even if
CoGra disappears" ([auth.md "Key export"](auth.md#key-export)), and the
author component of every act identifier CoGra stores. There is no
change of key ([auth.md "Key recovery"](auth.md#key-recovery)).

**The planned network.**

| Subject | What their design states |
|---|---|
| The identity | An Actor is its author token, a single-unit asset on the network's Elements chain: "control of the output holding it is the authority to declare that Actor's signing delegates" (`peer-network-rs` `adr/006-identity-adjudication.md` ``def:identity:author-token``). The token is issued as one explicit unit (`elements-oracle` `docs/concepts/author-token/operations.md` ``req:tokenmove:issuance``); its asset identifier is derived from the issuing outpoint and contract field (same file, ``recall:tokenmove:recipe``). Creating a token is not Registration (`adr/006-identity-adjudication.md` ``amend:identity:author-token-binding``). |
| The name in acts | An act's author is the 32-byte hash of the Actor's Actor document, which holds the token's asset identifier and a public blinder; the Actor gives the document to its host for publication (`adr/006-identity-adjudication.md` ``dec:identity:actor-document-name``; `docs/design/act-epoch-concept.md` ``def:actepoch:actor-document``). Nothing beyond that document binds a name to a network; test and production names differ by namespace (``rule:identity:actor-document-context``). |
| Recognition | Every author in an epoch must open to a recognized token, and no two names to one token (`peer-network-rs` `docs/design/oracle.md` ``inv:oracle:naming``). A token is recognized once it has crossed the lineage — a token-path transaction that creates a qualified handle — and a marker reaches it (`elements-oracle` `docs/concepts/oracle/law/contract.md` ``def:oraclelaw:intersection``, ``def:oraclelaw:tokens``). The oracle law recognizes a token whoever controls it: issuance "tests no signature template, coverage flag or witness form" (``rule:oraclelaw:token``). |
| Signing keys | A key document holds an x-only secp256k1 base key and a public blinder; the signing key is derived from both by a tweak (`adr/006-identity-adjudication.md` ``schema:identity:key-document``, ``rule:identity:key-document-tweak``). The signature is BIP-340 (`adr/023-cryptographic-base.md` ``dec:crypto:base-library``) over BLAKE3 of the complete canonical act (`adr/006-identity-adjudication.md` ``rule:identity:common-act-approval``). The witnessed act "records who signed, not authorization for an Actor" (`act-epoch-concept.md` ``def:actepoch:witnessed-act``). |
| The key list | Key-document names are declared as 32-byte words in chain outputs on the token's path (`contract.md` ``def:oraclelaw:wire-key``). The keys that count for an Actor at a marker are "the set of words declared in the latest counted window" (``def:oraclelaw:keys``); a window counts when a marker reaches the intersection that ends it and every earlier one (``def:oraclelaw:counted``). Presence on the chain is not authority (`docs/concepts/declaration/README.md` ``cor:keydeclare:window``). Any one listed key signs alone (`docs/concepts/oracle/law/reading.md` ``inv:oracleread:authority``); an act new to the catalogue needs a key of that list (`oracle.md` ``inv:oracle:authority``). |
| Changing keys | Whoever can spend the token's output arranges later declarations (`docs/concepts/oracle/law/boundary.md` ``rem:oraclebridge:control``); a change supplies "the complete next opaque-identity set" (`docs/concepts/oracle/mutations.md` ``sig:oraclemutate:declare``) and takes effect when a marker counts it (`contract.md` ``tab:oraclelaw:operation-outputs``, "Later declaration"). "Movement or destruction alone revokes no word" (``cor:oraclelaw:key-window``). A closed window not yet counted can still activate later (`elements-oracle` `docs/designs/declaration/windows.md` ``ex:dwindow:pending``). The oracle adds no roles or authorization layer beyond control by the token (`docs/concepts/oracle/mutation-boundaries.md` ``dec:oraclemutate:permissions``). |
| Control of the token | Control sits with whoever can spend the token's output. The law fixes no signature template for it (`elements-oracle` `docs/designs/author-token/signing.md` ``arg:csigning:profile``), and a movement names an "intended successor control", so control can pass on (`mutations.md` ``sig:oraclemutate:author-continue``). "No recovery of control is promised" (`boundary.md` ``rem:oraclebridge:control``); losing the controlling key "has no recovery mechanism" (``amend:identity:author-token-binding``). Loss erases no recognized token, burned total or declaration window (`elements-oracle` `docs/concepts/author-token/signing.md` ``cor:tokensign:loss``). Their development network's wallet holds its own operation's token-control keys (`peer-network-rs` `adr/019-development-network.md` ``rule:devnet:custody``; `adr/023-cryptographic-base.md` ``amend:crypto:token-control-custody``); that is the custody rule of that operation, not a rule for an application's people. |
| Accepted acts | A change of an oracle result changes no accepted act's author, identifier, standing, title or settlement consequences (`act-epoch-concept.md` ``open:actepoch:authority-boundary``). A burn target is the token's asset identifier, and a token move "never moves burn between addresses" (``amend:identity:author-token-binding``). |

**A key change, required for the swap** (jakob, 2026-12-04). A
person's identity outlives their key: through a change of key they
keep the Actor identifier, the burned amount, the standing and the
history. The old key authorizes a planned change; a separate recovery
secret, made at key creation and kept off the device, authorizes one
after theft or loss, and the recovery secret wins over the old key.
The login never authorizes a change of key, and other people's
confirmation is not part of the rule. It is built at the swap, not on
the stand-in; until then no new code assumes that the address is
computed from the current key.

What their design offers for it:

- *Identity outlives the key* — offered: the Actor name is the hash
  of the Actor document, and no signing key determines it.
- *The old key authorizes a planned change* — not offered as such: a
  signing key declares nothing; only control of the token changes the
  list. A planned change is a token movement by whoever holds control.
- *A recovery secret that wins* — their design has nothing above
  control of the token and promises no recovery of it. The rule fits
  where the recovery secret is, or guards, the control of the token
  (*open*, [Q30](../open-questions.md#q30--l1-key-model-signature-scheme-and-actor-key-rotation)).
- *Never the login* — holds exactly when no login reaches whoever
  holds control of the token (*open*, [Q68](../open-questions.md#q68--key-authority-and-the-actor-address-at-the-swap)).
- *A freeze by the key itself* — the network's host reads the counted
  list only; a stolen key signs until a marker counts a list without
  it. A freeze at CoGra's relay stops only the acts CoGra relays
  (*open*, Q30).

**What changes in CoGra.**

- *Data.* `actors` holds the Actor name, the token's asset identifier
  and the key-document names; no address as identity, and the
  `actor_pubkey`/`realization_address` uniqueness pair goes. The
  author component of every stored identifier becomes the 32-byte
  Actor name, and the identifier's text form follows.
- *Server.* `address_of`, the ceremony's address check, the
  submission check and the relay's key check retire. Admission gains
  chain work: a token issued and crossed, a key declared, the Actor
  document published, a marker counting it — by whoever holds control
  of the token (*open*, Q68). The held admission approval waits on
  the recognized token as well as the burn (§3.6).
- *Web and Android.* `addressOf` (`web/src/lib/crypto/hashing.ts:239`,
  `android/core/crypto/.../Hashing.kt:128`) gives way to a secp256k1
  base key, a key document and the derived signing key; key custody,
  backup blobs and export carry that key; key-change screens wait for
  a marker.
- *What a person sees.* Admission waits for a marker. A new device
  either restores the same key, with nothing on the chain, or adds a
  new key by a token movement and signs once a marker counts it. A
  stolen key signs until a marker counts a list without it. A person
  whose token can no longer be spent keeps name, money and history,
  and the key list stays as last counted.

**Open.** Who holds control of a person's token and in what form, and
how existing accounts move: [Q68](../open-questions.md#q68--key-authority-and-the-actor-address-at-the-swap).
Where decision 23's recovery secret sits, the freeze, a Collective's
keys and the form of a key change: [Q30](../open-questions.md#q30--l1-key-model-signature-scheme-and-actor-key-rotation).
Their design leaves open who issues a person's token, whether issuance
and first crossing are one transaction (``cav:tokenmove:combined``),
the production Actor-document namespace
(``open:identity:actor-document-namespaces``), how Actor and key
documents reach the host, a change of an Actor's name
(``open:identity:actor-document-succession``) and the response to
replaced chain history beneath a counted window
(``open:actepoch:authority-boundary``).

### 3.2 The handshake the clients speak

**CoGra today.** Two device signatures, a host seal and two relay
legs:

- the body is a nine-element CBOR array closing on a schema version —
  act identifier text, middle, target, p_d and p_i as doubles,
  settlement reference, license text, asserted parents — with no
  extension slot (`crates/common/src/l1/handshake.rs:60-85`);
- the device draws a content nonce and a dependency nonce and signs
  the pre-commitment, a hash of the encoded body and both pre-digests
  under `cogra-l1:pre-commitment:v2` (`proposal/mod.rs:51-61`);
- the host draws two salts, forms both commitments and seals the
  eight-element verified act (`handshake.rs`, `seal_message`); the
  insert reserves the (author, sequence) slot (`seal.rs:84-87`);
- the approval covers the act alone — the encoded body, both
  commitments and a schema version — under `cogra-l1:approval:v3`
  (`act_approval_message`, `approval_digest`); the pre-commitment, the
  pre-signature, the editions, the frame version and the host seal
  travel beside it as its seal attestation;
- the approval form is fixed per epoch: an act sealed before the
  switch to `cogra-l1:approval:v3` may still be approved in the
  earlier form, which covers the act and its seal, and lands in an
  epoch of that form (`handshake::approval_form_of`, `close_epoch`);
- the trait's five error meanings map to client codes
  (`relay.rs:249-260`); a retried seal leg is idempotent for the exact
  pre-commitment and a re-sent approval is idempotent;
- the server stores the approval signature of every send and sends
  the same approval again itself until the host answers, the act
  lands or the write expires (`relay::resend_stop`;
  [data-model.md "Staged writes"](data-model.md#staged-writes)).

**The planned network.**

| Subject | What their design states |
|---|---|
| The act | "Its seven 32-byte members, in order, are author name, sequence, act type, typed-document reference, parents-document reference, content-document reference and dependency-document reference" (`peer-network-rs` `docs/design/act-epoch-concept.md` ``def:actepoch:act``). The typed document keeps ratios as "exact authored numerator and denominator" (``def:actepoch:typed-acts``); a minting Publish carries its license as "the exact attribution/provenance degree pair" (``rule:actepoch:publish-license``). Legs and parents are documents of their own; a parent counts only if completed before its child, and current types keep the protocol list empty (``def:actepoch:public-parts``). "A document has no opaque extension member" (``inv:actepoch:no-extension``). |
| Who forms it | The client forms the content document (act identifier, a random value, the content) and the dependency document (act identifier, an independent random value, the dependency list); "No host generates or contributes these values" (``def:actepoch:removable-parts``). "The act and its Actor witness contain nothing contributed by a host" (``inv:actepoch:host-free-authorship``). |
| One signature | The witnessed act holds act-document hash, public key and the signature's two halves (``def:actepoch:witnessed-act``); the message is BLAKE3 of the complete canonical act, signed BIP-340 (`adr/006-identity-adjudication.md` ``rule:identity:common-act-approval``). "The successor host produces no seal or blinding values" (`adr/023-cryptographic-base.md` ``rule:crypto:retry-private-exit``). |
| One hand-in | "There is no separate request document: an act is submitted as its completed documents"; each submission "supplies the entire required set every time, including retries" — act, witnessed act, type-specification document, typed, parents and referenced public documents, the dependency document; the content document is "Not required for act admission" (``def:actepoch:act-submission``). "The host does not complete a proposal or ask for a second approval" (`adr/018-public-api.md` ``rule:api:submission``). A mutation request selects one top-level field, "so a transport batch never implies an atomic domain transaction" (``model:api:request``). |
| The receipt | Four members: "host Actor name, receipt-type name, typed-receipt name and marker transaction identifier"; outcome 0 Considered, 1 Refusal, 2 Inability; "An act receipt never states that an act is accepted" (``def:actepoch:host-receipt``). Eighteen outcome and detail pairs, among them Refusal 1 slot occupied, Refusal 2 key not accepted for this author at the named marker, Refusal 3 "The applicable charge is not covered", and seven Inability details (`adr/006-identity-adjudication.md` ``tab:identity:act-receipt-cases``). |
| No receipt | Checks before a request reaches its resolver "may refuse at request level without a receipt"; an admitted invocation "yields a complete receipt or a server-class error and no intermediate success". "A server error or lost response proves no absence of effect" (`adr/018-public-api.md` ``rule:api:execution-receipt-boundary``). |
| Inclusion and retries | "Only the epoch's acts list records inclusion"; "A lost response is unknown delivery/outcome: the client resends the complete same request" (``def:actepoch:act-submission``). |
| The slot | The deployment refuses a repeated (author, sequence) slot, stricter than the paper's uniqueness (``def:actepoch:act``). "Pending receipt alone does not reserve or spend the slot" (``def:actepoch:act-submission``). A changed act at the same slot "is a competing realization"; "The epoch chooses its single act entry and witness"; an act already included answers a new judgement with Refusal 1 (``rule:actepoch:act-resubmission``). |
| The omitted act | "An act is spent only when it is included in the epoch set." Before inclusion it may be considered again with its complete documents, "without changing the act nonce or adding a request document"; after an omission and a moved marker the same request is reconsidered with "No new act nonce or signed request needed"; on a moved marker the act is judged afresh (``rule:actepoch:act-resubmission``), its key included (Refusal 2). |
| Conformance | The courtesy handshake "supplies no closure conformance claim" (``rule:actepoch:host-conformance``); for payload wishes "No conformance to ``def:graph:requested-publication-intent`` is claimed" (``rule:actepoch:wish-nonce``). "Bare submission is still valid" (``dec:actepoch:first-instance-handshake``). |

**What changes in CoGra.**

- *Server.* Prepare assembles the typed, legs and parents documents
  instead of the nine-element body. `L1Boundary::seal` and `approve`
  become one hand-in that returns a receipt. The host seal, both
  salts, the pre-commitment, the pre-signature, the editions, the
  frame version, `SealAttestation`, `approval_form_of`, the
  `sealed_before_switch` marks and the seal columns of `staged_writes`
  ([data-model.md "Staged writes"](data-model.md#staged-writes)) go.
  CoGra keeps every document of an act not yet included and resends
  the whole set on a retry; a Refusal 1 on a retry of an act that has
  landed reads as landed. The server's own re-send stays and its stop
  rule (`relay::resend_stop`) changes: a receipt ends nothing, and the
  re-send runs until an epoch's acts list holds the act or a refusal
  that cannot change answers it. The relay's error map follows the
  three outcomes and eighteen details. A request-level refusal, an
  HTTP error, a server error and a lost answer carry no receipt and no
  judgement of the act. The golden vectors (`make vectors`,
  `intent-vectors.json`) are made again.
- *Web and Android.* The device forms the act, the witnessed act and
  the content and dependency documents with its two random values,
  and signs once (`handshake.ts`, `hashing.ts`, `cbor.ts` and
  `Handshake.kt`, `Hashing.kt`, `Cbor.kt`, the intent check, their
  vector tests). No seal check. p_d, p_i and the license are exact
  pairs: every value the composers offer needs one.
- *What a person sees.* One signing step instead of two. "Sent" means
  considered, never landed. A post can land without its tags (§3.11).
  A pending act signed by a key that has since left the list is
  refused when it is sent again.

A staged write signed in the stand-in's form cannot be handed in to
the network; writes in flight at the swap are re-prepared (§3.9).

**Open.** Whether CoGra claims the courtesy handshake standard:
[Q70](../open-questions.md#q70--the-courtesy-handshake-standard-and-its-request-intent).
Whether the stand-in stops reserving the slot at sealing before the
swap, so that the second act at a slot that §3.4 describes can happen
on it: [Q67](../open-questions.md#q67--how-long-the-gc-keeps-the-row-of-an-act-that-may-still-be-ordered).
Second-device approval and envelope verification:
[Q33](../open-questions.md#q33--cross-device-handshake-continuation),
[Q54](../open-questions.md#q54--semantic-verification-of-the-payload-envelope-on-clients).
Their design leaves open the content and dependency binding recipes
(``open:actepoch:host-association``), the shape of a two-leg content
document, the order of the dependency list, where a client obtains
type-specification documents, the wire names of the hand-in
(``conv:actepoch:interface``), and a place for a submission-group name,
so that an act whose parent lands in the same epoch has no counted
parent.

### 3.3 The published record and the epoch package

**CoGra today.**

- `PublishedRecord` carries the act identifier, author, family, epoch,
  act time, position, the payload witness, the legs with their
  parameters and τ, and the replay floor in two members: the act's
  approval (`ActApproval`) and its seal attestation
  (`SealAttestation`) (`handshake.rs`, `PublishedRecord`). The
  stand-in publishes them from `l1_acts` (`seal.rs:172-201`).
- `EpochPackage` carries the epoch number, the asserted instant, the
  records and the `EpochClosure`: the closure cause, the boundary
  triple, the dependent-set partition, the final ledger, θ charged,
  the wall step, the marker policy, the verification-case declarations
  (the empty set) and the approval form (`handshake.rs`, `EpochClosure`).
- Ingestion checks the order of record (`handshake.rs`,
  `EpochPackage::check_order_of_record`) and that the epoch follows the
  cursor by one (`postgres-store/src/mirror.rs:237-242`), then stores
  records, legs, each record's replay floor and the epoch instant; a
  record without its floor is filled by the next pass (`ingest.rs`,
  `repair_floor`). It verifies no signature, seal or commitment.
- The mirror computes domain, mask and tier per leg from CoGra's copy
  of the census (`common::l1::census`); prepare runs formation against
  the same copy (`prepare.rs:296-298`).

**The planned network.**

| Subject | What their design states |
|---|---|
| The epoch root | Three references: "epoch document, entering-state document and selected-input/evidence document"; a marker may carry the root's hash (`peer-network-rs` `docs/design/act-epoch-concept.md` ``def:actepoch:result``). |
| The epoch document | Acts document and frame document; it "has no counter, ordinal, predecessor, marker, signature or seal" (``def:actepoch:epoch``). The acts document is the ordered list of accepted acts, each an act hash with its witnessed-act hash (``def:actepoch:acts``). The frame maps Actor names to cumulative burned amounts (``def:actepoch:frame``, §3.6). |
| The entering state | Carried state supplies "the accumulated facts needed to validate the subjects this epoch touches", "without a predecessor identity or an epoch number" (``def:actepoch:carried-state``), in separate subjects: ledger, standing basis, title, schedule, spent slots (``def:actepoch:state-subjects``). |
| What is not in it | Closing values are computed outputs; a published copy is "an optional public-interface answer under a vendor-namespaced name and as a courtesy" (``rule:actepoch:computed-publication``), and no name is assigned (``open:actepoch:accountability-occurrences``). "No asserted closure cause is an epoch record input" (``def:actepoch:schedule``). Marker, burn history and authority are "Oracle only"; host construction and seal have "no successor floor branch" (``tab:actepoch:evidence-reasons``). |
| Fetching | Documents enter and leave the API as exact bytes; "a noncanonical inner document is refused" (`adr/018-public-api.md` ``inv:api:document-bytes``). Reads answer Found, Unknown or Unavailable, the last "never proof of absence" (``rule:api:read-scope``). |
| Limits | "Each served edition declares finite ceilings and units", for response bytes, list and page sizes, concurrency and elapsed time among others (`adr/018-public-api.md` ``rule:api:limits``). Of the values, "this design selects none" (paragraph under ``amend:api:listener-bounds``). |
| Checking | "A holder can check one epoch without fetching its past or relying on a host service" (``formul:actepoch:purpose``); signatures are not closure inputs (``rule:actepoch:checking``). A declared run of epochs is compared seam by seam (``rule:actepoch:parent-connection``). The oracle compares Order, Frame, Authority and Naming at a marker (`docs/design/oracle.md` ``inv:oracle:order``, ``inv:oracle:frame``, ``inv:oracle:authority``, ``inv:oracle:naming``). |

**What changes in CoGra.**

- *Server.* Ingestion becomes a reader of documents: from a root it
  fetches the epoch, acts, acts and witnessed acts with their typed,
  legs and parents documents, the frame and the entering state, in
  requests that stay under the edition's ceilings, and decodes them
  under the transport's rules. `PublishedRecord`,
  `EpochPackage` and `EpochClosure` become the mapping of those
  documents. The replay floor's members, the closure cause, the
  ledger lines and θ charged have no source: the mirror's floor
  columns and `repair_floor` go, and values CoGra needs are computed
  (§3.6, §3.8). The census copy is re-pinned to the network's type
  specifications, or prepare and the mirror disagree with the host
  about formation and tiers.
- *Web and Android.* No change unless the GraphQL record shape changes.
- *What a person sees.* Nothing.

**Open.** What ingestion checks before it stores an epoch — order of
record only, the one-epoch static check, a declared run, the oracle
comparisons:
[Q71](../open-questions.md#q71--what-ingestion-verifies-of-a-host-it-does-not-run)
(the narrower witness check is
[Q64](../open-questions.md#q64--whether-ingestion-checks-that-the-carried-pair-opens-the-witness)).
The record carries no proposal signature on the planned network:
[Q69](../open-questions.md#q69--what-the-published-record-carries-for-the-proposal-signature).
Their design leaves open the read surface's selectors and names
(``open:api:epoch-view-admission``) and the encodings of the
entering-state subjects (``open:actepoch:state-provenance``).

### 3.4 Content custody and removal

**CoGra today.** CoGra runs centralized append with decentralized
carriage: its API carries the content pair of every act it relays,
runs the carriage checks before anything reaches the host, and the
host never receives the pair
([data-model.md "Act payload carriage"](data-model.md#act-payload-carriage)).
Ingestion promotes the pair and salt into `act_payloads`. The staged
write GC keeps custody of a sealed, approved write's pair, because
the host can still order it later
([data-model.md "Staged writes"](data-model.md#staged-writes);
[Q67](../open-questions.md#q67--how-long-the-gc-keeps-the-row-of-an-act-that-may-still-be-ordered)).
Removal is a request in the author's authenticated session, an
engine's decision (account deletion, moderation) or an operator's
command, carried out as a reduction of CoGra's carriage, with an
archive unit and a visible mark
([data-model.md "Redacting an act"](data-model.md#redacting-an-act)).
`payload_state` moves toward `reduced` only — CoGra's own carrier
rule.

**The planned network.**

| Subject | What their design states |
|---|---|
| The content document | "Not required for act admission"; "With no open wish, do not infer publication permission or a service undertaking from an unsolicited opening" (`peer-network-rs` `docs/design/act-epoch-concept.md` ``def:actepoch:act-submission``). |
| Payload wishes | A signed wish asks the addressed host to open or close a content opening (``def:actepoch:payload-wish``). Open asks it "to make the complete content opening readable through its interface, with no undertaking to keep it readable"; close asks it to stop and remove its copies, leaving the act, witness and content commitment intact; neither is "the serve value of the paper's requested publication intent" (``rule:actepoch:payload-opening``). |
| The dependency document | Handed in with every act; the host "may leave the full dependency opening unpublished" and may remove it after its validation and recovery needs end (``def:actepoch:act-submission``). Retained openings are "removable store content, not secret solely because they are unpublished" (`adr/023-cryptographic-base.md` ``rule:crypto:retry-private-exit``); enabled full observation records domain values in full (`adr/016-observability.md` ``rule:observe:privacy``). |
| Removal | "Removing an opening changes no act, witness, accepted order or completed public debit, standing or title result" (``inv:actepoch:removal-neutrality``). |
| The bound | The act profile's 65,536-byte ceiling applies to carriage (`peer-network-rs` `packages/act-profile/README.md` ``def:profile:private-inputs``). |
| An act not included | Never spent until included, and may be handed in again unchanged (``rule:actepoch:act-resubmission``, §3.2). No withdrawal of an unincluded act exists; a second act at the same slot competes with it. |

**What changes in CoGra.**

- *Server.* Carriage stays CoGra's: CoGra keeps the content document
  and never hands it in. `act_payloads` stores the content document —
  act identifier, client random value, content — instead of the pair
  and the host salt. `drop_carriage` and the redaction's last step
  leave the seam. CoGra keeps the dependency document of an act not
  yet included, since every resend carries it.
- *Web and Android.* No change while removal stays a request in the
  author's session against CoGra's carriage.
- *What a person sees.* Nothing. The dependency list is seen by the
  host and may be logged by it; the content is not, unless CoGra
  sends an open wish.

**Open.** Whether CoGra uses payload wishes, claims the courtesy
standard, and which rendering default it documents:
[Q70](../open-questions.md#q70--the-courtesy-handshake-standard-and-its-request-intent).
How long the GC keeps an act that may still be included, and whether a
second act at its slot is how it ends:
[Q67](../open-questions.md#q67--how-long-the-gc-keeps-the-row-of-an-act-that-may-still-be-ordered).
A receipt for carriage: [Q62](../open-questions.md#q62--an-authenticated-carriage-receipt).
An act CoGra does not carry:
[Q63](../open-questions.md#q63--the-payload-mark-of-an-act-cogra-does-not-carry).

### 3.5 Issuance

**CoGra today.** Prepare refuses an insolvent author before signing
(`WRITE_RULE_FAILED`). At close the stand-in defers an approved act
whose author cannot pay θ or whose dependencies are not in history,
and tells no one (`close.rs:5-13`). The seam has no path from the
host to an author.

**The planned network.** The answer to a hand-in is the receipt
(§3.2): Refusal 3 "The applicable charge is not covered in the
established candidate accounting state", and Inability 6 where that
state or coverage cannot be established (`peer-network-rs`
`adr/006-identity-adjudication.md` ``tab:identity:act-receipt-cases``).
A receipt reports what the host judged then; it imposes no inclusion
promise (`docs/design/act-epoch-concept.md` ``def:actepoch:host-receipt``).
An act considered and then left out of an epoch gets no further
statement; the same request handed in again gets a fresh judgement
and a new receipt (``rule:actepoch:act-resubmission``).

**What changes in CoGra.** The relay reads Refusal 3 as the solvency
refusal it is and shows it to the author. A deferral after a
Considered receipt stays visible only as an act that does not land.
What CoGra does with such an act once a further burn for its author
counts — hand it in again or let the GC end it — is Q67.

**Open.** [Q66](../open-questions.md#q66--issuing-a-deferrals-verdict-to-its-author).
Whether a stamp-wall refusal reads apart from solvency:
[Q58](../open-questions.md#q58--the-write-rules-second-gate-on-the-surface).

### 3.6 Money

**CoGra today.** The stand-in honors B_i and θ as integer micro-units
with no chain behind them; an admission burn settles after a
configurable number of epochs (`lib.rs:6-10`). θ sits at the reference
50_186 µ — q(1) on the stand-in's micro-unit grid — because the
controller's width input is 1
([roadmap.md](roadmap.md#the-stand-in-and-the-swap)). Approval of an
applicant claims the address's funding row and calls
`request_admission_burn(address, amount, key)`, idempotent by key
(`onboarding.rs:948-959`; `l1.rs:119-134`). Prepare decides W1 on exact
integers (`handshake.rs`, `Micro`) from `balance` and `current_theta`.
An admission Registration's approval is held until its funding settles
(`relay.rs:264-312`), and an unchained Registration's pre-check reads
its funding row, not B_i (`prepare.rs:338-354`). CoGra has no
member-facing top-up: the admission fund pays
([architecture.md](architecture.md)). The CGT rail is separate
([ledger.md](ledger.md)).

**The planned network.**

| Subject | What their design states |
|---|---|
| The burn | A chain output of the burn family with a 32-byte opaque target; amount and asset come from the output (`elements-oracle` `docs/concepts/oracle/law/contract.md` ``def:oraclelaw:wire-burn``). The payer supplies the selected burn asset, "the opaque target value, an exact amount in β's minimal units", funding inputs and placement (`docs/concepts/burn/construction.md` ``sig:burnbuild:intent``); the amount is the caller's choice (``arg:burnbuild:amount``). Any party able to fund the inputs may burn, and a burn "neither spends a token by implication nor creates an Actor" (`docs/concepts/burn/README.md` ``def:burnmake:scope``). The contract's argument chooses one burn asset (`docs/concepts/oracle/law/boundary.md` ``rem:oraclebridge:funding``). |
| The target | Production writes "the caller's literal 32-byte opaque target" (`construction.md` ``req:burnbuild:output``). The reading opens an Actor name to its token's asset, and "only a target byte-equal to that opened asset is attributed to the Actor, and every other target is ignored" (`peer-network-rs` `docs/design/oracle.md` ``inv:oracle:frame``). An amount is never "moved, merged or reassigned" (`adr/019-development-network.md` ``model:devnet:burn``). A burn needs no token to exist (`contract.md` ``def:oraclelaw:burn``); "A predicted name does not secure an issuance" (`boundary.md` ``warn:oraclebridge:issuance``). |
| Placement | "Only a transaction creating a qualified handle can belong to a reach, so a burn needs lineage placement to contribute at all" (`construction.md` ``def:burnbuild:placement``); their constructor refuses an unplaced request (`docs/designs/burn/component.md` ``rule:bcomponent:placement``). |
| Retry | "Resending retained exact bytes is an exact retry"; "another prepared variant may reuse its pending inputs or use disjoint inputs" (`docs/concepts/burn/signing.md` ``rule:burnsign:submission``). Variants that share an input cannot both confirm on one branch; variants with disjoint inputs may (`docs/concepts/oracle/mutation-lifecycles.md` ``rule:oraclemutate:variants``), and two burns of seven units "can leave fourteen units" (`signing.md` ``ex:burnsign:replacement``). Where a request needs at most one of them to confirm on a branch, "every pair must share an input". There is no "durable payment identifier or exactly-once service" (``rule:burnsign:submission``). |
| Counting | A burn counts at the marker movement whose reach first includes it, "once per transaction-identifier/output-index pair" (`contract.md` ``def:oraclelaw:included-total``); the cumulative sum cannot decrease (``cor:oraclelaw:gross-growth``). Marker placement and cadence are open (`adr/019-development-network.md` ``amend:devnet:marker-settlement``); the oracle promises no lead time (`docs/concepts/oracle/summary.md` ``cav:oraclesummary:lead-time``), and open joining can delay the next answers (``warn:oraclesummary:join``). |
| The frame | Each epoch's frame maps Actor names to "explicitly supplied current cumulative gross amounts", 32-byte big-endian integers; "funding without an accepted act creates no required epoch row"; which oracle entry it reads is held (`docs/design/act-epoch-concept.md` ``def:actepoch:frame``). Burns gathered by the next marker movement do not change an epoch's mappings (`docs/design/lineage.md` ``rem:lineage:commitment-1``). |
| Charging | "D′_i = D_i + n_i θ, B′_i = F(i) − D′_i and N′_i = N_i + n_i"; the next controller output is not the current charge and no old act is repriced; each act's "own amount must pay" (``rule:actepoch:ledger-transition``). Residuals are "exact calculation values, possibly fractional" (``rule:actepoch:frame-checking``). |
| Reading | No read returns a balance or θ; closing values are computed, and a published copy is a courtesy with no assigned name (``rule:actepoch:computed-publication``, ``open:actepoch:accountability-occurrences``). The in-force charge sits in the entering state (``tab:actepoch:state-checks``). |

**What changes in CoGra.**

- *Data.* Each person's token asset identifier is the burn target;
  the funding row and the burn keep the signed transaction bytes.
  Amounts are exact and may be fractional in the burn asset's minimal
  unit; `Micro` and every stored or displayed amount follow.
- *Server.* The admission fund builds, signs, places and submits each
  burn as a lineage transaction, and resends only the same bytes after
  a lost reply. "Settled" becomes: counted by a marker and read by a
  later epoch's frame. `balance` and `current_theta` become
  computations over the frame, the entering ledger, the catalogue's
  counts and the in-force charge, keyed by Actor name; prepare's W1
  pre-check reads those. The held admission approval waits for the
  burn and the recognized token (§3.1). The genesis bootstrap funds
  its cast the same way (§2.2).
- *Web and Android.* No change: the surfaces count signed actions and
  render no θ.
- *What a person sees.* "Funding pending" lasts until a marker counts
  the burn and a later epoch reads it, with no time CoGra can promise.
  A burn by anyone else for a person's target counts the same; CoGra
  sees it only as a higher frame amount.

**Open.** What the seam exposes and what CoGra computes, and a surface
for burns beyond the admission burn:
[Q56](../open-questions.md#q56--swap-time-seam-exposure-of-the-published-interface-quantities).
Community pools: [Q55](../open-questions.md#q55--community-pool-splitting). When a counted burn is final for CoGra:
[Q61](../open-questions.md#q61--the-deployments-marker-policy-and-finality-breach-response).
Their design leaves open which oracle entry a frame reads
(``open:actepoch:source-selection``), production construction and
signing of a burn for a payer outside their operator
(`elements-oracle` `docs/concepts/burn/signing.md` ``open:burnsign:binding``),
and where an application reads the oracle's publications.

### 3.7 Standing

**CoGra today.** The stand-in takes every stamp as 1, so W2a and W2b
pass trivially and the derived Self-edge reading carries a constant
coordinate ([roadmap.md](roadmap.md#the-stand-in-and-the-swap)). The
seam has no standing read: the trait carries none, and prepare names
W2a and W2b without reading a stamp (`prepare.rs:307-311`).

**The planned network.** Cells, coefficients, recipients, base and
emission are "Computed; any cached copy outside root"
(`peer-network-rs` `docs/design/act-epoch-concept.md`
``tab:actepoch:evidence-reasons``). The numerical work is a checked
enclosure: two sound supports of one quantity cannot give opposing
verdicts (`pn-numerics` `docs/concepts/need.md`
``cor:pnnum:soundness``).

**What changes in CoGra.** W2a and W2b can refuse. A pre-check of W2a
at prepare needs the author's stamp, computed by CoGra from the epoch
documents or read from a courtesy copy where the host serves one; a
refusal at the host surfaces in the receipt (§3.5). Tests that provoke
a stamp-wall refusal become possible.

**Open.** [Q58](../open-questions.md#q58--the-write-rules-second-gate-on-the-surface).

### 3.8 Epochs

**CoGra today.** The stand-in closes on its own clock, never early,
publishing its boundary triple: the act budget, minimum 0, maximum the
clock (`lib.rs:105-119`). Production sets a three-second clock
([deployment.md](deployment.md)), 28 800 epochs a day
([development.md](development.md)). Epochs number from 1
(`handshake.rs:733-740`); the mirror's key of record is (epoch,
position) ([data-model.md "The record mirror"](data-model.md#the-record-mirror)),
and the cursor advances by one. Every ingested epoch is final at once.
The staged-write GC counts epochs: 1 200 by default, "about one hour at
the stand-in's 3-second clock" (`crates/api/src/ingest.rs:17-21`).
Ingestion polls every `L1_INGEST_INTERVAL_SECS`. `Record.landedAt` is
the stand-in's asserted instant; act time and τ come from the host.
The current version of an edit chain is the newest record by (epoch,
position) (`postgres-store/src/mirror.rs:1474`).

**The planned network.**

| Subject | What their design states |
|---|---|
| No number | The epoch document has no counter or ordinal (`peer-network-rs` `docs/design/act-epoch-concept.md` ``def:actepoch:epoch``); "Nothing that the static set is known to carry determines the completed epoch ordinal" (``open:actepoch:state-provenance``). |
| Claims and markers | "The marker after an epoch commits to that epoch"; "The newest epoch can therefore have several claims before the next marker exists" (`docs/design/store-truth-concept.md` ``assum:storetruth:commitment-boundary``). Frontier claims receive "internal-consistency replay only"; "Once a later marker carries a word", its comparisons "can establish carriage for that exact epoch"; "Each subsequent reliance renews the history evidence" (``rule:storetruth:frontier-claims``). Outside the selected marker history a branch is dangling, and its epochs "are checked on their claimed base if and when the chain confirms them again" (``dec:storetruth:side-branch-truth-basis``). |
| Finality | "The oracle layer supplies no finality depth"; "No such premise is selected here" (``assum:storetruth:no-finality``). "Finality, intervention and recovery are deployment subjects" (`elements-oracle` `docs/concepts/oracle/law/boundary.md` ``rem:oraclebridge:branches``); on a breach "the deployment owns its halt" (`peer-network-rs` `docs/design/lineage.md` ``conv:lineage:paper-17``). The paper asks the realization to publish a finalization depth (``cond:comparator:burn-finalization-depth``) and imposes no mandatory network halt (``rem:comparator:finality-breach-continuity``). |
| Navigation | "Navigation exposes the last marker-selected epoch, claims beyond it and the host's separately identified build-on pointer"; a range is a predecessor path between exact claims (`adr/018-public-api.md` ``model:api:profile-reads``). "No read means newest unless the client names that selection"; "A client recovers inclusion by reading acts lists of the exact claims beyond the last epoch it knows" (``rule:api:read-scope``). |
| Times | Closure reads no asserted boundary timestamp; a realization claiming the boundary conduct standard records it outside the static commitment set (``def:actepoch:schedule``; ``tab:actepoch:evidence-reasons``). "Logical time is an optional summary over public parents, incidence and accepted order, outside the static set" (``def:actepoch:logical-time``). The epoch target is committed per epoch; minimum and maximum durations are outside the closure (``def:actepoch:schedule``). |
| Current versions | "Revision heads are computed from the selected root, author's ordinary-role bundle and counted causal-parent relation"; "Arrival order, epoch number or a default winning branch cannot replace that interface" (paragraph under ``def:actepoch:standing-basis``). |

**What changes in CoGra.**

- *Data.* The mirror's key of record, the cursor, the GC bound and
  the feed's recency need an epoch order CoGra assigns itself, since
  the network publishes none (*open*, Q74). A mirrored epoch records
  the claim it came from and whether a marker carries it.
- *Server.* `epochs_since(after: i64)` becomes a read by claim: the
  cursor is the last claim ingested, and a third answer, Unavailable,
  is handled. Ingestion follows the claims it chooses to ingest and
  promotes a staged write to landed by the same rule (*open*, Q61).
  Act time and τ are computed from public parents and order if the
  feed keeps them; `landedAt` comes from the host's record, if it
  keeps one, or from CoGra (*open*, Q74). `chain_head` follows counted
  parents once a second writer exists. The GC bound and the ingestion
  interval follow the network's marker cadence.
- *Web and Android.* None, while the record shape keeps its meaning.
- *What a person sees.* "Landed" comes when a marker carries the
  epoch, or it can appear and go away again, depending on Q61. A
  "landed at" time may be missing.

**Open.** Which claims CoGra ingests and when a carried epoch is final
for it: [Q61](../open-questions.md#q61--the-deployments-marker-policy-and-finality-breach-response).
Epoch numbers, the landing time and the rebuild:
[Q74](../open-questions.md#q74--epoch-numbers-landing-times-and-the-mirror-rebuild).
Whether epoch-counted values — the governed recency half-life among
them — are re-set for the network's cadence:
[Q72](../open-questions.md#q72--what-of-a-stand-in-world-moves-to-the-network).

### 3.9 The world

**CoGra today.** A stand-in world holds:

- **Accounts** (L2): handles, credentials, the actor key and address
  pair, key-backup blobs.
- **The record mirror** — a rebuildable cache of the stand-in's
  published sequence.
- **Display content and carriage** — keyed by act identifiers that
  carry the stand-in address and its text form.
- **Staged writes** — proposals signed in the stand-in's form, some
  sealed by the stand-in host and holding its salts.
- **Genesis acts** — the bootstrap's cast, Charter and role records,
  sealed by the stand-in ([architecture.md "Genesis bootstrap"](architecture.md#genesis-bootstrap)).
- **Admission funding rows** — burns credited as numbers.

**The planned network.** No new direct-key target can be assigned: "a
new author target is a qualified asset identity and nothing else"
(`peer-network-rs` `adr/006-identity-adjudication.md`
``amend:identity:author-token-binding``). An Actor made under the test
namespace has a different name from one made for production
(``rule:identity:actor-document-context``). Reads promise no
retention: "A scope or manifest adds no guarantee of reachability or
retention" (`adr/018-public-api.md` ``rule:api:read-scope``). Each
epoch's entering state covers only "the subjects this epoch touches",
"without a predecessor identity or an epoch number"
(`docs/design/act-epoch-concept.md` ``def:actepoch:carried-state``).

**What changes in CoGra.** Whatever Q72 decides:

- no CoGra address survives as an Actor name: every account that
  moves needs a new key, a token and an Actor document;
- a staged write in the stand-in's form cannot be handed in to the
  network and is re-prepared or dropped;
- stand-in balances are not money and do not carry over as burns;
- the genesis bootstrap runs against the network, funding its cast by
  placed burns;
- identifiers, carriage keys and the naming service's content-addressed
  keys follow the Actor name;
- the mirror is rebuilt from the network's epochs from the first one,
  while they stay readable. A rebuild from one recent epoch's entering
  state is not a full rebuild: it holds only the subjects that epoch
  touches, and none of the per-record history the mirror keeps.

**Open.** What of a stand-in world moves to the network:
[Q72](../open-questions.md#q72--what-of-a-stand-in-world-moves-to-the-network).
Accounts and keys: [Q68](../open-questions.md#q68--key-authority-and-the-actor-address-at-the-swap).
Where a rebuild starts: [Q74](../open-questions.md#q74--epoch-numbers-landing-times-and-the-mirror-rebuild).

### 3.10 Operations

**CoGra today.** The stand-in's `DECLARATION` (`crates/l1-standin/src/wall.rs:287-307`)
declares the floor 3/37, the controller edition, the marker policy and
the payload encoding — the stand-in plays the deployment. Its host
key is a seed in `l1_host`, served to clients as `Query.hostPublicKey`.
Configuration is the `L1_*` variables ([development.md](development.md)).

**The planned network.** The host is an ordinary Actor, named in the
published deployment configuration (`peer-network-rs`
`docs/design/act-epoch-concept.md` ``conv:actepoch:host-actor``); a
receipt is checked against that Actor's key authority
(``def:actepoch:host-receipt``). The marker's holder moves it; the
consumer supplies its commitment intent (`elements-oracle`
`docs/concepts/marker/README.md` ``def:marker:roles``). The epoch
target, the policy-floor schedule and the led threshold schedule are
supplied values each epoch commits (``def:actepoch:schedule``).

The public interface is GraphQL in CBOR, one request and one response
by HTTP POST: "Do not negotiate JSON as a fallback"; subscriptions are
"unsupported until separately decided" (`peer-network-rs`
`adr/018-public-api.md` ``proto:api:http``). The node serves it
"directly over plain HTTP, without TLS in the process or a required
terminator"; a response can be altered or suppressed on the path, and
"a client that does not independently check the selected run and public
evidence is exposed" (``amend:api:direct-listener``). While their
carriage question is open, "startup refuses every non-loopback
address, including wildcard binds, whose operation set includes
submission", and a path the operator secures "is not admitted for this
interim"; the hand-in of completed documents (§3.2) is admitted "when
its mutations-enabled configuration and middleware permit it"
(``amend:api:listener-bootstrap``). "No client library is a
first-delivery obligation" (``open:api:epoch-view-admission``).

**What changes in CoGra.** `host_public_key` and
`Query.hostPublicKey` leave: there is no seal to verify, and a client
that checks a receipt checks it as an act of the host's Actor. The
`L1_*` variables for the stand-in leave; the network's endpoint, a
read of the network's chain and the admission fund's chain keys
arrive, under the secrets rules of [deployment.md](deployment.md). The
in-process epoch clock leaves the API, which simplifies the scaling
seam deployment.md names. CoGra's server brings its own client for the
network's interface, and an answer is evidence only through what CoGra
checks of it: document hashes, signatures, markers (which of them:
*open*, Q71).

**Open.** Who the deployment is and which breach response it
publishes: [Q61](../open-questions.md#q61--the-deployments-marker-policy-and-finality-breach-response).
Their design leaves open whether the host takes a hand-in from another
machine: exposure beyond loopback "requires a separate deployment
decision" (``amend:api:listener-bootstrap``).

### 3.11 Batches

**CoGra today.** Every seal that signs more than one act promises
"They land together, or none does", and prepare prices a batch whole
without reserving anything.

**The planned network.** A mutation request selects one top-level
field, "so a transport batch never implies an atomic domain
transaction" (`peer-network-rs` `adr/018-public-api.md`
``model:api:request``); batching creates no other signed envelope
(`docs/design/act-epoch-concept.md` ``def:actepoch:act-submission``).
The epoch's dependent partition is computed from public causal
parents (``def:actepoch:partition``). A dependent act never lands
without what it depends on, and an act others depend on can land
alone (the L1 team's answer, 2026-12-02).

**What changes in CoGra.** The promise is not backed: a post can land
without its tags.

**Open.** [Q57](../open-questions.md#q57--batch-atomicity-if-layer-1-cannot-back-it).

---

## 4 Order of work

### 4.1 Before Layer 1 exists

Nothing here builds Layer 1 into the stand-in.

- [ ] Answer the CoGra-side questions: Q30, Q57, Q61, Q67, Q68, Q71,
      Q72, Q74, and the swap-time Q56, Q58, Q70.
- [ ] Re-derive [layer1-interface.md](../primitive/layer1-interface.md)
      against the paper v0.40.0, whose label map moves and remints
      labels.
- [ ] Make the GraphQL schema and the bootstrap generic over
      `L1Boundary`, so the swap replaces one type at the composition
      root (§2.2).
- [ ] Keep every identity derivation behind one function per platform
      (`address_of`, `addressOf`) and every tag and edition behind its
      constants, so the move to Actor names and the network's
      documents changes values in one place (§3.1, §3.2).
- [ ] Stop the stand-in reserving the slot at sealing, if Q67 so
      decides (§3.2).
- [ ] Write the swap migration: drop the `l1_*` tables without editing
      their migrations (§2.2).

### 4.2 At the swap, in order

1. [ ] Learn the network's published values: the production
       Actor-document namespace, the document versions and
       type-specification documents, the hand-in's and the reads'
       wire names, the host's Actor name, the marker cadence and the
       burn asset (§3.1, §3.2, §3.8, §3.10).
2. [ ] Re-pin `common::l1` to the network's documents — act, witnessed
       act, typed, legs, parents, content and dependency documents,
       BIP-340 over BLAKE3 — regenerate the golden vectors, and move
       web and Android to the same vectors (§3.2).
3. [ ] Move identity to tokens and Actor names: key documents and
       secp256k1 keys on the devices, the `actors` columns, the
       identifier form, admission's chain work as Q68 decides (§3.1).
4. [ ] Implement `L1Boundary` for the network: one hand-in returning a
       receipt, the relay's map of its outcomes, resending every
       document of an act not yet included until an epoch's acts list
       holds it; reads by claim. Remove
       `seal`, `approve`, `host_public_key`, `drop_carriage`,
       `request_admission_burn` and `burn_settlement` (§2.1, §3.2).
5. [ ] Give the admission fund its chain operations: build, sign,
       place and track burns to token asset identifiers; "settled"
       as counted and framed (§3.6).
6. [ ] Ingest as a document reader, under the checks Q71 decides and
       the claims Q61 decides, numbering epochs as Q74 decides (§3.3,
       §3.8).
7. [ ] Compute what the network does not publish: balances, counts
       and θ for prepare's pre-check, act time and τ where the feed
       uses them (§3.6, §3.8).
8. [ ] Re-derive the staged-write GC bound and the ingestion interval
       from the network's marker cadence (§3.8).
9. [ ] Stop the API's epoch clock and the stand-in's tables; run the
       swap migration.
10. [ ] Move the world as Q72 decides: accounts and keys under Q68,
        staged writes re-prepared or dropped, the mirror rebuilt as
        Q74 decides, the bootstrap run against the network (§3.9).
11. [ ] Give the tests their substrate (§2.2) and retire the `l1-dev`
        CLI's stand-in commands.

### 4.3 After the swap

- [ ] W2a's reading on the surface, with its first provoking test
      (Q58).
- [ ] The reading of a deferral after a Considered receipt (Q66).
- [ ] `chain_head` from counted parents, the carriage receipt, the
      witness check and acts CoGra does not carry, as a second carrier
      or writer appears (§3.8; Q62, Q63, Q64).
- [ ] Re-open the interim-handshake questions the swap may dissolve
      (Q33, Q54).

---

## 5 What is open

| Item | Blocks | Tracked |
|---|---|---|
| Who holds control of a person's token and in what form; how existing accounts move | §3.1, §3.9 | [Q68](../open-questions.md#q68--key-authority-and-the-actor-address-at-the-swap) |
| Where decision 23's recovery secret sits; a freeze; a Collective's keys; the form of a key change | §3.1 | [Q30](../open-questions.md#q30--l1-key-model-signature-scheme-and-actor-key-rotation) |
| Who issues a person's token; issuance and first crossing in one transaction; the production Actor namespace; how Actor and key documents reach the host; a change of an Actor's name; replaced history beneath a counted window | §3.1 | their design leaves this open |
| Whether CoGra claims the courtesy handshake, uses payload wishes, and which rendering default it documents | §3.2, §3.4 | [Q70](../open-questions.md#q70--the-courtesy-handshake-standard-and-its-request-intent) |
| The content and dependency binding recipes; a two-leg content document; the dependency list's order; type-specification documents; wire names; a submission-group name | §3.2 | their design leaves this open |
| How long the GC keeps an act that may still be included; whether the stand-in stops reserving the slot at sealing; resending an act left out for lack of money | §3.2, §3.4, §3.5 | [Q67](../open-questions.md#q67--how-long-the-gc-keeps-the-row-of-an-act-that-may-still-be-ordered) |
| What ingestion checks of a host CoGra does not run | §3.3 | [Q71](../open-questions.md#q71--what-ingestion-verifies-of-a-host-it-does-not-run), [Q64](../open-questions.md#q64--whether-ingestion-checks-that-the-carried-pair-opens-the-witness) |
| The proposal signature the record no longer carries | §3.3 | [Q69](../open-questions.md#q69--what-the-published-record-carries-for-the-proposal-signature) |
| The read surface's selectors and names; entering-state encodings | §3.3 | their design leaves this open |
| A carriage receipt; an act CoGra does not carry | §3.4 | [Q62](../open-questions.md#q62--an-authenticated-carriage-receipt), [Q63](../open-questions.md#q63--the-payload-mark-of-an-act-cogra-does-not-carry) |
| A deferral after a Considered receipt | §3.5 | [Q66](../open-questions.md#q66--issuing-a-deferrals-verdict-to-its-author) |
| W2a on the surface | §3.5, §3.7 | [Q58](../open-questions.md#q58--the-write-rules-second-gate-on-the-surface) |
| What the seam exposes and what CoGra computes of money; a surface for burns beyond the admission burn | §3.6 | [Q56](../open-questions.md#q56--swap-time-seam-exposure-of-the-published-interface-quantities) |
| Community pools | §3.6 | [Q55](../open-questions.md#q55--community-pool-splitting) |
| Which oracle entry a frame reads; burn construction for a payer outside their operator; where an application reads the oracle; whether the host takes a hand-in from another machine | §3.6, §3.10 | their design leaves this open |
| Who the deployment is; which claims CoGra ingests; when a carried epoch is final for CoGra; the breach response | §3.6, §3.8, §3.10 | [Q61](../open-questions.md#q61--the-deployments-marker-policy-and-finality-breach-response) |
| Epoch numbers; the landing time; where a mirror rebuild starts | §3.8, §3.9 | [Q74](../open-questions.md#q74--epoch-numbers-landing-times-and-the-mirror-rebuild) |
| What of a stand-in world moves to the network; epoch-counted values; what the tests run against | §2.2, §3.8, §3.9 | [Q72](../open-questions.md#q72--what-of-a-stand-in-world-moves-to-the-network) |
| Batch atomicity | §3.11 | [Q57](../open-questions.md#q57--batch-atomicity-if-layer-1-cannot-back-it) |
| Second-device approval; envelope verification | §3.2 | [Q33](../open-questions.md#q33--cross-device-handshake-continuation), [Q54](../open-questions.md#q54--semantic-verification-of-the-payload-envelope-on-clients) |
