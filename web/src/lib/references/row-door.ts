// WHERE A CITATION'S ROW LEADS, from either end: what a node cites
// (`refs-sheet.tsx`) and what cites it (`cited-by-sheet.tsx`). A row stays a
// door whoever removed the thing it names (RefsSheet.md:11, CitedBy.md:15).

import { postPageHref, threadOnPostHref } from "@/lib/ui/back-origin";

/** A post's own page, a removed one's its mark (RefsSheet.md:27, :31; CitedBy.md:23). */
export function postDoor(postId: string | undefined): string | null {
  return postId === undefined ? null : postPageHref(postId);
}

/**
 * A comment in its thread, landed on it, a removed one standing there as its
 * mark (RefsSheet.md:29, :33; CitedBy.md:21, :25). Null where the server holds
 * no post at the end of the comment's chain.
 */
export function commentDoor(
  commentId: string | undefined,
  post: { readonly id: string } | null | undefined,
): string | null {
  if (commentId === undefined || post === null || post === undefined) return null;
  return threadOnPostHref(post.id, commentId, null);
}

/** A row's door carrying the origin its sheet hands on (PostDetail.md:75); plain without one. */
export function doorWithOrigin(href: string | null, from: string | null): string | null {
  if (href === null || from === null) return href;
  return `${href}${href.includes("?") ? "&" : "?"}from=${encodeURIComponent(from)}`;
}
