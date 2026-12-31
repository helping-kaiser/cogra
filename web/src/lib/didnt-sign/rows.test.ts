// The `Didn't sign` rows' custody (DidntSign.md:5, :67; SignOutConfirm.md:41;
// jakob's answers of 2026-12-11, seam 650): per account, newest first,
// surviving a reload, locked and restored with the draft, purged with it,
// swept on feed open, and an act closed while it signed asked after once.

import { IDBFactory } from "fake-indexeddb";
import { beforeEach, describe, expect, it } from "vitest";

import { readDraftCustody, removeDraftCustody, restoreDraftCustody } from "@/lib/compose/draft-custody";
import type { Expectation } from "@/lib/signing/intent";
import {
  addDidntSignRow,
  closedOfflineVerdict,
  createDidntSignStore,
  forgetDidntSignRows,
  inFlightVerdict,
  listDidntSignRows,
  markDidntSignInFlight,
  reloadDidntSignForTests,
  removeDidntSignRow,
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
  // A row an earlier build kept holds the one name; its card quotes that.
  it("a_row_with_no_name_of_its_own_for_the_card_gives_the_card_its_name", async () => {
    await addDidntSignRow(A, row({ kind: "edit", name: "Kept before" }));
    const expired = await sweepDidntSignRows(A, async () => "expired");
    expect(expired).toMatchObject([{ kind: "edit", name: "Kept before" }]);
  });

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

describe("what a row keeps of its approval (DidntSign.md:83)", () => {
  const known = async () => (await listDidntSignRows(A))[0]!.approvalNeverLeft;

  it("the signer's word that it never left, through a reload and a lock, until something says otherwise", async () => {
    const id = await addDidntSignRow(A, row({ approvalNeverLeft: true }));
    reloadDidntSignForTests();
    expect(await known()).toBe(true);
    const custody = await readDraftCustody(idb, A);
    await removeDraftCustody(idb, A);
    await restoreDraftCustody(idb, A, custody);
    expect(await known()).toBe(true);
    // A new cause alone leaves it.
    await updateDidntSignRow(A, id, { state: "failedAgain" });
    expect(await known()).toBe(true);
    await updateDidntSignRow(A, id, { approvalNeverLeft: false });
    expect(await known()).toBeUndefined();
    await updateDidntSignRow(A, id, { approvalNeverLeft: true });
    expect(await known()).toBe(true);
  });

  it("said of the writes it was said of: new ones on the row, and nothing is known", async () => {
    const id = await addDidntSignRow(A, row({ approvalNeverLeft: true }));
    expect(await known()).toBe(true);
    await updateDidntSignRow(A, id, { retry: { kind: "staged", writeIds: ["w-new"], expectation: EXPECTATION } });
    expect(await known()).toBeUndefined();
  });
});

describe("custody: the rows are the draft's tier", () => {
  it("are read, removed and restored by the device lock's custody calls (DidntSign.md:67)", async () => {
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

describe("the sweep on feed open (DidntSign.md:31; seam 650 point 3)", () => {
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

  describe("asked for one row alone", () => {
    const two = async () => ({
      one: await addDidntSignRow(A, row({ name: "one", retry: { kind: "staged", writeIds: ["w-one"], expectation: EXPECTATION } })),
      other: await addDidntSignRow(A, row({ name: "other", retry: { kind: "staged", writeIds: ["w-other"], expectation: EXPECTATION } })),
    });

    it("asks after no other row and leaves every other standing", async () => {
      const { one } = await two();
      const { fate, asked } = fates({ "w-one": "expired", "w-other": "expired" });
      expect((await sweepDidntSignRows(A, fate, T0, undefined, one)).map((card) => card.name)).toEqual(["one"]);
      expect(asked).toEqual(["w-one"]);
      expect((await listDidntSignRows(A)).map((r) => r.name)).toEqual(["other"]);
    });

    it("beside the feed's sweep at once each row is answered for by one of the two", async () => {
      const { one } = await two();
      const { fate } = fates({ "w-one": "expired", "w-other": "expired" });
      const swept = await Promise.all([sweepDidntSignRows(A, fate, T0, undefined, one), sweepDidntSignRows(A, fate, T0)]);
      expect(swept.flat().map((card) => card.name).sort()).toEqual(["one", "other"]);
      expect(await listDidntSignRows(A)).toEqual([]);
    });

    it("raises no card where the row could not be removed: it stands for the next sweep", async () => {
      const { one } = await two();
      const { fate } = fates({ "w-one": "expired" });
      const closed = async (id: string) => {
        const answer = await fate(id);
        resetDidntSignForTests(() => {
          throw new Error("no store");
        });
        return answer;
      };
      await expect(sweepDidntSignRows(A, closed, T0, undefined, one)).rejects.toThrow();
      resetDidntSignForTests(() => idb);
      expect((await listDidntSignRows(A)).map((r) => r.name).sort()).toEqual(["one", "other"]);
    });
  });

  // DidntSign.md:87: a dropped row "turns into no did-not-land card".
  it("raises no card for a row dropped while it was reading, and does for the one beside it", async () => {
    const id = await addDidntSignRow(A, row({ name: "dropped" }));
    await addDidntSignRow(A, row({ name: "expired" }));
    const fate = async (): Promise<WriteFate> => {
      await removeDidntSignRow(A, id);
      return "expired";
    };
    expect((await sweepDidntSignRows(A, fate, T0)).map((card) => card.name)).toEqual(["expired"]);
    expect(await listDidntSignRows(A)).toEqual([]);
  });

  it("decides by every write: taken only when all are, expired when any is", () => {
    const staged = {
      kind: "opinion" as const,
      pressedAt: T0,
      retry: { kind: "staged" as const, writeIds: ["a", "b"], expectation: EXPECTATION },
    };
    expect(sweepVerdict(staged, ["taken", "open"], T0)).toBe("stay");
    expect(sweepVerdict(staged, ["taken", "taken"], T0)).toBe("taken");
    expect(sweepVerdict(staged, ["taken", "expired"], T0)).toBe("expired");
    expect(sweepVerdict(staged, ["unknown", "unknown"], T0)).toBe("stay");
  });

  // DidntSign.md:31 (jakob 2026-12-11): a post's or a profile change's row
  // stands about an hour from its press, whether or not anything of it reached
  // the server, then turns into its did-not-land card. Past the hour a staged
  // row of those kinds whose every write still waits expires; a write taken or
  // a read with no answer keeps it, and no other kind expires so.
  it("expires a post's or a profile change's staged row past the hour while its writes still wait", () => {
    const later = T0 + UNSTAGED_ROW_WINDOW_MS;
    for (const kind of ["post", "profileChange"] as const) {
      const staged = { kind, pressedAt: T0, retry: { kind: "staged" as const, writeIds: ["a", "b"], expectation: EXPECTATION } };
      expect(sweepVerdict(staged, ["open", "unconfirmed"], later)).toBe("expired");
      expect(sweepVerdict(staged, ["open", "open"], later - 1)).toBe("stay");
      expect(sweepVerdict(staged, ["taken", "open"], later)).toBe("stay");
      expect(sweepVerdict(staged, ["open", "unknown"], later)).toBe("stay");
    }
    for (const kind of ["opinion", "comment", "edit", "vouch", "walkBack"] as const) {
      const staged = { kind, pressedAt: T0, retry: { kind: "staged" as const, writeIds: ["a"], expectation: EXPECTATION } };
      expect(sweepVerdict(staged, ["open"], later)).toBe("stay");
    }
  });

  // ComposeExpired.md:13: the rest of a part-landed press is a tag's or a
  // citation's own notice; the post is out, so no card says it did not land.
  describe("the rest of a press that landed in part", () => {
    const rest = (): NewDidntSignRow =>
      row({
        kind: "post",
        name: "The long way home",
        retry: { kind: "staged", writeIds: ["p", "t", "c"], expectation: EXPECTATION },
        restActs: [null, { kind: "tag", name: '#saltmaps on "The long way home"' }, { kind: "citation", name: "Tide tables" }],
      });
    const swept = async (table: Record<string, WriteFate>) => {
      await addDidntSignRow(A, rest());
      return sweepDidntSignRows(A, fates(table).fate, T0);
    };

    it("is one row per press: written again for the same writes it takes the standing row's place", async () => {
      const first = await addDidntSignRow(A, { ...rest(), state: "failed" });
      const other = await addDidntSignRow(A, { ...rest(), retry: { kind: "staged", writeIds: ["p2", "t2", "c2"], expectation: EXPECTATION } });
      const again = await addDidntSignRow(A, { ...rest(), pressedAt: T0 + 5, state: "noWordBack" });
      expect(again).toBe(first);
      const rows = await listDidntSignRows(A);
      expect(rows.map(({ id }) => id).sort()).toEqual([first, other].sort());
      // The press is the one it was: its age stands, its cause is the last one read.
      expect(rows.find(({ id }) => id === first)).toMatchObject({ pressedAt: T0, state: "noWordBack" });
      // Another account's press with those ids is its own.
      expect(await addDidntSignRow(B, rest())).not.toBe(first);
      expect(await listDidntSignRows(A)).toHaveLength(2);
    });

    it("turns into one card for each act of it that expired, and never the post's", async () => {
      expect(await swept({ p: "taken", t: "expired", c: "expired" })).toEqual([
        { kind: "tag", name: '#saltmaps on "The long way home"', at: T0, write: "t" },
        { kind: "citation", name: "Tide tables", at: T0, write: "c" },
      ]);
      expect(await listDidntSignRows(A)).toEqual([]);
    });

    it("raises no card for an act that landed", async () => {
      expect(await swept({ p: "taken", t: "taken", c: "expired" })).toEqual([{ kind: "citation", name: "Tide tables", at: T0, write: "c" }]);
    });

    it("stands while any act of it may still be signed, or was not read", async () => {
      expect(await swept({ p: "taken", t: "expired", c: "open" })).toEqual([]);
      expect(await listDidntSignRows(A)).toHaveLength(1);
      expect(await sweepDidntSignRows(A, fates({ p: "taken", t: "expired" }).fate, T0)).toEqual([]);
      expect(await listDidntSignRows(A)).toHaveLength(1);
    });

    it("raises the post's card alone once the post itself expired too (ComposeExpired.md:21)", async () => {
      expect(await swept({ p: "expired", t: "expired", c: "expired" })).toEqual([
        { kind: "post", name: "The long way home", at: T0 },
      ]);
    });

    it("leaves with no card once all of it is taken", async () => {
      expect(await swept({ p: "taken", t: "taken", c: "taken" })).toEqual([]);
      expect(await listDidntSignRows(A)).toEqual([]);
    });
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
    expect(writeFateOf(view("AWAITING_APPROVAL") as never)).toBe("open");
    expect(writeFateOf({ kind: "success", value: null })).toBe("expired");
    expect(writeFateOf({ kind: "failed", fault: "" } as never)).toBe("unknown");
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

  // DidntSign.md:61: at the close, only an approval sent and unanswered is
  // no word back; a read with no answer proves nothing and stays the plain row.
  it("at the close, reads no word back only for an approval sent and unanswered", () => {
    expect(closedOfflineVerdict([])).toBe("failed");
    expect(closedOfflineVerdict(["taken", "taken"])).toBe("taken");
    expect(closedOfflineVerdict(["unconfirmed", "expired"])).toBe("expired");
    expect(closedOfflineVerdict(["taken", "unconfirmed"])).toBe("noWordBack");
    expect(closedOfflineVerdict(["open", "unconfirmed"])).toBe("noWordBack");
    expect(closedOfflineVerdict(["open", "open"])).toBe("failed");
    expect(closedOfflineVerdict(["unknown", "unknown"])).toBe("failed");
    expect(closedOfflineVerdict(["taken", "open"])).toBe("failed");
  });
});
