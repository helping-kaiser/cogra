# Web App · `spec:implementation:web-app`

The second frontend: a TypeScript web app living in `web/`, serving
everyone the Android app doesn't reach — iOS and desktop users —
and giving CoGra linkable pages. Layout is phone-first; larger
screens get a usable, not yet polished, rendering.

| Concern | Choice |
|---|---|
| Framework | Next.js (App Router) + React + TypeScript |
| GraphQL client | Apollo Client; types generated from the exported `schema.graphql` via GraphQL Code Generator |
| Styling | Tailwind CSS |
| Ranking core | the `ranker` crate, compiled to WebAssembly (the browser stage of the device rollout) |
| Build | npm; Node LTS pinned in `web/.nvmrc` |
| CI | GitHub Actions, path-filtered alongside the Rust and Android jobs |

Compose Multiplatform's web target was considered and rejected: it
renders the whole UI into a canvas via Kotlin/Wasm — still beta,
and by construction unable to serve server-rendered, linkable,
unfurlable pages, which is half the point of a web version. A
native web app costs a second frontend codebase but buys real URLs.

## The contract — generated schema, generated types

Same machine-checked agreement as the Android app
([android.md](android.md#the-contract--generated-schema-generated-client)):
GraphQL Code Generator (client preset) generates typed operations
from the root `schema.graphql` — the one copy, no second schema
file. Generated code lands in `web/src/__generated__/`, is never
committed and never hand-edited; CI regenerates it on every run, so
a contract change shows up as a schema diff plus a TypeScript
compile error.

## Links unfurl — pages render on the server

Shareable links are a design goal: a CoGra URL pasted into a chat
carries a preview (OpenGraph metadata) and renders without
client-side boot. Next.js server rendering is the mechanism. It is
only the mechanism — which surfaces are viewable without a session
is decided per surface as slices land, not by the framework.

## The Rust core — ranking in the browser

The math lives once, in the `ranker` crate
([architecture.md](architecture.md#cratesranker)); the browser
binds it as a WebAssembly module, the same way the Android app
binds it through UniFFI. This is a later deployment
([miner-api.md "Transport"](miner-api.md#transport)); until then
the web app gets its ranked results through the backend API, served
by the standalone ranker container.

## Key custody — WebCrypto

The browser holds the actor key with WebCrypto — decided over a
Wasm-bound `common::l1`. The interim signing schemes are
stand-in-scoped and replaced at the substrate swap
([open-questions.md Q30](../open-questions.md#q30--l1-key-model-signature-scheme-and-actor-key-rotation)),
so a shared Wasm core would buy toolchain cost without a durable
implementation. The drift risk of a reimplementation — the
handshake's deterministic CBOR, tagged hashing, and Ed25519 in
TypeScript — is pinned instead by the golden vectors in
`client-crypto-vectors.json` at the repo root, exported from the
reference implementation in `common` (`make vectors`).

**The browser floor is WebCrypto Ed25519.** A browser without it
cannot hold a CoGra key at all, and the app says so rather than
letting the failure surface as something else: the ceremony
probes the capability before minting, and a verification that
cannot run raises its own error instead of answering "this
signature is invalid" — a false verdict that would spend the
write material it was checking. Reading and browsing need none of
it; only custody does.

The seed is generated as raw bytes — it must enter the
key-backup blob ([auth.md "Key recovery"](auth.md#key-recovery))
— then imported as a **non-extractable** Ed25519 `CryptoKey` and
persisted in IndexedDB: script injection can use the key while a
page lives, but cannot exfiltrate it. The raw seed is kept beside
it only while no backup blob exists — auth.md's "declining is not
final" needs the seed to enable or re-key a backup later — and is
wiped the moment a blob is uploaded; from then on custody is the
non-extractable key alone.

The ceremony keeps its new key at the typed-back press, before the
attach. When the attach is refused because the application was
approved meanwhile, the account's slot is put back as it stood
before the press — the earlier key with its parked blob and
handshakes, or nothing — in one transaction, so a key the account
never attached never stands as this browser's key
([RecoveryCode.md](../../design/designs/canonical/behavior/RecoveryCode.md)).
The roll-back happens only when the status does not show the new
key attached: an attach can land with its answer lost, and then the
account runs on the new key, which stays and is backed up.

Every IndexedDB identity record — key pair, retained seed,
pending backup blob, per-write handshake material, UX flags, the
draft and its sealed copies, kept picks, the device lock — is
keyed by the account it belongs to, never held in a
device-global slot
([auth.md "Multi-account device custody"](auth.md#multi-account-device-custody));
sign-out keeps each account's material in its own slot, and the
repair-attach re-attaches only from the signed-in account's slot
after verifying it against the account's attached key.

A "don't remember" account holds its
[device lock](auth.md#device-lock) as a non-extractable HKDF base
key while signed in. Locking drops the `CryptoKey` with the seed
it seals — a non-extractable key is still usable by any
same-origin script, so keeping it would leave the key usable
while locked — and writes the locked set, the draft's ciphertext
included, into the identity database in one transaction; the
unlock re-imports the key from the seed before the sign-in
commits its tokens.

A backed key has no seed left, so no lock can seal it. The
explicit sign-out purges it, since it survives in its backup. A
session ended elsewhere keeps it in place, because that event
never erases key material
([auth.md "Sign-out"](auth.md#sign-out)): the draft, kept picks,
parked blob and handshake material are locked, and the
`CryptoKey` stays in the identity database, unlocked. The app
refuses it — no custody read resolves to an account that is not
signed in, and every other account's reads resolve to its own
slot — until that account signs in again in this browser; then
it signs at once, with no restore. A kept key is not a locked
key: until then any same-origin script in this browser profile
can sign with it (never export it). "Non-extractable" binds
scripts, not the device: the Web Cryptography API places no
requirement on how a browser stores key material and says it may
be persisted to disk, "possibly unencrypted", within reach of
anyone with the browser's own privileges
([Web Cryptography Level 2, security considerations for authors](https://w3c.github.io/webcrypto/)).
No raw key bytes are kept for it.

That wipe shapes the settings backup surface. While the seed is
retained (backup declined earlier), enabling is one step: seal,
upload, wipe. Once a blob exists, replacing the code re-proves
the current one: the surface fetches the blob, opens it in
memory, re-seals the seed under a fresh code, and uploads — the
seed is never re-persisted. A browser that lost the code
therefore cannot re-key; that adds no loss mode, since without
the code the actor could never reach another device anyway.

Both surfaces that show a fresh code — the ceremony and settings
— render it through one component, which also carries the
write-it-down gate: the code is dismissed only by being typed or
pasted back ([auth.md "Key recovery"](auth.md#key-recovery)).
Its copy button needs a secure context, so where one is missing
the copy fails visibly rather than silently.

**A page cannot mark a clip sensitive**, so on Android the
browser's own copy confirmation shows the code where the app
masks it. The Clipboard API exposes no sensitivity hint —
[w3c/clipboard-apis#154](https://github.com/w3c/clipboard-apis/issues/154)
has asked for one since 2021 — and Chromium's flag is reachable
only from the browser's password UI, never from page script.
Copying from a password input does not reach it either; Blink
refuses to copy an unrevealed password field at all. The
exposure is bounded: the confirmation reveals the code at the
moment the code is already on screen, and what it costs is the
masking of the clipboard preview afterwards, not secrecy at the
copy itself.

The same wipe is what gates `/settings/key`
([auth.md "Key export"](auth.md#key-export)). With a blob in
place the export opens it under the current code and shows the
secrets from the in-memory seed, re-persisting nothing; while the
seed is still retained it simply shows them, since the seed
already sits in this browser's store and a prompt would prove
nothing.

The same export stands as a step wherever a key could be left
behind: in the sign-out dialog that asks about an unbacked key, on
`/settings/delete` above its commitment, on
`/settings/delete/pending` above `Cancel`, and on the frozen screen
above `Sign out`. One component draws all
of it (`lib/ui2/key-step.tsx`), with the custody gate above. It
holds the key in its own memory, tells its host no more than that
its fault stands, and drops the key with the surface or on an
account change; no answer beside it waits on a copy.

## Session tokens in the browser

The contract keeps tokens client-held (`refreshSession` takes
the refresh token as an input), so the browser stores the
rotating refresh token in persistent storage and the access
token in memory. The accepted XSS blast radius is a session —
revocable, rotating, reuse-detected
([auth.md "Tokens"](auth.md#tokens)) — never the actor key.

Concretely: the refresh token lives in `localStorage` — its
`storage` event propagates sign-out and rotation to other tabs —
and the access token lives in per-tab module memory. The XSS
exposure of `localStorage` and IndexedDB is identical, so the
choice is ergonomics, not security.

The auth phase (`resolving → signedOut / signedIn`) derives from
token presence alone, no `me` bootstrap — Android's `AuthPhase`.
Every call that needs a viewer, and every read a screen shows a
reader or a visitor, goes through Android's `AuthGuard`, the media
uploads included: on an UNAUTHENTICATED refusal, refresh once and
replay once; a still-unauthenticated replay is surfaced, never
looped. Where that refresh ends the session, a public read is asked
once more as the visitor the tab then is; a write never is. Bare are
the operations the server answers whatever token rides along, reads
only a signed-out tab asks, and best-effort reads whose miss shows
nothing. UNAUTHENTICATED arrives two ways, and the guard handles
both: a null on any viewer-scoped field — `me`, `viewerStance`,
every field the backend resolves against the viewer — and an
errors-array entry with `extensions.code`, the backend's only
emission for guarded mutations
([api-spec.md "Errors are tiered"](api-spec.md#errors-are-tiered--transport-faults-vs-expected-outcomes)),
which the outcome mapping synthesizes into the same refusal shape.

Two rules follow, and both are load-bearing. The null is lifted
**inside** the guarded block — a lift after `guard.run` returns
hands the guard a success carrying nothing, and nothing
refreshes. And a viewer-scoped read always asks the server: the
cache is keyed by query, not by viewer, so a cached answer
outlives the token gap that produced an empty one.

**The cache ends with the account.** Whenever the tab's active
account ends or changes — sign-out, a refused refresh, another
tab's sign-out or switch, a sign-in or join over a session — the
cache is reset, and a query answered after the account it was
sent as has ended is refused before the cache sees it. A post page
left standing at that moment drops the last reader's save mark and
reads the post again, and a save still waiting behind one in flight
is dropped, never sent as the next account's.

**A tab follows the browser's active account.** When the reader comes
back to a tab or presses in it, the tab asks the session store who is
active (`lib/session/tab-follows-account.ts`, from the gate in front of
the shell, `app/account-frozen-gate.tsx`). The account that opened the
tab's page finds it as it was, with what was typed in it. For any other
one the page goes, the press does nothing, and the tab opens at `/`. The
page that went never returns at its own address, whoever is signed in by
then, so a page that acts as it opens acts once. The way in and the pages
behind a reset or deletion link stand for no account and stay.

**A page that only sends the reader on asks until it is left.** The router
keeps one navigation on its way and drops it for a newer one, which may lead
to the address already shown. The landing and the root therefore ask inside a
transition and, still standing once it is over, ask again
(`lib/session/go-until-gone.ts`).

**A form belongs to the tab's own account.** The gate in front of the shell
keeps the account the tab was opened as, and the composer route, the post
edit, the profile edit and the picture flow take it from there
(`useTabOpener`, `lib/session/tab-follows-account.ts`), never from who is
active as they mount. A press asks whether that account is active now, so the
form goes on after another tab went to a second account and back. Each
request it sends has a hold of its own on the account
(`lib/profile/account-hold.ts`), and one the account changed under is not
gone on with.

**Nothing leaves a tab before its session has settled.** The
access token is per-tab memory, minted by a refresh, so a freshly
loaded page holds none: every read a surface starts on mount
would go out anonymous and be answered with the guest's view —
and those answers are viewer-shaped nulls rather than refusals,
so the guard gets no UNAUTHENTICATED to replay and nothing
refetches when the token lands. So the browser's request chain
awaits the guard's readiness before it decides whether a request
carries a token. A token in hand is refreshed there first once the
tab has held it to within 30 seconds of its lifetime. The lifetime
is the claims' `exp` less `iat` and the age runs from the moment the
token was received, so how far the device's clock is from the server's
does not count; a token that does not say is sent as it is.
Settled is not signed in: a token in hand, a refresh that produced
one, and a refresh that could not run are all settlements. After
the third the request goes out as the tab then stands: anonymous
where it held no token, with the old one where the refresh got no
answer.

**A request stopped for an expired token is not sent as anybody
else.** Where that refresh leaves another account's session
standing, or none, the gate stops the request and it fails: a
visitor's null would read as the account's own. The guard then
asks a public read again as the visitor where the session ended,
and nothing again where another account took over. The operations
no account asks are marked in `lib/api` and go either way: the
server's open table (`OPEN`, `crates/api/src/bearer_gate.rs`)
without the host key, which is read inside an account's signing
and stops with it. A picture or a clip waits out its refresh
before the upload is asked, so that the bytes are not sent twice;
it reaches the gate as a new request of the tab as it then stands.

**A query goes with a token of the active account.** Another tab's
switch or sign-out is in the session store before this tab hears of it,
and until then the tab holds a token of the account before. The server
answers as whoever the token names, so the request chain
(`lib/apollo-link.ts`) does not send a query whose token names another
account than the store does. It fails as the one stopped for an expired
token does, with no wait and no refresh, and nothing asks it again by
itself. Its answer is held to the account the token named too. A
mutation goes with the token the tab holds: binding it to the account
that pressed is its surface's part. The operations no account asks go
either way, and a token that names nobody is sent as it is.

**An account's own things are asked after as that account.** A tab
that holds no token cannot be told from a visitor's by its request,
and some of the nulls a visitor is given would be read as facts: a
staged write that is gone, a profile that is not there. Those reads
are marked in `lib/api` (`ASKED_AS_ACCOUNT`: the staged writes, the
reader's own profile and its standing) with the account they are
about, or as the one standing when they are asked. The gate sends
them with a token of that account while its session stands, and they
fail otherwise, as a request without an answer where only the token
is wanting. So a `Didn't sign` row stays, an approval keeps its
material on the device, and the own profile stands on its fault with
Retry. A row's Retry, a kept batch signed again and the parts of a
long upload are bound to their account the same way
(`lib/session/as-owner.ts`): each asks once the session has settled,
before every request. A part waits for a token that holds on the
budget it has for a dropped link, and the upload ends where another
account, or none, stands.

A signed-out visitor pays no round trip for it — the
stored refresh token is read synchronously — and the refresh
mutation itself is the one operation that does not wait, because
it is what readiness resolves to. The guard the surfaces hold and
the one the chain waits on are the same object, so a refresh
primed before an upload and the boot gate share one flight.

Refresh is single-flight at two levels. In-tab, concurrent
callers serialize on a mutex and a caller that finds the access
token already rotated skips the network. Cross-tab, the network
call runs under a Web Lock (`navigator.locks`) and re-reads the
stored refresh token first, so a consumed token is never spent
twice — accidental reuse would revoke every session. Web Locks
needs a secure context; without it the in-tab mutex still holds.
Only a `REFRESH_TOKEN_INVALID` refusal clears the tokens (the
global sign-out); transport failures and other refusals keep the
session — offline never signs out.

**A freeze replaces the shell.** While the signed-in account is
frozen ([auth.md "A frozen account"](auth.md#a-frozen-account)), one
screen stands in place of the whole app shell on every route
(`app/account-frozen-gate.tsx`, `app/account-frozen.tsx`); the
address stays, so the end of the freeze opens the app where it was.
One link in the request chain hears the freeze
(`lib/apollo-link.ts`): `accountFreeze` on the sign-in's, the
refresh's and the deletion standing's answers, and an
`ACCOUNT_FROZEN` refusal of any write, the video part route's 403
included. No surface handles that refusal itself: the write fails as
an unanswered one does and keeps what it keeps for its next try. The
refusal behind a mailed link is about the link's account and is left
out. The kind is kept per account in `localStorage` for as long as
the session lives (`lib/session/account-freeze.ts`), so every tab
follows it and a reload opens on the right screen; an answer sent
before the newest one heard is ignored. The end of a freeze is heard
the same way, by the read made when the page comes back on screen,
gets focus, or comes back online.

The ordinary screen's `Sign out` is Settings' own
(`app/(app)/settings/use-sign-out.tsx`), dialogs and clearing
included. A legal hold's ends the session and clears nothing.

The browser talks GraphQL same-origin: a Next.js rewrite proxies
`/graphql` to `GRAPHQL_URL`, so no CORS configuration and no
public endpoint variable exist.

**Every request is bounded by idleness, never by total time.**
A request with no byte moving either way for 30 s is aborted and
fails as a dropped connection does — no answer reached the
device; nothing re-sends it. Uploads ride `XMLHttpRequest` so
their body's progress counts; once the body has gone, the answer
gets 30 s plus the time its buffered tail (at most 256 KiB) could
still need on the wire at 8 kbit/s.
Operations whose server sends mail before answering get 90 s.
The figures live in `web/src/lib/api/bounded-fetch.ts`.

**The profile edit aborts a picture upload nothing waits on.** A
picked picture goes up as it comes back from its crop. Leaving the
edit, `Undo`, or a newer picture back from its crop aborts the
request itself: `uploadMedia` takes an `AbortSignal`, which rides
Apollo's `fetchOptions` down to the `XMLHttpRequest`. No answer of
an aborted upload reaches the screen. Once `Sign the change` is
pressed the upload belongs to the change, which goes on when its
seal closes. `Save` over an upload that is still running, or has
already failed or been refused, opens the seal on its gate: the
fields are never signed without the picture. The picture's own flow
follows the same rule: leaving it, or a newly framed picture's
upload, aborts the running one, and a pressed change keeps its own.
Only `Restore the key` on its seal's key-absent notice leaves the
upload running.

## Routes

The route map (Android parity per surface):

| Route | Access | Surface (Android counterpart) |
|---|---|---|
| `/` | public | Landing for a signed-out browser (web only); signed in: redirect `/feed`; the installed app signed out: redirect `/login` |
| `/login` | public; signed-in → redirect `/` | Login — sign in, plus the invite (`/join`) and feed-browse entries; the installed app's first screen signed out, there with no back arrow |
| `/reset` (+`?token=` pre-fills the confirm form) | public | PasswordReset |
| `/join` | public | InviteEntry — paste an invite to start an application; the link is checked here, and `JoinInvalid` stands in place for one that cannot be used |
| `/join/<link-id>` | public, SSR for unfurl | Join — the application form (the same form signed in, auth.md §Application); a dead link opened from outside lands on the feed or where the app stood |
| `/verify?token=` | public, sessionless | VerifyEmail — `Verified` here, `VerifiedApp` in the app; `VerifyExpired` for a dead link on both |
| `/vouch/<link-id>` | public | VouchAsk — the ask link's landing; the id is the capability, so nothing renders about the asker until the client's own check reads it |
| `/feed` | public | Feed — the chronological listing; the shell's root tab |
| `/explore` (+`?q=` restores the typed query) | public | Explore — search and the at-rest door; the shell's search tab |
| `/explore/topics` (+`?from=`) | gated | YourTopics — the viewer's held topics, a subpage of Explore |
| `/wallet` | public | Wallet — the coming-soon door; the shell's wallet tab |
| `/posts/<id>` | public | PostDetail |
| `/topics/<name>` | public, SSR for unfurl | Topic |
| `/trace/<id>` (+`?kind=`, `?from=`, `?settling=`) | public | ScoreTrace — the feed score's trace, four levels on one route |
| `/reel/<id>` | public | Reel — the stream of portrait and square clips and of clips whose post states no shape, drawing its own bar |
| `/u/<handle>` | public, SSR for unfurl | Profile(handle) |
| `/u/<handle>/opinions` (+`?tab=by`) | public | ProfileStances — the opinions page someone's figures row opens |
| `/profile` | gated | Profile (the viewer's own — the shell's profile tab) |
| `/profile/opinions` (+`?tab=by`) | gated | ProfileStances (the viewer's own) |
| `/profile/edit` | gated | ProfileEdit |
| `/saved` | gated | Saved |
| `/history` | gated | History |
| `/notifications` (+`?from=` names the root the bell was tapped on) | gated | Notifications |
| `/chats` (+`?from=`) | public | ChatsComingSoon |
| `/about` (+`?from=`) | public | About |
| `/terms`, `/privacy`, `/imprint` (+`?from=`) | public | Terms, Privacy, Imprint (the three legal pages) |
| `/compose` (+`?post=<id>` opens edit mode) | gated | ComposePost |
| `/kept-picks` (+`?from=`) | gated | KeptPicks — the kept picks' review and seal |
| `/key` | gated; key attached → redirect `/` | KeyCeremony |
| `/vouched-in` | gated | VouchedIn — the vouch-back's ceremony |
| `/invites` | gated | Invites |
| `/settings` | gated | Settings |
| `/settings/key` | gated | KeyExport |
| `/settings/backup` | gated | SettingsBackup — the recovery code |
| `/settings/whats-new` | gated | WhatsNew |
| `/settings/password` | gated | ChangePassword |
| `/settings/handle` | gated | ChangeHandle |
| `/settings/email` | gated | ChangeEmail |
| `/settings/email/applicant` | gated | ChangeEmail (an applicant's unverified address — one fresh link, no code) |
| `/settings/email/confirm` | gated | ChangeEmailConfirm — the code at the old address and the link at the new one |
| `/email-change?token=` | public, sessionless | ChangeEmailLinked — the new address's link; with no session it applies nothing and asks for a sign-in first |
| `/settings/delete` | gated | DeleteAccount |
| `/settings/delete/mail` | gated | DeleteAccountMail |
| `/settings/delete/pending` | gated | DeleteAccountPending — the grace period |
| `/delete-account?token=` | public, sessionless | DeleteAccountConfirmed — the deletion mail's link |
| `/restore` | gated | Restore |

Everything else 404. `/join`, `/vouch`, `/verify`, `/reset`,
`/email-change`, `/delete-account`, `/posts/<id>` (with
`?comment=`), `/u/<handle>` and `/topics/<name>` are the doc-fixed
link URLs ([auth.md "Link URLs"](auth.md#link-urls)), each opened in
the app where one is installed. The web app serves a
`robots.txt` that disallows every crawler from the whole site, and every
response carries `X-Robots-Tag: noindex` — a crawler that obeys `robots.txt`
never fetches a page and so never sees the header; the header is for the others.

Content reads are public — the per-surface decision "Links
unfurl" above defers: the graph is continuously readable by
anyone, without an account
([graph-model.md "Core principles"](../primitive/graph-model.md#1-core-principles)),
so `/feed`, `/posts/<id>`, and `/u/<handle>` render for anonymous
visitors, with the write affordances (comment box, reply, edit)
swapped for sign-in entries. Every write surface stays gated; the
landing and the login screen carry the browse entry so
an anonymous visitor finds the public read without an account.

The shell is the bottom bar
([design/readme.md §7](../../design/readme.md#7-components)), rendered from the root
layout so it frames the read surfaces across the public tier and
the `(app)` group alike — `/feed`, `/explore`, `/wallet`, `/posts/<id>`,
`/u/<handle>`, `/trace/<id>`, and the signed-in `/profile`, `/saved`,
`/history`, and `/notifications`. `/reel/<id>` draws its own bar on the
stream's ground. The task flows (`/compose`, `/profile/edit`,
`/settings` and its subpages, `/invites`, `/key`, `/restore`) and the
auth surfaces (login, join, vouch, reset, verify), like `/about` and the
legal pages, stand without it.
One frame for every viewer: an anonymous visitor gets the same
bar on the public read surfaces, its account-needing slots
(compose, profile) opening the join prompt in place — sign in or
keep browsing — never bouncing the read. The account-status
banners
(the security notice, the application cards, the member status)
ride the feed and the own profile. Settings hangs off the
profile's gear; invites is a standalone entry on the own
profile.

A link opened over the app returns to where the app stood
([design/readme.md §4](../../design/readme.md#4-visual-foundations),
*Navigation*): on Back the invite form and the ask read this window's
history through the Navigation API and return to the nearest page
beneath them (`web/src/lib/ui/link-return.ts`). Over nothing, and in a
browser without the API, the arrow is a link to the feed.
The invite door over a signed-in account closes the same way.

Gating is client-side — tokens are client-held, so the server
never knows the auth state. The `(app)` route group's layout
guards the gated routes and replaces a signed-out visit to
`/login`; a route's membership in the group is the gate, so the
public read surfaces live outside it. The gated read surfaces outside the group (`/profile`, `/saved`,
`/history`, `/notifications`, `/explore/topics`) replace a
signed-out visit themselves. Phase flips replace the location,
never push — the
Android navigation parity. Web deltas from Android: `/invites`
renders the applicant lock in-page (the URL is directly
addressable).

### The root and the landing

`/` is the one route whose answer depends on who opens it and from
where:

| Reader | Sees |
|---|---|
| Session not read yet | an empty frame, never the landing |
| Signed in, in a browser or the installed app | the app: `/feed` replaces the location |
| Signed out, in a browser | the landing, in place |
| Signed out, in the app opened from the home screen | `/login` replaces the location |

The session and the installed app are the browser's to say: tokens
are client-held, and the installed app is the `standalone` display
mode the manifest asks for, read in one place
(`src/lib/session/installed-app.ts`). The visitor's device is read on
the server from the user agent, so `/` renders per request. It only
reorders and hides the ways onto a phone; an unknown one gets them
all.

The landing is the one surface drawn for a wide window too, from
900px (the `wide:` breakpoint); everything behind its doors stays the
phone column.

**The landing loads nothing from another host and counts, tags or
reports nothing about its visitors** — the Privacy Policy's promise.
Its drawings are inline, its font is the root layout's self-hosted
one, and its QR code of `https://cogra.me` is computed on the server
by [`uqr`](https://github.com/unjs/uqr), pinned exactly, never
fetched; no encoder reaches the browser. `uqr` is MIT, typed, has no
dependencies, and returns the bare matrix the page draws itself (13.8M
weekly downloads in the week of 2026-12-15, npm registry download
counts); `qrcode` has more, 43.3M, but installs the dependencies of
its command line along.
`landing-private.test.tsx` holds the whole page to it.

### The entrance

Sign-in, the invite door with `JoinInvalid`, and the join form carry CoGra's
head (`src/lib/ui/entry-head.tsx`), drawn by the landing's own walk and
wordmark components. The full head, on sign-in and the door, stands on the
brand wash behind the header with the form on a sheet over its foot
(`TaskPage entrance`); the quiet one, on the join form, stands behind the
inviter's picture. Both are still and hidden from assistive technology.

Where their arrow leads:

| Screen | Back |
|---|---|
| Sign-in in a browser | the landing, `/` |
| Sign-in in the installed app, opened from inside | the bare feed, `/feed` |
| Sign-in as the installed app's first screen | no arrow: this screen is its root |
| Sign-in opened from the join form over a signed-in account | that form |
| The invite door | the landing; over a signed-in account, where the app stood |
| `JoinInvalid` | the landing |
| The join form | the door for a link pasted there; otherwise where the app stood, or the feed |

In the installed app system Back on sign-in opens what the arrow links to
(`src/app/login/system-back.ts`, on the wizards' stage history); on the first
screen it stays the platform's, and a browser tab keeps its own Back
everywhere. The first screen is the one with no place of the app beneath it in
this window (`src/lib/ui/link-return.ts`); a browser without the Navigation API
cannot say, and there the installed app's sign-in keeps no arrow and its own
Back.

A dead invite link opened from outside never shows `JoinInvalid`. A guest
lands on the landing, `/`, or in the installed app, whose root it is not, on
`/feed`. A signed-in reader returns to where they were, or to `/feed` where
nothing is beneath. The shell's carried snackbar, mounted on every route, says
`This invite link has expired.` once (`src/lib/ui/carried-snackbar.tsx`).
A place in another document of the tab takes the words across the page load
in `sessionStorage`.

### The legal pages

`/terms`, `/privacy` and `/imprint` are one reading page
(`src/app/legal/`), readable signed in or signed out. **The text is the
API's, never the client's**: `Query.legalDocument`
([api-spec.md "Legal texts"](api-spec.md#legal-texts)) serves it, and a
read that brings none says so over `Retry`. The page shows the version in
force. The Terms and the Privacy Policy open in English, and one quiet line at
the text's top brings the German text of the same version in its place, where
one is published (`src/lib/legal/language.ts`). The Imprint, titled
`Impressum`, shows both at once, the German text first, with no such line and
no Contents row. A read the server answered with an error says
`That didn't go through. Try again.`; only a read with no answer says that the
server cannot be reached. A press of `Retry` leaves the line standing for
200 ms, then `Loading…` takes its place until the answer, as on the reset
link's check and on a post, a profile or a tag page that could not be read.

**A Terms version that waits for the account** (`User.termsToAccept`,
[auth.md "Accepting the Terms"](auth.md#accepting-the-terms)) stands in its
place for that account, from whichever door but the join form's, with
`Accept` at the text's end
([TermsAccept.md](../../design/designs/canonical/behavior/TermsAccept.md)).
The text and the waiting version come from one read, `TermsForAccount`; a
signed-out reader's page never asks, nor does the page the join form opens,
directly or by way of the Privacy Policy or the Imprint: the form accepts the
version in force, and each legal page's address hands on the form its trip
began at. `acceptTerms` names the version whose
text is shown, and the page then returns to where its back arrow leads,
under `Terms accepted.` on the shell's snackbar. A failed press reads its
line by cause above `Accept`. A `BAD_INPUT`, a newer version announced
meanwhile, says nothing: the page reads the text again in place, and a
newer version than the one that stood is shown from its top, its title
holding the focus.

The body is Markdown, drawn by
[`react-markdown`](https://github.com/remarkjs/react-markdown) as React
elements, with tables from `micromark-extension-gfm-table` and
`mdast-util-gfm-table`, all pinned exactly. What it draws:

- sections (`##`), subsections (`###`), paragraphs and hard line breaks;
- **bold**, *italic*, and links: into the same text, to another legal page
  (`/terms`, `/privacy`, `/imprint`, by path or in full at `cogra.me`), to an outside page
  in a tab of its own, and to the reader's mail (`mailto:`);
- bulleted and numbered lists, nested, and block quotes as set-apart blocks;
- tables, stacked at every width: a row is a block, its first cell a bold
  line, every other cell under its column's name.

`src/app/legal/legal-shape.ts` gives the parsed text this shape. **The text's
own list of contents**, its first heading over a list of nothing but links
into the text, is not drawn: the folded Contents row stands in its place, with
one jump for each `##`. **A heading's anchor is GitHub's**
([`github-slugger`](https://github.com/Flet/github-slugger)): lower case,
punctuation dropped, a hyphen for each space, `-1` on a second heading of the
same words, so `## 4. What stays — and what goes` is `#4-what-stays--and-what-goes`.
A jump moves the page and never the address, so Back leaves the page.

Anything else keeps its words and loses its look, so no word of a legal
text goes missing in silence: raw HTML and footnote marks stand as the
characters typed, a picture as its description, a link to a section the text
does not have as its words. A mail address opens the reader's mail, marked as a
link (`<privacy@cogra.me>`) or written bare, except in a code span; a bare web
address stays words.

The back arrow follows the door (`?from=`): `Back to settings`, a plain
`Back` to the join form or another legal page. A page whose address names no
door goes back to the page beneath it in the window, and to the root over
nothing. A page left for another keeps the reader's place, language and open
Contents row for its entry in the window's history
(`src/lib/legal/reading-place.ts`); a browser without the Navigation API opens
it at its top again. The join form comes back with every field as it was left, from About as from a legal
page; its passwords and date of birth make that one trip in memory, never in
an address or in storage, and are dropped when the trip ends any other way
the app can tell: a way out of the form, a move to a page that does not lead
back to it, another invite, an account change.

**The line of three doors** (`Imprint`, `Privacy Policy`, `Terms`;
`src/lib/ui2/legal-doors.tsx`) stands in key places only: the landing, sign in,
About CoGra signed out, the three legal pages, and the foot of the guest's ask
to join or sign in (`src/lib/ui/join-prompt.tsx`), whichever screen it rose
over. `src/lib/ui2/legal-doors-hosts.test.ts` fails when another screen draws
it. A door's address names nothing about the screen it stands on. Sign in,
About and the screen beneath an ask are left with `src/lib/legal/left-screen.ts`
for the one trip, in memory and by their history entry, so Back finds the
fields, what the screen had read and the place; Back to an ask also raises the
ask again, over the comments sheet it stood on
(`src/lib/ui/returned-ask.tsx`). The trip leads through legal pages alone: a
move to any other page drops what was held.

The join form's date of birth is three typed fields, sent as one
`YYYY-MM-DD`. The client decides only whether the date exists, a four-digit
year included, and a date more than 120 years back does not; the age check is
the server's ([auth.md "The age check"](auth.md#the-age-check)).

### The way back to a thread over a list

A door followed in the comments sheet over the feed, Saved, History, a
profile's posts or a tag's page comes back to that list with the sheet over it,
both where the reader left them (`src/app/comments/thread-over-list.ts`). The
arrow's address names the post and the comment, and is the list's own again once
the sheet stands. Where the list no longer holds the post (a reload, a shared
link, its pages let go), the same address opens the post's page with its thread
up. The browser's own Back finds the sheet by its history entry; a browser
without the Navigation API finds the list without it.

Over the post's own page and the stream, a thread the address landed on and the
reader then closed stays closed on the way back to that history entry
(`src/app/comments/thread-closed.ts`). The entry's own state says so, not the
address, which the router may answer from what it rendered before. The page
heeds it only where the browser already stands at the address it is rendered
for: the router renders a door's page before that page's entry stands, and the
entry still on screen speaks for the page the door was pressed on. On the
post's page a tapped row that names that same comment asks for the thread again:
it rises, landed at the comment.

### Hidden people in an open thread

The API leaves the reader's hidden people out of a thread's pages and
counts, and still serves each of their comments by its id
([api-spec.md](api-spec.md)). The comments sheet
(`src/app/comments/comments-sheet.tsx`) works on top of that:

- **Drawing answers the tap.** A hidden person's rows stay in the
  sheet's state and are not drawn, so a hide and its Undo need no
  read and keep every row's place.
- **A door's comment stands.** A comment the thread is opened at, and
  each one it hangs under, is looked for in the pages and read by id
  where the first page does not hold it, then set in the thread's
  order by the time it was written (`thread-rows.ts`). It stands by
  id: the same person's other comments stay out.
- **The server's part is read again once it has the act.**
  `HiddenSet.membership` moves when the confirmed set changes, in this
  tab or found changed by a later read. The open thread and its
  unfolded branches are then read as far as they were loaded and
  swapped in one step; any change to the rows meanwhile drops the
  answer and starts it over.
- **Comment counts follow.** The posts read so far are marked, and a
  marked card reads its own count when it is in view
  (`src/lib/hidden/comment-counts.ts`).

## The onboarding poll loop

The poll/sign loop that advances an application is app-scoped,
above any one screen ([auth.md](auth.md) — the applicant browses
while it runs). The web loop mirrors Android's `RegistrationFlow`
semantics — the cadence is an implementation choice, mirrored for
parity, not doc-fixed:

- One pass: poll the viewer status → branch (member / sign the
  staged Registration / landing awaited / the applicant cards,
  with a silent repair-attach when the server lost the key
  proof). The loop never uploads a backup: only the recovery-code
  screen's typed-back press does
  ([RecoveryCode.md](../../design/designs/canonical/behavior/RecoveryCode.md)).
- Cadence: 3 s while the wait is on a machine (landing, a
  transport retry), 30 s while it is on a human (verification,
  approval). `ensureAdvancing()` starts the loop
  or pokes a running one into an immediate pass — called whenever
  a proof just changed server-side.
- The loop is onboarding-only: it ends for good at member and at
  a device rejection. A one-shot landed signal fires only for a
  landing the loop watched live. Web addition: sign-out resets
  the loop; the next session starts clean.
- Handshake material lost (a staged write at `SEALING` or
  `AWAITING_APPROVAL` with no local nonces — pre-signed in another
  browser, or custody cleared): the device refuses with a
  synthesized `INTERNAL` "awaiting re-stage" and keeps polling;
  the staging garbage-collects and the approved application
  re-stages on a later poll. A write at `APPROVAL_UNCONFIRMED` with
  no local nonces is answered the same way, but is never collected:
  it waits for its landing. Cross-device continuation is parked
  in [open-questions.md](../open-questions.md).

Member-time prepares — the approval vouch, reciprocation — never
join the loop: the surface signs inline within the user action
and reports the outcome there (Android's post-member model:
event-driven, no background fetch). Material a failed signing
leaves parked surfaces on Home as a resume card.

The signing orchestration lives in `src/lib/signing/` (write
signer, registration signer, flow) over the custody store in
`src/lib/identity/`; handshake material — the proposal, the
content nonce and the dependency nonce, and the pre-signature,
keyed by staged-write id — persists in IndexedDB before the
submit, so the approve step recomputes both commitments from what
THIS browser pre-signed across page reloads. One write signer serves
the whole app — `resume()` spans every persisted handshake,
whichever surface started it.

## Design guidelines

[design/readme.md](../../design/readme.md) is the design system both clients
implement — colour tokens, type, shape, motion, components,
copy rules, and the stance control. Read it before writing UI.
Web-side: the Material 3 roles land as CSS custom properties in
`globals.css`, shared components live in `src/lib/ui/`, and a
raw Tailwind palette class in a component is a bug — screens
read roles, never colours.

**Long text a person typed never covers another element**
([design/readme.md](../../design/readme.md) §13). A box that wraps it
wears `WRITTEN` (`src/lib/ui/written.ts`), which breaks an unbroken word
anywhere, and hands its words to `nameInText` (`src/lib/ui/names.tsx`),
which keeps a handle or a tag one unit; a one-line place wears
`truncate` and keeps the whole value as its text. A comment's words go
through `mentionsInText` instead, the same units with each handle in
`primary`.

**Transport faults never blank loaded content** (the shared rule —
[android.md "Degrade, never crash"](android.md#degrade-never-crash)):
a read surface that already holds content keeps showing it when a
refresh or page fetch fails; the full transport error is reserved
for the nothing-loaded state. The fault surfaces where the failed
fetch was requested — a failed refresh on a non-blocking banner
above the content, a failed page fetch in place of the load-more
control, message plus retry; a failed submit is a composer error
beside its button, never a read fault. The fault reflects the
last *completed* fetch — it clears on success, never eagerly at
fetch start, so a failed retry never flashes the error surface.

**A render that throws ends on the crash page**, one line and `Reload`
([AppCrash.md](../../design/designs/canonical/behavior/AppCrash.md)).
`src/app/global-error.tsx` is the app's one error boundary: it stands
in the root layout's place, with its own document, styles, font and
theme. No route has an `error` file, because Next.js draws one inside
the layout above it, so inside the shell and its bottom bar.

## Media

**`next/image`** draws every served asset — Next.js's documented
image primitive, and the one that gives reserved space for free.
Tiles use `fill` inside a wrapper carrying a CSS `aspect-ratio`
from `options.aspectRatio`, with `sizes` stating the widths the
layout actually asks for so the optimizer serves one of them
rather than the largest.

- **`alt` comes from `altText`,** and a decorative asset takes
  `alt=""` — the documented correct value, not an omitted
  attribute and never a filename.
- **The media origin is declared, and the bytes are fetched as
  stored.** `url` is absolute and points at the media store, so
  the origin is configured as a `remotePatterns` entry scoped to
  `/media/**`; in development the dev server also proxies
  `/media/*` to that origin, so a phone on the LAN loads pictures
  from the same origin it already trusts instead of a second one
  it does not. The tiles themselves pass `unoptimized`: the
  composer re-encodes to WebP at display size before upload and
  the server keeps that single rendition, so the optimizer would
  re-encode bytes that need no work — and it refuses the
  private-IP origins the dev topology uses.
- **A gallery is a pager, not a grid.** Every picture in a post
  shares the post's one crop shape, so multiples render as one
  frame at that shape, swiped, with dots below carrying the
  position. The swipe is not the only route: the strip is a
  labelled, focusable group and the arrow keys, Home and End move
  through it, with `prefers-reduced-motion` dropping the smooth
  scroll. A comment's pictures never crop, so they share a fixed
  square frame and each whole frame is fitted inside it.
- **A clip nobody can see never plays.** A route change unmounts the
  page it leaves (`cacheComponents` stays off, so the App Router keeps
  no hidden page), and the clip's stage pauses it on the frame it
  reached; a sheet or a dialog over the surface and a hidden page
  (`visibilitychange`) pause it too. So every list that draws clips
  wraps them in a `StageHost`: a clip outside one hears no layer.
- **A clip the browser paused by itself stays stopped until it is
  pressed** (`device-stops.ts`), as after another app took the sound.
  A `pause` counts as the browser's when the app's last word on the
  element was play, so every pause of the app's own goes through
  `pauseByApp`.
- **Coming back to a post is not opening it** (`stage.ts`). The page is
  built anew either way, so the detail remembers how its clip stood as
  the page went, under the post's address with its `from`: a clip that
  stood still stands, one that was playing resumes.
- **A device-local preview is a plain `<img>`.** The crop step's
  source is an object URL the optimizer cannot fetch, so it is
  not asked to; `next/image` is for what the server serves.
- **Cropping is [`react-easy-crop`](https://github.com/ValentinH/react-easy-crop),**
  pinned exactly, and the boarded chrome — shape chips, caption,
  filmstrip — is drawn around it. It is the most used maintained
  React cropper by a wide margin (3.36M weekly downloads against
  react-cropper's 432k in the week of 2026-08-23, npm registry
  download counts), MIT, TypeScript-typed, and current at 6.2.3;
  react-cropper still depends on Cropper.js 1.x while Cropper.js
  itself is at 2.x. Two of its defaults carry the design:
  `objectFit: "contain"` shows the whole picture at rest and lays
  the crop rectangle inside it, and that rectangle is recomputed
  from the media whenever the shape changes — so no shape is ever
  framed against a previous crop. `onCropComplete` reports the
  framed rectangle in the source's own pixels, which is what the
  encoder bakes; the wizard stores that rather than a viewport
  offset, so a draft framed on a phone still encodes correctly in
  a wider window.
- **Pictures are processed in the browser before upload,** on the
  same envelope Android uses: long edge capped at 1080, WebP at
  quality 0.8, the author's crop baked into the pixels. The
  re-encode carries no metadata forward, so EXIF — location,
  device serial — is gone before upload, and the server strips
  again rather than trusting it.
- **The stream fits a clip by its shape** (`streamFit`). A clip of
  9:16 or taller, or within one percent of 9:16, fills a stage that
  is taller than wide, cut evenly at its sides where the stage is the
  taller shape and above and below where the clip is; on a stage at
  least as wide as tall it stands whole, as tall as the stage. Every
  wider clip stands whole. The fit is CSS alone, a size container
  query on the stage, so nothing measures it. Every other surface
  keeps its own fit.
- **The last-clip notice has one condition** (`saysLastClip`): the
  end of a list, a list of one clip included. A stream opened on one
  post as its own view (origin `door`: a landing, a notification, a
  shared or cold link) is no list and says nothing.
- **The platform's share sheet pauses the stream's clip** through the
  opinion pad's covering layer (`useCoversSurface`), held until
  `navigator.share` settles, the only word a page gets on that sheet.
  Where the link is copied instead, nothing pauses.
- **A sensitive veil never unveils at one press.** Every veil hands its
  tap to one gate in the app shell (`VeilGate`): a signed-in reader is
  asked `Show sensitive content?` (`Show` unveils the post for the
  session, `Always show` also turns the account's switch on), a guest is
  asked to join and never unveils. What a reader unveiled ends when the
  tab's active account ends or changes. `Always show` unveils at once and
  turns the switch on in the tab only when the write has gone through; a
  write that fails says so on an error snackbar with `Retry`, inside the
  sheet where the veil stands in one. Settings' switch asks before it
  turns on, saves optimistically, and turns off at one tap.

## Installing to the home screen

The app is installable: `src/app/manifest.ts` (Next's manifest file
convention) carries Chromium's install criteria — a name, a 192px
and a 512px icon, `start_url`, `display: standalone` — and the
launch's two colours below; install needs no service worker. The
icons are rendered
from existing assets, never redrawn: the tile (`icon.svg`) for the
`any` icons, and Android's adaptive launcher icon for the `maskable`
one, so the installed web app wears the native app's icon.

**Settings offers it.** `Add CoGra to your home screen` leads the
Clearing data group where the browser can install the app and does not
run it installed. How it installs is read in one place
(`src/lib/session/install-app.ts`):

| Browser | How it is known | The tap |
|---|---|---|
| Chromium: Chrome, Edge, Samsung Internet, on a phone or a desktop | it fires `beforeinstallprompt`, once, usually at page load | the browser's own install prompt |
| Safari on an iPhone | its user agent, matched whole; no API says it | the dialog with the steps (`SettingsInstallHelp`) |
| Any other, a page inside another app, and the installed app | neither | no row |

An iPad reports a Mac, and an iPhone asked for the desktop site does too,
so neither is recognised. The root layout mounts `InstallOfferKeeper` so
the event is heard on whichever page the visit began. It is not
cancelled: the browser's own install hint is the browser's to show. An
offer is spent by its prompt, and the row goes until the browser makes
another. The dialog stands on a history entry of its own
(`src/lib/compose/stage-history.ts`), since Safari's Back is a step in
the history and would otherwise leave Settings.

**The status bar takes the app's ground.** The app respects the
status bar's strip — nothing is drawn under it — and colours it with
the theme the app paints, as the Android app does (its system-bar
law, `SystemBars.kt`). The strip's colour is the document's one
`theme-color` meta, which on a phone colours the status bar and
overrides the manifest: the page's `background` role for the painted
theme (Auto follows the device, a theme chosen in Settings wins
either way, a change applies at once), and black while the stream or
the full-screen media viewer stands, whose own content still stops
below the bar where there is one. The head script writes it before
the first paint and `StatusBarSync` keeps it in step
(`src/lib/settings/status-bar.ts`);
in an ordinary browser tab the same meta tints Chrome's toolbar. The
manifest cannot say light or dark, so its `theme_color` and
`background_color` (the launch splash) are both the light theme's
`background` role. The colours are pinned to the token file by
`status-bar.test.ts` and `manifest.test.ts`.

**Only the fullscreen viewers turn.** Held sideways, the installed web
app stays upright on every screen but the fullscreen viewers of
pictures and videos (jakob 2026-12-22). The manifest's `orientation`
holds it, and the viewer lifts it: it takes the browser's real
fullscreen, the one state in which a page may choose its
orientation (W3C Screen Orientation, "Interaction with Fullscreen
API"), and allows every one
(`src/lib/ui2/media/viewer-fullscreen.ts`). Fullscreen also hides
the status bar. Closing the viewer leaves fullscreen, and leaving
fullscreen the system's way closes the viewer. The turn that opens
the viewer over a landscape clip's detail reaches the page only
where the screen itself turns, so in the installed app the clip's
tap and the fullscreen toggle are the ways in. A browser tab and
iOS cannot be held upright: there every screen turns, and the
viewer opens inside the page, as it does in the installed app when
the browser refuses fullscreen.

## Accessibility

Part of the bar from day one, never retrofitted: every page
lands with semantic HTML, ARIA where semantics fall short, and
keyboard operability, alongside its tests. A drag gesture always
has a non-drag equivalent: the crop frame takes focus and is
framed with the arrow keys, `+`/`-`, and Home, which a visually
hidden description spells out — the canvas draws no framing
controls, so the route is offered without painting one. The
cropper brings the arrow keys itself; zoom and recentre are added
over it, because pinch-to-zoom is a gesture like any other and the
library has no keyboard route for it.

## Layout

- `src/app/` — routes (App Router); pages stay thin.
- `src/lib/` — Apollo wiring, domain helpers, shared UI.
- `src/lib/crypto/` — the vector-pinned client crypto
  ("Key custody" above).
- `src/lib/graphql/` — operation documents; codegen output goes to
  `src/__generated__/`.

Structure firms up as slices land — nothing is scaffolded ahead of
the surface that needs it, mirroring the Android module rule.

## Tests

Tests ship with development, per the shared rule:

- Components and helpers: Vitest + React Testing Library — the
  setup Next.js documents.
- Network: mocked at the HTTP boundary with MSW against the
  generated operations (the web twin of Android's MockWebServer).
- Crypto: golden-vector tests against the repo-root
  `client-crypto-vectors.json` ("Key custody" above).
- End-to-end (Playwright) is added when there are flows worth
  driving, not before.

## Rules

`web/CLAUDE.md` carries the web-specific assistant rules; the root
[CLAUDE.md](../../CLAUDE.md) holds the shared ones.
