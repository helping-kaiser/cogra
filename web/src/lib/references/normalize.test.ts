import { describe, expect, it } from "vitest";

import {
  isQueryable,
  queryShape,
  REFERENCE_BATCH_CAP,
  snippet,
  targetView,
  untypedTargetView,
} from "./normalize";

describe("queryShape", () => {
  it("reads a bare word as a handle — the server tries it that way too", () => {
    expect(queryShape("ada")).toBe("handle");
  });

  it("reads an @-sigilled word as a handle", () => {
    expect(queryShape("@ada")).toBe("handle");
  });

  it("resolves nothing for a #-sigilled query — a topic is tagged, not referenced", () => {
    expect(queryShape("#rust")).toBeNull();
    expect(queryShape("#")).toBeNull();
  });

  it("reads a UUID as an id", () => {
    expect(queryShape("0b7f8c1e-2a3d-4b5c-8d9e-1f2a3b4c5d6e")).toBe("id");
  });

  it("resolves nothing for an empty or whitespace-only query", () => {
    expect(queryShape("")).toBeNull();
    expect(queryShape("   ")).toBeNull();
  });

  it("resolves nothing for a bare @ still being typed", () => {
    expect(queryShape("@")).toBeNull();
  });
});

describe("isQueryable", () => {
  it("gates the lookup on a query that resolves nothing", () => {
    expect(isQueryable("")).toBe(false);
    expect(isQueryable("#rust")).toBe(false);
    expect(isQueryable("ada")).toBe(true);
  });
});

describe("snippet", () => {
  it("collapses whitespace so a multi-line body reads as one chip line", () => {
    expect(snippet("a\n\n  b   c")).toBe("a b c");
  });

  it("elides a body past the label bound", () => {
    const long = "x".repeat(80);
    expect(snippet(long).length).toBeLessThanOrEqual(48);
    expect(snippet(long).endsWith("…")).toBe(true);
  });

  it("names an empty body rather than rendering a blank chip", () => {
    expect(snippet("")).toBe("untitled");
    expect(snippet(null)).toBe("untitled");
  });
});

describe("targetView", () => {
  it("renders a User as a mention opening the profile", () => {
    const view = targetView(
      { __typename: "User", handle: "ada", displayName: { value: "Ada" } },
      "u1",
    );
    // The actor chip needs the pair, not a flat label (D16).
    expect(view).toEqual({
      kind: "User",
      label: "@ada",
      href: "/u/ada",
      handle: "ada",
      displayName: "Ada",
    });
  });

  it("carries a null display name through, so the chip falls back to the handle", () => {
    const view = targetView({ __typename: "User", handle: "ada" }, "u1");
    expect(view.handle).toBe("ada");
    expect(view.displayName).toBeNull();
  });

  it("prefers a post's title over its body for the chip label", () => {
    const view = targetView(
      {
        __typename: "Post",
        id: "p1",
        title: { value: "On folding" },
        content: { value: "the body" },
        author: { handle: "ada" },
      },
      "p1",
    );
    expect(view.label).toBe("@ada: On folding");
    expect(view.href).toBe("/posts/p1");
  });

  it("falls back to a post's body when it carries no title", () => {
    const view = targetView(
      {
        __typename: "Post",
        id: "p1",
        title: { value: null },
        content: { value: "the body" },
        author: { handle: "ada" },
      },
      "p1",
    );
    expect(view.label).toBe("@ada: the body");
  });

  it("opens a referenced comment on the post carrying it", () => {
    const view = targetView(
      {
        __typename: "Comment",
        id: "c1",
        content: { value: "a reply" },
        author: { handle: "bob" },
        target: { __typename: "Post", id: "p1" },
      },
      "c1",
    );
    expect(view.kind).toBe("Comment");
    expect(view.label).toBe("@bob: a reply");
    expect(view.href).toBe("/posts/p1");
  });

  it("walks a nested reply up to the post it reads on", () => {
    const view = targetView(
      {
        __typename: "Comment",
        id: "c2",
        content: { value: "deep" },
        author: { handle: "bob" },
        target: {
          __typename: "Comment",
          target: { __typename: "Post", id: "p9" },
        },
      },
      "c2",
    );
    expect(view.href).toBe("/posts/p9");
  });

  it("navigates nowhere when no post is reachable from the comment", () => {
    const view = targetView(
      {
        __typename: "Comment",
        id: "c1",
        content: { value: "orphan" },
        author: null,
        target: null,
      },
      "c1",
    );
    expect(view.href).toBeNull();
    expect(view.label).toBe("orphan");
  });

  it("falls back to the untyped chip for a class this client does not render", () => {
    // D21 removes Hashtag from the union; anything unrecognised must
    // degrade to the plain chip rather than fail to render.
    const view = targetView({ __typename: "Something", id: "x1" }, "x1");
    expect(view).toEqual({ kind: null, label: "x1", href: null });
  });
});

// RefsSheet.md:11, EditCompose.md:55, RefPairEdit.md:21: a cited post or
// comment since removed is read by its removal mark, never by its name, and
// opens nothing; AUTHOR and ACCOUNT read alike.
describe("targetView — a removed target", () => {
  it.each([
    ["Post", "AUTHOR"],
    ["Post", "ACCOUNT"],
    ["Comment", "AUTHOR"],
    ["Post", "MODERATION"],
    ["Comment", "MODERATION"],
  ])("reads a removed %s (%s) by the mark, with no destination, keeping the agent", (typename, by) => {
    const view = targetView(
      {
        __typename: typename,
        id: "n1",
        title: { value: "Sunday at the tide market" },
        content: { value: "What the tide left" },
        author: { handle: "mira" },
        target: { __typename: "Post", id: "p1" },
        removal: { by },
      },
      "l1-n1",
    );
    // `label` is the staged row's line; the reference row reads `removedBy`.
    expect(view).toEqual({ kind: typename, label: "Removed by its author", href: null, removed: true, removedBy: by });
  });

  // EditCompose.md:57, CommentEdit.md:71: CoGra's own removal is never the author's.
  it.each(["Post", "Comment"])("reads a %s CoGra removed by the platform's line", (typename) => {
    const view = targetView({ __typename: typename, id: "n1", removal: { by: "PLATFORM" } }, "l1-n1");
    expect(view).toEqual({
      kind: typename,
      label: "Removed under the platform's rules",
      href: null,
      removed: true,
      removedBy: "PLATFORM",
    });
  });

  it("reads a target with no removal as it always has", () => {
    const view = targetView(
      { __typename: "Post", id: "p1", title: { value: "Salt maps" }, author: { handle: "sol" }, removal: null },
      "l1-p1",
    );
    expect(view).toEqual({ kind: "Post", label: "@sol: Salt maps", href: "/posts/p1" });
  });
});

describe("untypedTargetView", () => {
  it("renders a claim with no display row off its raw identifier, navigating nowhere", () => {
    expect(untypedTargetView("l1-record-7")).toEqual({
      kind: null,
      label: "l1-record-7",
      href: null,
    });
  });
});

describe("REFERENCE_BATCH_CAP", () => {
  it("mirrors the server's ten-per-batch cap", () => {
    expect(REFERENCE_BATCH_CAP).toBe(10);
  });
});

// THE CITATION PICKER'S ROW (ReferencePicker.jsx): the candidate lookup
// selects a node's age and a post's cover, and the view carries them; every
// other read leaves them absent.
describe("targetView — the picker's fields", () => {
  it("carries a post's own words, author, age and cover where they were read", () => {
    const view = targetView(
      {
        __typename: "Post",
        id: "p-1",
        title: { value: "Salt maps of the coast road" },
        author: { handle: "sol" },
        createdAt: "2026-10-25T10:00:00Z",
        attachmentsStatus: "NORMAL",
        attachments: [{ url: "https://media/p.webp", mimeType: "image/webp" }],
      },
      "p-1",
    );
    expect(view).toMatchObject({
      name: "Salt maps of the coast road",
      author: "sol",
      createdAt: "2026-10-25T10:00:00Z",
      cover: "https://media/p.webp",
    });
    // The chip's label is untouched.
    expect(view.label).toBe("@sol: Salt maps of the coast road");
  });

  it("takes a clip's cover as its mark, and nothing for a veiled gallery", () => {
    const clip = targetView(
      {
        __typename: "Post",
        id: "p-2",
        createdAt: "2026-10-25T10:00:00Z",
        attachmentsStatus: "NORMAL",
        attachments: [{ url: "https://media/c.mp4", mimeType: "video/mp4", coverMedia: { url: "https://media/c.webp" } }],
      },
      "p-2",
    );
    expect(clip.cover).toBe("https://media/c.webp");
    const veiled = targetView(
      {
        __typename: "Post",
        id: "p-3",
        createdAt: "2026-10-25T10:00:00Z",
        attachmentsStatus: "SENSITIVE",
        attachments: [{ url: "https://media/s.webp", mimeType: "image/webp" }],
      },
      "p-3",
    );
    expect(veiled.cover).toBeNull();
  });

  it("leaves the picker's fields absent where the lookup did not select them", () => {
    const view = targetView({ __typename: "Post", id: "p-4", title: { value: "x" } }, "p-4");
    expect(view).not.toHaveProperty("name");
    expect(view).not.toHaveProperty("cover");
  });
});
