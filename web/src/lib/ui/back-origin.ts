// THE ORIGIN-NAMING TABLE (design/readme.md "Back labels"): a destination
// reached from a list names that list on its back arrow and returns to it —
// `Back to Saved` from a Saved row, `Back to Notifications` from a
// notification — and the feed otherwise. One table, so the post and the
// profile cannot name the same origin two ways.

import { streamClipOf, streamHref, streamViaOf } from "@/lib/reel/stream-origin";
import { opinionsHref, parseOpinionsOrigin } from "@/lib/profile/opinions-route";
import { FROM_YOUR_TOPICS, YOUR_TOPICS_HREF } from "@/lib/topics/your-topics";

export type BackTarget = { readonly href: string; readonly label: string };

const ORIGINS: Record<string, BackTarget> = {
  // The feed, named: a screen whose cold entry wears another root's label
  // still reads `Back to feed` from the feed (TagPage.md:35).
  feed: { href: "/feed", label: "Back to feed" },
  saved: { href: "/saved", label: "Back to Saved" },
  // The reader's seen-list (History.md:47-61: every door out of History
  // reads `Back to History`).
  history: { href: "/history", label: "Back to History" },
  notifications: { href: "/notifications", label: "Back to Notifications" },
  // The reader's own profile (Profile.md: a chronicle card's post reads
  // `Back to your profile`; ChatsComingSoon.md:15, the band's chats).
  profile: { href: "/profile", label: "Back to your profile" },
  // Explore and the Wallet tab as roots (ChatsComingSoon.md:15, the band's
  // chats; the tag page's origin table, design/readme.md: `Back to Explore`).
  explore: { href: "/explore", label: "Back to Explore" },
  wallet: { href: "/wallet", label: "Back to Wallet" },
  // Explore mid-query: every result opens from a standing search, and the way
  // back is to it — the query and the scroll as they were (Explore.md:19;
  // ProfileOther.md:73, PostDetail's origin-noun table).
  search: { href: "/explore", label: "Back to the search" },
  // Your tags, Explore's subpage (TagPage.md:41: `Back to Your tags` from
  // Your tags) — its rows open the tag's page.
  [FROM_YOUR_TOPICS]: { href: YOUR_TOPICS_HREF, label: "Back to Your tags" },
};

// A CHAINED ORIGIN CARRIES THE ONE ITS PAGE WAS OPENED WITH (readme §4 and
// BottomNav: "a stack is where a screen was opened FROM"): a door out of
// someone's profile, a tag's page or the stream names that page and, after a
// slash, the `from` the page itself was opened with — `u:ada/saved`,
// `tag:coast/search`, `stream:v2/saved` — so what it opens keeps lit the root
// the page's stack began in, and its way back hands the page its own origin
// again. The opinions token chains the same way (`opinions-route.ts`). A
// handle, a tag's name and a post id never hold a slash, so the first slash
// ends the head and the tail nests as deep as the reader walked.

/** `token`, carrying the origin its page was opened with, if any. */
export function chained(token: string, from: string | null | undefined): string {
  return from === null || from === undefined || from === "" ? token : `${token}/${from}`;
}

/** A chained token's head and the origin it carries, or null when `from` does not start with `prefix`. */
function unchain(from: string | null | undefined, prefix: string): { head: string; from: string | null } | null {
  if (typeof from !== "string" || !from.startsWith(prefix)) return null;
  const rest = from.slice(prefix.length);
  const at = rest.indexOf("/");
  const head = at < 0 ? rest : rest.slice(0, at);
  if (head === "") return null;
  const tail = at < 0 ? "" : rest.slice(at + 1);
  return { head, from: tail === "" ? null : tail };
}

/** Someone else's profile as an origin: `from=u:<handle>`. */
export const PERSON_ORIGIN = "u:";

/** The `from` a surface opened from someone's profile carries, chaining the profile's own. */
export function personOrigin(handle: string, from: string | null = null): string {
  return chained(`${PERSON_ORIGIN}${handle}`, from);
}

/** The profile a `from` names, with the origin it was opened with; null where it names none. */
export function parsePersonOrigin(from: string | null | undefined): { handle: string; from: string | null } | null {
  const found = unchain(from, PERSON_ORIGIN);
  return found === null ? null : { handle: found.head, from: found.from };
}

/**
 * Invites as an origin (Invites.md:23, :27; ProfileOther.md:73: `Back to
 * Invites` from the people you let in): `from=invites`, chaining the origin
 * Invites itself was opened with — `invites/notifications` — so the way back
 * hands Invites its own back arrow again.
 */
export const INVITES_ORIGIN = "invites";

/** The `from` a door out of People you let in carries, chaining Invites' own. */
export function letInOrigin(from: string | null = null): string {
  return chained(INVITES_ORIGIN, from);
}

/** The origin Invites was opened with, when `from` names Invites; null where it names something else. */
export function parseInvitesOrigin(from: string | null | undefined): { from: string | null } | null {
  if (from === INVITES_ORIGIN) return { from: null };
  if (typeof from !== "string" || !from.startsWith(`${INVITES_ORIGIN}/`)) return null;
  const tail = from.slice(INVITES_ORIGIN.length + 1);
  return { from: tail === "" ? null : tail };
}

/**
 * The reader's own draft as an origin (ComposeDetailsReused.md:19; PostDetail.md:81):
 * the post opened from the composer's already-published marker, `from=draft`,
 * chaining the origin the composer itself was opened with, which the way back
 * hands it again (ComposePick.md:9).
 */
export const DRAFT_ORIGIN = "draft";

/** The `from` the post opened from the marker carries, chaining the composer's own. */
export function draftOrigin(from: string | null = null): string {
  return chained(DRAFT_ORIGIN, from);
}

/** The origin the composer was opened with, when `from` names the draft; null where it names something else. */
export function parseDraftOrigin(from: string | null | undefined): { from: string | null } | null {
  if (from === DRAFT_ORIGIN) return { from: null };
  if (typeof from !== "string" || !from.startsWith(`${DRAFT_ORIGIN}/`)) return null;
  const tail = from.slice(DRAFT_ORIGIN.length + 1);
  return { from: tail === "" ? null : tail };
}

/** A tag's page as an origin: `from=tag:<name>`. */
export const TAG_ORIGIN = "tag:";

/** The `from` a door out of a tag's page carries, chaining the page's own. */
export function tagOrigin(name: string, from: string | null = null): string {
  return chained(`${TAG_ORIGIN}${name}`, from);
}

/** The tag a `from` names, with the origin its page was opened with; null where it names none. */
export function parseTagOrigin(from: string | null | undefined): { name: string; from: string | null } | null {
  const found = unchain(from, TAG_ORIGIN);
  return found === null ? null : { name: found.head, from: found.from };
}

/** A tag's page, opened with `from` so its own arrow names where it came from. */
export function tagPageHref(name: string, from: string | null = null): string {
  const path = `/topics/${encodeURIComponent(name)}`;
  return from === null || from === "" ? path : `${path}?from=${encodeURIComponent(from)}`;
}

/** A post's own page, opened with `from` so its own arrow names where it came from. */
export function postPageHref(postId: string, from: string | null = null): string {
  const path = `/posts/${encodeURIComponent(postId)}`;
  return from === null || from === "" ? path : `${path}?from=${encodeURIComponent(from)}`;
}

/** Someone's profile, opened with `from`. */
export function personHref(handle: string, from: string | null = null): string {
  const path = `/u/${encodeURIComponent(handle)}`;
  return from === null || from === "" ? path : `${path}?from=${encodeURIComponent(from)}`;
}

/**
 * A post's own detail as an origin — the score's, and the doors out of the
 * detail's author chip and sheets (ProfileOther.md:73, TagPage.md:35): `post:<id>`,
 * then `:<via>`, the detail's own `from` (`trace-session.ts`, `originParam`).
 */
export function postOrigin(postId: string, via: string | null = null): string {
  return via === null || via === "" ? `post:${postId}` : `post:${postId}:${via}`;
}

/** The post a `from` names, with the origin its detail was opened with; null where it names none. */
export function parsePostOrigin(from: string | null | undefined): { postId: string; via: string | null } | null {
  if (typeof from !== "string" || !from.startsWith("post:")) return null;
  const [postId, ...via] = from.slice("post:".length).split(":");
  return { postId: postId ?? "", via: via.length > 0 ? via.join(":") : null };
}

/**
 * A post's comments sheet as an origin — the doors out of the thread: a
 * comment's chips (TagPage.md:91), its author, the rows of the sheets it
 * raises (ProfileOther.md:113, "Back to the comments from the comments
 * sheet"): `comments:<post id>:<comment id>`, then `:<via>`, the origin the
 * thread's host was opened with. The comment is the one whose door was
 * followed, so a way back with nothing held still lands on it. The post's own
 * id in its place names the thread itself, no comment of it: a reply to the
 * post, left for the restore.
 *
 * A thread raised over a list names that list in `via` and says so in its head,
 * `comments-list:`, since a post's own page opened from the same list carries
 * the same `via`: the one returns to the list, the other to the page
 * (PostDetail.md:77).
 */
export function commentsOrigin(
  postId: string,
  commentId: string,
  via: string | null = null,
  overList = false,
): string {
  if (via === null || via === "") return `comments:${postId}:${commentId}`;
  return `${overList ? "comments-list" : "comments"}:${postId}:${commentId}:${via}`;
}

/**
 * The origin a page opened out of the thread of `postId` carries where that
 * page is the same post's own — a removed comment's edit closing onto it, a
 * reply back from the restore — so its way back raises the thread the reader
 * left: over the stream or the list it stood on, and over the post's own page
 * where it stood on that page or on a tag's. `from` is the origin the thread's
 * host carries, `overList` where that is a list the thread comes back over
 * (`app/comments/thread-over-list.ts`). A page opened that way already leads
 * back to this thread, through the stream holding its one clip too: what is
 * opened out of it carries that same origin, never the thread twice.
 */
export function threadReturnOrigin(
  from: string | null,
  postId: string,
  commentId: string,
  overList = false,
): string | null {
  const host = streamClipOf(from) === postId ? streamViaOf(from) : from;
  return parseCommentsOrigin(host)?.postId === postId ? host : commentsOrigin(postId, commentId, from, overList);
}

/**
 * The thread a `from` names, with the origin its host was opened with, or the
 * list it stood over (`overList`); null where it names none.
 */
export function parseCommentsOrigin(
  from: string | null | undefined,
): { postId: string; commentId: string; via: string | null; overList: boolean } | null {
  if (typeof from !== "string") return null;
  const overList = from.startsWith("comments-list:");
  if (!overList && !from.startsWith("comments:")) return null;
  const [, postId, commentId, ...rest] = from.split(":");
  if (postId === undefined || postId === "" || commentId === undefined || commentId === "") return null;
  const via = rest.length > 0 ? rest.join(":") : null;
  return overList && (via === null || via === "") ? null : { postId, commentId, via, overList };
}

/** A post's own page with its thread up, landed on a comment of it, opened with `via`. */
export function threadOnPostHref(postId: string, commentId: string, via: string | null): string {
  const from = via === null ? "" : `&from=${encodeURIComponent(via)}`;
  return `/posts/${encodeURIComponent(postId)}?comment=${encodeURIComponent(commentId)}${from}`;
}

/** The two names a list's address carries on the way back to a thread over it. */
export const THREAD_PARAM = "thread";
export const THREAD_COMMENT_PARAM = "comment";

/**
 * The origin a chained `from` carries — the one its page was opened with,
 * null where it carries none — or undefined where `from` is no chained token.
 * The shell's lit root walks it (`detailRoot`).
 */
export function carriedOrigin(from: string | null | undefined): string | null | undefined {
  const person = parsePersonOrigin(from);
  if (person !== null) return person.from;
  const tag = parseTagOrigin(from);
  if (tag !== null) return tag.from;
  const post = parsePostOrigin(from);
  if (post !== null) return post.via;
  const thread = parseCommentsOrigin(from);
  if (thread !== null) return thread.via;
  const draft = parseDraftOrigin(from);
  if (draft !== null) return draft.from;
  if (streamClipOf(from) !== null) return streamViaOf(from);
  return undefined;
}

const FEED: BackTarget = { href: "/feed", label: "Back to feed" };

/**
 * The cold entry of a tag's page — no origin behind it, a shared URL: `Back to
 * Explore` (TagPage.md:39; design readme §4, "a cold entry wears its root's
 * label: … `Back to Explore` on a tag page").
 */
export const EXPLORE_COLD: BackTarget = { href: "/explore", label: "Back to Explore" };

/**
 * Where the back arrow goes and what it reads, by the `from` the page was
 * opened with; `cold` where it names no origin — the feed, but for a screen
 * whose cold entry wears another root's label.
 */
export function backFor(from: string | null | undefined, cold: BackTarget = FEED): BackTarget {
  if (from === null || from === undefined) return cold;
  // A row on a profile's opinions page reads `Back to the opinions`
  // (ProfileStances.md:41; copy-voice, the list named by what it holds) and
  // returns to the page on the tab it was left on, opened with the origin it
  // was opened with (`opinions-route.ts`, the chain).
  const opinions = parseOpinionsOrigin(from);
  if (opinions !== null) {
    return {
      href: opinionsHref(opinions.handle, opinions.direction, opinions.from),
      label: "Back to the opinions",
    };
  }
  // Someone else's profile reads `Back to the profile` (ProfileOther.md:63;
  // ChatsComingSoon.md:17, a profile's Message), and returns to it opened
  // with the origin it was opened with.
  const person = parsePersonOrigin(from);
  if (person !== null) return { href: personHref(person.handle, person.from), label: "Back to the profile" };
  // A tag's page reads `Back to #<thattag>` (readme §13, the post detail's and
  // the profile's origin-noun tables; ProfileOther.md:73), and returns to the
  // page opened with the origin it was opened with.
  const tag = parseTagOrigin(from);
  if (tag !== null) return { href: tagPageHref(tag.name, tag.from), label: `Back to #${tag.name}` };
  // A person let in reads `Back to Invites` (Invites.md:23, :27), the named
  // surface by its title, and returns to Invites opened with its own origin.
  const invites = parseInvitesOrigin(from);
  if (invites !== null) {
    const via = invites.from === null ? "" : `?from=${encodeURIComponent(invites.from)}`;
    return { href: `/invites${via}`, label: "Back to Invites" };
  }
  // The post opened from the composer's already-published marker reads `Back to
  // your draft` (PostDetail.md:81) and returns to the draft as it was left: the
  // composer takes it up at once, its own `resume=1`.
  const draft = parseDraftOrigin(from);
  if (draft !== null) {
    const via = draft.from === null ? "" : `&from=${encodeURIComponent(draft.from)}`;
    return { href: `/compose?resume=1${via}`, label: "Back to your draft" };
  }
  // The stream reads `Back to the stream` and returns into it at the clip the
  // reader left (copy-voice.md:1016-1018; PostDetailVideo.md:33).
  const clip = streamClipOf(from);
  if (clip !== null) return { href: streamHref(clip), label: "Back to the stream" };
  // A post's detail reads `Back to the post` (ProfileOther.md:73, its author
  // chip, opinions and references; TagPage.md:35, its tags-and-references
  // sheet), and returns to the detail opened with the origin it was opened with.
  const post = parsePostOrigin(from);
  if (post !== null && post.postId !== "") {
    const via = post.via === null ? "" : `?from=${encodeURIComponent(post.via)}`;
    return { href: `/posts/${encodeURIComponent(post.postId)}${via}`, label: "Back to the post" };
  }
  // A door out of a post's comments sheet reads `Back to the comments`
  // (TagPage.md:91, ProfileOther.md:113) and returns to the post with its
  // thread up, landed on the comment the door was taken from: as the reader
  // left it where the thread is held (`thread-memory.ts`), at the comment
  // otherwise (design/readme.md, the back rule and its cold fallbacks). A
  // thread raised over a list returns to that list (`thread-over-list.ts`).
  const thread = parseCommentsOrigin(from);
  if (thread !== null) {
    if (!thread.overList) {
      return { href: threadOnPostHref(thread.postId, thread.commentId, thread.via), label: "Back to the comments" };
    }
    const list = backFor(thread.via).href;
    const named = new URLSearchParams({
      [THREAD_PARAM]: thread.postId,
      [THREAD_COMMENT_PARAM]: thread.commentId,
    });
    return { href: `${list}${list.includes("?") ? "&" : "?"}${named}`, label: "Back to the comments" };
  }
  return ORIGINS[from] ?? cold;
}
