"use client";

// A TAB FOLLOWS THE BROWSER'S ACTIVE ACCOUNT (SignOutConfirm.md:73, for every
// form that can stand open, :81). The session is storage every tab shares, so
// another tab can change the account under a page that stands here. The phase
// stays signed in and no gate fires, and what was typed as one account would be
// sent as the other. So as the reader comes back to the tab, or presses in it, the
// tab asks who is active. The account that opened it: nothing happens (:75).
// Another one: the page goes, and the tab opens where app-open lands (:77;
// SignIn.md:13), by the replace a sign-in over a session makes
// (`login-form.tsx`).
//
// THE STORE IS ASKED, NOT THE RENDER: a tab hears of another tab's write by a
// `storage` event that comes after it (HTML Standard, "The storage event").
// And it is asked on the window's capture phase, ahead of every control's own
// listener, so a press that finds another account active presses nothing (:79).
//
// An act already pressed is not this file's: it belongs to the account that
// pressed it (`act-surface.ts`) and goes on above the gate or where it runs.
// Nobody signed in is no other account; those pages leave by their own gates.

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import { flushSync } from "react-dom";

import { isPageVisible } from "@/lib/ui/page-visibility";
import { useAuthPhase, useTokenStore } from "./provider";

/** Where app-open lands: the root sends each reader on to their own first page (`root-view.tsx`). */
const APP_OPEN = "/";

/**
 * The pages no account opened: the way in, where this tab itself changes the
 * account, and the pages a mailed link opens for whoever holds it. The
 * verification link's page is not one of them: an expired link's Resend mails
 * the signed-in account's own address.
 */
const OF_NO_ACCOUNT: ReadonlySet<string> = new Set([APP_OPEN, "/login", "/join", "/reset", "/delete-account"]);

const standsForNoAccount = (pathname: string) => OF_NO_ACCOUNT.has(pathname) || pathname.startsWith("/join/");

/** What a press reaches a control as; `keyup` and `click` end one. */
const PRESS_EVENTS = ["pointerdown", "mousedown", "click", "keydown", "keyup", "submit"] as const;

/**
 * Whether the tab is on its way to another account's landing: its page is gone
 * until then, and `TabLanding` stands in its place.
 */
export function useTabFollowsAccount(): boolean {
  const store = useTokenStore();
  const router = useRouter();
  const pathname = usePathname();
  const phase = useAuthPhase();
  const ofNoAccount = standsForNoAccount(pathname);
  /** The account this tab's pages were opened as; null until one is signed in. */
  const opener = useRef<string | null>(null);
  const [landing, setLanding] = useState(false);
  // Arrived, or nobody is signed in any more and there is no account to land
  // for: a page then leaves by its own gate, a deletion by its own way out
  // (`deletion-status.tsx`). Adjusted during render (React's "adjusting state
  // when a prop changes"), so the next page is drawn at once.
  const over = pathname === APP_OPEN || phase === "signedOut";
  if (landing && over) setLanding(false);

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

  const cameBack = useEffectEvent(() => {
    // Still blank: the landing was discarded unseen, so it is asked for again.
    if (landing) router.replace(APP_OPEN);
    else leftForAnother();
  });

  useEffect(() => {
    const onReturn = () => {
      if (isPageVisible()) cameBack();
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

  return landing && !over;
}

/**
 * What stands while the tab lands: nothing, asking for the landing. A
 * navigation newer than one still on its way discards it (Next's router
 * queue), and what the page that went still had out may ask for one of its own
 * as it answers. So the landing is asked for again at every address the tab
 * arrives at, until it is the landing's. A component, because the address's
 * query is read only while the tab lands: read in the gate, it would take
 * every page out of the static rendering (`useSearchParams`, Next's docs).
 */
export function TabLanding(): null {
  const router = useRouter();
  const pathname = usePathname();
  const query = useSearchParams().toString();

  useEffect(() => {
    router.replace(APP_OPEN);
  }, [router, pathname, query]);

  // A step through the history discards a navigation still on its way too, and
  // a wizard that closes takes such a step itself (`compose/stage-history.ts`).
  useEffect(() => {
    const land = () => router.replace(APP_OPEN);
    window.addEventListener("popstate", land);
    return () => window.removeEventListener("popstate", land);
  }, [router]);

  return null;
}
