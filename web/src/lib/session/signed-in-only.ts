// THE GATE OF A PAGE THAT IS THE READER'S OWN (web.md, the routing section):
// client-side, because auth state is client-held (`provider.tsx`). A
// signed-out arrival, or a sign-out while the page stands, is replaced to the
// sign-in screen, and the page draws nothing until a session stands.

import { useRouter } from "next/navigation";
import { useEffect } from "react";

import { useAuthPhase } from "./provider";
import { SIGN_IN_ROUTE } from "./sign-in-ready";

/** Whether the page may draw; signed out, the reader is sent to the sign-in screen. */
export function useSignedInOnly(): boolean {
  const phase = useAuthPhase();
  const router = useRouter();
  useEffect(() => {
    if (phase === "signedOut") router.replace(SIGN_IN_ROUTE);
  }, [phase, router]);
  return phase === "signedIn";
}
