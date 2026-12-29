"use client";

// A TAB FOLLOWS THE BROWSER'S ACTIVE ACCOUNT (product owner, 2026-12-29; it
// has no rule line yet). The session is storage every tab shares, so another
// tab can change the account under a page that stands here. The phase stays
// signed in and no gate fires, and what was typed as one account would be sent
// as the other. So as the reader comes back to the tab, or presses in it, the
// tab asks who is active. The account that opened it: nothing happens. Another
// one: the page goes, and the tab opens where app-open lands (SignIn.md:13),
// by the replace a sign-in over a session makes (`login-form.tsx`).
//
// THE STORE IS ASKED, NOT THE RENDER: a tab hears of another tab's write by a
// `storage` event that comes after it (HTML Standard, "The storage event").
// And it is asked on the window's capture phase, ahead of every control's own
// listener, so a press that finds another account active presses nothing.
//
// An act already pressed is not this file's: it belongs to the account that
// pressed it (`act-surface.ts`) and goes on above the gate or where it runs.
// Nobody signed in is no other account; those pages leave by their own gates.

import { usePathname, useRouter } from "next/navigation";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import { flushSync } from "react-dom";

import { isPageVisible } from "@/lib/ui/page-visibility";
import { useTokenStore } from "./provider";

/** Where app-open lands: the root sends each reader on to their own first page (`root-view.tsx`). */
const APP_OPEN = "/";

/**
 * The pages no account opened: the way in, where this tab itself changes the
 * account, and the pages a mailed link opens for whoever holds it.
 */
const OF_NO_ACCOUNT: ReadonlySet<string> = new Set([APP_OPEN, "/login", "/join", "/verify", "/reset", "/delete-account"]);

const standsForNoAccount = (pathname: string) => OF_NO_ACCOUNT.has(pathname) || pathname.startsWith("/join/");

/** What a press reaches a control as; `keyup` and `click` end one. */
const PRESS_EVENTS = ["pointerdown", "mousedown", "click", "keydown", "keyup", "submit"] as const;

/** Whether the tab is on its way to another account's landing: its page is gone until then. */
export function useTabFollowsAccount(): boolean {
  const store = useTokenStore();
  const router = useRouter();
  const pathname = usePathname();
  const ofNoAccount = standsForNoAccount(pathname);
  /** The account this tab's pages were opened as; null until one is signed in. */
  const opener = useRef<string | null>(null);
  const [landing, setLanding] = useState(false);
  // Arrived, adjusted during render so the landing is drawn at once.
  if (landing && ofNoAccount) setLanding(false);

  useEffect(() => {
    const follow = () => {
      if (ofNoAccount || opener.current === null) opener.current = store.activeAccountId();
    };
    follow();
    return store.subscribe(follow);
  }, [store, ofNoAccount]);

  /** Asks who is active; another account than the opener starts the landing. */
  const leftForAnother = useEffectEvent((): boolean => {
    const active = store.activeAccountId();
    if (ofNoAccount || opener.current === null || active === null || active === opener.current) return false;
    if (!landing) {
      // The page is gone before anything on it can hear of the other account.
      flushSync(() => setLanding(true));
      store.hearSwitch();
    }
    return true;
  });

  useEffect(() => {
    const onReturn = () => {
      if (isPageVisible()) leftForAnother();
    };
    // A press that found another account is stopped to its end, which may come
    // once the next page already stands under the finger.
    let stopping = false;
    const onPress = (event: Event) => {
      if (event.type === "pointerdown" || (event instanceof KeyboardEvent && event.type === "keydown" && !event.repeat)) {
        stopping = false;
      }
      if (!leftForAnother() && !stopping) return;
      stopping = event.type !== "click" && event.type !== "keyup";
      event.preventDefault();
      event.stopImmediatePropagation();
    };
    document.addEventListener("visibilitychange", onReturn);
    window.addEventListener("focus", onReturn);
    for (const type of PRESS_EVENTS) window.addEventListener(type, onPress, true);
    return () => {
      document.removeEventListener("visibilitychange", onReturn);
      window.removeEventListener("focus", onReturn);
      for (const type of PRESS_EVENTS) window.removeEventListener(type, onPress, true);
    };
  }, []);

  useEffect(() => {
    if (!landing) return;
    const land = () => router.replace(APP_OPEN);
    land();
    // A step through the history discards a navigation still on its way, and a
    // wizard that closes takes such a step itself (`compose/stage-history.ts`).
    window.addEventListener("popstate", land);
    return () => window.removeEventListener("popstate", land);
  }, [landing, router]);

  return landing && !ofNoAccount;
}
