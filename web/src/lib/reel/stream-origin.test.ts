import { describe, expect, it } from "vitest";

import { streamFrom, threadHostOrigin } from "./stream-origin";

describe("threadHostOrigin", () => {
  it("keeps the origin of a list or a post's page", () => {
    expect(threadHostOrigin("saved", "p1")).toBe("saved");
    expect(threadHostOrigin("tag:coast/search", "p1")).toBe("tag:coast/search");
    expect(threadHostOrigin(null, "p1")).toBeNull();
  });

  // A clip's page returns as the stream holding that one clip: its way back is
  // the list the stream narrowed, never the same clip again.
  it("names the list under the clip's own stream", () => {
    expect(threadHostOrigin(streamFrom("p1", "saved"), "p1")).toBe("saved");
    expect(threadHostOrigin(streamFrom("p1", "tag:coast/search"), "p1")).toBe("tag:coast/search");
    expect(threadHostOrigin(streamFrom("p1"), "p1")).toBeNull();
  });

  it("keeps the stream where it stood at another clip", () => {
    expect(threadHostOrigin(streamFrom("p2", "saved"), "p1")).toBe("stream:p2/saved");
  });
});
