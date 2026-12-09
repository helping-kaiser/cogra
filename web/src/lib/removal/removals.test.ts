// The removals store on its own (FeedRemoveConfirm.md:7, :21-29): one
// removal per node, closing never cancels, the row's failure and its Retry.

import { describe, expect, it, vi } from "vitest";

import type { Removal } from "@/lib/api/removal-api";
import { Removals, type RemovalAsk, type RemovalResult } from "./removals";

const ASK: RemovalAsk = { kind: "post", node: "p1", record: "rec-p1" };
const MARK: Removal = { __typename: "Removal", at: "2026-12-03T09:00:00Z", by: "AUTHOR" };

function harness() {
  const answers: ((result: RemovalResult) => void)[] = [];
  const send = vi.fn(
    () =>
      new Promise<RemovalResult>((resolve) => {
        answers.push(resolve);
      }),
  );
  const removals = new Removals(send);
  const answer = async (result: RemovalResult) => {
    answers.shift()!(result);
    await Promise.resolve();
    await Promise.resolve();
  };
  return { removals, send, answer };
}

describe("Removals", () => {
  // :7 refuses a second press
  it("sends one removal per node however often it is started", () => {
    const { removals, send } = harness();
    removals.start(ASK, () => {});
    removals.start(ASK, () => {});
    expect(send).toHaveBeenCalledTimes(1);
    expect(removals.entry("p1")).toMatchObject({ phase: "inFlight", closed: false });
  });

  // :23 closing never cancels; the row carries the wait at once
  it("keeps a closed removal going, its wait on the row from the close", async () => {
    const { removals, answer } = harness();
    const onTaken = vi.fn();
    removals.start(ASK, onTaken);
    removals.close("p1");
    expect(removals.entry("p1")).toMatchObject({ phase: "inFlight", closed: true, pendingAtOnce: true });
    await answer({ ok: true, removal: MARK });
    // :25 the host gets the mark, and the line goes.
    expect(onTaken).toHaveBeenCalledWith(MARK);
    expect(removals.entry("p1")).toBeNull();
  });

  // :27 / :29 failed after close: stands for the row; Retry asks the same again
  it("leaves a failure after close for the row, whose Retry asks the same removal", async () => {
    const { removals, send, answer } = harness();
    const onTaken = vi.fn();
    removals.start(ASK, onTaken);
    removals.close("p1");
    await answer({ ok: false, fault: "" });
    expect(removals.entry("p1")).toMatchObject({ phase: "failed", closed: true });
    removals.retry("p1");
    expect(send).toHaveBeenLastCalledWith(ASK);
    // A Retry from the row waits its 200ms before Removing… (:29).
    expect(removals.entry("p1")).toMatchObject({ phase: "inFlight", closed: true, pendingAtOnce: false });
    await answer({ ok: true, removal: MARK });
    expect(onTaken).toHaveBeenCalledTimes(1);
  });

  // A failure the open dialog showed is gone with the dialog: nothing was
  // removed, and the dialog said so.
  it("forgets a failure the dialog showed when the dialog closes", async () => {
    const { removals, answer } = harness();
    removals.start(ASK, () => {});
    await answer({ ok: false, fault: "That didn't go through. Try again." });
    expect(removals.entry("p1")).toMatchObject({ phase: "failed", closed: false, fault: "That didn't go through. Try again." });
    removals.close("p1");
    expect(removals.entry("p1")).toBeNull();
  });

  it("drops everything on reset, and still hands a taken removal's mark to its host", async () => {
    const { removals, answer } = harness();
    const onTaken = vi.fn();
    removals.start(ASK, onTaken);
    removals.reset();
    expect(removals.entry("p1")).toBeNull();
    await answer({ ok: true, removal: MARK });
    expect(onTaken).toHaveBeenCalledWith(MARK);
    expect(removals.entry("p1")).toBeNull();
  });
});
