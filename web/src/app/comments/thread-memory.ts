// WHERE THE READER WAS IN A THREAD THEY LEFT BY ONE OF ITS DOORS.
//
// "A sheet that launched a forward navigation comes back. A chip in the
// comments sheet … back from wherever it led returns the screen with its sheet
// up, at the sheet's offset, its expanded branches still expanded"
// (design/readme.md, the back rule). The thread is a sheet over the post's
// page, and the App Router unmounts that page when the tag's page, a profile or
// another post renders — so a return that started from nothing would raise the
// thread at its top, its branches folded, or not at all. This is the external
// store the profile's and the feed's memories are (`profile-memory.ts`,
// `feed-memory.ts`): the thread's page, its unfolded branches and the reader's
// place, held the moment a door out of it is followed.
//
// WHICH ARRIVAL IS A RETURN. Every door out of the thread carries the comments
// origin (`commentsOrigin`), whose way back is the post's detail landed on the
// comment the door was taken from, opened with the detail's own origin
// (`backFor`). So an arrival on that post, for the same reader, with that
// origin and either that comment to land on (the arrow) or none (the browser's
// back, onto the detail the thread was raised over) finds it; a thread raised
// over a list comes back over that list (`thread-over-list.ts`). Once: a return
// spends the memory, and holding another thread replaces it. With nothing held
// — a reload, a link — the arrow's link still lands on the comment, the
// thread's own landing (`CommentsSheet`'s `landOn`), which is the cold
// fallback the back rule gives.

import type { CommentView, PostView, ReplyView } from "@/lib/api/content-api";
import type { ScrollPlace } from "@/lib/ui/scroll-pin";

/** One comment's reply branch as the reader unfolded it. */
export type HeldBranch = {
  readonly items: readonly (CommentView | ReplyView)[];
  readonly endCursor: string | null;
  readonly hasMore: boolean;
  readonly loading: boolean;
  readonly failed: boolean;
};

/**
 * What a door opened the thread at: the comment and those it hangs under, which
 * stand whoever wrote them, and which of them no page brought.
 */
export type ThreadDoor = {
  readonly reached: ReadonlySet<string>;
  readonly placed: ReadonlySet<string>;
};

export const NO_DOOR: ThreadDoor = { reached: new Set(), placed: new Set() };

export type HeldThread = {
  readonly reader: string | null;
  readonly postId: string;
  /**
   * The comment whose door was followed — what the arrow's link lands on; the
   * post's own id where the thread itself was left, no comment of it.
   */
  readonly anchor: string;
  /** The origin the thread's host was opened with, which the way back keeps. */
  readonly via: string | null;
  /**
   * The thread was raised over the post's own detail, so the browser's back
   * onto that detail, which names no comment, is a return too.
   */
  readonly overDetail: boolean;
  readonly comments: readonly CommentView[];
  readonly endCursor: string | null;
  readonly hasMore: boolean;
  readonly branches: Readonly<Record<string, HeldBranch>>;
  /** The comments the thread was opened at (ReplyEntry.md:67-69). */
  readonly door: ThreadDoor;
  /** The hidden set the rows were read under (`HiddenSet.membership`). */
  readonly readUnder: number;
  /** The reader's place in the sheet's body (`scroll-pin.ts`). */
  readonly place: ScrollPlace;
};

/**
 * The sheet as it stood beneath the guest's ask, for the ask's way back
 * (`left-screen.ts`): the post whose thread was raised, and the thread, or null
 * where its first page had not come.
 */
export type ThreadBeneathAsk = { readonly post: PostView; readonly thread: HeldThread | null };

let held: HeldThread | null = null;

/** Hold the thread as the reader leaves it by one of its doors. */
export function holdThread(thread: HeldThread): void {
  held = thread;
}

/**
 * The thread held for this arrival; null where the arrival is no return to it.
 * Pure, so a render may read it; the arrival spends it (`spendThread`).
 */
export function recallThread(arrival: {
  readonly reader: string | null;
  readonly postId: string;
  readonly landOn: string | null;
  readonly from: string | null;
}): HeldThread | null {
  const thread = held;
  if (
    thread === null ||
    thread.reader !== arrival.reader ||
    thread.postId !== arrival.postId ||
    thread.via !== arrival.from ||
    (arrival.landOn === null ? !thread.overDetail : arrival.landOn !== thread.anchor)
  ) {
    return null;
  }
  return thread;
}

/** The return took the thread it found: a later arrival is no return to it. */
export function spendThread(thread: HeldThread): void {
  if (held === thread) held = null;
}

/** The thread of `postId` moved on — a comment or an edit signed in it: the one held before is let go. */
export function releaseThread(postId: string): void {
  if (held?.postId === postId) held = null;
}

/** Let any held thread go (tests). */
export function forgetThread(): void {
  held = null;
}
