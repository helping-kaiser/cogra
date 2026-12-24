// A THREAD THE READER CLOSED STAYS CLOSED ON THE WAY BACK. The address of a
// post's page and of the stream can name a comment to land on, which raises the
// thread. The reader may close it, leave by any door and come back to the same
// history entry: they find the screen as they left it (GuestGate.md:35,
// ProfileOther.md:115), so the entry says that its thread was closed.
//
// THE MARK RIDES THE ENTRY'S OWN STATE, beside the router's, as a wizard's
// stages do (`lib/compose/stage-history.ts`). The address keeps the comment:
// these pages read it from the route, which the router may answer for an entry
// from what it rendered before, so a cleaned address alone would not be heard.
// The same address opened anew is an entry of its own and lands on its comment.
//
// A DOOR IS READ BEFORE ITS ENTRY STANDS. The router writes the entry of a page
// opened by a door once that page has rendered, so while it renders the entry on
// screen is still the one the door was pressed on, and its thread is not this
// page's. On a Back or a Forward the browser has moved first. So the mark counts
// only where the browser already stands at the address the page is rendered for.

import { usePathname, useSearchParams } from "next/navigation";
import { useState } from "react";

/** The key in `history.state`. */
const CLOSED = "cograThreadClosed";

/** Whether the entry on screen says that the reader closed `postId`'s thread. */
function isMarked(postId: string): boolean {
  if (typeof window === "undefined") return false;
  return (window.history.state as Record<string, unknown> | null)?.[CLOSED] === postId;
}

/**
 * Whether this page came back to an entry at which the reader had closed
 * `postId`'s thread, as it stood when the page first showed.
 */
export function useThreadClosedHere(postId: string | null): boolean {
  const pathname = usePathname();
  const search = useSearchParams();
  const [closed] = useState(
    () => postId !== null && isMarked(postId) && standsAt(pathname, search?.toString() ?? ""),
  );
  return closed;
}

function standsAt(pathname: string | null, search: string): boolean {
  const { location } = window;
  return location.pathname === pathname && new URLSearchParams(location.search).toString() === search;
}

/** The reader closed `postId`'s thread at this entry, or raised it again. */
export function noteThreadClosed(postId: string, closed: boolean): void {
  if (isMarked(postId) === closed) return;
  const state = { ...(window.history.state as Record<string, unknown> | null) };
  if (closed) state[CLOSED] = postId;
  else delete state[CLOSED];
  window.history.replaceState(state, "");
}
