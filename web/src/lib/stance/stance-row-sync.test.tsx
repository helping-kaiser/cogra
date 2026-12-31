// What an opinion's, a walk-back's and a vouch's row does on the page
// (DidntSign.md:33-37; ApprovePad.md:37): its Retry asks the same writes
// again, or signs afresh only when nothing of the first try is alive, an
// approval is never sent twice, and its landing says what the act's own does.

import { screen, act, fireEvent, waitFor } from "@testing-library/react";
import { HttpResponse } from "msw/http";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { DidntSignView } from "@/app/(app)/didnt-sign/didnt-sign-view";
import type { StagedWriteView } from "@/lib/api/writes-api";
import type { Outcome, UserError } from "@/lib/api/outcome";
import { toBase64 } from "@/lib/crypto/bytes";
import { Proposal, StructuralBody } from "@/lib/crypto/handshake";
import { NodeId } from "@/lib/crypto/identifiers";
import { encodeProposal } from "@/lib/crypto/wire";
import {
  registerDidntSignFeeder,
  registerDidntSignKind,
  resetDidntSignRetryForTests,
  retryDidntSignRow,
  type RetryDeps,
} from "@/lib/didnt-sign/retry";
import {
  addDidntSignRow,
  listDidntSignRows,
  markDidntSignInFlight,
  reloadDidntSignForTests,
  resolveDidntSignInFlight,
  sweepDidntSignRows,
  type DidntSignKind,
  type DidntSignRow,
  type NewDidntSignRow,
} from "@/lib/didnt-sign/rows";
import { createTokenStore } from "@/lib/session/token-store";
import { expectation, severance, stanceRecord } from "@/lib/signing/intent";
import type { WriteResult } from "@/lib/signing/write-signer";
import { CarriedSnackbar } from "@/lib/ui/carried-snackbar";
import { gqlLink, startMswServer } from "@/test/msw";
import { renderWithProviders } from "@/test/providers";
import { fakeWriteSigner } from "@/test/registration";

import { landKeptBatch } from "./kept-batch";
import type { StancePair } from "./model";
import { spentFromRow } from "./stance-attempts";
import type { StanceActProgress, StanceBundle, StanceCommit, StanceCommitOptions, StanceTarget } from "./stance-data";
import { pressStanceAct, type StanceRowAct } from "./stance-row";
import { stanceFeeder, stanceKindHooks, type StanceFeederDeps } from "./stance-row-sync";
import { createStubStanceData } from "./stub-stance-data";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }) }));

const server = startMswServer();

const AUTHOR = "c0ffee00".repeat(5);
const NODE = `mint:act:${"b0".repeat(20)}:3:publish`;
const POST: StanceTarget = { id: "post-1", kind: "post" };
const PICK = { pDirected: 0.4, pInterest: 0.2 };
const PICKED = expectation([stanceRecord(NODE, 0.4, 0.2)]);
const WALKED = expectation([], [severance(NODE, { rawPDirected: 0.4, rawPInterest: 0.2, cost: 1 })]);

/** A staged opinion on `target`, as the server lists it. */
function write(id: string, state: StagedWriteView["state"], pair: StancePair = PICK, target = NODE): StagedWriteView {
  const body = new StructuralBody({
    author: AUTHOR,
    seq: 7n,
    family: "opinion",
    middle: null,
    target: NodeId.parse(target),
    pD: pair.pDirected,
    pI: pair.pInterest,
    settlementRef: null,
    license: null,
    assertedParents: [],
  });
  return {
    id,
    state,
    family: "OPINION",
    canonicalProposal: toBase64(encodeProposal(new Proposal(body, new Uint8Array(), []))),
    verifiedAct: null,
  };
}

const picked = (asked: "none" | "walkBack" | "empty" = "none"): StanceRowAct => ({ act: "pick", pick: PICK, asked });
const WALK_BACK: StanceRowAct = { act: "walkBack", rawSum: PICK, cost: 1 };
const VOUCH: StanceRowAct = { act: "vouch", pick: PICK, applicationId: "app-1" };

const payloadOf = (kept: StanceRowAct, node: string | null = NODE) => ({
  feeder: "stance",
  version: 1,
  data: { target: { ...POST }, label: kept.act === "vouch" ? "@rafa" : "this post", node, act: kept },
});
const kindOf = (kept: StanceRowAct): DidntSignKind => (kept.act === "pick" ? "opinion" : kept.act);

const unstaged = (kept: StanceRowAct, node: string | null = NODE): DidntSignRow => ({
  id: "row-1",
  kind: kindOf(kept),
  name: "Salt maps of the coast road",
  mark: { kind: "cover", url: null },
  pressedAt: 0,
  state: "failed",
  retry: { kind: "unstaged", payload: payloadOf(kept, node) },
});

const TAKEN: Outcome<StanceCommit> = { kind: "success", value: { records: 1 } };
const LOST: Outcome<StanceCommit> = { kind: "failed", cause: new TypeError("Failed to fetch") };
const refusedWith = (code: UserError["code"]): Outcome<StanceCommit> => ({
  kind: "refused",
  errors: [{ code, message: "refused", field: null }],
});

/** The feeder over a seam that stages `w-new` and answers `outcome`. */
function feederWith(outcome: Outcome<StanceCommit> = TAKEN, over: Partial<StanceFeederDeps> = {}) {
  const stub = createStubStanceData();
  const run = async (progress: StanceActProgress | undefined) => {
    await progress?.staged(["w-new"], PICKED);
    return outcome;
  };
  const commit = vi.fn((_target: StanceTarget, _pick: StancePair, options?: StanceCommitOptions) =>
    run(options?.progress),
  );
  const sever = vi.fn((_target: StanceTarget, _shown: StanceBundle, options?: StanceCommitOptions) =>
    run(options?.progress),
  );
  const approve = vi.fn((_application: { id: string; graphId: string }, _pick: StancePair, progress: StanceActProgress) =>
    run(progress),
  );
  const project = vi.fn(stub.project);
  const feeder = stanceFeeder({
    activeAccount: () => "u1",
    settled: async () => true,
    data: { commit, sever, project },
    approve,
    ...over,
  });
  registerDidntSignFeeder(feeder);
  return { feeder, commit, sever, approve, project };
}

/** The page's Retry of `row`, with what the server lists for the account. */
async function retry(row: DidntSignRow, listed: readonly StagedWriteView[] = [], again?: (id: string) => WriteResult) {
  const signAgain = vi.fn(async (ids: readonly string[]) =>
    ids.map(again ?? ((id: string): WriteResult => ({ kind: "done", id, state: "RELAYING" }))),
  );
  const restage = vi.fn(async () => {});
  const deps: RetryDeps = {
    account: "u1",
    signer: { signAgain },
    pending: async () => ({ kind: "success", value: listed }),
    restage,
  };
  return { answer: await retryDidntSignRow(row, deps), signAgain, restage };
}

beforeEach(resetDidntSignRetryForTests);

describe("a Retry with nothing of the first try staged", () => {
  it("signs the opinion's own pick toward its own target, from the row", async () => {
    const { commit } = feederWith();
    const { answer, restage, signAgain } = await retry(unstaged(picked()));
    expect(answer).toBe("taken");
    expect(commit).toHaveBeenCalledTimes(1);
    expect(commit.mock.calls[0]!.slice(0, 2)).toEqual([POST, PICK]);
    expect(commit.mock.calls[0]![2]).toMatchObject({ fromRow: true });
    expect(restage).toHaveBeenCalledWith(["w-new"], PICKED);
    expect(signAgain).not.toHaveBeenCalled();
  });

  it("signs the walk-back over the standing the reader confirmed", async () => {
    const { sever, commit } = feederWith();
    const { answer } = await retry(unstaged(WALK_BACK));
    expect(answer).toBe("taken");
    expect(sever).toHaveBeenCalledTimes(1);
    expect(sever.mock.calls[0]![0]).toEqual(POST);
    expect(sever.mock.calls[0]![1]).toMatchObject({ rawSum: PICK, severance: { records: 1 } });
    expect(sever.mock.calls[0]![2]).toMatchObject({ fromRow: true });
    expect(commit).not.toHaveBeenCalled();
  });

  it("approves the vouch's application with its pick, once", async () => {
    const { approve } = feederWith();
    const { answer } = await retry(unstaged(VOUCH));
    expect(answer).toBe("taken");
    expect(approve).toHaveBeenCalledTimes(1);
    expect(approve.mock.calls[0]!.slice(0, 2)).toEqual([{ id: "app-1", graphId: NODE }, PICK]);
  });

  it("does not sign a pick that would now walk everything back and was never asked", async () => {
    const stub = createStubStanceData({ seed: { "post-1": { records: [{ pDirected: -0.4, pInterest: -0.2 }] } } });
    const { commit, sever } = feederWith();
    registerDidntSignFeeder(
      stanceFeeder({
        activeAccount: () => "u1",
        settled: async () => true,
        data: { commit, sever, project: stub.project },
        approve: async () => TAKEN,
      }),
    );
    expect((await retry(unstaged(picked()))).answer).toBe("failedAgain");
    expect(commit).not.toHaveBeenCalled();
    // Confirmed once through its dialog, it signs.
    expect((await retry(unstaged(picked("walkBack")))).answer).toBe("taken");
    expect(commit).toHaveBeenCalledTimes(1);
  });

  it("signs nothing for another account's session, nor for a payload it does not read", async () => {
    const other = feederWith(TAKEN, { activeAccount: () => "u2" });
    expect((await retry(unstaged(picked()))).answer).toBe("failedAgain");
    expect(other.commit).not.toHaveBeenCalled();
    const gone = feederWith(TAKEN, { settled: async () => false });
    expect((await retry(unstaged(picked()))).answer).toBe("failedAgain");
    expect(gone.commit).not.toHaveBeenCalled();
    const mine = feederWith();
    const unread = { ...unstaged(picked()), retry: { kind: "unstaged" as const, payload: { feeder: "stance", version: 1, data: { act: "x" } } } };
    expect((await retry(unread)).answer).toBe("failedAgain");
    expect(mine.commit).not.toHaveBeenCalled();
  });

  it("an approval the server refuses keeps no Retry that would send it again", async () => {
    const id = await addDidntSignRow("u1", { ...unstaged(VOUCH), state: "failed" });
    const [row] = await listDidntSignRows("u1");
    expect(row.id).toBe(id);
    feederWith(TAKEN, { approve: async () => refusedWith("BAD_INPUT") });
    expect((await retry(row)).answer).toBe("waiting");
    expect((await listDidntSignRows("u1"))[0]).toMatchObject({ state: "failedAgain", retry: { kind: "none" } });
  });
});

describe("a Retry whose first try the server still holds", () => {
  it.each([
    ["an opinion", picked(), PICK, PICKED],
    ["a walk-back", WALK_BACK, { pDirected: -0.4, pInterest: -0.2 }, WALKED],
    ["a vouch", VOUCH, PICK, PICKED],
  ])("%s adopts it by its proposal and asks that same signing again", async (_name, kept, pair, expected) => {
    const { commit, sever, approve } = feederWith();
    const { answer, signAgain, restage } = await retry(unstaged(kept), [
      write("w-other", "AWAITING_PRE_SIGN", pair, `mint:act:${"a1".repeat(20)}:3:publish`),
      write("w-first", "AWAITING_PRE_SIGN", pair),
    ]);
    expect(answer).toBe("taken");
    expect(restage).toHaveBeenCalledWith(["w-first"], expected);
    expect(signAgain).toHaveBeenCalledWith(["w-first"], expected);
    expect(commit).not.toHaveBeenCalled();
    expect(sever).not.toHaveBeenCalled();
    expect(approve).not.toHaveBeenCalled();
  });

  it("an approval that landed is taken, never sent a second time", async () => {
    const { approve } = feederWith();
    expect((await retry(unstaged(VOUCH), [write("v-1", "LANDED")])).answer).toBe("taken");
    expect(approve).not.toHaveBeenCalled();
  });

  it("an older landed opinion of the same pair is not this act: it is signed", async () => {
    const { commit } = feederWith();
    expect((await retry(unstaged(picked()), [write("w-old", "LANDED")])).answer).toBe("taken");
    expect(commit).toHaveBeenCalledTimes(1);
  });

  it("a fresh signing with no answer is asked after by the page", async () => {
    const { feeder } = feederWith(LOST);
    expect(await feeder.signAfresh(unstaged(picked()), { account: "u1", staged: async () => {} })).toBe("unanswered");
    const unknown = feederWith(refusedWith("APPROVAL_OUTCOME_UNKNOWN"));
    expect(await unknown.feeder.signAfresh(unstaged(picked()), { account: "u1", staged: async () => {} })).toBe(
      "noWordBack",
    );
  });
});

describe("the row on the page", () => {
  function page(row: NewDidntSignRow, again: (id: string) => WriteResult, options: { offline?: boolean } = {}) {
    const store = createTokenStore();
    store.save({ accessToken: "a", refreshToken: "r", accountId: "u1" });
    const data = createStubStanceData({
      seed: { "post-1": { records: [{ pDirected: 0.55, pInterest: 0.2 }] } },
      offline: options.offline,
    });
    const hooks = stanceKindHooks({ activeAccount: () => store.activeAccountId(), data });
    for (const kind of ["opinion", "walkBack", "vouch"] as const) registerDidntSignKind(kind, hooks);
    const signAgain = vi.fn(async (ids: readonly string[]) => ids.map(again));
    return addDidntSignRow("u1", row).then(() => {
      renderWithProviders(
        <>
          <DidntSignView />
          <CarriedSnackbar />
        </>,
        { store, writeSigner: fakeWriteSigner({ signAgain }) },
      );
      return { signAgain };
    });
  }
  const pressRetry = async () => {
    const button = await screen.findByTestId("didntSign.unsigned.retry");
    await act(async () => {
      fireEvent.click(button);
    });
  };
  const done = (id: string): WriteResult => ({ kind: "done", id, state: "RELAYING" });
  const staged = (kept: StanceRowAct, id = "w-1"): NewDidntSignRow => ({
    kind: kindOf(kept),
    name: "Salt maps of the coast road",
    mark: { kind: "cover", url: null },
    pressedAt: Date.now(),
    retry: { kind: "staged", writeIds: [id], expectation: PICKED, payload: payloadOf(kept) },
  });

  it("an opinion's Retry asks the same writes and lands, saying where the reader now stands", async () => {
    const { signAgain } = await page(staged(picked()), done);
    await pressRetry();
    await waitFor(() => expect(signAgain).toHaveBeenCalledWith(["w-1"], PICKED));
    await waitFor(async () => expect(await listDidntSignRows("u1")).toEqual([]));
    const bar = await screen.findByTestId("carried-snackbar");
    await waitFor(() => expect(bar).toHaveTextContent("Signed, still settling. Current opinion"));
    expect(bar).toHaveTextContent("(+0.55 / +0.20)");
  });

  it("an opinion whose standing cannot be read says it is signed and claims no opinion", async () => {
    await page(staged(picked()), done, { offline: true });
    await pressRetry();
    await waitFor(() => expect(screen.getByTestId("carried-snackbar")).toHaveTextContent(/^Signed, still settling\.$/));
  });

  it("a walk-back's landing says the target is walked back", async () => {
    await page(staged(WALK_BACK), done);
    await pressRetry();
    await waitFor(() =>
      expect(screen.getByTestId("carried-snackbar")).toHaveTextContent(
        "Signed, still settling. You've walked this post back to nothing.",
      ),
    );
  });

  it("a vouch's Retry signs its vouch alone and says the pick it was approved with", async () => {
    const approvals = vi.fn();
    server.use(
      gqlLink.mutation("ApproveApplicants", () => {
        approvals();
        return HttpResponse.error();
      }),
    );
    const { signAgain } = await page(staged(VOUCH, "v-1"), done);
    await pressRetry();
    await waitFor(() => expect(signAgain).toHaveBeenCalledWith(["v-1"], PICKED));
    await waitFor(() =>
      expect(screen.getByTestId("carried-snackbar")).toHaveTextContent("Signed, still settling. Current opinion"),
    );
    expect(screen.getByTestId("carried-snackbar")).toHaveTextContent("(+0.40 / +0.20)");
    expect(approvals).not.toHaveBeenCalled();
  });

  it("a row signed afresh that fails keeps its act beside its new writes, so its next Retry lands as itself", async () => {
    server.use(
      gqlLink.query("ViewerStagedWritesPage", () =>
        HttpResponse.json({
          data: {
            me: {
              __typename: "User",
              id: "u1",
              stagedWrites: {
                __typename: "StagedWriteConnection",
                edges: [],
                pageInfo: { __typename: "PageInfo", hasNextPage: false, endCursor: null },
              },
            },
          },
        }),
      ),
    );
    feederWith(refusedWith("INTERNAL"));
    await page(
      { ...staged(picked()), retry: { kind: "unstaged", payload: payloadOf(picked()) } },
      done,
    );
    await pressRetry();
    await waitFor(async () =>
      expect(await listDidntSignRows("u1")).toMatchObject([
        { state: "failedAgain", retry: { kind: "staged", writeIds: ["w-new"], payload: payloadOf(picked()) } },
      ]),
    );
  });

  it("F1: a row's Retry lands: the account's other rows of the same act leave, another pick's stays", async () => {
    const other: StanceRowAct = { act: "pick", pick: { pDirected: -0.2, pInterest: 0.3 }, asked: "none" };
    await addDidntSignRow("u1", { ...staged(other, "w-other-pick"), pressedAt: Date.now() - 2_000 });
    await addDidntSignRow("u1", {
      ...staged(picked(), "w-older"),
      pressedAt: Date.now() - 1_000,
    });
    await page(staged(picked(), "w-newest"), done);
    const [button] = await screen.findAllByTestId("didntSign.unsigned.retry");
    await act(async () => {
      fireEvent.click(button);
    });
    await waitFor(async () =>
      expect(await listDidntSignRows("u1")).toMatchObject([{ retry: { writeIds: ["w-other-pick"] } }]),
    );
  });

  it("F1: while the same act signs from its closed pad, the row's Retry signs nothing beside it", async () => {
    const { signAgain } = await page(staged(picked(), "w-older"), done);
    const signing = pressStanceAct("u1", {
      kind: "opinion",
      subject: { name: "Salt maps", mark: { kind: "cover", url: null } },
      kept: { target: POST, label: "this post", node: null, act: picked() },
    });
    await pressRetry();
    await act(async () => new Promise((resolve) => setTimeout(resolve, 30)));
    expect(signAgain).not.toHaveBeenCalled();
    expect(await listDidntSignRows("u1")).toHaveLength(1);
    signing.drop();
    await pressRetry();
    await waitFor(() => expect(signAgain).toHaveBeenCalledTimes(1));
  });

  it("F4: the fact that no approval left is gone before the Retry signs, whatever the Retry comes to", async () => {
    const stored: Promise<DidntSignRow[]>[] = [];
    await page({ ...staged(picked(), "w-flagged"), approvalNeverLeft: true }, (id) => {
      stored.push(listDidntSignRows("u1"));
      return done(id);
    });
    expect((await listDidntSignRows("u1"))[0].approvalNeverLeft).toBe(true);
    await pressRetry();
    await waitFor(() => expect(stored).toHaveLength(1));
    expect((await stored[0])[0].approvalNeverLeft).toBeUndefined();
  });
});

describe("F5: a Retry is never dead", () => {
  it("an unstaged walk-back does not claim an open opinion toward the same target: it signs its own", async () => {
    const { sever } = feederWith();
    const { answer } = await retry(unstaged(WALK_BACK), [write("w-opinion", "AWAITING_PRE_SIGN", PICK)]);
    expect(answer).toBe("taken");
    expect(sever).toHaveBeenCalledTimes(1);
  });

  it("an unstaged walk-back still finds its own batch beside another open opinion", async () => {
    const { sever } = feederWith();
    const { signAgain } = await retry(unstaged(WALK_BACK), [
      write("w-opinion", "AWAITING_PRE_SIGN", PICK),
      write("w-own", "AWAITING_PRE_SIGN", { pDirected: -0.4, pInterest: -0.2 }),
    ]);
    expect(signAgain).toHaveBeenCalledWith(["w-own"], WALKED);
    expect(sever).not.toHaveBeenCalled();
  });

  it("a walk-back's batch half signed elsewhere is asked again whole, never signed afresh beside it", async () => {
    const { sever } = feederWith();
    const twice: StanceRowAct = { act: "walkBack", rawSum: { pDirected: 1.5, pInterest: 0.5 }, cost: 2 };
    const { signAgain } = await retry(unstaged(twice), [
      write("w-half-open", "AWAITING_PRE_SIGN", { pDirected: -0.5, pInterest: -0.25 }),
      write("w-half-signed", "RELAYING", { pDirected: -1, pInterest: -0.25 }),
    ]);
    expect(signAgain).toHaveBeenCalledTimes(1);
    expect(signAgain.mock.calls[0]![0]).toEqual(["w-half-signed", "w-half-open"]);
    expect(sever).not.toHaveBeenCalled();
  });

  it("two open writes of the same pick are two signings: one is asked, never both and never none", async () => {
    const { commit } = feederWith();
    const { answer, signAgain } = await retry(unstaged(picked()), [
      write("w-newer", "AWAITING_PRE_SIGN"),
      write("w-older", "AWAITING_PRE_SIGN"),
    ]);
    expect(answer).toBe("taken");
    expect(signAgain).toHaveBeenCalledTimes(1);
    expect(signAgain).toHaveBeenCalledWith(["w-newer"], PICKED);
    expect(commit).not.toHaveBeenCalled();
  });

  it.each(["RATE_LIMITED", "INTERNAL", "UNAUTHENTICATED"] as const)(
    "a vouch refused for %s keeps its Retry: only an unusable application takes it away",
    async (code) => {
      await addDidntSignRow("u1", { ...unstaged(VOUCH), state: "failed" });
      const [row] = await listDidntSignRows("u1");
      feederWith(TAKEN, { approve: async () => refusedWith(code) });
      expect((await retry(row)).answer).toBe("failedAgain");
      expect((await listDidntSignRows("u1"))[0].retry.kind).toBe("unstaged");
    },
  );
});

describe("an act that leaves or arrives outside the page", () => {
  const hooks = () => {
    const kinds = stanceKindHooks({ activeAccount: () => "u1", data: createStubStanceData() });
    for (const kind of ["opinion", "walkBack", "vouch"] as const) registerDidntSignKind(kind, kinds);
  };
  const at = (kept: StanceRowAct, retryOf: NewDidntSignRow["retry"]): NewDidntSignRow => ({
    kind: kindOf(kept),
    name: "Salt maps",
    mark: { kind: "cover", url: null },
    pressedAt: Date.now(),
    retry: retryOf,
  });
  const none = (kept: StanceRowAct) => at(kept, { kind: "unstaged", payload: payloadOf(kept) });

  it("F3: the feed's sweep finds a row taken: its writes are spent and the act's other rows leave", async () => {
    hooks();
    await addDidntSignRow(
      "u1",
      at(picked(), { kind: "staged", writeIds: ["w-swept"], expectation: PICKED, payload: payloadOf(picked()) }),
    );
    await addDidntSignRow("u1", none(picked()));
    await sweepDidntSignRows("u1", async () => "taken");
    expect(await listDidntSignRows("u1")).toEqual([]);
    expect(spentFromRow({ node: NODE, writes: ["w-swept"], intent: "" })).toBe(true);
  });

  it("F1: an act the last load left signing becomes a row beside its older one: one stands, the staged one", async () => {
    hooks();
    await addDidntSignRow(
      "u1",
      at(picked(), { kind: "staged", writeIds: ["w-stood"], expectation: PICKED, payload: payloadOf(picked()) }),
    );
    await markDidntSignInFlight("u1", none(picked()));
    reloadDidntSignForTests();
    await resolveDidntSignInFlight("u1", async () => "open");
    expect(await listDidntSignRows("u1")).toMatchObject([{ retry: { kind: "staged", writeIds: ["w-stood"] } }]);
  });

  it("F1: the kept batch signs the same pick: the pick's row leaves, another pick's stays", async () => {
    await addDidntSignRow("u1", none(picked()));
    await addDidntSignRow("u1", none({ act: "pick", pick: { pDirected: 0.9, pInterest: 0.1 }, asked: "none" }));
    await landKeptBatch("u1", [{ target: POST, pick: PICK }]);
    expect(await listDidntSignRows("u1")).toMatchObject([
      { retry: { payload: { data: { act: { pick: { pDirected: 0.9 } } } } } },
    ]);
  });
});
