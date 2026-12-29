import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { tokenStore } from "@/lib/session/token-store";
import { holdAccount, type AccountHold } from "./account-hold";

const signInAs = (account: string) =>
  tokenStore.save({ accessToken: `access-${account}`, refreshToken: `refresh-${account}`, accountId: account });
const told = (oldValue: string | null, newValue: string | null) =>
  window.dispatchEvent(new StorageEvent("storage", { key: "cogra.activeAccount", oldValue, newValue }));

let hold: AccountHold;
beforeEach(() => {
  signInAs("acct-a");
  hold = holdAccount();
});
afterEach(() => {
  hold.release();
  tokenStore.clear();
});

describe("the account a press was made as", () => {
  it("stands through a rotation of its own tokens", () => {
    signInAs("acct-a");
    expect(hold.still()).toBe(true);
  });

  it("does not stand once another is active, nor once it is active again", () => {
    signInAs("acct-b");
    expect(hold.still()).toBe(false);
    signInAs("acct-a");
    expect(hold.still()).toBe(false);
  });

  it("does not stand after a sign-out and a sign-in as the same account", () => {
    tokenStore.clear();
    signInAs("acct-a");
    expect(hold.still()).toBe(false);
  });

  it("does not stand after another tab went away and back before this one was told", () => {
    told("acct-a", "acct-b");
    told("acct-b", "acct-a");
    expect(hold.still()).toBe(false);
  });

  it("listens no longer once released", () => {
    hold.release();
    signInAs("acct-b");
    signInAs("acct-a");
    expect(hold.still()).toBe(true);
  });
});
