"use client";

// One `Removals` for the whole app (see `removals.ts` for why it has to be
// one): a removal pressed in a dialog the reader then closed answers on the
// node's own row, wherever that row stands. Sends through the same client and
// guard every other write uses, and is dropped whole when the signed-in
// account changes. A surface rendered without the provider gets a store of
// its own — the test harness's case, as `SavedProvider`'s.

import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import { useApolloClient } from "@apollo/client/react";
import type { ApolloClient } from "@apollo/client";

import { markAfterRemoval, removeContent } from "@/lib/api/removal-api";
import { pressAs } from "@/lib/session/act-surface";
import { useActiveAccountId, useTokenStore } from "@/lib/session/provider";
import type { AuthGuard } from "@/lib/session/guard";
import { useAuthGuard } from "@/lib/session/runtime";
import type { TokenStore } from "@/lib/session/token-store";
import { outcomeFaultLine } from "@/lib/ui/error-messages";
import type { RowLineState } from "@/lib/ui/row-line";
import { useWaitedPast, SLOW_ANSWER_MS } from "@/lib/ui2/waiting-commit";
import { Removals, type RemovalSender } from "./removals";

const RemovalsContext = createContext<Removals | null>(null);

function sender(client: ApolloClient, guard: AuthGuard, store: TokenStore): RemovalSender {
  return async (ask) => {
    const press = ask.press ?? pressAs(store, guard, store.activeAccountId());
    const outcome = await press.run(() => removeContent(client, ask.record));
    if (outcome.kind !== "success") {
      // The answered fault's own line (FeedRemoveConfirm.md:15), else none:
      // the dialog then reads the no-answer line (:13).
      return { ok: false, fault: outcomeFaultLine(outcome) ?? "" };
    }
    return { ok: true, removal: await markAfterRemoval(client, ask.kind, ask.node, outcome.value) };
  };
}

export function RemovalProvider({
  removals,
  children,
}: {
  /** Injected by tests; production sends through Apollo. */
  removals?: Removals;
  children: ReactNode;
}) {
  const client = useApolloClient();
  const guard = useAuthGuard();
  const store = useTokenStore();
  const account = useActiveAccountId();
  const value = useMemo(
    () => removals ?? new Removals(sender(client, guard, store)),
    [removals, client, guard, store],
  );
  const seen = useRef(account);
  useEffect(() => {
    if (seen.current === account) return;
    seen.current = account;
    value.reset();
  }, [account, value]);
  return <RemovalsContext.Provider value={value}>{children}</RemovalsContext.Provider>;
}

/** The app's removals on their way, re-rendering the caller on every change. */
export function useRemovals(): Removals {
  const shared = useContext(RemovalsContext);
  const client = useApolloClient();
  const guard = useAuthGuard();
  const store = useTokenStore();
  const [local] = useState(() => new Removals(sender(client, guard, store)));
  const removals = shared ?? local;
  useSyncExternalStore(removals.subscribe, removals.snapshot, removals.snapshot);
  return removals;
}

/**
 * The line a node's own row carries for its author's removal once the dialog
 * was left (FeedRemoveConfirm.md:23-29): `Removing…` in the pending marker's
 * quiet register while it is out, `That didn't go through.` with `Retry` when
 * it did not go through, nothing once it is taken — the node then stands as
 * its mark. Null while the dialog still stands: the dialog is the surface.
 */
export function useRemovalLine(node: string): RowLineState | null {
  const removals = useRemovals();
  const entry = removals.entry(node);
  const waiting = entry !== null && entry.closed && entry.phase === "inFlight";
  // `:29` — a Retry from the row reads `Removing…` once 200ms pass unanswered.
  const slow = useWaitedPast(waiting, SLOW_ANSWER_MS);
  if (entry === null || !entry.closed) return null;
  if (entry.phase === "failed") return { kind: "didntGoThrough", onRetry: () => removals.retry(node) };
  return entry.pendingAtOnce || slow ? { kind: "removing" } : null;
}
