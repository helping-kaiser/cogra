/**
 * The topics-and-citations line a content card wears — shared by `PostCard`
 * and `CommentCard`. One line on every variant: at most two chips, then the
 * counts in words ("· 23 tags · 3 references"); a topic is never drawn as
 * a cut-off chip — one that wouldn't fit whole folds into the counts instead.
 * The topics-and-references sheet is the full set's home.
 */
export interface TopicsLineProps {
  /** Topic names, with or without the `#`. */
  topics?: readonly string[];
  /** The citation count at the line's end. */
  references?: number;
  /**
   * Detail surfaces: the WHOLE LINE becomes one control opening the
   * topics-and-references sheet, the chips inert inside it.
   */
  onOpen?: () => void;
  /** Without `onOpen`: chips navigate, and only the counts open the sheet. */
  onOpenReferences?: () => void;
  /** Over a clip (the stream's caption, round 88): the count in the caption's white and shadow; the chips keep their pills. */
  overMedia?: boolean;
  /** The line's width at the 390 frame for the chip fold, 358 (a card) by default; the stream's caption passes its 298. */
  budget?: number;
  /** The data-node name its placer gives this line (design ⇄ impl seam 002; renders as attributes only). Given one, it also names its parts: `tag` per chip, keyed by the tag's name; `counts`. */
  node?: string;
}

export declare function TopicsLine(props: TopicsLineProps): JSX.Element | null;
