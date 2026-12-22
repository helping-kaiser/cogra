/**
 * The entry head: CoGra's own picture at the top of the entrance (jakob
 * 2026-12-21, N6, N7). Decoration: hidden from assistive technology, no
 * control, no `data-node`, and it never wraps a named element.
 */
import type { WalkSteps } from "./WalkDrawing";

export interface EntryHeadProps {
  /**
   * `full` (Sign in, Enter your invite and their states): the screen's upper
   * 300px on the brand wash, the walk still on it, the wordmark; it stands at
   * the screen's top behind the header, and the body follows as
   * `ENTRY_SHEET`. `quiet` (Join and its errors): the wordmark and the walk
   * grown out of the inviter's picture, no wash; it stands behind its
   * placer's content, the picture over the pick's point.
   */
  strength?: "full" | "quiet";
}

/** The full head's still, in the walk's 1000-wide field (the sign-in draft's). */
export declare const ENTRY_WALK_FULL: WalkSteps;
/** The quiet head's still; its pick is the inviter's picture's place. */
export declare const ENTRY_WALK_QUIET: WalkSteps;
/** The full head's wash height and the sheet's top margin under the 48px header. */
export declare const ENTRY_FULL: { height: number; sheetTop: number };
/** The quiet head's height and the inviter's picture's top inside it. */
export declare const ENTRY_QUIET: { height: number; pick: number };
/** The fuller look's body: the screen's own body laid on `surface` as a sheet over the wash's foot. */
export declare const ENTRY_SHEET: React.CSSProperties;

export declare function EntryHead(props: EntryHeadProps): JSX.Element;
