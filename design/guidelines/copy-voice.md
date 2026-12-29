# Copy and voice · `guide:design:copy-voice`

The rules of `design.md` §7, with the product's own examples. See
`readme.md` §3 for the condensed version.

**This file is the complete registry of drawn user-facing strings**
(jakob 2026-10-06): every word a canonical board puts in front of a
reader or speaks for one is recorded here, with the board that draws it.
Lines that predate the registry are marked *carried over — blessed by
use (jakob 2026-10-06)*. A string recorded as a construction —
`Share {target}`, `Remove #saltmaps`, `3 comments` — covers every target
and count the boards fill it with. The boards' fixtures are not copy and
are not recorded: people's names and handles, the posts', comments' and
bios' own words, pictures' descriptions and an author's sensitive
reason, tag names, queries, links, codes, keys, addresses, dates and
counts, and a release's notes (written when it ships — *The settings
page*).

## The two hard rules about numbers

**Numbers are in scope.** CoGra's ranking is not a black box, and the UI
must not behave as though it were. A post can show what it scored and why
it sits where it does, opening into the actual paths behind it. Showing
the number is the honest move; withholding it would be the opacity this
product exists to refuse.

Two rules keep that from becoming noise:

1. **Every number shown is explainable** — traceable, on demand, to what
   produced it. A figure with no path behind it is the black box again,
   just smaller.
2. **Detail is layered** — a calm surface by default, the arithmetic a
   tap away, with the density partly the reader's own choice.

## The register that stays off the screen

A voice, not a word list (jakob's ruling 2026-09-17). Copy never sounds
nerdy, geeky or mathematical about the product's own machinery. That
keeps out every word whose job is to describe how the thing is built:
**node, edge, vertex, tensor, weight, parameter, decentralized,
protocol, token, crypto**, and the repo's own *valence*, `p_d`, `p_i`.

**Graph, network and connection are ordinary English** and are welcome
used plainly — the blessed lines below say "stays on the graph" and
"Removed by the network" because those are the sentences a reader
understands. **Followers** is not forbidden either; it is steered
around because it misdescribes what CoGra's edges are, which is an
accuracy problem rather than a register one.

An **opinion's** two stance parameters are labelled `For or against` and
`How much reaches you` on screen, and nothing else. Another record family
filling the same two slots names them its own — a tag's pair editor says
`How much it is about this` / `How sure you are`, a citation's field
`Barely` / `Entirely`, an Affinity's `Dislike` / `Like`. The control
owns the geometry, the record family owns the words.

The rule is "as little as possible, as much as needed", not a word ban.
Where the format *is* the content, name it exactly: a key export that
won't say PEM, PKCS#8, hex, or Ed25519 is an export nobody can feed to
another tool. Codes, keys, and recovery are the reader's own vocabulary
on those surfaces. Plain language frames the block; the precise label
sits on it.

**Explain only what is new** (jakob 2026-10-20, a hard rule). A "?" text
or a helper line explains new, novel, un-learned behavior — never what
is common, obvious or expected. A reader who already expects it is told
nothing, and the screen is wordier for it.

**The app does not explain itself** (jakob 2026-11-11, the rule behind
the removable-text pass): "an app that explains itself all the time is
just badly designed. we just need to inform users about NOVEL stuff and
if we have some "maybe usefull infos" we can always put them into a
"?"" — and, ruling the pass, "shortening are always good". A novel
mechanic keeps its line where the page has room: "the path thingy is
generally novel stuff for 99% of the users so the explainer doesn't
hurt" (`RankRecords`' caption).

**Kept by jakob, the pass's last open lines** (2026-11-12, all as
recommended; *blessed*): Feed score's `Every path here starts with an
opinion you gave.` (`FeedEntry`, `FeedEntryKinds`); `YourKey`'s `Nothing here
is sent anywhere — the key is read from this browser and shown.`; the edits' `A post's
body is words or media, never both.` and `A video is the whole post.`
(`EditWords`, `EditComposeVideo`); the tag picker's `Letters, digits, dot,
dash and underscore. Capitals become lowercase.`. Cut the same day: the
clip's quiet line under a cover row with no cover.

This is greppable and should be enforced as a check over Android's
`strings.xml` and the web copy, rather than left to review — the check
does not exist yet.

## Ages

One vocabulary for every timestamp, everywhere (ruled 2026-09-09): the
minutes/hours/days ladder — `now`, `35m`, `2h`, `3d` — up to 30 days,
and the date (`06.09.2024`) past it. No other words: no "today", no
weeks, no months. Recency is a feeling and gets the ladder; history is
a date. One exception, ruled by jakob for the post-MVP chats round
(2026-09-23): a chat's thread prints exact clock times on its bubbles,
with a day divider in the dateline's words wherever it crosses a day —
a thread is where people agree on when. The chats list keeps the ladder.
A second exception, ruled by jakob for History (2026-10-05, the final
brief's 4): its day dividers name the day things were first seen as
`Today`, `Yesterday`, then the dateline's date (`2 October`) — the words
a reader uses for "the post I saw three days ago". They are the list's,
never a card's, whose ages keep the ladder (*new 2026-10-05, blessed
(jakob 2026-10-05)*). The removal mark's `when` speaks this vocabulary like any
other timestamp — it is the redaction's own moment, not the content's
age.

The dateline form — `12 September`, the year added only when it is not
the current one — belongs to the chronicle's version datelines (*Change
histories*) and the already-published marker (*The already-published
marker*), where a date names a record rather than its age.

Forward-looking moments read the same ladder forward (ruled
2026-09-14): the relative form — `in 6 days`, `in 1 day`, then `in 5
hours` on the last day — is the future vocabulary. Days round to the
nearest whole day while 24 hours or more remain, then the hours count,
rounded up (jakob 2026-10-07): a deletion confirmed this moment reads
`in 7 days`. A far date, where
one is also shown, spells `dd.mm.yyyy` (`08.09.2026`), never an
abbreviated month. Blessed instances: `WalletCampaign`'s `Ends in 6
days · 08.09.2026`, `WalletCampaigns`' `In escrow · ends in 6 days`.

## Register

Write from the reader's side. Active voice. **A control says what will
happen; the confirmation says what happened.**

| Do | Don't |
|---|---|
| `Sign and publish` | `Submit` |
| `Signed — it's in the thread now, still settling.` | `Success!` |
| `That didn't send. Try again.` | `Error: request failed (500)` |
| `Nothing here yet — write the first post.` | `No results` |
| `You're browsing as a guest — sign in or join to post and vouch.` | `Sign up now to unlock CoGra!` |
| `It signs 3 things.` | `This may incur charges.` |
| `You can invite once you're in.` | `Feature locked` |

Sentence case everywhere. No title case, no all-caps, no exclamation
marks outside a genuine welcome — and the one welcome drawn,
`ApplicantLanding`'s `Approved — your registration is landing` and the
vouch card's `You're in.` it flips to, carries its warmth in an em dash
and a full stop instead. Em dashes carry asides; `…` marks work
in progress (*In-flight labels*).

## Emoji

Used for one thing: rendering a value. The stance readout is where that
happens — twenty anchors, plus 🤷 for an opinion at `(0, 0)`, 🤔 for one
with a single number at zero (jakob 2026-10-20) and 🫥 for a control at
rest. Faces follow the value (jakob 2026-10-21): the twenty read only a
pair with both numbers non-zero, so a pick, a standing opinion or a
record's row at one zero wears 🤔 and is spoken as its state — and a help, coach or snackbar line that speaks a pair leads
with the same face, because the sentence is a readout too and has to
hold for a reader who never turns the digits on. The tag table's
thirteen objects are the same thing for the other family. **Never** in
headings, buttons, marketing copy, empty states, or documentation of
features. The `→` in `Just looking? Browse the feed →` is the only other
glyph used as punctuation. The ⋯ and ⋮ in the install steps (the
landing's and the Settings install help's) are drawn icons, spoken `More`,
never typed characters.

## Honesty phrasings to reuse verbatim

- `Still settling` — content authored, not yet ordered. The same words
  label the feed filter's *Also show* chip, on by default (blessed
  2026-10-01, jakob), its rows woven in among the landed ones (jakob
  2026-10-12): switched off, the feed keeps to what has landed,
  and the trigger reads the deviation as `settled only` (blessed
  2026-10-01, jakob).
- `Edited` — an edit, marked softly.
- `Edited since you opened it` — the one
  line a post's detail raises when a fresh read finds the post, its tags
  or its citations changed while it was being read (`PostDetail`'s
  `read` chip). It says what happened, and the line itself is the door to the
  newer state; the detail never changes under the reader on its own. A
  tag or citation change is not an edit on the graph, and the line still
  says *Edited*: the reader's word for "this is not what you opened",
  one rule with no taxonomy (jakob 2026-10-12). (*new 2026-10-12, drafted
  — its wording jakob's at review*.)
- `Nothing is signed until Set.` — the opening of the first-ever pad's
  second coaching line, and of every pad help that says it.
- `Signing needs your key, which isn't in this browser — the write waits
  as pending.`
- `Your opinion of this post drops to nothing. It stops reaching
  your feed, and nothing passes on through
  you.`
- `This is the only way to restore your key.`
- `Replying also signs an opinion on what it answers.` — the reply
  seal's note, under the ruled block in every state, at a post or a
  comment. *An* opinion, never *your* opinion (jakob, 2026-09-30): the
  reply's own starts at the default and rides the reply, and "your
  opinion" reads as overwriting the one the reader already gave.
- `Reply to @tobias — 89 characters.` and `Reply to @tobias's comment`
  — the reply seal's read-back note and its act row when the reply
  answers a comment (`ReplySealComment`; the reply pack, 2026-09-30). A
  comment has no title, so it is named by its author's handle; only
  these two lines change with the target. *Blessed, jakob 2026-10-01.*

## Naming

The product is **CoGra** in prose. The wordmark is lowercase `cogra`.
Handles are shown with `@`. A person or group is an *actor* internally
and never on screen — on screen they have a name and a handle.

**A person is named by handle, never by a gendered pronoun** (jakob
2026-11-11, T4: the app holds no gender). Where a line would say *he*,
*she*, *him*, *her*, *his* or *hers* of a person, it names them by handle:
`@ada's own opinion rides the post`.

**A `#name` is a TAG on screen and a topic in the record** (jakob's
rulings, 2026-09-09 and 2026-11-11: "tags is the learned name … tags
everywhere"). *Tags* is the word people already use for this, and the
screen says no other: every label, count, page title, filter section,
placeholder, accessible name and "?" text reads *tag*. *Topic* is the
L1 author's word for the node, and it belongs to the contract, the docs
and the graph. So the reader is shown `Tags`, `+ Add a tag`, `23 tags`,
`Tags & references`, `#tag` in a search hint, `Your tags`, and a kept
feeling's kind `Tag`.

The law stops at the code's own names. `TopicChip`, `TopicsLine`,
`TopicRemovable`, the `topics` prop, `FEED_KINDS`' `topics` value,
`ReferenceRow`'s `kind="topic"`, the `NODE_GLYPHS` keys and the
`open-a-topic` / `add-a-topic` flow names all stay as they are: they
name the record, they are not read by anyone using the product, and
churning them would cost every cross-reference to the contract for
nothing. `FEED_KINDS` is where the two meet — value `topics`, label
`Tags` — and that pairing is the law in one line.

One word keeps its ordinary sense throughout: a help dialog's *topic*
is its subject, not a `#name`.

**The bottom bar's labels** (`BottomNav`; *carried over — blessed by use
(jakob 2026-10-06)*): `Feed` · `Explore` · `New post` · `Wallet` ·
`Profile`.

**What a reader gives is an OPINION; the record is a stance** (jakob's
ruling, 2026-09-11). *Opinion* is the word people already have for
saying what they think of something; *stance* is the repo's and the
contract's word for the two-parameter record, and it belongs to
`docs/`, the graph and the code. So the reader is shown `Give your
opinion`, `Your opinion on this post`, `Current opinion`, `Resulting
opinion`, `How opinions work`, `Opinion pad`, `Opinions received`,
`Opinions given`, `No opinion yet`, and the chronicle's `Gave an
opinion`. The verb is *give*, never *take*.

**An opinion that rides another act is *an* opinion, never *your*
opinion** (jakob's ruling, 2026-09-30). A reply and a citation each
sign a stance of their own, starting at the gentle default, and it is
not the opinion the reader's face shows on that post; `your opinion`
there reads as that one, or as overwriting it. So the reply's note,
its pad's "?" and the citing "?" say `an opinion`. *Your opinion*
stays where it IS the reader's own: the face and its control, the
opinion a vouch or an approval signs, the face on one's own post, the
chat seals' pad, and every readout of an opinion already signed.

**What an author signs with their own content is their BACKING** (jakob
2026-10-16: "'your backing' sounds nice"). The authoring record — the
post's Publish, an edit's, a message's Send — carries one number of its
own, and it is not the opinion the post's face takes. So the seal's, an
edit's and the chat sheet's row reads `Your backing`, its pad is the
`Backing pad for your own post` with the "?" `Your backing on your
post`, and an edit's pad reads `Current backing` and `Backing after`
around `Your pick`. **Backing** is the authoring bundle; **opinion** is
the face's record — the two words never trade places.

**"Standing" leaves the screen entirely.** `Current opinion` and
`Resulting opinion` say what it said, in the word a reader owns.

The law stops at the code's own names, exactly as the tag/topic law
does. `StanceControl`, `StancePad`, `StanceReadout`, `StanceRow`,
`StanceValue`, `StanceStanding`, `STANCE_ANCHORS`, `NO_STANDING_LABEL`,
`standingLine`, `standingParts`, the `stance` prop, `StanceReadout`'s
`kind="standing"` value, the stance record and its `api-spec` shape, the
flow-graph's `stance face` labels and the `ProfileStances` board name all
stay: they name the record, no one using the product reads them, and
churning them would cost every cross-reference to the contract for
nothing. The retired word survives in identifiers for the same reason
`topics` does — `NO_STANDING_LABEL`'s own value is `No opinion yet`, and
that pairing is the law in one line.

## The feed's way back up

**`Back to top`** — the pill that rides in with the returning collapsing
band when the reader is deep in the feed (jakob's ruling 2026-09-14). It
names the DESTINATION and, in the same two words, the direction: a
reader three screens down knows both what they will get and which way
the list is about to move. `Top` alone names a place with no promise
attached, and `Scroll to top` spends a word on the mechanism, which is
the one thing the reader can already see happening.

Plain words and no glyph, which is a decision and not an omission: the
inlined icon set carries no arrow that points up and §5 forbids drawing
one, but the words would win anyway — an arrow alone reaches a listener
as "button" and a reader as a guess, for a control that exists to be
obvious.

## The feed's seen tail

**`Already seen`** — the quiet separator's one label, centred on its
hairline where the feed's unseen rows end and what the reader has
already seen continues (`FeedSeenTail`; jakob 2026-10-14, picked over
`You're caught up.`). It names what is below the line. No full stop —
it labels the line, as `Beyond your reach — newest first` labels
search's seam. *Blessed (jakob 2026-10-14).*

## The filter pill's state words

The trigger over a feed or search speaks how the view departs from the
reader's default, and it speaks each axis's **state**, never the
direction (jakob 2026-10-02, the residue round's Q2): a state reads the
same whether it departs from the app's default or back toward it. The
head names the kinds always; every other axis speaks only when it
departs, in lowercase after a `·`:

- **Kinds** (the head): one kind's name, `2 kinds`, `Nothing`; every
  kind on, `All kinds` (jakob 2026-10-02 — the state, never the count,
  at the full set).
- **Forms**: the forms held, `text + photos`; every form, `all forms`.
- **Order**: `newest`, `ranked`.
- **Seen**: `showing seen`; off, `hiding seen`.
- **Also show**: a chip on joins the `+` list, `+ sensitive` or
  `+ still settling`; `Sensitive` or `Removed` off, `hiding sensitive`
  or `hiding removed`; `Still settling` off, `settled only`.
- **Topic**: the tag's own name (*Topics*). A default never holds one,
  so it has no word for its absence.
- **People**: `your people` (jakob 2026-10-09, ruling 77 — the label
  `Your people` blessed; the trigger's lowercase state word follows the
  axis rule). `Everyone` is the app's default and has no word there; a
  reader whose saved default is `Your people` reads the move back as
  `everyone` — the row's label in lowercase, the axis rule's own state
  word (seam 248; *new 2026-10-29, blessed (jakob 2026-11-10)*). Under `Your
  people`, a sign off its `Either` default joins the same extra:
  `your people, for`, `your people, against` (*drafted 2026-10-12 —
  jakob's at review*; the `against` reading outgrows the 154px budget
  beside a one-kind head and collapses to the count).

*New 2026-10-02, blessed (jakob 2026-10-02):* `all forms`, `hiding
seen`, `+ still settling`, `hiding sensitive`, `hiding removed`,
`All kinds`. The rest are the trigger's words as already drawn.

**Carried over — blessed by use (jakob 2026-10-06).** Where the
deviations outgrow the pill they collapse to a count after the head,
`3 kinds · 4 changes` (`FeedFar`). The sheet's own words (`FeedSheet`,
`SettingsReading`; search's sheet and History's take the parts they
carry, `ExploreFilter`, `HistoryFilter`):

- `Kinds` — the chips `Posts` · `Comments` · `Profiles` · `Tags`, no
  hint: chips that combine explain themselves (jakob 2026-11-12).
- `Kinds of post` — `Text` · `Photos` · `Video`; the hint `Applies once
  posts or comments are in.` stands only while no kind that has forms is
  on.
- `Order` — `Ranked` · `Newest` and the checkbox `Show what you've
  already seen`, no hint. The Ranked / Newest explainer lives in the
  sheet's "?" (*The filter*).
- `Also show` — `Sensitive` · `Removed` · `Still settling`, no hint;
  where the veil behavior is changed is said in the sheet's "?"
  (jakob 2026-10-09: tapping a veil and reading a removed post's husk
  explain themselves).
- `People` — no hint; the rows `Everyone`, with no line of its own, and
  `Your people` over `Only the people you hold an opinion of.`, and
  under `Your people`, only while it is chosen, the one-line sign row
  `For` · `Against` · `Either` (the pair's labels blessed, jakob
  2026-10-09, ruling 77; the Your-people line and the three words
  jakob's own, 2026-10-12, item 7; the sign row's spoken name `Which of your people` *drafted — jakob's
  at review*).

**Under a borrowed view the sheet speaks the vantage's name** (the
vantage law, jakob 2026-10-13, readme §13): what the sheet reads from
the vantage's graph is the vantage's, so its first person becomes the
vantage account's handle, the band's way. The row `@mira's people` over
`Only the people @mira holds an opinion of.`; the sign row's spoken
name `Which of @mira's people`; the trigger's extra `@mira's people`,
`@mira's people, for`, `@mira's people, against`, which past the
pill's 154px collapses to the count like any extra — so for most
handles it reads `Posts · 1 change`. The reader's own axes keep the first person:
`Show what you've already seen`, `Also show`, `Reset` and the "?".
(*new 2026-10-13, drafted — jakob's at review*, save `@mira's people`, the ruling's own example.)

## Platform nouns

The key lives on a device, and the device is named as the reader sees
it: **"this browser"** on web, **"this app"** on Android — never a bare
"device" where the concrete noun exists, and each noun carries its own
preposition. One line, two renderings:
`Your key isn't on this browser` · `Your key isn't in this app`.

**Where a sentence can be phrased without the platform noun, it is, so
both platforms share one string (jakob).** Push's settings talk about
*when*, not *where* (`Announce new notifications the moment they
arrive.`), and where the noun is unavoidable the one shared sentence
names both concretely (`…the notification settings of the browser or
phone itself`) rather than rendering twice. About's key topic is one of
these: `Everything you publish is signed by a key only you hold.` — no
noun, one string for both (jakob 2026-10-01, the bare "device" retired;
the wording **blessed (jakob 2026-10-02)**).

**A copy on Android.** On Android 13 and later the system's own
confirmation answers a copy, and no snackbar of ours stands beside it
(jakob 2026-12-03, question 13: "android has their own thingy for that no
need to show a snackbar"). The snackbars it silences there: `Link copied`
(the invite link, the fresh link's sheet, the ask link on the applicant's
cards and profile, the Reel's share without a share sheet) and `Copied`
(the report's address, the key export's two copies). They stand in the
browser, and on Android before 13, which shows no confirmation of its
own. The recovery code's `Code copied` is a line, the browser's alone.
Drawn on the boards as they stand: `Reel`'s `Link copied` and
`ReportProblem`'s `Copied` (its `copy` chip's `copied`) are the browser's
reading.

## The "?" dialogs

Compose keeps captions to one short line; the full explanation lives
behind a small "?" (at most one per screen, save two exceptions: a
notice that stops the surface's one act carries its own beside the
header's — readme §13, *The compose flow* — and Settings carries one
beside each section heading that needs it, `Giving an opinion` and
`Reading`, jakob 2026-11-12) opening a plain dialog:
title, at most two short paragraphs, Close. On the stance pad the "?"
opens nothing: its text replaces the pad's body in place, with `Back to
the pad` (readme §11; jakob 2026-10-05, the collected brief's D4) — the
pad's four help lines, or a named pad's own text below. The two
seal-scale pads keep their dialogs (jakob 2026-10-05, the final brief's
5): the compose pad's and the reply pad's "?" open their named dialog
over the seal, a board of its own (`ReplyPadHelp`), because those pads
sit inside a seal rather than standing alone. So both grammars are law —
in place on the stance pad, a dialog on the two seal-scale pads. The texts,
verbatim (browser wording shown; the app variant swaps the platform
noun):

- **How signing works** (the seal, post and reply): Each piece of a
  post — the post itself, every tag, every citation — is signed on
  its own, in your name. They sign together: all of them land, or
  none does. / An edit is signed too — the new version is a new
  record in your name. *(The edit's sentence blessed by jakob
  2026-11-13, point D. The paragraph keeps that sentence alone,
  jakob 2026-12-04: nothing is paid now, so no line here says a
  signing is paid for, and none names who would pay.)*
- **The license**: Terms for anyone who reuses what you publish —
  credit, and a public record of use. They are not a statement about
  how you made it. / The license is set when the post is first signed
  and can never change, not even by an edit. Your default lives in
  settings — Public domain until you change it.
- **Marking as sensitive**: The mark veils the pictures and the
  words until a reader chooses to look. The title stays
  readable, so choosing is informed. / Your reason, if you give one,
  is shown on the veil. The mark is public and travels with the post.
- **Describing pictures** (the describe sheet): A description is
  read aloud by screen readers and shown when a picture can't load —
  plain words about what's there. It travels with the picture,
  public like the rest of the post. A video takes one description
  for the whole clip; its cover takes none of its own. / Nothing is
  described for you: a picture without a description is skipped by
  screen readers, never guessed at.
  *(The sheet and the describe row both carry the reason permanently,
  under the title and under the row: **`Read aloud to people who
  can't see it.`** — the "?" is for the reader who wants the rest,
  not for the one who needs to know why the field is there.)*
- **Your key** (key absent — the seal, the stance pad, and the two
  settings screens): Signing needs your key, and it isn't on this
  browser — nothing is signed without it. / A recovery code brings the
  key to any device. Until it's here, anything waiting on it stays on
  this device. *(One text for the seal and the two settings screens, the
  key-loss round: nothing in it assumes a write in progress. On the stance
  pad (`PadKeyAbsent`) the notice already says that signing needs the key
  and that the recovery code restores it, so the dialog says only what the
  notice does not — where the key is, why nothing signs, and what waits
  for the restore: `Your key lives where you made it or last restored it,
  never held by CoGra — nothing is signed in your name without it.` /
  `Your recovery code brings it here. A pick you keep waits on this
  browser until then, and you review every kept pick before it's
  signed.` — in the app, `…waits in this app until then…` (seam 245, ask
  17; new 2026-10-28, blessed (jakob 2026-11-10)).)*
- **Why signing waits** (the signing limit's notice — the seal, the
  stance pad and Edit profile's Save): There's a limit to how many signed actions can
  go through in a short time — it keeps the network safe from flooding.
  You've hit it for now. / Nothing was signed, and your draft
  is kept. Try again in a little while. *(Blessed, jakob 2026-10-01 —
  the stopper exception's first dialog. One dialog, its draft clause
  true per surface: on the pad, which keeps no draft, the second
  paragraph reads `Nothing was signed. Try again in a little
  while.`; from a reply's seal, which keeps none either, `Nothing was
  signed, and your reply is still here. Try again in a little
  while.`; from the kept picks' seal, `Nothing was signed, and
  your picks are still kept. Try again in a little while.` (blessed,
  jakob 2026-10-05); from a comment edit, `Nothing was signed,
  and your edit is still here. Try again in a little while.` (the edit's
  blessed ending in the reply's sentence, jakob 2026-10-05).
  Payer-neutral by the v1.0.0 scope cut. The title and the first
  paragraph are the signing limit's, and every refusal by the write rule
  opens them until the server names its cause (jakob 2026-12-11). With a
  known waiting time the second paragraph reads `Nothing was signed, and your draft is kept. You can sign again in about 20
  minutes.`, the figure `in about 3 hours` for a daily limit, its first
  clause true per surface as above (jakob 2026-12-11); copy-only, waiting
  for a waiting time on the wire.)*

*Copy-only, drawn nowhere and so in no canvas's "? contents" note* (jakob
2026-12-11): **Why signing costs** (the Layer 1 budget's notice): Every
signed action is saved to the public record, and saving it is paid for
from your budget. Right now your budget doesn't hold enough for this one.
Nothing was signed or spent, and your draft is kept. The sentence on how
to get more waits for jakob. It applies only once the server names
"cannot cover" as its own answer (*The Layer 1 budget*, under *Faults by
code*).

- **Your backing on your post** (the one-axis pad on your own post —
  the seal's and a post edit's): Publishing also signs your backing of
  your own post — for or against, from a gentle 🙂 *(+0.10)* by
  default. An edit adds to it, starting at nothing, so an edit you
  don't adjust leaves it as it is. / How much of it reaches you isn't
  part of publishing: once the post is out, give it an opinion on its
  face, like anyone's. Nothing is signed until Set. Swap the input in
  settings if you prefer sliders or numbers. *(Blessed jakob
  2026-10-16, as drafted in round 15. The same ruling moved two places:
  `backing` for the authoring number, title included, and the edit
  sentence to the pick-is-the-edge model, in round 13's blessed
  `starting at nothing`.)*
- **Toward what you answer** (the reply's two-axis pad): Replying also
  signs an opinion on what you answer — for or against, and
  how much of it reaches you. It starts at a gentle 🙂 *(+0.10 / +0.10)*
  and rides the same signature as your reply. / Nothing is signed until
  Set. Swap the input in settings if you prefer sliders or numbers.
  *(An opinion, never "your opinion" — jakob 2026-09-30, see Naming.)*
- **Your vouch back** (the vouch-back pad): Vouching back signs your
  opinion of the person who vouched you in, and your feed grows from
  it. / The pad is how you shape what reaches you — for or against, and
  how much. Nothing is signed until Set. / Later, tap the small face
  under a post to open this — press and hold it instead and a gentle 🙂
  *(+0.10 / +0.10)* is signed on the spot. / Prefer sliders or exact
  numbers? Swap the input in settings. *(The title is blessed (jakob
  2026-10-02); the first paragraph is blessed (jakob 2026-10-05); the
  pad's two coaching lines moved in whole, jakob 2026-11-12.)*
- **How vouching works** (the approval pad and the ask link's pad, in
  place): A link lets someone make an account. Your vouch — the opinion
  you sign when you approve them — is what brings them in. / Nothing is
  signed until Set. *(New 2026-10-05, blessed (jakob 2026-10-05) — jakob's D4:
  the Invites empty state's two blessed sentences on the mechanic, then
  the pads' own `Nothing is signed until Set.` On the empty Invites, beside
  `Create invite`, the same "?" opens it as a dialog with the first
  paragraph alone — the page has no Set (jakob 2026-11-12, the re-ask's
  4).)*

  *The italicised tails are the `cg-exact` spans: the face is drawn in
  both reading modes, the digits only when the reader has asked for
  them (readme §13), and a screen-reader twin says both either way.*
- **Editing**: An edit signs a full new version on top; earlier
  versions stay public under "Edited". An edit
  never bumps it as new. / Tag and citation changes ride the same signing,
  each as its own signed action. The license never changes.
- **Citing**: A citation is its own signed action and carries an
  opinion of what you cite. You can cite a post, a comment or a
  person. / A comment can also be cited from itself — open its menu
  and choose "Cite in a new post". *(Trimmed to v1.0.0's citable kinds,
  jakob 2026-09-25; the end-state wording returns with its kinds. An
  opinion, never "your opinion" — jakob 2026-09-30, see Naming.)*
- **Searching** (the Explore tab's results): Search reads names,
  handles and titles, never bodies. Start with @ to find people by
  their handle — what they made follows them. Start with # to find
  tags and what carries them. You can put a word after a handle or a
  tag. The search then stays with what that person made, or with what
  carries that tag, and looks for the word in the titles. /
  Results put what's closest to you first — the numbers are your
  view, no one else's. Below the line, what's still beyond your
  reach, newest first. Your searches stay on this device.
  *(Re-voiced for the unified sigil law, blessed jakob 2026-10-16; the
  handle or tag sentence, jakob 2026-12-16, wording 1.)*
- **Searching** (Saved's header): Search reads names, handles and
  titles, never bodies. Start with @ to find people by their handle.
  Start with # to find tags and what carries them. You can put a word
  after a handle or a tag. The search then stays with what that person
  made, or with what carries that tag, and looks for the word in the
  titles. *(Blessed, jakob 2026-12-16, point 6 "all as rec" and the handle or
  tag sentence, wording 1.)*
- **History** (History's header): Search reads names, handles and
  titles, never bodies. Start with @ to find people by their handle.
  Start with # to find tags and what carries them. You can put a word
  after a handle or a tag. The search then stays with what that person
  made, or with what carries that tag, and looks for the word in the
  titles. / A post or comment joins your history once you have seen it
  whole on a list, a post also when you open its page. Comments read
  inside a post's thread do not. *(Blessed, jakob 2026-12-16, point 6 "all as
  rec" and the handle or tag sentence, wording 1.)*
- **What is CGT?** (the wallet's balance headline): CGT is CoGra's
  own money. Advertisers fund campaigns with it, and it pays the
  people whose posts and stances carried real reach — the small coin
  always means CGT. / It's yours the moment it lands: earnings are
  paid straight to you, held by your key, never by CoGra. Every
  amount can be traced to what paid it, and the ≈ value reads the
  public CGT–L-BTC market — it moves with the market and is never a
  promise.
- **Your wallet key** (the wallet's set-up moment): Your wallet gets
  its own key — created on this device, never held by CoGra,
  restored by the same recovery code as your signing key. One code,
  both keys. / Publishing your payout address is a signed action.
  The address is public, payouts and tips land there, and every
  change to it stays on your public record.
- **Changing your picture** (the profile-picture seal): Your profile
  is a public record, and changes to it are signed actions in your
  name. / The record that you changed it stays, like every signed
  action. *(Blessed, jakob
  2026-10-20.)*
- **Changing your profile** (the profile edit's seal): Your profile is
  a public record, and changes to it are signed actions in your name. /
  Everything you change here signs together, as one change. The
  record that you changed it stays, like every signed action. *(Blessed, jakob 2026-11-17.)*
- **The filter** (the feed's and search's filter sheets; the seen
  sentence is the surface's own, jakob 2026-10-14): What you
  let in, and in what order — the kinds combine freely, ranked or
  newest is one choice, and — on the feed — what you've already seen
  waits below the Already seen line unless you ask for it back.
  Nothing changes until you press Done,
  and nothing here is signed or shared. Ranked puts what's closest to
  you first — your view, no one else's. Newest ignores it and lists by
  time. / It lasts until you change it, on this device only. Reset
  brings back your defaults, to change them go to settings. How
  sensitive content is veiled is set in Settings. *(The Reset
  sentence is jakob's own, blessed 2026-10-02: one sentence for the
  feed's, search's and the settings sheet. The feed's seen sentence
  follows the seen tail, jakob 2026-10-14. The Ranked / Newest
  explainer and the veil pointer stand here and not on the sheet,
  moved whole, jakob 2026-11-12; the veil pointer is the feed's and
  the settings sheet's, where `Also show` stands.)*
- **Giving an opinion** (Settings, beside the section's heading): Three
  ways to give an opinion: the pad opens on a tap, and you drift to where
  it feels right; sliders give each side of the opinion its own slider;
  typed values take both numbers exactly. *(One paragraph naming the
  three inputs, from the rows' labels and their old hints — jakob
  2026-11-12: "one or a couple actual sentences instead of two disconnect
  ones"; drafted 2026-11-12; *blessed (jakob 2026-11-13)*.)*
- **Reading** (Settings, beside the section's heading): Every feed starts
  from what it shows, and a change made inside a feed lasts until you
  change it back. Both choices stay on this device. *(The group's
  footnote, moved whole — jakob 2026-11-12, the re-ask's 8 (a); blessed
  2026-10-05.)*

**A "?" is named by the dialog it opens.** Its accessible name is that
dialog's own subject, so a listener hears which explanation the tap
brings: `Your key`, `License`, `Sensitive`, `How the filter works`,
`What is CGT?`. The three stance pads take theirs the same way —
`Your backing on your post`, `Toward what you answer`, `Your vouch back`
— because one name across three surfaces says only that a dialog
exists. `How opinions work` is the opinion control's own help, where the
control itself is the subject.

The stream and the viewer earn no "?". The stream is the feed the
reader already knows, and the viewer is one picture with a way out —
a dialog explaining either would be explaining the obvious.

## Refused files

Drawn on *Reply · files refused* and *Pick · files refused*
(readme §13, *Comment video and the media error states*). Each line
names the cap it broke, because that is the only place a cap is named —
nothing announces the limits in advance. One line per surface, one way
out (*Remove it*; never *Retry* — retrying cannot change the answer):

- `That video is too big — a comment's video can be up to 50 MB.`
- `That video is too big — a post's video can be up to 100 MB.`
- `That file isn't a picture or a video CoGra can read.`
- `That file isn't a picture CoGra can read.` — the profile picture's
  crop, where a video is no answer either (*blessed (jakob
  2026-11-17)*). The picture's refusals stand on the crop, under the
  circle, with `Next` dimmed (`AvatarCrop`; the placement *blessed
  (jakob 2026-11-17)*).
- `A post carries pictures or one video, not both.`
- `A comment carries pictures or one video, not both.`
- `That GIF moves, and CoGra can't take a moving GIF here. A still one
  is fine.`
- `That's more than a post carries — up to ten pictures.`
- `That's more than a comment carries — up to four pictures.`
- `A post carries one video.` — a second clip in one photos-app batch, or
  one dropped while a clip is staged; the batch's first clip is the body.
  `A comment carries one video.` is its comment-scale twin, drawn on
  `ReplyVideo`'s `batch` chip (round 27): refused, never swapped in. (Seam 245,
  ask 13 H; *new 2026-10-28, blessed (jakob 2026-11-10)*.)

- `A video can't join an edit yet — post it on its own.` — a video picked
  at a post's edit while the edit's video path is staged (`EditWords`' `+
  Add pictures or a video`; staged-surfaces, *Waiting on a slice inside
  v1.0.0*); a words comment's edit takes the clip (round 44). It is not a cap: the drawn path takes the
  clip through the cover step (`EditWords.md`), and the line says so
  honestly in the meantime — *yet* is load-bearing, the way out is a post
  of its own, and *join* is the composer's own verb (`a video can join
  them`). `Remove it` alone, as every refusal. (Seam 248; *new
  2026-10-29, blessed (jakob 2026-11-10)*; it leaves
  with its staged row.)

**The empty pick step says nothing.** With nothing picked, Next stays
inert and no line asks for a pick: a refusal answers a file, never the
absence of one, and the words path is silent the same way
(`ComposeWords`). Never `Pick at least one picture.` (seam 245, ask 13 E;
*new 2026-10-28, blessed (jakob 2026-11-10)*).

**Screens say MB; the caps are MiB** — MB on every user-facing surface,
never MiB (jakob 2026-10-02). The limit enforced is the binary
one — 50 MiB is 52.4 MB — so the number on screen under-promises and
can never turn a file the product would have accepted into a refusal.
The reverse, writing MiB, would be exact and unreadable. A size's
number and its unit never part across lines: a no-break space stands
between them, `100 MB`, on every surface (jakob 2026-12-11).

**A file is judged on its own before it is judged against the body.**
Size and format answer first, the grammar second — so a video too big
for a post is refused by its cap, and a video the product would have
taken is refused by the mixed-kind line. One file, one line, the
nearest reason.

Two removal marks, never interchangeable: `Removed by its author` —
the line and the removal's date, nothing under it (jakob 2026-11-12:
the thread standing around it shows what remains) — and `Removed under
the platform's rules` over a second line naming who removed it:
"A passed proposal removed it. The decision is public." where a passed
proposal did, `CoGra removed it.` where CoGra did (jakob 2026-12-04;
2026-12-23). No cause is ever stated for a removal or a deletion CoGra
made, one reading for all of them: a cause can be somebody's personal
matter, and one shown beside one withheld would give the withheld one
away (jakob 2026-12-23). Content swept
with its author's account deletion wears `Removed by its author` too
(jakob 2026-10-07): the author chose the sweep. Content swept with an
account CoGra ended wears `Removed under the platform's rules` over
`CoGra removed it.` as well, never `Removed by its author` (jakob
2026-12-04; 2026-12-23). Where the app cannot tell who removed a post or a
comment, the mark reads a neutral `Removed` with the removal's date and no
second line (jakob 2026-12-28, answers 142, B; **drawn** on `LadderStates`'
`remover` and `ProfileComments`' `comments`, each at `unknown`).

The post's own confirm (`RemoveConfirm`; *carried over — blessed by use
(jakob 2026-10-06)*) is titled `Remove this post?` over `The words and
pictures leave every reader's view, along with every earlier version's.
A visible mark stays in their place.`, then `This is immediate and
permanent.`, `Remove` and `Keep it`.

At comment scale the author's mark is the post's, line and date
(`CommentRemoved`). The confirm is titled `Remove
this comment?` over `The words and pictures leave every reader's view,
along with every earlier version's. A visible mark stays in their place.` (`CommentRemoveConfirm`), then the post's own `This is
immediate and permanent.`, `Remove` and `Keep it`.

## Staging a video

**A video is the whole body** — the quiet line where the add control
used to be, once a clip is staged:

- `A video is the whole post.`
- `A video is the whole comment. Give it a cover below.`
- `A video is the whole post.` — the edit's trim of the staging
  line: the cover sits on the edit's own screen, so the second
  sentence goes (blessed 2026-09-14). **The vertical pick wears
  this same trim** (jakob 2026-09-24, backlog item 104): the
  second sentence previews the cover step, and the vertical path
  skips it — the shape keys the step (readme §13, the stored
  first frame) — so the promise would be false there. No vertical
  line of its own is minted.

**The add control carries the cap** — the established add grammar
gains the post scale's count (the comment scale already draws its
`· 1 of 4` twin; blessed 2026-09-14):

- `+ Add pictures · 2 of 10`

**A clip that didn't upload** — a fault, not a refusal, so it keeps
Retry (`UploadErrorLine` with both ways out):

- `That video didn't upload.`
- `3 pictures didn't upload.` — the plural of `One picture didn't upload.`,
  one line for every failure, with `Retry` (each failed one tries again)
  and `Remove them` (each failed one leaves); at the gate it reads `3
  pictures didn't upload. Signing waits for them.` (Seam 245, ask 13 G;
  *new 2026-10-28, blessed (jakob 2026-11-10)*.)

  The transport voice would write it *That didn't upload. Try again.*;
  the line is drawn short because Retry stands beside it and the pair
  would say "try again" twice.

  An upload answered `RATE_LIMITED`, past the client's bounded re-sends,
  keeps this fault's ways out, never the refusal below: a limit passes, so
  a later try can land, and the row keeps `Retry` and `Remove it` (or
  `Undo`). Its words say it is a limit, since an immediate retry changes
  nothing and waiting does (jakob 2026-12-16, point 25), in the short
  form: `Limit reached for now.` in the fact's place, and on a seal's
  gate `Limit reached for now. Signing waits for it.` with `Retry`. The
  form is short for the reason the fact's own line is: `Retry` stands
  beside it, and the not-a-retry sentence's second half would say "try
  again" beside it (jakob 2026-12-16, the short form on the upload
  hosts). **Drawn** as the
  `limited` value of `ReplyPictures`', `EditCompose`'s and
  `CommentEditVideo`'s chips and the `upload-limited` value of
  `ProfileEdit`'s, `AvatarSeal`'s and `ProfileEditSeal`'s. An upload the
  limit stopped after its seal was closed reads the short form on its
  `Didn't sign` row, with `Retry` (jakob 2026-12-17; **drawn** as
  `DidntSign`'s `upload-limited`).

**A picture the server refuses at upload** — a refusal, not a fault
(jakob 2026-11-17, impl 348-3): the server answered no, so retrying
cannot change the answer, and the line keeps the refused files' one way
out. The row reads `One picture didn't upload.` with `Remove it` alone,
never `Retry`. A clip takes the same rule in its own words, `That video
didn't upload.` with `Remove it` alone, and so does a clip whose bytes
arrived and whose re-encode failed: its reasons rarely change, so it is
the refusal, not the fault (jakob 2026-12-03, question 67 (a)). On a seal's gate the refusal is
the fact alone — `One picture didn't upload.`, a clip's `The video didn't
upload.` — with no `Signing waits for it.`, which would wait for ever, and
no `Retry`; the sign button stays disabled and `Back` is the way out, to
the stage that holds `Remove it` (jakob 2026-11-17, round 51 act 2).

**A re-crop that did not upload is undone, never removed.** A picture
the post or the comment already carries, re-framed on its edit, whose
new cut-out failed reads `One picture didn't upload.` with `Retry ·
Undo`, and `Undo` alone when the server refused it: `Undo` drops the
re-crop and the published picture stands — the word Edit profile's
staged removal already uses for taking a staged change back (jakob
2026-11-17, round 53 act 2, B2 = (b)). A picture added in the edit keeps
`Remove it`.

**The cover's own words** — the way to the crop a gallery picture goes
through, from an edit:

- `Add a cover`
- `Change the cover`

  The pair is one door in two states — the first where a clip has no
  face yet, the second where it has one. Neither says "cover photo" or
  "thumbnail": the cover is the video's own face, and naming it twice
  would make it a second picture.

**The video-cover round's lines** (backlog item 49; *blessed (jakob
2026-10-06)*):

- `This clip gave no frames` — the frame strip's caption when the device cut no frames
  from the clip (`ComposeCoverNoFrames`).
- `No frame` — the neutral tile's label in that state
  (`ComposeCoverNoFrames`).
- `Reading the video…` — the frame strip's caption while the device cuts
  the clip's frames, standing only once they are 200 ms late (readme §4,
  *Loading*), never a spinner; the in-flight grammar, saying what is
  happening (seam 245, ask 13 G; *new 2026-10-28, blessed (jakob
  2026-11-10)*).

## The crops' how-to line

No crop says how the picture moves: the frame stands still and the
picture moves and zooms under it on every crop (`ComposeCrop`,
`AvatarCrop`, `CoverCrop`; jakob's removable-text pass, round 44). The one line under a zoom is
`ComposeCrop`'s `One shape for the whole post.` — what the crop decides,
*blessed (jakob 2026-10-06)*. The arrow keys move the picture 1 % a
press, 10 % with Shift.

**The cover's frame is the clip's, and no line says so** (jakob
2026-11-12: "tall video = tall cover, square square and wide wide"):
`CoverCrop`'s frame always has the clip's dimensions — the shape the
clip stands at in a card, a clip taller than 4:5 at 4:5 — and the crop
exports that shape only. The rule is a shape, not a sentence: no line on
the crop states it, and no chip offers another.

## Editing a media post

The edit surface shows the gallery the post already has where the words
field would stand, and one line says why the field is not there:

- `A post's body is words or media, never both.`

It states the body's rule, never a lock on this post: an edit carries
the post's complete new content state, so it may flip the kind outright
— every picture replaced by words, or the words by a gallery.

The edit's Sensitive row binds only the author's own mark, never the
moderator's verdict and never CoGra's mark (jakob 2026-12-04, S2: the
author cannot take it off), so a post the platform veiled and its author did
not reads `Not marked` with one quiet line under the row:

- `Also veiled by the platform's verdict` — blessed (jakob 2026-10-02) (jakob
  2026-10-01 ruled the line; the exact wording is the recommendation's).

## The composer's carried-over words

The post wizard's, the reply's and the edits' furniture, as drawn.
Every line here is **carried over — blessed by use (jakob 2026-10-06)**,
recorded so the registry is whole.

- **The stages' titles** — `Details`, `Crop`, `The video's face` (its
  stage label `Video only`), `The cover` (`CoverCrop`), `Edit post`,
  `Edit comment`.
- **The words stage** — the field `What do you want to publish?`, no
  line by the pick door (`ComposeWords`, `EditWords`).
- **The draft's card** (`ComposeDraft`) — `Your draft is here`, its
  media read back as `2 pictures — kept on this device`, `Continue`
  beside `Discard`, the pick region under the card.
- **The pick** — no prompt line: the region is the instruction
  (`ComposePick` and its family); on Android the region's one button
  `Choose from your gallery`, standing alone (jakob 2026-12-04,
  2026-12-21), the tray's `Show all`; on the web `Choose from your
  files` and `…or drop them here.` (`ComposePickWeb`), the reply's `…or drop pictures or a
  video here.` (`ReplyPicturesWeb`). A clip that came with its face reads
  `A video is the whole post.`
  (`ComposePickVideoCover`).
- **The picked sheet** (`ComposePicked`, `EditPicked`) — rows named
  `Cover — shown first` and `Picture 2`, their drawn act `Make it the
  cover`; the handle's screen-reader actions `Move up` · `Move down`,
  never drawn (jakob 2026-11-17); the first row's name says the rule. On
  a post's edit every row also carries `Crop`, after `Describe` and
  before `Make it the cover`, the crop screen's own title as its door (`EditPicked`; round
  53, *new 2026-11-17, blessed (jakob 2026-11-17)*).
- **The comment edit's crop door** (`CommentEdit`) — `Crop the pictures`,
  directly above `Describe the pictures` and in its pattern, the same
  words for one picture as for four (round 53 act 2, jakob 2026-11-17,
  B1 = (b), "as rec").
- **The crop's shapes** (`ComposeCrop`) — `Tall 4:5` · `Square 1:1` ·
  `Wide 1.91:1`.
- **The frame picker** — the strip and the own-picture tile, no line
  under them (`ComposeCover`, `ComposeCoverPlaying`, `ReplyVideo`).
- **The details stage** — the field `Title`; the picked row's caption
  `2 pictures — the body`; the describe counter `· 0 of 2 described`
  beside its door `Describe the pictures` (`Describe the video` on a
  clip); the clip's row label `Cover`; the Sensitive row's action `Mark`
  beside `Not marked`; while pictures upload, each thumb shows its own
  upload and the seal states the wait (`ComposeUploading`).
- **The describe sheet** — the field `What's in the picture` (`What's in
  the video` on a clip).
- **The sensitive sheet** — the `Why?` field's corner, `Optional — shown
  on the veil`.
- **The seal's read-back** of a post: its title and body, `Salt maps of
  the coast road — 2 pictures.` (`ComposeSeal` and its family).
- **A post that didn't land** (`ComposeExpired`) — under `Your post didn't
  land`, `"Salt maps of the coast road" couldn't finish settling. Nothing
  was signed — your draft is saved.` with `Open the draft` (`signed`, jakob
  2026-12-21, F5). Every other
  family's notice keeps the shape and names itself (FC-G6): `Your opinion
  didn't land` over `Your opinion of @ada couldn't finish settling.
  Nothing was signed.`; `Your comment didn't land` over `Your comment on
  "The long way home" couldn't finish settling. Nothing was signed.`;
  `Your edit didn't land` over `Your edit of "Salt maps of the coast
  road" couldn't finish settling. Nothing was signed.`; `Your tag didn't
  land` over `#saltmaps on "The long way home" couldn't finish settling.
  Nothing was signed.`; `Your citation didn't land` over `Your citation of
  "The long way home" couldn't finish settling. Nothing was signed.`;
  `Your profile change didn't land` over `Your profile change couldn't
  finish settling. Nothing was signed.` (the title jakob 2026-11-30, 21;
  the body the family's own words) — each with `Dismiss` alone, no draft
  being promised (*new 2026-10-12, drafted — their wording jakob's at
  review*). A vouch, a walk-back and the kept picks' batch take the same
  shape (the titles jakob 2026-12-16; backlog 398): `Your vouch didn't
  land` over `Your vouch for @rafa couldn't finish settling. Nothing was
  signed.`; `Your walk-back didn't land` over `Your walk-back on "The long
  way home" couldn't finish settling. Nothing was signed.`; `Your picks
  didn't land` over `Your 4 kept picks couldn't finish settling. Nothing
  was signed.`, one pick `Your kept pick couldn't finish settling. Nothing
  was signed.` (the vouch's body the family's own words; the walk-back's
  and the picks' bodies and the picks' singular jakob 2026-12-16). A `Didn't sign`
  row of any of these kinds that expires turns into its card
  (`ComposeExpired`'s `kind` chip draws each). For an edit of a comment the
  card names the post the comment stands on: `Your edit of your comment on
  "{post title}" couldn't finish settling. Nothing was signed.` Inside any of
  these sentences an untitled post's first line is cut at a word, with `…`,
  at about 60 characters (jakob 2026-12-28, answers 142, J).
- **The reply** — the composer's note `Words first — pictures can join
  them.`, once a picture is staged `Words first — pictures can join them,
  and they upload while you write.`, on a clip `Words first — a video can
  join them, and it uploads while you write.`; the add row `+ Add
  pictures or a video`; the seal's read-back of a reply to a post, `Reply
  to "The long way home" — 89 characters.`, its act row labelled `Comment`
  and reading `Reply to @ada's post` (`ReplySeal` and its family; the
  comment target's lines are under *Honesty phrasings*).
- **The comment edit** — `Your comment on "The long way home".` under its
  title, naming the POST for a reply as for a top-level comment, on
  every host the edit opens from (jakob 2026-11-13, N5); an untitled
  post takes its stand-in (*An untitled post*), and a removed one reads
  `Your comment on @ada's removed post.`, the comment card's own naming
  (jakob 2026-11-17, **blessed**); a deleted account's post still there
  keeps its title, `Your comment on "Three mornings on the wall…".`, and a
  swept one reads `Your comment on a deleted account's removed post.` by
  the same naming (*Naming a removed or deleted thing*); and its sections `Words` and `Pictures` (`CommentEdit`; `Cover`
  on `CommentEditVideo`).

## Accessible names

The words a reader hears where the screen carries none — glyph controls
whose accessible name is the only wording they have, and readouts whose
visible half is hidden from the accessibility tree and spoken instead.

**The transport**, one control one verb — each says what the tap will
DO, the way the sound toggle already does:

- `Play` · `Pause`
- `Seek` — the timeline's name; its value is spoken as
  "0:14 of 0:41", the two times the bar already shows.
- `Play this video` — the suppressed-autoplay card's disc. Longer than
  the transport's `Play` on purpose: it is the only one that appears
  beside a still frame, where "play" alone would not say what of.

**The stream and the viewer**:

- `Back to feed` — the stream's way out when it was opened from the
  feed (Saved, History, a profile's posts or a tag's page name that
  origin instead, the tag's page as `Back to #<thattag>`; readme §13,
  *The nav-noun sweep*). Not "Close": the reader
  is going back to the feed the stream narrowed, not shutting a layer. The
  feed takes no article anywhere in this vocabulary (jakob 2026-09-15):
  it is a named surface, like Explore and settings, rather than a common
  noun like the post or the wallet — and it is the destination a reader
  meets most often, so one spelling serves `DetailHeader`, `Removed`,
  the profiles, `VouchAsk`, the tag page's origin table and the stream
  alike — and it is the cold entry's label on a post, a comment or a
  profile, whose root is Feed (readme §4, *Navigation*).
- `Close` — the viewer's X, which IS shutting a layer; and, for the same
  reason, a signing surface's way out once its commit is pressed (*In-flight
  labels*).
- `Open the stream` — a portrait or square clip's door on a card, the one media door
  that leads somewhere other than its post: the verb and the stream's own
  common noun (`Back to the stream`'s), one control one verb. Never the
  clip's alt text, which says what the clip shows and not what the tap
  does (round 26, seam 250; *blessed (jakob 2026-11-10)*).

**The way back names where it goes** (readme §4, *Navigation*): on a
read drill-in the arrow's name is its origin's noun, from the screen's
table (readme §13, *The tag-page smalls* and *The navigation-and-sheets
round*). A named surface keeps its name, the feed's many states are one
noun, and a sheet is named by what it is a sheet of. Already blessed:
`Back to feed`, `Back to Explore`, `Back to the search`, `Back to Your
topics`, `Back to the post`, `Back to the comments`, `Back to the
profile`, `Back to #<thattag>`, `Back to your profile`, `Back to
settings`; the score's trace, the stream, the opinions page,
Notifications and About take their nouns from these, and Notifications
adds one: `Back to Wallet`, when the bell was tapped on Wallet's root —
a named surface by its title, not in the MVP and still a place to go
back to (jakob 2026-10-02, **blessed**). The entry funnel names no
origin: from the join form, About's arrow reads a plain `Back`, as the
form's own does.
Added by the post detail's and the profile's tables, each blessed (jakob 2026-10-02):

- `Back to Saved` · `Back to History` · `Back to Notifications` — the
  three named surfaces, by their titles.
- `Back to the stream` — from the reel: every page opened from the
  stream itself or from a references or cited-by sheet raised over it
  (its score's trace, an author chip, a tag, a reference, a citing
  post), the stream's own common noun. A page reached from inside the
  comments raised over it reads `Back to the comments`.
- `Back to the opinions` — from a profile's opinions list
  (`@ada · Opinions`), the list named by what it holds.
- `Back to your draft` — from the composer's already-published marker: the
  post it names opens over the composer, and the arrow returns to the draft
  as it was left. A clip it names opens the stream, and the stream's back
  disc reads the same. The draft is the reader's own, so the name says so,
  as `Back to your profile` does (blessed, jakob 2026-12-23).
- `Share this post` — the share control everywhere it appears. The
  completed name, never a bare "Share": a glyph with one word beside it
  in the accessibility tree tells a listener the verb but not the
  object.

Added by Invites' table (the check round's 2, 2026-10-06): `Back to
Kept picks` — the arrow from the kept picks' review or their seal, the
named surface by its title, as `Back to Saved` and `Back to History`
are (blessed, jakob 2026-10-06). Its other origins take
nouns already blessed: `Back to your profile`, `Back to Notifications`.
The profile's table adds `Back to Invites`, from the people you let in
(round 38, by the same construction — *its wording jakob's at review*).

**The citation's pair** (`RefPair`), where the field and its readout are
`aria-hidden` and these words are what is said in their place:

- `The pair this citation signs` — the pad's own name. It says whose
  pair and what setting it does; a pad named for the instrument would
  leave a listener to work out what the two numbers are for.
- `How much it leans on this` — the relevance axis, spoken with its
  value. It is api-spec's own gloss said to a reader, and the other axis
  keeps `For or against`, the words a stance already uses for that slot.

**`Manage the N citations`** — the seal's "N cited" row, whose whole row
is the control and which carries no word saying so. `Manage the pictures`
(the details stage's picked row) said for the other collection: the verb
is what the row does, and naming it is the only way a listener learns
that a line reading "References · 3 cited · 3" is a door at all. **The
count rides inside the name**, because a door's name replaces everything
in it: a listener who hears "Manage the citations" has been given the
verb at the price of the number, and the number is the whole reason the
row exists. The count is bare and the noun is the row's — "Manage the 3
citations", and at one "Manage the 1 citation", the plural the acts
card's own reading spells.

**The acts card's count — `N <the row's noun>`** (jakob's ruling
2026-09-14). The seal's rows end in a bare digit, which an eye reads
against the label on the same line and an ear receives as nothing at
all. So the digit is hidden from the accessibility tree and the count
is spoken whole: `1 post`, `3 tags`, `3 citations`, `1 comment`,
`1 edit`, `1 picture`. The noun is the row's own, not its label's —
the References row counts CITATIONS — and it is given by the board
that staged them, because no rule turns "References" into "citation".
A count already made of words (`1 more`, on the rows that offer an
act) keeps them and says itself.

**A picker's staged row** speaks through its ×: `Remove saltmarsh`,
`StagedReference`'s own name for the control, once a pick has moved the row
into the staged section, the list's first rows above the results (jakob
2026-10-01, 2026-11-10). Past three staged, `Show all` under the three
newest is the pick tray's door in the same words (`PickTray`), opening the
sheet that holds them all.

**A pick, and its undoing, said aloud** — the pickers' status message
(`PickAnnouncement`), polite and spoken only, since the row's move is all
the eye gets:

- `Added — in the staged list.` — on a pick.
- `Removed from the staged list.` — on a staged row's ×.

Both blessed (jakob 2026-10-01).

**Names that carry what the eye reads** (the K13 round). Ruled with
their examples, so blessed: a count keeps its number (`8 opinions on
this post`, `Cited by 4`), an unsave names its thing (`Unsave The long
way home`), a "?" is named by its dialog (`Tagging`, `Citing`), and a
search field by its use (`Search`, `Name a tag`, `Cite something`).
Spelled by the round and **blessed (jakob 2026-10-05)**:

- `Posts · newest, what your feed shows` — the filter pill's name: its
  reading, then its purpose lowercased after a comma, the reading
  leading because a speech-input reader says what they see; search's
  pill ends `what the search shows`. The same words are the one polite
  announcement `Done` leaves when it applies the filter.
- `Back to the comment` — the pickers' arrow when a reply's composer or
  a comment's edit opened them; `Back to the post` stays the arrow from
  a post's composer or edit.
- `Picture` and `Video` — the viewer's name for a single picture or
  clip, and a single picture's door into it on a detail; a set keeps
  `Picture 2 of 4`.
- `Move the picture` and `Zoom` — the crop's focusable viewport and
  its slider.
- `Reorder the cover` · `Reorder picture 2` — `PickedSheet`'s focusable
  handle, named for its picture: the first row is the cover, every other
  row its place (*blessed (jakob 2026-10-05)*).

**The profile's figures, spoken** — K13.11's form (the check round,
2026-10-06), on two doors since jakob's 2026-11-11 ruling: each opinion
figure says its number and visible words and nothing more (jakob
2026-11-12, question 17) — `{n} Opinions received` · `{n} Opinions given`,
on every profile alike (jakob 2026-12-08). `Posts` is no door and has no
spoken name of its own (`ProfileHeader`; `Profile`, `ProfileOther`,
`ProfileDeleted`).

**Carried over — blessed by use (jakob 2026-10-06).** The names the
boards already speak, recorded so the registry is whole:

- **The transport's other controls** — `Back ten seconds` · `Forward ten
  seconds` (`ViewerVideo`, `PostDetailVideo`, `ComposeCoverPlaying`),
  `Full screen` (`PostDetailVideo`), and the sound toggle's `Turn sound
  on` (`ViewerVideo`, `Reel` and every playing clip).
- **A password field's eye** — `Show password` (`PasswordField`;
  `SignIn`, `Join`, `ChangePassword` and every form with a password).
- **The wizard's two ends** — `Back a step`, the arrow on every wizard
  stage but the first: the post's pick step, whose arrow leaves toward
  where compose began, is named `Back` (seam 245, ask 13 D; *new
  2026-10-28, blessed (jakob 2026-11-10)*); the X says what leaving keeps: `Leave — your
  draft is kept` (the post, once it holds anything of the author's own),
  a bare `Leave` on the post while it holds nothing of the author's own —
  a fresh pick, or only what `Cite in a new post`, `Mention in a new post`
  or a tag's compose glyph opened it with, which keeps no draft (jakob
  2026-11-17, impl 349-6) — `Leave — the reply is discarded`, `Leave —
  the edit is discarded` (a comment edit and a post edit), and a bare `Leave` on the
  profile's and the picture's seals and the picture's crop. A crop opened
  from an edit names its arrow by where it goes: `Back to the edit` — the
  picture crop and the cover crop entered from a post edit or a comment
  edit, the profile picture's crop entered from Edit profile — and `Back
  to your profile` on the profile picture's crop entered from the
  profile head's badge; a crop that is a stage of the new post's or the
  reply's wizard keeps `Back a step` (jakob 2026-11-17, C8, as
  recommended).
- **The overflow doors and their sheets** — `More on this post` · `More
  on this comment` · `More on your profile` · `More about @ada` (another's
  profile and a person card; `More about this account` for a deleted
  one), opening the sheets
  named `Post actions` · `Comment actions` · `Profile actions`.
- **Share, completed** — `Share this comment`, `Share @ada`, `Share
  #saltmaps`, `Share this account`, in `Share this post`'s grammar.
- **A card's counts and lines** — `3 comments` (`0 comments`, `1
  comment`), the comment glyph's name; `Tags and references`, the tags
  line's; `Comments`, the comment sheet's own name.
- **A comment card's context** — the card names what it answers: `On
  "The long way home" — @ada`, `On @tobias's comment`, and over a
  removed post `On @ada's removed post` (`FeedCommentShapes`, `History`);
  over a removed comment `On @tobias's removed comment`; over a deleted
  account's thing still there `On "Three mornings on the wall…" — Deleted
  account` · `On a deleted account's comment`; over a deleted account's
  swept thing `On a deleted account's removed post` · `On a deleted
  account's removed comment` (*Naming a removed or deleted thing*).
- **The composer's rows** — a staged tag's × `Remove #saltmaps` and its
  row `#saltmaps — set how it relates`, a staged citation's row `The long
  way home — @ada — set how it relates`; a staged clip's or picture's ×
  `Remove this video` · `Remove this picture`; the picked sheet's ×
  `Remove the cover` · `Remove picture 2`; `Manage the 7 tags`, `Manage
  the N citations`' twin for the tags row (`ComposeTags`); a thumb whose
  upload failed `Didn't upload`, one still going `Uploading, 65%`; the
  describe sheet's `Describe this picture` · `Describe this video`; the
  sensitive sheet and its switch `Mark as sensitive`; the first picture's
  badge `Cover` wherever a picked set is shown — the tray, Show all and the
  details row (the row's badge kept, seam 245 ask 13 F; *new 2026-10-28,
  blessed (jakob 2026-11-10)*).
- **The edit's** — `What the edit signs`, the acts sheet's name
  (`EditActs`, `CommentEditActs`), and `The license never changes`, the
  lock beside the License row it cannot change (`EditCompose` and its
  family).
- **A profile's** — `Change your picture`, the own avatar's door, and
  `Which direction`, the opinions page's two tabs (`ProfileStances`).
- **The score's trace** names its way back by the level it returns to:
  `Back to the paths` · `Back to the path` · `Back to the step`
  (`RankPath`, `RankHop`, `RankRecords`).

## The applicant-foot family

An applicant's locked control answers its tap where it was pressed, with
what becomes possible, and when — never a gate screen, and never an act
that waits with the application: applicant acting is post-MVP (PR-103,
jakob 2026-10-16). jakob's own words, picked 2026-10-02 (F7) and
**blessed**:

- `You can comment once you're in.` — the comment sheet's foot and a
  comment's `Reply`.
- `You can invite once you're in.` — the profile's `Invites`, and an
  applicant or a guest who opens the Invites page's own address, where
  app-open lands for them (jakob 2026-11-11, T2, **blessed**).
- `You can vouch once you're in.` — an applicant who opens someone's ask
  link, where app-open lands for them (jakob 2026-10-02, **blessed**).

A guest gets the join prompt at the same controls instead. The acting
doors answer in the same register (PR-103, **blessed (jakob
2026-10-16)**):

- `You can post once you're in.` — the bar's `New post` wherever an
  applicant meets it, and the menus' `Cite in a new post` and `Mention in
  a new post`. The wizard never opens.
- `You can give your opinion once you're in.` — every stance face an
  applicant meets, a topic's included, by a tap or a press-and-hold, after
  the face's own name (`Give your opinion on this post`). The pad never
  blooms, and nothing is signed or staged.

**The applicant lock, one rule** (jakob 2026-11-13, N1, as recommended):

- A control on a card, a bar or a header whose only destination is an act
  wears the locked look — visibly inactive at the disabled opacity, still
  tappable — and answers in place with its line: the thread's `Add a
  comment` foot and every `Reply`, `Invites`, the bar's `New post`, every
  stance face, a tag card's compose button (`Tag a new post with it`) and
  the expired-draft notice's `Open the draft`.
- A door to READING is never locked: a comment card's comment button opens
  its thread as for anyone, the lock standing inside it (jakob
  2026-11-13).
- A menu row looks as it does for a member and answers in place — `Cite in
  a new post`, `Mention in a new post` — the menu closing first.
- The composer opened by its own address leaves the reader where app-open
  lands for them, with `You can post once you're in.`, as the Invites
  page's own address does.
- The dimmed look is the applicant's alone (jakob 2026-11-17): an
  applicant is already joining, and the dimming tells them what they
  cannot do yet. A guest's acting buttons stand at full strength and
  prompt them to join (`GuestGate`; `ReplyEntry`'s `reader` = `guest`).

The line rides the surface's own snackbar where it has one (the
profile's, the thread's), else the shell's; nothing opens.
The applicant's own profile (`ProfileApplicant`) says the same in its
own places, **blessed (jakob 2026-10-16)**: the open
application's card reads `Their approval brings you in.` under `Waiting on @mira` — `ApplicantWaiting`'s
line — and the empty chronicle
reads `Nothing here yet.`, the line alone, as every empty state.

**A member whose standing is not known yet** (jakob 2026-11-17, his
15: "open by default"): until the first read of the account answers,
every door stands open as it does for a member, never in the locked
look and never held; a standing that turns out too low drops the doors
at the epoch's close. A refusal that arrives meanwhile reads as a fault
the server answered (`NetworkError`): `That didn't go through. Try
again.` in the commit's place, with `Retry`.

## In-flight labels

The failure pack (jakob, 2026-09-30). A commit whose answer has not
come back says what is happening in its own label. The verb takes its
present participle, the rest of the label stays, and `…` closes it.
The control goes inert, never dimmed, and no spinner is added. The
swap waits until the answer is 200ms late (readme §4, *Loading*), so
a quick answer never flashes a word.

- `Signing and publishing…` — the post seal's `Sign and publish`.
  **Drawn** on `SealSigning`.
- `Setting…` — the pad's `Set`, carried by `StanceControl`.
- `Walking it back…` and `Disconnecting…` — the severance dialog's
  commitment, in each family's own words.
- `Signing…` — a press-and-hold's wait, SPOKEN, never drawn (jakob
  2026-11-17, impl 354, his A23): a hold has no label to swap, so the ring
  that filled during the hold stays closed around the face until the
  signature is taken, no line stands under it and the card never grows,
  and a visually hidden status says `Signing…` once the answer is 200ms
  late. **Drawn** on `RowSigning` (the closed ring). A pad's or a
  dialog's act after `Close` shut it (jakob 2026-11-11) waits the same
  way, the closed ring and the spoken status, no line (jakob 2026-11-17,
  round 51 act 2). **Drawn** on `PadFailed`'s `closed`. The kept picks'
  batch after its seal's `Close` waits the same way on each target (jakob
  2026-11-30, 22.2: one vehicle).
- `Accepting…`: the Terms page's `Accept`, by this construction.
  **Drawn** on `TermsAccept`'s `answer` = `accepting`.
- `Close` — the way out of a signing surface once its commit is
  pressed (jakob 2026-11-11): the pad, the alternates, the walk-back,
  the empty sign, the handle change, every seal and edit, and the
  remove and reject dialogs. Once someone submits, the act is done and
  nothing cancels it, so `Cancel`, `Back`, `Keep it` or `Keep them`
  would promise what the press cannot do; from the press itself — the
  one exception to the 200ms law, since anything else would mislead —
  the same control in the same place reads `Close`, which says only
  what the press does: it shuts a layer (*The stream and the viewer*)
  so the reader need not wait. The commit's own in-flight label still
  waits the 200ms. A seal's or an edit's X is named `Close` too. The
  wait passes to where the act lands (`SigningAfterClose`), and a signed
  act's failure to the `Didn't sign` page; a removal's stands on its own
  card or row (below).
  **Drawn** on `PadFailed`'s `pressed` and `setting`,
  `SeveranceConfirm`'s `signing`, `EmptySignConfirm`'s `setting`,
  `SealSigning`, and the `signing`, `removing` and `closing` settings of
  the seals, the edits and the dialogs.
- `Signing and publishing…`, `Signing comment…` and `Signing…` — a
  post's, a reply's and an edit's wait after `Close`, where each will
  stand: the feed's head, the parent it answers, under the
  edited card, in the pending marker's quiet register. **Drawn** on
  `SigningAfterClose`.
- `Didn't sign` — the page that holds every signed act whose surface was
  closed while it signed and that did not go through (jakob 2026-11-30,
  16b + 22): a post, a reply, an edit, a profile or picture change, an
  opinion from a closed pad or dialog and the kept picks' batch. The wait ends, the place stands as it was, and the
  act is one row there, its kind and age under what it was about —
  `Post`, `Comment`, `Edit`, `Opinion`, `Walk-back`, `Vouch`, `Profile
  change` — the age counted from the press of the act, so a Retry that
  fails again never moves it (`Walk-back · 5m`, jakob 2026-12-11, C1),
  with its own `Retry`, which
  asks the same signing again, and a fresh one only when nothing of the
  first try is alive on the server (jakob 2026-12-11); its wait reads `Signing…` on the row, and a
  second failure known not to have gone through `That didn't sign.` with
  `Retry`; a `Retry` whose approval left and got no word back, or whose
  first question to the server cannot reach it, reads `Can't reach the
  server — this may or may not have gone through.` with `Retry` (jakob
  2026-12-16, point 23). A profile change's row leaves at the next profile
  change (jakob 2026-12-15), at the press of its signing, and turns into no
  card that way (jakob 2026-12-16, point 24, as built for now). The kept picks' batch is
  one row, `4 kept picks` (`1 kept pick`), its second line its age alone,
  `3h`, the name saying what it is. An opinion signed with no side reads
  `Opinion`, and the rest of a batch that landed in part reads the kind of
  what the batch was about (jakob 2026-12-11). A walk-back's `Retry` signs the walk-back. A pick whose dialog was never
  asked: its `Retry` opens the pad where that thing lives, the post's
  page, the profile, the tag's page or the comment in its thread (jakob
  2026-12-11). A vouch left behind a taken approval is a row
  of its own kind, `Vouch`, under the applicant's handle (*blessed (jakob
  2026-12-04, question 1 (b))*). A post's row opens its draft; a reply and an
  edit keep no draft, so `Retry` is their way back. A picture the server
  refused after `Close` reads `One picture didn't upload.` on the profile
  change's row, with no `Retry`; a post refused for a citation or tag
  after `Close` reads `A citation or tag was refused. Open it to see.` on
  its row, with no `Retry`, the row opening its draft at its seal where
  the refusal stands (jakob 2026-12-11, A3); an opinion's, a walk-back's or a vouch's row whose
  approval never left carries `Drop it` beside `Retry`, which lets the act go
  without a word (jakob 2026-12-28, answers 143; **drawn** as `rows` =
  `drop-it`); an upload the server stopped
  with its limit after `Close` reads `Limit reached for now.` on its row,
  with `Retry` (jakob 2026-12-17). The page empty reads `Nothing here yet.`
  **Drawn** on `DidntSign`. A failure while its surface still stands open
  keeps that surface's own words (*One rule for a refused or failed act*),
  and a press-and-hold keeps its row line, the row being where the finger
  is, save a hold on the stream whose error snackbar left unanswered, which
  is a row here (jakob 2026-12-04, question 4; jakob 2026-12-09).
- `1 thing didn't sign.` / `{n} things didn't sign.` with `Review` — the
  door to the page, a card at the feed's head, last of the head cards, as
  long as the page holds a row; no dismiss. **Drawn** on `Feed`'s and
  `ApplicantFeed`'s `didntSign`. *Jakob's words, 2026-11-30.*
- `Changing handle…`, `That didn't go through.` with `Retry`, and `That
  handle is taken.` — the handle change's wait, failure and refusal on
  the Handle row after `Close`, the dialog's and the hidden-accounts
  row's own words. **Drawn** on `Settings`' `handle` chip.
- `Removing…` and `That didn't go through.` with `Retry` — a removal's
  wait and failure after `Close`, in the row-line slot under the action row
  of the post's or the comment's card (jakob 2026-12-04, questions 18 and 19
  (a); a comment card's, 2026-12-07, point 5 (a)). A removal signs nothing (`api-spec.md`, `removeContent`), so its
  failure is the card's line, never a row on `Didn't sign` (*blessed
  (jakob 2026-12-03, question 20)*). **Drawn** on `FeedRemoveConfirm`'s,
  `RemoveConfirm`'s and `CommentRemoveConfirm`'s `closedRemoving` and
  `closedFailed`. On the stream a removal after `Close` shows no wait word,
  and its failure rides the error snackbar, `That didn't go through.` with
  `Retry`, never a row on `Didn't sign` (`ReelMenu`'s `own-remove-failed`;
  jakob 2026-12-09), and only for a removal that failed while the stream
  was open: one that failed elsewhere keeps its line on the card where it
  failed (jakob 2026-12-10).
- `Closing it…` · `Closing them…` and `That didn't go through.` with
  `Retry` — closing an application, or a link's applications, after
  `Close`: closing signs nothing either (`api-spec.md`,
  `rejectApplication`), so its failure is the line under the
  application's row on Invites, or once under the group's label, never a
  row on `Didn't sign` (jakob 2026-12-03, question 25 (a)). **Drawn** on
  `RejectConfirm`'s and `RejectAllConfirm`'s `closedFailed`.

Every other commit follows the same construction and needs no separate
entry: `Sign comment` becomes `Signing comment…`, `Sign in` becomes
`Signing in…`, and `Create account` becomes `Creating account…`. *(All
of these arrived with the failure pack; blessed, jakob 2026-10-01.)* The
settings commits' labels are the construction's, confirmed as a set
(jakob 2026-10-05, blessed): `Revoking…` (also `Invites`' `Revoke`,
jakob 2026-10-06, *Invites*), `Signing out…`, `Changing
password…`, `Changing handle…`, `Changing email…`, `Confirming the
code…`, `Creating a new recovery code…`, `Resending the link…`, `Adding
it to the deletion…`, `Canceling…` — and `Sending the confirmation
link…`, the deletion request's, recorded as the construction's own
(jakob 2026-10-05), with `Deleting my account…` the applicant's
(jakob 2026-10-07).

A seal gated on its uploads keeps its commit enabled, and a press there
swaps to the same word while it waits for the bytes — `Signing and
publishing…` on `ComposeSealUploading`, `Signing comment…` on
`ReplySealUploading` — then signs with no second press (jakob
2026-10-02, the fix-fix round's 20; no new words). An edit that took new
pictures gates `Sign the edit` the same way, swapping to `Signing the
edit…` (jakob 2026-10-05; the construction's own word).

A held press that drops — an upload failing under it — leaves the commit
asking again in its own words: `Sign and publish again`
(`ComposeSealUploading`) and `Sign the edit again` (`EditCompose`,
`EditComposeVideo`, `CommentEdit`, `CommentEditVideo`). *Carried over —
blessed by use (jakob 2026-10-06).* An edit whose batch counts
differently at the signing than the footer read drops its press the same
way: the footer reads the new count, `Sign the edit` reads `Sign the
edit again`, and under the acts footer stands `The count changed while
you were editing — check it, then sign again.` (*new 2026-10-06, blessed
(jakob 2026-10-06)*).

## Field errors

The lines the errored entry and profile boards carry — a field's own
supporting line, or a form-level fault line where the system genuinely
doesn't know which field is wrong.

**Drawn** — a board renders these verbatim:

- `That handle is taken.` — Join's Handle field, the server's answer;
  the same line answers a reserved handle, on Join and on the handle
  change (*Reserved names*).
- `That name isn't available.` — the profile edit's Display name field,
  the server's answer to a reserved display name (*Reserved names*).
  **Drawn** on `ProfileEdit`'s `name-reserved`. (*New 2026-11-23,
  blessed (jakob 2026-11-23).*)
- `A display name can't be empty.` — the profile edit's Display name
  field, at a press of Save with the field empty: a display name is
  required, so the field carries no `Optional` and no `Required`.
  **Drawn** on `ProfileEdit`'s `name-empty`. (*jakob 2026-12-22.*)
- `A password is at least 12 characters.` — Join's Password field, a
  local format failure.
- `That email and password don't match.` — SignIn's form-level fault
  line, in the failure voice the register already writes in.
- `That code doesn't check out.` — Restore's recovery-code field, and
  every other field that asks for the current code (`SettingsBackup`,
  `YourKeyGate`).
- `A recovery code is 26 characters.` — Restore's recovery-code field,
  when the code is the wrong length once folded: the one shape problem a
  reader can act on (auth.md). Drawn on `RestoreLength`.
- `That doesn't match the code above.` — the key ceremony's confirm
  field, on RecoveryCodeMismatch.
- `The two passwords don't match.` — the `Repeat password` field, a
  local failure on the press, on every form that sets a new password
  (`Join`, `ResetNew`, `ChangePassword`); drawn on `JoinErrors`, and the
  `ResetNew` and `ChangePassword` sidecars carry it. The field's label,
  `Repeat password`, stands under the new password's own, masked like it,
  with no hint. (*New 2026-11-11, blessed (jakob 2026-11-11, J2).*)
- `You can't create an account.` — Join's date of birth, the server's
  answer to a date under the age: the one line under the three date
  fields, which keep what was typed and can be corrected. It names
  neither the age nor a date that would pass, and nothing else on the
  form does either; no sentence on Join speaks of being 18. **Drawn** on
  `JoinErrors`' `date` chip at `refused`. (*jakob 2026-12-04, B2;
  2026-12-08, B4; its place 2026-12-21, O-B2.*)
- `That date doesn't exist.` — Join's date of birth, a local failure on
  the press for a date that is no date (31 February, a year that is not
  four digits, a part that is not digits) or lies more than 120 years back,
  the same one line under the three fields, gone as the date is corrected.
  **Drawn** on `JoinErrors`' `date` chip at `nonexistent`. (*jakob
  2026-12-21, O-B3; 2026-12-23, M17.*)

The date's labels: `Date of birth` over the three typed fields `Day` ·
`Month` · `Year`, empty, with no preset and no hint (*jakob 2026-12-04,
B1; the words 2026-12-21, O-B1*).

**Local format failures** — each answers on the press, under its own
field:

- `A handle is 3–30 characters: a–z, 0–9, _.` — Join's Handle field;
  `ChangeHandle`'s New handle answers with it on the press, and its
  dialog never opens (jakob 2026-10-05). No board draws it; the `Join`
  and `ChangeHandle` sidecars carry it.
- `That doesn't look like an email address.` — Join's Email field; the
  email change's New email takes it too, **drawn** on `ChangeEmail`'s
  `fault` chip at `malformed` (jakob 2026-10-05), and `ApplicantEmail`'s
  sidecar carries it.
- `That doesn't look like an invite link.` — the invite field's, in the
  email line's shape; it names the link because the field asks for a
  link. **Drawn** on `InviteEntryError`.

**Reserved names** (jakob 2026-11-23: "we need a fixed list of cogra
name that can not be picked by anyone"; the list blessed with `cogra_dev`
/ `CoGra Dev` added). A fixed list of CoGra's own names nobody can pick.
The WHOLE name is compared, after folding its case and its spacing; a
word inside a longer name is never refused, and common words stay free
on purpose — `support`, `official`, `admin`, `team`, `help`.

- Handles: `cogra`, `cogra_dev`, `genesis`, `genesis_mod`, `moderator`,
  `publisher`, `treasury`, `deleted_account`, `deleted`, `this_account`.
- Display names: `CoGra`, `CoGra Dev`, `Genesis Moderator`,
  `The Publisher`, `The Moderator`, `The Treasury`, `Deleted account`,
  `A deleted account`, `This account`.

A reserved handle reads `That handle is taken.`, the one refusal for a
handle an account holds and a handle CoGra keeps, on Join's Handle field
and on the handle change (`JoinErrors`, `ChangeHandleConfirm`). A
reserved display name reads `That name isn't available.` on the profile
edit's Display name field (`ProfileEdit`'s `name-reserved`).

## Commits that wait

A form's commit stays disabled until its fields hold something (readme
§4, *Interaction states*), with nothing on screen about why (jakob
2026-11-12). What it waits for is the commit's spoken description
alone, in the voice for what something waits on (`Waiting for your
key`). One description per form (`WaitingCommit`; *new 2026-10-05,
blessed (jakob 2026-10-05)*):

- `Waiting for both passwords` — `ChangePassword`.
- `Waiting for a new handle` — `ChangeHandle`.
- `Waiting for a new email and your password` — `ChangeEmail`,
  `ApplicantEmail`.
- `Waiting for the code` — `ChangeEmailConfirm`.
- `Waiting for your current recovery code` — `SettingsBackup`.
- `Waiting for your email and password` — `SignIn`, `SignInExpired`.
- `Waiting for your invite link` — `InviteEntry`, `JoinInvalid`.
- `Waiting for your email` — `Reset`.
- `Waiting for your recovery code` — `YourKeyGate`, `Restore`.
- `Waiting for a handle, your email, a password and your date of birth`
  — `Join` (jakob 2026-12-21, O-B3).
- `Waiting for a new password` — `ResetNew`.

`Report a problem` carries none: its `Send by email` only prefills a
draft, which is no commit for the law to gate.

## Menu rows

The words every overflow menu puts in front of a reader, settled in
spelling — one `License terms` everywhere, never the British spelling.
The tree draws its menus from one atom per row (`_shared.jsx`), and
each menu's rows stand in one order:

- **A post's, another's** — `Save` · `Cite in a new post` · `Hide @ada` ·
  `Cited by` · `Opinions on this` · `License terms` · `Report`; on a
  removed post the same; on `Saved`, `Unsave` first. Every host's card
  ⋮ raises it — the detail, the feed, History, Saved, a profile's posts,
  a tag page and the stream's rail.
- **A post's, your own** — `Save` · `Cite in a new post` · `Edit` ·
  `Mark as sensitive` · `Remove` · `Cited by` · `Opinions on this` ·
  `License terms`; removed, `Save` · `Cite in a new post` · `Cited by` ·
  `Opinions on this` · `License terms`.
- **A post's on a phone narrower than 360** — `Share this post` first,
  then another's rows as above.
- **A comment's, another's** — `Save` · `Cite in a new post` · `Hide @ada`
  · `Cited by` · `Opinions on this` · `License terms` · `Report`, removed
  or not — the post's rows, row for row. Every host's ⋮ raises it — the
  thread, the feed, History, Saved, a profile's Comments tab and a tag
  page.
- **A comment's, your own** — `Save` · `Cite in a new post` · `Edit` ·
  `Remove` · `Cited by` · `Opinions on this` · `License terms`; removed,
  less `Edit` and `Remove`.
- **A person's** — `Save` · `Mention in a new post` · `Share this
  profile` · `Hide @ada` · `Report` on the profile; on a profile card
  the same less the share row, the hide row reading `Unhide @ada` while
  the person is hidden; a deleted account's `Save` · `Share this
  profile` · `Hide this account` · `Report`.
- **Your own profile's** — `Saved` · `History` · `Share your profile`.

The rows, word by word:

- `Cited by` and `Opinions on this` — the two readings, on every
  content menu, a post's and a comment's, at any count (*The opinions
  list* and *`Cited by N`*, below). They open the lists a post's count
  lines open; a guest reads them without the gate.
- `Edit`, `Mark as sensitive` and `Remove` — the author's acts, on your
  own menus only (`Mark as sensitive` on a post's alone: a comment's
  mark rides its edit). Never a button on a card.
- `Hide @ada` / `Unhide @ada` / `Hide this account` — *Hiding names its
  person*, below.
- `Saved` and `History` — your own profile's two private lists.

- `License terms` — the one row, on a post's menu and a comment's
  alike. It closes both menus, the rarest read of the product sitting
  last, and opens the terms in a sheet over the surface the reader
  asked from.
- `Cite in a new post` — on a post's menu and a comment's alike.
- `Mention in a new post` — the same row on a person, and the same
  fact; only the far end of the reference differs.
- `Share this profile` — another's profile.
- `Share your profile` — your own, the row that closes the profile's ⋮
  under the two private lists.
- `Share this post` — the row a narrow phone's post menu gains when the
  card drops its share glyph (`ReaderPostMenuNarrow`), in *Accessible
  names*' words for the share control everywhere it appears (jakob
  2026-11-13, M4, **blessed**).
- `Report` — the sheet tail of every other-person menu, a post's, a
  comment's, a person's and a deleted account's alike; own menus carry
  none (jakob 2026-10-09, ruling 75, **blessed**). It opens the one
  confirm sheet (`ReportConfirm`), whose heading names the thing —
  `Report this post?` / `Report @ada?` (**blessed**), with the comment's
  `Report this comment?` and the nameless `Report this account?` as
  their twins (*drafted 2026-10-09 — their wording jakob's at review*) —
  over no body line, the pair `Report` · `Cancel` and the snackbar
  `Reported.` (**blessed**). It never connects to Report-a-problem. A
  report that fails keeps the sheet up in the rule's dialog shape (jakob
  2026-11-17, round 51 act 2): the line above the pair — `That didn't
  send. Try again.` with no answer, `That didn't go through. Try again.`
  for a refusal (the day's reports spent, or the thing gone) — and
  `Report` reading `Retry`; never the snackbar (`ReportConfirm`'s
  `answer`).
- `Save` while a thing is not kept, `Unsave` while it is — one word
  either way (jakob 2026-09-11). It is the FIRST row of every menu that
  has it, a post's, a comment's, a person's and your own post's alike,
  so the thumb learns one position — except where a control moved off
  the card into the menu: that row takes the first place, and Save comes
  second (`ReaderPostMenuNarrow`'s `Share this post`; jakob 2026-11-13,
  M3). A control says what the next tap
  will do (§3), which is why the kept state is a verb and never the
  word *Saved* sitting there as a status — and nothing outside the menu
  shows it, so this row is the only place a reader learns whether a
  thing is kept. On `Saved` every card is kept, so every card's menu
  opens on `Unsave`: the card's own Save is the list's unsave (the
  Saved redesign, jakob 2026-10-14). The reader's word stays *save* —
  never *bookmark*, which is a filing word for a thing readers think
  of as keeping.

## The license block

**The readings the sheet gives a reuser.** The chooser's hints speak to
the author declaring the terms, so a read surface that reused them told
a reuser they were owed the credit they in fact owe. These address the
reuser instead. One per axis value:

- Credit — `Not required` · `Required for commercial use` ·
  `Required for every use`
- Public record of use — `Not logged` ·
  `Commercial uses logged publicly` · `Every use logged publicly`

**The author's own tier names**, in the chooser. Credit reads
`No credit` · `Credit commercially` · `Credit always`. The public
record of use reads `Not logged` · `Log commercial use` · `Log every
use` — verbs, because what the author is choosing is whether the
platform logs, not what kind of record exists. *Record* went because
it is the graph's own word for the thing every act already is, and a
tier called `No record` on a system where nothing is ever unrecorded
said the opposite of the truth.

**The tiers' hints**, under each tier name in the chooser (`ComposeLicense`,
`SettingsLicense`; *carried over — blessed by use (jakob 2026-10-06)*):
credit — `Commercial uses credit you; everything else is free.` under
`Credit commercially`; the public record of use — `Commercial uses are
logged publicly and stay open to audit.` · `Every use is logged
publicly and stays open to audit.` `No credit`, `Credit always` and
`Not logged` carry no hint: a hint that repeats its tier's name goes
(jakob 2026-11-12).

**The block's own furniture**:

- `License terms` — the caption, the same words as the row that
  opened the sheet, so the answer names the question. It is the
  block's only heading; the sheet adds none.
- `Public domain` — the name of the both-axes-zero pair, on the
  caption line. The rows below still spell what it means; the name is
  what a reader already knows it by.
- `Credit` · `Public record of use` — the axis labels, the chooser's
  own legends, so a reader who published a post meets the same two
  words on both sides.

**The author's reading of a pair is its name** (`licenseSummary`;
jakob 2026-10-01, the sheet law's round; the name alone, jakob
2026-11-12) — what the seal's License row, the license sheets' foot and
the settings default all read. The zero pair's name is `Public
domain`; every other pair is named by its two tier names joined by
` · `, so `Credit always · Not logged`. The seal's row carries no `your default`: the
reading says what the post's terms are, wherever they came from. The
rule and the eight non-zero readings it composes are blessed (jakob 2026-10-02).

## Staged references

**A staged reference's remove control** takes the referenced thing's
own name as its accessible name — "Remove The long way home — @ada" —
because a row of citations wants each × to say which one it drops.

**The reply seal's reference row**, where a comment's citation shows up
among the acts one signature commits:

- `Reference` — the act row's label, singular, naming the edge staged
  rather than the block it sits in. The count beside it is bare — `1` —
  because the label has already said what was counted.
- `+ Cite something` — the affordance row, the same words the post
  wizard's details stage uses. It drops the gloss listing what can be
  cited: the staged row above it now shows a citation, and an example
  beats a list.

**`N cited`** — blessed 2026-09-14 (jakob), the seal's reading of two or
more staged citations: `3 cited`, one line, where one citation is read
back by name. The count is the whole value, because at two the name
stops being the shortest true answer and a stack of names stops the seal
being a read-back. `References` is the row's label there — plural,
naming the edges staged — and the row is a door into `Cited · 3`, the
sheet that lists them. Both seals say it, the post's and the reply's.

**A seal's trailing count is bare, and it counts its own row** — `3` for
three citations, the list's length and nothing else. One number, one
fact: the signature's total is the card's footer and says in words what
it counts ("6 things, signed together"). An act count dressed as
"3 actions" in a row whose label already said what it counts is the same
number said twice.

**A sentence counts citations; a label names references** (seam 248,
recorded for both clients' conform). The act is *to cite*, so every
sentence that counts or speaks of the act says **citation** — `Up to 10
citations per post.`, `Your citation didn't land`, `3 cited`, `+ Cite
something`. **References** stays a label only: the block that holds them
and the seal's row (`Reference`, `References`, `Tags & references`).
Never `Up to 10 references per post.` (*new 2026-10-29, blessed (jakob
2026-11-10)*.)

**`Cited · 3`** — the staged-citations sheet's title, `Picked · 3`'s
shape for the same job: a staged collection named by what it is and how
many. `Done` closes it, as it closes the picked sheet.

## Missing and unreachable

The dead ends and failed loads, blessed with the audit-states round.
The difference between the first two is the whole design — an answer
that was no, and no answer at all:

- `This profile doesn't exist.` — the terminal state, on
  `ProfileNotFound`. It carries no way on, because nothing about trying
  again makes a profile exist.
- `Can't reach the server — this profile can't load right now.` — the
  fault, on `ProfileUnreachable`, with an outlined Retry. The feed
  variant with the noun this surface is about; the long house line ends
  in "and try again", which beside a Retry says try again twice. The
  same line stands above the first act or card when a pull does not come
  with things on screen, those things staying, on every tab of both
  profiles (jakob 2026-12-04, question 10; Posts and Comments, 2026-12-07,
  point 9 (a)). **Drawn** on `Profile`'s and `ProfileOther`'s, and the
  four tab boards', `load` = `refresh-failed`.
- `Can't reach the server — the Terms can't load right now.` and `Can't
  reach the server — the Privacy Policy can't load right now.`: the same
  fault on the legal pages, each over an outlined `Retry`, the header
  standing (*blessed (jakob 2026-12-22)*). **Drawn** on `Terms`',
  `TermsAccept`'s and `Privacy`'s `load` = `failed`.
- `Couldn't load more` · `Retry` — the chronicle page that didn't
  arrive, on `ProfileMoreFailed`: the fact at body-medium
  `text-secondary` (rows are already on screen, so the missing page
  means stale, not gone), the way out an `InlineAction` ending the line.
  Every list says it so, never in the error colour: Saved, History, Your
  tags and Explore's results too (jakob 2026-12-28, answers 142, X7;
  **drawn** as their `load` = `more`, and a refine that did not come at the
  head of the results as `ExploreSearch`'s `load` = `refine-failed`).
  The stream says the same two words when its next clips do not come, at
  its caption's head on the stream's plate, the clip on screen playing on
  (`Reel`'s `fault`; RL-G13).
- `That's the last clip here.` — the stream's last clip, at its caption's
  head: a fact, no way on, since the list simply ends (`Reel`'s `end`;
  RL-G4; *new 2026-10-12, drafted — its wording jakob's at review*). A
  hold over a clip that did not sign, was refused or got no word back is
  said in the error snackbar (*One rule for a refused or failed act*).

## Faults by code

The failure pack (jakob, 2026-09-30). Every `ErrorCode` the contract
can return (api-spec, *Errors are tiered*) has one vehicle, which is
where the fault is said, and one sentence. The vehicles follow
`NetworkError`'s grammar: a fault is said where the thing it is about
stands, and the rest of the surface stays readable.

- **In place** — a fault about the whole act takes the commit's place,
  with `Retry`. On a seal that is the foot (`NetworkError`). On a pad
  the line stands above the commit row and `Retry` takes Set's slot
  (`PadFailed`). A dialog keeps its pair and its commitment reads
  `Retry`. A form keeps its fields and the line takes SignInError's
  slot.
- **On the row** — a cited post that never landed is said on its
  citation's row, with `Remove it` and no Retry (`SealFaultRow`). A
  hold, which has no surface of its own, says its fault on the target's
  row (`RowSigning`). On a card that row line has one slot, inside the
  card under the action row, whether it is one line or wraps, and the face
  never leaves the action row's line (jakob 2026-12-04, questions 4 and 19
  (a)).
- **On the field** — a field's own line (*Field errors*, *Caps and
  their refusals*).
- **The surface** — a fault that leaves nothing to act on takes the
  whole screen (`ProfileNotFound`, `VerifyExpired`, `JoinInvalid`).
- **A notice** — not a fault at all: nothing was staged, so
  the tertiary panel stands in the commit's place and no Retry is
  offered (`WriteRuleFailed`). A refusal that is our bug takes the same
  panel in its own words, with `Try again` (`SealFaultBug`).

**One rule for a refused or failed act** (jakob 2026-11-17, impl 348, "all
as rec"; impl 351). The WORDS follow the answer, the SHAPE follows the host.

- The words: no answer at all — `That didn't send. Try again.`; an
  answered refusal — `INTERNAL`, `FORBIDDEN`, `SIGNATURE_INVALID`, a
  `BAD_INPUT` naming no field — `That didn't go through. Try again.`; a
  signed act answered on a target's row — `That didn't sign.`
  (`RowSigning`). A refusal the signer on the device makes itself, no
  server answer at all, reads as an answered refusal: `That didn't go
  through. Try again.` A code with words of its own keeps them in the same
  shape (`EMAIL_NOT_VERIFIED`'s, below).
- The shape: a seal or an edit screen — the line in the commit's place,
  an outlined `Retry` under it (`NetworkError`; `EditCompose`'s and
  `CommentEdit`'s `fault`); a dialog or a small sheet — the line in it, the
  commitment itself reading `Retry` (`RemoveConfirm`'s `answer`); a card —
  the line last on the card with `Retry` at its end (`Invites`' `Revoke`,
  and a session's `Revoke` in Settings, last on the session's row; jakob
  2026-12-03, question 60 (a),
  **drawn** on `Settings`' `session` = `failed`): `That didn't go
  through.` with `Retry`. A card's row and a band take the card's shape,
  the line last on the row or band: offline, the verify card's `Resend
  the link` (`ApplicantFeed`), `Sign out everywhere else` on its row in
  Settings, and `Cancel` on the deletion band (`FeedDeleting`,
  `SettingsDeleting`) read `That didn't go through.` with `Retry` at its
  end in the place of the pressed control, as the olive cards' failed
  attach and `Got it` and the failed session row read (jakob 2026-12-11;
  jakob 2026-12-15; *copy-only*). On the deletion band the sentence keeps
  its line, the deadline whole, and the line with `Retry` stands on a line
  of its own under it, `Cancel` gone (jakob 2026-12-16, point 17;
  **drawn** on `FeedDeleting`'s and `SettingsDeleting`'s `cancel` =
  `failed`); the verify card's `Retry`, while it runs, reads `Resending the
  link…` in the line's place in the quiet voice, `Retry` gone, as a
  `Didn't sign` row's does (jakob 2026-12-16, point 18; **drawn** on
  `ApplicantFeed`'s `verify`).
- The card is the one host where both answers read alike: no answer and an
  answered refusal both say `That didn't go through.` with `Retry` (jakob
  2026-11-17, round 51 act 2). The line is the row line's short form — `Retry` stands at its end, so
  the line never says "try again" twice.
- What is not a fault keeps its own vehicle: the signing limit's notice
  (and the Layer 1 budget's, copy-only), a refused staged act's row, a field's own line, a
  refused file's line with `Remove it` alone.
- Three states, on every signing surface — seal, edit screen, pad, dialog
  (jakob 2026-11-30, 18a + 20). **It did not work**: an answered refusal, or
  no answer before the approval left, so nothing can have been taken — the
  lines above with `Retry`, and the content may be changed. **Still
  working**: the commit's in-flight label and, past 5s, the slow line;
  nothing may be changed. **No word back on the approval**, so the act may
  or may not be taken: `Can't reach the server — this may or may not have
  gone through.` in the fault's place, by the host's own shape, with `Retry`;
  `Retry` first asks the server what became of the attempt, then finishes
  as taken or signs the same act again. Until that is read the surface stays
  locked exactly as while it signs: the way out reads `Close`, the fact rows
  and fields do not open, a pad's field does not move. `Close` leaves, and
  the act stands as a row on `DidntSign` in the same words, its `Retry`
  asking first; an act whose no word back arrives only after `Close`
  reads the same on its row (jakob 2026-12-11). **Drawn** on `NetworkError`'s, `PadFailed`'s,
  `SeveranceConfirm`'s and `EditCompose`'s `no-word-back` (*blessed (jakob
  2026-12-03, questions 9 and 10)*). A removal signs nothing and asking it
  again answers the same, so its dialog has the first state alone (round
  74, *blessed (jakob 2026-12-03, question 20)*); closing an application
  signs nothing either (question 25).

Every line here is blessed (the failure pack's, the failure fixes' and
the review fixes' lines, jakob 2026-10-01), all of them (the last flags cleared 2026-10-02).
*Copy-only* marks a line no board draws yet.

**No answer at all** (offline; not a code):

- Seal, edit, pad or dialog: `That didn't send. Try again.` **Drawn** on
  `NetworkError`, `PadFailed`, the edits' `fault` and the remove dialogs'
  `answer`; `SeveranceConfirm` carries it, and the
  alternates' dialog, its commit reading `Retry` (the alternates card;
  seam 245, ask 14). Its commit's wait reads `Signing…`. A form
  says the same line in SignInError's slot above its submit, the fields
  keeping what was typed and the submit being the retry (jakob
  2026-10-05).
- A hold's row: `That didn't sign.` with `Retry`. **Drawn** on
  `RowSigning`.
- Two acts that failed on one card: both lines stand in the row-line
  slot, one under the other, each with its own `Retry`, the hold's
  `That didn't sign.` first and the card's own `That didn't go through.`
  under it (jakob 2026-12-08). **Drawn** on `RowSigning`'s `failure` =
  `two-acts`.
- The stream, the one surface with no calm place of its own for a line:
  the error snackbar, the house bar with the error glyph before the
  message, the message in the bar's own ink (jakob 2026-12-09). A hold that
  did not sign, `That didn't sign.` with `Retry`; the write rule's refusal,
  `Signing limit reached for now.`, no action, gone after 10 seconds; a hold
  that got no word back, `Can't reach the server — this may or may not
  have gone through.` with `Retry`, which asks the server first; a removal
  after `Close` that did not go through while the stream was open, `That
  didn't go through.` with `Retry`. With `Retry` it stays until answered
  or dismissed; a hold's snackbar that leaves unanswered becomes its row on
  `Didn't sign`, and moving to another clip takes it with its clip, the
  hold becoming its row the same way (jakob 2026-12-10).
  **Drawn** on `Reel`'s `unsigned`, `refused` and `no-word-back` and
  `ReelMenu`'s `own-remove-failed`; the close control where there is no
  swipe on their `device` = `desktop`.
- A read with nothing loaded: the house line's noun form, `Can't reach
  the server — {what} can't load right now.` A whole surface's read sets
  it over an outlined `Retry`
  — `this profile`, `notifications`, `tags`, `results`, and the tag page's `this tag` (*blessed (jakob 2026-11-13, N10)*) (one rule, round
  25: `ProfileUnreachable`, `Notifications`, the two pickers, search),
  the post's own page's `this post` (`PostUnreachable`), the references
  sheet's `references` in its rows' place as the pickers set theirs
  (`RefsSheet`'s and `CommentRefsSheet`'s `load`), the cited-by sheet's
  `citations` and the opinions sheet's `opinions` the same way (`CitedBy`'s
  and `PostOpinions`' `load`; jakob 2026-12-28, answers 142, X10; the nouns
  review-pending), the crop's
  `this picture`, centred on its stage, for a picture an edit already holds
  (`ReplyCrop`'s and `ComposeCrop`'s `held`; jakob 2026-12-28, P; the noun
  review-pending), the recovery-code page's `your recovery code` where the
  server does not say whether a backup exists (`SettingsBackupNone`'s
  `load`; *blessed (jakob 2026-12-29, answers 147, point 6)*), and the feed's
  `the feed` under its head cards (`Feed`'s and `ApplicantFeed`'s `load`;
  *blessed (jakob 2026-11-30, 18c, 9, 16e)*) — the feed's noun is never
  `posts`, which the filter can make untrue; a failed refresh with posts
  on screen says the same line with `Retry` directly above the first post,
  and the post's own page says `this post` there, directly above the post
  (*blessed (jakob 2026-12-04, question 9)*; `PostDetail`'s `read` =
  `refresh-failed`), and a profile's pull with acts on its Everything tab
  says `this profile` above the first act, one's own and another's alike
  (*blessed (jakob 2026-12-04, question 10)*; `Profile`'s and
  `ProfileOther`'s `load` = `refresh-failed`);
  a list's first page under a standing header sets it as the quiet row
  in the list's place, `Retry` inline ending the line — `posts`,
  `comments` (jakob 2026-11-12, question 19: `ProfileTabFirstPage` on
  `ProfilePosts`, `ProfileComments` and their own twins), the Everything
  tab's `this activity` (`Profile`'s and `ProfileOther`'s `load`;
  *blessed (jakob 2026-11-30, 10)*);
  the deletion mail's landing, whose act is a confirm, says `Can't reach
  the server — the deletion can't be confirmed right now.` over its `Try
  again` (`DeleteAccountConfirmed`), an `INTERNAL` answer there reading
  the same line, the link's check being a read (*blessed (jakob
  2026-12-04, question 22)*); the reset link's landing, whose
  check signs nothing, says `Can't reach the server — this link can't
  be checked right now.` over `Retry` (`ResetNew`'s `link` chip; *blessed (jakob
  2026-11-13, N9)*). A
  fault line never says "try again" beside a control that does it, so the
  long line, `Can't reach the server. Check your connection and try
  again.`, is `TransportError`'s fallback for a surface that names no
  noun and carries no Retry; no board draws it. A read with content on
  screen is written per surface (*Missing and unreachable*). A read the
  server answers with a fault (`INTERNAL`) reads its no-answer line, the
  two answers alike, as a card's do (jakob 2026-12-03, question 64 (a)).
- The device is offline: where the device itself knows it has no network and
  nothing left it (no network at the press, or a signing's first step failed
  before its approval left), two families of places say so. Every place that
  reads `That didn't send. Try again.` takes `You're offline. Check your
  connection and try again.`, and every place that reads `That didn't sign.`
  with an inline `Retry` takes `You're offline.` Reads and cards keep their
  own lines. Under it stands what stands under the no-answer line, the
  content free to change. It is never said over an approval that may have
  left (*No word back on the approval*), and where the device cannot tell
  that it is offline the no-answer line stands (jakob 2026-12-28, answers
  142, O).

**No word back on the approval** (not a code; the act may or may not be
taken):

- Seal, edit, pad or dialog: `Can't reach the server — this may or may not
  have gone through.` with `Retry`, which asks the server first, the
  surface locked until the answer is read (*One rule for a refused or failed
  act*). **Drawn** on `NetworkError`, `PadFailed`, `SeveranceConfirm` and
  `EditCompose`, each by its `no-word-back`. *Jakob's words, 2026-11-30.*
- A hold's row on a card: the same sentence with `Retry`, which asks the
  server first, the line wrapping in the card's row-line slot under the
  action row, the face level with the other actions (*blessed (jakob
  2026-12-04, question 4)*). **Drawn** on `RowSigning`'s `failure` =
  `no-word-back`.
- A hold on the stream: the error snackbar says the sentence with
  `Retry`, which asks the server first (jakob 2026-12-09); left unanswered,
  the hold stands as an opinion's row on `Didn't sign` in the same words,
  its `Retry` asking the server first, then gone if the hold was taken or
  signed again if it was not (jakob 2026-12-04, question 4). **Drawn** on
  `Reel`'s `no-word-back` and `DidntSign`'s `stream-hold`.

**A slow answer** (not a code, and not yet a fault): a signing past 5s
keeps `Signing and publishing…` on its commit, and the subline under the
seal's total reads `Still signing — the network is slow right now.` in the
olive `--tertiary` ink. No progress is feigned, because a signing cannot
measure its steps (jakob 2026-10-01). **Drawn** on `SealSigningSlow`. *New
2026-10-01, blessed (jakob 2026-10-02).*

**Transport faults:**

- `UNAUTHENTICATED`, `REFRESH_TOKEN_INVALID` mid-session — the
  surface: the sign-in screen, with the draft and any picks kept on
  the device. `You've been signed out.`
  **Drawn** on `SignInExpired`, under the heading, in the secondary
  ink.
- `INTERNAL`, `FORBIDDEN` — in place: `That didn't go through. Try
  again.` The house line says "can't reach the server", which is false
  for a fault the server answered. **Drawn** on `EditCompose`'s and
  `CommentEdit`'s `fault` (`refused`) and the remove dialogs' `answer`
  (`refused`).
- `EMAIL_NOT_VERIFIED` — in place: `Verify your email first — the link
  is in your inbox.`, with `Retry` like every in-place fault (jakob
  2026-11-17, impl 351). The client gates acting on verification, so this
  is the rare case that slips past the gate. *Copy-only.*
- `RATE_LIMITED` — in place, in SignInError's slot. Sign-in's two
  limits, the per-connection window and the login backoff, send one
  answer the device cannot tell apart, and both say the drawn line, `Too
  many tries in a row. Wait a moment, then try again.` (`SignInLimited`;
  jakob 2026-12-03, question 58 (a)). `Too many tries` stands only where
  a person tried again: sign-in, codes, links, the password and the reset
  (jakob 2026-12-11). There the line is `Too many tries. Wait a little,
  then try again.` (jakob 2026-10-05): the reset and its link's check,
  the token confirms (the verification link's landing among them, in the
  reset link check's shape, the line over an outlined `Retry` in the
  screen's place, no mark and no heading; question 59; **drawn** on
  `Verified`'s and `VerifiedApp`'s `link` = `limited`, and with no answer
  the reset link's own line, `link` = `fault`, *blessed (jakob
  2026-12-03)*), the deletion link's confirm and the password's check
  before a change. What is not a retry reads `Limit reached for now. Try
  again in a little while.` (jakob 2026-12-11; the words jakob
  2026-12-15): the email change's request and resend once the account's
  mail limit is reached, its `Cancel the change` refused by a limit
  (jakob 2026-12-16, point 8), the deletion's mail and its resend, the
  verification link's resend on `VerifyExpired` past the caller's own
  attempt limit, never one tied to the address typed (round 88, seam
  702), a key
  backup replaced from settings past the hour's limit, on the code screen
  above `I've written it down`, the old backup standing (jakob 2026-12-16,
  point 28; **drawn** on `RecoveryCode`'s `limited`), a device
  lock, a report, the registration, refused by its limit per IP or per
  invite link (`Join`'s `answer` = `limited`; jakob 2026-12-11, backlog
  400), and, *copy-only*, the display name's check at Save and
  a limit on a read once either has one. The submit stays. A device lock
  the server will not issue (ten an hour, or the account's live ones at
  their cap) answers a sign-in or a restore that sets this device not to
  remember the account (the box ticked) with that line in the form's
  slot, never `That didn't send. Try again.`, since trying again cannot
  help within the hour (question 38; **drawn** on `SignIn`'s and
  `Restore`'s `lock` = `refused`). The Settings switch that asks for one
  goes back and its row's second line reads the same line in its
  sentence's place, no `Retry` (`Settings`' `lock` = `refused`; the place
  *blessed (jakob 2026-12-03)*); the sign-out that keeps the key locked
  says it in its dialog (`SignOutConfirm`). The eleventh report of a day
  reads it in the report's sheet, `Report` keeping its word and no
  `Retry` (question 37; **drawn** on `ReportConfirm`'s and
  `FeedReportConfirm`'s `limited`). An upload's is on the row, in the
  upload's own fault's place, in the short form `Limit reached for now.`
  where `One picture didn't upload.` or a clip's `That video didn't
  upload.` stands, the row keeping `Retry` and `Remove it` (jakob
  2026-12-16, point 25 and the short form; *A clip that didn't upload*).
- `NOT_FOUND` — the surface. For a profile: `This profile doesn't
  exist.` **Drawn** on `ProfileNotFound`. Posts and comments take the
  same construction: `This post doesn't exist.` and `This comment
  doesn't exist.` **Drawn** on `PostNotFound` and `CommentNotFound`. An
  address of the web app that names no page: `This page doesn't exist.`, its
  arrow named `Back to CoGra` (jakob 2026-12-28, F; review-pending),
  **drawn** on `PageNotFound`. A
  tag page for a name that cannot be a tag: `This tag doesn't exist.`
  (jakob 2026-11-13, N4, **blessed**), **drawn** on `TagPage`'s
  `notFound`; a legal name nobody has used is the empty page instead.
- `BAD_INPUT` — on the field, in the field's own words. Where no field
  is named, in place: `That didn't go through. Try again.` *Copy-only.* A
  refusal pinned to a field the screen does not show reads as one that
  names no field (the recovery code's oversized backup, `blob`; jakob
  2026-12-03, question 62 (a)).

**Expected refusals:**

- `INVALID_CREDENTIALS` — in place: `That email and password don't
  match.` **Drawn** on `SignInError`.
- `HANDLE_TAKEN` — on the field: `That handle is taken.` **Drawn** on
  `JoinErrors`. A reserved handle answers the same (*Reserved names*).
- `DISPLAY_NAME_RESERVED` — on the field: `That name isn't available.`
  **Drawn** on `ProfileEdit`'s `name-reserved` (*Reserved names*).
- `EMAIL_IN_USE` — on the field: `That email already has an account.`
  *Copy-only.*
- `WEAK_PASSWORD` — on the field. The length half is `A password is at
  least 12 characters.` The breach half is `That password has turned up
  in a data breach — pick another one.` *The breach half is copy-only.*
  Past auth.md's cap the line reads `A password is at most 128
  characters.`, on the field, re-checked live like the length half
  (*blessed (jakob 2026-10-05)*; copy-only).
- `INVITE_UNUSABLE` — the surface: `This invite can't be used anymore`
  (`JoinInvalid`).
- `ASK_LINK_UNUSABLE` — the surface, in `JoinInvalid`'s construction.
  Its words stand under *An ask that can't be taken up* (`VouchAskUnusable`).
- `VERIFICATION_TOKEN_INVALID` — the surface: `This link doesn't work
  anymore` (`VerifyExpired`).
- `RESET_TOKEN_INVALID` — the surface, in `VerifyExpired`'s
  construction: `This link doesn't work anymore` (`ResetExpired`; *The
  collected rulings' entry lines*).
- `ACTOR_KEY_IN_USE` — the failed attach's general line on the
  applicant's key card and in the decline dialog (`KeyDecline`), `That
  didn't go through.` with `Retry` (jakob
  2026-11-23, the card for a key another account holds retired; 2026-12-03,
  question 71: only a build from before per-account key storage can carry
  such a key, so nothing of its own is needed).
- `CHALLENGE_EXPIRED` — in place, on the backup's upload, as a
  `NetworkError` outcome: `That didn't go through. Try again.` Retry
  asks for a fresh challenge.
- `SIGNATURE_INVALID` — in place: `That didn't go through. Try again.`
  Retry signs again. *Copy-only.*
- `STAGED_WRITE_EXPIRED` — the did-not-land notice in the shell: `Your
  post didn't land` (`ComposeExpired`).
- `WRITE_RULE_FAILED` — a notice, the signing limit's. One code carries
  every refusal by the write rule, and until the server names its cause
  every one of them reads the limit's words; the Layer 1 budget's wait for
  the server's separate answer (*The Layer 1 budget*, below; jakob
  2026-12-11). A voucher's limit of 20 funded admissions a day is a rate
  limit too, so the approval pad reads the same words (jakob 2026-12-11).
  On a seal it is `You've reached the signing limit` over
  `Only so much can be signed in a short time. Nothing was signed — your draft is kept.`, with `Keep the draft, sign later` under
  it, and the panel's own "?" opening `Why signing waits` (*The "?"
  dialogs*). **Drawn** on `WriteRuleFailed`. Reached from a reply's seal,
  which keeps no draft (readme §13, *The reply pack*), the fact's last
  clause swaps to what is true there: `Nothing was signed — your
  reply is still here.`, and the way out under the panel reads `Not now`,
  back to the reply's seal with the words still there (jakob 2026-10-01).
  Reached from the kept picks' seal, the same mirror: `Nothing was signed — your picks are still kept.` and `Not now`, back to the
  review (jakob 2026-10-02; *blessed (jakob 2026-10-02)*). Reached from a
  comment edit, which keeps no draft either, the reply's mirror:
  `Nothing was signed — your edit is still here.` and `Not now`,
  back to the edit with the changes as they were (jakob 2026-10-05; the
  ending *blessed (jakob 2026-10-05)*). Reached from a post edit — which
  keeps no draft since the discard round — the same mirror: `Nothing was
  signed — your edit is still here.` and `Not now`, back to the
  edit with the batch as it was (*blessed (jakob 2026-10-16)*). The
  profile and picture seals keep no draft: their fact ends `Nothing was
  signed.` The words name no payer (the v1.0.0 scope cut). On a
  pad the same panel stands where the landing line and Set were, in
  `PadKeyAbsent`'s shape: `You've reached the signing limit` over `Only
  so much can be signed in a short time. Nothing was signed.` —
  a pad has no draft — with the same "?" and `Not now` under it; the pick
  is not kept. **Drawn** on `PadWriteRule`; the alternates' dialog carries
  the same panel and `Not now` where its landing line and action row were
  (the alternates card). On a hold's row the quiet line reads `Signing
  limit reached for now.` in the pending marker's register, never the
  failure voice, with no Retry. **Drawn** on `RowWriteRule`. In a dialog
  raised over the pad — the walk-back, the empty sign — the row's words
  take the fault line's place with the fact the cost line above raises,
  `Signing limit reached for now. Nothing was signed.`, in the
  notice's olive band in small (the tertiary container and its ink, no
  title, no "?"; jakob 2026-12-15), announced politely; the act dims and
  no Retry is offered (seam 245, ask 15). **Drawn** on
  `SeveranceConfirm`'s `answer` chip. Edit profile's
  Save and the stream say the row's words (*Edit profile*, and the stream
  under *No answer at all*). The one-line places never carry a waiting
  time (jakob 2026-12-11). *(The layout new 2026-10-28, blessed (jakob
  2026-11-10); the words jakob 2026-12-11.)*
- The half-signed act's notice — no fault and no code: the pad opened on a
  target where an act of the reader was signed once on this device and its
  approval was never sent. It stands in the limit notice's place and reads
  `Your last opinion here didn't finish signing. Sign it or drop it first.`,
  `walk-back` or `vouch` for `opinion` as the act was one, with `Drop it` and
  `Sign it` under it; dropped, nothing is said (jakob 2026-12-28, answers
  143). **Drawn** on `PadFailed`'s `half-signed` and `half-signed-walk-back`.
- **The signing limit's waiting time** — *copy-only*, waiting for a
  waiting time on the wire: the signing limit answers `WRITE_RULE_FAILED`
  and carries none today. With a known time the notice's fact reads
  `Only so much can be signed in a short time. You can sign again in
  about 20 minutes. Nothing was signed — your draft is kept.`,
  the figure `in about 3 hours` for a daily limit, the last clause
  swapping per surface as above, and the "?"'s second paragraph takes the
  time (*The "?" dialogs*). The one-line places stay without it (jakob
  2026-12-11).
- **The Layer 1 budget** — *copy-only*, drawn nowhere, no law line (jakob
  2026-12-11). These words apply only once the server names "cannot
  cover" as its own answer; until then every refusal by the write rule
  reads the signing limit's. "Budget" names the Layer 1 side alone, and
  "limit" CoGra's (jakob 2026-12-11). Its lines alone say `Nothing was
  signed or spent`: for now spending is only on the budget (jakob
  2026-12-21, O-M1).
  - A notice: `Your budget can't cover this` over `Each signed action is
    paid for, and your budget doesn't hold enough for this one. Nothing
    was signed or spent — your draft is kept.`
  - A one-line place: `Your budget can't cover this.`
  - The standing band on the feed (jakob 2026-12-04, question 25): `Your
    budget can't cover signing right now`. Its second line and its action
    wait for jakob (backlog 367).
  - Its "?": `Why signing costs` (*The "?" dialogs*).
- **One staged act refused** (the field-level refusal on
  `references.<index>.target`; jakob 2026-10-01). A target that landed
  never stops answering, so two cases exist, and they read nothing
  alike:
  - **A cited post that never landed** — picked while still settling,
    the reader's own or anyone else's, and its staged act expired. On
    the row: `This post didn't land, so it can't be cited.` with
    `Remove it`; a comment takes `This comment didn't land, so it can't
    be cited.` (*blessed (jakob 2026-11-11)*). **Drawn** on `SealFaultRow`, where the line wraps to a
    second line on the row — accepted as drawn.
  - **A staged tag that never landed** — on the Tags row, under its
    chips: `This tag didn't land.` with `Remove it`, no reason given (jakob
    2026-11-11, *blessed*). **Drawn** on `ComposeSeal`'s and `ReplySeal`'s
    `state` chip, `tag-refused`. The edits take the same words under
    their tags, `Sign the edit` standing, and with more than one tag on
    the row the refused chip wears the error ring (jakob 2026-11-17, his
    19). **Drawn** on `EditCompose`'s and `CommentEdit`'s `tag` chip,
    `refused`. More than one refused tag of an edit is one line, `2 tags
    didn't land.` with `Remove them`, the ring on every refused chip
    (jakob 2026-12-29, answers 147, point 7; **drawn** on the same chip,
    `several`). With the edit's own record refused too, the tag's line
    stands alone and `Sign the edit` stays, no `Retry` (point 8; **drawn**
    on their `part` = `both-refused`).
  - **Any other refusal** — a bug the picking stage should have
    blocked. A notice in the commit's place, never the failure voice:
    `This shouldn't have happened` over `That's a fault on our side,
    not yours. Nothing was signed, and telling us helps us fix
    it.`, `Try again` in the panel, then `Report a problem` and `Discard
    the post` under it; the post-scale ask is `Discard this post?` · `The
    draft goes, with its pictures, tags and citations. Nothing was
    signed, so nothing else changes.` · `Discard it` · `Keep the draft`.
    **Drawn** on `SealFaultBug` and `SealDiscardConfirm`. Where part of the
    press landed and the rest was refused, the notice drops its claim,
    `That's a fault on our side, not yours. Telling us helps us fix it.`,
    the landed rows read `Landed`, and with the post itself out `Close`
    stands in `Discard the post`'s place (jakob 2026-12-28, G; **drawn** on
    `SealFaultBug`'s `landed` = `part`). A reply that is out reads the
    same, `Close` in `Discard the reply`'s place (jakob 2026-12-29, answers
    147, point 11; **drawn** on `ReplySeal`'s `state` = `bug-part-landed`).
    Where a tag or a citation was taken and its new post was not, the
    notice drops its claim and nothing else changes: no row reads
    `Landed`, `Discard the post` stays, and its ask ends after `The draft
    goes, with its pictures, tags and citations.` (point 10; **drawn** on
    `SealFaultBug`'s and `SealDiscardConfirm`'s `landed` = `tag-alone`).
    At comment
    scale the way out names what is lost (jakob 2026-10-02): `Discard
    the reply` on a reply's seal, `Discard the edit` on a comment edit —
    never `Discard the post` — and it asks first, one grammar with the
    post scale: `DiscardConfirm`'s own ask, `Discard this reply?` or
    `Discard the changes?` over `Nothing is kept.`, with `Keep writing`
    and `Discard` (jakob 2026-10-02, the residue round's Q1). *`Discard the edit` new 2026-10-02, blessed (jakob 2026-10-02).*
    The post edit takes the comment edit's words, `Discard the edit`
    asking `Discard the changes?` (the placement *blessed (jakob
    2026-10-05)*). A seal with no draft to lose takes `Not now` instead,
    one stage back with everything as it was (jakob 2026-10-05, the
    collected brief's D8): the kept picks' seal, back to the review with
    every pick still kept, the profile's seal, back to the edit, and the
    picture's seal, back to the crop (the two seals' *blessed (jakob
    2026-10-05)*).
  - **The app itself breaking** — no surface is left to carry a notice,
    so the page says the bug notice's first line alone, `This shouldn't
    have happened`, with one action, `Reload` (jakob 2026-11-11, T11).
    The notice's other sentences stay off it: a crash cannot promise
    that nothing was signed, and the page has no report door.
    **Drawn** on `AppCrash`. (*New 2026-11-11, blessed (jakob
    2026-11-11).*)

**A read-side comfort that fails** (save, unsave, hide, undo, unhide,
the default license, and the `Always unveil sensitive content` switch,
jakob 2026-12-03, question 66 (a); not a code): it reverts, and the
target's row says `That didn't go through.` with `Retry`, in the hold's
vehicle, the switch's row as its second line while the failure stands.
**Drawn** on `RowSigning`'s third card, and the switch on `Settings`'
`unveil` = `failed`. Where the switch was turned on by `Always show` in a
veiled post's window there is no row: the post opens all the same, the
switch stays off, and the error snackbar carries the same words with
`Retry` (jakob 2026-12-21, O-V3; **drawn** on `ShowSensitiveConfirm`'s
`failed`).

## The reset and verify landings

Blessed with the audit-states round:

- `Set a new password` · `New password` · `Set the new password` — the
  reset link's destination (`ResetNew`): heading, field label,
  commitment; `Repeat password` under the field (*Field errors*).
- `Setting a new password signs out every device.` — the consequence, said where the act happens
  (auth.md: password reset revokes every session).
- `Go to the feed` — the app's verification landing (`VerifiedApp`),
  under the heading alone; the way on names its destination.
- `This link doesn't work anymore` — the dead verify link's heading
  (`VerifyExpired`), in `JoinInvalid`'s idiom.
- `It may have expired or already been used. If your account is still waiting on its email, the new link picks it
  back up.` — the two possibilities and the
  reassurance a reader who reads "expired" needs, kept to what is true:
  an account left unverified for seven days has been reaped (jakob
  2026-10-01, audit K3.3; blessed 2026-10-02).
- Signed out (audit K3.20), the dead link's way on reads `Sign in`, and
  `Resend the link` opens an `Email` field in place above the pair — the
  two existing words, so nothing new to bless; `Verified`'s `Back to
  CoGra` keeps its words and opens `SignIn`. `VerifiedApp`'s way on reads
  `Sign in` the same way (jakob 2026-10-05).
- **The dead deletion link** (`DeleteLinkExpired`; ER-G1, jakob
  2026-10-07, drawn 2026-10-09): the family's heading `This link doesn't
  work anymore` over `It may have been used already, or a newer request
  replaced it. If you still mean to delete your account, ask again from
  settings.` (*the body drafted 2026-10-09 — its wording jakob's at
  review*), no Resend, and the one way on session-dependent —
  `Back to settings` with a session, `Sign in` without. The body claims
  no expiry, because the deletion mail claims none.

## The entry funnel's round

The audit's K3 blockers, ruled by jakob 2026-10-01 and drawn in one lane;
every line below was blessed by jakob 2026-10-02, unless it says it is new
in the fix round.

**The verify card prints the address and says the reap once**
(`ApplicantFeed`). Its blessed body stays; under it `Sent to
noor@fieldmail.org` with the door `Wrong address?`, then the
consequence, once and as a consequence rather than a clock: `An account
left unverified for seven days is removed — joining again then starts
over.` *Reworded in the fix round 2026-10-02 (the reap is seven days, jakob:
a day is short enough for a mail outage on our side to cost accounts),
blessed (jakob 2026-10-02).*

**Wrong address?** (`ApplicantEmail`) keeps `ChangeEmail`'s heading,
fields and commitment (`Change your email`, `New email`, `Current
password`, `Change email`) and says the carve-out in its own paragraph:
`A fresh link goes there, and the one sent to noor@fieldmail.org
stops working.` Its snackbar: `Sent — the link is on its way to
noor@fieldnotes.org.`

**Sign in, too many tries** (`SignInLimited`): `Too many tries in a row.
Wait a moment, then try again.` No figure — the backoff grows and the
client is not told by how much — and no field accused.

**The security notice** (`FeedSecurityNotice`), a task card on the
landing: `We signed out every device` · `A sign-in this account had
already replaced was used again, which can mean someone else had a copy.
If your password might be known to anyone, change it.` · `Change
password` (blessed, the credential screen's commitment) · `Got it`
(blessed, the waiting card's). *We*, because the service did it; *a
sign-in*, never the token underneath it. When a lock the server can no
longer open is told on the same sign-in, its notice stands under this one
(*A lock that can no longer be opened*).

**An ask that can't be taken up** (`VouchAskUnusable`), in `JoinInvalid`'s
idiom, one pair per case:

- `@noor is already in`, the title alone — then `See @noor's profile` (jakob
  2026-10-02, F4: the member came to vouch, so they will want to look;
  *new 2026-10-02, blessed (jakob 2026-10-02)*).
- `@noor is waiting on someone else` · `Another member is deciding on
  their application right now. If it ends without them getting in, this
  same link works again.` — the back arrow alone; nobody has a public
  profile before they land.

**The ask link's readers who cannot vouch through it** each hear a
snackbar — the applicant and the asker where app-open lands for them, the
member on `Invites`, where the row already is (jakob 2026-10-02):

- `You can vouch once you're in.` — an applicant, in the applicant-foot
  family's voice (jakob 2026-10-02, **blessed**).
- `That's your own ask link — send it to someone who's already in.` —
  the asker.
- `@noor is already waiting in your invites.` — a member who already has
  them queued.

### The fix round's entry lines — 2026-10-02

Applications never run out of time and an invite link ignores sign-in
(jakob 2026-10-02), so no line here speaks of a lapsed application or of
a second invite for an account that exists. Each line is *new in the fix
round*; every one blessed (jakob 2026-10-02).

- `This invite link has expired.` — the one snackbar a dead invite link's
  arrival hears, over the unchanged landing (`Main`, or `FeedBare` for a
  link that resolves to nothing). jakob's ruling, as recommended.
- `It may have expired or already been used. Ask the person who invited
  you for a new link.` — `JoinInvalid`'s paragraph. It promises nothing
  about an account made earlier, since an unverified one is reaped after
  seven days; `Already have an account? Sign in` stands right below it.
  *Blessed (jakob 2026-10-02).*
- `This ask link doesn't work` — the heading of an ask link that resolves
  to nobody (`VouchAskInvalid`), in `JoinInvalid`'s idiom. jakob's ruling,
  as recommended.
- `Check that the whole link came through, or ask the person who sent it
  for it again.` — its paragraph: what the reader can check, and who can
  help, with no guess at why the link resolves to nobody. *Blessed (jakob 2026-10-02).*

### The collected rulings' entry lines — 2026-10-05

- `Mira Voss invited you` — `Join`'s heading (and `JoinErrors`'): the first
  screen says *invited*, never *vouched*, because no vouch exists until
  the inviter approves. *Blessed (jakob 2026-10-05).* The name is the
  inviter's whole display name, else the handle; the heading is running
  text, so it wraps and the name is never cut (jakob 2026-11-11, J1).
- The applicant's own profile once the application is closed
  (`ProfileApplicant`, the `application` chip at `closed`) takes the
  turned-down card's blessed words, the handle the approver's:
  `@mira closed your application` over its body, and the ask link
  labelled `Ask someone you know to vouch for you` with that card's
  caption. *Blessed (jakob 2026-10-05).*
- `Key made and backed up.` — the snackbar the ceremony's typed-back
  confirm answers with where the ceremony began (`RecoveryCode`), for
  the reason `KeyDecline`'s line exists: the task card leaves, and a
  silent close reads as nothing happened. *Blessed (jakob 2026-10-05).*
- `That code doesn't work for this account. You can make a new one in
  settings.` — the snackbar the code road answers with in its place when
  the ceremony finds that the account already runs on the key this device
  holds (an earlier try landed, its answer lost): the code just written
  down will never open anything, and a noted code that silently does not
  work is the worst case for a recovery code (*blessed (jakob 2026-12-04,
  question 34, "as rec")*; its place *blessed (jakob 2026-12-07, "as
  rec")*, drawn on `ApplicantWaiting`'s `ending` = `void-code`). The
  same snackbar answers when another tab replaced the account's key while
  the code road's steps ran; the decline road, where no code was written
  down, ends silently (jakob 2026-12-09).
- The key boards' platform noun is the `wording` chip `KeyElsewhere`
  and `Restore` already carry (`KeyCeremony`, `KeyConfirm`,
  `KeyDecline`, `YourKey`, `YourKeyAbsent`). The app renderings: the
  pledge `Everything you publish is signed with a key that is created in
  this app and stays in your hands — CoGra never holds it and can never
  reissue it.`; `YourKey`'s `This key signs everything you publish, and
  it lives only in this app.` and `Nothing here is sent anywhere — the
  key is read from this app and shown.`; `YourKeyAbsent`'s title,
  `KeyElsewhere`'s blessed `Your key isn't in this app`. *New 2026-10-05, blessed (jakob 2026-10-05).*
- `VerifyExpired`'s resend answers in `Reset`'s construction, never saying
  whether the account was still waiting: signed in, `If your account is
  still waiting on its email, a fresh link is on its way to
  noor@fieldmail.org.`; signed out, to the typed address, `If that address
  has an account still waiting on its email, a fresh link is on its way.`
  *New 2026-10-05, blessed (jakob 2026-10-05).*
- A spent or expired reset link (`ResetExpired`, `RESET_TOKEN_INVALID`)
  takes `VerifyExpired`'s blessed heading, `This link doesn't work
  anymore`, over `A reset link works once and expires after 15 minutes.`, with
  `Reset your password` (`Reset`'s own heading, naming where it goes)
  and `Sign in` (`VerifyExpired`'s signed-out way on). *The paragraph is
  new 2026-10-05, blessed (jakob 2026-10-05).*
- The applicant key card's app wording, behind the `wording` chip
  (`ApplicantFeed`): `Your application needs a key in this app before
  @mira can approve it.` *Blessed (jakob 2026-10-05).*
- `Resend the link` on the verify card answers in `Wrong address?`'s
  blessed sent shape, naming the address the card prints: `Sent — the
  link is on its way to noor@fieldmail.org.` (jakob 2026-10-05).
- `ApplicantKeyElsewhere` with no backup (the `backup` chip at `none`)
  drops `Restore the key` and reads `Your application's key was made on
  another device and has no backup, so it can't be brought here yet. Make
  a recovery code on that device and restore it here, or make a new key —
  until you're approved, a new one costs nothing.` *New 2026-10-05,
  blessed (jakob 2026-10-05).*
- `A password is at most 128 characters.` — `Join`'s and `ResetNew`'s
  password field past auth.md's cap (*Faults by code*,
  `WEAK_PASSWORD`). *Blessed (jakob 2026-10-05).*

### The landing card and the entry screens' carried-over lines — 2026-10-06

**The landing card** (`ApplicantLanding`): its title is `Approved — your
registration is landing` (*blessed (jakob 2026-10-06)*), the title alone
with the key here; the `keyAt` chip's other body is under *The key's
lifecycle*.

Every other line here is **carried over — blessed by use (jakob
2026-10-06)**, recorded so the registry is whole:

- **Sign in** (`SignIn`, `SignInError`, `SignInExpired`, `SignInLimited`)
  — heading `Sign in to CoGra`, no lead (the expired state puts its own
  line there), and the
  link stack `Forgot password?` · `New here? Enter your invite` above
  the two already recorded.
- **The invite door** (`InviteEntry`, `InviteEntryError`) — heading
  `Enter your invite`, lead `CoGra is invite-only.`, the field `Invite link` (`JoinInvalid` too), and
  `Continue`.
- **Join's lead** (`Join`, `JoinErrors`) — `CoGra is invite-only — a
  member vouches for you, and @mira's approval brings you in.`
- **The reset** (`Reset`) — `Resetting the password signs out every device.`;
  sent, `If that email has an account, a reset link is on its way. The
  link works once and expires after 15 minutes.`; and on both reset
  screens (`ResetNew` too), `This restores your sign-in only. Your key
  stays wherever it is — restoring the key is its own step, with your
  recovery code.`
- **The verified landing** (`Verified`, `VerifiedApp`) — heading `Email
  verified`; on the web, `You can go back to the app — it already knows.`
- **The guest's gate** (`GuestGate`) — the dialog `Join the conversation`
  · `Posting and profiles need an account.` · `Keep browsing` · `Sign in
  or join` (the last also the guest band's door, `Main`, `FeedBare`).
- **The borrowed view's bands** — a guest's `Browsing from @mira's view —
  join to build your own.` (`Main`, `GuestGate`; `FeedBare` names its own
  view's handle), an applicant's `Browsing from @mira's view.` (`ApplicantFeed`, `ApplicantWaiting`,
  `ApplicantLanding`, `ApplicantKeyElsewhere`).
- **The applicant's task cards** (`ApplicantFeed`) — `Verify your email`,
  its title alone over the address and `Resend the link`; `Create your key` over `Your application needs a key on this
  browser before @mira can approve it.` (the app's rendering above), with
  `Create my key`. A key on this device that has not reached the
  application (the `keyCard` chip's `attach`): `Attach your key` over
  `Your key is on this browser. It hasn't reached your application yet.`
  (the app: `Your key is in this app. It hasn't reached your application
  yet.`), and the house line `That didn't go through.` with `Retry` in
  `Create my key`'s place (*new 2026-11-23, blessed (jakob 2026-11-23:
  "Attach i guess and body is fine")*).
- **The waiting card** (`ApplicantWaiting`) — under `All set — waiting on
  @mira`, `Their approval brings you in.`; its ask link labelled `Your ask link`, captioned `It does not
  expire.` (jakob 2026-10-07, item 58). On the applicant's own profile
  (`ProfileApplicant`) the caption goes on in the second person: `It does
  not expire. Anyone who holds your ask can let you in — the first vouch
  lands it.` (*the twin drafted 2026-10-09, item 91 — its wording jakob's
  at review; the third-person form, blessed with item 58, stays wherever
  another reader meets the fact*).

- **The approval that fell through** (`ApplicantFellThrough`, jakob
  2026-10-07, ruling 60) — the landing card flipped back to waiting, naming
  nobody: `The approval didn't land` over `You're waiting again — anyone
  who's already in can vouch you in, and the first vouch lands it.`, with
  `ApplicantRejected`'s ask-link block (`Ask someone you know to vouch for
  you` and its caption) and `Got it` (*new 2026-10-07, the title and the
  body drafted — their wording jakob's at review*).

- **The registration's two legal lines** (`Join`, `JoinErrors`; jakob
  2026-10-09, ruling 76) — the accept sentence `By creating your account
  you accept the Terms.` directly above `Create account`, `Terms` a door
  and no checkbox (**blessed**); and the Privacy Policy as its own linked
  notice at the form's foot, never inside the accept sentence: `How CoGra
  handles your data: the Privacy Policy.` (*new 2026-10-09, the notice
  drafted — its wording jakob's at review*).

- **Everything is public, said before the account exists** (`Join`,
  `JoinErrors`; jakob 2026-12-04, J1) — `Everything you put on CoGra is
  public, to everyone.` directly above the accept sentence, under the
  failure line when one stands (jakob 2026-12-21, O-J1), in the legal
  lines' quiet face (**blessed**).

## The landing

Drawn on `Landing` and `LandingWide` (jakob 2026-12-21). Every sentence
on it is carried from where it already stands, save the install words.

| Where | Words | Status |
|---|---|---|
| the wordmark | `cogra` | carried (the wordmark) |
| the title | `Your feed follows your own steps` | carried (the onboarding's first card) |
| the lead | `CoGra is a place to read and write in public, where what reaches you is decided by the people and the things you have pointed at — never by a system guessing what will keep you here.` | carried (About, `What this is`) |
| the doors | `Sign in` · `Enter your invite` · `Just looking? Browse the feed →` | carried (`SignIn`, `InviteEntry`) |
| the install block's title | `Add CoGra to your home screen` | carried (Settings' install row) |
| the wide window's line | `Open cogra.me on your phone.` | *blessed (jakob 2026-12-21, N1)* |
| the labels | `iPhone` · `Android` | *blessed (jakob 2026-12-21, N1)* |
| the iPhone steps | `In Safari, tap ⋯, then Share.` · `Scroll down and tap Add to Home Screen.` · `Turn on Open as Web App, then tap Add.` | *blessed (jakob 2026-12-21, N1)* |
| the download | `On Android? Download the app (APK)` | carried (`SignIn`) |
| the Chrome line | `Or in Chrome: tap ⋮, then Install and create shortcut, then Install.` | *blessed (jakob 2026-12-21, N1)*; Chrome's menu label changes across versions, so it is checked before launch (backlog item 412) |
| the four stops | `Your opinions have a shape`, `Everything here is public`, `Nothing is lost`, `Someone brings you in`, each with its onboarding card's body; the third carries the public card's body of 2026-12-04 (J1); the fourth carries About's sentence on getting in | carried (onboarding, About) |
| the foot | `CoGra is invite-only.` · `About CoGra` | carried (`InviteEntry`, `About`) |

**The device decides the order** (jakob 2026-12-21, N2, N3, L10): an
iPhone reads its three steps first and the download as one quiet line
under them; an Android phone reads the download first, then the Chrome
line, and no iPhone steps; a visitor whose device is not known reads both,
each under its label.

## The settings page

Drawn on `Settings`, `SettingsBackup` and `YourKey`, blessed with the
settings round. Where the two apps had drifted, one line is chosen here
and both take it.

**Group headings** — short noun phrases, sentence case, naming what a
reader came for rather than what the system calls it: `Theme` ·
`Giving an opinion` · `Writing` · `Reading` · `Sensitive content` ·
`Key backup` · `Clearing data` · `Sessions` · `Credentials`. The sign-out group carries no heading; it is the end of
the page, not a subject. `Writing` is the settled title — Android said
Writing, web said Signing, and the setting is about what a submit does,
not about the key.

**A row's second line is status, not description.** `Last created
12.08.2026` · `Last used 2d` · `This browser` · `Changed 21d`. Every
age on the page speaks the one ladder above — a settings row is not a
place the product changes vocabulary. A switch is the exception to
"status, not description", because its label alone cannot say what
turning it on does.

**Theme**: `Light` · `Dark` · `Auto`, no footnote: Auto following the
system theme is a platform convention (jakob 2026-11-12).

**Giving an opinion** keeps the shipped readings — `The pad`, `Sliders`,
`Typed values`, no hints — over a footnote read once for the group:
`Press and hold instead, and a small positive one is signed on the
spot.` The pad's and the sliders' background stands behind the
heading's "?" (*The "?" dialogs*, jakob 2026-11-12).

**The Writing group's footnote** carries the license's one fact
(jakob 2026-12-04): `A post's license is settled
when it is first signed and never changes.`

**The default license** row reads `Default license`, and its value is
the current default in the words the license block already uses —
`Public domain`. It opens the sheet the seal opens.

**Reading**: `What your feed shows` — the filter sheet's own accessible
name and the purpose the trigger's name ends on, so the row and the
trigger cannot say different things — with the default read back
through the trigger's own words (`Posts`). The group's scope stands
behind the heading's "?" (*The "?" dialogs*, jakob 2026-11-12).

**Sensitive content**: one switch, `Always unveil sensitive content`
(jakob's own wording, 2026-10-09 — never a sheet, never a pair of
rows), off by default, no second line on or off and no footnote (jakob
2026-11-12: the switch says it).

**Where a setting lives is said only when it is this device** (jakob
2026-11-12: "people are used that their settings are per account (and
follow them to all devices) … for per device infos it might be necesarry
to state so"). A setting that follows the account says nothing about it;
one that stays on this device says so where it is set — Reading's
`Both choices stay on this device.` is that line.

**Key backup**: `Recovery code` and `Your key` are rows, not verbs — and,
only while kept picks wait unsigned with the key here, `3 kept picks
waiting` (*The key's lifecycle*, below; blessed (jakob 2026-10-02)). The
shipped *Create a new recovery code* and *Show my key* were controls
standing where a name belongs; the act keeps its words on the screen it
happens on. The group's footnote: `Your key signs everything you publish
and lives only in this browser. Your recovery code is the only way back.`
— in the app `Your key signs everything you publish and lives only in
this app. Your recovery code is the only way back.`, and with no code
yet `Until you make a recovery code, it can't be brought back.` in the
second sentence's place (*the app's lines blessed (jakob
2026-10-07)*).

**Clearing data** (jakob 2026-10-13, seams 164 and 166) says what
clearing the stored data erases, and what comes back, under a heading
one string serves on both platforms. The key leads and the account is
named, because a reader who misses it loses the account for good
(jakob: "Even more emphasis on KEY"). In the browser: `Clear CoGra's data here and the key is erased
with it — without your recovery code, your account is gone for good.
Your draft, any kept picks and the choices kept on this device go too, and you're signed out.`
— in the app: `Clear the app's data,
or uninstall it without keeping the data, and the key is erased with
it — without your recovery code, your account is gone for good. Your
draft, any kept picks and the choices kept on this device go too, and you're signed out.` With
no code yet the first sentence reads `Clear CoGra's data here and
the key is erased with it — your account is gone for good.` (`Clear the app's data, or
uninstall it without keeping the data, and the key is erased with it —
your account is gone for good.`). The seen list is a copy of the
server's and returns on sign-in, so the words never name it among what goes;
`the choices kept on this device` echoes Theme's and Reading's own
phrase. (*New 2026-10-13, drafted — wording jakob's at review.*)

**The wipe** is the group's last row, `Erase everything from this
browser` — `Erase everything from this app` in the app — an action row
as quiet as `Sign out` (jakob 2026-10-13: "the wipe everything from this
device… with warnings"). It raises `EraseConfirm`: the title repeats
the row as a question, `Erase everything from this browser?` (`…from
this app?`). With no code the body reads `This browser holds the only
copy of your key, and it has no recovery code. Erase everything and
your account is gone for good — no one, including CoGra, can bring it
back. Your draft, any kept picks and the choices kept on this device go
too, and you're signed out.` (`This app holds…` in the app), and the
answers are `Make a recovery code`, filled and leading, and `Erase
everything and sign out`. With a code made the body reads `Your key is
erased with everything else, and only your recovery code can bring it
back — without the code, your account is gone for good. Your draft, any
kept picks and the choices kept on this device go too, and you're signed out.`, and the
answers are `Erase everything and sign out` and `Cancel`, the safe one
filled. `Erase everything and sign out` is `Erase them and sign out`'s
construction for the whole device. (*New 2026-10-13, drafted — wording
jakob's at review.*)

**The install row** (jakob 2026-11-11, seam 285) leads the Clearing data
group in a browser that can install the web app and is not running it
installed: `Add CoGra to your home screen`, one line and a chevron. Where
the browser asks by itself (Android Chrome) the tap raises its own prompt;
where it installs only by hand (iOS Safari) the tap raises the help
dialog's shape, titled by the row, with one paragraph of the landing's
three iPhone steps: `In Safari, tap ⋯, then Share. Scroll down and tap Add
to Home Screen. Turn on Open as Web App, then tap Add.` and `Close`
(`SettingsInstallHelp`). The android app never shows the row. (*New
2026-11-11, round 39, blessed (jakob 2026-11-11, I1); its group stays
Clearing data (I2); the paragraph's three steps blessed (jakob
2026-12-21, N1 and N8; one paragraph, L14).*)

**Sessions** keeps `Revoke` and `Sign out everywhere else` and carries no
footnote: a signed-out device is refused at its next request (jakob
2026-12-22). The
current session's status is the platform noun — `This browser` on web,
`This phone` in the app — replacing Android's shipped *(this device)*.
`Revoke` answers `Signed out of Pixel 8.`, naming the session's device,
and `Sign out everywhere else` answers `Signed out everywhere else.`
(*new 2026-10-05, blessed (jakob 2026-10-05)*).

**Credentials**: `Password`, `Handle`, `Email`, each showing where it
stands, no footnote: the password form says the sign-out where the act is
(jakob 2026-11-12).

**About** — the support stack (jakob, 2026-10-01; every line here
blessed the same day). Three
rows join the group after `About CoGra`
and before `Privacy Policy` and `Terms`, each one string for app and web:

- `What's new`, its value the version running here (`0.1.2`). It opens
  the release chronicle, titled by the row: each release's dateline
  reads `Version 0.1.2 · installed · 30.09.2026` for the running one and
  `Version 0.1.1 · 28.09.2026` for the rest, with no footnote — the
  datelines show the order (jakob 2026-11-12). Each release's card ends in `See it on GitHub`,
  named `See version 0.1.2 on GitHub` for a listener — the patch notes'
  only door to the deeper level, that release's public page (jakob
  2026-10-02, blessed); the newest release's card in the behind state
  carries its own. A release's notes are written when it ships, never
  here. *`installed` blessed (jakob 2026-10-02),
  2026-10-02.*
- **A running version behind the newest** (jakob 2026-10-01). Atop the
  chronicle, one quiet line: `A newer version exists.` ending in `Update
  now`, named `Update to version 0.1.3` for a listener; the newer release
  heads the list as `Version 0.1.3 · newest · 02.10.2026`, and the
  running one reads `installed` — never `current`, which a version
  behind the newest is not (`WhatsNewBehind`). And once per release, on
  a cold app open, one snackbar on the feed's arrival: `A newer version
  of CoGra is out.` with `Update now` as its action; a device-local seen
  flag per release means each release says it exactly once, and letting
  it pass costs nothing (`FeedNewerVersion`). **`Update now` leads to the
  download, never to the code** (jakob 2026-10-02) — the code is the
  release cards' door: in the app it opens
  CoGra's Play Store listing, on the web it reloads the page into the new
  version — one string, no platform noun. *`Update now`, `Update to
  version 0.1.3`, `installed` and `newest` blessed (jakob 2026-10-02),
  2026-10-02.*
- `Report a problem` opens the report: the heading `Report a problem`;
  `Sending opens your email with
  everything below filled in — nothing goes until you send it there.`;
  the field `What happened`; then the four facts that travel with the
  words, as a read-back list — `To` · the address, `Version`, `Running
  on`, `Time` — and under them `That's all that goes with your words —
  no account, no key, nothing you've posted.` The commitment is `Send by email`,
  because the press opens the reader's mail and sends nothing itself.
  It is live from an empty field (`ReportProblemEmpty`; jakob
  2026-10-05): the press only prefills a draft in the reader's own mail,
  which is no commit for the disabled-until-filled law to gate. `Time`
  reads the moment of the press. Leaving with Back keeps the words, and so
  does the handoff, until the reader clears them. The `To` row always ends
  in the copy glyph, named `Copy the address` (the copy control's own
  name; jakob 2026-11-30, 28d), so the address reaches whatever mail the
  reader uses: a copy answers `Copied`, or Android's own clip
  confirmation alone (*A copy on Android*). A copy the browser refuses
  shows no `Copied` and nothing else: the address stays selectable text,
  with no line and no `Retry`, which could not cure it (jakob 2026-12-03,
  question 12).
- `Contact`, its value the address it writes to — a plain mail door,
  kept apart from the report so reports stay structured.

Both write to `contact@cogra.me` (jakob 2026-12-21, O-M4): a problem
report is support's matter; `reports@` is for reports about content and
people.

*Carried over — blessed by use (jakob 2026-10-06):* the About group opens
on `Watch the intro again`, which re-opens the intro (*The intro*,
below), and a session whose device gave no name reads `Unnamed device`
(`Settings`).

**Sign out** carries the login form's own line verbatim —
`Don't remember this account on this device` — with what it decides
underneath: `Your key, your draft, any kept picks and what you've seen
are cleared from this browser when you sign out.`; in the app, `Your
key, your draft, any kept picks and what you've seen are cleared from
this app when you sign out.` (*blessed (jakob 2026-10-05 / 2026-10-07);
the seen record named since sign-out clears it (PR-69), the drawn line
taken, jakob 2026-11-12*). The three app lines
say `this app`, never `this phone`, since the app runs on tablets and
emulators too; Sessions' `This phone` stays its own case.

**A new recovery code** (`SettingsBackup`): the heading, then
`A new code replaces the old backup. Your current code was made on 12.08.2026.`,
the field `Current recovery code`, the commitment `Create a new recovery
code`, and last: `The new code is shown once and never stored. Have
somewhere to write it down before you go on — the old code keeps working
until the new one is confirmed.` A refused current code wears Restore's
line, `That code doesn't check out.`, a code of the wrong length
`RestoreLength`'s, `A recovery code is 26 characters.` (jakob
2026-10-05), and under the field a browser that
lost its code is told where to go instead of retrying forever: `Lost it?
This browser can't make a new code without the current one. If the
Android app holds your key, make the new code there.`

**Your key** (`YourKey`) keeps web's body verbatim, and names the
formats exactly, which is §7's stated exception: `Your actor key` ·
`PEM (PKCS#8)` · `Raw hex — Ed25519 private key`. Each block's copy
control is named for what it copies — `Copy the PEM block`, `Copy the
raw hex` — because two controls reading "Copy" a thumb apart tell a
listener the verb and not the object. Under them:
`Nothing here is sent anywhere — the key is read from this browser and
shown.` A copy the browser refuses is silent: no `Copied`, no line and no
`Retry`; the key stays on screen to copy by hand (jakob 2026-12-04,
question 7: "if they notice that it failed they will just manually copy").
The recovery code's refused copy keeps its own line (`RecoveryCode`'s
`copy-failed`).

## The settings subpages

The six the round's review added. A sheet opened from settings is titled
by the row that opened it, so each heading below is a row's own words.

**The default license** (`SettingsLicense`) is titled `Default license`
and says what a default does, which the seal's sheet cannot: `A post's terms settle when it is first signed, so
changing this never reaches one you have already published.` The reading under the axes is the pair's name,
`Public domain`, as on the seal's row.

**What your feed shows** (`SettingsReading`) is titled with the row and
the filter's accessible name, and carries no note under the title
(jakob 2026-11-12: what a default is needs no line). The sections and hints are the feed's own, and so is the
foot: `Reset` in its corner and `Done`, the word both of the page's
sheets use, at its end. Here `Reset` brings back CoGra's own default —
the one place a reader gets back to it; on a feed's sheet the same word
brings back the reader's default (readme §13, *The filter-and-olive
round*).

**Every filter sheet's foot** — the feed's, search's and the settings
sheet's — is `Reset` and `Done`, nothing else: no read-back of the staged
filter, because a reading that holds two changes cannot hold six
(jakob 2026-10-02). `Reset` is plain (jakob, N3); what it restores is
the reader's default, the app's until they set their own in Settings.
*The foot's `Reset` at its new seat blessed (jakob 2026-10-02).*

**Change your password** (`ChangePassword`) opens with the row's
footnote said where the act is, plus the half it could not say there:
`Changing your password signs out every other device. This one stays
signed in.` `ResetNew`'s *every device* is not a drift — a reset
revokes the session doing it and a change does not, and the two lines
exist to keep that difference visible. Fields `Current password`,
`New password` with `At least 12 characters.` and `Repeat password`
(*Field errors*), the commitment `Change
password`. A wrong current password reads `That password isn't right.` under its
field — on `ChangeEmail` and `ApplicantEmail` too, which ask for it the
same way, drawn once on `ChangeEmail`'s `fault` chip — and a
change that lands answers `Password changed — other devices are signed
out.` over settings (*new 2026-10-05, blessed (jakob 2026-10-05)*).

**Change your handle** (`ChangeHandle`) carries no body under its title
(jakob 2026-11-12). The field is `New handle` with the rules where they are typed:
`3 to 30 characters: letters, numbers and underscore. Handles are always
lowercase.` — the fold is said because a reader who types capitals will
otherwise think the field ate them. The commitment is `Change handle`;
the cost is said once, unsoftened, where it is read at the press (jakob
2026-11-11, C4). The press asks first (jakob 2026-10-05, §11's think-twice list;
`ChangeHandleConfirm`): `Change your handle to @solferreira?` over
`Links to @sol stop working the moment it changes, and anyone can claim
@sol afterwards.`, with `Keep it` filled and `Change it` the quiet answer
(*new 2026-10-05, blessed (jakob 2026-10-05)* — the title, the body and
`Change it`; `Keep it` is the think-twice dialogs' own). A change that lands
answers `Your handle is now @solferreira.` (*new 2026-10-05, blessed
(jakob 2026-10-05)*).

**Change your email** (`ChangeEmail`) carries no body under its title
(jakob 2026-11-12). Fields `New email` and
`Current password`, the commitment `Change email`, and what happens
next, with the address named rather than described: `A code goes to
sol@solferreira.art and a link to the new address. Your email is
unchanged until both have been answered.`

**Confirm the change** (`ChangeEmailConfirm`) replaces a shipped line
that is not true. Both apps say *Check both inboxes — either message's
code confirms the change*, which reads as one message being enough;
`auth.md` and `api-spec.md` say the change applies only once both sides
have landed, and that the two sides are not the same errand. The board
draws the pair, captioned `Both have to land`, each side its address and its
state — `Code` / `sol@solferreira.art — still waiting` and `Link` /
`sol@ferreira.studio — still waiting`. `Still waiting` is the resting
state said the way `Still settling` says its own: what has not happened
yet, plainly, with no apology and no progress theatre. The field keeps
its shipped name, `Confirmation code`, with `From the message to
sol@solferreira.art.` under it so the reader knows which message to
open. The commitment is `Confirm the code`, which is what pressing it
does — *Confirm email change* is what a reader would have believed it
did, and a control says what will happen. Last: `Until both sides land
your account keeps the address it has, and a reset still goes there.`

**The change in flight, and its ends** (jakob 2026-10-01, audit K3.21;
*new 2026-10-01, blessed (jakob 2026-10-02)*, save the reused lines):

- A landed side's row reads `sol@solferreira.art — confirmed`, the
  counterpart of `— still waiting`.
- `Resend`, on the pair it re-sends; its snackbar `Sent again — check
  both inboxes.` And last on the page, `Cancel the change`, with
  `Change canceled — your email stays sol@solferreira.art.` over
  settings.
- With one side landed, `Resend` mails only the side still owed, and its
  snackbar names that inbox: `Sent again — the code is on its way to
  sol@solferreira.art.` or `Sent again — the link is on its way to
  sol@ferreira.studio.` (*new 2026-10-06, blessed (jakob 2026-10-06)*).
- A wrong code takes `Restore`'s field line, `That code doesn't check
  out.` (blessed).
- A code disabled after too many wrong tries, on the field in the
  wrong-code line's place until a fresh one is sent: `Too many tries —
  for safety we have disabled your current code. Resend sends a fresh
  one.` (*new 2026-10-06, blessed (jakob 2026-10-06)*).
- A reached mail limit answers the request and `Resend` with
  `RATE_LIMITED`'s line in place (*Faults by code*), above the
  commitment; nothing is sent (jakob 2026-10-06).
- `Cancel the change` answers in the same place, above the commitment,
  never by snackbar, and the change still stands: offline `You're offline. Check
  your connection and try again.` (jakob 2026-12-15; jakob 2026-12-28, answers
  142, O); refused by the limit, `RATE_LIMITED`'s line; refused with any other
  answer, `That didn't go through. Try again.`, the house form (jakob 2026-12-16, points 8 and 22; *copy-only*).
- With the code confirmed and the link still owed, one quiet line under
  the pair says where the errand went: `Done on this side — now open the
  link at sol@ferreira.studio.` (*new 2026-10-12, ruled (jakob
  2026-10-12)*).
- The change that lands answers `Email changed to sol@ferreira.studio.`
  over settings (*new 2026-10-05, blessed (jakob 2026-10-05)*) — the
  confirm press's answer only; a return that finds the change applied
  shows no snackbar, the Email row's new address saying it.
- The change past its window, as the fault line above the commitment:
  `This change ran out before both sides landed. Your email stays as it
  is — start again from settings.`
- The new address taken meanwhile (`EMAIL_IN_USE`, which keeps
  answering until the window closes): `That address now belongs to
  another account. Your email stays as it is — if the address frees up
  before the change runs out, confirming again applies it.`
- The settings row while a side is owed: its value the address the
  account still has, its status `Change pending`
  (`SettingsEmailPending`).

**The new address's link, opened** (`ChangeEmailLinked`, `Verified`'s
idiom), first side: `New address confirmed` · `One side left: the code
we sent to sol@solferreira.art. Your email moves once it's typed in.` ·
`Enter the code`; last side: `Email changed` · `You sign in with sol@ferreira.studio from now on.` · `Back to
settings`. Past the window it takes `VerifyExpired`'s heading, `This
link doesn't work anymore` (blessed), with `The change it belonged to
ran out before both sides landed. Your email is still
sol@solferreira.art.` and `Back to settings`. A link that outlived its
change keeps that heading and way on: after `Cancel the change`, `The
change it belonged to was canceled. Your email is still
sol@solferreira.art.`; opened again after the change applied, `The
change it belonged to already happened. Your email is now
sol@ferreira.studio.` (*new 2026-10-06, blessed (jakob 2026-10-06)*).
With the address taken,
`That address is taken now` over the `EMAIL_IN_USE` line above, and
`Back to settings`. An applicant's fresh link (`ApplicantEmail`) answers
a taken address on its landing under the same heading (jakob
2026-10-05) with `That address now belongs to another account. Your
email stays as it is.` (*a draft of 2026-10-07*) and `VerifyExpired`'s
way on, `Go to the feed` with a session and `Sign in` without (jakob
2026-10-07). Signed
out (`ChangeEmailLinkedSignedOut`): `Sign in to finish the change` ·
`This link confirms sol@ferreira.studio as your new address.` · `Sign in`. A link whose change ran out, was
canceled or already applied, or one the app does not know, opened signed
out: one address-free landing (jakob 2026-10-07, ruling 38) —
`VerifyExpired`'s heading, `This link doesn't work anymore` (blessed), over
`The change it belonged to may have run out, been canceled or already happened.` and `Sign in` (*new
2026-10-07, the body drafted — its wording jakob's at review*). Signed IN,
a token the app does not know lands in the same family (jakob 2026-10-09,
item 98): the dead-link heading over `It isn't a link CoGra knows — it
may be mistyped, or from a change long gone. Your email stays as it is.`
and `Back to settings` (*new 2026-10-09, the body drafted — its wording
jakob's at review*). Opened under a different account,
the link's side does not apply and the landing says so: `This link isn't
for this account` · `It confirms a new address for another account, so
nothing changed here. Open it signed in as that account to finish the
change.` · `Back to settings` (*new 2026-10-05, blessed (jakob 2026-10-05)*).

## The key's lifecycle

The key-loss round's lines (2026-09-30): the ceremony's exits, the
backup made late or replaced, the key revealed, restored, or absent
with no backup to restore from.

**A browser that can't hold a key** (`KeyCeremonyUnsupported`) is told
so in the key-absent notice's voice, never a fault's: `This browser
can't hold a key` / `Open CoGra in a current Chrome, Firefox or Safari,
or in the Android app.` — and the app is a door, the login landing's own
link in its own words: `On Android? Download the app (APK)`.

**Declining the backup** says what it made, because the task card the
reader came from leaves the feed with it:
`Key made — no backup yet. You can make a code in settings.` Where the
key this device holds already has a backup, the decline says the
ceremony's own end instead, `Key made and backed up.` (*blessed (jakob
2026-12-07, point 4 (c))*).

**The code screen** answers Android's Back with the way out rather than
swallowing it: `Type the code back to finish`. A copy that worked says
`Code copied` in the browser — the line the refused copy already
speaks in; Android's own clip confirmation answers there. A code made
or replaced from settings returns to settings with
`Your key is backed up with the new code.`

**The backup made late** (`SettingsBackupNone`): the Recovery code row
reads `Not made yet`, and the Key backup footnote stops promising a way
back — `Your key signs everything you publish and lives only in this
browser. Until you make a recovery code, it can't be brought back.` The
screen is `Make a recovery code`, with KeyDecline's consequence word for
word, the ceremony's `Create my recovery code`, and last: `The code is
shown once and never stored. Have somewhere to write it down before you
go on.` Where this device holds no key and the account has no backup, the
no-backup notice (below) stands over the heading alone, with no
consequence, no button and no note; where the key is gone for good the
standing card's title and sentences stand with no heading under them
(jakob 2026-12-28, answers 142, D; **drawn** as `SettingsBackupNone`'s
`keyIs`).

**The key elsewhere, with no backup** (`KeyElsewhereNoBackup`): restore
cannot work, so the card does not offer it, and says how the key can
come instead — `This account has no backup, so the key can't be brought
here yet. Make a recovery code on the device that holds it, then restore
it here. Until then, anything you sign waits as pending.` Every
key-absent notice takes that sentence in place of its restore line for
this reader. Where nothing can wait, at a reply's two notices, a post's and
a comment's edit and the profile's and the picture's seals, it ends after
`then restore it here.` (jakob 2026-12-28, answers 142, E).

**The applicant's key elsewhere** (`ApplicantKeyElsewhere`): `Your
application's key was made on another device. Restore it here with your
recovery code, or make a new key — until you're approved, a new one
costs nothing.` — `Restore the key` · `Make a new key`.

**The landing card with the key elsewhere** (`ApplicantLanding`, the
`keyAt` chip) admits both doors: `Your key was made on another device —
open CoGra there, or restore the key to land here.` — `Restore the key`
under it (jakob 2026-10-02, **blessed**).

**A reply with the key elsewhere** keeps no draft, so its two notices
say what is left (the reply pack, 2026-09-30). At the door, before a
word is written (`ReplyKeyAbsent`): `A reply can't wait as pending —
restore the key before you write.` with `Not now` under it. At the
seal, when the key left mid-write (`ReplySealKeyAbsent`): `A reply
can't wait as pending — restore the key to sign this one.` with
`Discard the reply` under it. *Blessed, jakob 2026-10-01.*

**A pick kept pending** wears `Waiting for your key` in its card's
row-line slot under the action row, a post's or a comment's, the face level
with the other actions (*jakob 2026-12-07, points 2 (a) and 5 (a)*); where
another act on the same card did not go through (a save, an unsave, a
hide), its row line stands under the marker in the same slot, both true at
once, and one act never shows a failure line and a wait together (*jakob
2026-12-07, point 8*), in `PendingMarker`'s quiet type — never `Still settling`, which
means signed and not yet ordered. Once the key is back and the review
waits unsigned, the same line reads `Waiting for your review`, spoken in
the anchor's name as `waiting for your review` (jakob 2026-10-02, kept
picks 1; *new 2026-10-02, blessed (jakob 2026-10-02)*).

**The kept picks' review** (`KeptPicksReview`, `KeptPicksSeal`; jakob's
rulings B1-B3, 2026-10-01). Every line here is *new 2026-10-01, blessed (jakob 2026-10-02)*:

- The review's title, `Kept picks`, and its one line: `These waited on
  this device for your key, and nothing is signed yet. Remove any you no
  longer mean — the rest sign together.` Each row's kind reads `Post` or
  `Person`, the staged citations' words — `Comment` and `Tag` the same
  family's other two (seam 248); its × keeps `StagedReference`'s
  `Remove <name>`.
- The commit, `Sign them` (the ruling's own words).
- The last pick dropped: the snackbar `Nothing left to sign.` (a draft,
  per the ruling).
- The seal keeps the standard seal's words — `What you sign`,
  `3 things, signed together` — and
  adds its own: each row's label `Opinion`, the X's name `Leave — your
  picks are kept`, and the commit `Sign the picks` (`Signing the
  picks…` in flight). The commit names the batch by the review's own
  word, because the batch can hold a feeling beside the opinions (seam
  248; *new 2026-10-29, blessed (jakob 2026-11-10)*).
- Signed: the settled snackbar in its batch form, `Signed 4 things, still
  settling.` — the signed-opinion snackbar's own opening, without a
  `Current opinion`, since a batch holds more than one target.
- The settings row, last in `Key backup`: `4 kept picks waiting` (`1 kept
  pick waiting` in the singular). No status line.

The kept-picks rulings (jakob 2026-10-02) add these, each *new
2026-10-02, blessed (jakob 2026-10-02)*:

- A dropped row is spoken in the pickers' status idiom: `Removed — 3
  picks left.` (`Removed — 1 pick left.` in the singular).
- A row whose target was removed or redacted wears the target's removal
  mark in the name's place — `Removed by its author`, `Removed under the
  platform's rules`, `Deleted account` — and its × is named `Remove this
  pick: Post, Removed by its author`.
- A row whose pick would net its bundle to nothing says so under its
  kind in the family's landing words: `This takes you back to zero.` (a
  person or a post), `This leaves you with no opinion towards it.` (a
  topic).
- The write rule at this scale: the fact ends `Nothing was signed — your picks are still kept.`, and the way out reads `Not now`.
- **A target with nothing to be named by is named by its kind** (seam
  248; *new 2026-10-29, blessed (jakob 2026-11-10)*): `A post`, `A comment`, `A person` — the row's name where the
  target's read got no answer, the review's and the seal's alike, and
  `A comment` for a comment with no words of its own. The row still
  signs, because the pick is real; a topic needs no read, its `#name`
  being its own. A removed target is not one of these: it wears its
  removal mark.
- **One record, two words, by what each surface names.** A kept feeling
  reads `Tag` on the review and `Feeling` on the seal, and the two
  agree: the review's second line names what the pick is ON — the
  target's kind, beside `Post` and `Person` — and the seal's row label
  names what is SIGNED — the record's family, beside `Opinion` (seam
  248). *Topic* there is the held-position word of *Your tags*.
- A kept approval beside the picks (jakob 2026-10-05, the B round's 7,
  amended): the review and its seal each carry one quiet line, `An approval waits in your invites.`, ending in the
  door `Open Invites` (*jakob's own words, blessed (jakob 2026-10-05)*),
  so signing the picks never reads as the approval done too — the line
  is a call to act, because nothing signs the approval but the reader.

The kept picks drawn (jakob 2026-10-02, the fix-fix round; *blessed
2026-10-02*) reuse those words and add none: the seal's acts card reads a
removed target by its removal mark where the name stood, `Removed by its
author`, and the anchor's `Waiting for your review` stands on the everyday
feed once the key is back (`PadPendingReview`).

**A restore that worked** says where the key is now, in the platform
noun: `Your key is on this browser now.` · `Your key is in this app now.`

**Your key, with the key elsewhere** (`YourKeyAbsent`) keeps `YourKey`'s
paragraph with one clause changed, so it does not contradict the notice
above it: `This key signs everything you publish, and it lives only on
the device it was made on.`

**The key behind its gate** (`YourKeyGate`, a browser whose seed is
sealed): `On this browser your key is sealed inside its backup.` — the field `Current
recovery code`, the commitment `Show my key`, a refused code in
Restore's line and a code of the wrong length in `RestoreLength`'s, `A
recovery code is 26 characters.` (jakob 2026-10-05). Either copy on `YourKey` answers with the snackbar
`Copied`. A reveal that finds nothing to show says why: `This browser no
longer holds your key.` where this browser holds no seed, and `There's no
backup on the server to open.` where the account has no backup there
(*blessed (jakob 2026-12-23, M14)*). The key step on the deletion pages and
the sign-out dialog, and on the frozen screen, reads the first line for a
key that cannot be read, under its lead, and draws nothing where the
browser's storage cannot be read (jakob 2026-12-23, M12; answers 137, 3).
The second stands inside the step between the field and `Show my key`, the
field keeping what was typed (jakob 2026-12-23, answers 137, 2).

**Restore's lines above `Restore the key`** (`Restore`): `There's no
backup on the server to open.` where the account has no backup there, and
`Too many tries. Wait a little, then try again.` past the restore's rate
limit, with no `Retry`, the field keeping what was typed (**drawn** on
`Restore`'s `fault`). With `Don't remember this account on this device`
ticked the device lock is asked for first, and every answer that is not a
held lock, no answer among them, reads `Limit reached for now. Try again in
a little while.`; a fault of the device's own storage reads `That didn't go
through. Try again.` (jakob 2026-12-23, answers 137, 5 to 7).

**Signing out without a backup** (`SignOutConfirm`, the don't-remember
switch on and no recovery code): `Sign out without a backup?` / `This
browser holds the only copy of your key. Signing out leaves your key,
your draft and any opinions you kept pending here, locked until you sign
in again. Erase them instead, and no one — including
CoGra — can bring them back.` — `Make a recovery code` ·
`Sign out, keep them locked` · `Erase them and sign out` (the plurals
blessed, jakob 2026-10-05; the custody clause `…locked until you sign in
again.` on both twins, the locality carried by the opening noun and by
`kept pending here` — jakob 2026-10-09, item 87). The body names all
three things the opt-in
would clear — the key, the draft, the picks kept pending (jakob's
ruling) — and the answers name them as one plural. The app's body
reads `This app holds the only copy of your key. Signing out leaves
your key, your draft and any opinions you kept pending here, locked
until you sign in again. Erase them instead, and no one —
including CoGra — can bring them back.` (*blessed (jakob
2026-10-07; the custody clause jakob 2026-10-09)*). Where the key step
reads its failed read's line, the body drops its first sentence, the only
copy's (jakob 2026-12-23, answers 137, 1). Between the body and
the answers stands the key step, the key itself shown before it can be
locked or erased (jakob 2026-12-07, point 3; jakob 2026-12-21, point 18):
`Your key is yours to keep. Copy it before you go.` over the key in
`YourKey`'s two encodings with their copies, the deletion's step (below);
the three answers keep their words and `Make a recovery code` still leads.

**Signing out and clearing this browser** (`SignOutClear`, the
don't-remember switch on and a backed key on the device, asked at every
such sign-out): `Sign out and clear this browser?` / `Your key, your
draft, any opinions you kept pending and what you've seen are cleared
from this browser. To act with this account here again you'll need your
recovery code.` — `Cancel` · `Sign out`, `Sign out` the filled one. The
app's twin says `this app` in both places: `Sign out and clear this
app?` / `…are cleared from this app. …`. The body follows the switch's
line, the picks spoken as `SignOutConfirm`'s body speaks them, and names
no `Didn't sign` row. The wait is `Signing out…` on `Sign out`; no
failure line, the sign-out being best effort (*jakob 2026-12-09, hand
test H2*). A device that holds no key is never asked: the sign-out ends
the session and clears what it holds, with no dialog (jakob 2026-12-09).

**A lock that can no longer be opened** (`FeedLockLost`, jakob
2026-11-30, 16a: "yes the words are fine"). A lock made by the reader's
own `Sign out, keep them locked`, or when the account was signed out from
another device (which never erases a key, jakob 2026-12-03), can no
longer open: its release answers that it is gone, the device holds the
set but no lock id, or the released secret does not open it (auth.md,
Device lock). The sign-in completes and the account is told once, in the
security notice's vehicle, `Got it` its one control. Where the account can
never sign again, the device keeps that one fact after `Got it`, and its
Your key page says so from then on (jakob 2026-12-23, answers 137, 4). With no recovery
code: `Your key is gone for good` / `This browser held the only copy of
your key, and it has no recovery code. Its lock can't be opened anymore.
Your key, your draft and any opinions you kept pending here are gone — no
one, including CoGra, can bring them back.` (the app's: `This app held
the only copy …`); `Its lock` *blessed (jakob 2026-12-07, point 5)*; the body names no cause, one body for both makers of
the lock (jakob 2026-12-04, question 28 (b)). With a recovery code: `What
you kept here is gone` / `Your draft and any opinions you kept pending here
were locked, and that lock can't be opened anymore, so they're gone.`, its
body naming no cause either (jakob 2026-12-09). In the app the key was locked with the rest, so the key
card under it says how to restore; a browser keeps a backed key out of
every lock, so there the notice stands alone, no key card under it (jakob
2026-12-04, question 27 (a)). Every heavy
phrase is the tree's own — the erase dialog's, the sign-out's three
things, the pledge's. No line offers help from CoGra: helping would mean
binding a new key, which the pledge rules out.

**An account that can never sign again** (`FeedLockLost`'s standing
card, in the key card's place): `This account can't sign anymore` / `Its
only key is gone, and CoGra can never reissue it. You can still sign in
and read, change your password and remove what you posted — or delete the
account.` — `Delete account` (the Settings row's two words). *blessed
(jakob 2026-11-30, 16a)*. Every signing door of such an account (the pads,
the composer's and the replies' seals, the edits, the settings key rows)
says the card's own sentences in its key notice's place, and offers
neither `Keep it pending, restore later` nor `Keep the draft`: nothing
waits for a key that never comes (jakob 2026-12-03, question 13 (a)).
**Drawn** on the generic doors, `PadKeyAbsent`'s and `ComposeKeyAbsent`'s
`keyIs` = `gone`: the card's title and both sentences in the key notice's
panel, no "?" and no control in it (the form *blessed (jakob 2026-12-03)*).

**No screen lock** (Android, in front of every reveal or replace):
`This phone has no screen lock` / `Anyone who picks it up could see your
key or replace your recovery code. You can go on, or set a screen lock
first.` — `Go on anyway` · `Cancel`.

**Carried over — blessed by use (jakob 2026-10-06).** The key boards'
remaining lines, recorded so the registry is whole (browser wording; the
app's renderings are above):

- **The ceremony** (`KeyCeremony`) — heading `Your key`, the pledge
  `Everything you publish is signed with a key that is created on this
  browser and stays in your hands — CoGra never holds it and can never
  reissue it.`, then `A recovery code is the one way to bring your key to
  another device, or back after a loss. It is shown once; you keep it
  somewhere safe.`, with `Create my recovery code` and `Not now`.
- **Its confirm** (`KeyConfirm`) — `Ready to record your code?` · `The
  next screen shows your recovery code — 26 characters, shown once, meant
  only for your eyes. Have somewhere safe ready to keep it, and you stay
  on that screen until the code is confirmed.` · `Cancel` · `Show my
  code`.
- **Its decline** (`KeyDecline`) — `Continue without a backup?` ·
  `Without a recovery code, losing this device means losing your key.
  Your sign-in survives, but no one — including CoGra — can bring the key
  back. You can still create a code later, from settings, while the key
  exists.` · `I accept the risk` · `Go back`. `SettingsBackupNone` draws
  its first two sentences.
- **The code** (`RecoveryCode`, `RecoveryCodeMismatch`) — heading `Your
  recovery code`, `This is the only way to restore your key. It is shown
  once and never stored — keep it offline, written down, somewhere
  safe.`, `Copy`, the field `Type or paste the code to confirm`, and `I've
  written it down`.
- **The restore** (`Restore`, `RestoreError`, `RestoreLength`) — heading
  `Restore your key` over the field, and `This is the only way to
  restore your key. If the code is gone too, the key can't be brought
  back — your sign-in still works.`; every recovery-code field shows the
  code's shape as its placeholder, `XXXXX-XXXXX-XXXXX-XXXXX-XXXXXX`.
- **The key elsewhere** — the notice's body `Restore it with your
  recovery code to post, vouch, and act. Until then, anything you sign
  waits as pending.` (`KeyElsewhere`, `PadKeyAbsent`, `PadPending`); on
  the pad, `Restore the key with your recovery code to finish.` and the
  way out `Keep it pending, restore later` (`PadKeyAbsent`); a new code
  without the key, `Making a new code needs the key itself. Your current
  recovery code keeps working.` (`SettingsBackupKeyAbsent`).
- **Your key's paragraph** goes on after its first sentence: `Store a copy
  somewhere safe and you keep it whatever happens to CoGra. Anyone who
  has a copy can act as you.` (`YourKey`, `YourKeyAbsent`); with no key
  here the notice's title says so alone (`YourKeyAbsent`).

## The profile save

Blessed with the small-rulings batch. A profile edit is a signed act
that settles like any other, and the shell's snackbar is the only
feedback the surface draws:

- `Signed — your profile shows it now, still settling.` — what a saved
  profile answers with. It says both halves: the change is visible
  already, and the act is still finding its place in the order.
- The profile and picture seals keep no draft, so the write rule's
  notice there takes the pad's reading (jakob 2026-10-05): `Nothing was
  signed.`, with `Not now` back to the seal — never `your draft
  is kept` or `Keep the draft, sign later`. Their key-absent notice takes
  the same way out: `Not now` back to the seal, nothing kept — never `Keep
  the draft, restore later` (jakob 2026-10-05).

**Carried over — blessed by use (jakob 2026-10-06).** The profile's own
words, recorded so the registry is whole:

- **The page** — the figures `Posts` · `Opinions received` · `Opinions
  given` on every profile, one's own, another's and a deleted account's
  (jakob 2026-12-08), each opinion figure counting people, never records — one
  person's bundle is one, however often revised (jakob 2026-11-10); the
  own page's `Edit profile`. The chronicle's tabs `Posts` ·
  `Comments` · `Everything`, named `What the chronicle shows`, every
  profile landing on `Posts` (jakob 2026-11-13); its rows
  `Published a post` (the post's title under it), `Commented` (the
  comment's words), `Gave an opinion` (`on @mira`), and `Updated your
  profile` · `Updated their profile`.
- **The opinions page** (`ProfileStances`) — its tabs `Received` ·
  `Given` on every page, the figures' own words (jakob 2026-12-08). A
  deleted account's page is titled `Opinions`, the handle dropped and
  never replaced. An empty tab says the figure's own noun at zero, in the
  empty sheet's calm register: `No opinions received yet.` · `No opinions
  given yet.` — and a deleted account's `Given`, which will give none
  again, `This account gave no opinions.` (*blessed (jakob 2026-11-10),
  kept (jakob 2026-12-08)*).
- **The edit** (`ProfileEdit`) — titled `Edit profile`, its fields
  `Display name` · `Bio` · `Website`; the picture's row `Change picture`
  alone, and with a picture standing two buttons side by side, never one
  above the other, in their short forms `Change` · `Remove` (spoken
  `Change picture` · `Remove picture`); a staged removal shows `Change` ·
  `Undo` (spoken `Undo removing the picture`, blessed, jakob 2026-11-17), and so does a new picture staged, its `Undo` spoken `Undo` and bringing back what stood before the pick (jakob 2026-12-21, point 42); `Remove` is hidden
  while a new picture is staged (jakob 2026-11-17, his review of round
  50 and C2, C3). With nothing staged, Save stands inert under `Nothing
  to sign yet` (`EditComposeUnchanged`'s line). Save asks the server to
  prepare the change and opens the seal once that passes; nothing is
  signed before the seal's own commit (jakob 2026-12-09, 2026-12-10). A
  reserved display name is refused there, on the Display name field, as
  `That name isn't available.`, and Save dims until the field is edited,
  any edit (jakob 2026-12-10, 2026-12-11). The write rule's refusal there stands on Save as
  `Signing limit reached for now.` in the row's quiet register, with a "?"
  opening `Why signing waits`, and Save dims, nobody sent to the seal
  (jakob 2026-11-17), until a newly staged change, never an undone one, or the next opening of
  the edit (C1), which gets one fresh try (jakob 2026-12-09, 2026-12-11). A refusal
  at the seal's own commit is the seal's to say (`ProfileEditSeal`).
  While the last change settles, a change staged meanwhile is kept and
  the hold stands until it lands or its did-not-land card arrives
  (jakob 2026-12-03, questions 52 and 53). A new picture whose upload failed reads `One picture didn't
  upload.` with `Retry` under the picture's row
  (`ComposeUploading`). The placements *blessed (jakob 2026-11-17)*. Its
  `Remove it` is not there, nor beside a refused or limited upload:
  `Undo` in the picture's row is the one way back from a new pick (jakob
  2026-12-21, F4).
- **The profile's seal** (`ProfileEditSeal`) — `Your profile`; the acts row
  `Profile` reading `A new picture, bio and website`, its count spoken
  `1 profile change`. The row's grammar (*blessed (jakob 2026-11-17)*): `A
  new` and the changed parts in the edit's order — `picture`, `display
  name`, `bio`, `website` — joined by commas and a last `and` (`A new
  bio`, `A new display name and website`, `A new picture, display name,
  bio and website`); a removed picture alone reads `The picture removed`,
  and after other parts `, the picture removed` (`A new bio, the picture
  removed`), the value running on to a second line rather than cut off
  (C4); under the card `Every change to your profile is
  signed in your name and stays in your public record.`; its "?" is named
  `Changing your profile`.
- **The picture** — the crop titled `Your picture`, no line under its
  zoom (`AvatarCrop`); its seal's `Your profile picture`, the acts row `Picture` reading `A new profile picture`, and the same
  signed-change line (`AvatarSeal`).

**The chronicle's verbs, one per family it lists** (seam 245, ask 10;
*new 2026-10-28, blessed (jakob 2026-11-10)* — the
lines blessed above stand as they are). A row's title is the act, past
tense, its actor the profile's owner and never named; the aside names
the target; the second line, where there is one, is the target's own
words. A record is one row, whatever gesture signed it.

- **A post** — `Published a post`, the title under it; any later record
  of the post `Edited a post`, whatever it changed — words, media or the
  backing. The disc `dynamic_feed`.
- **A comment** — `Commented`, the words under it; a later record
  `Edited a comment`. The disc `chat_bubble`.
- **An opinion** — `Gave an opinion`, the aside the target: `on @mira`,
  `on #saltmaps` for a topic, `on a post` · `on a comment` with the
  post's title or the comment's words under it — `Removed by its author`
  in their place once the target was removed, and `on a deleted account`
  for a person whose account is gone (*Naming a removed or deleted
  thing*). The disc is the record's own face; a revision is one more opinion given and reads the same, and
  an empty sign is one too, wearing 🤷.
- **A vouch** — the opinion that vouched someone in: `Vouched for`,
  the aside `@rafa` — `a deleted account` once that account is gone — the
  disc the record's face. A later opinion on the
  same person is `Gave an opinion`.
- **A walk-back** — every record a walk-back signs: `Walked back an
  opinion`, the aside the target as above, the disc 🤷 — never the
  counter-record's own face, which would read as an opinion against.
- **A tag** — `Tagged a post` · `Tagged a comment`, the aside the tag
  (`#saltmaps`), the title or words under it — `Removed by its author` in
  their place once the target was removed, as for an opinion; one taken off `Un-tagged
  a post` · `Un-tagged a comment` (`Un-tag`'s past). The disc the `#`
  monogram, as Explore's `Your tags` door wears it.
- **A citation** — `Cited a post` · `Cited a comment`, the cited
  thing's title or words under it — `Removed by its author` in their
  place once it was removed — the disc that thing's own glyph; a
  person cited `Mentioned`, the aside `@ada` — `a deleted account` once
  that account is gone — the disc their avatar; one
  taken back `Withdrew a citation`, the cited thing under it.
- **The profile** — the first record, the account's own registration,
  `Joined`; every later one `Updated your profile` · `Updated their
  profile`. The disc `person`.

**A member's empty chronicle says only that** (seam 245, ask 11;
*new 2026-10-28, blessed (jakob 2026-11-10)*): a tab
with nothing in it reads `Nothing here yet.` at `EmptyState`, the line
alone. An empty state says one thing (jakob 2026-11-12), the applicant's
empty chronicle among them (`ProfileApplicant`, above). A member's
`Everything` always holds their registration, so the line meets a
member on `Posts` or `Comments` (`ProfileComments`' `comments` chip).

## The vouch-back ceremony

Blessed with the close-out round. `VouchedIn` is the one board that
marks a moment rather than reporting one, and its three strings are the
whole screen:

- `You're part of the sky now.` — the headline. *Sky* is the word the
  product already uses for this picture, and the board draws that
  picture behind the words; a headline that named the graph would be
  naming the mechanism at the one moment the reader is feeling
  something. It is the one place a metaphor leads, and it can afford
  to: the line under it carries the content.
- `Your opinion on @mira is signed, and the way is open both ways. The
  feed you see from here is your own.` — the subline, and the honest
  half. It claims three things that are all certainly true the instant
  the reader sees it, and nothing about weight, reach or standing that
  a later Sky would have to honour.
- `Go to your feed` — the single control. The opinion is signed and on
  the record, so there is no way back to offer and no second choice to
  make.

**The landed member's band** names the view and asks for nothing — no
`Vouch back` word rides it, because the first opinion on anyone ends the
borrowing (jakob 2026-10-02): `Browsing from @mira's view — your first
opinion starts your own.` — *new 2026-10-02, blessed (jakob 2026-10-02)*. The
vouch card's way out reads `Got it` (jakob 2026-10-02, **blessed**): it
puts the card away for good and says nothing — no snackbar, no reminder —
so its word promises no later. The way back to vouching stays on @mira's
profile, forever.

**The vouch card and its pad claim no order** — a member may opine on
others first while the card stands, so one wording is true in every
state (jakob 2026-10-02, **blessed**). The card's body, on `VouchBack`
and `VouchBackPad`: `You're in. Vouch back to open the way from your
side — your opinion toward @mira, and your feed grows from it.`
(`VouchBack`). `You're in.` opens it (jakob 2026-11-30, 16c): the locked
doors' own phrase (`You can post once you're in.`), true the moment the
card stands, since the account has landed; the title says who brought the
reader in, the first sentence what that means. The
card's act is the stance face, and one line beside it teaches the tap:
`Tap the face to vouch back.` — on the deleted voucher's card too, and
with no first-opinion words, because the card stands while the member
holds other opinions (jakob's own, 2026-10-13). The
pad's title and its "?" read `Your vouch back`, and the line above its
field opens on the title: `Your vouch back. The pad is how you shape what
reaches you — for or against, and how much.`, `Nothing is signed until
Set.` under it on the first-ever pad open; the coaching lives in the help
`Your vouch back` alone (jakob 2026-11-12). *Carried over — blessed by
use (jakob 2026-10-06):* the card's title `@mira vouched you in`
(`VouchBack`, `VouchBackPad`), and the help's coaching line, `Later,
tap the small face under a post to open this — press and hold it instead
and a gentle 🙂 *(+0.10 / +0.10)* is signed on the spot.` The band's line keeps
*first opinion*: the borrowed view does end on the first opinion,
whoever it's toward.

## Unsaving, and the actor with no name left

Blessed with the close-out round.

**Unsaving's snackbar.** `Removed from Saved.` with `Undo`, the second
snackbar in the product to carry an action. It names the LIST and not
the card: the thing that went is the one the reader just pressed, and
the fact they may want reversed is that it is no longer kept. The pair
is deliberately lopsided against saving's bare `Saved.` — saving costs
a reader nothing to repeat, and a mis-pressed unsave costs them finding
the thing again. The same line rides the empty list when the card that
went was the last one, and answers `Unsave` on every menu, the sheet
closing (jakob 2026-10-07).

**The hide row with no name to say.** `Hide this account`, where the
actor is a deleted account and there is no handle to spell. It stands
beside `Hide @ada`, never instead of it, and the row never drops: the
act is about an ACTOR, the actor is still there, and its content still
ranks into the reader's feed. The system's voice for the same reason
`Deleted account` is — it is the product saying what the tap does when
it cannot say whose. Its twin, where that account is already hidden,
is `Unhide this account` (*On a hidden person's card the row turns*).

## A card's media description

**A card's media description names the kind of thing it has.** The
description is what a screen reader is given for a post card's body, so
a clip announced as a picture is the card telling a reader something
untrue — and it is the only place the difference is sayable, the two
looking alike until one plays:

- `1 clip · 0:24` — a video post. The duration belongs in the words:
  it is the one fact about a clip a reader decides on before playing
  it, and the eye reads it off the cover.
- `1 picture` · `4 pictures` — a picture post, the count alone.

## Tagging

Drawn on `TagPage`, `TagPageEmpty`, `TagPicker`, `TagPickerTyping` and
`TagPair`. The naming law above is part of the same ruling and is
written where it belongs.

**The page carries no preamble.** The list opens directly under the
title (jakob's review removed the explanatory line): the rows say what
they are, and a sentence restating the contract was noise where the
title and the claims already carry it.

**A row says which act put it there.** The claim's glyph, `Tagged`, and
then the pair, on a flag attached to every card's top edge — the word
names the act, the glyph and the numbers say what it claimed, and the
tag itself is not repeated because the page is titled by it.

**An unused tag is not a miss.** `Nothing carries this tag right now.` No "not found",
because the tag was found; what is empty is the list. No "first"
either: the line states the present and promises no past (jakob
2026-09-15, `TagPageEmpty`). *Still a place*
is the fact the contract guarantees, said without saying Type, node or
vacuous anchoring.

**The picker refuses to imply a creation step.** `Any name works, used
or not — nobody owns a tag. It is yours the moment you sign.` This is
the round's most load-bearing line: it has to make a missing "Create
#foo" button feel like an absence of ceremony rather than a missing
feature. *Nobody owns a tag* is the commons said plainly; *the moment
you sign* puts the act where it really is.

**The field asks for a name, not a search.** Placeholder `Name a tag`,
and the same words are the field's accessible name, which stays when
the placeholder leaves (the K13 round). A picker that said *Search
tags* would promise that a name it cannot show you is a name you cannot
have.

**Canonicalization is previewed, never silent.** While `#SaltMaps` is
typed, the list's first row is always the typed name canonicalized —
`saltmaps`, with `Signs as #saltmaps` as its second line — and the
keyboard's action key stages it. Under the field sits the shape a name
may take: `Letters, digits, dot, dash and underscore. Capitals become
lowercase.` A reader is choosing a permanent public endpoint; one that
quietly becomes a different string is the surprise §9 exists to stop.
The preview is the row that picks, so the promise and the gesture are
one thing, and it is a row, never a `Create` button.

**The pair editor names its axes in the reader's words.** `How much it
is about this` with `Barely` / `Entirely`, and `How sure you are` with
`Guessing` / `Certain`. These are api-spec's own glosses — relevance is
how much the tag is the content's, confidence is how firmly the claim
is held — said without `p_d`, `p_i`, relevance or confidence, which §3
keeps off the screen. The second track starts at its top because that
is the contract's default, and the poles say why that is not
overconfidence: an author is *certain* of a declaration they are making
about their own post.

**The tag pad's thirteen words** (`TAG_ANCHORS`, readme §11) — each
anchor's gloss, the words the spoken reading carries with the pair and
never drawn beside the face. As drawn, *blessed (jakob 2026-10-06)*:

- Certain, from `Barely` to `Entirely`: 🔍 `had to look, but it's in
  there` · 🔗 `definitely linked` · 🔒 `locked on` · 🎯 `exactly this`.
- Fairly sure: 💧 `a drop of it, I think` · 🧩 `a piece of the picture`
  · 🧲 `pulled toward it` · 🗝️ `likely the key to it`.
- Guessing: ❔ `faint maybe` · 🎲 `could go either way` · 🎣 `fishing
  for it` · 🔮 `big claim, divined`.
- The floating thirteenth: 💯 `all of it, full stop`.

The boards speak them in three constructions: `Your pick: had to look, but it's in there. How much it is about
this +0.10, How sure you are 1.00` on the pad (`TagPad`,
`TagPadCompose`), `Tagged: definitely linked, +0.40 / 0.90` on the tag
page's flag (`TagPage`), and the bare `definitely linked, +0.40 / 0.90`
on a references sheet's row (`RefsSheet`).

**And it says when it costs.** `Signed with the post, as its own
action.` The sheet stages; the seal signs. A slider that moved a number
with no word about it would read as free.

**The "?" · Tagging** (the picker's one dialog, and the "?"'s
accessible name — a "?" is named by the dialog it opens, the citation
picker's `Citing` likewise; the K13 round): `A tag is a name
anyone can use — nobody owns one, and using a name nobody has used
before takes no extra step. Tagging is its own signed action, and it
carries how much the post is about that tag. / Names are lowercased,
and a name can hold letters, digits, dot, dash and underscore. Tap a
tag you have added to set how it relates.`

*Carried over — blessed by use (jakob 2026-10-06):* the picker is titled
`Add a tag` (`TagPicker` and its states), and the details stage's sheet
of staged tags `Tags · 7`, `Cited · 3`'s shape (`ComposeTags`).

## The exact-values setting

Drawn on `Settings` (and the two sheet boards that draw the page
beneath them). The mode itself draws nothing new — it decides whether
the numbers already on every board are painted — so its whole copy
surface is one row.

**The setting says what it shows, not how it works.** `Show exact
values` — the switch in Settings' Reading group. *Exact* is the word
that distinguishes the digits from the glyph beside them, which is the
only distinction the reader is being offered; *geek mode* is the name
the round was ruled under and never reaches the screen.

**Its status names what is behind the drawing.** `The number pairs
behind the faces.` Pairs, because that is the whole of what the setting
governs — a score and a rank keep their digits either way.

**The Reading group's help carries both rows' facts**, behind the "?"
beside the section's heading: `Every feed starts from what it shows, and
a change made inside a feed lasts until you change it back. Both choices
stay on this device.` *Stay on this device* is the theme group's own
spelling for a client-local choice, said once for the group rather than
inside either row.

## The opinion pad and its surroundings

The lines the review round wrote (jakob's rulings, 2026-09-11 evening).
The naming law above is part of the same ruling and is written where it
belongs.

**The gesture, said in the settings group.** `Giving an opinion` is the
group, `A tap opens it; drift to where it feels right.` the pad's hint
behind its "?", and
`Press and hold instead, and a small positive one is signed on the spot.` the footnote — the one place the
shortcut and the price are said together.

**The first-ever pad's coaching stands behind its "?"** (jakob
2026-11-12, moving the check round's two lines): on the account's
first-ever pad open the pad itself says only `Nothing is signed until
Set.`; `Later, tap the small face under a post to open this — press and
hold it instead and a gentle 🙂 *(+0.10 / +0.10)* is signed on the
spot.` and `Prefer sliders or exact numbers? Swap the input in
settings.` stand in `Your vouch back`, the pad's "?" (`VouchBackPad`).

**The pad's four help lines.** `Drag the knob. Left
to right is against to for; bottom to top is how much more of it you
want reaching you.` / `Letting go changes nothing. Set signs it, Cancel
leaves without signing.` / `Your pick adds to what you've said before —
that's why the two faces can differ.` / `Walk it back takes everything
you've said to nothing. It has its own confirmation, and each thing
you've said is walked back by its own signature.` The alternates' set
differs in its first two lines only: `Two values, not one. …` /
`Nothing is signed until you press Sign it.` / the same fold line /
`Walk it back takes everything to nothing, and each thing you've said
is walked back by its own signature.`

**The fold is explained in faces.** *That's why the two faces can
differ* replaces a sentence about two different numbers: the
explanation has to hold for a reader who has never turned the digits
on, and the faces are what they see.

**The signed-opinion snackbar.** `Signed, still settling. Current
opinion 🙂 *(+0.55 / +0.20)*` — built from spans so its numbers ride
the reading mode, with the spoken twin naming the anchor's word and
both axes. A walk-back signature keeps its sentence:
`Signed 3 things, still settling. You've walked @ada back to nothing.`

**The walk-back.** Button `Walk it back`, dialog `Walk it all back?`,
cost `It signs 3 things.` (`It signs 1 thing.`
in the singular; jakob 2026-12-04), and the cap aside trimmed to
`Your feed reads it capped at +1.00 / +0.85.` **These are the PERSON
family's words** — see *the topic disconnects* below.

**The unreachable landing** (`PadStanding`'s `landing` chip; jakob
2026-10-20, seam 240). A pick that lands one number at zero reads, under
`Resulting opinion`, the one-zero face 🤔 and the state:
`🤔 Interested, no side taken — this won't shape anyone's feed.` (jakob's
direction), and by the other number's sign `Rather not see it, no side
taken — …`, `For it, no interest either way — …` and `Against it, no
interest either way — …`, the same tail. The 🤔 is a button named by
the state's head (`Interested, no side taken`); its explanation replaces
the pad's body in place: `It still counts among your opinions.` (on a
person, `It still counts among your opinions — @ada stays under Your
people.`; on a topic, `It still counts among your opinions — #saltmaps
stays on Your tags.` — *new 2026-10-28, blessed (jakob 2026-11-10)*) /
`It shapes no one's feed, and nothing passes
on through you.` / `Walk it back is different: its own act, confirmed,
that leaves a clean slate.` (a topic's, `Disconnect is
different: …`), then `Back to the pad`. While the reader still borrows a
view, an unreachable or severed landing adds `You'd keep your borrowed
view — no feed of your own yet.` (jakob's direction; `VouchBackPad`).
(*Blessed, jakob 2026-10-20; the face 🤔 his ruling the same day.*)

**The unreachable start** (`ComposePad`, Set at `0.00`). Dialog
`Start it unreachable?`, body `Your backing is your post's own path into
anyone's feed. At 0.00 the post starts unreachable on its own — only the
tags and citations you sign with it lead to it, until someone gives it
an opinion.`, with `Keep adjusting` filled and `Set it anyway` quiet
(*the body blessed, jakob 2026-10-20; the title and both buttons are
round 13's*).

**The empty sign** (`EmptySignConfirm`; jakob 2026-10-21, seam 242). Set
on a pick landing `(0, 0)` while nothing stands toward the target — never
signed, or already walked back — asks its own question, never the
walk-back's: dialog `Sign an empty opinion?`, body `This says nothing
about @ada, shapes no feed, and leaves you where you are.` / `It signs 1
thing.`, with `Keep it` filled and `Set it anyway`
quiet; in flight `Setting…`. Where the opinion vouches someone in —
approving, a vouch asked for — the first line is the stronger warning,
`@rafa would be vouched in but start out cut off: no feed can carry
them until someone gives them
an opinion that says something.`, and `Set it anyway` still vouches them
in. Signed, it is an ordinary record and nothing special answers it: the
ordinary snackbar, `Signed, still settling. Current opinion 🤷`. A pick at
exactly `(0, 0)`, and a standing there never walked back, is spoken `Says
nothing` — never `Walked back`. (*Blessed, jakob 2026-10-21: the words as
shipped, the vouch-in line drafted from his facts, the ordinary
snackbar his ruling.*) The pad's landing under that pick reads in the
landing's own shape, `Resulting opinion 🤷 Says nothing.` — never the
walk-back's `This takes you back to zero.`, which is false where nothing
stands. (*Drafted 2026-10-28 from the blessed `Says nothing` (seam 245,
ask 20); new 2026-10-28, blessed (jakob 2026-11-10).*)
Over the standing an empty sign left, a `(0, 0)` landing is the
walk-back's again: that record stands, so `This takes you back to zero.`
is true there and `Walk it all back?` asks.

**The backing pad's own words** (`ComposePad`, `EditPad`, round 15):
the readouts `Current backing` · `Your pick` · `Backing after`, the
walk-back `Walk it all back` — the ordinary pad's walk-away word, with
`all` because it parks the whole raw sum's opposite — and the cap line
under `Backing after` when the sum passes ±1, `Adds up to +1.40; your
feed reads it capped at +1.00.` (the severance aside's shape at one
axis). Exactly `0.00` wears 🤔 (jakob 2026-10-20), spoken `No side
taken`. The non-drag route, hidden until focused beside the strip, is
`Set an exact value for your backing`; it swaps the strip in place for
one track, its swap reading `Type an exact value` and back `Use a
slider`. (*`Current backing`, `Backing after` and `Walk it all back` are
the ruling's own words, jakob 2026-10-16; the cap line drafted
2026-10-16 and blessed (jakob 2026-10-16); `No side taken` and the
non-drag route's three blessed, jakob 2026-10-20.*)

**What one signature commits is counted in things.** The footer reads
`You're signing 2 things`, the total `2 things, signed together`
(`1 thing, signed` in the singular), the rows carry bare counts. A seal
carries no all-or-nothing line: its `How signing works` says it, and
the line would repeat the `?` on the same sheet (jakob 2026-11-12).
The edit's acts sheets (`EditActs`, `CommentEditActs`) carry the same
`?` beside their title and no line either (jakob 2026-11-12: "signing in
itself is a new concept for them").

**The wallet says reach, not paths.** `In escrow` · `Held` ·
`…paid when an advertiser's reach flows through you.` ·
`Posting, connecting, and giving opinions is how reach starts flowing
through you.` · `Every payout is traceable to the reach it paid for.` ·
`Earned · last 8 payouts` (`Earned · last payouts` as the chart's own
default) · `When it settles`.

**The straight fixes.** `What your feed shows` as the filter's first
section · `Everything is switched off.`
(its action, `Show posts again`, carried over — blessed by use, jakob
2026-10-06; `FeedNothing`)
· `Your sky — every account a star, sized by your own paths to it.`

**Carried over unchanged, blessed (jakob 2026-10-06)** — drawn by the
tag round: `Un-tag`, the edit body's `Withdrawn: #coastroad`, and the
acts card's `Tags withdrawn` row label.

**Carried over — blessed by use (jakob 2026-10-06).** The control's own
words, drawn on every board that carries a face and recorded here so
the registry is whole:

- **The twenty faces' words** (`STANCE_ANCHORS`) — the anchor's word,
  spoken with the pair and printed beside a readout's face: 🙂 `Nice` ·
  😊 `Like this` · 😍 `Love this` · 👀 `Show me more` · 🤩 `Really into
  this` · 🍿 `Tell me everything` · 🔥 `All in` · 😕 `Not for me` · 🙁
  `Don't like this` · 😠 `Really against this` · 😤 `Against, but keep
  me posted` · 🤬 `Against, and I want all of it` · 😶 `Fine, just not
  for me` · 😌 `Good, but not in my world` · 🙈 `Rather not see this` ·
  🤐 `Good, keep it away` · 😑 `Meh` · 😖 `Dislike, keep away` · 🚫
  `Keep this away` · 💀 `Absolutely not`.
- **At rest and at zero.** 🫥 `Your opinion` — the face's printed
  word at rest where the control has room for one (`ProfileOther`,
  `TagPage`; the spoken name stays the one below), and the seals' label
  for the opinion row (`ComposeSeal` and its family). 🤷 `No opinion on
  @rafa yet.` — a pad's current line with nothing signed toward its
  target (`ApprovePad`, `VouchAskPad`, `VouchBackPad`); on a post it
  reads `No opinion on this post yet.` (`PadKeyAbsent`).
- **The face's names.** `Give your opinion on this post` at rest, then
  `Your opinion on this post: Like this, +0.55 / +0.20. Press and hold to
  add a positive one.` once one is given; a pick kept pending reads
  `Your opinion on this post, waiting for your key: Nice, +0.10 /
  +0.10.` (`PadPending`) and `…waiting for your review: …`
  (`PadPendingReview`). The target is the card's: `this post`, `this
  comment`, `this account`, `@ada`, `#saltmaps`.
- **The target, named one way per kind** (seam 245, ask 18). Every line
  the stance family builds around its target — the face's names, the
  pad's, the standing line, the walk-back's and the empty sign's words,
  the 🤔's explanation, the snackbar — takes the one label the host hands
  it: a post `this post`, a comment `this comment`, a person their handle
  `@ada` (`this account` once no name is left), a topic its tag
  `#saltmaps`. The label always stands mid-sentence, lowercase; the one
  line that opens on it, the vouch-in warning, only ever names a person.
  (*New 2026-10-28, blessed (jakob 2026-11-10).*)
- **The non-drag door** — `Choose your opinion on this post`, the
  hidden-until-focused control beside every face, its target the face's
  own.
- **The pad's name** — `Opinion pad for this post`; the targets read
  `this comment`, `@mira`, `#saltmaps`, and on the seal-scale pad `what
  you answer` (`ReplyPad`); the one-axis pads are the `Backing pad for
  your own post` (`ComposePad`, `EditPad`).
- **The pad's poles** — `Against` · `For` across, `Less` · `More` up;
  the Affinity pad's `Dislike` · `Like` and `Far away` · `Close to me`
  (*Topics*); the one-axis pads' `Against` · `For` alone (`ComposePad`,
  `EditPad`).
- **The readouts, spoken.** `Current opinion: All in, For or against
  +1.00, How much reaches you +1.00`, `Your pick: Dislike, keep away,
  For or against −0.55, How much reaches you −0.15` and `Resulting
  opinion: Tell me everything, For or against +0.45, How much reaches
  you +0.85` (`PadStanding`, `PadFailed`, `PadWriteRule`); the Affinity
  pad names its own axes, `Current opinion: Like this, How much you like
  it +0.60, How close you want to be +0.35` (`TagPageHeldPad`). A list
  row's readout is spoken as the word and the pair, `Like this, +0.55 /
  +0.20` (`PostOpinions`, `ProfileStances`, `YourTopics`, the trace's
  boards).
- `Everything you've said about this post adds up to +1.00 / +1.00, and
  that is what this walks back.` — the walk-back's total, the person
  family's twin of the topic's (`SeveranceConfirm`), over `Your pick:` and
  the readout.

## The pads and the edit's withdrawals

Drawn on `TagPad`, `TagPadCompose`, `RefPair`, `RefPairEdit`,
`EditCompose`, `EditActs`, `CommentEdit`, `CommentEditActs`,
`EditComposeVideo`, `CommentEditVideo`, `ReplySealUploading` and
`ReplySealUploadFailed` (readme §13, *The pads and the edit's
withdrawals*, *The comment edit's withdrawals* and *The 134 and 135
residue*). Every line here is the lane's wording, **blessed (jakob 2026-10-02)**, unless marked otherwise — with the three carried-over strings above (`Un-tag`,
`Withdrawn:`, `Tags withdrawn`), which this round puts to work again.

**The non-drag route names its target.** `Set exact values for
#saltmaps` — the hidden-until-focused control on a tag or citation
sheet, the target's own name after `for`, the way `Choose your opinion
on …` names its target. The tracks it swaps in say the family's own
questions, already written: `How much it is about this` / `How sure
you are` for a tag, `How much it leans on this` / `For or against` for
a citation.

**A standing citation's readouts.** `Current` and `Resulting`, with the
pad's own `Your pick` between them — the stance pad's three, without
the word *opinion*, because a citation is not one. Spoken, they carry
the two axes and their values and never the anchor's word.

**The foot's line names what opened the sheet.** `TagPad` and
`RefPairEdit` are masters at both scales, so the noun is the opener's:
`Signed with the post, as its own action.` from the post edit, `Signed
with the comment, as its own action.` from the comment edit (*new,
blessed (jakob 2026-10-05)*).

**Removing a citation says its cost where the control is.** `Remove
citation` — the walk-away's slot, a text button. Over the foot, after
the signed line:

- `Removing it signs 1 thing.`
- `Removing it signs 3 things.` — the walk-back's own count lines, at
  the count `withdrawalCost` serves.

**A withdrawal reads back with its way back.** `Withdrawn: #coastroad`
and `Withdrawn: Tide tables and the third headland — @juno`, one line
per item, each ending in `Undo`, spoken `Undo withdrawing #coastroad`.

**The edit's acts, every kind.** The row labels: `Edit`, `Tags added`,
`Tags withdrawn`, `Tags revised`, `Citations added`, `Citations
revised`, `Citations withdrawn`. A video edit's new face is no row of
its own: it rides the `Edit` row, the edit's own record (seam 248). A
row's count is the records it signs, heard as `2 things` where a
withdrawal takes two.

**The reply's gate, failed.** `One picture didn't upload. Signing waits
for it.` with `Retry` — the fact in error ink, the consequence in the
quiet voice. A clip's reads `The video didn't upload. Signing waits for
it.` (*new 2026-10-05, blessed (jakob 2026-10-05)*); a failed cover keeps
the one-picture line, the cover being one picture. The running line stays `Uploading 1 of 2 — signing waits
for the pictures.`, and names the body's own content: on a clip it
reads `…signing waits for the video.` (jakob 2026-10-02, pads 3: "per
content of course"; *new, blessed (jakob 2026-10-02)*).

**The edit's gate is the seal's** (jakob 2026-10-05). An edit that took
new pictures waits on them in the seal's words: `Uploading 1 of 2 —
signing waits for the pictures.` over the foot, the fault reading `One
picture didn't upload. Signing waits for it.` with `Retry`, and the slow
line `Still signing — the network is slow right now.` A cover the edit
set is named by its own noun, `Uploading 0 of 1 — signing waits for the
cover.` (`EditComposeVideo`, `CommentEditVideo`; *new 2026-10-05,
blessed (jakob 2026-10-05)*). The pictures' noun counts: a gate waiting
on one picture reads `Uploading 0 of 1 — signing waits for the
picture.` (`CommentEdit`; *new 2026-10-05, blessed (jakob 2026-10-05)*), and
`the pictures` from two up; `the video` and `the cover` are one thing
already and never change.

**A standing citation whose target was removed** wears the kept picks'
face (jakob 2026-10-05): `Removed by its author` where the name stood,
on `EditCompose` and `CommentEdit`. Its controls name it by the mark,
never by the removed name: the × `Remove this citation: Post, Removed by
its author` and the row `Post, Removed by its author — set how it
relates` (spoken only; *new 2026-10-05, blessed (jakob 2026-10-05)*).

## Saved, History and hiding

Drawn on `ProfileOwnMenu`, `Saved`, `SavedEmpty`, `SavedUndo`,
`SavedNone`, `History`, `HistoryEmpty`, `HistoryFilter`,
`SettingsHidden`, the three content menus and the settings page.

**The reader's word is save** (jakob's ruling). The surface it fills is
`Saved`, and the row in your own profile's ⋮ is that same word, so the
act and the place cannot drift apart. The pair of verbs is blessed and
lives under *Menu rows*.

**Hiding names its person.** `Hide @ada`, on the post menu, the comment
menu and the profile menu, because the handle is what a reader recognises and what
they will look for again in settings. The pair on the other side is
`Hidden accounts` and `Unhide`.

**On a hidden person's card the row turns.** Wherever a hidden person's
post, comment, profile card or profile still stands — History until its
next load, Saved, the tag's page, a profile's Comments tab, a post,
profile or comment reached by a link or a search —
the hide row reads `Unhide @ada`: Settings' word in the row's own form, the
handle after it (`Unhide this account` where the actor is redacted, as
`Hide this account` is). It answers with Settings' snackbar, `@ada is
unhidden.` with `Undo` (jakob
2026-11-11, M1; round 41). **Drawn** on `HistoryPostMenu` and
`HistoryCommentMenu` (`author` hidden) and `HistoryProfileMenu`. (*`Unhide @ada` blessed (jakob
2026-11-11, round 41's first question); `Unhide this account` blessed
(jakob 2026-11-12, the re-ask's twelfth).*)

**Hiding is confirm-free, and the snackbar is the whole ceremony.**
`@ada is hidden.` with `Undo` beside it — hidden already says how far
it reaches (jakob 2026-11-12). It lands wherever the tap was made, in the same words: over the feed
(`FeedHidden`), over the post being read (`PostDetailHidden`) and over
the person's profile (`ProfileOtherHidden`), and over the open thread,
which the hidden person's comments leave at once, every reply under
them with them (`CommentMenu`; jakob 2026-12-04, H1, H2, H4).
A deleted account has no handle to spell, so hiding one answers `This
account is hidden.`, with the same
`Undo` (`ProfileDeletedMenu`; *blessed (jakob 2026-10-05)*).

**Saving is confirmed like every other completed act.** `Saved.` The
sheet closes on the tap, so without the snackbar nothing would answer
it — §3's rule, applied.

**The second list is `History`.** Everything you have seen, every kind,
as a feed, newest-seen first. *View history* is the contract's word and
stays there. Its field reads and is named `Search your history`, its
trigger `Everything` at rest — search's word for nothing narrowed — and
the trigger's purpose and the sheet's title are `What your history
shows`, the feed's and search's construction. The sheet's kinds carry
no hint, as search's do. (*new 2026-10-05, blessed (jakob 2026-10-05)*: `Search your history`,
`What your history shows`.) The field matches by Explore's one rule
(readme §4, *Search*).

**A history narrowed to nothing says what the narrowing found**
(`HistoryNone`): a query nothing seen carries reads `Nothing you've seen
carries that name.`, the line alone, as `ExploreNone`'s: what search
reads stands in the header's `History` "?" (jakob 2026-12-16, point
6c); kinds that hold
nothing seen read `Nothing you've seen is of that kind.`; and both offer
`Show everything`, which clears the query and the kinds at once (*new
2026-10-05, blessed (jakob 2026-10-05)*: the two first sentences and
`Show everything`).

**Saved is a feed too, and searched the same way** (the Saved
redesign, jakob 2026-10-14). Its field reads and is named `Search what
you saved` — the list it searches, in the reader's own act, since
*your saved* is not a phrase — and it matches by Explore's one rule. It
has no kinds trigger. Its header's "?" opens `Searching`. A query
nothing saved carries reads `Nothing you've saved carries that name.`,
the line alone, over `Show everything`, which clears the query (*blessed
jakob 2026-10-14*: `Search what you saved`,
`Nothing you've saved carries that name.`). The same line answers a
query that matches no saved person while Saved stands narrowed to the
people (jakob 2026-12-21, point k).

**Two empty states, each one line.** `Nothing saved yet.` and
`Nothing here yet.` — an empty state says one thing (jakob
2026-11-12).

**The settings group is `People`,** its row `Hidden accounts` with a
bare count, and its footnote `Nothing changes for them. Your opinions on them still count in your friends' feeds until you walk them back.` Its last sentence is
feed-ranking §8.2's required hint (jakob 2026-10-07; *the sentence a
draft*). With nobody hidden the row reads `None`.
`Unhide` answers in the hiding snackbar's shape, `@juno is unhidden.`
with `Undo` beside it (*new
2026-10-05, blessed (jakob 2026-10-05)*), raised over the sheet while
others stay hidden (`SettingsUnhidden`). A deleted account's row
reads `Deleted account` on the reserved disc, and its unhide answers
with the nameless twin, `This account is unhidden.` (*blessed (jakob 2026-10-07)*). A failed unhide or
Undo says `That didn't go through.` on the row it was made from, in its
second line, with `Retry` in the trailing slot.

**The sheet is titled by the row that opened it** — `Hidden accounts` —
and each row carries `Unhide` and the moment of the hiding in the ages
vocabulary (`Hidden 3d`, `Hidden 12.08.2026`) — the removal mark's own
precedent: the word, then the ladder or the date.

## Caps and their refusals

Drawn on `ComposeDetailsCaps`, `ComposeWordsCaps` and `TagPickerRefused`.
Two families: the count a capped field shows near its cap, and the
refusal it shows past it.

**The count is two words, and the second one is the reader's side.**
`6 left` while there is room, `7 over` past it — never `94/100`, which
is the field reporting on itself in the statistics register §3 refuses,
and never a bare number, which would leave the reader to guess whether
it counts what is written or what is left. *Left* is the word because
the count only ever appears when what is left is the thing worth
knowing.

**Characters is the reader's word for the unit,** as it already is in
`A password is at least 12 characters.` and `3–30 characters: a–z, 0–9,
_`. The caps are counted in Unicode scalar values; nothing on screen
says so, and nothing should.

**Every over-cap refusal is one construction,** the blessed password
line's own, turned to the other bound — a field's length rule said once,
whichever end of it the writer met:

- `A title is at most 100 characters.` — the composer's title.
- `A description is at most 500 characters.` — a post's description.
  **Drawn** on `ComposeDetailsCaps`.
- `A post's words are at most 5,000 characters.` — the words body.
  **Drawn** on `ComposeWordsCaps`. The plural is the field's: the body
  is words, not a word count.
- `A comment is at most 2,000 characters.` — the comment body, in the
  composer and the edit alike.
- `A picture's description is at most 1,000 characters.` — the describe
  sheet, and `A video's description…` on its other shape. The
  possessive is what keeps it apart from the post's description.
- `A reason is at most 140 characters.` — the sensitive sheet's `Why?`.
- `A display name is at most 50 characters.` · `A bio is at most 500
  characters.` · `A website address is at most 2,048 characters.` —
  the profile edit.

Thousands are grouped the way every other figure in the product groups
them (`MoneyFigure`: `12,500.00`), so the body's cap reads `5,000`.

**The tag name's refusal restates the rule it broke**, in the rule's own
words — the line under the picker's field says `Letters, digits, dot,
dash and underscore. Capitals become lowercase.` at rest, and in the
refused state:

- `A tag name is plain letters (a–z), digits, dot, dash and underscore.`
  — **drawn** on `TagPickerRefused`. The server takes plain a–z only, so
  the refusal names it (jakob 2026-12-03, question 40); the rule line at
  rest keeps its words.
- `A tag name is at most 128 characters.` — the gate's other half, in
  the same construction as every cap above. Copy-only.

*Name*, not *tag*, because the string is what is wrong and the tag is
fine — there is no tag yet.

An empty field has no line: a tag has no empty name (jakob 2026-11-13,
N3), so with nothing typed the picker offers nothing to add and refuses
nothing, the rule line standing as at rest. And the picker is the only
place a tag's name is typed — every composer's `+ Add a tag` opens it
(N2).

**A long one never covers another element** (jakob 2026-12-21, long-text
audit). Text a person typed that wraps breaks an unbroken word anywhere,
a handle, a display name or a tag in it staying one unit (jakob
2026-12-21, long-text audit, Q1). A session's device label, a kept
draft's title on its card and the profile's website each stand on one
line, cut with "…" (jakob 2026-12-21, long-text audit, Q2, Q3, Q5). Report a problem's `Running on` stands on one line too, cut with "…" (jakob 2026-12-21, Z1-1). The
rest is the readme's long-names law (§13, *A long name or handle takes
one of three cases*).

## Notifications

Drawn on `Notifications`, `NotificationsEmpty` and `FeedUnread`.

**A row is a sentence, and the handle is its subject.** `@ada commented
on your post`, not *Ada Okonkwo · commented* — the disc already carries
the face, so the words are free to be the whole fact, and a handle is
what a reader recognises and can go looking for. A handle too long for
the row is the part cut, never the act: `@maximiliana_feathe… commented
on your post` — the sentence's words keep their room first (readme §13,
*A long name or handle takes one of three cases*; in running text the
sentence wraps and the handle moves whole to the next line — a handle or
name never stands on two lines; the profile's head is the named exception,
its display name always shown whole on at most two lines: it wraps at its
spaces, a word wider than the line breaks inside the word, and a name that
would need more lines takes the largest size that holds two — never cut,
jakob 2026-11-13). Ten kinds, ten
sentences, all present tense of the act that happened:

- `@ada commented on your post` — a comment on a post of yours.
- `@tobias replied to your comment` — a reply one level down. *Replied*,
  not *commented*, because the two land in different places and a reader
  who is told which will know where they are going.
- `@sol gave an opinion on you` — the profile opinion, in the
  chronicle's own verb (`Gave an opinion`). The reader's word is
  **opinion**; *followed* would name a gesture this product does not
  have, and *vouched* belongs to the vouch-in, not to this.
- `@mira mentioned you` — a citation whose target is you.
- `@ada cited your post` — a citation whose target is something you
  wrote; `cited your comment` where it was a comment of yours (jakob
  2026-12-03, question 46). A mention or citation made in a comment opens
  the thread on that comment and its second line is the comment's first
  words; once that comment is removed it is named by kind and author, `in
  @tobias's removed comment`. A comment's or reply's row whose comment was
  removed since reads the removal mark's first line by who removed it
  (question 78). *Cited*, the product's verb for a Reference, and the second
  line says where: `in Sunday at the tide market`. A mention's and a
  citation's piece, once removed, is named by kind and author, `in
  @mira's removed post` (*Naming a removed or deleted thing*;
  `Notifications`' `piece` chip; round 82 draws the comment's first
  words, `in @ada's removed comment`, `cited your comment` and the two
  removal marks there).
- `@rafa is ready for your approval` — an applicant staged through your
  invite who has finished both proofs. The person is the subject, not the
  application: *An application is ready* names the schema, and what the
  inviter is being asked about is a someone.
- `@juno landed through your vouch` (jakob 2026-12-03, question 47): true
  for an invite and for an ask link answered alike. *Landed* is already the word the
  approval flow speaks (`Your registration is landing`), so the invite's
  other end keeps it.
- `@mira approved your application` — the approver's act, named as
  theirs. Not *You were approved*, which is the passive the register
  refuses and hides the person who did it.
- `@kel closed your application` — *closed* is the word the control
  itself carries, so the row and the button tell one story. Not
  *rejected*, which names a verdict the network never passed: one member
  declining is one member declining.
- `@sol walked back their opinion on you` — an opinion on your profile
  netted back to nothing (jakob 2026-10-14). *Walked back* is the stance
  control's own word for it (`Walk it back`), and it says plainly that a
  standing connection was taken away. Its disc wears 🤷, the system's own
  readout for a bundle walked back to zero, the opinion row's sibling —
  🫥 keeps meaning only *no opinion yet*.

**A deleted account's row opens `A deleted account`** (jakob 2026-11-23,
B4 (a); *new 2026-11-23*): the fragment capitalised at the sentence's head
in the actor's place, the rest of each sentence as it stands, the empty
disc in the picture's place and a face kept — `A deleted account cited
your post`, and the same for every kind (`Notifications`' `actor` chip). A
mention's or citation's removed piece whose author's account is gone today
reads `in a deleted account's removed post`, whoever removed it (*Naming a
removed or deleted thing*: the author's part follows the author's state
today, not the remover).

**CoGra's own rows** (jakob 2026-12-04, T1; 2026-12-21, O-T1, *new
2026-12-21*): a changed Terms version and a changed Privacy Policy are the
two rows whose actor is CoGra itself, the one exception to "someone else's
act that reached something of yours". CoGra is the subject and the CoGra
mark the face, the mark a system account wears: `CoGra updated the Terms.`
over `Accept them by 04.01.2027.` (the day the version applies, 14 days
after it is announced, in the house's day, month and year), and `CoGra
updated the Privacy Policy.` with no second line (`Notifications`'
`actor` chip, `cogra`). The Terms row stays as it arrived, its second line
included, after the version is accepted and after its day has passed
(jakob 2026-12-21, T3). Both rows reach an applicant as they reach a
member, and a changed version locks nothing for an applicant beyond what
already stands locked (jakob 2026-12-21, T6).

**A hidden person makes no row** (jakob 2026-12-04, H): while the reader
hides someone, that person's rows stay out of the list and never light
the bell, a mention of the reader included; the mention itself still
stands on its post.

**The second line is what arrived, or where it is.** The comment's and
the reply's own words for the two that carry words; `in <title>` for the
mention and the citation, the saved comment row's `on <title>`
construction turned to the citing side. The other six have neither and
carry none — a line invented to even the rhythm would be chrome.

**The unread mark is a dot and says `New`.** On the row's trailing edge
under the age, and in the accessibility tree as the one word, because
the mark's whole content is that this has not been opened. Nothing says
*unread* on screen.

**The bell names itself, and names its dot.** `Notifications` at rest,
`Notifications — something new` when the dot is lit — the accessible
name changes with the drawing, because a marker a listener cannot hear
is not a marker. Never a number in either: the count belongs to no
sentence a reader needs.

**The empty state is one line.** `Nothing here yet.` — an empty
state says one thing (jakob 2026-11-12). No action button: nothing the
reader can do from here fills it.

**The surface is `Notifications`,** in the page header and wherever it
is named. Not *Activity*, which describes a log, and not *Alerts*, which
describes an emergency.

## Changed Terms and the legal pages

Drawn on `Terms`, `Privacy`, `TermsAccept`, `FeedTermsLocked` and
`Notifications` (*new 2026-12-21*).

**The pages carry the documents' own titles**: `CoGra Terms` (jakob
2026-12-21, O-T5 and point 43, the launch documents' title) and `Privacy
Policy` (jakob 2026-12-04, q5: "the full name is better here.. it is legal
stuff after all"). The doors that lead there keep their words: `Terms` and
`Privacy Policy` on Join.

**A changed Terms version is accepted at the text's end** (jakob
2026-12-04, T2; 2026-12-21, O-T2): `Accept`, after the last paragraph,
never pinned; the reader goes back to where the page was opened from,
where the snackbar says `Terms accepted.` `Accept` stands from every door
while the version waits, the Terms row in settings included, and is gone
once the version is accepted (jakob 2026-12-21, T2); the join form's door
alone opens the version in force and never `Accept`, also when another
account is signed in behind the form (jakob 2026-12-23, M1). A changed Privacy
Policy asks nothing: its row opens the page.

**A door that signs, locked, says what unlocks it** (jakob 2026-12-04,
T3; 2026-12-21, O-T3): from the day a version applies, a member who has
not accepted it reads as before, and each door that signs answers `Accept
the new Terms to post.` with `Read them`, the verb the door's own, the
one the applicant's line for the same door reads (*The applicant-foot
family*). Saving, hiding, settings, signing out and deleting the account
stay open. In the 14 days before, nothing in the app but CoGra's row
tells of the version, and its `Accept` is open early (O-T4). A locked door
wears no look of its own before it is pressed: it is not dimmed, and the
snackbar is its whole answer (jakob 2026-12-21, T4).

**A door an applicant never meets reads its own verb** (jakob
2026-12-21, T5): `Accept the new Terms to` then `edit.`, `remove it.`,
`approve.`, `close it.`, `propose.` or `vote.`, the door's own; the five
the applicant's lines carry stay as they read. The walk-back reads `walk it back.` and `Disconnect` reads `disconnect.` (jakob 2026-12-21, Z2-2).

**A failed `Accept` says why, directly above it** (jakob 2026-12-21,
T1), the deletion's three lines by cause: no answer, `That didn't send.
Try again.`; the server's error, `That didn't go through. Try again.`; the
limit, `Limit reached for now. Try again in a little while.` The page
stays as it was, and `Accept` stays, the retry. While the press is on
its way `Accept` reads `Accepting…` (*In-flight labels*).

**What stands on a legal page beside its text** (jakob 2026-12-22). The
text's words are the documents'; these are the app's:

- `Contents`, and `Inhalt` on the German text (jakob 2026-12-23, M4): the one
  folded row under the summary, which opens the list of the text's own section
  headings. **Drawn** on `Terms`', `TermsAccept`'s and `Privacy`'s `contents`
  and `language`.
- `Deutsch` and `English`: the quiet line at the top of the text, naming the
  language a press brings, in that language: `Deutsch` on the English text,
  `English` on the German one. **Drawn** on the three boards' `language`.
- `Loading…`: the text on its way, the tree's one waiting word (readme §4,
  *Loading*). **Drawn** on the three boards' `load` = `loading`.
- `That didn't go through. Try again.`: the server answered the text's read
  with an error, over the same outlined `Retry` as the read that reaches no
  server, on the Imprint too (jakob 2026-12-23, M7).
- `Back`: the arrow on a legal page opened from another one, and on one opened
  by its address with nothing behind it, where it leads to the app's root
  (jakob 2026-12-23, M6, M9).

**The doors to the legal pages, and the Imprint** (jakob 2026-12-22;
2026-12-23):

- `Imprint` · `Privacy Policy` · `Terms`: one quiet line of three links, in
  this order, in key places only: the landing, sign in in all its states,
  About CoGra read signed out, the three legal pages read signed out, and
  the last line of the ask `Join the conversation` (jakob 2026-12-23).
  **Drawn** on those boards' `legal`.
- `Imprint`: the row in Settings' About group, after `Terms`, and every other
  door to the page. **Drawn** on `Settings`.
- `Impressum`: the page's title, whichever door opened it. The text stands in
  German first and in English after it. **Drawn** on `Imprint`.
- `Can't reach the server — the Imprint can't load right now.`: the page's
  failed read, over an outlined `Retry`, in the house line the other two legal
  pages use (*blessed (jakob 2026-12-23, M8)*). **Drawn** on `Imprint`'s
  `load` = `failed`.

## Deleting the account

Drawn on `Settings`, `DeleteAccount`, `DeleteAccountMail`,
`DeleteAccountConfirmed`, `FeedDeleting`, `SettingsDeleting`,
`DeleteAccountPending`, `DeleteAccountCanceled` and `ProfileDeleted`. This
flow's words carry the product's erasure ethic, so the register is held
tighter here than anywhere: honest, quiet, no drama, and nothing that
argues with a decision the reader has made.

**The settings row is two words.** `Delete account` on a navigating
row, no footnote: the chevron promises a surface, and `DeleteAccount`
says what goes, what stays and how it is confirmed (jakob 2026-11-12).
Whether the row is open is read from `User.deletionPath` and never from
the application. An applicant whose Registration was sent and has not
landed (`LOCKED`) meets the row in the applicant locked look, and its
tap answers `You can delete your account once your registration lands.`
— the moment deletion opens, which can come before the vouch lets them
in, so `You can vouch once you're in.`'s construction does not fit here
(*new 2026-10-13, drafted — wording jakob's at review; his direction
2026-10-13*). The same snackbar answers a deletion refused because the
Registration was sent meanwhile, the request closing onto Settings
(jakob 2026-12-03, question 61 (a));
**drawn** on `Settings`' `delete` = `locked`.

**The request screen says what goes before what stays, and says both.**
Heading `Delete account`; then `This takes your name off CoGra. What you
signed stays on the graph, because it is other people's record as much
as yours — what goes is everything that says it was you.`

- `What goes` — `Your profile — display name, bio and picture.` ·
  `The link between you and this account. Nothing left here points back
  to you.` · `Your sessions, and what this account kept for you alone:
  saved items, hidden accounts, what you have read, your notifications.`
- `What stays` — `Everything you signed, and everything others signed
  about you. Your posts still route and still credit their author; what
  is removed leaves a mark saying so.` *(The wallet bullet — "Your
  wallet and its address. They are held by your key, never by CoGra, so
  nothing here can touch them." — left v1.0.0 with the wallet, jakob
  2026-09-25: the page names what exists. It returns when the wallet
  does.)*

**The content sweep is the reader's own sentence, in the first person.**
`Also remove what I posted`, with `The words and pictures go out of your
posts and comments, each leaving its mark.` under it. *Also* is what makes it an
addition to a decision already made rather than a second question.

**The commitment is `Send the confirmation link`** — what the press does,
and `Reset`'s `Send reset link` said for the same mechanism. Not `Delete
my account`, which would be a lie about a button that sends an email.
Under it: `Nothing is deleted until you open that link. After that it
runs in seven days, and you can cancel from any device until it does.`
The note ends `Your recovery code stops working once the account is
gone.` (jakob 2026-12-21, K5) when the account has a recovery code, and never when it has none (jakob 2026-12-21, K5; Z2-1).

**An applicant's case is immediate** (`DeleteAccount`'s reader chip,
jakob 2026-10-02). Nothing has landed, so nothing waits: the body reads
`Nothing has landed yet — deleting removes your application and your
account right away.` (**blessed**, jakob 2026-10-02), and the commitment
`Delete my account` (**blessed**, jakob 2026-10-05) deletes at
once — here the press does what the words say. What goes, what stays,
the content sweep and the link's note speak of landed records and the
mailed link, so the case draws none of them. The reader lands signed out
on the bare view, and one snackbar answers there: `Your account is
deleted.` (**blessed**, jakob 2026-10-05).

**No "are you sure".** Nothing in this flow asks twice, scolds, or lists
what the reader will miss. The friction is the emailed link, which is
also the check against a session that is not theirs; a typed handle or a
re-entered password on top would be ceremony, and ceremony here reads as
the product trying to talk them out of it.

**The key step stands above the commitment** (jakob 2026-12-07: "we try
our very best that the user does not loose his key when deleting the
account"), on both paths and on the grace page: `Your key is yours to
keep. Copy it before you go.` over the key itself in `YourKey`'s two
encodings with their copies (`PEM (PKCS#8)` · `Copy the PEM block`,
`Raw hex — Ed25519 private key` · `Copy the raw hex`). The key is shown,
never offered behind a door, and it never holds the commitment: going on
without copying it is pressing the commitment (jakob 2026-12-07, points 1
to 3). The lead is the frozen screen's blessed sentence (jakob 2026-12-21,
point 17), one step with one lead wherever it stands (jakob 2026-12-21,
K4). The deletion takes the
account; the key is the person's, and the step is there so it leaves with
them. A browser whose seed is sealed behind its backup shows the gate in
the step's place, `YourKeyGate`'s own words. An applicant deleting at once
on a device whose don't-remember switch is on reads a second line under
the lead, `This device won't keep it.` (jakob 2026-12-21, K3). On Android,
after the phone's own unlock was cancelled, the step stands with its lead
over `Show my key`, which asks for the unlock again, in every place the
step stands (jakob 2026-12-21, K6), outlined, so the filled action under the step stays the one filled button (jakob 2026-12-21, G3).

**The mail state is the errand and the address.** `Check your mail` ·
`We sent a link to sol@solferreira.art. Opening it confirms the deletion
and starts the seven days.` · `Resend the link`. No expiry is claimed: the
reset link states its fifteen minutes because `auth.md` gives it fifteen
minutes, and `erasure.md` sets no window on this one. A resend that goes
out answers in the email change's resend register, naming the inbox:
`Sent again — the link is on its way to sol@solferreira.art.` (*new
2026-10-13, drafted — jakob's at review*).

**The band is one sentence and one word.** `Your account is deleted in 6
days.` with `Cancel`, and `Your account and everything you posted are
deleted in 6 days.` where the sweep was opted into. The band names what
is going, because a reader who chose the sweep is waiting on something
larger than one who did not.

**The link's landing states the deadline** (`DeleteAccountConfirmed`;
jakob 2026-10-01, audit K3.22; *new 2026-10-01, blessed (jakob 2026-10-02)*,
save the reused lines). The heading is the band's sentence on its first
day, `Your account is deleted in 7 days` — or `Your account and
everything you posted are deleted in 7 days` when the sweep is in — then
`That's 08.10.2026. Until then nothing changes, and you can cancel from
any device.` When the request left the sweep off, the page offers it
again in `DeleteAccount`'s own words (`Also remove what I posted` and
its line, blessed), committed with `Add it to the deletion`, whose
snackbar is `Added — what you posted goes too.` Signed out, one quiet
line says the link was enough — `You're not signed in here, and you
don't need to be — the link was the proof.` — and the way on reads `Sign
in` instead of `Go to the feed`.

**During the grace the settings row reads the deadline** —
`Deletion in 6 days`, the forward ladder — and the group's footnote
goes, since it describes a request not yet made (`SettingsDeleting`).
The row opens `DeleteAccountPending`: `Delete account` · `Your account is deleted in 6 days, on 08.10.2026. Until then nothing
changes, and you can cancel from any device.` (one paragraph, the second
sentence jakob 2026-12-23, M11) · `Cancel`, the band's word, which
ends in the canceled snackbar below.

**The cancel says what happened, and offers no way back.** `Canceled — your account stays.` Every other snackbar in the
product carries an Undo; this one cannot, because its undo would re-arm
an irreversible countdown from a control that disappears in four seconds.

**The third removal mark.** Beside `Removed by its author` and `Removed
under the platform's rules`: `Deleted by the person whose account it was`
— `Their name and profile are gone. What they signed stays on the graph
and still credits them.` Three marks now, still never interchangeable.
A deleted account must not read as a moderation verdict, and it must not
read as `This profile doesn't exist.` — someone was here, and the product
never pretends otherwise.

**An account CoGra deleted says so** (jakob 2026-12-21, point 7: "we
don't pretend. if the account was deleted by us … then we state that this
account was deleted/redacted under the platforms rules"). Its profile
keeps the deleted account's page, `Deleted account` in the name slot, and
the mark in the bio's place reads `Deleted under the platform's rules`
(jakob 2026-12-21, K1), over the same second line, `Their name and
profile are gone. What they signed stays on the graph and still credits
them.` The verb is the account's, the twin of `Deleted by the person whose
account it was`; the mark is the platform's verdict, because it is one:
the person's own mark would name a choice they never made. **drawn** on
`ProfileDeleted`'s
`deletedBy` = `cogra`. While a deletion runs and the server has not yet
said who deleted the account, the mark is that second line alone, with no
first line and no moment (jakob 2026-12-23); **drawn** as `deletedBy` =
`unknown`.

## The frozen account

A freeze is the operator's, and it deletes nothing. The holder signs in as
always and meets one screen, with no title, no header and no bar (jakob
2026-12-07, Zk1; jakob 2026-12-21, point 17):

- the frozen line, `This account is frozen. Write to contact@cogra.me.`
  (jakob 2026-12-04, Z1; the address jakob 2026-12-21, point 1: a freeze
  is support's matter, so the contact mailbox), the address never broken
  across lines;
- the key step, `Your key is yours to keep. Copy it before you go.` over
  the key itself (**blessed**, jakob 2026-12-21, point 17), on every
  freeze that is not a legal hold, a freeze for being under 18 or under
  the house rules included;
- on a device that holds no key, one line in the key step's place and
  nothing else: `This browser no longer holds your key.` in a browser,
  `This phone doesn't hold your key.` on a phone (jakob 2026-12-28,
  answers 142, C);
- `Sign out`, which signs out as Settings' row does.

**A legal hold reads the same line, and says nothing more** (jakob
2026-12-08, Zk6): `This account is frozen. Write to contact@cogra.me.`
and `Sign out`, never a reason and no key step. Its `Sign out` clears
nothing from the device and asks nothing (Zk7).

**The screen follows the account.** When a freeze becomes a legal hold, or
the other way, or ends, the screen simply changes: no snackbar, no dialog
(jakob 2026-12-21, point 17). Others see no change and no mark on a frozen
account (jakob 2026-12-04, Z2). **drawn** on `AccountFrozen` (its `gate`
chip for a browser's sealed key and for a device with no key) and
`AccountFrozenHold`.

## The deleted actor's face

Drawn on `ProfileDeleted` and on every card and row a deleted actor
authored, plus the snackbar `FeedHidden` fires. The rest of the round's
words were ruled on canvas and have moved into the sections above:
`Unsave` sits under *Menu rows*, the settings ages under *The settings
page*, and the empty hidden row's `None` where the settings group is
written out.

**The name in a redacted actor's place.** `Deleted account` — two
words, in the system's own voice and in `text-secondary`, because it is
the product saying what happened and not a name anybody chose. It is the
same string wherever the actor appears: their own page's header, an
author chip on a post they wrote, a row in a list. The handle beside it
is dropped rather than replaced; a redacted handle is a uniqueness
device in the store, and printing anything in its place would invent a
handle a reader could try to reach.

**A sentence that names a deleted actor says `a deleted account`**
(jakob 2026-10-07): the handle gives way to the phrase and the sentence
keeps its shape — `Browsing from a deleted account's view.`, `your opinion toward a deleted account` — never a
blank and never the store's redacted value (*the forms a draft of
2026-10-07*). No board prints a raw null.

**The moderation variant, which must never be the same string.**
`Removed by the network` where an actor's identity was taken by a
passed proposal rather than given up. The two readings have to stay
distinguishable for the reason the two removal marks do — collapsing
them lets a verdict hide behind a person's own decision, or the reverse
(`erasure.md` §7). Specced here, drawn nowhere yet: no board shows a
community-redacted actor.

**Hiding's snackbar, now that it has a board.** `@ada is hidden.` with
`Undo` beside it: hiding
is a comfort a reader may have meant for one post rather than for a
person, and the way back costs nothing.

## The score drill-down and the opinions sheets

Every new line on the Feed score's four drill-down boards and on the two
opinions sheets. The register the round was ruled into is paths, people
and connections — never statistics — so the words are sparse by design:
each board says what the reader is looking at, and the honesty lands in
one sentence rather than a paragraph.

**The four titles.** `Why this reached you` · `One path` · `One step` ·
`What landed`. The first is the question the whole feature answers, put
from the reader's side and in their own terms; the three below it name
what the screen holds and nothing more, because the cover carried down
from level one already says what it is all about. Sentence case, no
colon, no subtitle.

**The score on the held thing** carries no word (jakob 2026-10-01): the
`graph` glyph and the signed figure, `+15.20`, hung on the thing's top-left;
`Feed score` is its spoken name. The sign appears only there — every card
keeps its plain figure, a negative keeping its `−` everywhere, a zero none.
A tiny score (0 < |s| < 0.005) never reads zero (jakob 2026-11-12): the
card prints `0.01` or `−0.01`, and every figure on the trace prints it in
two significant digits, at most six decimals — `+0.0031`, `−0.00042`,
`+0.000001` the floor; the reader's screen reader says the printed figure
(`ExplainableNumber`'s source holds the rule whole).

**A path's spoken shape** ends kind-neutral: `You, then @ada, then what
reached you` — blessed (jakob 2026-10-01). The title's own words, since the
trace's last mark already says what kind of thing it reached. One person
on the path is named; a path through two or more takes the generic form,
`You, then several steps, then what reached you` — blessed (jakob
2026-10-01: "for longer paths we need generic wording"). A chain of handles read aloud would bury the reached
thing at its end, and the row's `Through @kel and @wren` already says who.
The back arrow on level one names the surface the score was tapped on
(readme §13, *The nav-noun sweep*) and draws `Back to feed`, for every kind.

**The rule under the cover**, on level one: `Every path here starts with
an opinion you gave.` This is the inbound-inert invariant
(`feed-ranking.md` §1) in the reader's vocabulary — nothing anyone points
at you moves anything toward you — and it is the one sentence that makes
the list below it mean what it means.

**A path's own words.** `Through @ada` · `Through @kel and @wren`, under
the trace that draws it. The trace says the shape; the words say who. The
handles rather than the names, because the row has one line for them and
a chain of display names would ellipsise before the last person in it.

**A path's two facts**: `What it adds` and `Newest opinion on it`. Both
are questions a reader would actually ask out loud, which is what a
`FactRow` label is for.

**A step's three**: `What carries it` · `Behind it` · `Newest of them`,
and the way down is the word `Show them`. *Carries* is the round's one
piece of borrowed vocabulary and it is load-bearing: a step does not
*have* a value, it conveys the post along itself, and no plainer verb
says that.

**What a step is, in words**: `Your opinion of @ada` · `Published it`,
with `@ada's own opinion rides the post` under the second. A publish is
a step like any other, and what makes it one is the opinion the author
signed with it — which the composer's seal already told them.

**The fold, said once**: `You have given @ada two opinions. They add up to one, and that one is what carries.` It speaks faces and counts rather than
arithmetic, the geek round's rule for a sentence about pairs: it has to
hold for a reader who has never turned the digits on.

**The floor's two lines**: `The two records behind your opinion of @ada.`
(an opinion's and a feeling about a topic's alone: a publish, comment,
citation or tag step has no line over its records, each row saying the
act it was; *jakob 2026-12-07, point 7 (a)*; the feeling's reads `The two
records behind how you feel about #saltmaps.`, *jakob 2026-12-09,
question 10*) and `These records are public. Anyone can run the same sum and land on
the same number.` The second is the sentence the whole drill-down exists
for, and it is a fact rather than a boast — the spec binds every
implementation to compute the sum exactly rather than sample it, which is
what makes it true.

**The records' own words** (*jakob 2026-12-10, records 1 to 3; 2026-12-11,
B3, c2, records 4 and small point 5*). Under a step the floor lists one row
per record, oldest first, and each row names the act it was. The only
record behind a step reads the step's own title. Where two or more stand,
each reads its place among them, in the step's voice and for its giver:
the second person for the reader's own step in their own feed, the other
form for another's step and under a borrowed view. A later record holds
the change it added, not the new value, so it reads `added to`, never
`changed`.

| Step | The first of several | A later record | A walk-back, an edit, an un-tag, a withdrawal | The vouch |
|---|---|---|---|---|
| Opinion | `Your first opinion of @ada` · `First opinion of @tobias` | `You added to your opinion of @ada` · `Added to the opinion of @tobias` | `You walked back your opinion of @ada` · `Walked back the opinion of @tobias` | `You vouched for @ada` · `Vouched for @tobias` |
| Feeling about a topic | `How you first felt about #saltmaps` · `How they first felt about #saltmaps` | `You added to how you feel about #saltmaps` · `Added to how they feel about #saltmaps` | `You walked back how you feel about #saltmaps` · `Walked back how they feel about #saltmaps` | |
| `Published it` | `Published it` | | an edit: `Edited it` | |
| `Wrote it` | `Wrote it` | | an edit: `Edited it` | |
| `Replied to it` | `Replied to it` | | an edit: `Edited the reply to it` | |
| A citation | the step's title, as `Cited it in "The long way home"` | `Added to the citation in "The long way home"` | a withdrawal: `Withdrew the citation in "The long way home"` | |
| A tag | `Tagged it #saltmaps` | `Tagged it #saltmaps` | an un-tag: `Un-tagged it #saltmaps` | |

A tag's records read alike, the first and a later one both `Tagged it
#saltmaps` ("just "Tagged it #saltmaps" is fine"): `again` would read as
if the tag had been taken off and put back, and two such rows are told
apart by their ages and their pairs. A citation's step lists the records
of the one citation that reaches the thing it leads to, `Cited it in your
comment` · `Cited it in @genesis's comment`; another citation the same
comment or post makes is never listed under it, since a step follows one
act whole, never the legs of two. The publish, writing and reply rows
read the same in both voices, as their step titles do. The chronicle
keeps its own rule: there a revision reads the same (*The chronicle's
verbs, one per family it lists*).
Families this table does not name (owner, join request, accept, ratify,
send, bid, invitation, participant) are not worded yet (backlog 399).

**Carried over — blessed by use (jakob 2026-10-06)**, the trace's
furniture: level one's list is labelled `Strongest first` (`FeedEntry`),
a path's list of steps `The steps`, a step's second line `2 opinions
behind it` (`RankPath`); one step opens under `Your opinion of @ada`, its `Behind it` reading `2 opinions`
(`RankHop`).

**The moved-on line**: `The paths that carried it here have moved on.`
One line, and no offer of anything to do about it — nothing is owed and
nothing is broken. It is deliberately not an empty-list line: something
*was* here. It stands when the trace's fetch finds no paths, under the
dash — no computed figure, never `0.00`, since zero is severance's alone
(jakob 2026-10-12).

**The settling trace**: `Still settling — its paths count once it lands.`
under the dash, for a thing not yet landed (`FeedEntryMoved`'s `cause`
chip; SR-G2) — the pending marker's own words, then what the reader
waits for (*new 2026-10-12, drafted — its wording jakob's at review*).

**The borrowed view's twin** (jakob 2026-10-12, SR-G3): under a borrowed
view the paths start at the account the view is borrowed from, so the
first person would be false. The trace speaks that account by handle, the
band's grammar: `Every path here starts with an opinion @mira gave.`; a
step row in the handle-less form, as `Opinion of @ada`, nothing reading
`Your`; the one step's note `@mira's opinion of @ada`; the fold `@mira has given @ada two
opinions. They add up to one, and that one is what carries.`; the floor `The two records
behind @mira's opinion of @ada.`; spoken, `@mira, then @ada, then what
reached you` (*new 2026-10-12, drafted — their wording jakob's at
review*).

**A step in words, every family** (SR-G4/G5): one record is one step,
however many legs it has, and it names what it passed through. On the
path's step rows a step another person gave reads without that person's
handle, since the faces above the steps say who gave it (jakob
2026-11-30). A thing with no title is named by its kind, `your comment`,
`@genesis's comment`, and an untitled post `your post`, `@genesis's
post`; a comment citing the reached post is one step, the comment's one
citation record walked whole, from its author through the comment to the
cited post (jakob 2026-12-09, hand test H8; jakob 2026-12-11). Each family's words: an opinion
`Your opinion of @ada` / `Opinion of @tobias`; a
publish `Published it`, a comment reached through its writing `Wrote
it`; a comment passed through to what it answers `Replied to it`; a
citation `Cited it in "The long way home"`, `Cited it in your comment` /
`Cited it in @genesis's comment`; a tag `Tagged it #saltmaps`;
a feeling about a topic `How you feel about #saltmaps` / `How they feel
about #saltmaps` — the pad's own register, never the word *Affinity*.
The row is one line, cut at its end with "…". *It* is always the thing
the path reached. Where a step stands alone, the one step's note and the
records' line, the giver keeps their handle (`@ada's opinion of
@tobias`, `The two records behind @mira's opinion of @ada.`, `The two
records behind how @mira feels about #saltmaps.`), two lines
at most, cut with "…" past that. The one step's note for the other
families is the row's words with the giver's handle in front: `@ada
published it`, `@ada wrote it`, `@ada replied to it`, `@ada cited it in
"…"`, `@ada tagged it #saltmaps`, `How @ada feels about #saltmaps`
(*blessed (jakob 2026-12-04, question 11)*), and the comment citing the
reached post `@genesis cited it in their comment` (jakob 2026-12-09); the reader's own step says
it in the reader's voice: `You published it`, `You wrote it`, `You
replied to it`, `You cited it in "…"`, `You tagged it #saltmaps`, `How
you feel about #saltmaps` (*blessed (jakob 2026-12-07, point 6 (a))*);
a giver whose account is
gone stands there as `a deleted account` (*Naming a removed or deleted
thing*), `A deleted account published it` at the head of the note.

**A step that hits the limit** (SR-G6): the fold sums, then stops at the
limit an opinion can reach, so its records can add up past what the step
carries. The fold's note closes with `Added up, they go past the limit
an opinion can reach, so the step carries the limit.`, the records' with
`Added up, these go past the limit an opinion can reach, so the step
carries the limit.`, and the exact values show the unclipped sum beside
the step's pair (*new 2026-10-12, drafted — their wording jakob's at
review*).

**The opinions list.** The post's door reads `8 opinions on this post`
(`1 opinion on this post` in the singular), and those words are its
accessible name — the count rides inside the name (*Manage the N
citations*, above; the K13 round); the menu row of a post and of a
comment reads `Opinions on this` (a post's, jakob 2026-11-13, M1).
The sheets are titled `Opinions on this post` and `Opinions on this
comment`. *Opinion* throughout, never *stance* — the reader's word
(*Naming*, above) — and the count is bare beside it, the row's own words
having already said what was counted.

**A count that cannot be read** leaves its line on the post's page without
the number, `Opinions on this` and `Cited by`, each still the door to its
sheet: no line at all would say nobody (jakob 2026-12-29, answers 147, point
5; **drawn** on `PostDetail`'s `counts`). The stream's menu rows read the
same.

**The empty sheet**: `No opinions yet`. An empty state says one thing
(jakob 2026-11-12): what is empty, and nothing after it. It never scolds and it carries no `error`
colour; a comment nobody has answered is not a fault.

## The feed cards

The comment, person and tag cards a reader meets beside the posts (readme
§13, *The feed cards, ruled*), blessed by jakob 2026-10-01.

**`Feed score`** — the figure's one name, on every ranked card of every
kind: "we will have up to 10 rankable objects and it should be the same for
all of them." It is spoken (the accessible name of the `graph_3` figure) and
read at the top of the trace.

**The tag's why-line**: `Reaches you through @ada and @tobias` — blessed.
Under the tag's name, the people the strongest paths run through, in the
drill-down's own `Through @ada` words; one person reads `Reaches you through
@ada`. Past two people the line names the first and counts the rest:
`Reaches you through @ada and 3 others` — blessed (jakob 2026-10-01). Where
the full line would not fit its one line, it compresses to `Through @ada`,
the strongest path's person — blessed; a handle so long that even that does
not fit ellipsizes, `ActorChip`'s truncation law ("…").

**The empty tag's line**: `Nothing carries this tag right now.` — blessed
(jakob 2026-10-01). Where the glimpse would stand when nothing carries the
tag, `TagPageEmpty`'s own first sentence. Where every tagged thing is
removed and the feed's `Removed` is off, the line is `Only removed things
carry this tag right now.`, with `2 removed things aren't shown.` and its
"?" under it (*blessed (jakob 2026-12-07, point 4 (b), and "removed is
right")*). **Drawn** on
`TagPage`'s `leftOut` = `all`.

**A comment's head row, over a removed post**: `Removed by its author` in
the title's place, the removal mark's own line in the system's voice, over
the author's handle.

**Naming a removed or deleted thing** (round 59; *new 2026-11-18,
blessed (jakob 2026-11-19)*): a pointer
never names a removed thing by its title or its words. It names it by its
kind and its author — the author's handle while the author is there, `a
deleted account` once the account is gone (`this account`'s lowercase
voice, mid-sentence) — and a deleted account's thing still there keeps its
title, `Deleted account` standing where the handle was, as on its author
chip. The one-line pointers read `On @sol's removed post`, `On @tobias's
removed comment`, `On a deleted account's comment`, `On a deleted
account's removed post` · `…removed comment`, and `On "Salt maps of the
coast road" — Deleted account`; the head row keeps its two lines, the
mark's line where the title or words were and `Deleted account` where the
handle was (`Removed by its author` over `Deleted account`; `@tobias` or
`Deleted account` over `Removed by its author` for a comment). A
chronicle aside on an account since deleted reads `on a deleted account`
(`ProfileOther`'s `aside`); where the verb takes the person bare, the aside
is the fragment alone, `Mentioned` `a deleted account` and `Vouched for` `a
deleted account` (jakob 2026-11-23, B3 (a)). The same naming reaches every line that
names a target in words: the comment edit's line (*The comment edit*),
the chronicle's opinion, tag and citation rows (`Removed by its author`
where the title would stand), a reference or citing row (the mark in the
name's place, the tile empty; a deleted account's row `Deleted account`
with the reserved disc) and the notifications' `in …` line (`in @mira's
removed post`). Drawn on `FeedCommentShapes` (`answering`),
`ProfileComments` (`target`), `TagPageRemovedMenuOwn`'s page,
`ProfileOther` (`aside`), `CommentEdit` (`post`), `Profile` (`act`),
`RefsSheet` (`target`), `CitedBy` (`citing`) and `Notifications`
(`piece`).

**A one-line place under a passed proposal or CoGra** (round 80; the two removal
marks above): where a passed proposal or CoGra removed the thing (jakob 2026-12-21, point 36), a reference or
citing row, a comment's head row and the chronicle's second line hold the
platform's mark's first line, `Removed under the platform's rules`, where
they hold `Removed by its author`, the way a removed message's quote holds
a mark's first line. A pointer's words name no remover (`On @ada's removed
post`) and stand for either removal. Drawn on `CitedBy` (`citing`),
`RefsSheet` (`target`) and `FeedCommentShapes` (`answering`). The mark is
never cut: in the staged citation row (the edits, the reply's seal) and
the kept picks' rows it wraps to a second line and the row grows, as
those rows grow for a consequence line (jakob 2026-12-03, question 74
(a); drawn in round 83). On a card the platform's mark carries the
removal's date under its sentence, as the author's mark does, and a
moderated post's menu for its own author is the own removed menu
(question 75 (a)); drawn on `LadderStates` and as the `moderated` value
of `ProfilePosts`, `ProfileComments`, their own twins and `TagPage`
(round 82).

**An untitled post** (jakob 2026-10-06): a words post is represented by
its first line, the content itself, so a comment's head row shows its
first words in the title's place; a media post by its kind and author,
`Pictures by @ada` or `A video by @ada` — blessed, the handle the row's
author — because a description is never a name. Matching is titles
only: search never matches the stand-in.

**The tag's glimpse line**: `@tobias · and 2 more` — blessed. Under the
newest thing's name, its author, then how many more stand behind it; with
nothing more, the author alone. A removed newest thing never stands in
the glimpse: it names the newest thing that still stands (jakob
2026-12-03, question 79 (a)). The count keeps removed things: they are
still there, their content redacted (jakob 2026-12-03, question 16: "we
should keep them in the count. there were posts there.. in fact they
still are just their content is redacted"). The tag page, whose list
follows the feed's `Removed` switch, says why its list is shorter: a
quiet line under the last standing thing, `2 removed things aren't
shown.`, one left out reading `1 removed thing isn't shown.` (the house's
singular, the numeral kept, as `1 kept pick waiting`), with a "?" at its end,
`Removed things`: `A removed post or comment still carries its tag. Its
content is gone, but the thing is still there, so the tag counts it.` and
`This list follows your feed's filter: while Removed is off there, removed
things are left out here.` *Blessed (jakob 2026-12-04, questions 2 (a) and
3 (a)).* **Drawn** on `TagPage`'s `leftOut` chip. A tag card whose every
thing was removed keeps its why-line and reads the same quiet line in the
glimpse's place, `2 removed things aren't shown.`, `1 removed thing isn't
shown.` for one: the number in it is the count, with no age beside it,
and no removed thing named (jakob 2026-12-11, A4 (b) and small point 2).
**Drawn** on `FeedTagShapes`.

**The tag's own act**: `Tag a new post with it` — blessed, the compose
glyph's accessible name; the person menu's `Mention in a new post` sibling.

**The comment's reply glyph** is spoken `Reply to @tobias`, the seal's own
read-back of a reply to a comment.

**Carried over — blessed by use (jakob 2026-10-06).** The furniture
every card and detail already draws:

- **The veil** (`SensitiveVeil`) — `Sensitive — tap to view` on its face,
  and under it the source line naming whose mark it is, then the
  author's reason when one was given: `The author's warning — A dead
  seabird in the second frame.`. Spoken as one name, `Sensitive — tap to
  view. The author's warning — A dead seabird in the second frame.`. The
  compact veil over a single clip carries `Show`
  (`PostDetailVideoSensitive`, `ReelSensitive`). The words-only veil
  carries the same source line on its plate (jakob 2026-10-06, the check
  round's 5) — no new words. A mark CoGra set is the platform's verdict
  with CoGra's line in the reason's place: `The platform's verdict —
  Marked sensitive by CoGra.` (jakob 2026-12-04, S1; 2026-12-21, O-S1
  (a); the long dash is the line's own). Drawn as `LadderStates`'
  `source` = `operator`.
- **Both marks at once** (round 27, seam 252) — *blessed (jakob
  2026-11-10)*. Where the author's warning and the platform's
  verdict both stand, the line names both, the author's first with its
  reason, then the verdict in the edit's blessed words: `The author's
  warning — One rubbing includes a dead seabird. Also veiled by the
  platform's verdict`, the verdict's own reason after an em dash where it
  carries one. Naming one alone would let the other hide behind it
  (`LadderStates`' `source` chip draws all three, and CoGra's mark as `operator`).
- **The veil asks first** (jakob 2026-12-04, V1, "lets make it two
  clicks"; 2026-12-08, V2 (b), V5, V6; 2026-12-21, O-V1 to O-V3). A
  member's tap on a veil's `Show` or face opens the window `Show
  sensitive content?` over `Cancel` · `Show` · `Always show`, in that
  order, `Show` the filled answer and no `?` beside it; `Always show`
  unveils the post and turns the account's switch on, so no window comes
  again. Where that switch's write fails the post opens all the same and
  the error snackbar says `That didn't go through.` with `Retry`. The
  switch asks too, `Always show sensitive content?` over `Cancel` ·
  `Turn on`, and turning it off asks nothing (V4). The two verbs stay,
  each in its place: `Always unveil sensitive content` on the switch,
  `Always show` in the window. A guest's tap meets the join ask,
  `Posting and profiles need an account.`, unchanged (V3; O-V2 (a)). A
  comment's veil takes the same window and the same ask, `Show` unveiling
  that comment only (jakob 2026-12-23, M2). **Drawn** on `ShowSensitiveConfirm` (its `answer` chip's `failed` the
  snackbar) and `AlwaysShowConfirm`.
- **A folded body** opens with `More` (`Feed` and every card whose body
  is clamped).
- **The tags line** (`TopicsLine`) states in words what its chips do not
  show: the tags that did not fit and the references, `· 13 tags · 3
  references`, each part alone where the other is nothing — `· 1
  reference` on most cards, `· 1 tag` (`LadderTopics`). Where the count
  is its own door (every feed card, K13.3), its accessible name is its
  own visible words — `· 3 references`, `· 13 tags · 3 references` — and
  no name is laid over them.
- **A comment** — `View 2 replies`, the collapsed branch's line, the count
  the branch's; the thread's foot reads `Add a comment` (the comment
  sheet, `CommentMenu` and its family).

## The coming-soon surfaces

Three places stand in for something not here yet: the screen the
band's chats icon opens (`ChatsComingSoon`, backlog item 68), the door
the bar's wallet slot opens (`WalletComingSoon`, the v1.0.0 scope cut),
and the hero card on Explore (backlog item 16). **All name the promise
the same way** — the thing, an em dash, `coming soon`, then, where it
says more than the headline, one sentence of what will be there:

- `Chats — coming soon`, alone: chats are conversations (jakob 2026-11-12).
- `Wallet — coming soon`, alone (jakob 2026-11-12).
- `The Sky — coming soon` · `Your sky — every account a star, sized by
  your own paths to it.`

One construction, because a product that says `coming soon` in one place
and something else in another has two answers to one question, and a
reader who meets both learns nothing from the difference. The promise
leads and the sentence under it says what the reader gets — the two
questions every empty surface answers, in the same order.

**`Coming soon` is the whole of what is promised.** No date, no release,
no "next": both sit on the would-like list and the order can change, so
the words say that something is intended and nothing about when it
lands.

The Sky card carries the promise in its heading, where its name already
was; the three doors carry it on the coming-soon card — the promise as the
headline, the sentence as its one line (`ComingSoonCard`, the
drawn-anatomy ruling, jakob 2026-09-25). No coming-soon surface offers
an action — nothing a reader can do fills any of them yet.

`ChatsComingSoon` conforms to `WalletComingSoon` whole (jakob
2026-10-06, the check round's 14): reached from the band's chats icon
and from a profile's `Message`, its arrow names the origin in the blessed
nouns (*Accessible names*, `Back to feed`, `Back to the profile`) — no
new words.

## The intro

The five cards a first open walks through (`OnboardingSteps`,
`OnboardingShape`, `OnboardingPublic`, `OnboardingLayers`,
`OnboardingVouch`), re-opened from settings' `Watch the intro again`.
Every line here is **carried over — blessed by use (jakob 2026-10-06)**,
recorded so the registry is whole.

- **The frame** — `Skip` on every card, `Next` under it, and the last
  card's `Start reading`; the dots are spoken `Step 1 of 5`.
- **1** — `Your feed follows your own steps` · `Nothing is picked for you.
  What reaches you comes along the connections you made, one step at a
  time.`; the drawing's own dot is `you`.
- **2** — `Your opinions have a shape` · `Give one with the pad: how much
  you are for it, and how much of it you want reaching you.`; the drawing
  names its faces by their anchors' words (`Love this`, `Show me more`,
  `Not for me`, `Good, but not in my world`) and its target `a post`.
- **3** — `Everything here is public` · `Your profile, posts, comments,
  opinions — and chats. Anything on CoGra can be read, and cited, by
  anyone, with or without an account.` (the body jakob's, J1: jakob
  2026-12-04). The drawing's chat between `@cogra_dev and @tobias` is
  jakob's own pick (`@cogra_dev` the intro's own person, jakob
  2026-11-30, question 27):
  `Feels weird chatting where anyone can read it.` · `Nobody here pretends
  my thumbs have privacy. Meta and TikTok just read quieter.` · `At least
  our eavesdroppers can say hi.`, and the comment citing it reads `Hi.`
- **4** — `Nothing is lost` · `Posts and comments keep every layer they
  were built from. Pictures added, words changed — the whole history
  stays readable.`
- **5** — `Someone brings you in` · `You are here because @mira invited
  you. @mira's link is your first way in to everyone else, and theirs
  to you.` (the inviter by handle, *Naming*; jakob 2026-11-11), and no note
  under it (jakob 2026-11-11, C3).

## About

`About CoGra`, the topics a reader opens one at a time (`About`). Every
line here is **carried over — blessed by use (jakob 2026-10-06)** save
those already blessed above (*Platform nouns*, *The reject extension's
lines*), recorded so the registry is whole:

- `What this is` — `CoGra is a place to read and write in public, where
  what reaches you is decided by the people and the things you have
  pointed at — never by a system guessing what will keep you here.`
- `Your feed is your own steps` — `Posts arrive along the connections you
  made, one step at a time. Nothing is put in front of you because it
  performs well, and there is no feed you did not shape.` / `You can
  change what a feed shows whenever you like, and you can open any post's
  score to see exactly which steps carried it to you.`
- `Everything here is public` — `Your profile, posts, comments, opinions
  — and chats. Anything on CoGra can be read, and cited, by anyone, with or
  without an account.` (the intro card's words; jakob 2026-12-23, M15) /
  `There is no private side to this. If something is not meant to be read by strangers, it is not
  meant for here.`
- `An opinion says two things` — `Every opinion you give carries two: how
  far you are for or against the thing, and how much of it you want
  reaching you. The pad is where you place both at once.` / `The face
  beside an opinion is a short reading of that pair, not a separate
  rating. You can turn the exact numbers on in settings.`
- `Nothing is lost` — `Posts and comments are built in layers, and a
  layer is never taken away. An edit adds to the record instead of
  replacing it, so what you are reading carries its own history.` /
  `When something does have to go — the law, or the author's own choice
  — the words are removed and a mark stays where they were. Nothing
  disappears quietly.`
- `Money follows the reach you made` — `Money is planned here. Right now
  nothing is paid, and nobody gets paid.` (jakob 2026-12-04) / `Advertising will be pull, not
  push: a campaign will offer to pay for reach, and where that money
  lands will be decided the same way a feed is — by the graph, not by the
  bid. Nobody will buy their way into what you see.` / `Every figure will
  open onto what produced it, down to the record that paid it.` (the
  future tense jakob 2026-12-21, O-M2; the words a draft for his blessing)
- `Getting in, and being let in` — `CoGra is invite-only. Somebody already
  here vouches for you, and until they have, you are an applicant: you
  can read everything, and you can post and give opinions once you're
  in.` / `If your application is closed, your account stays — anyone can
  still vouch you in.` / `That is not a waiting period for its own sake.
  The first link to you is a real one, given by a person who stands
  behind it — which is the thing that keeps this place small enough to be
  honest.` The first paragraph's tail is in the applicant-foot family's
  register, **blessed (jakob 2026-10-16)**; the second
  keeps its blessed closing sentence alone.
- `Your key is yours` — `Everything you publish is signed by a key only
  you hold. We cannot sign for you, and we cannot recover it for you —
  your recovery code is the only way back.`
- `This page grows` — `CoGra is being built, and this page describes the
  product rather than the build. Some of what is written here is already
  in your hands; some of it is on its way.`

## Topics

Every line the topic round drew: the tag page's stance row, *Your
topics*, *Cited by*, and the acts footer's zero. Ruled by jakob 2026-09-14.

**The word "follow" never reaches the screen, on any surface.** The ban
above (*Naming*, the notifications section: "*followed* would name a
gesture this product does not have") extends to topics and is now
unconditional. There is no follow in this product — taking a position
on a topic is an **Affinity**, priced, signed and severable like every
other stance, and a word borrowed from a product where it is free would
promise exactly the thing this one refuses. *Docs and code keep the
word*; boards and this file do not.

**The list is `Your tags`** — the page title and Explore's door. Second
person, because the set is the reader's own acts; no count in the title,
because the door beside it already carries one (`5 held`). *Held* is the
word for having a position on a topic, and it is the predicate said
plainly: a topic is held while the netted pair is not nothing.

**The empty list**: `No tags yet`. One thing, as every empty state
(jakob 2026-11-12).

**The Affinity pad's six words.** The pad a topic's stance row opens
fills the same two signed slots as an opinion's with different
quantities: association and attraction (`layer1-interface.md` §9.5).
Like a tag's pair editor it names them in the reader's words — and it
names what each axis ASKS as well as where it ends, because the ends
alone leave a slider labelled with the opinion's question. Association
asks **`How much you like it`** and runs `Dislike` to `Like`;
attraction asks **`How close you want to be`** and runs `Far away` to
`Close to me`. That is the pair a reader actually decides about a
topic — how much they like it, and how much of it they want to see —
and the words are the plainest ones that carry it. They borrow neither
the opinion's `Less / More`, which names reach rather than closeness,
nor its `Against / For`, which names a verdict this record does not
carry. The field draws the four ends; the two questions ride the
sliders, the typed fields and every spoken readout, so the accessible
route asks what the drawn one asks. Ruled 2026-09-15; drawn on
`TagPageHeldPad`.

**`Cited by N`** — the inbound count line on a post's detail, whose
accessible name is its own words, `Cited by 4`; and `Cited by` as the
sheet's title and the row of a post's menu and a comment's. *Cited* is
already the product's verb for a Reference (*"@ada cited your post"*),
and the line reads from the artifact's side: what points at this. The
count is bare beside it, the row's own words having said what was
counted. There is no *by whom* in the title: the list holds ARTIFACTS,
not people, which is exactly what separates it from `Opinions on this
post`.

**The inbound empty sheet**: `Nothing cites this yet` — `No opinions
yet`'s twin, and
kept a twin on purpose: the two sheets are reached the same way, from
the same menu, and a reader who has met one should recognize the other.

**The acts footer's zero and its singular**, closing a wording the
master itself recorded as unruled:

- `Nothing to sign yet` — at zero, and the line stops being a button,
  because the sheet it would open is empty. *yet* is load-bearing:
  nothing is broken and nothing is owed.
- `You're signing 1 thing` — the singular, taken from `ActsCard`'s own
  blessed total (`1 thing, signed`) rather than decided fresh. The short
  form and the long form are one sentence at two lengths and may not
  disagree about the plural. After part of an edit landed and the rest was
  refused it counts only what is left, and in the acts sheet each landed row
  reads `Landed` where its count stood (jakob 2026-12-28, G; **drawn** on
  `EditCompose`'s, `CommentEdit`'s, `EditActs`' and `CommentEditActs`'
  `part`).
- `Your last change is still settling.` — Edit profile's Save, inert,
  while the last profile or picture change has not landed: one change in
  flight at a time, said in the zero's place and its quiet voice, never
  the bug notice (`ProfileEdit`'s `settling`; *blessed (jakob 2026-11-30,
  21)*). The same line, in the footer's place over `Sign the edit` inert,
  on the edit of a post or a comment whose last edit has not landed
  (`EditCompose`'s and `CommentEdit`'s `last` chip, round 77), and on one
  whose post or comment has itself never landed (*blessed (jakob
  2026-12-03, question 48)*). The crop's `Next` carries it too while a
  profile or picture change settles, inert (jakob 2026-12-03, question
  14; **drawn** on `AvatarCrop`'s `last`). The hold lifts when the last change
  lands or when its did-not-land card arrives, and a change staged during
  it is kept (questions 52 and 53). An open edit CHANGED after part of it
  landed holds under the same line until that part settles (jakob
  2026-12-28, G).
- `This edit was opened somewhere else. It can't be signed from here, but
  your text stays to copy.` — the open edit of a post or a comment that
  the server dropped, unsigned, because the same edit was prepared in
  another tab or on another device: in the footer's place, its quiet
  voice, `Sign the edit` visible and inert, no `Retry`, and the fields
  keeping what was typed for copying; never the did-not-land card's
  words (*blessed (jakob 2026-12-03, question 45)*; **drawn** on
  `EditCompose`'s and `CommentEdit`'s `opened` chip).

## Invites

Every line the invites round drew: the queue, the teaching empty state,
the create sheet, the fresh link, the approval pad and the close
dialog. Ruled by jakob 2026-09-15.

**The screen is `Invites`**, titled by the profile row that opens it,
and its arrow says `Back to your profile` like every other private
surface off that page.

**The standing entry point is a noun and the empty state's action is a
verb.** `New invite` on the populated list, `Create invite` on the
empty state and on the sheet's own commit — the product's own split,
the one the bottom bar (`New post`) and the empty feed (`write the
first post`) already keep. The button and the sheet it raises say one
word between them.

**The empty state says one thing, and the mechanic stands behind its
"?"** (jakob 2026-11-12): `No invites out yet.`, and beside `Create
invite` the "?" `How vouching works` opens `A link lets someone make an
account. Your vouch — the opinion you sign when you approve them — is
what brings them in.` The two halves are said APART because every other product conflates
them and a reader who does will be surprised by the second. *Vouch* is
the product's word and a reader's unfamiliar one, so it is explained
where it stands rather than left to be guessed. `brings them in` is
lifted from `VouchBack`, `ApplicantWaiting` and `VouchedIn` — the
boards already had the right words, and one phrase said on four
surfaces teaches faster than four near-synonyms would.

**The sections are `Applications` and `Live links`.** Not "Waiting on
you": only one of those rows is waiting on the reader and the other is
waiting on its own applicant, so a caption claiming both would make the
second row a lie. Who is waited on is the ROW's to say.

**`People you let in`** stands between them once the reader has vouched
someone in: each row the person's name and when, no line of status —
nothing waits on anyone there (*new 2026-11-11, blessed (jakob
2026-11-11, J3)*). A row opens the person's profile, whose arrow reads
`Back to Invites`, the named surface by its title as `Back to Kept
picks` is.

**An application's second line is its status, and it names the
reader's fact and not the mechanism** (jakob 2026-09-15). Which proof
is still missing — a key, a confirmed email — is the applicant's
errand, and the person deciding whether to vouch has no use for it:
what they need to know is whether they can act. So both not-ready
states read `Not fully registered yet`, and ready reads `Ready for
your approval`, the same words the notification uses, so the list and
the bell cannot describe one state two ways.

**A group of applications is labelled by its link and its count** —
`Many uses · 4 waiting`, `Single use · 1 waiting` — and the count says
WAITING because that is the number the batch acts on: one already
closed is not closed again. The batch control is `Close all`, named in
full for the accessibility tree as `Close all 4 applications from this
link`, and it is absent at one waiting. Its dialog puts the count in
the title — `Close all 4 applications from this link?` — and names no
handles; its buttons are the plural of the row's, `Close them` and
`Keep them`.

**The row's close says what happens, not how it feels.** Its name is
`Close @imke's application`, never "Reject" or "Decline": nothing is
deleted and the person keeps the account they made. The dialog behind
it opens `Close @imke's application?` and answers in two sentences (*The
reject extension's lines* below). The buttons are `Close it` and `Keep
it`, `Keep it` being the house word for *don't*, from `RemoveConfirm`
and `SeveranceConfirm`. The batch dialog's two sentences are the row's
in the plural (`RejectAllConfirm`; *carried over — blessed by use (jakob
2026-10-06)*): `All four leave your list and all four people are told. Their accounts stay as they are.` and `Any member can still vouch any of them in, and each gets a link to ask with.`

The count is the sentence's, so it takes the count's English (seam 248;
*new 2026-10-29, blessed (jakob 2026-11-10)*). A
group never holds `Close all` below two, so two is the smallest the
dialog meets, and two is a pair: `Both leave your list and both people
are told.` and `…Any member can still vouch either of them in, and each
gets a link to ask with.` From three, `All {N} leave your list and all
{N} people are told.`, the number spelled through nine (`All four`) and
in digits from 10 (`All 12`), the common style rule; the title keeps its
digits throughout (`Close all 2 applications from this link?`), as every
count on a control does.

**A live link's label is what it is, and its caption is when it dies.**
`Single use · not used yet` and `Many uses`; the slot state rides the
single-use label only, because a multi-use link has no slot to be in a
state. `Revoke` is the card's one inline word. Copy is named for what
it copies — `Copy the link` — because the button carries no word on
screen and its accessible name is its only one.

**The create sheet's switch is worded as the RESTRICTION**: `Only one
person can use it`. That is what makes the label alone enough, and why
the row carries no status line under it. What OFF does is the group's
footnote: `Either way each person still needs your approval, one at a
time.` What scales is the queue, never the vouching.

**Expiry is a DURATION and not a moment, so it does not take the
forward ladder.** The row reads `Expires after` · `7 days` and the
chooser's rows are `24 hours` · `7 days` · `30 days` — bare lengths,
because the reader is choosing how long, not naming a date. The ladder
governs the card's caption instead, where a real moment is being
reported: `Expires in 7 days · 22.09.2026`, `WalletCampaign`'s blessed
`Ends in 6 days · 08.09.2026` one surface over.

**The fresh link's sheet is `Your invite link`** and its primary is
`Share link`. The sheet serves the LINK and nothing else (jakob
2026-09-15): the id inside it is the capability and the door reads a
bare one too, but that is a tolerance at the door, not a second way to
invite somebody, and a sheet offering both made the reader pick between
two spellings of one thing at the moment they were trying to send it.
One snackbar, `Link copied`. **The word "token" appears nowhere** — the
record calls this a link capability and the API calls the field an id;
on screen it is a link.

**The approval pad's two lines state what `Set` does, every time.**
`Vouching is the act. Set signs your opinion on @rafa and brings them
in.` — the drawn line, which copy-voice follows (jakob 2026-10-05, the
collected brief's D3; *blessed (jakob 2026-10-05)*) — and `It is one signed act.` (jakob 2026-12-04). They are not `VouchBackPad`'s one-time coaching: approving is
rare, and §3's honesty rule wants a signed act to say what it signs
before it is signed. The ask link's pad carries the same two lines. The
pad's "?" is named `How vouching works`, and its text stands in place in
the pad (*The "?" dialogs*).

**After a fault behind an approval that was taken, the pad holds its
pick** (jakob 2026-12-03, question 26 (a)). The approval fixes the
opinion's values with it and the server takes no second approval, so the
pick cannot move and `Retry` signs that vouch at the approved pick; the
general pad rule (`Retry` signs the pick the pad shows) holds everywhere
else. When the application turned unusable since the pad opened, `Set`
closes the pad and the case answers in its own words, never a `Retry`
that sends the refused approval again (question 65 (a)): the landed case
opens `@noor is already in` (`VouchAskUnusable`), the not-registered case
answers as its row does (`Not fully registered yet`, the snackbar `@imke
has to finish registering before you can approve`). Every other case,
approved or closed elsewhere or no longer approvable, closes the pad
onto Invites with one snackbar, `@rafa's application isn't waiting
anymore.`; an applicant who deleted their account has no handle left,
and it reads `That application isn't waiting anymore.` *blessed (jakob
2026-12-03, question 65).* A deleted applicant's row leaves the queue and
the server refuses its approval (decision D, the implementation loop's
choice, left to it by jakob 2026-12-03). The vouch's own act is said as signed, never as landed: it lands
with the applicant's registration (question 42).

**The eighth notification reads `@rafa is ready for your approval`** —
a state rather than an act, and the one row in that list that is. What
happened is that a second proof landed, which is nothing a reader can
picture; what they need is the errand and the name, in that order. The
profile row's mark speaks as `Invites — someone is waiting`.

**Revoke waits for its answer** (jakob 2026-10-06): the card holds while
the revoke is in flight and `Revoke` reads `Revoking…` — the settings
sessions' in-flight word (*In-flight labels*), placed on `Invites`'
live-link card, *blessed (jakob 2026-10-06)*. A revoke that fails keeps
the card, with the standard failure answer.

**Two snackbars the list owes, drawn nowhere and named in the graph**:
`Invite revoked` when a card leaves, and `@imke has to finish
registering before you can approve` when a not-ready row is pressed —
the locked row answering with a reason, `ProfileApplicant`'s own
manner, and in the row's own words rather than a second account of the
same state.

### The reject extension's lines — same round, same day

**The dialog says both effects.** `Close @imke's application?` then
`It leaves your list and @imke is told. Their account stays as it is.` and `Any member can still vouch them in, and @imke gets a link to ask with.` The first sentence is the one a reader would
otherwise assume away: closing is not private, and a product that let
somebody press it thinking it was would be lying by omission. The
second is what stops the first from reading as expulsion.

**The rejected applicant's card**: title `@kel closed your
application`, body `That was @kel's call. Your account stays as it is, and any member you know can vouch you in instead.` *closed* is the control's
own word, carried through from the button to the dialog to the
notification to this card — four surfaces, one verb, so the product
never tells two stories about one act.

**About says the same, before it happens** — the applicant topic
(*Getting in, and being let in*) closes its second paragraph on `If your
application is closed, your account stays — anyone can still vouch you
in.` (jakob 2026-10-02, **blessed**). An application has no timer, so
closing is the one ending the page names.

**The ask link is labelled by what to do with it**, not by what it is:
`Ask someone you know to vouch for you`, captioned `Send it to anyone
who is already in. It does not expire.` wherever it stands — the feed's
cards (`ApplicantRejected`, `ApplicantFellThrough`) and the applicant's
own profile (`ProfileApplicant`) alike (jakob 2026-11-12). The
caption says what kind of link this is: the differences from an invite
link, said as reassurance rather than as spec. Its copy control is `Copy your ask
link`; the snackbar is `Link copied`, the same one the invite link's
copy gives, because it is the same act on the same kind of thing.

**The band's line changes and the band does not**: `Browsing from
@kel's view — your own starts when someone vouches you in.` The old
line promised an approval that is not coming; the new one keeps the
vantage honest and says what would end it.

**The member-side landing**: the page is titled `A vouch, asked for`,
the card reads `@noor is asking to be vouched in` over `Your opinion is what brings them in.` Nobody else is named and no
reason is given — an ask link carries a person, not a case file. `Not
now` leaves it standing, which costs the asker nothing, because the
link does not expire and is not used up.

**The ninth notification**: `@kel closed your application`. A plain
report in the same shape as `@mira approved your application`, and
deliberately not softened: the two rows sit in one list and a reader
comparing them should see one mechanism, not a cheerful one and an
apologetic one.

**A surface names the person whose approval is in play — the APPROVER —
and never the role "inviter"** (jakob 2026-09-15, closing the sweep:
"yeah sweep — the other version where you can choose your inviter is a
super corner case that will probabely never happen"). An applicant has
no inviter: `invitations.md` §2 fixes that word at the joiner's own
back-edge, so before the vouch-back there is only a member whose
approval is waited on. The rule is about the WORDS, not the people —
where one member issued the link and approves through it, which is the
ordinary case, the same handle rightly appears at both ends. What may
not happen is a line defining the wait, the rung or the act by a
relationship that does not exist yet: `All set — waiting on @mira`, not
"waiting on your inviter"; `Waiting on @mira`, not "Waiting on your
inviter"; `@mira approved your application` as the approver's act. The
primitive's freedom to reciprocate anyone stays in §2 and stays off the
screen — no surface offers a choice of inviter, because no reader is
asked to make one.

## Disconnecting from a topic

**A person is walked back; a topic is DISCONNECTED from** (jakob
2026-09-15, rejecting *walked back*, *let go* and *dropped* for the
topic in one breath: "nah thats all to complicated for users.. instead
of walk back we could just call it 'disconnect' or sth like this. and
then we can say 'no opinion towards #saltmaps' or sth similar.. we want
human wording not this nerdy stuff!"). That sentence is the direction,
not just the ruling: where a word can be the plain one everybody already
owns, it is.

`Walk it back` is a sentence about a person — you walk back something
you said to somebody — and a reader who said they like a topic made it
no promise. The two families therefore part at the way out, the same way
they already parted at the axis words, and **the split is by record
family, not by surface**: every person pad keeps `Walk it back` and
every topic pad says `Disconnect`, wherever either stands.

**The topic family's words**, drawn on `TagPageHeldPad` and its dialog:

- Control `Disconnect` — the pad's standing way out, and the confirming
  button in the dialog it opens.
- Dialog title `Disconnect from #saltmaps?`
- What it does: `You end up with no opinion towards #saltmaps. It stops
  reaching your feed, and nothing passes on
  through you.`
- The total: `Everything you've said about #saltmaps adds up to
  +1.40 / +0.95, and disconnecting clears all of it.`
- The landing, inside the pad: `This leaves you with no opinion towards
  it.`
- What a disconnected topic reads as, wherever it is read as a sentence:
  `No opinion towards #saltmaps.` — and as a bare label beside the
  shrug, `No opinion`.
- The help line: `Disconnect takes everything you've said about the
  topic to nothing. It has its own confirmation, and each thing you've
  said is cleared by its own signature.` (the alternates' shorter twin:
  `Disconnect takes everything to nothing, and each thing you've said is
  cleared by its own signature.`)

**`Severed` and `severance` are not words on any screen, and on a topic
surface not even nearly.** They name the mechanic in the docs and the
code; what a reader is told is what they are left with.

## The draft's discard

**The blocked region's answer** (`ComposeDraftDiscard`, jakob 2026-09-15,
2026-12-21). Under an unanswered draft the pick region is dimmed and out
of reach; a tap on it raises this:

- Title `Discard your draft?` — the question the tap actually asked.
  Reaching for the region is reaching past the draft.
- `Picking pictures starts a new post.` It says why the tap did nothing;
  the title names the loss.
- `Discard it` (quiet) and `Keep the draft` (filled) — `DiscardConfirm`'s
  weighting, with both words carrying their object. The card behind the
  scrim has a bare `Discard` of its own, inert under the wash, and two
  buttons reading one word on one screen is the ambiguity a dialog is
  there to remove.
- The shield over the region is named `Answer your draft before starting a
  new post` — what a screen reader meets where a sighted reader meets a
  dimmed region.

**The comment edit's ask** (`DiscardConfirm`, jakob 2026-10-02). The
edit asks only when it changed since it opened, and its title says what
goes: `Discard the changes?`, over the shared dialog's `Nothing is
kept.`, `Discard` and `Keep writing`. *Blessed, jakob 2026-10-02.* The
post edit asks the same, in the same words, when its batch holds an act
(jakob 2026-10-14). Where part of the edit landed, both ask only about what
is left: `Discard the rest?` over `What landed stays. The rest isn't kept.`,
the same two answers (jakob 2026-12-29, answers 147, point 9; **drawn** on
`DiscardConfirm`'s `over`).

**The body fork's ask** (`ComposeBodyDiscard`, jakob 2026-10-02, the
fix-fix round's ruling 14). Switching halves with something in the body
asks first, and the title names the half that goes: `Discard the
words?` from the words stage's `Add pictures instead`, `Discard the
pictures?` from a pick stage's `Write words instead`, `Discard the
video?` from a clip's (jakob 2026-10-02, the residue round's Q4). The
body is `The rest of the draft stays.` — the reader loses only the half
they leave. `Discard` (quiet) and `Keep them` (filled) — `Keep it` over
the one clip — `DiscardConfirm`'s weighting; nothing behind the scrim
reads `Discard`, so the bare word cannot be misread. *Blessed, jakob
2026-10-02.*

## The already-published marker

**Reusing media never blocks** (jakob 2026-09-30). An author may publish
media that already stands in one of their own published posts, any
media kind; the composer's Details step marks it instead, with one soft
line under the media row in the honesty-marker ink `Edited` and `Still
settling` wear:

- `Already in your post from 12 September.` — the date is the matched
  post's publication date, always present, so the line never leans on
  that post having a title.
- The line is a door, in the tappable-marker form `Edited` wears
  (underline, quiet ink), and opens the post it names over the
  composer; Back returns to the composer with the draft as it was left.
  Checking costs one tap, and nothing asks a question: no dialog, no confirm step, no
  gate.
- Where several published posts match, the line names and opens the
  **earliest** — the origin, and stable: a later repost never repoints
  it.
- Only the author's own published posts count, a post the author
  signed that is still settling among them. A match in drafts alone, or
  in someone else's post, draws nothing.
- **The date reads the way the chronicle's datelines do** (*Change
  histories*): day and month in the viewer's locale conventions on the
  clients, English on the boards — `12 September` — with the year
  appended only when the post's year differs from the current one:
  `12 September 2025`.

The lines stand in `designs/canonical/behavior/ComposeDetails.md`, and
one board draws the marker (jakob 2026-10-06, the check round's 4;
backlog item 110). It adds no words: the line is the blessed one above.
**The door's accessible name is its own words**, `Already in your post
from 12 September.` — a text door is named by what it reads (*Names that
carry what the eye reads*, the K13 round), so no second name is minted.

## Change histories

The words of would-like #2 (post-MVP tree, 2026-09-22). Two kinds of
history — a content chronicle and a stance timeline — and one law under
both: **editing only ever adds**.

**The door.** `Edit history` — the ⋮ row, and the page's own title. Not
`History`: your own profile's ⋮ already carries that word for the
private list of what you have read, and the wallet has a History section
of its own. The row and the `Edited` marker's tappable form appear only
once a second version exists; a door onto a list of one teaches a reader
that the feature does nothing.

**The chronicle.**

- `Current version · signed 12 September` and `Earlier version · signed
  3 September` — the dateline over each version. `signed`, never
  `posted` or `saved`: a version is a record somebody put their key to.
- The tombstone keeps `Removed by its author`, the mark a removed post
  already wears, and carries its own line in the content's place: `A
  version stood here from 3 September. Its words and pictures were
  removed; the record of the change stays.`
- The foot of every chronicle: `Every version is its own signed record.
  Editing adds a new one on top — nothing is rewritten, and removing one
  leaves a mark in its place.` It is the additive law in the reader's
  words, and it is why no surface in this round draws a diff.

**The author's register.**

- `Remove the whole post` leads the page, under `Removes every version
  at once. Removing a single version leaves the rest standing.` The lead
  exists because the head never falls through: an author removing
  version after version ends with a post that still stands, wearing a
  mark.
- `Remove this version` rides the dateline of every version that still
  has a payload, the current one included — a word, not a button, this
  being a rare path. A tombstoned version's slot says `Already removed`
  instead, in `text-secondary` and not pressable: a finished act's word
  where the act would stand, the way the picked sheet says `Described`.
- The comment's register leads with `Remove the whole comment` under the
  post's own footnote. The profile's leads with `Remove every version`
  under `Removes the contents of every profile version at once. Your
  account, your handle and everything you published stay — this only
  empties the profile's history.` — the one kind whose removal can be
  mistaken for leaving, so the line names what it does not touch.
- A removed profile version keeps the handle beside the reserved disc and
  carries `A version stood here from 20 August. Its name, words, picture
  and address were removed; the record of the change stays.` — the post's
  tombstone line, naming the profile's own four fields. A removed comment
  version carries the post's line unchanged.
- The confirm is `RemoveConfirm` at version scale. Title `Remove this
  version?`; body `Its words and pictures leave every reader's view, and
  a mark stays in their place. The other versions keep standing. If this
  is the current version, the post shows it as removed — an earlier
  version never takes its place.`; `Remove version` (quiet) and `Keep
  it` (filled). The last sentence is the one a reader cannot guess, so
  it is spelled before the act rather than explained after it.
- The nouns swap per kind, nothing else moves (jakob 2026-09-23). The
  comment version's body reads `…the comment shows it as removed…`; the
  profile version's opens `Its contents leave every reader's view` and
  closes `…the profile shows it as removed…`. The whole-comment confirm
  is the post's `RemoveConfirm` body with `…along with every earlier
  version's, and the comment's spot in its thread stays with it.` The
  profile's `Remove every version` confirm reads `The contents of every
  profile version leave every reader's view at once, and marks stay in
  their place. Your account, your handle and everything you published
  stay.`

**A historic version, opened.** `A historic version — changed 12
September.` on the banner's own panel, with `See the current version`
under it — the same two lines over a words version and a picture version. The marker's own
accessible name in its tappable form is `Edited — see the edit history`.

**The stance timeline.** A stance IS a history, so this surface only had
to be opened.

- `As it stands` labels the standing; the face and the `cg-exact` pair
  read it.
- The sum in plain words, because the fold clips: `Built from 27 picks
  over three years — more weight than the dial can show.` The exact raw
  sum rides a `cg-exact` tail — `+27.40 / +26.10 before the cap` — so
  the digits paint only in geek mode while the sentence stands in both.
- **The sum sentence's rules, for any count of picks and any span.**
  - Shape: `Built from {N} picks {period}[ — more weight than the dial
    can show].`
  - `{N}` is numerals. One pick is its own line, `One pick, {date}.`,
    with no sum clause and no tail — a single record IS the sum, and its
    pair is the one the standing above already reads.
  - `{period}` runs from the oldest pick to the newest and is spelled in
    words. Under a month the picks came quickly and it says `in`: `in
    {n} days` below two weeks (`in seven days`), `in {n} weeks` from two
    weeks (`in two weeks`). From a month on they were sustained and it
    says `over`: `over {n} months`, then `over {n} years` from a year
    (`over three years`). Whole units, rounded down. Every pick on one
    day: `today` — and `on {date}` when that day is not today.
  - The weight clause ` — more weight than the dial can show` appears
    ONLY when the raw sum passes the dial on either axis (|Σp| > 1).
    Within the dial the sentence ends at its period: `Built from 3 picks
    in two weeks.`
  - Geek register (`cg-exact`): `{pd} / {pi} before the cap` when the
    sum clipped, `{pd} / {pi} summed` when it did not. The spoken twin
    carries the same words and the same pair, axis by axis.
  - The drawn cases: 27 picks across three years, raw +27.40 / +26.10 —
    `over three years`, clause, `before the cap`; 4 picks from 5 to 12
    September, raw +2.40 / +1.50 — `in seven days`, clause, `before the
    cap`.
- **The timeline's "?"** — `How opinions build`, on both timeline
  sheets' title row, opening a plain dialog:
  An opinion is not one number — it is every pick ever signed from one
  side toward the other, added up. Each row here is one signed pick,
  exactly as it was made. / The dial only reaches so far, but the sum
  underneath keeps counting — so walking something back takes as many
  picks as building it did. And walking back is not deleting: a pick in
  the other direction is one more signed record, and the whole history
  stays readable, right here.
- A row is the face it was cast at and the date it was signed. A
  counter-record stands in the list at its own date wearing `Walked
  back`, the system's own word: severance is records, never an absence.
- The value readout that opens one carries `See how this opinion built`
  where a row splits, and the pad's label line becomes `Current opinion ·
  see how it built`. Authoring doors are faces and fields; a history
  door is a readout.

## Explore's carried-over words

*Carried over — blessed by use (jakob 2026-10-06)*, recorded so the
registry is whole: the field's placeholder `Search people, posts, tags…`
and, under it, the past queries' section `Recent` (`Explore`); a tag
result's second line `tagged by @sol` (`ExploreSearch`,
`ExploreFilter`); the line that starts what is still out of reach,
`Beyond your reach — newest first` (`ExploreSearch`); a query nothing
carries, `Nothing carries that name.`, the line alone (`ExploreNone`;
jakob 2026-11-12); and the results' "?", named `How searching works`, over
the *Searching* dialog.

**The result sections' captions** (jakob 2026-11-11, *blessed*): a
section of an answer stands under its own quiet caption, `SectionLabel`'s,
the one `Profiles` already wore — `Profiles` · `Tags` · `Posts and
comments`, in the answer's order (`ExplorePerson`, `ExploreSearch`,
`ExploreFilter`) — where more than one kind stands in the answer, Posts
and Comments counting as two; a single kind standing alone takes none,
and what stands decides, never what the filter names (jakob 2026-12-16,
points 3 and 27). The people's and the tags' sections hold three and
close with `See all profiles` and `See all tags` only beside another
section; standing alone, each holds everything it matched. History's
and Saved's searches follow the same rule for their `Profiles` and
`Tags` sections, their content standing under no caption of its own
(`HistorySearch`, `SavedSearch`; jakob 2026-12-16, point f).

## The search-scope line

From backlog item 105's ruling (readme §13, the indirect kinds are
scope-served): with Comments — v1.0.0's indirect kind; Messages and
Offers rejoin it with their slices — selected and no
scope in the query, the results region carries one quiet line where
results would stand — the way, not an apology:

- `Found through people and tags — start with @handle or #tag.`
  **Drawn** on `ExploreUnscoped`, as the results region's empty state.
  *Blessed (jakob 2026-10-06).*

## The drawn gaps' words

Round 24's strings (readme §13, *Round 24, the drawn gaps*), each *new
2026-10-29, blessed (jakob 2026-11-10)* unless it reuses a line blessed
before, which is named:

- **The pickers at the batch's ten**: `Up to 10 citations per post.` ·
  `Up to 10 citations per comment.` · `Up to 10 tags per post.` · `Up to
  10 tags per comment.` — above the dimmed rows, a fact in the quiet
  register (`ReferencePicker`, `TagPicker`, the `state` chip's `cap`).
  **A cap dims** (round 25): it is a standing refusal, and a standing
  refusal is shown — the locked look's visible half (round 16), where an
  in-flight wait never dims (*In-flight labels*). The dimmed rows take no
  tap, because the line above them already says why; the staged rows' ×
  stays live, which is how room comes back. A picker's read with no
  answer says the house line's noun form over `Retry`, `Can't reach the
  server — tags can't load right now.` (`TagPicker`) and `Can't reach the
  server — results can't load right now.` (`ReferencePicker`), *new
  2026-10-29, blessed (jakob 2026-11-10)*; an empty
  list and a read in flight say nothing.
- **Invites' empty halves**: `No applications waiting.` · `No live links.`
  (`Invites`' `sections` chip). A refused copy of a link is silent: no
  `Link copied`, no line and no `Retry`, the link whole on its card (jakob
  2026-12-08).
- **Notifications' read with no answer**: `Can't reach the server —
  notifications can't load right now.` over `Retry` — the noun form
  `ProfileUnreachable` blesses; `Loading…` and `Couldn't load more` ·
  `Retry` are blessed.
- **A kept feeling's seal row**: `Feeling` — the acts card's family word
  for a pick on a topic, beside `Opinion`; the review's row reads `Tag`
  under the name.
- **The search field's ×**: `Clear search`.
- **A held topic whose name was removed** reads the blessed `Removed under
  the platform's rules` in its name's place.

## Chats

The words of would-like #3 (post-MVP tree, 2026-09-23: the base boards
and the round's completion).

**The page.** `Chats` titles it; the faces are `Your chats` and `All
chats`, a two-cell row named `Which chats` for the ear. The floating
button is named `New chat` — a noun, `Invites`' split kept — and wears
no word.

**The "?" — `How chats work`**, a plain dialog:
Chats are public: anyone can read a chat and see who is in it and who
talks to whom. The lock beside the field encrypts the message you are
writing, so only the chat's members can read its words — everyone can
still see that it was sent. / Sending signs the message in your name,
like any post. Press and hold the send arrow to see exactly what you
sign. A sent message never changes — a correction is the next message.

**A row on your list.** The last message's words, prefixed in a group by
the sender's display name and a colon (`Mira Voss: Six it is.`), by
`You:` for the reader's own, and bare in a 1:1. An encrypted message the
reader holds the key for previews its words like any other; one they
cannot open previews as `An encrypted message` after the lock, named
`End-to-end encrypted` for the ear. A muted chat's mark is named `Muted`
for the ear. Ages speak the ladder (`35m`, `1d`).

**A chat's options** (long-press a row): the sheet is titled by the
chat's name and named `{chat} — chat options` for the ear; `Mute`
(`Unmute` on a muted chat) and `Chat details`. The message's sheet is
named `Message actions`.

**The explorer.** The switch is `Hide chats you're in`, on. The join
speaks the chat's policy: `Join` (open), `Ask to join` (on request); an
invite-only chat's slot says `Invite only`, and a chat the reader is in,
shown once the switch is off, says `Member`.

**The thread.**

- The header's door is named `{chat} — chat details`; the way back is
  `Back to your chats`, or `Back to all chats` from the explorer.
- A bubble's time is the clock (`08:40`, in the device's own 12/24-hour
  form), and a day divider names the day in the dateline's words (`22
  September`) — never `Today` or `Yesterday`. See *Ages* for the
  exception this is.
- The encrypted mark is named `End-to-end encrypted` for the ear;
  nothing is printed beside it.
- The notice for a message the reader holds no key for: `An encrypted
  message — you don't have the key to read it.`, with `Show the
  encrypted text` under it.

**A message's acts** (long-press a bubble), in order: `Save`, `Cite in a
new post`, `Give your opinion`, `Reply`, `Cited by`, `Opinions on this`,
`License terms` — the comment menu's words, with the two a bubble cannot
wear on its face added. No `Edit`, ever.

**Read from outside.** The foot is `Ask to join` or `Join` by the
chat's policy; an invite-only chat's foot says `Invite only — a member
can invite you.`

**Starting a chat.**

- The picker is titled `New chat`, its field `Search people`, its head
  row `New group chat`; the group picker is titled `New group chat`, its
  way back `Back to new chat`, its forward action `Next`. A staged
  person's × is `Remove {name}`, `StagedReference`'s own words.
- Someone you already share a 1:1 with: title `You already have a chat
  with {name}`, body `Carry on where you left off, or start a separate
  chat — you can have more than one with the same person.`, `Start a new
  chat` (quiet) and `Open that chat` (filled).

**The foot.**

- The field is labelled `Message`.
- The lock toggle is named `Encrypt end to end` and pressed or not; the
  fill says the state.
- The send arrow is named `Sign and send` — the seal's rule that the
  label names the act.
- The first send's quiet line: `Sending signs the message in your name.
  Press and hold the arrow to see what you sign.`
- The keyboard board's slab says `The device's own keyboard` — a board
  device, never product copy.

**What you sign, for one message** (press and hold the arrow): the
sheet is `What you sign` with the seal's `How signing works`; the acts
card reads `Message` · the words · `1 thing, signed`; the facts are
`Into` · `{chat}`, `Encrypted` · `No — anyone can read it` (`Yes — only
members can read it` when the lock is on), `License` · `Public domain —
your default`, `Your opinion` · the readout; the act is `Sign and send`.

**The founding.** `New group chat` titles it; its way back is `Back to
the people you picked`. `Choose a picture`; `Name` and `Description`,
each `Optional`; the picked people said back as `Inviting Ada Okonkwo
and Tobias Lindqvist.` The group `Who can join` holds three choice rows:
`Open` · `Anyone can join straight away.`, `On request` · `Anyone can
ask to join.`, `Invite only` · `Only people who are invited can join.` —
each line says what a joiner meets and never who decides, because
governance ships silently. `Invite only` starts chosen. The forward
action is `Next`.

**The founding's seal.** `What you sign`, the leave named
`Leave — nothing is started`; the chat shown back as `Low-tide walks` ·
`A new group chat — invite only.`; the acts card `Chat` · the name and
`Invitations` · the names, `3 things, signed together`; the fact `Who can join` · `Invite only`; the
line `A chat is public: its name, who is in it and who talks to whom
are there for anyone to read.`; the act `Sign and start the chat`.

### Chat details

Round B1's words (post-MVP tree, 2026-09-23).

**The details.** The page is titled `Chat details` — the row menu's word
and the header door's (`{chat} — chat details`); its way back is `Back to
the chat`. Under the name, the policy in one line, the founding seal's
sentence without `new`: `A group chat — invite only.`, `A group chat —
anyone can ask to join.`, `A group chat — anyone can join.` — each says
what a joiner meets, never who decides. The opinion anchor is named
`Give your opinion on {chat}`. The actions row's second act is `Edit
chat` for a member, `Ask to join` or `Join` for a reader outside.

- The doors: `Media in this chat` and `Edit history` — the
  change-histories round's door word, kept for a chat. Search is not a
  row: it is the thread header's glyph, named `Search in this chat`.
- `Open decisions` labels the section; empty, it says `Nothing is being
  decided.`
- `Members` labels the list; `Add people` heads it for a member. A
  row's trailing word is its role: `Admin`, `Moderator`, `Member`. The
  reader's own row reads `@sol · you`; a Collective's `@rowingclub · a
  collective`; an invitee who has not joined `Invited — hasn't joined
  yet`, with no role. For a member the role word is a door, underlined,
  and named `{Role} — change the role` for the ear (`Admin — change the
  role`); a reader outside hears the plain word.
- `Mute this chat`, a switch, with `No push for its messages. It keeps
  its place and its dot on your list.`
- `Leave this chat`, alone at the foot, quiet at rest.

**Editing the chat.** `Edit chat` titles it; its way back is `Back to
chat details`. `Change picture`; `Name` and `Description`, each
`Optional`; `Save`. The seal: `What you sign`, the leave
`Leave`, the "?" `How signing works`; the chat shown back as `Coast
walkers` · `Name, picture and description — one change to the chat.`;
the acts card in three rows — `Change` · `A new description`, `Chat` ·
`Coast walkers`, `Your opinion` · `For the change` (spoken `1 change`,
`1 link to the chat`, `1 opinion`) — totalled `3 things, signed
together`, the founding seal's
own total (jakob's fix pass: the proposal's anchor, its reference to the
chat and the proposer's own ballot, named in the reader's words and
never as proposal, ballot or tally); the line `The change is public, and the chat's earlier
versions stay readable in its edit history.`; the act `Sign the change`
— the profile seal's own words.

**The chat's edit history.** `Edit history` titles it, back `Back to
chat details`. Versions keep the chronicle's datelines (`Current version
· signed 18 September`) and show the policy line under the name. The
events between them are one plain sentence each, the actor first — `Sal
Torres left`, `Harbour Rowing Club joined`, `Mira Voss invited Harbour
Rowing Club`, and `You invited Ada Okonkwo` for the reader's own — with
the date in the dateline's words on the trailing edge, and a leave's
parting reason quoted on the line under it. Every version carries the
author's register's `Remove this version` on its dateline — for every
member, because a chat has no author — and a removed one keeps its row
with `Already removed` in the act's slot.

**Search in this chat.** The thread header's glyph opens it, named
`Search in this chat`. Titled the same, back `Back to the chat`, the field `Search messages`. The note under the field: `Only
messages sent without the lock are searched — an encrypted message's
words open on members' devices and nowhere else.` A result's first line
is the sender (`You` for the reader's own), its second the message, its
edge the ages ladder.

**Media in this chat.** Titled `Media in this chat`, back `Back to chat
details`; no other words — the tiles carry their authors' descriptions,
and the clip's disc keeps `Turn sound on`.

**Leaving.** The dialog: `Leave {chat}?`; `It leaves your chats. You can
still read it the way anyone can, but you can't write in it, and what
its members encrypt from now on stays closed to you.`; `Leaving is
signed, and it shows in the chat's history.`; the field `Why?` with
`Optional — shown in the chat's history` in its corner, the sensitive
sheet's own pairing; `Leave` (quiet) and `Stay` (filled). It promises
nothing about coming back, because whether a return needs a new
invitation turns on the chat's rules.

### Chat decisions

Round B2's words (post-MVP tree, 2026-09-23, with jakob's fix pass of
2026-09-24). The register: a decision is said as
what a person wants, then how many people agree so far. `Vote` is the
reader's own word for what they cast (jakob's, in the fix pass); proposal,
ballot, tally, quorum and weight stay off the screen.

**A decision waiting in the thread.**

- The sentence names the proposer and what they want, in full display
  names: `Mira Voss wants to remove Kel Moreau from the chat`; the
  reader's own reads `You want to change the chat's name, picture and
  description`; a role change `{name} wants to make {name} a moderator`; a
  removal `{name} wants to remove the version of 10 September`.
- The count is the people who agree: `2 of 5 so far`, `3 of 6 so far`. It
  never names a threshold and never promises how many it will take.
- The two words are `Disagree` and `Agree`, named `Disagree — {the
  sentence}` and `Agree — {the sentence}` for the ear. On a join request
  the act is `Approve` alone, named `Approve — Sal Torres asks to join`.
- The card's words are a door, named `{the sentence} — see the decision`.
- A card the reader has voted on shows a readout, not a button: `You
  agreed` or `You disagreed` where the two words stood, and the whole card
  is the door, named `{the sentence}, {count}, You agreed — see the
  decision`. The reader's own card always reads `You agreed`.
- Settled, a card becomes one line saying what is now true. Passed: `Tobias
  Lindqvist is now a moderator`, `Kel Moreau was removed`, `The chat is
  now called “Salt prints”`, `Sal Torres's request was approved`, and for
  the requester `Your request was approved`. Failed: `The chat kept its
  name`, `Kel Moreau stays in the chat` — what stayed, never "rejected" or
  "voted down".
- A join request: `Sal Torres asks to join`, the request's message quoted
  under it; the requester's own card `You asked to join`.

**The vote's small seal.** The sheet `What you sign` with `How signing
works`; one sentence — `You agree that Kel Moreau should be removed from
the chat.`, `You disagree that Kel Moreau should be removed from the
chat.`, `You approve Sal Torres joining the chat.`, or for a withdrawal
`You take back your vote on changing the chat's name, picture and
description.`; the line `Your vote is public, and it is yours to change or
take back later.`; the act `Sign and agree`, `Sign and disagree`, `Sign and
approve` or `Sign and withdraw`.

**A decision, opened.** Titled `Decision`, back `Back`. The sentence as
its heading, and under it `Proposed by you on 20 September · open` (`Proposed
by {name}` for someone else's; `passed on {date}` or `failed on {date}` once
settled). The sections `If it passes` and `The chat now`; the proposed
picture on its card is a door named `Open the proposed picture`. `Votes`, over `3
agreed · 1 disagreed · 2 haven't voted`; each row the voter, the date they
voted (`you · 20 September` for the reader's own), and `Agreed` or
`Disagreed`; under the list `Every vote is a public record. Each person's
newest vote is the one that counts.` Geek mode adds `· by role 3 for, 3
against — 6 of 14 cast (admin 5, moderator 3, member 1); either side past
half the cast settles it`, spoken in both modes as `By role — admin 5,
moderator 3, member 1 — 3 for and 3 against, 6 of 14 cast; either side past
half of the cast settles it`. `Your vote`, over `You agreed when you
proposed it, on 20 September.`, with `Disagree instead` and `Take back your
vote`. The change act names the other direction: `Disagree instead` over an
agreement, `Agree instead` over a disagreement.

**Open decisions, filled.** Each row is the card's sentence over its
count, with the two words under them at the row's edge — or, once the
reader has voted, `You agreed` at the count line's end inside the door. The
door is named `{sentence}, {count} — see the decision`, with `, You agreed`
before the dash on a voted row.

**Adding people.** Titled `Add people`, back `Back to chat details`, the
field `Search people`, the forward action `Next`; under the list `People
already in the chat, or already invited, aren't listed.` The seal: `What
you sign`, the leave `Leave — nobody is invited`; the chat
shown back as `Coast walkers` · `Inviting two people into the chat.`; the
acts card `Invitations` · the names, `2 things, signed together`; the line `An invitation is public and
vouches that they belong here. They join only if they accept.`; the act
`Sign and invite`.

**The foot of a chat you are not in yet.** Invited: `Mira Voss invited
you.` over `Join`. Asked: `Your request is sent — you can join once it's
approved.` Approved: `Join` alone, under the outcome line.

**Joining's seal.** The sheet `What you sign` with `How signing works`;
the acts card `Joining` · the chat · `1 thing, signed` (spoken `1 join`);
the route's fact row — `Invited by` · `Mira Voss`, `Your request` ·
`Approved`, or `Who can join` · `Anyone`; `Your opinion` · the readout;
the line `Joining is public — your name joins the member list. Encrypted
messages sent before you join stay closed to you.`; the act `Sign and
join`.

**A member's role.** The sheet is titled `{name}'s role`; the rows
`Admin`, `Moderator`, `Member`, the current one chosen; under them `The
chat decides roles together. If your say is enough, the change is made at
once; if not, it waits in the chat until enough members agree.`

**Removing a chat's version.** `Remove this version?`; `Its name, picture
and words leave every reader's view, and a mark stays in their place. The
other versions keep standing. If this is the current version, the chat
shows it as removed — an earlier version never takes its place.`; `The
chat decides this together. If your say is enough, it's removed at once;
if not, it waits in the chat until enough members agree.`; `Remove
version` (quiet) and `Keep it` (filled) — the post's confirm with the
nouns swapped and the chat's paragraph added.

**The fourth removal mark.** Next to the three already in use: `Removed
by the chat's decision` — `Its members decided to take it down. The
decision is public.` A chat has no author, so the author's mark would
name nobody, and the platform's would dress the members' choice as a
verdict. A removed chat version reads `A version stood here from 10
September. Its name, picture and words were removed; the record of the
change stays.`

### Chats across the product

Round B3's words (post-MVP tree).

**The reaction trace.** No printed word: the faces and the count of people
(`👀🍿🙂 3`). Named for the ear `Opinions on this — {n} people: {the faces'
words}; {the pairs}. See who` (`1 person` at one), the pairs spoken in both
modes; geek mode paints the pairs after the count, `+N more` past three.

**The reply.** The strip reads `Replying to {name}` over one line of the
message; its × is `Cancel the reply`. A landed quote is the sender's name
over one line, named `Replying to {name}: {line} — go to the message`; the
reader's own quoted message is `You`. A removed message's quote reads the
mark's first line, `Removed by its author`.

**The mic and the recording.**

- The mic is named `Record a voice message`; a
  tap starts the recording — no gesture has words, because none exists.
- Recording: the length is a live timer named `Recording, 0:14`; `Describe`
  at its line's end; `Delete the recording` (the `delete` glyph), the lock
  toggle's own `Encrypt end to end`, `Pause the recording`, and the arrow's
  `Sign and send`. The line: `Not encrypted — anyone can hear it. The lock
  beside delete encrypts it.`, or `Encrypted — only the chat's members can
  hear it.`
- Paused: the length reads `0:22 · Paused`, the timer named `Recording paused
  at 0:22`; the middle control is `Keep recording`, and it extends the same note.

**A message's opinions.** The pad is the ordinary pad, named `Opinion pad for
{sender}'s message`. The sheet is titled `Opinions on this message` (the
post's `Opinions on this post`, one noun over), its rows the opinions page's.

**The seals' opinion.** The row stays `Your opinion`; its value is the
pressable face, named by the control's own words (`Your opinion on {chat}: …`).
The message's own seal adds `Adjust`, the compose seal's word.

**A voice note.** The play control is named `Play — {the author's
description}`, or `Play — Voice message, 0:42` where there is none; the
scrub line `Position in the voice message`, its value spoken as
"0:00 of 0:42", the Seek row's shape. The
length prints tabular, `0:42`.

**Encrypted media, no key** — the text notice's family, the verb fitted to
the kind:

- `An encrypted picture — you don't have the key to see it.`
- `An encrypted clip — you don't have the key to play it.`
- `An encrypted voice message — you don't have the key to hear it.`

No `Show the encrypted …` for media.

**Pending and didn't land.** A settling bubble reads `Still settling ·
08:52`. The notice: `Your message didn't land`; `“{the words}” couldn't finish
settling. Nothing was spent.`; `Dismiss` (quiet) and `Try again` (filled) — the word people are used to
(jakob 2026-09-24). It returns the words to the field, and the next send
is the trying: nothing is re-signed on the tap.

**Removing your message.** The own menu adds `Remove` among the acts. The
dialog: `Remove this message?`; `Its words and anything it carries leave
every reader's view. A visible mark stays in their place — “Removed by its
author” — and replies to it keep pointing there.`; `This is immediate and
permanent.`; `Remove` (quiet) and `Keep it` (filled). The mark's second line
for a message: `Its place in the chat stays, and so do the replies to it.` The
platform's mark is unchanged: `Removed under the platform's rules` — `A passed
proposal removed it. The decision is public.`

**A post sent into a chat.** Every share glyph opens the sheet; its name for
the ear stays `Share {target}`. The sheet is `Send to a chat`; the field `Search
your chats`; the head row `Share outside CoGra`; the foot's field `Message`, cornered
`Optional`; the line `Sends one message into {chat}, pointing to this post.`,
and with the lock on it adds `The lock seals your words, never which
post you sent.` Signed, the snackbar says `Sent
to {chat}` with `Open`. In the bubble the post reads as its reference row, its
title over `{author} · a post`.

**Asking to join.** The sheet `What you sign` with `How signing works`; the
acts card `Asking to join` · the chat · `1 thing, signed` (spoken `1
request`); the field `Message`, cornered `Optional — the chat can read it`;
`Your opinion` · the readout; the line `Your request is public. Once it's
approved, joining is yours to do.`; the act `Sign and ask`. The reader's own
card quotes their message under `You asked to join`.

**Inviting, with a message.** On the invite seal, the field `Message`,
cornered `Optional — public, with each invitation`. The invitee's foot quotes
it under `{name} invited you.`

**The explorer's invited word.** `You're invited`.

**Search and Saved.** A chat result's second line is its policy line. A saved
message's row is the message's words, the sender's handle beside them, and
`in {chat}` under them.

**The notification rows.** `@mira invited you to {chat}` with the invitation's
message quoted as the second line; `@saltorres asks to join {chat}` with the
request's message; `{chat} approved your request to join`. Push says the same words.

**The feed cards.** On the real card, with the card's own words: no `Join`
and no `Open in the chat` on a card. The message card's author line is the
sender's chip then `· in {chat}`; its
body is the message as a bubble with its clock. The chat card's author line is
the chat's name with its kind mark, named `a chat` for the ear, over the
policy line (`A group chat — anyone can join.`); its body is the last message
as a row, the sender over the words.

**Push.** The page's board is titled `Push notifications · the kinds and their
defaults`. Three rows join `Announced right away`: `Invitations to chats`,
`Requests to join your chats`, `Your requests to join approved`. A `Chats`
group holds `New messages`, footnoted `A muted chat stays quiet here — mute
one from its details or by holding its row.` A message's push: the chat's name
as the title (the sender's in a 1:1) and the preview row's words as the body
— `Mira Voss: Six it is.` — or `An encrypted message` where the device holds no
key.
