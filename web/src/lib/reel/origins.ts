// THE ORIGINS' NEXT PAGES, as the stream asks for them (Reel.md:3; the reel
// packet's contract verdict: "pure client narrowing", no read of its own).
//
// Each origin keeps walking ITS OWN list past the edge the surface had
// reached, with the read that surface already uses: the feed hydrates the next
// window of the derived list it holds (`RankedFeed.window`, ≤ 20 ids a window,
// inside `feed`'s cap of 100, CD-2), History reads its next page with the
// narrowing its first page answered, Saved reads its next page under the
// query its list answered, and a profile's posts view reads its next page of
// the same posts read. The stream never ranks: the feed's windows hydrate a
// list whose order was fixed when it was derived, and
// `feedRanking` is never asked (BD-4: "No relay call is its own").
//
// THE CLOSURES OUTLIVE THEIR SURFACE. The surface that tapped is unmounted the
// moment the stream's route renders, so nothing here may lean on its mounted
// state — the feed's `alive` gate in particular, which refuses every read once
// the feed has left the screen.

import type { ApolloClient } from "@apollo/client";

import { fetchHistoryPage, type HistoryEntry } from "@/lib/api/history-api";
import { fetchProfileChronicle, fetchProfilePosts } from "@/lib/api/profile-api";
import { readPostCards } from "./search-stream";
import { fetchSavedPage } from "@/lib/api/saved-api";
import type { PostView } from "@/lib/api/content-api";
import type { FeedItemView } from "@/lib/api/feed-api";
import { success } from "@/lib/api/outcome";
import type { FeedIo, RankedFeed } from "@/lib/feed/ranked-feed";
import type { NodeKind } from "@/__generated__/graphql";
import { PUBLIC_READ, type AuthGuard } from "@/lib/session/guard";

import type { LoadOrigin } from "./stream-session";

/**
 * Whether the origin holds a page past this one: the server says so AND its
 * cursor moved. A cursor answered again would ask the same page forever — the
 * fill loop (`stream-session.ts`) walks until a clip or the end — so a server
 * that repeats one ends the list rather than spinning the reader's device.
 */
function continues(hasNextPage: boolean, asked: string | null, next: string | null): boolean {
  return hasNextPage && next !== null && next !== asked;
}

/** A row the stream may narrow: a post, never another kind. */
function postsOf(items: readonly FeedItemView[]): PostView[] {
  return items.filter((item): item is PostView & FeedItemView => item.__typename === "Post");
}

/**
 * The feed it narrowed: the held derived list's windows from `from` on. The
 * reader's hidden set cuts here as it cuts the feed's drawn rows (FeedHidden.md
 * :3) — "hidden authors never enter the stream".
 */
export function feedOrigin(
  feed: RankedFeed,
  from: number,
  io: Pick<FeedIo, "hydrate" | "hides" | "current">,
): LoadOrigin {
  let next = from;
  // `window` reads nothing but these three; a ranking is never asked for.
  const reads: FeedIo = {
    resolveViewer: () => Promise.reject(new Error("the stream never ranks")),
    rank: () => Promise.reject(new Error("the stream never ranks")),
    seen: () => Promise.reject(new Error("the stream never derives")),
    ...io,
  };
  return async () => {
    const window = await feed.window(next, reads);
    if (window.kind !== "success") return window;
    next = window.value.next;
    const shown = window.value.items.filter((item) => io.hides?.(item) !== true);
    return success({ rows: postsOf(shown), hasMore: window.value.hasMore });
  };
}

/** History's rows: its next pages, narrowed as the list on screen was. */
export function historyOrigin({
  client,
  guard,
  after,
  query,
  kinds,
  admits,
}: {
  client: ApolloClient;
  /** The session's guard, as History's own reads run under it. */
  guard: AuthGuard;
  after: string | null;
  query: string;
  kinds: readonly NodeKind[] | null;
  /** History's own cut of what a page stands (`entriesOf`): the hidden set's. */
  admits: (entry: HistoryEntry) => boolean;
}): LoadOrigin {
  let cursor = after;
  return async () => {
    const asked = cursor;
    const page = await guard.run(() => fetchHistoryPage(client, asked, query, kinds));
    if (page.kind !== "success") return page;
    cursor = page.value.endCursor;
    const rows = page.value.items
      .filter(admits)
      .map((entry) => entry.node)
      .filter((node): node is PostView & typeof node => node.__typename === "Post");
    return success({ rows, hasMore: continues(page.value.hasNextPage, asked, cursor) });
  };
}

/**
 * Saved's cards: its next pages, under the query the list on screen answers,
 * in the order the server keeps them (Saved.md: "Saved's cards narrowed to
 * their portrait clips in Saved's order"). No hidden set cuts here — Saved
 * keeps a hidden account's things (ruling 49d).
 */
export function savedOrigin({
  client,
  guard,
  after,
  query,
}: {
  client: ApolloClient;
  /** The session's guard, as Saved's own reads run under it. */
  guard: AuthGuard;
  after: string | null;
  query: string;
}): LoadOrigin {
  let cursor = after;
  return async () => {
    const asked = cursor;
    const page = await guard.run(() => fetchSavedPage(client, asked, query));
    if (page.kind !== "success") return page;
    cursor = page.value.endCursor;
    const rows = page.value.items
      .map((entry) => entry.node)
      .filter((node): node is PostView & typeof node => node.__typename === "Post");
    return success({ rows, hasMore: continues(page.value.hasNextPage, asked, cursor) });
  };
}

/**
 * The profile's posts (Reel.md:3, "the profile's posts"): the posts view's
 * next pages from where the view had reached, in the view's own order —
 * the still-settling posts first, then the landed ones newest first — the read
 * the view itself pages with. Every row is
 * the person's post, so nothing is cut but what the stream narrows.
 */
export function profileOrigin({
  client,
  guard,
  authorId,
  after,
}: {
  client: ApolloClient;
  /** The session's guard, as the view's own reads run under it. */
  guard: AuthGuard;
  /** The person whose posts the view lists. */
  authorId: string;
  /** Where the view's own paging stood; the stream continues from there. */
  after: string | null;
}): LoadOrigin {
  let cursor = after;
  return async () => {
    const asked = cursor;
    const page = await guard.run(() => fetchProfilePosts(client, authorId, asked), PUBLIC_READ);
    if (page.kind !== "success") return page;
    cursor = page.value.endCursor;
    return success({ rows: page.value.items, hasMore: continues(page.value.hasNextPage, asked, cursor) });
  };
}

/**
 * The posts a profile's `Everything` tab touches (Reel.md:7, :19; Profile.md,
 * ProfileOther.md, ProfileDeleted.md; jakob 2026-12-16, lane G, "for now"):
 * every card that touches a post — a post published, edited, tagged or cited;
 * a comment made, edited, tagged or cited (its thread's post); an opinion, a
 * walk-back, an un-tag or a withdrawn citation on a post or a comment —
 * whoever's the post, each post once at its first such card, in the
 * chronicle's order. A card that touches no post (a vouch, an opinion on a
 * person or a tag, a mention, a profile change) adds nothing.
 */
export function chroniclePostIds(rows: readonly { readonly postId: string | null }[]): string[] {
  const seen = new Set<string>();
  const ids: string[] = [];
  for (const row of rows) {
    if (row.postId === null || seen.has(row.postId)) continue;
    seen.add(row.postId);
    ids.push(row.postId);
  }
  return ids;
}

/**
 * The `Everything` tab's next pages from where the tab had reached: each
 * page's touched posts' cards, read as the stream reads a cold clip. A post
 * an earlier page already carried is the stream's own to drop (it keeps each
 * clip once).
 */
export function chronicleOrigin({
  client,
  guard,
  authorId,
  after,
  own,
}: {
  client: ApolloClient;
  /** The session's guard, as the tab's own reads run under it. */
  guard: AuthGuard;
  authorId: string;
  after: string | null;
  /** The reader's own chronicle. */
  own: boolean;
}): LoadOrigin {
  let cursor = after;
  return async () => {
    const asked = cursor;
    const page = await guard.run(() => fetchProfileChronicle(client, authorId, asked, own), PUBLIC_READ);
    if (page.kind !== "success") return page;
    const cards = await readPostCards(client, guard, chroniclePostIds(page.value.items));
    if (cards.kind !== "success") return cards;
    cursor = page.value.endCursor;
    return success({ rows: cards.value, hasMore: continues(page.value.hasNextPage, asked, cursor) });
  };
}
