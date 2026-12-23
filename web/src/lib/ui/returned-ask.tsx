"use client";

// THE GUEST'S ASK, BACK OVER THE SCREEN IT ROSE FROM (GuestGate.md:35): Back from
// a legal page one of the ask's doors opened returns the reader to that screen,
// the ask up again. Any screen can raise the ask, so the shell brings it back.

import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";

import { askReturned, returnsWithAsk } from "@/lib/legal/left-screen";
import { useAuthPhase } from "@/lib/session/provider";

import { JoinPrompt } from "./join-prompt";

export function ReturnedAsk() {
  const pathname = usePathname();
  const signedOut = useAuthPhase() === "signedOut";
  const [arrivedAt, setArrivedAt] = useState<string | null>(null);
  const [up, setUp] = useState(false);
  // Read while rendering the arrival, beside the screen, which reads what it held
  // in the same render.
  if (arrivedAt !== pathname) {
    setArrivedAt(pathname);
    setUp(returnsWithAsk());
  }
  useEffect(() => {
    if (up) askReturned();
  }, [up, arrivedAt]);
  return up && signedOut ? <JoinPrompt open onClose={() => setUp(false)} /> : null;
}
