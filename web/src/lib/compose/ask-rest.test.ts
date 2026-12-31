import { describe, expect, it, vi } from "vitest";

import type { Outcome, UserError } from "@/lib/api/outcome";
import type { StagedWriteView } from "@/lib/api/writes-api";
import type { WriteResult } from "@/lib/signing/write-signer";
import { askRest } from "./ask-rest";

const ATTEMPT = { node: "n", writes: ["p", "t"], intent: "same" };
const EXPECTATION = { kind: "expectation" as const, writes: [], netting: [] };
const ended = (code: UserError["code"]) => (id: string): WriteResult => ({
  kind: "refused",
  id,
  errors: [{ code, message: "", field: null }],
});

async function ask(answer: (id: string) => WriteResult, out: boolean, intent = "same") {
  const retire = vi.fn(async () => {});
  const signAgain = vi.fn(async (ids: readonly string[]) => ids.map(answer));
  const read = async () => ({ kind: "success" as const, value: null });
  return { answer: await askRest({ signer: { signAgain }, read, retire }, ATTEMPT, intent, EXPECTATION, out), retire };
}

// The device refused the batch, and the server holds an act of it as taken.
describe("a batch the device refused while a part of it is out", () => {
  const refusedHere = (id: string): WriteResult => ({ kind: "rejectedByDevice", id, reason: "changed" });
  const view = (id: string, state: StagedWriteView["state"]): Outcome<StagedWriteView | null> => ({
    kind: "success",
    value: { id, state, family: "PUBLISH", canonicalProposal: "AA==", verifiedAct: null },
  });
  const askReading = async (reads: Record<string, Outcome<StagedWriteView | null>>, intent = "same") => {
    const read = vi.fn(async (id: string) => reads[id]!);
    const retire = vi.fn(async () => {});
    const signAgain = vi.fn(async (ids: readonly string[]) => ids.map(refusedHere));
    const attempt = { node: "n", writes: Object.keys(reads), intent: "same" };
    return { answer: await askRest({ signer: { signAgain }, read, retire }, attempt, intent, EXPECTATION, false), read, retire };
  };

  it("answers each act as the server holds it, and only a taken one as done", async () => {
    const { answer, retire } = await askReading({
      p: view("p", "RELAYING"),
      t: view("t", "AWAITING_APPROVAL"),
      c: view("c", "EXPIRED"),
      d: { kind: "success", value: null },
      e: view("e", "APPROVAL_UNCONFIRMED"),
    });
    expect(answer).toMatchObject({
      kind: "readBack",
      results: [
        { kind: "done", id: "p", state: "RELAYING" },
        { kind: "rejectedByDevice", id: "t" },
        { kind: "refused", id: "c", errors: [{ code: "STAGED_WRITE_EXPIRED" }] },
        { kind: "refused", id: "d", errors: [{ code: "NOT_FOUND" }] },
        { kind: "refused", id: "e", errors: [{ code: "APPROVAL_OUTCOME_UNKNOWN" }] },
      ],
    });
    expect(retire).not.toHaveBeenCalled();
  });

  it("an act the server does not answer for has no answer here either", async () => {
    const cause = new TypeError("Failed to fetch");
    const { answer } = await askReading({ p: view("p", "LANDED"), t: { kind: "failed", cause } });
    expect(answer).toMatchObject({
      kind: "readBack",
      results: [{ kind: "done", id: "p", state: "LANDED" }, { kind: "failed", id: "t", cause }],
    });
  });

  it("changed words are answered as before: the first content is landing", async () => {
    const { answer } = await askReading({ p: view("p", "RELAYING"), t: view("t", "AWAITING_APPROVAL") }, "changed");
    expect(answer).toEqual({ kind: "landing", confirmed: true });
  });
});

describe("a batch that ended, its post read as out", () => {
  it("stands with its results and the device's material unless every write is found expired", async () => {
    for (const code of ["FORBIDDEN", "NOT_FOUND"] as const) {
      const { answer, retire } = await ask(ended(code), true);
      expect(answer).toEqual({ kind: "stands", results: ATTEMPT.writes.map(ended(code)) });
      expect(retire).not.toHaveBeenCalled();
    }
    const mixed = await ask((id) => ended(id === "p" ? "NOT_FOUND" : "STAGED_WRITE_EXPIRED")(id), true);
    expect(mixed.answer.kind).toBe("stands");
  });

  // NetworkError.md:89: the server's word is the same whoever asked for it.
  it("is retired where the device refused it and the server reads every write as expired, and stands beside one it knows no more", async () => {
    const refusedHere = (id: string): WriteResult => ({ kind: "rejectedByDevice", id, reason: "changed" });
    const askOver = async (tag: "EXPIRED" | null) => {
      const read = async (id: string): Promise<Outcome<StagedWriteView | null>> => {
        const state = id === "p" ? "EXPIRED" : tag;
        return {
          kind: "success",
          value: state === null ? null : { id, state, family: "PUBLISH", canonicalProposal: "AA==", verifiedAct: null },
        };
      };
      const retire = vi.fn(async () => {});
      const signAgain = async (ids: readonly string[]) => ids.map(refusedHere);
      return { answer: await askRest({ signer: { signAgain }, read, retire }, ATTEMPT, "same", EXPECTATION, true), retire };
    };
    const over = await askOver("EXPIRED");
    expect(over.answer).toEqual({ kind: "fresh" });
    expect(over.retire).toHaveBeenCalledTimes(2);
    const mixed = await askOver(null);
    expect(mixed.answer).toEqual({ kind: "stands", results: ATTEMPT.writes.map(refusedHere) });
    expect(mixed.retire).not.toHaveBeenCalled();
  });

  it("is retired where it is found expired whole, where nothing was out, and for a changed gesture", async () => {
    for (const { answer, retire } of [
      await ask(ended("STAGED_WRITE_EXPIRED"), true),
      await ask(ended("FORBIDDEN"), false),
      await ask(ended("FORBIDDEN"), true, "changed"),
    ]) {
      expect(answer).toEqual({ kind: "fresh" });
      expect(retire).toHaveBeenCalledTimes(2);
    }
  });
});
