// A server that keeps the STANDING RULE for one target, and the signer that
// works against it, so a test of a walk-back can say what was signed, what was
// approved, and where the opinion ends once the network has ordered it.
//
// The rule it keeps is the backend's:
// - a write counts in the standing from its pre-commitment until it lands or
//   expires (crates/postgres-store stance.rs `netted_standing`);
// - a walk-back nets that standing and declares every write still in flight in
//   it as a dependency; over (0, 0) it is refused (crates/api stance.rs
//   `prepare_severance`);
// - a write never approved expires, and every write that depends on it expires
//   with it, approved or not (crates/postgres-store staged.rs `expire_due`).

import { HttpResponse } from "msw/http";

import type { StagedWriteState } from "@/__generated__/graphql";
import type { StagedWriteView } from "@/lib/api/writes-api";
import { fromBase64, toBase64 } from "@/lib/crypto/bytes";
import { Proposal, StructuralBody } from "@/lib/crypto/handshake";
import { ActId, NodeId } from "@/lib/crypto/identifiers";
import { decodeProposal, encodeProposal } from "@/lib/crypto/wire";
import { checkIntent, IntentMismatch, type Expectation } from "@/lib/signing/intent";
import type { WriteResult, WriteSigner } from "@/lib/signing/write-signer";
import { exactSum } from "@/lib/stance/exact";
import type { StancePair } from "@/lib/stance/model";
import type { StanceBundle } from "@/lib/stance/stance-data";
import { gqlLink } from "./gql-link";

const AUTHOR = "c0ffee00".repeat(5);

/** An opinion record's canonical proposal, base64: `pick` toward `targetGraphId`. */
export function opinionProposal(targetGraphId: string, seq: number, pick: StancePair): string {
  const body = new StructuralBody({
    author: AUTHOR,
    seq: BigInt(seq),
    family: "opinion",
    middle: null,
    target: NodeId.parse(targetGraphId),
    pD: pick.pDirected,
    pI: pick.pInterest,
    settlementRef: null,
    license: null,
    assertedParents: [],
  });
  return toBase64(encodeProposal(new Proposal(body, new Uint8Array(), [new ActId(AUTHOR, 1n, "registration")])));
}

/**
 * What goes wrong with one write, until the test takes it away: its
 * pre-commitment never arrives, its approval never arrives, or its approval
 * arrives and the network's answer to it is not recorded.
 */
export type HostFault = "submitLost" | "approvalLost" | "approvalUnconfirmed";

type Write = {
  readonly id: string;
  readonly pick: StancePair;
  readonly deps: readonly string[];
  readonly proposal: string;
  state: StagedWriteState;
};

/** One axis's walk-back in `n` steps, whole steps first (fold.rs `walk_back`). */
function walkBackAxis(total: number, n: number): number[] {
  let left = Math.abs(total);
  return Array.from({ length: n }, () => {
    const step = Math.min(left, 1);
    left = exactSum([left, -step]);
    return (total < 0 ? step : -step) || 0;
  });
}

const clip = (x: number) => Math.max(-1, Math.min(1, x));

export function createStanceHost(targetGraphId: string, ordered: readonly StancePair[]) {
  const records: StancePair[] = [...ordered];
  const writes = new Map<string, Write>();
  /** The handshake material this device keeps, by staged write. */
  const material = new Set<string>();
  const faults = new Map<string, HostFault>();
  const log = {
    /** Each walk-back staged, by its writes. */
    walkBacks: [] as string[][],
    preSigned: [] as string[],
    approved: [] as string[],
    retired: [] as string[],
  };

  const inFlight = () =>
    [...writes.values()].filter((w) => !["AWAITING_PRE_SIGN", "LANDED", "EXPIRED"].includes(w.state));

  const bundle = (): StanceBundle => {
    const counted = [...records, ...inFlight().map((w) => w.pick)];
    const raw = {
      pDirected: exactSum(counted.map((r) => r.pDirected)),
      pInterest: exactSum(counted.map((r) => r.pInterest)),
    };
    const reach = Math.max(Math.abs(raw.pDirected), Math.abs(raw.pInterest));
    return {
      current: { pDirected: clip(raw.pDirected), pInterest: clip(raw.pInterest) },
      rawSum: raw,
      records: counted.length,
      inert: raw.pDirected === 0 || raw.pInterest === 0,
      severed: counted.length > 0 && reach === 0,
      severance: { records: Math.ceil(reach) },
    };
  };

  const stage = (prefix: string, picks: readonly StancePair[], deps: readonly string[]) =>
    picks.map((pick) => {
      const seq = writes.size + 10;
      const id = `${prefix}-${[...writes.keys()].filter((known) => known.startsWith(`${prefix}-`)).length + 1}`;
      const write: Write = {
        id,
        pick,
        deps,
        proposal: opinionProposal(targetGraphId, seq, pick),
        state: "AWAITING_PRE_SIGN",
      };
      writes.set(id, write);
      return write;
    });
  const prepared = (staged: readonly Write[]) =>
    staged.map((w) => ({
      __typename: "PreparedWrite",
      id: w.id,
      family: "OPINION",
      canonicalProposal: w.proposal,
      carried: false,
    }));

  const handlers = [
    gqlLink.query("PostStance", () => {
      const now = bundle();
      return HttpResponse.json({
        data: {
          post: {
            __typename: "Post",
            id: "post-1",
            viewerStance: {
              __typename: "StanceBundle",
              targetGraphId,
              ...now.current,
              rawPDirected: now.rawSum.pDirected,
              rawPInterest: now.rawSum.pInterest,
              recordCount: now.records,
              inert: now.inert,
              severed: now.severed,
              severanceCost: now.severance.records,
              projected: null,
            },
          },
        },
      });
    }),
    gqlLink.mutation("PrepareSeverance", () => {
      const { rawSum, severance } = bundle();
      const n = severance.records;
      if (n === 0) {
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
      const directed = walkBackAxis(rawSum.pDirected, n);
      const interest = walkBackAxis(rawSum.pInterest, n);
      const staged = stage(
        "s",
        directed.map((pDirected, i) => ({ pDirected, pInterest: interest[i] })),
        inFlight().map((w) => w.id),
      );
      log.walkBacks.push(staged.map((w) => w.id));
      return HttpResponse.json({
        data: { prepareSeverance: { __typename: "PreparePayload", writes: prepared(staged), userErrors: [] } },
      });
    }),
    gqlLink.mutation("PrepareStance", ({ variables }) => {
      const { pDirected, pInterest } = variables.input as StancePair;
      const staged = stage("p", [{ pDirected, pInterest }], []);
      return HttpResponse.json({
        data: { prepareStance: { __typename: "PreparePayload", writes: prepared(staged), userErrors: [] } },
      });
    }),
    gqlLink.query("StagedWrite", ({ variables }) => {
      const write = writes.get(variables.id as string);
      return HttpResponse.json({
        data: {
          stagedWrite:
            write === undefined
              ? null
              : {
                  __typename: "StagedWrite",
                  id: write.id,
                  state: write.state,
                  carried: false,
                  family: "OPINION",
                  canonicalProposal: write.proposal,
                  verifiedAct: null,
                  record: null,
                },
        },
      });
    }),
  ];

  // The signer's own rules (write-signer.ts): the whole batch is checked
  // against the expectation before its first signature; each write then goes on
  // from the state it is in, a pre-signed one only with the material kept here.
  const noAnswer = (id: string): WriteResult => ({ kind: "failed", id, cause: new TypeError("Failed to fetch") });
  const signOne = (write: Write): WriteResult => {
    const { id } = write;
    if (write.state === "RELAYING" || write.state === "LANDED") return { kind: "done", id, state: write.state };
    if (write.state === "EXPIRED") {
      material.delete(id);
      return { kind: "refused", id, errors: [{ code: "STAGED_WRITE_EXPIRED", message: "expired", field: null }] };
    }
    if (write.state === "AWAITING_PRE_SIGN") {
      material.add(id);
      if (faults.get(id) === "submitLost") return noAnswer(id);
      write.state = "AWAITING_APPROVAL";
      log.preSigned.push(id);
    } else if (!material.has(id)) {
      return { kind: "refused", id, errors: [{ code: "INTERNAL", message: "handshake material lost", field: null }] };
    }
    if (faults.get(id) === "approvalLost") return noAnswer(id);
    if (faults.get(id) === "approvalUnconfirmed") {
      write.state = "APPROVAL_UNCONFIRMED";
      return noAnswer(id);
    }
    write.state = "RELAYING";
    log.approved.push(id);
    material.delete(id);
    return { kind: "done", id, state: "RELAYING" };
  };
  const signAll = (ids: readonly string[], expected: Expectation): WriteResult[] => {
    const batch = ids.map((id) => writes.get(id)!);
    try {
      checkIntent(expected, AUTHOR, batch.map((w) => decodeProposal(fromBase64(w.proposal))));
    } catch (e) {
      if (!(e instanceof IntentMismatch)) throw e;
      for (const id of ids) material.delete(id);
      return ids.map((id) => ({ kind: "rejectedByDevice", id, reason: e.message }));
    }
    return batch.map(signOne);
  };
  const signer: WriteSigner = {
    signStaged: async (staged, expected) => signAll([staged.id], expected as Expectation)[0],
    sign: async (staged: readonly StagedWriteView[], expected) => signAll(staged.map((w) => w.id), expected),
    signAgain: async (ids, expected) => signAll(ids, expected),
    signCarriedAtLanding: async () => [],
    resume: async () => [],
  };

  return {
    handlers,
    signer,
    faults,
    log,
    bundle,
    /** Forgets this device's material for one write (`IdentityStore.clearHandshake`). */
    clearHandshake: async (id: string) => {
      log.retired.push(id);
      material.delete(id);
    },
    /** The material is gone without anyone retiring it: custody cleared, another device. */
    loseMaterial: (id: string) => void material.delete(id),
    /**
     * The expiry horizon passes: what was never approved expires, with all
     * that depends on it, and the rest lands. Answers the raw total left.
     */
    settle(): StancePair {
      const dead = (w: Write) => w.state === "EXPIRED";
      for (const w of writes.values()) {
        if (w.state === "AWAITING_PRE_SIGN" || w.state === "AWAITING_APPROVAL") w.state = "EXPIRED";
      }
      for (let moved = true; moved; ) {
        moved = false;
        for (const w of writes.values()) {
          if (!dead(w) && w.state !== "LANDED" && w.deps.some((id) => dead(writes.get(id)!))) {
            w.state = "EXPIRED";
            moved = true;
          }
        }
      }
      for (const w of writes.values()) {
        if (w.state !== "RELAYING") continue;
        w.state = "LANDED";
        records.push(w.pick);
      }
      return bundle().rawSum;
    },
  };
}
