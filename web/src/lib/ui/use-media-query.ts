// A media query as React state, live (react.dev, useSyncExternalStore,
// "Subscribing to a browser API"; MDN, MediaQueryList `change`). `null` on the
// server and through hydration, where no window has an answer yet: a caller
// that must not guess waits for it. A browser without `matchMedia` matches
// nothing.

import { useCallback, useSyncExternalStore } from "react";

const supported = () => typeof window.matchMedia === "function";

export function useMediaQuery(query: string): boolean | null {
  const subscribe = useCallback(
    (onChange: () => void) => {
      if (!supported()) return () => {};
      const list = window.matchMedia(query);
      list.addEventListener("change", onChange);
      return () => list.removeEventListener("change", onChange);
    },
    [query],
  );
  return useSyncExternalStore<boolean | null>(
    subscribe,
    () => supported() && window.matchMedia(query).matches,
    () => null,
  );
}
