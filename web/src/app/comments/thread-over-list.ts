"use client";

// THE WAY BACK TO A THREAD RAISED OVER A LIST: the feed, Saved, History, a
// profile's posts and a tag's page.
//
// "ALWAYS a way back to a screen the reader left with a sheet up finds that
// sheet up again, the state they left it in" (PostDetail.md:77). The list keeps
// its own pages and place (`feed-memory.ts`, `origin-memory.ts`,
// `profile-memory.ts`) and the thread its own (`thread-memory.ts`); this is what
// tells the list that it is come back to, and over which of its posts.
//
// WHICH ARRIVAL IS THE WAY BACK. The arrow's link names the post and the comment
// in the list's address (`backFor`). The browser's own Back carries no name, so
// a door out of the sheet notes the history entry it was followed from, and an
// arrival at that entry is the return; a browser without the Navigation API
// reports no entry, and there the list comes back without the sheet. The
// address is the list's own again at once, so a reload opens the list.
//
// A NAMED THREAD THE LIST CANNOT RAISE, its pages gone or the post no longer
// among them (a reload, a shared link), opens on the post's own page, as a
// thread's link does.

import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";

import type { PostView } from "@/lib/api/content-api";
import { entryOnScreen } from "@/lib/legal/reading-place";
import { THREAD_COMMENT_PARAM, THREAD_PARAM, threadOnPostHref } from "@/lib/ui/back-origin";

import { recallThread, spendThread, type HeldThread } from "./thread-memory";

/** The thread a list's address names. */
export type NamedThread = { readonly postId: string; readonly commentId: string };

type LeftThread = NamedThread & {
  readonly reader: string | null;
  /** The list's own token (`commentsOrigin`'s `via`). */
  readonly from: string | null;
  readonly entry: string | null;
};

/** An arrival that is the way back to a thread over the list. */
export type ThreadArrival = NamedThread & {
  /** The address named it: the arrow, a reload, a shared link. */
  readonly named: boolean;
};

/** The thread standing again: the post, the thread as it was left, or the comment a fresh read lands on. */
export type RaisedThread = {
  readonly post: PostView;
  readonly thread: HeldThread | null;
  readonly landOn: string | null;
};

let left: LeftThread | null = null;

/** A door out of the sheet over the list `from` names was followed. */
export function leaveThreadOverList(thread: NamedThread & { reader: string | null; from: string | null }): void {
  left = { ...thread, entry: entryOnScreen() };
}

/** The thread the list's address names, for the list's page. */
export function useNamedThread(): NamedThread | null {
  const search = useSearchParams();
  const postId = search.get(THREAD_PARAM);
  const commentId = search.get(THREAD_COMMENT_PARAM);
  return postId === null || postId === "" || commentId === null || commentId === "" ? null : { postId, commentId };
}

/**
 * Whether this arrival is a thread's way back, read once, at mount, before the
 * list recalls its pages. `isList` says whether a list's token names this one.
 */
export function useThreadArrival(
  reader: string | null,
  isList: (from: string | null) => boolean,
  named: NamedThread | null,
): ThreadArrival | null {
  const [arrival] = useState<ThreadArrival | null>(() => {
    if (named !== null) return { ...named, named: true };
    if (left === null || left.entry === null || left.reader !== reader || !isList(left.from)) return null;
    return left.entry === entryOnScreen()
      ? { postId: left.postId, commentId: left.commentId, named: false }
      : null;
  });
  useEffect(() => {
    left = null;
  }, []);
  return arrival;
}

/**
 * The thread `arrival` raises again over the list standing on `rows`, or null.
 * `rows` are the ones the list came back with, null or empty where it holds none.
 */
export function useThreadOverList(
  reader: string | null,
  from: string,
  arrival: ThreadArrival | null,
  rows: () => readonly { readonly __typename?: string; readonly id: string }[],
): RaisedThread | null {
  const router = useRouter();
  const [raised] = useState<RaisedThread | null>(() => {
    if (arrival === null) return null;
    const { postId, commentId } = arrival;
    const post = rows().find((row): row is PostView => row.__typename === "Post" && row.id === postId);
    if (post === undefined) return null;
    const thread = recallThread({ reader, postId, landOn: commentId, from });
    return { post, thread, landOn: thread === null && commentId !== postId ? commentId : null };
  });
  useEffect(() => {
    if (arrival === null) return;
    if (raised === null) {
      if (arrival.named) router.replace(threadOnPostHref(arrival.postId, arrival.commentId, from));
      return;
    }
    if (raised.thread !== null) spendThread(raised.thread);
    if (arrival.named) window.history.replaceState(null, "", unnamed(window.location));
  }, [arrival, raised, router, from]);
  return raised;
}

/** The list's address without the thread's name. */
function unnamed({ pathname, search }: Location): string {
  const query = new URLSearchParams(search);
  query.delete(THREAD_PARAM);
  query.delete(THREAD_COMMENT_PARAM);
  const rest = query.toString();
  return rest === "" ? pathname : `${pathname}?${rest}`;
}
