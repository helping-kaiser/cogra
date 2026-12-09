"use client";

// THE SIGN-IN READS ITS QUERY ON THE CLIENT, so its route is static and a
// prefetch holds it whole (`lib/session/sign-in-ready.ts`): a sign-out that
// lands here offline then needs nothing from the network. `useSearchParams`
// on a prerendered route renders client-side up to the nearest Suspense
// boundary (`use-search-params.md`, "Prerendering"), which `page.tsx` draws.

import { useSearchParams } from "next/navigation";

import { joinLayerOf } from "@/lib/onboarding/join-origin";
import { LoginForm } from "./login-form";

export function LoginFromQuery() {
  const params = useSearchParams();
  // A key given twice is no answer, as the server's reading of it was.
  const one = (key: string) => {
    const all = params.getAll(key);
    return all.length === 1 ? all[0]! : null;
  };
  return <LoginForm joinLayer={joinLayerOf({ from: one("from"), invite: one("invite"), door: one("door") })} />;
}
