// What a `Didn't sign` row's Retry signs (DidntSign.md:33-39, :61-63; seam
// 650 point 2): the same signing through `signAgain` and nothing else, or a
// feeder's fresh signing only when nothing of the first try is alive.

import { afterEach, describe, expect, it, vi } from "vitest";

import { failed, success, type Outcome } from "@/lib/api/outcome";
import type { StagedWriteView } from "@/lib/api/writes-api";
import type { Expectation } from "@/lib/signing/intent";
import type { WriteResult } from "@/lib/signing/write-signer";

import {
  exclusively,
  feederOf,
  hasRetry,
  KEPT_BATCH_FEEDER,
  registerDidntSignFeeder,
  registerDidntSignKind,
  didntSignKindHooks,
  resetDidntSignRetryForTests,
  retryDidntSignRow,
  type DidntSignFeeder,
  type RetryDeps,
} from "./retry";
import type { DidntSignRetry, DidntSignRow } from "./rows";

const EXPECTATION: Expectation = { kind: "expectation", writes: [], netting: [] };

function rowWith(retry: DidntSignRetry): DidntSignRow {
  return {
    id: "row-1",
    kind: "profileChange",
    name: "Sol Ortega",
    mark: { kind: "person", handle: "sol", avatarUrl: null },
    pressedAt: 0,
    state: "failed",
    retry,
  };
}

const done = (id: string): WriteResult => ({ kind: "done", id, state: "RELAYING" });
const write = (id: string, state: StagedWriteView["state"]): StagedWriteView => ({
  id,
  state,
  family: "PUBLISH",
  canonicalProposal: "AA==",
  verifiedAct: null,
});

function deps(overrides: Partial<RetryDeps> = {}) {
  const signAgain = vi.fn(async (ids: readonly string[]) => ids.map(done));
  const pending = vi.fn(async (): Promise<Outcome<readonly StagedWriteView[]>> => success([]));
  const restage = vi.fn(async () => {});
  return {
    signAgain,
    pending,
    restage,
    value: { account: "acct-1", signer: { signAgain }, pending, restage, ...overrides } satisfies RetryDeps,
  };
}

function fakeFeeder(overrides: Partial<DidntSignFeeder> = {}) {
  const signAfresh = vi.fn<DidntSignFeeder["signAfresh"]>(async () => "taken");
  const firstTry = vi.fn<DidntSignFeeder["firstTry"]>((w) => w.id.startsWith("first-"));
  const feeder: DidntSignFeeder = { feeder: "fake", version: 1, firstTry, signAfresh, ...overrides };
  return { feeder, signAfresh, firstTry };
}

const UNSTAGED: DidntSignRetry = { kind: "unstaged", payload: { feeder: "fake", version: 1, data: { words: "hi" } } };

afterEach(() => resetDidntSignRetryForTests());

describe("a signing that throws", () => {
  it("leaves one line naming the step and the error's class, never its words", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const d = deps();
    d.signAgain.mockRejectedValueOnce(new Error("secret-words"));
    await retryDidntSignRow(rowWith({ kind: "staged", writeIds: ["w-1"], expectation: EXPECTATION }), d.value);
    registerDidntSignFeeder(fakeFeeder({ signAfresh: () => Promise.reject(new TypeError("secret-words")) }).feeder);
    await retryDidntSignRow(rowWith(UNSTAGED), d.value);
    expect(warn.mock.calls).toEqual([
      ["cogra: a row's signing asked again failed (Error)"],
      ["cogra: a row's fresh signing failed (TypeError)"],
    ]);
    warn.mockRestore();
  });
});

// A Retry is the row's account's: another one that signed in meanwhile is
// neither signed as nor listened to.
describe("a Retry whose account no longer stands", () => {
  const staged: DidntSignRetry = { kind: "staged", writeIds: ["w-1"], expectation: EXPECTATION };
  const refused: WriteResult = { kind: "refused", id: "w-1", errors: [{ code: "NOT_FOUND", message: "gone", field: null }] };
  /** Gone once the session has settled, or only by the time the answer is read. */
  const asker = (atTheStart: boolean, atTheEnd: boolean) => ({
    settled: vi.fn(async () => atTheStart),
    stands: () => atTheEnd,
  });

  it("asks nothing again and signs nothing afresh: the row waits", async () => {
    const d = deps({ asker: asker(false, false) });
    expect(await retryDidntSignRow(rowWith(staged), d.value)).toBe("waiting");
    expect(d.signAgain).not.toHaveBeenCalled();
    const { feeder, signAfresh } = fakeFeeder();
    registerDidntSignFeeder(feeder);
    expect(await retryDidntSignRow(rowWith(UNSTAGED), d.value)).toBe("waiting");
    expect(signAfresh).not.toHaveBeenCalled();
  });

  it("takes no refusal for its own once another account stands, and does while it stands", async () => {
    const d = deps({ asker: asker(true, false) });
    d.signAgain.mockResolvedValue([refused]);
    expect(await retryDidntSignRow(rowWith(staged), d.value)).toBe("waiting");
    const same = deps({ asker: asker(true, true) });
    same.signAgain.mockResolvedValue([refused]);
    expect(await retryDidntSignRow(rowWith(staged), same.value)).toBe("failedAgain");
  });

  it("is still taken where the act was: what the server took is the row's", async () => {
    const d = deps({ asker: asker(true, false) });
    expect(await retryDidntSignRow(rowWith(staged), d.value)).toBe("taken");
  });
});

describe("a staged row's Retry (DidntSign.md:33, :63)", () => {
  const staged: DidntSignRetry = { kind: "staged", writeIds: ["w-1", "w-2"], expectation: EXPECTATION };

  it("asks signAgain with the stored ids and expectation and nothing else", async () => {
    const d = deps();
    expect(await retryDidntSignRow(rowWith(staged), d.value)).toBe("taken");
    expect(d.signAgain).toHaveBeenCalledTimes(1);
    expect(d.signAgain).toHaveBeenCalledWith(["w-1", "w-2"], EXPECTATION);
    // Nothing is read or prepared beside it: signAgain asks the server itself.
    expect(d.pending).not.toHaveBeenCalled();
    expect(d.restage).not.toHaveBeenCalled();
  });

  it("is taken only when every write is done — a part that did not go through keeps the row", async () => {
    const d = deps();
    d.signAgain.mockResolvedValueOnce([done("w-1"), { kind: "failed", id: "w-2", cause: new Error("offline") }]);
    expect(await retryDidntSignRow(rowWith(staged), d.value)).toBe("failedAgain");
    d.signAgain.mockResolvedValueOnce([done("w-1")]);
    expect(await retryDidntSignRow(rowWith(staged), d.value)).toBe("failedAgain");
    d.signAgain.mockResolvedValueOnce([
      { kind: "refused", id: "w-1", errors: [{ code: "STAGED_WRITE_EXPIRED", message: "gone", field: null }] },
      done("w-2"),
    ]);
    expect(await retryDidntSignRow(rowWith(staged), d.value)).toBe("failedAgain");
  });

  it("a signer that throws, lacks signAgain, or a row with no ids: not through, nothing else signed", async () => {
    const d = deps();
    d.signAgain.mockRejectedValueOnce(new Error("custody unreadable"));
    expect(await retryDidntSignRow(rowWith(staged), d.value)).toBe("failedAgain");
    expect(await retryDidntSignRow(rowWith(staged), { ...d.value, signer: {} })).toBe("failedAgain");
    const none = deps();
    expect(
      await retryDidntSignRow(rowWith({ kind: "staged", writeIds: [], expectation: EXPECTATION }), none.value),
    ).toBe("failedAgain");
    expect(none.signAgain).not.toHaveBeenCalled();
  });
});

// DidntSign.md:61 and :39, as design reads them (seam 671): a Retry is the
// approval sent again, so one that gets no word back reads :57's sentence;
// :39's That didn't sign. is for a failure that is known. A signing that ended
// with no answer is asked after once by its writes' fates.
describe("a Retry that ends with no answer (DidntSign.md:61, seam 671)", () => {
  const staged: DidntSignRetry = { kind: "staged", writeIds: ["w-1", "w-2"], expectation: EXPECTATION };
  const lost = (id: string): WriteResult => ({ kind: "failed", id, cause: new Error("offline") });
  const fates = (table: Record<string, "taken" | "unconfirmed" | "open" | "unknown" | "expired">) => {
    const asked: string[] = [];
    return {
      asked,
      fate: async (id: string) => {
        asked.push(id);
        return table[id] ?? "open";
      },
    };
  };

  it("its approval sent and unanswered: no word back, nothing signed beside it", async () => {
    const f = fates({ "w-1": "unconfirmed", "w-2": "unconfirmed" });
    const d = deps({ fate: f.fate });
    d.signAgain.mockResolvedValueOnce([lost("w-1"), lost("w-2")]);
    expect(await retryDidntSignRow(rowWith(staged), d.value)).toBe("noWordBack");
    expect(f.asked).toEqual(["w-1", "w-2"]);
    expect(d.signAgain).toHaveBeenCalledTimes(1);
  });

  it("never sent, its writes still awaiting their approval: That didn't sign.", async () => {
    const d = deps({ fate: fates({ "w-1": "open", "w-2": "open" }).fate });
    d.signAgain.mockResolvedValueOnce([lost("w-1"), lost("w-2")]);
    expect(await retryDidntSignRow(rowWith(staged), d.value)).toBe("failedAgain");
  });

  it("the fates unreadable: That didn't sign., no sentence the law gives for an unknown", async () => {
    const d = deps({
      fate: async () => {
        throw new Error("offline");
      },
    });
    d.signAgain.mockResolvedValueOnce([lost("w-1"), lost("w-2")]);
    expect(await retryDidntSignRow(rowWith(staged), d.value)).toBe("failedAgain");
  });

  it("taken after all: taken", async () => {
    const d = deps({ fate: fates({ "w-1": "taken", "w-2": "taken" }).fate });
    d.signAgain.mockResolvedValueOnce([done("w-1"), lost("w-2")]);
    expect(await retryDidntSignRow(rowWith(staged), d.value)).toBe("taken");
  });

  it("a refusal beside the lost answer is a known failure: never asked after", async () => {
    const f = fates({ "w-1": "unconfirmed", "w-2": "unconfirmed" });
    const d = deps({ fate: f.fate });
    d.signAgain.mockResolvedValueOnce([
      lost("w-1"),
      { kind: "refused", id: "w-2", errors: [{ code: "WRITE_RULE_FAILED", message: "limit", field: null }] },
    ]);
    expect(await retryDidntSignRow(rowWith(staged), d.value)).toBe("failedAgain");
    expect(f.asked).toEqual([]);
  });

  // DidntSign.md:41: the server's own word that the approval got no answer.
  const unknownOutcome = (id: string): WriteResult => ({
    kind: "refused",
    id,
    errors: [{ code: "APPROVAL_OUTCOME_UNKNOWN", message: "", field: null }],
  });
  const refusedFor = (id: string): WriteResult => ({
    kind: "refused",
    id,
    errors: [{ code: "WRITE_RULE_FAILED", message: "limit", field: null }],
  });

  it.each([
    ["alone", [unknownOutcome("w-1"), unknownOutcome("w-2")]],
    ["beside a write taken", [done("w-1"), unknownOutcome("w-2")]],
    ["beside a write with no answer", [lost("w-1"), unknownOutcome("w-2")]],
    ["beside a write refused", [refusedFor("w-1"), unknownOutcome("w-2")]],
  ] as const)("its approval answered as unknown, %s: no word back, from any row", async (_beside, results) => {
    for (const state of ["failed", "failedAgain", "noWordBack"] as const) {
      const d = deps();
      d.signAgain.mockResolvedValueOnce([...results]);
      expect(await retryDidntSignRow({ ...rowWith(staged), state }, d.value)).toBe("noWordBack");
    }
  });

  it("a feeder's fresh signing with no answer is asked after by the writes it staged", async () => {
    const f = fates({ "fresh-1": "unconfirmed" });
    const { feeder, signAfresh } = fakeFeeder();
    signAfresh.mockImplementationOnce(async (_row, { staged: stage }) => {
      await stage(["fresh-1"], EXPECTATION);
      return "unanswered";
    });
    registerDidntSignFeeder(feeder);
    const d = deps({ fate: f.fate });
    expect(await retryDidntSignRow(rowWith(UNSTAGED), d.value)).toBe("noWordBack");
    expect(f.asked).toEqual(["fresh-1"]);
    expect(d.restage).toHaveBeenCalledWith(["fresh-1"], EXPECTATION);
  });

  it("with no fate read lent, no answer reads as not through", async () => {
    const d = deps();
    d.signAgain.mockResolvedValueOnce([lost("w-1"), lost("w-2")]);
    expect(await retryDidntSignRow(rowWith(staged), d.value)).toBe("failedAgain");
  });
});

// The lookup itself cannot reach the server (design's reading, seam 673): a
// row that already reads no word back holds an approval KNOWN to have left
// with no answer, and a failed lookup changes nothing known, so it keeps
// DidntSign.md:61's sentence. Where the approval is not known to have left,
// :39 stands, as before: the signer's result does not say which leg failed.
describe("a Retry whose lookup of the fates fails too (seam 673)", () => {
  const staged: DidntSignRetry = { kind: "staged", writeIds: ["w-1", "w-2"], expectation: EXPECTATION };
  const lost = (id: string): WriteResult => ({ kind: "failed", id, cause: new Error("offline") });
  const unanswered = (): DidntSignRow => ({ ...rowWith(staged), state: "noWordBack" });
  const fatesOf = (table: Record<string, "taken" | "open" | "expired" | Error>) => async (id: string) => {
    const fate = table[id] ?? new Error("offline");
    if (fate instanceof Error) throw fate;
    return fate;
  };

  it("an approval known to have left, the lookup unreachable: no word back still", async () => {
    const d = deps({ fate: fatesOf({}) });
    d.signAgain.mockResolvedValueOnce([lost("w-1"), lost("w-2")]);
    expect(await retryDidntSignRow(unanswered(), d.value)).toBe("noWordBack");
  });

  it("one write read taken, the other unreachable: nothing new is known, no word back still", async () => {
    const d = deps({ fate: fatesOf({ "w-1": "taken" }) });
    d.signAgain.mockResolvedValueOnce([done("w-1"), lost("w-2")]);
    expect(await retryDidntSignRow(unanswered(), d.value)).toBe("noWordBack");
  });

  it("the server reads a write still awaiting its approval: known not through, That didn't sign.", async () => {
    const d = deps({ fate: fatesOf({ "w-1": "open" }) });
    d.signAgain.mockResolvedValueOnce([lost("w-1"), lost("w-2")]);
    expect(await retryDidntSignRow(unanswered(), d.value)).toBe("failedAgain");
  });

  it("a write read expired: known not through", async () => {
    const d = deps({ fate: fatesOf({ "w-2": "expired" }) });
    d.signAgain.mockResolvedValueOnce([lost("w-1"), lost("w-2")]);
    expect(await retryDidntSignRow(unanswered(), d.value)).toBe("failedAgain");
  });

  it("a refusal beside the lost answer: known not through", async () => {
    const d = deps({ fate: fatesOf({}) });
    d.signAgain.mockResolvedValueOnce([
      lost("w-1"),
      { kind: "refused", id: "w-2", errors: [{ code: "WRITE_RULE_FAILED", message: "limit", field: null }] },
    ]);
    expect(await retryDidntSignRow(unanswered(), d.value)).toBe("failedAgain");
  });

  it("an approval NOT known to have left (a plain row), the lookup unreachable: unknowable, :39 as before", async () => {
    const d = deps({ fate: fatesOf({}) });
    d.signAgain.mockResolvedValue([lost("w-1"), lost("w-2")]);
    expect(await retryDidntSignRow(rowWith(staged), d.value)).toBe("failedAgain");
    expect(await retryDidntSignRow({ ...rowWith(staged), state: "failedAgain" }, d.value)).toBe("failedAgain");
  });
});

describe("a row with nothing staged: the fresh-signing guard (seam 650 point 2)", () => {
  it("has no Retry without its feeder, or with a shape its feeder no longer reads", async () => {
    expect(hasRetry(rowWith(UNSTAGED))).toBe(false);
    const d = deps();
    expect(await retryDidntSignRow(rowWith(UNSTAGED), d.value)).toBe("failedAgain");
    expect(d.pending).not.toHaveBeenCalled();
    registerDidntSignFeeder(fakeFeeder({ version: 2 }).feeder);
    expect(hasRetry(rowWith(UNSTAGED))).toBe(false);
  });

  it("reads the server first, and signs afresh when nothing of the first try is alive", async () => {
    const f = fakeFeeder();
    registerDidntSignFeeder(f.feeder);
    expect(hasRetry(rowWith(UNSTAGED))).toBe(true);
    const d = deps();
    // Another act of the account, and the first try already collected.
    d.pending.mockResolvedValueOnce(success([write("other", "AWAITING_APPROVAL"), write("first-1", "EXPIRED")]));
    expect(await retryDidntSignRow(rowWith(UNSTAGED), d.value)).toBe("taken");
    expect(d.pending).toHaveBeenCalledTimes(1);
    expect(f.signAfresh).toHaveBeenCalledTimes(1);
    expect(f.signAfresh.mock.calls[0]![0]).toEqual(rowWith(UNSTAGED));
    expect(f.signAfresh.mock.calls[0]![1].account).toBe("acct-1");
    expect(d.signAgain).not.toHaveBeenCalled();
  });

  it("a first try found landed or relaying: the act was taken, nothing signed", async () => {
    const f = fakeFeeder();
    registerDidntSignFeeder(f.feeder);
    for (const state of ["LANDED", "RELAYING"] as const) {
      const d = deps();
      d.pending.mockResolvedValueOnce(success([write("first-1", state)]));
      expect(await retryDidntSignRow(rowWith(UNSTAGED), d.value)).toBe("taken");
      expect(d.signAgain).not.toHaveBeenCalled();
      expect(d.restage).not.toHaveBeenCalled();
    }
    expect(f.signAfresh).not.toHaveBeenCalled();
  });

  it("a first try alive and not taken, its expectation rebuilt: the row adopts it and asks that signing again", async () => {
    const rebuild = vi.fn<NonNullable<DidntSignFeeder["rebuild"]>>(() => EXPECTATION);
    const f = fakeFeeder({ rebuild });
    registerDidntSignFeeder(f.feeder);
    for (const state of ["AWAITING_PRE_SIGN", "SEALING", "AWAITING_APPROVAL", "APPROVAL_UNCONFIRMED", "CARRIED"] as const) {
      const d = deps();
      // Newest first, as the server lists them; one of them already landed,
      // and another act of the account that is not this row's.
      d.pending.mockResolvedValueOnce(
        success([write("first-2", state), write("other", "AWAITING_APPROVAL"), write("first-1", "LANDED")]),
      );
      expect(await retryDidntSignRow(rowWith(UNSTAGED), d.value)).toBe("taken");
      // The batch whole, oldest first, written onto the row BEFORE it is asked again.
      expect(rebuild).toHaveBeenLastCalledWith(
        [write("first-1", "LANDED"), write("first-2", state)],
        rowWith(UNSTAGED),
      );
      expect(d.restage).toHaveBeenCalledWith(["first-1", "first-2"], EXPECTATION);
      expect(d.signAgain).toHaveBeenCalledWith(["first-1", "first-2"], EXPECTATION);
      expect(d.restage.mock.invocationCallOrder[0]!).toBeLessThan(d.signAgain.mock.invocationCallOrder[0]!);
    }
    expect(f.signAfresh).not.toHaveBeenCalled();
  });

  it("an adopted signing that does not go through again reads as not through", async () => {
    registerDidntSignFeeder(fakeFeeder({ rebuild: () => EXPECTATION }).feeder);
    const d = deps();
    d.pending.mockResolvedValueOnce(success([write("first-1", "AWAITING_APPROVAL")]));
    d.signAgain.mockResolvedValueOnce([{ kind: "failed", id: "first-1", cause: new Error("offline") }]);
    expect(await retryDidntSignRow(rowWith(UNSTAGED), d.value)).toBe("failedAgain");
    expect(d.restage).toHaveBeenCalledWith(["first-1"], EXPECTATION);
  });

  it("a first try alive whose expectation cannot be rebuilt: waiting — nothing signed, nothing restaged", async () => {
    for (const feeder of [fakeFeeder(), fakeFeeder({ rebuild: () => null })]) {
      resetDidntSignRetryForTests();
      registerDidntSignFeeder(feeder.feeder);
      const d = deps();
      d.pending.mockResolvedValueOnce(success([write("first-1", "AWAITING_APPROVAL")]));
      expect(await retryDidntSignRow(rowWith(UNSTAGED), d.value)).toBe("waiting");
      expect(d.signAgain).not.toHaveBeenCalled();
      expect(d.restage).not.toHaveBeenCalled();
      expect(feeder.signAfresh).not.toHaveBeenCalled();
    }
  });

  it("decides nothing and signs nothing when the server read does not answer", async () => {
    const f = fakeFeeder();
    registerDidntSignFeeder(f.feeder);
    const d = deps();
    d.pending.mockResolvedValueOnce(failed(new Error("offline")));
    expect(await retryDidntSignRow(rowWith(UNSTAGED), d.value)).toBe("failedAgain");
    d.pending.mockRejectedValueOnce(new Error("thrown"));
    expect(await retryDidntSignRow(rowWith(UNSTAGED), d.value)).toBe("failedAgain");
    expect(f.signAfresh).not.toHaveBeenCalled();
  });

  it("hands the fresh signing a way to stage its writes on the row, and a throw is not through", async () => {
    const f = fakeFeeder({
      signAfresh: async (_row, context) => {
        await context.staged(["new-1"], EXPECTATION);
        throw new Error("signature failed");
      },
    });
    registerDidntSignFeeder(f.feeder);
    const d = deps();
    expect(await retryDidntSignRow(rowWith(UNSTAGED), d.value)).toBe("failedAgain");
    expect(d.restage).toHaveBeenCalledWith(["new-1"], EXPECTATION);
  });

  it("a kept batch's own staged writes are its first try: alive, they are continued, never signed beside", async () => {
    const f = fakeFeeder({ feeder: KEPT_BATCH_FEEDER, firstTry: () => false });
    registerDidntSignFeeder(f.feeder);
    const kept = rowWith({ kind: "kept", writeIds: ["k-1"] });
    expect(feederOf(kept)).toBe(f.feeder);
    const d = deps();
    d.pending.mockResolvedValueOnce(success([write("k-1", "AWAITING_APPROVAL")]));
    expect(await retryDidntSignRow(kept, d.value)).toBe("waiting");
    d.pending.mockResolvedValueOnce(success([write("k-1", "LANDED")]));
    expect(await retryDidntSignRow(kept, d.value)).toBe("taken");
    expect(f.signAfresh).not.toHaveBeenCalled();
    // Collected, or gone from the list: nothing of it is alive, so it signs afresh.
    d.pending.mockResolvedValueOnce(success([write("k-1", "EXPIRED")]));
    expect(await retryDidntSignRow(kept, d.value)).toBe("taken");
    d.pending.mockResolvedValueOnce(success([]));
    expect(await retryDidntSignRow(kept, d.value)).toBe("taken");
    expect(f.signAfresh).toHaveBeenCalledTimes(2);
  });

  it("the refused picture's row has no Retry at all (DidntSign.md:53)", async () => {
    const d = deps();
    expect(hasRetry(rowWith({ kind: "none" }))).toBe(false);
    expect(await retryDidntSignRow(rowWith({ kind: "none" }), d.value)).toBe("failedAgain");
    expect(d.signAgain).not.toHaveBeenCalled();
    expect(d.pending).not.toHaveBeenCalled();
  });
});

describe("the registries", () => {
  it("a removal takes out only the registration it made", () => {
    const first = fakeFeeder();
    const off = registerDidntSignFeeder(first.feeder);
    const second = fakeFeeder();
    registerDidntSignFeeder(second.feeder);
    off();
    expect(feederOf(rowWith(UNSTAGED))).toBe(second.feeder);
    const hooks = { snackbar: "Signed — your profile shows it now, still settling." };
    const offKind = registerDidntSignKind("profileChange", hooks);
    expect(didntSignKindHooks("profileChange")).toBe(hooks);
    offKind();
    expect(didntSignKindHooks("profileChange")).toBeUndefined();
  });
});

describe("exclusively — one Retry of a row across tabs", () => {
  it("runs the body when the lock is free, and refuses with null when another tab holds it", async () => {
    const original = Object.getOwnPropertyDescriptor(navigator, "locks");
    const held = new Set<string>();
    const locks = {
      request: async (name: string, _options: unknown, body: (lock: object | null) => Promise<unknown>) => {
        if (held.has(name)) return body(null);
        held.add(name);
        try {
          return await body({ name });
        } finally {
          held.delete(name);
        }
      },
    };
    Object.defineProperty(navigator, "locks", { configurable: true, value: locks });
    try {
      let release: () => void = () => {};
      const first = exclusively("row-1", () => new Promise<string>((resolve) => (release = () => resolve("ran"))));
      expect(await exclusively("row-1", async () => "second")).toBeNull();
      expect(await exclusively("row-2", async () => "other row")).toBe("other row");
      release();
      expect(await first).toBe("ran");
    } finally {
      if (original === undefined) Reflect.deleteProperty(navigator, "locks");
      else Object.defineProperty(navigator, "locks", original);
    }
  });
});
