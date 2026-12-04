import { describe, expect, it } from "vitest";

import { failed, success } from "@/lib/api/outcome";
import { readingOf } from "./settling-hold";

// What the edit's own read says a refusal at its id was (EditCompose.md:157-161,
// CommentEdit.md:165-169).
describe("readingOf", () => {
  const removal = { __typename: "Removal" as const, at: "2026-12-01T10:00:00Z", by: "AUTHOR" as const };

  it("holds an unlanded, whole node", () => {
    expect(readingOf(success({ landed: false, removed: false, removal: null }))).toBe("settling");
  });

  it("reads a node removed while the edit stood open as removed, landed or not", () => {
    expect(readingOf(success({ landed: true, removed: true, removal }))).toBe("removed");
    expect(readingOf(success({ landed: false, removed: true, removal }))).toBe("removed");
  });

  it("reads a landed whole node, or none, as the refusal's other meaning", () => {
    expect(readingOf(success({ landed: true, removed: false, removal: null }))).toBe("other");
    expect(readingOf(success(null))).toBe("other");
  });

  it("says nothing when the read got no answer", () => {
    expect(readingOf(failed(new Error("net")))).toBe("unread");
  });
});
