"use client";

// One `HiddenSet` for the whole app (hidden-actors packet §5.1), sending through
// the same client and guard every other write uses, dropped whole when the
// signed-in account changes — the set is the reader's own, and the next reader
// on this browser must not inherit it — and read again when the reader comes
// back to the tab, so a hide made on another device reaches this one.
//
// A SURFACE RENDERED WITHOUT THE PROVIDER STILL WORKS: it gets a set of its
// own, as `useSavedWrites` does, which is the test harness's case.

import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
  type RefObject,
} from "react";
import { useApolloClient } from "@apollo/client/react";
import type { ApolloClient } from "@apollo/client";

import { fetchCommentCount } from "@/lib/api/content-api";
import { fetchHiddenActors, hideActor, unhideActor } from "@/lib/api/hidden-api";
import { pressAs } from "@/lib/session/act-surface";
import { useActiveAccountId, useAuthPhase, useTokenStore } from "@/lib/session/provider";
import { PUBLIC_READ, type AuthGuard } from "@/lib/session/guard";
import { useAuthGuard } from "@/lib/session/runtime";
import type { TokenStore } from "@/lib/session/token-store";
import { CommentCounts } from "./comment-counts";
import { HiddenSet, type HiddenIo } from "./hidden-set";

const HiddenContext = createContext<HiddenSet | null>(null);
const CountsContext = createContext<CommentCounts | null>(null);

function countsOver(client: ApolloClient, guard: AuthGuard): CommentCounts {
  return new CommentCounts(async (post) => {
    const outcome = await guard.run(() => fetchCommentCount(client, post), PUBLIC_READ);
    return outcome.kind === "success" ? outcome.value : null;
  });
}

/** Every post this client has read (`InMemoryCache.extract`, keyed `Post:<id>`). */
function postsRead(client: ApolloClient): string[] {
  return Object.keys(client.cache.extract() as Record<string, unknown>)
    .filter((key) => key.startsWith("Post:"))
    .map((key) => key.slice("Post:".length));
}

function io(client: ApolloClient, guard: AuthGuard, store: TokenStore): HiddenIo {
  // Whose set this is, until `reset` hears of a change: between another tab's
  // write and that, nothing is sent as the account it signed in. After it the
  // set is the next reader's, and an Undo raised before went with its snackbar
  // (`useHostSnack`).
  let reader = store.activeAccountId();
  return {
    reset: () => {
      reader = store.activeAccountId();
    },
    load: async () => {
      const outcome = await guard.run(() => fetchHiddenActors(client));
      return outcome.kind === "success" ? outcome.value : null;
    },
    hide: async (actor, at) => {
      const outcome = await pressAs(store, guard, reader).run(() => hideActor(client, actor, at));
      return outcome.kind === "success" ? outcome.value : null;
    },
    unhide: async (actor) => {
      const outcome = await pressAs(store, guard, reader).run(() => unhideActor(client, actor));
      return outcome.kind === "success";
    },
  };
}

export function HiddenProvider({
  set,
  children,
}: {
  /** Injected by tests; production sends through Apollo. */
  set?: HiddenSet;
  children: ReactNode;
}) {
  const client = useApolloClient();
  const guard = useAuthGuard();
  const store = useTokenStore();
  const account = useActiveAccountId();
  const phase = useAuthPhase();
  const value = useMemo(() => set ?? new HiddenSet(io(client, guard, store)), [set, client, guard, store]);
  const counts = useMemo(() => countsOver(client, guard), [client, guard]);
  const seen = useRef(account);
  useEffect(() => {
    if (seen.current === account) return;
    seen.current = account;
    value.reset();
    counts.reset();
  }, [account, value, counts]);
  // WHAT THE SERVER SERVES PER READER IS OUT OF DATE ONCE IT HAS THE HIDE: the
  // comment counts read so far are marked, and each card reads its own again
  // when it is looked at (`useCommentCount`).
  useEffect(() => {
    let known = value.membership;
    return value.subscribe(() => {
      if (value.membership === known) return;
      known = value.membership;
      counts.expire(postsRead(client));
    });
  }, [value, counts, client]);
  // READ AT PAGE LOAD, AND AGAIN ON EVERY RETURN TO THE TAB (§5.1). Only a
  // signed-in reader has a set; a guest's feed hides nobody.
  useEffect(() => {
    if (phase !== "signedIn") return;
    void value.ensure();
    const onVisible = () => {
      if (document.visibilityState === "visible") void value.refetch();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [phase, account, value]);
  return (
    <HiddenContext.Provider value={value}>
      <CountsContext.Provider value={counts}>{children}</CountsContext.Provider>
    </HiddenContext.Provider>
  );
}

/** The app's comment counts, re-rendering the caller on every change. */
export function useCommentCounts(): CommentCounts {
  const shared = useContext(CountsContext);
  const client = useApolloClient();
  const guard = useAuthGuard();
  const [local] = useState(() => countsOver(client, guard));
  const counts = shared ?? local;
  useSyncExternalStore(counts.subscribe, counts.snapshot, counts.snapshot);
  return counts;
}

/**
 * The comment count a card draws for `post`: `shown`, the number its surface
 * holds, until this reader's hides put it out of date. The card then reads it
 * again once `card` is in view; a surface that is all one post passes null and
 * reads it at once.
 */
export function useCommentCount(
  post: { readonly id: string; readonly comments: { readonly totalCount: number } },
  shown: number,
  card: RefObject<Element | null> | null,
): number {
  const counts = useCommentCounts();
  const { id } = post;
  const served = post.comments.totalCount;
  const due = counts.dueRound(id, served);
  useEffect(() => {
    if (due === null) return;
    const element = card?.current ?? null;
    if (element === null) {
      void counts.refresh(id, served);
      return;
    }
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) void counts.refresh(id, served);
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [due, counts, id, served, card]);
  return counts.total(id, served) ?? shown;
}

/** The app's hidden set, re-rendering the caller on every change. */
export function useHiddenSet(): HiddenSet {
  const shared = useContext(HiddenContext);
  const client = useApolloClient();
  const guard = useAuthGuard();
  const store = useTokenStore();
  const [local] = useState(() => new HiddenSet(io(client, guard, store)));
  const set = shared ?? local;
  useSyncExternalStore(set.subscribe, set.snapshot, set.snapshot);
  return set;
}
