// What a kept pick's row names its target by (KeptPicksReview.md:13; copy-voice,
// *The kept picks' review*): the live name, or the removal mark in its place.

import { describe, expect, it } from "vitest";

import { removalMark } from "@/lib/content/removal";
import { commentPreview, postPreview, profilePreview } from "./kept-preview";

const post = {
  title: { value: "The long way home", status: "NORMAL" },
  content: { value: "", status: "NORMAL" },
  attachments: [],
  author: { handle: "ada" },
};

/** A clip under its still, both standing. */
const clip = {
  url: "https://media.test/clip.mp4",
  status: "NORMAL",
  mimeType: "video/mp4",
  coverMedia: { url: "https://media.test/still.webp", status: "NORMAL" },
};

describe("a kept pick's preview", () => {
  it("names a live post by its title and its author", () => {
    expect(postPreview({ ...post, removal: null })).toMatchObject({
      name: "The long way home — @ada",
      sub: "Post",
      removed: null,
    });
  });

  it("wears Removed by its author for an author's or an account's removal", () => {
    expect(postPreview({ ...post, removal: { by: "AUTHOR" } }).removed).toBe("Removed by its author");
    expect(commentPreview({ content: null, author: null, removal: { by: "ACCOUNT" } }).removed).toBe(
      "Removed by its author",
    );
  });

  it("wears Removed under the platform's rules for a moderation verdict", () => {
    expect(removalMark({ by: "MODERATION" })).toBe("Removed under the platform's rules");
  });

  // KeptPicksReview.md:17: a passed proposal or CoGra.
  it("wears Removed under the platform's rules for CoGra's own removal", () => {
    expect(postPreview({ ...post, removal: { by: "PLATFORM" } }).removed).toBe("Removed under the platform's rules");
    expect(commentPreview({ content: null, author: null, removal: { by: "PLATFORM" } }).removed).toBe(
      "Removed under the platform's rules",
    );
  });

  // KeptPicksReview.md:13: "a kept pick whose target was removed or redacted
  // keeps its row, wearing the removed-mark face in place of a live preview".
  it("draws a standing clip's still", () => {
    expect(postPreview({ ...post, attachments: [clip], removal: null })).toMatchObject({
      src: "https://media.test/still.webp",
      removed: null,
    });
  });

  it("hands on no still of a removed clip, whatever gallery the read carried", () => {
    expect(postPreview({ ...post, attachments: [clip], removal: { by: "AUTHOR" } })).toMatchObject({
      src: null,
      removed: "Removed by its author",
    });
  });

  it("reads a redacted clip as removed though its still stands and no mark names an agent", () => {
    const redacted = { ...clip, status: "REDACTED" };
    expect(postPreview({ ...post, attachments: [redacted], removal: null })).toMatchObject({
      src: null,
      removed: "Removed by its author",
    });
  });

  it("names a deleted account by its mark", () => {
    expect(
      profilePreview({ handle: "mira", displayName: { value: null, status: "REDACTED" }, avatar: null }),
    ).toMatchObject({ kind: "person", removed: "Deleted account", src: null });
  });
});
