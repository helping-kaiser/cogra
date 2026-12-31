"use client";

// A SIGNING TAKEN WHILE ITS ACCOUNT IS AWAY. An act's result stands under the
// account that pressed alone, "hidden under another account and there again when
// it returns" (SignOutConfirm.md:41): the tab does not move for it and says
// nothing, and the page it opens is given once that account is the active one
// again. The reply does the same (`reply-wizard-view.tsx`, `takenReply`).
//
// IN THE PAGE'S OWN STATE ONLY, the account and the post's id: a page that goes
// takes it along, and nothing is kept above the page or on the device.

import { useCallback, useEffect, useEffectEvent, useRef, useState, useSyncExternalStore } from "react";

import { useTabOpener } from "@/lib/session/tab-follows-account";
import { tokenStore } from "@/lib/session/token-store";

/** A new post's own page as its author's landing: it opens with its published mark. */
export const publishedHref = (node: string) => `/posts/${node}?published=1`;

export type TakenElsewhere = {
  /** A result waits, or was given and its page is on its way: nothing here is left to sign. */
  readonly waits: boolean;
  /** `node` was taken for `owner`, who is not the active account, or whose tab this is not known to be. */
  keep(owner: string, node: string): void;
  /**
   * The reader's press gives what waits; false where nothing does, or its
   * account is away. EACH PRESS ASKS AGAIN: the router drops a navigation on its
   * way at a newer one or a step through the history (`go-until-gone.ts`), and
   * a page still standing must not be left with every way out of it dead.
   */
  give(): boolean;
};

/**
 * `open` goes where the result leads, always to the same page. One that asks
 * something first answers whether it went: where the account left meanwhile,
 * the result waits on.
 */
export function useTakenElsewhere(
  open: (node: string, owner: string) => Promise<boolean> | undefined,
): TakenElsewhere {
  const active = useSyncExternalStore(
    tokenStore.subscribe,
    () => tokenStore.activeAccountId(),
    () => null,
  );
  const opener = useTabOpener();
  const [taken, setTaken] = useState<{ readonly owner: string; readonly node: string } | null>(null);
  /** Given at the return, which gives once. */
  const given = useRef(false);
  /** An `open` that asks something first has not answered yet. */
  const opening = useRef(false);
  // THE READER'S RETURN TO THE TAB asks again who is active: the notice of a
  // change can be lost.
  const [returns, setReturns] = useState(0);
  const askAgain = useCallback(() => setReturns((times) => times + 1), []);
  const waits = taken !== null;
  useEffect(() => {
    if (!waits) return;
    document.addEventListener("visibilitychange", askAgain);
    window.addEventListener("focus", askAgain);
    window.addEventListener("pageshow", askAgain);
    return () => {
      document.removeEventListener("visibilitychange", askAgain);
      window.removeEventListener("focus", askAgain);
      window.removeEventListener("pageshow", askAgain);
    };
  }, [waits, askAgain]);

  const give = (): boolean => {
    if (taken === null || opener !== taken.owner || tokenStore.activeAccountId() !== taken.owner) return false;
    if (opening.current) return true;
    given.current = true;
    const asked = open(taken.node, taken.owner);
    if (asked === undefined) return true;
    opening.current = true;
    void asked
      .finally(() => {
        opening.current = false;
      })
      .then((went) => {
        if (went) return;
        given.current = false;
        // The account may be back by now, and its return already told.
        askAgain();
      });
    return true;
  };
  const whenBack = useEffectEvent(() => {
    if (!given.current) give();
  });
  useEffect(() => {
    whenBack();
  }, [taken, active, opener, returns]);

  const keep = useCallback((owner: string, node: string) => setTaken({ owner, node }), []);
  return { waits, keep, give };
}
