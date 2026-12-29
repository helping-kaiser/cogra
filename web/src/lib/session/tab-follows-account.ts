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
import { createContext, useContext, useEffect, useEffectEvent, useState, useSyncExternalStore } from "react";
import { flushSync } from "react-dom";

import { isPageVisible } from "@/lib/ui/page-visibility";
import { useGoUntilGone } from "./go-until-gone";
import { useActiveAccountId, useAuthPhase, useTokenStore } from "./provider";
import { tokenStore } from "./token-store";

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

/** What the gate answers for the tab's pages; undefined where no gate stands over them. */
export const TabOpenerContext = createContext<string | null | undefined>(undefined);

/**
 * THE ACCOUNT THIS TAB'S PAGES STAND FOR, null until one is signed in. A form
 * takes it from here and never from who is active as it mounts: it can come to
 * stand while another tab's account is active, and the tab is its opener's
 * still (SignOutConfirm.md:75). Without a gate, the first account that was
 * active under the caller.
 */
export function useTabOpener(): string | null {
  const gates = useContext(TabOpenerContext);
  const active = useSyncExternalStore(
    tokenStore.subscribe,
    () => tokenStore.activeAccountId(),
    () => null,
  );
  // Adjusted during render (React's "adjusting state when a prop changes").
  const [first, setFirst] = useState<string | null>(null);
  if (gates === undefined && first === null && active !== null) setFirst(active);
  return gates === undefined ? first : gates;
}

/**
 * The account this tab's pages were opened as, and the tab's landing for
 * another one while it is on its way, null otherwise: its page is gone until
 * then, and `TabLanding` stands in its place.
 */
export function useTabFollowsAccount(): {
  readonly opener: string | null;
  readonly landing: { readonly presses: number } | null;
} {
  const store = useTokenStore();
  const router = useRouter();
  const pathname = usePathname();
  const phase = useAuthPhase();
  const ofNoAccount = standsForNoAccount(pathname);
  const active = useActiveAccountId();
  // Null until one is signed in; a page of no account follows whoever is.
  // Adjusted during render, so a page never stands before its opener is known.
  const [opener, setOpener] = useState<string | null>(null);
  if ((ofNoAccount || opener === null) && opener !== active) setOpener(active);
  /** Where the landing began, and the presses made since; null while the tab stands. */
  const [landing, setLanding] = useState<{ readonly from: string; readonly presses: number } | null>(null);
  // Arrived, or moved on with nobody signed in and no account to land for: that
  // page leaves by its own gate, a deletion by its own way out
  // (`deletion-status.tsx`). THE PAGE THAT WENT NEVER COMES BACK at its own
  // address, whoever is signed in by then: it would act again as it opened, as a
  // mailed link's page does. Nor does the phase alone end a landing: it may be
  // of a sign-out this tab heard before the sign-in it lands for. Adjusted
  // during render (React's "adjusting state when a prop changes"), so the next
  // page is drawn at once.
  const over =
    landing !== null && (pathname === APP_OPEN || (phase === "signedOut" && pathname !== landing.from));
  if (over) setLanding(null);

  /** Asks who is active; another account than the opener starts the landing. */
  const leftForAnother = useEffectEvent((): boolean => {
    if (landing !== null) return true;
    const now = store.activeAccountId();
    if (ofNoAccount || opener === null || now === null || now === opener) return false;
    // The page is gone before anything on it can hear of the other account.
    flushSync(() => setLanding({ from: pathname, presses: 0 }));
    store.hearSwitch();
    return true;
  });

  const cameBack = useEffectEvent(() => {
    // Still blank: the landing was discarded unseen, so it is asked for again.
    if (landing !== null) router.replace(APP_OPEN);
    else leftForAnother();
  });

  const pressedMeanwhile = useEffectEvent(() => {
    if (landing !== null) setLanding({ ...landing, presses: landing.presses + 1 });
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
        pressedMeanwhile();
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

  return { opener, landing: over ? null : landing };
}

/**
 * What stands while the tab lands: nothing, asking for the landing until it has
 * come. What the page that went still had out may ask for a navigation of its
 * own as it answers, which discards the landing's (`go-until-gone.ts`), so it is
 * asked for again at every address the tab arrives at, and where the address
 * did not change, once its request is over or at the reader's next press. A
 * component, because the address's query is read only while the tab lands: read
 * in the gate, it would take every page out of the static rendering
 * (`useSearchParams`, Next's docs).
 */
export function TabLanding({ presses }: { presses: number }): null {
  const router = useRouter();
  const pathname = usePathname();
  const query = useSearchParams().toString();
  const askNow = useEffectEvent(useGoUntilGone(APP_OPEN, `${pathname}?${query}`));

  useEffect(() => {
    if (presses > 0) askNow();
  }, [presses]);

  // A step through the history discards a navigation still on its way too, and
  // a wizard that closes takes such a step itself (`compose/stage-history.ts`).
  // So does a page shown out of the back/forward cache: it is made visible
  // first, where this landing may begin, and `pageshow` comes after (HTML
  // Standard, "reactivate a document"), at which Next restores the address
  // shown (`app-router.tsx`). Both listeners of Next's were added before these,
  // as the app started, so these run after them.
  useEffect(() => {
    const land = () => router.replace(APP_OPEN);
    window.addEventListener("popstate", land);
    window.addEventListener("pageshow", land);
    return () => {
      window.removeEventListener("popstate", land);
      window.removeEventListener("pageshow", land);
    };
  }, [router]);

  return null;
}
