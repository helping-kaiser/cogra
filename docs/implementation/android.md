# Android App · `spec:implementation:android-app`

The reference frontend: a native Android app living in `android/`,
sharing this repository with the backend
([architecture.md "Repository layout"](architecture.md#repository-layout)).

| Concern | Choice |
|---|---|
| Language / UI | Kotlin + Jetpack Compose |
| Design language | [Material 3](https://m3.material.io) — what Compose's component library implements; the system built on it is [design/readme.md](../../design/readme.md) |
| GraphQL client | Apollo Kotlin, generated from the exported `schema.graphql` |
| Ranking core | the `ranker` crate, bound via UniFFI |
| Build | Gradle, multi-module |
| CI | GitHub Actions, path-filtered alongside the Rust jobs |

A pure-Rust Android UI (Dioxus, Tauri Mobile, Slint) was considered
and rejected: a social app leans on platform machinery — push
notifications, share sheets, camera, deep links, accessibility —
where Kotlin is first-class and Rust UI toolkits are still young.
Rust enters the app where it pays: the math core.

## The contract — generated schema, generated client

The backend exports its async-graphql schema as `schema.graphql`,
checked into the repo; CI fails when the export drifts from the
checked-in file. Apollo Kotlin generates the typed client from that
same file. Frontend/backend agreement is machine-checked at build
time — an API-surface change shows up as a schema diff and a client
compile error, not as a runtime surprise.

**The request bound.** A request with no byte moving either way for
30 s ends as no answer: the same failure a dropped connection gives,
never re-sent by itself. The bound is idle, never total, so a slow
upload that keeps moving runs as long as it needs. After an upload's
last byte the answer gets 30 s plus the body's drain time at 1 000 B/s
(at most 256 KiB of it, so never past about five minutes); operations that send mail before answering get
90 s. The figures live in `core:network`'s `RequestBound` and match
the web client's.

**The profile edit aborts a picture upload nothing waits on.** A
picked picture goes up as it comes back from its crop. Leaving the
edit, `Undo`, or a newer picture back from its crop cancels the
upload's coroutine, and Apollo cancels the OkHttp call with it. No
answer of an aborted upload reaches the screen. Once `Sign the
change` is pressed the upload belongs to the change, which goes on
when its seal closes. The picture's own flow follows the same
rule: leaving it, or a newly framed picture's upload, aborts the
running one, and a pressed change keeps its own.

**A failed picture stays part of the change.** Save over an upload
that already failed or was refused opens the seal, whose gate reads
the failure at once. Nothing is prepared or signed until `Retry`
brings the picture up, or `Undo` on the edit takes it back.

## The Rust core — ranking on the device

[miner-api.md "Transport"](miner-api.md#transport) pins where `rank`
runs: never in the backend, but in a standalone ranker container on
the server or on the viewer's own device. The math lives once, in the
`ranker` crate ([architecture.md](architecture.md#cratesranker));
the device stage binds that crate into the app through
UniFFI-generated Kotlin bindings, and the in-process call uses the
logical contract directly — `rank(slice, params)`, no wire form.

E2EE chat crypto ([chats.md](../instances/chats.md)) lands in the
same Rust core when chats are implemented: client-side crypto is
written once, in Rust, and bound to every platform the same way.

## The actor key — the device is the signer

The app is where the member's actor key lives: it mints the key
and address as a logged-in step of the application
([auth.md "Application"](auth.md#application-the-applicant-state)),
attaches only the public halves, offers the recovery-code backup
at key creation (encrypt locally, upload only ciphertext — the
sealed blob uploads immediately after the attach;
[auth.md "Key recovery"](auth.md#key-recovery)), and signs both
steps of every write — the proposal pre-commitment, then the
approval witness over the act the host sealed — its body and both
commitments, not the seal
([substrate.md §6](../primitive/substrate.md#6-authoring-path-and-admission)).
The key leaves the device only when its holder asks it to — on the
`KeyExport` screen, or in the key step (`KeyStep`) of the surfaces
that can leave the key behind: signing out without a backup, the
deletion request, its grace page and the frozen screen. Both are gated
on `BiometricPrompt` with the device credential, over a `FLAG_SECURE`
window ([auth.md "Key export"](auth.md#key-export)), and never send it
over the wire. `KeyExport` opens once the unlock has passed on the page
that leads to it, and shows the key at once; the pass is spent by the
opening and is worth nothing to a later process, so a page the system
restores asks for its own. A kept key that will not open is said in
one line, the same on `KeyExport` and in the step, and no unlock is
asked where the store already says so; `Sign out without a backup?`
then leaves out the sentence that claims this copy. Without a key here
the step draws nothing and `KeyExport` leads with the notice to restore
it, or, once a dead lock's notice told this device that the only key is
gone, that the account can't sign anymore: `Got it` keeps that one fact
in the account's own slot. A store that cannot be read at all draws no
step, and behind the unlock leaves the button that asks again. One
holder, `KeyExportViewModel`, keeps a shown key in memory only, until
its surface closes or the active account changes.
The step answers nothing to the surface it stands on, so none of
that surface's acts can wait on the unlock or on a copy. The same gate
stands in front of replacing the recovery code, so no single tap
destroys a backup. A displayed code is dismissed only by being typed
or pasted back, and the copy button beside it flags its clip sensitive
([auth.md "Key recovery"](auth.md#key-recovery)); both live in
`core:designsystem`, since the ceremony and settings show the
same code the same way.

An applicant's immediate account deletion (`DeleteApplicantAccount`)
follows the "don't remember me" opt-in of the account that pressed it
([auth.md "Sign-out"](auth.md#sign-out)). Once the server has answered
that the account is gone, the session ends, and a flagged account's
things then leave the phone in one edit, locked or in the clear: its
copy of the key, backed or not, the draft, kept picks, `Didn't sign`
rows, did-not-land cards and the rest of its slot. A remembered
account keeps them all. The removal names the account, so no other
slot is touched, and it does not run when another account is signed in
by then. A session that ends any other way never removes them.

The app pre-signs each act under two nonces drawn independently —
a content nonce and a dependency nonce — and keeps both on the
device until approval; the sealed act the host returns carries
neither nonce and no payload. Before it signs an approval the app
checks that the material it holds is its own — the proposal's
author is this actor, and the held pre-signature verifies under
this key — and then the returned act: it carries the body and
pre-signature this device pre-signed; it carries the
pre-commitment this device formed; it carries the expected
edition tags; the host seal verifies under the host key; the content
commitment recomputes over the act identifier, that
pre-commitment and the content pre-digest the device forms from
its own payload and content nonce; and the dependency commitment
recomputes over the act identifier, that pre-commitment and the
dependency list the device holds. The approval then signs the act
alone — its body and both commitments, not the host seal, where the
stand-in differs from the interface document
([l1-swap.md §3.2](l1-swap.md#32-the-handshake-the-clients-speak)). The payload is opaque
bytes to these checks, so what they establish is that
the host returned the act this device signed — not that the
envelope encodes what the user typed
([open-questions.md Q54](../open-questions.md#q54--semantic-verification-of-the-payload-envelope-on-clients)).
The concrete signing crypto follows the L1 key model, which
is open with the L1 team
([open-questions.md Q30](../open-questions.md#q30--l1-key-model-signature-scheme-and-actor-key-rotation));
until it resolves, the app's key handling stays scheme-neutral.

The application's poll/sign loop runs app-scoped, above any one
screen ([auth.md "Application"](auth.md#application-the-applicant-state)),
with a stage-aware cadence: 3 s while the wait is on the server
or this device (landing, a staged Registration to sign), 30 s
while it is on a human (verification, approval), and an immediate
pass on app entry, each time the surface carrying the application's
cards starts again (the app back in the foreground — a verification
done elsewhere shows without a refresh, `ApplicantFeed`), when
the verification link lands in the app, and after any user action
that changes server state. Auto-polling is onboarding-only — the loop stops for good
at membership; from then on every fetch is event-driven, a user
action with an outcome to collect or an explicit refresh. The
loop is also session-bound: it watches the token store, and the
end of the session — sign-out, the reuse-detected token clear, an
account switch — cancels it and resets the flow's state, so a
signed-out device never polls and a new session starts clean.
The bell's dot and its unsent marks, the picks just signed and an
acceptance not yet said go the same way (`NotificationBell`,
`StanceSignals`, `TermsAcceptance`). The deletion standing
(`AccountDeletionState`) goes when another account takes the place; at a
plain session end the shell reads its deadline first, then forgets it.

## Degrade, never crash

Three failure classes the app absorbs instead of dying:

- **Unknown server vocabulary.** The server's enums can grow before
  the app updates. Every generated enum maps into the domain with an
  explicit `UNKNOWN` fallback, never an exception. An unknown account
  state gates acting; an unknown staged-write state or record family
  is refused by the signer *without* clearing its handshake material,
  so an updated build can resume the write. A family the client
  cannot name is never signed and never enters the identifier
  algebra.
- **Secure-store loss.** The encrypted DataStore (tokens, identity
  material) never crash-loops the app: a corrupt file is replaced via
  the DataStore corruption handler, and a value that fails to decrypt
  or decode reads as absent — signed out, or the husk state — with
  the ciphertext left in place in case the failure is transient.
  Either loss sets a persistent mark that the app shell surfaces as a
  one-time dialog: data loss is visible, never silent.
- **Transport faults never blank loaded content.** A read surface
  that already holds content keeps showing it when a refresh or
  page fetch fails; the full-screen transport error is reserved
  for the nothing-loaded state. The fault surfaces where the
  failed fetch was requested: a failed refresh rides a
  non-blocking banner above the content, a failed page fetch
  replaces the load-more control in place with the same message
  and a retry — the platform's
  [Paging load-state pattern](https://developer.android.com/topic/libraries/architecture/paging/load-state).
  A failed submit is a composer error beside its button, never a
  read fault. The fault reflects the last *completed* fetch — it
  clears on success, never eagerly at fetch start, so a failed
  retry never flashes the error surface.
  The copy of a post a surface opens on (`SeenPosts`) goes when the account's
  session on the device ends or another account takes its place.
  The score traces the deeper levels read (`TraceSession`) go with it.

## Media

**Coil 3** (`coil-compose`) is the loader — the Compose-native
one Android's own Compose documentation points at. It ships no
network fetcher, so `coil-network-okhttp` rides with it. The
version tracks the Compose and Kotlin pair the app is on rather
than the newest release: Coil follows the toolchain, so moving it
up is an AGP and Kotlin migration, not a dependency bump.

- **The phone's own photo picker is the only way in.** Every pick
  opens the platform picker, so the app reads just what the author
  chose and declares no media permission. The post composer persists
  the read access it is handed, because a kept draft outlives the
  picker's own grant.
- **`AsyncImage`** draws every asset, inside a
  `Modifier.aspectRatio()` driven by `options.aspectRatio`, so
  the tile's space is reserved before a byte arrives and the feed
  never jumps as pictures load.
- **`contentDescription` comes from `altText`.** A null `altText`
  is a null description — decorative — never a fabricated one and
  never the filename.
- **Pictures are processed on the device before upload.** The
  long edge is capped at 1080 and the bytes are re-encoded to
  WebP at quality 0.8, which is the envelope the platforms at
  this tier publish. The author's crop is baked into the pixels,
  so the stored bytes are the post's bytes. The re-encode is also
  what kills EXIF: a decode-and-re-encode carries no metadata
  forward, so location and device serial are gone before the
  bytes leave the phone — and the server strips again rather than
  trusting that.
- **The crop is one model on both clients**: a fixed frame of the
  chosen shape, the picture moved and zoomed under it. The geometry
  is the web twin's (`crop.ts`), ported to `CropGeometry`; the
  gestures are Compose's own `detectTransformGestures`. The framing
  travels as fractions of the upright picture (EXIF applied), which
  is what the upload and every later preview cut.
- **A clip nobody can see does not play.** The app holds one player
  (`VideoStage`), and a surface may take it only while its screen's
  [lifecycle](https://developer.android.com/topic/libraries/architecture/compose)
  is started. Navigation stops an entry the moment it is left, before
  its exit transition has run, so a push, a tab switch, back, the
  background and a locked screen all pause the clip where it stands. A
  sheet or dialog is a window of its own and announces itself
  (`CoversSurface`), the shell's dialogs included. The background also
  releases the decoder; the clip resumes from the frame it reached.
- **A clip the reader paused stays paused.** The surfaces with a pause
  of their own — the post detail, the fullscreen viewer, the stream —
  remember what the clip was doing when its screen was left, and a
  return plays on only what was playing, and only where the device
  allows autoplay. The detail and the viewer share one driver
  (`DrivesOpenedClip` over `DetailPlayback`); the stream's pause is its
  view model's.
- **The opinion pad pauses the clip under it.** The pad announces
  itself (`CoversSurface`, kind `Pause`) and every scroll surface's
  stage hears it: the holder keeps the stage, stands still, and plays
  on when the pad closes. A sheet or a dialog is a suspension instead:
  the stage holds nobody until it closes.
- **Suppressed autoplay is read in one place.** `AutoplaySuppression`
  answers for "Remove animations" and for Data Saver on a metered
  network. Where it is on, no clip starts by itself: a card's clip
  wears a play disc in the sound disc's place, and one started that way
  keeps the stage as an elected clip does.
- **A clip with its sound on takes the audio focus.** Media3 handles
  the focus and the headphones coming out
  ([Manage audio focus](https://developer.android.com/media/optimize/audio-focus)),
  switched on with the sound (`takesPartInAudio`), so a muted feed never
  stops the reader's music. A clip the system stopped for good counts as
  paused (`DeviceStops`, kept by the clip until it plays again): on a card
  and on a comment it stands still with its play disc, where autoplay is
  allowed too, and it keeps the stage while it qualifies. A passing
  interruption is waited out and shows nothing. The system reports the
  headphones only while something plays, so each surface compares the
  connected outputs when it is left or covered by a sheet or the pad, and
  at the return (`Headphones`); a clip whose headphones came out meanwhile
  is one the system stopped.
- **The stream fits a clip by its own shape.** `streamScale` decides it,
  for the stream alone: a clip of 9:16 or taller, or within one percent
  of 9:16, stands as tall as the stage, its sides cut evenly and nothing
  cut above or below; a wider clip stands whole on the black. The
  fullscreen viewer always shows the whole frame. A clip whose post
  states no shape (`MediaAssetView.statedRatio` is null) streams like
  any other: the stage stays black until the player reports the size
  (`VideoStage.shape`), so no frame is ever stretched.
- **The share sheet pauses the stream's clip.** It announces itself as
  the opinion pad does (`CoversSurface`). The sheet is another
  [activity](https://developer.android.com/guide/components/activities/activity-lifecycle)
  over the app's, so the screen's next `ON_RESUME` says it is down.
- **A sensitive veil never unveils at one press.** Every veil hands its
  tap to one gate in the shell (`LocalVeilGate`, `VeilWindow.kt`): a
  signed-in reader is asked `Show sensitive content?` (`Show` unveils the
  post until the account's session on the device ends or another account
  takes its place, `SensitiveReveals`; `Always show` also turns the
  account's switch on),
  a guest is asked to join and never unveils, and nothing answers while
  the session resolves. `Always show` unveils at once and records the
  switch only when the write has gone through; a write that fails says so
  on the error snackbar with `Retry`, on the topmost surface's own host
  (`VeilFaultsSpeakOn`). The window goes with its screen and its account.
  Settings' switch asks before it turns on, saves optimistically, and
  turns off at one tap.
  A composition without the shell has no gate, and its veils lift at a tap.

## Accessibility

Part of the bar from day one, never retrofitted: every screen
lands with its Compose semantics — content descriptions, roles,
touch-target sizes — alongside its UI tests. A drag gesture
always has a non-drag equivalent: the crop step's framing is
completable with discrete nudge and zoom controls.

Long text a person typed never covers another element
([design/readme.md §13](../../design/readme.md#13-decided-in-design-sessions)). A handle or a tag
in wrapping text is one unit (`NameInText`), a one-line place cuts
the name and keeps the words around it (`NameInLine`), and either way
the node speaks the text whole. Selectable text of this kind stands in
`SelectableNames`, so a copy reads as it was written. A mention in a
comment's words is the same unit in `primary` at the label-large weight
(`NameInText`'s `mention`); it is coloured text and opens nothing.

## Screens

The destination map — type-safe destinations, one NavHost inside
the shell scaffold (`CograNavGraph.kt`). Each destination slot of
the bottom bar is a nested graph with its own back stack
(`TopLevelTab.kt`): a screen stands in the graph of the tab it was
opened from, the bar lights that tab, and a tab switch saves the
tab left and restores the one arrived at — design/readme.md "The
bottom bar's re-tap ladder" holds the rules. Auth drives navigation:
a phase flip lands on the new phase's root — `Login` signed
out, the `Feed` tab signed in, `Frozen` for a frozen account — with a
cleared stack, so which stack reaches a destination is its access gate. The shell frames
every read surface with the bottom bar
([design/readme.md §7](../../design/readme.md#7-components)) — the tabs plus the read
drill-ins `PostDetail` and `Profile(handle)`; the task flows drop
it. Tabs carry no back
arrow, every inner screen carries one over `navigateUp()`.
`Invites(from)` carries the door's name for that arrow's words
(`profile`, `notifications`, `kept-picks`); a link passes none and the
arrow reads a plain `Back`. The
account-status banners (the application cards, husk/restore, the
reciprocation prompt — `feature:home`) ride above whichever tab
is active until resolved.

| Destination | Stack | Web counterpart ([web.md "Routes"](web.md#routes)) |
|---|---|---|
| `Login` (start — the signed-out entry: sign in, invite, browse) | signed out | `/login` |
| `InviteEntry` (`/join` App Links land here) | signed out | `/join` + `/join/<link-id>` |
| `Apply(inviteId)` | signed out | the apply step of `/join/<link-id>` |
| `PasswordReset` | signed out | `/reset` |
| `ResetNew(token)` (the reset mail's `/reset?token=` App Link lands here) | both | `/reset?token=` |
| `ResetExpired` (a spent or expired reset link, opened in `ResetNew`'s place) | both | `/reset?token=` (the dead-link reading) |
| `VerifyEmail(token?)` (the verification mail's `/verify?token=` App Link lands here: `VerifiedApp`, or `VerifyExpired` for a dead link) | both | `/verify?token=` |
| `ChangeEmailLinked(token)` (the `/email-change?token=` App Link lands here) | both | `/email-change?token=` |
| `DeleteAccountConfirmed(token)` (the `/delete-account?token=` App Link lands here) | both | `/delete-account?token=` |
| `VouchAsk(askLinkId)` (the `/vouch/<link-id>` App Link lands here) | both | `/vouch/<link-id>` |
| `Feed` (signed-in root; bar tab) | both (public read) | `/feed` |
| `Profile(handle?)` (bar tab when own; drill-in by handle; the `/u/<handle>` App Link) | both (public read) | `/u/<handle>` |
| `ProfileStances(handle?, given)` (the opinions page; the `/u/<handle>/opinions` address opens it) | both (public read) | `/u/<handle>/opinions`, `/profile/opinions` |
| `ProfileEdit` | signed in | the edit form of `/u/<handle>` |
| `PostDetail(postId, commentId?)` (the `/posts/<id>` App Link; `?comment=` lands on the comment) | both (public read) | `/posts/<id>` |
| `Topic(name)` (the `/topics/<name>` App Link) | both (public read) | `/topics/<name>` |
| `ComposePost(postId?)` (the bar's center action) | signed in | `/compose` (+`?post=<id>`) |
| `Invites` (entry on the own profile) | signed in | `/invites` |
| `Settings` (gear on the own profile) | signed in | `/settings` |
| `Terms(door)`, `PrivacyPolicy(door)` | both (public read) | `/terms`, `/privacy` |
| `KeyExport` | signed in | `/settings/key` |
| `KeyCeremony` | signed in | `/key` |
| `Restore` | signed in | `/restore` |
| `Frozen` (a frozen account's one screen; no door and no link opens it) | frozen | the frozen account's screen |

The read surfaces are public on every client — accounts gate
participation, never viewing
([graph-model.md "Core principles"](../primitive/graph-model.md#1-core-principles)).
`Feed`, `PostDetail`, and `Profile` sit on both stacks, write
affordances swapped for join entries — the bar rides those read
surfaces for anonymous viewers too, its account-needing slots
(compose, profile) asking in place via the join prompt; the
login screen carries the invite and browse entries. Signed out, its
arrow and system Back open the bare feed, wherever it was opened
from; over the join form on a session they bring the form back, and a
sign-in taken there opens the app afresh on the feed. No guest session
exists anywhere: an anonymous read simply carries no
token. The reset mail's `/reset?token=` link lands on `ResetNew`
as an App Link, which reads the link first
(`passwordResetLinkCheck`) and opens `ResetExpired` in its place for a
link already used or past its time. A check with no answer, an answered
fault or the rate limit's refusal stands in the form's place over `Retry`,
which checks the same link again: the form stands only on a live link. The
verification mail's `/verify?token=` link
lands on `VerifyEmail`, which sends the token at once and pokes an
applicant's poll/sign loop into an immediate pass, so the verified state
shows without a refresh.

**A link that arrives while the app runs opens on top of where it
stands**, signed in or out, and leaving its screen finds the app as it was
([design/readme.md §4](../../design/readme.md), *Navigation*). Links into
a running app therefore do not ride Navigation's deep-link handling, which
rebuilds the task's back stack for a link that arrives with
`FLAG_ACTIVITY_NEW_TASK`: `ReadLink.kt` opens them with an ordinary
`navigate`. System Back on a mailed link's landing leaves the app
for the mail only when the link opened the app. A link that opens the app
has the owning tab's root beneath it, and a session never finds sign-in
there; signed out, an invite's form stands over `Login`. The
App Links filter claims `http` beside `https`, and a link of the claimed
host is moved onto the web origin before any pattern reads it. A comments
sheet left open beneath keeps the comment it stood at: its list state is held
outside the drawn sheet and saved with the back-stack entry (`CommentsSheetRoute`).

**The app stands upright; the fullscreen viewer alone turns.** The one
activity is `portrait` in the manifest, and `MediaViewer` lifts that with
`Activity.setRequestedOrientation` while it stands (`ViewerTurn.kt`,
after Android's
[orientation recipe](https://developer.android.com/develop/adaptive-apps/cookbook/orientation-restriction)).
A turned viewer turns the window back before it closes, so no page shows
sideways. The viewer also hides the status bar for as long as it stands
(`Window.hideStatusBar`, by Android's
[immersive guide](https://developer.android.com/develop/ui/views/layout/immersive));
the navigation bar stays. The detail of a landscape clip reads the turn from the
orientation sensor (`PhoneTurn.kt`), under the reader's auto-rotate
setting. On displays of 600dp and more
[Android 16 ignores the lock](https://developer.android.com/develop/ui/compose/layouts/adaptive/app-orientation-aspect-ratio-resizability),
and the app leaves that to the platform.

### A frozen account

While CoGra has an account frozen
([auth.md "A frozen account"](auth.md#a-frozen-account)) `Frozen` stands
in place of the whole shell: no bar, no tab, nothing beneath it, and a link
that arrives opens nothing. `FrozenRoute` (`feature:settings`) draws the
ordinary freeze's screen or the legal hold's, by the kind.

**One place learns it.** `AccountFreezeInterceptor` (`core:network`) reads
`accountFreeze` from the answers of the sign-in, the refresh and `me`, and
`ACCOUNT_FROZEN` from every write the session sends; the part route's
refusal records it too. A mailed link's refusal is left out: it is about the
link's account. All go through `FreezeHearing`, which drops an answer whose
request left before that of the newest one heard, into `AccountFreezeStore`,
bound to the account id. The auth phase follows that store, so no screen
handles a freeze itself and a cold start stands right before the first
answer. The app reads `me` on every return to the foreground, which is also
how it learns that a freeze has ended.

**Nothing on the device is cleared by a freeze.** Drafts, kept picks and
signing material stay. The ordinary screen signs out as Settings' row does.
The legal hold's sign-out ends the session and clears nothing, whatever the
don't-remember choice says (`SignOutKeepingEverything`).

### Hidden people in an open thread

The law is `ReplyEntry` and `CommentMenu` in
`design/designs/canonical/behavior/`. The thread's holder
(`CommentsViewModel`) keeps every comment it was served and who the
reader hides; what is drawn is cut from the two
(`ThreadRows.kt`, `shown()`), so a hide empties its rows at the tap and
an `Undo` fills them again without a read.

- **After the server takes a hide or an unhide**
  (`HiddenSet.changes`) the open thread is read again as deep as it was
  held, with every open branch, and replaced at once or not at all
  (`ThreadReread`). Reads of one thread take turns, each taking its
  cursor when its turn comes, so a page never lands on a list it does
  not continue.
- **A door at one comment** (`CommentLanding`) pages to it, or to the
  place the thread's order gives it; a comment no page serves is read by
  id and stood there. What the door reached stands whoever wrote it,
  until its author is hidden anew.
- **Comment counts on cards** are read again on their own
  (`ThreadCounts.kt`), in one request for the cards on screen; the lists
  keep every card they had.

### The legal pages

The Terms, the Privacy Policy and the Imprint are one reading page
(`feature:legal`), opened from the join form's two legal lines, from the
Settings rows, from each other's text and from the line of doors below. **The text is the API's, never the app's**:
`Query.legalDocument` ([api-spec.md "Legal texts"](api-spec.md#legal-texts))
serves it. A read that brings none says why over `Retry`, a server out of
reach apart from one that answered with an error. That fault stands until the
read `Retry` starts is 200 ms late, then `Loading…` stands in its place until
the answer: what every first read's fault does (`RetriedFault`), on the reset
link, a post, a profile and a tag page alike. The reader gets the version
in force, in the app's language where it is published and in English
otherwise (`core:domain`, `forReader`); one line above the text swaps between
the German and the English of the same version, with nothing read again. The
Imprint, titled `Impressum`, is one text for every reader: the German, then the
English (`germanThenEnglish`), with no language line and no `Contents` row.

The body is Markdown, drawn in Compose by
[multiplatform-markdown-renderer](https://github.com/mikepenz/multiplatform-markdown-renderer)
over JetBrains' parser. It draws the set the web draws
([web.md "The legal pages"](web.md#the-legal-pages)), and what it has no
drawing for keeps its words the same way. The library's defaults drop some
of them (raw HTML, a picture's description), so `feature:legal` writes every
block's words itself (`LegalInline`) and hands them to the library's component
hooks. A table is stacked at every width, each cell under its column's name.

`LegalOutline` reads the page's plan from the parsed text: what stands before
the sections, the sections, and each heading's address in GitHub's form
(`#2-what-you-do`), which is how a text links into itself. The text's own list
of contents, a heading over nothing but such links, is not drawn: a folded
`Contents` row stands in its place, one jump for each section. A jump scrolls
the page and puts the focus on the heading; it is no navigation, so Back
leaves the page.

A link to `/terms`, `/privacy` or `/imprint` opens that page in the app over the one it
stands on. Any other address, a mail address written bare among them, leaves
the app through Compose's `LinkAnnotation.Url`. A target the text has no
section for, and any scheme but `http`, `https` and `mailto`, is plain words.

**The line of three doors** (`Imprint`, `Privacy Policy`, `Terms`;
`LegalDoors` in `core:designsystem`) stands in key places only: at the foot of
sign in, of About CoGra read signed out and of the three pages themselves
(`LegalDoorsFoot`), and as the last line of the ask to join or sign in
(`JoinPrompt`, which stands over any screen). The shell hands it the session
and the press through `LocalLegalDoors`; each place says where it stands and
when it holds. A legal page opens over the screen the line stands on, whose
back stack entry keeps its ViewModel and its saved state, so Back finds the
form and the scroll as they were left. Opened from the ask, the page closes
it, and the shell keeps the back stack entry the ask stood over
(`ShellState.askOver`): the reader's return to that entry, by the arrow or by
system Back, brings the ask back over it. On a legal page its own door returns
it to its top.

The route names the door the page was opened from (`LegalDoor`), and the door
names the back arrow: a plain `Back` over the join form and over the other
legal page, `Back to settings` over Settings. A trip that began at the join
form keeps the form's door on every legal page it goes on to (`onward`). With nothing beneath it, the
arrow opens the app's root, the feed signed in and the landing signed out. The
join form's fields, passwords and date of birth included, stay in its own
ViewModel under the page: in memory, never saved.

**A Terms version that waits for the account** (`User.termsToAccept`) is the
text the Terms page shows, with `Accept` at its end
(`design/designs/canonical/behavior/TermsAccept.md`). One query brings the
text and what waits, so the text never stands without its question; signed
out, on the Privacy Policy, and on the whole trip from the join form whoever
is signed in behind it, no account is asked for. The press names the
version shown, and an accepted one returns the reader to the page's door,
whose snackbar reads `Terms accepted.`: Settings takes it as a navigation
result, the other doors have it on the shell's. A press that fails keeps the
text and says why above `Accept`; one refused because CoGra announced a newer
version reads that text in place, from its top with the focus on the page's
title, and says nothing.

The press belongs to the app, not to the page (`TermsAcceptance`,
`core:domain`): going back never calls it off. An acceptance that lands after
the page was left is said on the shell's snackbar wherever the reader is, to
the account that pressed and to no other, and moves nobody. A Terms page still
open for the accepted version drops its `Accept`.

### A citation's pair

A citation nobody has signed yet carries its own pair: the composers, and an
edit that adds one, open `RefPair` at that pair and stage it whole. A citation
the edited post or comment already carries opens `RefPairEdit`
(`StandingCitationSheet`), because a citation's records net
([api-spec.md](api-spec.md)): the pick starts at the origin, `Done` stages it
as one record added to what stands, and a pick left at the origin stages
nothing. `ReferenceRow.landingOf` works out `Resulting` as the server folds
it: the claim's raw sums plus the pick as exact decimals, then the clip to
[−1, +1]. A row in the edit reads that result, while
`ReferenceSectionState.adds` hands the batch, and the check against what
comes back to be signed, the pick alone.

## Module layout

Gradle modules mirror the backend's crate discipline — every module
unit-tests in isolation:

- `core:network` — Apollo client and generated operations; no UI.
- `core:crypto` — the client-side crypto mirroring `common::l1`
  (signing handshake, wire codecs, key-backup blob), pinned to the
  golden vectors; plain Kotlin, no Android dependencies.
- `core:designsystem` — shared pure-UI Compose components and the
  Material icon set; no domain or network dependencies.
- `core:domain` — use-cases and domain types; plain Kotlin, no
  Android dependencies.
- `core:ranker` — UniFFI bindings to the `ranker` crate (the
  device rollout stage).
- `feature:*` — one module per surface (`feature:auth`,
  `feature:content`, …): Compose screens plus their ViewModels.

## The release build

`release` is signed when the Gradle property `cogra.keystoreProperties`
gives the path of a properties file with `storeFile` (an absolute path),
`storePassword`, `keyAlias` and `keyPassword`
([Sign your app](https://developer.android.com/studio/publish/app-signing#secure-shared-keystore)).
Without the property it is unsigned; with a file that is missing or
incomplete the build stops. The properties file and the keystore stay
outside the checkout. From `android/`:

```bash
./gradlew --no-configuration-cache :app:assembleRelease \
    -Pcogra.keystoreProperties=<path of the properties file> \
    -Pcogra.graphqlUrl=<origin>/graphql -Pcogra.webOrigin=<origin> \
    -Pcogra.versionCode=<number> -Pcogra.versionName=<name>
```

The flag keeps the passwords out of Gradle's
[configuration cache](https://docs.gradle.org/current/userguide/configuration_cache_requirements.html).
The property goes on this command alone, never in a properties file
Gradle reads by itself: `signingReport` prints the key's alias and
fingerprints wherever it is set. The version defaults to the one in
`app/build.gradle.kts`. The signed file is
`app/build/outputs/apk/release/app-release.apk`; an unsigned one is
named `app-release-unsigned.apk`.

## Tests

Tests ship with development, per the shared rule:

- Domain logic and ViewModels: JUnit unit tests, per module.
- Network: MockWebServer against the generated Apollo client.
- The handshake and key-backup crypto: the Kotlin implementation
  is pinned to the reference by the golden vectors in
  `client-crypto-vectors.json` at the repo root (`make vectors`).
- UI: Compose UI tests per feature module.
- The ranking math is tested on the Rust side in `ranker`; the
  bindings carry a thin smoke test.

## Rules

`android/CLAUDE.md` carries the Android-specific assistant rules;
the root [CLAUDE.md](../../CLAUDE.md) holds the shared ones.
