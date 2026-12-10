import type { StanceBundle } from "../stance/StanceReadout";
import type { License } from "../forms/LicenseChooser";
import type { PostAuthor } from "./PostCard";

/** The comment of readme §7's inventory — top-level and nested. Renders as an `li`. */
export interface CommentCardProps {
  author?: PostAuthor;
  content: string;
  timestamp?: string;
  /**
   * The comment's pictures — below the words, inset at the card's medium rung
   * (an attachment, not the body). Every picture stands square, one as much as
   * four — the square its author framed in the comment's crop; multiples render
   * in the same pager as a post's gallery. The authoring-side cap is four pictures, or one video with its
   * cover — the same grammar a post's body carries, at comment scale.
   */
  media?: readonly import("../media/MediaAttachment").MediaAttachmentProps[];
  license?: License;
  pending?: boolean;
  edited?: boolean;
  bundle?: StanceBundle | null;
  /**
   * The sensitive mark. The WHOLE body veils as one comment-scale block —
   * words and pictures together — while the author, timestamp, topics and
   * stance control stay readable. The block names its `source` (the author's
   * warning or the platform's verdict) and carries `reason` after it.
   */
  sensitive?: { reason?: string; source?: "author" | "platform" };
  /**
   * Indents 12px once. The thread is two levels deep on screen (readme §13):
   * deeper answers flatten into the reply level and open with the @handle they
   * answer — mentions render in `primary`.
   */
  depth?: number;
  /** The EXPANDED replies. Collapsed, pass `replyCount` instead. */
  replies?: readonly (CommentCardProps & { id: string })[];
  /** Renders the collapsed "View n replies" line when `replies` is empty. */
  replyCount?: number;
  /** Expands the collapsed replies. */
  onOpenReplies?: () => void;
  /** The same topics-and-citations line a post wears (`TopicsLine`). */
  topics?: readonly string[];
  /** The citation count at that line's end. */
  references?: number;
  /** Makes the count open the topics-and-references sheet. */
  onOpenReferences?: () => void;
  /** Signed out, the stance reads the borrowed view; `Reply` and the comment glyph still stand at full strength, `Reply` raising the join ask (GuestGate.md:3). */
  signedIn?: boolean;
  /** Owned by the shell, like `PostCard.taught`. Defaults to true. */
  taught?: boolean;
  /**
   * Off only where a surface deliberately carries no stance affordance —
   * `PostCard`'s own prop. The edit history is the case: an opinion is held on
   * the comment, never on one of its versions.
   */
  showStance?: boolean;
  /** Fires when a stance on this comment is signed. */
  onCommit?: (pick: import("../stance/StanceReadout").StancePair, bundle: StanceBundle) => void;
  /**
   * A pick kept pending with the key elsewhere — `PostCard`'s prop of the same
   * name. Pass-through to `StanceControl`'s `pendingPick`.
   */
  stancePendingPick?: { pDirected: number; pInterest: number };
  /**
   * The key is back and the kept picks' review waits unsigned. Pass-through
   * to `StanceControl`'s `pendingReview`.
   */
  stancePendingReview?: boolean;
  /**
   * The row's signing — `PostCard`'s prop of the same name. Pass-through to
   * `StanceControl`'s `signing`; its row line stands in the card's slot.
   */
  stanceSigning?: import("../stance/StanceControl").StanceControlProps["signing"];
  /**
   * The card's one row-line slot, inside the card under the action row, as on
   * `PostCard` (jakob 2026-12-07, point 5 (a)): the stance's own row line
   * stands there from `stanceSigning`; `rowLine` hands it a line of the
   * host's own (a removal's after its dialog closed). Given both, both stand,
   * one under the other at 4px, the stance's first, each with its own Retry
   * (jakob 2026-12-08, `RowSigning`). A kept pick's `Waiting
   * for your key` or `Waiting for your review` stands first in the same slot.
   * The action row keeps its one line. Additive.
   */
  rowLine?: React.ReactNode;
  /** The display hole of `rowLine`, for a board drawing it per chip value. Defaults to `block`. */
  rowLineShown?: string;
  /** A guest's borrowed view: pass-through to `StanceControl`'s `vantage`. */
  stanceVantage?: string;
  /** Pass-through to `StanceControl`'s `vantageHoles`, for a board that re-selects the reader. */
  stanceVantageHoles?: { label?: string; held?: string; hollow?: string };
  onReply?: () => void;
  targetLabel?: string;
  /**
   * Where this comment shows OUT of its thread — a profile's comments view, a
   * search result. The card leads with what it answers, one tap to get there.
   * A thread surface passes no target, since the sheet's post is the context.
   */
  target?: string;
  /** The target's kind, naming the glyph (`NODE_GLYPHS`). Defaults to `"post"`. */
  targetKind?: string;
  /**
   * The pointer's door, in either shape — the door to what it names, apart
   * from the card's own door (`onOpen`, the thread at this comment). A
   * pointer naming a post opens the post itself, at its top, its thread
   * closed; a removed post or a deleted account's post still opens, its
   * detail showing the mark. A pointer naming a comment (a reply's, `On
   * @sol's comment`) opens the thread at the comment it names. Shown only
   * when both `target` and this are set.
   */
  onOpenTarget?: () => void;
  /**
   * How the card names what it answers: `"line"` (default — the one-line
   * pointer, where a comment is listed away from its thread) or `"thread"`
   * (the feed card's — the target as a head row, its own door, and the
   * comment hung under it on a connector rule). Needs `targetDetail`; falls
   * back to `"line"` without it.
   */
  targetShape?: "line" | "thread";
  /**
   * What the `"thread"` head row draws: a post's title over its author's
   * handle — an untitled post's first words in the title's place — or a
   * comment's author over its first words; the post's cover. `removed` is a
   * target whose payload went: the title's place reads the removal mark's
   * line in the system's voice, and the mark keeps its space empty.
   * `titleQuiet` sets the title's voice apart from `removed` (which it
   * follows when absent): a removed comment's `@tobias` is not quiet, a
   * deleted account's `Deleted account` is.
   */
  targetDetail?: { title: string; sub?: string; cover?: string; removed?: boolean; titleQuiet?: boolean };
  /**
   * Folds the words at this many lines, with `More` under them opening them
   * in place — the caption's precedent. Offered on an estimate from the
   * column's width, as `PostCard`'s text body is. Off by default; the feed
   * card passes it.
   */
  clampLines?: number;
  /**
   * The card's own door: the words (and the pictures) open it. In the feed,
   * the comment's thread scrolled to it. Things with their own meaning keep it.
   */
  onOpen?: () => void;
  /**
   * Draws `onReply` as the comment glyph (`GlyphAction`, "Reply to @handle")
   * in the feed card's third slot instead of the thread's text button.
   */
  replyGlyph?: boolean;
  /**
   * The locked look on the text `Reply` for an applicant reader (auth.md):
   * `var(--state-disabled)`, the button still tappable, its tap answering
   * `You can comment once you're in.` Carried down to the replies. Never worn by
   * the list card's comment glyph (`replyGlyph`), the door to reading the thread.
   */
  replyOpacity?: string | number;
  /** Shows `ShareButton`, closing the row — the feed card's. A thread passes none. */
  onShare?: () => void;
  /** Extra affordances in the same row as the stance control and Reply. */
  actions?: React.ReactNode;
  /** The overflow menu's rows; the license entry is appended after them, and a row marked `tail` (the report row) stands after the license. */
  menuItems?: readonly { label: string; onSelect?: () => void; tail?: boolean }[];
  /**
   * Renders the record's SKELETON instead of its content, as `PostCard` does:
   * redaction is record-granular, so the words, the pictures, the topics line
   * and the license go at once. `true` for the default wording, or
   * `RedactedContentProps` for the reason, the date and a note. The author, the
   * timestamp and the thread position survive around it.
   */
  redacted?: boolean | import("../honesty/SensitiveVeil").RedactedContentProps;
  /**
   * The feed score, already formatted, where the comment is RANKED — a feed
   * card. Second in the affordance row, `graph_3` plus the number, exactly as
   * `PostCard` wears it, opening the same trace. A thread passes none.
   */
  score?: string;
  /** Opens the score's trace (`FeedEntry`). */
  onOpenScore?: () => void;
  /** The comment's id, the lowercase UUID the wire carries — keys the card, and its `viewReplies` line, when it is named (round 33). Draws nothing. */
  id?: string;
  /** The data-node name its placer gives this card — keyed by the comment's id (design ⇄ impl seam 002; renders as attributes only). Given one, it also names its media: `media` (`frame` per item, keyed by its position from 1, a clip's `soundDisc` or `playDisc`; `dots`) and its affordance row: `actionRow`, holding `stance`, `score`, `reply` (the glyph form, or the thread's text button) and `share`; its author's `authorChip` and its ⋮ `menu`; its tags line `tagsLine`, `TopicsLine`'s `tag` (keyed by the tag's name) and `counts` inside it, as `PostCard`'s; and a removed comment's mark `removalMark`, `RedactedContent`'s `line`, `detail` and `when` inside it. */
  node?: string;
  /** The card's key, given by its placer in place of `id`. Given none, `id` keys the card. */
  nodeKey?: string;
  /** An open reply or edit composer, rendered between the card and its replies. */
  children?: React.ReactNode;
  /**
   * Squares the top-left corner so a row flag (TaggedRow) fuses with the
   * card. Defaults to false.
   */
  attach?: boolean;
}

export declare function CommentCard(props: CommentCardProps): JSX.Element;
