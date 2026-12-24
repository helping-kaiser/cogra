// The walk-back's Retry asks the same signing again (SigningAfterClose.md:27;
// SeveranceConfirm.md:33-35: "Walk it back reads Retry AND nothing is walked
// back"). The server computes a severance batch against the PENDING-INCLUSIVE
// standing (crates/api stance.rs `prepare_severance`): a first batch it holds
// nets the bundle to (0, 0), so a second prepare is refused BAD_INPUT "the
// bundle toward this target already nets to (0, 0)" — a Retry that prepares
// afresh is dead while the first is landing or parked. And a first batch the
// server never saw (its submit died unseen) is not counted, so a fresh prepare
// stages the whole walk-back a second time beside it, which Home's Resume would
// land too: the bundle walked back twice, past (0, 0).

import { ApolloClient, HttpLink, InMemoryCache } from "@apollo/client";
import { HttpResponse } from "msw/http";
import { describe, expect, it, vi } from "vitest";

import type { AuthGuard } from "@/lib/session/guard";
import { expectation, severance, stanceRecord, type Expectation } from "@/lib/signing/intent";
import type { WriteResult, WriteSigner } from "@/lib/signing/write-signer";
import type { StagedWriteView } from "@/lib/api/writes-api";
import { gqlLink, startMswServer } from "@/test/msw";
import { opinionProposal } from "@/test/stance-host";
import { createApolloStanceData } from "./apollo-stance-data";
import type { StanceBundle, StanceTarget } from "./stance-data";

const server = startMswServer();

const POST: StanceTarget = { id: "post-1", kind: "post" };
const POST_GRAPH_ID = "mint:act:b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0:3:publish";

/** What the reader confirmed: (1.4, 0.6) in two records' cost. */
const SHOWN: StanceBundle = {
  current: { pDirected: 1, pInterest: 0.6 },
  rawSum: { pDirected: 1.4, pInterest: 0.6 },
  records: 2,
  inert: false,
  severed: false,
  severance: { records: 2 },
};
const WALK_BACK = expectation([], [severance(POST_GRAPH_ID, { rawPDirected: 1.4, rawPInterest: 0.6, cost: 2 })]);

/** The two records the server stages for it. */
const COUNTER_RECORDS = [
  { pDirected: -1, pInterest: -0.6 },
  { pDirected: -0.4, pInterest: 0 },
];

const guard: AuthGuard = { run: (block) => block(), prime: async () => {}, refresh: async () => false };

function client() {
  return new ApolloClient({ cache: new InMemoryCache(), link: new HttpLink({ uri: "http://localhost/graphql" }) });
}

/**
 * The server: a severance batch it holds (`held`) is in the pending-inclusive
 * standing, so the next prepare is refused; one it never saw is not, and the
 * next prepare stages the whole walk-back again. What it says of a write
 * agrees: one it holds awaits its approval, one it never saw its first signature.
 * `standing` is what it answers a read with, the confirmed one until it moves.
 */
function host(opts: {
  held: boolean;
  states?: Record<string, string>;
  standing?: StanceBundle;
  onRead?: () => void;
}) {
  const batches: string[][] = [];
  const stances: { pDirected: number; pInterest: number }[] = [];
  server.use(
    gqlLink.query("PostStance", () =>
      HttpResponse.json({
        data: {
          post: {
            __typename: "Post",
            id: "post-1",
            viewerStance: {
              __typename: "StanceBundle",
              targetGraphId: POST_GRAPH_ID,
              ...(opts.standing ?? SHOWN).current,
              rawPDirected: (opts.standing ?? SHOWN).rawSum.pDirected,
              rawPInterest: (opts.standing ?? SHOWN).rawSum.pInterest,
              recordCount: (opts.standing ?? SHOWN).records,
              inert: false,
              severed: false,
              severanceCost: (opts.standing ?? SHOWN).severance.records,
              projected: null,
            },
          },
        },
      }),
    ),
    gqlLink.mutation("PrepareSeverance", () => {
      if (batches.length > 0 && opts.held) {
        return HttpResponse.json({
          data: {
            prepareSeverance: {
              __typename: "PreparePayload",
              writes: [],
              userErrors: [
                {
                  __typename: "UserError",
                  code: "BAD_INPUT",
                  field: ["target"],
                  message: "the bundle toward this target already nets to (0, 0)",
                },
              ],
            },
          },
        });
      }
      const n = batches.length;
      const ids = [`s-${n * 2 + 1}`, `s-${n * 2 + 2}`];
      batches.push(ids);
      return HttpResponse.json({
        data: {
          prepareSeverance: {
            __typename: "PreparePayload",
            writes: ids.map((id, i) => ({
              __typename: "PreparedWrite",
              id,
              family: "OPINION",
              canonicalProposal: opinionProposal(POST_GRAPH_ID, n * 2 + i + 1, COUNTER_RECORDS[i]),
              carried: false,
            })),
            userErrors: [],
          },
        },
      });
    }),
    gqlLink.mutation("PrepareStance", ({ variables }) => {
      const input = variables.input as { pDirected: number; pInterest: number };
      stances.push({ pDirected: input.pDirected, pInterest: input.pInterest });
      return HttpResponse.json({
        data: {
          prepareStance: {
            __typename: "PreparePayload",
            writes: [{ __typename: "PreparedWrite", id: `p-${stances.length}`, family: "OPINION", canonicalProposal: "cHJvcG9zYWw=", carried: false }],
            userErrors: [],
          },
        },
      });
    }),
    gqlLink.query("StagedWrite", ({ variables }) => {
      const id = variables.id as string;
      opts.onRead?.();
      if (opts.states?.[id] === "NO_ANSWER") return HttpResponse.error();
      return HttpResponse.json({
        data: {
          stagedWrite: {
            __typename: "StagedWrite",
            id,
            state: opts.states?.[id] ?? (opts.held ? "AWAITING_APPROVAL" : "AWAITING_PRE_SIGN"),
            carried: false,
            family: "OPINION",
            canonicalProposal: "cHJvcG9zYWw=",
            verifiedAct: null,
            record: null,
          },
        },
      });
    }),
  );
  return { batches, stances };
}

type Answer = (id: string) => WriteResult;
const done: Answer = (id) => ({ kind: "done", id, state: "RELAYING" });
const lost: Answer = (id) => ({ kind: "failed", id, cause: new TypeError("Failed to fetch") });
const deviceRefused: Answer = (id) => ({ kind: "rejectedByDevice", id, reason: "verification failed" });

function signer(sign: Answer[], again: Answer[] = []) {
  const signedAgain: { ids: readonly string[]; expected: Expectation }[] = [];
  const signed: { ids: readonly string[]; expected: Expectation }[] = [];
  const writes: WriteSigner = {
    signStaged: vi.fn(),
    sign: vi.fn(async (staged: readonly StagedWriteView[], expected: Expectation) => {
      signed.push({ ids: staged.map((write) => write.id), expected });
      const answer = sign.shift() ?? done;
      return staged.map((write) => answer(write.id));
    }),
    signAgain: vi.fn(async (ids: readonly string[], expected: Expectation) => {
      signedAgain.push({ ids, expected });
      const answer = again.shift() ?? done;
      return ids.map((id) => answer(id));
    }),
    signCarriedAtLanding: vi.fn(async () => []),
    resume: vi.fn(async () => []),
  };
  return { writes, signed, signedAgain };
}

function seam(writes: WriteSigner, activeAccountId: () => string = () => "acct-a") {
  const retired: string[] = [];
  const data = createApolloStanceData({
    client: client(),
    guard,
    signer: writes,
    store: { clearHandshake: async (id: string) => void retired.push(id) },
    accounts: { activeAccountId, subscribe: () => () => {} },
  });
  return { data, retired };
}

describe("the walk-back's Retry asks the same signing again", () => {
  it("a walk-back whose answer was lost is asked again, not refused as already netted", async () => {
    const { batches } = host({ held: true });
    const { writes, signedAgain } = signer([lost]);
    const { data } = seam(writes);

    expect((await data.sever(POST, SHOWN)).kind).toBe("failed");
    const retried = await data.sever(POST, SHOWN);

    expect(batches).toEqual([["s-1", "s-2"]]);
    expect(signedAgain).toEqual([{ ids: ["s-1", "s-2"], expected: WALK_BACK }]);
    expect(retried).toEqual({ kind: "success", value: { records: 2 } });
  });

  it("a walk-back the server never saw is asked again: one batch, never two that Resume would both land", async () => {
    const { batches } = host({ held: false });
    const { writes, signedAgain } = signer([lost]);
    const { data } = seam(writes);

    await data.sever(POST, SHOWN);
    await data.sever(POST, SHOWN);

    expect(batches).toEqual([["s-1", "s-2"]]);
    expect(signedAgain.map((call) => call.ids)).toEqual([["s-1", "s-2"]]);
  });

  // K-ASKED-AGAIN-MIXED-EXPIRY: a walk-back with one write expired and one
  // still unanswered reads as no answer, and its Retry asks the same batch.
  it("a re-ask with one write expired and one unanswered reads as no answer and keeps the walk-back", async () => {
    const { batches } = host({ held: false });
    const mixed: Answer = (id) =>
      id === "s-1"
        ? { kind: "refused", id, errors: [{ code: "STAGED_WRITE_EXPIRED", message: "garbage-collected unlanded", field: null }] }
        : lost(id);
    const { writes, signedAgain } = signer([lost], [mixed]);
    const { data, retired } = seam(writes);

    await data.sever(POST, SHOWN);
    const reasked = await data.sever(POST, SHOWN);
    const again = await data.sever(POST, SHOWN);

    expect(reasked.kind).toBe("failed");
    expect(retired).toEqual([]);
    expect(batches).toEqual([["s-1", "s-2"]]);
    expect(signedAgain.map((call) => call.ids)).toEqual([
      ["s-1", "s-2"],
      ["s-1", "s-2"],
    ]);
    expect(again.kind).toBe("success");
  });

  it("a walk-back the device refused is spent: Retry retires it and prepares the walk-back afresh", async () => {
    const { batches } = host({ held: false });
    const { writes } = signer([deviceRefused], [deviceRefused]);
    const { data, retired } = seam(writes);

    await data.sever(POST, SHOWN);
    const retried = await data.sever(POST, SHOWN);

    expect(retired).toEqual(["s-1", "s-2"]);
    expect(batches).toEqual([
      ["s-1", "s-2"],
      ["s-3", "s-4"],
    ]);
    expect(retried.kind).toBe("success");
  });

  // K-REJECTED-SAME-INTENT-SKIPS-STATE-READ: the same walk-back, its re-ask
  // refused by the device's intent check, over a first walk-back whose
  // approvals went out with their answer lost.
  it("a re-ask the device refuses reads the states first: a walk-back already relaying is landing", async () => {
    const { batches } = host({ held: true, states: { "s-1": "RELAYING", "s-2": "RELAYING" } });
    const { writes } = signer([lost], [deviceRefused]);
    const { data, retired } = seam(writes);

    await data.sever(POST, SHOWN);
    const retried = await data.sever(POST, SHOWN);

    expect(batches).toEqual([["s-1", "s-2"]]);
    expect(retired).toEqual([]);
    expect(retried).toEqual({ kind: "success", value: { records: 2 } });
  });

  describe("a pick and a walk-back are different gestures: across kinds, main's road", () => {
    // This fixes the same-kind Retry only. A gesture of the other kind toward
    // the same target neither retires nor lands on the other's attempt: it
    // is prepared and signed as on main, and the server nets what it holds.
    const PICK = { pDirected: 0.2, pInterest: 0.1 };

    it("A1: a pick after a walk-back the server is relaying IS signed, the walk-back untouched", async () => {
      const { batches, stances } = host({ held: true, states: { "s-1": "RELAYING", "s-2": "RELAYING" } });
      const { writes, signedAgain } = signer([lost]);
      const { data, retired } = seam(writes);

      await data.sever(POST, SHOWN);
      const picked = await data.commit(POST, PICK);

      expect(stances).toEqual([PICK]);
      expect(picked).toEqual({ kind: "success", value: { records: 1 } });
      expect(batches).toHaveLength(1);
      expect(retired).toEqual([]);
      expect(signedAgain).toEqual([]);
    });

    it("A: a pick after an unapproved walk-back is prepared, and the walk-back stays parked", async () => {
      const { batches, stances } = host({ held: false });
      const { writes, signedAgain } = signer([lost]);
      const { data, retired } = seam(writes);

      await data.sever(POST, SHOWN);
      await data.commit(POST, PICK);

      expect(signedAgain).toEqual([]);
      expect(retired).toEqual([]);
      expect(batches).toHaveLength(1);
      expect(stances).toEqual([PICK]);
    });

    it("B1: a walk-back after a pick the server is relaying IS prepared and signed", async () => {
      const { batches } = host({ held: false, states: { "p-1": "RELAYING" } });
      const { writes, signedAgain } = signer([lost]);
      const { data, retired } = seam(writes);

      await data.commit(POST, PICK);
      const walked = await data.sever(POST, SHOWN);

      expect(batches).toHaveLength(1);
      expect(walked).toEqual({ kind: "success", value: { records: 2 } });
      expect(retired).toEqual([]);
      expect(signedAgain).toEqual([]);
    });

    it("B2: a walk-back after a pick the server never saw is signed; the pick is neither retired nor asked", async () => {
      const { batches } = host({ held: false, states: { "p-1": "AWAITING_PRE_SIGN" } });
      const { writes, signedAgain } = signer([lost]);
      const { data, retired } = seam(writes);

      await data.commit(POST, PICK);
      const walked = await data.sever(POST, SHOWN);

      expect(retired).toEqual([]);
      expect(signedAgain).toEqual([]);
      expect(batches).toHaveLength(1);
      expect(walked.kind).toBe("success");
    });
  });

  // SeveranceConfirm.md:7, :17: the dialog states "the raw total of everything
  // said" and the cost of walking THAT back. An earlier walk-back that did not
  // answer was the walk-back of the standing before it, so it is asked again
  // only while that standing is still the one confirmed; else the server says
  // what became of it, and what the dialog states now is prepared afresh.
  describe("an earlier walk-back is asked again only for the standing it was prepared for", () => {
    const PICK = { pDirected: 0.2, pInterest: 0.1 };
    /** What the dialog states once the pick landed beside a first walk-back the server never took. */
    const AFTER: StanceBundle = {
      current: { pDirected: 1, pInterest: 0.7 },
      rawSum: { pDirected: 1.6, pInterest: 0.7 },
      records: 3,
      inert: false,
      severed: false,
      severance: { records: 2 },
    };
    const WALK_BACK_AFTER = expectation(
      [],
      [severance(POST_GRAPH_ID, { rawPDirected: 1.6, rawPInterest: 0.7, cost: 2 })],
    );

    it("SeveranceConfirm_md_17_after_a_pick_in_between_the_walk_back_stated_now_is_signed_never_the_old_batch", async () => {
      const { batches, stances } = host({ held: false, standing: AFTER });
      const { writes, signed, signedAgain } = signer([lost]);
      const { data, retired } = seam(writes);

      await data.sever(POST, SHOWN);
      await data.commit(POST, PICK);
      const walked = await data.sever(POST, AFTER);

      expect(signedAgain).toEqual([]);
      expect(stances).toEqual([PICK]);
      expect(retired).toEqual(["s-1", "s-2"]);
      expect(batches).toEqual([
        ["s-1", "s-2"],
        ["s-3", "s-4"],
      ]);
      expect(signed.at(-1)).toEqual({ ids: ["s-3", "s-4"], expected: WALK_BACK_AFTER });
      expect(walked).toEqual({ kind: "success", value: { records: 2 } });
    });

    it("the_old_batch_is_not_signed_even_where_the_surface_still_shows_the_standing_before_the_pick", async () => {
      // Confirmed before the surface's re-read answered: the server's standing is
      // another one, so nothing is prepared over the one still shown.
      const { batches } = host({ held: false, standing: AFTER });
      const { writes, signed, signedAgain } = signer([lost]);
      const { data, retired } = seam(writes);

      await data.sever(POST, SHOWN);
      await data.commit(POST, PICK);
      expect((await data.sever(POST, SHOWN)).kind).toBe("failed");

      expect(signedAgain).toEqual([]);
      expect(retired).toEqual(["s-1", "s-2"]);
      expect(batches).toHaveLength(1);
      expect(signed.map((call) => call.ids)).toEqual([["s-1", "s-2"], ["p-1"]]);
    });

    it("the_kept_picks_batch_landing_in_between_ends_the_old_walk_back_too", async () => {
      const { batches } = host({ held: false, standing: AFTER });
      const { writes, signedAgain } = signer([lost]);
      const { data, retired } = seam(writes);

      await data.sever(POST, SHOWN);
      expect((await data.commitBatch([{ target: POST, pick: PICK }])).kind).toBe("success");
      await data.sever(POST, AFTER);

      expect(signedAgain).toEqual([]);
      expect(retired).toEqual(["s-1", "s-2"]);
      expect(batches).toHaveLength(2);
    });

    it("a_pick_that_did_not_land_leaves_the_walk_backs_retry_its_own", async () => {
      const { batches } = host({ held: false });
      const { writes, signedAgain } = signer([lost, lost]);
      const { data, retired } = seam(writes);

      await data.sever(POST, SHOWN);
      expect((await data.commit(POST, PICK)).kind).toBe("failed");
      await data.sever(POST, SHOWN);

      expect(signedAgain).toEqual([{ ids: ["s-1", "s-2"], expected: WALK_BACK }]);
      expect(retired).toEqual([]);
      expect(batches).toHaveLength(1);
    });

    it("the_same_sums_reached_again_over_more_records_are_another_standing", async () => {
      // The first walk-back landed unanswered and later picks brought the sums
      // back: asked again it would answer done, and nothing would be walked back.
      const { batches } = host({ held: false, states: { "s-1": "LANDED", "s-2": "LANDED" } });
      const { writes, signed, signedAgain } = signer([lost]);
      const { data, retired } = seam(writes);

      await data.sever(POST, SHOWN);
      const walked = await data.sever(POST, { ...SHOWN, records: 6 });

      expect(signedAgain).toEqual([]);
      expect(retired).toEqual([]);
      expect(batches).toHaveLength(2);
      expect(signed.at(-1)).toEqual({ ids: ["s-3", "s-4"], expected: WALK_BACK });
      expect(walked).toEqual({ kind: "success", value: { records: 2 } });
    });

    it("a_first_walk_back_that_landed_is_left_alone_and_the_one_stated_now_is_signed", async () => {
      const { batches } = host({ held: false, standing: AFTER, states: { "s-1": "RELAYING", "s-2": "RELAYING" } });
      const { writes, signed, signedAgain } = signer([lost]);
      const { data, retired } = seam(writes);

      await data.sever(POST, SHOWN);
      await data.sever(POST, AFTER);

      expect(signedAgain).toEqual([]);
      expect(retired).toEqual([]);
      expect(batches).toHaveLength(2);
      expect(signed.at(-1)).toEqual({ ids: ["s-3", "s-4"], expected: WALK_BACK_AFTER });
    });

    it("of_a_first_walk_back_that_landed_in_part_only_the_rest_is_retired", async () => {
      const { batches } = host({ held: false, standing: AFTER, states: { "s-1": "RELAYING", "s-2": "AWAITING_PRE_SIGN" } });
      const { writes, signed, signedAgain } = signer([lost]);
      const { data, retired } = seam(writes);

      await data.sever(POST, SHOWN);
      await data.sever(POST, AFTER);

      expect(signedAgain).toEqual([]);
      expect(retired).toEqual(["s-2"]);
      expect(batches).toHaveLength(2);
      expect(signed.at(-1)?.ids).toEqual(["s-3", "s-4"]);
    });

    it("SeveranceConfirm_md_39_while_the_first_approvals_fate_is_unknown_nothing_is_signed", async () => {
      const states: Record<string, string> = { "s-1": "AWAITING_APPROVAL", "s-2": "APPROVAL_UNCONFIRMED" };
      const { batches } = host({ held: false, standing: AFTER, states });
      const { writes, signed, signedAgain } = signer([lost]);
      const { data, retired } = seam(writes);

      await data.sever(POST, SHOWN);
      const unknown = await data.sever(POST, AFTER);

      expect(unknown.kind).toBe("failed");
      expect(signedAgain).toEqual([]);
      expect(signed).toHaveLength(1);
      expect(retired).toEqual([]);
      expect(batches).toHaveLength(1);

      // Its fate known, the next Retry finishes the one the server counts and
      // signs what is stated.
      states["s-2"] = "RELAYING";
      expect((await data.sever(POST, AFTER)).kind).toBe("success");
      expect(signedAgain).toEqual([
        { ids: ["s-1"], expected: expectation([stanceRecord(POST_GRAPH_ID, -1, -0.6)], []) },
      ]);
      expect(retired).toEqual([]);
      expect(signed.at(-1)).toEqual({ ids: ["s-3", "s-4"], expected: WALK_BACK_AFTER });
    });

    it("a_state_read_that_does_not_answer_signs_and_retires_nothing", async () => {
      const { batches } = host({ held: false, states: { "s-2": "NO_ANSWER" } });
      const { writes, signed, signedAgain } = signer([lost]);
      const { data, retired } = seam(writes);

      await data.sever(POST, SHOWN);
      expect((await data.sever(POST, AFTER)).kind).toBe("failed");

      expect(signedAgain).toEqual([]);
      expect(signed).toHaveLength(1);
      expect(retired).toEqual([]);
      expect(batches).toHaveLength(1);
    });

    it("an_account_change_while_the_first_is_read_signs_and_retires_nothing", async () => {
      let account = "acct-a";
      const { batches } = host({ held: false, onRead: () => (account = "acct-b") });
      const { writes, signed, signedAgain } = signer([lost]);
      const { data, retired } = seam(writes, () => account);

      await data.sever(POST, SHOWN);
      expect((await data.sever(POST, AFTER)).kind).toBe("failed");

      expect(signedAgain).toEqual([]);
      expect(signed).toHaveLength(1);
      expect(retired).toEqual([]);
      expect(batches).toHaveLength(1);
    });

    it("a_first_walk_back_still_signing_while_a_pick_lands_is_not_signed_again_blind", async () => {
      const { batches } = host({ held: false, standing: AFTER });
      let release: (answer: Answer) => void = () => {};
      const first = new Promise<Answer>((resolve) => (release = resolve));
      const { writes, signedAgain } = signer([]);
      let calls = 0;
      writes.sign = async (staged) => {
        calls += 1;
        const answer = calls === 1 ? await first : done;
        return staged.map((write) => answer(write.id));
      };
      const { data, retired } = seam(writes);

      const asking = data.sever(POST, SHOWN);
      await vi.waitFor(() => expect(calls).toBe(1));
      await data.commit(POST, PICK);
      release(lost);
      expect((await asking).kind).toBe("failed");
      await data.sever(POST, AFTER);

      expect(signedAgain).toEqual([]);
      expect(retired).toEqual(["s-1", "s-2"]);
      expect(batches).toHaveLength(2);
    });
  });

  it("a walk-back while another toward the target still signs is an act of its own", async () => {
    const { batches } = host({ held: false });
    let release: (answer: Answer) => void = () => {};
    const first = new Promise<Answer>((resolve) => (release = resolve));
    let calls = 0;
    const signedAgain: string[][] = [];
    const writes: WriteSigner = {
      signStaged: vi.fn(),
      sign: vi.fn(async (staged: readonly StagedWriteView[]) => {
        calls += 1;
        const answer = calls === 1 ? await first : done;
        return staged.map((write) => answer(write.id));
      }),
      signAgain: vi.fn(async (ids: readonly string[]) => {
        signedAgain.push([...ids]);
        return ids.map((id) => done(id));
      }),
      signCarriedAtLanding: vi.fn(async () => []),
      resume: vi.fn(async () => []),
    };
    const { data, retired } = seam(writes);

    const asking = data.sever(POST, SHOWN);
    await vi.waitFor(() => expect(writes.sign).toHaveBeenCalledTimes(1));
    await data.sever(POST, SHOWN);

    expect(signedAgain).toEqual([]);
    expect(retired).toEqual([]);
    expect(batches).toHaveLength(2);
    release(done);
    await asking;
  });
});
