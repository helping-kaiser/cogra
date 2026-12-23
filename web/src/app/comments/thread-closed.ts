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

/** The key in `history.state`. */
const CLOSED = "cograThreadClosed";

/** Whether the reader closed `postId`'s thread at the entry on screen. */
export function threadClosedHere(postId: string): boolean {
  if (typeof window === "undefined") return false;
  return (window.history.state as Record<string, unknown> | null)?.[CLOSED] === postId;
}

/** The reader closed `postId`'s thread at this entry, or raised it again. */
export function noteThreadClosed(postId: string, closed: boolean): void {
  if (threadClosedHere(postId) === closed) return;
  const state = { ...(window.history.state as Record<string, unknown> | null) };
  if (closed) state[CLOSED] = postId;
  else delete state[CLOSED];
  window.history.replaceState(state, "");
}
