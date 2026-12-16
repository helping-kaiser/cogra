// The reply held across the trip to Restore (`reply-hold.ts`): memory only,
// per reader and post, its unfinished uploads going up again.

import { afterEach, describe, expect, it } from "vitest";

import { forgetHeldReply, hasHeldReply, heldReplyState, heldReplyTarget, holdReplyForRestore, spendHeldReply } from "./reply-hold";
import { emptyReply, type ReplyTarget } from "./reply-wizard";

const TARGET: ReplyTarget = {
  id: "p1",
  kind: "post",
  label: "The long way home",
  authorHandle: "mira",
  authorName: "Mira Voss",
  avatarUrl: null,
  snippet: "…",
};

const asset = (id: string, upload: object) =>
  ({ id, file: new Blob(["x"]), upload, altText: "" }) as unknown as ReturnType<typeof emptyReply>["media"][number];

afterEach(forgetHeldReply);

describe("the reply held for the restore", () => {
  it("is the reader's and the post's alone", () => {
    holdReplyForRestore("acct-1", "p1", { ...emptyReply(TARGET), words: "w" });
    expect(hasHeldReply("acct-1", "p1")).toBe(true);
    expect(hasHeldReply("acct-2", "p1")).toBe(false);
    expect(hasHeldReply("acct-1", "p2")).toBe(false);
    expect(heldReplyTarget("acct-1", "p1")).toEqual(TARGET);
  });

  it("keeps a finished upload and sends an unfinished one up again", () => {
    const done = { kind: "done", mediaId: "m1", media: { uploadDigest: "d", contentDigest: "c" } };
    holdReplyForRestore("acct-1", "p1", {
      ...emptyReply(TARGET),
      media: [asset("a", done), asset("b", { kind: "uploading" })],
    });
    const state = heldReplyState("acct-1", "p1")!;
    expect(state.media[0].upload).toEqual(done);
    expect(state.media[1].upload).toEqual({ kind: "waiting" });
  });

  it("is read without being spent, and spent once", () => {
    holdReplyForRestore("acct-1", "p1", emptyReply(TARGET));
    expect(heldReplyState("acct-1", "p1")).not.toBeNull();
    expect(heldReplyState("acct-1", "p1")).not.toBeNull();
    spendHeldReply("acct-1", "p1");
    expect(heldReplyState("acct-1", "p1")).toBeNull();
  });
});
