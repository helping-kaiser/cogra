// The door's address both ways (`stream-door.ts`): what a door to the post
// asked reaches the stream whole, and comes back whole to the post's page for
// a post that is no stream clip.

import { describe, expect, it } from "vitest";

import { doorOf, openingOf, postDoorHref, streamDoorHref, type PostDoor } from "./stream-door";

const door = (over: Partial<PostDoor> = {}): PostDoor => ({
  from: null,
  comment: null,
  reply: false,
  editing: null,
  published: false,
  edited: false,
  ...over,
});

function paramsOf(href: string): { [key: string]: string } {
  return Object.fromEntries(new URL(href, "http://x").searchParams);
}

describe("the stream's door address", () => {
  it("carries where the door stood and every ask, marked as a door's", () => {
    const asked = door({ from: "stream:p2/u:ada/search", comment: "c1", reply: true });
    const href = streamDoorHref("p1", asked);
    expect(href.startsWith("/reel/p1?door=1&")).toBe(true);
    expect(doorOf(paramsOf(href))).toEqual(asked);
  });

  it("carries the two landings (Reel.md:13, :15)", () => {
    expect(doorOf(paramsOf(streamDoorHref("p1", door({ published: true }))))?.published).toBe(true);
    expect(doorOf(paramsOf(streamDoorHref("p1", door({ edited: true }))))?.edited).toBe(true);
    expect(openingOf(door({ published: true })).landing).toBe("published");
    expect(openingOf(door({ edited: true })).landing).toBe("edited");
    expect(openingOf(door()).landing).toBeNull();
  });

  it("a plain stream address is no door — a return into the held stream", () => {
    expect(doorOf({})).toBeNull();
    expect(doorOf({ from: "saved" })).toBeNull();
  });

  it("hands the same asks back to the post's page, without the door's mark", () => {
    expect(postDoorHref("w1", door({ from: "notifications", comment: "c1" }))).toBe(
      "/posts/w1?from=notifications&comment=c1",
    );
    expect(postDoorHref("w1", door())).toBe("/posts/w1");
  });
});

// G5c: a comment edit's return rides the door to the stream for a clip.
describe("a comment edit's return through the door", () => {
  it("carries_editing_from_the_post_address_to_the_streams_opening", () => {
    const href = streamDoorHref("p1", { from: null, comment: "c1", reply: false, published: false, edited: false, editing: "c1" });
    expect(href).toBe("/reel/p1?door=1&comment=c1&editing=c1");
    const door = doorOf({ door: "1", comment: "c1", editing: "c1" })!;
    expect(openingOf(door).editing).toBe("c1");
  });
});
