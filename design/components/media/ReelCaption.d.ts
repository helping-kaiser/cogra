/**
 * The stream's caption: the post's words along the bottom of the clip, in the
 * card's own budget — the handle, the title, and the body clamped to two lines
 * with the same `More` opener a card carries (readme §13, the reel round).
 *
 * It keeps clear of the rail on the right and of the bottom bar below, and it
 * carries a text shadow rather than a plate: a panel behind the words would
 * cover the frame they sit on. The author's face is not here — it is the rail's
 * first item.
 */
export interface ReelCaptionProps {
  handle?: string;
  /** One line, cut, while folded; whole, wrapping in its place, once `More` unfolds the words (round 88). */
  title?: string;
  /** Clamped to two lines; `More` appears only where the title or the description is cut. */
  description?: string;
  /** The post's tags and its references count: the card's tags line closes the caption, one control opening the tags-and-references sheet, nowhere when both are empty (round 88). */
  topics?: string[];
  references?: number;
  onOpenReferences?: () => void;
  /** A kept pick's line, `Waiting for your key` or `Waiting for your review`, on its own line above the title (round 88); a board's chip passes `{ label, display }` holes. */
  pending?: string | Record<"label" | "display", string>;
  /** Distance from the surface's bottom edge, clearing the bottom bar and the seek line. */
  bottom?: number;
  onMore?: () => void;
  /**
   * `More` has opened the words: the title whole and the description
   * unclamped, rising from the caption's foot in its own column, at most half
   * the stage tall and the title and the description scrolling together
   * inside past that, the handle above them and the opener and the tags line
   * below them in view (round 88, point 13), a drag at the text's end doing
   * nothing more and the stream not paging by it (point 13), the opener reading `Less` (the
   * card's fold word). A board whose chip draws both faces passes its chip's
   * holes, an object of `display`, `clamp`, `overflow`, `maxHeight`, `label`,
   * `expanded`, `titleWrap` and `wordsOverflow` strings.
   */
  unfolded?: boolean | Record<"display" | "clamp" | "overflow" | "maxHeight" | "label" | "expanded" | "titleWrap" | "wordsOverflow", string>;
  /**
   * The post is sensitive and unrevealed: the description blurs in place behind
   * the `text` veil while the handle and title stay readable. The reveal is the
   * post's one `SensitiveScope`, so wrap the stream's clip and caption in it.
   */
  sensitive?: boolean;
  /** The stream's own line — the last clip's, or the load that did not come — on a `ReelPlate` at the caption's head. */
  notice?: React.ReactNode;
  /** The data-node name its placer gives the caption (design ⇄ impl seam 002; renders as attributes only). Given one, it also names its parts: `handle`, `title`, `description`, `show` (the veil's control), `more`, `tagsLine` and `pending`. */
  node?: string;
}

export declare function ReelCaption(props: ReelCaptionProps): JSX.Element;
