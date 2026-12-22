// WHETHER THIS IS THE INSTALLED WEB APP, opened from the home screen, or a
// browser tab. The manifest opens the app `standalone`, and that display mode
// is what the page reads back (Next's own PWA guide,
// `02-guides/progressive-web-apps.md`; MDN, `display-mode`). It is the one
// place this is decided.

import { useMediaQuery } from "@/lib/ui/use-media-query";

export const INSTALLED_APP_QUERY = "(display-mode: standalone)";

/** `null` until the browser has been asked. */
export function useInstalledApp(): boolean | null {
  return useMediaQuery(INSTALLED_APP_QUERY);
}
