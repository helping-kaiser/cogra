import { describe, expect, it, vi } from "vitest";

import type { StagedFate } from "@/lib/compose/sealed-draft";
import { safeStorage } from "@/lib/safe-storage";
import { createProfileChangeFates } from "./profile-change-fate";

function accounts(initial: string | null) {
  let active = initial;
  return {
    activeAccountId: () => active,
    switchTo(next: string | null) {
      active = next;
    },
  };
}

/** The cards' store as the fates see it: one slot per account, the newest arrival kept. */
function cardSlot() {
  const slots = new Map<string, number>();
  const raiseCard = vi.fn(async (account: string, at: number) => {
    const held = slots.get(account);
    if (held === undefined || held <= at) slots.set(account, at);
  });
  return { slots, raiseCard };
}

function fresh(active: string | null = "acct-1", start = 1_000) {
  const storage = safeStorage("session");
  storage.clear();
  const who = accounts(active);
  const cards = cardSlot();
  let time = start;
  const fates = createProfileChangeFates({ storage, accounts: who, now: () => time, raiseCard: cards.raiseCard });
  return { fates, storage, who, cards, tick: (to: number) => (time = to) };
}

const answering = (by: Record<string, StagedFate>) => async (id: string) => by[id] ?? "unknown";
const kept = (storage: ReturnType<typeof safeStorage>, account = "acct-1") =>
  JSON.parse(storage.getItem(`cogra.profileChangeFate.${account}`) ?? "{}") as Record<string, unknown>;

describe("profileChangeFates", () => {
  it("raises the card when a taken change's write expired, once", async () => {
    const { fates, cards } = fresh();
    fates.watch("acct-1", ["w-1"]);
    await fates.settle(answering({ "w-1": "expired" }));
    expect(cards.slots.get("acct-1")).toBe(1_000);
    // Decided once: a second settle asks nothing and raises nothing.
    const fate = vi.fn(answering({ "w-1": "expired" }));
    await fates.settle(fate);
    expect(fate).not.toHaveBeenCalled();
    expect(cards.raiseCard).toHaveBeenCalledTimes(1);
  });

  it("drops a landed change without a card and keeps one still relaying", async () => {
    const { fates, storage, cards } = fresh();
    fates.watch("acct-1", ["w-1"]);
    fates.watch("acct-1", ["w-2"]);

    await fates.settle(answering({ "w-1": "landed", "w-2": "alive" }));
    expect(cards.raiseCard).not.toHaveBeenCalled();
    expect(kept(storage).watching).toEqual([["w-2"]]);

    await fates.settle(answering({ "w-2": "landed" }));
    expect(storage.getItem("cogra.profileChangeFate.acct-1")).toBeNull();
  });

  it("decides nothing on a read that did not answer", async () => {
    const { fates, cards } = fresh();
    fates.watch("acct-1", ["w-1"]);
    await fates.settle(answering({}));
    expect(cards.raiseCard).not.toHaveBeenCalled();
    await fates.settle(answering({ "w-1": "expired" }));
    expect(cards.raiseCard).toHaveBeenCalledTimes(1);
  });

  it("keeps a change taken while the reads were out", async () => {
    const { fates, storage, cards } = fresh();
    fates.watch("acct-1", ["w-1"]);
    await fates.settle(async (id) => {
      fates.watch("acct-1", ["w-late"]);
      return id === "w-1" ? "expired" : "unknown";
    });
    expect(cards.raiseCard).toHaveBeenCalledWith("acct-1", 1_000);
    expect(kept(storage).watching).toEqual([["w-late"]]);
  });

  it("asks only for the active account's writes, and the watch goes with its forget", async () => {
    const { fates, storage, who, cards } = fresh();
    fates.watch("acct-1", ["w-9"]);
    who.switchTo("acct-2");
    // Another account's feed asks nothing of acct-1's writes.
    const fate = vi.fn(answering({ "w-9": "expired" }));
    await fates.settle(fate);
    expect(fate).not.toHaveBeenCalled();
    expect(cards.raiseCard).not.toHaveBeenCalled();
    fates.forget("acct-1");
    expect(storage.getItem("cogra.profileChangeFate.acct-1")).toBeNull();
  });

  it("reads a shape it does not know as nothing waiting", async () => {
    const { fates, storage, cards } = fresh();
    storage.setItem("cogra.profileChangeFate.acct-1", "{not json");
    await fates.migrate("acct-1");
    storage.setItem("cogra.profileChangeFate.acct-1", JSON.stringify({ watching: [[1]], expired: "yes" }));
    await fates.migrate("acct-1");
    const fate = vi.fn(answering({}));
    await fates.settle(fate);
    expect(fate).not.toHaveBeenCalled();
    expect(cards.raiseCard).not.toHaveBeenCalled();
  });
});

// ComposeExpired.md:19 (question 13) and ProfileEditSeal.md:87 (question 14): the
// card arrives when it is raised, so the did-not-land cards stand newest
// first; a newer change's card takes the older one's slot (one slot, the
// phone app's rule).
describe("the card's arrival", () => {
  it("a change expired before its signing is taken raises the card now; a later one takes its slot", () => {
    const { fates, tick, cards } = fresh("acct-1", 1_000);
    fates.raise("acct-1");
    expect(cards.raiseCard).toHaveBeenLastCalledWith("acct-1", 1_000);
    tick(2_000);
    fates.raise("acct-1");
    expect(cards.raiseCard).toHaveBeenLastCalledWith("acct-1", 2_000);
    expect(cards.slots.get("acct-1")).toBe(2_000);
  });

  it("an expiry found by settle arrives when it is found", async () => {
    const { fates, tick, cards } = fresh("acct-1", 5_000);
    fates.watch("acct-1", ["w-1"]);
    tick(7_000);
    await fates.settle(answering({ "w-1": "expired" }));
    expect(cards.raiseCard).toHaveBeenCalledWith("acct-1", 7_000);
  });
});

// A card an earlier build kept beside the watch moves into the cards' store
// once: written there first, dropped here only after (never lost).
describe("the card an earlier build kept here", () => {
  it("moves with its arrival, and the watch stays", async () => {
    const { fates, storage, cards } = fresh();
    storage.setItem("cogra.profileChangeFate.acct-1", JSON.stringify({ watching: [["w-1"]], expiredAt: 2_000 }));
    await fates.migrate("acct-1");
    expect(cards.slots.get("acct-1")).toBe(2_000);
    expect(kept(storage)).toEqual({ watching: [["w-1"]] });
    // Moved once: a second run raises nothing.
    await fates.migrate("acct-1");
    expect(cards.raiseCard).toHaveBeenCalledTimes(1);
  });

  it("one with no time stands as the oldest; with no watch the key goes", async () => {
    const { fates, storage, cards } = fresh();
    storage.setItem("cogra.profileChangeFate.acct-1", JSON.stringify({ watching: [], expired: true }));
    await fates.migrate("acct-1");
    expect(cards.slots.get("acct-1")).toBe(0);
    expect(storage.getItem("cogra.profileChangeFate.acct-1")).toBeNull();
  });

  it("stays where it is when the store does not take it, to move on the next run", async () => {
    const { fates, storage, cards } = fresh();
    storage.setItem("cogra.profileChangeFate.acct-1", JSON.stringify({ watching: [], expiredAt: 3_000 }));
    cards.raiseCard.mockRejectedValueOnce(new Error("blocked"));
    await expect(fates.migrate("acct-1")).rejects.toThrow("blocked");
    expect(kept(storage).expiredAt).toBe(3_000);
    await fates.migrate("acct-1");
    expect(cards.slots.get("acct-1")).toBe(3_000);
    expect(storage.getItem("cogra.profileChangeFate.acct-1")).toBeNull();
  });

  it("a watch written before the move carries the card along untouched", async () => {
    const { fates, storage } = fresh();
    storage.setItem("cogra.profileChangeFate.acct-1", JSON.stringify({ watching: [], expiredAt: 4_000 }));
    fates.watch("acct-1", ["w-2"]);
    expect(kept(storage)).toEqual({ watching: [["w-2"]], expiredAt: 4_000 });
  });

  it("never takes a newer card's slot", async () => {
    const { fates, storage, cards } = fresh("acct-1", 9_000);
    fates.raise("acct-1");
    storage.setItem("cogra.profileChangeFate.acct-1", JSON.stringify({ watching: [], expiredAt: 2_000 }));
    await fates.migrate("acct-1");
    expect(cards.slots.get("acct-1")).toBe(9_000);
  });
});
