/**
 * The identity row — the card-lite line every list in this product is built
 * from: a 40px disc saying who or what, two lines of words saying which and
 * when, and whatever the list keeps on its trailing edge. The wallet's history,
 * the campaigns list, the campaigns door and the chronicle are its variants.
 */
export interface ContentRowProps {
  /**
   * `ledger` — the wallet's history (label-small second line, body-sized
   * trailing figure). `campaign` — a campaign in a list; its disc image is a
   * TILE, because a campaign is a thing with a face rather than somebody with
   * one. `door` — a doorway into a section; its disc is `primary`-filled, which
   * is what says entrance rather than entry. `chronicle` — a record of an act;
   * its second line is the act's own words, so it takes body type, and its
   * trailing edge is a time.
   */
  variant?: "ledger" | "campaign" | "door" | "chronicle";
  /** The first line. Always one line, ellipsized. */
  title: React.ReactNode;
  /** A quiet word riding the title's baseline — the chronicle's context. */
  titleAside?: React.ReactNode;
  /** The second line: always ONE line, ellipsized, in `text-secondary`. */
  second?: React.ReactNode;
  /** What the list keeps on its trailing edge. A figure is the row's point and
   *  keeps `on-surface`; the chronicle's time is a quiet fact and does not. */
  trailing?: React.ReactNode;
  /** The trailing figure goes quiet and the row wears *Still settling*. */
  pending?: boolean;
  /** The disc, by precedence: an image (round, or a tile in `campaign`)… */
  image?: string;
  /** …else a monogram for this display name… */
  name?: string;
  /** …else a stance face, for a record that is a stance — or `"walkedBack"`,
   *  the 🤷 at the full emoji treatment, for a stance walked back (the
   *  withdrawal notification)… A pair at exactly (0, 0) cannot say by its
   *  numbers whether it was walked back or empty-signed, so the data says:
   *  `severed` (a standing walked back to nothing) speaks `Walked back`;
   *  absent or false, the (0, 0) says nothing — `Says nothing`. */
  face?: { pDirected: number; pInterest: number; severed?: boolean } | "walkedBack";
  /**
   * …else the mark a kind with no icon wears — a topic's `#`, a text post's
   * `T`. `NodeMark`'s own rule, read by a second row master: no icon set has a
   * glyph for either and §5 forbids drawing one.
   */
  letter?: string;
  /** …else a glyph (defaults to the wallet glyph). */
  glyph?: string;
  /** Draws the direction badge on the disc; `in` rotates the arrow. */
  direction?: "in" | "out";
  /** The trailing chevron. On by default; the chronicle turns it off. */
  chevron?: boolean;
  /** The same card with nothing to press — a record with no destination. */
  inert?: boolean;
  /** The shell's unread dot on the row's trailing edge: this arrived and has
   *  not been opened. The bell's own mark at row scale, never a weight change. */
  unread?: boolean;
  /**
   * One control of the row's own, in the trailing-most slot — the chevron's,
   * which it replaces. The trailing edge keeps its own content and sits
   * inboard of it: on the Saved list the age is the list's order and the thing
   * a reader retraces, so the control stands beside the age, never instead of
   * it. Given one, the row splits into a pressable part and this control, so
   * there is never a button inside a button.
   */
  action?: React.ReactNode;
  /** Where the row goes. */
  onOpen?: () => void;
  /** The data-node name its placer gives this row (design ⇄ impl seam 002; renders as attributes only). Given one, it also names its parts: `disc`, `title`, `aside`, `second`, `trailing`, `pending` (the Still settling marker), `dot` (the unread mark), `chevron`. An `action` is named by its own placer. */
  node?: string;
  /** The row's content key when it is a repeated instance — the placer's rule. */
  nodeKey?: string;
  /**
   * A deleted account's row: the disc is `MonogramAvatar`'s reserved disc,
   * the title reads `REDACTED_ACTOR_NAME` in `text-secondary`, and the aside
   * drops, whatever `image`, `name`, `title` or `titleAside` say — the handle
   * is gone, and printing anything in its place would invent one.
   */
  redacted?: boolean;
  /**
   * The reserved disc alone: the row's disc was a person's picture and that
   * account is gone, while the row's own words stand — the chronicle's
   * `Mentioned` `a deleted account`.
   */
  discRedacted?: boolean;
  /**
   * CoGra's own disc: the row's actor is CoGra itself (Notifications' rows
   * for a changed Terms version and a changed Privacy Policy), so the disc
   * wears the CoGra mark a system account wears, ahead of `image` and `name`.
   */
  mark?: boolean;
}

export declare function ContentRow(props: ContentRowProps): JSX.Element;
