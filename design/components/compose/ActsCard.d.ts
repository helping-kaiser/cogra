/**
 * The seal's acts card — the container-highest list of what one signature
 * commits: one row per act kind (label, value, count) and the total as the
 * footer row. Shared by every "What you sign" surface; the all-or-nothing
 * sentence belongs to the screen, not the card.
 */
export interface ActsCardRow {
  label: string;
  /** A fact row's value. Ends a long one in an ellipsis. */
  value?: React.ReactNode;
  /**
   * An action row's words — what could still be added. The whole row is the
   * button then, and nothing in it truncates. Exclusive with `value`.
   */
  action?: React.ReactNode;
  onAct?: () => void;
  /**
   * A fact row that counts a collection is a DOOR to what it counts: given
   * this, the whole row becomes the control and keeps its three slots. No
   * chevron and no trailing word, so `openLabel` is the only thing that tells
   * a listener a row reading "References · 3 cited · 3" opens anything. Fact
   * rows only — an action row is already a button.
   */
  onOpen?: () => void;
  /**
   * The door's accessible name. It REPLACES everything inside the row, the
   * hidden count's reading included, so it carries the count itself —
   * "Manage the 3 citations", and at one "Manage the 1 citation".
   */
  openLabel?: string;
  /** This row's own count, a bare number — e.g. "1". */
  count?: string;
  /**
   * The singular noun the count counts, for the reading a listener gets in
   * place of the bare digit — "citation" on the References row, "tag" on
   * Tags, "post" on Post. The card hides the digit and speaks
   * `${count} ${noun}`, adding the regular plural above one. It comes from
   * the board because no rule derives "citation" from the label
   * "References". Omit it where the count is already words ("1 more").
   */
  countNoun?: string;
  /**
   * The signing was refused because of this act — a cited post that never
   * landed. The row reads back as before, and under its
   * value the refused-file line (`UploadErrorLine`) says why, with `Remove it`
   * as the only way out. Fact rows only; words from copy-voice, *Faults by
   * code*.
   */
  fault?: { message: string; onRemove?: () => void };
}

export interface ActsCardProps {
  rows?: readonly ActsCardRow[];
  /** e.g. "3 things, signed together". */
  total?: React.ReactNode;
  /**
   * The subline under the total. No surface passes one at rest: the seals'
   * "?" (`How signing works`) says the all-or-nothing (jakob 2026-11-12).
   * The slow line takes this place.
   */
  note?: string;
  /**
   * `slow` — a signing past 5s: the subline swaps to the honest slow line in
   * `--tertiary` ink, the olive of the notice family, never a progress bar.
   * Pass the slow line as `note` with it.
   */
  noteTone?: "quiet" | "slow";
  /** The data-node name its placer gives the card (design ⇄ impl seam 002; renders as attributes only). Given one, every row is an `actRow` keyed by its place, counted from 1, with `label`, `value` (an action row's `action`) and `count`, and the closing line `total` with its `note`. */
  node?: string;
}

export declare function ActsCard(props: ActsCardProps): JSX.Element;
