// EXPLORE'S SEARCH RESULTS ARE A LIST THE STREAM WALKS (Reel.md:3, :5, the
// lines on Explore's results and a list's doors; ExploreSearch.md and
// ExplorePerson.md, a post result's tap; jakob 2026-12-16, point 9).
//
// The list is the clips of the POST results the search shows, under its
// filter and in its order, the rows past `explore.seam` included, and never a
// clip a comment result stands for (a comment result stays a door to the
// stream holding one clip, with its thread up). Its way back reads `Back to
// the search` and returns to Explore as it was left.
//
// A SEARCH ROW IS NOT A CARD: it carries a post's title, cover and age, never
// the clip's shape or the card the stream draws. So the cards of the post
// results shown are read as the results arrive (`feed(orderedIds)`, the
// stream's own cold read), and a tap on a post result whose clip is at least
// as tall as it is wide opens the list's stream on it at once. A tap that
// comes before those cards answers goes the row's own way, the post's address,
// whose hand-on opens the stream holding that one clip: never a dead tap.
//
// The stream's next clips are the search's next pages, asked as Explore's own
// scroll asks them (`fetchSearchPage` from the last cursor), their post
// results' cards read the same way (Reel.md, the fill rule: a page holding no
// clip asks for the next).

import type { ApolloClient } from "@apollo/client";

import { fetchFeedWindow } from "@/lib/api/feed-api";
import type { PostView } from "@/lib/api/content-api";
import { success, type Outcome } from "@/lib/api/outcome";
import { fetchSearchPage, type SearchAsk, type SearchHit } from "@/lib/api/search-api";
import { PUBLIC_READ, type AuthGuard } from "@/lib/session/guard";

import type { LoadOrigin, OriginPage } from "./stream-session";

/** The post results among `hits`, in the results' order: the list's members. */
export function searchPostIds(hits: readonly SearchHit[]): string[] {
  return hits.filter((hit) => hit.node.__typename === "Post").map((hit) => hit.node.id);
}

/** The cards of `ids`, in their order, as the stream reads a cold clip. */
export async function readPostCards(
  client: ApolloClient,
  guard: AuthGuard,
  ids: readonly string[],
): Promise<Outcome<readonly PostView[]>> {
  if (ids.length === 0) return success([]);
  const read = await guard.run(() => fetchFeedWindow(client, ids, ids.map(() => "POST")), PUBLIC_READ);
  if (read.kind !== "success") return read;
  // The posts' own read answers posts only; the cast is the reel's cold read's (`reel-view.tsx`).
  return success(read.value.filter((item) => item.__typename === "Post") as unknown as readonly PostView[]);
}

/**
 * The search's next pages, from `cursor`, as the stream's origin: each call
 * asks the search for its next content rows, then the cards of their post
 * results. A failed ask keeps its place, so asking again asks for the same page.
 */
export function searchPages(
  client: ApolloClient,
  guard: AuthGuard,
  ask: SearchAsk,
  cursor: string | null,
): LoadOrigin {
  let after = cursor;
  return async (): Promise<Outcome<OriginPage>> => {
    const page = await guard.run(() => fetchSearchPage(client, ask, after), PUBLIC_READ);
    if (page.kind !== "success") return page;
    const cards = await readPostCards(client, guard, searchPostIds(page.value.hits));
    if (cards.kind !== "success") return cards;
    after = page.value.endCursor;
    return success({ rows: cards.value, hasMore: page.value.hasNextPage && page.value.endCursor !== null });
  };
}
