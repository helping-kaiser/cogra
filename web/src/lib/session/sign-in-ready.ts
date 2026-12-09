"use client";

// THE SIGN-IN SCREEN IS ALREADY HERE WHEN A SIGN-OUT LANDS ON IT. A sign-out is
// best effort (auth.md "Sign-out"): the tokens are cleared on the device
// whether or not the server heard the revoke, and the phase flip sends every
// gate to `/login` (Settings.md:191, :193: "the sign-in screen opens"). That
// move is a client navigation, and a client navigation needs the route's
// payload: one the router does not hold is fetched, and a fetch that fails
// offline makes Next fall back to a browser navigation, which the browser
// answers with its own offline page.
//
// So the payload is held before it is needed: the route is prefetched while a
// session stands (`router.prefetch`, `use-router.md`; "To prefetch manually",
// `02-guides/prefetching.md`). A prefetched static route is held whole for the
// client cache's static period (`staleTimes.md`, "static", 5 minutes), which is
// why the sign-in route is a static one (`app/login/page.tsx`).
//
// PREFETCHING IS A POLL, so the hold is kept by asking again: "you occasionally
// poll the prefetch cache to check if anything is missing" (Next's own
// `prefetch` contract, `dist/client/components/prefetch.d.ts`) — an ask whose
// answer is still held costs nothing. It asks well inside the static period,
// and again on coming back online, when an ask that fell due offline could not
// be taken. The guide's `onInvalidate` option is not used: this version's type
// for the options requires a `kind` that `next/navigation` does not export.

import { useRouter } from "next/navigation";
import { useEffect } from "react";

import { useAuthPhase } from "./provider";

/** Where every sign-out lands. */
export const SIGN_IN_ROUTE = "/login";

/** How often the hold is asked again: well inside the 5-minute static period. */
export const SIGN_IN_PREFETCH_EVERY_MS = 60_000;

/** Keeps the sign-in route's payload in the router's cache while a session stands. */
export function useSignInPrefetched(): void {
  const signedIn = useAuthPhase() === "signedIn";
  const router = useRouter();
  useEffect(() => {
    if (!signedIn) return;
    const ask = () => router.prefetch(SIGN_IN_ROUTE);
    ask();
    const every = setInterval(ask, SIGN_IN_PREFETCH_EVERY_MS);
    window.addEventListener("online", ask);
    return () => {
      clearInterval(every);
      window.removeEventListener("online", ask);
    };
  }, [signedIn, router]);
}
