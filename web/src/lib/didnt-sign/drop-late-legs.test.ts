// @vitest-environment node

// `Drop it` while a Resume holds the act's material (DidntSign.md:87). A
// Resume takes no lock of the row, so the server is what keeps the two apart:
// a withdrawal is one transaction over every write of the act, and a signature
// or approval that comes after it is refused (schema.graphql `withdrawActs`).
//
// The signer, the seal, the custody and the rows are the real ones; the server
// is a small one with that rule.

import "fake-indexeddb/auto";
import { IDBFactory } from "fake-indexeddb";

import { ApolloClient, HttpLink, InMemoryCache } from "@apollo/client";
import { HttpResponse } from "msw/http";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { fetchStagedWrite, withdrawActs } from "@/lib/api/writes-api";
import { ActorKey } from "@/lib/crypto/actor-key";
import { randomBytes, toBase64 } from "@/lib/crypto/bytes";
import { Tags } from "@/lib/crypto/hashing";
import {
  CONTENT_EDITION,
  contentCommitment,
  DEPENDENCY_EDITION,
  dependencyCommitment,
  type PreSignedProposal,
  Proposal,
  SealedAct,
  StructuralBody,
  VerifiedAct,
} from "@/lib/crypto/handshake";
import { NodeId } from "@/lib/crypto/identifiers";
import { encodeProposal, encodeVerifiedAct } from "@/lib/crypto/wire";
import { createIdentityStore, type IdentityStore } from "@/lib/identity/store";
import type { AuthGuard } from "@/lib/session/guard";
import { createCarriedExpectationStore } from "@/lib/signing/carried";
import { createWriteSigner, type WriteSigner } from "@/lib/signing/write-signer";
import { gqlLink, startMswServer } from "@/test/msw";

import { dropDidntSignRow } from "./drop";
import { addDidntSignRow, listDidntSignRows, resetDidntSignForTests } from "./rows";

// Node has no storage, and the marks take their start word as the page opens:
// one is put in place and the modules are loaded afresh over it.
vi.hoisted(() => {
  const kept = new Map<string, string>();
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => kept.get(key) ?? null,
    setItem: (key: string, value: string) => void kept.set(key, value),
    removeItem: (key: string) => void kept.delete(key),
    clear: () => {
      // The start word stands for as long as this page does.
      for (const key of [...kept.keys()]) if (key !== "cogra.approvalWord") kept.delete(key);
    },
  });
  vi.resetModules();
});

const server = startMswServer();
const guard: AuthGuard = {
  run: (block) => block(),
  prime: async () => {},
  refresh: async () => false,
};
const PERSON = `prof:${"bb".repeat(20)}`;
const mine = { activeAccountId: () => "acct-1" };

type Write = { state: string; withdrawn: boolean; proposal: string; act: string };
let writes: Map<string, Write>;
/** The legs that reached the server, and what it said of each. */
let legs: string[];
/** Runs once, as this leg reaches the server and before it is looked at. */
let before: { leg: string; run: () => Promise<void> } | null;
/** Every write the server let through to Layer 1. */
let ordered: string[];

let hostKey: ActorKey;
let store: IdentityStore;
let client: ApolloClient;
let signer: WriteSigner;

const json = (id: string) => {
  const { state, withdrawn, proposal, act } = writes.get(id)!;
  return {
    __typename: "StagedWrite",
    id,
    state,
    carried: false,
    family: "OPINION",
    canonicalProposal: proposal,
    verifiedAct: state === "AWAITING_APPROVAL" ? act : null,
    withdrawnAt: withdrawn ? "2026-12-31T12:00:00Z" : null,
    record: null,
  };
};
const refusal = (code: string, field: string[] | null = null) => ({ __typename: "UserError", code, message: "no", field });

async function arrives(leg: string) {
  const due = before?.leg === leg ? before.run : null;
  if (due === null) return;
  before = null;
  await due();
}

/** One leg of the handshake: refused where the write is over, else moved on to `next`. */
async function handshakeLeg(name: "submitProposals" | "approveActs", id: string, next: string) {
  const leg = `${name} ${id}`;
  await arrives(leg);
  const write = writes.get(id)!;
  const over = write.state === "EXPIRED";
  legs.push(`${leg} ${over ? "refused" : "taken"}`);
  if (!over) {
    write.state = next;
    if (next === "RELAYING") ordered.push(id);
  }
  return {
    __typename: name === "submitProposals" ? "SubmitProposalsPayload" : "ApproveActsPayload",
    stagedWrites: over ? null : [json(id)],
    userErrors: over ? [refusal("STAGED_WRITE_EXPIRED")] : [],
  };
}

async function sealed(pre: PreSignedProposal): Promise<string> {
  const body = pre.proposal.body;
  const contentSalt = randomBytes(32);
  const depsSalt = randomBytes(32);
  const formed = await pre.preCommitment();
  const actId = body.actId();
  const act = new VerifiedAct({
    body,
    preCommitment: formed,
    preSignature: pre.preSignature,
    contentCommitment: await contentCommitment(actId, formed, contentSalt, await pre.contentPreDigest()),
    depsCommitment: await dependencyCommitment(actId, formed, depsSalt, pre.proposal.deps),
    contentEdition: CONTENT_EDITION,
    depsEdition: DEPENDENCY_EDITION,
  });
  const hostSeal = await hostKey.signTagged(Tags.HOST_SEAL, act.sealMsg());
  return toBase64(encodeVerifiedAct(new SealedAct({ act, contentSalt, depsSalt, hostSeal })));
}

/** An act of these writes, each pre-signed on this device and at the server in `state`, and its row. */
async function halfSigned(states: Record<string, string>): Promise<string> {
  const key = (await store.actorKey())!;
  const author = await key.address();
  let seq = 10n;
  for (const [id, state] of Object.entries(states)) {
    seq += 1n;
    const proposal = new Proposal(
      new StructuralBody({
        author,
        seq,
        family: "opinion",
        middle: null,
        target: NodeId.parse(PERSON),
        pD: 0.4,
        pI: 0.2,
        settlementRef: null,
        license: null,
        assertedParents: [],
      }),
      new Uint8Array(),
      [],
    );
    const pre = await key.preSign(proposal);
    await store.saveHandshake(id, pre);
    writes.set(id, { state, withdrawn: false, proposal: toBase64(encodeProposal(proposal)), act: await sealed(pre) });
  }
  return addDidntSignRow("acct-1", {
    kind: "opinion",
    name: "Ada Lindqvist",
    mark: { kind: "person", handle: "ada", avatarUrl: null },
    pressedAt: Date.now(),
    retry: {
      kind: "staged",
      writeIds: Object.keys(states),
      expectation: { kind: "expectation", writes: [], netting: [] },
    },
    approvalNeverLeft: true,
  });
}

/** The press, as the page asks it. */
function drop(id: string) {
  const deps = {
    account: "acct-1",
    mine: () => true,
    withdraw: (ids: readonly string[]) => withdrawActs(client, ids, "acct-1"),
    read: (write: string) => fetchStagedWrite(client, write, "acct-1"),
  };
  return dropDidntSignRow(id, deps);
}

beforeEach(async () => {
  globalThis.indexedDB = new IDBFactory();
  resetDidntSignForTests(() => globalThis.indexedDB);
  localStorage.clear();
  writes = new Map();
  legs = [];
  ordered = [];
  before = null;
  hostKey = await ActorKey.generate();
  store = createIdentityStore(mine);
  const key = await store.saveActor(Uint8Array.from({ length: 32 }, (_, i) => i + 1), true);
  client = new ApolloClient({ cache: new InMemoryCache(), link: new HttpLink({ uri: "http://localhost/graphql" }) });
  signer = createWriteSigner({
    client,
    guard,
    store,
    carried: createCarriedExpectationStore(mine),
    sleep: () => Promise.resolve(),
  });
  server.use(
    // Read last before an approval is made: the material is in hand, and no mark is written yet.
    gqlLink.query("HostPublicKey", async () => {
      await arrives("hostPublicKey");
      return HttpResponse.json({ data: { hostPublicKey: toBase64(hostKey.publicKeyBytes()) } });
    }),
    gqlLink.query("Me", () =>
      HttpResponse.json({
        data: {
          me: {
            __typename: "User",
            id: "acct-1",
            handle: "ada",
            displayName: { __typename: "DisplayField", value: "Ada" },
            actorPubkey: toBase64(key.publicKeyBytes()),
            accountState: "MEMBER",
            hasReciprocated: true,
            vouchBackDismissed: false,
            invitedBy: null,
          },
        },
      }),
    ),
    gqlLink.query("StagedWrite", ({ variables }) =>
      HttpResponse.json({ data: { stagedWrite: json(String(variables.id)) } }),
    ),
    gqlLink.mutation("SubmitProposals", async ({ variables }) => {
      const { proposals } = (variables as { input: { proposals: { stagedWriteId: string }[] } }).input;
      const submitProposals = await handshakeLeg("submitProposals", proposals[0].stagedWriteId, "AWAITING_APPROVAL");
      return HttpResponse.json({ data: { submitProposals } });
    }),
    gqlLink.mutation("ApproveActs", async ({ variables }) => {
      const { approvals } = (variables as { input: { approvals: { stagedWriteId: string }[] } }).input;
      const approveActs = await handshakeLeg("approveActs", approvals[0].stagedWriteId, "RELAYING");
      return HttpResponse.json({ data: { approveActs } });
    }),
    gqlLink.mutation("WithdrawActs", ({ variables }) => {
      const ids = (variables as { input: { stagedWriteIds: string[] } }).input.stagedWriteIds;
      const errors = ids.flatMap((id, index) => {
        const { state } = writes.get(id)!;
        const code =
          state === "EXPIRED" ? "STAGED_WRITE_EXPIRED" : state === "RELAYING" ? "APPROVAL_OUTCOME_UNKNOWN" : null;
        return code === null ? [] : [refusal(code, ["stagedWriteIds", String(index)])];
      });
      if (errors.length === 0) for (const id of ids) Object.assign(writes.get(id)!, { state: "EXPIRED", withdrawn: true });
      return HttpResponse.json({
        data: {
          withdrawActs: {
            __typename: "WithdrawActsPayload",
            stagedWrites: errors.length === 0 ? ids.map(json) : null,
            userErrors: errors,
          },
        },
      });
    }),
  );
});

describe("a Resume under way as the act is dropped", () => {
  it("its approval, made from material it already held, comes too late: nothing is ordered", async () => {
    const id = await halfSigned({ "w-1": "AWAITING_APPROVAL" });
    before = { leg: "hostPublicKey", run: () => drop(id) };
    expect((await signer.resume()).map(({ kind }) => kind)).toEqual(["refused"]);
    expect(legs).toEqual(["approveActs w-1 refused"]);
    expect(ordered).toEqual([]);
    expect(await listDidntSignRows("acct-1")).toEqual([]);
    expect(await store.handshakeIds()).toEqual([]);
  });

  it("its signature of one write of several comes too late: no part of the act is ordered", async () => {
    const id = await halfSigned({ "w-1": "AWAITING_PRE_SIGN", "w-2": "AWAITING_APPROVAL" });
    before = { leg: "submitProposals w-1", run: () => drop(id) };
    expect((await signer.resume()).some(({ kind }) => kind === "done")).toBe(false);
    expect(legs).toEqual(["submitProposals w-1 refused"]);
    expect(ordered).toEqual([]);
    expect(await listDidntSignRows("acct-1")).toEqual([]);
    expect(await store.handshakeIds()).toEqual([]);
  });

  it("one approval of several at the server first: nothing of the act is dropped, and all of it is ordered", async () => {
    const id = await halfSigned({ "w-1": "AWAITING_APPROVAL", "w-2": "AWAITING_APPROVAL" });
    before = { leg: "approveActs w-2", run: () => drop(id) };
    expect((await signer.resume()).map(({ kind }) => kind)).toEqual(["done", "done"]);
    expect(ordered).toEqual(["w-1", "w-2"]);
    const [row] = await listDidntSignRows("acct-1");
    expect(row).toMatchObject({ id, state: "noWordBack" });
    expect(row!.approvalNeverLeft).toBeUndefined();
  });

  // Last: a page that could not write a mark claims nothing from then on.
  it("a mark the browser refused to write changes nothing of it: the server has the order", async () => {
    const id = await halfSigned({ "w-1": "AWAITING_APPROVAL" });
    const set = localStorage.setItem.bind(localStorage);
    vi.spyOn(localStorage, "setItem").mockImplementation((key, value) => {
      if (key.startsWith("cogra.approvalStarted.")) throw new DOMException("full", "QuotaExceededError");
      set(key, value);
    });
    before = { leg: "approveActs w-1", run: () => drop(id) };
    await signer.resume();
    expect(legs).toEqual(["approveActs w-1 refused"]);
    expect(ordered).toEqual([]);
    expect(await listDidntSignRows("acct-1")).toEqual([]);
  });
});
