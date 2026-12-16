// A REPLY HELD ACROSS THE TRIP TO RESTORE (Restore.md:39, ReplySealKeyAbsent.md:7;
// jakob 2026-12-16, his ruling on a reply's restore): the reply's seal sends
// the reader to restore the key, and once it is restored the reader stands on
// the post's own page — the stream holding its clip for a clip at least as
// tall as it is wide — with the thread up and the reply wizard open at its
// seal, the reply intact, whatever page the thread was raised over.
//
// IN MEMORY ONLY, never on the device: a reply keeps no draft (jakob
// 2026-09-01; `reply-wizard-view.tsx`), so its words and pictures live in
// this module for the trip alone. The trip to `/restore` and back is a client
// navigation inside the one loaded app (one root layout; the door's
// `router.push`, the restore's `router.replace`), so module memory survives
// it. A reload, or another account, ends it: the reply is gone, as a reply
// left any other way is.
//
// Taken once: the wizard that opens at the seal reads it and spends it, and
// the slot is empty again.

import type { ReplyState } from "./reply-wizard";
import type { AssetUpload } from "./wizard";

import { onAccountChange } from "@/lib/session/account-change";

type HeldReply = {
  /** The account that wrote it; another account arriving finds nothing (`onAccountChange`). */
  readonly reader: string;
  /** The post whose thread the reply was written in. */
  readonly postId: string;
  readonly state: ReplyState;
};

let held: HeldReply | null = null;

onAccountChange(() => {
  held = null;
});

/** The reply's seal sends the reader to restore the key: the reply waits here. */
export function holdReplyForRestore(reader: string, postId: string, state: ReplyState): void {
  held = { reader, postId, state };
}

/** Whether a reply waits for `postId`'s thread, for this reader. */
export function hasHeldReply(reader: string | null, postId: string): boolean {
  // The reader may still be unread on the first render after the trip: the
  // slot is the account's anyway, emptied the moment the account changes.
  return held !== null && held.postId === postId && (reader === null || held.reader === reader);
}

/** The waiting reply's target, so the thread opens the wizard on it. */
export function heldReplyTarget(reader: string | null, postId: string): ReplyState["target"] | null {
  return hasHeldReply(reader, postId) ? held!.state.target : null;
}

/**
 * The upload that was moving when the page left did not finish under it: it
 * goes up again, as a reload's does (`draft-store.ts` `afterReload`); one that
 * finished keeps its media.
 */
function again(upload: AssetUpload): AssetUpload {
  return upload.kind === "done" && upload.media !== undefined ? upload : { kind: "waiting" };
}

/**
 * The waiting reply as the wizard opens on it: read during its first render
 * (pure, as a state initializer must be), then spent once it stands
 * (`spendHeldReply`).
 */
export function heldReplyState(reader: string | null, postId: string): ReplyState | null {
  if (!hasHeldReply(reader, postId)) return null;
  const { state } = held!;
  return {
    ...state,
    media: state.media.map((asset) => ({ ...asset, upload: again(asset.upload) })),
    cover: state.cover === null ? null : { ...state.cover, upload: again(state.cover.upload) },
    autoCover: state.autoCover === null ? null : { ...state.autoCover, upload: again(state.autoCover.upload) },
  };
}

/** The wizard stands on the waiting reply: the slot is empty again. */
export function spendHeldReply(reader: string | null, postId: string): void {
  if (hasHeldReply(reader, postId)) held = null;
}

/** Let the held reply go (tests). */
export function forgetHeldReply(): void {
  held = null;
}
