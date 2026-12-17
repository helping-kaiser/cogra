// A DOOR TO A POST WHOSE CLIP IS AT LEAST AS TALL AS IT IS WIDE OPENS THE
// STREAM ON IT (Reel.md:5; jakob 2026-12-16, point 5d): such a post has no page
// of its own. Every door in the app leads to the post's address
// (`/posts/<id>`, with where it stood and what it asked); the page, once it
// knows the post is a stream clip (`isStreamClip`, the one predicate the
// stream narrows by), hands the reader on to the stream's door address built
// here, carrying the same asks, and the stream opens on that clip
// (`streamForDoor`). The reverse hand-on already stood: a stream address whose
// post is no stream clip opens the post (`reel-view.tsx`).
//
// One address shape for both hand-ons, so an ask never drops between them:
// - `from` — where the door stood, the origin token the post's page read;
// - `comment` / `reply=1` — the thread up over the clip, landed on that
//   comment, the reply composer aimed at it (Reel.md:11);
// - `published=1` / `edited=1` — the landing after the reader created or
//   edited the post (Reel.md:13, :15), the post page's own query values
//   (`published-notice.tsx`; `edited` arrives with the post page's landing rule);
// - `door=1` marks the address as a door's, so a stream address with none of
//   the above (a return from a page the stream opened, `/reel/<id>`) still
//   re-enters the held stream.

import type { StreamOpening } from "./stream-session";

/** What a door to the post carried. */
export type PostDoor = {
  readonly from: string | null;
  readonly comment: string | null;
  readonly reply: boolean;
  /** `editing=<comment>`: that comment's edit opens again over the thread (G5c). */
  readonly editing?: string | null;
  readonly published: boolean;
  readonly edited: boolean;
};

/** The query value the post page's landings read as "yes". */
const YES = "1";

function query(door: PostDoor): string[] {
  const parts: string[] = [];
  if (door.from !== null) parts.push(`from=${encodeURIComponent(door.from)}`);
  if (door.comment !== null) parts.push(`comment=${encodeURIComponent(door.comment)}`);
  if (door.reply) parts.push(`reply=${YES}`);
  if (door.editing != null) parts.push(`editing=${encodeURIComponent(door.editing)}`);
  if (door.published) parts.push(`published=${YES}`);
  if (door.edited) parts.push(`edited=${YES}`);
  return parts;
}

/** The stream's address for a door to `postId`. */
export function streamDoorHref(postId: string, door: PostDoor): string {
  return `/reel/${encodeURIComponent(postId)}?${["door=1", ...query(door)].join("&")}`;
}

/** The post page's address for the same door — a stream address whose post is no stream clip. */
export function postDoorHref(postId: string, door: PostDoor): string {
  const parts = query(door);
  return `/posts/${encodeURIComponent(postId)}${parts.length > 0 ? `?${parts.join("&")}` : ""}`;
}

/** A search parameter's single value, or null. */
type Params = { readonly [key: string]: string | string[] | undefined };
function one(params: Params, key: string): string | null {
  const value = params[key];
  return typeof value === "string" && value !== "" ? value : null;
}

/** The door a stream address carries, or null for a plain one (a return, a shared link). */
export function doorOf(params: Params): PostDoor | null {
  if (one(params, "door") !== YES) return null;
  return {
    from: one(params, "from"),
    comment: one(params, "comment"),
    reply: one(params, "reply") === YES,
    editing: one(params, "editing"),
    published: one(params, "published") === YES,
    edited: one(params, "edited") === YES,
  };
}

/** What the stream does on the door's asks (`StreamSession.open`). */
export function openingOf(door: PostDoor): StreamOpening {
  return {
    comment: door.comment,
    reply: door.reply,
    editing: door.editing ?? null,
    landing: door.published ? "published" : door.edited ? "edited" : null,
    from: door.from,
  };
}
