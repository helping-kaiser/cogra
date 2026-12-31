// @vitest-environment node

// The device half of the handshake against a simulated host: MSW scripts
// the API while the test plays the host with real crypto — commitments
// over the submitted content pre-digest and dependency list, a real
// Ed25519 host seal — so every verification branch runs against genuine
// bytes.

import "fake-indexeddb/auto";
import { IDBFactory } from "fake-indexeddb";

import { ApolloClient, HttpLink, InMemoryCache } from "@apollo/client";
import { HttpResponse } from "msw/http";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { StagedWriteState } from "@/__generated__/graphql";
import type { StagedWriteView } from "@/lib/api/writes-api";
import { ActorKey } from "@/lib/crypto/actor-key";
import { fromBase64, randomBytes, toBase64, toHex } from "@/lib/crypto/bytes";
import { CryptoUnavailableError, Tags, verifyDigest } from "@/lib/crypto/hashing";
import {
  CONTENT_EDITION,
  contentCommitment,
  DEPENDENCY_EDITION,
  dependencyCommitment,
  PreSignedProposal,
  Proposal,
  SealedAct,
  StructuralBody,
  VerifiedAct,
} from "@/lib/crypto/handshake";
import { ActId, AddrId, NodeId, type Family } from "@/lib/crypto/identifiers";
import {
  decodePreCommitment,
  decodeProposal,
  encodeProposal,
  encodeVerifiedAct,
} from "@/lib/crypto/wire";
import { createIdentityStore, type IdentityStore } from "@/lib/identity/store";
import type { AuthGuard } from "@/lib/session/guard";
import { gqlLink, startMswServer } from "@/test/msw";
import {
  carriedDigest,
  createCarriedExpectationStore,
  type CarriedExpectationStore,
  type CarriedLandingGate,
} from "./carried";
import { expectation, REGISTRATION_EXEMPTION, stanceRecord } from "./intent";
import { createWriteSigner, type WriteResult, type WriteSigner } from "./write-signer";

// A page opens with the browser's storage already there, and takes its start
// word from it as the signer loads (approval-marks.ts). Node has no storage,
// and the shared setup has loaded the signer by now; so one is put in place and
// the modules are loaded afresh for this file (Vitest docs, `vi.mock`: modules
// a setup file cached are cleared by `vi.resetModules` in `vi.hoisted`).
vi.hoisted(() => {
  const kept = new Map<string, string>();
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => kept.get(key) ?? null,
    setItem: (key: string, value: string) => void kept.set(key, value),
    removeItem: (key: string) => void kept.delete(key),
  });
  vi.resetModules();
});

/** The start word's entry, and the word this file's page opened with. */
const WORD = "cogra.approvalWord";
const START_WORD = globalThis.localStorage.getItem(WORD);

const server = startMswServer();

const passthroughGuard: AuthGuard = { run: (block) => block(), prime: async () => {}, refresh: async () => false };

function client() {
  return new ApolloClient({
    cache: new InMemoryCache(),
    link: new HttpLink({ uri: "http://localhost/graphql" }),
  });
}

/** The browser's own storage, which Node lacks: what the signer uses of it. */
function browserStorage() {
  const kept = new Map<string, string>();
  return {
    get length() {
      return kept.size;
    },
    key: (index: number) => [...kept.keys()][index] ?? null,
    getItem: (key: string) => kept.get(key) ?? null,
    setItem: (key: string, value: string) => void kept.set(key, value),
    removeItem: (key: string) => void kept.delete(key),
  };
}

/**
 * The device key every test starts with. Fixed, because the device signs only
 * proposals that name its own address as author, and the staged proposal
 * below is a module constant.
 */
const DEVICE_SEED = Uint8Array.from({ length: 32 }, (_, i) => i + 1);
const DEVICE_ADDRESS = await (await ActorKey.fromSeed(DEVICE_SEED)).address();

function sampleProposal(): Proposal {
  const body = new StructuralBody({
    author: DEVICE_ADDRESS,
    seq: 1n,
    family: "registration",
    middle: null,
    target: new AddrId("bb".repeat(20)),
    pD: 1,
    pI: 0,
    settlementRef: null,
    license: null,
    assertedParents: [],
  });
  return new Proposal(body, new Uint8Array(), [new ActId("cc".repeat(20), 3n, "opinion")]);
}

/**
 * The host's seal over what the device submitted: C_c over the content
 * pre-digest, C_d over the dependency list, both under fresh salts. `body`
 * overrides the body the host seals, to play a host that returns an act the
 * device never pre-signed.
 */
async function sealOver(
  host: ActorKey,
  pre: PreSignedProposal,
  body: StructuralBody = pre.proposal.body,
): Promise<SealedAct> {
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
  return new SealedAct({
    act,
    contentSalt,
    depsSalt,
    hostSeal: await host.signTagged(Tags.HOST_SEAL, act.sealMsg()),
  });
}

/** The same body with another p_i — an act the device never pre-signed. */
function otherBody(body: StructuralBody): StructuralBody {
  return new StructuralBody({ ...body, pI: body.pI === -0.5 ? 0.5 : -0.5 });
}

function stagedJson(id: string, state: StagedWriteState, verifiedAct: string | null) {
  return {
    __typename: "StagedWrite",
    id,
    state,
    family: "REGISTRATION",
    canonicalProposal: PROPOSAL_B64,
    verifiedAct,
    record: null,
  };
}

function view(id: string, state: StagedWriteState, verifiedAct: string | null): StagedWriteView {
  return { id, state, family: "REGISTRATION", canonicalProposal: PROPOSAL_B64, verifiedAct };
}

/** The account, answering with the public key it has attached. */
function meAnswering(actorPubkey: string | null) {
  return gqlLink.query("Me", () =>
    HttpResponse.json({
      data: {
        me: {
          __typename: "User",
          id: "acct-1",
          handle: "ada",
          displayName: { __typename: "DisplayField", value: "Ada" },
          actorPubkey,
          accountState: "MEMBER",
          hasReciprocated: true,
          vouchBackDismissed: false,
          invitedBy: null,
        },
      },
    }),
  );
}

const PROPOSAL = sampleProposal();
const PROPOSAL_B64 = toBase64(encodeProposal(PROPOSAL));
const ID = "sw-1";

/** Decodes what the device submitted back into its pre-signed form. */
function submittedPre(signature: string, actorPub: Uint8Array): PreSignedProposal {
  const blob = decodePreCommitment(fromBase64(signature));
  return new PreSignedProposal({
    proposal: PROPOSAL,
    authorPubkey: actorPub,
    contentNonce: blob.contentNonce,
    dependencyNonce: blob.dependencyNonce,
    preSignature: blob.preSignature,
  });
}

describe("write signer", () => {
  let store: IdentityStore;
  let carried: CarriedExpectationStore;
  let signer: WriteSigner;
  let actorPub: Uint8Array;
  let host: ActorKey;
  let hostHandler: ReturnType<typeof gqlLink.query>;

  beforeEach(async () => {
    globalThis.indexedDB = new IDBFactory();
    vi.stubGlobal("localStorage", browserStorage());
    if (START_WORD !== null) localStorage.setItem(WORD, START_WORD);
    store = createIdentityStore({ activeAccountId: () => "acct-1" });
    carried = createCarriedExpectationStore({ activeAccountId: () => "acct-1" });
    const saved = await store.saveActor(DEVICE_SEED.slice(), true);
    actorPub = saved.publicKeyBytes();
    host = await ActorKey.generate();
    hostHandler = gqlLink.query("HostPublicKey", () =>
      HttpResponse.json({ data: { hostPublicKey: toBase64(host.publicKeyBytes()) } }),
    );
    // Every signing leg first asks whose key the account accepts, so the
    // account answers with THIS device's key by default. It is added
    // here rather than in each test because it is not what any of them
    // is about; `meAnswering` overrides it where it is.
    server.use(meAnswering(toBase64(actorPub)));
    signer = createWriteSigner({
      client: client(),
      guard: passthroughGuard,
      store,
      carried,
      sleep: () => Promise.resolve(),
    });
  });

  it("runs the full handshake on a synchronous seal and clears the material", async () => {
    let sealed: SealedAct | null = null;
    server.use(
      hostHandler,
      gqlLink.mutation("SubmitProposals", async ({ variables }) => {
        const input = (variables as { input: { proposals: { signature: string }[] } }).input;
        const pre = submittedPre(input.proposals[0].signature, actorPub);
        sealed = await sealOver(host, pre);
        return HttpResponse.json({
          data: {
            submitProposals: {
              __typename: "SubmitProposalsPayload",
              stagedWrites: [
                stagedJson(ID, "AWAITING_APPROVAL", toBase64(encodeVerifiedAct(sealed))),
              ],
              userErrors: [],
            },
          },
        });
      }),
      gqlLink.mutation("ApproveActs", async ({ variables }) => {
        const input = (variables as { input: { approvals: { signature: string }[] } }).input;
        if (sealed === null) throw new Error("approve before submit");
        const witnessOk = await verifyDigest(
          actorPub,
          await sealed.approvalDigest(),
          fromBase64(input.approvals[0].signature),
        );
        if (!witnessOk) throw new Error("approval witness does not verify");
        return HttpResponse.json({
          data: {
            approveActs: {
              __typename: "ApproveActsPayload",
              stagedWrites: [stagedJson(ID, "RELAYING", null)],
              userErrors: [],
            },
          },
        });
      }),
    );

    const result = await signer.signStaged(view(ID, "AWAITING_PRE_SIGN", null), REGISTRATION_EXEMPTION);
    expect(result).toEqual({ kind: "done", id: ID, state: "RELAYING" });
    expect(await store.handshake(ID)).toBeNull();
  });

  it("polls for an asynchronous seal, then approves", async () => {
    let sealedB64: string | null = null;
    let polls = 0;
    server.use(
      hostHandler,
      gqlLink.mutation("SubmitProposals", async ({ variables }) => {
        const input = (variables as { input: { proposals: { signature: string }[] } }).input;
        const pre = submittedPre(input.proposals[0].signature, actorPub);
        sealedB64 = toBase64(encodeVerifiedAct(await sealOver(host, pre)));
        return HttpResponse.json({
          data: {
            submitProposals: {
              __typename: "SubmitProposalsPayload",
              stagedWrites: [stagedJson(ID, "SEALING", null)],
              userErrors: [],
            },
          },
        });
      }),
      gqlLink.query("StagedWrite", () => {
        polls += 1;
        return HttpResponse.json({
          data: {
            stagedWrite:
              polls < 2
                ? stagedJson(ID, "SEALING", null)
                : stagedJson(ID, "AWAITING_APPROVAL", sealedB64),
          },
        });
      }),
      gqlLink.mutation("ApproveActs", () =>
        HttpResponse.json({
          data: {
            approveActs: {
              __typename: "ApproveActsPayload",
              stagedWrites: [stagedJson(ID, "RELAYING", null)],
              userErrors: [],
            },
          },
        }),
      ),
    );

    const result = await signer.signStaged(view(ID, "AWAITING_PRE_SIGN", null), REGISTRATION_EXEMPTION);
    expect(result).toEqual({ kind: "done", id: ID, state: "RELAYING" });
    expect(polls).toBe(2);
  });

  it("parks as awaitingSeal when the seal budget runs out, material kept", async () => {
    server.use(
      hostHandler,
      gqlLink.mutation("SubmitProposals", () =>
        HttpResponse.json({
          data: {
            submitProposals: {
              __typename: "SubmitProposalsPayload",
              stagedWrites: [stagedJson(ID, "SEALING", null)],
              userErrors: [],
            },
          },
        }),
      ),
      gqlLink.query("StagedWrite", () =>
        HttpResponse.json({ data: { stagedWrite: stagedJson(ID, "SEALING", null) } }),
      ),
    );

    const result = await signer.signStaged(view(ID, "AWAITING_PRE_SIGN", null), REGISTRATION_EXEMPTION);
    expect(result).toEqual({ kind: "awaitingSeal", id: ID });
    expect(await store.handshake(ID)).not.toBeNull();
  });

  it("a submit refusal ends the handshake and clears the material", async () => {
    server.use(
      gqlLink.mutation("SubmitProposals", () =>
        HttpResponse.json({
          data: {
            submitProposals: {
              __typename: "SubmitProposalsPayload",
              stagedWrites: null,
              userErrors: [
                { __typename: "UserError", message: "bad", code: "SIGNATURE_INVALID", field: null },
              ],
            },
          },
        }),
      ),
    );
    const result = await signer.signStaged(view(ID, "AWAITING_PRE_SIGN", null), REGISTRATION_EXEMPTION);
    expect(result.kind).toBe("refused");
    expect(await store.handshake(ID)).toBeNull();
  });

  it("after a BAD_INPUT submit the next pass pre-signs under fresh nonces", async () => {
    const blobs: { contentNonce: Uint8Array; dependencyNonce: Uint8Array }[] = [];
    server.use(
      gqlLink.mutation("SubmitProposals", ({ variables }) => {
        const input = (variables as { input: { proposals: { signature: string }[] } }).input;
        const blob = decodePreCommitment(fromBase64(input.proposals[0].signature));
        blobs.push({ contentNonce: blob.contentNonce, dependencyNonce: blob.dependencyNonce });
        return HttpResponse.json({
          data: {
            submitProposals: {
              __typename: "SubmitProposalsPayload",
              stagedWrites: null,
              userErrors: [{ __typename: "UserError", message: "reused", code: "BAD_INPUT", field: null }],
            },
          },
        });
      }),
    );

    const first = await signer.signStaged(view(ID, "AWAITING_PRE_SIGN", null), REGISTRATION_EXEMPTION);
    expect(first.kind).toBe("refused");
    expect(await store.handshake(ID)).toBeNull();
    // The staged write is still AWAITING_PRE_SIGN server-side; the next pass
    // holds no material, so it draws both nonces anew.
    const second = await signer.signStaged(view(ID, "AWAITING_PRE_SIGN", null), REGISTRATION_EXEMPTION);
    expect(second.kind).toBe("refused");

    expect(blobs).toHaveLength(2);
    const [a, b] = blobs;
    expect(toHex(b.contentNonce)).not.toBe(toHex(a.contentNonce));
    expect(toHex(b.dependencyNonce)).not.toBe(toHex(a.dependencyNonce));
  });

  it("a rate-limited approve keeps the material and resume completes", async () => {
    let sealedB64: string | null = null;
    let rateLimit = true;
    server.use(
      hostHandler,
      gqlLink.mutation("SubmitProposals", async ({ variables }) => {
        const input = (variables as { input: { proposals: { signature: string }[] } }).input;
        const pre = submittedPre(input.proposals[0].signature, actorPub);
        sealedB64 = toBase64(encodeVerifiedAct(await sealOver(host, pre)));
        return HttpResponse.json({
          data: {
            submitProposals: {
              __typename: "SubmitProposalsPayload",
              stagedWrites: [stagedJson(ID, "AWAITING_APPROVAL", sealedB64)],
              userErrors: [],
            },
          },
        });
      }),
      gqlLink.query("StagedWrite", () =>
        HttpResponse.json({ data: { stagedWrite: stagedJson(ID, "AWAITING_APPROVAL", sealedB64) } }),
      ),
      gqlLink.mutation("ApproveActs", () =>
        HttpResponse.json({
          data: {
            approveActs: {
              __typename: "ApproveActsPayload",
              stagedWrites: rateLimit ? null : [stagedJson(ID, "RELAYING", null)],
              userErrors: rateLimit
                ? [{ __typename: "UserError", message: "slow down", code: "RATE_LIMITED", field: null }]
                : [],
            },
          },
        }),
      ),
    );

    const first = await signer.signStaged(view(ID, "AWAITING_PRE_SIGN", null), REGISTRATION_EXEMPTION);
    expect(first.kind).toBe("refused");
    if (first.kind === "refused") expect(first.errors[0].code).toBe("RATE_LIMITED");
    expect(await store.handshake(ID)).not.toBeNull();

    rateLimit = false;
    const results = await signer.resume();
    expect(results).toEqual([{ kind: "done", id: ID, state: "RELAYING" }]);
    expect(await store.handshake(ID)).toBeNull();
  });

  it("a refused read leg during the seal wait keeps the material", async () => {
    server.use(
      gqlLink.mutation("SubmitProposals", () =>
        HttpResponse.json({
          data: {
            submitProposals: {
              __typename: "SubmitProposalsPayload",
              stagedWrites: [stagedJson(ID, "SEALING", null)],
              userErrors: [],
            },
          },
        }),
      ),
      gqlLink.query("StagedWrite", () =>
        HttpResponse.json({
          errors: [{ message: "slow down", extensions: { code: "RATE_LIMITED" } }],
        }),
      ),
    );

    const result = await signer.signStaged(view(ID, "AWAITING_PRE_SIGN", null), REGISTRATION_EXEMPTION);
    expect(result.kind).toBe("refused");
    if (result.kind === "refused") expect(result.errors[0].code).toBe("RATE_LIMITED");
    expect(await store.handshake(ID)).not.toBeNull();
  });

  it("refuses an unknown staged state without spending the material", async () => {
    const key = await store.actorKey();
    if (key === null) throw new Error("expected a key");
    await store.saveHandshake(ID, await key.preSign(PROPOSAL));

    const result = await signer.signStaged(view(ID, "SOMETHING_NEW" as StagedWriteState, null), REGISTRATION_EXEMPTION);
    expect(result.kind).toBe("refused");
    if (result.kind === "refused") expect(result.errors[0].message).toMatch(/does not know/);
    expect(await store.handshake(ID)).not.toBeNull();
  });

  it("an unconfirmed write re-sends the same approval from the stored material", async () => {
    const key = await store.actorKey();
    if (key === null) throw new Error("expected a key");
    const pre = await key.preSign(PROPOSAL);
    await store.saveHandshake(ID, pre);
    const sealed = toBase64(encodeVerifiedAct(await sealOver(host, pre)));
    const sent: string[] = [];
    server.use(
      hostHandler,
      gqlLink.query("StagedWrite", () =>
        HttpResponse.json({ data: { stagedWrite: stagedJson(ID, "APPROVAL_UNCONFIRMED", sealed) } }),
      ),
      gqlLink.mutation("ApproveActs", ({ variables }) => {
        const input = (variables as { input: { approvals: { signature: string }[] } }).input;
        sent.push(input.approvals[0].signature);
        const unknown = sent.length === 1;
        return HttpResponse.json({
          data: {
            approveActs: {
              __typename: "ApproveActsPayload",
              stagedWrites: unknown ? null : [stagedJson(ID, "RELAYING", null)],
              userErrors: unknown
                ? [{ __typename: "UserError", message: "not recorded", code: "APPROVAL_OUTCOME_UNKNOWN", field: null }]
                : [],
            },
          },
        });
      }),
    );

    const first = await signer.signStaged(view(ID, "AWAITING_APPROVAL", sealed), REGISTRATION_EXEMPTION);
    expect(first.kind).toBe("refused");
    if (first.kind === "refused") expect(first.errors[0].code).toBe("APPROVAL_OUTCOME_UNKNOWN");
    expect(await store.handshake(ID)).not.toBeNull();

    expect(await signer.resume()).toEqual([{ kind: "done", id: ID, state: "RELAYING" }]);
    expect(sent).toHaveLength(2);
    expect(sent[1]).toBe(sent[0]);
    expect(await store.handshake(ID)).toBeNull();
  });

  it("an unconfirmed write without this device's material keeps waiting and spends nothing", async () => {
    let approvals = 0;
    server.use(
      hostHandler,
      gqlLink.mutation("ApproveActs", () => {
        approvals += 1;
        return HttpResponse.json({ data: {} });
      }),
    );
    const result = await signer.signStaged(view(ID, "APPROVAL_UNCONFIRMED", null), REGISTRATION_EXEMPTION);
    expect(result.kind).toBe("refused");
    if (result.kind === "refused") {
      expect(result.errors.every((e) => e.code === "INTERNAL")).toBe(true);
    }
    expect(approvals).toBe(0);
  });

  /** Writes the record shape this device wrote before it kept both nonces, raw, under `ID`. */
  async function seedOneNonceRecord(): Promise<PreSignedProposal> {
    const key = await store.actorKey();
    if (key === null) throw new Error("expected a key");
    const pre = await key.preSign(PROPOSAL);
    await new Promise<void>((resolve, reject) => {
      const req = indexedDB.open("cogra.identity");
      req.onsuccess = () => {
        const db = req.result;
        const tx = db.transaction("handshake", "readwrite");
        tx.objectStore("handshake").put(
          {
            proposal: encodeProposal(PROPOSAL),
            authorPubkey: pre.authorPubkey,
            nonce: pre.contentNonce,
            preSignature: pre.preSignature,
          },
          `acct-1/${ID}`,
        );
        tx.oncomplete = () => {
          db.close();
          resolve();
        };
        tx.onerror = () => reject(tx.error);
      };
      req.onerror = () => reject(req.error);
    });
    return pre;
  }

  it("a stored one-nonce record is no material: an awaiting approval waits for the re-stage", async () => {
    const pre = await seedOneNonceRecord();
    let approvals = 0;
    server.use(
      hostHandler,
      gqlLink.mutation("ApproveActs", () => {
        approvals += 1;
        return HttpResponse.json({ data: {} });
      }),
    );
    const sealed = toBase64(encodeVerifiedAct(await sealOver(host, pre)));

    const result = await signer.signStaged(view(ID, "AWAITING_APPROVAL", sealed), REGISTRATION_EXEMPTION);
    expect(result.kind).toBe("refused");
    if (result.kind === "refused") expect(result.errors[0].message).toMatch(/awaiting re-stage/);
    expect(approvals).toBe(0);
  });

  it("a stored one-nonce record is never pending: resume reports nothing and keeps nothing", async () => {
    await seedOneNonceRecord();
    let reads = 0;
    server.use(
      gqlLink.query("StagedWrite", () => {
        reads += 1;
        return HttpResponse.json({ data: { stagedWrite: stagedJson(ID, "AWAITING_APPROVAL", null) } });
      }),
    );

    expect(await signer.resume()).toEqual([]);
    expect(reads).toBe(0);
    expect(await store.handshakeIds()).toEqual([]);
  });

  it("a transport fault keeps the material and resume re-sends the same nonces", async () => {
    server.use(gqlLink.mutation("SubmitProposals", () => HttpResponse.error()));
    const first = await signer.signStaged(view(ID, "AWAITING_PRE_SIGN", null), REGISTRATION_EXEMPTION);
    expect(first.kind).toBe("failed");
    const parked = await store.handshake(ID);
    expect(parked).not.toBeNull();

    let resent: { contentNonce: Uint8Array; dependencyNonce: Uint8Array } | null = null;
    let sealed: SealedAct | null = null;
    server.use(
      hostHandler,
      gqlLink.query("StagedWrite", () =>
        HttpResponse.json({ data: { stagedWrite: stagedJson(ID, "AWAITING_PRE_SIGN", null) } }),
      ),
      gqlLink.mutation("SubmitProposals", async ({ variables }) => {
        const input = (variables as { input: { proposals: { signature: string }[] } }).input;
        const blob = decodePreCommitment(fromBase64(input.proposals[0].signature));
        resent = { contentNonce: blob.contentNonce, dependencyNonce: blob.dependencyNonce };
        const pre = submittedPre(input.proposals[0].signature, actorPub);
        sealed = await sealOver(host, pre);
        return HttpResponse.json({
          data: {
            submitProposals: {
              __typename: "SubmitProposalsPayload",
              stagedWrites: [
                stagedJson(ID, "AWAITING_APPROVAL", toBase64(encodeVerifiedAct(sealed))),
              ],
              userErrors: [],
            },
          },
        });
      }),
      gqlLink.mutation("ApproveActs", () =>
        HttpResponse.json({
          data: {
            approveActs: {
              __typename: "ApproveActsPayload",
              stagedWrites: [stagedJson(ID, "RELAYING", null)],
              userErrors: [],
            },
          },
        }),
      ),
    );

    const results = await signer.resume();
    expect(results).toEqual([{ kind: "done", id: ID, state: "RELAYING" }]);
    expect(resent).toEqual({ contentNonce: parked?.contentNonce, dependencyNonce: parked?.dependencyNonce });
  });

  it("rejects a seal over a body the device never signed", async () => {
    server.use(
      hostHandler,
      gqlLink.mutation("SubmitProposals", async ({ variables }) => {
        const input = (variables as { input: { proposals: { signature: string }[] } }).input;
        const pre = submittedPre(input.proposals[0].signature, actorPub);
        const sealed = await sealOver(host, pre, otherBody(PROPOSAL.body));
        return HttpResponse.json({
          data: {
            submitProposals: {
              __typename: "SubmitProposalsPayload",
              stagedWrites: [
                stagedJson(ID, "AWAITING_APPROVAL", toBase64(encodeVerifiedAct(sealed))),
              ],
              userErrors: [],
            },
          },
        });
      }),
    );
    const result = await signer.signStaged(view(ID, "AWAITING_PRE_SIGN", null), REGISTRATION_EXEMPTION);
    expect(result.kind).toBe("rejectedByDevice");
    if (result.kind === "rejectedByDevice") expect(result.reason).toMatch(/different act/);
    expect(await store.handshake(ID)).toBeNull();
  });

  it("rejects a seal from the wrong host key", async () => {
    const impostor = await ActorKey.generate();
    server.use(
      hostHandler,
      gqlLink.mutation("SubmitProposals", async ({ variables }) => {
        const input = (variables as { input: { proposals: { signature: string }[] } }).input;
        const pre = submittedPre(input.proposals[0].signature, actorPub);
        const sealed = await sealOver(impostor, pre);
        return HttpResponse.json({
          data: {
            submitProposals: {
              __typename: "SubmitProposalsPayload",
              stagedWrites: [
                stagedJson(ID, "AWAITING_APPROVAL", toBase64(encodeVerifiedAct(sealed))),
              ],
              userErrors: [],
            },
          },
        });
      }),
    );
    const result = await signer.signStaged(view(ID, "AWAITING_PRE_SIGN", null), REGISTRATION_EXEMPTION);
    expect(result.kind).toBe("rejectedByDevice");
    if (result.kind === "rejectedByDevice") expect(result.reason).toMatch(/host seal/);
  });

  it("rejects a malformed canonical proposal without submitting", async () => {
    let submits = 0;
    server.use(
      gqlLink.mutation("SubmitProposals", () => {
        submits += 1;
        return HttpResponse.json({ data: {} });
      }),
    );
    const malformed: StagedWriteView = {
      id: ID,
      state: "AWAITING_PRE_SIGN",
      family: "REGISTRATION",
      canonicalProposal: toBase64(new Uint8Array([0x00])),
      verifiedAct: null,
    };
    const result = await signer.signStaged(malformed, REGISTRATION_EXEMPTION);
    expect(result.kind).toBe("rejectedByDevice");
    expect(submits).toBe(0);
    expect(await store.handshake(ID)).toBeNull();
  });

  it("refuses a sealing staged write when the material is lost", async () => {
    const result = await signer.signStaged(view(ID, "AWAITING_APPROVAL", null), REGISTRATION_EXEMPTION);
    expect(result.kind).toBe("refused");
    if (result.kind === "refused") {
      expect(result.errors[0].code).toBe("INTERNAL");
      expect(result.errors[0].message).toMatch(/awaiting re-stage/);
    }
  });

  it("treats expiry during the seal wait as a refusal and clears", async () => {
    server.use(
      gqlLink.mutation("SubmitProposals", () =>
        HttpResponse.json({
          data: {
            submitProposals: {
              __typename: "SubmitProposalsPayload",
              stagedWrites: [stagedJson(ID, "SEALING", null)],
              userErrors: [],
            },
          },
        }),
      ),
      gqlLink.query("StagedWrite", () =>
        HttpResponse.json({ data: { stagedWrite: stagedJson(ID, "EXPIRED", null) } }),
      ),
    );
    const result = await signer.signStaged(view(ID, "AWAITING_PRE_SIGN", null), REGISTRATION_EXEMPTION);
    expect(result.kind).toBe("refused");
    if (result.kind === "refused") expect(result.errors[0].code).toBe("STAGED_WRITE_EXPIRED");
    expect(await store.handshake(ID)).toBeNull();
  });

  it("completes already-relaying and expired states without a handshake", async () => {
    const key = await store.actorKey();
    if (key === null) throw new Error("expected a key");

    expect(await signer.signStaged(view(ID, "RELAYING", null), REGISTRATION_EXEMPTION)).toEqual({
      kind: "done",
      id: ID,
      state: "RELAYING",
    });

    const expired = await signer.signStaged(view(ID, "EXPIRED", null), REGISTRATION_EXEMPTION);
    expect(expired.kind).toBe("refused");
    if (expired.kind === "refused") expect(expired.errors[0].code).toBe("STAGED_WRITE_EXPIRED");
  });

  it("resume refuses a vanished staged write and clears the material", async () => {
    server.use(gqlLink.mutation("SubmitProposals", () => HttpResponse.error()));
    await signer.signStaged(view(ID, "AWAITING_PRE_SIGN", null), REGISTRATION_EXEMPTION);
    server.use(
      gqlLink.query("StagedWrite", () => HttpResponse.json({ data: { stagedWrite: null } })),
    );
    const results = await signer.resume();
    expect(results).toHaveLength(1);
    expect(results[0].kind).toBe("refused");
    if (results[0].kind === "refused") expect(results[0].errors[0].code).toBe("NOT_FOUND");
    expect(await store.handshakeIds()).toEqual([]);
  });

  it("fails without an actor key on this device", async () => {
    globalThis.indexedDB = new IDBFactory();
    const emptyStore = createIdentityStore({ activeAccountId: () => "acct-1" });
    const keyless = createWriteSigner({
      client: client(),
      guard: passthroughGuard,
      store: emptyStore,
      carried,
      sleep: () => Promise.resolve(),
    });
    const result = await keyless.signStaged(view(ID, "AWAITING_PRE_SIGN", null), REGISTRATION_EXEMPTION);
    expect(result.kind).toBe("failed");
  });

  // W-HUSK-COMPARE-ATTACHED: `hasKey` answers through the same predicate the
  // signature checks (`keyUsable`), so a pad never offers a signing the signer
  // refuses; an attached key that cannot be read stays "here" (the
  // orchestrator's ruling, pending design's law (seam 575 point 6)).
  describe("hasKey", () => {
    it("is true for the attached key", async () => {
      expect(await signer.hasKey?.()).toBe(true);
    });

    it("is false for a slot key the account has not attached", async () => {
      const other = await ActorKey.generate();
      server.use(meAnswering(toBase64(other.publicKeyBytes())));
      expect(await signer.hasKey?.()).toBe(false);
    });

    it("is true before any key is attached", async () => {
      server.use(meAnswering(null));
      expect(await signer.hasKey?.()).toBe(true);
    });

    it("stays true when the attached key cannot be read", async () => {
      server.use(gqlLink.query("Me", () => HttpResponse.error()));
      expect(await signer.hasKey?.()).toBe(true);
    });

    it("is false with no key in the slot", async () => {
      globalThis.indexedDB = new IDBFactory();
      const keyless = createWriteSigner({
        client: client(),
        guard: passthroughGuard,
        store: createIdentityStore({ activeAccountId: () => "acct-1" }),
        carried,
        sleep: () => Promise.resolve(),
      });
      expect(await keyless.hasKey?.()).toBe(false);
    });
  });

  // WCRYPT-04: the slot-versus-attached invariant, on the post-membership
  // path. A slot filled by another account's restore must not sign — and
  // it must say so rather than fail quietly, because the fix is a restore
  // the reader has to be told to make.
  it("refuses to sign with a key the account has not attached", async () => {
    const other = await ActorKey.generate();
    server.use(meAnswering(toBase64(other.publicKeyBytes())));

    const result = await signer.signStaged(view(ID, "AWAITING_PRE_SIGN", null), REGISTRATION_EXEMPTION);
    expect(result.kind).toBe("refused");
    if (result.kind === "refused") expect(result.errors[0].code).toBe("FORBIDDEN");
    // Not spent: a restore of the account's own key finishes this write.
    expect(await store.handshake(ID)).toBeNull();
  });

  it("refuses every write of a batch when the device key is not the account's", async () => {
    const other = await ActorKey.generate();
    server.use(meAnswering(toBase64(other.publicKeyBytes())));

    const pick = stanceRecord(PERSON, 0.4, 0.2);
    const results = await signer.sign(
      [await stanceView("sw-a", "AWAITING_PRE_SIGN", 0.4, 0.2), await stanceView("sw-b", "AWAITING_PRE_SIGN", 0.4, 0.2)],
      expectation([pick, pick]),
    );
    expect(results.map((r) => r.kind)).toEqual(["refused", "refused"]);
    expect(results.map((r) => r.id)).toEqual(["sw-a", "sw-b"]);
  });

  it("signs a batch in order, one result per write", async () => {
    const results = await signer.sign(
      [await stanceView("sw-a", "RELAYING", 0.4, 0.2), await stanceView("sw-b", "LANDED", 0.1, 0.1)],
      expectation([stanceRecord(PERSON, 0.4, 0.2), stanceRecord(PERSON, 0.1, 0.1)]),
    );
    expect(results).toEqual([
      { kind: "done", id: "sw-a", state: "RELAYING" },
      { kind: "done", id: "sw-b", state: "LANDED" },
    ]);
  });

  it("signs nothing, and asks the account nothing, for an empty batch", async () => {
    expect(await signer.sign([], expectation([]))).toEqual([]);
  });

  it("no batch signer entry point accepts a batch without an expectation", async () => {
    // The type is the guard: a call site that builds no expectation does
    // not compile. tsc fails this file if the directive ever goes unused.
    // @ts-expect-error — `sign` has no overload without an expectation.
    await expect(signer.sign([])).resolves.toEqual([]);
  });

  // ---- the intent check (intent.ts), against a prepare that lies ----------

  /** Counts every submit, so a test can prove nothing was pre-signed. */
  function countingSubmits(): { count: () => number } {
    let submits = 0;
    server.use(
      gqlLink.mutation("SubmitProposals", () => {
        submits += 1;
        return HttpResponse.json({ data: {} });
      }),
    );
    return { count: () => submits };
  }

  it("a write whose body disagrees with its form is refused on device", async () => {
    const submits = countingSubmits();
    // The pad picked (0.4, 0.2); the prepare served a subtly different
    // valence — the stance the user never chose.
    const results = await signer.sign(
      [await stanceView("sw-a", "AWAITING_PRE_SIGN", 0.4, 0.25)],
      expectation([stanceRecord(PERSON, 0.4, 0.2)]),
    );
    expect(results.map((r) => r.kind)).toEqual(["rejectedByDevice"]);
    expect(submits.count()).toBe(0);
    expect(await store.handshakeIds()).toEqual([]);
  });

  it("a batch with one mismatched write signs none of its writes", async () => {
    const submits = countingSubmits();
    const results = await signer.sign(
      [
        await stanceView("sw-a", "AWAITING_PRE_SIGN", 0.4, 0.2),
        await stanceView("sw-b", "AWAITING_PRE_SIGN", -0.3, 0.2),
      ],
      expectation([stanceRecord(PERSON, 0.4, 0.2), stanceRecord(PERSON, 0.3, 0.2)]),
    );
    expect(results.map((r) => r.kind)).toEqual(["rejectedByDevice", "rejectedByDevice"]);
    // The intent check runs before the first pre-signature of the batch:
    // the matching first write was not pre-signed either.
    expect(submits.count()).toBe(0);
    expect(await store.handshakeIds()).toEqual([]);
  });

  it("a write carrying an injected payload is refused on device", async () => {
    const submits = countingSubmits();
    const results = await signer.sign(
      [await stanceView("sw-a", "AWAITING_PRE_SIGN", 0.4, 0.2, new Uint8Array([1]))],
      expectation([stanceRecord(PERSON, 0.4, 0.2)]),
    );
    expect(results.map((r) => r.kind)).toEqual(["rejectedByDevice"]);
    expect(submits.count()).toBe(0);
  });

  it("the staged registration is the one named exemption from the intent check", async () => {
    const submits = countingSubmits();
    // A stance served where a Registration was expected: the exemption
    // holds for a Registration and nothing else.
    const result = await signer.signStaged(
      await stanceView("sw-a", "AWAITING_PRE_SIGN", 0.4, 0.2),
      REGISTRATION_EXEMPTION,
    );
    expect(result.kind).toBe("rejectedByDevice");
    expect(submits.count()).toBe(0);
  });

  it("a staged write served with its form expectation signs through the same leg", async () => {
    const result = await signer.signStaged(
      await stanceView("sw-a", "RELAYING", 0.4, 0.2),
      expectation([stanceRecord(PERSON, 0.4, 0.2)]),
    );
    expect(result).toEqual({ kind: "done", id: "sw-a", state: "RELAYING" });
  });
  // ---- the carried branch (PR-88: CI-G5 ruled (a)+(a1)) -------------------

  /** The ruled dependency completion the landing appends. */
  const COMPLETION = [
    new ActId("dd".repeat(20), 1n, "registration"),
    new ActId("ee".repeat(20), 4n, "opinion"),
  ];

  /**
   * The host for one released write: seals exactly what `served` carries
   * and relays the approval — the whole handshake, counting the submits.
   */
  function sealingHost(served: StagedWriteView): { count: () => number } {
    let submits = 0;
    const proposal = decoded(served);
    const node = (state: StagedWriteState, verifiedAct: string | null) => ({
      ...stagedJson(served.id, state, verifiedAct),
      family: served.family,
      canonicalProposal: served.canonicalProposal,
    });
    server.use(
      hostHandler,
      gqlLink.mutation("SubmitProposals", async ({ variables }) => {
        submits += 1;
        const input = (variables as { input: { proposals: { signature: string }[] } }).input;
        const blob = decodePreCommitment(fromBase64(input.proposals[0].signature));
        const pre = new PreSignedProposal({
          proposal,
          authorPubkey: actorPub,
          contentNonce: blob.contentNonce,
          dependencyNonce: blob.dependencyNonce,
          preSignature: blob.preSignature,
        });
        const sealed = await sealOver(host, pre);
        return HttpResponse.json({
          data: {
            submitProposals: {
              __typename: "SubmitProposalsPayload",
              stagedWrites: [node("AWAITING_APPROVAL", toBase64(encodeVerifiedAct(sealed)))],
              userErrors: [],
            },
          },
        });
      }),
      gqlLink.mutation("ApproveActs", () =>
        HttpResponse.json({
          data: {
            approveActs: {
              __typename: "ApproveActsPayload",
              stagedWrites: [node("RELAYING", null)],
              userErrors: [],
            },
          },
        }),
      ),
    );
    return { count: () => submits };
  }

  /** The applicant's prepare: the stance, checked and kept for the landing. */
  async function preparedCarried(): Promise<void> {
    const results = await signer.sign(
      [await stanceView("sw-c", "CARRIED", 0.4, 0.2)],
      expectation([stanceRecord(PERSON, 0.4, 0.2)]),
    );
    expect(results).toEqual([{ kind: "carried", id: "sw-c" }]);
  }

  it("a_carried_write_is_intent_checked_at_its_prepare_and_kept_not_signed", async () => {
    const submits = countingSubmits();
    const staged = await stanceView("sw-c", "CARRIED", 0.4, 0.2);
    const results = await signer.sign([staged], expectation([stanceRecord(PERSON, 0.4, 0.2)]));
    expect(results).toEqual([{ kind: "carried", id: "sw-c" }]);
    // Nothing pre-signed, nothing spent — and what was verified is kept.
    expect(submits.count()).toBe(0);
    expect(await store.handshakeIds()).toEqual([]);
    expect(await carried.get("sw-c")).toEqual(await carriedDigest(decoded(staged)));
  });

  it("a_carried_write_that_disagrees_with_its_form_is_refused_at_its_prepare_and_nothing_is_kept", async () => {
    const submits = countingSubmits();
    const results = await signer.sign(
      [await stanceView("sw-c", "CARRIED", 0.4, 0.25)],
      expectation([stanceRecord(PERSON, 0.4, 0.2)]),
    );
    expect(results.map((r) => r.kind)).toEqual(["rejectedByDevice"]);
    expect(submits.count()).toBe(0);
    expect(await carried.get("sw-c")).toBeNull();
  });

  it("the_landing_signs_a_carried_write_equal_to_its_kept_expectation_modulo_the_dependency_completion", async () => {
    await preparedCarried();
    const released = await stanceView("sw-c", "AWAITING_PRE_SIGN", 0.4, 0.2, new Uint8Array(), COMPLETION);
    const submits = sealingHost(released);
    const results = await signer.signCarriedAtLanding([released]);
    expect(submits.count()).toBe(1);
    expect(results).toEqual([{ kind: "done", id: "sw-c", state: "RELAYING" }]);
    // Pre-signed and handed to the backend: the expectation has done its job.
    expect(await carried.get("sw-c")).toBeNull();
  });

  it("a_released_carried_write_that_differs_from_its_kept_expectation_refuses_the_whole_batch", async () => {
    await preparedCarried();
    const submits = countingSubmits();
    const results = await signer.signCarriedAtLanding([
      // Prepared on another device: nothing kept for it…
      await stanceView("sw-other", "AWAITING_PRE_SIGN", 0.1, 0.1, new Uint8Array(), COMPLETION),
      // …but the served value is not the one this device verified.
      await stanceView("sw-c", "AWAITING_PRE_SIGN", 0.9, 0.2, new Uint8Array(), COMPLETION),
    ]);
    expect(results.map((r) => r.kind)).toEqual(["rejectedByDevice", "rejectedByDevice"]);
    expect(submits.count()).toBe(0);
    // KEPT through the refusal: the next poll checks against it again.
    expect(await carried.get("sw-c")).not.toBeNull();
  });

  it("a_released_carried_write_with_an_injected_payload_is_refused", async () => {
    await preparedCarried();
    const submits = countingSubmits();
    const results = await signer.signCarriedAtLanding([
      await stanceView("sw-c", "AWAITING_PRE_SIGN", 0.4, 0.2, Uint8Array.of(1), COMPLETION),
    ]);
    expect(results.map((r) => r.kind)).toEqual(["rejectedByDevice"]);
    expect(submits.count()).toBe(0);
  });

  it("a_released_write_that_does_not_parse_is_refused", async () => {
    const submits = countingSubmits();
    const results = await signer.signCarriedAtLanding([
      { ...view("sw-c", "AWAITING_PRE_SIGN", null), canonicalProposal: toBase64(Uint8Array.of(1, 2)) },
    ]);
    expect(results.map((r) => r.kind)).toEqual(["rejectedByDevice"]);
    expect(submits.count()).toBe(0);
  });

  // ---- no family is exempt from the carried check at the landing ----------

  it.each(["opinion", "publish", "tag", "reference", "affinity"] as const)(
    "a_released_%s_this_device_never_prepared_is_refused_not_exempt",
    async (family) => {
      const submits = countingSubmits();
      const results = await signer.signCarriedAtLanding([
        await stanceView("sw-c", "AWAITING_PRE_SIGN", 0.4, 0.2, new Uint8Array(), COMPLETION, family),
      ]);
      expect(results).toEqual([
        {
          kind: "rejectedByDevice",
          id: "sw-c",
          reason: "this device holds no prepare-time check for the released carried write",
        },
      ]);
      expect(submits.count()).toBe(0);
    },
  );

  it("one_digest_less_write_refuses_the_whole_released_batch", async () => {
    await preparedCarried();
    const submits = countingSubmits();
    const results = await signer.signCarriedAtLanding([
      // Verified at its prepare on this device…
      await stanceView("sw-c", "AWAITING_PRE_SIGN", 0.4, 0.2, new Uint8Array(), COMPLETION),
      // …but the batch also releases a Tag nothing on this device verified.
      await stanceView("sw-tag", "AWAITING_PRE_SIGN", 0.5, 0.5, new Uint8Array(), COMPLETION, "tag"),
    ]);
    expect(results.map((r) => r.kind)).toEqual(["rejectedByDevice", "rejectedByDevice"]);
    expect(submits.count()).toBe(0);
    expect(await store.handshakeIds()).toEqual([]);
    expect(await carried.get("sw-c")).not.toBeNull();
  });

  it("a_non_opinion_write_with_its_kept_expectation_still_signs_at_the_landing", async () => {
    // A family checked at its prepare on this device signs against its kept
    // digest.
    const prepared = await stanceView("sw-c", "CARRIED", 0.5, 0.5, new Uint8Array(), [], "tag");
    await carried.save("sw-c", await carriedDigest(decoded(prepared)));
    const released = await stanceView("sw-c", "AWAITING_PRE_SIGN", 0.5, 0.5, new Uint8Array(), COMPLETION, "tag");
    const submits = sealingHost(released);
    const results = await signer.signCarriedAtLanding([released]);
    expect(submits.count()).toBe(1);
    expect(results).toEqual([{ kind: "done", id: "sw-c", state: "RELAYING" }]);
  });

  it("a_released_write_with_its_kept_expectation_still_runs_the_approve_checks", async () => {
    // Passing the carried check does not skip the handshake: a seal over a
    // body the device never pre-signed is refused at the approve step.
    const released = await stanceView("sw-c", "AWAITING_PRE_SIGN", 0.4, 0.2, new Uint8Array(), COMPLETION);
    const proposal = decoded(released);
    await carried.save("sw-c", await carriedDigest(proposal));
    let submits = 0;
    server.use(
      hostHandler,
      gqlLink.mutation("SubmitProposals", async ({ variables }) => {
        submits += 1;
        const input = (variables as { input: { proposals: { signature: string }[] } }).input;
        const blob = decodePreCommitment(fromBase64(input.proposals[0].signature));
        const pre = new PreSignedProposal({
          proposal,
          authorPubkey: actorPub,
          contentNonce: blob.contentNonce,
          dependencyNonce: blob.dependencyNonce,
          preSignature: blob.preSignature,
        });
        const sealed = await sealOver(host, pre, otherBody(proposal.body));
        return HttpResponse.json({
          data: {
            submitProposals: {
              __typename: "SubmitProposalsPayload",
              stagedWrites: [
                {
                  ...stagedJson("sw-c", "AWAITING_APPROVAL", toBase64(encodeVerifiedAct(sealed))),
                  family: released.family,
                  canonicalProposal: released.canonicalProposal,
                },
              ],
              userErrors: [],
            },
          },
        });
      }),
    );
    const [result] = await signer.signCarriedAtLanding([released]);
    expect(submits).toBe(1);
    expect(result.kind).toBe("rejectedByDevice");
    if (result.kind === "rejectedByDevice") expect(result.reason).toMatch(/different act/);
    expect(await store.handshake("sw-c")).toBeNull();
  });

  it("the_landing_gate_holds_the_carried_batch_back_without_spending_anything", async () => {
    await preparedCarried();
    const asked: string[][] = [];
    const gate: CarriedLandingGate = async (batch) => {
      asked.push(batch.map((write) => write.id));
      return { kind: "notReady", reason: "the media move is not confirmed yet" };
    };
    const gated = createWriteSigner({
      client: client(),
      guard: passthroughGuard,
      store,
      carried,
      carriedGate: gate,
      sleep: () => Promise.resolve(),
    });
    const submits = countingSubmits();
    const results = await gated.signCarriedAtLanding([
      await stanceView("sw-c", "AWAITING_PRE_SIGN", 0.4, 0.2, new Uint8Array(), COMPLETION),
    ]);
    expect(asked).toEqual([["sw-c"]]);
    expect(results.map((r) => r.kind)).toEqual(["failed"]);
    expect(submits.count()).toBe(0);
    expect(await carried.get("sw-c")).not.toBeNull();
  });

  it("the_landing_gate_is_never_asked_for_a_batch_the_intent_check_refused", async () => {
    await preparedCarried();
    let asked = 0;
    const gated = createWriteSigner({
      client: client(),
      guard: passthroughGuard,
      store,
      carried,
      carriedGate: async () => {
        asked += 1;
        return { kind: "ready" };
      },
      sleep: () => Promise.resolve(),
    });
    await gated.signCarriedAtLanding([
      await stanceView("sw-c", "AWAITING_PRE_SIGN", 0.9, 0.2, new Uint8Array(), COMPLETION),
    ]);
    expect(asked).toBe(0);
  });

  // ---- whether a failed write's approval left the device (`approvalNeverLeft`) ----
  // Every test here signs under an id of its own: what a page has already
  // tried is remembered per staged write.

  describe("what a failed write says of its approval", () => {
    afterEach(() => {
      vi.restoreAllMocks();
    });

    const neverLeft = (result: WriteResult) => ("approvalNeverLeft" in result ? result.approvalNeverLeft : undefined);

    /** The host seals the first signature at once. */
    function sealsAtOnce(id: string) {
      server.use(
        hostHandler,
        gqlLink.mutation("SubmitProposals", async ({ variables }) => {
          const input = (variables as { input: { proposals: { signature: string }[] } }).input;
          const pre = submittedPre(input.proposals[0].signature, actorPub);
          return HttpResponse.json({
            data: {
              submitProposals: {
                __typename: "SubmitProposalsPayload",
                stagedWrites: [
                  stagedJson(id, "AWAITING_APPROVAL", toBase64(encodeVerifiedAct(await sealOver(host, pre)))),
                ],
                userErrors: [],
              },
            },
          });
        }),
      );
    }

    async function failedSigning(staged: StagedWriteView): Promise<WriteResult> {
      const result = await signer.signStaged(staged, REGISTRATION_EXEMPTION);
      expect(result.kind).toBe("failed");
      return result;
    }

    it("an account that could not be read: the approval never left", async () => {
      server.use(gqlLink.query("Me", () => HttpResponse.error()));
      expect(neverLeft(await failedSigning(view("sw-left-me", "AWAITING_PRE_SIGN", null)))).toBe(true);
    });

    it("an account that could not be read, over a write already sealed: not known", async () => {
      server.use(gqlLink.query("Me", () => HttpResponse.error()));
      for (const state of ["AWAITING_APPROVAL", "APPROVAL_UNCONFIRMED", "RELAYING", "LANDED", "EXPIRED"] as const) {
        expect(neverLeft(await failedSigning(view(`sw-left-${state}`, state, null)))).toBeUndefined();
      }
      const unknown = view("sw-left-new", "SOMETHING_NEW" as StagedWriteState, null);
      expect(neverLeft(await failedSigning(unknown))).toBeUndefined();
    });

    it("no key on this device: the approval never left", async () => {
      vi.spyOn(store, "actorKey").mockResolvedValue(null);
      expect(neverLeft(await failedSigning(view("sw-left-key", "AWAITING_PRE_SIGN", null)))).toBe(true);
    });

    it("a browser that cannot check the batch: the approval never left", async () => {
      const staged = await stanceView("sw-left-check", "AWAITING_PRE_SIGN", 0.4, 0.2);
      vi.spyOn(ActorKey.prototype, "address").mockRejectedValue(new CryptoUnavailableError("no digest"));
      const pick = expectation([stanceRecord(PERSON, 0.4, 0.2)]);
      const [result] = await signer.sign([staged], pick);
      expect(result.kind).toBe("failed");
      expect(neverLeft(result)).toBe(true);
    });

    it("a browser that cannot make the first signature: the approval never left", async () => {
      vi.spyOn(ActorKey.prototype, "preSign").mockRejectedValue(new CryptoUnavailableError("no Ed25519"));
      expect(neverLeft(await failedSigning(view("sw-left-presign", "AWAITING_PRE_SIGN", null)))).toBe(true);
    });

    it("a browser that cannot check the seal: the approval never left", async () => {
      sealsAtOnce("sw-left-seal");
      vi.spyOn(ActorKey.prototype, "approve").mockRejectedValue(new CryptoUnavailableError("no Ed25519"));
      expect(neverLeft(await failedSigning(view("sw-left-seal", "AWAITING_PRE_SIGN", null)))).toBe(true);
    });

    it("the host's key could not be read: the approval never left", async () => {
      sealsAtOnce("sw-left-hostkey");
      server.use(gqlLink.query("HostPublicKey", () => HttpResponse.error()));
      expect(neverLeft(await failedSigning(view("sw-left-hostkey", "AWAITING_PRE_SIGN", null)))).toBe(true);
    });

    it("the approval call failed: never said not to have left", async () => {
      sealsAtOnce("sw-left-approve");
      server.use(gqlLink.mutation("ApproveActs", () => HttpResponse.error()));
      expect(neverLeft(await failedSigning(view("sw-left-approve", "AWAITING_PRE_SIGN", null)))).toBeUndefined();
    });

    it("the approval call was answered with nothing it can read: never said not to have left", async () => {
      sealsAtOnce("sw-left-empty");
      server.use(
        gqlLink.mutation("ApproveActs", () =>
          HttpResponse.json({
            data: { approveActs: { __typename: "ApproveActsPayload", stagedWrites: [], userErrors: [] } },
          }),
        ),
      );
      expect(neverLeft(await failedSigning(view("sw-left-empty", "AWAITING_PRE_SIGN", null)))).toBeUndefined();
    });

    it("a write already sealed when it is handed in: a fault before this pass's approval is not known to be the first", async () => {
      const key = await store.actorKey();
      if (key === null) throw new Error("expected a key");
      const pre = await key.preSign(PROPOSAL);
      const sealed = toBase64(encodeVerifiedAct(await sealOver(host, pre)));
      server.use(gqlLink.query("HostPublicKey", () => HttpResponse.error()));
      for (const state of ["AWAITING_APPROVAL", "APPROVAL_UNCONFIRMED"] as const) {
        // An id each: a second use of one id would be unset for that reason alone.
        const id = `sw-left-sealed-${state}`;
        await store.saveHandshake(id, pre);
        expect(neverLeft(await failedSigning(view(id, state, sealed)))).toBeUndefined();
      }
    });

    it("resume of an id whose material is gone by the time it is read: not known", async () => {
      vi.spyOn(store, "handshakeIds").mockResolvedValue(["sw-left-gone"]);
      const [result] = await signer.resume();
      expect(result.kind).toBe("failed");
      expect(neverLeft(result)).toBeUndefined();
    });

    it("the landing on a device with no key, or in a browser that cannot check the batch: the approval never left", async () => {
      const released = (id: string) =>
        stanceView(id, "AWAITING_PRE_SIGN", 0.4, 0.2, new Uint8Array(), COMPLETION);
      const unchecked = await released("sw-left-landing-check");
      const keyless = await released("sw-left-landing-key");
      vi.spyOn(carried, "get").mockRejectedValue(new CryptoUnavailableError("no digest"));
      const [first] = await signer.signCarriedAtLanding([unchecked]);
      expect([first.kind, neverLeft(first)]).toEqual(["failed", true]);

      vi.spyOn(store, "actorKey").mockResolvedValue(null);
      const [second] = await signer.signCarriedAtLanding([keyless]);
      expect([second.kind, neverLeft(second)]).toEqual(["failed", true]);
    });

    it("a carried write whose check could not be kept: the approval never left", async () => {
      vi.spyOn(carried, "save").mockRejectedValue(new Error("custody is closed"));
      const staged = await stanceView("sw-left-carried", "CARRIED", 0.4, 0.2);
      const [result] = await signer.sign([staged], expectation([stanceRecord(PERSON, 0.4, 0.2)]));
      expect(result.kind).toBe("failed");
      expect(neverLeft(result)).toBe(true);
    });

    it("the landing: held back by its gate or its first step the approval never left, failed at the approval it is not known", async () => {
      const release = async (id: string) => {
        const released = await stanceView(id, "AWAITING_PRE_SIGN", 0.4, 0.2, new Uint8Array(), COMPLETION);
        await carried.save(id, await carriedDigest(decoded(released)));
        return released;
      };
      const gated = createWriteSigner({
        client: client(),
        guard: passthroughGuard,
        store,
        carried,
        carriedGate: async () => ({ kind: "notReady", reason: "the media move is not confirmed yet" }),
        sleep: () => Promise.resolve(),
      });
      const [held] = await gated.signCarriedAtLanding([await release("sw-left-gate")]);
      expect([held.kind, neverLeft(held)]).toEqual(["failed", true]);

      server.use(gqlLink.mutation("SubmitProposals", () => HttpResponse.error()));
      const [unsent] = await signer.signCarriedAtLanding([await release("sw-left-landing-submit")]);
      expect([unsent.kind, neverLeft(unsent)]).toEqual(["failed", true]);

      const released = await release("sw-left-landing-approve");
      sealingHost(released);
      server.use(gqlLink.mutation("ApproveActs", () => HttpResponse.error()));
      const [sent] = await signer.signCarriedAtLanding([released]);
      expect([sent.kind, neverLeft(sent)]).toEqual(["failed", undefined]);
    });

    // Every path that can say it, each with a fault of its own before the
    // approval: said while the browser holds no mark of the write, and not
    // once another tab has left one.
    const pick = () => expectation([stanceRecord(PERSON, 0.4, 0.2)]);
    const stance = (id: string, state: StagedWriteState = "AWAITING_PRE_SIGN") => stanceView(id, state, 0.4, 0.2);
    const released = async (id: string) => {
      const served = await stanceView(id, "AWAITING_PRE_SIGN", 0.4, 0.2, new Uint8Array(), COMPLETION);
      await carried.save(id, await carriedDigest(decoded(served)));
      return served;
    };
    const submitDies = () => server.use(gqlLink.mutation("SubmitProposals", () => HttpResponse.error()));
    /** The server's answer to a read of `served`; any other id dies on the wire. */
    const reads = (served: StagedWriteView) =>
      server.use(
        gqlLink.query("StagedWrite", ({ variables }) =>
          (variables as { id: string }).id === served.id
            ? HttpResponse.json({
                data: {
                  stagedWrite: {
                    ...stagedJson(served.id, served.state, null),
                    family: served.family,
                    canonicalProposal: served.canonicalProposal,
                  },
                },
              })
            : HttpResponse.error(),
        ),
      );
    const exempt = (id: string) =>
      signer.signStaged(view(id, "AWAITING_PRE_SIGN", null), REGISTRATION_EXEMPTION);

    const paths: [string, (id: string) => Promise<WriteResult>][] = [
      [
        "signStaged, the account unread",
        (id) => {
          server.use(gqlLink.query("Me", () => HttpResponse.error()));
          return exempt(id);
        },
      ],
      [
        "signStaged, no key",
        (id) => {
          vi.spyOn(store, "actorKey").mockResolvedValue(null);
          return exempt(id);
        },
      ],
      [
        "signStaged, no first signature",
        (id) => {
          vi.spyOn(ActorKey.prototype, "preSign").mockRejectedValue(new CryptoUnavailableError("no Ed25519"));
          return exempt(id);
        },
      ],
      [
        "signStaged, the submit",
        (id) => {
          submitDies();
          return exempt(id);
        },
      ],
      [
        "signStaged, the seal's read",
        (id) => {
          server.use(
            gqlLink.mutation("SubmitProposals", () =>
              HttpResponse.json({
                data: {
                  submitProposals: {
                    __typename: "SubmitProposalsPayload",
                    stagedWrites: [stagedJson(id, "SEALING", null)],
                    userErrors: [],
                  },
                },
              }),
            ),
            gqlLink.query("StagedWrite", () => HttpResponse.error()),
          );
          return exempt(id);
        },
      ],
      [
        "signStaged, the host's key",
        (id) => {
          sealsAtOnce(id);
          server.use(gqlLink.query("HostPublicKey", () => HttpResponse.error()));
          return exempt(id);
        },
      ],
      [
        "signStaged, the seal's check",
        (id) => {
          sealsAtOnce(id);
          vi.spyOn(ActorKey.prototype, "approve").mockRejectedValue(new CryptoUnavailableError("no Ed25519"));
          return exempt(id);
        },
      ],
      [
        "the batch, its check",
        async (id) => {
          const write = await stance(id);
          vi.spyOn(ActorKey.prototype, "address").mockRejectedValue(new CryptoUnavailableError("no digest"));
          return (await signer.sign([write], pick()))[0];
        },
      ],
      [
        "the batch, a carried write's check not kept",
        async (id) => {
          const write = await stance(id, "CARRIED");
          vi.spyOn(carried, "save").mockRejectedValue(new Error("custody is closed"));
          return (await signer.sign([write], pick()))[0];
        },
      ],
      [
        "resume, the submit",
        async (id) => {
          const key = await store.actorKey();
          if (key === null) throw new Error("expected a key");
          await store.saveHandshake(id, await key.preSign(PROPOSAL));
          reads(view(id, "AWAITING_PRE_SIGN", null));
          submitDies();
          const [result] = await signer.resume();
          await store.clearHandshake(id);
          return result;
        },
      ],
      [
        "signAgain, the submit",
        async (id) => {
          reads(await stance(id));
          submitDies();
          return (await signer.signAgain!([id], pick()))[0];
        },
      ],
      [
        "signAgain, a batch not read whole",
        async (id) => {
          reads(await stance(id));
          return (await signer.signAgain!([id, `${id}-unread`], pick()))[0];
        },
      ],
      [
        "the landing, no key",
        async (id) => {
          const write = await released(id);
          vi.spyOn(store, "actorKey").mockResolvedValue(null);
          return (await signer.signCarriedAtLanding([write]))[0];
        },
      ],
      [
        "the landing, its check",
        async (id) => {
          const write = await released(id);
          vi.spyOn(carried, "get").mockRejectedValue(new CryptoUnavailableError("no digest"));
          return (await signer.signCarriedAtLanding([write]))[0];
        },
      ],
      [
        "the landing, its gate",
        async (id) => {
          const gated = createWriteSigner({
            client: client(),
            guard: passthroughGuard,
            store,
            carried,
            carriedGate: async () => ({ kind: "notReady", reason: "the media move is not confirmed yet" }),
            sleep: () => Promise.resolve(),
          });
          return (await gated.signCarriedAtLanding([await released(id)]))[0];
        },
      ],
      [
        "the landing, the submit",
        async (id) => {
          submitDies();
          return (await signer.signCarriedAtLanding([await released(id)]))[0];
        },
      ],
    ];

    it.each(paths)("another tab's mark is heeded: %s", async (path, fail) => {
      const id = `sw-mark ${path}`;
      const unmarked = await fail(`${id} unmarked`);
      vi.restoreAllMocks();
      localStorage.setItem(`cogra.approvalStarted.${id}`, String(Date.now()));
      const marked = await fail(id);
      expect([unmarked.kind, neverLeft(unmarked)]).toEqual(["failed", true]);
      expect([marked.kind, neverLeft(marked)]).toEqual(["failed", undefined]);
    });
  });

});

const PERSON = `prof:${"bb".repeat(20)}`;

/** The proposal a staged view serves. */
function decoded(staged: StagedWriteView): Proposal {
  return decodeProposal(fromBase64(staged.canonicalProposal));
}

/**
 * A stance the prepare serves, authored by this device's own address —
 * the shape a faithful prepare stages for a pick of `(pD, pI)`. `family`
 * re-serves the same shape as another family, for the checks that read the
 * family alone.
 */
async function stanceView(
  id: string,
  state: StagedWriteState,
  pD: number,
  pI: number,
  payload: Uint8Array = new Uint8Array(),
  deps: readonly ActId[] = [],
  family: Family = "opinion",
): Promise<StagedWriteView> {
  const key = await createIdentityStore({ activeAccountId: () => "acct-1" }).actorKey();
  if (key === null) throw new Error("expected the device key");
  const body = new StructuralBody({
    author: await key.address(),
    seq: 5n,
    family,
    middle: null,
    target: NodeId.parse(PERSON),
    pD,
    pI,
    settlementRef: null,
    license: null,
    assertedParents: [],
  });
  const proposal = new Proposal(body, payload, [...deps]);
  return {
    id,
    state,
    family: family.toUpperCase() as StagedWriteView["family"],
    canonicalProposal: toBase64(encodeProposal(proposal)),
    verifiedAct: null,
  };
}
