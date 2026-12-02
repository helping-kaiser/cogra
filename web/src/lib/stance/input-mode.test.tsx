import { act, renderHook } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it } from "vitest";

import { SessionProvider } from "@/lib/session/provider";
import { createTokenStore, type TokenStore } from "@/lib/session/token-store";
import {
  DEFAULT_STANCE_INPUT_MODE,
  forgetStanceInputMode,
  readStanceInputMode,
  useStanceInputMode,
  writeStanceInputMode,
} from "./input-mode";

beforeEach(() => {
  window.localStorage.clear();
});

function signedIn(accountId: string): TokenStore {
  const store = createTokenStore();
  store.save({ accessToken: "access-1", refreshToken: "refresh-1", accountId });
  return store;
}

function hookAs(store: TokenStore) {
  const wrapper = ({ children }: { children: ReactNode }) => (
    <SessionProvider store={store}>{children}</SessionProvider>
  );
  return renderHook(() => useStanceInputMode(), { wrapper });
}

describe("the stance input preference", () => {
  it("starts on the pad", () => {
    expect(DEFAULT_STANCE_INPUT_MODE).toBe("pad");
    expect(readStanceInputMode("u1")).toBe("pad");
  });

  it("survives a reload", () => {
    writeStanceInputMode("u1", "entry");
    expect(readStanceInputMode("u1")).toBe("entry");
  });

  it("falls back to the pad on a value it does not recognise", () => {
    window.localStorage.setItem("cogra.stanceInputMode.u1", "telepathy");
    expect(readStanceInputMode("u1")).toBe("pad");
  });

  it("replaces the pad for every mounted control at once, not per screen", () => {
    const store = signedIn("u1");
    const first = hookAs(store);
    const second = hookAs(store);
    act(() => {
      first.result.current[1]("sliders");
    });
    expect(first.result.current[0]).toBe("sliders");
    expect(second.result.current[0]).toBe("sliders");
  });

  it("follows the choice made in another tab", () => {
    const { result } = hookAs(signedIn("u1"));
    act(() => {
      // `storage` is the browser's own cross-tab signal; it never fires
      // in the tab that wrote, so this is the other tab's write arriving.
      window.localStorage.setItem("cogra.stanceInputMode.u1", "entry");
      window.dispatchEvent(new StorageEvent("storage", { key: "cogra.stanceInputMode.u1" }));
    });
    expect(result.current[0]).toBe("entry");
  });
});

// design/backlog.md item 20, point 10: the stance input is keyed by account,
// as Android keys it, so on a shared browser the next account never inherits
// the last one's choice.
describe("the stance input follows the account", () => {
  it("is kept for the account that chose it, and another account finds the pad", () => {
    writeStanceInputMode("u1", "entry");
    expect(readStanceInputMode("u1")).toBe("entry");
    expect(readStanceInputMode("u2")).toBe("pad");
  });

  it("hands a live control the new account's own choice when the account changes", () => {
    writeStanceInputMode("u2", "sliders");
    const store = signedIn("u1");
    const { result } = hookAs(store);
    act(() => {
      result.current[1]("entry");
    });
    expect(result.current[0]).toBe("entry");
    act(() => {
      store.save({ accessToken: "access-2", refreshToken: "refresh-2", accountId: "u2" });
    });
    expect(result.current[0]).toBe("sliders");
    act(() => {
      store.save({ accessToken: "access-1", refreshToken: "refresh-1", accountId: "u1" });
    });
    expect(result.current[0]).toBe("entry");
  });

  it("reads the pad and keeps nothing with nobody signed in", () => {
    const { result } = hookAs(createTokenStore());
    act(() => {
      result.current[1]("entry");
    });
    expect(result.current[0]).toBe("pad");
    expect(Object.keys({ ...window.localStorage })).toEqual([]);
  });

  it("shows the old device-wide slot to no one, and drops it", () => {
    window.localStorage.setItem("cogra.stanceInputMode", "entry");
    const { result } = hookAs(signedIn("u1"));
    expect(result.current[0]).toBe("pad");
    expect(window.localStorage.getItem("cogra.stanceInputMode")).toBeNull();
  });

  it("goes with the account's other device material when it is forgotten", () => {
    writeStanceInputMode("u1", "entry");
    writeStanceInputMode("u2", "sliders");
    forgetStanceInputMode("u1");
    expect(readStanceInputMode("u1")).toBe("pad");
    expect(readStanceInputMode("u2")).toBe("sliders");
  });
});
