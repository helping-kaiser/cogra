import type { PadAxes } from "./StancePad";
import type { StanceBundle, StancePair } from "./StanceReadout";

/**
 * CoGra's signature interaction: the resting stance target, the tap, the hold,
 * the parked pad, and every confirmation behind them.
 */
export interface StanceControlProps {
  /**
   * Already in the reader's words, one per kind (copy-voice, *The target,
   * named one way per kind*): a post "this post" (the default), a comment
   * "this comment", a person their handle "@ada" ("this account" once no
   * name is left), a topic its tag "#saltmaps". Names the face's aria-label
   * and the visually-hidden "Choose your opinion on {targetLabel}" skip-link
   * beside it, so a page (e.g. TagPage) carrying more than one stance control
   * names each of them (backlog item 46.1), and every line the pad, its
   * dialogs and its snackbar build around the target.
   */
  targetLabel?: string;
  /**
   * The bundle the hosting read already carried. Leave it out and the control
   * starts from nothing and keeps its own.
   */
  bundle?: StanceBundle;
  /** An anonymous tap opens the join prompt rather than signing anything. */
  signedIn?: boolean;
  /** Whether this reader has already met the gesture — the first open ever is the coaching lines' moment (`padNote`). */
  taught?: boolean;
  /** Fires with the picked pair and the new bundle once a gesture completes. */
  onCommit?: (pick: StancePair, bundle: StanceBundle) => void;
  /**
   * Render the pad already parked — for statically rendered boards showing a
   * state a click cannot reach. The master draws the card; never copy it.
   */
  defaultOpen?: boolean;
  /** The pick the parked pad opens holding. Defaults to the origin. */
  defaultPick?: StancePair;
  /** Clearance under the parked card — lift it above a bottom bar. */
  padInset?: number;
  /** One-time coaching lines (the first vouch), between the field and the landing line. */
  padNote?: JSX.Element;
  /** The presentational variant a profile header wears: the anchor stretched to
   *  the row's width, with its words drawn beside the face. */
  wide?: boolean;
  /** A guest's borrowed view, by handle: the wide anchor reads `@<handle>'s opinion` in `Your opinion`'s place, the handle cut first; any anchor is spoken `@<handle>'s opinion on <targetLabel>` (`anchorName`). */
  vantage?: string;
  /** For a board whose `reader` chip re-selects the reader, each a `{{hole}}`: `guest` / `member` the wide anchor's two words' displays; `label` the accessible name; `held` / `hollow` the member's held face and pair against the guest's hollow face, inside the one `face`. */
  vantageHoles?: { guest?: string; member?: string; label?: string; held?: string; hollow?: string };
  /** The anchor restyled to sit on photography: a line-face glyph in the rail's
   *  family instead of the card's muted emoji. Restyles the anchor only. */
  overMedia?: boolean;
  /** The ink the unset face is drawn in as a LINE face (`sentiment_neutral`)
   *  instead of the muted 🫥 — a host ground the emoji's fixed colors cannot
   *  read on, the vouch card's (`var(--on-tertiary-container)`). A set stance
   *  still shows its own emoji face. */
  lineFaceInk?: string;
  /** The host ground's inks for the row's own lines (a hold that did not
   *  sign, the write rule's refusal, a comfort that failed): custom
   *  properties scoped to those lines alone, never the pad, which keeps the
   *  page's inks on its own dialog ground. The vouch card passes the olive
   *  register's set (`--text-failure`, `--primary`, … as
   *  `on-tertiary-container`), so the line reads in the card's ink. */
  rowInks?: Record<string, string>;
  /**
   * The pad's "?" accessible name (jakob's ruling A7) — the name of the
   * dialog it belongs to, not a generic one, on a board that draws a named
   * pad ("Your backing on your post", "Toward what you answer", "Your
   * vouch back"). Defaults to "How opinions work", the ordinary feed-card
   * control's name. Passed through to `StanceAlternates` unchanged.
   */
  helpLabel?: string;
  /**
   * A named pad's help paragraphs, shown in place of the pad's body when its
   * "?" is pressed (readme §11) — copy-voice's text for `helpLabel`. Absent,
   * the pad's own four lines stand.
   */
  help?: string[];
  /**
   * The record family's words, for a family that is not the stance's — an
   * Affinity toward a Type fills the same two signed slots with association and
   * attraction. Defaults to `STANCE_AXES`; passed through unchanged to the
   * field, to the alternates, to the severance confirm and to the three spoken
   * readouts, so the dragged route and the accessible one never name one axis
   * two ways. The poles reach the field; the axis questions reach everything
   * that says an axis out loud.
   */
  axes?: PadAxes;
  /**
   * The standing's own door (the change-histories round): the "Current opinion"
   * line above the field opens the timeline the sum was built from. Pure
   * pass-through to `StanceStanding`.
   */
  onOpenHistory?: () => void;
  /**
   * First-connection mode: the control stands on a seal signing the reader's
   * first record toward the target, handed the staged default as its value.
   * Nothing to walk back yet, so the pad omits the walk-away. Off by default.
   */
  firstConnection?: boolean;
  /**
   * A pick kept pending with the key elsewhere (`PadKeyAbsent`'s "Keep it
   * pending, restore later"). The anchor shows the kept pick's face, and a
   * `PendingMarker` under it says it is waiting for the key. The bundle is
   * unchanged — nothing is signed until the key is restored. Off by default.
   */
  pendingPick?: StancePair;
  /**
   * The key is back and the kept picks' review was left unsigned: the pick
   * waits on the reader, so the line reads `Waiting for your review` and the
   * host wires the face's tap to `KeptPicksReview`, never the key notice.
   * Dropped again if the key goes. Only with `pendingPick`; off by default.
   */
  pendingReview?: boolean;
  /**
   * A signed act in flight — `"pressed"`, the first 200ms after the commit
   * (the pad's Cancel already reads `Close`; Set keeps its label and refuses
   * a second press), or `"busy"`, past 200ms (`Setting…` beside `Close`):
   * nothing cancels it, and closing passes the wait to the row — or
   * one that did not go through (`"failed"`). `"held"` is a hold's own wait:
   * the ring that filled during the hold stays closed around the face, no
   * line stands under it so the card never grows, and `Signing…` is spoken
   * from a visually hidden status once 200ms pass. Pad closed, `"busy"` is a
   * closed pad's wait and draws the same (round 51 act 2: one vehicle); the anchor is inert.
   * `"failed"` puts `SigningPending`'s row line with `Retry`
   * under the face, which has not moved — its `Retry` after a hold waits as
   * `"held"` again. Pad open, it
   * is Set's: `Setting…`, inert; then the fault line above the commit row and
   * an outlined `Retry` in Set's slot. `"writeRule"` is the write rule's
   * refusal, a notice and not a fault: on the row, the quiet line `Signing limit
   * reached for now.` with no Retry; in the pad, `NoticePanel` (with its own
   * "?") where the landing line and the commit row stood, and `Not now`.
   * `"keyAbsent"` is the signing key not on this device, in the pad and in
   * the alternates (which carry it as their own, seam 248), in the same
   * grammar: the notice `Your key isn't on this browser` (its "?" the
   * `Your key` dialog) with `Restore the key` inside it, and `Keep it
   * pending, restore later` under it — the one way to keep the pick.
   * `"comfortFailed"` is not a signing: a read-side comfort (save, unsave,
   * hide, undo, unhide) that failed has reverted, and the row says `That
   * didn't go through.` with `Retry`, the hold's vehicle. Row only.
   * `"noWordBack"` is Set's approval left with no word back, so the act may
   * or may not be taken: pad open, the line `Can't reach the server — this
   * may or may not have gone through.` above the commit row, an outlined
   * `Retry` in Set's slot that asks the server first, and the way out
   * reading `Close`, the pad locked as while it signs. Pad only.
   * `"halfOpinion"`, `"halfWalkBack"` and `"halfVouch"` are an act of the
   * reader toward this target that was signed once on this device and whose
   * approval was never sent: pad open, the notice `Your last opinion here
   * didn't finish signing. Sign it or drop it first.` (`walk-back`, `vouch`)
   * where the landing line and the commit row stood, `Drop it` and `Sign it`
   * under it. Pad only.
   * Off by default.
   */
  signing?: "pressed" | "busy" | "held" | "failed" | "noWordBack" | "writeRule" | "keyAbsent" | "comfortFailed" | "halfOpinion" | "halfWalkBack" | "halfVouch";
  /** The hold mid-way, for a board: the ring that fills around the face over the 500ms hold, drawn standing at this 0–1 fill. Absent, the ring is the press's own and fills live. */
  holdProgress?: number;
  /** The pad's knob under the finger, for a board: `StancePad`'s pressed layer (a 40px disc at 10 %) drawn around the knob. Absent, the layer is the drag's own. */
  knobHeld?: boolean;
  /** The locked look on the anchor for an applicant (auth.md): `var(--state-disabled)`, the anchor still tappable, a tap or a press-and-hold answering `You can give your opinion once you're in.` — the host wires the answer; the pad never blooms. */
  anchorOpacity?: string | number;
  /** The reader still borrows a view — they hold no outgoing opinion with neither number at zero. An unreachable or severed landing then carries `You'd keep your borrowed view — no feed of your own yet.` Warns, never blocks. */
  borrowed?: boolean;
  /** The opinion vouches its target in — approving an applicant, answering a vouch asked for. A pick landing (0, 0) with nothing standing then asks `EmptySignConfirm` with its `vouchIn` warning; `Set it anyway` still vouches them in. */
  vouchesIn?: boolean;
  /** For a board: the pad's body already explaining — `"help"`, the "?"'s lines, or `"zero"`, the unreachable landing's. */
  defaultExplaining?: false | "help" | "zero";
  /** The host draws the row line in its own slot (`PostCard` and `CommentCard`, inside the card under the action row; jakob 2026-12-04, questions 4 and 19 (a), and 2026-12-07, point 5 (a)), with `StanceRowLine`; the control then draws none, so the face never leaves the action row's line. The kept pick's `PendingMarker` stands in the same slot (jakob 2026-12-07, point 2 (a)): the control places it there, out of its column's flow and still named `pending` under it, and the host keeps its height in the slot. Absent, the control draws its row line and the marker itself, under the face. */
  lineBelow?: boolean;
  /** The data-node name its placer gives this control (design ⇄ impl seam 002; renders as attributes only). Given one, it also names its parts: `anchor`, the resting control, with its `face` and `exact`; and the open pad (ruling 40, one anatomy for every pad board): `pad`, the dialog, holding `help`, `standing` (`current` and `pick`, each with `label`, `face`, `exact`), `field` (`StancePad`'s `left`, `right`, `top`, `bottom` and `square` with `zeroAcross`, `zeroDown`, `knob`, `knobLayer`), `landing` (`label`, `face`, `exact`; unreachable, `label`, `zero`, `words`; and `borrowed`), `helpPanel` with its `back`, `zeroPanel` with its `back`, `notNow`, `halfSigned`, `dropIt`, `signIt`, `sever`, `cancel` and `set`. A `padNote` is the placer's, named `note` by it. */
  node?: string;
}

export declare function StanceControl(props: StanceControlProps): JSX.Element;

/** The row line a row-side `signing` value carries (`failed`, `writeRule`, `comfortFailed`, `noWordBack`), for a host that set `lineBelow`; nothing for any other value. */
export declare function StanceRowLine(props: { signing?: StanceControlProps["signing"]; onRetry?: () => void }): JSX.Element | null;

/** Android's platform long-press timeout — what the pad's bloom waits for. */
export declare const LONG_PRESS_MS: number;
