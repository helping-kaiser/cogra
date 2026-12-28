# Open Questions · `reg:docs:open-questions`

All unresolved design questions across the project, consolidated here.

Each entry is self-contained enough that a fresh reader (human or AI)
can engage without having to read every other doc. Pointers from the
origin docs link here; as questions are resolved, the answer moves
into the relevant design doc and the entry below is removed.

**Scope.** Design questions only — things we have not decided. Pure
implementation TODOs, known-outdated docs, and tasks on a roadmap are
out of scope.

---

## Resolution order

The questions below are listed in **topic** order (roughly: ranking
primitives → onboarding → data model → chats → policy). The
**resolution** order is different — some questions genuinely can't be
answered until others are. Work them in roughly the order below;
within a phase, order is flexible.

| Phase | # | Question | Why here |
|:---:|:---:|:---:|---|
| 0. Now — blocks the empty-sign client follow-up | 1 | **Q60** | A walk-back of an empty sign — whether a `(0, 0)` record landing over a standing that already says nothing reads as severed. The API reads it as saying nothing; the clients' readout words and the walk-back's cost follow the answer. |
| 0a. With the deployment's proxy work | 1 | **Q75** | Switching on the attempt rate limit for anonymous callers. The rule is decided: they are keyed by address once the production proxy passes on each caller's real address; until then they spend no attempt. |
| 1. L1-author discussion | 1 | **Q30** | L1 key model — the L1 team's design signs BIP-340 and changes an Actor's keys by moving its author token. Key change is CoGra's own rule and its direction is ruled (jakob, 2026-12-04); open are where the recovery secret sits, the freeze, a Collective's keys and the change's form. |
| 2. When multi-device onboarding pain is real | 1 | **Q33** | Cross-device handshake continuation — whether a second device holding the restored actor key may complete a handshake the first device started, instead of waiting out the expiry re-stage. Interim-crypto-scoped (Q30): may dissolve at the substrate swap. |
| 2a. Profile surface (with slice 2.2) | 2 | **Q36, Q41** | The owner-chosen default filter for the profile chronicle (worth carrying? witnessed payload field or L2 preference?), and whether the chronicle's targets grow a settled-content serving mode. Slice 2.1 ships without both. |
| 2b. Erasure slice | 1 | **Q53** | What a redaction marks — the usage or the asset row. The direction is ruled; what stays open is the carrier for a per-usage mark, the junction tables having no redaction columns today, and what the bytes-are-the-problem case does to an asset's other parents. |
| 2c. Client hardening | 1 | **Q54** | Semantic verification of the payload envelope — whether a client decodes what it signs instead of comparing served bytes. Interim-crypto-scoped (Q30): the substrate swap may move who composes a payload. |
| 3. Miner rollout phase | 1 | **Q25** | Standing miner delegation — a scoped credential or miner-held seen-list over the v1 push model. Deferred until delegated miners are real; shares the trigger with miner incentives ([miner-api.md "Out of scope"](implementation/miner-api.md#out-of-scope--miner-selection-and-incentives)). |
| 4. Federation phase | 1 | **Q15** | Federation between independently-bootstrapped L1 networks — same-person claims, cross-network references, two-Charter reconciliation. Within one network, identity is shared by construction. Deferred until federation becomes concrete. |
| 5. When a community wants its own pot | 1 | **Q55** | Community pool splitting — how a community leaves the global admission fund, where the `admission_fund` carve routes once pools multiply, and who governs each pool. One network splitting, not federation (Q15). |
| 6. If Layer 1 cannot land a batch whole | 1 | **Q57** | Batch atomicity — how the seals' land-together guarantee holds if Layer 1 never backs it, without breaking the mirror. Deferred: the product builds to the guarantee. |
| 7. At the L1 swap | 9 | **Q56, Q58, Q61, Q68, Q69, Q70, Q71, Q72, Q74** | What the seam exposes of money and what CoGra computes; the write rule's second gate on the surface — whether a W2a stamp-wall refusal needs its own reading once real stamps exist (on the stand-in W2a cannot fire, so one `WRITE_RULE_FAILED` reads the solvency words); who the deployment is, which epoch claims CoGra ingests and when a carried epoch is final for it. Who holds control of a person's author token and how accounts move; the pre-digests the network's record no longer needs; whether CoGra claims the courtesy handshake; what ingestion verifies; what of a stand-in world moves to the network; and epoch numbers, landing times and the rebuild on a network that publishes none ([l1-swap.md](implementation/l1-swap.md)). Deferred to the swap. |
| 8. When everyone can tag anything | 1 | **Q59** | Semi-passable Types — whether a path may cross a Type along tag edges whose author the viewer reaches, at viewer-to-tagger strength. The sinks invariant stands until open tagging makes a topic's crowd worth routing through; stored so the option is not lost. |
| 9. When a second party writes to Layer 1 | 1 | **Q63** | The payload mark of an act CoGra does not carry — a CoGra actor writing through a third-party Layer 2. It reads unmarked until then. |
| 10. At the next specification read | 1 | **Q67** | How long the GC keeps the row of an act that may still be ordered — for good, until Layer 1 names when the act can no longer be ordered, a window of CoGra's own, or until its author ends it. The L1 team confirmed that no such moment exists (2026-11-23, 2026-12-03). It stays for good until decided. |
| 11. When the budget, not the reader, sizes a page | 1 | **Q73** | Pricing a mixed row at its dearest kind — CoGra's own complexity calculator in place of the library's, so a mixed list can carry whole cards and the pages of ten return to twenty. Deferred: a mixed list carries its rows light and cards are read by id. |
| 12. When chats and the marketplace are worked | 1 | **Q76** | Whether reaching a chat or an item opens its messages and offers the way reaching a post opens its comments. Deferred: a Send's and a Bid's T-leg cross only whole. |
| 13. When the feed's path rule is next worked | 1 | **Q77** | The five path shapes the one-act rule leaves open — an arrival over a second leg other than a whole comment or a citation of a post, a comment re-wired by its author, whose item it is, a message's or bid's first leg alone, an Invitation's second leg. Each keeps the ranker's behaviour from before the rule. |
| — Parked | 4 | **Q62, Q64, Q65, Q66** | An authenticated carriage receipt beside the seal — none is issued now; whether ingestion checks that the carried pair opens the witness — it checks nothing until a second carrier exists; four races in the seal leg, accepted as known gaps; and how a deferral's verdict reaches its author — answered by the L1 team (2026-11-23) as a courtesy standard the network's host may or may not claim, nothing built until the specification settles the duty's scope. |

As questions resolve, their blocks disappear from below and their
rows disappear from this table. The table stays in place until all
questions are closed.

**Resolved:**

- Q35 — ruled 2026-11-10 (jakob): "multiple opinions by one person are always bundeled. so when there is only one person interacting with something the count should read as one. when inspecting the bundle of this one person than we can have a higher count (how many different opinions this one person had on this one thing) but outside of that we regard a bundle as one single thing." See [design/readme.md §7](../design/readme.md#7-components) (`ProfileHeader`). **The figures count bundles, never records**: three figures, each labelled and never merged — `Posts`, `Opinions on them` and `Opinions by them` (`Opinions on you` · `Opinions by you` on one's own) — as every profile board draws them and copy-voice blesses them. `Posts` counts the actor's published posts, never an edit: `outgoingRecords(family: PUBLISH, toKind: POST, genesis: true)`'s `totalCount`, one genesis record per post. `Opinions on them` counts the people holding an opinion on the actor — `incomingRecords(family: OPINION, payloadMarked: false)`'s `RecordConnection.bundleCount` — and `Opinions by them` the people the actor holds one on — `outgoingRecords(family: OPINION, toKind: USER, payloadMarked: false)`'s — exactly the rows the opinions page lists. A person who revised an opinion twice counts one; the revisions are counted only inside that person's bundle (the trace's step, `RankHop`). Display-only, like every inbound read: the figures never shape anyone's feed.
- Q52 — ruled 2026-09-02: "Q52 do the strip", refined the same day to the posture the picture path already carries — "oh of course the metadata strip should be done in device first (just like with images) and the backend mearly checks and re-strips if the strip was faulty". So the **box-level strip** ships as the *repair* half of check-then-repair, not as the primary path: clients strip on the device, the server looks again, a file carrying nothing is stored byte for byte, and one whose strip was faulty is repaired rather than refused. The strip removes `udta`, `meta` and `uuid` wherever they sit (ISO/IEC 14496-12; QuickTime's `©xyz` location atom rides in `udta`), copies media through untouched, and corrects every `stco`/`co64` chunk offset by the bytes removed ahead of it — those offsets being absolute from the start of the file, a strip that left them alone would leave a file that parses and plays garbage. Carrier: [api-spec.md "Upload and gallery limits"](implementation/api-spec.md). The same round ruled that **comments carry video** — "comments videos but with a limit of 50mib (+10mib cover)" — at half a post's byte budget, applied at the upload, which names its destination, and again where the parent is known.
- Q51 — ruled 2026-09-02, all four parts. **One accepted moving format: MP4 / H.264 + AAC** ("yes mp4 as recommended"), the WebP posture extended to video — clients compress on device, and, refined 2026-09-23 ("media stored and served in insta-ish quality, of course not in original"), **the server probes every upload and re-encodes what exceeds the Android composer's target before it can be signed**: an asset is `PROCESSING` until its rendition exists and prepare refuses it until `READY`, because "the truth must always be in the L1 envelope" — nothing may change media bytes after the envelope commits their digests, and already-witnessed media is never re-encoded. **A video post is one video plus its cover.** **The video cap is 100 MiB** and there is **no duration cap**: "i dont really see a need for a time cap.. if someone genuinly want to upload ultra low res video that is 10h long than he can do so", with the byte cap set at parity with the picture body ("as we have 1 post max 10 images with 10MiB = 100MiB i guess the video should be allowed 100MiB"), the 110 MiB worst case with a cover accepted because "100MiB is just more userfriendly than 90MiB", and frontends expected to compress to industry-standard resolution as the norm. **Animated stills convert client-side** — animated WebP is accepted as the picture it is, a still GIF converts on the device, and the server never grows a picture encoder; an **animated GIF is refused on the device with words** (ruled 2026-09-03, once both platforms reported no documented animated-WebP encoder — converting one would silently keep a single frame). **The cover is uploaded by the frontend as its own asset**: "the media (cover) is uploaded by the user (the frontend). it is either a frame from the video or a chose image" — no server-side frame extraction. It is named on the **attachment placement**, not the upload (ruled 2026-09-03 with the cover made changeable at an edit), so the cover pointer swaps at edit-sign like a description does. Carriers: [api-spec.md "Upload and gallery limits"](implementation/api-spec.md) and `AttachmentInput.coverMediaId`, with the poster's junction-side foreign key in [data-model.md](implementation/data-model.md). Server-side stripping of a video's own metadata is not settled by these rulings and is carried forward as Q52.
- Q42 — ruled 2026-09-02: **the resting face is 🫥** — the dotted-line face reads as "nothing here yet", which is exactly what an unauthored target is. It stays outside §8.4's anchor table, so an empty control cannot read as a standing the viewer already holds, and it stays distinct from 🤷, which means severed or netted to zero; the muted, translucent treatment is unchanged. Carriers: [design.md §8.3](implementation/design.md#8-the-stance-control) (the resting target) and §8.4 (beside the zero-bundle carve-out) — a named value both clients read, exactly as the anchor table is.
- Q47 — ruled 2026-09-01: **the veil names its source** — an author's mark reads as the author's own warning, a moderation verdict as the platform's, rather than leaving the reason's presence as the only (weak) signal. The reader-facing design comes first (design backlog item 25); carriers at implementation time: [moderation.md "Two independent states"](instances/moderation.md#two-independent-states-and-the-veil-is-their-or) (the "optional reason is what tells a reader" sentence is superseded by the named source) and [api-spec.md](implementation/api-spec.md). Until moderation verdicts get storage (slice 8), every veil is an author mark, so the copy can ship ahead of the second state.
- Q48 — ratified 2026-09-01 as built: keys 11 (avatar), 13/14 (self-mark + reason) stand, key 12 stays retired; the 0-or-1-entry slot stays the profile-picture shape (absent leaves, `[]` clears, `[asset]` sets); the self-mark stays **witnessed payload**, not L2 display state — the author's warning belongs on the record with the body it describes, which is also what a rebuilt mirror restores, while moderation stays L2. See [data-model.md "The payload envelope"](implementation/data-model.md#the-payload-envelope).
- Q50 — ruled 2026-09-01: the landing state **is** the detail view of the fresh post (the canonical `ComposeLanded` board carries the pager, the sheets, the comment entry), and leaving it goes back to the feed — exactly the wiring `design/designs/canonical/flows.json` records and what both clients already do.
- Q43 — see [api-spec.md "Conventions"](implementation/api-spec.md) (a batch is priced whole before any of it is staged). Prepare reads the balance once and prices the whole batch — N acts at the current θ — refusing it entire before staging a single act, so an author never holds half a gesture they authored as one. It is a **pre-check, never a reservation**, exactly like the per-act W1 check it generalizes: nothing holds the balance, so it can still move before the acts land and a batch that passes can still take a per-act refusal later. The alternatives were declined — a client-side quote promises what no server stands behind, and leaving the per-act check alone keeps the failure the composer's one-gesture framing hides, now that a creation batch reaches 21 acts (1 minting record + 10 tags + 10 references).
- Q34 — see [hashtag.md §4](instances/hashtag.md#4-the-current-topics-fold), pointed at from [post.md §3](instances/post.md#3-acts-around-a-post), [edges.md §3](primitive/edges.md#3-hyper-edge-families-cogra-authors), and [graph-model.md §3](primitive/graph-model.md#3-revision-and-current-state)'s declared-fold index. The fold is **newest-wins per (author, content, Type) bundle** — a Tag is a standing claim about the content-topic relevance, not an event, so the author's latest declaration is their current one, the same snapshot reading content edits carry. **`(0,0)` reads as withdrawn** (ruled 2026-10-20 — reference and tag withdrawals are both `(0,0)`; a single zero is a claim, not nothing): the un-tag gesture is re-tagging at `(0,0)`, a visible priced record like any other rather than an erasure — the severance shape declared rather than netted, since confidence's non-negative bound cannot net it. A content node's current topics are the union of the current bundles not withdrawn to `(0,0)` across authors. A net-over-bundle fold (the Opinion shape) was rejected: it fits signed axes, and with confidence census-bounded to `c ∈ [0, 1]` no counter-record can net an accumulated bundle back down, so withdrawal would have needed special-casing.
- Q39 — see [platform-guidelines.md §5](instances/platform-guidelines.md#5-license-and-provenance-obligations) and [layer1-interface.md §10](primitive/layer1-interface.md#10-content-governance-metadata-pn-full-9-seccontent--full-paper-only): both axes are degrees on `[0, 1]` — attribution `a` credits the maker, provenance `o` requires a public, auditable record of uses — and ``prop:content:closure-exclusion`` grants their whole interpretation to Layer 2. CoGra publishes a reading for three degrees per axis (0, 0.5 "commercial uses only", 1), offers exactly those in its composers, defaults to Public Domain `(0, 0)`, and shows the pair on every content surface.
- Q37 — see [design/readme.md §7](../design/readme.md#7-components), [android.md "Screens"](implementation/android.md#screens), and [web.md "Routes"](implementation/web.md#routes): the bar rides every **read** surface — the tab roots and the read drill-ins (post detail, any actor's profile) — and leaves the **task** flows (compose, profile edit, settings, invites, the key and auth surfaces), which carry a back arrow instead. A read drill-in is still reading, so the frame that got the reader there stays; a flow owns the screen until it finishes or is backed out of, and a tab tap mid-write is an accidental abandon. One rule for both clients, purely presentational — no graph or economics contact.
- Q38 — see [substrate.md §6](primitive/substrate.md#6-authoring-path-and-admission) and [design/readme.md §9](../design/readme.md#9-honesty-surfaces): expired pending content vanishes for every reader (nothing ever existed on the graph, so nothing is marked); the author gets a calm did-not-land notice.
- Q7 — see [data-model.md §"author_id"](implementation/data-model.md#author_id--one-foreign-key-still-a-cache).
- Q8 — see [chats.md §6](instances/chats.md#6-moderation-inside-the-chat) and [governance.md §8](primitive/governance.md#8-instances).
- Q3 — see [graph-model.md §4](primitive/graph-model.md#4-stances-not-events) "Stances, not events".
- Q2 — see [feed-ranking.md §3–§4](primitive/feed-ranking.md#3-the-per-edge-primitive-and-the-fold) (the per-edge primitive, the fold, the path set). The deepest tie-break resolved separately — see Q16.
- Q11 — see [feed-ranking.md §8](primitive/feed-ranking.md#8-severance-discovery-redemption) (`(0, 0)` severance edge, cascading severance, redemption) and [feed-ranking.md §6](primitive/feed-ranking.md#6-the-score--greedy-disjoint-sum) (zero-jail banishment of `h(t) = 0`). Self-discovery and return-pathway UX surfaces are tracked as forward sub-questions Q12 and Q13.
- Q12 — see [feed-ranking.md §8.4](primitive/feed-ranking.md#84-discovery--the-inbound-self-query) (severance discovery via inbound self-query, trust-weighted reading) and [feed-ranking.md §8.5](primitive/feed-ranking.md#85-bridge-auto-detection) (auto-detection of bot-bridge nodes via delta-funnel path patterns, with path-length-aware action guidance). Cause identification is the auto-detect's job, complemented by the community posts in §8.6.
- Q13 — see [feed-ranking.md §8.7](primitive/feed-ranking.md#87-redemption) (severer-side redemption surface, delta-funnel check on the redeeming node's outbound; self-redemption posts via the same `bot-defense` hashtag mechanism, surfaced in the severer's "review severed accounts" view).
- Q14 — see [data-model.md "Node identity strategies"](implementation/data-model.md#node-identity-strategies) (three-strategy framework: content-addressed UUIDv5 for canonical-string nodes like Hashtag, random UUID + UNIQUE handle for User/Collective, random UUID alone for per-creation nodes). Hashtag IDs are now content-addressed so independent creations of the same canonical name converge on one node. Cross-instance federation reconciliation for Types 2 and 3 is deferred as Q15.
- Q6 — see [invitations.md §3 "Default values and customization"](primitive/invitations.md#3-default-values-and-customization). Defaults are `(+0.1, +0.1)` on both stances — the repo-wide low-defaults policy (normal actions default low so stronger stances stay expressible); both inviter and invitee choose their own stance during the invitation flow. The doc walks through the asymmetric-friend example: "love them, not their content" is a modest positive pair, never negative connection — a `p_i < 0` stance taints every path through it and suppresses rather than neutralizes.
- Q4 — see [feed-ranking.md §5.3](primitive/feed-ranking.md#53-recency). Time decay anchors on the **reactor edge's top-layer age** (the last actor edge in the path), applied as a scalar `f(Δt)` multiplier alongside `d(R)` to all four metrics (`h, i, j, k`). Default exponential with **30-day half-life**, frontend-tunable. Intermediate edges don't decay — silence on a relationship edge is not stance revocation. Post-node age has no separate decay — the authorship edge is itself a reactor edge and ages with the post, so old-with-no-engagement decays naturally and old-with-fresh-engagement resurfaces via fresh reactor-edge layers. The mechanics this entry names are the pre-§6 design, since superseded — no `d(R)` and no `h, i, j, k` metrics exist in the current model, and `Δt` is **epoch age**, with the half-life a governed parameter measured in epochs rather than a wall-clock 30 days ([feed-ranking.md §5.3](primitive/feed-ranking.md#53-recency)).
- Q1 — see [graph-model.md §3](primitive/graph-model.md#3-revision-and-current-state). Layer count, layer timestamps, and the sequence of past edge values are **not ranking inputs**. They are metadata for audit, history, and UI surfaces (e.g., a "this edge has been revised N times" indicator, or a stale-edge prompt). Ranking sees only the top layer of each edge — the user's current expressed stance. Rationale: introducing layer-count amplification would let the system infer intent from interaction frequency, in tension with both **stances-not-events** ([graph-model.md §4](primitive/graph-model.md#4-stances-not-events)) and the user-controlled-ranking principle. Edge cases like "two friends with identical edges but very different real-world contact frequency" are explicitly not auto-resolved by the system; users update stances reactively (similar to pruning a stale subscription list) rather than the system inferring from behavior.
- Q5 — see [feed-ranking.md §9.4](primitive/feed-ranking.md#94-the-already-seen-filter). The seen-list is a per-viewer set of content UUIDs applied as a read-side layer of the feed computation, beside §9.2's friend-fresh reordering (a reorder layer, never a boost). Pre-rank exclusion (perf win — already-seen content never enters the math). New activity on a seen post does **not** resurface it; the new comment/reaction is independently rankable as its own node. Storage location is the viewing user's choice — backend-side `user_view_log` table in Postgres is the central frontend's default ([data-model.md](implementation/data-model.md)), but self-hosted clients can keep the same data locally and pass it to the calculator (the math is the same regardless of where the JSON came from); a delegated miner holds no copy — the seen-list rides inside each request per Q24's push model. Default frontend rule for "seen": every content item that passes through the viewport during a render. Frontend batches and flushes on natural checkpoints (batch-fill, scroll pause, app close); cache-clear before flush is an accepted small loss-window. The list is append-only and never compacts. No privacy-concealment story — viewing history is no more sensitive than reaction history per the network's transparency posture; "history" becomes a UI feature using the same data.
- Q10 — reframed as a side note rather than an open design question. See [layers.md "Side note on long-term storage"](primitive/layers.md#side-note-on-long-term-storage). Typical actor behavior bounds layer accumulation tightly — people update an edge a handful of times over its lifetime, not hundreds, and node properties change even less frequently. The corner cases that *would* accumulate substantial history (e.g., a decades-old company restructuring through CollectiveMember edges) are precisely the ones where preserving history has value. If a real instance ever runs into storage pressure, compaction-friendly approaches that respect the no-silent-deletion principle exist — but it's an implementation-time decision contingent on real data, not a design-time one to settle preemptively.
- Q9 — see [moderation.md](instances/moderation.md) and [network.md](primitive/network.md). Authorization for redaction runs through community-driven Network governance: any User authors a Proposal classifying content as `illegal`; threshold-cross requires at least one moderator's positive vote (the gate), ≥2/3 of cast votes in favor, and a low community quorum; threshold-cross triggers the [layers.md §5](primitive/layers.md#5-deletion-policy) redaction cascade. External pressure (court orders, etc.) doesn't bypass the mechanism — it prompts a moderator to start the same Proposal, which the community completes. Pathological corner cases (all moderators compromised) fall under the federation/forking exit per Q15.
- Q17 — see [feed-ranking.md §4](primitive/feed-ranking.md#4-the-path-set). No `Content → Author` back-edge exists or is added; content actor edges terminate at the content node and contribute only to ranking that content. The "I liked Alice's last three posts, so show me more Alice" intuition is supported by an explicit follow gesture, not inferred from post-affinity — that inference would be exactly the behavior-to-edge translation [graph-model.md §4](primitive/graph-model.md#4-stances-not-events) (stances, not events) rules out. Back-edge variants (with-cap, with-weight-discount, gated-on-reciprocation, propagate-to-author-only) each failed against either bot-bridge amplification or the actor-only-factor symmetry of §3.1, or both. A frontend may surface a follow-prompt after observed repeated engagement, but this is a UX nudge, not a graph mechanism, and is not added prophylactically — revisit only if feed-quality data shows the gap matters.
- Q18 — see [feed-ranking.md §3](primitive/feed-ranking.md#3-the-per-edge-primitive-and-the-fold) (path simplicity is by construction — every hop factor is below one, so a cyclic walk revisiting an intermediate only shrinks; no separate vertex-simple rule or visited set exists, and mutual-edge 2-cycles never let the same intermediate's mediating role multiply into the product) and [feed-ranking.md §5](primitive/feed-ranking.md#5-per-path-quantities) (single-transit-cap rejected — for 100 paths `U → Aᵢ → B → t` the sum factors as `d(3) · s(B → t) · Σᵢ s(U → Aᵢ) · s(Aᵢ → B)`, a clean product of "network-aggregate endorsement of `B`" times "`B`'s stance on `t`," which is trust propagation working correctly; bot-bridge amplification is already handled by severance + delta-funnel auto-detection in §8, and `d(R)` already calibrates direct-vs-indirect, making 100 R=3 paths beating one R=2 path the intentional default). The "every hop attenuates" entry in [invariants.md "Ranking"](primitive/invariants.md#ranking) carries the rule.
- Q20 — see [economics.md](primitive/economics.md) (pull-marketing campaigns: the `Campaign` node, the sustained-level `achieved_h_gain` metric, per-path Shapley attribution `φ_i = Σ w_π/|A_π|`, advertiser-discretionary release `P ∈ [0, D]`, the conservation equation with a flat-on-D anti-spam floor plus a scaling-on-P split, and the `Settlement`-node claim flow), [token.md](primitive/token.md) (CGT: decaying calendar mint on the peer-network curve with no fresh premine, one-sided V3 POL above spot with fees routed to treasury), and [ledger.md](implementation/ledger.md) (three stores, money → chain; self-custody key from signup, non-custodial never-expiring claim escrow, the `Wallet` node). Q20.2's ledger home is the chain as a third store; Q20.3's "pull marketing" anchor is [economics.md §2](primitive/economics.md#2-pull-marketing). Surfaced follow-ups: Q16's token angle (token signals excluded from `S`) carried into its recency resolution; the mod-gate hardening direction it surfaced carried into the Q19 resolution. The rail specifics this entry names are the pre-Liquid design, since superseded — single-store Postgres beside the Liquid-native rail, ladder POL instead of V3, push payouts instead of the claim escrow, no `Wallet` node ([ledger.md](implementation/ledger.md)).
- Q21 — see [collectives.md §6](instances/collectives.md#6-the-social-contract). The role-catalog problem dissolves under a single layered `governance` map property on `:Collective`, keyed by `action_key` string. Each entry is a `Rule` of paired `exec` + `amend` triples so amendment cost is calibrated per-rule (CEO-can-hire stays cheap; share-distribution stays expensive) and the `amend` triple is self-applying (no infinite regress, no primitive default needed). The role vocabulary is **implicit** — the set of strings used in any `governance.<key>` eligibility predicate plus the strings assigned to any active member's `role`; typos are amendable like any other `role` change via a Proposal targeting `CollectiveMember.role`. Schema is fixed (one map property, declared in [data-model.md](implementation/data-model.md)); the action set is data, so new action keys never require a schema change. Composite atomic changes spanning multiple junctions (e.g. admit shareholder with redistribution, transfer shares between shareholders) ride on a new `value_kind = 'composite:<action_key>'` discriminator on Proposal with `_from` / `_to` bundle entries the cascade re-validates against current state — see [proposal.md §2 "Composite proposals"](instances/proposal.md#composite-proposals). The new `value_kind` field also makes `proposed_value`'s shape self-describing for frontends (`'scalar:string'`, `'scalar:float'`, `'scalar:integer'`, `'rule'`, `'composite:*'`) — no per-action_key out-of-band knowledge needed to render the right editor.
- Q19 — see [governance.md §7](primitive/governance.md#7-the-mod-gate) (the mod-gate, now two-tiered) and [governance.md §3](primitive/governance.md#petition-style-tally-and-dual-quorum-network-scope-only) (denominator inflation reframed). The mod-gate gains a **critical tier** keyed to the existing baseline/critical stakes split: low-stakes actions keep the flat **≥1 positive moderator vote**; destructive/irreversible ones (moderator role changes, `illegal`-redaction, guidelines amendments, critical network parameter amendments) require `mod_yes ≥ ⌈Network.critical_mod_gate_fraction · |active mods|⌉` (new governed network property, default `0.50`, itself in the critical bucket so loosening it is a critical act — recursion closed). This shuts the catastrophic vector the flat-one gate left open: one compromised moderator key plus a community bot-flood could pass anything. Because the fraction is `≤ 1`, `⌈f · |active mods|⌉` never exceeds the active-mod count — the gate is always satisfiable, needs no absolute floor, self-strengthens as the moderator set grows (one or two mods round to one; a real majority at three+), and is deadlock-free; and since minting a moderator is itself critical, the denominator is Sybil-resistant by construction. Stake/wealth-gating was declined upstream (Q20) as plutocracy. The community-side denominator inflation is **not** a takeover vector — a petition tally counts only positive votes, so inflation can only make a Proposal harder to pass, never force one through — so it is reframed as a bounded *liveness* residual (the absolute bar `quorum_count` caps it), not an open question. Tier annotations propagated to [network.md §9/§11](primitive/network.md#9-mod-role-changes), [moderation.md §3](instances/moderation.md#3-the-mod-gate-rule), [platform-guidelines.md](instances/platform-guidelines.md), and [data-model.md](implementation/data-model.md).
- Q16 — see [feed-ranking.md §6](primitive/feed-ranking.md#6-the-score--greedy-disjoint-sum). The intrinsic per-node scalar `S(t)` is dropped: the sort cascade's deepest fallback is **recency** — newest content first, ranked by the target's **genesis** authorship record's age, which an update record never refreshes ([feed-ranking.md §5.3](primitive/feed-ranking.md#53-recency)). Recency is a global node metric — cheap, not inbound-edge-gameable, and (per Q20) token-independent, so the lone fallback channel opens no side channel onto the money rail. The abstract intrinsic-scalar framing didn't fit a network where every value is graph-derived relative to a viewer; the deepest fallback wants a concrete global signal, and freshest-wins is the obvious one. The candidate token/in-degree/path-count inputs are recorded as rejected in git history.
- Q23 — see [api-spec.md "Search"](implementation/api-spec.md#search). The global `search` index covers name-class fields and post titles only — User/Collective handles + display names, Hashtag/Chat/Item names, Post `title`; bodies, descriptions, bios, and attachments are unindexed, and Comment (no indexed field) is reached only under a cue. Plain text matches topic names case-insensitively by substring, and titles, handles and display names by word, the last word a prefix; a cue matches handles and topic names by prefix. Backend order is section (people, topics, content), then exact-match tier, then newest-first — both viewer-independent, honoring [feed-ranking.md §11](primitive/feed-ranking.md#11-where-ranking-runs)'s backend-never-ranks split; graph-blended ordering is the ranker's option over fetched candidates (no-AI rule applies), with recency the deepest fallback per Q16 — the delegated form is the miner's `rankSearch` operation ([miner-api.md](implementation/miner-api.md)). `sensitive` fields stay indexed and return with per-field status — the standard read-surface visibility model; redacted fields are excluded by an explicit skip-redacted index rule (redaction leaves a visible in-place marker, so a current value still exists to match). Chat messages are excluded from the global index — the scoped `chatSearch` query searches one chat's plaintext bodies newest-first, and encrypted content is never searchable server-side ([chats.md §7](instances/chats.md#7-encryption-as-the-privacy-mechanism)).
- Q24 — see [miner-api.md "Transport"](implementation/miner-api.md#transport), ["Delegation and trust"](implementation/miner-api.md#delegation-and-trust), and ["The pair-state operations"](implementation/miner-api.md#the-pair-state-operations). Wire form is **GraphQL with the pinned types verbatim** — a remote miner serves the same small schema, the on-device runner is an in-process call over the same types, and the server-side form is the same schema served by the standalone ranker container (never the backend process), the backend API relaying the ranked result; a second wire encoding was rejected as a hand-synced parallel serialization. The remote signature is `rank(viewer, params)`: reads are unauthenticated and `feedSlice` is viewer-parameterized, so the **miner re-fetches the slice itself** and the device never downloads it. Delegation is a **push model with no standing credential** — seen-list and rank params ride inside each request, the miner never authenticates to the backend (indistinguishable from an anonymous reader; [auth.md](implementation/auth.md) manages no delegation tokens), and revocation is the viewer ceasing to call. Output is **advisory and spot-checkable** — deterministic math means the device can re-rank any handful of targets and compare — with no mandated audit and no attestation; the remedy for a bad miner is switching. The §8.4–§8.7 surfaces get **three dedicated stateless operations** (`severanceStatus`, `clusterAnalysis`, `redemptionCheck` — polled, watch lists and cadence client-side) returning structural facts; scores, thresholds, and action guidance stay frontend-computed per §3.8's frontend-latitude rule. Miner discovery and incentives are explicitly out of scope until someone wants to operate a paid miner.
- Q22 — see [feed-ranking.md §6.1](primitive/feed-ranking.md#61-definition) and [§11](primitive/feed-ranking.md#11-where-ranking-runs). Ranking is computable as declared: the score is the exact greedy disjoint-sum — a never-sampled k-node-disjoint path extraction over the viewer's slice — and [miner-api.md "The contract"](implementation/miner-api.md#the-contract) pins the slice a ranker fetches. The `RankPath` drill-down is produced by the same extraction that produced the score ([miner-api.md "Output"](implementation/miner-api.md#output)). Adversarial tight clusters are caught structurally by severance/delta-funnel ([feed-ranking.md §8](primitive/feed-ranking.md#8-severance-discovery-redemption)), the actual bot-bridge defense.
- Q26 — see [chats.md §7 "Keys, organized in epochs"](instances/chats.md#keys-organized-in-epochs) and [layers.md §3 "Derived caches do not layer"](primitive/layers.md#derived-caches-do-not-layer). `Chat.epoch` is a **derived cache** — rebuildable as `1` plus the count of effected membership transitions plus passed `decision:rotate_key` Proposals, both append-only and timestamp-pinned; layers.md now states that a cache may be a fold over past events, not only a function of current state. The rotation outcome joins [proposal.md §6](instances/proposal.md#6-lifecycle)'s no-graph-layer list: the cascade refreshes the cache in place, a cache refresh is not an outcome carrier ([governance.md §2.5](primitive/governance.md#25-outcome)), and the Proposal's terminal `status` is the on-graph record. The layered-property alternative was rejected as the exact anti-pattern layers.md names — duplicating history that already lives in the source data, at a layer per membership change.
- Q27 — see [collectives.md §6 "Example configurations"](instances/collectives.md#example-configurations) and ["Action keys"](instances/collectives.md#action-keys-and-dispatch). Resolved as a hybrid split on how binding one member's gesture is: ``actas:vote:Proposal`` stays — the Collective's vote in someone else's tally is re-castable by any eligible member while that tally is live — but Item transfer routes through a new ``decision:transfer:Item`` entry (household unanimous, co-op ≥ 2/3), because the owner's transfer signature is the sole gate on the asset and irrevocable once the counterparty signs ([items.md §4](instances/items.md#4-transfer-the-settlement-handshake)). The `decision:` namespace gains the outward-gesture form `decision:<gesture>:<target_type>`, whose cascade performs the gesture the matching `actas:` key would execute immediately — the only expressible concurrence on an outgoing gesture, act-as rules being eligibility-only per [governance.md "Co-signed acts"](primitive/governance.md#co-signed-acts-threshold--1).
- Q29 — see [auth.md "Key recovery"](implementation/auth.md#key-recovery) (user posture) and [collectives.md §2](instances/collectives.md#2-custody) (Collective custody). **Users:** email recovery restores the login only; the actor is restored by an opt-in client-encrypted key backup — the device generates a high-entropy recovery code alongside the signing key, encrypts the key locally, and CoGra stores only ciphertext it cannot decrypt (zero-custody preserved; theft needs code *and* login, so redundant copies of the code are safe against loss in a way raw-key copies never are). Generated codes only — a user-chosen passphrase over a stored blob is the offline-crackable failure mode, viable only behind guess-limited secure hardware this posture avoids depending on. Declining backup keeps husk semantics (device loss = actor loss, stated at key creation); a passkey-wrapped (WebAuthn PRF) second unlock is a foreseen extension. **Collectives:** the creator holds the full key (full custody from founding, censorship escape, same recovery posture); every other act-as-eligible member signs via a per-member 2-of-2 split — member device holds one half, the backend the other, the full key never assembled — so the backend alone can sign nothing (no operator custody) and a member cannot sign around the contract: the backend co-signs only after checking the member's user-key-signed instruction against the governance map (action-key eligibility, passed decision where required). Removal = the backend deletes its half; no membership event forces a re-key. Rejected: member-threshold signatures (human-quorum ceremony weight, resharing on every membership change) and per-member L1-registered full keys (any holder could sign decision-gated acts unilaterally); the per-member device+server split is the standard embedded-wallet architecture. The two L1 dependencies (signature scheme, actor key rotation) split off as Q30.
- Q31 — see [nodes.md §1](primitive/nodes.md#1-l1-node-types-the-shared-graph). L1 rules genesis **per record**: `mint` takes an *act* identifier, so a per-family reading would falsify the identifier algebra's arity. An act of a mint-capable family whose terminal target equals the mint of its own identifier is the genesis act and mints; an act of the same family toward an existing node mints nothing — it is an update record, the formation footing under [substrate.md §9](primitive/substrate.md#9-node-values-and-updates)'s per-family carriers. [layer1-interface.md §8.1](primitive/layer1-interface.md#81-acts-projections-partition-and-passivity) carries the rule.
- Q32 — see [auth.md "Tokens"](implementation/auth.md#tokens) ("Reuse detection" and "The security notice"). The promise gained its carrier as a narrow field: refresh-token reuse stamps `user_credentials.reuse_detected_at`, and the first successful login after detection carries the stamp as `LogInPayload.reuseDetectedAt` — read-and-cleared atomically behind the verified password, delivered exactly once, never on a refusal. Refresh-time codes stay collapsed into `REFRESH_TOKEN_INVALID` so the presenter — possibly the thief — never learns detection fired. Clients render a dismissible alert on the signed-in shell; the web keeps the stamp it received on the device, for the account it belongs to, until the reader dismisses it — across reloads and restarts — and a forgetting account's sign-out purges it with its other device-local flags. If more security-event kinds ever arise, the narrow field is removed in favor of a general security-event surface, not extended field-by-field. (The other gap the web port surfaced — a dedicated `RESET_TOKEN_INVALID` code — had already shipped with slice 1.1's custody change.) When revocation reasons landed (auth.md "Reuse detection"), a second notice kind — "you signed this device out from elsewhere" for benign owner-revoked replays — was considered and declined: those replays now refuse plainly without the theft alarm, and a distinct notice is exactly the general security-event surface this record reserves, so it waits until that surface is warranted.
- Q44 — raised and resolved in one design session (2026-08-27); the ruling is recorded in [design/readme.md §13](../design/readme.md#13-decided-in-design-sessions) until it moves into the product docs. **An anonymous or applicant reader's feed borrows a vantage point.** Ranking consumes only viewer-rooted forward paths and a guest has none, so a guest feed would have no order but newest. Decided: an invite link carries its inviter's perspective — the visitor browses the feed as the inviter sees it, which [auth.md](implementation/auth.md)'s "a frontend can serve any actor's view of it to any reader" already licenses; a bare arrival borrows the genesis moderator's view (a human account, never a system one); the borrowed view is always named on screen ("Browsing from @mira's view — join to build your own."), persists through the applicant days, and hands over at the member's first stance, on anyone — their own graph then exists, so their own feed does. No new exposure: everything a borrowed view reveals is derivable from the public record. Carriers to update at implementation time: [feed-ranking.md](primitive/feed-ranking.md) (the anonymous read path) and [auth.md](implementation/auth.md) (the applicant shell).
- Q43 — resolved in the compose design session (2026-08-27): **a creation batch is all-or-nothing.** The prepare quotes the whole batch and refuses it whole when the balance cannot carry it — an author never keeps a half-staged batch. On screen the count of signed actions is the only cost unit ("This creates 4 signed actions"), stated before signing with "they land together, or none does"; θ is never rendered, and the community pool that covers members' signings is named at the seal ([design/readme.md §13](../design/readme.md#13-decided-in-design-sessions)). The server-side cumulative pre-check is in implementation as of this ruling. Carrier to update: [api-spec.md](implementation/api-spec.md) (the write flow's batch semantics).
- Q45 — raised and resolved in the compose design session (2026-08-27); rulings recorded in [design/readme.md §13](../design/readme.md#13-decided-in-design-sessions) until they move into the product docs. **The compose flow's product rulings:** (1) a post's body is words OR media — one picture, a set, or one video with a cover — never both; words beside media go in the description; title and description stay optional. The current API (`content` required, `attachments` beside it) needs the XOR. (2) Media carries one crop per post: Tall 4:5, Square 1:1, or Wide 1.91:1, section chosen per picture. (3) A comment stays text plus optional media. (4) Authors can self-mark content sensitive with an optional public reason; the mark veils body and description per the per-field model while the title stays readable — a new field on the creation inputs and a policy for [moderation.md](instances/moderation.md)'s read-side flags. (5) Accounts carry a default-license setting (Public domain until changed) that the composer reads. (6) An edit is one batch: the content edit plus topic/citation adds and withdrawals sign together under the all-or-nothing rule. (7) Drafts are local-only, one per target, kept automatically on leaving. (8) The did-not-land notice (Q38) is a calm card in the shell naming the post, that nothing was spent, and that the draft is saved. **Ported:** (1) the body XOR to [api-spec.md](implementation/api-spec.md) and [post.md §1](instances/post.md), (2) the per-post crop to [design/readme.md §7](../design/readme.md#7-components), (3) the comment's text-plus-media asymmetry to [comment.md §1](instances/comment.md), (6)–(8) as built. (4) the sensitive self-mark shipped with the media slice ([moderation.md](instances/moderation.md), [api-spec.md](implementation/api-spec.md)). **Still unported:** (5) the default-license account setting, carried by the settings surface (design backlog item 20).
- Q46 — raised and resolved in the search design session (2026-08-28); rulings recorded in [design/readme.md §13](../design/readme.md#13-decided-in-design-sessions) until they move into the product docs. **The search rulings:** (1) The default result order is full-match tier then partial-match tier, each ordered by the viewer's ranker; the backend stays viewer-blind exactly as [feed-ranking.md §11](primitive/feed-ranking.md#11-where-ranking-runs) demands — the ranked default runs client-side or through the miner's `rankSearch` — and results the ranker cannot score (every path below dust) fall to newest-first behind a visible seam. The reader can swap the order to newest and toggle "show already seen" (default off since the feed-filter session, 2026-08-28 — what you've seen stays out until you ask for it back). (2) A **seen-list** exists: a card whose impression entered the viewer's viewport counts as seen. It is device-local session state, never a graph record ([graph-model.md](primitive/graph-model.md)'s rule stands); it is shared *transiently* with the viewer's chosen ranker — sent with requests, or held by a delegated miner, which sharpens Q25's "miner-held seen-list" from convenience to necessity: without it, a stable graph metric re-serves the same top results forever. graph-model.md's "the frontend keeps session data local" needs the refinement *local, shared transiently with the viewer's chosen ranker, never a record*. The feed shares this whole ordering section (order swap + seen toggle) — and, ruled in the feed-filter session (2026-08-28, backlog item 19), the full kind list too: messages, campaigns, and offers become feed-admittable kinds, one shared list on both surfaces, with "Profiles" as the on-screen word for the person kind everywhere. (3) The global index **grows**: proposals and campaigns become indexed, searchable kinds (their name-class field from the terms payload / display content). (4) **Scoped-search operators**: a query may open with `@handle` (author scope) or `#topic` (topic scope), and the remainder matches both the scoped author's own indexed content *and the indexed name of the target of their acts* — a comment found through its post's title, an offer through its item's name, a chat message through its chat's name — all as a relational join, with bodies staying unindexed. This returns comments, chat messages, and offers to scope for search *and* the reference explorer; the "casual conversation doesn't surface to strangers by keyword" rationale in [api-spec.md](implementation/api-spec.md)'s Search section survives narrowed (bodies still never match globally) and needs rewording. `search()` grows scope arguments; clients parse the operators. (5) Every result kind carries its viewer-relative rank on the row (quiet numbers; drill-down arrives with the Post Score screens); the unranked tail shows age instead — relative to one year, an absolute date past it. Carriers at implementation time: [api-spec.md](implementation/api-spec.md) (index, kinds, scope arguments, ordering prose), [miner-api.md](implementation/miner-api.md) (`rankSearch` + the transient seen-list), [graph-model.md](primitive/graph-model.md) (the session-data sentence), [hashtag.md](instances/hashtag.md) (topic-scoped search).
- Q28 — closed on both sides with the L1 author. **Standing:** v0.23's initiator-owned rebase compiles a Reference into standing only as a complete act through the source's view of its *author*, and self-reference is compiler-excluded. **Feed:** [feed-ranking.md §4](primitive/feed-ranking.md#4-the-path-set)'s two-channel rule — for a jailed reference author, the content-intrinsic channel never opens (author ≠ carrier author) and the initiator-owned channel crosses at the viewer's forward weight to the jailed author, which is dead. **Self-invitation is an accepted residual:** a confederate account reproduces the geometry legally, so no self-guard closes it; CoGra declines to render such interactions as read-side policy, and the earnings side is closed by economics.md's exclusion rules ([economics.md §8.2](primitive/economics.md#82-players-exclusions-sign)). Accepted leftover geometry, on record: the Invitation T-leg twin persists in the feed (hyper-edge legs traverse ordinarily; Marginal tier; severance cannot net the inviter's own leg, which falls inert only with its author's A-leg — [feed-ranking.md §3.2](primitive/feed-ranking.md#32-the-fold--per-author-net-stance)) — covered by the same read-side policy, with extending the two-channel rule to Invitation T-legs available if it ever matters — and a jailed author's minted Comments stay reachable via Review T-legs (commentary visibility, moderation's domain).

---

## Q30 — L1 key model: signature scheme and actor key rotation

**Where it shows up:**
[collectives.md §2](instances/collectives.md#2-custody) (custody),
[substrate.md §6](primitive/substrate.md#6-authoring-path-and-admission)
(client-signed authoring),
[auth.md "Key recovery"](implementation/auth.md#key-recovery),
[l1-swap.md §3.1](implementation/l1-swap.md#31-identity-and-who-may-sign-for-an-actor)
**Status:** open (the points below; the key change's direction is
ruled — jakob, 2026-12-04; the scheme is BIP-340 in the L1 team's
design)

### Context

Q29's custody resolution leans on two properties of L1's key
model that our docs nowhere pin down:

- **Which signature scheme does L1 verify?** The Collective
  custody model signs by per-member 2-of-2 co-signing
  ([collectives.md §2](instances/collectives.md#2-custody)); under a
  Schnorr-family scheme that is a standard threshold-signing
  configuration producing an ordinary signature.
- **Can an actor change its key while keeping its identity and
  standing?** Without it, a leaked key — above all a Collective
  creator's full key — is unfixable forever.

**What the planned network does**
([l1-swap.md §3.1](implementation/l1-swap.md#31-identity-and-who-may-sign-for-an-actor)).
The signature is BIP-340 on secp256k1 over BLAKE3 of the complete
act, under a key derived from a key document by a tweak
(`peer-network-rs` `adr/023-cryptographic-base.md`
``dec:crypto:base-library``; `adr/006-identity-adjudication.md`
``rule:identity:common-act-approval``, ``rule:identity:key-document-tweak``).
An Actor is its author token, named in acts by the hash of its Actor
document, so no signing key determines the identity. The keys that
count are the words of the token's latest counted window, any one of
them signing alone (`elements-oracle`
`docs/concepts/oracle/law/contract.md` ``def:oraclelaw:keys``;
`docs/concepts/oracle/law/reading.md` ``inv:oracleread:authority``).
Whoever can spend the token's output changes that list, effective
once a marker counts it; the law fixes no form for that control, a
movement can name a successor control, and "No recovery of control
is promised" (`docs/concepts/oracle/law/boundary.md`
``rem:oraclebridge:control``; `docs/concepts/oracle/mutations.md`
``sig:oraclemutate:author-continue``). The network's host admits by
the counted list and nothing else.

**Key change is CoGra's own rule.** The L1 team answered
(2026-12-04) that which key speaks for an Actor is the deployment's
own rule; the text prescribes none and does not comment on key loss
or theft. A burned amount never moves to another identifier, and a
landed act keeps its author. The direction is ruled and recorded in
[l1-swap.md §3.1](implementation/l1-swap.md#31-identity-and-who-may-sign-for-an-actor)
and [auth.md "Key recovery"](implementation/auth.md#key-recovery):
no key change at launch; a person's identity outlives their key, a
requirement built at the swap; the old key or a separate recovery
secret authorizes a change, the secret winning, never the login; and
a freeze by the key itself, soon after the launch.

**Interim realization (stand-in only).** The L1 stand-in's
handshake runs on Ed25519 signatures, SHA-256 salted hash
commitments, and canonical CBOR serialization
(`common::l1::crypto`), chosen so slice work can sign records today.
The network's BIP-340 replaces it at the swap.

### The question

- **Where decision 23's recovery secret sits.** Their design has
  nothing above control of the token. The secret either is, or
  guards, that control (then who holds control is Q68), or it stays
  CoGra-side with no effect on the network.
- **The freeze of a stolen key.** The network's host reads only the
  counted list, so a stolen key signs until a marker counts a list
  without it. Options: a refusal at CoGra's relay only, which stops
  only what CoGra relays; a new list by whoever controls the token;
  or both. And whether a freeze may also be triggered by the login —
  it helps a person who no longer holds the key, and gives CoGra's
  operator the power to silence an account.
- **A Collective's keys.** One declared key whose secret is split
  2-of-2 per member, as collectives.md designs — their text does not
  say whether a threshold-produced key can carry the key-document
  tweak — or each member's own key declared, which any listed key
  then uses alone, without the backend's contract check. And whether
  a Collective creator's control follows a person's rule.
- **The form of a key change:** the token movements and their
  screens, how the recovery secret relates to the recovery code, and
  what a person sees while a change waits for a marker.

---

## Q33 — Cross-device handshake continuation

**Where it shows up:**
[api-spec.md "The write flow"](implementation/api-spec.md#the-write-flow),
[web.md "The onboarding poll loop"](implementation/web.md#the-onboarding-poll-loop)
**Status:** open (deferred — revisit when multi-device onboarding pain is real, or at the substrate swap)

### Context

The approve step verifies the host-sealed act against handshake
material persisted on the device that pre-signed — device custody
is the anti-substitution guarantee. When a staged write sits at
`SEALING`/`AWAITING_APPROVAL` and the current device holds no
material (pre-signed in another browser; custody cleared), both
clients refuse with a synthesized `INTERNAL` "awaiting re-stage"
and wait: the staging garbage-collects after `gcAfterEpochs`, and
an approved application re-stages on a later status poll. Correct
and self-healing, but slow — and on web the second-browser case
is easier to hit than on Android. A write at `APPROVAL_UNCONFIRMED`
on such a device does not heal this way: its approval may have
reached the host, so it is never collected, and it settles only at
its landing.

### The question

A device holding the same restored actor key can verify the served
act's pre-signature over its pre-commitment under its own public
key: a valid pre-signature proves a holder of this key signed
exactly that pre-commitment. The served act carries neither nonce,
so that device can neither recompute the pre-commitment from the
body, payload and dependency list nor check the content commitment —
the first needs both the content and the dependency nonce, the
second the content nonce. The content nonce sits only on the
pre-signing device and in the API's staged write; the dependency
nonce is also held by the host. Approving from a second device
therefore needs both nonces to reach it, and it
widens the trust posture from "what THIS device signed" to "what
SOME holder of this key signed", so it is a deliberate design
change, not an implementation shortcut. The whole interim handshake
is stand-in-scoped (Q30); decide only if the wait proves painful
before the substrate swap.

---

## Q54 — Semantic verification of the payload envelope on clients

**Where it shows up:**
[android.md "The actor key"](implementation/android.md#the-actor-key--the-device-is-the-signer),
[web.md "Key custody"](implementation/web.md#key-custody--webcrypto),
[data-model.md "The payload envelope"](implementation/data-model.md#the-payload-envelope)
**Status:** open (parked hardening — the interim handshake is stand-in-scoped, Q30)

### Context

The host composes the proposal and the device signs it. The payload
is the Peer Content Envelope carrying the authored fields — title,
description, body, the media manifest, the author's sensitive mark.
Neither client's CBOR codec reads maps or tags, so both hold that
payload as opaque bytes and check it by equality against the bytes
they were served.

The approval checks are therefore positional: the returned act is
the one this device pre-signed, the host seal verifies, and both
commitments open over the bytes the device holds. A host that
composed an envelope other than the one the composer submitted
passes all four.

### The question

Whether a client should verify the envelope semantically — decode it
and re-derive it from its own composition inputs before pre-signing.
That costs map and tag reading in two hand-written codecs plus a
field-by-field re-derivation; the larger alternative inverts
ownership, with the client building the envelope and the host
relaying it. The whole interim handshake is stand-in-scoped (Q30),
and the substrate swap may move who composes a payload, so decide
before real value rides the handshake rather than now.

---

## Q36 — Owner-chosen default filter for the profile chronicle

**Where it shows up:**
[design/readme.md §7](../design/readme.md#7-components),
[api-spec.md "Queries"](implementation/api-spec.md) (`records`)
**Status:** open (deferred — slice 2.1 ships a fixed default)

### Context

The profile screen lists everything an actor did — the
`records(author:)` chronicle with filter chips (posts, comments,
everything; more kinds as slices land). Slice 2.1 lands every
visitor on the posts filter. The idea on the table: the profile's
owner chooses which filter visitors land on — "people coming to
my profile start at my posts, but they can check out everything
else."

### The question

Is the default-filter choice worth carrying, and if so where does
it live? It is public display state, which suggests a
`actor_profile_versions` column plus a guild-key field on the
profile payload (witnessed like the other display fields) — but
it could also stay a pure L2 preference. Decide when profile
usage is real.

---

## Q41 — A settled-content serving mode for the chronicle's targets

**Where it shows up:**
[api-spec.md "Cursors"](implementation/api-spec.md) (`records`, the
`includePending` convention)
**Status:** open (surfaced by the chronicle landed-only pass, PR #412)

### Context

The chronicle's switch is over *membership*: `records` lists a
record exactly when it is ordered fact, and `User.chronicle`'s
`includePending: false` drops the settling posts and comments
leading it. But a chronicle row points at a node, and a node read
is always current — a landed post carrying an unlanded edit serves
the pending version, marked PENDING. Content listings'
`includePending: false` also serves the version that landed, so the
settled graph is reachable through `posts` — but not by traversing
from `records` or `User.chronicle`.

### The question

Should the chronicle's *targets* grow a settled-content serving
mode — `User.chronicle`'s `includePending: false`, or a switch on
`records`, making traversed nodes serve the landed version — or is
membership the chronicle's whole contract, with settled reading
left to the content listings? Decide when a real reader wants the
settled graph through a profile.

---

## Q53 — What a redaction marks: the usage or the asset

**Where it shows up:**
[erasure.md §1](instances/erasure.md#1-per-content-removal),
[layers.md §5](primitive/layers.md#5-deletion-policy),
[data-model.md "Why parents point at attachments"](implementation/data-model.md#why-parents-point-at-attachments)
**Status:** open (deferred — whole-record removal is built and needs no per-usage mark; the direction below is ruled)

### Context

Whole-record removal is built: `removeContent` tombstones every
version of a removed post or comment through the version rows'
`redaction_reason` ([data-model.md "Display-content versioning"](implementation/data-model.md#display-content-versioning)),
and a picture only that record showed is held for the archive, not
marked. `media_attachments` carries the only `redacted_at` column,
for asset-level redaction, and nothing sets it yet.

The direction is ruled: **a redaction marks the usage, not the
asset**. The mark belongs on the post or comment version and its
gallery junction; the asset row and its bytes stay as they are,
because one asset can sit in several parents and a picture that must
go from one of them is innocent in the rest. A redacted gallery must
never leave an image permanently unusable everywhere it was used.
Asset-level redaction — the tombstone columns `media_attachments`
already carries — is reserved for the case where the bytes
themselves are the problem.

### The question

Which row carries a per-usage mark. The junction tables hold no
redaction columns, and a version row's tombstone blanks the whole
version, so a single gallery entry cannot be marked today; the
carrier is a schema decision the slice makes. Beside it: what the
bytes-are-the-problem case does to an asset's other parents — the
one case where poisoning every usage is the point, and the one the
asset row's own tombstone is for.

---

## Q25 — Standing miner delegation: a scoped credential or miner-held seen-list

**Where it shows up:** [miner-api.md "Delegation and trust"](implementation/miner-api.md#delegation-and-trust),
[feed-ranking.md §9.4](primitive/feed-ranking.md#94-the-already-seen-filter)
**Status:** open (deferred — miner rollout phase)

### Context

The v1 delegation model (Q24) is push-only: the viewer's private
inputs — the seen-list and the rank params — ride inside each
request, the miner holds no credential and no standing state, and
revocation is the viewer ceasing to call. The forwarding cost
(device fetches a backend-stored seen-list, then forwards it) was
accepted to keep the miner credential-free. Two stateful
alternatives were set aside rather than designed:

- **A scoped delegation credential** letting the miner read the
  viewer's `user_view_log` directly, cutting the device out of the
  per-request data path. Rejected for v1: [auth.md](implementation/auth.md)
  manages no delegation tokens, and a standing credential needs
  issuance, scoping, and server-side revocation the push model
  avoids entirely.
- **A miner-held seen-list** — the seen-list living with the
  delegate as its own storage home, the fullest expression of the
  decentralization vision for a viewer whose ranking already runs
  there.

### The question

When delegated miners are real, does standing delegation become
worth its machinery? Specifically: what a scoped, revocable miner
credential looks like in auth.md's session model; whether a
miner-held seen-list re-enters
[feed-ranking.md §9.4](primitive/feed-ranking.md#94-the-already-seen-filter)'s
storage-home list, and what compaction and multi-device sync mean
for it; and whether the answer changes the trust posture (today a
miner is indistinguishable from an anonymous reader).

### Constraints (from established principles)

- **Revocation must stay simple.** The push model's symmetry — the
  viewer stops calling, nothing to revoke server-side — is the bar
  any credential design has to clear.
- **The math is storage-agnostic.** The ranker takes a JSON
  list; where it came from must keep not mattering.
- **No new sensitivity claims.** Viewing history is no more
  sensitive than reaction history per the network's transparency
  posture; a credential design shouldn't imply otherwise.

### Related

Q24 (resolved — pinned the v1 push model), miner selection and
incentives ([miner-api.md "Out of scope"](implementation/miner-api.md#out-of-scope--miner-selection-and-incentives)
— same revisit trigger: someone actually operating a miner).

---

## Q15 — Federation between independently-bootstrapped L1 networks

**Where it shows up:** [data-model.md "Node identity strategies"](implementation/data-model.md#node-identity-strategies) (Type 2 and Type 3 federation notes),
[network.md §2](primitive/network.md#2-creation) (a fork sets its
own genesis)
**Status:** open (deferred — federation phase)

### Context

Within one PeerNetworks Layer 1 network, cross-instance identity
is solved by construction: every minted node is a
globally-identified L1 act shared by every L2 frontend over the
same records, and canonical-name Types converge by L1's identity
algebra with no reconciliation protocol
([hashtag.md §1](instances/hashtag.md#1-identity-and-the-naming-service)).
What remains open is the harder case: **two networks with
separate geneses** — a fork that set its own Charter
([network.md §2](primitive/network.md#2-creation)) or an
independently-bootstrapped deployment — later wanting to exchange
or merge content.

### The question

When two separately-bootstrapped networks begin to exchange data,
how do their spaces reconcile? Specifically:

- **Same-person claims.** The same person holds accounts on both
  networks. The client-held actor key makes a cryptographic claim
  the natural mechanism — the same key can sign on both — but
  what the claim binds (handles, standing, content authorship)
  and where it is recorded is undesigned.
- **Cross-network references.** A record minted on network A and
  cited from network B needs a network qualifier — minted
  identities are unique within one network's act order, not
  across orders.
- **Two-Charter reconciliation.** Each network has its own
  genesis, Charter, parameter schedule, and genesis actors;
  federation has to decide what, if anything, reconciles — and
  what "the genesis user" means when both networks have one.
- **Protocol surface.** Discovery, synchronization scope, and
  disagreement (network A severs an actor network B trusts).

### Constraints (from established principles)

- **No central authority.** Anyone can fork and self-host
  ([network.md §2](primitive/network.md#2-creation)); federation
  cannot depend on a central registry.
- **Append-only.** Per [layers.md](primitive/layers.md),
  reconciliation cannot retroactively rewrite local state; claims
  land as new records.
- **The census is closed.** No new L1 edge types can be minted;
  any aliasing or claim mechanism rides payloads on existing
  families, or lives off-graph.
- **Transparency.** Reconciliation choices (alias, claim, merge)
  leave a visible trace on-graph.
- **Severance is local to the severing community.** Per
  [feed-ranking.md §8.3](primitive/feed-ranking.md#83-cascading-severance--and-its-locality), the math is
  per-viewer. Federation should not import or export severance
  state automatically.

### Related

Q14 (resolved — sets up the per-type identity strategies; within
one network they need no cross-instance protocol at all),
[feed-ranking.md §8.3](primitive/feed-ranking.md#83-cascading-severance--and-its-locality) (cluster
severance — local to the severing community per principle, but
federation could change this).

---

## Q55 — Community pool splitting

**Where it shows up:**
[economics.md §7.2](primitive/economics.md#72-the-admission-fund),
[token.md §6.2](primitive/token.md#62-the-admission-fund)
**Status:** open (deferred — until a community wants its own pot)

### Context

A network runs one global admission fund: every settlement's
`admission_fund` carve pays into it, everyone contributes to it,
and it pays the community's admission burns. A community can leave
the global pot and run its own pool for its admission fees — one
network splitting into several community pools.

### The question

How does a split work? Specifically:

- **Leaving.** What act takes a community out of the global pot,
  under whose governance, and what it takes with it.
- **Routing.** Which pool a settlement's `admission_fund` carve
  pays into once more than one pool exists.
- **Governance.** Whether each pool governs its own
  `reserve_share`, generosity, and per-member caps, and how that
  sits with the network-wide pinned ceiling
  ([network.md §3](primitive/network.md#3-the-charter-anchor-and-the-parameter-schedule)).
- **Custody.** A community that splits off must appoint custody of
  its own pool's key; the global fund's key sits with the operator
  ([ledger.md "Keys"](implementation/ledger.md#keys)).

### Related

Q15 (federation — separately-bootstrapped networks coming
together; a separate concept from one network's pools splitting).

## Q56 — Swap-time seam exposure of the published interface quantities

**Status:** open (deferred — until the real Layer 1 swap)

### Context

The `L1Boundary` trait reads a balance and θ from the stand-in and
asks it to burn (`balance`, `current_theta`,
`request_admission_burn`, `burn_settlement`); the stand-in has no
chain behind them
([roadmap.md "The stand-in and the swap"](implementation/roadmap.md#the-stand-in-and-the-swap)).

On the planned network
([l1-swap.md §3.6](implementation/l1-swap.md#36-money)) each epoch
carries a frame of Actor names to cumulative burned amounts, and its
entering state carries the earlier debits and the in-force charge
(`peer-network-rs` `docs/design/act-epoch-concept.md`
``def:actepoch:frame``, ``tab:actepoch:state-checks``). Residuals are
exact and possibly fractional (``rule:actepoch:frame-checking``). No
read returns a balance or θ: closing values are computed, and a
published copy is a courtesy with no name assigned
(``rule:actepoch:computed-publication``,
``open:actepoch:accountability-occurrences``). A burn is counted by the
oracle when a marker reaches it, and a later frame reads it
(`elements-oracle` `docs/concepts/oracle/law/contract.md`
``def:oraclelaw:included-total``).

### The question

At swap time, what does `L1Boundary` expose of money, and what does
CoGra compute?

- **Balances, counts and θ.** Computed by CoGra from the epoch
  documents, for prepare's pre-check and any display; or read from a
  courtesy copy where the network's host serves one.
- **A burn's state.** Read from the oracle's publications for the
  person's token asset, or inferred from the frames of later epochs.
- **Fallback.** What the seam reports while a value cannot be
  established (Unavailable).
- **Burns beyond the admission burn.** CoGra has no member-facing
  top-up; the network lets anyone burn for a person's target
  (`elements-oracle` `docs/concepts/burn/README.md`
  ``def:burnmake:scope``). Whether CoGra offers a surface for further
  burns, and tops up existing accounts, is open.

### Related

Q55 (community pools); Q61 (when a counted burn is final for CoGra).

## Q57 — Batch atomicity if Layer 1 cannot back it

**Where it shows up:**
[api-spec.md "Conventions"](implementation/api-spec.md) (a prepare
may stage a batch),
[design/guidelines/copy-voice.md](../design/guidelines/copy-voice.md)
(the seals' `They land together, or none does.`)
**Status:** open (deferred — until Layer 1 shows it cannot land a
batch whole; the L1 team's design lands none whole, see the context)

### Context

Every seal that signs more than one act — a post with its tags and
citations, a reply with its citations, an edit's batch — promises
`They land together, or none does.` That promise **stands as a
guarantee** (jakob, 2026-09-30): the product is built to it, on the
expectation that the L1 team crafts batching of its own. The
contract today lands each act on its own ("no cross-record
atomicity"), and the Q43 pre-check prices a batch whole without
reserving anything, so the substrate does not yet back the promise.
The L1 team's design does not back it either: a mutation selects one
top-level field, "so a transport batch never implies an atomic domain
transaction" (`peer-network-rs` `adr/018-public-api.md`
``model:api:request``); a dependent act never lands without what it
depends on, and the act it depends on can land alone (the L1 team's
answer, 2026-12-02;
[l1-swap.md §3.11](implementation/l1-swap.md#311-batches)).

One constraint holds whatever the answer: **the mirror mirrors
every L1 record**. "We shouldnt break the guarantee that we mirror
L1" (jakob) — a fallback may never keep a landed record out of the
mirror.

### The question

If Layer 1 ends up unable to land a batch whole, how does CoGra keep
the promise? Two answers are on record (jakob, 2026-09-30):

- **The fallback concept.** The db marks each record as part of a
  bundle of N, and CoGra does not show a bundle until all N have
  landed — the mirror holds every record, and only what is shown
  waits for the whole bundle.
- **The copy retreats.** The seals stop promising what the
  substrate cannot back, then and not before.

"Not a bridge we need to cross right now" — the question opens only
when Layer 1's batching is known.

### Related

Q43 (resolved — a batch is priced whole before any of it is staged;
a pre-check, never a reservation).

## Q58 — The write rule's second gate on the surface

**Where it shows up:**
[api-spec.md "Errors are tiered"](implementation/api-spec.md#errors-are-tiered--transport-faults-vs-expected-outcomes)
(one `WRITE_RULE_FAILED` for the W1 solvency gate, the W2a stamp
wall, and the signing rate limit)
**Status:** open (deferred — until the real Layer 1 swap)

### Context

The write-rule pre-check refuses on W1 (solvency) or W2a (the wall
under which an actor's standing cannot write), and the signing rate
limit rides the same refusal. All three surface as the one
`WRITE_RULE_FAILED` code. On the stand-in every act's stamp is taken
as 1, so W2a passes trivially
([roadmap.md "The stand-in and the swap"](implementation/roadmap.md#the-stand-in-and-the-swap),
`crates/api/src/prepare.rs`): no MVP surface can show a W2a refusal,
and no test can provoke one.

**Rate limit and budget are two things.** A rate limit is CoGra's own
bound on how often something may be done — per hour, per day, per
IP, per account — and reads, checks and writes can all meet one. The
budget is what getting an act saved and approved on Layer 1 takes,
so only a write that carries an act meets it (a password change is
a write and no act). A rate-limit refusal and a budget refusal keep
their own names and their own words on the surface, and neither is
ever named as the other. Nothing of the split is built before the
swap.

### The question

When real stamps arrive at the swap, does a W2a refusal need its own
reading beside the budget's — and by what carrier do the refusals
reach the surface apart?

- **Split the code.** A separate error code per refusal — against
  "one code, one surface".
- **A gate field.** A typed value on the refusal naming which gate
  fired (solvency, stamps, rate limit), read by the product surface
  to pick its copy.
- **Keep one reading for the wall.** The wall's words are close
  enough to the solvency words that one copy family stays honest;
  the rate limit still reads apart.

Whichever carrier is chosen lands with its first provoking test,
which the real substrate makes possible.

### Related

Q56 (the other swap-time seam question).

## Q59 — Semi-passable Types: topic edges that route

**Where it shows up:**
[feed-ranking.md §4](primitive/feed-ranking.md#4-the-path-set)
("Types are sinks"; the topic T-leg's two channels)
**Status:** open (deferred — a stored option for the era when everyone
can tag anything; the sinks invariant stands until then)

### Context

Types are sinks: every path reaching a Type ends there, so a Type
ranks as a target — a topic page — and never transits. The stop is
CoGra's declared traversal policy, not a Layer 1 census fact. The
original gives a Type outgoing legs (Tag/T to a Type, Review/T to a
Comment, Reference/T to any passive node) and makes it a weak
router at the Marginal tier, never a sink; hard sinks are CoGra's
own overlay ([layer1-interface.md §8.7](primitive/layer1-interface.md)).

The admission-level sibling of the option below already exists:
third-party tags are read through their author, under the same two
channels as citations ([edges.md §3](primitive/edges.md#3-hyper-edge-families-cogra-authors),
the Tag row). Today the only thing that crosses to a Type is the
tagged content's own T-leg, and it lands and stops.

### The question

When tagging is open to everyone and a topic's crowd matters, does a
path get to cross a Type?

- **Semi-passable Types.** A path may cross a Type only along tag
  edges whose **author** the viewer reaches, at the viewer-to-tagger
  strength. A friend's tag sorts the feed through the topic; a
  stranger's tag routes nothing. Bot protection falls out of graph
  distance, with no extra rule.
- **Keep the sinks.** Types stay terminal. Topic-scoped browsing stays
  a named feed (§10), with Affinity as the follow gesture.

The sinks invariant is the decision in force; this entry stores the
alternative for the era when it is worth the trade, so the reasoning
is not lost.

### Related

Q34 (the current-topics fold, resolved — which Tag records a topic
surfaces).

## Q60 — A walk-back of an empty sign

**Where it shows up:**
[api-spec.md "The read-side bundle fold"](implementation/api-spec.md#the-read-side-bundle-fold)
(`StanceBundle.severed`, `severanceCost`, `Record.severed`),
[stance-control.md "Severance"](../design/guidelines/stance-control.md#severance)
**Status:** open (the API reads the case as saying nothing until ruled)

### Context

An empty sign is a `(0, 0)` opinion signed where nothing stands — no
record yet, or a bundle already walked back. It is an ordinary
record: the bundle counts it, stays at `(0, 0)`, is not severed, and
its walk-back stays available at the cost of one record. Severance
stays a `(0, 0)` landing over anything standing, and an empty-signed
standing is standing: a `(0, 0)` landing over it raises the walk-back
dialog, and `Walk it back` there signs one `(0, 0)` record.

The API reads `severed` off the newest record: the bundle nets to
`(0, 0)` and the record that brought it there said something. That
settles every ruled case and leaves one open: a `(0, 0)` record that
lands over a standing that already says nothing — the walk-back of an
empty sign. Every record involved is `(0, 0)`, so nothing that said
something was taken back, and the API reads it as saying nothing.

### The question

Does the walk-back of an empty sign read as severed?

- **No — it says nothing (built).** Nothing ever stood, so nothing
  was walked back, and "Walked back" stays severance's word for
  taking something back. The cost: the walk-back the dialog confirmed
  leaves the standing reading exactly as before, `Walk it back` is
  still offered at one record afterwards, and a second `(0, 0)`
  landing raises the walk-back dialog again — a loop with nothing to
  show for it.
- **Yes — read by replaying the history.** Each `(0, 0)` landing is
  read by what stood before it: over a standing it is a walk-back,
  over nothing or a walk-back it is an empty sign. This is the
  stance-control master's own model (`StanceControl.jsx`, `apply` and
  `applyEmpty`), and it ends the loop. It needs no stored flag — the
  ordered records decide it — but the reading becomes a run over the
  bundle's records in published order (the trailing run of
  `(0, 0)` landings and its parity) rather than the newest record
  alone, on the bundle and on every row.
- **Yes — by a stored act flag.** Mark the acts the severance gesture
  stages. The reading stops being derivable from the public records:
  a mirror rebuild or a third party replaying the chronicle cannot
  reproduce it, against "never treat CoGra's stores as authoritative
  about the graph", and a pick that walks back through an ordinary
  stance carries no flag.

### Related

Q11 (severance, resolved — the `(0, 0)` edge and zero-jail; the
routing math is the same for every `(0, 0)` bundle, whichever way it
reads).

## Q61 — The deployment's marker policy and finality-breach response

**Status:** open (deferred — to the preparation of the real Layer 1
swap; jakob, 2026-11-10)

### Context

The stand-in closes epochs on its own clock and every ingested epoch
is final at once
([roadmap.md "The stand-in and the swap"](implementation/roadmap.md#the-stand-in-and-the-swap)).

On the planned network
([l1-swap.md §3.8](implementation/l1-swap.md#38-epochs)) a marker on
the network's chain carries an epoch's root; "The marker after an
epoch commits to that epoch", so "The newest epoch can therefore have
several claims before the next marker exists" (`peer-network-rs`
`docs/design/store-truth-concept.md`
``assum:storetruth:commitment-boundary``). Frontier claims receive
"internal-consistency replay only"; once a later marker carries one,
carriage can be established for that exact epoch, and each later
reliance renews the history evidence (``rule:storetruth:frontier-claims``).
A dangling epoch is checked again "if and when the chain confirms
them again" (``dec:storetruth:side-branch-truth-basis``). "The oracle
layer supplies no finality depth"; "No such premise is selected here"
(``assum:storetruth:no-finality``). "Finality, intervention and
recovery are deployment subjects" (`elements-oracle`
`docs/concepts/oracle/law/boundary.md` ``rem:oraclebridge:branches``);
"the deployment owns its halt" (`docs/design/lineage.md`
``conv:lineage:paper-17``). Marker placement and cadence are open in
their development network (`adr/019-development-network.md`
``amend:devnet:marker-settlement``).

The paper v0.40.0 asks the realization to publish a finalization
depth (``cond:comparator:burn-finalization-depth``). A replacement
beyond it is a finality breach, and the paper "imposes no mandatory
network halt" (``rem:comparator:finality-breach-continuity``); a
deployment may re-anchor future entries
(``case:deployment:realization-observations-finality-breach-reanchor``)
or follow the changed history
(``case:deployment:realization-observations-finality-breach-follow``).

### The question

- **Who is the deployment.** Which party publishes the marker
  cadence, a finalization depth and the breach response, and where.
- **Which claims CoGra ingests.** Only epochs a marker carries; claims
  beyond them shown as pending; or claims ingested and rolled back
  when another is carried.
- **When a carried epoch is final for CoGra.** At once; after a
  number of later markers; or at a depth the deployment publishes.
- **Which breach response applies:** re-anchor or follow, and what
  the mirror does with epochs that leave the selected history — it
  "must never diverge".

### Related

Q56 (what the seam exposes of the realization); Q58 (the other
deferred swap question).

## Q62 — An authenticated carriage receipt

**Where it shows up:**
[layer1-interface.md §8.2](primitive/layer1-interface.md#82-the-write-dependencies-and-the-admission-handshake)
("Verified act": the seal does not attest carriage),
[data-model.md "Act payload carriage"](implementation/data-model.md#act-payload-carriage)
**Status:** open (parked — no carriage receipt is issued now; jakob,
2026-11-13)

### Context

The host's seal attests receipt, pre-commitment verification,
formation validity and salt addition; it does not attest carriage of
the content pair. The courtesy handshake has the party that accepts
carriage return an authenticated receipt, separate from the seal and
scoped to that party and object; it binds only a realization that
claims that standard
([layer1-interface.md §8.2](primitive/layer1-interface.md#82-the-write-dependencies-and-the-admission-handshake),
"Courtesy Handshake"). CoGra's API carries the content pair of every
act it relays: it runs the carriage checks before anything reaches
the host and refuses a failing pair as `BAD_INPUT`. It issues no
carriage receipt.

### The question

Does CoGra return an authenticated carriage receipt to the author
beside the seal — and if so, in what form?

### Related

Q63 (the payload mark of an act CoGra does not carry).

## Q63 — The payload mark of an act CoGra does not carry

**Where it shows up:**
[data-model.md "Act payload carriage"](implementation/data-model.md#act-payload-carriage)
(the payload mark),
[api-spec.md "The record"](implementation/api-spec.md#the-record) (`Record.payloadMarked`)
**Status:** open (deferred — until a second party writes to Layer 1;
jakob, 2026-11-13)

### Context

The payload mark is CoGra's, derived from its own carriage: a record
is payload-marked exactly when its act has a carriage row, full or
reduced. Layer 1 publishes no mark. CoGra runs centralized append
with decentralized carriage, and its API never relays an act whose
content pair fails a carriage check, so every act the API relays
with a non-empty payload is carried and marked. An act whose payload
CoGra does not carry — a CoGra actor writing through a third-party
Layer 2 — has no carriage row and reads unmarked today, so the folds
that read payload-marked records individually (ballots, edits,
membership records —
[substrate.md §9](primitive/substrate.md#9-node-values-and-updates))
do not read it as one.

### The question

How does CoGra read an act whose payload it does not carry? This is
decided only once a second party writes to Layer 1.

### Related

Q62 (an authenticated carriage receipt).

## Q64 — Whether ingestion checks that the carried pair opens the witness

**Where it shows up:**
[data-model.md "Act payload carriage"](implementation/data-model.md#act-payload-carriage)
(ingestion promotes the content pair)
**Status:** open (parked — ingestion checks nothing; revisited once a
second carrier exists; jakob, 2026-11-17)

### Context

A record's witness is its content commitment: the host forms it over
the act identifier, the pre-commitment, the content salt and the
content pre-digest
([layer1-interface.md §8.2](primitive/layer1-interface.md#82-the-write-dependencies-and-the-admission-handshake),
"Verified act"). CoGra's API forms the content pre-digest itself, from
the staged payload and the device's content nonce, and the host
commits to exactly that value, so the pair CoGra carries opens the
witness by construction. Ingestion copies the content pair and the
content salt from the staged row into `act_payloads`
(`content::promote_staged_carriage`) and recomputes nothing. A
mismatch would need the staged row to change between the seal and
the landing.

### The question

Does ingestion recompute the witness from the carried pair and the
content salt, and refuse to promote a pair that does not open it?
This is revisited once a second carrier exists.

### Related

Q62 (an authenticated carriage receipt); Q63 (the payload mark of an
act CoGra does not carry).

## Q65 — Known gaps in the seal leg

**Where it shows up:**
[architecture.md "The write path"](implementation/architecture.md#the-write-path),
[data-model.md "Staged writes"](implementation/data-model.md#staged-writes)
**Status:** open (parked — known gaps, accepted; jakob, 2026-11-17)

### Context

The seal leg records the device's pre-commitment, stages the pending
display rows, submits the proposal to the host and stores the sealed
act, each in its own step; nothing holds the staged row across the
call to the host (`relay::submit_pre_signed`). Four races follow.
Each needs two operations on one write to meet within moments; none
arises from normal use:

1. **A redaction between the host's seal and storing it.** The
   redaction reaps the staged payload while the host seals. Storing
   the seal then fails, because a reaped row holds no content salt
   (`staged_writes_reaped_conceals`), and a retry of the leg is
   answered `NOT_FOUND`. The act is sealed at the host and never
   approved, so it is never ordered; the write stays in `sealing`
   until the staged-write GC expires it. Nothing is exposed: the
   reaped row keeps no payload, content nonce or content salt.
2. **The same signed proposal submitted twice at once** (two tabs, or
   a resume beside the approval pad). Both submissions record the
   same leg and both reach the host, which seals the first and
   refuses the second as a conflict. The API then expires the write:
   its pending content leaves the screen, the device is answered
   `STAGED_WRITE_EXPIRED`, and the user redoes the write.
3. **An account deletion racing a profile update.** The deletion
   reads the account's Registration acts once, reduces them one by
   one, and its close blanks every profile row still open. A profile
   update that stages its pending row after the close is reached by
   neither: the row stays visible until the GC expires the write.
4. **A content removal racing an edit.** A content removal resolves
   the display entity it removes before its transaction begins and
   tombstones only an entity it found. A post or a revision staged
   after that resolution has its staged payload reaped, but its
   display row is not tombstoned: it stays readable as pending until
   the GC expires the write, and stays as a landed version if its act
   was approved before the reap. A removal by CoGra closes this for
   itself: its run is not finished while a version of the piece still
   shows its words, the next tick removes it, and the end of the run
   holds every picture of the piece that nothing else shows.

### The question

Whether to close these windows, which means restructuring the seal
step. They stay accepted gaps unless one turns out reachable in
normal use, or its outcome turns out unrecoverable.

### Related

Q64 (the witness check at ingestion).

## Q66 — Issuing a deferral's verdict to its author

**Where it shows up:**
[architecture.md "Write eligibility and account states"](implementation/architecture.md#write-eligibility-and-account-states)
(the W1 pre-check)
**Status:** open (parked — documented and asked of the L1 team;
nothing is built until the specification settles the duty's scope;
jakob, 2026-11-17; the L1 team answered 2026-11-23)

### Context

No closure rule has a host issue the verdict behind a rejection or a
deferral. Issuance is a courtesy standard: a realization claiming it
presents an existing comparison as a whole certificate to the party
the comparison measures, and promises neither a computation nor a
delivery hop
([layer1-interface.md §13.2](primitive/layer1-interface.md#132-replay-verification-and-verdict-certificates),
"Verdict Issuance"). An own-balance comparison measures the author
whose act it compares.

At close the stand-in orders an approved act only when its author's
balance pays θ. An act whose author cannot pay is left unwritten,
stays approved for a later close, and nobody is told. The seam
(`L1Boundary`) has no path from the host to an author for a verdict.
The case is rare: prepare refuses an insolvent author before signing
(`WRITE_RULE_FAILED`), so a deferral at close needs the balance to
fall between prepare and close.

### The question

If the host CoGra writes to claims the courtesy issuance standard,
is a deferral at close a rejection it covers, and if so, how does
its verdict reach the author — what the certificate names, and by
which channel? The L1 team answered (2026-11-23): where a host
claims the standard, an own-balance rejection reaches the author it
measures as a certificate, while a wait on an unsatisfied dependency
is no computed comparison and gets nothing. In the L1 team's design the answer to every hand-in is a receipt,
and Refusal 3 states "The applicable charge is not covered" at the
judgement's marker (`peer-network-rs`
`adr/006-identity-adjudication.md` ``tab:identity:act-receipt-cases``);
an act considered and then left out of an epoch gets no further
statement, and the same request handed in again gets a fresh receipt
(`docs/design/act-epoch-concept.md` ``rule:actepoch:act-resubmission``;
[l1-swap.md §3.5](implementation/l1-swap.md#35-issuance)). What stays
open is a deferral after a Considered receipt.

### Related

Q58 (the write rule's second gate on the surface).

## Q67 — How long the GC keeps the row of an act that may still be ordered

**Where it shows up:**
[data-model.md "Staged writes"](implementation/data-model.md#staged-writes)
(the reap),
[architecture.md "The write path"](implementation/architecture.md#the-write-path)
(step 5)
**Status:** open (deferred — jakob, 2026-11-20; the L1 team answered
the specification side 2026-11-23 and 2026-12-03)

### Context

A staged write that does not land is expired and, one window later,
reaped — unless its approval was sent (accepted by the host, or sent
with no refusal back): the host may still order the act later, so
such a write is never expired unless a dependency it declares is
dead, and stays whole in `staged_writes`, its content pending. An expired row that holds such an approval all
the same is kept by the reap as the act's structure, with its
dependency opening, and a non-empty payload it still held moves into
carriage. A write a redaction already emptied is kept the same way.

Either row stays for good, like a landed act's row. For an act the
host never orders, CoGra holds its structure, and its content unless
a redaction reduced it, with no end date. The author sees it in no
list. An account deletion and a redaction by act identifier reduce
its carriage row; nothing else removes either row. The interface
documents that only an approved verified act is eligible for host
ordering
([layer1-interface.md §8.2](primitive/layer1-interface.md#82-the-write-dependencies-and-the-admission-handshake),
"Approval witness"); it names no moment after which an approved act
can no longer be ordered. The L1 team confirmed that no such moment
exists (2026-11-23, 2026-12-03), and the specification treats an act
ordered after its content pair is gone as valid: a host can seal and
order an act while declining its carriage (``def:graph:verified-act``).
No act withdrawing an approved, unaccepted act is planned. A second
act formed under the same identifier can be accepted instead, after
which the first no longer can; forming it does not revoke the first,
and nothing promises which of the two is selected (the L1 team's
answer, 2026-12-03).

In the L1 team's design
([l1-swap.md §3.2](implementation/l1-swap.md#32-the-handshake-the-clients-speak))
"Pending receipt alone does not reserve or spend the slot", and a
changed act at the same (author, sequence) slot "is a competing
realization"; "An act is spent only when it is included", and an act
left out — for lack of money among other reasons — is reconsidered
when the same request is handed in again, with "No new act nonce or
signed request needed" (`peer-network-rs`
`docs/design/act-epoch-concept.md` ``def:actepoch:act-submission``,
``rule:actepoch:act-resubmission``). The stand-in reserves the slot
at sealing (`crates/l1-standin/src/seal.rs`, the persistence rule), so
a second act at a slot cannot happen on it today.

### The question

How long does the GC keep such a row? Four options are on the
table:

- **(a)** Keep it for good, as now.
- **(b)** Remove the kept row and its carriage row once the act can
  no longer be ordered. This needs Layer 1 to name that moment.
- **(c)** Remove them after a further window of CoGra's own. An act
  ordered after that window is a published record whose content
  nobody holds, the case the kept row exists to prevent.
- **(d)** The author ends it, through a kept write shown to its author
  and a removal or forget.

With it:

- **An act left out for lack of money.** CoGra hands the same act in
  again once a further burn for its author counts; or the GC ends it and a new prepare
  signs a new act, as now.
- **The stand-in's slot reservation.** The stand-in stops reserving
  the slot at sealing before the swap, so a second act at a slot
  behaves as on the network; or it stays until the swap.

### Related

Q65 (known gaps in the seal leg).

## Q68 — Key authority and the actor address at the swap

**Where it shows up:**
[l1-swap.md §3.1](implementation/l1-swap.md#31-identity-and-who-may-sign-for-an-actor),
[data-model.md](implementation/data-model.md) (the `actors` table:
key and address 1:1),
[auth.md "Application"](implementation/auth.md#application-the-applicant-state)
(the key ceremony)
**Status:** open (deferred — to the preparation of the real Layer 1
swap; the L1 team's repositories state the network's rule and name,
see the context)

### Context

CoGra's address is computed from the actor's Ed25519 key — hex of the
first 20 bytes of SHA-256 of the public key, a stand-in convention
(`common::l1::crypto::address_of`). Address, act author and signing
key therefore coincide, and the stand-in refuses to seal a proposal
whose key does not give the stated author.

On the planned network
([l1-swap.md §3.1](implementation/l1-swap.md#31-identity-and-who-may-sign-for-an-actor)),
an Actor is its author token, a single-unit asset on the network's
chain, and acts name it by the hash of its Actor document
(`peer-network-rs` `adr/006-identity-adjudication.md`
``def:identity:author-token``, ``dec:identity:actor-document-name``).
The keys that count are the words of the token's latest counted
window (`elements-oracle` `docs/concepts/oracle/law/contract.md`
``def:oraclelaw:keys``); their development-network record withdraws
converting its authority check into a paper author-authority case
(`adr/019-development-network.md`
``dec:devnet:author-authority-convertibility``). Burns target the
token's asset identifier, and "no new arbitrary or direct-key target
can be assigned" (``amend:identity:author-token-binding``). So
CoGra's address has no counterpart: the key-to-address rule leaves,
and the Actor name outlives every signing key, as jakob's requirement
asks (2026-12-04).

Control of a person's token sits with whoever can spend its output.
The oracle law tests no signature template for it
(``rule:oraclelaw:token``; `docs/designs/author-token/signing.md`
``arg:csigning:profile``), a movement can name a successor control
(`docs/concepts/oracle/mutations.md` ``sig:oraclemutate:author-continue``),
and "No recovery of control is promised"
(`docs/concepts/oracle/law/boundary.md` ``rem:oraclebridge:control``).
Their development network's wallet holds the token-control keys of
its own operation (`adr/019-development-network.md`
``rule:devnet:custody``); nothing in their text assigns control of an
application's people.

### The question

- **Who holds control of a person's token, and in what form.** The
  person's device; CoGra's server; a party outside both; or a form
  with more than one spend condition. Whoever holds it can replace the
  person's keys. CoGra promises that no user-owned secret is in its
  hands and that an exported key acts "even if CoGra disappears"
  ([auth.md](implementation/auth.md)); decision 23's recovery secret
  may sit here (Q30). Who issues the token and pays its chain fees
  follows.
- **Existing accounts.** No CoGra address or Ed25519 key carries over.
  - **Re-key every account.** A new key, token and Actor document per
    account, with its backup blob and device custody renewed.
  - **Start over.** Accounts re-run the ceremony on the new network
    (Q72).

### Related

Q30 (signature scheme and key rotation); Q72 (what of a stand-in
world moves to the network).

## Q69 — What the published record carries for the proposal signature

**Where it shows up:**
[l1-swap.md §3.3](implementation/l1-swap.md#33-the-published-record-and-the-epoch-package),
[layer1-interface.md §13.3](primitive/layer1-interface.md#133-the-replay-floor-and-the-declared-cases)
(the replay floor)
**Status:** open (deferred — to the preparation of the real Layer 1
swap; answered by the L1 team 2026-11-23, 2026-11-25 and
2026-12-02: their later text has no proposal signature)

### Context

The closure asks that each proposal signature verify "over the exact
bytes it covers, which include the stated author and act identifier",
and the envelope carries the public inputs those checks need
(``itm:graph:act-authentication-requirements-signature-verification``,
``def:graph:act-envelope``). The replay floor holds the signed
pre-commitment and its recorded signing key, so that the signature
verifies without any hidden opening
(``def:deployment:published-epoch-replay-floor``).

CoGra's author signs the pre-commitment, a hash over the encoded body
and the two pre-digests (`common::l1::proposal::pre_commitment`). A
record carrying the body, the pre-commitment, the signature and the
key lets a reader verify the signature over the pre-commitment, and
the host seal, which covers body and pre-commitment together, binds
the two; the approval witness covers the act alone. A reader cannot
recompute the pre-commitment from the body: the pre-digests are not
on the record, and the content pre-digest sits one layer under the host's blinding value. The
stand-in keeps no content pre-digest after sealing.

The envelope's field list does not name the pre-digests
(``def:graph:act-envelope``). The floor's own words ask that each
signature verify "over bytes that name the stated author and act
identifier" (``def:deployment:published-epoch-replay-floor``); for the
proposal signature a reader cannot check that without the two
pre-digests. One key for both signatures is a valid map: no text
requires the two keys to differ (the L1 team, 2026-11-23). The L1
team's later text has no proposal signature: the pre-commitment and
the author's signature over it are outside the specified
construction, extra data to which the text assigns no role in
closure, read by whoever relies on it (the L1 team's answers,
2026-11-25 and 2026-12-02).

The L1 team's design has one signature over the complete act and no
pre-commitment, pre-signature or seal; host construction and seal
have "no successor floor branch" (`peer-network-rs`
`docs/design/act-epoch-concept.md` ``def:actepoch:witnessed-act``,
``tab:actepoch:evidence-reasons``;
[l1-swap.md §3.2](implementation/l1-swap.md#32-the-handshake-the-clients-speak)).
On the network the question has no object; on the stand-in it stands
until the swap.

### The question

Does the record CoGra's acts produce carry the two pre-digests?

- **No.** The body binds the pre-commitment through the seal, and
  that discharges the check.
- **Yes, from the swap on.** Each act's record carries both
  pre-digests, so the pre-commitment recomputes from the record.
- **A new formation edition.** The author signs the body bytes
  directly beside the pre-commitment: a new edition on the server and
  both clients.

### Related

Q71 (what ingestion verifies).

## Q70 — The courtesy handshake standard and its request intent

**Where it shows up:**
[l1-swap.md §3.2, §3.4](implementation/l1-swap.md#32-the-handshake-the-clients-speak),
[layer1-interface.md §8.2](primitive/layer1-interface.md#82-the-write-dependencies-and-the-admission-handshake)
("Courtesy Handshake", "Requested Publication Intent"),
[data-model.md "Redacting an act"](implementation/data-model.md#redacting-an-act)
**Status:** open (deferred — to the preparation of the real Layer 1
swap; whether the network's host claims the standard is undecided,
the L1 team 2026-11-23)

### Context

The closure states the handshake's properties; the concrete
transcript is a courtesy standard that binds only a realization
claiming it (``def:graph:courtesy-handshake``). Its body carries an
opaque signed extension with the initial requested publication intent
per party (peek, store, serve, shelve, forget); an adopter answers
accepted values with receipts, accepts signed later requests with a
per-party sequence, returns one receipt for an identical retry, and
renders removed content by the courtesy erasure default (absent,
authored emptiness, unavailable, unknown)
(``def:graph:requested-publication-intent``,
``def:graph:canonical-erasure-default``).

CoGra's clients speak a transcript with the standard's structure and
CoGra's own tags and encoding, with no extension slot in the body.
Removal is a request in the author's authenticated session, an
engine's decision or an operator's command, carried out on CoGra's
carriage. CoGra renders by payload state, not by a forget request:
a reduced head stays the
head and renders absent, and a full-empty payload renders as
deliberately empty
([erasure.md §1](instances/erasure.md#1-per-content-removal),
[substrate.md §9](primitive/substrate.md#9-node-values-and-updates)).

The L1 team's design claims neither standard: the courtesy handshake
"supplies no closure conformance claim", and for its own payload
wishes "No conformance to ``def:graph:requested-publication-intent`` is
claimed" (`peer-network-rs` `docs/design/act-epoch-concept.md`
``rule:actepoch:host-conformance``, ``rule:actepoch:wish-nonce``). Its
body has no extension member (``inv:actepoch:no-extension``). A signed
payload wish asks the host to make a content opening readable (open)
or to remove its copies (close), with no carriage undertaking
(``rule:actepoch:payload-opening``); "Bare submission is still valid"
(``dec:actepoch:first-instance-handshake``;
[l1-swap.md §3.4](implementation/l1-swap.md#34-content-custody-and-removal)).

### The question

Does CoGra claim the courtesy handshake standard at the swap, and
does it use the network's payload wishes?

- **No.** CoGra realizes the closure properties with its own
  transcript, claims no courtesy edition, and documents its removal
  and its rendering as its own rules. In the L1 team's later text a
  deployment may declare that it does not adopt a named courtesy
  standard and edition; no form or place is prescribed for it (the L1
  team's answer, 2026-11-25).
- **Yes, with the API as the addressed carrier.** A new body edition
  with the extension on the server and both clients; removal as
  forget requests, signed or under equivalent attributable
  authentication, received at a declared authenticated carriage
  endpoint and each accepted value answered with an authenticated
  receipt (``def:graph:requested-publication-intent``); the rendering
  default follows.
- **The transcript, not the intent.** The network's transcript and
  tags, with no intent vocabulary. A body with no extension is a valid
  act; under an intent edition such a body establishes no intent until
  its controller sends an explicit authenticated intent message
  (``def:graph:requested-publication-intent``).

### Related

Q33 and Q54 (interim-handshake questions the swap may dissolve); Q62
(a carriage receipt).

## Q71 — What ingestion verifies of a host it does not run

**Where it shows up:**
[l1-swap.md §3.3](implementation/l1-swap.md#33-the-published-record-and-the-epoch-package),
[architecture.md "Record ingestion"](implementation/architecture.md#record-ingestion-the-mirror-contract)
**Status:** open (deferred — to the preparation of the real Layer 1
swap)

### Context

Ingestion checks that an epoch package has an order of record and
follows the mirror's cursor, then stores it
(`EpochPackage::check_order_of_record`, `mirror::ingest_epoch`). It
verifies no signature, seal, commitment or closure output: the
stand-in is CoGra's own host. The mirror "may lag, it must never
diverge". Layer 1 makes every binding value replayable from the
published record, and in the centralized phase verification is audit:
results apply before verification
([layer1-interface.md §5](primitive/layer1-interface.md#5-substrate-guarantees-what-layer-1s-infrastructure-postulates)).

The L1 team's design offers three checks, none a premise of another
([l1-swap.md §3.3](implementation/l1-swap.md#33-the-published-record-and-the-epoch-package)):
a static check of one epoch's own documents, which "A holder can
check ... without fetching its past or relying on a host service";
a comparison of a declared run of epochs, seam by seam; and the
oracle's comparisons of Order, Frame, Authority and Naming at a
marker (`peer-network-rs` `docs/design/act-epoch-concept.md`
``formul:actepoch:purpose``, ``rule:actepoch:parent-connection``;
`docs/design/oracle.md` ``inv:oracle:order``). Signatures under their
recorded keys are a separate check, outside closure
(``rule:actepoch:checking``).

### The question

Once the host is the network's, what does ingestion check before an
epoch enters the mirror, and what does it do on a failure?

- **The order of record only, as today.** The mirror trusts the host;
  anyone can audit it from the published documents.
- **Signatures.** Each witnessed act under its recorded key.
- **The one-epoch static check, or a declared run.** CoGra recomputes
  an epoch, standing included, before mirroring it, or compares
  consecutive epochs.
- **The oracle comparisons**, besides any of the above.

A refusal leaves the mirror behind the network; a flag mirrors what
the network published and marks it.

### Related

Q64 (the witness check at ingestion); Q69 (what the record carries).

## Q72 — What of a stand-in world moves to the network

**Where it shows up:**
[l1-swap.md §3.9](implementation/l1-swap.md#39-the-world),
[architecture.md "Genesis bootstrap"](implementation/architecture.md#genesis-bootstrap)
**Status:** open (deferred — to the preparation of the real Layer 1
swap)

### Context

A stand-in world holds accounts with their keys and addresses, a
mirror rebuilt from the stand-in's sequence, display content and
carriage keyed by act identifiers that carry stand-in addresses,
staged writes some of which the stand-in host sealed, the genesis
acts, admission funding credited as numbers, and values counted in
epochs at the stand-in's three-second clock — the staged-write GC
bound and the governed recency half-life
([feed-ranking.md §5.3](primitive/feed-ranking.md#53-recency)). Layer 1
records are permanent and the network's genesis is its own first
package. The tests run against the stand-in.

In the L1 team's design no CoGra address or key carries over (Q68),
and an Actor made in their test namespace has a different name from
one made for production: "Nothing beyond the Actor document binds the
successor name or approval to a network or run" (`peer-network-rs`
`adr/006-identity-adjudication.md` ``rule:identity:actor-document-context``).
Their development chain gives test coins to anyone, "not
availability, finality or production assurance" (`elements-oracle`
`docs/concepts/devchain/README.md` ``cav:devchain:offer``).

A body the network takes over without an intent vocabulary
establishes no intent under a courtesy edition until its controller
sends an explicit authenticated intent message, or a vendor adapter
interprets it under an explicit edition-specific interpretation and
controller authorization; an adapter cannot rewrite the historical
signature (``def:graph:requested-publication-intent``).

### The question

What does the network inherit from a stand-in world?

- **Start fresh.** A new genesis on the network; accounts re-run the
  ceremony, content is not carried, the stand-in world is archived.
- **Carry the accounts, not the graph.** Logins and handles stay;
  every actor is admitted anew on the network (Q68 decides its key);
  the graph starts empty.
- **Re-author the history.** CoGra's actors re-sign their acts on the
  network — which needs every author's key and moves every key of
  record, act time and maturity.

And with it: whether epoch-counted values are re-set for the network's
cadence, and what CoGra's tests run against once the stand-in is
gone.

### Related

Q68 (key authority and the address); Q61 (the deployment).

## Q73 — Pricing a mixed row at its dearest kind

**Where it shows up:**
[api-spec.md "Query budgets"](implementation/api-spec.md#query-budgets)
(a list of mixed kinds)
**Status:** open (deferred — the long-run pricing oracle, recorded
and not built; jakob, 2026-11-23)

### Context

A list of mixed kinds is priced at the sum of its kinds on every
row: async-graphql's complexity calculator opens a frame per field
only, so every inline fragment's fields add into the same parent,
and the per-field cost function receives the children already
summed. Pricing a row at its dearest kind therefore cannot be done
inside that function; it needs CoGra's own calculator in place of
the library's. It would buy mixed lists that carry whole cards in
one read, and the pages cut to ten for the budget — Saved,
History, the feed and the profile lists — back at twenty. It
costs a calculator CoGra owns on the protective boundary, where
an under-pricing bug is a hole in the budget.

### The question

When does CoGra replace the library's complexity calculator with
its own, pricing a mixed row at its dearest kind? Until then a
mixed list carries its rows light and whole cards are read by id.

## Q74 — Epoch numbers, landing times and the mirror rebuild

**Where it shows up:**
[l1-swap.md §3.8, §3.9](implementation/l1-swap.md#38-epochs),
[data-model.md "The record mirror"](implementation/data-model.md#the-record-mirror)
(the key of record),
[feed-ranking.md §5.3](primitive/feed-ranking.md#53-recency) (epoch age)
**Status:** open (deferred — to the preparation of the real Layer 1
swap)

### Context

CoGra keys the mirror on (epoch, position), advances its cursor by
one epoch, counts the staged-write GC and the feed's recency in
epochs, shows `Record.landedAt` from the stand-in's asserted instant,
and rebuilds the mirror by reading every epoch from the first.

The L1 team's design publishes none of these. The epoch document has
no counter or ordinal, and "Nothing that the static set is known to
carry determines the completed epoch ordinal" (`peer-network-rs`
`docs/design/act-epoch-concept.md` ``def:actepoch:epoch``,
``open:actepoch:state-provenance``). The boundary timestamp is
recorded only by a realization claiming the boundary conduct
standard, outside the static set, and logical time is an optional
summary outside it (``tab:actepoch:evidence-reasons``,
``def:actepoch:logical-time``). Reads promise no retention: "A scope
or manifest adds no guarantee of reachability or retention"
(`adr/018-public-api.md` ``rule:api:read-scope``). An epoch's entering
state covers only "the subjects this epoch touches", "without a
predecessor identity or an epoch number"
(``def:actepoch:carried-state``), so a rebuild from one recent epoch
is not a full rebuild.

### The question

- **Epoch numbers.** The position of the marker that carries the
  epoch; CoGra's own count of the epochs it ingests; or none, with the
  key of record, the GC bound and recency re-founded on something
  else.
- **A "landed at" time.** The host's recorded timestamp, where it
  keeps one; CoGra's own time of ingestion; or none.
- **The mirror rebuild.** From the first epoch, while the network
  keeps old epochs readable; or from a recent epoch's entering state,
  accepting that per-record history before it is lost.

### Related

Q61 (which claims CoGra ingests); Q72 (epoch-counted values at the
network's cadence).

## Q75 — Switching on the attempt rate limit for anonymous callers

**Where it shows up:**
[auth.md "The attempt rate limit"](implementation/auth.md#the-attempt-rate-limit)
(`RATE_LIMIT_ATTEMPT_ANONYMOUS`)
**Status:** open (only the switch-on, with the deployment's proxy work;
the rule is decided — jakob, 2026-12-15)

### Context

Every operation a signed-in caller sends spends an attempt, keyed by
the account. A caller without a live session is keyed by its network
address, and only once the address is the caller's own. The
server-side renders and the ranker container sign in as no one, so
under the account key they spend nothing.

The decision: `RATE_LIMIT_ATTEMPT_ANONYMOUS` stays `off`. The
deployment work switches it to `address` once the production proxy
passes on each caller's real address. An anonymous refusal takes the
same in-band `RATE_LIMITED` form as every other. Until then the auth
operations' own per-IP rate limits, the query complexity budget and
the HTTP stack's bounds are what limit anonymous callers.

### The question

When the deployment's proxy passes on the real address, the switch is
set to `address` and its first provoking test lands with it.

### Related

Q58 (rate limits and the budget are two things).

## Q76 — Whether reaching a chat or an item opens its messages and offers

**Where it shows up:**
[feed-ranking.md §4](primitive/feed-ranking.md#4-the-path-set)
("Messages and bids")
**Status:** open (deferred — revisited when chats and the
marketplace are worked; jakob, 2026-12-11)

### Context

A post opens its comments: every arrival at a post the one-act rule
leaves open continues along its comments' T-legs. A Send (Actor →
Chat → Message) and a Bid (Actor → Item → Offer) have the same
shape, but their T-legs cross only whole, so a message is reached
only through its sender and an offer only through its bidder. A
path that reaches the chat over one member's message, or the item
over one buyer's bid, goes no further into the others.

### The question

When chats and the marketplace are worked, does reaching a chat or
an item open its messages or offers the way reaching a post opens
its comments, or do they keep crossing only whole?

### Related

Q28 (the Invitation T-leg twin, also on a Chat).

## Q77 — The path shapes the one-act rule leaves open

**Where it shows up:**
[feed-ranking.md §4](primitive/feed-ranking.md#4-the-path-set)
("One act, whole"; "Edit legs"; "Messages and bids")
**Status:** open (the rule was ruled by jakob, 2026-12-11, and the
cited post on 2026-12-16; these five shapes are not part of it, and
the ranker keeps the behaviour it had before the rule for each)

### Context

One act, whole settles what an author's own act on their own node may
do, and what other arrivals at a node continue along — over a whole
comment or a citation of a post, among others. Five shapes fall
outside it.

### The questions

1. **An arrival over a second leg other than a whole comment or a
   citation of a post.** A message or an offer reached whole, or a
   cited comment, item or chat: does the path go on to its own
   citations and its comments, as it does from a cited post? Options:
   yes, like a cited post; or no, the path ends there. Today: yes.
2. **A comment's own author wiring it under another post.** X authors
   an ordinary-role Review placing X's comment C beneath Y's post P2.
   Options: C counts as one of P2's comments, so every arrival at P2
   reaches it; or only under its genesis parent, which needs the
   genesis parent in the slice. Today: the edit gate leaves the leg
   free from P2.
3. **Whose item it is.** "Created the middle node" reads the node's
   genesis author, so an Item that changed hands stays its first
   owner's. Options: the genesis author; or the current titleholder,
   which needs the title in the slice. Today: the genesis author.
4. **A message's or a bid's first leg alone.** A's Send ends at the
   chat, and a buyer's Bid at the item, so the chat or item is reached
   over it. Options: keep; or cross only whole, like the second leg.
   Today: kept.
5. **An Invitation's second leg**, once the ranker walks the family
   (refused today). Options: free, as the traversal table reads; or
   only whole, like a Send's. A Chat has no creator, so one act, whole
   never applies there.

### Related

Q76 (messages and bids), Q28 (the Invitation T-leg twin).
