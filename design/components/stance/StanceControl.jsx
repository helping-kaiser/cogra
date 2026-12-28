import React from "react";
import { buttonStyle, BUTTON_CLASS } from "../core/Button.jsx";
import { Icon } from "../navigation/Icon.jsx";
import { nameInLine } from "../people/ActorChip.jsx";
import { Snackbar } from "../core/Snackbar.jsx";
import { JoinPrompt } from "../core/JoinPrompt.jsx";
import { StancePad, STANCE_AXES } from "./StancePad.jsx";
import { StanceAlternates } from "./StanceAlternates.jsx";
import { SeveranceConfirm } from "./SeveranceConfirm.jsx";
import { EmptySignConfirm } from "./EmptySignConfirm.jsx";
import { PendingMarker } from "../honesty/PendingMarker.jsx";
import { SigningPending, TransportError } from "../honesty/TransportError.jsx";
import { NoticePanel, NoticeLine, NoticeBand } from "../honesty/NoticePanel.jsx";
import {
  bundleReadout,
  clampPair,
  EMPTY_PICK_LABEL,
  formatStancePair,
  helpKey,
  HelpLine,
  localLanding,
  ORIGIN,
  padHelp,
  RESTING_FACE_EMOJI,
  severanceWords,
  signedLine,
  StanceLandingLine,
  StanceStanding,
  TAP_DEFAULT,
  unreachableHelp,
  WRITE_RULE_WORDS,
} from "./StanceReadout.jsx";

/* CoGra's SIGNATURE INTERACTION (readme §8; guidelines/stance-control.md).
   Everything in this file is a rule from those, not a preference:

   AT REST the target shows the current opinion — face, words, and the folded pair.
   A viewer with no opinion yet sees a MUTED, TRANSLUCENT face: the same control at
   rest, visibly waiting to be given a value, never a bare word and never the shrug
   a zero opinion owns.

   A TAP OPENS THE PAD (jakob's ruling, the geek round). The light gesture — the
   one a thumb gives by accident — costs nothing and signs nothing; it blooms the
   pad at ONE FIXED SPOT, the lower centre of the viewport, the same place every
   time. Muscle memory is part of the control.

   PRESS AND HOLD 500ms SIGNS THE DEFAULT, the modest positive (+0.1, +0.1)
   verbatim. THE PRICE IS ACCEPTED DELIBERATELY: the shortcut that spends a
   signature is the one that takes a held finger, and the gesture nobody gives by
   mistake is the only one allowed to act by itself.

   THE HOLD SHOWS IT COMING (the K13 round). From the press, a ring fills
   around the face over the 500ms — `primary`, clockwise from twelve o'clock —
   so the reader sees the threshold before the signature spends; lifting
   before it closes leaves the ring and the signature both unspent. At the
   commit, Android gives the platform's long-press haptic, its one pulse
   (readme §4, *Haptics*); the web gives none. `holdProgress` draws the ring
   at a fixed fill for a board (`RowSigning`'s `hold` chip).

   THE HOLD IS NEVER SILENT, AND IT WAITS FOR ITS SIGNATURE (jakob, the failure
   pack: signed acts are pessimistic). A gesture that stages a priced act must
   never be silent, because silence reads as failure and invites the same act
   again — so the anchor goes inert at the hold, and THE RING THAT FILLED
   DURING THE HOLD STAYS CLOSED AROUND THE FACE while the signing runs (jakob
   2026-11-17, impl 354, his A23: "the card jump/extend a bit downwards …
   should also be removed"): no line stands under the face for a hold's
   wait, so the card never grows, and `Signing…` is spoken from a visually
   hidden status once 200ms pass without an answer, so a quick answer is
   never announced. The resting target moves to the new opinion when the
   signature is taken, the ring goes, and a snackbar confirms it. If
   it is not taken, the face never moved: the row carries `SigningPending`'s
   row line with `Retry` — the hold has no surface of its own to re-raise, and
   the Snackbar charter keeps errors off the snackbar.

   SET WAITS THE SAME WAY. The pad stays open until the signature is taken:
   past 200ms `Set` reads `Setting…` and goes inert, never dimmed. A signing
   that fails leaves the pad where it was, at the pick, with the fault line
   above the commit row and `Retry`, outlined, in Set's slot — a failed signed
   act re-raises its own surface, and here the surface never went away.
   ONCE SET IS PRESSED THE ACT IS DONE: NOTHING CANCELS IT (jakob 2026-11-11).
   The way out only closes the pad, so the reader need not wait. From the
   press itself the button that read `Cancel` reads `Close`, in the same
   place — the one exception to the 200ms law, since a way out that still
   said Cancel would mislead — while Set keeps its own label until 200ms pass
   and then reads `Setting…`. Close, a press outside, Back and Escape all
   close the pad. Closed, the act goes
   on and its wait moves to the target's row as a hold's does — the closed
   ring around the face, `Signing…` spoken only (round 51, act 2),
   then the face and the snackbar, or, not signed, the face as it was and the
   pick a row on the `Didn't sign` page, whose Retry asks the same pick again
   (jakob 2026-11-30, 16b + 22). A Set the reader regrets is walked
   back afterwards. THE ALTERNATES
   WAIT THE SAME WAY (ask 14): their commit reads `Signing…`, a fault keeps
   them up with `Retry` in its slot, and the write rule's notice takes the
   landing line's and the action row's place, as on the pad.

   THE PAD IS THE TEACHER (the check round's Q6, jakob 2026-10-06). The
   account's first-ever pad open carries `Nothing is signed until Set.` in the
   shell's `padNote` slot, wherever that pad opens (B8); the press-and-hold
   shortcut stands in the pad's help, never on the pad (jakob 2026-11-12,
   `VouchBackPad.md`). A reader who has found the pad has already found
   everything they need, and the help says the hold is faster.

   RELEASING THE FINGER NEVER COMMITS. Release parks the pick and leaves the pad
   open; an explicit SET commits; CANCEL or a press outside stages nothing. An
   accidental lift must never sign a priced act.

   THE PAD OPENS AT THE DEFAULT, +0.10 / +0.10 (jakob 2026-10-05, the
   collected brief's D7) — the hold's own modest positive, so `Set` on a pick
   never moved signs exactly what the hold would, and never a (0, 0) that
   reads as `Nice` and asks to walk back nothing.

   THE WALK-BACK ASKS OVER THE PAD (jakob 2026-10-05, B10). Both routes to
   (0, 0) — `Walk it back`, and a pick that nets the bundle there — raise
   `SeveranceConfirm` with the pad still parked beneath it, so `Keep it`
   returns to the pick as it was; only the confirmed walk-back closes the
   pad. ITS COST IS COUNTED THE WAY IT SIGNS (jakob 2026-10-05, P5): the explicit route
   stages `severanceCost` counter-records, ⌈max(|Σd|, |Σi|)⌉ of the raw sums,
   and the pick route signs exactly one record, `1 thing`.

   A (0, 0) WITH NOTHING STANDING IS NOT A WALK-BACK (jakob 2026-10-21, seam
   242). A pick landing (0, 0) while the bundle holds no record, or is already
   walked back, has nothing to walk back: it asks `EmptySignConfirm` over the
   parked pad instead, and `Set it anyway` signs the one record like any
   other: it counts, the bundle stays at (0, 0) and is not severed, and the
   ordinary snackbar answers. An ask, never a block — Set stays enabled. Where
   the opinion vouches its target in (`vouchesIn`), the ask warns harder and
   the vouch-in still proceeds.

   THE CONTROL OWNS ITS TOUCHES. Nothing it receives reaches the card behind it:
   opening the pad must never also open the post.

   IT NEVER PREVENTS A CHOICE. The whole square is reachable, corners included. A
   pick that nets the bundle to (0, 0) is confirmed, not refused.

   This recreation folds locally and keeps its own bundle in state, so it
   answers at once — there is no backend here to wait for. The product asks the
   backend for the authoritative projection before signing, and its answer is
   what the in-flight states above wait on; `signing` draws them. */

export const LONG_PRESS_MS = 500;

/* THE HOLD'S RING: M3's determinate circular indicator — a 40px circle, a 4px
   active stroke in `primary`, no track — drawn around the face, from twelve
   o'clock at the press; under reduced motion it still fills, because it is a
   reading of the time left (blessed as drawn, jakob 2026-10-05). `progress`
   is 0–1; `live` lets it fill itself over the hold. */
const HOLD_RING_PX = 40;
const HOLD_RING_STROKE_PX = 4;
function HoldRing({ progress = 0, live = false }) {
  const r = (HOLD_RING_PX - HOLD_RING_STROKE_PX) / 2;
  const circumference = Math.round(2 * Math.PI * r * 1000) / 1000;
  const offset = Math.round(circumference * (1 - progress) * 1000) / 1000;
  return (
    <svg
      aria-hidden="true"
      width={HOLD_RING_PX}
      height={HOLD_RING_PX}
      viewBox={`0 0 ${HOLD_RING_PX} ${HOLD_RING_PX}`}
      style={{ position: "absolute", left: "50%", top: "50%", transform: "translate(-50%, -50%) rotate(-90deg)", pointerEvents: "none", overflow: "visible" }}
    >
      <circle
        cx={HOLD_RING_PX / 2}
        cy={HOLD_RING_PX / 2}
        r={r}
        fill="none"
        stroke="var(--primary)"
        strokeWidth={HOLD_RING_STROKE_PX}
        strokeLinecap="round"
        strokeDasharray={circumference}
        strokeDashoffset={offset}
      >
        {live && <animate attributeName="stroke-dashoffset" from={circumference} to="0" dur={`${LONG_PRESS_MS}ms`} fill="freeze" />}
      </circle>
    </svg>
  );
}

/* The write rule's words at the pad's and the row's scale (copy-voice,
   *Faults by code*) — `WRITE_RULE_WORDS`, shared with the alternates and the
   two dialogs raised over the pad. The "?" is the seal panel's own dialog,
   named by its title. */
const WRITE_RULE_TITLE = WRITE_RULE_WORDS.title;
const WRITE_RULE_PAD_FACT = WRITE_RULE_WORDS.padFact;
const WRITE_RULE_HELP = WRITE_RULE_WORDS.help;
const WRITE_RULE_ROW = WRITE_RULE_WORDS.row;
/* The key-absent notice's words at the pad's scale (`PadKeyAbsent`, the
   key-loss round): `ComposeKeyAbsent`'s panel, its "?" the pad's own `Your
   key` dialog. */
const KEY_ABSENT_TITLE = "Your key isn't on this browser";
const KEY_ABSENT_HELP = "Your key";
const KEY_ABSENT_LINES = [
  "Signing needs your key, which isn't in this browser — the write waits as pending.",
  "Restore the key with your recovery code to finish.",
];
/* AN ACCOUNT THAT CAN NEVER SIGN AGAIN (jakob 2026-12-03, question 13 (a);
   `FeedLockLost`): the pad's notice says the standing card's own title and
   sentences, with no `?` (its `Your key` text promises a restore) and no
   control in it. The card's words in the key notice's panel: round 82's
   proposal, blessed by jakob 2026-12-03. */
const KEY_GONE_TITLE = "This account can't sign anymore";
const KEY_GONE_LINE = "Its only key is gone, and CoGra can never reissue it. You can still sign in and read, change your password and remove what you posted — or delete the account.";
/* AN ACT TOWARD THIS TARGET IS HALF SIGNED (jakob 2026-12-28, answers 143):
   signed once on this device, its approval never sent. The notice asks the
   reader to sign it or drop it before anything new, and names the act. */
const HALF_SIGNED_LINES = {
  halfOpinion: "Your last opinion here didn't finish signing. Sign it or drop it first.",
  halfWalkBack: "Your last walk-back here didn't finish signing. Sign it or drop it first.",
  halfVouch: "Your last vouch here didn't finish signing. Sign it or drop it first.",
};
/* A comfort's revert, said on the row (copy-voice, *Faults by code*). */
const COMFORT_FAILED_ROW = "That didn't go through.";
/* A hold that got no word back, said on the row in the house's no-word-back
   sentence (copy-voice, *Faults by code*; jakob 2026-12-03, question 36; on a
   card blessed 2026-12-04, question 4). */
const NO_WORD_BACK_ROW = "Can't reach the server — this may or may not have gone through.";
/* THE ROW LINE IN A HOST'S SLOT (jakob 2026-12-04, questions 4 and 19 (a)):
   the line a row-side `signing` value carries, drawn by a host that set
   `lineBelow` (`PostCard` and `CommentCard`, inside the card under the action
   row; the comment's since jakob 2026-12-07, point 5 (a)). The same
   words and vehicle as the control's own; nothing for a value that draws no
   line. */
export function StanceRowLine({ signing, onRetry = () => {} }) {
  if (signing === "failed") return <SigningPending row onRetry={onRetry} />;
  if (signing === "writeRule") return <SigningPending row quiet message={WRITE_RULE_ROW} />;
  if (signing === "comfortFailed") return <SigningPending row message={COMFORT_FAILED_ROW} onRetry={onRetry} />;
  if (signing === "noWordBack") return <SigningPending row wrap message={NO_WORD_BACK_ROW} onRetry={onRetry} />;
  return null;
}
/* The hold's spoken wait (round 51): the standard visually-hidden pattern,
   absolutely placed, so the row's column takes no gap for it and the card
   never grows. */
const VISUALLY_HIDDEN = { position: "absolute", width: 1, height: 1, padding: 0, margin: -1, overflow: "hidden", clip: "rect(0 0 0 0)", whiteSpace: "nowrap", border: 0 };

/* THE ANCHOR ON A MEDIA SURFACE (jakob, review rounds 1 and 2). On the stream
   the control sits on whatever the clip happens to be showing, where the card's
   quiet anchor disappears — the unset face worst of all. It becomes a GLYPH IN
   THE RAIL'S FAMILY: `sentiment_neutral`, the same line weight and 28px optical
   size as the comment bubble beside it, white with the same soft shadow. No
   disc and no ring — a plate around one control in a column of five reads as
   chrome, and the first cut of it was exactly the clonky thing that made the
   rail stop looking like one set. An opinion that HAS been given still shows its
   own face at the same size, because that face is the readout.

   The gesture, the pad, the ceremony and the muting rule are unchanged; this
   restyles the anchor on one kind of surface and nothing else. */
const OVER_MEDIA_ANCHOR = {
  width: "56px",
  height: "44px",
  minWidth: "56px",
  minHeight: "44px",
  padding: 0,
  border: 0,
  background: "none",
  color: "#fff",
  // The rail's own shadow, kept equal to `ReelRail`'s RAIL_SHADOW.
  filter: "drop-shadow(0 1px 6px rgba(0,0,0,0.75))",
};

const EMPTY_BUNDLE = { current: ORIGIN, rawSum: ORIGIN, records: 0, severed: false, severance: { records: 0 } };

/* `severanceCost` (api-spec.md): how many counter-records the explicit
   walk-back stages — each one clipped to ±1, so the larger raw sum, rounded
   up. Served on the bundle as `severance.records`; derived here where a board
   hands only the sums. A SERVED 0 IS AN ANSWER (seam 245, ask 21): only a
   count that is absent is derived, never one that is zero. */
function severanceCost(bundle) {
  const served = bundle.severance?.records;
  if (served !== undefined && served !== null) return served;
  const reach = Math.max(Math.abs(bundle.rawSum.pDirected), Math.abs(bundle.rawSum.pInterest));
  return Math.max(1, Math.ceil(Math.round(reach * 100) / 100));
}

/* What the anchor rests on: the pair it shows (none while nothing stands) and
   the face that reads it. A resting (0, 0) is walked back only when the
   bundle says so; otherwise — an empty sign's standing, or a kept pick — it
   says nothing. */
function restingOf(bundle, pendingPick, axes) {
  const restingPair = pendingPick ?? (bundle.records === 0 && !bundle.severed ? null : bundle.current);
  const restingZero = !pendingPick && bundle.severed ? severanceWords(axes).zero : EMPTY_PICK_LABEL;
  return { restingPair, restingFace: restingPair === null ? null : bundleReadout(restingPair, restingZero) };
}

/* THE ANCHOR'S ACCESSIBLE NAME, exported so a board that draws one anchor for
   two readers (`vantageHoles.label`) speaks exactly what the anchor would.
   A GUEST'S ANCHOR IS SPOKEN AS THE BORROWED VIEW'S OPINION (jakob
   2026-11-23, point 8 (a); stance-control, *A guest's view*):
   `@genesis_mod's opinion on this post`, the view's handle whole, and where
   the view holds one, its reading after it as a member's anchor reads its
   own — read-only, so never the press-and-hold hint. */
export function anchorName({ targetLabel = "this post", bundle = EMPTY_BUNDLE, pendingPick, pendingReview, axes = STANCE_AXES, vantage }) {
  const { restingPair, restingFace } = restingOf(bundle, pendingPick, axes);
  if (vantage) return restingFace === null ? `@${vantage}'s opinion on ${targetLabel}` : `@${vantage}'s opinion on ${targetLabel}: ${restingFace.label}, ${formatStancePair(restingPair)}.`;
  if (restingFace === null) return `Give your opinion on ${targetLabel}`;
  if (pendingPick) return `Your opinion on ${targetLabel}, waiting for your ${pendingReview ? "review" : "key"}: ${restingFace.label}, ${formatStancePair(restingPair)}.`;
  return `Your opinion on ${targetLabel}: ${restingFace.label}, ${formatStancePair(restingPair)}. Press and hold to add a positive one.`;
}
/* The same, under the name a screen can reach (only capitalized exports reach
   a board's namespace). */
export const ANCHOR_NAME = anchorName;

function parkedPadStyle(inset = 16) {
  return {
    position: "fixed",
    left: "50%",
    bottom: `${inset}px`,
    transform: "translateX(-50%)",
    maxHeight: `calc(100dvh - ${inset * 2}px)`,
  };
}

/* `defaultOpen`/`defaultPick` exist for STATES A CLICK CANNOT REACH: the
   prototype boards are server-rendered, so a screen showing the parked pad asks
   the MASTER for it instead of copying the card — the copy is never the answer.
   `padInset` lifts the parked card clear of a bottom bar (the pad sits above the
   bar, readme §13); `padNote` is the shell's one-time coaching slot — the first
   vouch speaks there, between the field and the landing line.

   `wide` (profile round, 2026-09-01) is the PRESENTATIONAL variant a profile
   header wears: the same anchor stretched to the row's width in the outline
   button's clothes, and — divergence from the card anchor, deliberate — the
   words drawn beside the face, because here the opinion IS the row's one action
   and a lone face at full width reads as lost. Tap, hold, pad, severance: all
   unchanged — the variant restyles the anchor and nothing else.

   `vantage` (round 62, seam 404.3) is the borrowed view's handle for a guest:
   the wide anchor's words read `@genesis_mod's opinion` in `Your opinion`'s
   place (stance-control.md, the guest's viewpoint; `TagPage.md`,
   `ProfileOther.md`), the handle the part cut before `'s opinion`, which stays
   whole (`nameInLine`, the long-names law's case 2).
   `vantageHoles` — `{ guest, member }`, each a `{{hole}}` the board's VALS
   fills with a display value — draws both words for a board whose `reader`
   chip re-selects the reader. Its `label` is the anchor's accessible name as
   a hole (`anchorName` gives each reader's), and on an anchor whose member
   holds an opinion where the borrowed view holds none (round 63; jakob
   2026-11-23, point 7), `held` and `hollow` — display holes — draw the held
   face and its exact pair for the member and the hollow face for the guest
   inside the one `face`, so the anchor's paths stay one. Given `vantage`
   alone, a narrow anchor is a guest's: its spoken name is the view's.

   `axes` (the topic round, 2026-09-14) NAMES THE FOUR POLES, for the reason
   `StancePad` already takes them as a prop: this control is not the stance
   family's alone. An Affinity toward a Type — the gesture the topic page wears
   — fills the same two signed slots with association and attraction, and its
   ends are not "Against / For". The prop is `StancePad`'s own, passed through
   UNCHANGED to the field and to the alternates alike, so the drawn route and
   the accessible one never name the same axis two ways. It restyles no pixel
   and moves no geometry: one gesture, one face table, one ceremony — only the
   words at the edges belong to the family.

   IT CARRIES THE AXIS NAMES TOO (backlog item 79, ruled 2026-09-15). The same
   object now names what each axis ASKS as well as where it ends, and the
   control hands that on to every surface that says a question out loud — the
   sliders, the direct entry, and the three spoken readouts. The pad's own
   field is not one of them: it draws ends, never questions. */
export function StanceControl({
  targetLabel = "this post",
  bundle: supplied,
  signedIn = true,
  taught: taughtProp,
  onCommit,
  defaultOpen = false,
  defaultPick,
  padInset = 16,
  padNote,
  wide = false,
  vantage,
  vantageHoles,
  overMedia = false,
  /* THE VOUCH CARD'S EMPTY FACE IS A LINE FACE IN THE CARD'S INK (jakob
     2026-10-14). The 🫥 emoji draws in its own fixed pale greys and cannot
     be tinted, so neither the muted resting treatment nor full opacity
     reads on the vouch card's tertiary-container ground. The card joins
     over media: its unset state is `sentiment_neutral`, the line face, here
     drawn in the ink the host hands (`var(--on-tertiary-container)` on the
     card) — the glyph says "no opinion yet" by being the empty face. A set
     stance still shows its own emoji face. Everywhere else the muted
     resting face stands unchanged. */
  lineFaceInk,
  /* THE ROW LINE TAKES THE HOST GROUND'S INKS (jakob 2026-11-30, the olive
     card's fault ink). On the vouch card's olive the failure red reads
     3.4:1 light and 1.2:1 dark, so the host hands its register's inks and
     the row's lines alone wear them; the pad is drawn inside the same box
     on its own dialog ground and keeps the page's. Absent, nothing wraps. */
  rowInks,
  helpLabel = "How opinions work",
  /* A NAMED PAD'S HELP, IN PLACE (jakob 2026-10-05, the collected brief's
     D4). The "?" replaces the pad's body with its help wherever the pad is
     opened (readme §11) — never a dialog over it. A pad named for its own
     topic (`helpLabel`) hands that topic's paragraphs here, copy-voice's
     text for the name; absent, the pad's four lines stand. Additive. */
  help,
  axes = STANCE_AXES,
  /* The standing's own door (the change-histories round): handed one, the
     "Current opinion" line above the field opens the timeline the sum was
     built from. Pure pass-through to `StanceStanding`. */
  onOpenHistory,
  /* FIRST-CONNECTION MODE (the post-MVP chats integration round, jakob
     2026-09-24). A seal that signs the reader's first record toward a target
     — joining a chat, asking to join — hands the control the staged default
     as its value so the face and pair read what will be signed. That value is
     not a relationship yet, so there is nothing to walk back: the mode omits
     the walk-away and changes nothing else. Additive — off by default, every
     existing use renders exactly as before. */
  firstConnection = false,
  /* A PICK KEPT PENDING (the key-loss round, `PadKeyAbsent`'s text button).
     With the key elsewhere nothing is signed, so the bundle is unchanged —
     but the reader made a pick and kept it, and the anchor has to say so or
     the pick reads as lost. The face shows the kept pick, and the honesty
     marker's quiet line under it says what it waits on. Additive — absent,
     the control renders exactly as before.

     WHAT IT WAITS ON FOLLOWS THE KEY (jakob 2026-10-02, kept picks 1). With
     the key restored and the kept picks' review left unsigned, the pick waits
     on the reader, not the key: `pendingReview` makes the line read `Waiting
     for your review`, and the host wires the face's tap to the review
     (`KeptPicksReview`), never the key notice. Should the key go again, the
     host drops it and the line reads `Waiting for your key` once more. */
  pendingPick,
  pendingReview = false,
  /* A SIGNED ACT IN FLIGHT, OR ONE THAT DID NOT GO THROUGH (the failure
     pack). `"pressed"` is the first 200ms after the commit (the way out
     already reads `Close`, the commit still its own label, refusing a second
     press), `"busy"` the wait past 200ms (`Close` beside the commit's
     waiting label), `"failed"` the signing that did not complete,
     `"noWordBack"` the approval that left with no word back (the pad
     locked, `Retry` asking first); with the pad closed, a hold that got no
     word back, its line on the row (blessed for cards, jakob 2026-12-04,
     question 4). `"held"`
     is a hold's own wait (round 51; jakob 2026-11-17, impl 354): the ring
     stays closed around the face, no line stands under it, and `Signing…`
     is spoken from a visually hidden status; `"busy"` with the pad closed is
     a closed pad's wait and draws the same (act 2: one vehicle). With the pad closed it is the hold's, and the target's row
     carries it (its line, if any, in the host's slot under its action row,
     `lineBelow`); with the pad open it is Set's, and the pad's
     commit row carries it; with the alternates up it is theirs, and with the
     walk-back or the empty sign raised it is that dialog's (seam 245, asks
     14 and 15). `"writeRule"` (jakob 2026-10-01, backlog item
     117) is the write rule's refusal, which is a notice and not a fault: on
     the row a quiet line with no Retry, and in the pad the notice panel
     standing where the landing line and the commit row would, in
     `PadKeyAbsent`'s shape. `"keyAbsent"` (the key-loss round; round 56)
     is that shape itself: the signing key is not on this device, and the
     notice says so over `Restore the key`, with `Keep it pending, restore
     later` under it — in the pad here, in the alternates by their own
     `keyAbsent` (seam 248). `"keyGone"` (round 82, PROPOSAL) is the pad of
     an account that can never sign again: the same place, the standing
     card's words (`FeedLockLost`), and nothing to press in it, in the pad
     only. `"comfortFailed"` is a read-side comfort's
     revert (the failure pack), row only: the hold's vehicle, `That didn't go
     through.` with Retry. Additive — absent, the control renders exactly as
     before. */
  signing,
  /* THE HOLD MID-WAY, for a board (the K13 round): a 0–1 fill draws the
     hold's ring standing at that point. Additive — absent, the control renders
     exactly as before, and the live ring is the press's own. */
  holdProgress,
  /* THE KNOB UNDER THE FINGER, for a board: the pad's pressed layer drawn
     around the knob (`StancePad`'s `held`) — a 40px disc in the knob's
     orange at 10 % (blessed as drawn, jakob 2026-10-05). Additive — absent, the pad renders
     exactly as before, and the live layer is the drag's own. */
  knobHeld = false,
  /* AN APPLICANT'S ANCHOR IS LOCKED, NOT GONE (PR-103, round 16; auth.md's
     locked look, the comment foot's twin): the anchor stands at the disabled
     opacity and stays tappable, a tap or a press-and-hold answering `You can
     give your opinion once you're in.` — the host wires that answer, and the
     pad never blooms. The value is the opacity itself — `var(--state-disabled)`
     — as `CommentCard`'s `replyOpacity`. Additive — absent, the control
     renders exactly as before. */
  anchorOpacity,
  /* THE READER STILL BORROWS A VIEW (jakob 2026-10-20, seam 240): they hold
     no outgoing opinion with neither number at zero yet. The host knows; the
     landing line then warns, under an unreachable or severed landing, that
     the pick would keep the borrowed view. Warns, never blocks. Additive —
     absent, the control renders exactly as before. */
  borrowed = false,
  /* THE OPINION VOUCHES ITS TARGET IN (jakob 2026-10-21): approving an
     applicant, or answering a vouch asked for. An empty sign there still
     vouches them in, so its ask warns that they start cut off
     (`EmptySignConfirm`'s `vouchIn`). Additive — absent, the control renders
     exactly as before. */
  vouchesIn = false,
  /* A BODY ALREADY EXPLAINING, for a board: `"help"` draws the "?"'s lines
     in place, `"zero"` the unreachable landing's. Additive — absent, the pad
     opens on its field. */
  defaultExplaining = false,
  /* THE ROW LINE STANDS UNDER THE HOST'S ACTION ROW (jakob 2026-12-04,
     questions 4 and 19 (a)): a card keeps one slot for its row line, inside
     the card under the action row, so the face never leaves the row's line.
     A host that draws that slot (`PostCard`, with `StanceRowLine`) sets this,
     and the control draws no row line of its own; the hold's wait, which
     draws no line, is the control's still. Additive — absent, the control
     renders exactly as before. */
  lineBelow = false,
  node,
}) {
  const inRowInks = (line) => (line && rowInks ? <span style={{ display: "contents", ...rowInks }}>{line}</span> : line);
  const [bundle, setBundle] = React.useState(supplied ?? EMPTY_BUNDLE);
  const [holding, setHolding] = React.useState(false);
  React.useEffect(() => {
    if (supplied !== undefined) setBundle(supplied);
  }, [supplied]);

  const [taught, setTaught] = React.useState(taughtProp ?? false);
  // One-way: the shell can tell a control the reader has since met the gesture,
  // so a feed of twenty does not teach twenty times. It can never un-teach.
  React.useEffect(() => {
    if (taughtProp) setTaught(true);
  }, [taughtProp]);
  const [open, setOpen] = React.useState(defaultOpen);
  const [alternates, setAlternates] = React.useState(false);
  /* false, `"help"` (the "?") or `"zero"` (the unreachable landing's 🤔):
     either explanation replaces the pad's body in place. */
  const [explaining, setExplaining] = React.useState(defaultExplaining);
  const [pick, setPick] = React.useState(defaultPick ?? TAP_DEFAULT);
  const [confirming, setConfirming] = React.useState(null);
  const [emptyAsk, setEmptyAsk] = React.useState(null);
  const [signed, setSigned] = React.useState(null);
  const [joinPrompt, setJoinPrompt] = React.useState(false);

  const holdTimer = React.useRef(null);
  const suppressClick = React.useRef(false);
  const fieldRef = React.useRef(null);
  /* The last pick sent to be signed, so a row's Retry asks that act again. */
  const sent = React.useRef(null);

  const considered = open || alternates;
  /* Nothing stands when no record ever has, or the bundle is walked back:
     a (0, 0) landing there is the empty sign's, read and asked as one. */
  const nothingStands = bundle.records === 0 || bundle.severed === true;
  const landing = considered ? localLanding(bundle.rawSum, pick, nothingStands) : null;

  const clearHold = () => {
    if (holdTimer.current !== null) {
      clearTimeout(holdTimer.current);
      holdTimer.current = null;
    }
    setHolding(false);
  };
  const closeAll = () => {
    clearHold();
    setOpen(false);
    setAlternates(false);
    setExplaining(false);
  };

  React.useEffect(() => {
    if (!open) return undefined;
    /* Over the walk-back's dialog, Escape is the dialog's `Keep it`: the pad
       beneath stays parked — and, like `Keep it`, once the dialog's act is
       signing it closes the dialog and the pad, the act going on. */
    const onKey = (event) => {
      if (event.key !== "Escape") return;
      if (confirming !== null || emptyAsk !== null) {
        if (confirming !== null) setConfirming(null);
        else setEmptyAsk(null);
        if (signing === "busy") closeAll();
      } else closeAll();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open, confirming, emptyAsk, signing]);

  const apply = (chosen, landed, records = 1) => {
    const rawSum = { pDirected: bundle.rawSum.pDirected + chosen.pDirected, pInterest: bundle.rawSum.pInterest + chosen.pInterest };
    const next = {
      current: landed.landing,
      rawSum: landed.severed ? ORIGIN : rawSum,
      records: landed.severed ? 0 : bundle.records + 1,
      severed: landed.severed,
      severance: { records: landed.severed ? 0 : severanceCost({ rawSum }) },
    };
    setBundle(next);
    setSigned(signedLine(landed.landing, records, landed.severed, targetLabel, axes));
    if (onCommit) onCommit(clampPair(chosen), next);
  };

  /* The empty sign is an ordinary record (jakob 2026-10-21): it counts, the
     fold stays at (0, 0), and the bundle is not severed — so the ordinary
     snackbar answers, and `Walk it back` is there afterwards at its cost. */
  const applyEmpty = (chosen, landed) => apply(chosen, { ...landed, severed: false });

  /* A pick that nets the bundle to (0, 0) asks first with the pad still
     parked beneath, and signs one record; `Keep it` returns to the pick.
     With nothing standing the ask is the empty sign's, never the walk-back's. */
  const commitChecked = (chosen) => {
    sent.current = chosen;
    const landed = localLanding(bundle.rawSum, chosen, nothingStands);
    if (landed.empty) {
      setEmptyAsk({ pick: chosen, landed });
      return;
    }
    if (landed.severed) {
      setConfirming({ pick: chosen, records: 1, landed });
      return;
    }
    closeAll();
    apply(chosen, landed);
  };

  /* The explicit walk-back asks over the parked pad too, and costs what it
     stages: `severanceCost`. */
  const openSeverance = () => {
    setSigned(null);
    setConfirming({
      pick: null,
      records: bundle.records === 0 ? 0 : severanceCost(bundle),
      alreadySevered: bundle.records === 0,
      landed: { landing: ORIGIN, inert: true, severed: true },
    });
  };

  /* THE TAP OPENS. The first open ever carries `Nothing is signed until Set.`
     in the shell's `padNote` — and never again, so a feed of twenty cannot
     teach twenty times; the press-and-hold shortcut lives in the pad's help. */
  const onTap = () => {
    if (suppressClick.current) {
      suppressClick.current = false;
      return;
    }
    if (!signedIn) {
      setJoinPrompt(true);
      return;
    }
    setPick(TAP_DEFAULT);
    setSigned(null);
    setOpen(true);
    if (!taught) setTaught(true);
  };

  /* THE HOLD SIGNS. It fires under the finger, so the click that follows the
     release has to be swallowed or the pad would open on top of the signature. */
  const onPointerDown = () => {
    if (!signedIn) return;
    clearHold();
    setHolding(true);
    holdTimer.current = setTimeout(() => {
      holdTimer.current = null;
      setHolding(false);
      suppressClick.current = true;
      setSigned(null);
      commitChecked(TAP_DEFAULT);
    }, LONG_PRESS_MS);
  };

  const { restingPair, restingFace } = restingOf(bundle, pendingPick, axes);
  /* Whose state `signing` is: the surface that sent the act. A dialog raised
     over the pad — the walk-back, the empty sign — sends its own, so the
     signing is the dialog's while one is up; the pad's while it is open
     beneath none; the alternates' while they stand in its place (seam 245,
     ask 14); the row's while nothing is open. CLOSE MID-SIGNING CLOSES THE
     SURFACE, NEVER THE SIGNING: the act was committed and nothing calls it
     back, so its wait passes to the target's row — the closed ring, the
     anchor refusing a second hold — and it ends there: the face moves and
     the snackbar confirms, or the face stands as it was and the act is a
     row on the `Didn't sign` page. A hold's own failure keeps the row line.
     An anchor whose hold is still signing refuses a second hold. */
  const dialogUp = confirming !== null || emptyAsk !== null;
  const rowSigning = open || alternates ? undefined : signing;
  /* The row line's own value: none when the host draws it under its row. */
  const lineSigning = lineBelow ? undefined : rowSigning;
  const padSigning = open && !dialogUp ? signing : undefined;
  const altSigning = alternates && !dialogUp ? signing : undefined;
  const dialogSigning = dialogUp ? signing : undefined;
  /* ONE VEHICLE FOR THE ROW'S WAIT (round 51; act 2, jakob 2026-11-17, B4): a
     hold's wait (`"held"`) and a closed pad's (`"busy"` with the pad closed)
     draw alike — the closed ring, no line, `Signing…` spoken only. */
  const holdWaiting = rowSigning === "held" || rowSigning === "busy";
  const anchorBusy = rowSigning === "busy" || rowSigning === "pressed" || holdWaiting;
  /* From the press the way out reads `Close`; the commit's own label waits
     the 200ms (`"pressed"` is that first moment, `"busy"` the wait past it). */
  const padPressed = padSigning === "pressed";
  const padWaiting = padSigning === "busy";
  /* NO WORD BACK ON THE APPROVAL (jakob 2026-11-30, 18a + 20): the act may
     or may not be taken, so the pad stays locked as it is while it signs —
     the way out reads `Close`, the field does not move — and `Retry` first
     asks the server what became of the attempt. */
  const padNoWord = padSigning === "noWordBack";
  /* The half-signed act's notice, where the landing line and the commit row
     stand; undefined for every other value. */
  const padHalfSigned = HALF_SIGNED_LINES[padSigning];
  const padClosing = padWaiting || padPressed || padNoWord;
  const padFault = padSigning === "failed" || padNoWord;
  /* The face, ringed while a hold is under way — the ring centred on it, the
     face's own box unchanged, so nothing beside it moves — and after it,
     closed, while the hold's signing runs (`holdWaiting`). */
  const ringed = holding || holdProgress !== undefined || holdWaiting;
  const withHoldRing = (face) =>
    ringed ? (
      <span style={{ position: "relative", display: "inline-grid", placeItems: "center" }}>
        {face}
        <HoldRing progress={holdWaiting ? 1 : (holdProgress ?? 0)} live={holding && !holdWaiting} />
      </span>
    ) : (
      face
    );

  return (
    <div
      style={{ position: "relative", display: "flex", flexDirection: "column", gap: "var(--space-1)", width: wide ? "100%" : undefined }}
      onClick={(event) => event.stopPropagation()}
      onPointerDown={(event) => event.stopPropagation()}
      data-node={node}
    >
      {/* OVER MEDIA THE ROW SPENDS NO GAP: the skip-link beside the anchor is a
          hairline the eye never sees, but its gap pushes the anchor off the
          rail's axis — and a glyph a few pixels left of the column reads as an
          accident, which is what it was. */}
      <div style={{ display: "flex", alignItems: "center", gap: overMedia ? 0 : "var(--space-2)", width: wide ? "100%" : undefined }}>
        <button
          type="button"
          aria-label={vantageHoles ? (vantageHoles.label ?? anchorName({ targetLabel, bundle, pendingPick, pendingReview, axes })) : anchorName({ targetLabel, bundle, pendingPick, pendingReview, axes, vantage })}
          onClick={anchorBusy ? undefined : onTap}
          onPointerDown={anchorBusy ? undefined : onPointerDown}
          aria-busy={anchorBusy || undefined}
          onPointerUp={clearHold}
          onPointerCancel={clearHold}
          onContextMenu={(event) => event.preventDefault()}
          className={BUTTON_CLASS}
          style={{
            display: "flex",
            minHeight: wide ? "40px" : "var(--touch-target-min)",
            minWidth: "var(--touch-target-min)",
            flex: wide ? 1 : undefined,
            alignItems: "center",
            justifyContent: "center",
            gap: "var(--space-2)",
            borderRadius: "var(--radius-full)",
            border: wide ? "1px solid var(--border-field)" : 0,
            background: "none",
            padding: "0 12px",
            cursor: "pointer",
            touchAction: "none",
            userSelect: "none",
            WebkitTouchCallout: "none",
            fontFamily: "var(--font-sans)",
            fontSize: "var(--text-label-large)",
            lineHeight: "var(--text-label-large--line-height)",
            letterSpacing: "var(--text-label-large--letter-spacing)",
            fontWeight: "var(--text-label-large--font-weight)",
            color: "var(--primary)",
            ...(overMedia ? OVER_MEDIA_ANCHOR : null),
            ...(anchorOpacity !== undefined ? { opacity: anchorOpacity } : null),
          }}
          data-node={node && "anchor"}
        >
          {/* Never a bare word (stance-control, *The gesture*): a viewer with no bundle gets a face
              outside the table, muted and translucent — the control visibly
              waiting to be given a value, and never the shrug a zero opinion
              owns (readme §8). The anchor's words are not drawn beside it; they ride
              the button's accessible name above. */}
          {withHoldRing(overMedia && restingFace === null ? (
            /* OVER MEDIA THE UNSET STATE IS A LINE FACE, not a muted emoji: on
               photography "quiet" and "invisible" are the same thing, and the
               glyph says "no opinion yet" by being the empty face rather than
               by being faint. Still the anchor's `face` (round 26: the stream's
               `rail.stance.anchor.face`). */
            <span aria-hidden="true" style={{ display: "inline-flex" }} data-node={node && "face"}>
              <Icon name="sentiment_neutral" size={28} />
            </span>
          ) : lineFaceInk && restingFace === null ? (
            /* The card's unset state: the same line face, in the host's ink,
               and still the anchor's `face`. */
            <span aria-hidden="true" style={{ display: "inline-flex", color: lineFaceInk }} data-node={node && "face"}>
              <Icon name="sentiment_neutral" size={24} />
            </span>
          ) : (
            <span
              aria-hidden="true"
              style={{
                fontSize: overMedia ? "var(--size-face-over-media)" : "var(--text-title-large)",
                letterSpacing: overMedia ? undefined : "var(--text-title-large--letter-spacing)",
                fontWeight: overMedia ? undefined : "var(--text-title-large--font-weight)",
                lineHeight: 1,
                opacity: restingFace === null ? "var(--opacity-resting-face)" : 1,
                filter: restingFace === null ? "grayscale(1)" : "none",
              }}
              data-node={node && "face"}
            >
              {restingFace !== null && vantageHoles?.held ? (
                <>
                  <span style={{ display: vantageHoles.held }}>{restingFace.emoji}</span>
                  <span style={{ display: vantageHoles.hollow, opacity: "var(--opacity-resting-face)", filter: "grayscale(1)" }}>{RESTING_FACE_EMOJI}</span>
                </>
              ) : restingFace === null ? RESTING_FACE_EMOJI : restingFace.emoji}
            </span>
          ))}
          {wide && restingPair === null && (
            /* The wide anchor's words — only where there is no pair to show; a
               guest's name the borrowed view's opinion (`vantage`). */
            vantageHoles ? (
              /* A board whose `reader` chip re-selects the reader draws both,
                 each behind its display hole (`Chip`'s `selectedHoles` idiom),
                 so the anchor's registered paths stay one. */
              <>
                <span aria-hidden="true" style={{ display: vantageHoles.guest, minWidth: 0, whiteSpace: "nowrap" }}>
                  {nameInLine(`@${vantage}'s opinion`)}
                </span>
                <span aria-hidden="true" style={{ display: vantageHoles.member, whiteSpace: "nowrap" }}>
                  Your opinion
                </span>
              </>
            ) : vantage ? (
              <span aria-hidden="true" style={{ display: "flex", minWidth: 0, whiteSpace: "nowrap" }}>
                {nameInLine(`@${vantage}'s opinion`)}
              </span>
            ) : (
              <span aria-hidden="true" style={{ whiteSpace: "nowrap" }}>
                Your opinion
              </span>
            )
          )}
          {restingPair !== null && (
            /* NEVER WRAPS. This is the post card's affordance row, which is one
               line by rule — a pair broken across two text lines reads as a
               two-line block even when the row height has not changed.

               The face is the default reading and these numbers are the geek
               one (`cg-exact`, readme §13): at rest the affordance row carries
               the face alone, and the button's accessible name carries the
               values in both modes. */
            <span
              className="cg-exact"
              aria-hidden="true"
              style={{ fontSize: "var(--text-body-small)", lineHeight: "var(--text-body-small--line-height)", letterSpacing: "var(--text-body-small--letter-spacing)", fontWeight: "var(--text-body-small--font-weight)", color: "var(--text-secondary)", whiteSpace: "nowrap", ...(vantageHoles?.held ? { display: vantageHoles.held } : null) }}
              data-node={node && "exact"}
            >
              {formatStancePair(restingPair)}
            </span>
          )}
        </button>
        {/* The non-drag equivalent, present whatever the stored input is (stance-control,
            *Alternate and accessible inputs*; readme §10) — a drag gesture always has one.

            DIVERGENCE, deliberate: it is not DRAWN. The source renders it as a
            `primary` text button beside every stance control on every card, and a feed of
            twenty posts then carries twenty copies of a control that duplicates
            the one beside it — and "Choose values" names nothing a reader can
            place. It is now visually hidden until focused (the skip-link
            pattern): keyboard, switch, and screen-reader users reach it in one
            tab, and a reader who cannot long-press sets the alternate once in
            settings, which replaces the pad everywhere (the same section). ITS NAME CARRIES
            `targetLabel` (backlog item 46.1) — the same source the face's own
            aria-label reads — so a page with more than one stance control, like
            `TagPage`, does not repeat one anonymous name across all of them. */}
        {signedIn && (
          <button
            type="button"
            onClick={() => {
              setPick(TAP_DEFAULT);
              setSigned(null);
              setTaught(true);
              setAlternates(true);
            }}
            className={`cg-sr-focusable ${BUTTON_CLASS}`}
            style={{ fontFamily: "var(--font-sans)" }}
          >
            Choose your opinion on {targetLabel}
          </button>
        )}
      </div>
      {/* Named `pending` under the control's own name (seam 248). UNDER A
          HOST'S ROW (`lineBelow`, jakob 2026-12-07, point 2 (a): "breaking
          the alignement of the ation row always looks janky") the marker
          stands in the host's row-line slot, under the action row, the face
          level with the other actions: it leaves the column's flow and is
          placed the slot's 4px below the row, the host keeping its height in
          the slot (`PostCard`). It stays inside the control, so its name
          stays `stance.pending`. */}
      {pendingPick &&
        (lineBelow ? (
          <div style={{ position: "absolute", left: 0, top: "calc(100% + var(--space-1))", whiteSpace: "nowrap" }}>
            <PendingMarker label={pendingReview ? "Waiting for your review" : "Waiting for your key"} node={node && "pending"} />
          </div>
        ) : (
          <PendingMarker label={pendingReview ? "Waiting for your review" : "Waiting for your key"} node={node && "pending"} />
        ))}
      {/* THE ROW LINE (vehicle (b)): a failure, in the failure voice with
          the way to ask again. The row's wait — a hold's or a closed pad's —
          draws no line: the closed ring is its sign, and `Signing…` is spoken
          from a visually hidden status (round 51, act 2). */}
      {holdWaiting && (
        <span role="status" style={VISUALLY_HIDDEN}>
          Signing…
        </span>
      )}
      {/* Retry asks the act that was sent: the hold's default after a hold,
          the pick after a Set its pad was closed under. */}
      {inRowInks(
        lineSigning === "failed" && (
          <SigningPending
            row
            onRetry={() => {
              setSigned(null);
              commitChecked(sent.current ?? TAP_DEFAULT);
            }}
          />
        ),
      )}
      {/* The write rule refused the hold: a notice, so the quiet register and
          no Retry — the face never moved, and asking again at once meets the
          same answer. */}
      {inRowInks(lineSigning === "writeRule" && <SigningPending row quiet message={WRITE_RULE_ROW} />)}
      {/* A read-side comfort that failed (save, unsave, hide, undo, unhide):
          it reverted, and the target's row says so in the hold's vehicle,
          with the way to ask again — the comfort, never a signature. */}
      {inRowInks(lineSigning === "comfortFailed" && <SigningPending row message={COMFORT_FAILED_ROW} onRetry={() => {}} />)}
      {/* A hold that got no word back (jakob 2026-12-03, question 36; on a
          card blessed 2026-12-04, question 4): the house's no-word-back
          sentence, its Retry asking the server what became of the hold
          first; the line wraps and the row grows. */}
      {inRowInks(lineSigning === "noWordBack" && <SigningPending row wrap message={NO_WORD_BACK_ROW} onRetry={() => {}} />)}

      {open && (
        <>
          <div
            aria-hidden="true"
            onPointerDown={(event) => {
              event.preventDefault();
              closeAll();
            }}
            style={{ position: "fixed", inset: 0, zIndex: 10, touchAction: "none" }}
          />
          {/* THE PAD IS MODAL FOR ASSISTIVE TECH, like every sheet (readme §4,
              *Sheets*; §10): opening moves focus into it, focus stays inside
              while it is up, and closing returns it to the face that opened
              it. */}
          <div
            role="dialog"
            aria-modal="true"
            aria-label={`Opinion pad for ${targetLabel}`}
            style={{
              ...parkedPadStyle(padInset),
              zIndex: 20,
              display: "flex",
              width: "17rem",
              flexDirection: "column",
              gap: "var(--space-3)",
              overflowY: "auto",
              borderRadius: "var(--radius-extra-large)",
              background: "var(--surface-dialog)",
              padding: "var(--card-padding)",
              touchAction: "none",
              position: "fixed",
            }}
            data-node={node && "pad"}
          >
            {/* THE OPEN PAD'S NAMES (design ⇄ impl seam 002, the pad tails,
                jakob 2026-10-07 ruling 40 — one anatomy for every pad board):
                the dialog is `pad`; in it the `help` "?", the `standing`
                (`StanceStanding`: `current`, `pick`), the `field`
                (`StancePad`), the placer's `note` where it names one, the
                `landing`, the help's `helpPanel` with its `back`, the write
                rule's `notNow`, and the commit row's `sever`, `cancel` and
                `set` — the row itself, the outside-tap layer and the notice
                and failure masters stay unnamed. */}
            {/* The help affordance: a circled `?` in the pad's top-right corner,
                out of the reading order of the three readouts. 48px target, 32px
                ring. Its name is `helpLabel` (jakob's ruling A7) — the dialog's
                own title, not a generic one, wherever a board draws a named
                pad (`ComposePad`'s "Your backing on your post", `ReplyPad`'s
                "Toward what you answer", `VouchBackPad`'s "Your first
                opinion"); the ordinary feed-card control keeps the default. */}
            <button
              type="button"
              aria-expanded={explaining === "help"}
              aria-label={helpLabel}
              onClick={() => setExplaining((shown) => (shown === "help" ? false : "help"))}
              className={BUTTON_CLASS}
              style={{
                position: "absolute",
                top: "4px",
                right: "4px",
                display: "grid",
                placeItems: "center",
                height: "var(--touch-target-min)",
                width: "var(--touch-target-min)",
                border: 0,
                background: "none",
                borderRadius: "var(--radius-full)",
                cursor: "pointer",
              }}
              data-node={node && "help"}
            >
              <span
                aria-hidden="true"
                style={{
                  display: "grid",
                  placeItems: "center",
                  height: "32px",
                  width: "32px",
                  borderRadius: "var(--radius-full)",
                  border: "1px solid var(--border-hairline)",
                  color: "var(--primary)",
                  fontFamily: "var(--font-sans)",
                  fontSize: "var(--text-label-large)",
                  lineHeight: "var(--text-label-large--line-height)",
                  letterSpacing: "var(--text-label-large--letter-spacing)",
                  fontWeight: "var(--text-label-large--font-weight)",
                }}
              >
                ?
              </span>
            </button>
            <StanceStanding
              pick={pick}
              bundle={bundle}
              targetLabel={targetLabel}
              names={axes}
              onOpenHistory={onOpenHistory}
              style={{ paddingRight: "40px" }}
              node={node && "standing"}
            />
            {/* The help panel REPLACES the field and the readouts rather than
                growing below them: the pad is parked, and a panel that pushes Set
                and Cancel away from the thumb defeats the parking. */}
            {explaining ? (
              <div style={{ display: "flex", flexDirection: "column", gap: "var(--space-2)" }} data-node={node && (explaining === "zero" ? "zeroPanel" : "helpPanel")}>
                {(explaining === "zero" ? unreachableHelp(axes, targetLabel) : help ?? padHelp(axes)).map((line) => (
                  <p key={helpKey(line)} style={{ margin: 0, fontSize: "var(--text-body-small)", lineHeight: "var(--text-body-small--line-height)", letterSpacing: "var(--text-body-small--letter-spacing)", fontWeight: "var(--text-body-small--font-weight)", color: "var(--text-secondary)" }}>
                    <HelpLine line={line} />
                  </p>
                ))}
                <button
                  type="button"
                  onClick={() => setExplaining(false)}
                  className={BUTTON_CLASS}
                  style={{ ...buttonStyle({ variant: "text", size: "sm" }), alignSelf: "flex-start" }}
                  data-node={node && "back"}
                >
                  Back to the pad
                </button>
              </div>
            ) : (
              <>
                <StancePad value={pick} onChange={setPick} fieldRef={fieldRef} axes={axes} held={knobHeld} node={node && "field"} />
                {padNote}
                {padSigning !== "writeRule" && padSigning !== "keyAbsent" && padSigning !== "keyGone" && !padHalfSigned && (
                  <StanceLandingLine landing={landing} names={axes} onExplainZero={() => setExplaining("zero")} borrowed={borrowed} node={node && "landing"} />
                )}
              </>
            )}
            {/* THE WRITE RULE REFUSED SET (jakob 2026-10-01, backlog item 117):
                the key-absent state's shape. The pad stays open at the pick — nothing
                the reader chose is lost from view — and the notice stands where
                the landing line and the commit row would, carrying its own "?"
                by the stopper exception. `Not now` is the way out
                (`ReplyKeyAbsent`'s word for a notice's exit that keeps nothing):
                no pick is kept, because nothing waits on the reader here, and
                no Retry, because asking again at once meets the same answer. */}
            {padSigning === "writeRule" && (
              <>
                <NoticePanel title={WRITE_RULE_TITLE} helpLabel={WRITE_RULE_HELP} onHelp={() => {}}>
                  <NoticeLine>{WRITE_RULE_PAD_FACT}</NoticeLine>
                </NoticePanel>
                <button type="button" onClick={closeAll} className={BUTTON_CLASS} style={{ ...buttonStyle({ variant: "text" }), width: "100%" }} data-node={node && "notNow"}>
                  Not now
                </button>
              </>
            )}
            {/* One row: the walk-away on the left, the two decisions on the right.
                SEVER NEEDS SOMETHING TO SEVER — with no records and nothing
                severed there is no relationship to walk away from, and the button
                led only to a dialog saying so. It arrives with the first stance.

                A SIGNING THAT DID NOT GO THROUGH says so above this row, in
                `NetworkError`'s words, and Set's slot becomes the outlined
                `Retry` — not a new commitment, the same one asked again. The
                pick, the field and the way out are exactly as they were. */}
            {/* THE KEY IS NOT ON THIS DEVICE (the key-loss round; round 56,
                jakob 2026-11-18: the shared pad's drawing): the write rule's
                grammar. The pick is still made — only the signing is out of
                reach — so the notice stands where the landing line and the
                commit row would, `Restore the key` inside it, and `Keep it
                pending, restore later` under it is the one way to keep the
                pick. A press outside or Back drops it, as a Cancel would. */}
            {padSigning === "keyAbsent" && (
              <>
                <NoticePanel title={KEY_ABSENT_TITLE} helpLabel={KEY_ABSENT_HELP} onHelp={() => {}}>
                  {KEY_ABSENT_LINES.map((line) => (
                    <NoticeLine key={line}>{line}</NoticeLine>
                  ))}
                  <button type="button" className={BUTTON_CLASS} style={{ ...buttonStyle({ variant: "inverse" }), width: "100%" }} data-node={node && "restore"}>
                    Restore the key
                  </button>
                </NoticePanel>
                <button type="button" onClick={closeAll} className={BUTTON_CLASS} style={{ ...buttonStyle({ variant: "text" }), width: "100%" }} data-node={node && "keepPending"}>
                  Keep it pending, restore later
                </button>
              </>
            )}
            {/* THE KEY IS GONE FOR GOOD (round 82, PROPOSAL; jakob 2026-12-03,
                question 13 (a)): the key notice's place says the standing
                card's words, and nothing else stands — no Restore the key, no
                Keep it pending, restore later, no "?". The pick can still be
                made and read; a press outside or Back closes the pad, as it
                drops any pick. */}
            {padSigning === "keyGone" && (
              <NoticePanel title={KEY_GONE_TITLE}>
                <NoticeLine>{KEY_GONE_LINE}</NoticeLine>
              </NoticePanel>
            )}
            {/* AN ACT TOWARD THIS TARGET IS HALF SIGNED (jakob 2026-12-28,
                answers 143): the untitled notice in the limit notice's place.
                `Sign it` asks the same signing again and never signs the
                pad's pick; `Drop it` lets the act go, and the pad is the
                ordinary pad again. */}
            {padHalfSigned && (
              <>
                <NoticeBand node={node && "halfSigned"}>
                  <span style={{ display: "block", fontSize: "var(--text-body-medium)", lineHeight: "var(--text-body-medium--line-height)", fontWeight: "var(--text-body-medium--font-weight)", letterSpacing: "var(--text-body-medium--letter-spacing)" }}>
                    {padHalfSigned}
                  </span>
                </NoticeBand>
                <div style={{ display: "flex", alignItems: "center", justifyContent: "flex-end", gap: "var(--space-2)", whiteSpace: "nowrap" }}>
                  <button type="button" onClick={() => {}} className={BUTTON_CLASS} style={buttonStyle({ variant: "text", size: "sm" })} data-node={node && "dropIt"}>
                    Drop it
                  </button>
                  <button type="button" onClick={() => {}} className={BUTTON_CLASS} style={buttonStyle({ variant: "primary", size: "sm" })} data-node={node && "signIt"}>
                    Sign it
                  </button>
                </div>
              </>
            )}
            {padSigning === "failed" && <TransportError message="That didn't send. Try again." />}
            {padNoWord && <TransportError message="Can't reach the server — this may or may not have gone through." />}
            {/* THE COMMIT ROW'S LABELS NEVER WRAP (jakob 2026-12-08, hand test:
                "make it so it does not wrap. it fits."): `Walk it back`,
                `Close` and `Setting…`, or `Cancel` and `Retry`, need a few px
                more than the row's 272 at their natural widths, so a wrapping
                label broke the walk-away over two lines. Unwrapped, the
                buttons shrink toward their 64px floor and spend some of their
                side padding instead; the row stays one 32px line. */}
            {padSigning !== "writeRule" && padSigning !== "keyAbsent" && padSigning !== "keyGone" && !padHalfSigned && (
            <div style={{ display: "flex", alignItems: "center", justifyContent: "flex-end", gap: "var(--space-2)", whiteSpace: "nowrap" }}>
              {!firstConnection && (bundle.records > 0 || bundle.severed === true) && (
                <button
                  type="button"
                  onClick={openSeverance}
                  className={BUTTON_CLASS}
                  style={{ ...buttonStyle({ variant: "text", size: "sm" }), marginRight: "auto" }}
                  data-node={node && "sever"}
                >
                  {severanceWords(axes).control}
                </button>
              )}
              <button type="button" onClick={closeAll} className={BUTTON_CLASS} style={buttonStyle({ variant: "text", size: "sm" })} data-node={node && "cancel"}>
                {padClosing ? "Close" : "Cancel"}
              </button>
              <button
                type="button"
                disabled={Boolean(explaining)}
                onClick={padClosing && !padNoWord ? undefined : () => commitChecked(pick)}
                aria-busy={padWaiting || undefined}
                aria-disabled={(padClosing && !padNoWord) || undefined}
                className={BUTTON_CLASS}
                style={buttonStyle({
                  variant: padFault ? "outline" : "primary",
                  size: "sm",
                  disabled: Boolean(explaining),
                  busy: padWaiting,
                })}
                data-node={node && "set"}
              >
                {padWaiting ? "Setting…" : padFault ? "Retry" : "Set"}
              </button>
            </div>
            )}
          </div>
        </>
      )}

      {alternates && (
        <StanceAlternates
          pick={pick}
          onPick={setPick}
          onCommit={() => commitChecked(pick)}
          onCancel={closeAll}
          onSever={openSeverance}
          signing={altSigning}
          landing={
            <StanceLandingLine
              landing={landing}
              names={axes}
              onExplainZero={() => setExplaining("zero")}
              zeroShown={explaining === "zero"}
              borrowed={borrowed}
            />
          }
          zeroHelp={explaining === "zero" ? unreachableHelp(axes, targetLabel) : null}
          onZeroBack={() => setExplaining(false)}
          helpLabel={helpLabel}
          axes={axes}
        >
          <StanceStanding pick={pick} bundle={bundle} targetLabel={targetLabel} names={axes} onOpenHistory={onOpenHistory} />
        </StanceAlternates>
      )}

      {confirming !== null && (
        <SeveranceConfirm
          pick={confirming.pick}
          targetLabel={targetLabel}
          bundle={bundle}
          records={Math.max(1, confirming.records)}
          alreadySevered={confirming.alreadySevered === true}
          busy={dialogSigning === "busy"}
          failed={dialogSigning === "failed"}
          writeRule={dialogSigning === "writeRule"}
          names={axes}
          onCancel={() => {
            setConfirming(null);
            if (dialogSigning === "busy") closeAll();
          }}
          onConfirm={() => {
            apply(confirming.pick ?? ORIGIN, confirming.landed, Math.max(1, confirming.records));
            setConfirming(null);
            closeAll();
          }}
        />
      )}

      {emptyAsk !== null && (
        <EmptySignConfirm
          targetLabel={targetLabel}
          vouchIn={vouchesIn}
          busy={dialogSigning === "busy"}
          failed={dialogSigning === "failed"}
          writeRule={dialogSigning === "writeRule"}
          onCancel={() => {
            setEmptyAsk(null);
            if (dialogSigning === "busy") closeAll();
          }}
          onConfirm={() => {
            applyEmpty(emptyAsk.pick, emptyAsk.landed);
            setEmptyAsk(null);
            closeAll();
          }}
        />
      )}

      {/* THE LIVE REGION STANDS OUTSIDE THE COLUMN (seam 245, ask 5). It is
          mounted whether or not it has anything to say (`Snackbar`'s rule),
          and as an in-flow child of this column its empty box still took the
          column's gap: the target's row measured 52 for a 48 anchor. Out of
          flow it keeps its watch and spends no layout — the message itself
          is fixed to the viewport either way. */}
      <div style={{ position: "absolute", width: 0, height: 0 }}>
        <Snackbar message={signed} onDismiss={() => setSigned(null)} />
      </div>
      {joinPrompt && <JoinPrompt open onClose={() => setJoinPrompt(false)} />}
    </div>
  );
}
