"use client";

// THE SIGN-IN SCREEN IS ALREADY HERE WHEN A SIGN-OUT LANDS ON IT. A sign-out is
// best effort (auth.md "Sign-out"): the tokens are cleared on the device
// whether or not the server heard the revoke, and the phase flip sends every
// gate to `/login` (SignOutConfirm.md:19, Settings.md:191, :193: "the sign-in
// screen opens"). That move is a client navigation, and a client navigation
// needs the route's payload: one the router does not hold is fetched, and a
// fetch that fails offline makes Next fall back to a browser navigation, which
// the browser answers with its own offline page.
//
// So the payload is held before it is needed: the route is prefetched while a
// session stands, and prefetched again whenever Next says the copy it holds may
// have gone stale (`router.prefetch(href, { onInvalidate })`, the poll the
// prefetching guide gives for a route kept warm outside the viewport:
// `node_modules/next/dist/docs/01-app/02-guides/prefetching.md`, "Extending or
// ejecting link"). A prefetched static route is held whole for the client
// cache's static period (`staleTimes.md`, "static", 5 minutes), which is why the
// sign-in route is a static one (`app/login/page.tsx`). Coming back online asks
// again too: a prefetch that fell due while offline could not be taken.

import { useRouter } from "next/navigation";
import { useEffect } from "react";

import { useAuthPhase } from "./provider";

/** Where every sign-out lands. */
export const SIGN_IN_ROUTE = "/login";

/** Keeps the sign-in route's payload in the router's cache while a session stands. */
export function useSignInPrefetched(): void {
  const signedIn = useAuthPhase() === "signedIn";
  const router = useRouter();
  useEffect(() => {
    if (!signedIn) return;
    let cancelled = false;
    // One chain at a time: a re-arm from `online` supersedes the chain before
    // it, whose own invalidation then asks nothing.
    let current = 0;
    const arm = () => {
      if (cancelled) return;
      current += 1;
      const mine = current;
      router.prefetch(SIGN_IN_ROUTE, {
        onInvalidate: () => {
          if (mine === current) arm();
        },
      });
    };
    arm();
    window.addEventListener("online", arm);
    return () => {
      cancelled = true;
      window.removeEventListener("online", arm);
    };
  }, [signedIn, router]);
}
