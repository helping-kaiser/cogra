"use client";

// WHETHER THIS BROWSER CAN PUT COGRA ON THE HOME SCREEN, AND HOW (Settings.md:
// 167-175). Two ways, read apart because the browser tells of only one:
//
// - `ask`: the browser raises its own install prompt for the page. Chromium
//   says so with `beforeinstallprompt`, which MDN marks non-standard; no other
//   engine fires it. It never comes where the app is installed or cannot be
//   (MDN, "Trigger installation from your PWA").
// - `byHand`: Safari on an iPhone, which installs from its own menu and has no
//   API that says so. The user agent is the one hint, so it is matched whole.
//
// Anywhere else, or while neither is known yet, there is no way: a page cannot
// tell what the browser's menus hold.
//
// THE EVENT COMES ONCE, usually at page load (MDN), and Settings is mostly
// reached later, inside the app. So `InstallOfferKeeper` stands in the root
// layout and this module listens from the moment it loads.
//
// THE BROWSER'S OWN INSTALL HINT IS LEFT ALONE. The guides call
// `preventDefault()` to hide it; the prompt does not need that: `prompt()`'s
// steps ask for a trusted event not prompted before, inside a press, and
// nothing about cancelling (WICG, "Manifest Incubations", `prompt()` method).

import { useSyncExternalStore } from "react";

import { useInstalledApp } from "./installed-app";

/** Chromium's event (WICG, "Manifest Incubations"); TypeScript's DOM library has no type for it. */
type InstallOffer = Event & { prompt(): Promise<unknown> };

export type InstallWay = "ask" | "byHand";

let offer: InstallOffer | null = null;
/** The offer whose prompt is up: one offer is asked once. */
let asked: InstallOffer | null = null;
const listeners = new Set<() => void>();

function setOffer(next: InstallOffer | null) {
  offer = next;
  for (const listener of listeners) listener();
}

if (typeof window !== "undefined") {
  window.addEventListener("beforeinstallprompt", (event) => setOffer(event as InstallOffer));
  // Fired however the app was installed, the browser's own menu included.
  window.addEventListener("appinstalled", () => setOffer(null));
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/**
 * Safari's own user agent on an iPhone, end to end. Chrome and Firefox put
 * their name in `Version`'s place, Edge beside it, Opera after it, and a page
 * inside another app has no `Safari` at all.
 */
const IPHONE_SAFARI = /\(iPhone;.*\) Version\/[\d.]+ Mobile\/\w+ Safari\/[\d.]+$/;

/** How this browser installs the app; `null` where it cannot, runs it installed, or has not said yet. */
export function useInstallWay(): InstallWay | null {
  const installed = useInstalledApp();
  const offered = useSyncExternalStore(
    subscribe,
    () => offer !== null,
    () => false,
  );
  // `null` through hydration too, so the user agent is read in a browser only.
  if (installed !== false) return null;
  if (offered) return "ask";
  return IPHONE_SAFARI.test(navigator.userAgent) ? "byHand" : null;
}

/**
 * Raises the browser's install prompt. Call it in the press itself: the browser
 * refuses it anywhere else. An offer is spent by its prompt, whatever the
 * answer; after a "no" the browser makes a new one when it chooses (web.dev,
 * "How to provide your own in-app install experience").
 */
export async function askToInstall(): Promise<void> {
  const current = offer;
  if (current === null || current === asked) return;
  asked = current;
  try {
    await current.prompt();
  } catch {
    // Refused by the browser: this offer is no longer one.
  }
  // A new offer may have come while the prompt was up.
  if (offer === current) setOffer(null);
}

/** Mounted in the root layout so this module is there when the browser makes its offer. Renders nothing. */
export function InstallOfferKeeper() {
  return null;
}
