// The kept picks' batch after its seal closed (KeptPicksSeal.md:61-67,
// Settings.md:217, DidntSign.md:13, SigningAfterClose.md): the runner owns the
// signing and its account; the seal, the rings and its Didn't sign row read it.

import { expiredCardsOf, resetExpiredCardsForTests } from "@/lib/didnt-sign/expired-cards";
import { act } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { Outcome } from "@/lib/api/outcome";
import { tokenStore } from "@/lib/session/token-store";
import {
  addDidntSignRow,
  listDidntSignRows,
  reloadDidntSignForTests,
  resolveDidntSignInFlight,
  type WriteFate,
} from "@/lib/didnt-sign/rows";
import type { Expectation } from "@/lib/signing/intent";
import {
  closeKeptBatchSeal,
  holdKeptBatchRings,
  keptBatchEntriesOf,
  keptBatchPayload,
  keptBatchRowsSettledForTests,
  keptBatchSigning,
  readKeptBatch,
  registerKeptBatchFateReader,
  resetKeptBatchForTests,
  signKeptBatch,
} from "./kept-batch";
import { keepPick, listKeptPicks } from "./kept-picks";
import { resetSettlingForTests } from "./settling";
import type { KeptBatchProgress, KeptEntry, StanceCommit } from "./stance-data";

const EXPECTED: Expectation = { kind: "expectation", writes: [], netting: [] };

const ADA = { kind: "post" as const, id: "post-ada" };
const MIRA = { kind: "profile" as const, id: "user-mira" };
const OTHER = { kind: "post" as const, id: "post-other" };
const BATCH: readonly KeptEntry[] = [
  { target: ADA, pick: { pDirected: 0.1, pInterest: 0.1 } },
  { target: MIRA, pick: { pDirected: 0.55, pInterest: 0.2 } },
];

const signInAs = (accountId: string) =>
  tokenStore.save({ accessToken: `access-${accountId}`, refreshToken: `refresh-${accountId}`, accountId });

const TAKEN: Outcome<StanceCommit> = { kind: "success", value: { records: 2 } };
const NO_ANSWER: Outcome<StanceCommit> = { kind: "failed", cause: new Error("offline") };

/** A commit the test answers when it chooses. */
function held() {
  const answers: ((outcome: Outcome<StanceCommit>) => void)[] = [];
  let given: KeptBatchProgress | undefined;
  const commit = vi.fn((entries: readonly KeptEntry[], progress?: KeptBatchProgress) => {
    void entries;
    given = progress;
    return new Promise<Outcome<StanceCommit>>((resolve) => {
      answers.push(resolve);
    });
  });
  const answer = async (outcome: Outcome<StanceCommit>) => {
    await act(async () => {
      answers.shift()?.(outcome);
    });
  };
  return { commit, answer, progress: () => given };
}

beforeEach(async () => {
  resetKeptBatchForTests();
  resetSettlingForTests();
  signInAs("u1");
  await keepPick("u1", ADA, BATCH[0].pick);
  await keepPick("u1", MIRA, BATCH[1].pick);
});

describe("the kept batch while its seal is open", () => {
  it("answers the seal, keeps nothing, and a taken batch drops its picks", async () => {
    const { commit, answer } = held();
    const signing = signKeptBatch(commit, BATCH);
    expect(readKeptBatch()).toMatchObject({ kind: "signing", closed: false });
    // An open seal carries its own wait: no target row reads Signing….
    expect(keptBatchSigning(ADA)).toBe(false);
    await answer(TAKEN);
    expect(await signing).toEqual(TAKEN);
    expect(readKeptBatch()).toBeNull();
    expect(await listKeptPicks("u1")).toEqual([]);
  });

  it("leaves a failure to the seal's own states, every pick still kept", async () => {
    const { commit, answer } = held();
    const signing = signKeptBatch(commit, BATCH);
    await answer(NO_ANSWER);
    expect(await signing).toEqual(NO_ANSWER);
    expect(readKeptBatch()).toBeNull();
    expect(await listKeptPicks("u1")).toHaveLength(2);
  });
});

describe("the kept batch after its seal closed", () => {
  it("reads Signing… on each target's row while it signs, and nowhere else (KeptPicksSeal.md:61)", async () => {
    const { commit, answer } = held();
    void signKeptBatch(commit, BATCH);
    closeKeptBatchSeal();
    expect(keptBatchSigning(ADA)).toBe(true);
    expect(keptBatchSigning(MIRA)).toBe(true);
    expect(keptBatchSigning(OTHER)).toBe(false);
    await answer(TAKEN);
    expect(keptBatchSigning(ADA)).toBe(false);
  });

  it("lands a taken batch: its picks are kept no longer, and no line stands", async () => {
    const { commit, answer } = held();
    void signKeptBatch(commit, BATCH);
    closeKeptBatchSeal();
    await answer(TAKEN);
    expect(readKeptBatch()).toBeNull();
    await vi.waitFor(async () => expect(await listKeptPicks("u1")).toEqual([]));
  });

  // KeptPicksSeal.md:65, DidntSign.md:13: a closed batch that does not go
  // through stands as ONE row on Didn't sign, never a line elsewhere.
  it("stands as one row on Didn't sign when it does not go through, every pick still kept (KeptPicksSeal.md:65)", async () => {
    const { commit, answer } = held();
    void signKeptBatch(commit, BATCH);
    closeKeptBatchSeal();
    await answer(NO_ANSWER);
    await keptBatchRowsSettledForTests();
    expect(readKeptBatch()).toBeNull();
    expect(keptBatchSigning(ADA)).toBe(false);
    expect(await listKeptPicks("u1")).toHaveLength(2);
    const rows = await listDidntSignRows("u1");
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      kind: "keptBatch",
      name: "2 kept picks",
      mark: { kind: "keptBatch" },
      state: "failed",
      retry: { kind: "kept", writeIds: [] },
    });
    expect(keptBatchEntriesOf(rows[0]!)).toEqual(BATCH);
  });

  it("names a batch of one 1 kept pick (DidntSign.md:13)", async () => {
    const { commit, answer } = held();
    void signKeptBatch(commit, [BATCH[0]!]);
    closeKeptBatchSeal();
    await answer(NO_ANSWER);
    await keptBatchRowsSettledForTests();
    expect((await listDidntSignRows("u1"))[0]!.name).toBe("1 kept pick");
  });

  it("a batch that staged: its row asks that same signing again (staged, with its picks)", async () => {
    const { commit, answer, progress } = held();
    void signKeptBatch(commit, BATCH);
    closeKeptBatchSeal();
    await act(async () => {
      await progress()?.staged(["w-1", "w-2"], EXPECTED);
    });
    await answer({ kind: "refused", errors: [{ code: "WRITE_RULE_FAILED", message: "limit", field: null }] });
    await keptBatchRowsSettledForTests();
    const [row] = await listDidntSignRows("u1");
    expect(row).toMatchObject({ state: "failed", retry: { kind: "staged", writeIds: ["w-1", "w-2"], expectation: EXPECTED } });
    expect(keptBatchEntriesOf(row!)).toEqual(BATCH);
  });

  it("is written down at Close, no row while it still signs", async () => {
    const { commit } = held();
    void signKeptBatch(commit, BATCH);
    closeKeptBatchSeal();
    await keptBatchRowsSettledForTests();
    expect(await listDidntSignRows("u1")).toEqual([]);
  });

  it("taken: no row, and a kept-batch row of the account leaves with it (DidntSign.md:67)", async () => {
    await addDidntSignRow("u1", {
      kind: "keptBatch",
      name: "2 kept picks",
      mark: { kind: "keptBatch" },
      pressedAt: 1,
      state: "failed",
      retry: { kind: "kept", writeIds: [], payload: keptBatchPayload(BATCH) },
    });
    const { commit, answer } = held();
    void signKeptBatch(commit, BATCH);
    closeKeptBatchSeal();
    await answer(TAKEN);
    await keptBatchRowsSettledForTests();
    expect(await listDidntSignRows("u1")).toEqual([]);
  });

  it("compose_expired_md_17_expired: the row leaves and the picks' card arrives on the feed", async () => {
    resetExpiredCardsForTests();
    const { commit, answer } = held();
    void signKeptBatch(commit, BATCH);
    closeKeptBatchSeal();
    await answer({ kind: "refused", errors: [{ code: "STAGED_WRITE_EXPIRED", message: "gone", field: null }] });
    await keptBatchRowsSettledForTests();
    expect(await listDidntSignRows("u1")).toEqual([]);
    expect(await listKeptPicks("u1")).toHaveLength(2);
    expect(expiredCardsOf("u1").map((card) => [card.kind, card.name])).toEqual([["keptBatch", "2 kept picks"]]);
  });

  it("never a row while the seal stands open", async () => {
    const { commit, answer } = held();
    void signKeptBatch(commit, BATCH);
    await answer(NO_ANSWER);
    await keptBatchRowsSettledForTests();
    expect(await listDidntSignRows("u1")).toEqual([]);
  });

  it("refuses a second batch while one still signs", async () => {
    const { commit, answer } = held();
    const first = signKeptBatch(commit, BATCH);
    closeKeptBatchSeal();
    const second = signKeptBatch(commit, BATCH);
    expect(commit).toHaveBeenCalledTimes(1);
    await answer(TAKEN);
    expect(await second).toEqual(await first);
  });
});

// DidntSign.md:61 (jakob 2026-12-11) and seam 673: a closed batch with no
// answer is asked after once by its writes' fates.
describe("a closed batch that ends with no answer", () => {
  /** The accounts its writes were asked after as. */
  const owners = new Set<string | undefined>();
  beforeEach(() => owners.clear());

  async function closedOffline(fates: Record<string, WriteFate | Error>) {
    const asked: string[] = [];
    registerKeptBatchFateReader(async (id, owner) => {
      asked.push(id);
      owners.add(owner);
      const fate = fates[id] ?? "open";
      if (fate instanceof Error) throw fate;
      return fate;
    });
    const { commit, answer, progress } = held();
    void signKeptBatch(commit, BATCH);
    closeKeptBatchSeal();
    await act(async () => {
      await progress()?.staged(["w-1", "w-2"], EXPECTED);
    });
    await answer(NO_ANSWER);
    await keptBatchRowsSettledForTests();
    return asked;
  }

  it("an approval sent and unanswered: the row reads no word back", async () => {
    expect(await closedOffline({ "w-1": "unconfirmed", "w-2": "unconfirmed" })).toEqual(["w-1", "w-2"]);
    expect((await listDidntSignRows("u1"))[0]!.state).toBe("noWordBack");
  });

  it("asks after its writes as the account that pressed", async () => {
    await closedOffline({});
    expect([...owners]).toEqual(["u1"]);
  });

  it("never sent: the plain row", async () => {
    await closedOffline({ "w-1": "open", "w-2": "open" });
    expect((await listDidntSignRows("u1"))[0]!.state).toBe("failed");
  });

  it("the lookup unreachable: the plain row, the leg unknowable", async () => {
    await closedOffline({ "w-1": new Error("offline"), "w-2": new Error("offline") });
    expect((await listDidntSignRows("u1"))[0]!.state).toBe("failed");
  });

  it("taken after all: no row, the picks land", async () => {
    await closedOffline({ "w-1": "taken", "w-2": "taken" });
    expect(await listDidntSignRows("u1")).toEqual([]);
    await vi.waitFor(async () => expect(await listKeptPicks("u1")).toEqual([]));
  });

  it("expired meanwhile: no row, the picks' card instead (ComposeExpired.md:17)", async () => {
    resetExpiredCardsForTests();
    await closedOffline({ "w-1": "expired", "w-2": "unconfirmed" });
    expect(await listDidntSignRows("u1")).toEqual([]);
    expect(expiredCardsOf("u1").map((card) => card.kind)).toEqual(["keptBatch"]);
  });
});

// SigningAfterClose.md:37-45: the tab closed while the batch signed; the next
// load asks once.
describe("a batch left in flight by an earlier load", () => {
  it("becomes what the server says: no word back as that row", async () => {
    const { commit, progress } = held();
    void signKeptBatch(commit, BATCH);
    closeKeptBatchSeal();
    await act(async () => {
      await progress()?.staged(["w-1"], EXPECTED);
    });
    await keptBatchRowsSettledForTests();
    reloadDidntSignForTests();
    await resolveDidntSignInFlight("u1", async () => "unconfirmed");
    const [row] = await listDidntSignRows("u1");
    expect(row).toMatchObject({ kind: "keptBatch", name: "2 kept picks", state: "noWordBack" });
  });
});

// auth.md "Multi-account device custody".
describe("the kept batch belongs to the account that pressed", () => {
  it("writes its row under the owner only, even once the tab has switched", async () => {
    const { commit, answer } = held();
    void signKeptBatch(commit, BATCH);
    signInAs("u2");
    closeKeptBatchSeal("u1");
    expect(keptBatchSigning(ADA)).toBe(false);
    await answer(NO_ANSWER);
    await keptBatchRowsSettledForTests();
    expect(await listDidntSignRows("u2")).toEqual([]);
    expect(await listDidntSignRows("u1")).toHaveLength(1);
  });

  it("never hands another account's press the batch still in flight for the owner", async () => {
    const a = held();
    void signKeptBatch(a.commit, BATCH);
    closeKeptBatchSeal();
    signInAs("u2");
    const b = held();
    const theirs = signKeptBatch(b.commit, [{ target: OTHER, pick: BATCH[0].pick }]);
    expect(b.commit).toHaveBeenCalledTimes(1);
    expect(keptBatchSigning(ADA)).toBe(false);
    await b.answer(NO_ANSWER);
    expect(await theirs).toEqual(NO_ANSWER);
    await a.answer(TAKEN);
    signInAs("u1");
    expect(readKeptBatch()).toBeNull();
  });

  it("drops the owner's picks when taken under another account, and lands nothing on that account", async () => {
    const { commit, answer } = held();
    void signKeptBatch(commit, BATCH);
    closeKeptBatchSeal();
    signInAs("u2");
    await answer(TAKEN);
    await vi.waitFor(async () => expect(await listKeptPicks("u1")).toEqual([]));
    expect(readKeptBatch()).toBeNull();
  });
});

// KeptPicksSeal.md:67: each target's wait is the closed ring while the row's Retry signs.
describe("the row's Retry wait", () => {
  it("rings the batch's targets until released", () => {
    const release = holdKeptBatchRings("u1", BATCH);
    expect(keptBatchSigning(ADA)).toBe(true);
    expect(keptBatchSigning(OTHER)).toBe(false);
    signInAs("u2");
    expect(keptBatchSigning(ADA)).toBe(false);
    signInAs("u1");
    release();
    expect(keptBatchSigning(ADA)).toBe(false);
  });

  it("reads a payload of another shape as no picks", () => {
    expect(keptBatchEntriesOf({ retry: { kind: "kept", writeIds: [] } })).toBeNull();
    expect(
      keptBatchEntriesOf({ retry: { kind: "kept", writeIds: [], payload: { feeder: "keptBatch", version: 99, data: {} } } }),
    ).toBeNull();
  });
});
