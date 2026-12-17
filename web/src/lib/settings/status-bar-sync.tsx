"use client";

// KEEPS THE STATUS BAR'S STRIP IN STEP WITH THE PAGE (`status-bar.ts`). The
// head script paints the first frame right (`theme-boot.ts`); this follows
// every later change, reading the theme where the stylesheet reads it — the
// document's `data-theme` (watched, so the strip turns with the page whoever
// writes it) and the device's preference (its `change` event) — and the
// forced-dark declarations of a surface like the stream. It renders nothing.

import { useEffect } from "react";

import {
  applyStrip,
  DEVICE_DARK,
  declareForcedDark,
  isForcedDark,
  paintedTheme,
  stripColour,
  subscribeForcedDark,
} from "./status-bar";

export function StatusBarSync() {
  useEffect(() => {
    const apply = () => applyStrip(stripColour(paintedTheme(), isForcedDark()));
    apply();
    const root = document.documentElement;
    const themeWatch = new MutationObserver(apply);
    themeWatch.observe(root, { attributes: true, attributeFilter: ["data-theme"] });
    const device = window.matchMedia(DEVICE_DARK);
    device.addEventListener("change", apply);
    const unsubscribe = subscribeForcedDark(apply);
    return () => {
      themeWatch.disconnect();
      device.removeEventListener("change", apply);
      unsubscribe();
    };
  }, []);
  return null;
}

/**
 * Declares the strip dark while the calling surface stands: for a top-most
 * surface painting a dark ground of its own (the stream). Unmounting releases
 * it, so every way of leaving gives the strip back.
 */
export function useForcedDarkStrip() {
  useEffect(() => declareForcedDark(), []);
}
