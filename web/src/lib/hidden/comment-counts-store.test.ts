import { describe, expect, it } from "vitest";

import { CommentCounts } from "./comment-counts";

/** A store whose reads the test answers one by one. */
function scripted() {
  const reads: { post: string; answer: (total: number | null) => Promise<void> }[] = [];
  const counts = new CommentCounts(
    (post) =>
      new Promise((resolve) =>
        reads.push({
          post,
          answer: async (total) => {
            resolve(total);
            await Promise.resolve();
            await Promise.resolve();
          },
        }),
      ),
  );
  return { counts, reads };
}

describe("the comment counts", () => {
  it("an answer stands over the number it corrects, and over no other", async () => {
    const { counts, reads } = scripted();
    counts.expire(["p1"]);
    void counts.refresh("p1", 5);
    await reads[0]!.answer(3);
    expect(counts.total("p1", 5)).toBe(3);
    expect(counts.dueRound("p1", 5)).toBeNull();
    // The list was read again and brought its own.
    expect(counts.total("p1", 4)).toBeNull();
  });

  it("asks once a round, and only for a marked post", () => {
    const { counts, reads } = scripted();
    void counts.refresh("p1", 5);
    expect(reads).toHaveLength(0);
    counts.expire(["p1"]);
    void counts.refresh("p1", 5);
    void counts.refresh("p1", 5);
    expect(reads.map((read) => read.post)).toEqual(["p1"]);
  });

  it("an answer to a round that has passed is dropped", async () => {
    const { counts, reads } = scripted();
    counts.expire(["p1"]);
    void counts.refresh("p1", 5);
    counts.expire(["p1"]);
    await reads[0]!.answer(3);
    expect(counts.total("p1", 5)).toBeNull();
    expect(counts.dueRound("p1", 5)).not.toBeNull();
    void counts.refresh("p1", 5);
    await reads[1]!.answer(5);
    expect(counts.total("p1", 5)).toBe(5);
  });

  it("a read that fails keeps the number that stands and is not asked again", async () => {
    const { counts, reads } = scripted();
    counts.report("p1", 5, 6);
    counts.expire(["p1"]);
    void counts.refresh("p1", 5);
    await reads[0]!.answer(null);
    expect(counts.total("p1", 5)).toBe(6);
    expect(counts.dueRound("p1", 5)).toBeNull();
  });
});
