// The did-not-land cards, every family's (ComposeExpired.md:3, :13, :17, :23;
// DidntSign.md:31, :67), kept in the rows' custody tier: the compose draft's
// IndexedDB store (`draft-custody.ts`). A post's and a profile change's card
// stand in one slot each, the newest arrival kept.

import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";

import { readDraftCustody, removeDraftCustody, restoreDraftCustody } from "@/lib/compose/draft-custody";
import { eraseEverything } from "@/lib/settings/erase-everything";

import {
  DIDNT_LAND_PREFIX,
  didntLandRange,
  dismissExpiredCard,
  expiredCardsOf,
  forgetExpiredCards,
  keepExpiredCards,
  raiseExpiredCard,
  readExpiredCards,
  resetExpiredCardsForTests,
  useExpiredCards,
} from "./expired-cards";

// One custody per test, handed to the store and to draft-custody alike.
let custody: IDBFactory;
beforeEach(() => {
  custody = new IDBFactory();
  resetExpiredCardsForTests(() => custody);
});

/** The store holds `count` cards of the account, once its writes land. */
async function written(account: string, count: number) {
  await waitFor(async () => expect(await readExpiredCards(account)).toHaveLength(count));
}

describe("the expired rows' cards", () => {
  it("compose_expired_md_17_an_expired_row_of_another_family_turns_into_its_card", async () => {
    const { result } = renderHook(() => useExpiredCards("acct-1"));
    act(() =>
      keepExpiredCards("acct-1", [
        { kind: "comment", name: "The long way home", at: 10 },
        { kind: "vouch", name: "@rafa", at: 20 },
      ]),
    );
    expect(result.current.map((card) => [card.kind, card.name, card.at])).toEqual([
      ["comment", "The long way home", 10],
      ["vouch", "@rafa", 20],
    ]);
    await written("acct-1", 2);
  });

  it("signing_after_close_md_41_a_post_and_a_profile_change_row_turn_into_their_cards", async () => {
    keepExpiredCards("acct-1", [
      { kind: "post", name: "A", at: 1 },
      { kind: "profileChange", name: "B", at: 2 },
    ]);
    const expected = [
      { id: "post", kind: "post", name: "A", at: 1 },
      { id: "profileChange", kind: "profileChange", name: "B", at: 2 },
    ];
    expect(expiredCardsOf("acct-1")).toEqual(expected);
    await written("acct-1", 2);
    expect(await readExpiredCards("acct-1")).toEqual(expected);
  });
});

// One slot each for a post's and a profile change's card: the newest arrival
// takes the older one's place, whoever raises it (the phone app's rule).
describe("the one-slot cards", () => {
  it.each(["post", "profileChange"] as const)("a newer %s card takes the slot, an older one never does", async (kind) => {
    await raiseExpiredCard("acct-1", kind, 10);
    await raiseExpiredCard("acct-1", kind, 30);
    await raiseExpiredCard("acct-1", kind, 20);
    expect(expiredCardsOf("acct-1").map((card) => [card.kind, card.at])).toEqual([[kind, 30]]);
    expect((await readExpiredCards("acct-1")).map((card) => [card.kind, card.at])).toEqual([[kind, 30]]);
    // Read afresh, as a reload reads it.
    resetExpiredCardsForTests();
    const { result } = renderHook(() => useExpiredCards("acct-1"));
    await waitFor(() => expect(result.current.map((card) => card.at)).toEqual([30]));
  });

  it("a slot held by the store before this load keeps its newer card against an older raise", async () => {
    await raiseExpiredCard("acct-1", "profileChange", 50);
    // A reload: nothing held in memory, the store holds the newer card.
    resetExpiredCardsForTests();
    await raiseExpiredCard("acct-1", "profileChange", 5);
    expect((await readExpiredCards("acct-1")).map((card) => card.at)).toEqual([50]);
    const { result } = renderHook(() => useExpiredCards("acct-1"));
    await waitFor(() => expect(result.current.map((card) => card.at)).toEqual([50]));
  });

  it("the two slots and the other families' cards stand side by side; Dismiss empties a slot", async () => {
    await raiseExpiredCard("acct-1", "post", 1);
    await raiseExpiredCard("acct-1", "profileChange", 2);
    keepExpiredCards("acct-1", [{ kind: "vouch", name: "@rafa", at: 3 }]);
    await written("acct-1", 3);
    act(() => dismissExpiredCard("acct-1", "post"));
    await written("acct-1", 2);
    expect(expiredCardsOf("acct-1").map((card) => card.kind).sort()).toEqual(["profileChange", "vouch"]);
  });

  it("a raise that the store refuses rejects, so its source keeps the card", async () => {
    resetExpiredCardsForTests(() => {
      throw new Error("no IndexedDB");
    });
    await expect(raiseExpiredCard("acct-1", "post", 1)).rejects.toThrow();
    // A rejection, never a throw past the caller's `.catch`.
    let read: Promise<unknown> = Promise.resolve();
    expect(() => {
      read = readExpiredCards("acct-1");
    }).not.toThrow();
    await expect(read).rejects.toThrow();
  });

  it("an account's slot is its own", async () => {
    await raiseExpiredCard("acct-1", "post", 1);
    await raiseExpiredCard("acct-2", "post", 9);
    expect((await readExpiredCards("acct-1")).map((card) => card.at)).toEqual([1]);
    expect((await readExpiredCards("acct-2")).map((card) => card.at)).toEqual([9]);
  });

  it("a card stands through a reload until its Dismiss (ComposeExpired.md:11), the account's own", async () => {
    keepExpiredCards("acct-1", [{ kind: "edit", name: "Salt maps", at: 5 }]);
    await written("acct-1", 1);
    // A reload: nothing held in memory, the store read again.
    resetExpiredCardsForTests();
    const { result } = renderHook(() => useExpiredCards("acct-1"));
    await waitFor(() => expect(result.current).toHaveLength(1));
    expect(renderHook(() => useExpiredCards("acct-2")).result.current).toEqual([]);
    act(() => dismissExpiredCard("acct-1", result.current[0].id));
    expect(result.current).toEqual([]);
    await written("acct-1", 0);
  });

  it("a guest holds none", () => {
    keepExpiredCards("acct-1", [{ kind: "edit", name: "Salt maps", at: 5 }]);
    expect(renderHook(() => useExpiredCards(null)).result.current).toEqual([]);
  });

  it("a don't-remember sign-out removes the account's cards and no other account's", async () => {
    keepExpiredCards("acct-1", [{ kind: "edit", name: "Salt maps", at: 5 }]);
    keepExpiredCards("acct-2", [{ kind: "vouch", name: "@rafa", at: 6 }]);
    await written("acct-1", 1);
    await written("acct-2", 1);
    await forgetExpiredCards("acct-1");
    expect(await readExpiredCards("acct-1")).toEqual([]);
    expect(await readExpiredCards("acct-2")).toHaveLength(1);
  });
});

// DidntSign.md:67 ("sealed with the key under Sign out, keep them locked"),
// the rows' rule, the nearest drawn one for the cards: the device lock reads
// the custody out, seals it and removes the plaintext; the unlock puts it back.
describe("the cards ride the draft's custody", () => {
  it("draft-custody's range is the store's own", () => {
    const range = didntLandRange("acct-1");
    expect(range.includes(`${DIDNT_LAND_PREFIX}acct-1:x`)).toBe(true);
    expect(range.includes(`${DIDNT_LAND_PREFIX}acct-10:x`)).toBe(false);
  });

  it("keep_them_locked_takes_the_cards_unreadable_and_the_return_stands_them_again", async () => {
    keepExpiredCards("acct-1", [{ kind: "edit", name: "Salt maps", at: 5 }]);
    keepExpiredCards("acct-2", [{ kind: "vouch", name: "@rafa", at: 6 }]);
    await written("acct-1", 1);
    await written("acct-2", 1);
    // The lock reads the account's custody (cards included) and removes the plaintext.
    const sealed = await readDraftCustody(custody, "acct-1");
    expect(sealed.some((row) => row.key.startsWith(`${DIDNT_LAND_PREFIX}acct-1:`))).toBe(true);
    await removeDraftCustody(custody, "acct-1");
    resetExpiredCardsForTests();
    expect(await readExpiredCards("acct-1")).toEqual([]);
    // Another account's cards are untouched.
    expect(await readExpiredCards("acct-2")).toHaveLength(1);
    // The account's return unlocks and puts them back: the card stands again.
    await restoreDraftCustody(custody, "acct-1", sealed);
    const { result } = renderHook(() => useExpiredCards("acct-1"));
    await waitFor(() => expect(result.current.map((card) => card.name)).toEqual(["Salt maps"]));
  });

  it("signoutconfirm_md_19_the_post_and_profile_cards_are_sealed_with_the_rows_and_stand_again", async () => {
    await raiseExpiredCard("acct-1", "post", 7);
    await raiseExpiredCard("acct-1", "profileChange", 8);
    const sealed = await readDraftCustody(custody, "acct-1");
    expect(sealed.map((row) => row.key).sort()).toEqual([
      `${DIDNT_LAND_PREFIX}acct-1:post`,
      `${DIDNT_LAND_PREFIX}acct-1:profileChange`,
    ]);
    await removeDraftCustody(custody, "acct-1");
    resetExpiredCardsForTests();
    expect(await readExpiredCards("acct-1")).toEqual([]);
    await restoreDraftCustody(custody, "acct-1", sealed);
    const { result } = renderHook(() => useExpiredCards("acct-1"));
    await waitFor(() =>
      expect(result.current.map((card) => [card.kind, card.at]).sort()).toEqual([
        ["post", 7],
        ["profileChange", 8],
      ]),
    );
  });

  it("a card kept in localStorage by this store's first build moves into the custody once", async () => {
    localStorage.setItem("cogra.didntLand.acct-1", JSON.stringify([{ id: "v1", kind: "vouch", name: "@rafa", at: 3 }]));
    const { result } = renderHook(() => useExpiredCards("acct-1"));
    await waitFor(() => expect(result.current.map((card) => card.id)).toEqual(["v1"]));
    expect(localStorage.getItem("cogra.didntLand.acct-1")).toBeNull();
    expect(await readExpiredCards("acct-1")).toHaveLength(1);
  });
});

// EraseConfirm.md:21 (the cards with the rows, jakob 2026-12-17): `Erase
// everything` erases the did-not-land cards for good with the rest of the
// device's material; nothing of them stands at the next sign-in.
describe("the cards on the erase", () => {
  it("erase_confirm_md_21_erase_everything_takes_the_cards_for_good", async () => {
    keepExpiredCards("acct-1", [{ kind: "vouch", name: "@rafa", at: 1 }]);
    await written("acct-1", 1);
    await eraseEverything({ idb: custody });
    // The in-memory copy goes at the account change the erase's sign-out makes.
    resetExpiredCardsForTests(() => custody);
    expect(await readExpiredCards("acct-1")).toEqual([]);
    expect(await readDraftCustody(custody, "acct-1")).toEqual([]);
  });
});

// The rest of a part-landed press can be found expired in two tabs, each with
// its own word to say of it: one act, one card (ComposeExpired.md:13).
it("a card named for its write stands once, however often it is raised", async () => {
  const card = { kind: "tag" as const, name: "#saltmaps", write: "w-tag" };
  keepExpiredCards("acct-1", [{ ...card, at: 1 }]);
  await written("acct-1", 1);
  // Another tab, with nothing in memory.
  resetExpiredCardsForTests(() => custody);
  keepExpiredCards("acct-1", [{ ...card, at: 2 }, { ...card, write: "w-other", at: 2 }]);
  await written("acct-1", 2);
});
