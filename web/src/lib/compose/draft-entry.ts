// THE BROWSER'S OWN BACK TO THE DRAFT (ComposeDetailsReused.md:11): the post the
// already-published marker opened stands over the composer, and Back returns to
// the draft as it was left, never to the offer. The post's arrow says so in the
// composer's address (`resume=1`); the browser's Back finds the entry the marker
// was followed from, so that entry says it itself, beside the router's own state
// as the stages do (`stage-history.ts`). The composer opened anew is an entry of
// its own and offers the draft.

/** The key in `history.state`. */
const LEFT = "cograDraftLeft";

/** The marker is followed from the entry on screen. */
export function markDraftEntry(): void {
  window.history.replaceState({ ...(window.history.state as object | null), [LEFT]: true }, "");
}

/** Whether the entry on screen is one the marker was followed from. */
export function isDraftEntry(): boolean {
  if (typeof window === "undefined") return false;
  return (window.history.state as Record<string, unknown> | null)?.[LEFT] === true;
}
