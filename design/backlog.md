# Backlog · `plan:design:backlog`

One ordered queue. A session pulls the top unstarted item, does it, and
ports back whatever it learned — a new component gets its `.d.ts`,
`.prompt.md`, and a `@dsCard`; a rule discovered while drawing goes into
`readme.md`. Then the item is struck here.

**Two kinds of item.** *System* items add or change something in this
folder. *Design* items are sessions that build screens — those live
outside the design system (their own file, not a card), and only the
reusable part comes back. Nothing on this list is a reason to put a
screen in the card grid.

**Standing constraints for every item:** mobile width only, light and
dark both designed with a toggle in the artifact, and no new colour, type
role, or radius rung without a separate decision.

---

### 1 · Core loop — feed → post detail → stance · *design* · **built**
`designs/core-loop/` — a design, not a card. Feed, one post's thread, the
stance gesture end to end, guest and member, light and dark, and the four
feed states. Ported back from it: `PostCard`/`CommentCard` now take
`taught` and `onCommit` (both are the shell's facts, not a card's),
`PageHeader` now owns a 48px band with a 48px back target, and
`StanceControl` re-syncs `taught`. See readme §11, *Small fixes*.
The spine everything else hangs off. Feed listing, one post's thread, the
stance control through its whole gesture (rest → coach mark → bloom →
park → Set), guest vs member framing, empty and loading states.
Still owed by this item, and deliberately deferred: replying (item 6),
the profile route off an author chip (item 5), and the score's screens
(item 13) — the affordances are live, the destinations are not.

### 2 · Screen-transition motion · *system* · **built**
`tokens/transitions.css` plus the Motion card *Screen transitions*.
Forward 300ms in from 12% with a fade; back is that motion reversed at
200ms; a sheet comes up over 400ms and goes back down over 200ms; a
dialog fades in place with an 8px rise. A dismissal exits the edge it
entered from, nothing inside an arriving screen animates, and reduced
motion keeps the swap without the travel. Wired into item 1's design.

### 3 · Bottom sheet · *system* · **built**
`components/core/BottomSheet.jsx` (+ `SheetItem`, `SheetTitle`) and the
*The bottom sheet* card. A drawer the reader opened and can drop: top
corners only at the 28px rung, covers the bottom bar, scrim and Escape
close it, nothing behind it is inert, never open beside the stance pad.
`OverflowMenu` now presents as a sheet by default.

### 4 · The feed's filter · *system* · **built**
`components/navigation/FeedFilter.jsx` with `Chip`/`TopicChip`, on the
card *What your feed shows*; `SegmentedFilter` stays for the narrow case
(two to four mutually exclusive options, equal segments) and now carries
order. Seven kinds of ranked content that combine, forms of post that
combine, one order that does not, and what else the feed admits — a
trigger reading the view back in words plus a sheet, applied live.
This supersedes the first pass, a three-segment Posts / Comments /
Stances row: a stance is not ranked, and the real set combines.

### 5 · Profile header + media avatars · *system* · **built**
`components/people/ProfileHeader.jsx`, plus a photo on `MonogramAvatar`
and `ActorChip`, on the People card. The stance on the person leads the
actions row; the counts name their two directions separately, and never
merge into a "followers" figure, which would describe a different
product; `own` changes the row, not the layout; no cover image. The
monogram stays the fallback.

### 6 · Compose + signing + pending · *design* · **built**
`designs/canonical/` — the canonical canvas's Compose rows
(2026-08-27), grown well past this item's scope by jakob's direction:
the body-first wizard (pick with tray + photos-app door, crop at
4:5/1:1/1.91:1, video cover, one details screen, the seal as a
place), the seal's sheets and pads, restore-first key absence with
local drafts, landing + the did-not-land notice, the reply flow with
its disclosed parent stance, edit as one batch with a breakdown
sheet, remove with distinct marks, the reference explorer, the post
ladder with the height cap, and the feed's rounded full-width cards.
Three ideation rounds live on the "CoGra compose" canvas. Ported
back: readme §13 rulings, the "?" dialog texts in copy-voice.md,
`Button` true heights + 64px min width, and the product-side flags
(body XOR, sensitive self-mark, default-license setting, edit
batches, Q43 resolved).
Writing, pricing shown before signing, the key-not-on-this-browser path,
and the pending marker arriving in the thread. Exercises `TextField`,
`LicenseChooser`, `RecoveryCode`, `SigningPending`, `PendingMarker` —
the honesty surfaces get their first real test here.

### 7 · Join / invite / applicant onboarding · *design* · **built**
`designs/canonical/` — the canonical canvas's Entry section (2026-08-27),
grown past this item's scope by jakob's direction: the landing is the
public feed from a borrowed vantage point (readme §13), plus invite
entry, the vouch screen, the key ceremony with its think-twice gate and
recovery-code trap, the applicant cards, the landing moment with the
first vouch on the pad, sign-in, reset, and restore. Ported back:
`Checkbox`, `BorrowedViewBand`, the `check` glyph, `RecoveryCode` at
`body-large`, and the §13 rulings (borrowed vantage point, pad above the
bar, per-control onboarding). The three-direction ideation lives on the
standalone "CoGra entry" canvas.
Applicant vs member expressed as cards in the same shell, never as
different navigation. Invitation, approval waiting, key creation and
restore.

### 8 · Topic / hashtag chip · *system* · **built**
`TopicChip` in `components/core/Chip.jsx`, built alongside the feed
filter's `Chip` — same pill, told apart by what they do. The `#` is part
of the word, not an icon.

### 17 · Prototype screens consume the master components · *system* ·
**first pass built (2026-08-28)** · **closed 2026-09-04**
`_build/render-screens.mjs`: every `designs/canonical/screens/*.jsx`
is a screen definition composed from the REAL components, rendered
against the live `_ds_bundle.js` and written out as its `.dc.html`
artboard — update a component, re-run bundle + render, and every
screen that uses it updates. Sixteen boards are converted (landing,
bare arrival, the applicant days, vouch-back and its pad,
expired/landed, the thread, removal, the post ladder, the
key-elsewhere feed), and the conversion keeps catching real drift:
`RedactedContent` said "graph" on screen; the pad, the detail
headers, and the sensitive card had been rebuilt by hand and rotted.
Ported into components on the way: `PostCard` topics + citation
line, the one-line summary title clamp, the `sensitive` self-mark
variant, the where-you-are comment affordance on detail;
`StanceControl` `defaultOpen`/`defaultPick`/`padInset`/`padNote` so
a static board shows the parked pad from the master. Screens can
keep canvas tweak chips via `PROPS`/`VALS` exports. The rule is
readme §13 *Masters, variants, and screens*. The conformance round
(2026-09-04) finished the job: every canonical board renders from
`screens/`, and no hand-written `.dc.html` is left on the canvas.
The canonical artboards hand-copy component markup, so system updates
don't propagate — the entry-session post cards already drifted
(missing elements newer boards carry). Change the authoring model so
prototype screens are built from the design system's actual
components and variants; updating a component then updates every
screen that uses it. Applies to the canonical canvas first; the
ideation canvases stay frozen records.

### 18 · Reference rows + per-act standing display · *system* · **built**
Ruled and built 2026-08-28 (readme §13 *Reference rows and signed
pairs*): the counts open the tags-and-references sheet;
`ReferenceRow` is the one row shape (leading mark · name · signed
pair) with glyph-led kinds (five node-type glyphs exported verbatim
from material-design-icons; a text post wears a T tile, a person
their avatar, a media post its cover); `TopicsLine` is shared by
post and comment cards. Drawn on the "Tags & references · the
sheet" board.

**The tag half is closed** (the tag round, 2026-09-09; the editor
settled by the tag pad round, 2026-09-10 and its review 2026-09-11): a
staged tag chip is a button, it opens the pad — `TagPad` at an edit,
`TagPadCompose` on a composer — and the pair it sets is drawn back on
the chip whenever it deviates from the contract's +0.1 / 1. The field
is the reach a Tag's census gives it, floored just above nothing so no
drag reaches a withdrawal.

**The reference half is closed** (jakob's ruling 2026-09-10, readme §13
*The citation's pair, and the settling row*): a staged reference row is
a button, and what it opens is the pad in a sheet of its own
(`RefPair`) — a citation's two axes are both signed (`ReferenceInput`,
api-spec.md), so unlike a tag's pair it is the pad's own shape. The
poles are the citation's in the slots the contract assigns: relevance
`Barely`/`Entirely` on the horizontal, support `Against`/`For` on the
vertical, which is why `StancePad` now takes its four words as `axes`.
Four composers open it; the sheet is the master on the compose page.

**And the sheet says what is still settling** (jakob's A4 ruling, the
same day): a staged-not-yet-landed tag or citation reads
`Still settling` on its `ReferenceRow`, beside the pair it signs. The
chip on the card says nothing about the order.

### 9 · Search + results · *design* · **built**
`designs/canonical/` — the Explore row (2026-08-28): at rest (the
field, the Sky hero, device-local recents), searching (worded
filter trigger + sheet, ranked rows wearing the graph glyph, the
seam, the aged tail, @/# scope operators with two-line indirect
hits), the filter sheet, and nothing-found. Rulings in readme §13 +
Q46; ideation on the "CoGra search" canvas (hybrid of directions
1 + 2 chosen). Ported back: `SearchBar` (forms/), `CograBand`
(navigation/), `ReferenceRow` `rank`/`sub`/`message`, the `send`
glyph, the Searching "?" text in copy-voice.md.

### 19 · The feed's filter + ordering on the canonical screens · *design* · **built**
`designs/canonical/` — the Feed row (2026-08-28): signed in at rest,
the filter sheet open, narrowed ("Posts · photos · newest"), and
everything-off with the empty state. The trigger sits on the
`CograBand`'s right edge (`trailing` — the band never spends its
full width on identity alone) and every feed view wears it, guests
included. Ported back: `OrderSection` + `FilterSection` (the shared
ordering section and sheet-section chrome, consumed by the feed's
sheet and search's alike), `FilterTrigger` (the worded pill alone),
`FEED_KINDS` grown to the shared ten ("Profiles" everywhere),
deviations-only trigger reading on both surfaces ("Everything" at
rest on search), `FeedFilter defaultOpen`, and the readme §13 block
*The feed's filter on screen*.
Item 4 built `FeedFilter` (kinds, forms, Ranked/Newest order, the
trigger reading the view in words) — and no canonical feed board
ever drew the trigger; it slipped while compose had the focus.

### 10 · Sensitive veil treatment · *system* · **ruled 2026-09-22** · **closed 2026-09-22**
Granularity is settled (blur only what is marked, reveal per post),
and the compose session (item 6) settled more: the author's self-mark
veils body + description with the title readable, and the veil's face
is the pattern every large product uses — the visibility glyph,
`Sensitive — tap to view`, and the author's reason, centred in white
on the wash, no surface of their own. Drawn on the post-ladder row.
A reveal is **session-scoped**: it survives every move inside the app —
feed to profile and back to feed leaves it revealed — and returns on a
full app close or another hard reset of the media. The reader's 0–10
severity setting is read as a **single show-sensitive threshold**; the
gradient across it is post-MVP. No `error` colouring, no warning glyph.

Closed by the veil's-scope round (2026-09-22, readme §13 *The veil's scope*): the two questions this
item carried are answered there, and §9 holds the standing rules.

### 11 · Money & CGT figures · *system* · **built**
`components/core/MoneyFigure.jsx` (`MoneyFigure`, `CgtMark`,
`formatCgt`), the *Money* card, and the canonical canvas's
*Money · the CGT figure* spec board (2026-08-31; rulings in readme §3
*Money* + §13 *Money figures*). Two decimals, thousands grouped, dust
as `< 0.01`, zero as `0`; a minus is an outflow, dust never signs,
direction never a colour. The unit is the mark — the primary coin
carrying the brand mark, knocked out monochrome — trailing the
figure; the word "CGT" appears
once, on the wallet's balance headline beside its "?" (*What is
CGT?*, copy-voice.md). Pending amounts deliberately wait for item 12.
Balances, earnings, campaign amounts: how a figure is formatted, when it
carries a unit, and what it does at zero and negative. `payoutAddress`
moves off the profile in item 12, so settle the figure first.

### 12 · Wallet · *design + system* · **built** · **post-MVP since 2026-09-25**
The v1.0.0 scope cut (readme §13) moved the eleven wallet boards to
`designs/postmvp/`; in v1.0.0 the wallet slot opens `WalletComingSoon`.

Eight boards (Wallet rows on the canonical canvas: at rest, the
zero state, first-open set-up, the address-publish seal, the
address-change seal, key elsewhere, guest, applicant) and
`components/wallet/` (`WalletBalance`, `LedgerRow`,
`PayoutAddress`) + wallet.card.html. Rulings in readme §13 *The
wallet*; the product-doc decisions they stand on (admission money = L-BTC on
Liquid, the admission fund's caps, the rail key's lazy birth) went
to `docs/` as their own PR. Two new "?" texts (*Your wallet key*;
*What is CGT?* extended with the market-≈ sentence); pending
amounts (deferred from item 11) landed as `LedgerRow pending`.
Balance, where CGT came from, active campaigns, `payoutAddress`.
Round 2 (same day, "make it sexy" — direction A + gradient
blessed): `--surface-hero` (the one brand-wash gradient surface),
the hero with the ghosted coin + delta chip, `EarnedChart`
(settlement bars, honest decoration), identity rows with direction
badges, the campaign's own subpage (*Wallet · your campaign*), the
address in a card with copy, and the round of wording fixes
(path-true zero state, key notice leads, centered guest prompt,
unmissable applicant return). Round 3 (same day): the address
collapses to one line at rest (`PayoutAddressRow`, high on the
page), campaign money became ordinary history (escrow out / top-up
out / return in) behind a campaigns DOOR to the new campaigns page
(*Wallet · campaigns*: start, Yours/You-took-part, open + past),
and the moment screens (first open, guest, applicant) wear the
wash via the extracted `WashCard` master.

### 21 · The media slice · *design + system* · **built**
Inserted 2026-08-31 (jakob), ahead of item 12: the product's media
rebuild needed the five designs its lanes had been inventing, plus
comment media and comment editing. Rulings in readme §13 *The media
slice* and on the canvas's `sec-media` note. Built: `MediaGallery`
became the PAGER (one frame at the post's one crop shape, dots only,
no count pill; ratio vocabulary now `tall`/`square`/`wide`),
`CommentCard` grew `media` (inset, comment-scale cap, never cropped,
max four); boards *Feed · the gallery pager*, *Comments · pictures &
own comment* (Edit + Edited on an own comment), *Pick · show all*
(the per-picture manager: reorder/cover/remove/describe), *Describe
a picture* (+ "?"), *Details · uploading, one failed* (rings, Retry ·
Remove), *Seal · waiting on uploads* (signing gated), *Reply ·
pictures attached*, *Edit comment* (one batch, license locked),
*Profile picture · crop* and *· what you sign* (avatar change is a
signed act; NO profile cover — the ProfileHeader ruling stands).
Upload starts after the crop: only the cropped export ever leaves
the device. Caps: 10 pictures or 1 video per post, 4 per comment.
Round 2 (same day): the details row's Crop/Edit shortcut links are
GONE ("none") — the row opens the Show all sheet, crop is one Back
away — and the slice is fully componentized: `components/compose/`
(`MediaThumb`, `PickedRow`+`DescribeCounter`, `PickedSheet`,
`DescribeSheet`, `UploadStatusLine`+`UploadErrorLine`, `ActsCard`),
all ten boards rendered from the pipeline. Round 3 (implementation
findings, same day): *Pick · the web variant* (no device-gallery API
in browsers — file picker + drop target replace the grid); the
all-or-nothing subline healed into `ActsCard.note` (every multi-act
seal; single-act seals omit it); off-role type values conformed to
the pinned M3 roles (M3 stays the default, no sub-roles). Round 4
(same day, both open threads closed): the em-dash rule STANDS
(copy-voice unchanged), and the wizard's ways out are fixed — arrow
= one stage back, the new X = leave from any stage with the draft
kept, no confirmation; `WizardHeader` is the master and every
composer-flow board (JSX and hand-authored alike) wears the X.
Round 5 (implementation findings, same day): comments have NO pick
stage — "+ Add" opens the platform's own picker (Android photo
picker / browser file dialog), web adds the drop path (*Reply ·
pictures on the web*); ALT TEXT DETACHED FROM THE UPLOAD (product
ruling → api-spec.md + data-model.md: bytes-only upload, the
description rides `AttachmentInput` per placement, cached on the
version's junction row — no race, nothing gates); the describe
counter joins *Edit comment*; the edit's acts footer opens the
acts SHEET (*Edit comment · the acts*, ActsCard in the M3 modal
bottom sheet; ceremony screens keep the inline card); EditActs'
note wording conformed. Plus the canvas reorg (jakob: the split
comment rows confused): one unified Comments section — the
thread row + the reply-composer row, each with its own note; no
board deleted (none were duplicates — distinct states).

### 13 · Post Score drill-down · *design* · **drawn 2026-09-12** · **closed 2026-09-12**
Four screens — FeedEntry → RankPath → RankHop → raw records — each
carrying a small cover of the post it came from. The register is graph,
paths, connections; never statistics, never a chart. Its five parts
(`ScoreOrigin`, `PathTrace`, `PathSummary`, `StepSummary`, `ActionLog`)
were removed from the system on purpose: they serve one flow, so they
belong to the design. Rebuild them there. Level one shows the strongest
handful with a quiet row past it, and a post whose paths all moved long
ago reads a quiet line (`FeedEntryMoved`) — readme §13, *The
score-and-opinions round*.

Closed by the score-and-opinions round (readme §13 *The score-and-opinions round*): all four screens
are drawn, and jakob ruled every input before the round opened.

### 14 · Marketplace · *design* · **post-MVP**
CoGra v1.0.0 serves no items or offers (readme §13, *The v1.0.0 scope cut*).
Two entrances — your items on a profile, and the marketplace from the
feed or the wallet. Search by item name, ranked results, offers. The
profile is also a gate into it, so item 5 should be done first.

### 15 · Collective actor variant · *system* · **post-MVP**
Stamped with the 2026-10-06 check round's backlog hygiene.
Specified in the source, unimplemented, and a fair amount of work: an
actor that is a group changes the actor chip, the profile header, and
attribution on every card. Deliberately late.

### 16 · Explore · *design*
The graph as a navigable universe: a 3D view from your position, other
profiles as spheres varying in size, colour and brightness by their
weight. Mostly its own thing and mostly outside this system — last on
purpose. **It lands with slice 2.7's search backend** (ruled 2026-09-09):
no surface is built against the exact-match lookup before then.

**The hero card announces it, and opens nothing** (jakob 2026-09-14). The
Sky is drawn after the MVP, so `Explore`'s hero holds the door's place
and says what is behind it: the heading reads `The Sky — coming soon`,
the "Enter the Sky" button is gone, and the graph's `Explore/2` gap went
with it — an announcement owes no design, and the tab's last undrawn
promise stopped counting as one. The card itself stays, because pulling
it would rebuild Explore's first screen twice and lose the one drawing
that says the Sky is this tab's biggest idea. It is `ChatsComingSoon`'s
precedent taken as a card rather than a screen: chats had an icon whose
tap needed somewhere to land, and this affordance sits inside a card
that can answer in place. When the Sky is drawn, the heading returns to
`The Sky`, the CTA comes back, and the edge is written again.

### 20 · Settings — the whole surface · *design* · **drawn 2026-09-09** · **closed 2026-09-10**
Three shipped "?" texts promised it: "Your default lives in
settings" (the license, and now the filter), and "Swap the input in
settings" (the stance pads). Two boards reached it as a gap
(`Profile/3`, `ProfileApplicant/3`), and 2.5.3 could not ship
without it: the **default-license account setting** was the one
2.5.3 deliverable with neither a contract field nor a screen.

Added 2026-08-28 out of item 19's review; reshaped by the slice-2.5
round; ruled and drawn 2026-09-09. Readme §13, *The settings round*,
records the shape.

Ruled 2026-09-09 (jakob), all carried into the boards: order by use
rather than taxonomy; the default license as one setting among the
others; theme as light / dark / auto, per-device and never in the
contract; the settings backup on a dedicated screen riding the drawn
RecoveryCode board (item 41.1); the recovery-code replace divergence
blessed as platform-appropriate proof; "don't remember this account
on this device" joining the sign-out section as well as the login
form; the snackbar as the only feedback; and the aesthetic bar —
current settings-surface anatomy in this system's own skin.

Ruled again at review the same day: a canonical canvas that stops at
the row leaves implementation to guess the surface behind it, so
every row that opens something now opens a drawn board. The batch's own
review, 2026-09-10, carried the rule one step further: a row whose
screen changes when the key is absent owes that state a board too.

**Drawn**: `Settings` (the whole page, eight groups in the ruled
order), `SettingsBackup`, `YourKey`, and the two key-absent states of
the Key backup rows — `SettingsBackupKeyAbsent` and `YourKeyAbsent`,
riding the drawn key-absent pattern, neither drawing an act the key is
needed for; the six subpages its rows open —
`SettingsLicense` and `SettingsReading` (the license and filter sheets
over the settings page, titled by the row that opened them),
`ChangePassword`, `ChangeHandle`, `ChangeEmail` and
`ChangeEmailConfirm`; `SettingsGroup`/`SettingsRow` and the house
`Switch` as masters, with `FeedFilterSheet` split off `FeedFilter` so
one control serves the feed and the default; `api-spec.md`'s
`UserPreferences.defaultLicense`; the round's copy in
`copy-voice.md`, blessed 2026-09-10.

**Drawn since**: the task screens' marked states (`ChangeEmail`'s
fault chip among them) and the half-confirmed email
(`SettingsEmailPending`).

**What implementation owes** — the boards are ahead of both apps on
every line below:

1. **The page is one scrolling task flow** entered from the gear,
   with no bottom bar, and its card order is the ruled one. Both apps
   ship a different order and web's entry is a text link.
2. **Every setting takes the row anatomy** — group heading, card of
   rows, footnote under. Today both apps draw section cards with body
   paragraphs inside them.
3. **Credentials move off the page.** The apps stack three forms
   inline; the boards draw three rows and, behind them, four task
   screens in `Restore`'s column. Each screen says a consequence the
   apps leave to be discovered: a change from settings keeps THIS
   device signed in where a reset signs out everything, a freed handle
   is immediately claimable and links to the old one die, and an email
   change is proved from both ends.
4. **The email confirmation's shipped line is wrong.** Both apps say
   *Check both inboxes — either message's code confirms the change*,
   which reads as one message being enough. `auth.md` and
   `api-spec.md` are explicit: either side's proof may arrive first,
   but the change applies only once BOTH have landed, and the two
   sides are not the same errand — a code from the current address,
   typed; a link at the new address, clicked.
   `ChangeEmailConfirm` carries the corrected words.
5. **The theme override exists nowhere.** Both apps and
   `tokens/colors.css` carry full dark palettes; what is missing is
   the hook that overrides the system preference, plus the per-device
   store behind it.
6. **The default license needs the contract**: `UserPreferences`
   and `SetPreferencesInput` are specified and `schema.graphql`
   carries no preference field at all. `SettingsLicense` is the
   second caller the sheet was always going to need — the same
   control, writing the account default instead of one post's terms.
7. **The backup card stops showing a code inline** and leads to the
   dedicated screen; the replace proof stays each platform's own.
8. **The drifted lines**: Writing vs Signing, the multi-action hint,
   "(this device)" vs "(this browser)", the verb-shaped row labels —
   `copy-voice.md`'s settings section carries the settled line for
   each.
9. **Feedback is the snackbar** (ruling Q14), and web's five inline
   per-section lines are not it. Nothing on the page draws a
   confirmation of its own: every act — revoked, signed out
   everywhere, changed — answers in the snackbar the shell already
   carries, and the boards draw the page at rest for that reason.
10. **The preference stores disagree, and web's is wrong.** Android
    keys the stance input and the multi-action confirmation by
    `accountId`; web keeps both in unscoped `localStorage`
    (`cogra.stanceInputMode`, `cogra.confirmMultiActionSubmits`), so
    on a shared browser the next account inherits the last one's
    choices. Web should scope them by account the way Android does —
    and the theme, being genuinely per-device rather than per-account,
    is the one that should not be.

### 22 · Canvas flows + pages · *process* · **closed 2026-09-01**
The canonical canvas has outgrown one flat plane (77+ boards):
connections live only in heads, and gaps hide. Agreed with jakob
2026-08-31, shaped as data first, pictures generated: (1) a
checked-in `graph.json` — numbered edges `{id, from, via, to}`
grouped by section, every interactive affordance on a board either
carrying an edge or an explicit dead-end marker with a reason; a
button with neither is by definition a missing piece, greppable.
(2) Generated flow-map boards — the build pipeline renders one map
artboard per section (chips + arrows + edge numbers) plus an
overview, never hand-drawn so never lying. (3) Pages: split the
canvas by section (Feed · Compose & media · Ceremonies · Wallet ·
Maps), launch view on the overview. (4) A build-time check
cross-referencing `graph.json` against the screen list (edges to
missing boards; boards nothing reaches). 1+3 are the core; new
boards enter the manifest from the round that lands this item.

**Rounds 1–6 landed 2026-08-31** (jakob: "all agreed, go with entry
first", then "work out all the PRs and merge them on your own" —
four outcome kinds board/pattern/terminal/gap, build-stamped numbers,
8 pages, maps at both levels). The pipeline (`shell.mjs`,
`flow-markers.mjs`, `gen-maps.mjs`, `check-flows.mjs`), the paged
canvas, and EVERY page wired: Entry, Money & Wallet, Feed & Search,
Comments, Compose, Media + Patterns — 573 edges over all 81 boards,
no board unreached, no interactable unedged, check-flows green.
Readme §13 *Canvas pages and flows* records the shape. **The wiring
is done; what remains is design work the 125 gaps name**: the
guest-gate and network-error pattern boards, the reader's post and
comment menus, the tag picker, field/mismatch error states, the
key-absent acting paths, the wallet's owed record views (settlement /
tip / rail), the standalone post detail, the item/chat/offer
surfaces, and two rulings for jakob (tag destination; applicant
acting rights). The profile screen and the Sky stay their own items.
Closing those gaps is item 23.

**The user-flow layer landed 2026-09-01** (jakob's rulings): the
manifest is `graph.json` — it holds the screen graph, not flows —
and every one of its 689 edges declares a `kind` (`advance` /
`cancel` / `back` / `nav` / `detour`, no default, the gate fails
without one). Over it sit `flows.json`, the hand-authored intent,
and `flows.resolved.json`, the generated and committed witness,
both resolved by `_build/flow-engine.mjs` inside `check-flows.mjs`:
the search walks `advance` arcs alone, an ambiguous leg is a hard
failure asking for a pin, a gap-ending flow is reported rather than
failed, and drift from the blessed witness fails until `--rebless`.
Readme §13 *The user-flow layer* records the shape. Seven seed flows
are declared; authoring the full set is item 28.

### 23 · Close the gaps — in roadmap order · *design* · **narrowed 2026-10-16** · **narrowed 2026-12-03**

Jakob's directive (2026-09-01): knock out all 125 flow gaps and the
missing screens **in the order the development needs them**, keyed to
[docs/implementation/roadmap.md](../docs/implementation/roadmap.md).
Development currently sits in slice 2.5 — so FIRST every gap whose
surface belongs to a slice at or before 2.5, THEN forward strictly
in roadmap order (the Sky last, item 16 as ever). **Each round opens
by mapping its gaps to slices against the roadmap's own text** —
never from memory: read the slice descriptions and what each closed
slice already shipped (graph.json's gap list is the inventory:
grep `"gap"`). Surfaces the closed slices already SHIPPED without a
canonical design are the most overdue of all — the profile screen
leads that list. Rounds take the rulings they need before drawing
(tag destination and applicant acting rights are open and block
early gaps — ask first), design the boards, wire them so the gap
count falls, and land with check-flows green.

**Round 2 — the pattern boards (2026-09-02).** Three masters, hand
authored on the Patterns page: *Guest gate · the ask* (the JoinPrompt
over the read, Keep browsing first and text, the affirmative filled),
*Network error · the fault in place* (no scrim; the fault takes the
place of the control that asked, paired with Retry, the seal readable
underneath), and *Key absent · acting* (tertiary notice replacing the
pad's Set, restore first, the one ? on the key). 24 gaps closed —
10 guest-gate, 11 offline, 2 key-absent, plus FeedBare's `chats`,
which gated like Main's and WalletGuest's rather than opening the
chat surface. Census 132 → 108 gaps, 693 → 699 edges, 99 → 102
artboards, 17 → 12 journey-stopping. Guest origins (Main, FeedBare,
WalletGuest) left the `nav · New post` and `stance face` selector
starts, and KeyElsewhere left the stance-face one: a control start
must mean one thing everywhere, and those taps now start a gate.

Still owed on this item: the chat surface,
the settlement/tip/rail record views, the settings and invites screens,
the item / offer surfaces, the Sky (item 16), and item 13's Post Score
drill-down.

**Round 3 — the input-error boards (2026-09-03).** Four boards, one
per surface: `JoinErrors`, `SignInError`, `RestoreError`,
`RecoveryCodeMismatch` — the field-error, wrong-credentials,
wrong-code and code-mismatch gaps, closed. Each
copies its parent screen and changes only the errored parts;
`TextField`/`PasswordField` grew an `error` prop (M3's text-field
error state) the round before this one, and `RecoveryCode` grew an
`error` pass-through this round to reach its own confirm field. 114 →
109 gaps, 867 → 897 edges, 56/51/5 flows unchanged. Readme §13 *The
input-error round* records jakob's six rulings.

Two follow-ups the round surfaces, still open:

- ~~**aria-describedby wiring for field errors**~~ — closed by the
  slice-2.5 round: every field error announces, uniformly. The
  supporting line carries an id the control names in
  `aria-describedby`; in the error state the control adds
  `aria-invalid` and the line takes `role="alert"`. Both masters,
  no pixel moved.
- **Every board on the canvas renders from a JSX source** — the
  conformance round (2026-09-04) converted all 27 boards that had
  only hand-written `.dc.html` behind them: the compose wizard's
  ten, the entry-and-keys family's eight, and the reply and edit
  wizards, the two overlays and the pattern boards — `ReplyCompose`,
  `ReplyPad`, `ReplySeal`, `EditCompose`, `EditActs`,
  `DiscardConfirm`, `HelpDialog`, `NetworkError`, `PadKeyAbsent`.
  119 screens, all of them reachable by the pipeline, none of them
  hand-copying component markup. Every via kept its number and its
  meaning, so `graph.json` took no edge; the conversion's visible
  corrections are the ones a rebuild over the masters makes —
  `ReplySeal` and `ReplyCited` now say one "+ Cite something"
  between them, `ReplyCompose` and `DiscardConfirm` one "+ Add
  pictures or a video", `NetworkError`'s stance row prints the pair
  its own reference row prints, and `PadKeyAbsent`'s feed card grew
  everything `PostCard` grew since it was drawn.
  Two shapes moved into `_shared.jsx` on the way, both by the rule
  that a body on a second board stops being board-local: the reply
  seal's add-rows, and the reply composer itself.

- ~~**One line has no home**~~: "Replying also signs where you stand
  on the post it answers." Closed by the slice-2.5 round — the seal
  earns it, as a `QuietNote` beneath the ruled block, on both states
  of the seal. `FactRow` grew no slot.
- **What the compose-wizard conversion surfaced**, each needing a
  ruling before anyone fills it in:
  - **`PickPrompt` requires an escape.** The draft board's
    fresh-start line is the same caption with nothing to escape to;
    it is spelled at the master's values instead of taking it.
  - ~~**No one-axis stance pad exists.**~~ Done 2026-10-16 (round 15):
    the master `AttachmentPad`, which `ComposePad` and `EditPad` read.
  - **A flow badge on a field never paints.** The badge's `::after`
    generates no box on a replaced element, and the composer boards
    stamp the `<input>`/`<textarea>` itself (`ComposeCited`,
    `ComposeDetails`, `ComposeUploading`, `EditComposeVideo`,
    `ComposeSensitive`) — check-flows verifies the attribute, not the
    paint. The badge belongs on the field's wrapper; `ComposeLicense`
    already stamps the row rather than its hidden radio.
  - ~~**The device-gallery grid now lives on three boards**~~ —
    `ComposePick` live, `ComposePickVideo` dead, `ComposeDraft`
    dimmed — each screen-local by the rule that the grid exists on
    one step of one flow. Three is where that rule stops being true.
    Closed by round 89 (jakob 2026-12-04, 2026-12-21): the grid left
    with Android's pick step becoming the web's; the one region is the
    master `PickRegion`, drawn by every pick board and the draft.
- **Held rulings from the conformance round (2026-09-04)** — each a
  visible-change question the round parked rather than decided.
  Five are answered in the sources: ChipMini's tone (`Chip` gained
  the borderless `readout` tone and the seal board adopted it), the
  "+ Cite something" three voices (the bare small word on all five
  sites), the tag chip's × (the × is its own button),
  the acts line's target (the whole line is the button), and the
  comments-sheet shell (factored — `_shared.jsx`'s `CommentsSheet`,
  drawn by `ReplyMedia` and the thread sheet).

  Two are still held:
  - **The reply seal's staged reference** — stays a fact in the acts
    card as drawn, or becomes a `StagedReference` row like the
    post's. Drawn as an acts row and blessed as one in
    `copy-voice.md`, but the question itself has no recorded answer.
  - **The Mark action's two drawings** — text-Button pill on the
    comment edits vs bare word on the reply seal. Every board now
    spells `FactRow … action="Mark"`, which reads settled in
    practice and is recorded nowhere as ruled.

- ~~**A `WizardFooter` master needs one more ruling before it can be
  adopted**~~ (slice-2.5 round) — closed 2026-09-09 by jakob's R9:
  the master is scoped to the edge-to-edge anatomy. **Thirteen**
  boards draw a Next. **Four** wrap it in a footer of its own —
  `ComposePick`, `ComposePickVideo`, `ComposePicked`,
  `ComposePickedErrors` — and they are exactly the four whose
  content above runs edge to edge, so the footer is where their
  padding has to come from. Those four now take `WizardFooter`,
  which owns `12px 24px 16px`, and no pixel moved. The other
  **nine** keep their column-owned spacing: their Next sits inside a
  column that already carries the 24px sides, each ending on its own
  bottom value, and a padding-owning master cannot land there — it
  would double the sides to 48px inside the column, or lift the
  button past the column's `overflow: hidden` outside it and reset
  nine different bottom rhythms to one. (`ComposeLicense`'s
  hand-assembled row is a third anatomy again — a sheet's action
  row, hairline · summary · Done — not a wizard footer; its raw
  `0.5px` was in `AxisLabel` and is fixed under §7.)
- **One question the body-XOR pass left open (2026-09-04)**,
  drawing-level: a media post's DETAIL view now shows only its
  description, at body-medium on `text-secondary` where a body-large
  paragraph used to stand — the smallest reading of the ruling, but
  the post page's only words are now set as a caption (`PostDetail`,
  `PostDetailVideo`, `ComposeLanded`, `RemoveConfirm`, `RemoveMenu`).
- **Conformance-round leftovers, no ruling needed, just work**:
  `PendingMarker` and `StanceValue` are unused across the canvas
  since the chronicle fold (prune from the prelude destructure or
  wait for a user); **fourteen more label-small sites still spell
  0.4px** where the token says 0.5px — `ActsCard` ×2, `PickedRow` ×3,
  `CoverRow`, `DescribeSheet`, `PickedSheet`, `PickTray`,
  `UploadNotice`, `EarnedChart`, `PayoutAddress` ×2, `WalletBalance`
  — each a conform item under §7's rule that a component never states
  a raw type value, and each moves pixels, so the sweep wants one eye
  over its boards. **Eight more sites spell the token's own `0.5px`**
  and move nothing when they take it — `ActsCard`, `MediaThumb` ×2,
  `PickTray`, `Chip`, `WalletBalance`, and `ComposePick`'s board ×2 —
  and **three are not tracking at all**: `MediaThumb`'s `12px`/`16px`
  pair and `TopicsLine`'s `30px` leading, which need a rung named
  before they can take one. Board-glue still duplicated in twos and fours (the license lock
  ×4, the seal avatar row ×2, the vouch card head ×2);
  `_ds_manifest.json` frozen at the import commit (only the claude.ai
  app refreshes it); `_adherence.oxlintrc.json` has no wired runner
  and predates the round's new masters.

**Round 4 — the applicant once-each acts (2026-09-03).** The stance
face and New post starts on `ApplicantFeed`, `ApplicantWaiting`,
`WalletApplicant` and `ProfileApplicant` wired per the 2026-09-01
ruling: first tap opens the real surface (`VouchBackPad`, `ComposePick`)
and the act stages; the exhausted kind answers in place with an
info-true snackbar on `ApplicantWaiting`, drawn per the Invites
precedent — no new board. The New-post and stance-face
control-selector flows except these applicant origins alongside the
guest ones, since staged is not landed. 6 gaps closed. Readme
§13 *The applicant once-each round* records the shape.

**Round 5 — the menus (2026-09-03).** Six boards: `ReaderPostMenu`,
`CommentMenu` and `ProfileMenu` (one master per menu, not one per
surface), `PostLicense` (the terms unfolded on the card),
`ComposeCited` (the post wizard's details stage arrived at with a
reference staged) and `ReplyCited` (the same moment on the reply's
seal). 24 gaps closed — 15 post-menu, 5 profile, 3 comment, 1
license-terms view — and the own profile's ⋮ became the share control
itself. 103 → 82 gaps, 897 → 938 edges, 56/51/5 → 58/53/5 flows.
Readme §13 *The menus round* records jakob's rulings.

The three gaps the round reopened are fresh instances of surfaces
already owed, not new debts: `ComposeCited/5` and `ReplyCited/4` want
the tag picker — both closed in the tag round — and `PostLicense/7`
the score drill-down.

**The cite entry point gets a revisit trigger.** Citing opens the post
wizard because the post is the only untargeted creation — offers point
at items, campaigns at anchors. If the item round finds the item to be
a second untargeted, reference-carrying creation, that ruling reopens
and the cite row needs a way to say which is meant.

Rows the round deliberately did NOT draw — each a menu function whose
slice has not been built, and a menu row for a function nothing
answers is a promise the sheet cannot keep:

- **Report this** — belongs to the moderation surfaces of slices 4 and
  8 ([docs/instances/moderation.md](../docs/instances/moderation.md)).
  Its home when it arrives is the post and comment overflow menu.
- **Hide this** (hideActor) — slice 2.6. Its home is the same overflow
  menu.
- **Bookmark** — slice 2.6. Its home is the same overflow menu, ranked
  against the rows already there before it earns a slot.
- **The narrow-phone share-into-⋮ state** — *drawn 2026-09-14*. The reel
  round's rule says share is the first act to leave the action row when
  a phone cannot hold four, and nothing drew the menu it moves into.
  `ReaderPostMenuNarrow` does: the reader's sheet with Share leading it,
  the card below showing the three the row kept. It is drawn at 320 —
  the narrowest phone this system draws for — because the width is the
  state, the way `ViewerLandscape` is drawn rotated; a 390 board with a
  row missing would be a claim about this phone made on a different one.
  Share LEADS the sheet rather than joining the end: every other row
  here is a menu row by nature, share is the one that was a one-tap
  control a moment ago, and a reader opening this ⋮ to share came for
  the row that moved. It is an `entries` board — width, not a tap, the
  shape `ViewerLandscape` and `ComposePickWeb` already take.
- **The reel's deliberate no-⋮ ruling gets a revisit trigger.** The
  stream's rail carries no overflow on purpose. If the menu ever grows
  a row a reel viewer needs in the moment, that ruling is reopened —
  the trigger is a new row, not a new surface.

**The frontends reference only users, and only by exact handle**
(jakob 2026-09-03): that is wrong. Referencing is a search-backed pick
of anything referenceable, per the `ReferencePicker` search anatomy
this canvas already draws. The feature session inherits this.

**The chat surface arrives owing the action row a decision** (jakob
2026-09-03): sending a post *into a chat* is the next contender for a
slot on it — Instagram's send arrow — and it likely ranks above sharing
out of the network entirely. It is ranked against what is already
reachable there before it earns a slot, per the action-row priority
rule (readme §13, the reel round); it is deliberately undrawn until the
chats round.
Narrowed by jakob 2026-12-03, question 31 (a), for its Terms and Privacy remainder: drawn with placeholder paragraphs in round 83; his text follows (359 carries it).

### 25 · Media-slice close-out designs · *design* · **closed 2026-10-06**

Filed by the feature loop 2026-09-01 (jakob: designs shipped later,
bundled). Three small pieces the 2.5.1 close needs:

1. **The veil names its source** (Q47) — **built 2026-09-02**. The
   veil's second line reads *The author's warning* or *The platform's
   verdict*, always, with the reason after it: the two marks read back
   as the same veil, so an unnamed source reads as the other.
   `SensitiveVeil` takes `source`, `PostCard` and `CommentCard` carry
   it, and the *Sensitive & removed* card draws both. Until slice 8
   every live veil is an author mark. A words-only post names it on
   the text veil's own plate, under the blurred words and their `Show`
   (`SensitiveVeil`'s `named`) — **drawn 2026-10-06** as
   `FeedWordsSensitive` (the check round's Q5).
2. **The sensitive mark rides on both edit surfaces** — ruled and
   drawn 2026-09-02 (readme §13 *The compose flow*): EditCompose and
   CommentEdit each carry the seal's Sensitive row, opening the same
   `ComposeSensitive` sheet, so an author can change or clear a mark
   after publishing (the edit contract is complete-state — an edit
   that omits the mark unmarks). The license row keeps its lock
   beside it: the license is fixed by contract at signing, while the
   mark is the author's ongoing judgment.
3. **The web avatar flow** — **blessed 2026-09-02**: web takes
   AvatarCrop/AvatarSeal 1:1, the file dialog playing the system
   picker's part. Crop and seal don't differ by platform, so no web
   board is drawn.
4. **A sensitive-marked comment veils compact** — **built
   2026-09-02**. The whole body, words and pictures as one, is
   replaced by a single comment-scale block wearing the veil's wash,
   glyph, words and source line; the author, timestamp, topics and
   stance stay readable. `CommentCard` takes `sensitive`,
   `SensitiveVeil` grew `kind="compact"`, and *Comments · the thread*
   draws it. The reply-wizard lanes can implement ReplySeal 1:1.
5. **The leave is guarded only when something would be lost** —
   ruled and drawn 2026-09-02 (readme §13 *The compose flow*):
   comments keep no drafts, so leaving the reply wizard or a comment
   edit discards. A non-empty composer — words typed, pictures
   picked, a changed edit — meets the `DiscardConfirm` board; an
   empty one leaves at once, a confirm with nothing to lose being
   noise. The five X-leave edges (ReplyCompose, ReplyPictures(-Web),
   ReplySeal, CommentEdit) each carry both outcomes, and every X's
   label names the cost. Android and web ship the silent
   leave-discards until they catch up.

### 27 · The resting face an unauthored stance target wears (Q42) · *design* · **built**

Filed by the feature loop 2026-09-01 (jakob: to the design session).
The one open piece of the stance control: the face a target wears
when the viewer has authored no stance on it — a shared contract
exactly as §8.4's anchor table is. **Ruled 2026-09-02: 🫥**, the
dotted-line face that says "nothing here yet". It stays outside the
anchor table so an empty control can't read as a standing already
held, stays apart from 🤷 (severed or netted to zero), and keeps the
muted, translucent treatment. Q42 closed; carried into design.md
§8.3/§8.4, this folder's prose, and `StanceReadout`. Both apps
follow.

### 26 · design.md lags the media slice · *system* · **built**

Filed by the feature loop 2026-09-01. `docs/implementation/design.md`
(the design-system doc in the product docs) has absorbed none of the
media-slice rules recorded in readme §13 *The media slice*: the
gallery pager shape, comment-picture rules (single shows whole at its
own ratio, multiples share the square pager, comment pictures never
crop, max four), the describe rules (per picture, optional, never
invented, never on crop), the full-bleed crop + bottom-forward-action
wizard rulings (item 24), the sensitive veil's settled face, and the
covers-are-for-videos / gallery-cover vocabulary. Port the rules;
board-level detail stays in readme §13.

**Ported 2026-09-02** into §6's inventory and §9: the gallery pager
and the caps, crop-then-upload with only the cropped export leaving
the device, the seal's gate, the describe rules, comment media and
its one-level nesting, the profile's one image and its own seal, the
acts sheet, the wizard's ways-out header with the forward action at
the bottom, and the veil as one state rather than a reader-tuned
scale.

### 24 · Wizard ergonomics catch-up in the apps · *implementation* · **closed 2026-12-02**

Jakob's hand test (2026-09-01) found two wizard faults, ruled and
fixed on the canonical boards the same day: the crop viewport was
too small to crop in (now full-bleed — 390 wide on ComposeCrop and
AvatarCrop), and Next lived top-right on early stages then moved to
the bottom while the X inherited the corner — an accidental-leave
trap. Ruling A: **the forward action always lives at the bottom;
the header carries only the ways out** (`← Title … X`), recorded in
`WizardHeader.jsx`. Android (and web compose surfaces) must catch
up to the updated boards.

**Item-23 rulings (jakob 2026-09-01):** (a) *Tag destination* — a tag
chip always leads to the tag page, which is a subpage of search
(reachable from search directly by tapping a tag). Drawn in the tag
round, 2026-09-09. The pair's reveal is the tags-and-references sheet
that already lists a node's tags — there is no expand affordance on a
chip anywhere, and the chip's tap is the page, always. (b) *Applicant
acting rights* — an
applicant may stage each kind of action **once** (one post, one
stance, one comment, …): not browse-only, and never unlimited
staging while approval waits. **Process:** after each slice's
design round lands, the session compacts before the next round.

**Item-23 round 1 — the profile screen — landed 2026-09-01.** Eight
boards on the new Profile page (your own, someone else's, applicant
days, the stances page, the posts and comments views, the edit flow
and its seal), all wired: the 35 profile gaps flipped onto real
boards, 689 edges · 132 gaps · 0 pending. Rulings the round produced,
recorded in readme §13: the compact avatar-left header with the
tappable figures row (Posts + both stance counts — never merged);
the stances page shows each record's own value read-only
(`StanceValue`); the wide stance anchor pairs with Message; chats
ride the band on every tab root (edged to the chat-surface gap);
the avatar's two flows (standalone badge → its own seal; via the
edit screen → the edit's ONE seal covers everything); the chronicle
as wallet-style containers; the comment's target pointer; the tag
and applicant gaps renamed to carry their rulings. New overdue
surfaces the round exposed as gaps: the settings screen, the invites
screen, the profile menus. Next: round 2, the pattern boards
(guest-gate, network-error, key-absent).

Closed by the implementation loop's census (seam 537 A, `tmp_dev/2026-12-02-census-532/census-532.md`):
both apps keep the forward action at the bottom and the ways out in the header, and crop full-bleed.

### 28 · Author the full user-flow set · *design* · **round closed**

Item 22's engine is seeded with seven flows chosen to exercise every
mechanism — the control-selector start and its convergence check, the
two-case AvatarCrop pair, a via-pinned wizard leg, a gap-blocked
ending. What it lacks is coverage. A round declares the journeys the
product actually owes, surface by surface — entry and the key
ceremonies, compose in each of its shapes, comments, wallet and rail,
search, the profile edit paths — reviewing each with jakob, since a
flow is a claim about intent and the graph cannot check that half.
Two lists come out of it worth having on their own: the flows that
resolve, frozen as witnesses and thereafter defended against silent
rerouting, and the gaps that sit on one — which sharpens item 23's
ordering by naming the journeys each gap actually stops.

**Batch 1 landed 2026-09-02 — entry and money.** Twelve flows join
the seeds: `sign-in-with-the-key-elsewhere`, `join-with-an-invite`,
`guest-turns-applicant`, `verify-the-email`,
`verify-the-email-as-a-member`, `make-your-key`,
`vouch-back-for-your-inviter` and `restore-your-key` on entry;
`publish-your-payout-address`, `change-your-payout-address`,
`trace-a-payout-to-what-paid-it` and `see-a-campaigns-money` on
money. Nineteen declared, seventeen resolved, two blocked on
purpose — the tag page and the paying settlement's view. The round
also restructured the master stance pad on jakob's ruling: the pad
is reached from posts, comments and profiles, so `VouchBackPad/4`
now signs to the `back` terminal and leaves you where you were,
while the applicant's vouch-back keeps its own case into `Feed`.

**Batch 2 landed 2026-09-02 — feed, search and comments.** Eleven
flows join: `take-a-stance-on-a-post`, `close-the-filter-unchanged`,
`filter-the-feed-to-nothing`, `filter-the-feed-far-from-the-default`,
`undo-the-narrowing`, `search-into-a-thread` and `narrow-a-search` on
feed and search; `reply-to-a-comment`, `reply-with-pictures`,
`reply-while-the-pictures-upload` and `edit-your-comment` on
comments. Thirty declared, twenty-eight resolved, the same two
blocked. `reply-to-a-post` was promoted to a control start —
«comment count» is repeated on fourteen boards and means one thing on
every one of them — and `take-a-stance-on-a-post` starts the same way
from «stance face», whose four guest and applicant origins reach only
gaps and are reported as the census waiting to grow. All four
outcomes of `FeedSheet/6` are now frozen by one flow each. Coverage
moved with them: 73 of 132 gaps now sit on a declared journey's
boards, up from 59. The reply-wizard leave edges were re-annotated to
the discard in the same round (the media-slice close-out item's part
5; its accidental-leave guard is still an open ruling).

**Batch 3 landed 2026-09-02 — compose and media.** Ten flows join:
`publish-words`, `publish-a-video`, `cite-something`,
`set-your-own-stance-on-your-post`, `pick-a-kept-draft-back-up`,
`edit-your-post` and `remove-your-post` on compose;
`set-the-cover-and-order`, `describe-your-pictures` and
`publish-while-the-uploads-run` on media. Forty declared, thirty-eight
resolved, the same two blocked. The three body shapes now each have
their own flow, and `ComposeDetails/10` is frozen both ways — pinned
to `ComposeSeal` by the three publishing flows and to
`ComposeUploading` by the one that publishes against the gated seal.
Two more control starts join the census: «+ Cite something» over four
composers and «Describe the pictures» over four picture surfaces, both
converging with no origin left undesigned and neither needing an
`except` — `ComposePicked/2` reads «Describe», a different label, so
it stays out. `pick-a-kept-draft-back-up` gives the edge the publish
seed sets aside its own home: `ComposeExpired/15` is the one place the
nav's New post meets a kept draft first. Four journeys conclude on the
`back` terminal, which only a declared end may do. Coverage moved
again: 82 of 132 gaps now sit on a declared journey's boards, up from
73; the journey-stopping census held at thirteen, since the new
New-post flows repeat the seed's seven undesigned origins rather than
adding any.

**Batch 4 landed 2026-09-02 — profile, the web wizards, the reader
sweeps. The round's authoring is complete.** Ten flows join:
`see-who-stands-with-someone`, `find-the-thread-a-comment-answers`,
`edit-your-profile`, `take-a-stance-on-a-person` and `message-someone`
on profile; `publish-from-the-browser` and `reply-from-the-browser` as
the web parallels; `visit-an-author`, `open-a-posts-pictures` and
`follow-a-citation` completing the five repeated reader controls.
Fifty declared, forty-six resolved, four blocked — the two standing
ones joined by the chat surface and the cited node's own surface.
Three read journeys conclude on arrival, and the schema has no shape
for an end that *is* the arrival: a flow must name an end edge, so
each ends on the reading act its arrival board offers in place — «On
them» on the stance lists, the chronicle tab already showing, the
gallery pager. «Message» could not become a control start at all —
all three of its origins reach only the chat-surface gap, and a
control start whose every edge is undesigned fails outright rather
than blocking, so `message-someone` starts from the board and
declares the gap edge as its end, which is what makes it an honest
blocked claim instead of a failure. Five control starts join the
census — «the figures row» over five profiles, «the stance anchor»
over three, «author chip» over thirteen post surfaces, «post media»
over eleven and «reference count» over eleven — all converging, none
needing an `except`. Both web boards are declared entries, so both
flows start from the board; `ComposePickWeb` rejoins the native
wizard at the crop, not at details, and needed a pin the native
publish flow does not: from the web pick the search also runs out
through «Write words instead» into `ComposePick` and back to the
crop, a detour the native flow's own start board blocks as already
seen. Coverage: 94 of 132 gaps now sit on a declared journey's
boards, up from 82; the journey-stopping census moves from thirteen
to fifteen, the two new blocked ends.

**Close-out landed 2026-09-02 — the round is closed.** Jakob ruled the
round's findings through as recommended, and four of them changed the
engine. A flow may now omit `end` and conclude on ARRIVAL at the board
its last point lands on, so the three read journeys stop borrowing a
reading act to end on — `see-who-stands-with-someone`, `visit-an-author`
and `open-a-posts-pictures` each drop a self-terminal end, one of which
was a `detour` edge doing duty as a conclusion. A control start's origin
boards now count among the flow's boards, which is what the shared-board
index and the gap triage were missing: coverage jumps from 94 of 132
gaps on a declared journey's boards to 130, leaving just two off every
flow, and the shared-board index grows from 28 boards to 49. The
journey-stopping census now ignores a control origin whose every outcome
is a terminal — it stops no journey, the act completing in place — which
changes no count today, all eleven such origins carrying gaps. The
`$doc` also stopped overpromising: a gap on an END resolves blocked, an
honest claim on design owed, but a gap on a START fails, since a journey
that can begin from no existing screen is an authoring error. Two flows
came off the bench, both blocked on purpose: `search-and-open-a-post`
(the standalone post detail) and `add-a-topic` (the tag picker, whose
«+ Add a tag» is offered on nine boards but reaches only that gap from
every one of them, so a control start would fail rather than block).
Fifty-two declared, forty-six resolved, six blocked, the census at
seventeen.

An optional tail remains, worth authoring only if a later round wants
the bench exhausted: `retry-an-unusable-invite`,
`recover-a-forgotten-password`, `make-a-key-without-a-backup`,
`search-finds-nothing-then-something`,
`change-the-license-before-signing`, `mark-your-post-sensitive`, and
`check-what-the-edit-signs`, which first needs a ruling on whether a
detour may start a flow.

### 29 · design.md is removed in favour of the design directory · *system* · **closed 2026-10-06**

Closed by the check round (jakob 2026-10-06): `docs/implementation/design.md`
shrinks to a pointer at `design/`; implementation executes it, relayed
through the design ⇄ impl seam (entry 055).

Jakob's direction 2026-09-02: this folder is the design home, and
`docs/implementation/design.md` is a second copy of the same rules that
has to be kept in step by hand — item 26 was one such catch-up, and the
next drift is already accruing. Audit the file section by section,
carry anything load-bearing that `readme.md` does not already say into
it, then delete the file and point `docs/README.md` (its index entry
under implementation) at `design/` as the design home.

The referrers are the work, not the delete. `docs/open-questions.md`
cites it seven times, and roughly a hundred and fifty source files
across `android/`, `web/` and `design/components/` carry `design.md
§8.3`-style citations in their comments — the design system's own
components among them. Decide once what those become (a `design/readme.md`
section reference, or nothing) and sweep them in one pass; a dangling
citation is worse than the duplicate doc it replaces.

### 30 · The app pads lag the boards' pick readout · *implementation* · **closed 2026-12-02**

Both apps still draw the anchor's WORDS beside its face on the open
pad — Android stacks face, words and pair centred
(`StancePad.kt`'s `StanceReadout`); web renders `🙂 Nice` on one line
with the pair beneath (`stance-readout.tsx`'s `StanceStanding`). The
design system dropped the words from the drawing on purpose — face,
words and pair are three encodings of one value, two too many — and
moved them to the screen-reader line, where they still protect the
readers §10 exists for (`StanceReadout.jsx`'s recorded divergence).

The boards spec the block as a labelled readout above the field:
*Your pick* in `label-small`, then the face and the exact pair on one
line, with the standing above it and the landing below — each of the
three labelled above its own value so the eye can compare them without
reading. Neither app draws the label. Catch both up, and keep the
spoken line naming the anchor and both axes.

Closed by the implementation loop's census (seam 537 A, `tmp_dev/2026-12-02-census-532/census-532.md`):
both apps draw `Your pick` over the face and the pair, the anchor's words kept on the spoken line.

### 31 · Comment video and the media error states · *design + system* · **built**

Filed by the feature loop 2026-09-02 (jakob: a comment should carry a
video and a cover like a post, and both scales need error states for
too-big files and unknown formats). Extends item 21's territory.
Rulings in readme §13 *Comment video and the media error states*.
Built: a comment's grammar is the post's at comment caps — four
pictures OR one video with its cover, the byte caps recorded as
product constants (picture 10 MiB, video 100 MiB in a post and 50 MiB
in a comment, cover 10 MiB); *Reply · a video and its cover* (the
platform picker's video case, `ComposeCover`'s cover row inlined at
comment scale, the pager's square frame); *Reply · files refused* and
*Pick · files refused* (the refusal drawn where the file was offered,
the cap named only there); `MediaThumb` grew the composer's video
anatomy (play disc, duration — authoring-side only) and
`UploadErrorLine` grew the no-Retry form, since retrying cannot make a
file smaller or a format readable. `publish-a-post` gained a pinning
waypoint: the refusal board's own Next reaches the crop, so the first
leg needed the step it means.

**Round 2 — the six open pieces, all ruled (jakob 2026-09-02):**

1. **A video takes one description; its cover takes none.**
   `DescribeCounter` grew `subject`, so the row reads *Describe the
   video · 0 of 1 described* and opens the same describe sheet. The
   post wizard's details step gained the describe entry the media
   slice already gave it in words — `describe-your-pictures` now
   starts on five boards, which is what the witness reblessed.
2. **A comment's video plays like a post's** — muted autoplay in the
   square pager, the sound control only, no play/pause and no
   duration pill on a reading surface. *Comments · a video, pictures
   & own comment* draws it.
3. **The add label follows the state**: empty *+ Add pictures or a
   video*; with pictures *+ Add pictures · n of 4*; with a video, no
   add control. `CommentEdit`'s *+ Add · 1 of 4* conformed.
4. **Web takes ReplyVideo 1:1** — file dialog plus the drop path, no
   web board, the avatar blessing's form. The web drop hint reads
   *…or drop pictures or a video here.*
5. **Screens write MB, the caps are MiB** — 50 MiB is 52.4 MB, so the
   readable number under-promises and never refuses a file the
   product would take.
6. **`reply-with-a-video` is declared** beside `reply-with-pictures`
   and blessed into the witness.

The format contract the refusal states implement lives in
api-spec.md and is summarized in the readme block: WebP + MP4
(H.264/AAC) sniffed from bytes, GIF converted on the device (so the
picker never refuses one), an animated WebP a still, and a frame
cover extracted on the device and uploaded as the account's own
picture. api-spec.md carries the comment grammar and the 50 MiB
comment cap as of this round.

### 32 · Video compose — what the boards still leave undrawn · *design* · **built**

Filed by the feature loop 2026-09-02, from the web lane's 1:1 audit
against the item-31 boards (post-#596 state). Six small pieces, plus
one contradiction to reconcile:

1. **The web pick path has no refusal route.** `ComposePick` edge 9
   reaches `ComposePickedErrors`; `ComposePickWeb` edges 7/8 (drop
   region, file dialog) reach nothing on refusal. Either declare the
   1:1 (as item 31 round 2 did for ReplyVideo on web) or draw the
   web variant.
2. **No mixed-kind refusal copy.** Nothing anywhere words the
   "pictures or one video, never both" refusal; the web app's line
   is invented. The refusal boards carry only too-big and
   unreadable-format lines.
3. **No video-cap refusal line on the post pick refusal board.**
   `ComposePickedErrors`' size line is picture-worded ("That picture
   is too big — a picture can be up to 10 MB."); the 100 MiB post
   video case has no drawn words.
4. **`ComposeCover`'s back edge is still picture-first** (via 1 →
   ComposeCrop) while both pick boards branch video *around* the
   crop. The apps follow the step list (Cover → Pick); the edge
   should say what the apps do, or rule otherwise.
5. **Frame-sample positions are undrawn.** The cover step offers
   three frames; nothing says where they come from. Web ships
   10% / 50% / 90% (avoiding fade-in black at t=0) — bless or rule.
6. ~~**The cover preview's playing state is undrawn.**~~ Closed by
   the slice-2.5 round: *Cover · the preview playing* draws it with
   the post detail's own transport, minus a fullscreen toggle the
   composer has nowhere to send. Web's native-controls deviation
   retires with it — a conform item for that app.
7. **Contradiction to reconcile:** the readme block above says GIF
   "never refuses" because the device converts — true on Android,
   but the ruled web behavior (jakob 2026-09-02, after #596) is that
   an ANIMATED GIF refuses in the browser with words: no
   animated-WebP encoder exists on the web platform (a still GIF
   converts fine). The readme's format contract needs the web
   exception recorded.

**Additions from the comment-video round (feature loop,
2026-09-02 evening; both platforms' final audits):**

8. **TWO PLATFORM MISMATCHES SHIPPED — these lead the item.**
   (a) *The post card's playback controls.* Item 31 round 2 point 2
   says a comment's video plays "like a post's — the sound control
   only, no play/pause and no duration pill on a reading surface";
   android read that as binding on post cards too and stripped them
   to sound-only, while web kept the full transport controls it
   shipped first (reading the roadmap's "the viewer's real
   controls" as the post-card ruling). One of them is wrong —
   needs the ruling, then a one-line conform on the loser.
   (b) *The back arrow's discard.* The boards route only "X —
   leave" through DiscardConfirm; the back arrow (via 1) is a plain
   cancel that also loses a written comment. Android made BOTH ask
   (announced deviation); web implemented as drawn (back discards
   silently). Rule it, fix the edge or the app.
9. **Candidate refusal copy awaiting blessing** (in the apps now,
   marked invented): post video cap *"That video is too big — a
   video can be up to 100 MB."*; animated GIF *"That GIF moves, and
   CoGra can't take a moving GIF here. A still one is fine."*; post
   mixed-kind *"A post carries pictures or one video, not both."*;
   comment mixed-kind *"A comment carries pictures or one video,
   not both."* (The comment video cap line IS boarded — item 31's
   50 MB line shipped verbatim.)
10. **"A video is the whole body" state** — once a clip is in,
    both composers show no add control and no explanatory line
    (web's post pick region says "A video is the whole post";
    nothing at comment scale). Draw or bless.
11. **Over-cap picture count truncates silently** — an 11th
    picture (post) or 5th (comment) just vanishes; no refusal line
    is drawn for count, only for size/format.
12. **CommentEdit with a clip is undrawn** — and the cover cannot
    change after upload without re-uploading (immutable asset
    row), so the edit surface needs deciding, not just drawing.
13. **The describe sheet still speaks picture to a clip** — the
    master's title and field label aren't blessed for video.
14. ~~**A clip's upload FAILURE on the composer is undrawn**~~ —
    the comment scale is *Reply · the clip didn't upload*, and the
    slice-2.5 round ruled the post scale takes that board 1:1: same
    tile ring, same words, Retry beside Remove. No board of its own.

**The video conform round — all fourteen ruled and built (jakob
2026-09-03).** Rulings in readme §13, *The video conform round*;
the drawn work below.

Ruled: playback stands as drawn (sound only on every reading
surface, both scales); the back arrow gates like the X on a
non-empty comment; the post video cap, the mixed-kind lines and
the moving-GIF line are blessed copy; count overflow becomes a
refusal instead of silent truncation; staged content wins a mixed
selection, and a fresh mixed batch keeps the pictures; the clip is
the whole body and a line says so where the add control was; four
cover frames at 1s / 10% / 50% / 90%, deduped; a frame needs no
crop and a gallery picture does; the cover is changeable at edit
through the gallery alone; a failed upload keeps Retry; the
describe sheet gets the clip's shape and both shapes carry the
reason permanently; the cover is the clip's face wherever the clip
isn't running, and never returns once playback has started.

Built: six boards — *Pick · a video is the whole post*, *Cover · a
picture of your own* (the locked crop, AvatarCrop's construction),
*Describe the video*, *Edit post · a video body*, *Reply · the clip
didn't upload*, *Edit comment · a clip*. Both refusal boards grew
the full vocabulary on a full tray, which is what makes the count
and mixed-kind rows honest. `DescribeSheet` grew its `video` shape
and both it and `DescribeCounter` grew the permanent sub-line.
`ComposeCover`'s back arrow reaches the pick; `ComposePickWeb`'s
drop region and file dialog reach the refusals 1:1, and web takes
the whole-body state 1:1 as well.

Doc write-back: api-spec.md carries the two-contents contract (the
cover is its own asset, named on `AttachmentInput`, its pointer
swapping at edit-sign as a layer on the attachment, never an
alteration of the video) and the corrected GIF words;
data-model.md moves `cover_media_id` to the junction rows and adds
the manifest's cover digest (per-asset map key 3); roadmap.md gains
the fullscreen viewer, the reel view and change histories, and
2.5.2's inline-controls line is corrected.

**Left for the apps** (conform, not design): web strips its in-card
transport controls; web adds the back-arrow gate; both adopt the
blessed refusal wording; both refuse an animated GIF with words;
both give a failed clip upload Retry. The cover-pointer move is a
schema change both apps and the backend follow.

### 33 · Video playback and the rest of the clip's life · *design* · **round B built** · **closed 2026-09-03**

Filed by the feature loop 2026-09-02, from the android lane's 1:1
audit against the item-31 boards. What the video slice built to
rulings-without-boards, and what has no answer at all yet:

1. ~~**Feed/detail playback chrome.**~~ Closed by round B: the
   **control ladder** is drawn — a card's sound disc, the detail
   view's play/pause and timeline, the viewer's full transport, the
   stream's seek line.
2. **When two clips are visible, which plays?** Undrawn; android
   gates autoplay at 70% per-frame visibility. A rule wants stating.
3. **What the author sees when a GIF is picked.** Neither platform
   can encode animated WebP with a documented API (android:
   Bitmap.compress is single-frame, the NDK decoder reads one frame,
   Transformer takes one frame; web: no encoder exists), so the
   readme's "GIF converted on the device" cannot ship as written —
   the author-facing surface for a picked animated GIF needs design
   (the candidate: refuse with words on both platforms, extending
   the ruled web behavior).
4. **Video in the media viewer / fullscreen.** 2.5.2 says "the
   viewer's real controls"; 2.5.3 lists "the media viewer" — the
   slices contradict on ownership. Both apps ship inline controls
   only.
5. **Describing a video.** ~~The video shape of the sheet is
   undrawn.~~ Closed by the video conform round (item 32):
   `DescribeSheet` has the clip's shape and *Describe the video*
   draws it.
6. **EditCompose with a video body** — ~~no board draws editing a
   post whose body is a clip.~~ Closed by the video conform round:
   *Edit post · a video body*.

**What the video conform round settled here (jakob 2026-09-03):**

- **Point 2 is ruled** — one clip plays at a time, at **70%
  per-frame visibility or more**. Android's gate, blessed.
- **Point 3 is ruled** — an **animated GIF is refused with words**
  on both platforms; a still GIF still converts. The readme's
  format contract is corrected; the line is blessed copy.
- **Point 4 is ruled** — the **fullscreen viewer owns the real
  controls**, inline surfaces stay sound-only, and the roadmap now
  says so at 2.5.2 and 2.5.3 rather than contradicting itself.
- **Point 1 stays open, and leads round B.** The chrome question is
  really a shape question: **9:16 reel-style and 16:9 horizontal
  clips both exist, and square is the COMMENT scale's shape only** —
  a post card squaring everything is a bug. How the two ratios sit
  in a feed card is deliberately undrawn and is this item's lead
  question.

**Round B — what it settled (jakob 2026-09-03, all four questions
ruled in session; drawn the same day, readme §13, *The reel round*):**

1. ~~**The in-feed display vocabulary for a clip's own shape.**~~ A
   clip keeps its **native ratio clamped to tall**: 16:9 and 1:1
   display true, anything taller than 4:5 centre-crops to it, the
   cover crops identically, and **letterboxing exists nowhere**.
2. ~~**The cover's display semantics, drawn.**~~ *Feed · the cover at
   rest* draws both frames — the cover before first play, and the
   **suppressed-autoplay card** wearing a play disc where the sound
   disc sits, the one card in the product that draws play. Quoted
   targets and history rows wear the cover as a thumbnail (prose).
3. ~~**The fullscreen viewer's own surfaces.**~~ Three boards —
   *Viewer · a picture*, *· a video*, *· rotated* — with the full
   transport, pinch-zoom, the gallery's swipe, dismissal by X, swipe
   down or backdrop, no acts, and no description shown.
4. ~~**The reel view's surfaces.**~~ *Reel · the stream*: portrait
   clips only, **the default feed mechanically narrowed**, no second
   algorithm and no header saying so — the score on the rail is what
   says it. The rail is author · stance · comments · share · score,
   and the score is the **detail door** that squishes the clip to the
   top of *Post · a video, the clip pinned*.

Round B also drew **the standalone post detail** (both bodies), which
the canvas had owed since it was wired — `search-and-open-a-post` is no
longer blocked, and the chronicle rows and every post's media now land
on a board.

**Review round 1 (jakob, same day)** closed the two questions the round
had left open and fixed what the canvas showed:

- **Share is on the feed card too**, and the action row now has a
  stated order: stance, score, comment, share — the order of
  importance, and the queue by which the row gives way. On a phone too
  narrow for all four, share moves into the ⋮ menu first; a new action
  is ranked against what is already reachable before it earns a slot.
- **Letterboxing exists nowhere, pictures included.** A comment's
  uncropped pictures display-crop to their square frame, centred, the
  way its clip already does; the whole frame is one tap away in the
  viewer. Display only — nothing about the no-crop-at-upload ruling
  changes, and the bytes stay the author's own. **A comment clip's
  cover crops with it** (ruled 2026-09-10), the way a post's does — the
  cover is the clip's own face, so one frame holds both. A conform item
  for the apps.
- **The score element keeps its double meaning** — the drill-down from
  a card, the detail door from the stream's rail — and is not renamed.
- The **viewer boards were broken on the canvas** and are rebuilt: see
  the round's PR for the root cause (a flex-sized stage with a
  percentage max-height that never resolved).

### 34 · The change-history surface · *design* · **ruled** · **closed 2026-09-22**

Filed by the video conform round 2026-09-03, from jakob's ruling
that **everything versioned shows its change history to the user**.
Ruled 2026-09-22 and drawn as would-like #2 in the post-MVP tree —
thirteen boards on the Change histories page (readme §13, *The
change-histories round*; `copy-voice.md` carries the words).

1. **One pattern, one board per kind.** A page title, a list of whole
   versions newest first, the current one marked, the additive law at
   the foot — the shape does not change with the kind, only the master
   the versions are drawn by (`PostHistory`, `CommentHistory`,
   `ProfileHistory`). A stance is the exception that proves it: it is
   a history already, so it gets a timeline rather than a chronicle.
2. **A version row is the whole version, never a diff.** The store
   keeps complete states and L1 signs a full new record per edit, so a
   difference is something a reader works out by reading; computing one
   would be a claim about which change mattered. From a row, the
   version's own detail opens where the kind has one
   (`PostVersionDetail`).
3. **A tombstoned version keeps its row**, wearing the mark in the
   content's place at its own date. Per-version removal is drawn
   (`VersionRemoveConfirm`), and the author's register leads with
   *Remove the whole post* — the head never falls through, so nobody
   should be able to kill an object by removing versions one at a time.
4. **`Edit history`**, in the ⋮ beside `Edit` — `History` is taken
   twice over — and the `Edited` marker becomes a door too. Both appear
   only once a second version exists.
5. **The stance case is the timeline**, read off the record mirror with
   no table added: every record cast along the pair, newest first,
   severance standing in it as the counter-record it is. Its header
   says in plain words what the standing adds up to, because the fold
   clips; the exact raw sum rides geek mode. The doors follow the door
   rule — a face is an authoring door and is fully spent, so the
   readouts open the history: a row's value, and the pad's `Current
   opinion` line.

The chat container's own chronicle is drawn: the chat details round's
`ChatHistory` (post-MVP). `CommentCard` carries the redaction state
(`redacted`): a removed comment version wears the mark in
`CommentHistoryOwn` (post-MVP), and a removed comment in its thread in
`CommentRemoved` (readme §13, *The comment-removal round*).

### 35 · Video playback — decisions the transition fix surfaced · *design* · **ruled** · **closed 2026-09-08**

Filed by the feature loop 2026-09-03, from the on-device transition
fix (PR #615), which made the feed↔detail handover clean without
choosing any new look. Ruled 2026-09-08; all three are conform items
for the feature session, not design work still owed:

1. **Media renders full-bleed on the card and on the detail alike.**
   The frame is the screen's width on both, which is what the canvas
   already draws — the app's 996×996 detail and 912×912 card come
   from a 32dp inset and a Card's 16dp padding, and both insets are
   drift. Equal frames also cost the handover its ~9% growth: with
   nothing to grow between, the picture simply stays.
2. **The transition is a shared element on the media frame; the
   chrome fades.** M3's container transform — the one thing the
   reader is following is the picture, so it persists in place while
   the surface around it changes. With the frames equalized by (1)
   the shared element does not resize, which is what makes the
   handover read as one surface opening rather than two screens
   swapping.
3. **A video post's card description says the clip**, never
   "1 picture" — `1 clip · 0:24`, the kind and its duration
   (`guidelines/copy-voice.md`, blessed). A clip announced
   as a picture is the card saying something untrue to the one reader
   who cannot see the difference.

### 36 · A display name is optional · *design* · **ruled** · **closed 2026-09-10**

Ruled by jakob 2026-09-08, against the input-error round's premise
that a profile must carry a written name. Account creation never asks
for one, a profile with none is presented by its handle alone, and the
handle is the only name the product requires. All three below are
conform items for the feature session, not design work still owed:

1. **`Actor.displayName` is optional — a breaking schema change.**
   Its `ModeratedText.value` is null where the actor never wrote one,
   the shape every optional moderated field already takes, and
   `prepareProfileUpdate` takes the explicit-null clear it used to
   refuse ([api-spec.md](../docs/implementation/api-spec.md)).
   Backend, `schema.graphql` and both generated clients move
   together.
2. **Profile edit validates nothing locally.** The empty-name check
   was the surface's only local rule, so `ProfileEditError` retires
   with it: Save's outcomes are the seal, and the faults the seal
   already owns.
3. **Every surface that prints a name falls back to the handle** —
   the author chip, the profile header, a mention, a search result.
   The handle alone, never a stand-in name.

**A Collective is founded the same way.** `PrepareCollectiveInput`'s
`displayName` is optional, an explicit null clears it exactly as on a
person's profile, and a Collective with none written is presented by its
handle. Point 1's breaking schema change carries the field (ruled
2026-09-10).

### 37 · The edit batch's mechanics are the implementation's call · *implementation* · **closed 2026-09-08**

Ruled by jakob 2026-09-08. A new tag or citation is **not an edit in
the mechanical sense** — the records are separate gestures, and
`PreparePostEditInput` keeps carrying no `tags` or `references`. For
the author, though, the edit screen is the right place to reach them,
and the boards draw that: the content edit and its topic and citation
acts stage together and seal as one.

**The UX invariant is fixed and not the implementation's to move**:
one seal, one act count, all-or-nothing. **How that is assembled is
the implementation session's own decision** — one prepare that grows
the fields, or the client staging the three prepares and sealing the
batch. The boards and the contract are both satisfied by the second,
which is why the contract is not moving to meet the first.

### 38 · The desktop round · *design* · **parked until implementation runs smoothly on its own**

Parked (jakob 2026-10-06): implementation comes first, and the round
waits until it runs smoothly on its own — perhaps a web design round
after that. Held open by the scope ruling of 2026-09-09 (readme §2): the mobile set
is what this system draws, and a desktop visitor gets the mobile-derived
layout unoptimized until this round runs. What parked into it:

1. **The card idiom above phone width** — whether the full-bleed card and
   its 8px seam belong to the 42rem column's edge or to the viewport's.
2. **The fullscreen viewer on desktop** — there is no rotate, no pinch
   and no swipe-down; Escape and the arrows already exist in the master
   and ship as they are, so the round decides what stands in for rotate
   and whether the browser's own fullscreen is offered.
3. **The share fallback's desktop dress.** Copy-the-link with a *Link
   copied* snackbar is ruled and ships now, unoptimized like the rest.

Nothing desktop-specific is built before this round, save the landing:
jakob drew it for a wide window too (2026-12-21, B4; `LandingWide`), and
the app behind it stays the phone column.

### 39 · The UI conformance audit's undrawn states · *design* · **the states are drawn** · **closed 2026-09-09**

The 2026-09-08 audit found states both apps reach and no board draws;
where the design was silent both apps invented an answer, and the two
answers disagree. jakob ruled the whole set 2026-09-09. The six that
needed **drawing** are done — readme §13, *The audit states*:

- ~~**16 · Chronicle pagination**~~ — infinite scroll matching the
  feed, and `ProfileMoreFailed` for the page that doesn't arrive.
- ~~**17 · Profile not-found and whole-profile read-failure**~~ —
  `ProfileNotFound` (terminal) and `ProfileUnreachable` (retries).
- ~~**18 · The set-new-password surface**~~ — `ResetNew`, the reset
  link's destination. The **token** finding needs nothing here: the
  boards have always said *link*, and the apps take their lines.
- ~~**19 · Malformed-invite input**~~ — `InviteEntryError`, one line.
- ~~**20 · Android's verification landing**~~ — `VerifiedApp` and
  `VerifyExpired`. Links only; no in-app token paste.
- ~~**25 · The reply-pad help topic**~~ — `ReplyPadHelp`. The copy was
  already blessed; the board and the edge were what was missing.

**jakob blessed the whole set 2026-09-09** and the lines sit in
`copy-voice.md`'s topical sections. What remains is conform work, not
drawing, and belongs to the apps: they take these boards' lines
verbatim, and the word **token** leaves the reset and verify flows when
they do. The desktop questions — the fullscreen viewer and the desktop
card idiom — are parked to item 38 by jakob's scope ruling.

### 40 · The field flow badge is invisible, and the gate likes it that way · *build* · **ruled** · **closed 2026-09-10**

`check-flows` verifies `data-flow` on the `<input>` opening tag itself,
but `::after` generates no box on a replaced element, so every field
badge is invisible-but-valid — six boards before the audit-states round
and its fields since. **The badge moves to the field's wrapper**, where
it paints, and the gate accepts it there (ruled 2026-09-10): a marker
nobody can see verifies its own presence and nothing else.

### 41 · The recovery code's two loose ends · *design* · **ruled** · **closed 2026-09-09**

Filed by the W0 conform lane 2026-09-09 (questions 29 and 30 of the
conformance audit's design-session list). Both sit on the recovery
code; neither blocked the fixes that shipped.

1. **The settings backup card shows a recovery code no board draws
   there.** The ceremony's code lives on a dedicated screen and is
   now the trap the board rules — back swallowed until the typed-back
   confirmation. Settings shows the same code inside a card on the
   settings screen itself: the mismatch line arrived for free through
   the shared component, the trap did not — trapping back there would
   strand the reader in settings. The stakes are the ceremony's (the
   code is shown once and never stored), so the choices are: give the
   settings backup its own screen riding the drawn board, trap the
   settings screen while the code is up, or bless the card as a
   deliberately lighter surface. Implementation's input: the
   dedicated screen — same stakes, same screen; the other two either
   invent a trap no board draws or leave the loss open.

2. **`graph.json` fires the mismatch on a press the master forbids —
   and the platforms split on it.** The RecoveryCode→
   RecoveryCodeMismatch edge triggers on pressing "I've written it
   down" with a wrong code, but the RecoveryCode master draws that
   button `disabled={!matches}` — the press cannot happen. Each W0
   lane resolved the contradiction toward a different source.
   Android follows the master: the button stays disabled until the
   code matches and the line appears in place from the first wrong
   character — which also flags a reader mid-way through typing
   correctly, since a partial never matches the whole. Web follows
   the readme's validation timing ("on submit, then live only where
   already marked") and the edge: the button is live once anything
   is typed, a wrong press puts the line on the field, and from then
   on it re-reads live. The ruling picks the reading — the losing
   platform is a one-line fix — and settles the timing with it. If
   an eager signal is wanted, the honest one is prefix divergence: a
   typed prefix the code doesn't start with can never become right,
   while a correct partial shows nothing.

**Ruled by jakob 2026-09-09**, both ends:

1. **The settings backup gets its own screen**, riding the drawn
   RecoveryCode board — same stakes, same screen. Item 20 carries it:
   the settings round draws it in context.
2. **The earned button stands, and the mismatch is a diverged
   prefix.** "I've written it down" keeps `disabled={!matches}`, so
   the line answers the typing rather than a press that cannot
   happen: it appears the moment the typed text stops being a prefix
   of the code, never on an empty field and never on a correct
   partial, because a partial is still on its way to being right and
   a diverged prefix never can be. `graph.json`'s edge reads the
   divergence, `RecoveryCodeMismatch` holds a real diverged prefix,
   and readme §13 names the recovery gate as the on-submit timing
   rule's one exception — the button never enables on a divergence,
   so a signal held for submit never comes. Both apps conform: web's
   button stops being live before the code matches, and Android's
   line waits for divergence instead of firing on any partial.

### 42 · The sensitive sheet's line is post-shaped · *design* · **ruled** · **closed 2026-09-09**

Filed by the w0-web lane 2026-09-09. Item 25.2's Mark row is now on
the comment editor, and it opens the same ComposeSensitive sheet the
post seal uses — whose one explanatory line, "Veils the pictures and
the description until a reader chooses to look", is written for the
post. On a comment the veil covers the words and pictures as one.
The apps show the drawn line verbatim rather than invent comment
copy. Ruling: one line for both scales, or a comment wording — and
if the latter, its words.

**Ruled by jakob 2026-09-09: one line for both scales.** The sheet
says `Veils the pictures and the words until a reader chooses to
look.` — a comment has no description to name, and a post's
description is words. The "?" behind the sheet caught up with the
settings round (jakob's re-bless, same day): its paragraph now reads
*the words* too, and the mark is explained one way again.

### 43 · What the shell round could not finish · *design* · **ruled** · **closed 2026-09-10**

Filed by the w1-web conform lane 2026-09-09. Three stops, each a
question the boards leave open; none blocked the rest of the shell.

1. **Three entry arrows point nowhere drawable.** The PageHeader
   master rules the arrow is a LINK — "a deep-linked visitor with no
   history still lands somewhere sensible" — and three entry boards
   draw destinations (`Join`→InviteEntry, `Reset`→SignIn,
   `KeyCeremony`→ApplicantFeed), but `InviteEntry`, `SignIn` and
   `Restore` draw `{"kind":"back","to":[{"terminal":"back"}]}` — the
   history the master forbids relying on. Where do those three
   arrows point for a visitor who arrived by URL? The band waits on
   the answer for all six entry screens (adopting three of six would
   split the flow's look); the conformance register carries the
   entry task-screen layout under W7.
2. **`CograBand`'s chats line contradicts the graph.** The master's
   docblock says the chats affordance rides *every* tab root;
   `graph.json` routes a signed-in chats tap to
   `{"gap": "the chat surface (not designed)"}`. Both cannot be
   acted on at once — the apps currently follow the graph (no dead
   button; the band draws the affordance only once a surface exists).
   Bless that reading or redraw the edge.
3. **How much of `BorrowedViewBand` can be true before the ranker.**
   The band names a vantage, and the feed beneath it is chronological
   until slice 3's ranker — so the question is whether naming whose
   view this is says anything the feed does not yet do, and which
   vantages are knowable without a contract field the schema has not
   grown.

**Ruled by jakob 2026-09-09**, all three stops:

1. **The three arrows name boards.** `InviteEntry` and `SignIn` are
   roots of the funnel, and up from a root is the public front door:
   both go to `FeedBare`. `Restore` is reached only from signed-in
   surfaces whose key is absent, so up is that reader's own home —
   `KeyElsewhere`, which is also where the app opens for them. All six
   entry screens now name a board, so the entry band's layout task
   (W7) can take them together.
2. **The canvas draws the whole app; each release builds its slice.**
   Designing feature by feature would move the same surfaces every
   time a new one arrived beside them, and every move is frontend work
   done twice. So the boards settle the end state and the apps add the
   pieces their slice binds: an affordance whose destination is
   neither designed nor built stays out until one exists, and nothing
   ships a dead or lying control. The rule lives in readme §2. It
   settles the chats stop without redrawing anything — `CograBand`'s
   line and the graph's gap were never in conflict, the band carries
   chats because messaging belongs on every tab root, and the apps
   draw it the release a chat surface exists. The edges stay as they
   are; the docblock says which half is end state.
3. **The guest and applicant bands ship now; the rank waits.**
   Naming a vantage needs no ranker, and both of those vantages are
   knowable without a new contract field — genesis for a bare
   arrival, the applicant's own inviter for an applicant — so both
   bands stand from the start over a feed that reads newest. What
   waits for slice 3 is the borrowed *order*, the invite-link vantage
   and the field it needs, and the band's line about ranking. The
   vantage ladder is recorded in readme §13 beside the band's rules.

**`KeyElsewhere` is confirmed** (jakob, same day): `Main` is the
signed-out invite-link feed — every act on it guest-gates — so the
signed-in home the ruling's reason names is `KeyElsewhere`, the
app-open entry for a key-absent reader, and the edge draws it.

**The error twins keep their screens' arrows** (jakob, same day —
stop 1 is about the screen, not the board): `InviteEntryError`,
`SignInError` and `JoinInvalid` resolve to `FeedBare` and
`RestoreError` to `KeyElsewhere`, each wearing its parent's case
verbatim, because a screen and its error state are one control and
one control reads one way.

**Both borrowed-view bands ship now** (jakob's ruling, 2026-09-10 —
this reverses stop 3): the applicant band shows from the moment an
invitation-link account exists, before the email is verified and
before the application lands, and the guest band replaces the guest
notice with the genesis moderator's name. Both feeds stay
newest-first. What stop 3 refused was a label claiming a ranking
that does not exist; the band's sentence claims a *vantage*, and
whose posts a borrowed feed shows is true the moment the vantage is
served — the ranker only changes their order. The borrowed-vantage
field the contract owed lands with them.

**The vouch-back reading ships too** (filed by the f2-bands lane as
unruled, ruled by jakob the same day): §13 hands the borrowed view
over "the moment their first stance exists — the vouch-back", so the
band leaves at the member's first stance, not their landing — the
drawn third line is built on both clients and `borrowedView` answers
the inviter until reciprocation.

### 44 · The sensitive sheet still draws its own switch · *system* · **done**

Filed by the settings round 2026-09-09. `ComposeSensitive` drew the
system's only switch inline, correctly — one instance is a control,
not a component. There are now several, so `Switch` is a master
(`components/core/SettingsRow.jsx`), built to the sheet's own
geometry so the swap moves no pixel. The sheet took the swap — its
docblock names the master — and the 2026-09-24 gardening pass closed
the stale status.

### 45 · What the post-card round could not finish · *design* · **closed 2026-09-09**

Filed by the W1/W2 conform lanes 2026-09-09. Three questions; none
blocked the card that shipped.

1. **The removal's `when` has neither a word nor a field.** `Removed`
   draws `when: "today"`, but the contract carries no removal
   timestamp (`updatedAt` documents the fold-winning update's
   promotion, a different fact), and "today" is a vocabulary the apps
   use nowhere else — every drawn age reads `now/35m/2h/3d`. Two
   rulings: the field (backend work rides on it) and the word.
2. **What a card older than three days reads.** No card board draws
   an age past `3d`; the date form (`06.09.2024`) is drawn only on
   `ReferenceRow` for the Explore surface. The apps ship the
   minutes/hours/days ladder unbounded, so a 90-day-old card reads
   `90d` today. Bless that, or draw the rung where the ladder ends.
3. **The collapsing top's "one non-shrinking block" wording vs the
   list's re-clamp.** Android's W1 lane found that collapsing the
   band and the bar as one 96dp block re-clamps the list, and the
   leftover scroll reads back as "at the top" — the region returned
   the instant it left. The shipped reading (the band rides the bar
   the top region already collapses) behaves as the boards intend;
   the master's wording could name it so the next builder doesn't
   re-derive the trap.

**Ruled by jakob 2026-09-09**, all three:

1. **The field is `redactedAt: DateTime`** on the record — null while
   FULL, set when the payload went REDUCED; the mark's own moment,
   distinct from `updatedAt` (in api-spec.md; backend work rides on
   it). **The word is the ladder's**: the mark's `when` speaks the
   same age vocabulary as every timestamp — `Removed` now draws `2h`,
   and "today" exists nowhere.
2. **The ladder ends at 30 days.** Ages read `now/35m/2h/3d` up to
   `30d`; anything older reads the date (`06.09.2024`, the form
   `ReferenceRow` already draws). One vocabulary, recorded in
   copy-voice.md "Ages". The apps' unbounded ladder is a conform gap.
3. **The wording is named** in `CograBand`'s docblock: the band rides
   the bar the top region already collapses — never a second
   collapsing block — with the re-clamp trap spelled out.

### 46 · What the tag round left standing · *design + system* · **closed 2026-09-15**

Filed by the tag round 2026-09-09. Five things it surfaced and did not
settle, each named where it was found rather than folded into the round.

1. ~~**The accessible stance path does not name its target.**~~ Taken by
   the small-rulings batch 2026-09-10: `StanceControl`'s skip-link names
   what it stances, the way the face beside it already does, and the
   boards that draw a stance repin. A page drawing three stance controls
   carried three identically-named buttons — the defect
   `TopicRemovable`'s aria-label ruling fixed for the ×, and the tag
   page's own via retires with it.
2. ~~**A staged reference still has no pair editor**~~ — **settled
   2026-09-10**: the row opens the pad in a sheet of its own
   (`RefPair`), and the tags-and-references sheet gained the settling
   row alongside it. Item 18 is closed; readme §13 *The citation's
   pair, and the settling row* holds the ruling, and *The batch's
   review* the same day gives the sheet the anchor face every
   pair-setting readout now wears.
3. ~~**The picker's refused-name state is undrawn.**~~ Drawn:
   `TagPickerRefused` draws the refusal; `TagPickerTyping` states the
   gate and previews the canonical name.
4. ~~**Whether an @-scoped search returns a tag is not settled anywhere.**~~
   Ruled 2026-09-10, and the round's drawing stands: an **@-scope hit is
   indirect**, and its second line says the route out loud ("tagged by
   @sol"). The scope never returns the tag itself as a direct hit — what
   a person's scope holds is their acts, and the tag is what one of them
   points at.
5. ~~**The follow gesture has no surface.**~~ Drawn as `TopicStanceRow`
   on `TagPage`, `TagPageEmpty` and `TagPageHeld` (items 78 and 90);
   topic follow ships whole in v1.0.0 (readme §13, *The v1.0.0 scope cut*).

### 47 · The bottom bar's re-tap ladder · *design* · **ruled + recorded** · **closed 2026-09-10**

Ruled by jakob 2026-09-10 and recorded the same day: readme §13 (*The
bottom bar's re-tap ladder*) carries the ruling, `BottomNav`'s master
and prompt carry it as the component's behaviour contract, and
`graph.json`'s twenty-four active-tab edges say it instead of *already
here*. The design work is done; what is left is conformance.

**Both apps do nothing on an active-tab tap** — Android's `toTab`
navigates with `launchSingleTop` and has no re-tap branch, the web's
slot is a plain `next/link` — so rungs two through four are owed by
both:

1. **Pop to the tab's root** when the tap comes from deep in the
   current tab, keeping the root's scroll.
2. **Scroll to the top**, animated, when the tap comes from the tab's
   root and the reader is scrolled.
3. **Refresh the feed** when the tap comes from the feed's root at the
   top. Explore, Wallet and Profile do nothing there — the rung is a
   no-op by ruling, not by omission, and must not grow a behaviour to
   look consistent.

**Rung one is unevenly built.** Android already restores a tab's stack
and scroll and already pops to the root from a drill-in, so it needs
only the active-tab branch. The web restores the feed alone, through a
module-scope memory; Explore, Wallet and Profile remount fresh, and
giving them the same recall is web-side work with no Android twin.

**The web has no pull gesture**, so the ruling's second refresh path is
unbuilt there. Its feed view states the absence as intent — new posts
come from a reload or from Retry — and that comment is now wrong: the
ruling gives the feed a pull-down at the top. The indicator stays the
platform's own on both sides; nothing is drawn for it.

### 48 · The edit's alterable body · *design + implementation* · **drawn 2026-09-10**

Found by jakob hand-reviewing the small-rulings batch: the body line
blessed that day says an edit "may flip the kind outright", and the edit
board drew a gallery nothing could alter — no add control, no way to
reach a words body, and a picked row whose manager stood over the
composer's pick step rather than over the edit. Ruled and drawn the same
day; readme §13 *The edit body round* holds it.

**Drawn**: `EditPicked` (Show all over the edit) and `EditWords` (the
words body, one board for a words post's edit and for the media post
whose last picture just left), the add control and the blessed body line
on `EditCompose`, the whole-body line on `EditComposeVideo`, and both
removal edges pointed at `EditWords`.

**Both lines are blessed (2026-09-14).** `A video is the whole post.`
is the staging line with the wizard's "Its cover comes next" trimmed,
because the cover is on the edit's own screen. `+ Add pictures · 2 of
10` is the established add grammar carrying the post's cap; the
comment scale already draws its `· 1 of 4` twin. Both live in
copy-voice's staging-a-video section.

**What the implementation owes.** Both apps draw the edit's media as a
readout. The add path, the manager over the edit, and the kind flip are
new client work on top of item 37's invariant — one seal, one act count,
all-or-nothing — which the flip does not move: a body change is part of
the content edit, not an act of its own, so the foot still counts three.

**Left open by the round**: what an edit does with per-picture
descriptions when the pictures it described are replaced, and whether a
words body that flips to media keeps its text anywhere recoverable. The
boards say only that the field goes; neither question is a drawing.

### 49 · The video-cover round · *design* · **built** · **closed 2026-10-06**

Filed from the implementation session's media handoff; jakob ruled all
three questions in the design session the same day (the full record:
dev-state `cogra/tmp_dev/2026-09-10-video-cover-round-rulings.md`).
Runs as its own round after the small-rulings review lands.

1. **`CoverCrop` is wired into the wizard on both platforms.** Every
   gallery-sourced cover passes the locked crop at the clip's ratio
   before upload; frame-sourced covers skip it. Only the cropped export
   leaves the device. The sharing rule stands unrevised.
2. **The 4:5 feed clamp stands, confirmed explicitly** — "taller than
   4:5 is reserved for the reel scroller." The round draws all three
   clip shapes (horizontal, vertical, square) on one feed board so the
   presentation is verifiable; no clamp changes.
3. **No-cover is first-class, and the default is shape-keyed**: a
   vertical clip defaults to NO cover — the cover step collapses to an
   optional "Add a cover" door on details; horizontal and square keep
   the frame picker. Shape alone decides, never length. An autoplaying
   video with a cover looks broken — the cover flashes for an instant
   before playback — and a short-vertical author must not meet a forced
   step. The coverless card's face is the first frame, cropped exactly
   as the clip is; the capture-fails state gets drawn (gallery path
   alone, neutral tile when no frame exists); comment scale inherits.

The edit surface reconciles with ruling 3 in this round: a vertical
clip's edit shows the same optional door, never a cover row presuming
one exists.

**Built 2026-09-10.** Rulings in readme §13, *The video-cover round*.
Three boards: *Feed · the clip's three shapes* (a reference board, tall
by export, with the media cap pinned to a phone's — its own frame is not
a viewport), *Details · a clip, no cover* (the video path's own details
stage, which it had never had, carrying the door), and *Cover · no
frames came back*. Four boards re-dressed: `EditComposeVideo` takes the
door, `ReplyVideoFailed` takes it at comment scale, `ReplyVideo` and
`CommentEditVideo` record which half of the field they draw, and
`FeedCover` records that the still under its play disc is a first frame,
not a cover. `MediaThumb` gained the neutral tile, `CoverRow` an empty
strip, `MediaAttachment` the note that a still may be a first frame.

**Three wizard edges were wrong and are fixed** (found in the round, not
ruled): `ComposeCover`'s back arrow reached `ComposePick` rather than
`ComposePickVideo`; `ComposeCrop`'s Next offered the cover step, a path
no post can walk; and the video path's Next landed on the picture path's
details board.

**Left for the apps** (conform, not design): the web wizard wires
`CoverCrop` into the video path and stops uploading covers uncropped;
both apps key the cover step on the clip's shape and ship the door on
details and at edit; both draw the no-frames state. The five
mis-measured dev rows were backfilled 2026-09-10, before the round.

**The copy is blessed** (jakob 2026-10-06, the check round) — the
door's label *"Add a cover"*; the line under it, on all four surfaces
that draw the door, *"It plays the moment it is on screen, so it starts
on its own first frame."*; the no-frames caption *"This clip gave no
frames — choose a picture of your own, or leave it without one."*; and
the neutral tile's *"No frame"*.

### 50 · The tag pad · *design + implementation* · **drawn 2026-09-10** · **closed 2026-10-06, but for the default's reading**

Ruled by jakob 2026-09-10, drawn the same day, and revised by his
review 2026-09-11: a staged tag's pair is set on the pad over a field
whose confidence runs 0 to 1 and whose relevance runs from the floor —
0.01 — up to 1, the readout is one glyph from a thirteen-anchor table of
the tag's own, and untagging is a control in the edit's foot rather than
a value a drag can reach. `TagPad` and `TagPadCompose` carry it; readme
§13 (*The tag pad*, *The tag field's floor, and the untag*) holds the
rulings and the anchors' coordinates. The design work is done; what is
left is below.

**Both apps ship the two sliders.** Slice 2.3 built the tag pair as
relevance and confidence tracks on Android and web alike, and the pad
is now the drawn editor, so both owe the change. `StancePad` already
takes `ranges`, so what the clients need is the same bound — the floor
included, it being the contract's — the tag's four poles, and the
thirteen-anchor lookup, none of which the stance pad can supply, the two
tables being deliberately disjoint. Both owe the two contexts as well:
the composer's pad carries no un-tag control, the edit's does.

**The anchors are blessed** (jakob 2026-10-06, the check round): the
table's thirteen glosses as drawn, the words the boards draw and speak.
`Un-tag`, the edit pad's foot control — the reader's word for the act
(api-spec's own noun for the r-0 record), ruled 2026-09-11 — is blessed
with the `Withdrawn:` line and the acts card's "Tags withdrawn", which
keep the register's record-speak for the result.

**Still open, not ruled: the contract's default reads oddly through the
table.** A tag opens
at relevance +0.1, whose nearest anchor is 🔍 "had to look, but it's in
there" — a fair reading of the number and a strange thing for an author
to say about their own post's tag. Either the low-defaults value is
wrong for a self-declaration or the lowest aboutness band is, and
nothing here settles which.

**The chip's × at an edit is ruled** (jakob 2026-09-11): the × stays,
and it asks for the same staged withdrawal the pad's `Un-tag` does —
two doors, one act, because a reader who just wants the tag gone should
not need the pad roundtrip. A composer's × unstages on the spot as
ever; the graph's edit-board × edges already read "the tag leaves the
edit", which covers both doors honestly.

### 51 · The length caps and pulls the f2 lanes filed · *status: ruled same day* · **narrowed 2026-12-02**

Filed by the f2-droid lane 2026-09-10 as a pull-to-refresh + pad-inset
prompt, renumbered here because the design side's items 47–49 landed
first — and both asks were ruled the same day: pull-to-refresh exists
on every full-screen scrolling root with the platform's own indicator
(item 47 / readme §13), and the parked pad's one number is 16 (the
ReplyPad board's hand-spelled 24 was the drift). What stands from the
lane's filing: the post veil face's remaining divergences, `HelpDot`'s
geometry drifting from its board while its KDoc claims conformance,
item 30, and four surfaces still using spinners as loading states —
each named in PR #667's body.

Narrowed by the implementation loop's census (seam 537 A, `tmp_dev/2026-12-02-census-532/census-532.md`):
item 30 is closed, the web's loading states conform and its veil face as far as impl's tracking names
it, and PR #667 is a number from before
the repository swap. What stays: Android's loading spinners (its A-LOADING-LADDER remainder),
`HelpDot`'s geometry, which needs a measure, and Android's veil face, which no reading settles.
### 52 · The length caps have no affordance · *design* · **drawn 2026-09-11** · **closed 2026-09-11**

Filed by the caps lane 2026-09-10 (renumbered at integration, finally 52), which enforced the title cap (100
characters, jakob's ruling) end to end and found no drawn way to say so.
Three things the boards do not carry, each named where the lane hit it.

1. **No field states its cap before the field refuses.** `ComposeDetails`
   draws a Title field with an "Optional" note and nothing else, so the
   author learns about the hundredth character at the hundred and first.
   A counter, a remaining count, a meter — which of those CoGra draws is
   undrawn, and it is the same question for the describe sheet's alt
   text (1000) and for whatever the description and the sensitive reason
   are eventually capped at. The lane shipped the refusal alone: the
   message where the words are, and the step's Next disabled.
2. **The field-error state is drawn on one client only.** The design's
   `TextField` has carried `error` — outline, label and message — since
   the input-error round; the implementation's `CograTextField` carries
   nothing of the kind, so the two clients say one refusal in two
   shapes — under the label on web, a house `ErrorLine` below the field
   on Android. The design-side gap is narrower: no capped field's
   refusal was drawn until this round, and the alt-text cap had no home
   on Android, which the caps lane left unmirrored rather than invent
   one inside the drawn `DescribeSheet`.
3. **A cap and its refusal are one component's problem, drawn once.**
   Item 46.3 filed the same gap from the tag side — "the picker's
   refused-name state is undrawn" — and this is its other half: the
   topic name, the title and the description are three fields with three
   caps and no shared drawn answer for what a field does when the words
   are too many. Worth one round rather than three.

**2026-09-11.** The caps-2 lane settled every number the affordance
round must design for — jakob's ruling, enforced end to end the same
way the title was. In Unicode scalar values, the unit every one of
these counts in:

- Title — 100
- Alt text — 1000
- Description — 500
- Words-body (a Post's `content`) — 5000
- Comment body — 2000
- Sensitive reason — 140
- Display name — 50
- Bio — 500
- Website URL — 2048
- Device label — 100

Password maximum (128) is implementation-side only — Argon2 cost
bounding, never drawn as a counter or meter — and sits outside this
affordance round's scope.

**Ruled 2026-09-11** (the MVP design-queue rulings, dev-state
`cogra/tmp_dev/2026-09-11-mvp-design-queue-rulings.md`): the
affordance is the **late counter** — a field stays silent until the
writer nears the cap (last ~10%, minimum last 20 scalar values),
then a quiet remaining count appears, `--error` only when over;
never a persistent counter, never a meter. The 2.0 field atom gains
its **one drawn error state** — the message below the field in
`--error` — closing the web/Android refusal divergence, with 46.3's
refused tag name riding the same state. The round sweeps the
affordance across every capped field's board, and carries the
MVP-wide hand-drawn/outdated audit: the implementation UI overhaul
will copy the boards 1:1, so nothing hand-drawn where a master
exists survives the round.

Specimens already on the sweep's list (found by the viewer-state
round): the component specimens' stale menus (`sheet.card.html` /
`content.card.html` lead with `License terms` and carry a
`Copy link` / `Report this` the product doesn't have) and their
ages (`sensitive.card.html` says `2w`); and copy-voice's own
second-line examples (`Changed 3 weeks ago`, `Last created
12 August`) contradict the ages ruling on its own page — the
examples predate it and need jakob's word on whether settings
prose follows the ladder like everything else.

Closed by the caps-affordance round (2026-09-11, readme §13 *The caps-affordance round*): the late
counter and the field's one error state are drawn; the specimens named above no longer carry the
stale menus or ages (`settings.card.html` reads `Last created 12.08.2026`).

### 53 · Geek mode — glyph-first signal numbers · *design* · **drawn 2026-09-11** · **closed 2026-09-11**

A friend's proposal, jakob adopted it scoped (the full record:
dev-state `cogra/tmp_dev/2026-09-11-geek-mode-rulings.md`). Runs as
its own round — it rewrites the stance masters the tag-pad round just
reshaped.

1. **Group A only — the signal numbers**: stance pairs, tag pairs,
   citation pairs, the Post Score, the viewer-relative rank. Money,
   ages, counts, media mechanics, field constraints and codes are
   untouched — hiding money or progress trades honesty for
   aesthetics.
2. **Non-geek is the default**: cards show the stance face alone, the
   score shows the `graph` glyph alone (the number lives in the
   item-13 drill-down — consider bundling item 13 into this round),
   tag rows gain the nearest 13-anchor tag glyph. This REVERSES the
   tag round's "no face on tag rows" ruling; the readme and
   copy-voice records move with this round's PR.
3. **Profile figures stay out** — bare integers, not signal geekery.
4. **One client-local setting** ("Show exact values" — copy candidate,
   unblessed) makes the numbers ambient; never an L2 preference. The
   severance confirm's raw-vs-fold stays numeric in both modes — the
   difference is the sheet's point and glyphs cannot carry it.

Canvas mechanism (answered from shell.mjs, jakob agreed to the
toggle): a `geek` data-props chip beside the theme chip, landing as
`data-geek` on the screen root with its own `cograGeek` broadcast;
masters always render glyph AND number, the number span carries
`cg-exact` and one base rule hides it unless geek is on. No board
forks; every hidden number keeps a screen-reader twin, so nothing
spoken moves with the mode.

Drawn 2026-09-11 (readme §13, *Geek mode*), and reviewed the same
evening — nine further rulings, all drawn in the round's own PR: the
gesture inverted (a tap opens the pad, a held finger signs the gentle
default), the affordance rows spread across the card, help and coach
sentences made emoji-first, the reference rows given the stance face,
the Post score and the rank taken back out of the mode, the wording
table applied, `opinion` made the reader's word, and the `Settings`
canvas slot un-clipped. What is left:

1. ~~The snackbar a signed stance leaves still reads its numbers.~~
   **Closed by the review round.** `signedLine` is built from spans:
   the face is drawn, the pair rides a `cg-exact` tail, and a
   screen-reader twin carries the anchor's word and both axes in either
   mode.
2. ~~The wide anchor's words in non-geek mode.~~ **Closed by
   `ProfileOtherHeld`** (jakob asked for the held state drawn,
   2026-09-11: "in normal mode nothing changes"): the held wide anchor
   is the face alone by ruling, the pair rides its `cg-exact` span
   inside the anchor's own `flex: 1` half, and Message keeps its width
   in both modes — the row's geometry is mode-invariant. (The unset
   case reads `Your opinion` — shortened same day, the longer label
   overflowed the wide anchor.)
3. ~~A citation row's pair has no glyph to fall back to.~~
   **Closed by the review round.** `ReferenceRow`'s non-topic rows and
   `StagedReference` read `nearestAnchor` and draw the nearest of the
   twenty faces beside the hidden pair; the anchor's WORD stays off a
   citation, so the spoken reading is the pair exactly (`RefPair`'s
   rule).
4. ~~The staged-act snackbars were left alone deliberately.~~
   **Closed same day** (jakob: "update the flags"): both lines follow
   the applicant vocabulary — `Your post waits with your application —
   it arrives with you.`, and the opinion variant with it.
5. ~~Two vocabularies still split where the ruling stopped.~~
   **Closed same day** (jakob: "update the flags"): the severance
   prose walks back (`Walked back`, `You've walked @ada back to
   nothing.`, "…that is what this walks back"); the `Signed actions`
   dialog is `How signing works` ("…is signed on its own, in your
   name"); the Writing footnote opens `Everything you sign is paid
   for separately.`; the two wallet lines end `— one signature.` The
   filter's first section, whose ruled name duplicated the reading
   sheet's own title, is `Kinds`.

### 54 · What the numbers census left standing · *design* · **closed**

Side findings of the 2026-09-11 numbers census that the small-fix
batch could not settle:

1. ~~**Future dates have no vocabulary.**~~ Ruled 2026-09-14: the
   relative form is the future vocabulary — `in N days` / `in N
   hours` — read the same ladder forward, and a far date spells
   `dd.mm.yyyy`. `copy-voice.md`'s Ages section carries it blessed;
   `WalletCampaign` and `WalletCampaigns` are conformed.
2. ~~**Pair-string format has no drift guard where a pair is still
   hand-written.**~~ Shipped as `_build/check-readouts.mjs`, the
   gate's fifth stage. The list masters no longer take one: `TaggedRow`,
   `ReferenceRow` and `StagedReference` take `{ pDirected, pInterest }`
   and format it themselves (item 53), which closed the drift on every
   list surface and is what surfaced the `+0.4 · 0.1` in
   `StagedReference`'s own prompt sidecar. What is left is the
   hand-drawn pad readouts — `RefPair`, `ComposePad`, `TagPad`,
   `TagPadCompose`, `PadKeyAbsent` and the shared pad body — which
   spell their face and their pair because the lookups and the
   formatters are master-side helpers the bundle does not expose to
   screens. A check in the design gate that validates those literals
   against the format contract would close the rest.

### 55 · The opinions-on-content list · *design* · **drawn 2026-09-12** · **closed 2026-09-12**

jakob, 2026-09-11 (the MVP design-queue rulings): the profile's
"opinions on you" needs its content mirror — who holds opinions on
this post or comment, and in what way. **No author gating**: everyone
can check every post and comment, the way everyone can read a
profile's counts. Rides round 4 of the MVP queue (the slice-3
remainders, beside the item-13 drill-down). Entry point awaiting
jakob's word — recommended: a bottom sheet from a row on the detail
(the tags-&-references sheet's pattern) plus the comment ⋮ menu.
Contract implication: a per-node opinion-holders query, ungated.

Closed by the score-and-opinions round (readme §13 *The score-and-opinions round*): the list is
drawn, its entry a bottom sheet from a row on the detail plus the comment's ⋮, as jakob ruled.

### 56 · The design linter walks the build's node_modules · *tooling* · **done 2026-09-14**

Found by the viewer-state round: a worktree needs its own `npm ci` in
`design/_build`, and the linter then reported `markdown-title-unminted`
advisories on the vendored readmes (6, all from
`design/_build/node_modules/*/README.md`, zero from authored content).
Resolved the architecture's own way: the carrier's curated
`exclude_trees` list in `corpus-adoption.toml` now carries
`design/_build/node_modules/` beside `web/node_modules/`. A wholesale
gitignore-aware walk was considered and rejected — the linter's
recorded `dec:lint:refused-dependencies` decision deliberately keeps
pattern dialects out of the carrier walk; new vendored trees get a
literal exclude row. Baseline is 0 advisories again.

### 57 · The masters' prose still says "standing" off-screen · *design* · **done 2026-09-14**

The sweep (2026-09-11) conformed every reader-visible string and every
self-contradicting doc, but ~151 sites of `standing`/`stance` prose
remain in `*.jsx` docblocks, `*.d.ts` and `*.prompt.md` (top files:
`StanceReadout.jsx` 15, `StanceReadout.d.ts` 11, `TagPad.jsx` 6,
`StancePad.jsx` 6, `StanceControl.jsx` 6). Many are legitimately the
model's own word for the record and the fold; separating those from
reader-facing prose is a judgment pass of its own. Related smalls from
the same sweep: `Post Score` in prose and in the graph's gap names
(renaming has graph-artefact consequences); `sheet.card.html`'s
specimen `SheetTitle` the live `OverflowMenu` doesn't render;
`feed-filter.card.html:46`'s history sentence naming the replaced
segmented row; the frozen search-ideation canvases' `3w` ages.

Done 2026-09-14: 131 prose lines conformed across 53 files under one
rule — "standing" is two words, and only the retired UI sense goes.
The L1 term (α_i, the inbound-derived admission scalar) and every
model-voice "stance" (the record, the fold, the anchor tables, the
pads' value-space prose) KEPT; reader-facing prose conformed to
"opinion"/"give". All four smalls landed (Post Score was already
clean; the sheet specimen's two menu titles cut; the filter card's
history paragraph deleted and FeedFilter's docblock rewritten to
current state; the frozen boards' ages onto the ladder, `1w` → `7d`
included). Leftovers filed as item 72.

### 58 · The vouch-back ceremony · *design* · **drawn 2026-09-12** · **closed 2026-09-12**

jakob, 2026-09-11 (the second ruling round): once a landed member
vouches back, the moment deserves a ceremonial ending — "some
indicator that you are now part of the network… you becoming part of
the sky or sth", an animation welcome. Not a notification (the
approved kind already notifies the vouch-in); this is the crown of
the entry flow, a dedicated surface after reciprocation. Runs as its
own standalone mini-round after round 4 of the MVP queue.

Closed by the vouch-back ceremony round (readme §13 *The vouch-back ceremony*): one board,
`VouchedIn`, between the signed vouch-back and the feed.

### 59 · The minus sign disagrees with its own guideline · *system* · **ruled** · **closed 2026-09-12**

Found by the score-and-opinions round: readme §3 writes negative pairs
with U+2212 MINUS (`−0.90 / +0.30`), but `formatDimension`'s
`Intl.NumberFormat` emits ASCII U+002D, so every board in the canvas
paints `-0.20 / +0.10`. System-wide and pre-existing; changing the
formatter moves every board with a negative pair, so it is its own
pass — rule which character wins, then conform formatter or guideline
and re-render.

Closed by the close-out round (2026-09-12, readme §13 *The close-out round*): U+2212 wins, and
`formatDimension` swaps the sign part for it (`StanceReadout.jsx`).

### 60 · The gate should catch a truncating filter summary · *tooling* · **closed 2026-09-14**

Ruled 2026-09-11: the guard belongs in the GATE, not in a character
budget. The gate-guards round (2026-09-14) built the measurement —
real `figtree.ttf` advance summing, zero dependencies, validated
against the longest drawn summary's known 0px of slack — and found
the ruling's premise false: truncation is reachable TODAY, not a
future vocabulary-growth risk. Of the 775 reachable filter summaries,
26 exceed the trigger's own declared ceiling (`maxWidth: 14rem` →
~198px of text room) and 277 exceed the band's actual ~154px — both
lower bounds (measured at wght 300; the trigger renders at 500). An
absolute guard is red on an untouched tree, so nothing shipped;
awaiting jakob's ruling between a report-only census stage (becomes
the gate once a threshold is ruled), gating only the drawn boards'
summaries, or fixing the vocabulary first (item 64). Sibling of
54.2's pair-format guard (shipped as `check-readouts`, the gate's
fifth stage).

Closed by item 64's rule: with the collapse itself measured in pixels
the guard has nothing left to weigh, so `report-summaries.mjs` exits
nonzero on any reachable summary past the band's 154px. One measuring
implementation serves both sides — the master's `measureTriggerText`
decides where to collapse, and the gate asks it how wide each summary
is — and the stage owns the font the master cannot read: `figtree.ttf`'s
advances instanced at the trigger's own wght 500 (`fvar`/`avar`/`HVAR`,
no new dependency), re-derived on every run and failed on when the
master's table has drifted from them. The declared-order enumeration is
exact for what it gates, not a sample: the head no longer varies with
click order, and a permutation of a spelled list reorders the same
characters, which an advance sum measures identically.

The measurement this item's premise rested on ran low twice: at wght 300
rather than the 500 the pill paints, and counting `--text-label-large`'s
tracking, which a form control's UA rule drops — the trigger renders at
`letter-spacing: normal`. The weight is fixed; the unpainted tracking
term is the guard's deliberate margin (jakob 2026-09-14) — it covers the
kerning an advance sum cannot see and holds the census ~1.7% wide of the
real paint, checked against Chrome. The truncation census still prints;
only the exit code changed.

### 64 · The filter summaries outgrow their trigger · *design* · **ruled + built 2026-09-14**

Found by the gate-guards round (2026-09-14) while building item 60's
check: the feed-filter vocabulary already composes summaries wider
than the trigger can show — widest reachable is "Comments, campaigns
· 4 changes" at 220.5px against ~154px of band room, and 26 of the
775 reachable summaries exceed even the trigger's own `maxWidth`.
The drawn boards' five summaries all fit (≤148.6px); the overflow
lives in the unboarded combinations. Needs a design ruling: shorter
kind labels, a tighter collapse rule, or a wider trigger — then item
60's guard can gate absolutely.

Ruled by jakob 2026-09-14, the collapse rule: the head spells at most
one kind — "Nothing", the kind's own label, or "N kinds" — and the
tail's 26-character budget becomes a real 154px on the whole reading,
measured in the type the trigger renders in. The labels stay; shortening
the vocabulary was the option refused. That makes the budget
self-enforcing: what decides whether the extras are spelled is the width
itself, so no label and no new kind can push the pill past its room.
Census after the change: 0 of 325 reachable summaries over 154px, widest
"Chats · text · + removed" at 153.9px, and the widest collapse the rule
can fall back to ("Campaigns · 4 changes") sits at 148.6px. The four
drawn boards read exactly as they did — "Posts", "3 kinds · 4 changes",
"Posts · photos · newest", "Nothing · showing seen" — and re-render
byte-identical. `designs/search/screens/FieldFirstSearch.jsx` keeps its
literal "All kinds · ranked · showing seen": frozen ideation, noted as
unconformed rather than conformed.

### 65 · ComposePad's face claims a derivation that doesn't answer · *design* · **drawn 2026-09-14** · **closed 2026-09-14**

Found by `check-readouts`: the board explained its 🙂 face as "nearest
anchor at +0.30", a derivation a one-axis pick cannot make —
`nearestAnchor` takes a pair, and with `pInterest: 1` (your own post
reaches you in full) the nearest is 🍿. Closed by the valence-six
ruling: the ruled six become `VALENCE_SIX` and `nearestValenceAnchor`
in `StanceReadout.jsx`, the pad re-draws at its +0.10 default reading
🙂, and the gate checks the face against the table.

### 61 · The sky's dark points read backwards · *design* · **drawn 2026-09-14** · **closed 2026-09-14**

Found by the ceremony round: dark `secondaryContainer` is `#743918`,
which sinks into the near-black ground — on the Explore hero's
`SkyField` the mid-weight points came out dimmer than the small ones,
so the weight reading ran backwards in the dark theme. Closed with the
ceremony's own fix rather than a token change: `SkyField`'s two
`secondaryContainer` points now take `primaryContainer`, leaving the
field on `outline` (far) / `primaryContainer` (near) plus `primary`,
the three values `VouchedIn` already proved on both grounds.

### 62 · The canvas sits at the editor's file ceiling · *tooling* · **strategy ruled** · **closed 2026-09-14**

The published canvas editor loads at most 200 files; the tree now
holds exactly 200 (188 artboards + 10 images + canvas.json + Theme).
Every new board breaks the publish until something yields. Tonight's
stopgap: gallery-grapes.jpg doubles as the square clip's poster
(clip-grapes.jpg removed). A strategy is owed before the next boards:
consolidate fixture images further, retire a generated map from the
canvas (needs gen-maps + graph.json to learn exclusion — check-flows
requires every generated map on the canvas today), or split the
canvas. Related: 61's Explore pass will want new imagery — budget it.

**Item 59 ruled 2026-09-12:** U+2212 wins — `formatDimension` conforms
to the guideline; every negative-pair board re-renders in the close-out
round. **Item 61 ruled:** its own small pass post-compaction — the
ceremony's two-rung fix (outline / primaryContainer) applied to the
Explore hero's SkyField. **Item 62 strategy ruled:** image
consolidation to ~6 fixtures (the grapes precedent) buys the visible
horizon; canvas-splitting stays the escape hatch. Also ruled: the
drill-down's record key stays inert until the spot-check tooling
exists; the graph's 23 "Post Score" edge labels stay (matched keys).

**Consolidated 2026-09-14:** the ten fixtures were only eight
photographs. `clip-canoe.jpg` was `post-photo.jpg`'s own frame and
`ava1.jpg` a square crop of `comment-camera.jpg`, so both went and the
survivors took their roles — `post-photo.jpg` posters the wide clip
beside its two post frames and the pick trays, `comment-camera.jpg`
carries Ada's face beside the attachment and the avatar crop it
already served. Eight images remain (`clip-lakeside`,
`comment-camera`, `gallery-grapes`, `gallery-honey`, `gallery-market`,
`gallery-veg`, `inviter`, `post-photo`) and the canvas holds 198
files — 199 once `ProfileDeletedMenu` took the slot that freed, one
under the ceiling. Six needs a ruling rather than a merge: the gallery's four
frames are four distinct foods under one crop shape, the two faces sit
side by side on the weighted-accounts list, and `clip-lakeside` is the
9:16 crop case the stream and viewer show whole.

Closed by item 69 (the canvas split by domain, done 2026-09-14): the 200-file cap is per canvas, and
per-canvas image budgets end this item's squeeze.

### 63 · The pair formatter floats with the runtime locale · *system* · **done 2026-09-24**

Found by the close-out round: `formatDimension` and `formatUnsigned`
called `Intl.NumberFormat(undefined, …)`, so a German runtime would
render `+0,40` where §3's fixed `+0.40 / +0.20` allows only the dot.
Both formatters are pinned to `en-US` (`StanceReadout.jsx` and the
bundle); the 2026-09-24 gardening pass pinned the last two floaters,
the anchor-map card sidecars. The U+2212 substitution (item 59,
ruled) is unaffected.

### 66 · What the image round found out of scope · *design + system* · **fixed 2026-09-14**

Both fixed same day: `designs/search/img/` now carries `post-photo.jpg`
(byte-identical to canonical's), and `inviter.jpg` was swapped for a
640×640 re-crop of its own source photograph
(`assets/photos/06-portrait-3x4.jpg`, the exact original crop found by
pixel match) — same face, no reference changes.

Two fixture defects the 2026-09-14 consolidation surfaced and left
alone:

- **The search boards ship a broken image.** Three
  `design/designs/search/screens/*.jsx` reference `post-photo.jpg`,
  but `design/designs/search/` has no `img/` directory — the frozen
  search-ideation canvas renders a broken image where the post photo
  should sit.
- **`inviter.jpg` upscales ~2× in a post frame.** The file is
  192×192 but fills the 390px square frame of `SOL_POST`; Mira's
  face reads soft there. A higher-resolution source for the same
  face would fix it — one file swap, no reference changes.

### 67 · The viewer's dots get a window · *design* · **drawn 2026-09-14** · **closed 2026-09-14**

jakob, via the implementation loop: the fullscreen viewer's position
marker is n-of-m dots with a MAX dot count, Instagram-style — a
bounded window of dots, small edge dots implying more beyond it
("just copy how insta does it"). Supersedes the MediaViewer master's
dots-only-no-count stance and resolves ViewerPicture's "plain n-of-m"
prose line in favor of the windowed dots; the plain "Picture n of m"
count stays in the accessible name. Redraw the master + conform the
prose; implementation's W3-7 viewer lane grades against the updated
master (not yet dispatched — the W3 window is the deadline).

Drawn as `PagerDots`: **seven slots**, the window
sliding centred on the current index and clamped to the set's two ends,
the edge dot on a side with more beyond it drawn at 4px against the
6px full dot. One smaller size and not a ladder of them, the active dot
never the shrunk one, and every slot keeping its pitch so nothing
reflows under a swipe. `ViewerPicture` is byte-different and
pixel-identical: four pictures fit the window whole. The windowed case
has no board — none of the three viewer boards carries a set past four
— so it is drawn in the Media card's specimen at m=4, 7 and 10.

**The card's pager windows too** (jakob 2026-09-14, "do the same insta
has done": ten dots under a gallery card is too much). The card and the
viewer page the same set with the same gesture, so a marker that
windowed in one and ran long in the other would be two vocabularies for
one position — the card now draws the identical row, and the reason the
viewer's row has a ceiling is the reason the card's has one.

One implementation serves both, as `PagerDots`. It lives in
`MediaAttachment.jsx` rather than the viewer, because the viewer already
imports `useGlobalMute` from there and the bundler fails on an import
cycle; the windowing math has one home and neither pager restates it.
What differs is a `tone`: the page's own ink on a card — `primary` for
here, the hairline for the rest — and white with a drop shadow over the
viewer's scrim, where a 6px dot has an unknown photograph behind it.
The specimen draws both tones at m=4, 7 and 10, since no board carries a
set past seven.

### 68 · The chats icon needs its coming-soon screen · *design* · **drawn 2026-09-14** · **closed 2026-09-14**

jakob, via the implementation loop: chats moved to would-like #3, but
the band law is unchanged — the trailing-cluster chats icon STAYS on
every root band and taps into a coming-soon state. That screen has no
board. Draw it; the W1 shell lanes wire the icon to it and grade
against the board once drawn. New board = one canvas slot; its line
is blessed (2026-09-14) and lives in copy-voice.

Drawn as `ChatsComingSoon` (canvas "Chats · not here yet", page Feed):
the empty-state idiom exactly — `PageHeader` with the back arrow, one
`EmptyState` line, the nav beneath — no new master. The band's 23
`chats` gap edges now land on it; the three guest bands keep sending
chats to `GuestGate`, and the graph's gap count falls 43 → 20.

**Its line names the promise the way the Sky card does** (jakob
2026-09-14): `Chats — coming soon. Your conversations will be here.`
Both surfaces stand in for something drawn after the MVP, so one
construction answers for both — the thing, an em dash, the promise, then
one sentence of what will be there. Recorded in copy-voice under "The
coming-soon surfaces".

**The labelled routes followed** (jakob 2026-09-14). The *Message*
control on another's profile (`ProfileOther`, `ProfileOtherHeld`,
`ProfilePosts`, `ProfileComments`) and the message row in search results
land on `ChatsComingSoon` too: one missing surface answers in one place,
and a labelled control that went nowhere while the band's icon explained
itself was the same gap told twice. All five are signed-in boards, so
none needs the guest bands' `GuestGate` detour — the rule that decides
between the two is who is reading, not which control was tapped. The
graph's gap count falls 20 → 15, `message-someone` resolves (61 of 63
flows), and the witness is reblessed on that one step.

### 69 · The canvas splits by domain · *tooling* · **done 2026-09-14**

jakob: the canvas must support ~500 screens; the editor's 200-file
cap is per canvas, so the canonical canvas splits into per-domain
canvases along the `page` field (proposed grouping: Feed+Reel ·
Profile+Settings · Compose+Media · Entry+Money+Maps — each opened
with ≥25% headroom). "As long as the handoff gives me the link, the
page, the screens tile and what to look at we can create as many
boards as we want." The tooling round: canvas membership derived
from the page field, one seed manifest per canvas, check-flows
learns per-canvas membership, the handoff protocol carries per-
canvas links. Per-canvas image budgets end the image squeeze (the
item-62 pressure). Boards themselves do not change. Implementation
is unaffected — their lanes grade against board files, not canvas
URLs (confirmed 2026-09-14).

Done same day: readme §14 pins the working model, `canvases.json`
holds the map (with each canvas's published url), `gen-canvases.mjs`
seeds and gates the manifests as the pipeline's fourth stage. The four
canvases published — feed 50 files · profile 42 · compose 73 · entry
51, all ≥64% headroom — and the old single-canvas artifact republished
as a signpost to them (its version picker keeps the monolith). Ruled
grouping mapped onto the real page ids: comments ride with feed,
patterns with the maps. Canvas titles say "and" — the editor refuses
`&` in a title, and the stage now gates that.

### 70 · The seal's References row only draws one citation · *design* · **drawn 2026-09-14** · **closed 2026-09-14**

Surfaced by implementation's W4 seal lane (PR #706, 2026-09-14): the
seal's References act row (`_shared.jsx`) draws exactly one staged
citation — name over its stance readout — but the compose section
allows up to ten staged at once, and no board draws the
multi-citation case. Implementation shipped the drawn
single-citation reading (first citation's name + readout, the
trailing act count still totals correctly) and will render that
undrawn case until the board exists. Needs a drawing round: how the
row stacks, truncates, or summarizes 2–10 citations. No lane is
blocked on it.

Ruled and drawn the same day. **One citation still reads back as
itself** — `ComposeSeal`'s two-line row, name over the pair that rides
with it, untouched. **Two or more read back as their count**: the value
line is `N cited` — blessed vocabulary, recorded in copy-voice — and
the ROW IS A DOOR to the sheet that lists them. The threshold is two
because two is where a name stops being the shortest true answer, and
because a seal that scrolls has stopped being a read-back: three names
in the acts card push the license, the stance and the sensitive rows
off the screen at the moment the author is deciding whether to sign.
The row stays flat and the list is one tap behind it.

**The trailing count is the citations, bare** — `3` for three, the
list's length and nothing else. The signature's own total is the card's
footer and already says in words what it counts. So implementation's
two improvisations both conform to the drawn rule now: the value line
is `N cited` (not a first-citation name standing in for the rest), and
the count beside it is the bare citation count (not "N actions").

**The same rule governs the reply seal** — it is about citations, not
about which composer staged them. `ReplyCited`'s own N=1 reading is
untouched (the name that opens the pair, the × beside it, the label
singular); at two it counts, and its door opens the same sheet.

Drawn: `ComposeSealCited` (canvas "Seal · three citations"),
`ComposeCitations` ("Seal · citations sheet") and `ReplyCitedMany`
("Reply · what you sign, three references staged"). The sheet is the
new `CitedSheet` master on `PickedSheet`'s shape — `StagedReference`
rows, each control naming its own citation, `Cited · 3` as the title,
`Done` as the way out. **It adds nothing**: no "+ Cite something",
because a post's seal carries no add-rows by design and `PickedSheet`
manages a pick without offering another. `ActsCard` grew the door row
(`onOpen` + `openLabel`) so the master owns it and boards hand values.
`ReplyCited` now renders `ReplySealBody` at one citation — the reply's
seal is one markup in three states, and its board is byte-identical.
Graph: 20 gaps before and after, three boards wired, `cite-something`
reblessed (the control now stands on ten boards).

**Ten cited fits with room over.** The value slot is 205.5px at a
count of `10`; `10 cited` measures 51.7px at body-medium, against
184.8px for the one-citation name the row already carries — so the
count never truncates and the ellipsis stays the single reading's
business.

### 71 · The pipeline outgrew its budget · *tooling* · **closed 2026-09-14**

The valence-six round measured the six-stage pipeline at 33–50 s on
a quiet machine, against the recorded 15–25 s budget — every run
over, so this is not lane concurrency (an earlier note blamed it;
these runs refute that). Either the budget re-sets to ~35–50 s
(the tree grew: 190 boards, six stages) or a regression wants a
cause (check-flows alone ran 8.2 s). Wants one quiet profiling
pass: per-stage timings across the last few chain states, then
either a budget commit or a fix.

Closed by the split fabric's data: two quiet seven-stage runs at
25.2 s and 27.4 s, per-stage — render-screens 17.6 · bundle 2.7 ·
check-flows 2.4 · gen-canvases 1.9 · check-readouts 1.8 ·
report-summaries 0.9 · gen-maps 0.2 — with check-flows back at ~2 s
against the 33–50/8.2 readings, which did not reproduce quiet after
all (that day ran eight lanes). No regression; the honest growth is
render-screens scaling with the tree (~190 boards). Budget recorded
at the design-ci target: 25–35 s quiet, render-screens ~two-thirds,
regressions judged from quiet runs only. bundle and render-screens
now print their own ms like every other stage.

### 72 · What the standing-prose pass left for rulings · *design* · **closed 2026-09-14**

Three leftovers from item 57's judgment pass (2026-09-14):

- `design/readme.md` still carries the retired sense in narrative
  prose (~:190/:295 "a zero standing"/"no standing yet", :688 "nets
  a standing to", :732 "standing, the stance a reader can still
  take") — the readme was outside the pass's file scope; wants the
  same one-rule bite.
- `design/designs/core-loop/app.jsx:198,200` renders harness chrome
  reading "Core loop — feed, post, stance" / "Tap a stance target" —
  reviewer-facing, but a RENDERED surface, and backlog item 1's own
  title says "stance"; conforming either is jakob's call.
- The naming law's kept-list names the Stance* component families
  but not the exported identifiers `standingLine`, `standingParts`,
  `StanceStanding`, `NO_STANDING_LABEL`, or the `kind="standing"`
  prop value — the law has a gap to close (add them to the
  kept-list) or a rename to rule. Riding along: `_shared.jsx`'s "the
  staged citation carries the stance that rides with it" is a model
  question (a citation carries its own pair), not a naming one.

Closed 2026-09-14, all three ruled together. The readme's four
narrative sites took item 57's rule — 🤷 reads a zero BUNDLE, the
resting face means "no opinion yet", a pick nets a BUNDLE to `(0, 0)`
(`stance-control.md`'s own wording), and the redacted skeleton keeps
"the opinion a reader can still give"; the L1 term α_i and every
model-voice "stance" stayed, as did the ordinary English "standing" the
readme uses a dozen times for a rule that still stands. The core-loop
harness conformed both rendered strings and nothing else: backlog item
1's title is the item's name, not a surface. The law's kept-list now
enumerates the identifiers rather than the families alone, which was
the gap — the code keeps the retired word exactly as it keeps `topics`,
and `NO_STANDING_LABEL = "No opinion yet"` is that pairing in one line.
The rider was plain imprecision, not a model question: the comment now
says the staged citation carries its own pair.

### 73 · The acts count has no accessible reading · *design* · **closed 2026-09-14**

Surfaced by implementation's bare-count conform (their PR #730,
2026-09-14): `ActsCard`'s trailing count span carries no aria on any
row, so a screen reader hears a bare "1" / "3" with no unit — on the
Post and Tags rows as much as References. The system's own law says
visual compression never strips the accessible reading (the
StanceReadout docblock's paired sr-reading, the band icons' full
aria names, the viewer dots' "Picture n of m"), so the master wants
an accessible count reading; the exact wording is jakob's
(implementation's suggested shape: "3 signed actions"). Visually the
bare number stays — that part is ruled.

Closed 2026-09-14. jakob ruled the shape `N <the row's noun>`: the
digit goes `aria-hidden` and a paired `SR_ONLY` reading says "1 post",
"3 tags", "3 citations" — the unit a listener needs, and the one the
suggested "3 signed actions" would have flattened, since the References
row counts citations and the footer already counts acts. The noun is
the BOARD's to give (`ActsCardRow.countNoun`, singular; the card adds
the regular plural): it is the row's own noun, not its label's, and no
rule turns "References" into "citation". `StanceReadout`'s `SR_ONLY` is
the technique, unchanged and unduplicated. Rows whose count is already
words — the reply seal's "1 more" add-rows — keep it and pass no noun.
Recorded in copy-voice under Accessible names. The two wallet seals'
Address rows are the one place still bare: the wallet surfaces are held
for another lane, and an absent noun renders exactly as before, so they
adopt it when that lane next opens them.

The reading reached one row that could not hear it. A door row's
`openLabel` becomes an `aria-label`, which REPLACES the box's contents —
so the References row drew a count, hid the digit, paired it with
"3 citations", and then "Manage the citations" spoke over all of it.
jakob ruled 2026-09-14 (ruling 8) that the name folds the count in:
"Manage the 3 citations", the bare count and the row's own noun, at one
"Manage the 1 citation". Both seals share the one `citedRow` factory, so
both doors changed together and cannot disagree. The plural is the
regular one `countNoun` already gets, said in the board's own words: the
bundle exposes components and constants to screens, never a card's
helpers, so the rule is tied by the docblocks rather than by an import.
Nothing is drawn differently.

### 74 · The onboarding intro amends the per-control rule · *design* · **done for now 2026-09-24** · **closed 2026-09-24**

jakob's ruling (2026-09-14) amends §13's per-control rule
(design/readme.md §13, "First-time onboarding is per-control, never a
tour"): a skippable 3-5 card first-entry intro joins the per-control
coach marks, re-watchable from Settings. A static About page carries the
fuller version of the differences — all-public, including future chats,
the graph, the pad, money/pull marketing, and why a not-yet-vouched user
cannot fully act. A new Settings group hosts the re-watch entry, the
About page, and privacy/terms. Per-control coach marks stay as they are;
the seen-flag is server-side.

Drawn 2026-09-17, v1. FIVE cards in jakob's ruled order — `OnboardingSteps`
· `OnboardingShape` · `OnboardingPublic` · `OnboardingLayers` ·
`OnboardingVouch` (entry, y 7240, x 0/480/960/1440/1920) — full screen, no
bottom bar, a headline and one line each, pager dots, Skip on every card,
`Start reading` on the last. Money is OUT of the cards entirely: it gets its
own onboarding at the first wallet touch, the emerging per-surface pattern.
Card 2 draws emojis ON the edges — jakob's conceptual ruling, that an emoji
IS the pair an edge carries — and card 5 draws a fixture inviter the client
personalizes to the actual link-issuer's avatar (an implementation relay,
not a drawn state). `About` (entry, 2400×7240) carries the fuller version
and GETS ALL of it, money and unbuilt features included; Settings gained the
About group after Credentials; the join door gained a `HelpDot` rather than
a fifth clickable line. readme §13's per-control rule carries the amendment.

**Iteration 1, 2026-09-18**, on jakob's canvas pass. Card 3's chat got
relatable copy — two friends and a sky — because the fixture text read as
sample data. Card 5 was redrawn VERTICAL and with more graph, his own
composition: you a dot at the bottom, @mira above pointing down at you, and
above her the members she is the gate to, wired to each other and to her
with solid edges. Your edge is DOTTED (his ruling, over the other candidate
of an arrow that stops short), the arrowhead still touching your ring so the
direction still teaches; `vouched for you` became `invited you`, the
issuer's word rather than the ceremony's. `About` became FAQ-SHAPED — nine
expandable topics instead of one flowing page ("it will get toooo long for
comsumption"), the text unchanged for now, drawn with the first topic open.
Folded it measures 625px, so the board dropped its tall frame and is an
ordinary 390×844 phone again; its topic row is minted locally because the
tree owned no full-width disclosure anatomy, and the chevron is the `Icon`
master's `expand_more`.

**Closed by jakob 2026-09-24**: done for now — the iterated drawing
stands as drawn, including the derived call that FAQ topics toggle
independently (opening a second leaves the first open). Later
iterations are per-feature onboardings shown on a feature's first
open, the pattern the wallet's first-touch onboarding already set —
a future round, not this item.

### 75 · The keyboard's own mechanism · *design* · **ruled + recorded** · **closed 2026-09-14**

The design system said nothing about the on-screen keyboard — a census
gap surfaced 2026-09-14. Ruled by jakob the same day: readme §13 (*The
keyboard's own mechanism*) carries the ruling, and the parked-pad rule
(§13 *The entry flow*) gains the keyboard as a third parking edge at
the same 16px. No boards are drawn — the ruling names a platform
mechanism already built (ime insets on Android, scroll-into-view on
the web) rather than anything new to specimen. The design work is
done; what is left is conformance where a surface still reimplements
its own avoidance.

### 76 · The feed's scroll-to-top pill · *design* · **drawn 2026-09-14** · **closed 2026-09-14**

The re-tap ladder's third rung — at a scrolled root, the tab's own slot
goes to the top, animated — is a gesture nobody is told about. Ruled by
jakob 2026-09-14: the feed gets a control that says it. `BackToTop` is a
`Back to top` pill that rides in with the returning collapsing band,
centred under it, and performs exactly that rung; the two coexist, and
the graph gives them one destination because they are one outcome
reached two ways.

Feed only — it is the one root with a top the reader is trying to get
back to, since it is the one root that loads what is new there. It wants
about three screens of depth: shallower, the returning band has already
brought the top within a flick, and a control that saves one flick is a
control in the way. It leaves when the band hides or the top is reached.

**The pill is drawn OUTSIDE the collapsing block, and that is the rule
to keep.** The region hides once half its own slot has scrolled past, so
its threshold is a function of its own height — a pill among the band's
children would move the band's collapse point on the feed alone, and a
taller block is what re-clamps the list (item 45.3). It is positioned
against the screen, takes no layout space, and sits at `zIndex` 19 to
the region's 20 so it slides under the band rather than over it. The
same trap eats the pill's own depth reading: a list that re-clamps
reports a scroll it does not have, so the pill would blink out at the
moment it was most useful. Recorded in `BackToTop.prompt.md`.

**Drawn**: `FeedScrolled`, the tree's first mid-scroll board — a feed
drawn from its first card is a feed at rest whatever else is on it, so
the list is pulled up and both cards are cut. `Back to top` is recorded
in copy-voice; the ladder's rung 3 in readme §13 now names the pill.

### 77 · The severance confirm had no board · *design* · **drawn 2026-09-14** · **closed 2026-09-14**

`SeveranceConfirm` has been a component and a card since the stance
work, and no canonical board ever raised it: the one act in this product
that takes a relationship to nothing existed on the canvas as a specimen
and not as a moment.

Drawn 2026-09-14 on the PICK route — an ordinary pick that happens to
net the bundle to (0, 0), confirmed and never refused, which is the rule
the dialog exists for and the one a reader can reach without meaning to.
The arithmetic is the component card's and it was forced: a raw sum past
the clip cannot be walked back by one pick when the field stops at ±1,
so the capped aside belongs to the explicit route and this board states
the raw total with no cap line under it.

It sits on the **patterns** page beside `PadKeyAbsent` — the other board
where the pad's overlay is the subject and the shell beneath is only
ground — because severance can be reached from any surface carrying a
stance, and drawing it on one of them would make a cross-cutting gate
look like the feed's own.

**And the pad that raises it is drawn too** (jakob 2026-09-14).
`PadStanding` is the pad opened on something the reader has already said
their piece about, which is the first board in this tree to carry `Walk
it back`: `StanceControl` draws the walk-away only once there are
records, and the master pad is a FIRST vouch with none — so every state
past the first was represented by a board that could not reach it, and
the one irreversible gesture in the stance flow had its confirm drawn
and its trigger nowhere. The two boards sit side by side on the patterns
page in flow order, and the fixture runs straight through them: @ada's
post, one standing edge at +1.00 / +1.00, one record, so what the pad
says is standing is exactly what the dialog offers to walk back.

**Both routes now leave from the pad that has something to sever.** `Walk
it back` is the explicit route and `Set` the pick route, and the pick
case moved off `VouchBackPad/4` where it had been standing in — a first
vouch has no bundle to net to nothing, so the master was carrying a case
its own drawing could not reach.

`PostCard` grew two pass-throughs for this, `stanceOpen` and
`stancePadInset`, forwarded to `StanceControl`'s `defaultOpen` and
`padInset`. They are shell facts in the same sense `taught` and
`onCommit` already are — whether the pad is bloomed, and how far its
parked edge clears a bottom bar, are facts about the screen the card
stands on. Nothing about the pad's appearance is decided by them.

### 78 · The Affinity pad is never drawn · *design* · **drawn 2026-09-15** · **closed 2026-09-15**

Filed by the topic round 2026-09-14. The round gave the Affinity family
words of its own and the mechanism to carry them (`StanceControl`'s
`axes`, through to the field and the alternates alike), and no board
drew the pad they live in. `TagPage` and `TagPageHeld` draw the ROW,
whose anchor is a face and a pair; the tap's edge pointed at
`VouchBackPad`, whose field says `Against / For`. So the words were
recorded as prose and reviewable only as prose, which is the weaker half
of a canvas review — changing all six of them moved not one rendered
board.

**Drawn**: `TagPageHeldPad`, at the feed page's `x: 1440, y: 2120`,
beside the three tag-page boards. `VouchBackPad`'s anatomy over the tag
page with the topic held, which is `PadStanding`'s four controls rather
than the master's three — held, the pad carries `Walk it back`, and
that is the severance door out of a held topic, visible on no other
board. `TagPageBody` grew `stanceOpen` and `stanceDefaultPick`,
`PostCard`'s two pass-throughs from item 77 by another name: whether the
pad is bloomed and where its knob is parked are facts about the board,
so a server-rendered state asks the master for it instead of copying the
pad. The frame is the phone's 844 rather than the tag page's own 1344 —
what this board records is a parked pad, and parking is a fact about the
bottom edge of a screen.

### 79 · The Affinity pad's axis NAMES are still the opinion's · *design* · **ruled + recorded** · **closed 2026-09-15**

Filed by the topic round 2026-09-14, and named in the round's own
copy-voice entry. The poles travelled with the record family and the two
AXIS names did not — they were `For or against` and `How much reaches
you` (`DIRECTED_LABEL`, `INTEREST_LABEL`), the Opinion family's
parameters named on a record that is not one, so a screen reader on the
accessible route heard the wrong question. `TagPad` is the precedent for
the answer: a family filling these two slots names its axes in the
reader's words beside its own poles.

**Ruled by jakob 2026-09-15**, together with the poles themselves, and
the ruling replaces the four words the topic round had proposed. The
Affinity family carries six words: association asks
`How much you like it` and runs `Dislike` / `Like`; attraction asks
`How close you want to be` and runs `Far away` / `Close to me`. The
deciding argument is ease of grasp — the pair names how much a reader
likes a topic and how much of it they want to see, which is what a
stance toward a topic is.

**The mechanism is the poles' own.** `axes` carries the questions
alongside the ends; the field reads the four ends and ignores the rest,
because a pad draws ends and never questions. The questions reach the
sliders, the direct-entry labels, the severance confirm and the three
spoken readouts, each taking the same object as `names` — so no surface
can name an axis one way while its neighbour names it another. Recorded
in copy-voice and readme §13; drawn on `TagPageHeldPad` (item 78),
which is the first board where any of the six words render.

### 80 · `readme.md` §3 says the stance parameters have two labels and nothing else · *design* · **ruled + recorded** · **closed 2026-09-15**

Surfaced by the topic round 2026-09-14 while giving the Affinity family
its pole words. §3 reads: "The two stance parameters are labelled **For
or against** and **How much reaches you** on screen, and nothing else."
Taken at face value that forbids what three record families already do —
a tag's pair editor says `How much it is about this` / `How sure you
are`, a citation's field says `Barely` / `Entirely`, and now an
Affinity's says `Dislike` / `Like`.

The rule is not wrong, it is scoped to the wrong noun: what may not be
renamed is the OPINION's two parameters, and what a different record
family fills the same two slots with is that family's to name
(`StancePad`'s own contract says exactly this). §3 wants one clause
saying so, and copy-voice's *register that stays off the screen*
probably wants the same clause. A tightening pass, not a decision.

Tightened 2026-09-15 — jakob confirmed it needed no ruling. §3 now names
the noun: an OPINION's two stance parameters carry those two labels and
nothing else, and another record family filling the same two slots names
them its own. copy-voice's *register that stays off the screen* carries
the same clause with the three families' words beside it, the long
version's job. Both borrow the citation round's own formulation — the
control owns the geometry, the record family owns the words.

### 81 · A guest on a tag page has no ruled outcome · *design* · **ruled + wired** · **closed 2026-09-15**

Surfaced by the topic round 2026-09-14. `TagPage`'s three stance faces
(two posts, a comment) carry no guest outcome in `graph.json`, and the
topic's new fourth face was given none either, for consistency — the
page is not declared guest-reachable anywhere. But a tag chip stands on
the guest boards (`Main`, `FeedBare` both link `/t/`), so a guest can
plainly arrive here, and round 2's rule says a control start on a guest
origin starts a gate.

Either the page's faces gain the `GuestGate` outcome its siblings have,
or the guest boards' tag chips are ruled not to reach it. `StanceControl`
already answers correctly whatever the graph says (`signedIn=false`
opens `JoinPrompt`); what is missing is the wiring, and the edges cannot
be half-right on one face and silent on three.

Ruled by jakob 2026-09-15: a guest is not special here. Any reader who
taps a tag reaches the page — a connection to it or none — and sees what
is tagged; the only thing a guest lacks is an opinion of the topic, so
the stance face wears the no-opinion 🫥 and the borrowed vantage ranks
what they read, post scores included. `TagPage`'s three stance-face
edges gain the `GuestGate` outcome `Reel` spells for a shared board.
`TagPageHeld` and `TagPageEmpty` do not: held is a record no guest can
carry, and the empty page wires no face at all. The accessible path
needs no outcome either — `StanceControl` renders that button behind
`signedIn`, so for a guest it is not on the page. No board of its own,
by the stream ruling. The applicant's once-each rule reaches this page
unwired, as it reaches `Reel` and every other shared destination: an
exhausted kind is answered on the applicant's own boards. Its kinds
include the Affinity, so a topic stance stays open to an applicant who
has already staged an opinion.

**One clause of this was overruled the same day**: "the empty page wires
no face at all" fell to jakob's re-review, which gave `TagPageEmpty` the
topic stance row and with it the face, the accessible path and the same
`GuestGate` outcome its populated sibling carries — see item 90. Nothing
else in the ruling moved: `TagPageHeld` still wires no gate, for the
reason given.

### 82 · A tag page reached from Your tags goes back to the wrong place · *design* · **ruled + wired** · **closed 2026-09-15**

Surfaced by the topic round 2026-09-14. The tag round ruled the page a
subpage of search, so its arrow is a LINK back to Explore rather than
history — `Back to Explore`, always. Your tags is now a second route
to it, one level further out, so a reader who opens `#saltmaps` from
their own list and presses back lands on Explore rather than on the list
they came from.

Three ways out, each a ruling: the arrow becomes history after all (and
the label with it), the page carries the label its route gives it, or
the skip is accepted as the cost of a link. The tag round's reasoning
for a link is real and this round did not disturb it.

Ruled by jakob 2026-09-15 — back goes where the reader came from, and
the label names that origin: `Back to Explore`, `Back to Your tags`,
`Back to feed`. A cold entry with no history, which is what a shared URL
is, falls back to `Back to Explore`. The whole family carries it —
`TagPage`, `TagPageHeld`, `TagPageEmpty` — as the graph's `back`
terminal, the same one every other returning arrow uses. The boards keep
drawing `Back to Explore`, because a board draws one state and the cold
entry's is the one that stands without a route behind it.

### 83 · The viewer grammar's two unrecorded rulings · *design* · **ruled + recorded** · **closed 2026-09-15**

Filed 2026-09-15, after the census fabric closed with both rulings
living only in its working log. The topic round's ruling 9
(2026-09-14): a detail clip stops at its end with replay while a feed
clip loops — jakob: "it also seperates once again from vertical videos
that are to be watched in the reel scroller. (we have reels (insta)
and videos (yt) in one platform and they are different medias so i
think the sharp differences are good)". And the third blessing batch
(2026-09-15): the pinned clip's chrome tap stays platform-native — web
reveal-then-open under auto-hide, android direct — ruled deliberate
when the implementation loop queued the asymmetry as a question. Both
now stand in the readme's *viewer-grammar close*; nothing is drawn
differently.

### 84 · The invite short code · *design* · **retired 2026-09-15**

Filed by the invites round and retired the same day by the ruling that
took the code control off `InviteCreated` (jakob: "lets stick to just
serving the link"). The item asked for a human-friendly code — short
enough to read out over a phone, type from a sticker, or put at the end
of a talk — because a 36-character UUID was being offered as one. No
code is offered now. The capability has one shape on screen and it is
the link, so there is no code block to shorten and no second thing for
the docs to design a charset and a collision rate for.

What would revive this is a PRODUCT need, not a drawing one: somebody
deciding that an invite has to travel by voice or by print, where a
link cannot go. That is a different item, and it starts at the backend
the way this one said it would.

### 86 · The door asks for a link and quietly accepts a code · *design* · **closed 2026-09-15**

Surfaced by the invites round and answered the same day. The item's two
options were: say both at the door (`Invite link or code`), or rule the
bare id a thing the door tolerates and never a thing the product hands
out. jakob took the second — `InviteCreated` serves the link alone —
and the door's copy therefore stands exactly as drawn: `Enter your
invite`, the field `Invite link`, the line `CoGra is invite-only. Paste
your invite link to get started.`

`extractInviteId` still reads a bare id out of whatever is pasted, and
that is deliberately invisible: nothing on any surface hands a reader a
bare id, so nothing on any surface has to explain that one would work.
A tolerance at the door is documentation's business, not the screen's.

### 87 · Two destructive dialogs disagree about colour · *design* · **closed 2026-09-15**

Surfaced by the invites round 2026-09-15 while drawing `RejectConfirm`.
readme §11 rules a destructive dialog takes **no new colour** —
"severance is a deliberate act, not a failure" — and `SeveranceConfirm`
says the same in its own board comment. `RemoveConfirm` nonetheless drew
its `Remove` as a text button in `var(--error)`, the one board in the
tree that did.

Ruled by jakob the same day — "probabely non destructive? a removal is
not an error no?" — so the colour comes off and §11 holds everywhere
without an exception. The error role is for something that went wrong,
and a reader removing their own post is doing what they meant to. The
care in that dialog lives where the rule puts it: the safe answer takes
the filled button, the removal stays a text button, and two sentences
say what removal does before either is pressed.

### 88 · `ProfileHeader` bans a word the two banned lists do not · *design* · **closed 2026-09-17**

Surfaced by the invites round 2026-09-15 while drafting the empty
state's teaching lines. `ProfileHeader.prompt.md` says: do not write
"followers", "connections", or "network" — "the other two are banned
vocabulary". *connection* is indeed on readme §3's list and on
copy-voice's; **network is on neither**, and readme §2 itself calls the
product Peer Network's next evolution.

So a component's prompt is enforcing a third ban nobody else knows
about. Either §3 and copy-voice grow the word — and then §2's own
sentence wants a look — or the prompt's line is narrowed to the figure
labels it was written about. The invites round sidestepped it by using
the product's own blessed phrase (`brings them in`, from `VouchBack`,
`ApplicantWaiting` and `VouchedIn`), which is better copy than either
candidate, so again nothing is blocked.

Closed 2026-09-17 by widening the question rather than answering it as
asked. jakob ruled the ban itself an exaggeration: what must stay off
the screen is the nerdy, geeky, mathematical REGISTER, not a list of
words — and *graph*, *network* and *connection* are ordinary English,
welcome used plainly. *followers* is not forbidden either; it is
steered around on `ProfileHeader`'s figures because it misdescribes
what a CoGra edge is, which is accuracy and not vocabulary. readme §3
and copy-voice now state the register; `ProfileHeader`'s prompt, its
docblock, its `.d.ts` and the People card state the accuracy argument;
`BottomNav`, the §7 Explore reasoning and the connection-count
reasoning no longer cite a ban as their justification.

### 89 · Whose view does a turned-down applicant borrow · *design* · **narrowed 2026-09-15** · **closed 2026-09-15**

Surfaced by the invites round's reject extension 2026-09-15, and
answered provisionally on the board because a board cannot decline to
draw something. The borrowed-vantage rule (readme §13) resolves to the
most specific actor an arrival carries, and it ranks an applicant's own
inviter above the bare fallback because that inviter "already chose
them". After a rejection that clause is no longer true, and the rule
does not say what happens next.

`ApplicantRejected` keeps the rejecting inviter's view and changes only
the band's line, on the reasoning that the ARRIVAL is unchanged — this
reader came through @kel's link and is reading the feed that link
carried — and that silently re-ranking somebody's whole feed as a side
effect of being turned down would be a punishment the ruling is at
pains not to impose. The alternative is the genesis fallback, on the
reasoning that the specific rung's own justification has lapsed.

Either is defensible and it is jakob's call. Whichever way it goes, the
vantage rule in readme §13 wants the clause spelled out, because this
is the first state that reaches past its last rung.

**Half of this dissolved on 2026-09-15.** The item was built on the
rule's own words — the applicant rung was justified as "their own
inviter, the person who already chose them" — and that clause was
simply wrong, for every applicant and not only a rejected one. Nobody
has chosen an applicant: that is what the applicant days ARE, and
[invitations.md §2](../docs/primitive/invitations.md) fixes the inviter
at the vouch-back, not before. So the rung was never a vouch rung; it
was the LINK's issuer all along, which is also exactly what the boards
draw. §13 now says so.

That settles the question this item asked. A rejection does not reach
past the last rung, because the rung was never the rejecter's standing
— it is the link the reader came through, and a closed application does
not un-send a link. `ApplicantRejected` keeping @kel's view is right
for a plainer reason than the one it was given.

**What stays open is smaller and belongs to item 92**: whose name the
vouch-back surface shows once a vouch does exist. That is the same
question in its own right, and it cannot be answered while the ruling
and the spec disagree about which edge fixes the inviter.

Closed by item 92 (ruled and swept 2026-09-15): the remainder this item handed over is answered
there, every surface naming the approver and never the role "inviter".

### 90 · The empty tag page's missing stance row has no recorded reason · *design* · **ruled + drawn 2026-09-15** · **closed 2026-09-15**

Surfaced 2026-09-15 while tightening `TagPageEmpty`'s rationale, which
had been justifying the absence with "same as the populated page" — a
premise the topic round retired when it gave `TagPage` its Affinity
row. The ruling itself is on the record: item 81 says "the empty page
wires no face at all", and the board is drawn that way. What is not on
the record is WHY.

The tension is real enough to want an answer. `TagPageEmpty`'s own
prose says taking a position on an unused name is a perfectly good act
— an Affinity toward a Type needs no Tag records to exist first — and
the tag page is the one destination a Type has. If that holds, the
reader who arrives at a name nobody has used yet is exactly the reader
most likely to want to stake it, and the page offers them nothing.

Two ways out, and it is jakob's call. Either the empty page gains the
same row the populated one carries — the stance anatomy already travels
as `TagPageBody`, so it is a reuse rather than a drawing — or the
absence is deliberate and the reason gets written down, in which case
the page probably owes the reader a word about where the gesture lives
instead. What is not an option is leaving a ruled absence with no
sentence behind it.

**Ruled by jakob 2026-09-15, and the premise went with it**: "this
should not exist.. a tag is born by its connection to sth.. it does not
exist before its first connection.. so there is no page of tags that
dont have posts yet.. i guess if someone unbind the post we have an
empty page.. (its history would not be empty tho) but then we should add
the stance here. no reason for it to not be there."

The item's tension was the right one and the answer is its first way
out — the page gains the row the populated one carries — but the board
it lands on is not quite the board that asked. `TagPageEmpty` is no
longer the page of a name nobody has used; it is the page everything was
untagged out of, empty in its list and not in its history. The route
settles it: nothing in the product hands a reader a name with no record
behind it, because every route here is a chip, a result or a link.
`hashtag(name)`'s vacuous anchoring still describes the READ — a typed
URL for an unused name resolves as it always did — so the empty line
states the present and promises no past, which is true either way.

**This overrules item 81's "the empty page wires no face at all."** The
row is `TopicStanceRow`, lifted out of `TagPageBody` so both states of
the page draw one anatomy, and the wiring is the populated page's: the
accessible path at via 2, the topic's own face at via 3, and on that
face the same three outcomes — the press-and-hold self, the master pad
with nothing held, and `GuestGate`.

### 91 · The way back to the feed is spelled two ways · *design* · **closed 2026-09-15**

Surfaced 2026-09-15 while building the origin-noun table for the tag
page's back label. Two spellings are drawn today and they disagree:
`Back to feed` on `DetailHeader` (so on every post detail, the
references sheet, the reader's post menus and `ComposeLanded`) and on
`Removed`, against `Back to the feed` as the Reel's accessible name,
which `copy-voice.md` states as a rule in its own right.

Neither is obviously the loser, which is why this is a ruling.
Article-less matches `Back to Explore` and `Back to settings`, where
the destination reads as a surface's name; the article matches `Back to
the post`, `Back to the wallet`, `Back to the path`, which is most of
the vocabulary and the shape the new noun table follows everywhere
except this one entry. The feed is the one destination that can be read
either way — a named place or a common noun — and it is the one the
reader meets most often, so the split is the most visible one there is.

Whichever wins, it wins in both places at once: the drawn `backLabel`s
and the Reel's accessible name are the same words doing the same job,
and `copy-voice.md`'s way-back vocabulary should list it once.

**Ruled by jakob 2026-09-15: `Back to feed`.** The drawn spelling wins
over the written rule, which is the right way round — the boards are
where a reader meets the words. The feed is a named surface, like
Explore and settings, not a common noun like the post or the wallet, so
it takes no article; the rest of the noun table is untouched. The Reel's
accessible name changes with it, copy-voice's entry carries the rule and
the reason, and the sweep found no third spelling anywhere in the tree —
both apps had already shipped the drawn one.

### 92 · The vouch-in ruling and the primitive spec name different people · *design* · **ruled + swept 2026-09-15** · **closed 2026-09-15**

Raised 2026-09-15, while applying the ruling that the vouch-back mask
names the person whose vouch is in play. The ruling was relayed as "the
first person pointing at you is your vouch in", confirmed against §2's
≺-earliest back-edge. Those two are not the same rule, and the spec is
the stricter of them.

[invitations.md §2](../docs/primitive/invitations.md) reads: "Any
number of members may point an Opinion toward the joiner's Profile …
none of them is yet an invitation. The joiner **accepts by pointing
back** … **The inviter is the single actor the joiner reciprocates
first** — the ≺-earliest accepted back-edge." The edge that fixes the
inviter is therefore the JOINER'S OUTBOUND one — whom they choose to
reciprocate first — and the section says outright that a unilateral
inbound edge never constitutes an invitation. "The first person
pointing at you" is the other direction, and the spec rules it out by
name.

The two pick different people whenever more than one member points at a
joiner and the joiner reciprocates out of arrival order — which is
precisely the case the ask link exists to create. So the disagreement is
not a corner.

Three ways out. The ruling stands and §2 changes, which is a primitive
edit and needs the L1 team; §2 stands and the mask names whoever the
joiner reciprocates first, which is knowable only at the vouch-back
itself; or the two are reconciled by ruling that the surfaces never
name a chooser before one exists, which is close to where the boards
already are.

A stale-base artifact, corrected at integration: the branch's docs
predate the merged contract. On master, `auth_applications` carries
`approver_id` (either-or provenance with the link), the API has
`Actor.approvalQueue`, and the batch-reject round already states that
clients name the approver on the vouch-back surface. The contract can
carry whatever the ruling settles; what remains open is only the
design-side question above.

Held back pending this, and enumerated so the sweep is one pass when it
comes — every surface that names the link's issuer where it means
whoever vouches: `ApplicantFeed`'s "before @mira can approve it";
`ApplicantWaiting`'s "All set — waiting on your inviter" and "@mira's
approval brings you in"; `ProfileApplicant`'s "Waiting on your inviter"
and "Your application is with @mira"; the `VouchBack` / `VouchBackPad`
/ `VouchedIn` fixtures, which hard-code the same `@mira` and
`inviter.jpg` the invite-link boards use and so quietly assert the two
roles are one person; the New invite sheet's "each person still needs
your approval"; `copy-voice.md`'s "*vouched* is the inviter's word" and
"`@mira approved your application` — the inviter's act"; and
`ApprovePad`'s docblock, which says "the inviter's first opinion toward
them" three times about a pad that `VouchAsk` opens for a member who
issued no link at all.

What did NOT wait, because both readings agree on it: the approver is
not the issuer BY DEFINITION, so the borrowed-view band's rung and
readme §13's vantage clause stop calling the applicant's rung "their
own inviter" — see item 89.

**Ruled by jakob 2026-09-15**: "yeah sweep — the other version where you
can choose your inviter is a super corner case that will probabely never
happen."

So §2 stands untouched and the surfaces stop naming a chooser before one
exists, which was the third way out and the one the boards were already
closest to. The rule the sweep wrote: **a surface names the person whose
approval is in play — the approver — and never the role "inviter"**,
because an applicant has no inviter until their own back-edge makes one.
The primitive's freedom to reciprocate anyone stays in §2, unmentioned on
screen: no surface offers a choice of inviter, because no reader is asked
to make one.

The sweep, against this item's own enumeration. **Changed**:
`ApplicantWaiting` now reads `All set — waiting on @mira` over `Their
approval brings you in. Nothing else is needed from you.`;
`ProfileApplicant` reads `Waiting on @mira` over `What you post now
arrives with you.` — its middle sentence deleted rather than reworded,
since the title carries the fact; `ApprovePad`'s docblock names an
approver and says why the other word cannot be used on a pad `VouchAsk`
opens for a member who issued no link; `VouchAsk` and `ApprovePadNote`
stop calling a queue's owner an inviter; copy-voice's two entries become
"belongs to the vouch-in" and "the approver's act", and the section
carries the rule itself. **Already conform, and left alone**:
`ApplicantFeed`'s "before @mira can approve it" and the New invite
sheet's "each person still needs your approval" both name the approver
already — the first by handle, the second by addressing the reader whose
queue it is. **Fixtures untouched**, by the ruling: where one @mira
issues the link and approves through it, which is the ordinary case, one
person in the fixture is honest.

**Four stragglers the sweep found outside the enumeration** and fixed on
the same rule: readme's bell bullet ("the approval and the inviter's
opinion both land on them"), the vouch-back ceremony's vantage sentence
(still defining the borrowed rung by an inviter, the clause item 89
retired), the invites round's `Set` signing "the inviter's Opinion", and
the prefill's "the inviter's eventual Opinion" — that last one the
ISSUER's, which is the word it wanted. `Notifications`' two docblocks
took the same correction.

### 95 · The compose flow has no staged-tags sheet · *design* · **drawn 2026-09-17** · **closed 2026-09-17**

Surfaced by the tags-overflow round 2026-09-15. The seal's tags row now
folds into a counting door the way the References row does, but the two
doors do not lead to the same KIND of place. A citation's door opens
`ComposeCitations`, a sheet over the seal: the author checks the list and
comes back with the seal never having left the screen. Tags have no such
sheet anywhere in the composer — the only surface that manages the staged
set is the details stage's Tags field block — so the tags door walks back
a stage instead, and the seal the author was about to sign goes away.

Three ways out, each a ruling: a staged-tags sheet is drawn (the true
mirror of the citations sheet, and the only one that keeps the seal on
screen), the walk back to the details stage is accepted as what managing
tags means, or the seal's tags row stays a flat count with no door at all
— which the acts card's own rule refuses, a count the reader cannot open
being a number they cannot check. Wired to the details stage for now,
because the round was told to use the surface that exists rather than
invent the one that would match.

Ruled and drawn 2026-09-17: the first way out. `TagsSheet`
(`components/compose/`) is the true mirror of `CitedSheet` — same shape,
same title construction, same `Done`, `TopicRemovable` pills in the
composer's own wrapping row, and it ADDS NOTHING, no "+ Add a tag", for
`CitedSheet`'s own reason. `ComposeTags` (compose, 3840×1060) draws the
sheet over the inert seal at the same seven tags it lists.
`ComposeSealTagged/9` now opens it instead of walking back to the details
stage, and its kind changed from `back` to `advance` with it.

### 96 · The system folds a tag list two different ways · *design* · **ruled 2026-09-17** · **closed 2026-09-17**

Surfaced by the same round. `TopicsLine`, on the reader's side, folds a
tag list PARTIALLY: it keeps the chips that fit and appends the
remainder as a count — "#fieldnotes #coastroad · 5 tags" — and the whole
line opens the Tags & references sheet. The seal now folds the same list
WHOLLY: past what the row holds, every chip goes and the row reads "7
tags". Both are defensible where they stand — the feed line is a glance
and the seal is a read-back the author checks before signing — but they
are two answers to one question, and a reader meets both.

Ruled the seal's way by jakob 2026-09-15 ("please have it the same as
with references i guess?"), which is what the round drew. What is not
ruled is whether the two folds should agree: either the seal keeps the
chips that fit and counts the rest, or the difference is stated as
deliberate and the reason recorded with both.

Ruled 2026-09-17: the second. The two folds differ DELIBERATELY. The
reader's glance line keeps sample chips for scent — enough of the list
to judge whether to look — while the seal is a read-back before a
signature, so it folds wholly and its door shows the complete list, the
way its References sibling does. One surface is being skimmed and the
other is being checked; a single fold would serve one of them badly.
Recorded in `TopicsLine.prompt.md`, `ActsCard.prompt.md` and the seal's
tags-row docblock (`_shared.jsx`).

### 97 · Both apps lag the draft offer's new shape · *implementation* · **closed 2026-12-02**

Filed by the re-review 2026-09-15, when jakob ruled the compose entry's
existing-draft state: "yes web everywhere... maybe we should make the
draft more prominent.. right now it is easy to just wonder why you cant
act.. i guess clicking the images should also start the discard process
(open the popup).. else people might just click the images and wonder
why nothing happens."

The boards now draw all three parts and neither client has them.

**Android** owes the shape itself. `ComposeWizardScreen.kt` dims the
pick stage with `.alpha(DIMMED)` while `draftOffer != null` and leaves
it operable, so a tap on a picture under an unanswered draft does
something — which is exactly the divergence the ruling closed in web's
favour. The region has to go out of reach the way `wizard-view.tsx`
puts it (`inert`, which takes pointer, keyboard and AT reach together),
with the shield over it.

**Both** owe the other two. The draft card wears the brand ring
`--ring-task` (design/tokens/semantic.css) — the same edge a task card
wears, on the same reasoning. And the roll carries a shield: one
transparent control across the whole region, accessible-named `Answer
your draft before starting a new post`, raising `ComposeDraftDiscard` —
`Discard your draft?` with `Discard it` and `Keep the draft`, the
dialog anatomy already shared with `DiscardConfirm`. Web's own
`DraftCard` and pick region are where both land.

Nothing here is a design question; the boards are the contract and this
is conformance work.

Closed by the implementation loop's census (seam 537 A, `tmp_dev/2026-12-02-census-532/census-532.md`):
Android's pick stage goes out of reach under the shield, and both apps ring the draft card and raise
`ComposeDraftDiscard` from the shield.

### 85 · The signed reply's landing state is promised and undrawn · *design* · **drawn 2026-09-17** · **closed 2026-09-22**

Filed 2026-09-15 with the reply-return ruling (readme, *the
detail-fold and reply-return rulings*). The flow's end case promises
"the thread, the comment settling", and every component piece exists —
`CommentCard` takes `pending`, reserves `children` for exactly this
placement, and `PendingMarker` says "Still settling" — but no board
draws the landing: the sheet at the reader's own scroll offset with
their just-signed reply on its expanded parent. One state board (a
`ReplyEntry` variant or its own drawing, the round's call) closes it;
the edit-return twin ruled the same evening lands on the same anatomy.

Drawn 2026-09-17 as `ReplySettled` (comments, 3840×0): the sheet cut at
its top edge by the kept offset, the parent's collapsed count expanded,
the signed reply in `CommentCard`'s reserved `children` slot wearing
`PendingMarker`. `CommentsSheet` learned `scrolledBy` and
`CommentsThreadSheet` learned `landed`, both extended rather than
forked. The reply flow's four sign outcomes — `ReplySeal/9`,
`ReplyCited/9`, `ReplyCitedMany/9`, `ComposeSealUploading/7` — now land
here instead of on the thread without the reply in it. The edit's return
shares this anatomy and is owed no second board, so the two edit-sign
edges (`CommentEdit/12`, `CommentEditVideo/12`) land here too — repointed
2026-09-22 on jakob's ruling, which closes the item.

### 98 · Which headers collapse, and which pin · *design* · **ruled 2026-09-17** · **closed 2026-09-17**

Filed 2026-09-15 by the detail-actions lane, after jakob's hand test:
the post detail's header hiding on scroll "is not a behavior shared for
all pages". The detail's bar is now pinned on android — it carries the
post's one menu and its way back, and a collapse takes every act on the
post off screen mid-read. Web's detail header was never in
`CollapsingTop`, so it still scrolls away with the flow rather than
pinning; the two platforms now disagree about what "pinned" means here.

**No board says.** `PostDetail.jsx:29` draws `DetailHeader` bare, and
`CollapsingTop` is mounted by no canonical board at all — the rule lives
only in `components/navigation/CollapsingTop.prompt.md:1,11` and
`PageHeader.prompt.md:8` ("Place it inside `CollapsingTop` on any
surface that scrolls"), which would sweep the detail in. The artboards
cannot express it: `DetailColumn` (`_shared.jsx:685-691`) is
`overflow: hidden`.

What is owed is one table: per surface, collapse or pin. Today's
implementations read — collapsing: feed, profile, settings, compose;
pinned: the post detail (android). Everything else — the topic page,
chats, invites, the key surfaces, profile edit — is un-wrapped on web
and unexamined on android. Whether "pinned" means `position: sticky` on
web or simply not collapsing is part of the same ruling.

Ruled 2026-09-17: **browse collapses, task pins.** A surface the reader
dwells in and scrolls for content gives its top to the content; a
surface they pass through to finish something keeps its top, because
the way back and the content's acts must not leave mid-task. Collapse:
feed, search results, topic page, profile, saved, notifications,
history, invites list, the chats list (the chats round, 2026-09-23).
Pin: post detail, every compose and edit stage, settings, the
ceremonies, a chat's thread, About. On web **pinned means
`position: sticky`**, and the collapsing surfaces adopt `CollapsingTop`
there too — settings and compose therefore FLIP to pinned, and the
detail is pinned on both. The table lives in readme §4 beside the fixed
elements; `CollapsingTop.prompt.md` and `PageHeader.prompt.md` point at
it instead of at a blanket rule about surfaces that scroll. Recorded
beside it: cross-platform visual parity, dark mode included, wherever
capability is equal (jakob 2026-09-17, caveated the same day — genuine
capability gaps are presented differently, per case). Both apps owe the
conform pass.

### 99 · The Sensitive row's marked state is undrawn · *design* · **ruled 2026-09-17** · **closed 2026-09-17**

Filed 2026-09-15 by the detail-actions lane, which built the row on both
edit surfaces. All eleven `Sensitive` `FactRow`s in the tree read
`value="Not marked" action="Mark"` — the seal's (`_shared.jsx:1003`),
every edit surface's (`_shared.jsx:1390`, `EditWords.jsx:66`,
`EditComposeVideo.jsx:77`, `CommentEdit.jsx:49`,
`CommentEditVideo.jsx:80`). The *sheet's* on-state is drawn
(`ComposeSensitive.jsx`, switch checked, reason filled); the *row's* is
not. The clients ship `Marked` / `Change`, following the comment edit's
shipped choice, which is a guess wearing the confidence of a shipped
string. Also open: whether clearing gets its own word.

Ruled 2026-09-17: the shipped pair is right — `value="Marked"`,
`action="Change"` — and clearing gets NO word on the row. The switch
inside the sheet is where a mark comes off, so a row offering the undo
beside the door would make undoing the easier of the two. Drawn as a
states block on `rows.card.html`, the FactRow family's own card, both
readings side by side; recorded in `FactRow.prompt.md`. No board spent
and no board fixture changed — the eleven at-rest rows in the tree are
the at-rest state and stay as they are.

### 100 · Three menu contradictions the code has to choose between · *design* · **ruled 2026-09-17** · **closed 2026-09-22**

Filed 2026-09-15 by the detail-actions lane's row-by-row audit.

**Mark as sensitive.** `graph.json:1127` draws the own-post menu's row
opening the `ComposeSensitive` sheet directly; jakob ruled 2026-09-14
that it is a door into the edit flow, because marking a published post
is a signed act changing the post and there is no standalone commit
path. The clients follow the ruling. Either the edge is stale or the
ruling is.

**Cite on your own post.** `OWN_POST_MENU` (`_shared.jsx:373-379`) has
no `Cite in a new post`, while `CARD_MENU`'s own docblock
(`_shared.jsx:169-176`) says citing "rides the same menu on every
content… whoever wrote it" — the argument that *was* applied to Save
(`readme.md:4272-4276`). Self-citation is meaningful here and nothing
forbids it. The clients follow the constant.

**Share on a narrow phone.** `ReaderPostMenuNarrow.jsx:30` leads the
reader menu with `Share` at 320px, the card dropping its own
(`showShare={false}`). Neither client implements the breakpoint, so the
narrow board is undelivered; what width triggers it is undrawn.

Ruled 2026-09-17, all three. (a) The EDGE was stale, not the ruling:
`RemoveMenu/3` now opens `EditCompose` — marking a published post is a
signed change to it, made and signed where every other change to it is,
and the edit's own Sensitive row raises the sheet. The clients already
conform. (b) `OWN_POST_MENU` gains `Cite in a new post` at the reader
menu's own position, second, so the thumb finds one row in one place on
every menu that has it; `RemoveMenu` took the next free number (7) for
it rather than renumbering five edges, the settings page's rule. The
`cite-a-post` flow now starts on four boards. (c) The breakpoint is
**strictly below 360 of viewport width** (<360px web, <360dp android;
sharpened by jakob 2026-09-22 — 360dp is mainstream android) — under
it, share moves into the sheet. The 320 board stays drawn at 320 because that is the narrowest
phone this system draws for, not because 320 is the threshold. jakob's
register for the whole width: small phones are rare but real,
everything must WORK on them, masterful is not yet owed.

### 101 · The over-cap Done on the two closing sheets · *design* · **ruled 2026-09-17** · **closed 2026-09-17**

Filed by the design round on the implementation session's report (HT-FIELDS,
PR #784), which gated `Done` on both Done-closing sheets — `DescribeSheet`
(alt text, `DescribeSheet.jsx:92` passes `cap={1000}`) and the sensitive
sheet (reason, `ComposeSensitive.jsx:40` passes `cap={140}`) — and found no
canonical board drawing the over-cap state. The boards draw the at-rest
under-cap fixture only.

RULED: **visible-but-disabled**, the app-wide `canSign`/`canSubmit`
precedent, is the intent — not a hidden button, not a dialog. The refusal
the reader reads is the FIELD's, and that part was never undrawn: the late
counter is contractual at `TextField.prompt.md:27-36` (silent until
`remaining <= max(20, round(cap / 10))`, a quiet remaining count, `--error`
once past, the board wording the message, Unicode scalars never `.length`),
and `forms.card.html:48` carries a worked over-cap specimen. So the only
genuinely undrawn part was the SHEET-level treatment of its closing word,
which is a sentence rather than a board: a `Done` that vanished would leave
a reader hunting for the way out of a sheet they cannot leave.

Recorded 2026-09-17 in `DescribeSheet.prompt.md` and `ComposeSensitive.jsx`'s
docblock. No board spent, no fixture changed.

### 102 · Push notifications — the post-MVP round · *design* · **ruled 2026-09-22** · **closed 2026-09-22**

The first round drawn in `designs/postmvp/`. Push is named but not built
in `docs/implementation/notifications.md`: it is the *delivery* of a row
the list already holds, never a source of one, so nothing here changes
what notifies. Nine kinds, the doc's own taxonomy.

RULED by jakob 2026-09-22, six ways.

**A `Notifications` group, after Reading.** Reading is where a reader
says what the product shows them; push is the same activity one step
further out. Per-kind toggling is the whole strategy: a channel a reader
can only kill outright is a channel they kill, so the granularity is
what keeps it alive.

**A master switch and nine per-kind rows, on a subpage** (`PushKinds`).
The doc's taxonomy, unclustered — a grouping would be a second model to
keep in step with the first. The settings page carries one disclosure
row reading its state back, the `Default license` grammar.

**The OS ask fires only from an explicit act.** One act spends it: the
master switch on the push settings page. The one-time dismissible offer
row at the top of the list is the door to that page — the tap lands
where the choice is made, the way every notification row lands on its
subject. Never at launch: on native a denial is sticky, which is why
nothing may spend the ask on a reader who did not reach for it.
Dismissed is dismissed for good.

**Push content is the drawn row, and nothing invented.** Title is the
row's sentence (`@ada commented on your post`); body is the row's second
line where one exists and is absent where none does; the tap lands
exactly where opening the row lands. The full copy register applies —
sentence case, no exclamation, no counts, no emoji.

**Tray and badge: the platform's own, and no more.** Platform-default
collapse, no custom *N new* summary, and no numeric app-icon badge ever
— the launcher's dot is the bell's dot at launcher scale, which is the
same honesty the boolean `hasUnreadNotifications` already carries. A
foregrounded app suppresses the banner. Prose law, not drawn.

**The defaults.** On: comment on your post, application approvable,
application approved, application rejected. Off: reply, mention,
citation, opinion on your profile, invite landed. The on-set is what a
reader is answerable for — their own post's comments, and the four
moments an application turns; the off-set is what the list holds
perfectly well until they look.

Forward note: **when chats ship, chat-message-received joins the
on-set.** A message addressed to one person and waiting is the clearest
case the on-set has; it is recorded rather than drawn because the kind
does not exist yet (`notifications.md`, *The kinds later slices add*).

This also files the per-kind muting that readme §13, *The notifications
round* left as *filed post-MVP* — it is this item, and the nine rows are
it.

### 103 · The veiled clip's playback state is undrawn · *design* · **ruled + recorded 2026-09-24** · **closed 2026-09-24**

Filed by the implementation session 2026-09-23, surfaced by their
feed-video preload work (pre-existing behavior their V3 lane made
visible): a sensitive post keeps its media mounted under the veil —
the revealing-moves-nothing ruling — so a veiled clip already
**autoplays behind the blur**, and now also gets preloaded. The
sensitive-veil boards say what the veil looks like; nothing rules
what the media *does* beneath it.

**Ruled (jakob 2026-09-24): the veil covers its clip the way a
sheet covers a surface.** A veiled clip sits fully out of the
stage rotation — no playback, no sound-disc presence — because
the veil is the reader's declared not-yet. The unveil is an
eligibility change, not a suspension lift: the unveiled clip
joins the rotation as if it had just scrolled into view, an
incumbent keeps the stage, and the clip autoplays iff it wins on
its own terms — the from-empty election belongs to sheets alone,
whose suspension stopped the incumbent (the §13 correction, same
day); autoplay-on-unveil vs cover-at-rest was never a third
knob. Preload stays on — invisible, leaks nothing, makes the
unveil instant. Recorded in readme §13 (the stage-law bullet) and
the `MediaAttachment` docblock; the gating is the implementation
session's, relayed as a contract.

### 104 · The vertical pick caption promises a step that never comes · *design* · **ruled + recorded 2026-09-24** · **closed 2026-09-24**

Surfaced by the implementation session's Android stored-frame work
(the filing PR, #845, was closed unmerged, so the item lands here
already ruled): `ComposePickVideo`'s tray caption — "A video is
the whole post. Its cover comes next." — is untrue on the vertical
path, where the shape keys the cover step out of the walk and the
device takes frame 1 silently (readme §13, the stored first
frame).

**Ruled (jakob 2026-09-24): the vertical pick wears the
already-blessed trim** — `A video is the whole post.` (blessed
2026-09-14 as the edit's trim) — because the second sentence
exists to preview the cover step, and the vertical path has none.
No new line is minted. Recorded in copy-voice's staging family,
the `ComposePickVideo` docblock, and the `PickTray` contract; the
drawn board is the landscape case and stands. The client caption
swap is the implementation session's, relayed as a contract.

### 105 · Search results the index cannot serve · *design + docs* · **ruled + recorded 2026-09-24** · **closed 2026-10-02**

Found by the chats integration lane 2026-09-24: canonical
`ExploreSearch` draws a chat-message result row and a comment
result row, and the search rulings (readme §13, the search
rulings) make both findable — but api-spec.md excluded both
kinds from the global index.

**Ruled (jakob 2026-09-24): the indirect kinds are
scope-served, and neither side moves.** The 2026-08-28 ruling's
own mechanics never asked for body search: messages, comments
and offers surface only in scoped queries (`@handle <text>`,
`#tag <text>`), matched through the existing name/title index
joined by authorship — no body is ever indexed, so the mass of
body words never clogs the default mix, and a scoped message
result reaches any plaintext chat (public reads), never just
the viewer's own. `ExploreSearch` already draws exactly this
state. Recorded in readme §13 ("The indirect kinds are
scope-served") and api-spec's Search section (the scoped-join
paragraph). One string still owed: the quiet line an unscoped
indirect-kind selection shows (copy-voice candidate, awaiting
blessing).

Drawn 2026-10-02: the line, blessed, stands on `ExploreUnscoped`
(readme §13, *Pass C's rulings*).

### 106 · Which frame the preview face means · *design* · **ruled + recorded 2026-09-24** · **closed 2026-09-24**

Flagged by the implementation session 2026-09-24, building the
frame-0 ruling on web: the STORED silent still is now strictly
frame 0 on both platforms, but web's UI-only preview faces — the
pick tray's tile, the details tile, the describe sheet — still
derive from the ~1-second frame. So a coverless clip's preview
face and stored face can differ on web. The record is ambiguous:
the wizard-tile rule says the tiles "always wear the clip's first
frame" (readme §13, the stored still's scoping), and "first frame
means frame 0, strictly" now exists as a phrase — but that
strictness was ruled for the STORED still's no-flash rationale,
which a tray affordance doesn't carry. One line from jakob
settles it: either the preview face is the stored face (frame 0
everywhere, web's preview extraction changes), or the preview
face is the platform's cheap thumbnail and the record says so.
No implementation action until ruled.

**Ruled (jakob 2026-09-24): the preview face is the stored face.**
The compose tiles' claim to wear the clip's first frame holds to
frame 0 — web's preview extraction changes to match the stored
still. Recorded in readme §13 (the stored first frame) and the
`MediaAttachment` docblock; the web change is the implementation
session's, relayed as a contract.

### 107 · The v1.0.0 audit's scope cut — the application queue · *design + system* · **verdicts ruled 2026-09-25, application in progress** · **closed 2026-10-01**

The v1.0.0 audit (2026-09-24, seven lanes over all 218 canonical
boards plus the docs and an external UX rubric; trail in dev-state
`cogra/tmp_dev/2026-09-24-mvp-audit/`) produced a candidates list of
everything canonical draws that the first release may not serve.
jakob ruled all fifteen candidates 2026-09-25; readme §13 *The v1.0.0
scope cut* carries the rulings, including the door-belongs-to-a-slot
principle that now chooses between the staging rule and the
coming-soon door.

The application queue, in order:

1. **This records PR** — the §13 entry and this item.
2. **The wallet move + the coming-soon master** *(landed with this
   PR)*: the eleven wallet
   boards leave canonical for the post-MVP domain; one coming-soon
   card master (cogra wash, headline + one line) replaces
   `ChatsComingSoon`'s bare text and faces the wallet slot's door;
   ~48 nav edges rewire; wallet strings and the CGT help leave
   v1.0.0 copy.
3. **The kind trims** *(landed with this PR; the history doors
   ruled 2026-09-30)*: feed + search filters down to the four
   served kinds; item/offer/message rows leave `ExploreSearch`;
   `RefsSheet` and `ReferencePicker` down to person/post/comment,
   each row wired; the masters' history doors stay as prop-gated
   anatomy the post-MVP history boards render — no canonical
   screen passes `onOpenHistory`/`onInspect`, so CoGra v1.0.0 draws no
   door, and the three masters' docblocks declare it.
4. **The copy round** *(landed 2026-09-25, all strings blessed)*:
   deletion page ("cover", "messages" out),
   editing help (removal clause out, scale-neutral rewording),
   payer-neutral signing copy — new strings to copy-voice for
   blessing.
5. **New drawings**: comment removal at comment scale (menu row,
   confirm, the removed comment's mark in a thread) *(drawn
   2026-10-01 on jakob's R-1 ruling — readme §13, the comment-removal
   round: `CommentMenuOwn`, `CommentRemoveConfirm`,
   `CommentRemoved`)*; the `Still settling` chip under "Also show"
   *(drawn 2026-10-01, on by default, `FeedSheet`)*.
6. **The three feed cards** (comment, profile, tag in the feed)
   *(drawn 2026-09-30, jakob's fifteen-first ruling; `FeedKinds`,
   readme §13 *The three feed cards*, calls flagged for his review)*.
7. **The post-MVP split** *(landed 2026-09-30, jakob's ruling)*: the
   one post-MVP domain now serves two canvases via `canvases.json` —
   `futures` ("CoGra · Future features": chats + wallet, the original
   artifact retitled) and `updates` ("CoGra · Surface updates":
   push + histories, minted new). The domain — screens, graph,
   flows — stays whole; a later re-split (chats alone, when it
   crowds) is the same canvases.json gesture again.
8. **The applicant mechanism round** *(done 2026-10-01, item 108)*
   (once-each staging kept):
   About/auth.md/contract corrections plus the three owed rulings
   (visibility of a staged act, its signing moment, its fate on an
   unapproved close).

The audit's master findings (325 entries, 15 clusters) queue behind
this item's work as their own review rounds with jakob.

Closed by the application queue itself (2026-10-01): every step above is marked landed, drawn or
done, the last being the applicant mechanism round (item 108, closed 2026-10-01). The audit's master
findings are their own rounds, not this item.

### 108 · The applicant mechanism's corrections · *design + docs* · **closed 2026-10-01**

The scope cut kept once-each staging (item 107; readme §13 carries
the three mechanism rulings — author-only visibility, sign-at-approval
in the vouch-in batch, drafts-on-close). auth.md's applicant
paragraph describes once-each staging and the three rulings; About's
*Getting in, and being let in* says what an applicant can write and
what becomes of it, in lines jakob blessed on 2026-10-01. The
contract's staging surface is relayed to the implementation session
as a contract need, with the audit's K3 findings. The DeleteAccount
wallet bullet left v1.0.0 the same day (the page names what exists);
About's money section stays by the item-74 ruling — About is the
fuller version, future features included.

### 109 · The ? contents note lags copy-voice · *system + tooling* · **done 2026-09-30**

The canvas note "THE ? CONTENTS" claims to carry the ? dialogs'
copy verbatim, but it drifts: the scope-cut close-out found and
fixed seven ruled lags (the payer-neutral signing line, the removal
clause, the citable kinds, two stand-ban phrasings, the search
kinds, the picture seal's pool line) — and smaller wording drift
against copy-voice remains ("its own signed action, written in
your name" vs the blessed "signed on its own, in your name";
"every topic" vs "every tag"). Two jobs: (1) rebuild the note as a
true mirror of the blessed strings; (2) better, make the gate
check the mirror — a lint obligation that diffs the note's
sections against copy-voice would end the drift class for good.

1. **The mirror** *(landed with the behavior-home PR, 2026-09-30)*:
   every section of canonical's `help-contents` carries its
   dialog's copy-voice text — the seal's dialog under its drawn
   title, *How signing works*, and the vouch-back pad's *Your first
   opinion*, which no note carried, joins. Copy-voice's own picture
   seal still named the pool; its payer-neutral line is the note's,
   per the scope cut's money-words ruling.
2. **The gate** *(landed with the same PR)*: `check-help-notes.mjs`,
   a design-pipeline stage, diffs every section of both "? contents"
   notes (canonical and the post-MVP wallet's) against the
   copy-voice dialog it names, and fails any dialog no note carries;
   `--write` rebuilds the notes from copy-voice. It rides the
   pipeline beside `check-behavior`, the behavior sidecars' grammar
   lint.

### 110 · The already-published marker has no board · *design* · **filed 2026-09-30** · **deprioritized 2026-09-30** · **drawn 2026-10-06** · **closed 2026-10-06**

**Drawn 2026-10-06** (the check round's Q4: one board) as
`ComposeDetailsReused` (canvas "Compose · details, media already
published", page Compose): the line under `PickedRow` in
`EditedMarker`'s tappable form, opening the earliest matching post, its
accessible name its own words (K13.11), on the picture path's details
stage.

**Deprioritized** (jakob 2026-09-30, ruled on the implementation
side): the marker is a late quality-of-life feature, so this drawing
round queues far back. The law and the copy stand as written.

The duplicate-media ruling (jakob 2026-09-30) is written and blessed
— copy-voice, *The already-published marker*, and the lines in
`designs/canonical/behavior/ComposeDetails.md` — but undrawn: no
Details board wears the marker line under its media row or its
tappable form. A briefed drawing round for jakob: the line in the
honesty-marker ink under `PickedRow`, its door state, which Details
boards carry it (the rule covers any media kind, so
`ComposeDetailsVideo`'s media row is in reach too), and the door's
accessible name, which copy-voice does not carry yet. Nothing here
gates the implementation session: the lines and the copy are the
contract meanwhile.

### 111 · The behavior lint's node check · *tooling* · **done 2026-09-30**

`check-behavior.mjs` checks the sidecars' syntax only. The
grammar's element rule — a full data-node path wherever a node
exists, plain words only for concepts with none — needs the node-ID
registry, so it activates per screen as the registry lands: once a
screen's IDs are registered, its sidecar's plain words for those
elements become node paths in the same change, and the check holds
that screen's lines to the rule from then on. The calibration
screens first (`Feed`, `PostDetail`, `ComposeDetails` — the
calibration-ID PR), then each round of the ID sweep. The grammar and
the activation plan are the design ⇄ impl seam's entries 002 and 004
(dev-state `cogra/tmp_dev/design-impl-seam.md`).

*Landed with the calibration-ID PR*: `render-screens` writes the
registry (`designs/canonical/nodes.json`) from the screens that export
`NODE`, and `check-behavior` reads it — a node path a line names must
be registered, and on a registered screen the plain words of a compound
node name fail. Each sweep round brings its screens under the check by
registering them; no further tooling is needed. `ComposeDetails.md`'s
media row became `composeDetails.mediaRow` in the same change;
`Feed.md` names no element the Feed board draws (its clips, sound disc
and sheets are not on that board), so its lines keep their words until
a registered board draws them.

### 112 · Copy-voice residues of the behavior home · *copy* · **closed 2026-10-01**

**Closed** (jakob 2026-10-01, as recommended): *Ages* names the
chronicle's datelines and the already-published marker as the
dateline form's owners, and the video sentence is blessed as it
stands, its annotation gone.

Two threads the behavior-home round (#24) surfaced and jakob's
merge did not close. First: *Ages* still reads as if every
timestamp follows the ladder and then `06.09.2024`, while *The
already-published marker* now uses the chronicle's dateline form
("12 September") by jakob's ruling — *Ages* should name the
marker as the exception, or the general rule should say which
surfaces the dateline form owns. Second: *Describing pictures*
carries a "flagged for review" annotation (2026-09-02) on its
video sentence, and the rebuilt "? contents" note now mirrors
that sentence verbatim — jakob blesses the sentence and the
annotation goes, or he rewords it and the note follows through
`check-help-notes --write`. Both are one-line rulings; fold them
into the next copy round's brief.

### 113 · The kept picks' review board · *design* · **filed 2026-09-30** · **drawn 2026-10-01** · **ruled 2026-10-02** · **closed 2026-10-02**

The key-loss round ruled a kept pick's life (readme §13, *The
key-loss round*; `PadKeyAbsent`'s docblock): picks kept pending with
the key elsewhere wait on the device and, once the key is restored,
sign together in one batch the reader reviews first — never
silently. jakob blessed those semantics on 2026-09-30. The review
itself is undrawn, and it is the canonical tree's one gap:
`Restore/4`, the "key restored, with picks kept pending" outcome. A
drawing round: the review surface (which posts, each kept pick's
face and pair, dropping one before signing), what it signs as and
what the snackbar says, and where the reader lands after. Drawing it
closes the gap.

**Drawn 2026-10-01** (jakob's rulings B1-B3; readme §13, *The kept
picks' review*): `KeptPicksReview`, `KeptPicksSeal` and the settings
row; the gap is closed. Left for rulings, none drawn:

- ~~**The anchor after the key is back.**~~ — closed 2026-10-02 (jakob,
  kept picks 1): the anchor reads `Waiting for your review` and its tap
  opens the review (`StanceControl`'s `pendingReview`).
- ~~**A kept pick whose target went.**~~ — dissolved 2026-10-02 (kept
  picks 2, the never-delete law): nothing vanishes and signing stays
  valid; a removed or redacted target's row wears the removed-mark face
  (`StagedReference`'s `removed`).
- ~~**A kept pick that would sever its bundle.**~~ — closed 2026-10-02
  (kept picks 3): the row says the consequence inline, and Sign is the
  confirmation — no dialog (`StagedReference`'s `consequence`).
- ~~**Kept vouches.**~~ — closed 2026-10-02 (kept picks 4): kept
  vouch-backs and approvals never join the batch; the review lists plain
  opinions only, and a kept vouch-back surfaces as its own card keeping
  its ceremony.
- ~~**The write rule at kept-picks scale.**~~ — closed 2026-10-02 (kept
  picks 5): the fact ends `your picks are still kept.`, the way out reads
  `Not now`, back to the review (`WriteRuleFailed`'s docblock).
- ~~**Spoken drops.**~~ — closed 2026-10-02 (kept picks 6): `Removed — 2
  picks left.`, focus to the next row.
- ~~**The row's conditions.**~~ — closed 2026-10-02 (kept picks 7): the
  row shows only while the key is here and unsigned picks wait; with the
  key gone again, the waiting-for-key state owns the surface.

All seven are recorded in readme §13, *The kept picks and the pads,
ruled*, and in `behavior/KeptPicksReview.md`. Left by that round, for
jakob's eye:

- ~~**The two row states are undrawn.**~~ — drawn 2026-10-02 (jakob, the
  fix-fix round's 21): `KeptPicksReview`'s second row severs (`This takes
  you back to zero.`), its third wears the removed-mark face with its ×
  in its seat, and `KeptPicksSeal` reads that target by its mark.
- ~~**A kept approval's home.**~~ — closed 2026-10-02 (the fix-fix round's
  22): its own card on Invites, ceremony kept, the kept vouch-back's twin
  (`InvitesBody`'s docblock, `ApprovePad`'s key-elsewhere case).
- ~~**The post-restore anchor is undrawn.**~~ — drawn 2026-10-02 (the
  fix-fix round's 21): `PadPendingReview`, `PadPending`'s twin plate.

All three are recorded in readme §13, *The kept picks drawn*.

### 114 · The first ID-sweep round: a clip-drawing feed board · *tooling* · **filed 2026-09-30** · **done 2026-10-01**

Register a feed board that draws a clip — `FeedShapes` or
`FeedCover` — under the `feed` node prefix, as the first round of the
ID sweep after the calibration screens. It gives the stage-law lines
in `designs/canonical/behavior/Feed.md` real node paths in place of
their plain words, which item 111's node check then holds. Approved
by jakob on 2026-09-30; the grammar and the plan are the design ⇄
impl seam's entry 002 (dev-state `cogra/tmp_dev/design-impl-seam.md`)
and the calibration-ID PR, #30.

Done 2026-10-01: `FeedCover` registers under `feed`, named as `Feed`
names its parts, and the card's discs carry `soundDisc` and `playDisc`.
The stage law spans a post's clip and a comment card's, and only the
post's is drawn, so `Feed.md` anchors the post's clip as
`feed.card.media.frame` in its own lines and keeps *clip* for both.

The comment card's clip followed 2026-10-02: `FeedCommentShapes`
draws one and registers it as `feed.commentCard.media.frame`, which
`Feed.md` now names beside the post's (readme §13, *Pass C's rulings*).

### 115 · Ranked comment order, once ranking exists · *design* · **filed 2026-09-30** · **future**

The thread's order is ruled for now (jakob 2026-09-30, the v1.0.0
audit's K5.1): top-level comments newest-first, and the replies in a
branch oldest-first, on the api's ordering argument. The direction
after that is ranked: once the ranker serves comments, the thread's
default becomes what is closest to the reader — "the general
consensus for our GRAPH-network is that you see whats close to you
and not whats globaly newest so i think this is the better default
once we have ranked" (jakob). Possibly with a reader setting between
new and close. A briefed round when ranking lands: the default, the
setting's words and home, and what the thread shows for comments the
ranker cannot score — the feed's and search's unranked tail are the
precedents.

### 116 · The settled reply's landing needs a redraw · *design* · **closed 2026-10-01**

**Closed** (jakob 2026-10-01, as recommended): the landing scrolls the
thread to the new card, K6.6's direction, and the board keeps its drawn
offset (`ReplySettled`'s docblock, `behavior/ReplyEntry.md`; readme §13,
*The curate rulings*).

The thread-order rule (newest first at the top level, oldest first in
a branch) puts a landed reply at the end of its branch — and at
`ReplySettled`'s drawn offset the reader's own words then fall below
the sheet's foot, which breaks "show the content you just wrote". The
board keeps its old position and its docblock says so. A briefed
choice for jakob: the landing scrolls the thread to the new card
(K6.6's direction), or the board takes a larger offset that keeps the
card in view. Drawn once ruled.

### 117 · What the failure pack left owed · *design* · **filed 2026-09-30** · **narrowed 2026-10-01** (the second gate waits on the seam)

The failure pack (readme §13, *The failure pack*) recorded the three
K4 laws and drew five boards. Every vehicle the laws name is written
in copy-voice, *Faults by code*. These are still owed a board or a
ruling:

- ~~**Boards for copy-only vehicles.**~~ — closed 2026-10-01 (jakob, as
  recommended): `SignInExpired`, `PostNotFound`, `CommentNotFound` and
  `RowSigning`'s third card for a comfort's revert (readme §13, *The
  curate rulings*). The dead ask link's surface and words are the
  entry-funnel round's `VouchAskUnusable` (the audit's K3.8).
- ~~**The write rule on a pad and on a hold's row**~~ — closed
  2026-10-01 by `PadWriteRule` and `RowWriteRule` (readme §13, *The
  failure fixes and the support stack*).
- ~~**What else locks while a seal signs**~~ — closed 2026-10-01 (jakob,
  as recommended): for the label swap's duration the back arrow, Back
  and the X lock too, the fact rows stay readable, and an app killed
  mid-sign says the outcome on the next open with the ordinary settled
  or failure notice (`SealSigning`; readme §13, *The curate rulings*).
- ~~**Past 5s.**~~ — closed 2026-10-01 (jakob, as recommended): the acts
  card's subline swaps to an honest olive line, no fake progress
  (`SealSigningSlow`; its words flagged for blessing).
- **The write rule's second gate.** One code carries W1 (solvency) and
  W2a (the stamp wall). The drawn words fit the first, which is the
  pool-exhaustion fact. A member below the wall is not short of
  payment, and the contract cannot yet tell the surface which gate
  refused. jakob 2026-10-01: until it can, the drawn words stand as the
  solvency reading (`WriteRuleFailed`'s docblock); splitting the code or
  adding a gate field is the design ⇄ impl seam's entry, and the item
  waits on it.
- ~~**The key-absent boards onto `NoticePanel`.**~~ — closed 2026-10-01:
  the five boards, the reply's `KeyAbsentNotice` and post-MVP's
  `WalletKeyAbsent` wear the master (readme §13, *The curate rulings*).
- ~~**The write rule's words where no draft is kept**~~ — the words
  closed 2026-10-01 (jakob: conditional): reached from a reply's seal,
  the fact ends `your reply is still here`, and the "?" says the same
  (copy-voice, *Faults by code*; readme §13, *The review fixes*),
  blessed the same day.
- ~~**The write rule's way out at reply scale**~~ — closed 2026-10-01
  (jakob): reached from a reply's seal, the way out reads `Not now`,
  the pad's and the reply door's word, and returns to the reply's seal
  with the words still in its composer (readme §13, *The closing
  batch*).

### 118 · What the support stack left open · *design* · **filed 2026-10-01** · **report edges and the behind version closed 2026-10-01**

The support stack (readme §13, *The failure fixes and the support
stack*) drew the three rows and two boards. Still unruled:

- ~~**The report's edges.**~~ — closed 2026-10-01 (jakob ruled the
  defaults): empty, `Send by email` is visible and disabled with
  `Nothing to send yet` above it (`ReportProblemEmpty`), and leaving
  with Back keeps the words (readme §13, *The review fixes*). What a
  sent report does to the kept words is not ruled. The empty state's
  disabled Send is superseded: `Send by email` is live from an empty
  field and the board draws no line (readme §13, *The settings and pads
  rulings executed*).
- ~~**A running version behind the newest.**~~ — closed 2026-10-01
  (jakob, with a deviation): a quiet line atop the chronicle
  (`WhatsNewBehind`) and one snackbar per release on a cold open
  (`FeedNewerVersion`), both lines flagged for blessing (readme §13, *The
  curate rulings*). A more obvious vehicle is item 123.
- ~~**The addresses' swap.**~~ — closed 2026-12-21 (jakob, O-M4):
  `Report a problem` and `Contact` both write to `contact@cogra.me`
  (`_shared.jsx`, the support stack's fixtures).
- **The store listing's swap.** The store
  listing `Update now` opens (`STORE_LISTING_URL`, the placeholder id
  `local.cogra.app`; readme §13, *The filter-and-olive round*) swaps for
  CoGra's real Play Store listing once the app is published.
- **The APK line's retirement.** The web's dev-phase `On Android?
  Download the app (APK)` (readme §13, *The entry flow*; on `Main`,
  `FeedBare`, `GuestGate`, the `SignIn` family and
  `KeyCeremonyUnsupported`) retires once the Play Store listing is
  live, in the same swap.

### 119 · The dateline sweep, when the histories migrate · *design* · **filed 2026-10-01** · **future** · **the marker's half closed 2026-10-06**

The chronicle's version datelines — `Current version · signed 12
September`, `Earlier version · signed 8 September` on the post-MVP
change-history boards (`designs/postmvp/screens/_shared.jsx`,
`ChatHistory`) — print a day and a month name, and that form breaks
the Ages law's date, `dd.mm.yyyy` (copy-voice, *Ages*). jakob
2026-10-01: "an item for later once we add the feature". So the sweep
rides the histories' move from the post-MVP tree into canonical (readme
§13, *The post-MVP separation*), never before: every dateline on the
moved boards becomes the Ages date, and copy-voice's dateline
paragraph (*Ages*, *Change histories*) drops the chronicle from the
dateline form's owners.

The already-published marker keeps the `12 September` form (`Already
in your post from 12 September.`, *The already-published marker*): item
112's resolution names it a dateline owner in copy-voice's *Ages*. It is
a v1.0.0 line, not post-MVP, so the sweep leaves it standing; its board
is drawn in that form (jakob 2026-10-06, the check round; item 110), and
the rewritten dateline paragraph keeps it as the form's owner.

### 120 · What the closing batch left for rulings · *design* · **closed 2026-10-01**

The closing batch (readme §13, *The closing batch*) executed jakob's
rulings and left these calls for his eye. Every one is settled:

- **The report's placement.** `ReportProblem` and its empty state
  already drew `Send by email` in content flow; what stands between the
  field and the commit is the read-back of what travels, which the
  board's honesty paragraph puts before the press. Whether the commit
  moves up to follow the field, under the two-placement law, is
  unruled.
- **The profile and chat edits.** `ProfileEdit` (and post-MVP's
  `ChatEdit`, its anatomy) lead to a seal and were drawn by the wizard
  ruling, so their `Save` keeps its pinned foot; if jakob reads them as
  task pages, both move into content flow.
- **The post seal's key notice.** `ReplySealKeyAbsent` now keeps the
  header's "?" beside the notice's by the stopper exception;
  `ComposeKeyAbsent`, its post-scale twin, still gives the header's up.
- **A pick's announcement.** A picked row moves into the staged section,
  and nothing spoken says so at the moment of the pick.
- **Two strings flagged for blessing** (copy-voice): the empty tag's
  `Nothing carries this tag right now.` and the trace's kind-neutral
  `then what reached you`.

### 121 · What the pads and edits round left open · *design + contract* · **filed 2026-10-01** · **narrowed 2026-12-02**

The pads and edits round (readme §13, *The pads and the edit's
withdrawals*) executed jakob's D1–D3 and left these for his eye:

- ~~**Strings flagged for blessing**~~ (copy-voice, *The pads and the
  edit's withdrawals*) — blessed: the round's lines 2026-10-02, and the
  carried-over `Un-tag`, `Withdrawn:` and `Tags withdrawn` 2026-10-06
  (the check round).
- **The lane's calls.** The edit-time pick opens at the origin; the
  removal's cost is a sentence over the foot, describing the control;
  a records row is heard as `N things`; the failed gate is its own board
  (`ReplySealUploadFailed`), its line offering Retry and no Remove.
- ~~**The comment edit's mirror**~~ — ruled 2026-10-02 (jakob, pads 1:
  "same semantics at comment scale"), drawn as its own bite: item
  126.
- ~~**The untypeable citation's row.**~~ — dissolved 2026-10-02 (the
  residue round): in the MVP only CoGra writes the graph, so every
  citation's target is typeable and no board draws the row. Parked
  post-L1 as item 133.
- ~~**A clip at the gate.**~~ — closed 2026-10-02 (pads 3, "per content
  of course"): `…signing waits for the video.` (`UploadStatusLine`'s
  `media`).
- ~~**An untouched pick on `RefPairEdit`.**~~ — closed 2026-10-02 (pads
  4): `Done` stages nothing, as the scrim; an untouched pad never makes
  an act (`behavior/RefPairEdit.md`).
- ~~**"Signing proceeds"**~~ — closed 2026-10-02 (pads 5): signing
  proceeds when the uploads land; the reader already pressed Sign, and
  the gate waits only for bytes (`behavior/ComposeSealUploading.md`).
  Its drawing — closed 2026-10-02 (the fix-fix round's 20): the commit
  stays enabled through the gate and, pressed, swaps to its in-flight
  word until the bytes land (`ComposeSealUploading`,
  `ReplySealUploading`; readme §13, *The kept picks drawn*).
- ~~**The tag half of the sharpening.**~~ — closed 2026-10-02 (pads 6): a
  tag withdrawal is one record — one fresh 0,0 layer, newest-wins; the
  drawing counts 1 act (`EditActs`, `TagPad`).

Recorded in readme §13, *The kept picks and the pads, ruled*.
- **Contract seam** (for the relay): the edit's footer and acts card
  count real records before Sign — one per edit, tag and citation
  record, and `ReferenceClaim.withdrawalCost` per citation withdrawn,
  which api-spec serves as the count "right now". Two things the
  drawing cannot settle: whether the prepared batch's `writes` can
  differ from the count shown (a revision landing between read and
  prepare), and what the seal says if it does; and the batch's
  all-or-none, which api-spec's edit docstring promises and its
  cross-record section denies (audit K5.4).
  Narrowed 2026-12-02 by the implementation loop's census (seam 537 A,
  `tmp_dev/2026-12-02-census-532/census-532.md`): the count half is
  closed — the prepared `writes` are the truth and the seal re-states a
  count that differs (`EditCompose.md`, both apps). The all-or-none waits
  for jakob's words on the L1 team's answer (Q57).
### 122 · What the entry funnel round left for rulings · *design* · **filed 2026-10-01** · **narrowed 2026-10-02**

The entry funnel round (readme §13, *The entry funnel round*) executed
jakob's K3 rulings (Block C items C1–C7, C19–C21) and left these calls
for his eye. jakob ruled the numbered ones in the morning review of
2026-10-02, as recommended, executed in readme §13, *The no-expiry
correction*. Still open:

- **The password on the carve-out.** `ApplicantEmail` drops the old
  address's code and nothing else, so the password is still re-asked;
  the call is drawn and unreviewed.
- **The deletion landing's column.** `DeleteAccountConfirmed` takes
  `VerifyExpired`'s left column rather than `Verified`'s centred one,
  because it carries a checkbox. Its signed-out line and its
  sweep-already-chosen heading are copy, not boards.
- **The grace screen.** `DeleteAccountPending` drops the band (it would
  say its paragraph twice) and keeps the ruled `Cancel` as its button,
  bare; `Cancel the deletion` would name its object. During the grace
  the settings group's footnote goes, since it describes a request not
  yet made.
- **The email change's failure landings** — the expired link and the
  taken address — are copy on `ChangeEmailLinked`, not boards.
- ~~**`VerifiedApp` opened signed out**~~ — closed 2026-10-05 (E20):
  the way on reads `Sign in` given the app holds no session
  (`behavior/VerifiedApp.md`).

Closed 2026-10-02 (jakob, as recommended; readme §13, *The no-expiry
correction*):

- ~~**The dead link's arrival.**~~ — one snackbar on arrival, `This
  invite link has expired.`, over the unchanged landing (`Main`, or
  `FeedBare` for a link that resolves to nothing).
- ~~**Does an address change restart the reap?**~~ — no: the seven days
  run from registration (auth.md, *Expiry*), and nothing on screen says
  so.
- ~~**The deletion landing's unticked commit.**~~ — committed unticked,
  the deletion stands confirmed account-only; the checkbox is purely the
  content opt-in.
- ~~**An expiry notification.**~~ — dead: applications never run out.
- ~~**Where the snackbars land.**~~ — the ask link's already-queued
  member lands on `Invites`; the invite link's signed-in snackbars are
  gone, since a live invite link opens `Join` for anyone signed in.
- ~~**`JoinInvalid`'s "is untouched".**~~ — the paragraph promises
  nothing about an earlier account; its reworded line is flagged in
  copy-voice, *The fix round's entry lines*.
- ~~**The ask link's unknown id**~~ (ASK_LINK_UNUSABLE) — drawn as
  `VouchAskInvalid`, in `JoinInvalid`'s idiom; its paragraph is
  flagged.
- ~~**Strings flagged for blessing.**~~ — jakob blessed the round's lines
  except those for a lapsed application and a second invite, which are
  removed.
- ~~**The report's placement.**~~ — closed 2026-10-01 (jakob, as
  recommended): the read-back stays between the field and `Send by
  email`, the two-placement law's stated exception (readme §4; *The
  curate rulings*).
- ~~**The profile and chat edits.**~~ — closed 2026-10-01 (jakob, as
  recommended): `ProfileEdit` and `ChatEdit` read as wizard stages and
  keep their pinned `Save` (*The curate rulings*).
- ~~**The post seal's key notice.**~~ — closed 2026-10-01 (jakob, as
  recommended): `ComposeKeyAbsent` keeps the header's "?" beside the
  notice's, as its reply-scale twin does (*The curate rulings*).
- ~~**A pick's announcement.**~~ — closed 2026-10-01 by the fabric
  close (#44): the pickers speak `Added — in the staged list.` and
  `Removed from the staged list.` (`PickAnnouncement`), blessed in *The
  curate rulings*.
- ~~**Two strings flagged for blessing.**~~ — closed 2026-10-01: jakob
  blessed `Nothing carries this tag right now.` and `then what reached
  you` in the fabric close (#44).

### 123 · A more obvious newer-version message · *design* · **filed 2026-10-01** · **future**

The behind-version ruling (readme §13, *The curate rulings*) says a newer
release once per release, on a cold open, as a snackbar on the feed's
arrival (`FeedNewerVersion`). jakob 2026-10-01: "maybe foing for something
more obvious later.. snackbar is often missed (it just takes a couple of
seconds looking away)". A briefed round when it matters: a vehicle that
survives a glance away, still once per release, never forcing an update
and never nagging. Whatever the vehicle, its action is `Update now` onto
the download (readme §13, *The filter-and-olive round*); the snackbar
carries it today, and this item stays open for the vehicle itself.
### 124 · What the navigation-and-sheets round left for rulings · *design* · **filed 2026-10-01** · **narrowed 2026-10-06**

The navigation-and-sheets round (readme §13) executed jakob's two laws
and the K11 recommendations, and left these for his eye:

- ~~**The sheet law's reach into the editing sheets.**~~ — closed
  2026-10-06 (the check round's rulings, item 1): readme §4, *Sheets*,
  writes the editing-sheet exemption jakob ruled 2026-10-02 —
  `ComposeTags`, `ComposePicked`, `EditPicked` and `ComposeCitations`
  apply live and every way out just closes them; the describe sheets,
  `ComposeLicense` and `ComposeSensitive` stage, and dismissal discards.
  The BottomSheet master and every sheet sidecar state the two kinds.
  The law says no
  sheet applies live, but five sheets carrying a `Done` still edit in
  place: the staged-tags and staged-citations sheets' × (`ComposeTags`,
  `ComposeCitations`), the Show-all sheet's reorder and × (`ComposePicked`,
  `EditPicked`) and the describe sheets' typing (`ComposeDescribe`,
  `ComposeDescribeVideo`). Read literally, each stages until `Done` and
  the scrim drops the edit — typed descriptions included. The Show-all
  sheet's last-picture ×, which closes the manager on the spot (*The
  compose last-picture ruling*), has no staged reading. Their edges and
  docblocks are untouched until ruled.
- ~~**Which sheets the law governs.**~~ — closed (jakob 2026-10-02,
  written 2026-10-06 by the check round's digest item 1, readme §4,
  *Sheets*): menu sheets (a row is an act and its own commit) and
  read-only sheets (references, opinions, Cited by, license terms, the
  comments thread) keep the law by their shape.
- ~~**Two dialogs keep their own layout.**~~ — closed 2026-10-02
  (jakob: the two off-slot dialogs are fine). `StanceAlternates` (a
  chooser with its "?" and three actions) and `ReplyKeyAbsent` (the key
  notice, a master) have different anatomies from the slotted dialog and
  keep them (readme §13, *The nav-noun sweep*).
- ~~**The drill-ins the tables do not reach yet.**~~ — closed 2026-10-02
  for `FeedEntry`, `ProfileStances`, `Notifications`, `About` and the
  stream (readme §13, *The nav-noun sweep*). `ChatsComingSoon` closed
  2026-10-06 (the check round): it conforms to `WalletComingSoon`
  whole, its back arrow returning by origin noun. Wallet's and the join
  form's nouns, filed as 125 below.
- **The derived details.** The deep-link highlight's rung (one up the
  surface ladder from the sheet) and its one second; the license
  joining rule's name for a non-zero pair (its two tier names, ` · `);
  dialog bodies on `onSurfaceVariant` by M3's spec where most boards
  had drawn `onSurface`; 16px between a dialog's paragraphs.
- **The platform-veiled edit line is prose.** `Also veiled by the
  platform's verdict` is written into `ComposeSensitive`'s docblock and
  copy-voice; no board draws the edit's Sensitive row in that state.
- **The chat's sign sheet** (post-MVP `ChatSignSheet`) still reads
  `Public domain — your default`; the joining rule names no chat. Rides
  the chats migration (jakob 2026-10-02).
- **Flagged for blessing** (copy-voice): `Back to Saved`, `Back to
  History`, `Back to Notifications`, `Back to the stream`, `Back to the
  opinions`, `Nothing changes until you press Done`, the joining rule
  and its readings, `Also veiled by the platform's verdict`.

### 125 · Two origins the nav-noun tables have no noun for · *design* · **closed 2026-10-02**

The nav-noun sweep (readme §13) named every drill-in's origins from nouns
already ruled, and left two without one:

- ~~**Wallet, as the bell's origin.**~~ — closed 2026-10-02 (jakob:
  `Back to Wallet`, Wallet still a back target outside the MVP; readme
  §13, *The applicant residue, ruled*). Notifications opens from the bell
  on every root band, and its table now names all four roots.
- ~~**The join form, as About's origin.**~~ — closed 2026-10-02 (the
  funnel exception; readme §13, *The applicant residue, ruled*). From the
  join form About's arrow reads a plain `Back`, as `Join`'s own does.

### 126 · The comment edit mirrors the withdrawal package · *design* · **filed 2026-10-02** · **closed 2026-10-02**

Ruled by jakob on 2026-10-02 (the morning review, pads 1: "yes" to "rule
now — same semantics at comment scale — draw as its own bite"): the
comment edit takes the post edit's withdrawal package unchanged at
comment scale. Item 121's bullet named the gap (audit K6.12, D38):
`CommentEdit` draws no standing citations, no `Withdrawn:` lines and no
`RefPairEdit` route, and `CommentEditActs` counts the old three kinds.
A drawing round brings them level with `EditCompose` and `EditActs`
(readme §13, *The pads and the edit's withdrawals*): standing citations
that open `RefPairEdit`, `Remove citation` with its cost said inline and
Sign as the confirmation, a `Withdrawn:` line with its `Undo` per item,
a tag withdrawal as one record, and the acts sheet's complete kind set
counted in records.

Closed 2026-10-02: drawn on `CommentEdit` and `CommentEditActs`, with
`RefPairEdit` as the master at both scales (readme §13, *The comment
edit's withdrawals*). What the drawing left open is item
`134`.

### 127 · What the no-expiry correction left for rulings · *design* · **filed 2026-10-02** · **closed 2026-10-02**

The fix round's entry lane (readme §13, *The no-expiry correction*)
executed jakob's rulings and left these for his eye:

- ~~**A dead invite link opened while signed in.**~~ — closed 2026-10-02
  (as proposed; readme §13, *The applicant residue, ruled*). The reader
  stays where they were and hears the same snackbar; nothing drawn
  (`Main`'s docblock, its graph entry).
- ~~**The dead-link snackbar's word.**~~ — closed 2026-10-02 (one word
  for every dead link; readme §13, *The applicant residue, ruled*).
  `This invite link has expired.` answers an expired, used-up or revoked
  link and an id that resolves to nothing alike.
- ~~**`VouchAskInvalid`'s exits.**~~ — closed 2026-10-02 (the residue
  round's Q7; readme §13, *The residue round*): the arrow stays its one
  control, back only (`VouchAskInvalid`'s docblock).
- ~~**`Join` opened signed in**~~ — closed 2026-10-02 (readme §13, *The
  applicant residue, ruled*). `Already have an account? Sign in` stays
  as the account-switch door (`Join`'s docblock).
- ~~**Flagged for blessing**~~ — closed 2026-10-02 (jakob blessed the fix
  round's wordings): the verify card's seven-day line, `JoinInvalid`'s
  paragraph and `VouchAskInvalid`'s paragraph.

### 128 · What the applicant fix round left for rulings · *design + contract* · **filed 2026-10-02** · **ruled 2026-10-02** · **closed 2026-12-02**

The applicant fix round (readme §13) executed jakob's morning rulings on
the applicant pages and the vouch pair, and left these for his eye. His
evening ruling closed all but the seam's half of the for-good dismissal
(readme §13, *The applicant remainder, ruled*); that half, like item
130's frame key, stays with the design ⇄ impl seam.

- ~~**The vouch card's and pad's first-opinion claim.**~~ — closed
  2026-10-02 (readme §13, *The applicant remainder, ruled*): the card and
  the pad claim no order; the pad and its "?" read `Your vouch back`.
- ~~**`Not now` on a for-good dismissal.**~~ — closed 2026-10-02 (readme
  §13, *The applicant residue, ruled*): the way out reads `Got it`.
- **Where "for good" is kept.** Design side closed 2026-10-02 (readme
  §13, *The applicant remainder, ruled*): auth.md keeps the dismissal as
  account state. The contract half rides the seam (048) and stays open
  there.
- ~~**The other locked controls.**~~ — closed 2026-10-02 (readme §13,
  *The applicant residue, ruled*): a comment's `Reply` and the profile's
  `Invites` wear the comment foot's locked look.
- ~~**The landing card's body with the restore door.**~~ — closed
  2026-10-02 (readme §13, *The applicant remainder, ruled*): the body
  admits both doors.
- ~~**The turned-down shell's other staged-act lines.**~~ — closed
  2026-10-02 (readme §13, *The applicant remainder, ruled*): the opinion
  and the topic wait for a vouch, in the seal exit's grammar.
- ~~**An applicant's deletion, drawn.**~~ — closed 2026-10-02 (readme §13,
  *The applicant remainder, ruled*): `DeleteAccount`'s applicant case,
  immediate, landing signed out on the bare view.
- ~~**The ask link's applicant snackbar**~~ — closed 2026-10-02 (readme
  §13, *The applicant residue, ruled*): `You can vouch once you're in.`,
  in the family's voice.
- ~~**`ReplyEntry`'s reader chip**~~ — closed 2026-10-02 (readme §13,
  *The applicant remainder, ruled*): in the applicant's reading the
  thread holds only others' comments.
- ~~**Strings flagged for blessing**~~ — closed 2026-10-02 (jakob blessed
  the fix round's wordings): `Browsing from @mira's view — your first
  opinion starts your own.`, `See @noor's profile`, `Your post waits — it
  arrives when someone vouches you in.`

Closed by the implementation loop's census (seam 537 A, `tmp_dev/2026-12-02-census-532/census-532.md`):
the for-good dismissal is account state on the wire (`dismissVouchBack`, `User.vouchBackDismissed`),
read by both apps.

### 129 · What the filter-and-olive round left for rulings · *design* · **filed 2026-10-02** · **closed 2026-10-02**

The filter-and-olive round (readme §13) executed jakob's morning rulings
and left these for his eye. All closed by the fix-fix rulings (readme
§13, *The what's-new restore and the filter residue*):

- ~~**The trigger's words for a reader's own default.**~~ — closed
  2026-10-02 (fix-fix 10): the trigger speaks deviations from the
  reader's default, a deviation back toward the app's included; the
  summary re-keys on the reader's default (`FeedSheet`'s docblock). The
  words no existing word covers went to item 131.
- ~~**What the "?" says about `Reset`.**~~ — closed 2026-10-02 (fix-fix
  11): one sentence for all three sheets, jakob's own words, blessed —
  `Reset brings back your defaults, to change them go to settings.`
  (copy-voice, *The "?" dialogs*).
- ~~**Search and the reader's default.**~~ — closed 2026-10-02 (fix-fix
  12): one default object everywhere; the reader's Settings default
  reaches search's order and seen toggle, the kinds stay search's own
  (`ExploreFilter`'s docblock and sidecar).
- ~~**The olive split's lane calls.**~~ — closed 2026-10-02 (fix-fix 13):
  all stand as drawn — a closed application's card on the olive,
  `ComposeExpired` neutral, the in-card ink scoping, the brand ring on
  both tones.
- ~~**What's new behind.**~~ — closed 2026-10-02 (fix-fix 0): the newer
  release heads the list as drawn, and every release card, the newest
  included, carries its own `See it on GitHub` door again; `Update now`
  stays on the download and the footnote stays `Newest first.`
- ~~**Strings flagged for blessing**~~ — closed 2026-10-02 (fix-fix 26):
  blessed with the round's other flagged strings.

### 130 · What pass C's rulings left open · *design* · **filed 2026-10-02** · **ruled 2026-10-02** · **closed 2026-12-09**

The pass-C round (readme §13, *Pass C's rulings*) wrote every ruled
behavior; these are what the rulings did not reach. The fix-fix rulings
closed all but the frame key (readme §13, *The what's-new restore and
the filter residue*):

- ~~**The body fork's ask is undrawn.**~~ — closed 2026-10-02 (fix-fix
  14): drawn as `ComposeBodyDiscard` — `Discard the words?` / `Discard
  the pictures?` over `The rest of the draft stays.`, a quiet `Discard`
  and a filled `Keep them`; the seven fork edges carry the ask, and
  `publish-words`, `cite-a-post` and `mention-someone` walk the empty
  case. A clip's ask reads `Discard the video?` / `Keep it` (item 131).
- ~~**A rotated phone's side ground.**~~ — closed 2026-10-02 (fix-fix
  15): it is a visible backdrop, and a tap on it closes the viewer (the
  three viewer sidecars).
- ~~**The play disc at the hard top.**~~ — closed 2026-10-02 (fix-fix
  16): a clip started by hand is never stolen; the hard top re-elects
  autoplay-eligible stages only (`FeedCover`, `Feed` and `ReplyEntry`
  sidecars; `MediaAttachment`'s stage law).
- ~~**The comment-scale bug notice's way out.**~~ — closed 2026-10-02
  (fix-fix 17, its grammar settled by the residue round's Q1): `Discard
  the reply` and `Discard the edit` ask first, `DiscardConfirm`'s ask,
  one grammar with the post scale (`ReplySealComment` and `CommentEdit`
  sidecars).
- ~~**A mixed unscoped search.**~~ — closed 2026-10-02 (fix-fix 18): the
  other kinds' results stand with the line under them (`ExploreUnscoped`).
- ~~**The bell on a deep screen.**~~ — closed 2026-10-02 (fix-fix 19):
  only a fresh root load lights the dot; a return by back or by the bar
  never does (`FeedUnread`).
- ~~**The frame key's wording.**~~ — closed 2026-12-09 (round 84's
  breaking change): `KEY_RULES.frame` reads "its post's or its comment's
  media", on all 100 rule entries; the keys are unchanged.

### 131 · What the what's-new restore and the filter residue left for rulings · *design* · **filed 2026-10-02** · **closed 2026-10-02**

The fix-fix lane for rulings 0 and 10–19 (readme §13, *The what's-new
restore and the filter residue*) executed them and left these for
jakob's eye:

- ~~**The back-deviations no existing word covers.**~~ — closed
  2026-10-02 (the residue round's Q2): the pill speaks each axis's
  state, never the direction; the per-axis words are drafted in
  `FeedFilter`'s docblock and copy-voice, *The filter pill's state
  words*.
- ~~**The filter "?"'s two pointers to settings.**~~ — closed 2026-10-02
  (the residue round's Q3): jakob's Reset sentence stands alone
  (copy-voice, *The "?" dialogs*).
- ~~**A clip's discard ask.**~~ — closed 2026-10-02 (the residue round's
  Q4): `Discard the video?` / `Keep it`, blessed (`ComposeBodyDiscard`).
- ~~**Ruling 17's reason disagrees with the post scale.**~~ — closed
  2026-10-02 (the residue round's Q1): the comment-scale discard asks
  first, one grammar with the post scale.
- ~~**Strings flagged for blessing.**~~ — closed 2026-10-02: jakob
  blessed all five, and ruled the head's full set reads `All kinds`
  (never `4 kinds`) — the pill, the `FeedKinds` docblock and the
  witnessed edge label follow, one named rebless (copy-voice, *The
  filter pill's state words*).

### 132 · What the kept picks' drawing left open · *design + contract* · **filed 2026-10-02** · **closed 2026-10-02**

The kept picks drawn (readme §13, *The kept picks drawn*) executed the
fix-fix round's 20–23 and left these. All closed (readme §13, *The
residue round*):

- ~~**Two edge labels still say `(disabled)`.**~~ — closed 2026-10-02:
  `Sign and publish` and `Sign comment` read without it, re-blessed at
  the kept picks' merge.
- ~~**A held press when an upload fails.**~~ — closed 2026-10-02 (the
  residue round's Q5): the held press drops; `Retry` re-gates and the
  reader presses again (`ComposeSealUploading`, `ReplySealUploading`,
  `ReplySealUploadFailed`).
- ~~**The slow line at the gate.**~~ — closed 2026-10-02 (the residue
  round's Q6): the 5s count from the press.
- ~~**The untypeable citation's summary line has no source**~~ —
  dissolved 2026-10-02 (the residue round): the MVP draws no untypeable
  citation; the contract need moves with the row to item
  133.

### 133 · The citation this app cannot type, after L1 · *design + contract* · **filed 2026-10-02** · **post-L1**

Parked by jakob on 2026-10-02 (the residue round: "in the mvp no one can
do such a thing… later we can tackle this"). In the MVP only CoGra
writes the graph — Layer 1 has no standalone API — so every citation's
target is one CoGra can type, and no board draws a citation it cannot.
Once L1 ships and records can arrive from beyond this app, three things
come back together:

- **The row.** How an edit holds a citation whose target this app cannot
  type — its name slot, its note, whether it has a × or opens anything,
  and how the acts count treats it.
- **Addressing a withdrawal by L1 identifier.** Withdrawing such a
  citation has to name its target without a typed node; the contract
  serves only `targetId` for it today (`ReferenceClaim.target` is null),
  and no summary line.
- **The beyond-this-app face.** How the reading surfaces show a target
  that lives outside CoGra.

### 134 · What the comment edit's withdrawals left for rulings · *design + contract* · **filed 2026-10-02** · **ruled 2026-10-05** · **closed 2026-12-02**

The comment edit's round (readme §13, *The comment edit's withdrawals*)
drew backlog 126 and left these for jakob's eye:

- ~~**The post's noun on the comment's sheets.**~~ — closed 2026-10-05
  (jakob, as recommended; readme §13, *The 134 and 135 residue*): the
  noun follows the opener — opened from the comment edit, `TagPad` and
  `RefPairEdit` read `Signed with the comment, as its own action.`
  (their `opener` chip).
- ~~**The comment's standing citation.**~~ — closed 2026-10-05 (jakob:
  "fine"): it stays `Sunday at the tide market — @mira`, no change.
- ~~**What neither edit draws.**~~ — closed 2026-10-05 (jakob, both as
  recommended; readme §13, *The 134 and 135 residue*): a standing
  citation whose target was removed wears `KeptPicksReview`'s
  removed-mark face at both scales, and an edit that took new pictures
  gates `Sign the edit` on their upload in the seal's grammar (the edit
  boards' `target` and `upload` chips).
- **Contract seam** (for the relay): the comment edit stages tag and
  citation withdrawals in its batch, a tag's at one record and a
  citation's at `ReferenceClaim.withdrawalCost`. Its standing citations
  take the one additive record `RefPairEdit` stages. api-spec has to
  serve both for a comment's citations as it does for a post's.

Closed by the implementation loop's census (seam 537 A, `tmp_dev/2026-12-02-census-532/census-532.md`):
`Comment.references` serves `withdrawalCost`, and both apps stage a comment's withdrawals.

### 135 · What the applicant remainder left for rulings · *design + contract* · **filed 2026-10-02** · **ruled 2026-10-05** · **closed 2026-12-02**

The applicant remainder (readme §13) executed jakob's six rulings and
left these for his eye:

- ~~**Strings flagged for blessing.**~~ — closed 2026-10-05 (jakob:
  "correct"): the vouch pad's "?" first paragraph and `Delete my
  account` are blessed.
- ~~**The post's second tap on the turned-down shell.**~~ — closed
  2026-10-05 (jakob, as recommended; readme §13, *The 134 and 135
  residue*): the menus' `Cite in a new post` and `Mention in a new post`
  cases and `ApplicantRejected`'s `New post` edge answer `Your post waits
  — it arrives when someone vouches you in.`, and the first post waits
  until someone vouches the reader in.
- ~~**The settings footnote for an applicant.**~~ — closed 2026-10-05
  (jakob: "yep"): `Nothing is deleted here. The next screen says what
  goes and what stays.` (`Settings`' reader chip).
- ~~**Where an applicant's deletion lands.**~~ — closed 2026-10-05
  (jakob: "yes"): the bare view answers on arrival with the snackbar
  `Your account is deleted.` (`DeleteAccount`'s via-4 case and sidecar).
- **The dismissal memory in the roadmap.** roadmap.md's slice-1 line
  keeps a device-local answered-bit as the dismissal memory; the
  dismissal is account state (auth.md), so the line follows when the seam
  (048) lands it.

Closed by the implementation loop's census (seam 537 A, `tmp_dev/2026-12-02-census-532/census-532.md`):
roadmap.md's line names the dismissal memory as account state, `User.vouchBackDismissed`.

### 136 · What the 134 and 135 residue left for rulings · *design + contract* · **filed 2026-10-05** · **ruled 2026-10-05** · **narrowed 2026-12-02**

The residue round (readme §13, *The 134 and 135 residue*) executed
jakob's seven rulings and left these for his eye. The design bullets are
closed (jakob 2026-10-05, "1-5 all as recommended"; the rulings digest
`2026-10-05-136-passc-rulings.md`, readme §13, *The 136 round*):

- ~~**Strings flagged for blessing.**~~ — closed 2026-10-05: the gate's
  cover noun and the removed-target citation's two spoken names are
  blessed (copy-voice, *The edit's gate is the seal's* and *A standing
  citation whose target was removed*).
- ~~**Where an edit's slow line stands.**~~ — closed 2026-10-05 (ruling
  1): under the acts footer, as `ActsFooter`'s subline, past 5s from the
  press on all five edit boards; `EditCompose`'s `signing` chip draws it.
- ~~**A failed upload on the edit's own media row.**~~ — closed
  2026-10-05 (ruling 2): the tile wears its badge with `UploadErrorLine`
  (`Retry · Remove it`) as on compose, beside the gate's fault reading
  and the disabled Sign; `Remove it` un-gates Sign. `EditCompose`'s
  `upload` chip draws it as `failed`.
- ~~**The removed-target citation's sheet.**~~ — closed 2026-10-05
  (ruling 3): `Post, Removed by its author` and `Set exact values for
  Post, Removed by its author` (`RefPairEdit`'s `target` chip).
- ~~**The comment opening of the pads.**~~ — closed 2026-10-05 (ruling
  4): no boards over `CommentEditBody`; the `opener` chip and the
  sidecars carry it.
- ~~**The chips' fixtures.**~~ — closed 2026-10-05 (ruling 5): both of
  `EditCompose`'s pictures were added in the edit (its docblock);
  `CommentEdit`'s gate reads `the picture` at a count of one (flagged);
  `EditComposeVideo`'s cover and counts stay.
- **Contract seam** (for the relay; rides seam 052): an edit's Sign
  waits for its uploads, holding the press client-side; a standing
  citation's `ReferenceClaim` has to say its target was removed and
  carry the removal mark, as a kept pick's target does.
  Narrowed 2026-12-02 by the implementation loop's census (seam 537 A,
  `tmp_dev/2026-12-02-census-532/census-532.md`): both apps hold Sign
  for the uploads. The removed target's mark needs no contract change
  (`ReferenceClaim.target` resolves to a Post or Comment carrying
  `removal`); both apps still owe selecting and drawing it.

### 13X-passc-entry-b · What the applicant and vouch sidecars left for rulings · *design + docs* · **filed 2026-10-05** · **closed 2026-10-05**

Closed 2026-10-05: jakob ruled every item (the collected rulings digest,
`2026-10-05-collected-rulings.md`), executed in readme §13, *The entry
and vouch rulings executed* — the approval pad's note and its "?" with the settings and pads round; what stays open moves to
`13X-exec-entry-vouch`.

Pass C's applicant and vouch lane (readme §13) transcribed nineteen
sidecars and filed what the boards and docs do not determine:

- **The intro.** Where Android's Back goes on a card; whether the cards
  swipe; when the server-side seen flag is set; where Skip and `Start
  reading` land when Settings re-opened the intro; and who sees the last
  card's applicant line and face (a member re-watching, a turned-down
  applicant, one taken up through an ask link).
- **The applicant shells.** What answers `Resend the link`; the key
  card's app wording; the email change's field errors (shared with
  `ChangeEmail`); `ApplicantKeyElsewhere`'s body when there is no backup;
  what confirms a first staged opinion; and the band once a member takes a
  turned-down applicant up through the ask link.
- **The waiting post.** auth.md keeps a turned-down applicant's staged
  act as a draft "never sent"; the blessed line says it arrives when
  someone vouches them in.
- **The ask link.** `VouchAsk`'s way back is the feed (§4) while its
  graph edges and its two sibling boards follow the layer law; the pad's
  drawn `Vouching is the act.` against copy-voice's `Approving is
  vouching.`; the `How vouching works` "?" has no text; a vouch kept for
  the key; a link that turns unusable before `Set`; what `Invites` says
  after `Set`; and which answer wins when an applicant or the asker opens
  an unusable link.
- **The vouch-back.** Whether the pad's coaching rides every open; whether
  the borrowed view returns when a first opinion expires; and
  `VouchBackPad`'s "?" edge label.
- **The behavior README's** stray fragment under *Where each sidecar's
  words come from*.
### 13X-passc-entry-a · What the entry behavior pass filed · *design + contract* · **filed 2026-10-05** · **closed 2026-10-05**

Closed 2026-10-05: jakob ruled every item (the collected rulings digest,
`2026-10-05-collected-rulings.md`), executed in readme §13, *The entry
and vouch rulings executed* — the labels and the empty presses with the settings and pads round; what stays open moves to
`13X-exec-entry-vouch`.

The entry lane of pass C's remainder (readme §13, *The entry behavior
pass*) wrote the 31 sidecars and left these for jakob's eye, each with
the lane's recommendation in the collected ruling brief:

- **Forms.** A form's offline words and slot (copy-voice puts the line
  in SignInError's slot; `NetworkError`'s docblock puts the fault in
  the submit's place). A non-signing commit past 5s, and whether the
  arrow and fields lock while it runs. An empty press on `SignIn`,
  `InviteEntry`, `Reset` and `YourKeyGate`. Whether a line a server
  answered (`That handle is taken.`, `That code doesn't check out.`)
  and a form-level line clear on typing or stand until the next press.
- **Labels.** The construction's six (`Continuing…`, `Sending reset
  link…`, `Setting the new password…`, `Restoring the key…`, `Showing
  my key…`, `Resending the link…`), and the two commits it cannot form
  (`I've written it down`, `I accept the risk`).
- **Contradictions.** `RestoreLength`'s line standing until the next
  press against the input-error round's live re-check; copy-voice's
  `RATE_LIMITED` line against `SignInLimited`'s drawn one; `Join`'s
  `Mira is vouching for you` against *invited, never vouched*;
  `RecoveryCodeMismatch`'s edge pressing a button that never enables;
  `YourKeyGate`'s wrong length against auth.md's one shape problem.
- **Undrawn or unruled.** The dead reset link (`RESET_TOKEN_INVALID`)
  and `ResetNew`'s refused password on its edge; a password over 128
  characters; the funnel's system Back and the web's back on the code
  screen; `SignIn` opened from the signed-in `Join` layer; the half-filled
  `Join` beyond the About detour; the platform nouns on the ceremony,
  the export and its absent twin; the ceremony's confirm with no
  snackbar; an unsupported browser reached from settings; when the
  no-backup card turns into `KeyElsewhere`'s; `Reset`'s status line at
  rest; what `VerifyExpired` says after a resend; `VerifiedApp` signed
  out; a verify link opened under another account; where
  `SignInExpired`'s "carry on" lands.
### 13X-passc-pads-system · What the pads, seals and system pass left for rulings · *design* · **filed 2026-10-05** · **closed 2026-10-05**

Closed 2026-10-05: jakob ruled every item (the collected rulings digest,
`2026-10-05-collected-rulings.md`), executed in readme §13, *The settings
and pads rulings executed*; what stays open moves to
`13X-exec-settings-pads`.

The pads, seals and system behavior pass (readme §13) transcribed
twenty-six sidecars and left these for jakob's eye, each with the lane's
recommendation in the round's report:

- **The pad's "?".** §11 and `StanceControl` replace the pad's body with
  its help in place and disable Set; the graph's pad edges open
  `HelpDialog`; `ApprovePad`'s `How vouching works` names a text
  copy-voice does not carry (audit K10.16).
- **A tap on the pad field.** The graph says drag or tap sets the pick;
  the master moves by travel only (audit K10.8). The sidecars say drag.
- **Set on an untouched pad.** The ordinary pad opens at the origin, and
  Set there signs (0, 0) (audit K10.2).
- **The walk-back's `Keep it` and its cost.** The board keeps the pad
  parked behind the dialog, the master closes it (K10.4); the cost prints
  the record count, not `severanceCost` (K10.3).
- **The stance pad's readout announcement**, which the tag and citation
  sheets make live (K10.1) and the parked pad does not say.
- **The approval pad's first line.** The board draws `Vouching is the
  act.`; copy-voice records `Approving is vouching.`
- **Retry and Try again in flight** — their label while the re-sign
  waits, and whether the ways out lock again.
- **What else a signing seal locks** — the fact rows' actions, the
  header's "?", Android's system Back.
- **When no answer becomes the fault**, and whether a seal ever retries by
  itself.
- **A form's offline fault.** `NetworkError`'s docblock puts it in the
  submit's place; copy-voice puts it in `SignInError`'s slot, the submit
  kept.
- **The unlanded citation at `N cited`** — where its line stands when the
  References row reads a count.
- **How long a refusal reading stands** on the seal once the reader goes a
  stage back or changes a fact.
- **The bug notice's way out on the other seals** — the post edit, the
  profile and picture seals, and `KeptPicksSeal`, whose Sign edge has no
  bug outcome.
- **`Why signing waits` at kept-picks scale** — its second paragraph is
  unwritten.
- **The write rule where no draft is kept** — the comment edit (whose
  sidecar says the draft is kept) and the profile seal.
- **The reply composer's failed picture** — its tile mark and line are
  undrawn (only the clip's, `ReplyVideoFailed`).
- **The failed gate on a clip** — `UploadStatusLine`'s fault reading has
  no video noun.
- **`UploadStatusLine`'s docblock** still says the sign button stays
  disabled while either reading shows.
- **How long a hold's row line stands** — `That didn't sign.`, `That
  didn't go through.`, `You can't sign right now.`
- **A hold on a kept pick's face once the key is back.**
- **An undismissed security notice** — after `Change password`, after
  leaving the feed, across a restart.
- **The not-found pages' warm arrow label.**
- **The approval's confirmation** — whether a signed approval wears the
  signed-opinion snackbar.
### 13X-passc-profile · What the profile behavior pass left for rulings · *design* · **filed 2026-10-05** · **closed 2026-10-05**

Closed 2026-10-05: jakob ruled every item (the collected rulings digest,
`2026-10-05-collected-rulings.md`), executed in readme §13, *The entry
and vouch rulings executed* — History's disc and trailing age die with the History redesign, its own lane; what stays open moves to
`13X-exec-entry-vouch`.

The profile behavior pass (readme §13) wrote what the boards and rulings
determine and left these for jakob's eye. The audit's parked items on the
same surfaces are not repeated here.

- **History's disc** (the audit's K8.14, still open). The reel round's
  record, item 33's line and the canvas annotation say history rows wear
  the cover; `History`'s docblock and the private-viewer-state round say
  the disc is the kind, never the cover. `History.md` carries no disc
  line until one reading is ruled.
- **The turned-down applicant's own profile** is undrawn. The card's
  `Waiting on @mira`, its body and the ask link's caption are false once
  the application is closed, as is the chronicle's `These wait with your
  application and arrive with you.`
- **`ProfileOtherHeld/4` reaches `VouchBackPad`**, which no held opinion
  can: any opinion on the member who vouched the reader in is the
  vouch-back.
- **`ProfileStances/3`'s label reads `They've taken`**; the board draws
  `By them`.
- **The reader's own posts tab** has no origin noun on the score's trace
  and the stream: the sweep names only `Back to the profile`, where the
  post detail's table says `Back to your profile`.
- **The profile and picture seals keep no draft**, yet the write rule's
  and the key notice's seal words promise one (`your draft is kept`,
  `Keep the draft, sign later`, `Keep the draft, restore later`).
- **Hiding a deleted account** has no snackbar: the blessed line spells
  the handle, and there is none.
- **The author's removal mark is drawn short.** Copy-voice blesses its
  second line as `The words and pictures are gone. The post's place in
  the thread, and every response, remain.`, and `Removed.md` says so;
  `RedactedContent`'s author detail renders the second sentence alone, on
  `Removed` and `LadderStates`.
- **A stale clause**: the vouch-back ceremony's record says §3 bans
  *graph* in copy; copy-voice's register ruling welcomes it, and the
  account mark says `stays on the graph`.
- **The pull-down's reach**: the opinions page and Invites are full-screen
  lists the ruled list does not name.
- **A profile reached from search** has no row in the profile's noun
  table; the post detail's has `Back to the search`.
- **History's trailing age** is unstated: Saved's is when the reader
  saved the thing, History's could be the latest seeing or the writing.

### 13X-residue136 · What the 136 round left for rulings · *design* · **filed 2026-10-05** · **closed 2026-10-05**

Closed 2026-10-05: jakob ruled all five (the collected rulings digest,
`2026-10-05-collected-rulings.md`, R1-R5), executed in readme §13, *The
settings and pads rulings executed*.

The 136 round (readme §13, *The 136 round*) drew jakob's five rulings and
left these for his eye:

- **The uploading tile's ring on an edit.** The compose media row rings
  each picture still going up; `EditCompose`'s `uploading` reading draws
  the gate line but no ring on its second tile, though the edit's row is
  the compose row (ruling 2).
- **A failed cover's words.** The video twins' row line reads `One
  picture didn't upload.`, the gate's own fault reading; whether a cover
  says itself instead is open.
- **The cover row after `Remove it`.** Unstaging a failed new cover
  leaves the cover field as it stood before the edit — the chosen cover,
  or the `Add a cover` door — but no board draws it.
- **An ungated edit's in-flight label.** The sidecars of `EditCompose`
  and `EditComposeVideo` say `Signing the edit…` past 200ms only for a
  press held at the gate, and `EditWords`' not at all; `CommentEdit`'s
  says it for every press, and the slow line now stands for every press.
- **Two stale notes.** `EditComposeVideo`'s and `CommentEditVideo`'s
  docblocks still call the cover noun flagged; it is blessed.

### 13X-k13 · What the K13 round left for rulings · *design + docs* · **filed 2026-10-05** · **closed 2026-10-05**

Closed 2026-10-05: jakob's final-brief ruling (the audit README, *The
final brief's ruling · 2026-10-05 (night)*), executed in readme §13, *The
final brief executed*. What no ruling reached carries to `13X-final`.

The K13 round (readme §13) executed the nineteen rulings and left these
for jakob's eye, each with the lane's recommendation in the round's
report:

- **The email-change code's shape.** Neither auth.md nor
  `ChangeEmailConfirm`'s fixture pins its digits or length, so auth.md
  states none; the field takes the code kind meanwhile.
- **The arrival-focus lines overlap K14.33.** The words stage and the
  reply composer open focused with the keyboard up (`TextField`'s
  contract); K14.33's ruling should say the same.
- **"Scroll with the CTA pinned" against the placement law.** K13.4's
  words pin the entry and settings pages' action; §4's placement law
  (2026-10-01) keeps a task page's action after its last field. The round
  wrote: pinned footers stay pinned while the page scrolls, a task page's
  action scrolls with it.
- **The hold's ring, as drawn** — M3's determinate circular indicator,
  40px, a 4px `primary` stroke, no track, from twelve o'clock; it starts
  at the press, so a tap shows its first fifth before the pad opens; under
  reduced motion it still fills.
- **The knob's pressed layer, as drawn** — a 40px disc in the knob's
  orange at 10 %.
- **Where the reorder's three actions stand on a `PickedSheet` row**,
  what the cover and the last row offer, the handle's keyboard role and
  the footnote's `drag to reorder`.
- **The crop's arrow-key step** — 1 % of what is unwritten; the picture is
  what moves (round 44's one crop model), and the no-pinch line went with
  the how-to line (round 44).
- **The rail's contrast**: on the brightest fixture region the
  white-with-shadow glyphs measure about 2.4:1 (`ReelRail`'s docblock) —
  under WCAG's 3:1 for controls. The look is ruled; whether to deepen the
  shadow is open.
- **The topics line at 1.5×** clips its count mid-word (`· 1 re`) on
  `Feed`.
- **The handle's autofill** is `nickname` (the ruling read "off/nickname")
  and a display name's is off.
- **`ChangeEmail` and `ApplicantEmail` re-prove a password** but neither
  sign in nor set one, so they carry no hidden username.
- **Two stacked count lines' 48px targets overlap** on the post detail;
  the later line takes the overlap.

### 13X-history · What the History redesign left for rulings · *design + contract* · **filed 2026-10-05** · **closed 2026-10-05**

Closed 2026-10-05: jakob's final-brief ruling (the audit README, *The
final brief's ruling · 2026-10-05 (night)*), executed in readme §13, *The
final brief executed*.

The History redesign (readme §13) drew the seen-list as a feed and left
these for jakob's eye, each with the lane's recommendation in its report:

- **The composition** — search bar, trigger in search's kind semantics,
  a Kinds-only sheet with no "?", and an empty board with neither
  control — is the lane's call, flagged for the canvas pass, with its
  three new strings.
- **Clearing.** Clear the whole history, and remove one thing from it.
  Either one puts the thing back into the reader's feed, since the list
  is the feed's seen filter.
- **The search.** What a query matches (Explore's names-and-titles rule,
  or more: an untitled words post has no title), and the no-match
  state, owed on the field's and `Done`'s edges as gaps.
- **When History itself sees.** Every card scrolling through History is
  fully in the viewport; whether that counts as a seeing, and whether a
  re-seeing reorders the list mid-scroll or on the next load.
- **The feed's furniture here** — the pull-down, `Back to top`, a frozen
  order per open — and day markers for "the post I saw three days ago".
- **What else stays or leaves**: a seen thing later removed, hidden
  accounts' content, sensitive content's veil.
- **The origin nouns.** The profile, the tag page, the thread and the
  score's trace carry no `Back to History` row.
- **The seen definition's other spellings.** feed-ranking.md §9.4,
  `OrderSection`'s docblock and `ExploreFilter.md` say the viewport was
  entered or passed through, not that the content was fully in it; the
  last two also call the list device-only. `CommentFeedCard`'s docblock
  still says `History` lists an untitled post by its words.


### 13X-exec-entry-vouch · What the entry and vouch execution left open · *design + contract* · **filed 2026-10-05** · **closed 2026-10-05**

Closed 2026-10-05: jakob's final-brief ruling (the audit README, *The
final brief's ruling · 2026-10-05 (night)*), executed in readme §13, *The
final brief executed*. What no ruling reached carries to `13X-final`.

The entry and vouch rulings executed (readme §13) left these for
jakob's eye:

- **The intro's swipe, post-MVP.** CoGra v1.0.0 moves the five cards by their
  buttons alone (jakob, "fine for v1"); whether they swipe is revisited
  after the MVP, never dropped.
- **System Back in the funnel** (the entry lane's F-9) is in no ruling:
  Back on a screen whose arrow is a link, on the arrowless mail
  landings, and the browser's back on the web's recovery code.
- **`ApplicantEmail`'s field errors** (wrong current password, an
  address in use, a malformed one) are undrawn, as `ChangeEmail`'s are.
- **The kept approval's card on Invites.** A vouch kept for the key waits
  on Invites as its own card; neither its place on the page nor its words
  are drawn.
- **The profile and picture seals' key-absent notice** still offers
  `Keep the draft, restore later`, though neither seal keeps a draft;
  the ruling reached the write rule's notice only.
- **The canvas title `Join · @mira vouches`** still claims the vouch the
  heading no longer does.
- **`Back to the search` on a profile** waits for Explore's person row
  (audit K14.11) to be drawn.

### 13X-exec-settings-pads · What the settings and pads execution left open · *design + contract* · **filed 2026-10-05** · **closed 2026-10-05**

Closed 2026-10-05: jakob's final-brief ruling (the audit README, *The
final brief's ruling · 2026-10-05 (night)*), executed in readme §13, *The
final brief executed*. What no ruling reached carries to `13X-final`.

The settings and pads rulings executed (readme §13) left these for
jakob's eye:

- **The handle dialog's in-flight word.** `Changing handle…` was
  `Change handle`'s; with the dialog in front, the change is sent from
  `Change it`, and no ruling says which control carries the wait.
- **A malformed handle and the dialog.** Whether a handle that breaks the
  field's rules asks first at all, and the line it reads (the settings
  pass proposed `Join`'s); the collected digest does not carry it.
- **The seal pads' "?".** `ComposePad`'s and `ReplyPad`'s "?" still open
  their named dialogs (`ReplyPadHelp` is a drawn board); the in-place
  ruling reached the stance pad's master only.
- **`Sending the confirmation link…`** — the deletion request's in-flight
  word follows the construction but is not in the confirmed set.
- **The undrawn readings.** The bug notice's `Not now` at the kept picks',
  profile and picture scales, and the wrong-account landing of the email
  change's link, stand in the graph, the sidecars and copy-voice only.
- **Contract seam** (for the relay): the explicit walk-back's cost is
  `severanceCost`, the pick route's one record; a second deletion request
  supersedes the first; the handle's taken answer now arrives after the
  dialog's `Change it`.

### 13X-final · What the final brief's round left open · *design + contract* · **filed 2026-10-05** · **closed 2026-10-05**

Closed 2026-10-05: jakob's last ruling of the fabric (the audit README,
*The fabric's last ruling · 2026-10-05 (night)*) blessed every string and
adopted every recommendation, executed in readme §13, *The close bite*.
What it left waits in `13X-close-bite`.

The final brief executed (readme §13) closed `13X-k13`, `13X-history`,
`13X-exec-entry-vouch` and `13X-exec-settings-pads`. What no ruling
reached, and what the round itself found, waits here for jakob's eye,
each with the lane's recommendation in the round's report:

- **Strings to bless.** History's day dividers (`Today`, `Yesterday`,
  the dateline's date) — a second exception to *Ages*' no-"today" law,
  written as jakob's; `HistoryNone`'s two first sentences and `Show
  everything`; the waiting commits' eleven reasons (copy-voice, *Commits
  that wait*); the reorder handle's names `Reorder the cover` and
  `Reorder picture 2`. Still flagged from the settings round and in no
  blessing list: the post edit's bug way out `Discard the edit`, and the
  profile and picture seals' `Not now`.
- **An address in use at the email change's request.** The brief listed
  it among `ChangeEmail`'s field errors; auth.md keeps
  `requestEmailChange` silent so no enumeration channel opens, so it is
  not drawn there, and `ChangeEmailConfirm` answers it once the account
  is proved. Where an applicant (`ApplicantEmail`, no code) learns the
  new address is taken is unwritten.
- **The rail's rendered edge.** With the deepened shadow the rail clears
  3:1 at the shadow's core on the brightest fixture, but not at the
  glyph's rendered edge (median 2.4:1; `ReelRail`'s docblock has the
  numbers).
- **The error boards' empty fields.** `SignInError`, `JoinErrors`,
  `SettingsBackupError` and their kin draw a pressed form with its fields
  empty under a live commit, which now reads against the waiting commits.
- **The handle dialog's locked ways out** against the B2 ruling, which
  locks ways out only for `Create account` and `Restore the key`.
- **The kept approval's row**: its tap while the key is away (drawn as
  the key notice, a kept pick's grammar) and what its close drops.
- **Carried, never ruled**: the composers' arrival focus against K14.33;
  "pinned" against the placement law (§4 writes the reading); the crop's
  arrow-key step and the web's pinch line on a device with no pinch; the
  handle's `nickname` and a display name's `off` autofill; the profile
  and picture seals' key-absent notice still offering `Keep the draft,
  restore later`; the bug notice's `Not now` at three scales and the
  email link's wrong-account landing, written but undrawn.
- **Notes, not questions**: the intro's swipe is revisited after the MVP
  (jakob, "fine for v1"); `Back to the search` waits for Explore's person
  row (K14.11).
- **Contract seam** (for the relay): History orders by `firstSeenAt`
  alone and needs a kinds filter and a query argument; the shared search
  rule matches an untitled post by its first words, which api-spec's
  index does not yet carry; the walk-back's cost is `severanceCost`, a
  second deletion request supersedes the first, and the handle's taken
  answer arrives after the dialog's `Change it`.

### 13X-close-bite · What the close bite left open · *design* · **filed 2026-10-05** · **narrowed 2026-11-12**

The close bite (readme §13) executed the fabric's last ruling and left
these for jakob's eye, each with the lane's recommendation in its report:

- ~~**One string to bless**~~ — closed 2026-11-12 (round 44): the crops'
  no-pinch line went with the how-to line in jakob's removable-text pass.
- **The arrow step's base.** The crops move the picture 1 % a press and
  10 % with Shift (round 44: the frame is fixed, so it is never a window
  that moves); whether the 1 % is of the frame along the pressed axis or of
  the picture is unwritten.
- **The applicant's taken-address landing** reads `That address is taken
  now` over the `EMAIL_IN_USE` line; its way on is unwritten, and the
  member's landing goes `Back to settings`.
- **Three tag-round strings** — `Un-tag`, `Withdrawn: #coastroad`, `Tags
  withdrawn` — stand in copy-voice as still unblessed, while the next
  section counts them among its blessed lines.
- **The moderation variant's name**, `Removed by the network`, is still
  proposed and unblessed in `ActorChip`'s docblock; copy-voice says
  neither.
- **The check wave's filed questions live in dev-state** —
  `cogra/tmp_dev/2026-09-24-mvp-audit/2026-10-06-check-round/`
  `check-wave-filed-questions.md` is the accumulator of the wave's
  open micro-contracts (~20, none MVP-blocking); readme §13's check-
  wave record points at no in-repo list, this item is that pointer
  (jakob 2026-10-06).

### 137 · The pre-release fixture pass · *design* · **filed 2026-10-06** · **jakob's own, before the MVP releases**

Ruled by jakob on 2026-10-06: the boards' demo and fixture content stays
placeholder until this pass, and the pass is jakob's own. Before the MVP
releases he replaces the onboarding's posts and images with his own
words and pictures, and changes ALL example posts, names, handles and
mails across the tree. No lane redraws a fixture ahead of it.

- **Folded in: PR #96's fixture flag.** The email change's applied
  landing (`ChangeEmailLinked`, `applied`) was blessed naming
  `mia@rivera.photo`; the board keeps its established fixture pair,
  `sol@solferreira.art` → `sol@ferreira.studio`, and reads `The change
  it belonged to already happened. Your email is now
  sol@ferreira.studio.` The words are blessed; the address settles in
  this pass.

### 13X-exec-night · What the night-rulings execution left open · *design + contract* · **filed 2026-10-06** · **narrowed 2026-11-23**

The night rulings executed (readme §13) left these for jakob's eye:

- **The borrowed stance's words — RULED same day.** The guest
  anchor's accessible name reads the viewpoint's handle,
  `@genesismod's stance on this post`, never `Your opinion` (jakob
  2026-10-06; stance-control, *A guest's view*). The printed words
  beside the hollow face on `ProfileOther` and `TagPage` name the
  viewpoint for a guest (the vantage law, 2026-10-13; their overflow
  fallback is item 139's). The at-rest spoken string — CLOSED by
  round 63 (jakob 2026-11-23, point 8 (a)): `@genesismod's opinion on
  this post`, on the wide anchor and the narrow ones.
- **The applicant's anchor — RULED same day.** Only a nobody borrows
  stances: an applicant's faces are their own, hollow where they hold
  none (jakob 2026-10-06; stance-control, *Only a nobody borrows
  stances*; the ApplicantFeed line is written).
- **No board draws a borrowed stance** — CLOSED by round 63 (jakob
  2026-11-23, point 7 "build it"): `TagPage` and `ProfileOther` at
  `reader` = `guest` and `FeedBare` draw the view holding one opinion,
  read-only, the member's held fixture, and the hollow face on the rest.
- **An untitled media post on a comment's head row.** The head row
  draws a title over its author; for a media post the stand-in
  `Pictures by @ada` already names the author, and no board draws it.
- **One picture.** The blessed stand-ins are `Pictures by @ada` and `A
  video by @ada`; whether a single-picture post reads `Pictures` is
  unwritten.
- **The Saved key's edges.** A first line is uncapped, so its slug
  is too; and the `entry` rule, unlike `recent`'s, does not drop a
  leading or trailing `-`, which the key grammar refuses.
- **The comment clip's custom action.** The mute action is written on
  the post card's frame (`FeedCover`); the comment card's frame
  (`FeedCommentShapes`) carries the same disc and no line yet.

### 138 · The `success` role is generated and spent nowhere · *system* · **filed 2026-10-06** · **retire or re-purpose** · **ruled 2026-12-03** · **closed 2026-12-09**

Filed by the docs adoption (jakob 2026-10-06, item 7b; the adoption
audit, seam 073, its item 5). The one spend the role ever had — a
completed action's line turned `success` — went with the snackbar
ruling (readme §3, *A completed action is confirmed by a snackbar*; the
audit answers, 2026-09-09), and the docs passage that still named it dies with
the pointer. What is left is a role with no consumer: `scheme.json`
generates it, the AA check passes it, `semantic.css` aliases it as
`--text-landed`, and no component, board or guideline spends it — nor
does either client (`Theme.kt` and `globals.css` define it, nothing reads
it).

- **The question for jakob:** retire the role (the generator, the
  scheme, both clients' theme slots and the alias go together), or
  re-purpose it — name its one spend site, held to readme §10's rule that
  colour never carries a meaning alone. Either way it is a palette
  change, so a decision rather than a tweak (readme §11).
- **Until ruled,** the role stays generated and unspent; no lane spends
  it to give it a home.
Ruled by jakob 2026-12-03, question 35 (as recommended): retire it, in round 84's one breaking change.
Closed by round 84: the generator, `scheme.json`, both clients' themes, `colors.css`, the `--text-landed` alias, `tokens.json` and the guideline card (now `Error`) carry no `success` role.

### 139 · What round 9's vantage law and face anchor left for jakob · *design + contract* · **filed 2026-10-13** · **narrowed 2026-10-14**

Round 9 (readme §13) wrote the vantage law and moved the vouch card's
act onto the stance face. These are the drawing-level calls it could not
make alone:

- ~~**The wide anchor's fallback.**~~ Ruled 2026-10-14 (PR-78): the
  handle ellipsizes before `'s opinion`, `@genesismo…'s opinion`; the
  accessible name keeps the full handle. A guest's wide anchor names the
  viewpoint, `@genesismod's opinion`. On a profile it leaves its words
  about 134px and that string measures 150px, so the flagged `Their
  opinion` fallback already fires for the illustrative handle — and on a
  profile, *their* can read as the profile owner's. Alternatives: the
  handle ellipsized before `'s opinion`, or the face alone with no
  words, as the card anchor rests. The tag page leaves about 254px and
  fits handles to roughly twenty characters.
- ~~**The filter's topic door under a borrowed view.**~~ Moot 2026-12-16:
  the feed filter's tag section is retired with its `All your tags`
  door (round 88, jakob 2026-12-16; its return is item 403). The topic
  chips became the vantage's topics, but `All your tags` opened the
  reader's own list, and no page lists another account's topics.
- **Search and History under an applicant's borrowed view.** An
  applicant searches "as a member" (readme *Search, settled*); whether
  that rank is the vantage's is unwritten. If it is, `ExploreFilter`'s
  and `HistoryFilter`'s `Ranked` line re-voices by the same law.
- **A handle with no break in it.** `@` plus thirty wide letters runs
  381px at the People row's size and 326px at the band's, past both
  lines' room on a 390px screen (about 269px and 310px). Ordinary
  handles fit: a thirty-character handle of ordinary letters runs
  224px in the row, the word `people` wrapping under it. The
  proposal is `overflow-wrap: anywhere` on every line that prints a
  handle, as `ProfileHeader`'s name already wears.
- **The kept vouch-back on the face.** Ruling 43(a) keeps the card
  reading as if nothing were kept, so its face stays hollow; elsewhere
  an anchor shows a kept pick with `Waiting for your key` under it.
  Keep 43(a), or let the card's face show the kept pick as every other
  anchor does.
- ~~**The hollow face on olive.**~~ Ruled 2026-10-14: the card's empty
  face is the line face (`sentiment_neutral`) in the card's ink, the
  over-media precedent (stance-control, `lineFaceInk`). The card's act is the master's resting
  face, grey at the resting opacity, and on `--tertiary-container` it
  reads faint. The master is unchanged; a card-local treatment would be
  a new anchor variant.
- **Which guest viewpoint off the feed.** stance-control's *A guest's
  view* says an invite link changes nothing and the viewpoint is
  genesis's; §13 has an invite-link visitor browse the issuer's feed,
  and an off-feed score looks its thing up in the feed's last fetch.
  Whose read a guest's tag page or profile shows is two readings until
  ruled.

### 140 · What the own-stance round left for jakob · *design + contract* · **filed 2026-10-16** · **narrowed 2026-10-16**

Round 13 (readme §13) drew jakob's own-stance rulings: the full pad on
one's own post, the post edits' opinion row inert at (0, 0), and the
own-post anchor as the ordinary pad. These are the calls it could not
make alone:

- ~~**The compose default pair.**~~ Ruled 2026-10-16 (PR-101, round
  15): the census pins `p_i` at 1; the one axis starts at +0.10.
- **An edit whose only change is the opinion.** Moving the edit's pick
  off (0, 0) and changing nothing else: does that fill the batch — a new
  version identical in content, marked `Edited` — or does an
  opinion-only change belong to the post's own anchor, the edit's
  `Sign the edit` staying disabled? `EditComposeUnchanged`'s gate reads
  the batch, so the answer decides what it counts. (Impl's server signs
  and versions an opinion-only edit, built and standing — seam 230; the
  design draws the same. Awaiting jakob's word only.)
- ~~**`Walk it back` on the edit's pad.**~~ Ruled 2026-10-16 (round 15,
  item 142): `Walk it all back` is a row on the edit's pad that parks
  the pick, greyed while the backing nets `0.00`; no dialog.
- **The acts card's reading of a moved pick.** The pick rides the
  `Edit` row's record and adds no row (`EditActs`). Proposed: once the
  pick moves, the `Edit` row reads the post's name over the backing
  after, the seal's References row's shape, and the name alone when it
  does not.
- **The comment edit.** A comment's revision is an ordinary-role Review,
  its A-leg to the same parent, so the pair a comment edit carries is
  the stance toward what the comment answers — the reply pad's
  territory, not an own-stance. `CommentEdit` and `CommentEditVideo`
  draw no opinion row until that is ruled.
- ~~**The compose pad at an inert pick.**~~ Closed by round 15: the one
  axis has one zero, and Set there opens `Start it unreachable?`.
- **The own-post feed law and the docs.** "Your own posts always show
  in your own feed" stands in the design as a feed law; feed-ranking.md
  has no such rule, and a viewer-rooted walk over a severed own-post
  bundle reaches nothing. The docs need the rule, or the design drops it.
- ~~**`VALENCE_SIX` and `nearestValenceAnchor`.**~~ Live again (round
  15): the one-axis pads and rows read through them.
- ~~**The pad help's draft.**~~ Superseded by round 15's draft (item
  142).

### 141 · What the search-law round left for jakob · *design + contract* · **filed 2026-10-16** · **narrowed 2026-11-11**

Round 14 (readme §13) drew the unified search law and the sectioned
results, people first, capped at three. These are the calls it could
not make alone:

- **Does the cap reach Saved and History?** Drawn yes, as recommended:
  one law for every sectioned surface (`SavedSearch`, `HistorySearch`).
  Carving them out returns them to an uncapped people section, which is
  what the web client serves today. If the cap stays, the server may
  need a per-section `first` (seam 224).
  - **Ruled yes** (jakob 2026-11-11): three per section before `See all …`
    on every sectioned surface; the boards' notes say it as the rule
    (round 31).
- **Saved's own people-only narrowing.** Saved has no kind filter, so
  `See all profiles` there opens a state of Saved's own — the query kept,
  the people alone. It is described in `SavedSearch.md`, not drawn, and
  nothing on it says how to get back to the sections short of editing
  the query. Draw it, or give Saved the kind filter it was ruled
  without.
- **The way back from the door.** On Explore, Back clears the whole
  search (`Explore.md`), and on History the filter's Reset undoes the
  narrowing. Whether Back after `See all profiles` first returns to the
  sections is unruled.
- **The section copy.** `Profiles` (the caption) and `See all profiles` (the
  door, jakob's own words in the ruling) are drawn. copy-voice refuses
  `See all` for the trace's in-place expand row; the door opens a
  narrowing rather than unfolding rows, which is why it stands here.
  The content after the people takes no caption. Confirm the words,
  and whether the content wants a caption (`Posts`, per kind, or none).
- **Where the door stands.** Drawn as a text button on its own line
  under the third person. The other common place is the trailing end of
  the `People` caption's line.
- **The topics section.** A bare `#prefix` lists the matching tags
  first (Explore, History). Whether that section takes a caption and the
  same cap is unruled and undrawn.
- **History's day dividers under a query.** Sections split the
  first-seen column in two; `HistorySearch` draws no dividers. Dividers
  in the content section only, in both, or none under a query.
- **The people section under Newest.** Its order under the search's
  Newest order (a person carries no age) is unruled; the law says "the
  first three by the search's order".
- **`@handle text` and profiles.** The law speaks to bare cues; the
  standing line "a query scoped by @handle with text after it returns
  no profile row" is kept. Confirm.
- **Plain text and comments.** Plain text now matches an author's
  display name and handle; a comment result still appears only under
  `@` or `#` (`ExploreUnscoped`). Confirm plain text never lists a
  comment by its author's name.
- **The Searching help text.** copy-voice's "Start with @handle to
  search one person's work" no longer says what `@` does. DRAFT —
  AWAITING JAKOB'S WORD: "Search reads names, handles and titles, never
  bodies. Start with @ to find people by their handle — what they made
  follows them. Start with # to find tags and what carries them." The
  blessed text stands until he rules.

### 142 · What the census revert left for jakob · *design + contract + docs* · **filed 2026-10-16** · **narrowed 2026-10-16**

Round 15 (readme §13) drew PR-101: the authoring pad one axis again
(`AttachmentPad`), the face stance an Opinion of its own. jakob ruled
all eight of its questions on 2026-10-16 — the pick is the edge (no set
semantics, so nothing is out of reach), `Walk it all back` as a greyable
row instead of the edit's dialog, `Your backing` for the authoring row,
🤔 at exactly `0.00` (jakob 2026-10-20), the face's help text blessed, the docs given the
edit's pick, and the scope below. The record is the round's readme
section. What is left is banked, not open:

- **Message edits** — a message's backing on edit, and the pad over the
  chat sheet, wait for the chat round.
- **Comment edits** — a comment's revision carries its Review pair
  toward the parent, so they stay `(0, 0)`, fixed, and the reply pad
  keeps both numbers. Adjusting that pair would be a feature of its
  own, not this one.
- **Item listings** — the backing row and pad come with the first
  listing surface.
- **Drafts still at jakob's review** — copy-voice's *The unreachable
  start* body, and the backing pad's cap line and its spoken `No side
  taken` (round 18's word).

### 143 · The applicant-acting package · *design + contract* · **banked 2026-10-16** · **post-MVP**

jakob's ruling (RULINGS PR-103; seams 234 and 235): applicant acting is
post-MVP whole. Round 16 (readme §13, *Round 16, the applicant-acting
cut*) drew the MVP truth and banked the package here; the boards as
they stood are in git history, the tree before the round's first commit.
What the package holds, for the day it is re-opened — by ruling, never
by default:

- **The once-each staged acts** — one post, one Opinion and one Affinity
  carried with the application, visible to their author alone in their
  own chronicle (`Still settling` rows and the closing line), signed in
  the landing's automatic batch; on the turned-down shell, a post waiting
  on the device until someone vouches the reader in.
- **The staged-act snackbar family** — `Your post / opinion / topic waits
  with your application — it arrives with you.` and the turned-down
  shell's `… waits — it arrives when someone vouches you in.`, all
  blessed, and the first-tap pad bloom and press-and-hold staging they
  answered.
- **The seal's applicant branches** — `ComposeSeal`'s two applicant exits
  and the three seals' `Sign and publish` landing on `ApplicantWaiting`,
  with the `post-while-an-applicant` flow walking the wizard to them.
- **The wizard-with-media waiting variant** — `ApplicantWaiting` drawn
  as the seal's exit, its snackbar the staged post's line.
- **Applicant uploads and their serving** (PR-103 (a) and (b)) — media in
  a staged post, and the author-only route serving it; the accepted shape
  for that day is the authenticated API streaming route (seam 234), not
  presigned links.
- **The words that described it** — About's `Getting in, and being let
  in` once-each paragraph, and `ProfileApplicant`'s `What you post now
  arrives with you.`

### 144 · The `AttachmentPad` master does not yet snap on release · *system* · **filed 2026-10-16** · **closed 2026-10-28**

Closed 2026-10-28 (round 20, seam 245's ask 22): the master now builds
both. `attachmentFrom` holds the zero detent — the pick reads exactly
`0.00` while the knob's centre would stand within `ATTACHMENT_DETENT_PX`,
the knob's own 10px radius, of the hairline — and release, or a
cancelled pointer, hands `onChange` the last pick parked on its nearest
hundredth (`snapAttachment`). The square stays continuous.

Round 17 ruled (jakob 2026-10-16) that the one-axis backing pads park
their pick on hundredths at release — the board line on `ComposePad` and
`EditPad`: "the pick parks on a hundredth: the knob follows the drag
wherever the finger is, and release lands the pick on the nearest
hundredth". The docs state it (`StancePad.prompt.md`, `stance-control.md`),
and the clients build it from the seam, but the master itself —
`components/stance/StancePad.jsx`'s `AttachmentPad` — does not implement
it yet: it reports the continuous value and has no release hook. Snapping
the master would serve as the conformance reference. The two-axis
square's value stays continuous. Round 18 (jakob 2026-10-20) added the
strip's "no side yet" detent at the zero hairline to the same docs and
boards, and the master does not hold there yet either — one gap, one
fix.

### 145 · `CARRIED_MEDIA_UNPUBLISHED` has no words yet · *design + contract* · **deferred 2026-10-20** · **post-MVP**

The contract's carried-write gate (api-spec, `submitProposals`;
data-model, the carried batch's sign gate) refuses a released carried
write whose media has not reached the live store as
`CARRIED_MEDIA_UNPUBLISHED` — retryable, nothing recorded. Only an
applicant's staged acts are carried, and applicant acting is post-MVP
whole (143), so no MVP surface can meet the refusal. jakob deferred its
copy (2026-10-20, round 18): *Faults by code* gains its vehicle and
sentence when 143 is re-opened, drafted then against the boards that
carry staged media — not invented now.

### 146 · Sweep the "?" texts and helper lines for the expected · *design* · **filed 2026-10-20** · **closed 2026-12-29**

jakob's hard rule (2026-10-20, copy-voice's *Explain only what is new*):
a "?" text or a helper line explains new, novel, un-learned behavior,
never what is common, obvious or expected. Round 18 cut one such clause
from the picture's "?", and jakob: "this is probably not the only place
where we have this". Sweep every "?" dialog text (*The "?" dialogs*), the
pads' help lines and every helper, caption and note line on the boards;
list each sentence that tells a reader what they already expect, with a
proposed cut, for jakob to rule. It rides his flagged pass that removes
words from crowded screens.
Closed 2026-12-29: every board on the four canvases was read in every setting, jakob ruled the digest on
2026-11-11 and 2026-11-12, and rounds 42 to 44 executed it (readme §13, *Round 42, the removable text goes*);
its leftovers 192, 193 and 194 are closed.

### 147 · Type sites that set part of a role · *system* · **filed 2026-10-28** · **closed 2026-11-10**

Closed 2026-11-10 (round 28, seam 254 items 5–8; jakob "as rec" and "yes"):
every site below, and every further one a sweep of `components/**` and the
canonical board sources found — 348 in all — sets its role whole, size,
leading, tracking and weight from the role's four tokens. Twenty sites that
set one part to something else on purpose (a face's `lineHeight: 1`, the
recovery code's mono tracking, a weight of 600 or 700) keep that part and take
the rest. Measured headless on the built boards, Figtree loaded (readme §13,
round 28).

Round 20 (seam 245, asks 6 and 7) set the whole type role — size,
leading, tracking, weight — on the sites the asks named: the `More`
openers, `EmptyState`, `LoadingState`, `RedactedContent`, `ActorChip`'s
name and `ContentRow`'s rungs. Its sweep found the same defect at sites
no ask named, left as they were so the round stayed inside its asks. Each
sets one part of its role and inherits the rest, so a client conforming
to the master measures off the token:

- **Tracking inherited, not the role's**: `CommentCard`'s `View N
  replies`, `PendingMarker`'s `Signing…` (and the marker's other lines),
  `StanceControl`'s help lines, `StanceRow`'s name and handle, `FactRow`'s
  type.
- **`label-medium` set without its line height**: `MediaThumb`,
  `MediaAttachment`, `ReelCaption`, `ReelRail`, `BottomNav`,
  `StanceAlternates` (the swap), `PayoutAddress`, `WalletBalance`,
  `SensitiveVeil` (the veil's label, line 159), `MonogramAvatar`
  (`ActorChip.jsx`).

The fix is round 20's: each site sets its role whole, measured headless
on the built boards with Figtree loaded, and the boards' geometry diffed
before and after.

- **Closed in round 27** (seam 252, item 12; found by android): ~~`ProfileHeader`'s
  figures — the label set label-small without its tracking, the value
  title-medium without its tracking~~. Both now set the role whole.
- **Closed in round 32** (seam 267, found by impl): six sites that choose
  their size by a condition (`fontSize: c ? "var(--text-a)" :
  "var(--text-b)"`), a pattern the round-28 sweep did not match — `PostCard`'s
  title and body, `NodeMark`'s letter, `MonogramAvatar`'s numeric branch and
  the two conditional faces (`StanceControl`, `StanceReadout`). Each now
  sets every part under the same condition; the faces keep their emoji
  leading (`1`, `1.2`).

### 148 · Does a words comment's edit take a video? · *design* · **filed 2026-10-29** · **closed 2026-11-10**

Round 25 (seam 248, VIDEO_AT_EDIT). A words post's edit takes a clip
through the cover step (`EditWords.md`), and the interim refusal is
staged until that step ships (staged-surfaces, *Waiting on a slice*). The
comment edit is silent: `CommentEdit` draws a comment holding a picture,
its add row `+ Add pictures · 1 of 4`, and no board or line says what a
words comment's edit offers. Two readings, for jakob: (a) the family's —
the edit's add row reads `+ Add pictures or a video`, as the reply's
composer does, and a picked clip arrives as `CommentEditVideo` with its
cover row; (b) a comment's edit adds pictures only, its row reading `+ Add
pictures`, and a clip is refused by a rule of its own. Until ruled, the
comment edit says the staged line, `A video can't join an edit yet — post
it on its own.`

- **Ruled (a)** (jakob 2026-11-10: "all comments can hold
  words/images/one video. there is no specific 'text-comment'"), built in
  round 29 as law: `CommentEdit.md` and its docblock, the staged-surfaces
  row. Drawn in round 30 (jakob 2026-11-11, "draw it"): `CommentEdit`'s
  `body` chip at `words`, the media block reduced to its add row.
- **The comment's staged line retired** (round 44, seam 295): the web takes
  the clip; `CommentEditVideo`'s `clip` setting draws a clip picked in the
  edit. The post's edit keeps the staged refusal.

### 149 · What round 27's registrations left undrawn · *system* · **filed 2026-10-29** · **narrowed 2026-11-11**

Round 27 (seam 252, items 1 and 5) registered what the asks named and
stopped there. Two families stay unregistered until a board draws them:

- **A kept pick on the other cards**: the stance control's `pending` line
  stands on post and comment cards (`PickCopies`); `ProfileFeedCard`,
  `TagFeedCard`, the profile's own anchor (`profile.identity.actionRow`),
  the stream's rail and the tag page pass no pick through yet. The fix is
  `CommentCard`'s: an additive pass-through, then the host's `pick` chip.
- **A host card's own sheets off the feed**: by the round's law a card's ⋮
  and the sheets its rows open are drawn over their host and take its prefix
  — the menu `<prefix>.menuSheet`, the license `<prefix>.licenseSheet`, the
  report `<prefix>.reportSheet`, the removal `<prefix>.dialog` — and only the
  feed's are drawn (`FeedPostMenu`, `FeedPostMenuOwn`, `FeedPostLicense`,
  `FeedReportConfirm`, `FeedRemoveConfirm`). Undrawn, each its own board when
  drawn:
  - **History's card menus** — a post card's and a comment card's ⋮:
    `history.menuSheet` and the sheets beneath it under `history`.
  - **Saved's card menus** — a post card's and a comment card's ⋮:
    `saved.menuSheet` and the sheets beneath it under `saved`.
  - **The profile's posts view** — a post card's ⋮: `profile.menuSheet`,
    told apart from the profile's own menu by board, as `postDetail.menuSheet`
    serves the post's and the comment's menus.
  - **The profile's comments view** — the comment card's own ⋮ (round 28,
    seam 254 A3, held undrawn by jakob 2026-11-10): `profile.menuSheet` on
    its own board, as the posts view's.

The second family is closed by round 36 (jakob 2026-11-11, H1–H7): one menu
board per place a card's menu is raised — History's four, Saved's two, the
profile views' four, the tag page's and the profile card's on the feed —
`history.menuSheet`, `saved.menuSheet`, `tagPage.menuSheet`, `profile.menuSheet`
and `feed.menuSheet`. The sheets beneath are drawn once and not per host
(backlog 161). The first family, a kept pick on the other cards, stays open.

### 150 · Re-key the registry's topic paths to tags · *system* · **filed 2026-11-11** · **closed 2026-12-09**

Round 30 (jakob 2026-11-11, Q4: "tags everywhere") took *topic* off every
label; the registry is append-only, so the paths that carry the word stay
until a re-key round agreed with the implementation side renames them:
`explore.topics` (with `.chevron`, `.disc`, `.second`, `.title`), the four
kind chips `…kinds.topicsChip` (explore, feed, history and settings filter
sheets), `feed.filterSheet.topic` (with `.allTopics`, `.hint`, `.label`,
`.tag`), the `yourTopics` prefix whole (`header`, `empty`, `heldTopic`,
`redactedTopic` and their parts), and `explore.seam`'s `topics` key. The
key rules naming *Your topics* (`heldTopic`, `redactedTopic` in
`node-paths.mjs`) move with them. `about.topic` is a help dialog's subject
and keeps its word.
Closed by round 84 (seam 611): `explore.yourTagsDoor`, `…kinds.tagsChip`, `feed.filterSheet.tags` (`.allTags`),
the `yourTags` prefix (`heldTag`, `redactedTag`), `explore.seam`'s key `tags`; 48 board-paths, both clients follow.

### 151 · The pickers' states, one at a time · *system* · **filed 2026-11-11** · **closed 2026-11-11**

Round 31 (seam 254 item 14). The pickers' `state` chips (`TagPicker`:
`picking`, `cap`, `fault`, `none`, `seven`; `ReferencePicker` the same with
`filter`) draw every copy at once on a board opened outside the canvas: a
`{{hole}}` the canvas substitutes stays literal, so `display:` is dropped
and each copy shows. The tree's other multi-state families stand one board
per state under one prefix (`TagPickerTyping`, `TagPickerRefused`; round
28's `signIn` states), but the chips' paths are registered on the two
boards and append-only, so splitting them keeps the chips and adds the
boards beside them. Three ways, for jakob and the implementation side:
(a) a board per state beside the chip (`TagPickerCap`, `TagPickerSeven`,
`TagPickerNone`, `TagPickerFault`, and the citation picker's five), each
with its markers and edges; (b) the shell writes each board's default
values in place of its holes for a board opened outside the canvas, so
every chip board in the tree measures at its default (a build change,
every chip board's standalone geometry moves); (c) the harness evaluates
the board's own `VALS` for a chosen value. The sheet `Show all` raises is
drawn (`TagPickerShowAll`, `ReferencePickerShowAll`). Closed by round 34:
impl took (c) (seam 270) — its harness evaluates a board's `VALS` for the
chip values asked for and renders one setting at a time, so no per-state
board is built. Its one condition is the rule for every board (readme §13,
*Canvas pages and flows*'s registry law): `renderVals()` reads only
`this.props`.

### 152 · The disc's letter: which role at 32px, which weight · *design* · **filed 2026-11-11** · **closed 2026-11-11**

Round 32 (seam 267, ask 3). `MonogramAvatar` takes its letter's role by
size: the named `md` disc (32px) is `label-medium`, a numeric 32 (`QuotedRow`,
the only one) `label-large`, so one size draws two roles. Boards that draw
the numeric 32: `DiscardConfirm`, `FeedEntry`, `FeedEntryKinds`,
`FeedEntryMoved`, `RankHop`, `RankPath`, `RankRecords`, `ReplyCompose`,
`ReplyComposeComment`, `ReplyMediaErrors`, `ReplyPictures`,
`ReplyPicturesWeb`, `ReplyVideo`, `ReplyVideoFailed`, `VouchedIn`. And the
disc's own style sets `fontWeight: 500` after its role, so every branch's
role weight is overridden: the 56px-and-up and `lg` discs take
`headline-small`, weight 400, and draw 500. For jakob: which role a 32px
disc takes, and whether the large discs' 500 is the disc's own weight (kept,
named) or the role's 400.

Closed by round 35 (jakob 2026-11-11: T12 "as rec"; round 32 "all fine"):
every 32px disc takes `label-medium`, the numeric 32 included, and the 500 is
the disc's own weight at every size, named in `MonogramAvatar`'s note.

### 153 · One author's two cards share a key · *system* · **filed 2026-11-11** · **closed 2026-11-11**

Android's collision report (G4, seam 263): list cards were keyed by their
author's handle, so one person's two cards on one list took one key. Closed
by round 33 (jakob 2026-11-11, "12. as rec"; seam 264): what has an id on the
wire is keyed by that id — post, comment, profile and tag cards, and the
person rows (`invites.application`, `profileStances.list.row`,
`settings.hiddenSheet.list.account`, `postDetail.opinionsSheet.opinion`), by
the lowercase UUID the wire carries; everything inside a card follows its
key. No path moved.

### 154 · The redacted twins' rules still explain themselves by the handle · *system* · **filed 2026-11-11** · **narrowed 2026-12-02** · **closed 2026-12-09**

Round 33. `redactedAccount`, `redactedApplication`, `redactedRow` and
`redactedOpinion` key by the deleted person's actor id, and each rule ends
"where … has no handle left to key by" — written when the live twin keyed by
handle. The live rows now key by the person's id too, so the clause explains
a difference that is gone, and the rules call the same id "actor id" where
the live rows' say "id". A rule is reworded only in a named breaking change
(readme's registry law): for jakob and impl, whether to reword the four in
the next one, and whether "actor id" and the person's id are one wire field
(both clients mint the live rows from `User.id`, seam 263).

Narrowed 2026-12-02 by the implementation loop's census (seam 537 A,
`tmp_dev/2026-12-02-census-532/census-532.md`): seam 274 answers that they are one wire field, and no
client change follows a reword. What stays is the reword itself, design's, in the next named breaking
change of the registry (with item 130's frame key).
Closed by round 84: `redactedAccount`, `redactedRow` and `redactedOpinion` read "the deleted account's (holder's) id, the
lowercase UUID the wire carries", as `redactedPerson`; `redactedApplication` left with its row (item 363).

### 155 · After Close: where a seal's, an edit's and the handle change's act shows · *design* · **filed 2026-11-11** · **closed 2026-11-11**

Round 34 (jakob 2026-11-11: once someone submits there is no cancel; Close
only leaves). The pads and the stance dialogs had a drawn place for the act
after Close — the target's row (`RowSigning`, `PadFailed`'s `closed`). These
surfaces hold the reader while they sign (readme §13, *The curate rulings*:
"While a seal signs, it holds the reader") and have no drawn place for at
least one of on its way, landed, failed:

- the post seal (`ComposeSeal`, `ComposeSealUploading`, `SealSigning`,
  `SealSigningSlow`): landed — the post's detail wearing `Still settling` and
  the snackbar; on its way and failed — none (the kill law's "ordinary
  failure notice" is not drawn; the snackbar never carries a failure);
- the reply seal (`ReplySeal`, `ReplySealUploading`): landed — the thread
  scrolled to the new card; on its way and failed — none;
- the comment and post edits (`CommentEdit`, `CommentEditVideo`,
  `EditCompose`, `EditComposeVideo`, `EditWords`): landed — the card wearing
  `Still settling`; on its way and failed — none;
- the profile and avatar seals (`ProfileEditSeal`, `AvatarSeal`): landed —
  the profile and the snackbar; on its way and failed — none;
- the kept picks' seal (`KeptPicksSeal`): landed — the snackbar and each
  anchor's `Still settling`; on its way — each target's row could carry
  `Signing…`, but the review is opened from settings, not from the targets;
  failed — none for a batch that lands together or not at all;
- the handle change (`ChangeHandleConfirm`, Close written): landed — the
  snackbar and the Handle row; on its way and failed — none (the Email row's
  `Change pending` is a change with a side owed, not one in flight; the
  Hidden accounts row's `That didn't go through.` with Retry is the nearest
  failure on a settings row); `That handle is taken.` after Close — none.

Options, per surface or for all: (a) keep the held exits on seals and edits
(the curate ruling) and name them the exception to "one rule"; (b) Close on
every seal, its wait and answer carried by one app-level line or card (to be
drawn) — a pending row on the surface the act lands on, its failure there
with Retry; (c) Close on every seal, and on leaving the draft is kept so the
failure re-raises the seal on the next visit. Lean: (b), the feed's `Still
settling` card's place for the post and the target's row for the rest,
drawn once as a pattern board.

Closed by round 37 (jakob 2026-11-11: "b) sounds best please go for this
option first"; the handle "yep"): every seal and edit reads `Close` from the
press, and `SigningAfterClose` draws a post's, a reply's and an edit's wait
and failure where each lands; the handle change carries its wait, its
failure and `That handle is taken.` on the Handle row (`Settings`' `handle`
chip). Narrowed out: the profile and avatar seals' landing place (165) and
the kept picks' failure place (166).

### 156 · The remove and close dialogs' way out while they answer · *design* · **filed 2026-11-11** · **closed 2026-11-11**

Round 34's sweep. `RemoveConfirm`, `FeedRemoveConfirm`,
`CommentRemoveConfirm`, `RejectConfirm` and `RejectAllConfirm` stay up
until their act answers, but their scrim (and Keep it) lines carry no GIVEN:
"the dialog closes AND nothing is removed" reads as a cancel while the
removal signs, which the ruling rules out. For jakob: whether they take the
stance dialogs' line (`Keep it` / `Keep them` reads `Close` past 200ms and
only leaves), and where the act then shows — a removal's landed mark is
drawn (`Removed by its author`), its failure after leaving is not; a closed
application leaves the list, its failure after leaving is not drawn.

Closed by round 37 (jakob 2026-11-11, "yes"): `Keep it` / `Keep them` reads
`Close` from the press and only leaves; the act's wait stands on the removed
thing's or the application's own row (`Removing…`, `Closing it…`), drawn on
each dialog's `removing` or `closing` setting. The failure's words on that
row are 167.

### 157 · The feed's failed re-query has no drawing · *design* · **filed 2026-11-11** · **closed 2026-11-30**

Round 35 (T8, seam 256-B-14). `FeedSheet.md` rules that Done keeps the
filter that was set when the new ranking fails, and the feed shows the
failure with Retry. No board draws a feed whose whole read failed — the
drawn faults are a next page's (`ProfileMoreFailed`, Notifications'
`Couldn't load more`) and a whole profile's (`ProfileUnreachable`). For
jakob: the feed's failed read, drawn once — its line and where the band and
the filter trigger stand over it.
Closed by round 72 (jakob 2026-11-30, 16e): `Feed`'s `load` chip draws the
failed first read under the standing band and trigger, `Can't reach the
server — the feed can't load right now.` over an outlined `Retry`, and the
failed refresh above the first post.

### 158 · One more gendered pronoun on a drawn line · *design* · **filed 2026-11-11** · **closed 2026-11-11**

Round 35's sweep under the handle rule (copy-voice, *Naming*): the intro's
vouch card reads `You are here because @mira invited you. Her link is your
first way in to everyone else, and theirs to you.` (`OnboardingVouch`;
copy-voice, *The intro*). The intro's lines are carried over, blessed by use
(jakob 2026-10-06), so the line waits for his word: by the rule it reads
`@mira's link is your first way in to everyone else, and theirs to you.`

Closed by round 38 (jakob 2026-11-11): the line reads `@mira's link is your
first way in to everyone else, and theirs to you.`, on the board and in
copy-voice.

### 159 · The profile card's menu for someone already hidden has no host board · *design* · **filed 2026-11-11** · **closed 2026-11-11**

Round 36 (H3) wrote the law: on a hidden person's profile card the Hide row
reads `Unhide`, Settings · hidden accounts' word (ProfileMenu.md). The ruling
drew it as a setting on the feed's profile-card menu (`FeedProfileMenu`), but a
hidden person's rows leave the feed (FeedHidden.md), so no such card stands
there; it stands in History and Saved. Ways: (a) a History-hosted profile-card
menu board with a `hidden` setting, `history.menuSheet` (rec — History is where
the ruling places the card); (b) the same on Saved; (c) the law line alone.

Closed by round 41 (jakob 2026-11-11, M1: "the unhide should be visible
whenever we land on a card of a hidden account"): the row reads `Unhide @ada`,
the row's own form, on every host where a hidden person's post, card or
profile stands; drawn on `HistoryProfileMenu` and `HistoryPostMenu`'s `author`
hidden, the row keeping its name `hide`.

### 160 · The own profile's Posts and Comments views as a setting on their host boards · *system* · **filed 2026-11-11** · **closed 2026-11-11**

Round 36 (H7) asked for the own views as a setting on "Profile · the posts
view" and "Profile · the comments view". A chip copy keys every node inside
it by the chip's value and records the chip as the outermost nodes' key rule
(`node-paths.mjs`), so wrapping the drawn header and list re-keys the
registered `profile.header`, `profile.identity…` and `profile.posts…` paths on
those boards — a key-rule change readme §13 allows only as an announced
breaking change. The own views are drawn beneath the own menu boards
(`ProfilePostsMenuOwn`, `ProfileCommentsMenuOwn`). Ways: (a) two host boards
of their own beside the others, additions only (rec); (b) the setting, with
the re-key announced to impl; (c) the menu boards stand for the own views.

Closed by round 41, by (a) (jakob 2026-11-11, M2 "as rec"): `ProfilePostsOwn`
and `ProfileCommentsOwn`, the own head over the own cards, additions only; the
own profile's tabs lead to them.

### 161 · The sheets a host menu's rows open: drawn once, but which path · *system* · **filed 2026-11-11** · **closed 2026-11-11**

The sheet node law (readme §13) says a host card's ⋮ and the rows it opens
take the host's prefix (`feed.licenseSheet`); round 36 (H7) draws the
license, report and remove sheets once and not per host. So License, Report
and Remove from History, Saved, the tag page and the profile views raise a
drawn sheet (`FeedPostLicense`, `FeedReportConfirm`, `FeedRemoveConfirm`,
`CommentLicense`, `ReportConfirm`, `CommentRemoveConfirm`, as the graph names
them) whose path no host registers. Ways for impl: (a) the host's prefix by
the law, registered when a board draws it; (b) the drawn sheet's own path
wherever raised, the thread's reading of the law.

Closed by round 39, by (b) — round 32's law, which round 36's graph follows:
the menu a host card raises takes the host's prefix; the license, report and
remove sheets its rows raise are drawn once and keep one path (readme §13).

### 162 · Card fixtures on a few boards still carry Save and Cite only · *system* · **filed 2026-11-11** · **closed 2026-11-13**

Round 36 (F2) handed the shared post and comment fixtures the menu their
sheets draw (`readerCardMenu`, `COMMENT_CARD_MENU`). The boards that spell
their own cards still pass `CARD_MENU`: `LadderMax`, `LadderSmall`,
`LadderStates`, `LadderTopics`, `ReplyMedia`; and the component specimens
(`content.card.html`, `media.card.html`, `sensitive.card.html`,
`sheet.card.html`) pass the license row themselves, so the card's own append
draws it twice, and no Report. Closed menus draw no row, so no pixel moves;
a mechanical sweep.

Closed as stale by round 48 (2026-11-13): the five boards already pass
`readerCardMenu(...)` / `COMMENT_CARD_MENU` (`LadderMax`, `LadderSmall`,
`LadderStates`, `LadderTopics`, `ReplyMedia`), and the specimens pass Save ·
Cite · Hide · Report at the tail with no license row of their own (the menus
audit of 2026-11-13, §3 item 16); nothing is left to sweep.

### 165 · After Close: where a profile change lands · *design* · **filed 2026-11-11** · **closed 2026-11-11**

Round 37. `ProfileEditSeal` and `AvatarSeal` read `Close` from the press
and the change goes on; by `SigningAfterClose`'s edit form its wait and its
failure would stand on the profile's own head, which stands as it was until
the change is taken. No board draws the profile with that row line. For
jakob: (a) the profile's head carries `Signing…` and `That didn't sign.`
with `Retry` under the name, the edit form [lean]; (b) the settings row
that opened the edit carries them; (c) the profile change keeps its seal
held, the named exception.

Closed by round 41, by (a) (jakob 2026-11-11, S3): the line under the profile's
head reads `Signing…` and then `That didn't sign.` with `Retry` (`Profile`'s
`change` chip; `SigningAfterClose`'s `act` `profile`).

### 166 · After Close: the kept picks' all-or-nothing failure · *design* · **filed 2026-11-11** · **closed 2026-11-11**

Round 37. `KeptPicksSeal` reads `Close` from the press and the batch goes on
as a whole, its wait on each target's row (`Signing…`). A batch fails all
together, every pick staying kept and the Key backup group's row still
reopening the review, but no drawn place says it failed once the review is
closed. For jakob: (a) the Key backup row (`4 kept picks waiting`) carries
`That didn't sign.` with `Retry` in its second line, the settings row form
[lean]; (b) each target's row says `That didn't sign.` with a Retry that
signs the whole batch; (c) the review's seal keeps its exits held, the named
exception.

Closed by round 41, by (a) (jakob 2026-11-11, S4): the Key backup row reads
`That didn't sign.` with `Retry`, which signs the whole batch again
(`Settings`' `kept` chip); the wait stays on each target's row.

### 167 · A removal's and a closing's failure words on their row · *design* · **filed 2026-11-11** · **closed 2026-11-11**

Round 37. After `Close` on `RemoveConfirm`, `FeedRemoveConfirm`,
`CommentRemoveConfirm`, `RejectConfirm` and `RejectAllConfirm` the act's
wait stands on its row (`Removing…`, `Closing it…`, `Closing them…`) and
its failure there in the failure voice with `Retry`. Which words: (a)
`That didn't sign.`, the row pattern for a signed act [lean, if a removal
and a closing are signed acts]; (b) `That didn't go through.`, the row
pattern for an unsigned one. Also for jakob: on the reject dialogs the way out
reads `Close` beside `Closing it…` — the same verb twice in one row.

Closed by round 41 (jakob 2026-11-11, S5 "as rec"): `That didn't sign.` with
`Retry` on the row, drawn on `FeedRemoveConfirm`'s `closedFailed`; the
application's row is law only (backlog 190). `Close` beside `Closing it…`
stays as drawn.

### 170 · Invites with nothing but the people you let in · *design* · **filed 2026-11-11** · **closed 2026-11-11**

Round 38 (jakob's J3). `InvitesEmpty`, the teaching state, stands when no
application waits and no link is live (`Invites.md`: "the empty Invites
stands" once a revoke leaves nothing). A member who has let people in and
has nothing waiting or live then meets the teaching state, and the people
they let in are on no screen. For jakob: (a) the people keep the page out of
the teaching state — `Invites` with both empty halves' lines and the section;
(b) `InvitesEmpty` gains the section under its teaching body; (c) as drawn,
the list only while the page has applications or links. Lean: (b), the one
board a long-standing member reaches most. Closed by round 40: jakob ruled
neither empty — `New invite` and People you let in stand, the empty halves
gone (`Invites`' `sections` chip, `only-let-in`); `InvitesEmpty` stands only
while nobody was ever let in. Whether that page wants a line for "nothing
waiting" is backlog 184.

### 171 · People you let in, none yet: absent or a quiet line · *design* · **filed 2026-11-11** · **closed 2026-12-03**

Round 38. The ruling drew the section absent until someone is let in, "if the
screen's other sections show a quiet empty line instead, mirror THAT". They
do (`No applications waiting.`, `No live links.`), but mirroring needs a new
line no one has blessed, so the section stands absent (`Invites.md`). For
jakob: keep it absent, or a quiet line in the halves' register (a draft, by
their construction: `No one let in yet.`). Lean: absent — the two halves stand
because something can arrive in them now; this one fills only by the
reader's own act.
Closed by jakob 2026-12-03, question 33 (as recommended): the section stays absent until someone is let in.

### 172 · `Waiting for both passwords` over three fields · *design* · **filed 2026-11-11** · **closed 2026-11-11**

Round 38 (J2). `ChangePassword` now asks for the current password and the
new one twice; its commit's waiting line still reads `Waiting for both
passwords` (blessed 2026-10-05), and now stands while any of the three is
empty. `Join`'s `Waiting for a handle, your email and a password` and
`ResetNew`'s `Waiting for a new password` still read true. For jakob: keep it
(the new one asked twice is still one password), or a new line (a draft:
`Waiting for your passwords`). Lean: keep.

Closed by round 41 (jakob 2026-11-11, R2: "super self explaining… remove
it"): the line is gone; `Change password` simply stays disabled until the
three fields hold something. The registered `changePassword.commit.reason`
is deleted with it, a named breaking change for impl.

### 173 · Names and handles outside the actor chip: no rule yet · *design* · **filed 2026-11-11** · **closed 2026-11-11**

Round 38, jakob's question with J1 ("whats our general rule for long handles
/names"). The rule stands only for the chip and its rows (`ActorChip`: never
wraps, the name ellipsizes, the handle stays whole until it alone cannot fit;
`ContentRow`'s one-line title), the why-line (`FeedTagShapes.md`) and the
wide anchor (`ProfileOther.md`, `TagPage.md`). Measured at the longest legal
handle (`@` and 30 `m`, label-large ≈ 330px) and a 50-character name on the
390px boards: a handle has no break point, so every running-text place that
holds one overflows its box — `Join`'s heading (a name with no space: 316px
past the screen, centred, clipped both sides), the task card's title
(`ApplicantRejected`, 60px past), the dialog title and body
(`ChangeHandleConfirm`, 377px and 107px past the dialog), the snackbar's
message (77px past its box), the post title's `— @ada` (`FeedEntry`, 83px);
one-line places clip without an ellipsis — the page title `@ada`
(`ProfileOther`, `PageHeader`'s nowrap, 261px past) and the chronicle's
aside `on @ada` (`Profile`, 24px past); the profile's own handle line
overflows 69px; and the rows' one-line titles ellipsize as ruled but lose
the sentence — `Notifications`' `@ada commented on your post` shows the
handle and nothing of what happened. A name with spaces wraps everywhere
it can. For jakob: one rule for running text (break a token anywhere, as the
profile's name already does with `overflow-wrap: anywhere`) and one for
one-line places (ellipsize the handle inside the sentence and keep the
sentence's words, the wide anchor's form). The full table is the round's
hand-back (`r38` in dev-state). Closed by round 40: jakob ruled the three
cases (readme §13, *A long name or handle takes one of three cases*), the
masters carry them and `NamesLong` draws them; what stays open on boards
this round did not touch is backlog 183.

### 174 · People you let in: a long list, a hidden person · *design* · **filed 2026-11-11** · **narrowed 2026-11-11** · **closed 2026-12-21**

Round 38. The section lists every person the reader ever vouched in, newest
first, with no cap and no paging; and nothing says whether a person the
reader has hidden stands in it. For jakob: whether the list pages as a
profile's lists do (`ProfileMoreFailed`'s `Couldn't load more` family) past a
count, and whether a hidden person's row stands (the hide law keeps a hidden
account out of feeds, not out of the reader's own records). Lean: page past
the page size the lists share; a hidden person stays, as their row is the
reader's own record. Round 40 answers the length: three, the newest, then
`Show all`, which opens the rest in place (`Invites`' `letIn` chip, `more`
and `more-opened`).
Closed on jakob's answer of 2026-12-21 (round 89's brief, point 31): a hidden
person stays in People you let in, as their row is the reader's own record
(`Invites.md`, its last line).

### 175 · Settings with the install row outgrows its board · *system* · **filed 2026-11-11** · **closed 2026-11-11**

Round 39. `Settings`' frame is 3046px, the page whole with 32px under the last
footnote. The `install` chip's `shown` adds the row (57px with its hairline),
so the delete group's footnote ends at 3071 and its last 25px are cut;
`absent` is unchanged. For jakob: (a) the frame grows to 3103, `absent` then
drawing 89px of surface under the footnote [lean — a frame is the page, and
nothing on the default moves]; (b) the clip stands, the row being what the
setting shows; (c) the shown page as a board of its own.

Closed by round 41, by (a): the frame is 3103px; a row's second line costs
nothing (54px inside the 56px minimum), so no other setting needs more.

### 176 · The ladder's redacted records: which menu · *design* · **filed 2026-11-11** · **closed 2026-11-12**

Round 39 (backlog 162). `LadderStates` drew a post removed by its author and
one removed as illegal with Save and Cite alone, and no board drew a redacted
card's open menu. Closed by round 45, by jakob's ruling (2026-11-12, the
re-ask's eleventh: "full menu. hide targets the user so i could still hide an
existing user from a deleted post and report can stay aswell"): another's
removed post's card raises the reader's card menu whole (`readerCardMenu`:
Save, Cite in a new post, Hide with the author's handle, Report), no license
row since the license rode the payload — both `LadderStates` cards, and
`FeedRemovedMenu` draws it open. The reader's own just-removed card
(`FeedRemoved`, no ⋮) was not ruled and stands as drawn.

### 180 · Invites' waiting applications: which three · *design* · **filed 2026-11-11** · **closed 2026-11-12**

Round 40 (jakob: "the inital screen should only show the couple oldest
ones"). The queue stands grouped by link, the groups by their oldest waiting
application and the rows by age inside them (`Invites.md`), so the queue's
first three rows are not the three oldest: drawn, they are `@imke` 9d,
`@vora81` 1d, `@vora82` 1d under Many uses, while `@rafa` 3d heads Single
use. Not drawn. For jakob: (a) the section's first three rows in the queue's
standing order, groups as they fall, `Show all` under the third [lean — the
grouping is the queue's ruled order, and its first row is already the
oldest]; (b) the three oldest across the groups, each under its group's
label, the rest behind `Show all`; (c) three per group, a door per group.
And whether a kept approval at the head counts among the three. Ruled by
jakob 2026-11-11: (a), the first three rows in the queue's grouped order, to
build in the next round on Invites; still open: whether the kept approval
counts among the three. Closed by round 43 (jakob 2026-11-12, the re-ask's
10 (a)): the first three rows, `Show all` under the third, the kept approval
above the cap and not one of the three (`Invites`' `applications` chip).

### 181 · Which lists page and which cap · *design* · **filed 2026-11-11** · **closed 2026-11-11**

Round 40 (jakob: "all lists should not be uncapped in default state"). The
rule is written once (readme §13, beside the search sections' cap) and drawn
on Invites alone. Drawn uncapped today, and how each ends: History (a feed,
newest first; the order frozen while scrolling, a Back to top pill past three
screens; no end drawn), Saved (pages; `Couldn't load more` with Retry ends a
failed page), Notifications (pages; `notifications.list.moreFault`), the
profile chronicle and its posts and comments (pages in place; `Loading…`,
`ProfileMoreFailed`), a profile's opinions page `ProfileStances` (no end
drawn), a post's opinions sheet `PostOpinions` and `CitedBy` (every row the
count names, no cap and no end), Your tags `YourTopics` (no end drawn), the
tag page's tagged things `TagPage` (no end drawn), Hidden accounts in
`SettingsHidden` (every hidden account, no end drawn), Invites' Live links
(two drawn, no cap). No session list is drawn. For jakob: which of these are
feeds that page and which are lists that take three and `Show all`. Lean:
History, Saved, Notifications, the chronicle and `TagPage` are feeds that
page; the sheets, `ProfileStances`, `YourTopics`, Hidden accounts and Live
links cap. Closed by jakob's ruling 2026-11-11: a list that is one of several
things on its page caps, and a page or sheet whose purpose is the list is a
continuous scroll, never capped. Capped: Invites' Applications (backlog 180,
to build), Live links (182, to build), People you let in (built, round 40).
Never capped: History, Saved, Notifications, the profile's chronicle, posts
and comments, `TagPage`, `ProfileStances`, `PostOpinions`, `CitedBy`,
`YourTopics`, Hidden accounts (readme §13, beside the search sections' cap).

### 182 · Invites' Live links: the cap is not drawn · *design* · **filed 2026-11-11** · **closed 2026-11-12**

Round 40. The ruling caps Live links at three in the screen's order, but the
page draws two links, so no setting can show the cap without two more sample
links (their ids, addresses and captions — fixture data, no new words). Left
for the next round on Invites, with backlog 180. Round 43 left it undrawn:
nothing writes the order Live links stands in (the queue's is by age, the
people's newest first), so which three a cap shows is not settled — backlog
195. Closed by round 46 with 195: the cap drawn on `Invites`' `links` chip.

### 183 · Long names on the boards round 40 did not touch · *design* · **filed 2026-11-11** · **closed 2026-11-12**

Round 40's re-measure at the longest legal handle and name leaves three
places past the screen — two on boards round 41 held that day, one in a
positioned drawing whose clip needs the drawing's own column width: `Join`'s
heading with an unbroken name (316px, `Join.jsx`, a wrapping heading — case
3, `overflow-wrap: anywhere`), `ChangeHandle`'s body line naming the new
handle (13px, `ChangeHandleBody` in `_shared.jsx`, case 3), and
`OnboardingVouch`'s inviter caption under the stage drawing (151px,
`IntroCaption`, a caption — case 2, the end clip within the drawing's
column, its width a drawing choice). The fix is the case's, no new word.
Ruled by jakob 2026-11-11: fix all three in the next round; `Join`'s heading
and `ChangeHandle`'s body take the revised case 3 — the name or handle one
unit, whole on a line or end-cut, never on two lines. Closed by round 43:
the three pass their text through `NameInText` — `Join`'s and `JoinErrors`'
heading (the inviter's name a unit), `ChangeHandleBody`'s line, and
`IntroCaption`, whose handle is cut inside the caption's own drawn 88px, so
no new width is chosen. Measured at `@maximiliana_featherstone_haugh` and
the widest legal handle (round 43's record).

### 184 · Invites with only let-in people: a line for "nothing waiting" · *design* · **filed 2026-11-11** · **closed 2026-11-11**

Round 40 (jakob: "something has happened there is just nothing new waiting
for you"). The page draws `New invite` and People you let in with no line
saying nothing waits, since no such line is blessed. For jakob: (a) no line,
as drawn [lean — the button and the people already say the page is alive];
(b) the halves' own `No applications waiting.` under `New invite`; (c) a new
line (a draft: `Nothing new is waiting for you.`). Closed by jakob's ruling
2026-11-11: (a), no line.

Round 41 (jakob 2026-11-11, "fine for now lets keep it there" read with "all
things that i did not say anything to … are blessed"): left open, because
`FeedRemoved.md` reads "the removed card carries no feed.card.menu" and
`ProfileComments.md` gives a removed comment no menu, while `LadderStates.md`
gives a removed post a menu without the license row. The rule is his: one
menu for every redacted card, or the ladder's and the feed's kept apart.

### 190 · A closed application failing after Close: its row on Invites · *design* · **filed 2026-11-11** · **closed 2026-11-12**

Round 41 (S5). The law reads on `RejectConfirm` and `RejectAllConfirm`: a
closing closed on that does not go through leaves the application's row (or
the group's rows) as they were, saying `That didn't sign.` with `Retry`. The
row is drawn by `InvitesBody`, which round 40 is reshaping in parallel (the
three-then-show-all cap), so no state is drawn yet. For the next round: a
`closedFailed` value on `RejectConfirm`'s `answer`, the line under the row,
as `FeedRemoveConfirm` draws it. Closed by round 43: `RejectConfirm`'s and
`RejectAllConfirm`'s `answer` gain `closedFailed` — the line under @imke's
row, and the group's one line under its label where `Close all` stands
(the kept picks' batch-fails-whole form; jakob's to confirm).

### 191 · Close on the plain forms (S6): the arrow, and where a guest's result lands · *design* · **filed 2026-11-11** · **closed 2026-11-12**

jakob 2026-11-11, S6: "should be close no? submit is submit". Round 41 swept
the forms whose commit is a submit and not a signing; none draws a state in
which the commit is pending, and none says its exits hold — each sidecar's
back-arrow line ("settings returns AND NEVER the password changes") speaks of
leaving before the press. Two things have no drawn precedent:
(1) a page whose one way out is the header's back arrow (ChangePassword,
ChangeEmail, ChangeEmailConfirm, ApplicantEmail, Join, SignIn, Reset,
InviteEntry, YourKeyGate) — the seals rename a foot `Back` to `Close` and name
their X `Close`, but no board renames an arrow. Ways: (a) the arrow is named
`Close` from the press and leaves, the seal's X form [lean]; (b) the arrow
keeps its name and only its act changes; (c) a foot `Close` is added.
(2) where the result shows. Settings forms have rows (`Change pending`, the
Handle row's `Changing handle…` / `That didn't go through.` + `Retry`); a
password change's Retry would need the typed passwords again, so its failure
reopens the form rather than retrying. The report sheets have no told
outcome beyond their snackbar. The entry forms (Join, SignIn, Reset,
ResetNew, InviteEntry, VerifyExpired's resend) leave a guest with no place a
result can be told: (a) they keep their exits held while they submit, the
named exception [lean — a guest who closes has nothing to come back to];
(b) Close, and the result is lost unless it lands while the app is open
(the feed's snackbar); (c) Close, and a signed-in landing tells it at the
next open.

Ruled by jakob 2026-11-11 (on the round 41 review): (a) — on the signed-in plain forms the back arrow is named `Close` from the press and only leaves, the submit going on; the entry forms keep their exits held while they submit, the named exception. Not built yet: where a failure shows after Close is still at him.

Closed by round 43 (jakob 2026-11-12, the re-ask's 9 (a)): `ChangePassword`,
`ChangeEmail`, `ChangeEmailConfirm` and `ApplicantEmail` draw `submit:
pending` — the commit's in-flight label, the arrow named `Close`; a failure
after Close reads `That didn't go through.` on the form's Settings row, no
`Retry`, the tap reopening the form (`Settings`' `forms` chip). The entry
forms' sidecars hold their exits from 200ms after the press. `YourKeyGate`
is not in the family (a reveal, not a submit) — backlog 197.

### 192 · The removable-text pass: the moves to a "?" that are not ruled · *design* · **filed 2026-11-12** · **closed 2026-11-12**

Round 42 built the digest's REMOVE and SHORTEN rows and the A families jakob
ruled. Digest rows marked MOVE TO "?" outside A2, A5 and A8 were never put to
him and stand as drawn: Feed score's `Every path here starts with an opinion you
gave.` (`FeedEntry`, `FeedEntryKinds`; no "?" there); `YourKey`'s `Nothing here
is sent anywhere — the key is read from this browser and shown.`; History's and
Saved's `Search reads names and titles, never bodies — fewer words reach
further.` (`HistoryNone`, `SavedNone` — Explore's twin is cut, its "?" holds
it); `ChangeHandle`'s `@sol is how people mention and find you. …`;
`ChangeEmail`'s `Your email signs you in, and it is the only way back if you
lose your password — so a change is proved from both ends.`; the edits'
`A post's body is words or media, never both.` and `A video is the whole post.`
(`EditWords`, `EditComposeVideo`); the tag picker's `Letters, digits, dot, dash
and underscore. Capitals become lowercase.`; the clip's `It plays the moment it
is on screen, so it starts on its own first frame.` Each is jakob's: move
(where a "?" exists, or a new one), cut, or keep.

Closed by round 46 (jakob 2026-11-12, question 13, all as recommended): the clip's line is cut (`ComposeDetailsVideo`, `EditComposeVideo`, `ReplyVideoFailed`; `postEdit.cover.note` deleted); the Feed score note, YourKey's, History's and Saved's search line, the edits' two body lines and the tag picker's rule are kept and marked blessed in copy-voice; ChangeHandle's and ChangeEmail's lines are lane A's to cut.

Amended by round 88 (jakob 2026-12-16, points 6a to 6c, reversing this item's History and Saved half): Saved and History each carry a "?" in the header (`saved.header.help`, `history.header.help`), and History's and Saved's search line leaves `HistoryNone` and `SavedNone`, which read their first sentence alone; the dialogs `Searching` and `History` say what search reads (copy-voice, *The "?" dialogs*). The other kept lines stand.

### 193 · Two cuts of one caption, and lines the pass left asymmetric · *design* · **filed 2026-11-12** · **closed 2026-11-12**

Round 42 built each canvas's row as written, which leaves: (1) the ask link's
caption cut two ways — `Send it to anyone who is already in. It does not
expire.` on `ProfileApplicant`, `It does not expire, and it works however many
people you send it to.` on `ApplicantRejected` and `ApplicantFellThrough`;
(2) `Always unveil sensitive content` with no line while off but `On, sensitive
content stands unveiled wherever you read.` while on; (3) `Wallet — coming
soon` keeps `Your earnings will be here.` while Chats carries no line;
(4) closed by round 42 (act 2): the post-MVP twins take the canonical cuts —
the same rulings. Points (1)–(3) are jakob's to align or keep. Round 46
(jakob 2026-11-12): (1) closed — `Send it to anyone who is already in. It
does not expire.` on all three boards; (2) closed — the On line is cut too;
(3) closed — Wallet's line is cut.

### 194 · Lines round 42 stopped: no "?" holds them, and the sign-out drift · *design* · **filed 2026-11-12** · **closed 2026-11-12**

(1) A5 ruled cutting a line that repeats its sheet's "?" — checked before each
cut. The vouch-back pad's `Later, tap the small face …` and `Prefer sliders or
exact numbers? Swap the input in settings.` are in no "?" (`Your vouch back`
says neither), and the edit acts sheets (`EditActs`, `CommentEditActs`) have no
"?" at all, so `They land together, or none does.` stays there. Ways: (a)
the lines move into the pad's "?" whole / the sheets keep the subline [lean];
(b) they go anyway. (2) C7, the sign-out drift — closed by round 42 (act 2,
jakob 2026-11-12 "fix the wrong side"): the drawn line, which names the seen
record sign-out clears (PR-69), is the true side; copy-voice takes it.

Closed by round 46 (jakob 2026-11-12, question 12): the edit sheets (`EditActs`, `CommentEditActs`) carry the `?` that opens `How signing works` beside their title, as `ComposeLicense` places its own; the card's subline leaves them. Whether that dialog says why an EDIT is signed and what it costs is round 46's question back to him.

### 195 · Live links: the order a cap would keep · *design* · **filed 2026-11-12** · **closed 2026-11-12**

Round 43 (backlog 182). The cap is ruled — three, then `Show all`, People
you let in's door — but no law says in what order Live links stand: the
queue stands by age, the people newest first, and the two drawn links
(single use, expiring in 7 days; many uses, in 2) read as newest first or
as drawn. Which three a capped section shows follows from the order, and
two more sample links follow from it too. For jakob: (a) newest made first,
People you let in's order [lean — the drawn pair already reads so]; (b)
soonest to expire first; (c) single-use links first, then many-use. Closed
by round 46 (jakob 2026-11-12, 4 "as rec"): newest made first, three, then
`Show all` in place (`Invites`' `links` chip; two older sample links).

### 196 · The Sensitive content footnote and the Reading "?" · *design* · **filed 2026-11-12** · **closed 2026-11-12**

Round 43 (the re-ask's 8 (a)). The digest put `This choice follows your
account to every device.` behind the Reading "?", but it is the Sensitive
content group's footnote, not Reading's: in Reading's dialog it would follow
`Both choices stay on this device.` with a "this choice" that names neither
of Reading's rows, and copy-voice gives it the group's whole job (the
travel a future iOS build may honour but not offer). It stays on the page.
For jakob: (a) it stays as the Sensitive content footnote [lean]; (b) it
moves into the Reading dialog as the digest said; (c) a third "?" beside
`Sensitive content`. Closed by round 46 (jakob 2026-11-12, 5, overruling
the lean): the line is cut — per-account is what people expect; only a
setting that stays on this device says where it lives (copy-voice, the
settings page). `settings.sensitive.footnote` leaves the registry.

### 197 · Signed-in submits the Close rule did not reach · *design* · **filed 2026-11-12** · **closed 2026-11-12**

Round 43 (backlog 191). Three signed-in forms with a commit were left as
they are: `YourKeyGate`'s `Show my key` reveals the key on the next screen
and changes nothing, so leaving it abandons only the showing (its ways out
stay live); `SettingsBackup`'s `Create a new recovery code` replaces the
backup and then shows the new code once — a Close that left before the code
showed would lose it; `DeleteAccount`'s `Send the confirmation link` mails
the link and opens the mail screen. For jakob: (a) all three keep their
exits as they are, `SettingsBackup` holding them while it submits, the
entry forms' exception [lean]; (b) `DeleteAccount` takes Close, its failure
on the Delete account row. Closed by round 46 (jakob 2026-11-12, 6 "as
rec"): the three keep their ways out as drawn, `SettingsBackup` holding them
from 200ms after the press until the answer (the sidecars say so).

### 198 · The Handle row's Retry beside the forms' rows without one · *design* · **filed 2026-11-12** · **closed 2026-11-12**

Round 43 (the re-ask's 9 (a)). After Close a failed password or email change
reads `That didn't go through.` on its row with no `Retry`, the tap
reopening the form; a failed handle change (round 37) reads the same words
with `Retry`, the row inert. Two shapes for one failure on one group of one
page. For jakob: (a) keep both — a handle retry needs no secret typed again
[lean if Retry is wanted where it can work]; (b) the Handle row as the
others, its tap reopening the form with the handle typed. Closed by round 46
(jakob 2026-11-12, 7: "with retry so as rec"): the Handle row keeps `Retry`,
the law saying why — a handle retry needs nothing typed again.

### 199 · After Close: the forms' rows while they wait, and what the reopened form shows · *design* · **filed 2026-11-12** · **closed 2026-11-12**

Round 43. Drawn: the failure on the Password and Email rows. Not drawn,
and not ruled: (1) the wait between Close and the answer — the Handle row
reads `Changing handle…`; the Password and Email rows read nothing yet;
(2) when `That didn't go through.` leaves the row; (3) what the reopened
form shows after a field refusal (a wrong current password) — the handle's
`taken` waits in its field; (4) `ApplicantEmail` closed from the applicant's
feed fails onto the Settings Email row, a page the applicant did not come
from, while the verify card keeps the old address. Lean: (1) the Handle
row's form, each row its form's in-flight label; (2) on the tap; (3) the
form at rest, the field's line beside its field; (4) as built. Closed by
round 46 (jakob 2026-11-12, 8 "as rec"): all four as leaned — `Settings`'
`forms` chip gains `password-changing`, `email-changing` and
`email-confirming`; the sidecars carry (2)–(4).

### 200 · The cover crop under a tall clip: the frame does not fit the stage · *design* · **filed 2026-11-12** · **closed 2026-11-12**

Round 44 wrote the one crop model: a fixed frame of the locked shape, the
picture moving under it, in `CropViewport`'s 390 × 390 stage with the frame
342 wide between the 24 gutters. That holds for the drawn 16:9 clip (342 ×
192) and the comment's square (342 × 342). A vertical clip reaches the cover
crop too (`ComposePickVideo` → details' `Add a cover` → `ComposeCover`'s
gallery tile), and its display shape in a post is the 4:5 cap — 342 × 427.5,
taller than the stage. Undrawn either way. For jakob: (a) every cover crop
takes the post crop's 390 × 488 stage, the frame 342 wide at every shape
[lean — one stage for every cover, and 4:5 fits it]; (b) a tall frame fits
the square stage by height (312 × 390), narrower than the others; (c) the
stage grows with the shape (the model jakob's ruling replaced).

Closed by round 46 (jakob 2026-11-12, on the review and question 1): the cover's frame always has the clip's dimensions — tall a tall cover, square a square, wide a wide — and the crop enforces it. Drawn on the post crop's 390 × 488 stage, a tall clip's cover at 4:5 (confirmed by jakob 2026-11-13, point E): `CoverCrop`'s `clip` chip, wide 342 × 192 at 148, tall 342 × 427.5 at 30.25, square 342 × 342 at 73.

### 201 · A clip picked in a comment's edit: what the board does not draw · *design* · **filed 2026-11-12** · **closed 2026-11-12**

Round 44 drew a clip picked in the edit (`CommentEditVideo`'s `clip`
setting: picked, failed, second) from strings already on the reply's and
the composer's boards. Two things have no source line, so they are not
drawn: (1) the gate while the picked clip AND a new cover go up together.
The web reads `Uploading 1 of 2 — signing waits for the cover.` once the
clip lands, and the gate's noun for two different kinds at once is
unwritten — (a) the noun of what is still going up (`…the cover.` once
the clip landed, `…the video.` before) [lean, what the web built]; (b) a
plural for mixed kinds (a new string). (2) `It plays the moment it is on
screen, so it starts on its own first frame.` under the `Add a cover` door,
which `EditComposeVideo` and `ReplyVideoFailed` draw for a vertical clip:
whether a picked comment clip wears it (the comment's square, not a
vertical post) — (a) no line [lean]; (b) the line as on the reply. And one
drift for the clients: the failed clip's line under the clip reads `That
video didn't upload.` (the reply's, copy-voice), the gate's fault `The
video didn't upload. Signing waits for it.`; the web built `The video
didn't upload.` under the clip.

Closed by round 46 (jakob 2026-11-12, question 2, as recommended): the gate names what is still uploading in its two existing lines, the video's first, then the cover's; no note under the cover row (`CommentEditVideo`'s `clip` = picked-cover). The failed clip's line reads `That video didn't upload.` on the board and in the sidecar.

### 202 · `More` under a media caption that fits whole, on the sample boards · *design* · **filed 2026-11-12** · **closed 2026-11-12**

Round 44 (seam 292-3, jakob's finding in seam 276 item 2): the law is that a
media caption carries `More` only when it is clamped, and `PostCard` and
`ReelCaption` say so. The reel's sample caption is long enough to be clamped,
so `ReelCaption` now draws the opener on its estimate (49 characters a line
at 298 px). The sample feed card's caption (`Took the coast road instead of
the tunnel. Four hours longer, worth every minute.`, 82 characters) fits its
two 51-character lines whole, yet 32 boards register its opener
(`feed.card.opener`, `history.card.opener`, `saved.card.opener`,
`profile.posts.card.opener`) and the flow markers of five boards stamp it
(`ApplicantFeed`, `Main`, `ProfilePosts`, `Saved`, `VouchBack`), so `PostCard` still offers
it on every media caption until this is ruled. For jakob: (a) lengthen that
sample caption past two lines, so the opener stands where the law puts it and
no path moves [lean — fixture data, the law unchanged]; (b) the opener leaves
those boards: four registered paths removed across 32 boards and the flows'
`More` steps dropped (an announced breaking change for both clients); (c)
leave the boards as they are and read the law from the docblocks.

Closed by round 46 (jakob 2026-11-12, question 3, as recommended, (a)): the sample captions were lengthened in their own voice — `ADA_POST`'s to 143 characters, the canoe clip's to 139 — so `More` stands where the caption is cut, and `PostCard` now offers it on a media caption only past two lines' estimate, `ReelCaption`'s way. No registered path moved.

### 203 · Who else reads the seen list · *design* · **filed 2026-11-12** · **closed 2026-11-12**

Round 44 (seam 296): search never reads the seen list. jakob's wider
sentence — "the seen list is a pure feed and history thing nothing else should
use it (i think)" — is a belief, not a ruling. The sweep found no other
surface in the design tree that reads it: Saved orders by the save
(`Saved.md`), the cite picker carries no order section (`ReferencePicker.md`),
the tag page, the profile's tabs and the opinions pages name it nowhere. What
does touch it, none of which is a reader of the kind he means: the feed's
ranker (`OrderSection`'s docblock: "shared transiently with the viewer's
chosen ranker"), the device copy cleared on sign-out and erase
(`Settings.md`, `EraseConfirm.md`), and `ExploreFilter.md`'s line that an
opened result counts as seen by History's rules (search writing to the list,
not reading it). The docs disagree with the master on the ranker:
`api-spec.md` ("The reader's seen-list is not part of the slice and rides no
ranking") and `miner-api.md` ("The server's own ranker container receives no
seen-list") against `OrderSection`'s "shared transiently with the viewer's
chosen ranker". For jakob: confirm nothing else reads it, and which side of
the ranker sentence stands.

Closed by round 45 with impl's answer (seam 312, checked in the docs and the
code): the docs are right for what ships — the server's own ranker gets no
seen list, and the feed's cut happens on the reader's device; only an outside
ranker (a miner) would be handed it, by the device. The component notes now
say so: the list is the reader's own record, cut on the device, leaving it
only for an outside ranker the reader picks. No surface reads it beyond the
feed and History; whether anything else may stays his belief.

### 205 · PadStanding, RefPair and TagPad: registering the reference pads · *system* · **filed 2026-11-12** · **closed 2026-11-12**

Round 45 (seam 308, option a: register them). Not built, because each needs a
choice the rules do not make. `PadStanding` draws one keyed card four times
under two chips (`knob` parked/held only within `landing` pulledBack), and a
keyed card may repeat once per value of ONE chip: (a) fold the two chips into
one, `state` = parked · held · noSide · explained, each copy a chip copy of
the card [lean — the pad parts then take `feed.card.actionRow.stance.pad.*`,
`VouchBackPad`'s names]; (b) register the parked copy alone. `RefPair` and
`TagPad` are bespoke sheets over the composer and the edit: their prefix
(the composer's and the edit's own) and every part name (sheet, title, the
readout, the pad, the foot's line, `Done`, `Un-tag`) are new paths to mint.

Closed by round 45's second act, by (a), the registry's call: `PadStanding`'s
`state` chip (parked · held · no-side · explained — a chip value is a key, so
`no-side` is hyphenated) draws the card once per value, the pad under
`feed.card.actionRow.stance.pad.*`; `RefPair` (`composeDetails`) and `TagPad`
(`postEdit`) name their sheet `pairSheet` — `title`, the readout `pick`
(`label`, `face`, `exact`, the pads' `standing.pick` names), `pad.field`,
`note`, `done`, and `TagPad`'s `untag`.

### 206 · Another's removed post, opened: the detail's ⋮ · *design* · **filed 2026-11-12** · **closed 2026-11-12**

Round 45. jakob's ruling (re-ask 11) gives another's removed post's CARD the
reader's whole menu. The only drawn removed detail is the reader's own
(`Removed`: back arrow alone, "a removed post has no menu left"), and
`FeedRemoved`'s own card carries no ⋮. For jakob: (a) another's removed post's
detail header carries the reader's post menu as the card does, no license row
[lean — one menu per post, wherever it is opened]; (b) the detail stays
menu-less; and whether the reader's own removed card and detail keep none.

Closed by round 46 (jakob 2026-11-12, question 18): another's removed post in detail carries the reader's menu in its header, as the card (`RemovedOther`), License terms kept on both (jakob: "someone might have used my content already under its license regulations"); and, overruling the lean, your own removed post KEEPS a menu, card and detail — Save, Cite in a new post, Mark as sensitive, License terms, its own menu less Edit and Remove (`OWN_REMOVED_POST_MENU`; `FeedRemoved`, `Removed`, `FeedRemovedMenuOwn`).

### 207 · A first page that failed reads `Couldn't load more` · *design* · **filed 2026-11-12** · **closed 2026-11-12**

Round 45 (re-ask 15, as recommended: `ProfileMoreFailed`'s quiet row where the
list would stand). The row is copied word for word, so a tab whose first page
never came says `more` with nothing above it. For jakob: (a) keep it, one row
for every page [as drawn]; (b) the first page's row takes a line of its
own, his words. Nothing waits on it.

Closed by round 46 (jakob 2026-11-12, question 19, as recommended): the row stays quiet and takes the first-page family's words, `Can't reach the server — posts can't load right now.` / `… comments can't load right now.`, with `Retry`; `Couldn't load more` is a failed next page's line alone.

### 210 · How signing works on an edit · *design* · **filed 2026-11-12** · **closed 2026-11-13**

Round 46 (question 12). The edit sheets now open the seals' `How signing
works`, which says each piece of a POST is signed on its own, that the pieces
land together or none does, and that each signing is paid for. It does not
say why an edit is signed at all (a new version is a new record) or that
withdrawing a tag or a citation is an act that costs too. For jakob: (a) the
dialog stays as written, one text for every seal [as built]; (b) an edit
section is added to it — new prose, his to word.

Closed by jakob 2026-11-13 (point D, the wording blessed): `How signing works` ends its cost paragraph on `An edit is signed too — the new version is a new record in your name, and it costs like any signing.` (`HelpDialog`, copy-voice, the canvas's help contents).

### 211 · A removed comment's menu · *design* · **filed 2026-11-12** · **closed 2026-11-13**

Round 46. jakob's ruling 18 gives a removed POST a menu (cite it, read its
license); a removed comment still has none (`CommentRemoved`, "a removed
comment has no menu left"). For jakob: (a) the comment follows the post —
Save, Cite in a new post, Cited by, Opinions on this, License terms, Report
for another's, the own rows less Edit and Remove for yours [lean]; (b) it
stays menu-less.

Closed by jakob 2026-11-13 (point C, as recommended): a removed comment's menu follows the post's — another's raises the reader's comment menu whole (`ProfileCommentsRemovedMenu`), your own your comment menu less Edit and Remove (`CommentRemovedMenu`).

### 212 · Mark as sensitive on your own removed post · *design* · **filed 2026-11-12** · **closed 2026-11-13**

Round 46. The correction to ruling 18 keeps every own row but Edit and
Remove, so `Mark as sensitive` stands on a removed post's menu; the row opens
the edit, and a removed post has no words or pictures left to veil. For
jakob: (a) keep it, the mark being the record's [as built]; (b) it leaves the
removed post's menu with Edit and Remove.

Closed by jakob 2026-11-13 (point B, as recommended: "it goes"): your own removed post's menu, card and detail, reads Save, Cite in a new post, License terms (`FeedRemoved`, `Removed`, `FeedRemovedMenuOwn`).

### 213 · The display name on the profile's head · *design* · **filed 2026-11-13** · **closed 2026-11-13**

Round 46, act 3 (seam 318: `ProfileHeader` broke the name inside a word,
against the long-names rule). jakob chose (b) and asked to see it: on the head
alone the display name wraps at its spaces, never inside a word, and a single
word longer than the line is end-cut with "…" (`ProfileOther`'s `name`
setting: `two-lines` takes 2 lines, `three-lines` — the 50-character maximum
in four words — takes 3 at the head's 262px, `one-word` 1 line, end-cut). For
jakob: keep (b) as drawn [built, awaiting his word]; or (a) one line,
end-cut, as every one-line place.

Closed as ruled by jakob 2026-11-13 ("i still want people to be able to see the full name"): on the head alone the name is always shown whole — it wraps at its spaces, a word wider than the line breaks inside the word, no end-cut, no line cap. (a) is not taken.

### 214 · The head's name shrinks to hold two lines · *design* · **filed 2026-11-13** · **closed 2026-11-13**

Round 47 (jakob's idea: "how much smaller would we need to make the font for
it to fit two lines?"). Shown, not ruled. At the head's 262px the name is
title-large, 22px / 400 on a 28px line. Measured (Figtree loaded): the
50-character sample takes 3 lines and fits 2 at 19px; 50 characters of `W` in
words take 5 and fit 2 at 12px; 50 × `W` without a space takes 5 and fits 2
at 10px; the 40-character two-lines sample needs 13px for one line.
`ProfileOther`'s `name` = three-lines-shrunk draws the sample at 19px on a
24px line. For jakob: whether the head shrinks at all, and if so by what rule
(steps, a floor) — nothing is built beyond the one sample.

Closed as ruled by jakob 2026-11-13 ("i prefer the shrunk 2 line version over the 3 liner"): a head name that would take more than two lines at 22px takes the largest whole-pixel size that holds two, its line-height round(size × 28 / 22), several words or one word alike (`ProfileHeader`'s `nameFitSize`). The smallest size is backlog 215.

### 215 · The smallest size of the head's name · *design* · **filed 2026-11-13** · **closed 2026-11-13**

Round 47. The two-line rule shrinks the head's name to the largest whole
pixel that holds two lines, and no floor is ruled, so the widest legal name —
50 × `W` with no space — stands at 10px on 13px (`ProfileOther`'s `name` =
widest); 50 × `m` and 50 `W` in words take 12px, the 50-character sample
19px. For jakob, now that he has seen the widest: (a) no floor, as drawn;
(b) a floor (a size he names), the name past it taking a third line.

Closed as ruled by jakob 2026-11-13 ("F1 as drawn so two lines is the hard cap and it shrinks until it fits"): (a), no floor — the head's name shrinks until it holds two lines, the widest legal name at 10px on 13px.

### 220 · The seals and the edit sheets have no registry rows · *system* · **filed 2026-11-13** · **closed 2026-11-13**

Round 48 (seam 323-6). `ComposeSeal`, `ReplySeal`, `EditActs` and
`CommentEditActs` export no `NODE`, so the clients' harness has no verdict
on them. Why: no round asked for them — the seals' sheet boards stayed
unregistered by habit (round 35's gate line) — and their bodies
(`ComposeSealBody`, `ReplySealBody`, the acts sheet) pass no node names
down; the acts card itself, `ActsCard`, names no rows, and round 47 (PR
#454) is changing `ActsCard`, so naming its parts waits for that merge. Then:
the seal prefixes (`composeSeal`, `replySeal`, or under `composeDetails` /
`postEdit` / `commentEdit` for the edit sheets) and `ActsCard`'s row names.

Partly closed by round 48, act 2 (2026-11-13): `ActsCard` already names its rows
(`actRow` by place, `total`) once placed with a `node`, so `EditActs` and
`CommentEditActs` register (`postEdit.actsSheet`, `commentEdit.actsSheet`), and
so do `AvatarCrop`, `AvatarSeal`, `ProfileEdit` and `ProfileEditSeal` — names
only, each render byte-identical with its annotations stripped. Still open:
`ComposeSeal` and `ReplySeal`. No written rule keeps them out (round 35's gate
line only describes them); their chip copies do: `ComposeSeal`'s rest card stands
for two values of `state` (`rest` and `signing`), and `ReplySeal`'s seven copies
are drawn per pair of `tags` × `state`, while a chip-drawn copy is keyed by one
value of one chip (`node-paths.mjs`). Registering them first redraws the copies
one per value — pixel-identical, but a restructuring of both boards' bodies.

Round 49 tried `ComposeSeal` (one card and one foot per `state` value, names
after `postEdit`'s: `header`, `summary`, `acts`, `facts.{license,backing,
sensitive}`, `footer`). The render stops at the join: the copy keyed by the
value `tagRefused` breaks the key rule — a key is lowercase letters, digits,
`-` and `_` — and `ReplySeal` has the same value. `ReplySeal`'s cards also
vary on `tags` × `state`, and a chip copy inside another chip's copy needs a
named node between them. The choice that unblocks both: rename the chip value
(`tag-refused`, the boards' settings changing name), or let the key rule take
camelCase chip values; and for `ReplySeal`, a named wrapper between its two
chips' copies (a new path segment). The attempt is kept as a patch in round
49's scratch folder.

Closed by round 49, act 2 (the orchestrator's call: the rename and the
wrapper): `tagRefused` reads `tag-refused` on both boards; `ComposeSeal`
registers as `composeSeal`, `ReplySeal` as `replySeal` with its box-less
`card` wrapper between the `state` and `tags` copies — each pixel-identical
to its earlier drawing at every chip combination (3 and 15, headless
Chromium).

### 221 · `PadKeyAbsent`'s pad is hand-built, so it cannot register yet · *system* · **filed 2026-11-13** · **closed 2026-11-18**

Round 48 (seam 320-16). `PadFailed`, `PadWriteRule` and `TagPageHeldPad`
register (round 48); `PadKeyAbsent` draws its pad by hand beside the card,
not through `StanceControl`, so its parts have no anatomy to take names
from — a name minted on the hand-built copy would drift from the master.
The fix is a key-absent state on `StanceControl` (the board then renders it
as `PadStanding` does) — a drawing change, so it waits for a round that may
redraw.

Round 50 read it: needs no ruling (a pixel-identical move of the pad into
`StanceControl`, then names), but it is a stance-master lane of its own and
stays open.

Round 54 tried it: a `signing="keyAbsent"` state in `writeRule`'s grammar
(the notice and `Keep it pending, restore later` where the landing line and
the commit row stand), the board rendering `PostCard`'s open pad at inset 80
on the pick +0.10 / +0.10. The pad's box, the field, the notice and the text
button land exactly where the hand-built ones stand (43, 133.61, 304 ×
630.39), and no other board's markup moves; but the master draws two things
the hand-built pad does not (headless Chromium, 390 × 844, light and dark,
7354 and 7351 pixels differing):

- **The pad's own "?"** (`How opinions work`, its 32px ring in a 48px target
  at the pad's top right). The hand-built pad has none; every master pad
  carries it.
- **The standing line's type.** With nothing standing the master's
  `StanceStanding` says `🤷 No opinion on this post yet.` in body-small
  (12px / 400 / 0.4px); the hand-built pad's `QuietNote` says it in
  label-small (11px / 500 / 0.5px), 168 against 178 wide.

Beneath those, sub-pixel residue of the master's fixed, layered pad: 1 to 10
pixels each on the field's corners, the knob, the restore button's corners
and the pad's bottom edge, and a one-level strip across the 15px between the
pad and the bar, which the master's transparent outside-tap layer makes
(gone with that layer removed). Which side wins on the "?" and the type is a
drawing choice, so the pad stays hand-built. Moving it also moves
`check-readouts`' pin on the board's hand-drawn readout. The attempt is kept
as a patch in round 54's scratch folder.

Closed by round 56 (jakob 2026-11-18, C1 "as rec": the key-absent pad takes
the shared pad's drawing): `StanceControl`'s `signing="keyAbsent"` draws the
pad, its "?" and the empty standing line in body-small included; the box,
field, notice and both buttons stand at round 54's numbers, the differences
against the hand-built pad are those two and the same sub-pixel residue, and
no other board's markup moves. The board registers under `feed`, adding
`card.actionRow.stance.pad.restore` and `.keepPending`; `check-readouts`
reads four hand-drawn pads.

### 222 · The feed's comment-card menu and your own comment's menu on Saved are undrawn · *design* · **filed 2026-11-13** · **closed 2026-11-13**

Round 48 (seam 320-14). The clients draw `feed.menuSheet.citedBy` /
`.opinions` (a comment card's ⋮ on the feed) and `saved.menuSheet.edit` /
`.remove` (your own comment's ⋮ on Saved), but no board draws either menu
open — `HistoryCommentMenu` and `SavedCommentMenu` draw their hosts' — so
there is nothing to register. Each is one board when drawn, by round 36's
rule (one menu board per place a card's menu is raised): `FeedCommentMenu`
and `SavedCommentMenuOwn`. Held while the menus audit (jakob 2026-11-13,
round 47's review) runs, since it may reorder the rows.

Closed by round 48, act 2: `FeedCommentMenu`, `FeedCommentMenuOwn` and
`SavedCommentMenuOwn` draw the rows exactly as the law states them, nothing
reordered; the four paths register. The other undrawn hosts are backlog 223.

### 223 · The menu hosts the sidecars name but no board draws · *design* · **filed 2026-11-13** · **closed 2026-11-18**

Round 48 (the menus audit of 2026-11-13, §3 item 11). Round 36's rule is one
menu board per place a card's menu is raised; round 48 drew the feed's comment
card menus and your own comment's menu on Saved. Still law-only: your own post
in Saved and on a tag page (`FeedPostMenuOwn.md:7`); another's removed comment
over the thread (`CommentRemoved.md:9`); your own removed comment on your own
profile and in History; removed posts in History, Saved, the profile and the tag
page; the Saved profile card (`FeedProfileMenu.md:7`); the deleted account's
feed card (`FEED_DELETED_PROFILE_MENU`). Each is one board drawn exactly as its
law states the rows; held while jakob decides whether post menus gain rows (M1).

M1 is ruled (round 49): every post menu carries `Cited by` and `Opinions on
this` before `License terms`, so each of these boards now has its rows
settled; drawing them stays open.

Round 50 read it: needs no ruling — each board is its law's rows drawn — but
it is ten boards and a lane of its own; it stays open.

Round 55 drew the eleven hosts whose law fixes rows, order and host:
`SavedPostMenuOwn`, `TagPageMenuOwn`, `SavedProfileMenu`,
`FeedProfileDeletedMenu`, `HistoryRemovedMenu`, `HistoryRemovedMenuOwn`,
`SavedRemovedMenu`, `SavedRemovedMenuOwn`, `ProfilePostsRemovedMenuOwn`,
`ProfileCommentsRemovedMenuOwn` and `HistoryCommentRemovedMenuOwn`. Three
stay open, each on its host, never its rows:

- **Another's removed comment over the thread** (`CommentRemoved.md:9`: the
  reader's comment menu whole). The thread draws only the reader's own
  comment removed (`CommentsThreadSheet`'s `removed`), so which comment
  stands removed — and so whose handle the Hide row names — is undrawn.
  Options: (a) @tobias's top comment removed, its two replies standing under
  the mark (`CommentRemoved.md`: the replies stay readable), the sheet
  stacked as `CommentMenu`'s, `Hide @tobias`; (b) @mira's veiled comment
  removed, no branch under it. (a) also draws the branch rule on another's
  mark.
- **A removed post on another's live profile.** No sentence says whether it
  keeps its place on the Posts tab as its mark or leaves it (only a deleted
  account's swept posts are law, `ProfileDeleted.md:9`). Options: (a) it
  stands as its mark, as in History and Saved; (b) it leaves the tab, as a
  removed post leaves the feed when it is next derived.
- **A removed post on a tag page.** `TagPage.md` is silent and the page has
  no filter to keep it by. Options: (a) its tagged row stays, the card as its
  mark under the claim; (b) the row leaves the page.

The rows on each are already law (copy-voice, *Menu rows*); each answer is a
board the round-55 way.

Closed by round 57 (jakob 2026-11-18): another's removed comment over the
thread is (a), `CommentRemovedOther` and `CommentRemovedOtherMenu`; a removed
post keeps its place on every profile, own and anyone's (profiles (a)),
`ProfilePosts`' `removed` and `ProfilePostsRemovedMenu`; the tag page follows
the feed's `Removed` switch (tag page (c)), `TagPage`'s `post` chip,
`TagPageRemovedMenu` and `TagPageRemovedMenuOwn`.

### 230 · A clip that cannot load has no drawn state · *design* · **filed 2026-11-13** · **closed 2026-11-17**

Round 49 (jakob 2026-11-13, N7 and V1). The stream and the viewer never show
a clip's cover; only a clip that cannot load may show its cover there, whole
at its own 4:5, centred on the black, nothing cropped (`Reel.md`,
`ViewerVideo.md`, `MediaViewer`'s prose). The tree draws no state for a clip
that did not load — `Reel`'s `fault` is the next clips' load, the clip on
screen still playing — so the sentence is law only. Drawing it needs the
failure's own words and controls (a line? a Retry?), which no ruling gives.

Round 50 read it: still open, a question for jakob. Options: (a) the cover
alone, whole at 4:5, no words — the stream moves on at a swipe as from any
clip; (b) the cover with the house noun form over an outlined `Retry`, `Can't
reach the server — this video can't load right now.` (copy-voice, *Faults by
code*: a read with nothing loaded; its noun `this video` would be new); (c) the
cover with `Retry` alone. (b) follows the read-fault rule every other surface
keeps; its "can't reach the server" is untrue for a file that is broken rather
than unreachable.

Closed by round 50, act 3 (jakob 2026-11-17, C6 as recommended): the cover with the read
fault's outlined `Retry` alone, no sentence — drawn on `Reel`'s `state` chip,
`unloaded`; the viewer carries it as law (`ViewerVideo` is not a chipped board).

Drawn on the viewer by round 53: `ViewerVideo`'s `clip` chip, `unloaded`, the reel's twin
(`MediaViewer`'s `unloadedHoles`), the transport gone with the clip, the X staying.

### 231 · The stream's ⋮: what Hide and Remove leave on the stream · *design* · **filed 2026-11-13** · **closed 2026-11-17**

Round 49 (M2). `ReelMenu` draws the clip's post menu over the stream, but each
host rules its own aftermath and the stream has none: what the stream shows
after `Hide @mira` (her clips leave the stream? the clip on screen stays until
a swipe?), after your own clip's `Remove` lands (the next clip takes the
screen? a removal mark?), and whether the clip pauses while the sheet is up
(the pad pauses it, the comments sheet stops it). The graph carries the two as
gaps (`ReelMenu` 3 and 11).

Closed by round 49, act 4 (jakob 2026-11-17): after Hide the person's clips
leave the stream at once, the one on screen too, the next clip taking the
screen; after your own Remove the stream stays and the removal mark stands in
the clip's place (`ReelMenu`'s `whose` = `own-removed`); the clip pauses under
the sheet. The two gaps are outcomes now.

### 240 · Edit profile: how long the write rule's line stands on Save · *design* · **filed 2026-11-17** · **closed 2026-11-17**

Round 50 (jakob 2026-11-17, his 13). A write-rule refusal known at Save stands
on the edit as `You can't sign right now.` with its "?", and Save dims — nobody
is sent to the seal. When the line goes and Save answers again is not ruled:
(a) at the next staged change or the next opening of the edit (the hold row's
reading, `RowWriteRule`: until another act or the next fresh load); (b) on a
timer (no precedent: no line in the tree fades on a timer); (c) Save never dims
and each press asks again (the row's rule says asking again at once meets the
same answer). The drawing (`ProfileEdit`'s `state` chip, `refused`) holds for
all three.

Closed by round 50, act 3 (jakob 2026-11-17, C1 as recommended): the line stands,
and Save stays dimmed with it, until the next staged change or the next opening
of the edit (`ProfileEdit.md`).

### 241 · A staged picture removal has no Undo on the edit · *design* · **filed 2026-11-17** · **closed 2026-11-17**

Round 50 (jakob 2026-11-17, his 8). `Remove picture` stages the removal and the
monogram returns at once; the way back today is leaving the edit (nothing is
signed before the seal). The post edit's withdrawals carry a `Withdrawn:` line
with `Undo` (`EditCompose`); the profile edit has no such line. Options: (a) as
drawn, no Undo — `Change picture` or leaving the edit undoes it; (b) the
withdrawal's form under the picture's row, `Undo` beside it.

Closed by round 50, act 3 (jakob 2026-11-17, C2 as recommended): `Undo` stands where
`Remove` stood, in its style, and unstages the removal; with nothing else staged
the edit is at rest again (`ProfileEdit`'s `state` chip, `removed`).

### 242 · The profile seal's row truncates its longer readings · *system* · **filed 2026-11-17** · **closed 2026-11-17**

Round 50 (the row grammar, item 5). `ActsCard`'s value is one line, ellipsized:
`A new picture, display name, bio and website` and `A new display name, bio
and website, the picture removed` run past the slot at 390 wide (the slot holds
about 30 characters of body-medium beside the 76px label). The drawn readings
fit. A two-line value, or a shorter grammar, is a drawing choice for jakob.

Closed by round 50, act 3 (jakob 2026-11-17, C4 as recommended): the `Profile` row's
value runs on to a second line — `ActsCard`'s row `wrap`, set on that row alone;
`ProfileEditSeal`'s `holds` chip draws the longest reading at `all`.

### 243 · The reading settings' filter sheet stands 131px above its foot · *design* · **filed 2026-11-17** · **closed 2026-11-17**

Round 50 (jakob 2026-11-17, his 10: 16px from the last content to the foot's
hairline). `SettingsReading` raises `FeedFilterSheet` pinned at 88% (`height`,
so the Done row sits under scrolling sections on the feed), but its content is
short, so 131px of empty sheet stand above the foot. The sheet's structure did
not change with the slot (by code reading; the base render was not re-measured).
Meeting the rule there changes the sheet's height, a visible change beyond the
gap: (a) the settings sheet sizes to its content (`maxHeight` 88%), the foot 16
under it; (b) it keeps 88% and the rule names the pinned-height sheet as its
exception.

Closed by round 50, act 3 (jakob 2026-11-17, C5 as recommended): the sheet sizes to its
content up to 88% (FeedFilterSheet's `fit`), its foot 16px under the last section.

### 250 · A card's fault line when no answer came · *design* · **filed 2026-11-17** · **closed 2026-11-17**

Round 51 (the one rule for a refused or failed act, jakob 2026-11-17). On a
card the line stands last with `Retry` at its end, and the card form drawn today
is the copy fault's, `That didn't go through.` with `Retry` for every failure
(`Invites.md`; `Revoke` now its twin). The words-by-answer half would give no
answer its own words, but none exist at card scale: (a) as drawn — `That didn't
go through.` for every card failure, the copy fault's reading; (b) `That didn't
send. Try again.` with `Retry` at its end — says "try again" twice, which the
upload line's note rules out; (c) a short `That didn't send.` — new copy.

Closed by round 51, act 2 (jakob 2026-11-17, B2 as recommended): (a) — a card reads `That didn't go through.` with `Retry` for every failure, no answer and refusal alike; the rule names the card as the one host where both answers read so (copy-voice, *One rule for a refused or failed act*; `NetworkError`, `Invites`).

### 251 · What a seal's gate line reads for a refused upload · *design* · **filed 2026-11-17** · **closed 2026-11-17**

Round 51 (jakob 2026-11-17, his 8: a refused picture reads `One picture didn't
upload.` with `Remove it` alone). The seals' gate line — `One picture didn't
upload. Signing waits for it.` with `Retry`, never `Remove it` on a seal
(`ComposeSealUploading`, `ReplySealUploadFailed`, the edits' gate) — has no
refused reading. Options: (a) the gate keeps its fault reading and `Retry`
re-asks (cannot succeed); (b) the gate reads the refusal with no `Retry`, the
way out being back to the stage that holds the picture, where `Remove it`
stands; (c) the gate line takes `Remove it` on the seal. Blocks drawing the post
edit's refused upload (`EditCompose`'s `upload` chip), whose gate stands on the
same screen.

Closed by round 51, act 2 (jakob 2026-11-17, B3 as recommended): (b) — the gate reads the refusal without `Retry`: the fact alone, `One picture didn't upload.` (`The video didn't upload.` for a clip), since `Signing waits for it.` would wait for ever; Sign stays disabled and Back is the way out, to the stage that holds `Remove it` (`UploadStatusLine`'s `refused`; `AvatarSeal`, `ProfileEditSeal` `upload-refused`; `EditCompose`'s `upload` = `refused`).

### 252 · A hidden person's comment cards in the feed · *design* · **filed 2026-11-17** · **closed 2026-11-17**

Round 51 (Hide on a comment, jakob 2026-11-17). After a hide the feed's law
says "that person's rows leave the feed" (`FeedHidden.md`, `FeedPostMenu.md`);
no sentence names the feed's comment cards. `docs/primitive/feed-ranking.md`
§9.1 reads the hide as "never show me content from X", which would take their
comment cards too. `FeedCommentMenu.md` says the card the hide was made from
leaves with the rest. The sentence for every other comment card of theirs
waits: (a) "their posts and their comment cards leave" (the docs' reading); (b)
posts only.

Closed by round 51, act 2 (jakob 2026-11-17, B1 as recommended): a hidden person's comment cards leave the feed like their posts (`FeedHidden` and the feed menus' aftermath); the threads keep their comments, History, Saved and a profile their own rules.

### 253 · A closed pad's `Signing…` line grows the card · *design* · **filed 2026-11-17** · **closed 2026-11-17**

Round 51 (the hold's wait, jakob 2026-11-17, impl 354). A hold's wait is the
closed ring and no line. A pad closed under `Set` (`PadFailed`'s `closed`,
`SigningAfterClose`) still carries `Signing…` under the face, so the card grows
by that line for the wait — the jump his A23 named, by another door. Not in the
ruling; the question is whether the closed pad's wait takes the ring too.

Closed by round 51, act 2 (jakob 2026-11-17, B4 as recommended): a pad or a dialog over it closed while it signs waits as a hold does — the closed ring, `Signing…` spoken only, no line; the failure keeps its line. One vehicle in the master (`StanceControl`'s `busy` with the pad closed draws as `held`). The other after-Close lines — a profile change under the head, an edit, a post or a reply where it lands, the kept picks' batch — are not this ruling.

### 254 · A Cite composer opened while a draft is kept · *design* · **filed 2026-11-17** · **closed 2026-11-17**

Round 51 (no draft for an untouched composer). `ComposeDraft` keeps one draft
per target, and `Cite in a new post` opens the wizard "fresh at its first
stage". Whether an earlier draft survives a Cite or Mention composer that is
left untouched — or the draft card meets the reader first — is not written.

Closed by round 51, act 2 (jakob 2026-11-17, B5 as recommended, his addition: opening the wizard from Cite or Mention "is just like another door to the wizard"): a kept draft stays as it was when a Cite or Mention composer is left untouched; the doors are written as doors (`ComposeDraft`). What happens when such a door opens over a kept draft is backlog 256.

### 255 · The report sheet carries its failure on the snackbar · *design* · **filed 2026-11-17** · **closed 2026-11-17**

Round 51 (the one rule). `ReportConfirm` answers a refusal and no answer alike
with the shared snackbar `That didn't send. Try again.` — the interim placement
of 2026-10-12 (copy-voice, `Report`). The rule puts a small sheet's failure in
the sheet, its commitment reading `Retry`, the words by the answer, and
`NetworkError` says a failure is never carried on the snackbar. Round 51 changed
only the signing hosts and left it: (a) as drawn; (b) the rule's dialog shape.

Closed by round 51, act 2 (jakob 2026-11-17, B6 as recommended): (b) — a failed report keeps its sheet up, the line above the pair in the answer's words, `Report` reading `Retry`, never the snackbar (`ReportConfirm` and `FeedReportConfirm`, `answer` chip).

### 256 · A Cite or Mention door opened over a kept draft · *design* · **filed 2026-11-17** · **closed 2026-11-17**

Round 51, act 2 (jakob 2026-11-17, B5: Cite and Mention are "just like another door to the wizard"). From New
post, a kept draft's card leads the pick step (`ComposeDraft`); the Cite and Mention edges say the wizard "opens
fresh at its first stage" with the reference riding along (graph, every `Cite in a new post` edge;
`ComposePick.md`). The tree does not say which wins when a draft is kept, nor where the reference goes. Options:
(a) the draft card leads, as from New post; `Continue` resumes the draft and the reference joins it, staged
among its references; `Discard` starts fresh with the reference riding; (b) the draft card leads; the reference
rides only a fresh start, and `Continue` resumes the draft without it; (c) the door opens fresh as its edge
says, the kept draft waiting untouched behind it.

Closed by round 51, act 3 (jakob 2026-11-17, option (a), "as rec"): from Cite, Mention or a tag card's compose glyph with a draft kept, the draft card leads as from New post; `Continue` resumes the draft and what the door brought joins it, `Discard` starts a fresh pick with it riding; with no draft kept the door opens fresh (`ComposeDraft`, `ComposeDraftDiscard`, `ComposeCited`, every door's sidecar and graph edge).

### 260 · The reply composer: the clip and its cover do not fit side by side · *design* · **filed 2026-11-17** · **closed 2026-11-17**

Round 52 (jakob 2026-11-17, decision 4: the cover beside the clip at the same
height and its own shape). The reply composer's clip tile is the comment's
square at 220 × 220 (`ReplyVideo`, `ReplyVideoFailed`); a comment's cover is
square too, so two tiles need 220 + 8 + 220 = 448 against the 342 column.
Options: (a) both tiles shrink to share the column, 167 × 167 each
((342 − 8) ∕ 2); (b) the clip keeps its 220 and the cover stands beside it at
what is left, 114 × 114, the same top, not the same height. Either way the
frame row stays the chooser on this one-screen composer, and the cover tile
shows its choice: what a tap on the tile does here (scroll to the row, or open
the picker as on the edits) is part of the answer. Until then the host keeps
the ringed inset (`MediaThumb`'s `coverSrc`, used nowhere else).

Closed by round 52, act 3 (jakob 2026-11-17, (a), "but why would the cover tap not open the
cover crop here aswell?", then "Yes, both"): both tiles 167 × 167; the cover's tile is a door
— the picker, then the cover's crop locked to the comment's square — as on the edits; the
frame row stays the chooser for frames, a frame never cropped (`ReplyVideo`'s `cover` chip,
`ReplyVideoFailed`). The inset and `MediaThumb`'s `coverSrc` are gone.

### 261 · The post crop opened from an edit: whether the shape row stands · *design* · **filed 2026-11-17** · **closed 2026-11-17**

Round 52 (the C8 back names on the crops' boards). Pictures added to a
published post's edit pass the crop locked to the post's one shape
(`EditCompose.md`, `ComposeCrop.md`). Whether the shape row stands there —
dimmed at the locked shape, or gone as on the cover and comment crops — is not
written, so `ComposeCrop` draws no `opener` chip yet (its arrow's name, `Back to
the edit`, is law). Options: (a) the row goes, the frame at the post's shape;
(b) the row stands, the post's shape selected, the others inert.

Closed by round 52, act 3 (jakob 2026-11-17, "Yes, both"): (a) — the shape row is hidden on
the edit's crop, the stage at the post's shape, drag and zoom unchanged; `ComposeCrop`'s
`opener` chip (`post` · `edit`) draws it and names the arrow and the X.

Replaced by round 53 (jakob 2026-11-17, option C, "yes C and all pictures"): the edit's crop is
the new post's crop — the shape row live at the post's shape, every picture of the post in the
strip, `Crop` on each picture in `EditPicked`; the `opener` chip keeps the names and the strip.

### 262 · A re-framed picture whose upload fails: what `Remove it` takes out · *design* · **filed 2026-11-17** · **closed 2026-11-17**

Round 53 (jakob 2026-11-17, option C). A picture the post already carries uploads again when
the crop re-framed it or changed the post's shape. Its upload can fail or be refused like an
added picture's, and `EditCompose.md` gives `One picture didn't upload.` with `Retry · Remove
it` (`Remove it` alone on a refusal) for "a picture the edit took", where `Remove it` takes the
picture out of the batch. For a re-framed picture that reading would delete a picture the
post carries because its new framing failed. Options: (a) `Remove it` drops the picture from
the post, as for an added one; (b) it drops the re-framing, the published cut-out standing as
it was — the same words, a different act; (c) a re-framed picture's line reads its own door
(new words, to be ruled). Until ruled the edits' failure sentences name the pictures the edit
took, and the drawn fixture (both pictures added in the edit) is unaffected.

Closed by round 53, act 2 (jakob 2026-11-17, (b), "as rec"): a re-framed picture whose upload
fails offers `Retry · Undo`, a refused one `Undo` alone; `Undo` drops the re-crop and the
published picture stands; a picture added in the edit keeps `Remove it`; the same on the
comment's edit (`UploadErrorLine`'s `onUndo`; `EditCompose` and `CommentEdit` `upload` =
`recrop-failed`).

### 263 · Where the crop opened from the edit's picture sheet returns · *design* · **filed 2026-11-17** · **closed 2026-11-18**

Round 53. `Crop` on a picture in `EditPicked` opens `ComposeCrop`; the ruling says the edit
comes back on `Next` and on the back arrow. Drawn by `Describe`'s precedent from the same sheet
(its sheet closes back to `EditPicked`, graph `ComposeDescribe` via 3 / 4): the edit comes
back with the picture sheet over it, as the crop was opened from there (`ComposeCrop.md`,
`EditPicked.md`, graph `ComposeCrop` via 1 / 3, `EditPicked` via 9). Option (b): the sheet is
left and the bare edit comes back. To be confirmed.

Closed by round 57: told to jakob 2026-11-17 and again 2026-11-18, no objection — the crop
opened from the picture sheet returns to the sheet, as drawn by `Describe`'s precedent.

### 264 · The comment edit's door to re-crop a picture it holds · *design* · **filed 2026-11-17** · **closed 2026-11-17**

Round 53, item 5 (jakob 2026-11-17, "Yes, same"): a comment's existing pictures can be
re-cropped on its edit, through `ReplyCrop` (`opener` = `edit`). The law and the crop are
drawn; the door is not. A comment edit's picture is a 56 thumb on `commentEdit.pictures` with
its remove × alone — no sheet like the post's `EditPicked`, no per-picture action line;
`Describe the pictures` (`DescribeCounter`) is the row's one door and opens one sheet for all.
Options, drawn as scratch alternatives (not in the tree): (a) the thumbnail itself is the door,
as `CoverTile` is on the edits (`Change the cover`), spoken by a new name such as `Crop picture
1`, nothing visible changing; (b) a row-level door under the thumbnails, `DescribeCounter`'s
twin, opening the crop on the first picture with the strip holding all — new words, such as
`Crop the pictures`; (c) the post edit's pattern scaled down — `PickedRow` opening a
`PickedSheet` with `Crop` per picture — a new sheet on this edit.

Closed by round 53, act 2 (jakob 2026-11-17, (b), "as rec"): `Crop the pictures` stands directly
above `Describe the pictures`, in its pattern and by its rule — the same words for one picture
as for four, no door on a words comment — opening `ReplyCrop` with every picture of the
comment, the first on the stage; the thumbnails keep their × alone (`commentEdit.pictures.crop`).

### 275 · A deleted account's posts: their menus on its page are law only · *design* · **filed 2026-11-17** · **closed 2026-11-18**

Round 55 (backlog 223's law table). `ProfileDeleted`'s posts, kept or swept
(its `contents` chip), carry a ⋮ whose rows are law — the reader's post menu
whole, the Hide row reading `Hide this account` (`ProfileDeletedMenu.md`:
"the same words every card the account authored shows"; `DELETED_POST`'s
rows) — but no board draws either open. Needs no ruling: one board per
state, `ProfileDeletedMenu`'s page beneath, the round-55 way.

Closed by round 57: `ProfileDeletedPostMenu` (kept) and `ProfileDeletedRemovedMenu` (swept),
the page on Posts beneath, the rows `DELETED_POST_MENU`'s.

### 280 · A removed post or comment in the Everything tab has no drawing · *design* · **filed 2026-11-18** · **closed 2026-11-18**

Round 57. jakob ruled (2026-11-18, profiles (a)) that a profile keeps a removed post or comment
in its place as its mark "on every tab". Posts and Comments draw it; the chronicle does not. The
tree rules one case and draws none: `ProfileDeleted.md:25` — "every act still stands in the
chronicle with its words gone" when an account's content was swept — while the board's
chronicle keeps its words under `contents` = `removed` (readme §13, the round recording the
`contents` chip: "the chronicle on Everything keeps its words"), so the sidecar and the drawing
disagree. The app today keeps the row's verb (`Published a post`, `Commented`) and drops its
second line (impl, seam 371 (c)). Options for a chronicle row whose post or comment was removed:
(a) the row stands, its second line reading the mark's line, `Removed by its author`, in the
quiet voice — the mark where the words were, as every other surface draws it; (b) the row
stands with no second line, the verb alone (what the app does today); (c) the row's door opens
the removed thing's detail, its mark there, with either (a) or (b) on the row. Either answer
also settles `ProfileDeleted`'s swept chronicle.

Closed by round 58 (jakob 2026-11-18, C1 "as rec" — (a) with (c)): the act keeps its card and
its second line reads `Removed by its author`, the card still opening the removed thing, its
mark there — `Profile`'s and `ProfileOther`'s `chronicle` = `removed`, and `ProfileDeleted`'s
swept chronicle under `contents` = `removed`, its sidecar brought to the board.

### 281 · What the profile's Posts figure counts once removed posts stand on the list · *design* · **filed 2026-11-18** · **closed 2026-11-18**

Round 57. The tree says the Posts figure counts "the posts published, never their edits"
(readme §7, `ProfileHeader`) and says nothing of a removed post. The app counts removed posts
today and not pending ones (impl, seam 371 (f)), which agrees with the list since profiles (a).
Nothing contradicts it; the tree is silent. Options: (a) write it as law — the figure counts
every post the person published, a removed one included, the list and the figure agreeing; (b)
the figure leaves removed posts out — the list and the figure then disagree by the marks.

Closed by round 58 (jakob 2026-11-18, C2: "yes ofcourse deleted posts count" — (a)): the figure
counts every post the person published, a removed one included, never an edit (readme §7,
`ProfileHeader`, the profile sidecars). Pending posts stay unspoken.

### 282 · A comment's pointer to a removed post, in a list · *design* · **filed 2026-11-18** · **closed 2026-11-19**

Round 57. On `TagPageRemovedMenuOwn` the page beneath shows @sol's salt maps removed, and
@ada's tagged comment below it still names the post by its title in its pointer (`“Salt maps of
the coast road” — @sol`), the out-of-thread line shape `ProfileComments` draws. The feed's
thread-shape head row has a drawing for a removed target (`FeedCommentShapes`, *answering a
removed post*: `Removed by its author` in the title's place, an empty tile); the line shape has
none. Options: (a) the line reads the removal mark's line in the title's place, `Removed by its
author — @sol`, the thread shape's rule; (b) the line reads `On @sol's removed post`, the feed
card's naming (copy-voice, *A comment's head row*). Until ruled the drawn pointer is the live
one, an inconsistency on one board's page beneath its wash.

Round 59 (jakob 2026-11-18, C3: "for sure not the actual title… figure sth out you can show me")
draws a PROPOSAL on its own branch, `jakob/design/round59-removed-pointers`: a removed thing named
by kind and author, `On @sol's removed post`, and `a deleted account's` for a deleted account's
(copy-voice, *Naming a removed or deleted thing*). Open until he rules.

Closed by jakob 2026-11-19 (B "sound great blessed", C1 "as rec"): the proposal stands as drawn,
its words blessed — (b), `On @sol's removed post`; recorded in round 61.

### 286 · The pointers the round-59 proposal names but no board draws · *design* · **filed 2026-11-18** · **closed 2026-11-19**

Round 59. If the proposal stands, its naming also reaches surfaces it did not draw: the comment
edit's subtitle for a deleted account's target (`Your comment on a deleted account's removed
post.`); the chronicle's opinion / tag / citation rows whose target was removed (`Removed by its
author` under the verb); a post's references sheet and `Cited by` rows for a removed or deleted
thing (`ReferenceRow`'s `removed`, seam 248); and notifications — the `in <title>` line of a
mention or citation from a removed post (`in @mira's removed post`) and a deleted actor's row
(`A deleted account cited your post`?). Each waits for jakob's word on round 59; the last is
not in the proposal (an actor, not a pointer).

Closed by round 61 (the proposal blessed, jakob 2026-11-19): drawn on `CommentEdit`'s `post`
(`deleted`, `swept`), `Profile`'s `act` (an opinion, a tag, a citation on a removed post),
`RefsSheet`'s `target` (a removed post, a deleted account), `CitedBy`'s `citing` (removed, swept)
and `Notifications`' `piece` (`in @mira's removed post`). The cells the blessed table does not
give are 293 and 294.

### 283 · A removed tagged comment on the tag page · *design* · **filed 2026-11-18** · **closed 2026-11-18**

Round 57. jakob's tag-page ruling names a removed tagged post; the page also lists tagged
comments. Derived (impl, seam 371, point 4, to be confirmed by jakob): the switch holds for
every removed row the page lists, a removed tagged comment following it exactly as a post
does — the feed's filter treats its post and comment cards alike. The drawing would be
`CommentCard`'s own mark (as `ProfileComments`' `removed`), under its claim. Not drawn:
the ruling names posts. Options: (a) yes, every removed row; (b) comments stay listed whatever
the switch holds.

Closed by round 58 (jakob 2026-11-18, C4 "as rec" — (a)): `TagPage.md`'s two sentences hold for
every removed row the page lists; `TagPage`'s `comment` = `removed` draws @ada's comment with
`CommentCard`'s own mark under its claim. Its menus are backlog 284.

### 284 · A tagged comment's ⋮ on the tag page: no host list names it · *design* · **filed 2026-11-18** · **closed 2026-11-19**

Round 58. copy-voice *Menu rows* names the tag page among a post's menu hosts but not among a
comment's ("the thread, the feed, History, Saved and a profile's Comments tab"), and no tag-page
sidecar speaks of a comment's ⋮; the board draws the tagged comment's ⋮ with `License terms`
alone (the card's own appended row, no `menuItems` handed). So the menus over another's and your
own removed tagged comment — and the live ones — have no rows the law fixes; not drawn. Options:
(a) the comment rows' host list gains the tag page, as the post rows' does, and four boards draw
it (`TagPageCommentMenu`, `…Own`, and the removed pair) — the rows `CommentMenu`'s and
`CommentMenuOwn`'s, removed or not; (b) a tagged comment's ⋮ on the tag page holds only
`License terms`, as drawn — a doorway card. Recommendation (a): the page is a list of content
cards, and every other list's comment card raises the whole menu.

Closed by round 60 (jakob 2026-11-19, C2 "as rec" — (a)): copy-voice *Menu rows* names a tag page
among the comment rows' hosts; `TagPageCommentMenu`, `…Own`, `TagPageCommentRemovedMenu` and `…Own`
draw the four menus over the page, each its profile twin's rows.

### 285 · `MediaAttachment`'s `maxHeight` has no caller left · *system* · **filed 2026-11-18** · **closed 2026-11-19**

Round 58, item 6 (jakob 2026-11-18, the hand test: a shown comment's media is a square at the
column's width, no height cap). `CommentCard` was the one surface passing `maxHeight`
(`220px`); it passes none now, and the prop's comment in `MediaAttachment` ("a comment's inset
pictures — passes its own bound here") and `MediaGallery`'s pass-through describe a caller that
is gone. Options: (a) retire the prop and its comment; (b) keep it as an unused door. Not done
by the lane: the brief kept the masters as they are.

Round 60 (brief: option (a)) found two callers left, so the prop was NOT retired: the post-MVP
chat bubble's media (`designs/postmvp/screens/_shared.jsx:1163`, `maxHeight="220px"`, every
chat board with a picture) and the sensitive veil's component card
(`components/honesty/sensitive.card.html:36`, `200px`). Retiring it moves both drawings, which
round 58 left as drawn (RULINGS 2026-11-18 ~18:00: the post-MVP chat boards not covered). The
two comments now name these callers. Options: (a) retire the prop AND drop both caps — the chat
media and the card stand at their true shape (a drawing change, jakob's); (b) keep the prop for
those two, as now; (c) retire it from the masters and draw each cap in its caller.

Closed by round 61 as KEPT (jakob 2026-11-19, C "all fine" on round 60's told list, "the kept size
setting" — (b)): the prop stays for its two callers, the post-MVP chat media and the sensitive
veil's card; nothing to build.

### 287 · Does the Posts figure count a still-settling post? · *design* · **filed 2026-11-19** · **closed 2026-11-19**

Round 60. A still-settling post now stands on every profile's Posts tab (jakob 2026-11-19, C3), and
the figure's law says it counts every post published, a removed one included, "so the figure and
the list agree" (readme §7 `ProfileHeader`, `ProfileHeader.jsx:50`, `ProfileHeader.prompt.md:22`,
`Profile.md:15`, `ProfileOther.md:11`, `ProfileDeleted.md:31`, `ProfilePosts.md:13`,
`ProfilePostsOwn.md:9`) — silent on settling, and its "agree" clause now implies the settling post
counts. The app counts landed posts only (impl seam 371 (f)). Options: (a) the figure counts a
settling post too, so figure and list agree; (b) the figure counts landed posts only and the "agree"
clause names the exception.

Closed by round 61 (jakob 2026-11-19, B1 "as rec" — (a)): the figure counts a still-settling post,
written in the eight places above. The `posts` = `none` copies of `ProfilePosts` and
`ProfilePostsOwn` now read `0` over their empty list.

### 288 · A still-settling comment or act on the Comments and Everything tabs · *design* · **filed 2026-11-19** · **closed 2026-11-19**

Round 60. "The profile should not lag behind" was ruled for the Posts tab. What the tree says
today: Everything — `Profile.md:31` "a chronicle card reads Still settling GIVEN its act still
pends" (the own profile; `ProfileOther.md` is silent); Comments — `ProfileComments.md` and
`ProfileCommentsOwn.md` are silent on a new comment that has not landed, and
`ProfileCommentsMenuOwn.md:17` lets an edited own comment settle in place wearing `Still settling`.
Options: (a) every tab lists a still-settling thing, own and anyone's, wearing `Still settling`, as
the Posts tab now does; (b) the Posts tab alone; (c) as (a) for the reader's own profile only.

Closed by round 61 (jakob 2026-11-19, B2 "as rec" — (a)): `ProfileComments` and
`ProfileCommentsOwn` draw `comments` = `settling` (the thread's landed reply, `Still settling`,
`now`); `Profile` and `ProfileOther` draw `chronicle` = `settling` (`ContentRow`'s `pending`, the
newest act); the law in the four sidecars.

### 289 · The keyboard rule: three surfaces the board's field count does not settle · *design* · **filed 2026-11-19** · **closed 2026-11-19**

Round 60, item 7 (jakob 2026-11-19, the split). Each pinned surface got its sentence from its
board's count of text fields, except: `CommentEdit` — one text field (`Words`) beside pictures,
tags and citations, which by the count rides, while the ruling's list names the comment edit
among the several-fields surfaces; `ComposeDetailsWords` — a words post's details step holds only
`Title`, one field, while the ruling names "the details step" (its media boards hold Title and
Description, and `ComposeDetails.md` got the several-fields sentence GIVEN both stand); the
opinion pad's typed values — number fields plus a commit, several fields by the ruling, with no
board or sidecar of their own to carry the sentence (the readme paragraph alone carries it). Also:
`EditWords` holds `Title` and the words, two fields, so it got the several-fields sentence though
the brief listed it among the one-field stages. Options per surface: (a) the board's count, (b) the
ruling's list.

Closed by round 60 (jakob's approved text of 2026-11-19 names "comment edit, post edit, profile
edit, the details step" as the surfaces whose buttons stay under the keyboard, and "the text
post's words, the reply, a one-field sheet" as the ones whose button rides): a named surface keeps
its named side, and the count of text fields decides only where the text names nothing.
`CommentEdit` and `ComposeDetailsWords` keep their foot under the keyboard, `EditWords` too; the
opinion pad's typed values stay in the readme paragraph alone (readme, *Spacing and layout*).

### 290 · Another's profile figures fit at 390 by 0.6px · *system* · **filed 2026-11-19** · **closed 2026-12-03**

Round 60. Measured on the rendered master: another's labels need 261.4px and the column beside the
avatar is 262 at 390, so the constant had to take 16.375rem (262px) — the half-rem step (264) would
move another's figures under at 390. A renderer whose text measures 0.6px wider spills there.
Options: (a) leave it, the two clients mirroring the measured constant; (b) a figures gap or label
decision that buys room (jakob's: it moves boards).
Closed by jakob 2026-12-03, question 34 (as recommended): left as it is, both apps mirroring the measured width.

### 292 · The pick tray's remove targets are still cut by the row · *system* · **filed 2026-11-19** · **closed 2026-11-19**

Round 60. `MediaThumb`'s own clip is gone, and on `ReplyPictures` (88 tile) and `CommentEdit`
(56 tile) a point 8px outside the tile's top-right corner now hits the remove button (it hit
nothing at `b55f2fb31`). On `ComposePicked` (48 tiles, 8px apart) the same probe still misses:
the row that holds the tiles scrolls sideways, and a sideways scroller clips its vertical overflow
too, so the overhang above the row is cut there; and between tiles the next tile, painted later,
takes the overlap. Options: (a) the row gains top padding equal to the overhang (moves the
board); (b) leave the board's row clip as a drawing convenience and say so (the clients build
the whole target); jakob's if it moves pixels.

Closed by round 61, measured on the rendered boards (`r61/target.mjs`). On `ComposePicked` every
probe lands on `PickedSheet`'s scrim, which no tap beneath it passes, so that board was never the
measure; on `ComposePick` (three tiles, no clip) a point 8px above and right of a tile's corner, 6px
above its top and 4px into the gap all hit the button. Two things did cut the target: the full
tray's `clip` (`ComposePickedErrors`) was `overflow: hidden`, which clips both axes and cut the
13px above the row — it is now `overflow-x: clip`, the band's edge alone; and 3px into the next
tile, the next tile (painted later) took the overhang — the remove button now stands at `zIndex:
1`, below every bar, sheet and wash. Every probe inside the target hits it; every board is
pixel-identical to `7e0b3a086` at its default state.

### 291 · A rate-limited upload has no words in the law · *design* · **filed 2026-11-19** · **closed 2026-11-19**

Round 60 (impl seam 380, 4). copy-voice *Faults by code* names `RATE_LIMITED`'s hosts
(`copy-voice.md:1657-1663`: sign-in, registration, the reset, the token confirms, the email change)
and gives a form's line in SignInError's slot; an upload is not among them. The upload law
(`copy-voice.md:706-729`) splits a fault that keeps `Retry` from a refusal "retrying cannot change";
a rate limit passes, so the built reading — retryable, `One picture didn't upload.` with `Retry` —
follows that sentence's reason, but no line names the code. Options: (a) write it: a rate-limited
upload is the fault shape, keeping Retry; (b) a line of its own, `Too many tries. Wait a little,
then try again.` beside Retry.

Closed by round 61 (jakob 2026-11-19, told, "all fine" — (a)): copy-voice *A clip that didn't
upload* and *Faults by code* (`RATE_LIMITED`) name the upload on the fault side, its line with
`Retry`; no new words.

### 293 · A chronicle aside that names a deleted account without `on` · *design* · **filed 2026-11-19** · **closed 2026-11-23**

Round 61. The blessed table gives `on a deleted account` for an opinion's (and so a walk-back's)
aside. Two chronicle verbs carry the bare handle as their aside, with no `on`: `Mentioned`
(`@ada`) and `Vouched for` (`@rafa`) (copy-voice *The chronicle's verbs*). Once that account is
deleted the table gives no cell, so neither is drawn or written. Options: (a) the fragment alone,
`Mentioned` `a deleted account` · `Vouched for` `a deleted account`, the opinion's aside less its
`on`; (b) the aside dropped, as `ContentRow`'s `redacted` drops it, the verb standing alone; (c)
`this account`, the label's own lowercase word. Recommendation (a): the one fragment the table
already blesses, and it keeps saying whom the act was toward.

Closed by round 62 (jakob 2026-11-23, B3 = (a)): `Mentioned` `a deleted account` · `Vouched for` `a
deleted account` (copy-voice *Naming a removed or deleted thing* and *The chronicle's verbs*;
`ProfileOther.md`), drawn on `ProfileOther`'s `aside` chip, the mention wearing the reserved disc.

### 294 · A deleted account's notifications · *design* · **filed 2026-11-19** · **closed 2026-11-23**

Round 61 (backlog 286's last: "an actor, not a pointer"). Every notification is a sentence with
the actor's handle as its subject (`Notifications.md`); once the actor's account is deleted the
blessed table gives no subject. Not drawn. Options: (a) `A deleted account cited your post`, the
fragment capitalised at the sentence's head, the reserved disc in the picture's place; (b)
`ContentRow`'s `redacted` as it is — `Deleted account` alone, the act's words dropped (it loses
what happened); (c) the account's rows leave the list once it is deleted (a notification is not
graph structure, but it is still the record of an act). Recommendation (a). The same row's `in …`
line for a deleted account's swept piece would read `in a deleted account's removed post`.

Closed by round 62 (jakob 2026-11-23, B4 = (a)): every kind's sentence opens `A deleted account` in
the actor's place, the rest as it stands, the empty disc in the picture's place and a face kept; a
swept piece reads `in a deleted account's removed post` (`Notifications.md`, copy-voice; drawn as
`Notifications`' `actor` chip).

### 295 · A comment's references sheet has no board · *system* · **filed 2026-11-19** · **closed 2026-11-23**

Round 61 (impl seam 380: "a comment's tags line and its refs sheet"). The comment's tags line is
registered (`…commentCard.tagsLine`, `.tag`, `.counts`); its count opens the tags-and-references
sheet, and no board draws that sheet over the thread — the post's own sheet (`RefsSheet`) is
drawn but unregistered (it exports no `NODE`), so there is no path to follow for a twin. Options:
(a) register `RefsSheet` under `postDetail` (a `refsSheet`, its `title`, its rows) and draw the
comment's sheet over the thread as `CommentCitedByEmpty` stacks its sheet, both naming one sheet
told apart by board; (b) register the post's alone and leave the comment's to the clients, who
build it from the same master.

Closed by round 62 (jakob 2026-11-23, B5 = (a)): `RefsSheet` registers under `postDetail`
(`refsSheet`, `title`, each `tag` keyed by its name, each `reference` by its place) and
`CommentRefsSheet` draws the comment's sheet over the thread under the same paths; the thread's
reference counts lead to it.

### 296 · Where a tag's or a citation's chronicle act opens · *design* · **filed 2026-11-19** · **closed 2026-11-23**

Round 61. copy-voice *The chronicle's verbs* gives a tag's and a citation's acts their words and
discs, and no sidecar says where their card opens; `Profile`'s `act` chip draws them, removed
target and all, inert like the opinion's act, so nothing is claimed. Options: (a) the tagged or
cited thing's detail (its mark there once removed), as a published post's act opens its post; (b)
inert, as an opinion's act.

Closed by round 62 (jakob 2026-11-23, B2 = (a)): a tag's or a citation's chronicle card of a post
opens the tagged or cited post's detail, its mark there once removed (`Profile.md`,
`ProfileOther.md`, `ProfileDeleted.md`, `ProfileOtherHeld.md`); `Profile`'s `act` chip draws both
cards as doors. A comment's (`Tagged a comment`, `Cited a comment`) is backlog 300.

### 297 · A pending act's place when it is not the newest · *design* · **filed 2026-11-19** · **closed 2026-11-23**

Round 61. The chronicle is newest first and a pending act wears the age `now`; the drawings settle
the newest act (`Profile`, `ProfileOther` `chronicle` = `settling`), so the order holds. The Posts
tab's settling copy draws the second post with `now` below a `2h` post (`ProfilePosts`), and the
Comments tab's, its twin, the second comment `now` below a `1d` one (`ProfileComments`) — each
reads out of order. Options: (a) a pending thing stands at the head of its list, wherever its
landed twin would stand; (b) it keeps its place in the order by its signing time, its age `now`
until it lands. Drawing-level: jakob's.

Closed by round 62 (jakob 2026-11-23, B1 "in signing order"): a still-settling thing stands at the
head of a newest-first list, newest signed first among the settling ones, and closes an oldest-first
reply branch, taking its place in the order when it lands (`ProfilePosts.md`, `ProfilePostsOwn.md`,
`ProfileComments.md`, `ProfileCommentsOwn.md`, `ReplyEntry.md`; the clock is the docs',
`api-spec.md:226-232`). The four tabs' `settling` draws it at the head, `settling-two` two of them
(`now`, then `3m`). The Everything tab's settling rows stand as they were (backlog 298).

### 298 · The Everything tab's settling rows against the landed-only chronicle · *design* · **filed 2026-11-23** · **closed 2026-11-23**

Round 62. Two passages disagree. The design, round 61 (jakob 2026-11-19, B2 (a)): a still-settling
act shows on every tab of every profile — `Profile.md:31`, `ProfileOther.md:27` ("a chronicle card
stands among the landed ones and reads Still settling under its age GIVEN its act still pends"),
drawn as `Profile` / `ProfileOther` `chronicle` = `settling` (`profile.chronicle.act.pending`). The
docs, `docs/implementation/api-spec.md:242-243`: "The chronicle takes no such argument: the record
set has no pending namespace, so a record is listed exactly when it is ordered fact" (open-questions
Q41, `open-questions.md:263-264`). Impl holds the Everything tab's settling rows (seam 408). Not
resolved here: jakob's.

Closed by round 63 (jakob 2026-11-23, point 6 (a), the docs to change — impl writes the api-spec
sentence): the Everything tab shows a person's still-settling posts and comments, in their place by
newness, and every other act once landed (`Profile.md`, `ProfileOther.md`); the drawn settling act is
a published post, so nothing is redrawn.

### 299 · A long tag outside lists — the places held for jakob · *design* · **filed 2026-11-23** · **closed 2026-11-23**

Round 62 built the list places (the chronicle aside, Explore's recent row, the seal's Tags row, the
filter sheet's `One tag` chip). The census (`tmp_dev/2026-11-23-design-round62/census-long-tags.md`)
found these, none touched: (O-title) the tag page's own title — `PageHeader` with a `#tag` title
overflows one line (its wrapper gets `minWidth: 0` only for an `@handle`, `PageHeader.jsx:35, :38`;
law `PageHeader.jsx:68-73` says "…"; jakob's words say the full name wraps on its own page; impl
seam 406, (a) the header wraps / (b) a wrapping heading under it); its `notFound` copy holds an
illegal name (O6). (O1) the composer's tag pills (`TopicRemovable`): wrap at hyphens inside the pill,
an unbroken name overflows. (O2) a tag inside wrapping text — snackbars and dialogs break anywhere
(`overflowWrap: anywhere`), `WithdrawnLine` and the pad's sentences wrap at hyphens or overflow;
case 3 does not say whether a tag is a name unit. (O3) the tag pad's sheet title (`SheetTitle`):
wraps at hyphens, overflows unbroken. (O4) the score trace's topic block (`QuotedRow` title): breaks
anywhere. (O5) the search field holding a long typed tag: static ellipsis, the live input scrolls.

Closed by round 63 (jakob 2026-11-23, points 3 (b) and 4): the tag page's header cuts the title on
one line and the whole name stands under it as a wrapping heading when it is too long (`TagPage`'s
`name` chip, `tagPage.name`); the not-found header cuts too. Everywhere else a tag is one line —
the composer's pills and their tags sheet (`TopicRemovable`), the tag pad's title (`SheetTitle`'s
`cut`), and inside wrapping text a tag is one unit as a handle is (`nameInText`: snackbars, dialogs,
the withdrawn line, the pad's sentences, the trace's topic block). Measured at 360 px with both
128-character names. O5 (the live search field) is not a list and stays as drawn.

### 300 · Where a comment's tag or citation chronicle act opens · *design* · **filed 2026-11-23** · **closed 2026-11-23**

Round 62. jakob's B2 (a) opens the tagged or cited POST from its chronicle act; copy-voice also
names `Tagged a comment` and `Cited a comment` (*The chronicle's verbs*), and backlog 296's option
(a) said "the tagged or cited thing's detail". No board draws a comment's act. Options: (a) the
comment in its thread, landed on, as a comment reference row opens (`RefsSheet.md`); (b) inert.

Closed by round 63 (jakob 2026-11-23, B2 = (a)): `Tagged a comment` / `Cited a comment` opens the
comment in its thread, landed on (`Profile.md`, `ProfileOther.md`, `ProfileDeleted.md`,
`ProfileOtherHeld.md`). No board draws a comment's act.

### 301 · A long settings value on a board · *design* · **filed 2026-11-23** · **closed 2026-11-23**

Round 62. `SettingsRow`'s value now ends in "…" with its label whole (jakob 2026-11-23, E10),
measured with an injected 68-character address at 360 px (value 195 px wide, cut; label 35 px,
whole). No board draws a long value: the tree's longest address is `noor@fieldmail.org`, and a long
one is a new string. Options: (a) a `value` chip on `Settings` with an address jakob names; (b) the
measurement stands as the proof.

Closed by round 63 (jakob 2026-11-23, B5 = (b)): the measurement stands as the proof; no board draws
a long value.

### 302 · Two settling cases impl kept: a hidden account's own profile, a settling post removed before it lands · *design* · **filed 2026-11-23** · **closed 2026-11-23**

Round 63 (impl seam 412). Impl lists, as today: (1) a hidden account's still-settling entry on its own
profile; (2) a still-settling post removed before it lands, listed with both marks. What the tree says:
(1) `ProfileOtherHidden.md` — nothing on the profile marks that the person is hidden, and every part
of it still opens; the list rules (`ProfilePosts.md`, `ProfileComments.md`) carry no exception for a
hidden person, so the entry is listed as on any profile — the law covers it by having no exception,
not by a sentence. (2) Nothing says it: the removed rules (`Removed by its author`, the mark in the
content's place) and the settling rules (`Still settling`, the score slot bare) are written apart, and
no sentence or board puts both on one card, nor says whether a removal can land before the post does
or which mark yields. Open: whether (2) is reachable at all (a removal is an act on a landed post?),
and if so what the card reads. Options: (a) both marks, the removal's in the content's place and
`Still settling` under the age, as impl lists it; (b) the removal waits for the post to land, so the
case never stands.

Closed by round 64 (jakob 2026-11-23, B4 = (a)): both marks — the removal's mark in the content's
place and `Still settling` where every settling card wears it, over the action row (`PostCard`'s own
place for it; "under the age" above was the lane's gloss, not the master's), its score slot bare
(readme §9; `ProfilePosts.md`, `ProfilePostsOwn.md`). Drawn: `ProfilePostsOwn` chip `posts` =
`settling-removed`. (1), the hidden account's own profile, needs nothing: the list rules carry no
exception.

### 303 · Where a failed attach of the applicant's own key stands · *design* · **filed 2026-11-23** · **closed 2026-11-23**

Round 63, item 7 (jakob 2026-11-23, point 5 (a)): the law is written (`ApplicantFeed.md` — the house
line `That didn't go through.` with `Retry`, never a fresh key, never "another account"), and the
card `This browser's key belongs to another account` is retired. Not drawn: no applicant board
carries the house line with Retry, so there is no twin. Impl places it where the key card stands
(seam 412). Options: (a) on `feed.keyCard`, its `Create my key` giving way to `That didn't go
through.` and `Retry` (the Invites copy fault's shape, `SigningPending row` inside a card), the
title and body as they stand — but `Create your key` then titles a key that exists; (b) as (a) with
a title for a key that exists and is not attached (a new string, jakob's); (c) the feed's snackbar,
`That didn't go through.` with `Retry`, the key card absent while the key waits. Recommendation (a)
with jakob ruling the title.

Closed by round 66 as (b) (jakob 2026-11-23, "Attach i guess and body is fine"): `ApplicantFeed`'s
`keyCard` chip at `attach` titles the card `Attach your key`, its body `Your key is on this browser.
It hasn't reached your application yet.` (the app: `…is in this app…`), and `Create my key` gives way
to `That didn't go through.` with `Retry`, `feed.keyCard.attachFault`.

### 304 · Which handle the bare feed's borrowed view speaks · *design* · **filed 2026-11-23** · **closed 2026-11-23**

Round 63, item 4. The genesis moderator's view is `@genesismod` on `TagPage` and `ProfileOther`
(`GUEST_VANTAGE`, stance-control *A guest's view*), but `FeedBare`'s band names `@noa` (Noa
Lindgren) as the same view. Round 63 speaks `FeedBare`'s anchors as `@noa's opinion on this post`,
the board's own band. Options: (a) one handle for the genesis moderator on every guest board
(`genesismod`, the band re-fixtured); (b) keep each board's own. Also not drawn: `Main` (an invite
link's issuer, `@mira`) draws no borrowed opinion either; the law (`Main.md:11`) holds the same.

Closed by round 64 (jakob 2026-11-23, B2 = (a), "genesis_mod"): the genesis moderator's view is
`@genesis_mod` on every guest board — `TagPage`, `ProfileOther` and `FeedBare`, whose band and anchors
now name it (`GUEST_VANTAGE`; the band's display name the tree's `Genesis Moderator`). On a profile
the wide anchor cuts `@genesis…'s opinion` (390 px) and `@ge…'s opinion` (360 px), as it cut the
old handle; on a tag page it stands whole (158 px). `Main` stays the issuer's view.

### 305 · A comment's media on History and Saved — the registry's one-chip rule · *design* · **filed 2026-11-23** · **closed 2026-11-23**

Round 64, item 5 (impl seam 424). `profile.comments.commentCard.media…` is registered (`ProfileComments`
chip `comments` = `pictures` / `clip`); `history` and `saved` are not. Their one comment card, @tobias's
(`TOBIAS_COMMENT_ID`), is already drawn three times by the `pick` chip (`PickCopies`), and the chip-copy
law (`node-paths.mjs`, ruling 39) lets a keyed instance repeat under ONE chip only, with no chip copy
nested in another's. Options: (a) the boards' `pick` chip takes `pictures` and `clip` too, a chip naming
two kinds of state; (b) a `comment` chip that draws @ada's tagged comment (`ADA_TAGGED_COMMENT_ID`, the
tag page's and the profile's media comment) in @tobias's place, the pick copies hidden — a different
comment on the board; (c) widen ruling 39 so a keyed instance may repeat under each of two chips whose
copies never show together — a build-law change, his. Until ruled impl knows the card emits
`history.commentCard.media`, `.media.frame` (`<id>/<n>`), `.media.frame.soundDisc`, `.media.dots`
(the same on `saved`) and registers none.

Closed by round 65, as (b) inside ruling 39: the `comment` chip on `History` and `Saved` (`none`,
`pictures`, `clip`) draws @ada's tag-page comment as the feed's card in @tobias's place, the `pick`
copies standing only at `none`, and registers `commentCard.media`, `.media.dots`, `.media.frame`
(`<id>/1`, `<id>/2`) and `.media.frame.soundDisc` (`<id>/1`) under `history` and `saved`.

### 306 · The feed score @ada's media comment wears on History and Saved · *design* · **filed 2026-11-23** · **closed 2026-11-23**

Round 65, item 1 (backlog 305 (b), seam 424). On `History` and `Saved` the comment is the feed's own
card (`CommentFeedCard`), and its row reads the opinion, then the score (`History.md`: "the figure the
latest fetch of its thing found — … a dash only where that fetch found none"; `Saved.md`: "the figure
the same card wears on the feed"). The tree gives @ada's tagged comment (`ADA_TAGGED_COMMENT_ID`) no
score: `TagPage` and `ProfileComments` draw it as a list card, which carries none. Its head row has
words (`Salt maps of the coast road` over `@sol`, the feed's card answering @sol's post). Options:
(a) the place's figure, `12.40`, the @tobias card's; (b) a figure jakob names (a new string); (c) the
dash, History's "found none" (Saved has no dash case). Recommendation (a): no new string, and the
board's other states keep every pixel.

Closed by round 65 as (a), a sample fixture: the comment wears the place's figure, `12.40`, on both
boards (`CommentMediaCopies`).

### 307 · The pixel harness renders a board two ways under load · *system* · **filed 2026-11-23** · **closed 2026-11-24**

Round 65, item 2. Round 64's unexplained differences are the harness, not the boards: one render in
fifteen to twenty, with four renders running at once, comes out a few pixels off on BOTH trees
(`152cddc34` and `ca0e6e7e5`, whose board text differs only by the hover gate). `CommentCitedByEmpty`
(`120a3741…` against `6d95e128…`): 15 px, ±1–4 levels, on the antialiased edges under the sheet's
scrim — the author avatar's circle (x 39–42, rows 406, 407, 429) and the veil's top corners (x 39–42
and 346–347, rows 442, 443). `SeveranceConfirm` (`d6dc2c08…` against `a3412bb4…`): 7 px on the `Keep
it` pill's rim (x 325–328, rows 552–557, and x 237 row 573). Round 64's reading of 14 px on "the
review overlay's badge rim" came from `diffbox.mjs`, which keeps the flow badges; with them stripped,
as the proof renders, the wobble is the pill's own rim. Over 100 serial renders never wobbled;
`--num-raster-threads=1` does not stop it. Separately, about one render in fifty loses Figtree (the
Google Fonts fetch errors) and the whole board draws in the fallback face. And no picture paints in
the harness: a board names its images bare (`post-photo.jpg`), the canvas runtime finds them in
`img/`, and the harness's `<base>` is the board's folder, so every image is broken on both sides and
a proof cannot see a picture change. Options: (a) the proof re-renders a differing board once before
it reports a difference; (b) serve Figtree to the harness locally; (c) both, and the harness's base
at `img/`. Recommendation (c).

Closed by round 67 as (c), in a repaired copy of the harness: dev-state
`tmp_dev/design-orchestrator-tools/pixel/` (`pixel.mjs`, `run-node.sh`, `README.md`; round 49's
files unchanged). A differing combination renders both sides once more and differs only if no
render of one side matches one of the other, the report naming each that needed it; Figtree comes
from `design/assets/fonts/figtree.ttf` by request interception, and nothing reaches the network;
the page's base is the tree's `img/`; an unknown chip or a bad value stops the run before it
renders (the default state is `geek=off` or `""`). Under eight proofs at once, 3 of 60
`SeveranceConfirm` comparisons wobbled once and all matched on the second render.

### 308 · How the CoGra mark sits in a 24–40 px avatar disc · *design* · **filed 2026-11-23** · **closed 2026-11-24**

Round 66, item 3 (jakob 2026-11-23, "logo split ofcourse"). The rule is written (readme §4,
*Imagery*: the three `system` accounts wear the mark; a person's account its own picture), but the
brand guideline draws the mark two ways only — standing alone (`primary` letter, `primaryContainer`
pick; `brand-mark.html`) and as the rounded-square tile at 96/48/32 px (`primaryContainer` ground,
`onPrimaryContainer` ink, `surface` pick; `brand-tile.html`) — and no disc. So `FeedBare`'s band
still draws the sample `@genesis_mod` with the monogram `G`, the one place the tree draws that
account (no guest board draws the view's disc elsewhere, and `ExploreSearch` draws no genesis
result). Options, shot at 24 / 32 / 40 px light and dark (dev-state
`2026-11-23-design-round62/r66/shots/item3-mark-options-*.png`): (a) the tile (`icon.svg`) clipped
round — the mark inside the circle the Android adaptive icon keeps clear of any launcher mask; (b)
the mark alone on the monogram's own `secondaryContainer` disc, at the tile's scale (0.84) — low
contrast in dark; (c) the mark alone on `surface` with the field hairline, at the tile's scale.
Recommendation (a): the brand's own small-size form, legible at 24 px in both themes.

Closed by round 67 as (a) (jakob 2026-11-24, "(a) orange tile"): the mark as an account's picture
is `icon.svg` filling the disc, clipped round, at every size and in both themes (readme §4
*Imagery*; `MonogramAvatar`'s `mark`, the tile copied verbatim). `FeedBare`'s band draws
`@genesis_mod` so at 24 px in place of the monogram `G`.

### 309 · The references sheet when its read fails · *design* · **filed 2026-11-24** · **closed 2026-11-30**

Round 67, item 5 (impl seam 451.1). Impl builds the failed read of `RefsSheet` and `CommentRefsSheet`
as "the thread sheet's house line" over an outline `Retry` in the rows' place, but the tree draws no
failed read of the thread sheet: no `postDetail.threadSheet` fault path, no board, no sidecar line.
The nearest drawn twin is the tag picker's results fault (`TagPicker` `state` = `fault`): in the rows'
place, `Can't reach the server — tags can't load right now.` over an outline `Retry` (`fault`,
`fault.retry`); the search picker's is the same with `results`. Options: (a) that shape with the noun
form `Can't reach the server — references can't load right now.` (a new string, his); (b) that
shape over `TransportError`'s default line `Can't reach the server. Check your connection and try
again.` (existing words, but beside `Retry` it says try again twice); (c) draw the thread sheet's
own failed read first (`… comments can't load right now.`, an existing line) and the references
sheet as its twin. Recommendation (a).
Closed by round 72 (jakob 2026-11-30, 9: `references`): (a), drawn as both sheets' `load` chip
`failed`, `postDetail.refsSheet.fault` and its `retry`, the sheet at its final height (6).

### 310 · The posts tabs' next page that does not arrive · *design* · **filed 2026-11-25** · **closed 2026-11-25**

Round 68, item 2 and addendum 1 (impl seam 463.3). Drawn on all four card tabs as the `load` chip's
`more`, `Notifications`' twin: `Couldn't load more — Retry` below the last card, keyed `more` under
`profile.posts.moreFault` and `profile.comments.moreFault`. At `more` the board draws the list's foot,
the head and the tab row standing: `ProfilePosts` hides its first post and keeps the second;
`ProfilePostsOwn` hides the gallery post and keeps the board's shortest sample, `SOL_SECOND_POST`
landed.
### 311 · The Everything tab's next page that does not arrive — registered · *design* · **filed 2026-11-25** · **narrowed 2026-11-30**

Round 68, item 2. The chronicle's failed next page is drawn only on `ProfileMoreFailed`, a board of its
own that registers nothing (pattern-exemplar exempt); `Profile` and `ProfileOther` carry no `load`
chip, and `profile.chronicle` has no `moreFault`. The comments tabs' `more` (round 68) is the twin to
copy: a `load` chip on both boards with `more`, the row at the chronicle's foot through
`ProfileOwnBody`'s `tail` (`ProfileOtherBody` has no such slot yet), keyed `more` under `profile.chronicle`. Held for the word that it is wanted;
the first page's fault needs a noun from jakob (462.1).
Round 72 drew the first page (jakob 2026-11-30, 10: `this activity`) as `Profile`'s and
`ProfileOther`'s `load` chip, `profile.chronicle.loading` and `.moreFault`; the next page stays open.
### 312 · `TagPage`'s middle sample name draws the fit rule's 390 result as fixed numbers · *system* · **filed 2026-11-25** · **closed 2026-12-29**

Round 69, item 5 (impl seam 471.4). The `name` chip's `middle` draws the heading at `17px` on `22px`
(`tagHeadingSize`, `tagHeadingLineHeight` in `TagPage`'s `VALS`): the fit rule's result at 390 wide,
written as numbers. The board cannot show the rule's result at 360 (16 px on 20) or at 412 (18 px on
23), and at 360 the board's own render breaks the name to three lines against its two-line rule. The
sidecar's fit rule (`TagPage.md`, `tagPage.name`: the largest whole pixel from 22 down that holds two
lines, never below 12, leading round(size × 28 / 22)) is the law; the drawn numbers are a 390 sample.
No change now.
Closed 2026-12-29: the fit rule is the law (`TagPage.md`, `tagPage.name`), the drawn numbers its result at 390.
### 313 · The reel's `That didn't sign.` over a bright frame · *design* · **filed 2026-11-30** · **closed 2026-12-03**

Round 70, item 1's sweep (the research's section A, row 3). On `Reel` the unsigned stance line draws
`That didn't sign.` in `--text-failure` on the rail's plate, `rgba(0,0,0,0.6)` over the video
(`Reel.jsx:159`; the reel is `data-theme="dark"`, so the ink is `#ff6b95`). Over a black frame it
reads 7.79:1; over a white one the plate is `#666666` and it reads 2.13:1, under §10's 4.5:1. The plate's
white text is checked against the lightest fixture photograph (readme §4); the error ink inside it is
not. Not the olive register, so not changed in round 70. Two ways that pass, both drawing-level: a
darker plate under the line, or the line in the plate's white (5.74:1 on the worst-case plate), the
words and `Retry` saying the failure as on the olive cards.
Ruled by jakob 2026-12-03, question 32 (a): the line in the plate's white, the words and `Retry` saying the failure. Drawn in round 82.
Closed by round 82: `Reel`'s `unsigned` draws the line and `Retry` in the plate's white, 5.74:1 over a white frame, 21:1 over black.

### 314 · Sample post titles in a person's voice that still carry a long dash · *design* · **filed 2026-11-30** · **closed 2026-11-30**

Round 70 (jakob 2026-11-30: "NO HUMAN USES LONG DASHES! ESPECIALLY NOT IN A POST TITLE"). The intro's
titles carry none now, but `Low tide at six tomorrow — anyone walking the flats?` stands as `@tobias`'s
sample post on other boards: `TOBIAS_POST` (`_shared.jsx`, the post every board drawing it shows), the
list at `_shared.jsx`'s `{ kind: "post", … by: TOBIAS }` row and `RefsSheet`'s third reference. Each
needs a new title without a dash, his to give or to bless; the product's own copy keeps its dashes.
Round 71 found one more in a person's voice, a description: `SOL_POST`'s `Rubbings from three weekends
at low tide — paper against the salt crust, …` (`_shared.jsx`, on every board drawing @sol's post), and
the edit's field copy of it (`EditComposeBody`'s Description).
Closed by round 75: every sample text in a person's voice on the canonical boards, the masters and
their examples is written without one (`Low tide at six tomorrow, anyone walking the flats?`, his
own; @sol's description `…at low tide. Paper against the salt crust, …`), each a proposal for him to
bless; the post-MVP tree's go to 334.

### 315 · A hold that did not sign: its row line, or also the `Didn't sign` page · *design* · **filed 2026-11-30** · **closed 2026-12-03**

Round 71, item 3 (jakob 2026-11-30, 16b + 22). A failure after a closed surface is a row on the
`Didn't sign` page; a press-and-hold is not a closed surface, so its row line (`RowSigning`:
`That didn't sign.` · `Retry` under the face) stays as ruled on 2026-09-30, the row being where the
reader's finger is. Options: (a) the row line only, as drawn [the round's reading]; (b) the row line
and also a row on the page, for a reader who scrolled away before the answer. His call.
Closed by jakob 2026-12-03, question 11 (as recommended): the hold's line stays on its row and never becomes a page row; the law already says so.

### 316 · Giving up a row on the `Didn't sign` page · *design* · **filed 2026-11-30** · **closed 2026-12-03**

Round 71, item 1. The page draws no control that gives a row up: a row leaves when its act is taken,
and the server expires an unfinished act by itself. Options:
(a) no control, as drawn; (b) a row's own trailing `×` that drops it from this device at once, the
kept picks' review's idiom (`KeptPicksReview`, no confirm, no undo). His call.
Closed by jakob 2026-12-03, question 12 (as recommended): no control gives a row up; as drawn.

### 317 · The signing doors of an account that can never sign again: their words · *design* · **filed 2026-11-30** · **closed 2026-12-03**

Round 72, item 1 (jakob 2026-11-30, 16a). An account with no recovery code whose lock was lost has no
key anywhere; `FeedLockLost`'s standing card says so. Ruled: every signing door answers as the
key-absent doors do, pointing at that card instead of Restore. Written as law (the notice opens,
nothing is staged or signed, no `Restore the key`). Not written: the words, because every door's
no-backup words become untrue for this account — `PadKeyAbsent` and its alternates (`Signing needs
your key, which isn't in this browser — the write waits as pending.`, the no-backup sentence's `Make a
recovery code on the device that holds it`, and `Keep it pending, restore later`); `ComposeKeyAbsent`
(`Keep the draft, restore later`); `ReplyKeyAbsent` (`… restore the key before you write.`, or the
no-backup sentence); `ReplySealKeyAbsent` (`… restore the key to sign this one.`); the vouch pads' key
notices; `SettingsBackupKeyAbsent` and `YourKeyAbsent` (the no-backup sentence). Options: (a) each
door's notice carries the standing card's own two sentences in place of its line, with no keep-pending
or keep-the-draft answer (no new words; a kept pick or draft could only wait for a key that never
comes); (b) one new line per door pointing at the card on the feed; (c) (a) with the keep-the-draft
answers kept. Recommendation (a). His call.
Ruled by jakob 2026-12-03, question 13 (a): each door says the standing card's own sentences, no keep-pending, no keep-the-draft (`FeedLockLost.md`, copy-voice, round 81). Drawn in round 82. His side question is 365.
Round 82 draws the form as a PROPOSAL on the generic doors (`PadKeyAbsent`'s and `ComposeKeyAbsent`'s `keyIs` = `gone`); the other doors' sidecars point to them.
Closed by jakob 2026-12-03 (~17:43): "proposal 1 now works and is blessed".

### 318 · The picture's seal while the last profile change settles · *design* · **filed 2026-11-30** · **closed 2026-12-03**

Round 72, item 5 (jakob 2026-11-30, 21). Ruled: one change in flight; Edit profile's Save inert under
`Your last change is still settling.`; Edit profile and the badge do not open while the head reads
`Signing…`. Once the change is taken and not landed the head no longer reads `Signing…`, so the badge
opens the crop, whose `Next` leads to `AvatarSeal` and a commit the server refuses. Options: (a) the
crop's `Next` visible and inert with the same line, `ProfileEdit`'s twin; (b) `Sign the change` inert on
the seal with the line where the gate line stands; (c) the badge stays shut until the change lands.
Recommendation (a). Undrawn; the law says only that the bug notice never answers.
Ruled by jakob 2026-12-03, question 14 (a): the crop's `Next` inert with `Your last change is still settling.` (`AvatarCrop.md`, round 81). Drawn in round 82.
Closed by round 82: `AvatarCrop`'s `last` = `settling`.

### 319 · Whether removing a post needs a signature · *system* · **filed 2026-11-30** · **closed 2026-11-30**

Round 72, item 1. The standing card's ruled body says the account `can still … remove what you posted`
without a key. `api-spec.md`'s `RemoveContentInput` carries no signature, but the tree treats a
removal as signed: `DidntSign`'s kinds include `Removal`, and `RemoveConfirm` lists
`SIGNATURE_INVALID` among its answers. If a removal signs, the card promises what the account cannot
do. For impl to confirm; the words stand as ruled.
Closed by round 74 (impl seam 520, facts-518: `removeContent` takes a session and authorship, signs
nothing, and answers NOT_FOUND, FORBIDDEN, BAD_INPUT or an internal fault): the card's promise holds.
The tree's signed removal is corrected as a proposal for jakob (his question 20): `SIGNATURE_INVALID`
leaves the three remove dialogs, `Removal` leaves `DidntSign`, a removal failing after `Close` reads
`That didn't go through.` with `Retry` under its card, and the no-word-back state moves to
`SeveranceConfirm`.

### 320 · The sign-out's custody clause against a lost lock · *design* · **filed 2026-11-30** · **closed 2026-12-03**

Round 72, item 1. `SignOutConfirm`'s blessed body promises the key, the draft and the kept opinions
stay `locked until you sign in again`. `FeedLockLost` is the case where that lock can no longer be
opened, so the promise holds only while the server can open it. Options: (a) keep the clause, the lost
lock being rare and told when it happens; (b) a softer clause. His call; nothing changed.
Closed by jakob 2026-12-03, question 15 (as recommended): the sentence stays; impl's two-tab fix (web PR #751) removed the one road found.

### 321 · A blurred backdrop beside a clip that does not fill the stage · *design* · **post-MVP**

Round 73, item 1 (jakob 2026-11-30, 29.1). A clip on the stream stands whole at its own shape, and the
stage around it is the stream's black. jakob's idea for later: in place of the black, a blur that
answers the clip, as the large video apps draw beside short content. Not drawn; the MVP keeps the
black.

### 322 · A 4:5 clip on the stream has no sample · *design* · **filed 2026-11-30** · **ruled 2026-12-03** · **closed 2026-12-29**

Round 73, item 1. `Reel`'s `shape` chip draws `portrait` (the lakeside, 720 × 1280) and `square` (the
grapes clip's frame, 640 × 640). The tree's sample clips are those two and the canoe (landscape, not
on the stream), so a 4:5 clip has no picture of its own and `four-five` is not drawn. The one 4:5
picture in `designs/canonical/img/` is `comment-camera.jpg` (512 × 640), the comment clip's poster,
which its fixture declares square. Options: (a) draw `four-five` on `comment-camera.jpg` as a post's
clip; (b) a new 4:5 picture from `assets/photos/` (`05-portrait-4x5.jpg`), the Compose and media canvas
holding 86 of its 200 files; (c) leave it undrawn, the square showing the same fit. Recommendation (a), no new
file. His call.
Ruled by jakob 2026-12-03, question 21 (a): the existing comment picture. Drawn in round 83.
Closed 2026-12-29: `Reel`'s `shape` draws `four-five` on the comment picture.

### 323 · The reader's own profile reached from the stream's rail · *design* · **filed 2026-11-30** · **ruled 2026-12-03** · **closed 2026-12-04**

Round 73, item 7. The reader's own avatar on the rail opens their own profile in the stream's stack,
on Posts, with `Back to the stream` (`Reel.md`, the stack law of 2026-09-10). `Profile` is drawn
only as the tab's root; the drilled-in own profile with a back arrow is undrawn. A drawing item; the
`graph.json` edge names `Profile` and says so.
Round 77, a STOP: the rules decide the arrival (Posts lit, `Profile.md:25`), the arrow's words and
the lit bar slot (the originating root stays lit, §13), not the head. `Profile` wears the own band
(the gear, chats and the bell) and no back arrow; `ProfileOther` wears a `PageHeader`, the arrow and
the handle as its title, the band law giving a detail surface's bar only the way back. Options: (a)
`ProfileOther`'s head, `@sol` as the title, the band gone, the own actions row (Edit profile,
Invites, ⋮) kept [lean: the band law]; (b) the own band kept whole, the back arrow added before the
wordmark; (c) the arrow in the wordmark's place, the gear kept as the band's trailing control. For
jakob.
Ruled by jakob 2026-12-03, question 49 (a): another person's header, the back arrow and the handle, the band gone, the own row kept (`Reel.md`, round 81). Drawn in round 83.
Closed by jakob 2026-12-04, question 6, which replaces 49 (a): one's own profile, tapped from anywhere, opens as the Profile tab's root, Profile lit, the default header, the handle under the name, no back arrow (`Profile.md`, `Reel.md`); `Profile`'s `from` = `stream` left before the merge (round 83 part f).

### 324 · Which clip stands after `Undo` on an emptied stream · *design* · **filed 2026-11-30** · **closed 2026-12-03**

Round 73, item 4. `Undo` puts the hidden person's clips back in their places and leaves the screen on
the clip it shows (jakob 2026-11-30, 29.4). On `ReelMenu`'s `emptied` the screen shows no clip, so
the ruling does not say which clip takes the screen. Options: (a) the clip the hide was made from,
its place in the list held [lean]; (b) the list's first clip. Law and edge say only that the clips
come back.
Closed by jakob 2026-12-03, question 23 (a): the clip the hide was made from takes the screen (`ReelMenu.md`, round 81).

### 325 · The unfolded caption's scroll cannot be drawn at 1× · *design* · **filed 2026-11-30** · **closed 2026-12-03**

Round 73, item 6. A caption scrolls inside itself past half the stage (jakob 2026-11-30, 29.6). A
description is at most 500 characters (`ComposeDetailsCaps`), about eleven lines in the caption's
298px at 1×, so the unfolded caption reaches about 230px of the stage's 389 and never scrolls on a
board. It scrolls only at a larger text scale, which is after the MVP. `Reel`'s `caption` chip draws
`unfolded` only; the scroll is law. Options: (a) leave it law [lean]; (b) a board at a larger text
scale once large text is drawn.
Closed by jakob 2026-12-03, question 24 (as recommended): it stays a written rule.

### 326 · The viewer's status-strip sentences against PR-56 · *design* · **filed 2026-11-30** · **closed 2026-11-30**

Round 73, item 3's sweep. `ViewerVideo.md:5`, `ViewerPicture.md:5` and `ViewerLandscape.md:11` still
read the 2026-10-09 wording ("the system status bar stays the system's, its strip never painted black
or any colour by the viewer") that PR-56 replaced for the stream (seam 169, seam 512). Whether the
viewer's strip shows its black ground with light icons the way the stream's shows its dark ground is
for impl to confirm; the stream's sentences are rewritten, the viewer's are not.
Closed by round 74 (seam 512: PR-56 and seam 169 hold, the strip showing the ground of the surface
under it): the three sidecars, `MediaViewer`'s docblock and prompt, the three viewer boards' docblocks
and the readme's two sentences read the strip as the viewer's black ground with light icons, no paint
of the viewer's own.

### 327 · The system's navigation strip below the stream's bar · *design* · **filed 2026-11-30** · **closed 2026-11-30**

Round 73, item 3. Seam 512 asked what the system's own navigation strip (the gesture pill's band,
below the shell's bar) wears on the stream under a light app theme, building the stream's dark
ground with a light pill. That question assumed the bar was dark and the stage ran behind it; now the
bar wears the app's theme and the stage ends at its top edge (jakob 2026-11-30, 29.3), so by the
same rule (the strip shows the surface under it) the strip shows the bar's ground in the app's
theme. For the orchestrator to answer impl.

Closed by the orchestrator's answer to impl (2026-11-30, seam 513 and 523): the shell's bar wears
the app's theme on the stream, so the system's strip shows that bar's ground, as this item reads.

### 328 · The applicant's locked stance face on the stream's rail · *design* · **filed 2026-11-30** · **ruled 2026-12-03**

Round 73, item 7. An applicant's stance face on the rail takes the applicant's lock with its existing
line, `You can give your opinion once you're in.` (`Reel.md`, `staged-surfaces.md`). The lock's look
over media — the rail's white face at the locked opacity — is undrawn; no Reel board draws an
applicant. A drawing item.
Round 77, a STOP: the face's look is decided (hollow, at the disabled opacity, `Reel.md:145`; the
bar's `New post` at it too, `ApplicantFeed`'s bar), not where the line answers. `Reel.md:147` says
`in place`; an applicant's face on the feed answers in a snackbar (`ApplicantFeed.md:73`), while the
rail's own in-place line is the plate beside the face (`rail.stanceLine`, a hold's row line).
Options: (a) the snackbar at its house place on the stream, as `Link copied` stands [lean: one
face, one answer wherever it stands]; (b) the plate beside the face. For jakob.
Ruled by jakob 2026-12-03, question 50 (a): a tap answers with the snackbar (`Reel.md`, round 81). The drawing waits.

### 329 · A clip whose shape is not stated, and the stream · *design* · **filed 2026-11-30** · **closed 2026-12-03**

Round 74, item 6 (impl seam 522.1). `Reel.md:3` carries every clip at least as tall as it is wide and
keeps a clip wider than tall out of the stream; it says nothing of a clip whose shape the post does
not state (`MediaOptions.aspectRatio` is nullable, `docs/implementation/api-spec.md:1214-1215`).
Android streams it as a square; the web refuses it. Options: (a) it streams, shown whole at whatever
shape the player reports, as every clip on the stage is [lean: the stage never crops, so nothing is
lost]; (b) it stays out of the stream and its card opens the post; (c) it streams once the player has
reported its shape, and stays out before. For jakob.
Closed by jakob 2026-12-03, question 27 (a): it streams, whole, at the shape the player reports (`Reel.md`, round 81).

### 330 · A clip the reader started, back on the stream from its detail, under suppressed autoplay · *design* · **filed 2026-11-30** · **closed 2026-12-03**

Round 74, item 6 (impl seam 522.6). `FeedCover.md:25` says no clip starts on its own under suppressed
autoplay, and `Reel.md:115` carries the clip's position both ways; nothing says whether a clip the
reader started by its play disc, carried still playing into the detail by the squish, arrives back on
the stream playing. Android reads the suppression again and the clip arrives paused. Options: (a)
paused on the frame it reached, wearing its play disc, as `Feed.md:63` brings a reader-started clip
back from a sheet [lean]; (b) it plays on, the reader having started it. For jakob.
Closed by jakob 2026-12-03, question 28 (a): it arrives paused with its play disc (`Reel.md`, round 81).

### 331 · The approval pad's law against the lock and a staged approval · *design* · **filed 2026-11-30** · **closed 2026-12-03**

Round 74, item 5, a STOP. `ApprovePad.md:27` lets a drag move the pick with no GIVEN, and `:35` closes
the pad on a press outside with nothing signed, though `:33` (Set waiting) and the lock of no word back
(`NetworkError.md:9`, `PadFailed.md:55`) hold the field still and let the act go on. Behind it: an
approval fixes its Opinion's values as part of the act (`docs/implementation/auth.md:515-517`), and
an already-approved application refuses a second approval with BAD_INPUT, the values committing at
approval (`api-spec.md:5628-5630`, `:5635-5636`), while
`PadFailed.md:15`, reached through `ApprovePad.md:5`, has Retry sign the pick the pad shows. Options:
(a) after a fault that follows a staged approval the field holds the approved pick and Retry signs the
staged vouch (the app's build); (b) the pad stays free and Retry asks the approval again with the new
pick (needs the server to take a second approval); (c) as today. For jakob.
Closed by jakob 2026-12-03, question 26 (a): the pad holds the approved pick and `Retry` signs that vouch (`ApprovePad.md`, `PadFailed.md`, round 81).

### 332 · Closing an application is no signing, yet it is a row on `DidntSign` · *design* · **filed 2026-11-30** · **closed 2026-12-03**

Round 74, item 1's check, a STOP. `rejectApplication` and `rejectLinkApplications` return their own
payloads, not `PreparePayload` (`docs/implementation/api-spec.md:6193-6194`, `:5642-5661`): by the
two mutation classes (`:3462-3467`) closing is an ordinary L2 operation that signs nothing, as a
removal is. `DidntSign` carries `Closed application` as a kind, and `RejectConfirm.md` and
`RejectAllConfirm.md` send a closing that fails after `Close` there. Options: (a) as the removal's
proposal: the row's line on Invites, `That didn't go through.` with `Retry`, and no row on the page;
(b) keep the page as one place for every act closed on, signed or not, and say so in its law. For
jakob, with question 20.
Ruled by jakob 2026-12-03, question 25 (a): the row's line on Invites, never a page row (`RejectConfirm.md`, `RejectAllConfirm.md`, copy-voice, round 81). Round 82 draws the line and takes `DidntSign`'s `Closed application` sample row and kind out.
Closed by round 82: `RejectConfirm`'s and `RejectAllConfirm`'s `answer` = `closedFailed`; `DidntSign` lists no closing.

### 333 · The removal's line under the card stands under the bottom bar · *design* · **filed 2026-11-30** · **closed 2026-11-30**

Round 74, item 1. `FeedRemoveConfirm`'s `closedFailed` draws the line in round 41's place, under @sol's
card (card foot at y 758, the line from about 766), and the bottom bar starts at y 779 on the 390 × 844
board, so most of the line stands behind the bar. Round 41's drawing had the same geometry. Options:
(a) the board scrolls the feed so the card's foot and its line stand above the bar, as the feed's
scrolled boards do [lean]; (b) leave it, the sidecar carrying the line. A drawing item.
Closed by round 74's addendum: (a), `closedFailed` alone draws the feed scrolled 96px (`FeedScrolled`'s
way), so the line stands whole above the bar; no other value moves. `RemoveConfirm` and
`CommentRemoveConfirm` draw no after-Close state.

### 334 · Long dashes in a person's voice on the post-MVP boards and the core-loop prototype · *design* · **filed 2026-11-30**

Round 75 swept the canonical boards only; the post-MVP tree shares no fixture with them and was
reported, not changed. Its person-voice strings still carry `—`: the chat lines (`Low tide's at six
tomorrow — anyone walking the flats?`, `I'll bring the spare boots — tell me your size.`,
`Forty-two — thank you!` and about a dozen more), join requests and invitations, the salt-maps
versions (`SALT_MAPS_CURRENT`, `SALT_MAPS_EARLIER`, `SALT_MAPS_PICTURE`), the comment versions and
chat previews of `The third headland light is real — …`, @mira's bio versions and `SALT_PRINTS`'s
description; and one post in `designs/core-loop/data.jsx` (`… Leaving both up — the second one says
it better …`). The same sweep, the same rule (a comma or a full stop, the product's copy untouched);
the product's own lines there (`A group chat — invite only.`, the encrypted notices) stay. A lane item, no ruling needed beyond 314's.

### 335 · An edit refused because its post or comment was removed while it stood open · *design* · **filed 2026-12-02** · **closed 2026-12-03**

Round 77, item 1. `BAD_INPUT` at `id` answers two causes on an edit's prepare: an edit already in
flight, and content removed (`api-spec.md`'s `PreparePostEditInput` and `PrepareCommentEditInput`,
"at prepare, and again at the pre-sign leg for an edit prepared while the removal ran";
`crates/api/src/content.rs`, `removed content takes no edit`). Round 77 gives the first its answer,
the hold, and scopes it to the edit's own read. The second has none: no sidecar says what the edit
reads when its post or comment was removed from another device while it stood open, so it falls to no
named answer, and the bug notice would be wrong (nothing broke). Options: (a) the edit closes onto the
post's page, its removal mark standing, as a removal shows its mark at once elsewhere (round 73,
29.5) [lean]; (b) the answered-refusal line `That didn't go through. Try again.`, whose `Retry` can
never clear; (c) a line of its own (new words). For jakob.
Closed by jakob 2026-12-03, question 51 (a): the edit closes onto the post's page with its removal mark (the five edits, round 81).

### 336 · The held edit or profile change when the last one never lands · *design* · **filed 2026-12-02** · **closed 2026-12-03**

Round 77, item 1. `ProfileEdit.md:99` and the five edits' law lift the hold only when the last change
lands. A change that never lands brings its did-not-land card (`ComposeExpired`), nothing is in
flight any more and the server takes a new change (the settling-acts audit, rows A5 and A13), but no
rule lifts the line on an edit standing open. Options: (a) the line goes and the commit answers when
the did-not-land card arrives [lean]; (b) the line stands until the edit is next opened. For jakob;
it touches the profile's ruled family as much as the edits'.
Closed by jakob 2026-12-03, question 52 (a): the hold lifts when the did-not-land card arrives (the five edits and `ProfileEdit.md`, round 81).

### 337 · A change staged while the hold stands: the profile's two rules · *design* · **filed 2026-12-02** · **closed 2026-12-03**

Round 77, item 1, a contradiction found in `ProfileEdit.md`. `:47` makes `Save` answer once a field
stages the first change; `:95` and `:99` keep `Save` inert under `Your last change is still settling.`
until the last change lands, staged or not. The edits' law, mirrored in round 77, follows `:99`: the
line holds the footer's place until the landing, the count returning with it, and only the opening
(nothing staged) is drawn. Options: (a) the hold wins until the landing, `:47` read as the rest state's
rule [lean, the ruling's "one change in flight"]; (b) staging lifts the hold and the server's refusal
at the commit answers instead. For jakob; nothing changed on the profile.
Closed by jakob 2026-12-03, question 53 (a): the hold wins until the landing, a change staged meanwhile kept (`ProfileEdit.md`, `EditCompose.md`, `CommentEdit.md`, round 81).

### 338 · Sign-in's per-IP limit and its backoff send one answer, and copy-voice gives them two lines · *design* · **filed 2026-12-02** · **closed 2026-12-03**

Round 78, item 2 (audit C6). `logIn` is guarded by a per-IP window, then the per-email backoff
(`schema.graphql` on `logIn`). Both refuse as `RATE_LIMITED` with no field and no time, so the client cannot
tell them apart (seam 537, point 14). `copy-voice.md`'s `RATE_LIMITED` entry gives the backoff the drawn
`Too many tries in a row. Wait a moment, then try again.` and "every other visible one" `Too many tries. Wait
a little, then try again.`. Options: (a) both read the drawn line [lean]; (b) both read the general line,
and `SignInLimited` changes; (c) the contract separates them. For jakob; it pairs with audit C4 ("a moment"
for a backoff capped at 15 minutes).
Closed by jakob 2026-12-03, question 58 (a): both limits read the drawn line (`SignIn.md`, `SignInLimited.md`, copy-voice, round 81).

### 339 · The verification link's confirm budget has no place on `Verified` · *design* · **filed 2026-12-02** · **closed 2026-12-03**

Round 78, item 2 (audit B6). `verifyEmail` spends the per-IP token-confirm budget (`auth.md`, *Rate
limiting*), a visible `RATE_LIMITED` whose words copy-voice gives ("the token confirms"). `Verified` and
`VerifiedApp` draw only success: there is no fault slot, and no no-answer line either. Options: (a)
`ResetNew`'s link-check shape, the line over an outlined `Retry` in the screen's place [lean]; (b) the line
under the heading; (c) a silent retry. A no-answer reading needs words too. For jakob.
Ruled by jakob 2026-12-03, question 59 (a) (`Verified.md`, `VerifiedApp.md`, round 81). Drawn in round 82. The no-answer reading's words are 366.
Closed by round 82: `Verified`'s and `VerifiedApp`'s `link` = `limited`; the no-answer reading (`fault`) draws 366's option (a), blessed by jakob 2026-12-03.

### 340 · A session's `Revoke` names no host for its fault · *design* · **filed 2026-12-02** · **ruled 2026-12-03** · **closed 2026-12-29**

Round 78, item 1 (audit B7). `Settings.md`'s `Revoke` and `Sign out everywhere else` say "the network error
answers" and name no place; an answered refusal (INTERNAL) has neither words nor place. Options: (a) the
card form of `Invites`' `Revoke`, `That didn't go through.` with `Retry` at the row's end [lean]; (b) the
snackbar `That didn't send. Try again.`; (c) the in-place line above the group. For jakob.
Ruled by jakob 2026-12-03, question 60 (a) for `Revoke` (`Settings.md`, round 81). Drawn in round 82. `Sign out everywhere else` still names no place: it has no row of its own, so where its line stands waits for the drawing round to propose.
Round 82 draws `Revoke`'s line (`Settings`' `session` = `failed`).
Closed 2026-12-29: `Sign out everywhere else` has its place, the line last on `settings.sessions.elsewhere` with
`Retry` at its end (`Settings.md`; jakob 2026-12-11, 2026-12-15).

### 341 · An applicant's immediate deletion refused because the approval funded meanwhile · *design* · **filed 2026-12-02** · **closed 2026-12-03**

Round 78, item 4 (audit B15). `deleteApplicantAccount` answers FORBIDDEN for an applicant whose address
approval funded, re-checked under the account lock (`schema.graphql`); `DeleteAccount.md` has success,
no answer and INTERNAL only. The key attach's race (`KeyDecline.md:21`, `RecoveryCode.md:37`) closes onto
the member's key-elsewhere card, words that do not fit here. Options: (a) Settings returns, the row in its
`LOCKED` look, the snackbar `You can delete your account once your registration lands.` (`Settings.md`)
[lean]; (b) the in-place FORBIDDEN line, whose `Retry` cannot clear; (c) new words. For jakob.
Ruled by jakob 2026-12-03, question 61 (a) (`DeleteAccount.md`, round 81). Drawn in round 82.
Closed by round 82: `Settings`' `delete` = `locked`, the snackbar drawn inline at the page's foot.

### 342 · The key backup's oversize refusal is pinned to a field the screen lacks · *design* · **filed 2026-12-02** · **closed 2026-12-03**

Round 78, item 3 (audit B8). `uploadKeyBackup` refuses a blob past 4 KiB as `BAD_INPUT` at `blob`
(`api-spec.md`; `mutation.rs`). Copy-voice's `BAD_INPUT` entry reads a field's refusal on that field and a
no-field one in place; nothing covers a field the screen does not show. A bug of ours only (the client
writes the blob). Options: (a) the answered-refusal line in place [lean]; (b) the bug notice's panel. For
jakob.
Closed by jakob 2026-12-03, question 62 (a): it reads as a refusal that names no field (`RecoveryCode.md`, copy-voice, round 81).

### 343 · A key attached whose backup never uploaded · *design* · **filed 2026-12-02** · **closed 2026-12-03**

Round 78, found on item 3. From the ceremony, `I've written it down` attaches the key and then uploads the
backup, and the upload needs the attached key (`uploadKeyBackup` refuses an account with no key). A refused
or unanswered upload followed by a closed tab leaves the key attached with no backup, while
`RecoveryCode.md` says "nothing this screen would make exists". Options: (a) the next open stands as after
`I accept the risk` (`KeyDecline`): key made, no backup yet [lean]; (b) the code screen comes back with a
fresh code; (c) the implementation side's word first on undoing the attach. For jakob.
Narrowed by jakob 2026-12-03, question 63: "get some research by impl in"; his requirement, extracted: "we need to make sure that users never have their account made un-usable because they started code creation and then the internet or server droppe for a while and now they are stuck." Impl's facts are in (seam 552, C1); the answer waits for his evening with them.
Closed by jakob 2026-12-03 (~17:17), questions 4 and 5 ("as rec", "jep"): option (a), and an account reads as backed up only once this device saw the code typed back and the upload land (`RecoveryCode.md`, `KeyCeremony.md`, `SettingsBackup.md`, round 83).

### 344 · An answered fault on a read has no words · *design* · **filed 2026-12-02** · **closed 2026-12-03**

Round 78, found on item 1. Copy-voice's read faults (*No answer at all*, "A read with nothing loaded") cover
no answer only. A read the server answers `INTERNAL`, such as `ResetNew`'s link check or a surface's first
load, falls to no line. The forms that read at their press (`Restore`, `InviteEntry`) now take the form's
answered-refusal line (round 78). Options: (a) the read's no-answer line for both, as a card's two answers
read alike [lean]; (b) `That didn't go through.` with `Retry` in the read's place. For jakob.
Closed by jakob 2026-12-03, question 64 (a): a read's two answers read alike (copy-voice, `ResetNew.md`, round 81).

### 345 · The approval pad when its application turned unusable since it opened · *design* · **filed 2026-12-02** · **closed 2026-12-03**

Round 79, item 4, a PROPOSAL not drawn (audit B9; seam 537, point 10). `approveApplicants` refuses
`BAD_INPUT` pinned to the entry (`approvals.<i>.application`): already approved, already rejected, the
applicant already landed, unknown or another member's queue, no longer approvable, email not verified,
no key attached (`facts-533.md` §10). `ApprovePad.md` reads only a `BAD_INPUT` naming no field; both apps
show `That didn't send. Try again.` with a `Retry` that re-sends the refused approval. The ask pad's
branch (`VouchAskPad.md:27`) opens `VouchAskUnusable`, whose words cover one case alone, `@noor is
already in` · `See @noor's profile`, on a page whose back arrow returns where a link opened. The
not-registered cases have words on Invites: the row's `Not fully registered yet` and the snackbar
`@imke has to finish registering before you can approve`. Approved or closed elsewhere, unknown and no
longer approvable have none. Options: (a) the mirrored branch: Set closes the pad and the case answers in
its own words, the landed case on `VouchAskUnusable`, the not-registered case as its row does, words of
jakob's for the rest [lean: the ask path's ruled shape]; (b) the row leaves the queue and the pad closes
onto Invites, the queue read again, silent or with a snackbar in new words; (c) a line in the pad in
place of the landing line, new words. In every option no `Retry` re-sends the refused approval. For jakob.
Narrowed by jakob 2026-12-03, question 65 (a): Set closes the pad and each case answers in its own words, never a resend (`ApprovePad.md`, copy-voice, round 81). Open: the words for approved or closed elsewhere and for can no longer be approved, drafts for him to bless.
Closed by jakob 2026-12-03 (~17:17), "9. as rec": one snackbar for every case without words, `@rafa's application isn't waiting anymore.` (`ApprovePad.md`, copy-voice; drawn on `Invites`' `afterPad`, round 83).

### 346 · `Always unveil sensitive content`'s failed write has no reading · *design* · **filed 2026-12-02** · **closed 2026-12-03**

Round 79, item 2, not written (audit C7; seam 537, point 13). The switch writes `setPreferences`. The
comforts' rule (copy-voice, *A read-side comfort that fails*) names save, unsave, hide, undo, unhide and
the default license, never a switch, and its reading is the row's `That didn't go through.` with
`Retry`, where `Settings.md` gives the switch no second line, on or off. Both apps put the switch back and
show the snackbar `That didn't send. Try again.`, also for an answered fault, against
`NetworkError.md`'s "a failure is never carried on the snackbar". Options: (a) the comforts' rule takes
the switch: it goes back and the row's second line reads `That didn't go through.` with `Retry` while
the failure stands [lean: one rule for every read-side comfort]; (b) the switch goes back and the
snackbar carries no answer and an answered fault, as both apps do; (c) the switch goes back silently.
For jakob.
Ruled by jakob 2026-12-03, question 66 (a) (`Settings.md`, copy-voice, round 81). Drawn in round 82.
Closed by round 82: `Settings`' `unveil` = `failed`.

### 347 · A clip the server could not re-encode: the fault or the refusal · *design* · **filed 2026-12-02** · **closed 2026-12-03**

Round 79, item 1 (audit A4; seam 537, point 9). A clip the server re-encodes reads as still uploading
(round 79). When the re-encode ends `FAILED` (`failureReason`; "Uploading the file again is a fresh
attempt", `schema.graphql`), both apps show the server's reason with `Remove` alone. Copy-voice's refusal
(*A picture the server refuses at upload*) rests on "retrying cannot change the answer" for a file
refused at its upload, and the contract says a second upload is a fresh attempt, so the rule's words do
not settle it. Options: (a) the refusal, `That video didn't upload.` with `Remove it` alone, the gate's
`The video didn't upload.` [lean: the reasons (too long, no encoder, gave up) rarely change, and both
apps draw it]; (b) the fault, `That video didn't upload.` with `Retry`, a fresh upload, and `Remove it`;
(c) by reason, which needs a code on the wire. The reason's own words on screen are the implementation
side's. For jakob.
Closed by jakob 2026-12-03, question 67 (a): the refusal, `Remove it` alone (copy-voice and the clip sidecars, round 81).

### 348 · Three choices stay on this device and the page says so for one · *design* · **filed 2026-12-02** · **post-MVP 2026-12-03**

Round 79, found on item 2. Copy-voice (*Where a setting lives is said only when it is this device*):
"one that stays on this device says so where it is set", Reading's `Both choices stay on this device.`
being that line. `Settings.md` keeps two more choices on this device, the theme and the input (`The pad`,
`Sliders`, `Typed values`), and nothing on the page says so for them. Options: (a) each group says so in its "?" or footnote, new words; (b) the rule reads as
Reading's alone, the theme being a platform convention; (c) as drawn. For jakob.
Set aside by jakob 2026-12-03 (question 68, Group III): after the MVP.

### 349 · Where a still-settling post stands on the chronicle: "lead" or "by newness" · *design* · **filed 2026-12-02** · **closed 2026-12-03**

Round 79, item 5, inspected, not resolved (seam 537 A). `api-spec.md` (`User.chronicle`): the posts and
comments a person signed that are still settling "lead it"; `schema.graphql`: "ahead of them".
`Profile.md:31`, `ProfileOther.md:27`: "in its place by newness among the landed ones". jakob's
2026-11-23 point 6 accepted the recommendation "at its head" and added "ride the lists in their normal
position … very high at the top if not the first ones". Under the docs' clock (landed entries in landing
order, pending ones above every epoch) both sentences put a settling act first; they part only if
newness is read by signing time, where an act signed later and landed first would stand above it. The
Posts and Comments tabs' law says "at the head of the list, above every landed one". Options: (a) the
docs' reading: the chronicle's sentence says the head as the tabs' do [lean: his accepted words]; (b)
signing time, and the docs change. Neither side is changed. For jakob.
Closed by jakob 2026-12-03, question 69 (a): at the head, as the Posts and Comments tabs (`Profile.md`, `ProfileOther.md`, round 81).

### 350 · The Reel's seek line while the first frame loads · *design* · **filed 2026-12-02** · **closed 2026-12-03**

Round 80, item 6 (seam 544, point 4; seam 545, point 4). `Reel.md:23`: "ALWAYS the stream wears
reel.soundDisc and reel.seekLine"; the board's `state` chip draws no seek line on `loading` (round 73,
jakob 2026-11-30, 29.2), nor on `unloaded` and `unloaded-bare` (`Reel.jsx`, `seekShown`). No ruling
covers the wait. Android keeps the line on the loading face. Options: (a) no line before there is a clip
to seek, and the sentence names the waits as its exception [lean: the board as drawn, nothing to seek];
(b) the line shown empty on the waits, and the board draws it. Nothing changed. For jakob.
Closed by jakob 2026-12-03, question 72 (a): no seek line before a clip to seek (`Reel.md`, round 81).

### 351 · `Confirm multi-action submits` has no rule or board behind it · *design* · **filed 2026-12-02** · **ruled 2026-12-03** · **closed 2026-12-09**

Round 80, item 6 (seam 544, point 7; seam 545, point 7). The switch is all that exists: `Settings.md:39`
(it flips, no dialog asks), `:41` (it stays on this device), copy-voice's *The multi-action switch*, and
one clause in `docs/implementation/roadmap.md:105`. No sidecar reads it, no board draws a confirmation,
no flow names one, and the web's `MultiActionConfirm` is mounted nowhere. Options: (a) name the flows it
governs and draw the confirmation, new words; (b) retire the switch, every signing of several acts
already passing a seal that lists what is signed. What Android does with it is asked of the
implementation loop (seam 545). Nothing changed. For jakob.
Ruled by jakob 2026-12-03, question 73 (a): the switch is retired, its rows leaving in round 84's one breaking change.
Closed by round 84: the row leaves `Settings` and every board drawn over the page (`settings.writing.confirm*`, 30
board-paths), `Settings.md`, copy-voice and both clients.

### 352 · The platform's mark cut in the staged citation row and the kept picks' rows · *design* · **filed 2026-12-02** · **ruled 2026-12-03** · **closed 2026-12-29**

Round 80, item 1. A target a passed proposal removed wears `Removed under the platform's rules`
(copy-voice, *Two removal marks, never interchangeable*). In `StagedReference`'s row (`EditCompose`,
`CommentEdit`, `KeptPicksReview`) and the seal's acts card (`KeptPicksSeal`) the line ellipsizes at the
board's width (`Removed under the platform's …`, measured round 80), though copy-voice's kept-picks list
already names it for the pick's row. Options: (a) the line wraps to a second line in these rows, the
row growing [lean: the mark is never cut, and the rows already grow for a consequence line]; (b) the cut
stands, the full line spoken; (c) a shorter line for one-line places, new words. Not drawn. For jakob.
Ruled by jakob 2026-12-03, question 74 (a): the mark wraps and the row grows (copy-voice, round 81). Drawn in round 83.
Closed 2026-12-29: the mark wraps and the row grows (copy-voice, *A one-line place under a passed proposal or
CoGra*), drawn as `target` = `moderated` on the edits and the kept picks.

### 353 · The platform's mark on a card: its date, and the author's menu · *design* · **filed 2026-12-02** · **closed 2026-12-03**

Round 80, item 1. The card's whole mark has its moderated reading (`LadderStates.md:23`, drawn without a
date). The tabs' law gives the author's mark "the removal's date" (`ProfilePosts.md:9`,
`ProfileComments.md:19`); no law says whether the platform's mark carries one. And a moderated post's
menu for its own author is unwritten (`FeedRemovedMenuOwn.md:5` is the author's removal; the reader's
menu is ruled the same whichever removed it, `FeedRemovedMenu.md`). Options: (a) the date under the
sentence, and the author's menu as the own removed menu [lean: copy-voice's "the removal mark's when" is
the redaction's moment for any mark, and nothing in that menu depends on who removed it]; (b) no date on
the platform's mark; (c) the author's menu adds a way to the proposal. Not drawn on the tabs. For jakob.
Ruled by jakob 2026-12-03, question 75 (a): the date under the platform's mark; the own removed menu (copy-voice and the own removed menus, round 81). The card's date and the tabs' `moderated` values are drawn in round 82.
Closed by round 82: the date under both marks on `LadderStates`; the `moderated` value on `ProfilePosts`, `ProfileComments`, their own twins and `TagPage`.

### 354 · The bottom bar: 64px with its hairline, or under it · *design* · **filed 2026-12-02** · **closed 2026-12-03**

Round 80, item 5, inspected, not changed. The readme (§4, *Spacing and layout*; *Type*) says the bar is
64px with a hairline top; `BottomNav.jsx` sets `minHeight: var(--bottom-bar-height)` (64px,
`tokens/spacing.css`) and a 1px `borderTop` with no box-sizing rule, so every board draws 65; the web
builds 64 with the hairline inside. Options: (a) the sentence follows the boards, "64px under a 1px
hairline", and the web adds the pixel [lean: no board moves, and the 64 is the slots' height]; (b) the
master takes the hairline inside and every board with a bar moves by a pixel. For jakob.
Closed by jakob 2026-12-03, question 76 (a): the readme says 64px under a 1px hairline; the web adds the pixel.

### 355 · Explore's collapsing top while searching, and which screens are "the ceremonies" · *design* · **filed 2026-12-02** · **closed 2026-12-03**

Round 80, item 3. The collapse / pin table (readme §4) puts search results under Collapses; on
`ExploreSearch` the top is the search field and the trigger row (`SearchTriggerRow`), and no sidecar
names what collapses. Options: (a) the field and the trigger row collapse together and return on the
way up, as History's search top does [lean: the table's words]; (b) the field pins while a query
stands. "The ceremonies" under Pins are named nowhere as a list; the entry flow's record names invite
entry, the vouch screen, the key ceremony, recovery code, sign-in and restore, and `VouchedIn` is the
vouch-back ceremony. Options: (a) those, `KeyCeremonyUnsupported` as the key ceremony's face [lean]; (b)
a list drawn up anew. For jakob.
Closed by jakob 2026-12-03, question 77 (a) and (a): written in readme §4 and `ExploreSearch.md` (round 81).

### 356 · A notification over a comment or reply removed since · *design* · **filed 2026-12-03** · **closed 2026-12-03**

Seam 548 (c); jakob 2026-12-03, question 78 (a). The comment's or reply's row on `Notifications` reads the
removal mark's first line by who removed it, `Removed by its author` or `Removed under the platform's
rules`, as the chronicle's row does (`Notifications.md`, round 81). Round 82 draws it: two values on
`Notifications`' `piece` chip (or a chip of their own), the author's and the platform's, the row's first
line unchanged.
Closed by round 82: `Notifications`' `piece` = `answers-removed`, the comment row's line `Removed by its author`, the reply row's `Removed under the platform's rules`.

### 357 · A tag card whose newest thing was removed · *design* · **filed 2026-12-03** · **narrowed 2026-12-04** · **closed 2026-12-11**

Seam 548 (d); jakob 2026-12-03, question 79 (a). The glimpse steps to the newest thing that still stands
(`FeedTagShapes.md`, copy-voice, round 81). Round 82 draws one state of `Feed · the tag card's shapes`
where the newest thing was removed, the glimpse naming the next. Not settled by his answer, for the
drawing round to propose: whether the how-many-more count leaves the removed thing out, and what the card
reads when nothing that carries the tag still stands.
Narrowed by jakob 2026-12-03, question 16: the count keeps removed things (`FeedTagShapes.md`, copy-voice, round 83); the tag page says why its list is shorter, a quiet line and a "?", both drawn as a PROPOSAL on `TagPage`'s `leftOut`. Still open: what the card reads when nothing that carries the tag still stands.
Narrowed by jakob 2026-12-04, questions 2 (a) and 3 (a): the quiet line and the "?" blessed as drawn, the singular `1 removed thing isn't shown.` (`TagPage.md`, copy-voice, round 83 part f). Still open: the card with nothing standing.
Closed 2026-12-11 (jakob 2026-12-11, a4 and small point 2): a tag card whose every thing was removed keeps its why-line and reads `2 removed things aren't shown.` (`1 removed thing isn't shown.` for one) in the glimpse's place, the number the count, no age (`FeedTagShapes.md`, the `TagFeedCard` master's `leftOut` form, copy-voice, drawn on `Feed · the tag card's shapes`; round 87).

### 358 · The report's failed copy: can it happen? · *design* · **filed 2026-12-03** · **ruled 2026-12-03** · **closed 2026-12-09**

jakob 2026-12-03, on `Settings · report a problem` (`copy` = `failed`): "why should there be an error to a
copy to clipboard.. and retry would not fix anything either no? as this is only on the device. i think this
should never happen?" Impl's facts (seam 552, C5): on Android the write documents no failure (the state is
unreachable); on the web it can be refused (no focus, a denying policy, an in-app browser) and `Retry`
would not cure it. Waits for his word on the facts; the design session's recommendation (seam 553): drop
the state, a refused copy shows no `Copied` and the address stays selectable text. Nothing changed.
Ruled by jakob 2026-12-03 (~17:17), "12. as rec": the rule is written (`ReportProblem.md`, copy-voice, round 83). The drawn `copy` = `failed` and its path `reportProblem.facts.copyFault` leave in round 84's breaking change (a registered path may not stop rendering).
Closed by round 84: `ReportProblem`'s `copy` keeps `rest` and `copied`; `reportProblem.facts.copyFault`, its rule entry, marker and edge are gone.

### 359 · The Terms page and the Privacy Policy page · *design* · **filed 2026-12-03**

jakob 2026-12-03, question 31 (a): "31 as rec. i will do a session this eve for some." Backlog 23's
remainder. Round 83 draws one page shape (a title, the text scrolling, Back) with placeholder paragraphs
for both doors on `Join · @mira invited you`; his text drops in later. Waits for: round 83, then his text.
Drawn by round 83 (part b): `Terms` and `Privacy`, one reading page with placeholder paragraphs, the Join doors and the Settings rows wired to them. Waits for: his text, and his answers on a dated version line, in-page anchors and a contact block.
jakob 2026-12-04, chat question 5: the full name, `Privacy Policy`, on Join, Settings and the page's title; drawn in the launch round.

### 360 · A press-and-hold that got no word back · *design* · **filed 2026-12-03** · **closed 2026-12-04**

jakob 2026-12-03, question 36 (a), "but yeah lets have a look. i mean error states must not look perfect
buuut they should look acceptable". The row line reads `Can't reach the server — this may or may not have
gone through.` with a `Retry` that asks the server first, on `RowSigning` and every host of the hold.
Waits for: round 83's drawing (two lines under a face), then his look. Not law yet.
Closed by jakob 2026-12-04, question 4: on a card the sentence stands, wrapping in the card's one row-line slot under the action row, the face level with the other actions (`RowSigning.md`); on the stream the hold becomes a row on `Didn't sign`, its `Retry` asking first (`Reel.md`, `DidntSign`'s `stream-hold`); `Reel`'s `no-word-back` left (round 83 part f). Whether every failure line leaves the stream's rail (his "4b") is open.
Answered by jakob 2026-12-07 (4b): only the no-word-back line leaves the stream's rail; `That didn't sign.` with `Retry` and `You can't sign right now.` stay on the plate. He may think again after testing on the phone.

### 361 · The "?" on `You can't sign right now` covers only the rate limit · *design* · **filed 2026-12-03** · **closed 2026-12-11**

jakob 2026-12-03, question 44 (a): a text that covers both causes (a limit, an account that cannot pay).
Waits for: new words drafted for him to bless.
Closed 2026-12-11 (jakob 2026-12-11, C3, C4 and the limits' points 1-6): the two causes get two texts.
`Why signing waits` stays the signing limit's, its first paragraph word for word, its second taking a
known waiting time once the wire carries one; `Why signing costs` is the Layer 1 budget's, copy-only
(copy-voice, *The "?" dialogs*). Every refusal by the write rule reads the limit's words until the server
names its cause; the notice reads `You've reached the signing limit` (round 87).

### 362 · An edit opened a second time elsewhere · *design* · **filed 2026-12-03** · **closed 2026-12-03**

jakob 2026-12-03, question 45 (a): the open screen says so in a line of its own and keeps the text for
copying. Waits for: the line's words, drafted for him to bless; then round 82 draws it on `Edit post` and
`Edit comment`.
Closed by jakob 2026-12-03 (~17:17), "10. as rec": `This edit was opened somewhere else. It can't be signed from here, but your text stays to copy.` (the five edits' sidecars, copy-voice; drawn on `EditCompose`'s `opened`, round 83).

### 363 · An application whose asker deleted their account · *design + contract* · **filed 2026-12-03** · **closed 2026-12-03**

jakob 2026-12-03, question 56, asked back: whether an applicant is already a full L1 actor; "if the
account was only existing on l2 in this phase then nothing point at it". Impl's fact (seam 552, C3): while
the application waits, account, key and address exist on L2 only. The recommendation put to him (seam 553):
the row leaves the queue and the server refuses the approval; an open pad answers as 345's "can no longer
be approved" case. Waits for: his word.
Closed 2026-12-03: decision D, left by jakob to the implementation loop ("we do whatever is easiest for impl here"), which chose the row leaving the queue and the approval refused (seam 566); an open pad answers `That application isn't waiting anymore.` (`Invites.md`, `ApprovePad.md`, round 83). `Invites`' `asker` = `deleted` and `invites.redactedApplication` leave in round 84's breaking change.

### 364 · An account's deletion time is not held · *implementation* · **filed 2026-12-03** · **narrowed 2026-12-03** · **closed 2026-12-29**

jakob 2026-12-03, question 70: "i think we should/must keep times of when things were deleted. even for
legal reason this might be necessary. and i like to be able to show it.." `ProfileDeleted`'s rule keeps
"the moment of the deletion". Impl's facts (seam 552, C4): posts and comments keep and show it
(`Removal.at`); a member's deletion time is stored and served nowhere (no contract field, `User.removal`,
the husk's shape); an applicant deleted before funding keeps no time. Waits for: impl, after the MVP; the
applicant's case is his legal call.
Narrowed by jakob 2026-12-03 (~17:17), question 8: "applicants that have no l1 writes don't need anything stored (legally)" (`DeleteAccount.md`, round 83). The item is the member's deletion time alone, after the MVP.
Closed 2026-12-29: the contract serves the member's deletion time (`User.removal`, `AccountRemoval.at`), and
`ProfileDeleted` shows it.

### 365 · How a key is lost at all, and `Sign out everywhere else` with the key · *design + contract* · **filed 2026-12-03** · **closed 2026-12-11**

jakob 2026-12-03, his side question to 13: how the device was signed out and its key destroyed, and
whether `Sign out everywhere else` could require the key. Impl's facts (seam 552, C2) and the design
session's recommendation (seam 553: keep it on a session alone, build the sign-out dialog's third
answer, close the three roads impl lists). `FeedLockLost`'s body said the lock was lost "when this
account was signed out from another device" (dropped, jakob 2026-12-09). Waits for: his word on the facts.
Narrowed by jakob 2026-12-03 (~17:52), the cure's part 1 "as rec.": a session ended elsewhere never erases
a key, backed or not (auth.md, Sign-out, PR #800; round 83 part d). A key leaves a device only by the
reader's own act or with a lock that can no longer open; the body's cause clause is item 375.
Closed 2026-12-11 (jakob 2026-12-11, b4): `Sign out everywhere else` works on sessions alone, with no
key and no dialog, as `Settings.md` already rules and both clients build; nothing changed (round 87).

### 366 · The verification link's landing with no answer · *design* · **filed 2026-12-03** · **closed 2026-12-03**

Round 81, on question 59. `Verified` and `VerifiedApp` now read the budget's refusal in the reset link
check's shape, but no answer at all has no words there. The reset link's own are `Can't reach the server
— this link can't be checked right now.` (`ResetNew`). Options: (a) the same line [lean: the same kind
of landing, words already blessed]; (b) words of its own. For jakob.
Round 82 draws option (a) as a PROPOSAL (`Verified`'s and `VerifiedApp`'s `link` = `fault`).
Closed by jakob 2026-12-03 (~17:17), round 82's proposal 3 "as rec": the drawn `fault` stands.

### 367 · An account whose Layer 1 budget can't cover an act · *design + contract* · **filed 2026-12-03** · **narrowed 2026-12-11**

jakob 2026-12-03 (~17:52), question 11: "you can draw it already (as we will need it for when we swap
our stand-in for the real L1 where top ups exist) but it is low prio as we do not need it right now."
jakob 2026-12-04, chat question 25 (as rec): the notice is a standing band on the feed.
Ruled 2026-12-11 (jakob 2026-12-11, the limits' points 3, 4 and 6): the budget is worded, not drawn, in
copy-voice as copy-only (*The Layer 1 budget*, *Why signing costs*): the notice `Your budget can't cover
this` over `Each signed action is paid for, and your budget doesn't hold enough for this one. Nothing was
signed or spent — your draft is kept.`, the one-line `Your budget can't cover this.`, the band's
headline `Your budget can't cover signing right now`, and the "?" text. Until the server names "cannot
cover" as its own answer, every refusal by the write rule reads the signing limit's words.
The L1 loop's facts (2026-12-11): on the real Layer 1 "cannot cover" is a state only a new burn ends;
waiting never ends it, and standing never pays it. Today the only payer is CoGra's admission fund (the
operator's burn on the stand-in); no member-facing top-up exists, and who may pay for a person is open. No
time can be promised: a burn counts from the network's next accepted marker, with no fixed cadence. A
person's standing being too low is a second cause, for which the network gives no answer of its own;
CoGra would have to compute it.
Waits for: the server's separate answer for "cannot cover" (a code or a field); jakob's words for the
band's second line and its action and for the "?" text's sentence on how to get more; then the band
drawn.

### 368 · A read that fails with content on screen · *design* · **filed 2026-12-03** · **closed 2026-12-04**

Round 83 part c, seam 564 (2). Three reads have no line: the feed's next page (`Feed.md` is silent; the
web still reads `… new posts can't load right now.`), a refresh of the post's page with the post on screen
(`PostDetail.md`), and a pull of a profile's Everything with acts on screen (`Profile.md:95`). Options in
round 83's for-jakob, part c, questions 1-3 (leans: `Couldn't load more` for the feed's next page, as
`Saved.md:121`; the feed's refresh shape with `this post` and `this profile`). An answered first read is
decided (question 64 (a)). Waits for: jakob's pick.
Closed by jakob 2026-12-04, questions 8, 9 and 10, all (a): `Feed`'s `load` = `more`, `PostDetail`'s `read` = `refresh-failed`, and `Profile`'s and `ProfileOther`'s `load` = `refresh-failed` draw them (round 83 part g).

### 369 · The trace's note words beyond opinions · *design* · **filed 2026-12-03** · **narrowed 2026-12-04** · **closed 2026-12-09**

Round 83 part c, seam 564 (1). The step rows are ruled and drawn (`RankPath.md:19-37`, `RankPath.jsx:70`).
`RankHop.md:7` and `RankRecords.md:5` give the note over a step and the records' line only for an
opinion: the publish, comment, citation, tag and feeling families, a deleted giver, and a row whose object
is not the reached thing have no example. Option (a), the row's words with the giver's handle in front
(as the build shows), is the lean. Waits for: jakob's word.
Narrowed by jakob 2026-12-04, question 11 (a): the note over a step of every family is the row's words with the giver's handle in front, a deleted giver standing as `a deleted account` (`RankHop.md`, copy-voice, round 83 part g). Left: the records' line for the other families and the note over the reader's own step of the other families (no words in the law).
Closed by jakob 2026-12-07, points 6 (a) and 7 (a) (the reader's own step in the reader's voice, `RankHop.md`; no records' line over a publish, a comment, a citation or a tag, `RankRecords.md`), and 2026-12-09, question 10 (a feeling about a topic keeps its records' line, `RankRecords.md`, the inspection round). The combined step's records are item 393.

### 370 · The sign-out dialog's wait · *design* · **filed 2026-12-03** · **closed 2026-12-04**

Round 83 part c, seam 564 (4). The dialog's three failures are drawn (`SignOutConfirm`'s `answer`); the
pressed answer's face while the lock is taken has no word. Options: (a) `Signing out…`, the row's blessed
word (`Settings.md:197`) [lean]; (b) the face unchanged; (c) words of its own. Waits for: jakob's pick.
Closed by jakob 2026-12-04, question 12 (a): the pressed answer reads `Signing out…` (`SignOutConfirm`'s `answer` = `signing`, round 83 part g).

### 371 · The did-not-land cards: order, an expiry while signing, a batch · *design* · **filed 2026-12-03** · **closed 2026-12-04**

Round 83 part c, seam 564 (7). `ComposeExpired` is registered (`feed.didntLand`). Unruled: the order of
two cards at once (built: the post's first; both stand above `feed.didntSign`, `Feed.md:5`); a profile
change that expires while it signs (today the bug notice; lean: the feed card, as a post's); which notice
stands when a post and its tag fail in one batch (lean: the post's alone). The profile family's card is
ruled (`ComposeExpired.md:13`) and not drawn. Waits for: jakob's picks.
Closed by jakob 2026-12-04, questions 13, 14 and 15, all (a): the cards stand newest first; a profile change that expires before its signing is taken closes the seal into `Your profile change didn't land` (`ProfileEditSeal.md`); a post and its tag failing together leave the post's notice alone (`ComposeExpired.md`, round 83 part g).

### 372 · The edit hold's open points · *design* · **filed 2026-12-03** · **narrowed 2026-12-04** · **closed 2026-12-09**

Round 83 part c, seam 566 (#798). The withdrawn lines while an edit is held (`EditCompose.jsx:127-129`
and the VALS hide them; `EditCompose.md:157` keeps "everything the reader chose"): a contradiction put
to jakob, not resolved. `Edit profile` and the badge while `Signing…` (`Profile.md:105`) are undrawn
(lean: as built, unchanged). Whether an applicant may edit their profile before their Registration lands
is open (lean: yes, the hold reads only their own last change). `CommentEdit`'s held `Sign the edit` is
now named (`commentEdit.sign`, `last` = `settling`); `EditCompose`'s is not, because naming it changes
`postEdit.sign`'s registered key rule. Waits for: jakob's answers; the `EditCompose` name for round 84's
breaking change.
Narrowed by jakob 2026-12-04, question 24 (a): the withdrawn lines stay while an edit is held; `EditCompose` and `CommentEdit` at `settling` draw them (round 83 part f). The other points were answered the same evening (16, 17, 23) and go to part g and round 84.
Narrowed again in round 83 part g: questions 16 and 17 (a) are law (`Profile.md`, `ProfileApplicant.md`: an applicant edits before the Registration lands; `Edit profile` and the badge look unchanged while `Signing…` and a tap does nothing). Left: question 23, `EditCompose`'s held `Sign the edit` is named in round 84's breaking change.
Closed by round 84: `postEdit.sign` is named under `last` and `opened` too, its rule "the signing or upload or last or opened chip's value".

### 373 · The removal closed on, beyond the feed · *design* · **filed 2026-12-03** · **narrowed 2026-12-04** · **closed 2026-12-07**

Round 83 part c, seam 566 (#799). `FeedRemoveConfirm` draws `Removing…` (`closedRemoving`) and the
failure (`closedFailed`) under the card. Open: the stream's closed road (`ReelMenu.md:45`; lean: the
rail's row line); the post's page and the thread (ruled in `RemoveConfirm.md:23-27` and
`CommentRemoveConfirm.md:23-27`, undrawn until the next point is settled); the card's two row-line places,
the comfort line inside `PostCard` and the removal's beneath it (lean: one slot, inside); the dialog closed
after a failure it showed (lean: as built, nothing removed, no line); the dialog raised again over a
removal still out (lean: as built). Waits for: jakob's picks.
Narrowed by jakob 2026-12-04, question 19 (a): one row-line slot per card, inside it under the action row; `FeedRemoveConfirm`'s `closedRemoving` and `closedFailed` stand there (round 83 part f). The stream (18), the dialog closed after a failure (20) and raised again (21) were answered the same evening and go to part g; the post's page and the thread are drawable now.
Closed in round 83 part g on jakob's answers of 2026-12-04, questions 18, 20 and 21 (a): the stream's closed road stands on the rail's row line (`ReelMenu`'s `whose` = `own-removing`, `own-remove-failed`); the post's page draws it in the card's slot (`RemoveConfirm`'s `closedRemoving`, `closedFailed`); a dialog closed after a failure removes nothing and leaves no line; a dialog raised again over a removal still out shows `Removing…` and `Close`. The thread waits on a comment card's slot (item 382).

### 374 · The deletion link's landing answered INTERNAL · *design* · **filed 2026-12-03** · **narrowed 2026-12-11** · **closed 2026-12-11**

Round 83 part c, seam 564 (5). `DeleteAccountConfirmed`'s link check is listed with the reads in
copy-voice (*Faults by code*, the noun form), where question 64 (a) gives `INTERNAL` the no-answer line,
`Can't reach the server — the deletion can't be confirmed right now.`; but it is also an act, where
`NetworkError.md:35` says an `INTERNAL` line never says the server can't be reached. Left without a
pointing line. Also: `ChangeEmailConfirm.md:48` and `:52` answer Resend and Cancel offline with "the
network error answers", which names no shape. Waits for: jakob's reading.
Narrowed 2026-12-11 (round 87): the landing's `INTERNAL` reads as written in `DeleteAccountConfirmed.md`
(jakob 2026-12-04, question 22). The offline answer names `That didn't send. Try again.`, the One rule's
words for a form, where the host is a form: `ChangeEmailConfirm`'s `Resend` and `Cancel the change`,
`DeleteAccountMail`'s `Resend the link` and `DeleteAccountPending`'s `Cancel`. Left: the four hosts that
are a card, a card's row or a band, where the One rule's card clause reads `That didn't go through.`
with `Retry` at its end: `ApplicantFeed`'s `Resend the link` on the verification card, `Settings`'
`Sign out everywhere else`, and `Cancel` on `FeedDeleting`'s and `SettingsDeleting`'s deletion band.
Options: (a) the card's words and shape, the line last on its card or band with `Retry`; (b) the
form's `That didn't send. Try again.` there too. For jakob.
Closed on jakob's answer of 2026-12-11 (round 87's review, choice 3 (a)): offline, the four read the One
rule's card clause, `That didn't go through.` last on the card, row or band with `Retry` at its end
(`ApplicantFeed.md:63` on `feed.verifyCard`, in the card's own ink; `Settings.md:113` on
`settings.sessions.elsewhere`; `FeedDeleting.md:21` and `SettingsDeleting.md:17` on the deletion band),
and copy-voice's *One rule* names them, copy-only. No board draws them.

### 375 · A dead lock's notice once no remote end erases a key · *design + contract* · **filed 2026-12-03** · **closed 2026-12-04**

Round 83 part d, the cure's part 1 (auth.md, Device lock: "an account left with no key on the device
is told so once"). CONTRADICTION: `FeedLockLost.md:3` tells every dead lock, and `:15`-`:17` give an
account with a code `What you kept here is gone` with `KeyElsewhere`'s card under it; a browser never
locks a backed key, so a dead lock there leaves the key, and the web tells nothing (PR #800). Options:
(a) the web tells it too, the `What you kept here is gone` notice alone with no key card, auth.md widened
[lean: the words exist and the lost draft and picks are worth one notice]; (b) silence on the web, the
notice narrowed to an account left with no key. Also: `:3` names one dead cause, auth.md three (the lock
gone, no lock id held, the secret not opening it); and `:13`'s `It was locked when this account was
signed out from another device` is untrue when the reader's own `Sign out, keep them locked` made the
lock (options: (a) keep it; (b) drop the clause [lean]; (c) a body per maker). Waits for: jakob's picks.
Closed by jakob 2026-12-04, questions 27 (a) and 28 (b): in a browser a dead lock is told by `What you kept here is gone` alone, no key card under it (`FeedLockLost`'s `code` = `made`, `wording` = `browser`); the no-code body drops its cause clause; `FeedLockLost.md:3` names auth.md's three ways a lock dies (round 83 part f). auth.md's "told so once" sentence is the docs loop's to widen.

### 376 · The forget box's line and a kept key · *design* · **filed 2026-12-03** · **narrowed 2026-12-04** · **closed 2026-12-11**

Round 83 part d. `Your key, your draft, any kept picks and what you've seen are cleared from this
browser when you sign out.` (`Settings.md:153`, `:155`) is still true of the reader's own sign-out and
says nothing of a session ended elsewhere, which now keeps the key (on the web a backed key in place,
refused). Options: (a) keep it [lean: it speaks of "when you sign out"]; (b) a sentence for the remote
end. Also undrawn (w-keepkey): a kept backed key of an account that never signs in here again stays,
refused, with no way to drop it. Waits for: jakob's word.
Narrowed by jakob 2026-12-04, chat question 29 (a): the line stays as it is. Left: the kept backed key of an account that never signs in here again (w-keepkey).
Closed 2026-12-11, (a) (jakob 2026-12-11, a7): a kept backed key of an account that never signs in here
again stays, refused and sealed, with no way to drop it; nothing changed (round 87).

### 377 · The close dialog: locked or closable while it answers · *design* · **filed 2026-12-03** · **closed 2026-12-04**

Round 83 part d, census-8182. CONTRADICTION: `RejectConfirm.md:15` "the dialog stays up until the closing
answers" against `:31`-`:33` (`Keep it` reads `Close` from the press; tapping it closes the dialog and the
closing goes on, `Closing it…` on the row); the same pair in `RejectAllConfirm.md:23` against `:39`-`:41`.
Both clients built `:15` only. The remove dialogs carry the same pair (`RemoveConfirm.md:7`, `:21`-`:23`)
and #799 built their closed road. Options: (a) the closed road rules and `:15` reads "until the closing
answers or the reader closes it" [lean: the remove dialogs' built reading]; (b) `:15` rules, the closed
road leaves. Waits for: jakob's pick.
Closed by jakob 2026-12-04, question 30 (a): `RejectConfirm.md:15`, `RejectAllConfirm.md:23`, `RemoveConfirm.md:7` and `FeedRemoveConfirm.md:7` read "until the closing (the removal) answers or the reader closes it" (round 83 part g).

### 378 · An immediate deletion keeps nothing, yet the funding row stays · *design* · **filed 2026-12-03** · **closed 2026-12-04**

Round 83 part e, CONTRADICTION: `DeleteAccount.md:35` "CoGra's servers keep nothing of an applicant deleted before
anything of theirs landed, the moment of the deletion included GIVEN User.deletionPath reads IMMEDIATE" against
main's `auth.md:701-702` "the funding row and the burn beneath L1 stay with the address, which is never funded
again" and `erasure.md:268-269` "the burn beneath L1 and the address's funding row stay". Since the merged rule an
IMMEDIATE applicant may be one an approval funded. Options: (a) the rule gains "save the funding row of an
address an approval funded" [lean]; (b) the server drops the row too; (c) the rule stays as a statement about the
person only. Waits for: jakob.
Closed by jakob 2026-12-04, question 31 (a): `DeleteAccount.md:35` names what stays, the funding row and the burn beneath L1 of an address an approval funded, and the nightly backups until they age out (seven dailies and four weeklies, about thirty days, `deploy/env/backup.env.example`) (round 83 part g).

### 379 · The pending marker still lifts the face off the action row · *design* · **filed 2026-12-04** · **closed 2026-12-07**

Round 83 part f. jakob 2026-12-04, question 4: the face must stay "in one line with the other actions".
The row lines now stand in the card's slot under the action row (`PostCard`'s `rowLine`), but the
pending marker (`Waiting for your key`, `Waiting for your review`) still stands in the stance column under
the face, so the face rises above the other actions on `PadPending` and `PadPendingReview`. Options: (a)
the marker moves to the same slot under the action row [lean: his rule, one slot]; (b) it stays, a marker
being no row line. Nothing changed. Waits for: jakob.
Closed by jakob 2026-12-07, point 2 (a): the marker stands in the post card's row-line slot under the action row, the face level with the other actions (`StanceControl` places it there under `lineBelow`, still named `stance.pending`; `PostCard` keeps its height). `PadPending`, `PadPendingReview`, and the post cards of `PostDetail`, `History` and `Saved` under `pick` draw it (round 83 part g). A comment card has no row-line slot yet; filed as item 382.

### 380 · The void recovery code's line: its place, and the decline over a backed key · *design* · **filed 2026-12-04** · **closed 2026-12-07**

Round 83 part f, question 34 (words blessed "as rec"); seam 575 point 5 and seam 578. The snackbar `That
code doesn't work for this account. You can make a new one in settings.` is drawn as a PROPOSAL of place
on `ApplicantWaiting`'s `ending` = `void-code`, where `Key made and backed up.` would stand at the
ceremony's end. Waits for: jakob's look. Also (seam 578, point 2): where the key already on the device has
a backup, the decline's `Key made — no backup yet. You can make a code in settings.` is untrue; no drawn
line covers that ending. Nothing changed; options for him: (a) a line of its own (new words); (b) the
ceremony's plain end with no snackbar; (c) `Key made and backed up.`. Waits for: jakob.
Closed by jakob 2026-12-07, points 1 (a) and 4 (c): the void code's place is blessed (the PROPOSAL markers leave `ApplicantWaiting`, `RecoveryCode` and copy-voice); the decline over a backed key reads `Key made and backed up.` (`KeyDecline.md`) (round 83 part g).

### 381 · How a reader on the stream learns that a hold now waits on `Didn't sign` · *design* · **filed 2026-12-04** · **narrowed 2026-12-07** · **closed 2026-12-09**

Round 83 part f, question 4. A hold on the stream with no word back becomes a row on `Didn't sign`
(`Reel.md`); the law's only signal is the door card at the feed's head (`Feed.md:3`), which the stream
does not show. Options: (a) nothing on the stream, the door card at the next feed visit; (b) the
stream's snackbar points at the page (new words); (c) the face's ring and a quiet mark until the reader
leaves the clip (new drawing). Nothing drawn. Waits for: jakob.
Narrowed by jakob 2026-12-07, point 3 (a) "for now": nothing on the stream, the feed's door card is the signal (`Reel.md`, `RowSigning.md`, round 83 part g). Stays open only because jakob may think again.
Closed by jakob 2026-12-09 (15:32, and 18:05, point 1 (a)): the stream says a hold's failure, the no-word-back hold's too, in its error snackbar, and a hold whose snackbar leaves unanswered stands as its row on `Didn't sign`, the door card at the feed's head (`Reel.md`, `DidntSign.md`; the inspection round).

### 382 · A comment card's row-line slot · *design* · **filed 2026-12-07** · **closed 2026-12-07**

Round 83 part g. jakob 2026-12-04, question 19 (a), and 2026-12-07, point 2 (a): a card's row line and
its pending marker stand in one slot inside the card under the action row, "breaking the alignement of
the ation row always looks janky". `PostCard` has the slot (part f; the marker joined it in part g).
`CommentCard`'s action row centres its items too (`CommentCard.jsx`, `alignItems: "center"`), and its
`StanceControl` takes no `lineBelow`: a kept pick's `Waiting for your key` / `Waiting for your review`
and a hold's row line still stand under the face, lifting it, on `History`, `Saved` (`commentPick`),
`ReplyEntry` (`pick`) and the feed's comment cards. The removal's closed line in a thread
(`CommentRemoveConfirm.md:23`, `:27`) waits on the same slot. Options: (a) `CommentCard` gets the same
slot, the marker and the row lines in it, `postDetail.threadSheet.commentCard.actionRow.stance.pending`
and its kin keeping their names [lean: one rule for every card]; (b) a comment's row stays as it is.
Waits for: jakob.
Closed by jakob 2026-12-07, point 5 (a): `CommentCard` has `PostCard`'s slot under its action row; the kept pick's marker stands first in it (still named `stance.pending`) and every row line under it, the face level with the other actions (`History`, `Saved`, `ReplyEntry` under `pick`); the thread draws the removal closed on there (`CommentRemoveConfirm`'s `closedRemoving`, `closedFailed`) (round 83 part h).

### 383 · The key shown before it is lost: the sign-out without a backup and the deletion's key step · *design* · **filed 2026-12-07** · **closed 2026-12-21**

jakob 2026-12-07, points 3 (a) and 2, and his look at `Settings · signing out without a backup` ("still
missing my choice of showing the user the key he is about to loose"). Two surfaces, one step: the
sign-out dialog for a key without a backup (`SignOutConfirm`) shows the key itself before it can be
locked or erased, not only a door to `Show my key`; and the deletion shows the key in the deletion
process itself and on the seven days' waiting screens (`DeleteAccount`, `DeleteAccountPending`). Drawn in
the launch round with the deletion's key step, one step for both (new words: proposals on the boards).
Waits for: the launch round.
Closed by the launch round (jakob 2026-12-07, points 1 to 3; jakob 2026-12-21, points 17 to 19): one step, `KeyStep`, shows the key itself in `YourKey`'s two encodings, led by `Your key is yours to keep. Copy it before you go.`, above the three answers of `Sign out without a backup?` (`SignOutConfirm`), above the commitment of the deletion's request on both paths (`DeleteAccount`), on the grace page (`DeleteAccountPending`) and on the frozen screen (`AccountFrozen`); it never holds an answer, and the band and the settings row carry nothing new (round 89).

### 384 · What an applicant's deletion does to this device, and the deletion's export step · *design* · **filed 2026-12-07** · **narrowed 2026-12-21** · **closed 2026-12-21**

jakob 2026-12-07, points 10 ("as rec"), 1 (a) and 2. After an applicant's press of `Delete my account`, a
"don't remember" device removes the account's key, draft and picks, and a remembered account's key stays,
both clients alike; the step before the press says this device will not keep the key. The export step is
always shown and never blocks, going on without the key being an explicit second choice; the key is shown
in the deletion process and on the seven days' screens (item 383). `DeleteAccount.md:33` (`NEVER anything
is erased from this device`) and `:35` change with it in the launch round; round 83 leaves both as they
stand. Waits for: the launch round.
Narrowed by the launch round (jakob 2026-12-07, point 10; jakob 2026-12-21, point 20): `DeleteAccount.md:33` and `:37` say that a don't-remember device removes its copy of the key, the draft, the kept picks, the rows on `Didn't sign` and the did-not-land cards at an applicant's press, and a device that remembers the account keeps them; the export step stands above `Delete my account` and never holds it (round 89). Stays open for the words of the step's line that this device will not keep the key, which no ruling gives yet. Waits for: jakob.
Closed by the launch round (jakob 2026-12-21, K3): on a device whose don't-remember switch is on, the applicant's key step reads `This device won't keep it.` under its lead (`DeleteAccount`, `forget` = `on` with `reader` = `applicant`; `DeleteAccount.md`, round 89).

### 385 · A Revoke that did not go through has no picture on Invites · *design* · **filed 2026-12-08** · **closed 2026-12-09**

Round 84, part 1. `Invites.md:109` keeps the law (the card stays, `That didn't go through.` last on that
link's card with `Retry` at its end), and `PayoutAddress`'s `children` slot is where it stands, but no
board draws it and no path is registered for it: the invite link's refused copy, retired in this round
(jakob 2026-12-08), was the line's only drawn instance on the card. Settings' session `Revoke` is drawn
(`session` = `failed`). Options: (a) draw it as a `revoke` chip value on `Invites`, registering a new path
in an ordinary round (adds only); (b) leave it to the sidecar and the shared row line. For jakob.
Closed by jakob 2026-12-08 (17:44), (a): `Invites`' `revoke` chip draws `failed`, the line and its `Retry`
last on the first live link's card, named `invites.link.revokeFault` and its `retry` (the inspection round).

### 386 · The homepage tile's third stripe is a retired colour · *design* · **filed 2026-12-09** · **closed 2026-12-09**

Round 84, part 2. `thumbnail.html` (the homepage tile, readme §15) draws four palette stripes as literal
hexes, `#FEAA81`, `#B7AF26`, `#006C4F`, `#A5004A`; the third is the light `success`, a role round 84
retired (item 138). No board or guideline reads it. Options: (a) the stripe takes another role's hex
(which one is a drawing choice); (b) three stripes. Nothing changed. For jakob.
Closed by jakob 2026-12-09 (18:08), (b): the tile draws three stripes, `#FEAA81`, `#B7AF26`, `#A5004A`, in
three rows (the inspection round).

### 387 · The settings example card shows a Reading row under Writing · *design* · **filed 2026-12-09** · **closed 2026-12-11**

Round 84. `components/core/settings.card.html` draws its first group as `Writing` with the switch row
`Show exact values` above `Default license` and the footnote `Every signed action is paid for
separately.`; on the drawn page (`_shared.jsx`) `Show exact values` is a Reading row and Writing holds
`Default license` alone. The switch row took the retired `Confirm multi-action submits` row's place in
the example (part 1), since the card's subtitle promises the row's four trailing edges and the switch
is one of them. Options: (a) the example's first group becomes two, `Reading` with the switch row and
`Writing` with the license row and the footnote; (b) the switch row moves under a group that is its
own on the page; (c) the example stays a specimen whose labels need not match the page. Nothing
changed. For jakob.
Closed 2026-12-11, (a) (jakob 2026-12-11, a6): the example draws the page's two groups in the page's
order, `Writing` with `Default license` and the page's footnote, `Reading` with its `?` and
`Show exact values` with its status line (`settings.card.html`, `SettingsRow.prompt.md`; round 87).

### 388 · A no-change edit greys `Save` again · *design* · **filed 2026-12-09**

The inspection round, hand test H4. Editing a profile field back to what it was leaves `Save` awake, as
`ProfileEdit.md:39` rules today. jakob 2026-12-09 (his hand test, line 80): "for sure can come after mvp
release". Options when it is taken up: (a) `Save` greys again once every field reads as it was;
(b) as today. `ProfileEdit.md:39` stays until then. Waits for: after the MVP.

### 389 · A batch field for the score on a profile's cards · *contract* · **filed 2026-12-09**

The inspection round, hand test H5. A profile's cards show their score only once each post's trace was
read. Impl's facts: up to 20 trace requests and 20 ranker calls a page today; one and one with a batch
field on the backend. jakob 2026-12-09 (15:32), "as rec accept it for now": the cards stay as built.
Waits for: the backend's batch field, then both clients read it.

### 390 · A usable desktop layout · *design* · **filed 2026-12-09**

The inspection round, hand test H11 (his line 30). The web is drawn and built for a phone's width; on a
desktop browser it stands as a narrow column. Parked by jakob: after the MVP. The caret showing on text
that is no input is a client defect and impl's, not this item. Waits for: after the MVP.

### 391 · The ordinary snackbar is weak over a dark video in the light theme · *design* · **filed 2026-12-09** · **closed 2026-12-11**

The inspection round, the error snackbar's thread (jakob 2026-12-09, 15:51). On the stream the light
theme's snackbar bar stands over a dark clip, and the bar and the video beneath meet at low contrast.
The error form's icon colour is set for the inverse ground, not for the video beneath. Options: (a) a
ring or shadow on the bar over media; (b) the bar takes the dark theme's ground over a clip; (c) as
today. Nothing changed. For jakob.
Closed 2026-12-11, (b) (jakob 2026-12-11, b5): over a clip every snackbar the stream raises is the light
bar in both themes, the dark theme's ground, ink, action colour and error glyph (`Reel.md`, the
`Snackbar` master, readme §11). The boards drew it so before the ruling: the stage is a dark scope and
the boards' shell re-declares every alias inside it, so no token, alias or picture changed (round 87).

### 392 · A comment edit has no key-absent WHEN · *design* · **filed 2026-12-09** · **closed 2026-12-11**

The inspection round, item 23. `CommentEdit.md` and `CommentEditVideo.md` end with the dead-lock sentence
`EditCompose.md:193` writes for a post (`the key notice says the standing card's own title and sentences,
This account can't sign anymore over …`), but neither law has a WHEN for a comment edit signed with no key
on the device that opens the key notice, as `EditCompose.md:135` has for a post's edit. How a comment
edit behaves without its key is unwritten. Nothing changed. For design.
Closed 2026-12-11, the post edit's mirror: a comment edit signed with no key on the device raises the
key-absent seal, its way out `Not now`, back to the edit with the changes as they were, nothing staged
or signed and no `Keep the draft, restore later` (`CommentEdit.md`, `CommentEditVideo.md`; round 87).

### 393 · Every record behind a step names exactly what it is · *design* · **filed 2026-12-10** · **closed 2026-12-11**

Ruled (jakob 2026-12-10, the inspection round's question 3): EVERY record behind a trace's step names
exactly what it is, for every step, not only the citing comment's. Two records never read the same words:
records that read alike look like duplicates, and they are the two edges of one act ("i wrote the comment
and the comment points at this"). The words per record are NOT ruled: a reading lane prepares a proposal
per step family (an opinion's, a feeling about a topic, a publish, a comment, a citation, a tag, the
combined `Cited it in your comment` step of `RankPath.md:17`, `:29`) for jakob. What changes with it
includes the feeling's records line drawn this round, where both records read `How you feel about
#saltmaps` (`RankRecords`), and `RankRecords.md:17` ("a record says what it is in its step's own title").
`RankRecords`' law and board are unchanged until the words are ruled. For jakob.
Closed 2026-12-11 (jakob 2026-12-10, records 1 to 3; 2026-12-11, B3, c2, records 4 and small point 5):
one row per record, oldest first, each naming the act it was; the only record reads the step's title; the
words per family are copy-voice's *The records' own words*; a tag's records read alike, `Tagged it
#saltmaps`; a citation's step lists only the citation that reaches the thing, never another citation of
the same comment (`RankRecords.md`, `RankRecords` drawn for the opinion and the feeling; round 87). The
families no step title names are item 399.

### 394 · The `error` glyph has no reference copy in `assets/icons/` · *design* · **filed 2026-12-10** · **closed 2026-12-10**

The inspection round, item 18. `iconography.md:20-22` says every glyph `Icon` holds "is a file in
`assets/icons/`"; the error snackbar's `error` (Material's filled `error`, `Icon.jsx`) has none, because
the round's lanes add no image file. The path data to copy is `Icon.jsx`'s, verbatim. Options: (a) add
`assets/icons/error.svg` in the house form (24×24, `currentColor`, the classic filled path); (b) the
inventory sentence names the exception. Nothing changed. For the orchestrator.
Closed 2026-12-10, (a), the set's own rule: `assets/icons/error.svg` holds `Icon.jsx`'s path verbatim, in
the house form (the inspection round).

### 395 · A size's number and its unit split across lines · *design* · **filed 2026-12-10** · **closed 2026-12-11**

The inspection round, item 3. Under a picture row the line `That picture is too big — a picture can be
up to 10 MB.` wraps between `10` and `MB.` at 390px (`ComposeUploading`'s and `ReplyPictures`' `upload`
= `too-big`, both themes). Options: (a) a size's number and unit never part (a no-break space in the
message); (b) as drawn. Nothing changed. For jakob.
Closed 2026-12-11, (a) (jakob 2026-12-11, c5): a no-break space stands between a size's number and its
unit on every surface, the rule in copy-voice's *Screens say MB* and drawn in the two video lines,
`up to 100 MB.` and `up to 50 MB.`; the picture's line left with its state (round 87).

### 396 · The error snackbar's two-line message covers the caption's `More` · *design* · **filed 2026-12-10** · **closed 2026-12-11**

The inspection round, item 18. At the house snackbar's place on the stream (80px off the screen's foot)
the two-line `Can't reach the server — this may or may not have gone through.` rises over the caption's
last line and its `More` opener (`Reel`'s `no-word-back`, 390px); the one-line messages clear it. Options:
(a) as drawn, the snackbar standing over the caption while it shows; (b) the caption rises above the
snackbar while it shows; (c) the stream's snackbar sits lower. Nothing changed. For jakob.
Closed 2026-12-11, (a) (jakob 2026-12-11, a5): the two-line error snackbar stands over the caption's
`More` as drawn, the caption back as soon as the bar goes; nothing drawn or written changes (round 87).

### 397 · Elements that carry two flow numbers · *design* · **filed 2026-12-10**

The inspection round's marker census. `DidntSign`'s `didntSign.unsigned.retry` carries both 2 and 3 on
each of its 12 drawn rows (unchanged since before the round); lane F counted one such element on
`TagPage` and lane P one on `Profile` (`data-flow="9"` twice). The house rule is one number per element.
Nothing changed. For the orchestrator.

### 398 · What an expired `Didn't sign` row of a kind with no did-not-land card becomes · *design* · **filed 2026-12-11** · **ruled 2026-12-11** · **drawn 2026-12-16** · **closed 2026-12-16**

Round 87, item 16 (G3). A post's or a profile change's `Didn't sign` row stands about an hour from the
press of its act and then turns into its act's did-not-land card (`DidntSign.md`, jakob 2026-12-11
through impl, seam 650). Those are the two cards the boards draw. No card is drawn for a comment, an
edit, an opinion, a vouch, a walk-back or the kept picks' batch (`ComposeExpired.md:13` words a title
for an opinion, a comment and an edit, but no board draws them; it words none for a vouch, a walk-back or
the batch), so the law says nothing of what their expired row becomes. Options: (a) their expired row
simply leaves the page, as the build does today (seam 653); (b) a did-not-land card is drawn for each of
those six kinds, with titles for the three that have none. For jakob.
Ruled by jakob 2026-12-11 (round 87's review, choice 1 (b)): an expired row of each of those six kinds
turns into a did-not-land card of its own kind, as a post's and a profile change's row do; the cards are
drawn in the next round. Still to do there: the six cards (comment, edit, opinion, vouch, walk-back, the
kept picks' batch) drawn and written into `DidntSign.md` and `ComposeExpired.md`; the titles of the
vouch's, the walk-back's and the batch's card, which `ComposeExpired.md:13` words none for, are jakob's
words to pick and are open. Until the drawing, no law line or board changes: the expired row of those
kinds leaves, as built. Waits for: the next round, and jakob's three titles.
Drawn in round 88 (lane D) on jakob's titles of 2026-12-16 (follow-up D): `ComposeExpired`'s `kind` chip
draws the card of a comment, an edit, an opinion, a vouch, a walk-back and the kept picks' batch (and the
profile change's, drawn nowhere before), each with `Dismiss` alone; `ComposeExpired.md` and `DidntSign.md`
say that every expired row turns into its card. Done, save two bodies that are a PROPOSAL still jakob's:
`Your walk-back on "The long way home" couldn't finish settling. Nothing was spent.` and `Your 4 kept picks
couldn't finish settling. Nothing was spent.` (copy-voice, *A post that didn't land*). Waits for: his word on
the two bodies.
Closed on jakob's answer of 2026-12-16 (round 88's review, point 19, as recommended): both bodies as
proposed, and the picks' singular `Your kept pick couldn't finish settling. Nothing was spent.`
(copy-voice, *A post that didn't land*; round 88, lane E).

### 399 · The records and steps of the families the trace does not name · *design* · **filed 2026-12-11**

Round 87, item 10 (the records lane's row 9). A path can cross an Owner, Join Request, Accept, Ratify,
Send, Bid, Invitation or Participant record (`docs/primitive/feed-ranking.md:172-175`), but neither
`RankPath.md` nor copy-voice's *The records' own words* names a step or a record of those families, and
both clients read every one of them as an opinion (`Opinion of …`). The records lane leaned to a small
later round in the chronicle's verbs. Nothing changed. For jakob, in a later round.

### 400 · The registration's rate limit: a retry or not · *design* · **filed 2026-12-11** · **closed 2026-12-15**

Round 87, the limits' point 5. `Too many tries…` stands only where a person tried again (sign-in, codes,
links, the password and the reset), and what is not a retry reads `You've reached the limit for now. Try
again in a little while.` (jakob 2026-12-11). The registration, refused by its limit per IP or per invite
link (`Join.md:87`, `JoinErrors.md:59`, `Join`'s `answer` = `limited`), is in neither list, so it
still reads `Too many tries. Wait a little, then try again.` Options: (a) a retry, as a sign-in is (the
line stays); (b) not a retry, as the mails are (the limit's line). Nothing changed. For jakob.
Closed on jakob's answers of 2026-12-11 (round 87's review, choice 4 (b)) and 2026-12-15 (the shorter
sentence): the registration is not a retry, and its limit reads the not-a-retry line, now
`Limit reached for now. Try again in a little while.` everywhere that line stands (`Join.md:87`,
`JoinErrors.md:59`, `Join`'s `answer` = `limited`; copy-voice's *Faults by code* lists it there).

### 401 · A `RATE_LIMITED` answer on a signing surface · *design* · **filed 2026-12-15**

Round 87's client passes (seam 655, first bullet; seam 658). No board draws a `RATE_LIMITED` answer on a
signing surface: the pad, the seals, the kept picks or the reply. The server does not send it there today,
and nothing is ruled for it. Both clients improvised: Android reads it as each surface's own fault (the
pad's fault line, the kept picks' bug notice, the approval pad's failure); the web shows the pad's
no-answer line with `Retry`, the seals' and kept picks' bug notice, and `Too many attempts…` in the
reply's field rows. Whether the not-a-retry line (`Limit reached for now. Try again in a little while.`)
or the signing limit's notice belongs there is a ruling. Nothing changed. For jakob, once the server can
send it there.

### 402 · The all-removed tag card on a History board · *design* · **filed 2026-12-15** · **ruled 2026-12-15** · **closed 2026-12-16**

Round 87, lane G (seam 655). `feed.tagCard.leftOut` is registered on `FeedTagShapes`' `#oldpier`, but
no History board draws a tag card whose every thing was removed, so `history.tagCard.leftOut` cannot be
registered (both clients draw the line on History; Android's `TagFeedCardTest.kt` pins the path).
Ruled by jakob 2026-12-15: drawn in the next round, with backlog 398's six did-not-land cards. Lane G's
suggestion for the place, `History · search`'s Tags section beside `#midsummer`, is a suggestion only;
which tag and what count are jakob's. Waits for: the next round.

Ruled by jakob 2026-12-16 (follow-up D, as recommended): `#oldpier`'s card, reading `2 removed things
aren't shown.`, in `History · search`'s Tags section beside `#midsummer`. Round 88's lane B stopped the
drawing: that section already holds three tags (`#moorings`, `#mudflats`, `#midsummer`) closed by
`See all tags`, and its cap is three (`HistorySearch.md`), so a fourth card breaks the cap, while putting
`#oldpier` in another card's place would drop that card's registered key. Waits for: jakob's pick of the
way to stand it there (the options are in round 88's hand-off).
Closed on jakob's answer of 2026-12-16 (round 88's review, point 6, as recommended): `History · search`'s
`leftOut` chip, at `card`, stands `#oldpier`'s all-removed card in `#mudflats`' place, both drawn, one shown at a
time; `history.tagCard.leftOut` is registered (`HistorySearch.md`; round 88, lane E).

### 403 · A feed over several tags · *design* · **filed 2026-12-16**

Round 88, item 1 (jakob 2026-12-16, his hand-test line 8). The feed filter's tag section let one tag
narrow the feed, which only repeats that tag's own page, so it is retired with its board. It returns as
a feed over several tags the reader picks (chips or the full list), holding the things that carry at
least one of them, its section then named `Tags`. `Your tags` stays, opened from Explore. The topic feed
`docs/` describes (`hashtag.md`, `api-spec.md`'s `FeedRankFilter.topic`, `feed-ranking.md`) has no design
surface until then. Waits for: after the MVP.

### 404 · The "?" on the empty Saved and the empty History · *design* · **filed 2026-12-16** · **closed 2026-12-16**

Round 88, item B3 (jakob 2026-12-16, point 6). Saved and History carry a "?" in the header on every
board that draws their search field, 24 boards. `SavedEmpty` and `HistoryEmpty` draw no search field
(`SavedEmpty.md`, `HistoryEmpty.md`), and the boards leave their header without the "?". Saved's dialog
explains the search only; History's second paragraph says when a thing joins History, which an empty
History could also use. Whether the empty pages carry the "?" is jakob's. Waits for: his word.
Closed on jakob's answer of 2026-12-16 (round 88's review, point 4, as recommended): the empty History
carries `history.header.help` and opens the same dialog `History` (`HistoryEmpty.md`); the empty Saved
carries none (round 88, lane E).

### 405 · Two `Searching` dialogs with their own texts · *design* · **filed 2026-12-16** · **closed 2026-12-16**

Round 88, item B3. jakob's ruled words for Saved's dialog (point 6, "all as rec") title it `Searching`
and read Explore's first paragraph without `— what they made follows them`, and without Explore's
second paragraph, which speaks of ranking. `HelpDot.prompt.md` says the "?" texts are reused verbatim,
"never improvise a variant", and `check-help-notes.mjs` held one text per title; it now keys a title
two hosts share by where it opens. Whether the two stay as ruled, Saved's is retitled, or the two
share one text is jakob's. Waits for: his word.
Closed on jakob's answer of 2026-12-16 (round 88's review, point 7, as recommended): two texts under
the one title `Searching`, Explore's and Saved's, each keyed by where it opens.

### 406 · What the stream menu's opinions and `Cited by` rows read at zero · *design* · **filed 2026-12-16** · **closed 2026-12-16**

Round 88, item C5 (point 5e). The two rows carry their counts in the post page's words
(`6 opinions on this post`, `Cited by 4`). At zero the page's line stands nowhere
(`PostDetail.md:35`, `:37`), while the menu row stays, the post's other door to the empty sheet
(`ReelMenu.md:15`, `PostCard`'s prose). The two rules conflict, so the zero case is not written: the
rows read as before, `Opinions on this` and `Cited by`. Options: (a) keep the bare words at zero;
(b) `0 opinions on this post` and `Cited by 0`; (c) the rows go at zero, which drops the stream's
only door to the empty sheets. Waits for: his word.
Closed on jakob's answer of 2026-12-16 (round 88's review, point 11, as recommended): (a), the rows
read as they do, `Opinions on this` and `Cited by`, at zero; the menu row stays the post's door to the
empty sheet while the page's line stands nowhere (`ReelMenu.md:15`, `PostDetail.md:35`).

### 407 · The stream caption's More and tags line share 17px of target · *design* · **filed 2026-12-16** · **accepted for now 2026-12-16**

Round 88, item C3. Measured at 360 wide, folded and unfolded: `reel.caption.more`'s 48px target
(y 642 to 690) and `reel.caption.tagsLine`'s (673 to 721) overlap by 17px at 1x, by 9px at 2x;
the tags line clears `reel.seekLine`'s target by 7px and the rail by 16px at 1x. The post page's
two count lines overlap the same way and were accepted under WCAG 2.5.8's spacing exception
(jakob 2026-10-05). Accepted for now (jakob 2026-12-16, round 88's review, point 12), to be looked at
again if it feels bad on the phone when a tester actually taps one of the two. Still open: that look; the options
then are 17px more between the opener and the line (the caption 17px taller) or the opener at the
description's line end. The description's 18px window under a long title at 2x is gone: the
unfolded caption scrolls its whole text, title and description together (point 13; round 88,
lane F). Waits for: a tester's word.

### 408 · An upload part refused by the rate limit · *design* · **filed 2026-12-16** · **closed 2026-12-16**

Round 88, item D7 (impl seam 675, its web PR 932). An upload part answered `RATE_LIMITED` is sent
again a bounded number of times (six sends, about 15 to 31 s on the web); past the bound the reader
sees the ordinary failed-upload reading, `That video didn't upload.` with `Retry` (and `Remove it`),
the law's reading for a failure a retry can change (`CommentEditVideo.md:19`, `CommentEdit.md:109`).
copy-voice already says so ("An upload answered `RATE_LIMITED` is this fault", jakob 2026-11-19,
told). No board draws a limit line for an upload. Options: (a) as built, the ordinary failed
reading; (b) the not-a-retry limit's sentence, `Limit reached for now. Try again in a little while.`,
in that line's place. Nothing changes until he says. Waits for: his word.
Closed on jakob's answer of 2026-12-16 (round 88's review, point 25, NOT as recommended): the reader is told
it is a limit, since an immediate retry changes nothing and waiting does. The failed-upload line reads
`Limit reached for now. Try again in a little while.` in the fact's place, the row keeping `Retry` and
`Remove it`, and a seal's gate reads it before `Signing waits for it.` with `Retry` (copy-voice, *A clip
that didn't upload*; every upload host's sidecar; the `limited` / `upload-limited` chip values; round 88,
lane E). Amended on jakob's answer of 2026-12-16 16:53 ("short form"): on the upload hosts the line reads
`Limit reached for now.` and a seal's gate `Limit reached for now. Signing waits for it.`, `Retry` standing
beside it; the long sentence stays on the not-a-retry hosts (round 88, lane G).

### 409 · When a profile change's row leaves, and whether it leaves a card · *design* · **filed 2026-12-16**

Round 88, lane E (jakob 2026-12-16, point 24). A profile change's `Didn't sign` row leaves at the press
that signs the next profile change, never at its landing, and a row that leaves that way turns into no
did-not-land card (`DidntSign.md:57`, as both clients build it). Ruled as built for now, in his words
"if me or any other tester dislikes it we can change it": the other readings are the next change's
landing as the moment, and a card for a row that leaves that way. Waits for: a tester's word.

### 410 · The `Everything` tab's stream takes every post a card touches, for now · *design* · **filed 2026-12-16** · **ruled 2026-12-17**

Round 88, lane G (jakob 2026-12-16: "i guess for now everything? it is the everything stream so
everything that interacted with a reel should be taken. and yes every reel just once please."). The
stream opened from a profile's `Everything` tab carries the clip of every post any of its cards touches,
whatever the act, each clip once at its first card (`Reel.md`), and a card that opens a comment opens
that stream with the comments sheet up. "For now" is his word: the list may narrow once the phone has
been tried (to the posts the cards open as posts, or to the owner's own acts on them). Waits for: a
tester's word.
Confirmed on jakob's answer of 2026-12-17 (round 88's last points, c, as recommended): the posts an
opinion, a walk-back, an un-tag or a withdrawn citation touches stay in, each post once; "for now"
stands. Still waits for: a tester's word.

### 411 · The stream's tap-to-pause has no visible keyboard focus on the web · *design* · **filed 2026-12-17**

Round 88, lane I (the implementation loop's seam 695, point 5). The stream pauses and plays by a tap on
the clip, and `reel.stage` carries one action for assistive technology, `Pause` or `Play`
(`Reel.md:267`). The board draws no control for it, so the web carries a visually hidden native button:
a keyboard reader who tabs to it sees no focus ring. Phone first, so filed, not drawn. Options then: a
focus ring drawn around the stage while the hidden button holds focus, or the button made visible on
focus only. Waits for: the web's keyboard pass.

### 412 · Chrome's menu label in the landing's Android line · *design* · **filed 2026-12-21**

Round 89, lane L1. The landing's `Or in Chrome: tap ⋮, then Install and create shortcut, then
Install.` (blessed, jakob 2026-12-21, N1) names Chrome's menu entry, and Chrome has renamed it across
versions. Before launch, check the label on a current Chrome for Android and bring the line to it.
Waits for: the launch check.

### 413 · Chrome's own install prompt on Android · *design* · **filed 2026-12-21**

Round 89, lane L1 (jakob 2026-12-21, L15). On Android the landing gives words only for installing the
web app; Chrome can offer its own install prompt, which the page could raise from a button. Not drawn
now. Options then: a button in the Android block that raises Chrome's prompt where the browser offers
it, the words staying for where it does not; or words only, as now. Waits for: a round after launch.

### 414 · The landing's QR code, drawn for real · *design* · **filed 2026-12-21**

Round 89, lane L1 (jakob 2026-12-21, L3, N5). `LandingWide` marks only the place and size of the QR
code beside `Open cogra.me on your phone.`; the web build draws the real code of `https://cogra.me`
with a standard library, at the board's size, on the page itself (never fetched from a service). At
the hand test: scan it from the wide window with a phone and land on the landing. Waits for: the web
build and the hand test. In the dark theme the code stays dark on light, so a phone can read it
(impl seam 762): look at it at the hand test.

### 415 · Names that reach a name-aware master through a hole · *design* · **filed 2026-12-21**

Round 89, lane Z1 (the long-text audit's latent sites). A chip hole hands the master plain text, so
the master cannot keep a handle in it one unit: Notifications' `{{pieceLine}}` and `{{citeLine}}`,
ProfileComments' `{{targetLine}}`, RankRecords' `{{recordFirst}}` and `{{recordLater}}`, and
TagPickerRefused's `{{typed}}`. Each passes today only because its sample is short. The fix is the
one sites 3, 9 and 12 took: one literal per chip state, shown by a display hole, so the master sees
the name; no path moves. Waits for: a round that touches these boards.

### 416 · The post-MVP chat's `Nothing was spent.` · *design* · **filed 2026-12-21**

Round 89, lane Z3 (jakob 2026-12-21, G's point 3 of round 89's eight: the chat's notice changes when
that screen is next worked on; nothing now). Board **A chat · still settling, and a message that
didn't land** (`designs/postmvp/screens/ChatThreadPending.jsx`, its `DidntLand` notice in postmvp
`_shared.jsx`, and copy-voice's *Pending and didn't land*): `“{the words}” couldn't finish settling.
Nothing was spent.` follows ComposeExpired's notice, which reads `Nothing was signed.` (F5). Waits
for: the round that next works on the chats.

### 417 · The landing's description for link previews · *design* · **filed 2026-12-22**

The web landing (`Landing`, `LandingWide`) has no description for the preview a messenger or a
search result shows of `https://cogra.me`: no board draws one and the copy guide holds no words for
it (impl seam 762). The words are jakob's to give. Waits for: his sentence.

### 418 · A join prompt that is up when a link arrives · *design* · **filed 2026-12-22**

A link that finds the phone app running opens its landing on top of where the app stood (impl seam
785). No line says what becomes of a join prompt that is up at that moment; as built it stays over
the landing. Waits for: a line, and jakob's word on whether the prompt closes.

### 419 · A kept pick that can no longer be read · *design* · **filed 2026-12-22**

The pick step (`ComposePick`, `ComposePickedErrors`) draws no state for a picked item that is gone
from the phone when the step shows it again, as after its draft was kept (impl seam 786). As built it
fails only at upload. Recommended: the item joins the refusals with a line of its own and Remove.
Waits for: jakob's sentence.

### 420 · More refusals than fit on the pick step · *design* · **filed 2026-12-22**

`ComposePickedErrors` keeps the pick region under any number of refusals, and no board shows a count
that overflows the screen or says which part scrolls (impl seam 786). As built the list scrolls and
the region's button stays on screen. Waits for: a drawing.

### 421 · The Terms a member reads after accepting an announced version early · *design* · **filed 2026-12-22**

A member can accept an announced version of the Terms before its effective day. No line says which
text the Terms page shows that member until the day comes: the version in force or the one accepted
(impl seam 795). It cannot happen before a second version exists. Recommended: the announced version,
the one the member accepted. Waits for: jakob's sentence, with the launch documents.

### 422 · An announced Privacy Policy before its effective day · *design* · **filed 2026-12-22**

No line says whether the Privacy Policy page shows an announced version before its effective day or
only the version in force (impl seam 795). It cannot happen before a second version exists.
Recommended: decided with the launch documents. Waits for: jakob's sentence.

### 423 · An upright clip on an upright stage far squarer than a phone's · *design* · **filed 2026-12-22**

`Reel.md` fills an upright stage with a clip of 9:16 or taller, cut above and below where the stage is
the less tall shape (jakob 2026-12-22, asked for a phone browser's stage under its bars). On a stage
barely taller than wide, as a tablet held upright or a narrow desktop window, the same line cuts a
quarter of the clip or more, and no line limits it. As ruled it fills. Waits for: jakob's sentence on
a limit, if he wants one.

### 424 · An acceptance that fails after the reader left the Terms page · *design* · **filed 2026-12-22**

`Accept` on `TermsAccept` goes on when the reader leaves the page by Back before the answer. No line says
what follows when it then fails (impl seam 803). As built nothing follows the reader: the version stays
unaccepted and every door still asks. Waits for: jakob's sentence.

### 425 · The Terms page opened from Join over a signed-in account · *design* · **filed 2026-12-22** · **closed 2026-12-23**

`TermsAccept.md:5` gives `Accept` "from whichever door the page was opened" (jakob 2026-12-21, T2), and
`Join.md:7` lets Join stand as a layer over a signed-in state. Through the join form's door that shows
the signed-in account's waiting version with `Accept`, which lands on that account, while `Create
account` records the version in force for the new one (impl seam 806). It cannot occur while one
version exists. Proposed: from the join form's door the page shows the version in force and never
`Accept`. Waits for: jakob's word.
Closed on jakob's answer of 2026-12-23 (M1, as recommended): the Terms page opened from the join
form shows the version in force and never `Accept`, also when another account is signed in behind the
form (`Terms.md:73`, `TermsAccept.md:47`, `Join.md:139`).

### 426 · A real table on a wide screen has no surface · *design* · **filed 2026-12-22** · **closed 2026-12-23**

`Privacy.md` keeps a real table for a wide screen (jakob 2026-12-22), and readme §2 keeps the app behind
the landing at phone width on every screen, so no board draws one and no width is named for "wide". As
drawn the table is stacked wherever the page stands. Waits for: jakob's word on whether the wide rule
stays, and at which width.
Closed on jakob's answer of 2026-12-23 (M3, "fine for now"): a table is stacked at every width
(`Privacy.md:63`), so no wide surface is owed. Item 431 keeps the way back open.

### 427 · Small moments on the legal pages no line decides · *design* · **filed 2026-12-22** · **closed 2026-12-23**

- Whether `Contents` folds after a jump, and whether the system's Back undoes a jump.
- The back arrow's words when one legal page was opened from the other.
- What a legal page reads when the server answers the text's read with an error.
- Whether `Contents` reads a German word on the German text; as drawn it stays `Contents`.

Waits for: jakob's word on each.
Closed on jakob's answer of 2026-12-23 (M4 to M7): the list stays open after a jump and the system's Back
leaves the page (`Terms.md:75`, `Privacy.md:77`, `TermsAccept.md:49`); one legal page opened from another
carries a plain `Back` (`Terms.md:77`, `Privacy.md:79`, `Imprint.md:47`); an answered fault reads `That
didn't go through. Try again.` over `Retry` (`Terms.md:79`, `Privacy.md:81`, `Imprint.md:49`); `Contents`
reads `Inhalt` on the German text (`Terms.md:39`, `Privacy.md:39`).

### 428 · Where the legal doors sit on pages that never end, and three small gaps · *design* · **filed 2026-12-22** · **closed 2026-12-23**

- **The place on the endless signed-out pages.** Drawn as a proposal: the line of three doors last in the
  collapsing top, on `FeedBare`, `Main`, `TagPage` and `ProfileOther` for a guest. The search results, the
  profile's other tabs and `ProfileStances` would take the same place and are not drawn. Alternatives: one
  line pinned above the bottom bar; or no line there, the doors one tap on, at the foot `Sign in or join` leads to.
- **The stream** (`Reel`), read signed out, fills the screen and has no foot; as drawn it has no doors.
- **The crash surface** (`AppCrash`) cannot know whether the reader is signed in; as drawn it has no doors.
- **A legal page opened by its address**, with nothing behind it: where `Back` leads.

Waits for: jakob's word on each.
Closed on jakob's answers of 2026-12-23: the line of three doors stands in key places only, the landing, sign
in, About, the legal pages and the foot of the ask `Join the conversation` (`GuestGate.md:33`), so the endless
pages, the stream and the crash surface carry none; a legal page opened by its address leads `Back` to the
app's root, the landing signed out and the feed signed in (`Terms.md:81`, `Privacy.md:83`, `Imprint.md:51`; M9).

### 429 · The score trace's words for a guest · *design* · **filed 2026-12-23**

`RankHop.md:7` gives a guest the borrowed view's words ("@mira's opinion of @ada under a borrowed
view"). `RankPath`, `RankHop` and `RankRecords` draw no borrowed state: they read the member's words alone
(`Your opinion of @ada`, `You have given @ada two opinions`). Waits for: the borrowed words drawn on the three boards.

### 430 · The legal doors on the endless pages not drawn with them · *design* · **filed 2026-12-23** · **closed 2026-12-23**

Whether the line of three doors stands on the search results, the profile's other tabs and `ProfileStances`,
read signed out, whose lists never end.
Closed (jakob 2026-12-23): the line stands in key places only, the landing, sign in, About, the legal pages
and the foot of the ask `Join the conversation`, so none of these pages carries it.

### 431 · A real table on a wide screen, if wide layouts are ever drawn · *design* · **filed 2026-12-23**

The legal pages' tables are stacked at every width (jakob 2026-12-23, M3, "fine for now"), as readme §2
keeps the app behind the landing at phone width. If a wide layout is ever drawn, a real table, its columns
side by side, can come back with it. Waits for: a wide layout.

### 432 · The frozen screen's key step with nothing to show · *design* · **filed 2026-12-23** · **closed 2026-12-23**

On the deletion's request, its grace page and the sign-out dialog the key step draws nothing where the
browser's storage cannot be read, and reads the Your key page's line where reading a kept key fails (jakob
2026-12-23, M12). `AccountFrozen` carries the same step (`frozen.export`) and no line says either for it;
his answer covered the other three. Recommended: the same two lines.
Closed (jakob 2026-12-23, answers 137, 3): the frozen screen's step takes the same two rules, its failed
read drawn as `AccountFrozen`'s `gate` = `fault`.

### 433 · A guest's view of the pages that have none · *design* · **filed 2026-12-23**

Three boards a signed-out reader can reach draw only the member's view, so a guest's page is undrawn there:
`ExplorePerson` (its rows carry ranks and its sections seams, which a guest's
results never do, `ExploreSearch.md:93`), and `ProfilePosts` and `ProfileComments`, the tabs' own boards.
`ProfileDeleted` draws a guest's anchor as `ProfileOther` does, by its `reader` chip (jakob 2026-12-23,
answers 137, 9). Waits for: a drawing lane.

### 434 · The sign-out dialog's body when the key cannot be read · *design* · **filed 2026-12-23** · **closed 2026-12-23**

With the key step's failure line drawn (`SignOutConfirm`, `gate` = `fault`), the dialog reads
`This browser holds the only copy of your key.` in its body and `This browser no longer holds your key.`
under the step. The two rules are `SignOutConfirm.md:67` (jakob 2026-12-23, M12) and the body's own; no line
says what the body reads in that state.
Closed (jakob 2026-12-23, answers 137, 1): the body drops its first sentence in that state.

### 435 · The offline line, surface by surface · *design* · **filed 2026-12-28**

`NetworkError.md` rules two families of places that say the device is offline where the device knows it and
nothing left it: the places that read `That didn't send. Try again.`, and those that read `That didn't sign.`
with an inline `Retry` (jakob 2026-12-28, answers 142, O). The surfaces' own rules still read those lines
alone, about seventy lines in the behavior files. Each takes its offline words or stays under the general
rule. The pass covers these two families only.
Open, a question for jakob: whether a read's `Can't reach the server — …` line and the `That didn't go
through.` of a card, a row or a band (`ApplicantFeed.md:63`, `FeedDeleting.md:21`, `Settings.md:113`,
`SettingsDeleting.md:17`) say offline too. They keep their words until he answers.
Waits for: a lane.

### 445 · A tag or a citation landed, the post itself did not · *design* · **filed 2026-12-28** · **closed 2026-12-29**

A post's press can land in part: a tag or a citation is taken and the post's own act is not. `SealFaultBug`
(`landed` = `part`) drops `Nothing was signed` where part of a press landed; no line says what a tag or a
citation that landed without its post reads, or where the reader meets it.
Open, a question for jakob: what the seal says then, and what its way out does.
Closed (jakob 2026-12-29, answers 147, point 10): the seal reads as if nothing had landed, without `Nothing
was signed`, drawn as `tag-alone` on `SealFaultBug`'s and `SealDiscardConfirm`'s `landed`.

### 446 · A reply's seal with a part landed and a fault · *design* · **filed 2026-12-28** · **closed 2026-12-29**

An edit whose press landed in part stays open and counts what is left (`part` on `EditCompose` and
`CommentEdit`). A reply's seal has no such state: no line says what it reads, counts or keeps where part of the
reply landed and the rest met a fault.
Open, a question for jakob: what the reply's seal shows there, and what `Retry` signs.
Closed (jakob 2026-12-29, answers 147, point 11): the way out reads `Close`, as under a post that is out, and the
rest is one row on `DidntSign`, drawn as `ReplySeal`'s `state` = `bug-part-landed`.

### 447 · Leaving an edit that landed in part · *design* · **filed 2026-12-28** · **closed 2026-12-29**

Leaving an edit with changes asks `Discard the changes?` and says `Nothing is kept.` Where part of the edit
landed, both are untrue: that part stands and cannot be discarded.
Open, a question for jakob: what the question and its line read then.
Closed (jakob 2026-12-29, answers 147, point 9): it asks `Discard the rest?` over `What landed stays. The rest
isn't kept.`, drawn as `DiscardConfirm`'s `over`.

### 448 · A refused citation beside the edit's own refused record · *design* · **filed 2026-12-29**

Where a picked tag and the edit's own record are both refused, the tag's line stands alone and `Sign the edit`
stays (jakob 2026-12-29, answers 147, point 8). Nothing says the same of a picked citation that never landed.
Open, a question for jakob: whether the citation's line stands alone there as the tag's does.
Waits for: his answer.

### 449 · The comment edit's refused tag is not counted · *design* · **filed 2026-12-29** · **closed 2026-12-29**

`CommentEdit`'s `tag` = `refused` draws a second picked tag, `#saltmaps`, beside `#glovebox`, and its footer still
reads five things; `CommentEditActs` counts five with `#glovebox` alone, so the drawn acts come to six.
Open: the count on that state, drawn again as six.
Closed 2026-12-29: the footer reads six there, the edit, the two tags added, the one withdrawn and the citation's two
(`CommentEdit.md`: the footer reads the live count of the batch).

### 450 · An applicant's locked New post on five pages without the state · *design* · **filed 2026-12-31**

`ChatsComingSoon`, `WalletComingSoon`, `PostNotFound`, `PostUnreachable` and `CommentNotFound` rule an applicant's
`New post` as locked, answering `You can post once you're in.` (jakob 2026-11-13, N1); none of the five boards has
an applicant state.
Open: the applicant state on each board, the bar's `New post` at the disabled opacity.
Waits for: the next drawing round.

### 451 · The stream's failed save and hide · *design* · **filed 2026-12-31**

`ReelMenu.md` rules a save, an unsave, a hide and an unhide that do not go through: the act reverts and the error
snackbar reads `That didn't go through.` with `Retry` (jakob 2026-12-09). `ReelMenu` draws the error snackbar for
its own clip's removal only.
Open: the state drawn; and two cases no rule writes: an `Undo` that does not go through, and the failure's snackbar
when the reader swipes to another clip before answering it.
Waits for: the next drawing round; the two cases are a question for jakob.

### 452 · A tag's row on Didn't sign has no mark · *design* · **filed 2026-12-31**

An opinion on a tag whose pad was closed while it signed stands as a row on `DidntSign` (`PadFailed.md`,
`DidntSign.md`). The board draws a row's mark for a post, a person, a comment and the kept picks, none for a tag.
Open, a question for jakob: the mark a tag's row wears.
Waits for: his answer.

### 453 · The did-not-land card of a tag and of a citation is not drawn · *design* · **filed 2026-12-31**

`ComposeExpired.md` and `copy-voice.md` give a lost tag and a lost citation their own card, `Your tag didn't land`
and `Your citation didn't land`, with `Dismiss` alone. `ComposeExpired` draws the post's card and no card of these
two families.
Open: the two cards drawn as states of the board.
Waits for: the next drawing round; the body for a tag on a reply and the name of a wordless post are questions for
jakob.
