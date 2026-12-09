import { afterEach, describe, expect, it, vi } from "vitest";

import {
  DEFAULT_CONFIRM_MULTI_ACTION,
  forgetConfirmMultiAction,
  readConfirmMultiAction,
  writeConfirmMultiAction,
} from "./confirm-multi-action";

afterEach(() => {
  window.localStorage.clear();
  vi.restoreAllMocks();
});

describe("the multi-action confirmation preference", () => {
  it("asks by default — the cost should not arrive unannounced", () => {
    expect(DEFAULT_CONFIRM_MULTI_ACTION).toBe(true);
    expect(readConfirmMultiAction("u1")).toBe(true);
  });

  it("round-trips the reader's choice", () => {
    writeConfirmMultiAction("u1", false);
    expect(readConfirmMultiAction("u1")).toBe(false);
    writeConfirmMultiAction("u1", true);
    expect(readConfirmMultiAction("u1")).toBe(true);
  });

  it("falls back to the default on a value it did not write", () => {
    window.localStorage.setItem("cogra.confirmMultiActionSubmits.u1", "perhaps");
    expect(readConfirmMultiAction("u1")).toBe(DEFAULT_CONFIRM_MULTI_ACTION);
  });

  // design/backlog.md item 20, point 10: keyed by account, as Android keys
  // it, so the next account on a shared browser is asked again.
  it("is kept for the account that chose it, and another account is still asked", () => {
    writeConfirmMultiAction("u1", false);
    expect(readConfirmMultiAction("u1")).toBe(false);
    expect(readConfirmMultiAction("u2")).toBe(true);
  });

  it("asks and keeps nothing with nobody signed in", () => {
    writeConfirmMultiAction(null, false);
    expect(readConfirmMultiAction(null)).toBe(true);
    expect(window.localStorage.length).toBe(0);
  });

  it("reads the old device-wide slot for no account", () => {
    window.localStorage.setItem("cogra.confirmMultiActionSubmits", "false");
    expect(readConfirmMultiAction("u1")).toBe(true);
  });

  it("goes with the account's other device material when it is forgotten", () => {
    writeConfirmMultiAction("u1", false);
    writeConfirmMultiAction("u2", false);
    forgetConfirmMultiAction("u1");
    expect(readConfirmMultiAction("u1")).toBe(true);
    expect(readConfirmMultiAction("u2")).toBe(false);
  });

  // A browser with site data blocked throws on the access itself; losing
  // a preference must never take the composer down with it.
  it("survives a storage that throws on read", () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    expect(readConfirmMultiAction("u1")).toBe(DEFAULT_CONFIRM_MULTI_ACTION);
  });

  it("survives a storage that throws on write", () => {
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("quota");
    });
    expect(() => writeConfirmMultiAction("u1", false)).not.toThrow();
  });
});
