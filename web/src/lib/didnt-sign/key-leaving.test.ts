// Which writes' material leaves with the key at `Sign out, keep them locked`
// (jakob 2026-12-15): only a backed key's, which the lock purges
// (`device-lock.ts` `purgeBacked`); a key with its seed is sealed with its
// material and comes back with it.

import { describe, expect, it, vi } from "vitest";

import type { HandshakeRecord, SlotCustody } from "@/lib/identity/store";

import { keyMaterialLeaving } from "./key-leaving";

const A = "11111111-1111-4111-8111-111111111111";
const record = {} as HandshakeRecord;

function custody(over: Partial<SlotCustody>): SlotCustody {
  return { seed: null, hasActor: true, backupBlob: null, handshakes: [{ id: "w-1", record }, { id: "w-2", record }], ...over };
}

describe("the key leaving this device", () => {
  it("a backed key (here without its seed): every write it holds material for is marked", async () => {
    const mark = vi.fn(async () => {});
    await keyMaterialLeaving({ custodyOf: async () => custody({}), mark })(A);
    expect(mark).toHaveBeenCalledWith(A, ["w-1", "w-2"]);
  });

  it("a key with its seed, no key, or no material: nothing is marked", async () => {
    const mark = vi.fn(async () => {});
    for (const over of [{ seed: Uint8Array.of(1) }, { hasActor: false }, { handshakes: [] }]) {
      await keyMaterialLeaving({ custodyOf: async () => custody(over), mark })(A);
    }
    expect(mark).not.toHaveBeenCalled();
  });
});
