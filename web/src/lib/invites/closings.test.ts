// The closings' store, line by line: RejectConfirm.md:15, :23, :31-39 and
// RejectAllConfirm.md:23, :31, :39-47. Every closing here is a test double.

import { describe, expect, it, vi } from "vitest";

import { Closings, type CloseResult } from "./closings";

/** A closing that answers only when the test lets it. */
function gated() {
  const answers: ((result: CloseResult) => void)[] = [];
  const send = vi.fn(
    () =>
      new Promise<CloseResult>((resolve) => {
        answers.push(resolve);
      }),
  );
  return { send, answer: (result: CloseResult) => answers.shift()?.(result) };
}

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

describe("Closings", () => {
  it(":15 refuses a second press while the closing is out", () => {
    const store = new Closings();
    const { send } = gated();
    store.start("one:a", send, () => {});
    store.start("one:a", send, () => {});
    expect(send).toHaveBeenCalledTimes(1);
    expect(store.entry("one:a")).toMatchObject({ phase: "inFlight", closed: false });
  });

  it(":33 closing the dialog lets the closing go on, its wait on the page at once", () => {
    const store = new Closings();
    const { send } = gated();
    store.start("one:a", send, () => {});
    store.close("one:a");
    expect(store.entry("one:a")).toMatchObject({ phase: "inFlight", closed: true, pendingAtOnce: true });
    expect(send).toHaveBeenCalledTimes(1);
  });

  it(":35 taken after the close: the page's aftermath runs first, then the entry goes", async () => {
    const store = new Closings();
    const { send, answer } = gated();
    const seen: (boolean | null)[] = [];
    store.start("one:a", send, (dialogUp) => {
      // The row is still carried while the page takes it away.
      seen.push(dialogUp, store.entry("one:a") === null);
    });
    store.close("one:a");
    answer({ ok: true });
    await flush();
    expect(seen).toEqual([false, false]);
    expect(store.entry("one:a")).toBeNull();
  });

  it(":37-:39 failed after the close: the line, and Retry asks the same closing again", async () => {
    const store = new Closings();
    const { send, answer } = gated();
    store.start("all:l1", send, () => {});
    store.close("all:l1");
    answer({ ok: false, fault: "" });
    await flush();
    expect(store.entry("all:l1")).toMatchObject({ phase: "failed", closed: true });
    store.retry("all:l1");
    expect(send).toHaveBeenCalledTimes(2);
    // :39 the Retry's wait waits its 200ms before it reads.
    expect(store.entry("all:l1")).toMatchObject({ phase: "inFlight", closed: true, pendingAtOnce: false });
  });

  it(":23 a failure inside the dialog stays the dialog's; closing it then leaves nothing", async () => {
    const store = new Closings();
    const { send, answer } = gated();
    store.start("one:a", send, () => {});
    answer({ ok: false, fault: "That didn't go through. Try again." });
    await flush();
    expect(store.entry("one:a")).toMatchObject({ phase: "failed", closed: false, fault: "That didn't go through. Try again." });
    store.close("one:a");
    expect(store.entry("one:a")).toBeNull();
  });

  it("a dialog raised again over a closing still out is its surface again", () => {
    const store = new Closings();
    const { send } = gated();
    store.start("one:a", send, () => {});
    store.close("one:a");
    store.reopen("one:a");
    expect(store.entry("one:a")).toMatchObject({ phase: "inFlight", closed: false });
    store.start("one:a", send, () => {});
    expect(send).toHaveBeenCalledTimes(1);
  });

  it("an answer for a forgotten attempt writes nothing", async () => {
    const store = new Closings();
    const { send, answer } = gated();
    const taken = vi.fn();
    store.start("one:a", send, taken);
    store.reset();
    answer({ ok: false, fault: "" });
    await flush();
    expect(store.entry("one:a")).toBeNull();
    expect(taken).not.toHaveBeenCalled();
  });
});
