"use client";

// A NAVIGATION THAT IS ASKED FOR UNTIL ITS PAGE IS LEFT, for what stands only
// to send the reader on and is an empty frame until then. Next's router keeps
// one navigation on its way: a newer one, a step through the history, or a page
// shown out of the back/forward cache discards it (Next 16.5.3,
// `app-router-instance.ts`, `dispatchAction`), and the newer one may lead to the
// very address already shown, which changes nothing a page could hear of.
//
// THE TRANSITION SAYS IT WAS LOST. The router draws every navigation as a
// transition over the promise of its page (`sequential-router-queue.ts`), and
// `isPending` stands until the transition's updates are drawn (React docs,
// `useTransition`). A request that arrives takes the page that asked away with
// it; so a page that still stands once its own transition is over was not left,
// whatever the reason, and asks again. While a request is on its way none is
// added: each would discard the one before, and a slow network would never
// arrive.

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useTransition } from "react";

/** The rest before a lost request is made again, so that nothing can keep the page asking without pause. */
const ASK_AGAIN_MS = 1_000;

/**
 * Replaces the page by `href`, at once for each new `href` and `at`, and again
 * whenever that got lost; null goes nowhere. Answers a way to ask before the
 * rest is over, which does nothing while a request is on its way.
 */
export function useGoUntilGone(href: string | null, at = ""): () => void {
  const router = useRouter();
  const [asking, startAsking] = useTransition();
  const askedFrom = useRef<string | null>(null);

  const ask = useCallback(() => {
    if (href !== null) startAsking(() => router.replace(href));
  }, [href, router]);

  useEffect(() => {
    const from = href === null ? null : `${href} ${at}`;
    if (askedFrom.current !== from) {
      askedFrom.current = from;
      ask();
      return;
    }
    if (from === null || asking) return;
    const again = setTimeout(ask, ASK_AGAIN_MS);
    return () => clearTimeout(again);
  }, [href, at, asking, ask]);

  return useCallback(() => {
    if (!asking) ask();
  }, [asking, ask]);
}
