// The kept batch's row on Didn't sign (DidntSign.md:13, :37, :61;
// KeptPicksSeal.md:33, :67): its Retry signs the whole batch again, its
// landing counts the batch and drops its picks, its wait rings the targets.

import { createElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { Outcome } from "@/lib/api/outcome";
import {
  feederOf,
  registerDidntSignFeeder,
  resetDidntSignRetryForTests,
  retryDidntSignRow,
} from "@/lib/didnt-sign/retry";
import type { DidntSignRow } from "@/lib/didnt-sign/rows";
import { tokenStore } from "@/lib/session/token-store";
import type { Expectation } from "@/lib/signing/intent";
import { resetCarriedSnackbarForTests } from "@/lib/ui/carried-snackbar";
import { startMswServer } from "@/test/msw";
import { refreshOvertaken } from "@/test/no-token-tab";
import { renderWithProviders } from "@/test/providers";

import { keptBatchPayload, keptBatchSigning, resetKeptBatchForTests } from "./kept-batch";
import { KeptBatchRowSync, keptBatchFeeder, keptBatchKindHooks } from "./kept-batch-row";
import { keepPick, listKeptPicks } from "./kept-picks";
import type { KeptBatchProgress, KeptEntry, StanceCommit } from "./stance-data";
import { createStubStanceData } from "./stub-stance-data";

const server = startMswServer();

const ADA = { kind: "post" as const, id: "post-ada" };
const MIRA = { kind: "profile" as const, id: "user-mira" };
const BATCH: readonly KeptEntry[] = [
  { target: ADA, pick: { pDirected: 0.1, pInterest: 0.1 } },
  { target: MIRA, pick: { pDirected: 0.55, pInterest: 0.2 } },
];
const EXPECTED: Expectation = { kind: "expectation", writes: [], netting: [] };

const row = (overrides: Partial<DidntSignRow> = {}): DidntSignRow => ({
  id: "row-1",
  kind: "keptBatch",
  name: "2 kept picks",
  mark: { kind: "keptBatch" },
  pressedAt: 0,
  state: "failed",
  retry: { kind: "kept", writeIds: [], payload: keptBatchPayload(BATCH) },
  ...overrides,
});

function feederWith(outcome: Outcome<StanceCommit>, account: string | null = "u1") {
  const commit = vi.fn(async (entries: readonly KeptEntry[], progress?: KeptBatchProgress) => {
    void entries;
    await progress?.staged(["w-fresh"], EXPECTED);
    return outcome;
  });
  return { commit, feeder: keptBatchFeeder({ activeAccount: () => account, commit }) };
}

beforeEach(async () => {
  tokenStore.save({ accessToken: "a", refreshToken: "r", accountId: "u1" });
  await keepPick("u1", ADA, BATCH[0]!.pick);
  await keepPick("u1", MIRA, BATCH[1]!.pick);
});

afterEach(() => {
  resetKeptBatchForTests();
  resetDidntSignRetryForTests();
  resetCarriedSnackbarForTests();
  tokenStore.clear();
});

describe("the kept batch's fresh signing from its row", () => {
  it("signs the row's whole batch, its writes staged on the row before the signature", async () => {
    const { commit, feeder } = feederWith({ kind: "success", value: { records: 2 } });
    const staged = vi.fn(async () => {});
    expect(await feeder.signAfresh(row(), { account: "u1", staged })).toBe("taken");
    expect(commit).toHaveBeenCalledTimes(1);
    expect(commit.mock.calls[0]![0]).toEqual(BATCH);
    expect(staged).toHaveBeenCalledWith(["w-fresh"], EXPECTED);
  });

  it("no answer is unanswered, so the page asks the fates (DidntSign.md:61); a refusal is not through", async () => {
    const lost = feederWith({ kind: "failed", cause: new Error("offline") });
    expect(await lost.feeder.signAfresh(row(), { account: "u1", staged: async () => {} })).toBe("unanswered");
    const refused = feederWith({ kind: "refused", errors: [{ code: "WRITE_RULE_FAILED", message: "limit", field: null }] });
    expect(await refused.feeder.signAfresh(row(), { account: "u1", staged: async () => {} })).toBe("failedAgain");
  });

  it("a commit that throws is unanswered, and leaves one line without its words", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const feeder = keptBatchFeeder({
      activeAccount: () => "u1",
      commit: () => Promise.reject(new TypeError("secret-words")),
    });
    expect(await feeder.signAfresh(row(), { account: "u1", staged: async () => {} })).toBe("unanswered");
    expect(warn.mock.calls).toEqual([["cogra: a kept batch's fresh signing failed (TypeError)"]]);
    warn.mockRestore();
  });

  it("never signs under another account, or a row whose picks this build cannot read", async () => {
    const other = feederWith({ kind: "success", value: { records: 2 } }, "u2");
    expect(await other.feeder.signAfresh(row(), { account: "u1", staged: async () => {} })).toBe("failedAgain");
    expect(other.commit).not.toHaveBeenCalled();
    const mine = feederWith({ kind: "success", value: { records: 2 } });
    const unread = row({ retry: { kind: "kept", writeIds: [] } });
    expect(await mine.feeder.signAfresh(unread, { account: "u1", staged: async () => {} })).toBe("failedAgain");
    expect(mine.commit).not.toHaveBeenCalled();
  });

  it("goes through the page's Retry: a kept row with nothing staged signs afresh, and is restaged", async () => {
    const { commit, feeder } = feederWith({ kind: "success", value: { records: 2 } });
    registerDidntSignFeeder(feeder);
    const restage = vi.fn(async () => {});
    const answer = await retryDidntSignRow(row(), {
      account: "u1",
      signer: { signAgain: vi.fn() },
      pending: async () => ({ kind: "success", value: [] }),
      restage,
    });
    expect(answer).toBe("taken");
    expect(commit).toHaveBeenCalledTimes(1);
    expect(restage).toHaveBeenCalledWith(["w-fresh"], EXPECTED);
  });
});

// The commit takes its account as it starts, and a tab that holds no token
// asks its refresh first: what that ends in is who the batch would sign as.
describe("the kept batch's fresh signing from a tab that holds no token", () => {
  it("commits nothing where another account signs in under the refresh", async () => {
    server.use(refreshOvertaken(tokenStore, "u2"));
    const stanceData = createStubStanceData();
    const commitBatch = vi.spyOn(stanceData, "commitBatch");
    renderWithProviders(createElement(KeptBatchRowSync), { store: tokenStore, stanceData });
    tokenStore.clear();
    window.localStorage.setItem("cogra.activeAccount", "u1");
    window.localStorage.setItem("cogra.refreshToken", "refresh-u1");
    await feederOf(row())!.signAfresh(row(), { account: "u1", staged: async () => {} });
    expect(tokenStore.activeAccountId()).toBe("u2");
    expect(commitBatch).not.toHaveBeenCalled();
  });
});

describe("the kept batch row's landing and wait", () => {
  it("counts the batch in the landing's snackbar (KeptPicksSeal.md:33)", () => {
    const snackbar = keptBatchKindHooks.snackbar;
    expect(typeof snackbar === "function" ? snackbar(row()) : snackbar).toBe("Signed 2 things, still settling.");
  });

  it("lands: the batch's picks are kept no longer", async () => {
    keptBatchKindHooks.landed?.(row(), "u1");
    await vi.waitFor(async () => expect(await listKeptPicks("u1")).toEqual([]));
  });

  it("rings each target while the Retry signs, until it answers (KeptPicksSeal.md:67)", () => {
    const release = keptBatchKindHooks.signing?.(row(), "u1");
    expect(keptBatchSigning(ADA)).toBe(true);
    expect(keptBatchSigning(MIRA)).toBe(true);
    release?.();
    expect(keptBatchSigning(ADA)).toBe(false);
  });
});
