import { describe, expect, it } from "vitest";

import {
  citationLanding,
  DEFAULT_RELEVANCE,
  DEFAULT_SUPPORT,
  newReferenceDraft,
  referenceActs,
  referenceChanges,
  type ReferenceDraft,
} from "./draft";

const postTarget = { kind: "Post" as const, label: "@ada: a post", href: "/posts/p1" };
const userTarget = { kind: "User" as const, label: "@ada", href: "/u/ada" };

function draft(
  targetId: string,
  relevance = DEFAULT_RELEVANCE,
  support = DEFAULT_SUPPORT,
  withdrawalCost = 1,
) {
  return {
    ...newReferenceDraft(targetId, postTarget),
    relevance,
    support,
    withdrawalCost,
  };
}

describe("newReferenceDraft", () => {
  it("opens on the server's own defaults, so an untouched pair commits the omission", () => {
    const reference = newReferenceDraft("t1", userTarget);
    expect(reference.relevance).toBe(0.1);
    expect(reference.support).toBe(0.1);
    expect(reference.targetId).toBe("t1");
    expect(reference.target).toEqual(userTarget);
  });

  it("defaults strictly positive on both axes, so a default mention vouches", () => {
    const mention = newReferenceDraft("t1", userTarget);
    expect(mention.relevance).toBeGreaterThan(0);
    expect(mention.support).toBeGreaterThan(0);
  });
});

describe("referenceChanges", () => {
  it("stages nothing for an untouched section", () => {
    const loaded: readonly ReferenceDraft[] = [draft("a"), draft("b")];
    expect(referenceChanges(loaded, loaded)).toEqual([]);
  });

  it("stages a declaration for a reference the author added", () => {
    const changes = referenceChanges([], [draft("a")]);
    expect(changes).toHaveLength(1);
    expect(changes[0]).toMatchObject({ kind: "reference" });
  });

  // RefPairEdit.md:25-27: a citation's records net, so a revision is the one
  // record it adds and never the pair the citation reads afterwards.
  it("stages a standing citation's revision as the record it adds", () => {
    const revised = { ...draft("a", 0.3, 0.1), added: { pDirected: 0.2, pInterest: 0 } };
    const changes = referenceChanges([draft("a")], [revised]);
    expect(changes).toHaveLength(1);
    expect(changes[0]).toMatchObject({
      kind: "reference",
      reference: { targetId: "a", relevance: 0.2, support: 0 },
    });
    expect(referenceActs(changes)).toBe(1);
  });

  it("stages nothing for a pick that never moved off the origin", () => {
    const untouched = { ...draft("a"), added: { pDirected: 0, pInterest: 0 } };
    expect(referenceChanges([draft("a")], [untouched])).toEqual([]);
  });

  // ReferencePicker.md:21: the withdrawal is unstaged and never a second
  // record is staged, whatever pair the target stands at.
  it("stages nothing for a withdrawn citation picked again", () => {
    const standing = draft("a", 0.4, -0.2);
    expect(referenceChanges([standing], [newReferenceDraft("a", postTarget)])).toEqual([]);
  });

  it("stages a withdrawal for a reference the author took off", () => {
    const changes = referenceChanges([draft("a")], []);
    expect(changes).toEqual([
      { kind: "withdraw", reference: draft("a") },
    ]);
  });

  it("keys on the target id, not on position", () => {
    const changes = referenceChanges([draft("a"), draft("b")], [draft("b"), draft("a")]);
    expect(changes).toEqual([]);
  });
});

describe("referenceActs", () => {
  it("counts one act per declaration", () => {
    expect(referenceActs(referenceChanges([], [draft("a"), draft("b")]))).toBe(2);
  });

  it("counts a withdrawal's own batch beside the declarations", () => {
    const changes = referenceChanges([draft("a")], [draft("b")]);
    expect(referenceActs(changes)).toBe(2);
  });

  it("counts the served cost of a withdrawal, not one act per removal", () => {
    const heavy = draft("a", 1, 1, 3);
    expect(referenceActs(referenceChanges([heavy], []))).toBe(3);
  });

  it("counts a heavy withdrawal alongside a fresh declaration", () => {
    const changes = referenceChanges([draft("a", 1, 1, 4)], [draft("b")]);
    expect(referenceActs(changes)).toBe(5);
  });

  it("counts nothing for an untouched section", () => {
    expect(referenceActs([])).toBe(0);
  });
});

// The server's own order (crates/common/src/l1/fold.rs `project`): the exact
// decimal sum first, then the clip. Every expectation is worked out by hand.
describe("citationLanding", () => {
  const standing = (rawRelevance: number, rawSupport: number) => ({ rawRelevance, rawSupport });

  it.each([
    // 0.10 + 0.20 = 0.30 exactly, where the doubles sum to 0.30000000000000004.
    ["adds the pick to what stands", [0.1, 0.1], [0.2, 0.1], [0.3, 0.2]],
    // 0.90 + 0.50 = 1.40, clipped to 1.
    ["clips past the top", [0.9, 0.1], [0.5, 0], [1, 0.1]],
    // -0.90 - 0.50 = -1.40, clipped to -1.
    ["clips past the bottom", [0.1, -0.9], [0, -0.5], [0.1, -1]],
    // 1.40 - 0.50 = 0.90: off the raw sum, never off the +1.00 it reads as.
    ["starts from the raw sum", [1.4, 0.1], [-0.5, 0], [0.9, 0.1]],
    // 2.60 - 1.00 = 1.60, still clipped to 1.
    ["may not move a citation far past the clip", [2.6, 0.1], [-1, 0], [1, 0.1]],
  ] as const)("%s", (_, raw, pick, landing) => {
    expect(
      citationLanding(standing(raw[0], raw[1]), { pDirected: pick[0], pInterest: pick[1] }),
    ).toMatchObject({
      landing: { pDirected: landing[0], pInterest: landing[1] },
      inert: false,
      severed: false,
    });
  });

  it("says when the pick takes the citation to nothing, and when one number ends at zero", () => {
    // 0.10 - 0.10 = 0 on both; 0.30 - 0.30 = 0 on one.
    expect(citationLanding(standing(0.1, 0.1), { pDirected: -0.1, pInterest: -0.1 })).toMatchObject({
      landing: { pDirected: 0, pInterest: 0 },
      severed: true,
    });
    expect(citationLanding(standing(0.3, 0.1), { pDirected: -0.3, pInterest: 0 })).toMatchObject({
      landing: { pDirected: 0, pInterest: 0.1 },
      inert: true,
      severed: false,
    });
  });
});
