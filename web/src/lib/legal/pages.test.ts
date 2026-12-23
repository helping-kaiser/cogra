import { describe, expect, it } from "vitest";

import { joinTripOf, legalHref, openerOf } from "./pages";

const INVITE = "0198c9a2-1f6b-7c31-9d70-3a4f5b6c7d8e";
const FROM_FORM = `from=join&invite=${INVITE}&door=1`;
const FORM = `/join/${INVITE}?from=door`;
const queryOf = (href: string) => href.split("?")[1] ?? "";
const trip = (query: string) => joinTripOf(new URLSearchParams(query));

describe("the trip that began at the join form", () => {
  // Join.md:145
  it("is known on every legal page it leads through, and its address stops growing", () => {
    expect(trip(FROM_FORM)).toBe(FORM);
    const lengths: number[] = [];
    let query = FROM_FORM;
    for (const [page, opener] of [
      ["privacy", "terms"],
      ["terms", "privacy"],
      ["privacy", "terms"],
      ["terms", "privacy"],
    ] as const) {
      query = queryOf(legalHref(page, opener, query));
      expect(trip(query)).toBe(FORM);
      lengths.push(query.length);
    }
    expect(lengths.slice(2)).toEqual(lengths.slice(0, 2));
  });

  it("returns by address to its opener, which still names the form", () => {
    const first = queryOf(legalHref("privacy", "terms", FROM_FORM));
    const second = queryOf(legalHref("imprint", "privacy", first));
    expect(openerOf(new URLSearchParams(second))).toEqual({ page: "privacy", href: `/privacy?${FROM_FORM}` });
  });

  it.each([
    ["no door", ""],
    ["settings", "from=settings"],
    ["another legal page", "from=privacy"],
    ["a legal page opened from settings", "from=privacy&opener=from%3Dsettings"],
    ["a form with no invite that reads as one", `from=privacy&opener=${encodeURIComponent("from=join&invite=//example.org")}`],
  ])("is none from %s, nor on the page opened from there", (_, query) => {
    expect(trip(query)).toBeNull();
    expect(trip(queryOf(legalHref("terms", "imprint", query)))).toBeNull();
  });

  it("hands on nothing of an opener that was itself opened from a legal page elsewhere", () => {
    expect(legalHref("terms", "privacy", "from=imprint&opener=from%3Dsettings")).toBe("/terms?from=privacy");
  });
});
