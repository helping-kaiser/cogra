import { describe, expect, it } from "vitest";

import { forgetAccountFreeze, readAccountFreeze, watchFreeze } from "./account-freeze";

describe("the freeze this device last heard", () => {
  it("keeps each account's own, and an unfreeze takes it away", () => {
    watchFreeze().told("a", "ORDINARY");
    watchFreeze().told("b", "HOLD");
    expect(readAccountFreeze("a")).toBe("ORDINARY");
    expect(readAccountFreeze("b")).toBe("HOLD");
    expect(readAccountFreeze(null)).toBeNull();
    watchFreeze().told("a", null);
    expect(readAccountFreeze("a")).toBeNull();
    expect(readAccountFreeze("b")).toBe("HOLD");
  });

  it("an answer that does not carry the field says nothing", () => {
    watchFreeze().told("a", "HOLD");
    watchFreeze().told("a", undefined);
    expect(readAccountFreeze("a")).toBe("HOLD");
  });

  it("an answer sent before the refusal that announced the freeze never undoes it", () => {
    const read = watchFreeze();
    const write = watchFreeze();
    write.refused("a", "ORDINARY");
    read.told("a", null);
    expect(readAccountFreeze("a")).toBe("ORDINARY");
    watchFreeze().told("a", null);
    expect(readAccountFreeze("a")).toBeNull();
  });

  it("a refusal naming no kind keeps the known one, and one unknown reads as the hold", () => {
    watchFreeze().told("a", "ORDINARY");
    watchFreeze().refused("a", undefined);
    expect(readAccountFreeze("a")).toBe("ORDINARY");
    watchFreeze().refused("b", undefined);
    expect(readAccountFreeze("b")).toBe("HOLD");
    watchFreeze().told("c", "SOMETHING_NEW");
    expect(readAccountFreeze("c")).toBe("HOLD");
  });

  it("goes with the account's session", () => {
    watchFreeze().told("a", "HOLD");
    forgetAccountFreeze("a");
    expect(readAccountFreeze("a")).toBeNull();
  });
});
