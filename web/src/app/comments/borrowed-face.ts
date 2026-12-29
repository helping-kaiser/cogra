"use client";

// THE GUEST'S FOOT WEARS THE BORROWED VIEW'S FACE (ReplyEntry.md:35, as the
// guest band shows it; `_shared.jsx` `CommentComposerFoot`). The face is the
// band's own read, `borrowedView` (`fetchBorrowedView`), never a read of its
// own: every surface a guest raises the thread over has already asked it (the
// feed's band, a guest's stance anchor), and Apollo stores each answer in its
// cache (Apollo Client docs, "Queries" › fetch policies: `network-only` still
// writes the result). So the cache answers first; only a page that has not
// asked yet makes that same read, which Apollo shares with any of the same
// still in flight (`queryDeduplication`, on by default).

import { useEffect, useState } from "react";
import { useApolloClient } from "@apollo/client/react";

import { BorrowedViewDocument } from "@/__generated__/graphql";
import { fetchBorrowedView, type BorrowedVantage } from "@/lib/api/auth-api";
import { PUBLIC_READ } from "@/lib/session/guard";
import { useAuthGuard } from "@/lib/session/runtime";

/**
 * The borrowed view's actor while `active` (the reader is signed out), else
 * null. A read that did not answer names nobody: the foot then stands on its
 * field alone rather than guessing a face.
 */
export function useBorrowedFace(active: boolean): BorrowedVantage | null {
  const client = useApolloClient();
  const guard = useAuthGuard();
  const held = active ? client.readQuery({ query: BorrowedViewDocument }) : null;
  const known = held !== null;
  const [read, setRead] = useState<BorrowedVantage | null>(null);

  useEffect(() => {
    if (!active || known) return;
    let cancelled = false;
    void guard.run(() => fetchBorrowedView(client), PUBLIC_READ).then((outcome) => {
      if (!cancelled) setRead(outcome.kind === "success" ? outcome.value : null);
    });
    return () => {
      cancelled = true;
    };
  }, [active, known, client, guard]);

  if (!active) return null;
  return held !== null ? (held.borrowedView ?? null) : read;
}
