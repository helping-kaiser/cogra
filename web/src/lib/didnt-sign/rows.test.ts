// The `Didn't sign` rows' custody (DidntSign.md:5, :45; SignOutConfirm.md:41;
// jakob's answers of 2026-12-11, seam 650): per account, newest first,
// surviving a reload, locked and restored with the draft, purged with it,
// swept on feed open, and an act closed while it signed asked after once.

import { IDBFactory } from "fake-indexeddb";
import { beforeEach, describe, expect, it } from "vitest";

import { readDraftCustody, removeDraftCustody, restoreDraftCustody } from "@/lib/compose/draft-custody";
import type { Expectation } from "@/lib/signing/intent";
import {
  addDidntSignRow,
  createDidntSignStore,
  forgetDidntSignRows,
  inFlightVerdict,
  listDidntSignRows,
  markDidntSignInFlight,
  noteKeyMaterialLeaving,
  reloadDidntSignForTests,
  resetDidntSignForTests,
  resolveDidntSignInFlight,
  sweepDidntSignRows,
  sweepVerdict,
  UNSTAGED_ROW_WINDOW_MS,
  updateDidntSignRow,
  writeFateOf,
  type NewDidntSignRow,
  type WriteFate,
} from "./rows";

const A = "11111111-1111-4111-8111-111111111111";
const B = "22222222-2222-4222-8222-222222222222";
const EXPECTATION: Expectation = { kind: "expectation", writes: [], netting: [] };
const T0 = 1_800_000_000_000;

function row(overrides: Partial<NewDidntSignRow> = {}): NewDidntSignRow {
  return {
    kind: "opinion",
    name: "A post about rivers",
    mark: { kind: "cover", url: null },
    pressedAt: T0,
    retry: { kind: "staged", writeIds: ["w-1"], expectation: EXPECTATION },
    ...overrides,
  };
}

/** A fate read that answers from a table, counting every read. */
function fates(table: Record<string, WriteFate>) {
  const asked: string[] = [];
  return {
    asked,
    fate: async (id: string): Promise<WriteFate> => {
      asked.push(id);
      return table[id] ?? "unknown";
    },
  };
}

let idb: IDBFactory;
beforeEach(() => {
  idb = new IDBFactory();
  resetDidntSignForTests(() => idb);
});

describe("a Didn't sign row", () => {
  it("stands newest first, by its press (DidntSign.md:5)", async () => {
    await addDidntSignRow(A, row({ name: "older", pressedAt: T0 }));
    await addDidntSignRow(A, row({ name: "newest", pressedAt: T0 + 2 }));
    await addDidntSignRow(A, row({ name: "middle", pressedAt: T0 + 1 }));
    // Two presses in one millisecond: the later written stands first.
    await addDidntSignRow(A, row({ name: "tied", pressedAt: T0 + 2 }));
    expect((await listDidntSignRows(A)).map((r) => r.name)).toEqual(["tied", "newest", "middle", "older"]);
  });

  it("survives a reload: a fresh store over the same custody reads it back", async () => {
    await createDidntSignStore({ idb: () => idb }).add(A, row(), "failed", null);
    const reopened = createDidntSignStore({ idb: () => idb });
    expect((await reopened.records(A)).map((r) => r.name)).toEqual(["A post about rivers"]);
    reloadDidntSignForTests();
    expect(await listDidntSignRows(A)).toHaveLength(1);
  });

  it("keeps what its Retry needs, the unstaged bytes included", async () => {
    const bytes = new Uint8Array([1, 2, 3]).buffer;
    await addDidntSignRow(
      A,
      row({ kind: "comment", retry: { kind: "unstaged", payload: { feeder: "reply", version: 1, data: { words: "hi", picture: bytes } } } }),
    );
    const [stored] = await listDidntSignRows(A);
    expect(stored!.retry.kind).toBe("unstaged");
    const data = (stored!.retry as unknown as { payload: { data: { words: string; picture: ArrayBuffer } } }).payload.data;
    expect(data.words).toBe("hi");
    expect([...new Uint8Array(data.picture)]).toEqual([1, 2, 3]);
  });

  it("belongs to the account that pressed it: hidden under another, there again when it returns (SignOutConfirm.md:41)", async () => {
    await addDidntSignRow(A, row());
    expect(await listDidntSignRows(B)).toEqual([]);
    await addDidntSignRow(B, row({ name: "B's" }));
    expect((await listDidntSignRows(A)).map((r) => r.name)).toEqual(["A post about rivers"]);
    expect((await listDidntSignRows(B)).map((r) => r.name)).toEqual(["B's"]);
  });

  it("never reads a record planted under its range for another account", async () => {
    const store = createDidntSignStore({ idb: () => idb });
    const id = await store.add(B, row(), "failed", null);
    // Copy B's record under A's key: its account field still says B.
    const raw = (await readDraftCustody(idb, B)).find((r) => r.key.endsWith(id))!;
    await restoreDraftCustody(idb, A, [{ key: `didntSign:${A}:${id}`, value: raw.value }]);
    expect(await listDidntSignRows(A)).toEqual([]);
  });

  it("changes its cause and its Retry, and leaves when taken", async () => {
    const id = await addDidntSignRow(A, row());
    await updateDidntSignRow(A, id, { state: "failedAgain" });
    expect((await listDidntSignRows(A))[0]!.state).toBe("failedAgain");
    const store = createDidntSignStore({ idb: () => idb });
    await store.remove(A, [{ id }]);
    expect(await listDidntSignRows(A)).toEqual([]);
  });
});

describe("custody: the rows are the draft's tier", () => {
  it("are read, removed and restored by the device lock's custody calls (DidntSign.md:45)", async () => {
    await addDidntSignRow(A, row({ name: "kept" }));
    await addDidntSignRow(B, row({ name: "other" }));
    const custody = await readDraftCustody(idb, A);
    expect(custody.map((r) => r.key).filter((k) => k.startsWith("didntSign:"))).toHaveLength(1);
    await removeDraftCustody(idb, A);
    reloadDidntSignForTests();
    expect(await listDidntSignRows(A)).toEqual([]);
    // Another account's rows are never touched by A's lock.
    expect(await listDidntSignRows(B)).toHaveLength(1);
    await restoreDraftCustody(idb, A, custody);
    reloadDidntSignForTests();
    expect((await listDidntSignRows(A)).map((r) => r.name)).toEqual(["kept"]);
  });

  it("restore never plants one account's rows in another's place", async () => {
    await addDidntSignRow(A, row());
    const custody = await readDraftCustody(idb, A);
    await removeDraftCustody(idb, A);
    await restoreDraftCustody(idb, B, custody);
    expect(await listDidntSignRows(B)).toEqual([]);
    expect(await listDidntSignRows(A)).toEqual([]);
  });

  it("are purged all at once by the don't-remember sign-out, and no other account's", async () => {
    await addDidntSignRow(A, row());
    await addDidntSignRow(A, row());
    await addDidntSignRow(B, row());
    await forgetDidntSignRows(A);
    expect(await listDidntSignRows(A)).toEqual([]);
    expect(await listDidntSignRows(B)).toHaveLength(1);
  });

});

describe("the sweep on feed open (DidntSign.md:45; seam 650 point 3)", () => {
  it("drops a taken row, drops an expired one for its card, and keeps one waiting or unanswered", async () => {
    await addDidntSignRow(A, row({ name: "taken", retry: { kind: "staged", writeIds: ["w-taken"], expectation: EXPECTATION } }));
    await addDidntSignRow(A, row({ kind: "profileChange", name: "expired", retry: { kind: "staged", writeIds: ["w-gone"], expectation: EXPECTATION } }));
    await addDidntSignRow(A, row({ name: "open", retry: { kind: "staged", writeIds: ["w-open"], expectation: EXPECTATION } }));
    await addDidntSignRow(A, row({ name: "silent", retry: { kind: "staged", writeIds: ["w-silent"], expectation: EXPECTATION } }));
    const { fate } = fates({ "w-taken": "taken", "w-gone": "expired", "w-open": "unconfirmed" });
    const expired = await sweepDidntSignRows(A, fate, T0 + 1000);
    expect(expired).toEqual([{ kind: "profileChange", name: "expired", at: T0 + 1000 }]);
    expect((await listDidntSignRows(A)).map((r) => r.name).sort()).toEqual(["open", "silent"]);
  });

  it("leaves a row with nothing staged about an hour after its press, and asks the server nothing for it", async () => {
    await addDidntSignRow(A, row({ kind: "comment", name: "reply", retry: { kind: "unstaged", payload: { feeder: "reply", version: 1, data: null } } }));
    const { fate, asked } = fates({});
    expect(await sweepDidntSignRows(A, fate, T0 + UNSTAGED_ROW_WINDOW_MS - 1)).toEqual([]);
    expect(await listDidntSignRows(A)).toHaveLength(1);
    expect(await sweepDidntSignRows(A, fate, T0 + UNSTAGED_ROW_WINDOW_MS)).toEqual([
      { kind: "comment", name: "reply", at: T0 + UNSTAGED_ROW_WINDOW_MS },
    ]);
    expect(await listDidntSignRows(A)).toEqual([]);
    expect(asked).toEqual([]);
  });

  it("is about one hour: 1200 epochs of 3 seconds (development.md STAGED_WRITE_GC_EPOCHS)", () => {
    expect(UNSTAGED_ROW_WINDOW_MS).toBe(60 * 60 * 1000);
  });

  it("never removes a row a Retry changed while the sweep was reading", async () => {
    const id = await addDidntSignRow(A, row({ retry: { kind: "staged", writeIds: ["w-old"], expectation: EXPECTATION } }));
    const fate = async (): Promise<WriteFate> => {
      // A Retry signs afresh meanwhile: the row now names new writes.
      await updateDidntSignRow(A, id, { retry: { kind: "staged", writeIds: ["w-new"], expectation: EXPECTATION } });
      return "expired";
    };
    await sweepDidntSignRows(A, fate, T0);
    expect(await listDidntSignRows(A)).toHaveLength(1);
  });

  it("decides by every write: taken only when all are, expired when any is", () => {
    const staged = { pressedAt: T0, retry: { kind: "staged" as const, writeIds: ["a", "b"], expectation: EXPECTATION } };
    expect(sweepVerdict(staged, ["taken", "open"], T0)).toBe("stay");
    expect(sweepVerdict(staged, ["taken", "taken"], T0)).toBe("taken");
    expect(sweepVerdict(staged, ["taken", "expired"], T0)).toBe("expired");
    expect(sweepVerdict(staged, ["unknown", "unknown"], T0)).toBe("stay");
  });

  it("reads a stagedWrite answer as a fate: relaying is taken, a null read is expired, no answer is unknown", () => {
    const view = (state: string) => ({
      kind: "success" as const,
      value: { id: "w", state, family: "STANCE", canonicalProposal: "", verifiedAct: null },
    });
    expect(writeFateOf(view("LANDED") as never)).toBe("taken");
    expect(writeFateOf(view("RELAYING") as never)).toBe("taken");
    expect(writeFateOf(view("EXPIRED") as never)).toBe("expired");
    expect(writeFateOf(view("APPROVAL_UNCONFIRMED") as never)).toBe("unconfirmed");
    // Pre-signed and waiting on the approval only its material can make.
    expect(writeFateOf(view("AWAITING_APPROVAL") as never)).toBe("approvable");
    expect(writeFateOf(view("SEALING") as never)).toBe("approvable");
    expect(writeFateOf(view("AWAITING_PRE_SIGN") as never)).toBe("open");
    expect(writeFateOf({ kind: "success", value: null })).toBe("expired");
    expect(writeFateOf({ kind: "failed", fault: "" } as never)).toBe("unknown");
  });
});

// jakob 2026-12-15 (DidntSign.md:47): a row whose Retry can never succeed
// because the pre-signature material of its write left this device with the
// key leaves; a row that can still be signed afresh stays.
describe("a row left with its key", () => {
  const staged = (...writeIds: string[]) => row({ retry: { kind: "staged", writeIds, expectation: EXPECTATION } });
  const holds = (...ids: string[]) => async (id: string) => ids.includes(id);

  it("is marked when the key leaves: only rows and entries staging a leaving write, the kept batch's too, and no other account's", async () => {
    const pre = await addDidntSignRow(A, staged("w-pre", "w-other"));
    const fresh = await addDidntSignRow(A, staged("w-fresh"));
    const kept = await addDidntSignRow(A, row({ kind: "keptBatch", retry: { kind: "kept", writeIds: ["w-kept"] } }));
    const unstaged = await addDidntSignRow(A, row({ retry: { kind: "unstaged", payload: { feeder: "f", version: 1, data: null } } }));
    const entry = await markDidntSignInFlight(A, staged("w-entry"));
    await addDidntSignRow(B, staged("w-pre"));
    await noteKeyMaterialLeaving(A, ["w-pre", "w-kept", "w-entry"]);
    const store = createDidntSignStore({ idb: () => idb });
    const lostOf = async (account: string) =>
      Object.fromEntries((await store.records(account)).map((r) => [r.id, r.lost]));
    expect(await lostOf(A)).toEqual({
      [pre]: ["w-pre"],
      [fresh]: undefined,
      [kept]: ["w-kept"],
      [unstaged]: undefined,
      [entry.id]: ["w-entry"],
    });
    expect(Object.values(await lostOf(B))).toEqual([undefined]);
  });

  it("leaves when the server holds its write as pre-signed and the material is not here — no read of the clock, no card", async () => {
    await addDidntSignRow(A, staged("w-1"));
    await noteKeyMaterialLeaving(A, ["w-1"]);
    expect(await sweepDidntSignRows(A, fates({ "w-1": "approvable" }).fate, T0, undefined, holds())).toEqual([]);
    expect(await listDidntSignRows(A)).toEqual([]);
  });

  it("stays while its write still waits for its pre-signature: once the key is restored it signs afresh", async () => {
    await addDidntSignRow(A, staged("w-1"));
    await noteKeyMaterialLeaving(A, ["w-1"]);
    await sweepDidntSignRows(A, fates({ "w-1": "open" }).fate, T0, undefined, holds());
    expect(await listDidntSignRows(A)).toHaveLength(1);
  });

  it("stays while its approval got no word back: the server still settles that one itself", async () => {
    await addDidntSignRow(A, staged("w-1"));
    await noteKeyMaterialLeaving(A, ["w-1"]);
    await sweepDidntSignRows(A, fates({ "w-1": "unconfirmed" }).fate, T0, undefined, holds());
    expect(await listDidntSignRows(A)).toHaveLength(1);
  });

  it("stays when the material is here after all (no purge followed the mark), or its store does not answer", async () => {
    await addDidntSignRow(A, staged("w-1"));
    await noteKeyMaterialLeaving(A, ["w-1"]);
    await sweepDidntSignRows(A, fates({ "w-1": "approvable" }).fate, T0, undefined, holds("w-1"));
    await sweepDidntSignRows(A, fates({ "w-1": "approvable" }).fate, T0, undefined, async () => {
      throw new Error("custody unreachable");
    });
    await sweepDidntSignRows(A, fates({ "w-1": "approvable" }).fate, T0);
    expect(await listDidntSignRows(A)).toHaveLength(1);
  });

  it("an unmarked row whose material was spent by an answer is not one: it stays for the server to expire", async () => {
    await addDidntSignRow(A, staged("w-1"));
    await sweepDidntSignRows(A, fates({ "w-1": "approvable" }).fate, T0, undefined, holds());
    expect(await listDidntSignRows(A)).toHaveLength(1);
  });

  it("taken or expired still decide first: the card stays the expiry's", async () => {
    await addDidntSignRow(A, row({ kind: "profileChange", retry: { kind: "staged", writeIds: ["w-1", "w-2"], expectation: EXPECTATION } }));
    await noteKeyMaterialLeaving(A, ["w-1"]);
    const expired = await sweepDidntSignRows(A, fates({ "w-1": "approvable", "w-2": "expired" }).fate, T0, undefined, holds());
    expect(expired.map((r) => r.kind)).toEqual(["profileChange"]);
  });

  it("the mark survives a later change of the row and the device lock's seal and restore", async () => {
    const id = await addDidntSignRow(A, staged("w-1"));
    await noteKeyMaterialLeaving(A, ["w-1"]);
    await updateDidntSignRow(A, id, { state: "failedAgain" });
    const sealed = await readDraftCustody(idb, A);
    await removeDraftCustody(idb, A);
    await restoreDraftCustody(idb, A, sealed);
    reloadDidntSignForTests();
    expect((await createDidntSignStore({ idb: () => idb }).records(A))[0].lost).toEqual(["w-1"]);
  });
});

describe("an act closed while it signed (seam 650 point 1)", () => {
  it("is no row while its runner is alive, and is never asked after by its own load", async () => {
    const entry = await markDidntSignInFlight(A, row());
    expect(await listDidntSignRows(A)).toEqual([]);
    const { fate, asked } = fates({ "w-1": "open" });
    expect(await resolveDidntSignInFlight(A, fate)).toEqual([]);
    expect(asked).toEqual([]);
    await entry.failed();
    expect((await listDidntSignRows(A)).map((r) => r.state)).toEqual(["failed"]);
  });

  it("leaves nothing when its runner says it was taken", async () => {
    const entry = await markDidntSignInFlight(A, row());
    await entry.taken();
    expect(await createDidntSignStore({ idb: () => idb }).records(A)).toEqual([]);
  });

  it("after a reload is asked after ONCE: taken goes, unanswered stands as no word back, open stands plain", async () => {
    await markDidntSignInFlight(A, row({ name: "taken", retry: { kind: "staged", writeIds: ["w-t"], expectation: EXPECTATION } }));
    await markDidntSignInFlight(A, row({ name: "silent", retry: { kind: "staged", writeIds: ["w-s"], expectation: EXPECTATION } }));
    await markDidntSignInFlight(A, row({ name: "open", retry: { kind: "staged", writeIds: ["w-o"], expectation: EXPECTATION } }));
    await markDidntSignInFlight(A, row({ name: "expired", kind: "profileChange", retry: { kind: "staged", writeIds: ["w-x"], expectation: EXPECTATION } }));
    reloadDidntSignForTests();
    const { fate, asked } = fates({ "w-t": "taken", "w-o": "open", "w-x": "expired" });
    const expired = await resolveDidntSignInFlight(A, fate);
    expect(expired.map((e) => [e.kind, e.name])).toEqual([["profileChange", "expired"]]);
    const rows = await listDidntSignRows(A);
    expect(Object.fromEntries(rows.map((r) => [r.name, r.state]))).toEqual({ silent: "noWordBack", open: "failed" });
    // Once: a second open asks nothing again.
    asked.length = 0;
    reloadDidntSignForTests();
    await resolveDidntSignInFlight(A, fate);
    expect(asked).toEqual([]);
  });

  it("with nothing staged, stands as a plain row after a reload, asking the server nothing", async () => {
    await markDidntSignInFlight(A, row({ retry: { kind: "unstaged", payload: { feeder: "picture", version: 1, data: null } } }));
    reloadDidntSignForTests();
    const { fate, asked } = fates({});
    await resolveDidntSignInFlight(A, fate);
    expect((await listDidntSignRows(A)).map((r) => r.state)).toEqual(["failed"]);
    expect(asked).toEqual([]);
  });

  it("is left to resolution, never to the sweep", async () => {
    await markDidntSignInFlight(A, row({ pressedAt: 0, retry: { kind: "none" } }));
    expect(await sweepDidntSignRows(A, fates({}).fate, T0)).toEqual([]);
    expect(await createDidntSignStore({ idb: () => idb }).records(A)).toHaveLength(1);
  });

  it("reads its writes' fates: any expired is expired, a lost answer is no word back", () => {
    expect(inFlightVerdict([])).toBe("failed");
    expect(inFlightVerdict(["taken"])).toBe("taken");
    expect(inFlightVerdict(["taken", "expired"])).toBe("expired");
    expect(inFlightVerdict(["unconfirmed"])).toBe("noWordBack");
    expect(inFlightVerdict(["open", "unknown"])).toBe("noWordBack");
    expect(inFlightVerdict(["open"])).toBe("failed");
  });
});
