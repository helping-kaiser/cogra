import { afterEach, describe, expect, it } from "vitest";

import { forgetConfirmMultiAction } from "./confirm-multi-action";

const KEY = "cogra.confirmMultiActionSubmits";

afterEach(() => window.localStorage.clear());

describe("forgetConfirmMultiAction", () => {
  it("drops the account's stored value and the unscoped one, and no other account's", () => {
    window.localStorage.setItem(`${KEY}.u1`, "false");
    window.localStorage.setItem(`${KEY}.u2`, "false");
    window.localStorage.setItem(KEY, "false");
    forgetConfirmMultiAction("u1");
    expect(Object.keys({ ...window.localStorage })).toEqual([`${KEY}.u2`]);
  });
});
