"use client";

// A SNACKBAR THAT RIDES A NAVIGATION (KeptPicksSeal.md, KeptPicksReview.md,
// Restore.md). Some acts end by leaving for another surface and confirm there:
// the kept picks' seal returns where the review was opened from with `Signed 3
// things, still settling.`, the review's last drop returns with `Nothing left
// to sign.`, and a restore with picks waiting opens the review under `Your key
// is on this browser now.` The surface that acted is gone by the time the
// confirmation shows, so it hands the words to the shell, which outlives the
// route change, and the shell's one carried snackbar says them once.
//
// ACROSS A PAGE LOAD nothing in memory survives, so words for a place in another
// document of this tab (`carrySnackbarAcrossLoads`) wait in its `sessionStorage`,
// and the next document to stand takes them: one freshly loaded, or one the
// browser kept and shows again (MDN, `pageshow`, "persisted").

import { useCallback, useEffect, useSyncExternalStore, type ReactNode } from "react";

import { Snackbar } from "./snackbar";

let carried: { message: ReactNode; token: number } | null = null;
let tokens = 0;
const listeners = new Set<() => void>();

function publish(next: typeof carried): void {
  carried = next;
  for (const listener of listeners) listener();
}

/** Says `message` on whatever surface the reader lands on next. */
export function carrySnackbar(message: ReactNode): void {
  tokens += 1;
  publish({ message, token: tokens });
}

const ACROSS_LOADS = "cogra.carriedSnackbar";

/** Says `message` where the reader lands in another document of this tab. */
export function carrySnackbarAcrossLoads(message: string): void {
  try {
    window.sessionStorage.setItem(ACROSS_LOADS, message);
  } catch {
    // Storage that throws holds nothing; the landing is what matters.
  }
}

/** Takes the words another document left, dropped as they are read. */
function takeAcrossLoads(): void {
  try {
    const message = window.sessionStorage.getItem(ACROSS_LOADS);
    window.sessionStorage.removeItem(ACROSS_LOADS);
    if (message !== null) carrySnackbar(message);
  } catch {
    // nothing was left
  }
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** The shell's carried snackbar, mounted once. */
export function CarriedSnackbar() {
  const current = useSyncExternalStore(
    subscribe,
    () => carried,
    () => null,
  );
  useEffect(() => {
    takeAcrossLoads();
    const onShow = (event: PageTransitionEvent) => {
      if (event.persisted) takeAcrossLoads();
    };
    window.addEventListener("pageshow", onShow);
    return () => window.removeEventListener("pageshow", onShow);
  }, []);
  const dismiss = useCallback(() => publish(null), []);
  return (
    <Snackbar
      testId="carried-snackbar"
      message={current?.message ?? null}
      token={current?.token}
      onDismiss={dismiss}
    />
  );
}

export function resetCarriedSnackbarForTests(): void {
  carried = null;
}
