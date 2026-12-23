"use client";

// THE INSTALLED WEB APP'S BACK ON SIGN-IN (SignIn.md:91-97): Back opens what
// the header's arrow links to, never the page beneath. A browser tab keeps its
// own Back, so nothing here is mounted in one.
//
// ONE STAGE ABOVE THE ENTRY SIGN-IN OPENED ON: `useStageHistory` lets that
// stage ride an entry of its own, and the Back press that leaves it is
// answered with the arrow's target. The target REPLACES sign-in's entry: a
// Back from there then leaves, where a pushed one would find sign-in again and
// be sent forward for good.

import { useRouter } from "next/navigation";
import { useLayoutEffect, useState } from "react";

import { useStageHistory } from "@/lib/compose/stage-history";
import { placeBeneath } from "@/lib/ui/link-return";

/**
 * Whether sign-in opened over a place in this window; false is the first
 * screen, or a cold open. `null` until the window has been asked, and in a
 * browser that cannot say.
 */
export function useOpenedOverPlace(): boolean | null {
  const [over, setOver] = useState<boolean | null>(null);
  // Asked once the screen is committed: the router writes the new entry in the
  // commit itself (Next's app-router.js, an insertion effect), so a render
  // still sees the page before it. A layout effect answers before the paint.
  useLayoutEffect(() => {
    // THE RULE IS DISABLED DELIBERATELY: the answer exists only after the
    // commit, and no event announces it (react.dev, useLayoutEffect,
    // "Measuring layout before the browser repaints the screen").
    if ((window.navigation as Navigation | undefined) !== undefined) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setOver(placeBeneath({ kind: "signIn" }, "signedOut") !== null);
    }
  }, []);
  return over;
}

/** Mounted while Back is sign-in's to answer. `held` refuses the press, as the arrow does (SignIn.md:83). */
export function SystemBack({ href, held }: { href: string; held: boolean }) {
  const router = useRouter();
  const [left, setLeft] = useState(false);
  useStageHistory({
    surface: "signIn",
    level: left ? 0 : 1,
    onBack: () => {
      if (held) return;
      setLeft(true);
      router.replace(href);
    },
    onForward: () => {},
  });
  return null;
}
