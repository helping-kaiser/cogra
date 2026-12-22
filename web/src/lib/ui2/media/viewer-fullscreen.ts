"use client";

// THE VIEWER TAKES THE WHOLE PHONE AND TURNS WITH IT (jakob 2026-12-22:
// "upright everywhere, viewer goes fullscreen and turns"; "when watching a
// video it should be without status bar", "and when checking a fullscreen
// image aswell").
//
// The installed web app stands upright by its manifest (`app/manifest.ts`),
// and one thing lifts that: `screen.orientation.lock()`, which a browser
// grants only to a document in real fullscreen (W3C Screen Orientation §9,
// "Interaction with Fullscreen API"). So the viewer asks for fullscreen, which
// also hides the status bar, and then for every orientation. Leaving
// fullscreen drops the lock and the manifest's upright stands again, both by
// the same section.
//
// ONLY THE INSTALLED APP ON A PHONE. A browser tab turns by itself and keeps
// the viewer it has; so does iOS, which has no `lock()` (MDN's compatibility
// table for `ScreenOrientation.lock`), and so does a wide screen. Where the
// browser refuses, for want of a tap or for any reason of its own, the viewer
// stands as it does in a tab: nothing waits on the answer.

import { useEffect, useEffectEvent } from "react";

/** Android's own line between a phone and a larger screen (`sw600dp`). */
const WIDE_SCREEN_PX = 600;

/** `lock()` is missing from TypeScript's DOM types, as from Safari. */
type LockableOrientation = ScreenOrientation & { lock?: (to: "any") => Promise<void> };

function orientation(): LockableOrientation | undefined {
  return (screen.orientation as LockableOrientation | null) ?? undefined;
}

function heldUpright(): boolean {
  return (
    typeof orientation()?.lock === "function" &&
    typeof document.documentElement.requestFullscreen === "function" &&
    Math.min(screen.width, screen.height) < WIDE_SCREEN_PX &&
    window.matchMedia("(display-mode: standalone)").matches
  );
}

/** One stay in fullscreen; `entered` settles false where the browser refused. */
type Stay = { entered: Promise<boolean> };

let holders = 0;
let stay: Stay | null = null;
// The exit still under way. A viewer opened right after another waits for it:
// asked for during the exit, its fullscreen would be the one that ends.
let leaving: Promise<void> = Promise.resolve();

async function enter(): Promise<boolean> {
  await leaving;
  if (holders === 0 || !heldUpright()) return false;
  try {
    // The document itself, not the viewer's box: everything drawn stays drawn,
    // in the same order, and the viewer keeps its own geometry.
    await document.documentElement.requestFullscreen();
  } catch {
    return false;
  }
  // Refused, the viewer is fullscreen and upright; that is still a viewer.
  orientation()
    ?.lock?.("any")
    .catch(() => {});
  return true;
}

function release() {
  holders -= 1;
  // After the commit, not in it: React's development double mount lets go and
  // takes hold again in one go, and the tap that allowed fullscreen is spent
  // on the first request (Fullscreen standard, "consume user activation").
  queueMicrotask(() => {
    if (holders > 0 || stay === null) return;
    const ended = stay;
    stay = null;
    leaving = ended.entered.then(async (entered) => {
      if (entered && document.fullscreenElement !== null) {
        await document.exitFullscreen().catch(() => {});
      }
    });
  });
}

/**
 * Holds the phone's fullscreen while the calling viewer is mounted, so every
 * way of closing it gives the upright screen back. `onLeft` is the other
 * direction: the system's own way out (Android Back, the browser's gesture)
 * closes the viewer, so the two never disagree.
 */
export function useViewerFullscreen(onLeft: () => void) {
  const left = useEffectEvent(onLeft);
  useEffect(() => {
    holders += 1;
    stay ??= { entered: enter() };
    const held = stay;
    let mounted = true;
    let entered = false;
    const onChange = () => {
      if (entered && document.fullscreenElement === null) left();
    };
    void held.entered.then((did) => {
      if (!mounted || !did) return;
      entered = true;
      // Left before this line ran: the change event has already passed.
      onChange();
    });
    document.addEventListener("fullscreenchange", onChange);
    return () => {
      mounted = false;
      document.removeEventListener("fullscreenchange", onChange);
      release();
    };
  }, []);
}
