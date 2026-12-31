import { describe, expect, it, vi } from "vitest";

import type { UserError } from "@/lib/api/outcome";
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
