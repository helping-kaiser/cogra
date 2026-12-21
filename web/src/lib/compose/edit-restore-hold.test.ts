// The edit held across the trip to Restore (`edit-restore-hold.ts`): memory
// only, read without taking, taken once, and let go when the account changes.

import { afterEach, describe, expect, it } from "vitest";

import { tokenStore } from "@/lib/session/token-store";

import {
  commentEditHoldKey,
  editHoldKey,
  forgetHeldEdits,
  holdEditForRestore,
  peekHeldEdit,
  takeHeldEdit,
} from "./edit-restore-hold";

afterEach(() => {
  forgetHeldEdits();
  tokenStore.clear();
});

describe("the edit held for the restore", () => {
  it("a_comment_edit_and_a_post_edit_hold_apart_and_a_read_takes_nothing", () => {
    holdEditForRestore(commentEditHoldKey("c1"), { words: "comment" });
    holdEditForRestore(editHoldKey("p1"), { words: "post" });
    expect(peekHeldEdit(commentEditHoldKey("c1"))).toEqual({ words: "comment" });
    expect(peekHeldEdit(commentEditHoldKey("c1"))).toEqual({ words: "comment" });
    expect(takeHeldEdit(commentEditHoldKey("c1"))).toEqual({ words: "comment" });
    expect(peekHeldEdit(commentEditHoldKey("c1"))).toBeNull();
    expect(peekHeldEdit(editHoldKey("p1"))).toEqual({ words: "post" });
  });

  it("compose_expired_md_23_family_another_account_finds_no_held_edit", () => {
    tokenStore.save({ accessToken: "a", refreshToken: "r", accountId: "acct-a" });
    holdEditForRestore(commentEditHoldKey("c1"), { words: "mine" });
    holdEditForRestore(editHoldKey("p1"), { words: "mine too" });
    tokenStore.save({ accessToken: "b", refreshToken: "r", accountId: "acct-b" });
    expect(peekHeldEdit(commentEditHoldKey("c1"))).toBeNull();
    expect(peekHeldEdit(editHoldKey("p1"))).toBeNull();
  });
});
