// What the stance seams tell the surface of an act as it signs, so a pad closed
// on it can write that same signing down (DidntSign.md:33): the node it points
// at, the writes before their first signature, and what the signer said of
// them. And an act asked from its own row leaves the pad's memory alone.

import { ApolloClient, HttpLink, InMemoryCache } from "@apollo/client";
import { HttpResponse } from "msw/http";
import { describe, expect, it, vi } from "vitest";

import type { ApplicationView } from "@/lib/api/invites-api";
import type { StagedWriteView } from "@/lib/api/writes-api";
import { addDidntSignRow, listDidntSignRows, type DidntSignRow } from "@/lib/didnt-sign/rows";
import { createApprovalStanceData } from "@/lib/invites/approval-stance-data";
import type { AuthGuard } from "@/lib/session/guard";
import { expectation, severance, stanceRecord, type Expectation } from "@/lib/signing/intent";
import type { WriteResult, WriteSigner } from "@/lib/signing/write-signer";
import { gqlLink, startMswServer } from "@/test/msw";

import { createApolloStanceData } from "./apollo-stance-data";
import type { StanceActProgress, StanceBundle, StanceTarget } from "./stance-data";
import { stanceKindHooks } from "./stance-row-sync";

const server = startMswServer();

const POST: StanceTarget = { id: "post-1", kind: "post" };
const NODE = "mint:act:b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0:3:publish";
const PICK = { pDirected: 0.4, pInterest: 0.2 };
const OTHER_PICK = { pDirected: -0.3, pInterest: 0.1 };
const PICKED = expectation([stanceRecord(NODE, 0.4, 0.2)]);
const SHOWN: StanceBundle = {
  current: PICK,
  rawSum: PICK,
  records: 1,
  inert: false,
  severed: false,
  severance: { records: 1 },
};

const guard: AuthGuard = { run: (block) => block(), prime: async () => {}, refresh: async () => false };
const accounts = { activeAccountId: () => "acct-a", subscribe: () => () => {} };

const client = () =>
  new ApolloClient({ cache: new InMemoryCache(), link: new HttpLink({ uri: "http://localhost/graphql" }) });

/** Every prepare stages one new write, `w-1`, `w-2` and on. */
function host() {
  let staged = 0;
  const prepared = () => {
    staged += 1;
    return {
      __typename: "PreparePayload",
      writes: [
        { __typename: "PreparedWrite", id: `w-${staged}`, family: "OPINION", canonicalProposal: "cHJvcG9zYWw=", carried: false },
      ],
      userErrors: [],
    };
  };
  server.use(
    gqlLink.query("PostStance", () =>
      HttpResponse.json({
        data: {
          post: {
            __typename: "Post",
            id: "post-1",
            viewerStance: {
              __typename: "StanceBundle",
              targetGraphId: NODE,
              pDirected: 0,
              pInterest: 0,
              rawPDirected: 0,
              rawPInterest: 0,
              recordCount: 0,
              inert: true,
              severed: false,
              severanceCost: 0,
              projected: null,
            },
          },
        },
      }),
    ),
    gqlLink.mutation("PrepareStance", () => HttpResponse.json({ data: { prepareStance: prepared() } })),
    gqlLink.mutation("PrepareSeverance", () => HttpResponse.json({ data: { prepareSeverance: prepared() } })),
    gqlLink.mutation("ApproveApplicants", () => HttpResponse.json({ data: { approveApplicants: prepared() } })),
    gqlLink.query("StagedWrite", ({ variables }) =>
      HttpResponse.json({
        data: {
          stagedWrite: {
            __typename: "StagedWrite",
            id: variables.id,
            state: "AWAITING_APPROVAL",
            carried: false,
            family: "OPINION",
            canonicalProposal: "cHJvcG9zYWw=",
            verifiedAct: null,
            record: null,
          },
        },
      }),
    ),
  );
}

const lost = (id: string): WriteResult => ({
  kind: "failed",
  id,
  cause: new TypeError("Failed to fetch"),
  approvalNeverLeft: true,
});
const done = (id: string): WriteResult => ({ kind: "done", id, state: "RELAYING" });

/** One log for the signer's calls and the progress it is told, in the order they come. */
function watched(signs: ((id: string) => WriteResult)[] = [], again: ((id: string) => WriteResult)[] = []) {
  const log: unknown[] = [];
  const signer: WriteSigner = {
    signStaged: vi.fn(),
    sign: async (writes: readonly StagedWriteView[]) => {
      log.push(["sign", writes.map((write) => write.id)]);
      const answer = signs.shift() ?? done;
      return writes.map((write) => answer(write.id));
    },
    signAgain: async (ids: readonly string[]) => {
      log.push(["signAgain", [...ids]]);
      const answer = again.shift() ?? done;
      return ids.map(answer);
    },
    signCarriedAtLanding: vi.fn(async () => []),
    resume: vi.fn(async () => []),
  };
  const progress: StanceActProgress = {
    named: (node, application) => void log.push(application === undefined ? ["named", node] : ["named", node, application]),
    staged: (ids: readonly string[], expected: Expectation) => void log.push(["staged", [...ids], expected]),
    answered: (results) => void log.push(["answered", results.map((result) => [result.id, result.kind])]),
  };
  const retired: string[] = [];
  const data = createApolloStanceData({
    client: client(),
    guard,
    signer,
    store: { clearHandshake: async (id: string) => void retired.push(id) },
    accounts,
  });
  return { log, signer, progress, data, retired };
}

describe("an opinion's and a walk-back's signing, told as it goes", () => {
  it("a pick: its node, its writes before the signature, and the signer's own results", async () => {
    host();
    const { log, progress, data } = watched([lost]);
    expect((await data.commit(POST, PICK, { progress })).kind).toBe("failed");
    expect(log).toEqual([
      ["named", NODE],
      ["staged", ["w-1"], PICKED],
      ["sign", ["w-1"]],
      ["answered", [["w-1", "failed"]]],
    ]);
  });

  it("a walk-back: the same, with the standing it was confirmed over", async () => {
    host();
    const { log, progress, data } = watched([lost]);
    await data.sever(POST, SHOWN, { progress });
    expect(log).toEqual([
      ["named", NODE],
      ["staged", ["w-1"], expectation([], [severance(NODE, { rawPDirected: 0.4, rawPInterest: 0.2, cost: 1 })])],
      ["sign", ["w-1"]],
      ["answered", [["w-1", "failed"]]],
    ]);
  });

  it("a Retry on the pad: the same writes are told again, never a fresh pair", async () => {
    host();
    const { log, progress, data } = watched([lost], [lost]);
    await data.commit(POST, PICK);
    log.length = 0;
    await data.commit(POST, PICK, { progress });
    expect(log).toEqual([
      ["named", NODE],
      ["staged", ["w-1"], PICKED],
      ["signAgain", ["w-1"]],
      ["answered", [["w-1", "failed"]]],
    ]);
  });
});

describe("F4: writes asked again from a surface", () => {
  it("no row of theirs still says no approval left when the signer is asked", async () => {
    host();
    await addDidntSignRow("acct-a", {
      kind: "opinion",
      name: "Salt maps",
      mark: { kind: "cover", url: null },
      pressedAt: 0,
      retry: { kind: "staged", writeIds: ["w-1"], expectation: PICKED },
      approvalNeverLeft: true,
    });
    const { data, signer } = watched([lost]);
    await data.commit(POST, PICK);
    let stored: DidntSignRow[] = [];
    signer.signAgain = async (ids) => {
      stored = await listDidntSignRows("acct-a");
      return ids.map(lost);
    };
    await data.commit(POST, PICK);
    expect(stored).toHaveLength(1);
    expect(stored[0].approvalNeverLeft).toBeUndefined();
  });
});

describe("an act asked from its own row", () => {
  it("leaves the pad's failed attempt toward the same target alone", async () => {
    host();
    const { log, data, retired } = watched([lost, done]);
    await data.commit(POST, OTHER_PICK);
    expect((await data.commit(POST, PICK, { fromRow: true })).kind).toBe("success");
    expect(retired).toEqual([]);
    // The pad's Retry still asks its own attempt.
    await data.commit(POST, OTHER_PICK);
    expect(log).toEqual([
      ["sign", ["w-1"]],
      ["sign", ["w-2"]],
      ["signAgain", ["w-1"]],
    ]);
  });

  it("that landed there is never taken for the reader's next Set of the same pick", async () => {
    host();
    const { log, data } = watched([lost, done]);
    await data.commit(POST, PICK);
    const row: DidntSignRow = {
      id: "row-1",
      kind: "opinion",
      name: "Salt maps",
      mark: { kind: "cover", url: null },
      pressedAt: 0,
      state: "failed",
      retry: { kind: "staged", writeIds: ["w-1"], expectation: PICKED },
    };
    stanceKindHooks({ activeAccount: () => "acct-a", data }).landed?.(row, "acct-a");
    expect((await data.commit(POST, PICK)).kind).toBe("success");
    expect(log).toEqual([
      ["sign", ["w-1"]],
      ["sign", ["w-2"]],
    ]);
  });
});

describe("a vouch's signing, told as it goes", () => {
  const APPLICATION = { __typename: "Application", id: "app-told", handle: "rafa", graphId: NODE } as ApplicationView;

  it("names its application before the approval, and asks the vouch again as the same writes", async () => {
    host();
    const { log, progress, signer } = watched([lost], [lost]);
    const data = createApprovalStanceData(
      { client: client(), guard, signer, base: { keyBackedUp: async () => true }, accounts },
      APPLICATION,
    );
    await data.commit(POST, PICK, { progress });
    await data.commit(POST, PICK, { progress });
    expect(log).toEqual([
      ["named", NODE, "app-told"],
      ["staged", ["w-1"], PICKED],
      ["sign", ["w-1"]],
      ["answered", [["w-1", "failed"]]],
      ["named", NODE, "app-told"],
      ["staged", ["w-1"], PICKED],
      ["signAgain", ["w-1"]],
      ["answered", [["w-1", "failed"]]],
    ]);
  });
});
