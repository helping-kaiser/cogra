// AN EDIT HELD ACROSS A RESTORE (Restore.md:39; EditCompose.md, EditWords.md,
// EditComposeVideo.md, the last line of each; jakob 2026-12-16, point e): a
// restore begun at the key-absent seal of a post's edit returns to that seal
// with the edit intact, the batch as it was, and the edit is never lost.
//
// IN THIS PAGE'S MEMORY, NEVER ON THE DEVICE. An edit keeps no draft
// (SigningAfterClose.md:57), so nothing is written to storage for it: the
// state is held in this module while the reader goes to `/restore`, and the
// restore returns client-side (`router.replace` to its `from`), so the page's
// memory is still there when the edit mounts again. The edit takes its state
// back only on a return the door marked (`resume=1`, as the post wizard's door
// does), and a hold left behind — a restore abandoned — is dropped by the next
// opening of that edit. A reload loses it, as a reload loses any edit.

import { onAccountChange } from "@/lib/session/account-change";

const held = new Map<string, unknown>();

// ANOTHER ACCOUNT FINDS NOTHING: an edit held for one account's restore is
// that account's alone, so a change of account lets every hold go
// (`reply-hold.ts` does the same; ComposeExpired.md:23's "never shown under
// another account" is the family's rule).
onAccountChange(() => {
  held.clear();
});

/** Keeps `state` for the edit `key` while the reader restores the key. */
export function holdEditForRestore(key: string, state: unknown): void {
  held.set(key, state);
}

/** The state held for `key`, taken: a hold returns once. Null where none stands. */
export function takeHeldEdit<T>(key: string): T | null {
  const state = held.get(key);
  held.delete(key);
  return state === undefined ? null : (state as T);
}

/**
 * The state held for `key`, read without taking it: a render may read it
 * (pure, as a state initializer must be), and the edit that stands on it
 * takes it after (`takeHeldEdit`).
 */
export function peekHeldEdit<T>(key: string): T | null {
  const state = held.get(key);
  return state === undefined ? null : (state as T);
}

/** The hold's key for a comment's edit (CommentEdit.md, its last line; G5c). */
export function commentEditHoldKey(commentId: string): string {
  return `comment:${commentId}`;
}

/** The hold's key for a post's edit. */
export function editHoldKey(postId: string): string {
  return `post:${postId}`;
}

/** The query value the edit's restore door returns with. */
export const RESUME_EDIT = "resume";

/** Test seam. */
export function forgetHeldEdits(): void {
  held.clear();
}
