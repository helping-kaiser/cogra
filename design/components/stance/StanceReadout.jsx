import React from "react";
import { nameInText } from "../people/ActorChip.jsx";

/* The stance readout — the numbers and the faces (guidelines/stance-control.md:
   *Two numbers, never one*, *The gesture*, *The emoji readout*).

   TWO DIFFERENT NUMBERS, NEVER MERGED INTO ONE LINE:
     · "Current opinion" sits ABOVE the readout — the bundle as it stands.
     · The FACE is the lossy readout of the EDGE BEING AUTHORED — this pick, not
       the bundle it joins. Conflating the two would make the face mean something
       different depending on history, which is exactly what a readout must not do.
       The EXACT PAIR rides the same line in a `cg-exact` span: the face carries
       the feel by default and the numbers paint only in geek mode (readme §13,
       the geek-mode rule). Both are always drawn, so the markup is one markup.
     · "Resulting opinion" sits BELOW the field — the bundle after the pick.

   DIVERGENCE FROM THE SOURCE: the anchor's WORDS ARE NO LONGER DRAWN. The source
   renders face + words + pair — three encodings of one value, which is two too
   many. The words are the redundant one: the face carries the feel and the pair
   carries the fact exactly.

   THE WORDS STILL EXIST, in the accessibility tree, and this must not become
   "colour carries meaning alone" (§10). An emoji's own accessible name is
   "slightly smiling face", never "Like this", so dropping the label from the DOM
   entirely would take the meaning from exactly the readers §10 protects. Every
   visible readout therefore pairs an `aria-hidden` visual with a
   screen-reader-only reading that names the opinion and its axes.

   Nothing sits under the knob: a thumb on the control covers exactly the spot
   where feedback would otherwise appear. Both lines are `aria-live`.

   THEY SPEAK WHEN THE PICK SETTLES, NOT AT EVERY STEP (the K13 round). The
   visible readouts follow the knob live; what is spoken follows it only once
   the pick has rested about 500ms — on release, or a pause mid-drag — so a
   listener hears where the pick landed, never every 0.01 it passed on the
   way. The slider's own value is the platform's to speak.

   The anchor table IS THE CONTRACT — both clients read these twenty values, and a
   change here changes both apps. They are deliberately dense in the
   for-it-and-want-it quadrant, where most real stances land and small differences
   matter, and sparse at the extremes. */

export const DIMENSION_MIN = -1;
export const DIMENSION_MAX = 1;
export const ORIGIN = { pDirected: 0, pInterest: 0 };

/* THE BOUNDS TRAVEL WITH THE RECORD FAMILY, exactly as the axis words do. The
   pad's two slots are `pDirected` and `pInterest`; what fills them, and how far
   each one reaches, is the census's business and not the control's. A stance
   fills both slots with signed Dimensions; a Tag's confidence is
   census-bounded to `c ∈ [0, 1]` (hashtag.md §4, `TagInput` in api-spec.md),
   and the tag pad authors only the positive half of relevance. Naming the
   range as data keeps one pad honest about two families instead of a second
   pad drifting from the first. */
export const STANCE_RANGES = {
  pDirected: { min: DIMENSION_MIN, max: DIMENSION_MAX },
  pInterest: { min: DIMENSION_MIN, max: DIMENSION_MAX },
};

/* THE TAG FIELD STARTS JUST ABOVE NOTHING (jakob's ruling, 2026-09-11).
   Relevance 0 is the withdrawal — re-tagging at `r = 0`, an ordinary priced,
   visible record (hashtag.md §4) — and that is not a degree of aboutness the
   way every other point on this axis is. Ending the axis there put the
   heaviest act on the field where the lightest drag lands, so the field
   carries claims only and the floor is where a claim stops being one. It also
   makes the left pole true: `Barely` is a fair reading of 0.01 and never was
   one of 0. Withdrawing is asked for by its own control instead.

   The floor is the contract's, like the anchors — both clients read it. */
export const TAG_RELEVANCE_FLOOR = 0.01;
export const TAG_RANGES = {
  pDirected: { min: TAG_RELEVANCE_FLOOR, max: DIMENSION_MAX },
  pInterest: { min: 0, max: DIMENSION_MAX },
};
/** What a plain tap commits — the repo-wide low-defaults policy. */
export const TAP_DEFAULT = { pDirected: 0.1, pInterest: 0.1 };

/** `p_d`. Neither "valence" nor "p_d" ever reaches the screen. */
export const DIRECTED_LABEL = "For or against";
/** `p_i`. Neither "connection" nor "p_i" ever reaches the screen. */
export const INTEREST_LABEL = "How much reaches you";
/** The ends of each axis, named. A slider from −1 to +1 needs its poles said. */
export const DIRECTED_POLES = ["Against", "For"];
export const INTEREST_POLES = ["Less", "More"];

/* THE AXIS NAMES TRAVEL WITH THE RECORD FAMILY, exactly as the poles already
   do (`STANCE_AXES`, StancePad.jsx). The poles say where an axis ENDS; these
   say what it ASKS, and both are the family's words rather than the control's.
   A stance asks "For or against" because its slots hold valence and
   connection; an Affinity's hold association and attraction, which is a
   different question in the same two slots. The names reach only the surfaces
   that SAY the axis — the sliders, the direct-entry labels, and every spoken
   readout — because the field itself draws poles and no question at all.
   Leaving them in the control is what let the accessible route ask one
   family's question about another family's record (backlog item 79). */
export const STANCE_AXIS_NAMES = { directed: DIRECTED_LABEL, interest: INTEREST_LABEL };
/** What the middle pair is: the edge being authored, not the bundle it joins. */
export const PICK_LABEL = "Your pick";

/* WHAT THE STANDING'S LABEL GAINS WHEN IT BECOMES A DOOR (the change-histories
   round). The pad's "Current opinion" is a sum, and a sum hides what it was
   summed from: a reader whose standing reads +1.00 / +1.00 cannot tell from the
   face whether one record or twenty-seven built it. So the label carries the
   promise of the timeline rather than a second control beside it — the readout
   IS the door, and the tail is the only ink the door costs.

   V1.0 PASSES NO HISTORY DOOR (readme §13, the scope cut's F-1): no canonical
   screen hands `onOpenHistory`, so the label renders as a plain span and no
   door exists in V1.0. The change-histories round wires it. */
export const HISTORY_DOOR_TAIL = " · see how it built";

export const SEVERED_LABEL = "Walked back";
export const NO_STANDING_LABEL = "No opinion yet";

/* THE WAY OUT IS THE FAMILY'S WORD TOO (jakob 2026-09-15). The poles and the
   questions already travel per record family; the walk-away did not, and it
   showed — a topic pad offered `Walk it back` and read `Walked back`, which is
   the vocabulary of a relationship with a person. jakob, refusing three tidier
   variants of the same register: "nah thats all to complicated for users..
   instead of walk back we could just call it 'disconnect' or sth like this. and
   then we can say 'no opinion towards #saltmaps' or sth similar.. we want human
   wording not this nerdy stuff!"

   SO A FAMILY MAY NAME ITS OWN SEVERANCE, through the same object it names its
   axes with, and where it does not these words stand — the person family's, and
   the default for everything else. The sentences are FUNCTIONS of what they
   name: the target, and for one of them the figure the reader is being shown.
   That keeps the words where a designer reads them and the arithmetic where the
   control computes it, and it means a family's object carries no target of its
   own — one constant serves every topic page there will ever be. */
export const STANCE_SEVERANCE_WORDS = {
  /** The pad's standing control, and the confirming button in its dialog. */
  control: "Walk it back",
  /** The confirming button's label while its signing is in flight. */
  busy: "Walking it back…",
  title: () => "Walk it all back?",
  effect: (targetLabel) =>
    `Your opinion of ${targetLabel} drops to nothing. It stops reaching your feed, you stop earning from it, and nothing passes on through you.`,
  sum: (targetLabel, total) =>
    `Everything you've said about ${targetLabel} adds up to ${total}, and that is what this walks back.`,
  /** How a bundle already at nothing reads, wherever it is read as a sentence. */
  gone: (targetLabel) => `You've walked ${targetLabel} back to nothing.`,
  /** The same fact as a LABEL, beside a face, where no sentence fits. */
  zero: SEVERED_LABEL,
  /** What the pad says a pick of (0, 0) would do. */
  landing: "This takes you back to zero.",
  help: "Walk it back takes everything you've said to nothing. It has its own confirmation, and each thing you've said is walked back by its own signature.",
  helpAlternates: "Walk it back takes everything to nothing, and each thing you've said is walked back by its own signature.",
};

/* THE WRITE RULE'S WORDS, AT THE STANCE FAMILY'S SCALES (copy-voice, *Faults
   by code*). The seal's panel says the draft is kept; nothing in this family
   keeps a draft, so its fact stops at what was not signed or spent. One
   object, because the pad, the alternates, the row and the two dialogs
   raised over the pad all say the same refusal, and a sentence kept in two
   files is a sentence that drifts:

   · `title`, `padFact` and `help` — the notice panel standing where the
     landing line and the commit row were (the pad, the alternates), its "?"
     the seal panel's own dialog.
   · `row` — the quiet line under a target's face, after a hold.
   · `dialog` — the line in the notice's olive band (`NoticeBand`, jakob
     2026-12-15) in a dialog raised over the pad (the walk-back, the empty
     sign), where the fault line would stand: the row's words, and
     the fact the cost line just above it makes the reader ask (seam 245,
     ask 15). */
export const WRITE_RULE_WORDS = {
  title: "You've reached the signing limit",
  padFact: "Only so much can be signed in a short time. Nothing was signed or spent.",
  help: "Why signing waits",
  row: "Signing limit reached for now.",
  dialog: "Signing limit reached for now. Nothing was signed or spent.",
};

/** A family's severance words, or the default family's. */
export function severanceWords(names) {
  return (names && names.severance) || STANCE_SEVERANCE_WORDS;
}
/** What a bundle at exactly (0, 0) reads as. */
export const ZERO_BUNDLE_EMOJI = "🤷";
/* ONE NUMBER AT ZERO THINKS; BOTH AT ZERO SHRUG (jakob 2026-10-20: "shrug
   should be the 0,0 only"). A state with exactly one number at zero —
   interested, no side taken, and its siblings; the one-axis 0.00, which is
   `(0, 1)` with the pin — wears 🤔, outside both tables like 🤷 and 🫥, so
   the held, unreachable state never reads as severance's face. */
export const UNREACHABLE_EMOJI = "🤔";
/** The face an unauthored target wears at rest — the dotted-line face, deliberately
    outside the table so an empty control cannot read as an opinion already given. */
export const RESTING_FACE_EMOJI = "🫥";

/** Visually hidden, still read aloud — where the anchors' words now live. */
export const SR_ONLY = {
  position: "absolute",
  width: "1px",
  height: "1px",
  padding: 0,
  margin: "-1px",
  overflow: "hidden",
  clip: "rect(0 0 0 0)",
  whiteSpace: "nowrap",
  border: 0,
};

export const STANCE_ANCHORS = [
  { pDirected: 0.15, pInterest: 0.15, emoji: "🙂", label: "Nice" },
  { pDirected: 0.55, pInterest: 0.2, emoji: "😊", label: "Like this" },
  { pDirected: 0.9, pInterest: 0.25, emoji: "😍", label: "Love this" },
  { pDirected: 0.2, pInterest: 0.6, emoji: "👀", label: "Show me more" },
  { pDirected: 0.6, pInterest: 0.65, emoji: "🤩", label: "Really into this" },
  { pDirected: 0.25, pInterest: 0.95, emoji: "🍿", label: "Tell me everything" },
  { pDirected: 0.95, pInterest: 0.9, emoji: "🔥", label: "All in" },
  { pDirected: -0.15, pInterest: 0.15, emoji: "😕", label: "Not for me" },
  { pDirected: -0.55, pInterest: 0.25, emoji: "🙁", label: "Don't like this" },
  { pDirected: -0.9, pInterest: 0.3, emoji: "😠", label: "Really against this" },
  { pDirected: -0.45, pInterest: 0.75, emoji: "😤", label: "Against, but keep me posted" },
  { pDirected: -0.9, pInterest: 0.9, emoji: "🤬", label: "Against, and I want all of it" },
  { pDirected: 0.2, pInterest: -0.2, emoji: "😶", label: "Fine, just not for me" },
  { pDirected: 0.7, pInterest: -0.3, emoji: "😌", label: "Good, but not in my world" },
  { pDirected: 0.3, pInterest: -0.8, emoji: "🙈", label: "Rather not see this" },
  { pDirected: 0.9, pInterest: -0.85, emoji: "🤐", label: "Good, keep it away" },
  { pDirected: -0.2, pInterest: -0.2, emoji: "😑", label: "Meh" },
  { pDirected: -0.6, pInterest: -0.45, emoji: "😖", label: "Dislike, keep away" },
  { pDirected: -0.35, pInterest: -0.85, emoji: "🚫", label: "Keep this away" },
  { pDirected: -0.9, pInterest: -0.9, emoji: "💀", label: "Absolutely not" },
];

/* THE ONE-AXIS TABLE (jakob's ruling, 2026-09-14). It answers for a value
   that names no pair, which `nearestAnchor` cannot: the backing an author
   signs with their own content (`AttachmentReadout`). The authoring families
   are census-pinned to one free parameter — Publish and Owner carry `p_d = a`
   with `p_i = 1`, never a choice (jakob 2026-10-16, PR-101) — so the pick is
   one number and its face reads here. These six are the twenty's pure-valence
   spine, the mild, middle and far face on each side, at ±0.15, ±0.55 and
   ±0.90. Glyph, word and position are READ from `STANCE_ANCHORS`, so the six
   are six OF the twenty and cannot drift from them.

   THE BANDS ARE WRITTEN, NOT COMPUTED. They are the midpoints between
   neighbouring anchors — ±0.35 between the mild and the middle face, ±0.725
   between the middle and the far one — but derived at runtime the first of
   those comes out as −0.7250000000000001, and a band edge that depends on the
   order of a multiply is a face that depends on the platform. So the edges are
   spelled, and every comparison below is a `<` or an `===`.

   EACH ROW OWNS THE AXIS UP TO ITS `to`, and `toInclusive` says whether the
   edge itself belongs to it. Away from the edges this is the nearest anchor by
   distance; the asymmetry in `toInclusive` is where the two ruled tie-breaks
   live: AT A MIDPOINT THE MILDER FACE WINS — the one nearer zero. On the
   negative side that is the band above, so a negative row stops short of its
   edge; on the positive side it is the band below, so a positive row keeps
   it. The 😕 row stops short of zero and the 🙂 row would take it, but
   `nearestValenceAnchor` answers exactly 0.00 before the table is read: it
   wears 🤔 (jakob 2026-10-20), the one-zero face. Six monotone bands covering the
   closed axis, and the same face everywhere. */
export const VALENCE_SIX = [
  { emoji: "😠", to: -0.725, toInclusive: false },
  { emoji: "🙁", to: -0.35, toInclusive: false },
  { emoji: "😕", to: 0, toInclusive: false },
  { emoji: "🙂", to: 0.35, toInclusive: true },
  { emoji: "😊", to: 0.725, toInclusive: true },
  { emoji: "😍", to: DIMENSION_MAX, toInclusive: true },
].map((band) => {
  const anchor = STANCE_ANCHORS.find((a) => a.emoji === band.emoji);
  return { ...band, pDirected: anchor.pDirected, label: anchor.label };
});

/* THE TAG TABLE IS ITS OWN, AND IT IS DISJOINT FROM THE STANCE FACES (jakob's
   ruling, the tag pad round). Not one glyph appears in both tables, and that is
   the point rather than an accident of picking: a face that means "Like this"
   on a post must never also mean "locked on" about a topic, or the one lossy
   readout the system has starts lying about which family a reader is looking
   at. The stance table is twenty faces; this one is thirteen objects.

   IT READS AS A SENTENCE ABOUT AN OBJECT, NOT A FEELING. A tag is a claim
   about what a post is about — it has no mood to wear — so each row names a
   thing that stands in for a degree of aboutness held at a degree of
   certainty: a key, a magnet, a die, a fishhook.

   THE GRID IS FOUR BY THREE. Aboutness runs Barely → Entirely across four
   columns, certainty runs Guessing → Certain up three rows, and the twelve
   sit at the band centres. `💯` is the thirteenth and floats: it sits just
   left of `🎯` and higher, so the very top of the field — all of it, said
   flat out — is reachable without stealing the Entirely corner from the row
   that owns it.

   LIKE `STANCE_ANCHORS`, THIS TABLE IS THE CONTRACT — both clients read these
   thirteen rows, and a change here changes both apps. The words are the
   spoken reading, never drawn beside the face: stance-control's rule that the face
   carries the feel and the pair carries the fact holds for a tag too. */
export const TAG_ANCHORS = [
  { pDirected: 0.15, pInterest: 0.9, emoji: "🔍", label: "had to look, but it's in there" },
  { pDirected: 0.45, pInterest: 0.9, emoji: "🔗", label: "definitely linked" },
  { pDirected: 0.72, pInterest: 0.9, emoji: "🔒", label: "locked on" },
  { pDirected: 0.95, pInterest: 0.9, emoji: "🎯", label: "exactly this" },
  { pDirected: 0.15, pInterest: 0.55, emoji: "💧", label: "a drop of it, I think" },
  { pDirected: 0.45, pInterest: 0.55, emoji: "🧩", label: "a piece of the picture" },
  { pDirected: 0.72, pInterest: 0.55, emoji: "🧲", label: "pulled toward it" },
  { pDirected: 0.95, pInterest: 0.55, emoji: "🗝️", label: "likely the key to it" },
  { pDirected: 0.15, pInterest: 0.15, emoji: "❔", label: "faint maybe" },
  { pDirected: 0.45, pInterest: 0.15, emoji: "🎲", label: "could go either way" },
  { pDirected: 0.72, pInterest: 0.15, emoji: "🎣", label: "fishing for it" },
  { pDirected: 0.95, pInterest: 0.15, emoji: "🔮", label: "big claim, divined" },
  { pDirected: 0.86, pInterest: 0.95, emoji: "💯", label: "all of it, full stop" },
];

export function clampDimension(value, min = DIMENSION_MIN, max = DIMENSION_MAX) {
  if (Number.isNaN(value)) return 0;
  const bounded = Math.min(max, Math.max(min, value));
  return bounded === 0 ? 0 : bounded;
}

export function clampPair(pair, ranges = STANCE_RANGES) {
  return {
    pDirected: clampDimension(pair.pDirected, ranges.pDirected.min, ranges.pDirected.max),
    pInterest: clampDimension(pair.pInterest, ranges.pInterest.min, ranges.pInterest.max),
  };
}

/** The nearest anchor by Euclidean distance; the first of an exact tie wins. */
export function nearestAnchor(pair) {
  let best = STANCE_ANCHORS[0];
  let bestDistance = Number.POSITIVE_INFINITY;
  for (const anchor of STANCE_ANCHORS) {
    const dd = anchor.pDirected - pair.pDirected;
    const di = anchor.pInterest - pair.pInterest;
    const distance = dd * dd + di * di;
    if (distance < bestDistance) {
      best = anchor;
      bestDistance = distance;
    }
  }
  return best;
}

/** The nearest TAG anchor, over the thirteen objects rather than the twenty
 *  faces. Exported because the rows that draw a tag's pair without the pad —
 *  `TaggedRow`, `ReferenceRow`'s topic edge — need the same glyph the pad
 *  shows, and a second walk of the table would be a second table. */
export function nearestTagAnchor(pair) {
  let best = TAG_ANCHORS[0];
  let bestDistance = Number.POSITIVE_INFINITY;
  for (const anchor of TAG_ANCHORS) {
    const dd = anchor.pDirected - pair.pDirected;
    const di = anchor.pInterest - pair.pInterest;
    const distance = dd * dd + di * di;
    if (distance < bestDistance) {
      best = anchor;
      bestDistance = distance;
    }
  }
  return best;
}

/* EXACTLY 0.00 THINKS on the one axis (jakob 2026-10-16, its face 🤔 since
   2026-10-20): a backing of zero takes no side — with the second number
   pinned at 1 it folds to `(0, 1)`, unreachable on its own path — so it
   wears the one-zero face, never a band's smile. Only the exact value — the
   bands keep the rest of the axis as ruled. */
export const ZERO_BACKING_LABEL = "No side taken";

/** The face a ONE-AXIS pick wears — 🤔 at exactly 0.00, otherwise the first
 *  `VALENCE_SIX` band the value falls inside. The bands cover the closed axis,
 *  so every value has exactly one; out of range is clamped in rather than
 *  refused, the way the pad clamps. */
export function nearestValenceAnchor(pDirected) {
  const value = clampDimension(pDirected);
  if (value === 0) return { emoji: UNREACHABLE_EMOJI, label: ZERO_BACKING_LABEL, pDirected: 0, to: 0, toInclusive: true };
  for (const band of VALENCE_SIX) {
    if (value < band.to || (band.toInclusive && value === band.to)) return band;
  }
  return VALENCE_SIX[VALENCE_SIX.length - 1];
}

/* FACES FOLLOW THE VALUE, EVERYWHERE (jakob 2026-10-21, seam 242). Any pair
   drawn as a face — the pick, a standing opinion, the resting anchor, a
   record's row, the snackbar — reads here, and the table reads only a pair
   with both numbers non-zero: exactly (0, 0) shrugs, exactly one zero thinks
   and names its state (`unreachableHead`). A pick of (+0.10, 0.00) is the
   held, unreachable state whether it is being picked or already stands, so
   it wears the face the landing beneath it wears. 🫥 stays the control's
   own, outside every value. */
export function bundleReadout(pair, zeroLabel = SEVERED_LABEL) {
  const dZero = pair.pDirected === 0;
  const iZero = pair.pInterest === 0;
  if (dZero && iZero) return { emoji: ZERO_BUNDLE_EMOJI, label: zeroLabel };
  if (dZero || iZero) return { emoji: UNREACHABLE_EMOJI, label: unreachableHead(pair) };
  return nearestAnchor(pair);
}

/* A PICK OF NOTHING SAYS NOTHING. A pick at exactly (0, 0) is not a walk-back —
   it adds nothing to what stands — so its spoken word is its own. So is a
   STANDING at (0, 0) that was never walked back: an empty sign joined it
   (jakob 2026-10-21), and `Walked back` would be false of it. */
export const EMPTY_PICK_LABEL = "Says nothing";

/* A TAG'S PAIR FOLLOWS THE SAME LAW (hashtag.md §4): `(0, 0)` is the
   withdrawal, and a tag at zero on one number only is routing-inert but not
   withdrawn — a claim, not nothing. So a tag's face shrugs at (0, 0), thinks
   at one zero, and reads the thirteen objects otherwise; the words are the
   tag family's, never a stance's. */
export const TAG_WITHDRAWN_LABEL = "withdrawn";
export function tagUnreachableHead(pair) {
  return pair.pDirected === 0 ? "not about it at all" : "no certainty at all";
}
export function tagReadout(pair) {
  const rZero = pair.pDirected === 0;
  const cZero = pair.pInterest === 0;
  if (rZero && cZero) return { emoji: ZERO_BUNDLE_EMOJI, label: TAG_WITHDRAWN_LABEL };
  if (rZero || cZero) return { emoji: UNREACHABLE_EMOJI, label: tagUnreachableHead(pair) };
  return nearestTagAnchor(pair);
}

/* The read-only value readout (profile round, 2026-09-01): a stance RECORD's
   face and pair drawn plainly wherever a stance is data rather than a control
   — the opinions page's rows, the chronicle's opinion entries. Never
   interactive: acting on a person means opening their profile first (jakob —
   giving an opinion here is more deliberate than a follow). */
export function StanceValue({ pDirected, pInterest, showPair = true, zeroLabel = SEVERED_LABEL, node }) {
  const pair = { pDirected, pInterest };
  /* A row cannot tell a walked-back (0,0) from an empty-signed one by the
     numbers — the data says which, through `zeroLabel`: a never-severed
     standing passes `EMPTY_PICK_LABEL` so it speaks "Says nothing". */
  const readout = bundleReadout(pair, zeroLabel);
  return (
    <span
      role="img"
      aria-label={`${readout.label}, ${formatStancePair(pair)}`}
      style={{ display: "inline-flex", alignItems: "center", gap: 6 }}
      data-node={node}
    >
      <span aria-hidden="true" style={{ fontSize: "var(--text-title-medium)", lineHeight: "var(--text-title-medium--line-height)", letterSpacing: "var(--text-title-medium--letter-spacing)", fontWeight: "var(--text-title-medium--font-weight)" }} data-node={node && "face"}>
        {readout.emoji}
      </span>
      {showPair && (
        <span
          className="cg-exact"
          aria-hidden="true"
          style={{ fontSize: "var(--text-body-small)", lineHeight: "var(--text-body-small--line-height)", letterSpacing: "var(--text-body-small--letter-spacing)", fontWeight: "var(--text-body-small--font-weight)", color: "var(--text-secondary)", whiteSpace: "nowrap" }}
          data-node={node && "exact"}
        >
          {formatStancePair(pair)}
        </span>
      )}
    </span>
  );
}

/* THE MINUS IS U+2212, NOT A HYPHEN (readme §3, *Numbers*). The guideline
   writes a negative pair `−0.90 / +0.30`, and MINUS SIGN is the character that
   pairs with `+` — it carries the plus's width and sits on the plus's optical
   axis, where U+002D HYPHEN-MINUS is a narrow dash set for word-joining. A
   signed pair written with a hyphen has one arm shorter than the other, which
   is the one asymmetry a value drawn as `x / y` cannot afford.

   It is SUBSTITUTED BY PART, not by string surgery: `Intl.NumberFormat` names
   the sign `minusSign` in `formatToParts`, so the swap touches the sign and
   can never reach a digit or a separator. */
const MINUS_SIGN = "−";

const DIMENSION_FORMAT = new Intl.NumberFormat("en-US", {
  signDisplay: "always",
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

/** Always signed, two decimals. The sign carries the direction, so it shows at zero. */
export function formatDimension(value) {
  return DIMENSION_FORMAT.formatToParts(value)
    .map((part) => (part.type === "minusSign" ? MINUS_SIGN : part.value))
    .join("");
}

/** Unsigned, two decimals — for a value whose range has no negative half. */
export function formatUnsigned(value) {
  return new Intl.NumberFormat("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(value);
}

/** `+0.40 / +0.20`-style. Valence first, matching the pad's horizontal-then-vertical order. */
export function formatStancePair(pair) {
  return `${formatDimension(pair.pDirected)} / ${formatDimension(pair.pInterest)}`;
}

/* A TAG'S PAIR IS NOT A STANCE'S, AND IT MUST NOT LOOK LIKE ONE (jakob's
   ruling, the tag round). Relevance is a signed Dimension over [-1, +1] and
   keeps the sign, which is the whole content of the value. Confidence is
   census-bounded to [0, 1] (hashtag.md §4, `TagInput` in api-spec.md), so a
   `+` on it advertises a pole that does not exist — it reads unsigned:
   `+0.40 / 0.90`. Two decimals either way, the system's one number format.
   The difference between the two shapes is the point: a reader who can tell a
   tag's pair from a stance's at a glance is being told the truth about which
   family they are looking at. */
export function formatTagPair(pair) {
  return `${formatDimension(pair.pDirected)} / ${formatUnsigned(pair.pInterest)}`;
}

/** The same two values with their axes named, for surfaces without the pad's layout. */
export function formatStanceWords(pair, names = STANCE_AXIS_NAMES) {
  return `${names.directed} ${formatDimension(pair.pDirected)}, ${names.interest} ${formatDimension(pair.pInterest)}`;
}

/** Where a pick lands the bundle: `clip` of RAW SUM plus pick, folded locally.
 *  `nothingStands` is the bundle's own word — no record ever, or already
 *  walked back to nothing — and a (0, 0) landing over it is the EMPTY SIGN's
 *  (`empty`), never a walk-back: there is nothing to go back from. */
export function localLanding(rawSum, pick, nothingStands = false) {
  const landing = clampPair({
    pDirected: rawSum.pDirected + pick.pDirected,
    pInterest: rawSum.pInterest + pick.pInterest,
  });
  const severed = landing.pDirected === 0 && landing.pInterest === 0;
  return {
    landing,
    inert: landing.pDirected === 0 || landing.pInterest === 0,
    severed,
    empty: severed && nothingStands,
  };
}

export function standingLine(bundle, targetLabel) {
  if (bundle === undefined) return "Checking your current opinion…";
  if (bundle === null || bundle.records === 0) return `${ZERO_BUNDLE_EMOJI} No opinion on ${targetLabel} yet.`;
  if (bundle.severed) return `${ZERO_BUNDLE_EMOJI} You've walked ${targetLabel} back to nothing.`;
  // Face and pair; the words ride the spoken line beside it.
  return `Current opinion ${bundleReadout(bundle.current).emoji} ${formatStancePair(bundle.current)}`;
}

/**
 * The severance read, split so the two numbers can be introduced in an order that
 * makes sense.
 *
 * The raw sum LEADS and the fold is derived from it. Stating the fold first and
 * the raw sum second reads as arithmetic that does not work — "my opinion is +1.00,
 * so why does walking back take 1.40?" — because it presents the capped number as
 * the thing that exists and the true total as a correction to it. The total is
 * what the reader built up; the cap is what the feed reads of it. In that order it
 * explains itself, and *Two numbers, never one*'s "clipped is not hidden" is
 * honoured without confusing anyone.
 *
 * `capped` is false when the sum never reached the clip, and then there is only
 * one number to show and no aside to make.
 *
 * THE ONE EXEMPTION FROM GEEK MODE (jakob's ruling, backlog item 53). These two
 * numbers carry no `cg-exact` marker and paint in both modes: the sheet exists to
 * show the DIFFERENCE between the raw sum and the fold, and the faces are a
 * lossy readout — the two would wear the same glyph, which is the whole content
 * of the sheet erased. A reader about to walk back everything they have said is
 * owed the arithmetic, whatever their reading setting says.
 */
export function severanceParts(bundle, targetLabel) {
  if (bundle === undefined) return { sentence: "Checking your current opinion…" };
  if (bundle === null || bundle.records === 0) {
    return { sentence: `${ZERO_BUNDLE_EMOJI} No opinion on ${targetLabel} yet.` };
  }
  const raw = formatStancePair(bundle.rawSum);
  const folded = formatStancePair(bundle.current);
  return { raw, folded, capped: raw !== folded };
}

/* THE READOUTS' LABELS TRAVEL WITH THE RECORD FAMILY TOO (jakob's ruling, the
   night batch 2026-10-01 — audit K5.3). A citation opened on an edit already
   stands, and its records NET (`ReferenceClaim`, api-spec.md): a pick there is
   one more record added to what stands, exactly the stance pad's arithmetic, so
   it is read back in the stance pad's three readouts. But a citation is not an
   opinion, so the two readouts that name the bundle take the family's labels
   when it gives them, and a family that borrows the stance faces only as a
   lossy readout (`anchorWord: false`) keeps the anchor's word out of what is
   spoken — `RefPair`'s rule, carried into the masters. A family that names
   none of these gets the stance's words unchanged. */
function readoutWords(names) {
  return {
    current: (names && names.current) || "Current opinion",
    resulting: (names && names.resulting) || "Resulting opinion",
    anchorWord: !(names && names.anchorWord === false),
  };
}

/* ONE ZERO IS A DELIBERATE STATE, NOT A LOSS (jakob 2026-10-20, seam 240).
   A landing with exactly one number at zero — `(0, x)` or `(y, 0)` — is a
   stance someone can mean: interested, no side taken; or a side taken with
   nothing asked of what reaches them. The fold gives it `w̃ = 0`, so it shapes
   no feed — the docs call it UNREACHABLE — but it is held, and it is not
   severance: only `(0, 0)` is, and that keeps its own named, confirmed act and
   its own line (`severanceWords(names).landing`).

   So the landing reads the state, wearing the one-zero face 🤔 — the one-axis
   pads' face for exactly 0.00, the same fact at two axes — and says once what
   it costs. The sign of the other number decides the words: "interested" is
   false of a pick that keeps the thing away. The head names the state; the
   tail is the one consequence worth saying. */
export const UNREACHABLE_TAIL = "this won't shape anyone's feed.";

export function unreachableHead(pair) {
  if (pair.pDirected === 0) return pair.pInterest > 0 ? "Interested, no side taken" : "Rather not see it, no side taken";
  return pair.pDirected > 0 ? "For it, no interest either way" : "Against it, no interest either way";
}

/* A (0, 0) LANDING WITH NOTHING STANDING SAYS NOTHING (seam 245, ask 20).
   Over a bundle that holds no record, or one already walked back, a pick
   landing (0, 0) is the empty sign (`EmptySignConfirm`), and the severance
   family's `This takes you back to zero.` is false of it — there is nothing
   to go back from. It reads as a landing reads: `Resulting opinion`, the
   shrug, and the empty sign's own word. */
export const EMPTY_LANDING_WORDS = `${EMPTY_PICK_LABEL}.`;

export function landingLine(landing, names = STANCE_AXIS_NAMES) {
  if (landing === null || landing === undefined) return "Adding it up…";
  if (landing.empty) return `${readoutWords(names).resulting} ${ZERO_BUNDLE_EMOJI} ${EMPTY_LANDING_WORDS}`;
  if (landing.severed) return severanceWords(names).landing;
  const { resulting } = readoutWords(names);
  if (landing.inert) return `${resulting} ${UNREACHABLE_EMOJI} ${unreachableHead(landing.landing)} — ${UNREACHABLE_TAIL}`;
  const readout = bundleReadout(landing.landing);
  return `${resulting} ${readout.emoji} ${formatStancePair(landing.landing)}`;
}

/* The confirmation a signed gesture leaves. Names where it LEFT the viewer.

   IT IS BUILT FROM SPANS, NOT A SENTENCE (jakob's ruling, the geek round —
   backlog item 53.1). A snackbar that spelled the pair in prose was the one
   Group A reading the mode could not reach: a sentence carries no marker. So
   the face is the reading, the digits ride a `cg-exact` span behind it, and a
   screen-reader twin says the whole thing — including the anchor's word, which
   the eye gets from the face — in both modes.

   The severed line has no pair to show and stays a plain string. */
export function signedLine(standing, records, severed, targetLabel, names = STANCE_AXIS_NAMES) {
  const acts = records === 1 ? "Signed" : `Signed ${records} things`;
  const sever = severanceWords(names);
  if (severed) return `${acts}, still settling. ${sever.gone(targetLabel)}`;
  // Not severed, so a standing at exactly (0, 0) is an empty sign's: it says nothing.
  const readout = bundleReadout(standing, EMPTY_PICK_LABEL);
  return (
    <>
      <span aria-hidden="true">
        {`${acts}, still settling. Current opinion `}
        {readout.emoji}
        <span className="cg-exact">{` (${formatStancePair(standing)})`}</span>
      </span>
      <span style={SR_ONLY}>
        {`${acts}, still settling. Current opinion: ${readout.label}, ${formatStanceWords(standing, names)}`}
      </span>
    </>
  );
}

/* ONE LINE, WHATEVER IT READS: face, then the exact figure, then the spoken
   twin. A one-axis readout draws a shorter number, not a different shape — so
   the markup is written once and the two readouts differ only in what they
   hand it. */
/* `node` is the data-node name its placer gives the readout (seam 248): the
   line takes it, the face `face` and the digits `exact`, as `StanceValue`
   names its own. Given none, it renders exactly as before. */
function ReadoutLine({ emoji, exact, spoken, style, node }) {
  return (
    <span style={{ display: "inline-flex", alignItems: "baseline", gap: "var(--space-2)", flex: "none", ...style }} data-node={node}>
      <span aria-hidden="true" data-node={node && "face"}>{emoji}</span>
      {/* NEVER WRAPS. This sits in the post card's affordance row, which is one
          line by rule — a pair broken across two text lines reads as a two-line
          block even when the row height has not changed. */}
      <span className="cg-exact" aria-hidden="true" style={{ fontSize: "var(--text-body-small)", lineHeight: "var(--text-body-small--line-height)", letterSpacing: "var(--text-body-small--letter-spacing)", fontWeight: "var(--text-body-small--font-weight)", color: "var(--text-secondary)", whiteSpace: "nowrap" }} data-node={node && "exact"}>
        {exact}
      </span>
      {/* The spoken reading is the same in both modes: geek mode is a drawing
          setting, and a reader on a screen reader is owed the values either way. */}
      <span style={SR_ONLY}>{spoken}</span>
    </span>
  );
}

/** Face and pair, and the words for a reader who cannot see the face (readme §10). */
export function StanceReadout({ pair, kind = "pick", zeroLabel = SEVERED_LABEL, names = STANCE_AXIS_NAMES, style, node }) {
  const readout = bundleReadout(pair, kind === "standing" ? zeroLabel : EMPTY_PICK_LABEL);
  return (
    <ReadoutLine
      emoji={readout.emoji}
      exact={formatStancePair(pair)}
      spoken={`${readout.label}, ${formatStanceWords(pair, names)}`}
      style={style}
      node={node}
    />
  );
}

/* THE BACKING AN AUTHOR SIGNS WITH THEIR OWN CONTENT IS ONE NUMBER (jakob
   2026-10-16, PR-101). Publish — Owner for a listing, Send for a message — is
   a single-parameter family: `p_d` is the author's attachment, their
   BACKING, and `p_i` is pinned at 1 by the census, so a pair would draw a
   second figure nobody can choose. The face comes from `VALENCE_SIX` (🤔 at
   exactly 0.00), and the spoken twin names the one axis there is. The
   author's OPINION on their own content is a different record — an ordinary
   Opinion through the content's face, read by `StanceReadout` like any
   other. Backing is the authoring bundle; opinion is the face's. */
export function AttachmentReadout({ pDirected, style, node }) {
  const band = nearestValenceAnchor(pDirected);
  const exact = formatDimension(pDirected);
  return <ReadoutLine emoji={band.emoji} exact={exact} spoken={`${band.label}, ${DIRECTED_LABEL} ${exact}`} style={style} node={node} />;
}

/** The bundle, split for rendering: either a sentence, or a readout to lay out. */
export function standingParts(bundle, targetLabel, names = STANCE_AXIS_NAMES) {
  const sever = severanceWords(names);
  if (bundle === undefined) return { sentence: "Checking your current opinion…" };
  if (bundle === null || bundle.records === 0) return { sentence: `${ZERO_BUNDLE_EMOJI} No opinion on ${targetLabel} yet.` };
  if (bundle.severed) return { sentence: `${ZERO_BUNDLE_EMOJI} ${sever.gone(targetLabel)}` };
  // Severed is answered above, so a standing at exactly (0, 0) here says nothing.
  const readout = bundleReadout(bundle.current, EMPTY_PICK_LABEL);
  const words = readoutWords(names);
  return {
    label: words.current,
    emoji: readout.emoji,
    pair: formatStancePair(bundle.current),
    spoken: `${words.current}: ${words.anchorWord ? `${readout.label}, ` : ""}${formatStanceWords(bundle.current, names)}`,
  };
}

/** The landing, split the same way. */
export function landingParts(landing, names = STANCE_AXIS_NAMES) {
  if (landing === null || landing === undefined) return { sentence: "Adding it up…" };
  const words = readoutWords(names);
  if (landing.empty) {
    return {
      label: words.resulting,
      emoji: ZERO_BUNDLE_EMOJI,
      head: EMPTY_PICK_LABEL,
      words: EMPTY_LANDING_WORDS,
      spoken: `${words.resulting}: ${EMPTY_LANDING_WORDS}`,
    };
  }
  if (landing.severed) return { sentence: landingLine(landing, names) };
  if (landing.inert) {
    const head = unreachableHead(landing.landing);
    return {
      label: words.resulting,
      emoji: UNREACHABLE_EMOJI,
      head,
      words: `${head} — ${UNREACHABLE_TAIL}`,
      spoken: `${words.resulting}: ${head} — ${UNREACHABLE_TAIL}`,
    };
  }
  const readout = bundleReadout(landing.landing, severanceWords(names).zero);
  return {
    label: words.resulting,
    emoji: readout.emoji,
    pair: formatStancePair(landing.landing),
    spoken: `${words.resulting}: ${words.anchorWord ? `${readout.label}, ` : ""}${formatStanceWords(landing.landing, names)}`,
  };
}

/* One labelled readout: the name of the quantity, then the face and the numbers on
   the line below it. Three of these stack in the pad — current opinion, the pick,
   the resulting opinion — and they are formatted identically so the eye can compare
   them without reading. */
export const SETTLE_MS = 500;

/* What the readouts say aloud: the value once it has stopped changing for
   `SETTLE_MS`. A static render — and the first paint — say the value as it
   stands, so nothing is withheld; only a run of changes is held back until it
   rests. */
export function useSettled(value, ms = SETTLE_MS) {
  const [settled, setSettled] = React.useState(value);
  React.useEffect(() => {
    if (value === settled) return undefined;
    const timer = setTimeout(() => setSettled(value), ms);
    return () => clearTimeout(timer);
  }, [value, settled, ms]);
  return settled;
}

/* NAMED ONLY WHERE THE PAD IS (design ⇄ impl seam 002, the pad tails, jakob
   2026-10-07 ruling 40): given a `node`, the block is that readout — the
   pad's `current`, `pick` or `landing` — and, when it reads as a readout and
   not a sentence, names its `label`, `face` and `exact` pair, the anchor's
   own words for the face and the figure. */
function ReadoutBlock({ label, emoji, pair, spoken, sentence, words, head, onExplainZero, zeroShown = false, big = false, style, onOpenHistory, node }) {
  // Spoken once the readout rests (the K13 round); drawn at once.
  const said = useSettled(sentence !== undefined ? sentence : spoken);
  if (sentence !== undefined) {
    return (
      <p style={{ margin: 0, fontSize: "var(--text-body-small)", lineHeight: "var(--text-body-small--line-height)", letterSpacing: "var(--text-body-small--letter-spacing)", fontWeight: "var(--text-body-small--font-weight)", color: "var(--text-secondary)", ...style }} data-node={node}>
        {/* A tag or a handle in the sentence is one unit (`nameInText`). */}
        <span aria-hidden="true">{nameInText(sentence)}</span>
        <span style={SR_ONLY}>{said}</span>
      </p>
    );
  }
  const labelInk = {
    fontSize: "var(--text-label-small)",
    lineHeight: "var(--text-label-small--line-height)",
    letterSpacing: "var(--text-label-small--letter-spacing)",
    fontWeight: "var(--text-label-small--font-weight)",
    color: "var(--text-secondary)",
  };
  return (
    <div style={{ display: "flex", flexDirection: "column", ...style }} data-node={node}>
      {onOpenHistory ? (
        /* THE LABEL LINE IS THE DOOR, and it is drawn as one. A readout that
           opened a surface without saying so would be a door nobody can see, so
           the line takes the `EditedMarker`'s tappable form — the same underline,
           the same quiet ink — and the tail says where it goes. It sits ABOVE the
           readout and well clear of the field below, so no drag of the knob can
           end on it. It answers to 48px with the pressed layer, as every
           pressable does (readme §4, the K13 round). */
        <button
          type="button"
          onClick={onOpenHistory}
          className="cg-state cg-focus cg-hit"
          style={{ ...labelInk, alignSelf: "flex-start", background: "none", border: 0, padding: 0, cursor: "pointer", fontFamily: "var(--font-sans)", textAlign: "left", textDecoration: "underline" }}
          data-node={node && "label"}
        >
          {label}
          {HISTORY_DOOR_TAIL}
        </button>
      ) : (
        <span aria-hidden="true" style={labelInk} data-node={node && "label"}>
          {label}
        </span>
      )}
      {words !== undefined ? (
        /* THE UNREACHABLE LANDING, and the empty sign's: the zero face and
           the state in words, where the pair would stand. Handed
           `onExplainZero` (the unreachable state only), the face is a door —
           its explanation replaces the pad's body in place, the "?"'s
           grammar — named by the state it explains. */
        <span style={{ display: "flex", alignItems: "baseline", gap: "var(--space-2)" }}>
          {onExplainZero ? (
            <button
              type="button"
              aria-label={head}
              aria-expanded={zeroShown}
              onClick={onExplainZero}
              className="cg-state cg-focus cg-hit"
              style={{ flex: "none", background: "none", border: 0, padding: 0, cursor: "pointer", fontSize: "var(--text-title-medium)", letterSpacing: "var(--text-title-medium--letter-spacing)", fontWeight: "var(--text-title-medium--font-weight)", lineHeight: 1.2 }}
              data-node={node && "zero"}
            >
              <span aria-hidden="true">{emoji}</span>
            </button>
          ) : (
            <span aria-hidden="true" style={{ flex: "none", fontSize: "var(--text-title-medium)", letterSpacing: "var(--text-title-medium--letter-spacing)", fontWeight: "var(--text-title-medium--font-weight)", lineHeight: 1.2 }} data-node={node && "face"}>
              {emoji}
            </span>
          )}
          <span aria-hidden="true" style={{ fontSize: "var(--text-body-small)", lineHeight: "var(--text-body-small--line-height)", letterSpacing: "var(--text-body-small--letter-spacing)", fontWeight: "var(--text-body-small--font-weight)", color: "var(--text-secondary)" }} data-node={node && "words"}>
            {words}
          </span>
        </span>
      ) : (
      <span aria-hidden="true" style={{ display: "inline-flex", alignItems: "baseline", gap: "var(--space-2)" }}>
        <span style={{ fontSize: big ? "var(--text-title-large)" : "var(--text-title-medium)", letterSpacing: big ? "var(--text-title-large--letter-spacing)" : "var(--text-title-medium--letter-spacing)", fontWeight: big ? "var(--text-title-large--font-weight)" : "var(--text-title-medium--font-weight)", lineHeight: 1.2 }} data-node={node && "face"}>
          {emoji}
        </span>
        <span className="cg-exact" style={{ fontSize: "var(--text-body-small)", lineHeight: "var(--text-body-small--line-height)", letterSpacing: "var(--text-body-small--letter-spacing)", fontWeight: "var(--text-body-small--font-weight)", color: big ? "var(--on-surface)" : "var(--text-secondary)", whiteSpace: "nowrap" }} data-node={node && "exact"}>
          {pair}
        </span>
      </span>
      )}
      <span style={SR_ONLY}>{said}</span>
    </div>
  );
}

/** The current opinion and the pick — everything that sits above the field. */
export function StanceStanding({ pick, bundle, targetLabel, names = STANCE_AXIS_NAMES, style, onOpenHistory, node }) {
  const anchor = bundleReadout(pick, EMPTY_PICK_LABEL);
  const { anchorWord } = readoutWords(names);
  return (
    <div aria-live="polite" style={{ display: "flex", flexDirection: "column", gap: "var(--space-2)", ...style }} data-node={node}>
      <ReadoutBlock {...standingParts(bundle, targetLabel, names)} onOpenHistory={onOpenHistory} node={node && "current"} />
      {/* The pick's own readout — above the field, never under the knob, because a
          thumb on the control covers exactly where feedback would otherwise sit. */}
      <ReadoutBlock
        big
        label={PICK_LABEL}
        emoji={anchor.emoji}
        pair={formatStancePair(pick)}
        spoken={`${PICK_LABEL}: ${anchorWord ? `${anchor.label}, ` : ""}${formatStanceWords(pick, names)}`}
        node={node && "pick"}
      />
    </div>
  );
}

/* THE ONE-AXIS PAD'S READOUTS (jakob 2026-10-16, PR-101): the stance pad's
   grammar, one number each. The pick IS the record — the pad never works in
   results — so the readouts say what is newly set and what it comes to. The
   compose pad has nothing standing, so its pick is its result and `Your pick`
   reads alone. An edit's pad reads `Current backing` (the bundle's net now)
   over `Your pick`, and `Backing after` beneath the field
   (`AttachmentLandingLine`). Faces read through `VALENCE_SIX`, 🤔 at exactly
   0.00. Given a `node`, the blocks are its `current` and `pick`. */
export const CURRENT_BACKING_LABEL = "Current backing";
export const BACKING_AFTER_LABEL = "Backing after";

function backingBlock(label, value) {
  const band = nearestValenceAnchor(value);
  const exact = formatDimension(value);
  return { label, emoji: band.emoji, pair: exact, spoken: `${label}: ${band.label}, ${DIRECTED_LABEL} ${exact}` };
}

export function AttachmentStanding({ pick, current, style, node }) {
  return (
    <div aria-live="polite" style={{ display: "flex", flexDirection: "column", gap: "var(--space-2)", ...style }} data-node={node}>
      {current !== undefined && <ReadoutBlock {...backingBlock(CURRENT_BACKING_LABEL, current)} node={node && "current"} />}
      <ReadoutBlock big {...backingBlock(PICK_LABEL, pick)} node={node && "pick"} />
    </div>
  );
}

/* WHERE THE PICK LANDS THE BACKING — beneath an edit's strip. The fold is the
   stance pad's: `clip` of the RAW SUM plus the pick, so a bundle that has
   summed past ±1 lands where the graph will put it, not where the clipped
   net suggests. And clipped is not hidden (*Two numbers, never one*): when
   the sum passes the cap, a quiet line says the total and the cap. */
export function attachmentLanding(rawSum, pick) {
  const raw = rawSum + pick;
  return { raw, landing: clampDimension(raw), capped: raw > DIMENSION_MAX || raw < DIMENSION_MIN };
}

export function AttachmentLandingLine({ rawSum, pick, style, node }) {
  const { raw, landing, capped } = attachmentLanding(rawSum, pick);
  return (
    <div aria-live="polite" style={{ display: "flex", flexDirection: "column", gap: "var(--space-1)", ...style }}>
      <ReadoutBlock {...backingBlock(BACKING_AFTER_LABEL, landing)} node={node} />
      {capped && (
        <p style={{ margin: 0, fontSize: "var(--text-body-small)", lineHeight: "var(--text-body-small--line-height)", letterSpacing: "var(--text-body-small--letter-spacing)", fontWeight: "var(--text-body-small--font-weight)", color: "var(--text-secondary)" }} data-node={node && "cap"}>
          {`Adds up to ${formatDimension(raw)}; your feed reads it capped at ${formatDimension(landing)}.`}
        </p>
      )}
    </div>
  );
}

/* THE BORROWED VIEW HOLDS UNTIL AN OPINION IS LIVE (jakob 2026-10-20, seam
   240). A member walks a borrowed view until they hold one outgoing opinion
   with neither number at zero, so a first pick that lands unreachable — or at
   nothing — starts no feed of their own. The host says whether the reader
   still borrows (`borrowed`); the line warns, and never blocks. */
export const BORROWED_KEPT_LINE = "You'd keep your borrowed view — no feed of your own yet.";

/** The landing — the one readout that sits below the field. Given a `node`,
 *  the readout itself carries it; the live region around it stays unnamed.
 *  `onExplainZero` makes an unreachable landing's 🤔 the door to its
 *  explanation; `borrowed` adds the borrowed-view line under an unreachable
 *  or severed landing. */
export function StanceLandingLine({ landing, names = STANCE_AXIS_NAMES, onExplainZero, zeroShown = false, borrowed = false, style, node }) {
  const keepsBorrowed = borrowed && landing !== null && landing !== undefined && (landing.inert || landing.severed);
  return (
    <div aria-live="polite" style={keepsBorrowed ? { display: "flex", flexDirection: "column", gap: "var(--space-1)", ...style } : style}>
      {/* The 🤔's door is the unreachable state's alone: an empty landing's 🤷
          reads in the same shape and opens nothing. */}
      <ReadoutBlock {...landingParts(landing, names)} onExplainZero={landing && landing.empty ? undefined : onExplainZero} zeroShown={zeroShown} node={node} />
      {keepsBorrowed && (
        <p style={{ margin: 0, fontSize: "var(--text-body-small)", lineHeight: "var(--text-body-small--line-height)", letterSpacing: "var(--text-body-small--letter-spacing)", fontWeight: "var(--text-body-small--font-weight)", color: "var(--text-secondary)" }} data-node={node && "borrowed"}>
          {BORROWED_KEPT_LINE}
        </p>
      )}
    </div>
  );
}

/* THE PAD'S HELP — what its `?` opens, and the alternates' twin. The words
   live beside the readout's because they speak the readout's vocabulary: the
   faces, the pairs, and the family's way out (`severanceWords`).

   A HELP SENTENCE SPEAKS THE FACE AND CARRIES THE DIGITS BEHIND IT (jakob's
   ruling, the geek round). Every line that names a pair is emoji-first: the
   face is the reading, and the numbers ride a trailing `cg-exact` span that
   paints only when the reader has asked for them (readme §13). The painted
   tail is `aria-hidden` and `spoken` says the whole fact in both modes —
   prose follows the mode exactly as a readout does, and neither redacts.

   A line with nothing to hide is a plain string and stays one. */
export function HelpLine({ line }) {
  /* A tag or a handle in the line is one unit (`nameInText`; jakob
     2026-11-23, point 4: `#saltmaps stays on Your tags` never breaks inside
     the name). */
  if (typeof line === "string") return nameInText(line);
  return (
    <>
      <span aria-hidden="true">
        {line.text}
        {line.face}
        <span className="cg-exact">{line.exact}</span>
        {line.tail}
      </span>
      <span style={SR_ONLY}>{line.spoken}</span>
    </>
  );
}

/** The key a list needs, whichever shape the line takes. */
export function helpKey(line) {
  return typeof line === "string" ? line : line.spoken;
}

/* What the pad's `?` opens (stance-control, *The gesture*: it replaces the pad's
   body with four lines of help).

   It REPLACES the pad's body rather than growing below it. The pad is parked at a
   fixed spot and operated by muscle memory; a panel that pushes Set and Cancel
   further from the thumb every time it opens breaks the one thing the parking
   exists to guarantee.

   Four lines, in the order a reader needs them: what the field means, what commits,
   why the three readouts differ, and what the way out costs. The third is the one
   nobody can guess — that a pick ADDS to what they already said — and it is the
   reason the pick and the result wear two different faces. IT SPEAKS FACES, not
   numbers (jakob's ruling, the geek round): the explanation has to hold for a
   reader who has never turned the digits on, and "the two faces can differ" is
   the same fact said in what they can see. */
export const STANCE_PAD_HELP = [
  "Drag the knob. Left to right is against to for; bottom to top is how much more of it you want reaching you.",
  "Letting go changes nothing. Set signs it, Cancel leaves without signing.",
  "Your pick adds to what you've said before — that's why the two faces can differ.",
  STANCE_SEVERANCE_WORDS.help,
];

/* The same help, for the alternates — which have no field, so the first line has
   to teach the thing the pad teaches by being a square: that an interaction here
   carries TWO values, not one. That is the genuinely new idea in this control, and
   a reader meeting it as two sliders has nothing to infer it from. */
export const STANCE_ALTERNATES_HELP = [
  "Two values, not one. The first is whether you're for or against it; the second is how much more of it you want reaching you.",
  "Nothing is signed until you press Sign it.",
  "Your pick adds to what you've said before — that's why the two faces can differ.",
  STANCE_SEVERANCE_WORDS.helpAlternates,
];

/* THE FOURTH LINE IS THE FAMILY'S (jakob 2026-09-15). The first three teach the
   control and hold for every record family; the last one names the way out, and
   a topic's way out is not a person's. So it is swapped rather than the whole
   list forked — the teaching is one teaching, and only the word it ends on
   changes. A family that names no severance of its own gets these unchanged. */
export function padHelp(names) {
  return [...STANCE_PAD_HELP.slice(0, 3), severanceWords(names).help];
}

export function alternatesHelp(names) {
  return [...STANCE_ALTERNATES_HELP.slice(0, 3), severanceWords(names).helpAlternates];
}

/* WHAT THE 🤔 OPENS ON AN UNREACHABLE LANDING (jakob 2026-10-20, seam 240) —
   in place, the "?"'s grammar: the lines replace the pad's body, `Back to the
   pad` returns, and Set waits while they show. Three facts, in the order a
   reader doubts them: the opinion is still held (a person stays under `Your
   people` — `FeedSheet`'s set, whichever way the opinion points); nothing
   passes through it; and it is not the family's way out, which is an act of
   its own. The target is the pad's, and the way out is the family's word.

   THE FIRST LINE NAMES THE LIST THE TARGET STAYS ON, by the label's kind
   (seam 245, ask 18): a person (`@ada`) stays under `Your people`, a topic
   (`#saltmaps`) on `Your tags` — held is a netted Affinity other than
   (0, 0), so one zero keeps it there. A post or a comment sits on no list
   of the reader's, so its line stops at the opinion. */
export function unreachableHelp(names, targetLabel) {
  const stays = targetLabel.startsWith("@")
    ? `${targetLabel} stays under Your people`
    : targetLabel.startsWith("#")
      ? `${targetLabel} stays on Your tags`
      : null;
  return [
    stays === null ? "It still counts among your opinions." : `It still counts among your opinions — ${stays}.`,
    "It shapes no one's feed, earns nothing, and nothing passes on through you.",
    `${severanceWords(names).control} is different: its own act, confirmed and paid for, that leaves a clean slate.`,
  ];
}
