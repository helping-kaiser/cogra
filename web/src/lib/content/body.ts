// WHAT A NODE'S BODY SAYS ABOUT ITSELF: whether its payload was removed and
// whose removal it was, and whether the body is veiled. Read off the node's
// fields alone, so a feed's filter, a trace's cover and a card agree.

import type { RemovalReason } from "./removal";

export type Attachment = {
  id: string;
  url: string;
  altText?: string | null;
  status: string;
  /**
   * THE CONTRACT'S `String!`, TYPED AS ONE. Every read that carries a
   * gallery selects it, and typing it optional let an omitted selection
   * reach here as `undefined` — which draws an image tile where a player
   * belongs, silently, on exactly the read that forgot the field. Non-null
   * makes that a compile error at the query boundary instead.
   */
  mimeType: string;
  options: { aspectRatio?: string | null; durationMs?: number | null };
  coverMedia?: {
    url: string;
    status: string;
    options?: { aspectRatio?: string | null } | null;
  } | null;
};

export type Bearer = {
  attachments: readonly Attachment[];
  attachmentsStatus: string;
  moderationStatus?: string;
  /** The node's mark (`Post.removal` / `Comment.removal`); null while it stands. */
  removal?: { readonly at: string; readonly by: string } | null;
};

/** What the mark's wording and date read: the node's mark and its verdict. */
export type Marked = Pick<Bearer, "moderationStatus" | "removal">;

/** A bearer plus the authored text fields, which carry their own statuses. */
export type Payload = Bearer & {
  title?: { status: string } | null;
  description?: { status: string } | null;
  content?: { status: string } | null;
};

export function galleryIsRedacted(node: Bearer): boolean {
  return (
    node.attachmentsStatus === "REDACTED" ||
    node.attachments.some((attachment) => attachment.status === "REDACTED")
  );
}

/**
 * Whether the record's payload has been removed.
 *
 * REDACTION IS RECORD-GRANULAR (design/components/content/PostCard.prompt.md,
 * "`redacted` renders the skeleton, not a field"):
 * an illegal verdict removes the payload, so title, description, body, media
 * and the license go at once. There is no redacted title beside a surviving
 * body, and no field is veiled or blanked on its own — the card draws the
 * skeleton instead. Any field answering REDACTED therefore says the whole
 * payload is gone — and so does the node's own mark, which a surface holding
 * the node patches in the moment a removal is taken, before any field is
 * re-read (`withRemoval`).
 */
export function payloadIsRedacted(node: Payload): boolean {
  return (
    (node.removal !== null && node.removal !== undefined) ||
    galleryIsRedacted(node) ||
    node.title?.status === "REDACTED" ||
    node.description?.status === "REDACTED" ||
    node.content?.status === "REDACTED"
  );
}

/** Whether the body region is veiled — one state for media, words and description. */
export function bodyIsSensitive(node: Bearer): boolean {
  return node.attachmentsStatus === "SENSITIVE" || node.moderationStatus === "SENSITIVE";
}

/**
 * Which wording the mark takes. `removal.by` is the data: MODERATION is the
 * platform's verdict, PLATFORM CoGra's own removal, and AUTHOR and ACCOUNT are
 * both the author's (api-spec.md `RemovalAgent` — "AUTHOR and ACCOUNT both read
 * `Removed by its author`; the data keeps them distinct"). No other branch is
 * taken on `by`.
 */
export function removalReason(node: Marked): RemovalReason {
  if (node.removal !== null && node.removal !== undefined) {
    if (node.removal.by === "PLATFORM") return "cogra";
    return node.removal.by === "MODERATION" ? "platform" : "author";
  }
  return node.moderationStatus === "ILLEGAL" ? "platform" : "author";
}
