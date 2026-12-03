import { describe, expect, it, vi } from "vitest";

import type { StagedFate } from "@/lib/compose/sealed-draft";
import { safeStorage } from "@/lib/safe-storage";
import { createProfileChangeFates } from "./profile-change-fate";

function accounts(initial: string | null) {
  let active = initial;
  const listeners = new Set<() => void>();
  return {
    activeAccountId: () => active,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    switchTo(next: string | null) {
      active = next;
      listeners.forEach((listener) => listener());
    },
  };
}

function fresh(active: string | null = "acct-1") {
  const storage = safeStorage("session");
  storage.clear();
  const who = accounts(active);
  return { fates: createProfileChangeFates({ storage, accounts: who }), storage, who };
}

const answering = (by: Record<string, StagedFate>) => async (id: string) => by[id] ?? "unknown";

describe("profileChangeFates", () => {
  it("raises the notice when a taken change's write expired, and Dismiss drops it", async () => {
    const { fates } = fresh();
    fates.watch("acct-1", ["w-1"]);
    expect(fates.expired()).toBe(false);

    await fates.settle(answering({ "w-1": "expired" }));
    expect(fates.expired()).toBe(true);

    fates.dismiss();
    expect(fates.expired()).toBe(false);
    // Decided once: a second settle asks nothing and raises nothing.
    const fate = vi.fn(answering({ "w-1": "expired" }));
    await fates.settle(fate);
    expect(fate).not.toHaveBeenCalled();
    expect(fates.expired()).toBe(false);
  });

  it("drops a landed change without a notice and keeps one still relaying", async () => {
    const { fates, storage } = fresh();
    fates.watch("acct-1", ["w-1"]);
    fates.watch("acct-1", ["w-2"]);

    await fates.settle(answering({ "w-1": "landed", "w-2": "alive" }));
    expect(fates.expired()).toBe(false);
    expect(JSON.parse(storage.getItem("cogra.profileChangeFate.acct-1") ?? "{}").watching).toEqual([["w-2"]]);

    await fates.settle(answering({ "w-2": "landed" }));
    expect(storage.getItem("cogra.profileChangeFate.acct-1")).toBeNull();
  });

  it("decides nothing on a read that did not answer", async () => {
    const { fates } = fresh();
    fates.watch("acct-1", ["w-1"]);
    await fates.settle(answering({}));
    expect(fates.expired()).toBe(false);
    await fates.settle(answering({ "w-1": "expired" }));
    expect(fates.expired()).toBe(true);
  });

  it("keeps a change taken while the reads were out", async () => {
    const { fates, storage } = fresh();
    fates.watch("acct-1", ["w-1"]);
    await fates.settle(async (id) => {
      fates.watch("acct-1", ["w-late"]);
      return id === "w-1" ? "expired" : "unknown";
    });
    expect(fates.expired()).toBe(true);
    expect(JSON.parse(storage.getItem("cogra.profileChangeFate.acct-1") ?? "{}").watching).toEqual([["w-late"]]);
  });

  it("stands only under the signing account, and goes with its forget", async () => {
    const { fates, who } = fresh();
    fates.watch("acct-1", ["w-1"]);
    await fates.settle(answering({ "w-1": "expired" }));
    const listener = vi.fn();
    fates.subscribe(listener);

    who.switchTo("acct-2");
    expect(fates.expired()).toBe(false);
    // Another account's feed asks nothing of acct-1's writes.
    fates.watch("acct-1", ["w-9"]);
    const fate = vi.fn(answering({ "w-9": "expired" }));
    await fates.settle(fate);
    expect(fate).not.toHaveBeenCalled();

    who.switchTo("acct-1");
    expect(fates.expired()).toBe(true);
    fates.forget("acct-1");
    expect(fates.expired()).toBe(false);
    expect(listener).toHaveBeenCalled();
  });

  it("reads a shape it does not know as nothing waiting", () => {
    const { fates, storage } = fresh();
    storage.setItem("cogra.profileChangeFate.acct-1", "{not json");
    expect(fates.expired()).toBe(false);
    storage.setItem("cogra.profileChangeFate.acct-1", JSON.stringify({ watching: [[1]], expired: "yes" }));
    expect(fates.expired()).toBe(false);
  });
});
