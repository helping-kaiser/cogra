/**
 * readme §9's two content states. Same register — a statement of fact, never
 * `error` colouring — and opposite reach: one covers the body and gives it back
 * on a tap, the other takes the whole record for good.
 *
 * SENSITIVE covers the BODY as one: media, words and description veil together,
 * the title and topics stay outside it and readable, and a gallery veils whole
 * rather than one picture of it. Reveal is per POST — wrap it in
 * `SensitiveScope` and one tap answers for everything inside.
 *
 * REDACTED is the whole RECORD: an illegal verdict removes the payload, so every
 * authored field goes together. `RedactedContent` therefore replaces a node's
 * entire content region and has no field-level or inline cut.
 */
export declare function SensitiveScope(props: { children?: React.ReactNode }): JSX.Element;

export interface SensitiveVeilProps {
  children?: React.ReactNode;
  /**
   * "media" covers a tile; "text" blurs a line of type in place; "compact"
   * REPLACES a comment-scale body — words and pictures as one short block,
   * because a comment is too short to cover in place twice over.
   */
  kind?: "media" | "text" | "compact";
  /** The standard line on the wash. Default "Sensitive — tap to view". */
  label?: string;
  /** The reason behind the mark, appended to the source line after an em dash. */
  reason?: string;
  /**
   * Whose mark this is — the author's own warning or the platform's verdict.
   * Named unconditionally on the smaller second line: the two states read back
   * as the same veil, so an unnamed source would read as the other one.
   */
  source?: "author" | "platform" | "both";
  /**
   * The verdict's own reason where both marks stand (`source: "both"`): the
   * line reads the author's warning and its `reason`, then `Also veiled by the
   * platform's verdict` and this, after an em dash.
   */
  verdictReason?: string;
  revealLabel?: string;
  /**
   * The `text` kind as the post's only face — a words-only post: the source
   * line stands under the blurred words and their `Show`. Off for a caption
   * under a veiled picture or clip, whose media face already names the source.
   */
  named?: boolean;
  /**
   * The veiled tile's radius. Authoritative: it styles the scrim AND is forwarded
   * to the child, so a veiled tile in a flush gallery cannot end up rounded
   * beside a square neighbour.
   */
  radius?: string;
  /**
   * The media face's side clearance for its words, applied to both sides so the
   * face stays centred. Defaults to `var(--space-6)`; a surface that lays its own
   * chrome over the veil (the stream's rail) widens it to keep the words clear.
   */
  faceGutter?: string;
  /** The data-node name its placer gives the veil's one control — the media face, the compact block, or the text veil's `Show` — a leaf beside what it covers (design ⇄ impl seam 002; renders as attributes only). */
  node?: string;
}

export declare function SensitiveVeil(props: SensitiveVeilProps): JSX.Element;

/** The veil's source line: whose mark, then the reason; both marks read the author's first, then the verdict's. */
/** CoGra's own sensitive mark, read as the platform's verdict's reason: `The platform's verdict — Marked sensitive by CoGra.` (jakob 2026-12-04, S1; 2026-12-21, O-S1 (a)). The edit's Sensitive row never binds it (S2). */
export declare const COGRA_SENSITIVE_REASON: "Marked sensitive by CoGra.";

export declare function sensitiveSourceLine(source?: "author" | "platform" | "both", reason?: string, verdictReason?: string): string;

export interface RedactedContentProps {
  /**
   * "unknown" — removed, and the app cannot tell by whom: `Removed` and the
   * date alone. "illegal" — removed for cause by a passing proposal. "operator" — removed
   * for cause by CoGra itself: the same first line, the second naming CoGra
   * and never the cause (jakob 2026-12-23). "author" — removed by choice (erasure §1). "account" — a whole
   * account deleted by the person who had it (erasure §2). "accountEnded" — a
   * whole account CoGra deleted under the platform's rules (jakob 2026-12-21,
   * point 7, K1). "accountUnknown" — a deleted account before the server says
   * who deleted it: the second line alone (jakob 2026-12-23). "chat" — a chat's version removed by the chat's own
   * passed decision (chats.md §8; a chat has no author). These must read
   * differently: collapsing them would let a moderation verdict hide behind an
   * author's decision, or the reverse.
   */
  reason?: "illegal" | "operator" | "author" | "unknown" | "account" | "accountEnded" | "accountUnknown" | "chat";
  /** When it was removed, in the reader's words. */
  when?: string;
  /** Replaces the second line where a case needs its own wording. */
  note?: string;
  /** The data-node name its placer gives this mark (design ⇄ impl seam 002; renders as attributes only). Given one, it also names its parts: `line`, `detail`, `when`. */
  node?: string;
}

export declare function RedactedContent(props: RedactedContentProps): JSX.Element;
