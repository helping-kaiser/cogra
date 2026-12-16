// The did-not-land cards of the families that are neither a post nor a profile
// change (ComposeExpired.md:13, :17; DidntSign.md:31, :67).

import { act, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { dismissExpiredCard, keepExpiredCards, resetExpiredCardsForTests, useExpiredCards } from "./expired-cards";

afterEach(() => {
  localStorage.clear();
  resetExpiredCardsForTests();
});

describe("the expired rows' cards", () => {
  it("compose_expired_md_17_an_expired_row_of_another_family_turns_into_its_card", () => {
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
  });

  it("the post's and the profile change's rows keep their own cards, never one here", () => {
    keepExpiredCards("acct-1", [
      { kind: "post", name: "A", at: 1 },
      { kind: "profileChange", name: "B", at: 2 },
    ]);
    const { result } = renderHook(() => useExpiredCards("acct-1"));
    expect(result.current).toEqual([]);
  });

  it("a card stands through a reload until its Dismiss (ComposeExpired.md:11), the account's own", () => {
    keepExpiredCards("acct-1", [{ kind: "edit", name: "Salt maps", at: 5 }]);
    resetExpiredCardsForTests();
    const { result } = renderHook(() => useExpiredCards("acct-1"));
    expect(result.current).toHaveLength(1);
    expect(renderHook(() => useExpiredCards("acct-2")).result.current).toEqual([]);
    act(() => dismissExpiredCard("acct-1", result.current[0].id));
    expect(result.current).toEqual([]);
  });

  it("a guest holds none", () => {
    keepExpiredCards("acct-1", [{ kind: "edit", name: "Salt maps", at: 5 }]);
    expect(renderHook(() => useExpiredCards(null)).result.current).toEqual([]);
  });
});
