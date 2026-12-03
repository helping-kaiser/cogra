// @vitest-environment node

import "fake-indexeddb/auto";
import { IDBFactory } from "fake-indexeddb";

import { ApolloClient, HttpLink, InMemoryCache } from "@apollo/client";
import { HttpResponse } from "msw/http";
import { beforeEach, describe, expect, it } from "vitest";

import { createKeyCeremony, type KeyCeremony } from "@/lib/identity/key-ceremony";
import { createIdentityStore, type IdentityStore } from "@/lib/identity/store";
import { ActorKey } from "@/lib/crypto/actor-key";
import { randomBytes, toBase64 } from "@/lib/crypto/bytes";
import type { AuthGuard } from "@/lib/session/guard";
import { gqlLink, startMswServer } from "@/test/msw";
import { createRegistrationSigner, type RegistrationSigner } from "./registration-signer";
import type { WriteResult, WriteSigner } from "./write-signer";

const server = startMswServer();

const passthroughGuard: AuthGuard = { run: (block) => block(), prime: async () => {}, refresh: async () => false };

const PAST = "2026-08-06T12:00:00Z";

function client() {
  return new ApolloClient({
    cache: new InMemoryCache(),
    link: new HttpLink({ uri: "http://localhost/graphql" }),
  });
}

function fakeCeremony(overrides: Partial<KeyCeremony> = {}): KeyCeremony & {
  flushes: number;
  attaches: number;
} {
  const state = { flushes: 0, attaches: 0 };
  return {
    createActorKey: () => Promise.reject(new Error("unused")),
    publicIdentity: () => Promise.resolve(null),
    attachActorKey() {
      state.attaches += 1;
      return Promise.resolve({ kind: "success", value: true as const });
    },
    createPendingBackup: () => Promise.reject(new Error("unused")),
    uploadPendingBackup() {
      state.flushes += 1;
      return Promise.resolve(true);
    },
    ...overrides,
    get flushes() {
      return state.flushes;
    },
    get attaches() {
      return state.attaches;
    },
  };
}

function fakeWriteSigner(result: WriteResult): WriteSigner & { calls: number } {
  const holder = { calls: 0 };
  return {
    signStaged() {
      holder.calls += 1;
      return Promise.resolve(result);
    },
    // Counted the same way, so a batch member is not a free call. The
    // registration path never signs a form's batch, so nothing here
    // reaches `sign` today — it exists because the interface has it.
    sign(writes) {
      holder.calls += writes.length;
      return Promise.resolve(writes.map(() => result));
    },
    signCarriedAtLanding(writes) {
      holder.calls += writes.length;
      return Promise.resolve(writes.map(() => result));
    },
    resume: () => Promise.resolve([]),
    get calls() {
      return holder.calls;
    },
  };
}

function statusHandler(me: unknown) {
  return gqlLink.query("ApplicationStatus", () => HttpResponse.json({ data: { me } }));
}

function application(overrides: Record<string, unknown> = {}) {
  return {
    __typename: "Application",
    id: "app-1",
    handle: "ada",
    emailVerified: false,
    keyAttached: false,
    approvedAt: null,
    landedAt: null,
    createdAt: PAST,
    ...overrides,
  };
}

function stagedRegistration(state = "AWAITING_PRE_SIGN", carried = false) {
  return {
    __typename: "StagedWrite",
    id: "sw-1",
    state,
    carried,
    family: "REGISTRATION",
    canonicalProposal: "cHJvcG9zYWw=",
    verifiedAct: null,
    record: null,
  };
}

function me(fields: Record<string, unknown>) {
  return {
    __typename: "User",
    id: "u1",
    accountState: "APPLICANT",
    actorPubkey: null,
    application: application(),
    stagedWrites: { __typename: "StagedWriteConnection", edges: [] },
    ...fields,
  };
}

describe("registration signer", () => {
  let store: IdentityStore;
  let activeAccount: string;

  beforeEach(() => {
    globalThis.indexedDB = new IDBFactory();
    activeAccount = "u1";
    store = createIdentityStore({ activeAccountId: () => activeAccount });
  });

  function signer(deps: {
    ceremony?: KeyCeremony;
    writeSigner?: WriteSigner;
  }): RegistrationSigner {
    return createRegistrationSigner({
      client: client(),
      guard: passthroughGuard,
      store,
      ceremony: deps.ceremony ?? fakeCeremony(),
      writeSigner: deps.writeSigner ?? fakeWriteSigner({ kind: "done", id: "sw-1", state: "RELAYING" }),
    });
  }

  it("returns the status refusal before flushing anything", async () => {
    server.use(statusHandler(null));
    const ceremony = fakeCeremony();
    const progress = await signer({ ceremony }).advance();
    expect(progress.kind).toBe("refused");
    expect(ceremony.flushes).toBe(0);
  });

  it("maps a transport fault to failed", async () => {
    server.use(gqlLink.query("ApplicationStatus", () => HttpResponse.error()));
    expect((await signer({}).advance()).kind).toBe("failed");
  });

  it("signs the batch the landing released, without a prompt, once a member", async () => {
    server.use(
      statusHandler(
        me({
          accountState: "MEMBER",
          stagedWrites: {
            __typename: "StagedWriteConnection",
            edges: [
              { __typename: "StagedWriteEdge", node: stagedRegistration("LANDED") },
              {
                __typename: "StagedWriteEdge",
                node: { ...stagedRegistration("AWAITING_PRE_SIGN", true), id: "sw-2", family: "OPINION" },
              },
            ],
          },
        }),
      ),
    );
    await store.saveActor(randomBytes(32), true);
    const writeSigner = fakeWriteSigner({ kind: "done", id: "sw-2", state: "RELAYING" });
    expect(await signer({ writeSigner }).advance()).toEqual({ kind: "member" });
    expect(writeSigner.calls).toBe(1);
  });

  it("signs nothing for a member with nothing carried", async () => {
    server.use(statusHandler(me({ accountState: "MEMBER" })));
    const writeSigner = fakeWriteSigner({ kind: "done", id: "sw-1", state: "RELAYING" });
    expect(await signer({ writeSigner }).advance()).toEqual({ kind: "member" });
    expect(writeSigner.calls).toBe(0);
  });

  it("flushes the parked backup on every pass, before branching", async () => {
    server.use(statusHandler(me({ accountState: "MEMBER" })));
    const ceremony = fakeCeremony();
    const progress = await signer({ ceremony }).advance();
    expect(progress).toEqual({ kind: "member" });
    expect(ceremony.flushes).toBe(1);
  });

  // facts-63 road 4: a blob parked while its code was on screen, never typed
  // back, must never reach the server (RecoveryCode.md:33, :41). The real
  // ceremony, so the pass is judged by what crosses the wire.
  it("never uploads a parked backup whose code was not typed back", async () => {
    let uploads = 0;
    server.use(
      statusHandler(me({ application: application({ keyAttached: true }) })),
      gqlLink.mutation("CreateKeyBackupChallenge", () =>
        HttpResponse.json({
          data: {
            createKeyBackupChallenge: {
              __typename: "KeyBackupChallengePayload",
              challenge: toBase64(new Uint8Array(32).fill(0x71)),
              userErrors: [],
            },
          },
        }),
      ),
      gqlLink.mutation("UploadKeyBackup", () => {
        uploads += 1;
        return HttpResponse.json({
          data: { uploadKeyBackup: { __typename: "UploadKeyBackupPayload", ok: true, userErrors: [] } },
        });
      }),
    );
    await store.saveActor(randomBytes(32), true);
    await store.savePendingBackupBlob(randomBytes(64));
    const ceremony = createKeyCeremony({ client: client(), guard: passthroughGuard, store });

    await signer({ ceremony }).advance();

    expect(uploads).toBe(0);
    expect(await store.actorSeed()).not.toBeNull();
  });

  it("asks for the signing key when a Registration is staged and the device has none", async () => {
    server.use(
      statusHandler(
        me({
          stagedWrites: {
            __typename: "StagedWriteConnection",
            edges: [{ __typename: "StagedWriteEdge", node: stagedRegistration() }],
          },
        }),
      ),
    );
    const writeSigner = fakeWriteSigner({ kind: "done", id: "sw-1", state: "RELAYING" });
    const progress = await signer({ writeSigner }).advance();
    expect(progress).toEqual({ kind: "awaitingSigningKey" });
    expect(writeSigner.calls).toBe(0);
  });

  it.each([
    [{ kind: "done", id: "sw-1", state: "RELAYING" }, "awaitingLanding"],
    [{ kind: "awaitingSeal", id: "sw-1" }, "awaitingLanding"],
    [{ kind: "refused", id: "sw-1", errors: [] }, "refused"],
    [{ kind: "rejectedByDevice", id: "sw-1", reason: "bad seal" }, "rejectedByDevice"],
    [{ kind: "failed", id: "sw-1", cause: new Error("net") }, "failed"],
  ] as const)("maps the staged-Registration result %o to %s", async (result, expected) => {
    server.use(
      statusHandler(
        me({
          stagedWrites: {
            __typename: "StagedWriteConnection",
            edges: [{ __typename: "StagedWriteEdge", node: stagedRegistration() }],
          },
        }),
      ),
    );
    await store.saveActor(randomBytes(32), true);
    const writeSigner = fakeWriteSigner(result as WriteResult);
    const progress = await signer({ writeSigner }).advance();
    expect(progress.kind).toBe(expected);
    expect(writeSigner.calls).toBe(1);
  });

  it("refuses when an applicant has no application", async () => {
    server.use(statusHandler(me({ application: null })));
    expect(await signer({}).advance()).toEqual({ kind: "refused", errors: [] });
  });

  it("a landed registration with no live vouch reads waiting", async () => {
    server.use(
      statusHandler(
        me({
          application: application({ emailVerified: true, keyAttached: true }),
          stagedWrites: {
            __typename: "StagedWriteConnection",
            edges: [{ __typename: "StagedWriteEdge", node: stagedRegistration("LANDED") }],
          },
        }),
      ),
    );
    await store.saveActor(randomBytes(32), true);
    const writeSigner = fakeWriteSigner({ kind: "done", id: "sw-1", state: "RELAYING" });
    expect(await signer({ writeSigner }).advance()).toEqual({
      kind: "awaitingApproval",
      emailVerified: true,
      keyAttached: true,
      keyOnDevice: true,
    });
    expect(writeSigner.calls).toBe(0);
  });

  it("awaits landing once approved", async () => {
    server.use(statusHandler(me({ application: application({ approvedAt: PAST }) })));
    expect(await signer({}).advance()).toEqual({ kind: "awaitingLanding" });
  });

  it("reports the two proofs while approval is pending", async () => {
    server.use(
      statusHandler(me({ application: application({ emailVerified: true, keyAttached: true }) })),
    );
    await store.saveActor(randomBytes(32), true);
    expect(await signer({}).advance()).toEqual({
      kind: "awaitingApproval",
      emailVerified: true,
      keyAttached: true,
      keyOnDevice: true,
    });
  });

  it("repair-attaches silently when the server lost the key but the device has one", async () => {
    server.use(statusHandler(me({})));
    await store.saveActor(randomBytes(32), true);
    const ceremony = fakeCeremony();
    const progress = await signer({ ceremony }).advance();
    expect(progress).toEqual({
      kind: "awaitingApproval",
      emailVerified: false,
      keyAttached: true,
      keyOnDevice: true,
    });
    expect(ceremony.attaches).toBe(1);
  });

  it("a failed repair-attach leaves the proof unattached", async () => {
    server.use(statusHandler(me({})));
    await store.saveActor(randomBytes(32), true);
    const ceremony = fakeCeremony({
      attachActorKey: () => Promise.resolve({ kind: "failed", cause: new Error("net") }),
    });
    const progress = await signer({ ceremony }).advance();
    expect(progress).toEqual({
      kind: "awaitingApproval",
      emailVerified: false,
      keyAttached: false,
      keyOnDevice: true,
      attachFault: "failed",
    });
  });

  // ApplicantFeed.md:37 (round 66) — the applicant's own key that fails to
  // attach is told apart from a key another account holds: the pass hands on
  // why the repair attach did not go through, and nothing else changes.
  describe("the repair attach's fault", () => {
    const passWith = async (attach: KeyCeremony["attachActorKey"]) => {
      server.use(statusHandler(me({})));
      await store.saveActor(randomBytes(32), true);
      const ceremony = fakeCeremony({ attachActorKey: attach });
      return signer({ ceremony }).advance();
    };

    it("a transport fault reads failed", async () => {
      expect(await passWith(() => Promise.resolve({ kind: "failed", cause: new Error("net") }))).toEqual({
        kind: "awaitingApproval",
        emailVerified: false,
        keyAttached: false,
        keyOnDevice: true,
        attachFault: "failed",
      });
    });

    it("an ACTOR_KEY_IN_USE refusal reads keyInUse", async () => {
      const progress = await passWith(() =>
        Promise.resolve({
          kind: "refused",
          errors: [{ message: "in use", code: "ACTOR_KEY_IN_USE" as const, field: null }],
        }),
      );
      expect(progress).toEqual({
        kind: "awaitingApproval",
        emailVerified: false,
        keyAttached: false,
        keyOnDevice: true,
        attachFault: "keyInUse",
      });
    });

    it("any other refusal reads failed", async () => {
      const progress = await passWith(() =>
        Promise.resolve({ kind: "refused", errors: [{ message: "no", code: "INTERNAL" as const, field: null }] }),
      );
      expect(progress).toMatchObject({ keyAttached: false, attachFault: "failed" });
    });

    it("a repair attach that goes through, or none run, carries no fault", async () => {
      expect(await passWith(() => Promise.resolve({ kind: "success", value: true }))).not.toHaveProperty(
        "attachFault",
      );
      server.use(statusHandler(me({ application: application({ keyAttached: true }) })));
      expect(await signer({}).advance()).not.toHaveProperty("attachFault");
    });
  });

  it("does not repair-attach without a key on device", async () => {
    server.use(statusHandler(me({})));
    const ceremony = fakeCeremony();
    const progress = await signer({ ceremony }).advance();
    expect(progress).toEqual({
      kind: "awaitingApproval",
      emailVerified: false,
      keyAttached: false,
      keyOnDevice: false,
    });
    expect(ceremony.attaches).toBe(0);
  });

  it("does not repair-attach with only another account's key on the device", async () => {
    server.use(statusHandler(me({})));
    activeAccount = "other-account";
    await store.saveActor(randomBytes(32), true);
    activeAccount = "u1";
    const ceremony = fakeCeremony();
    const progress = await signer({ ceremony }).advance();
    expect(progress).toEqual({
      kind: "awaitingApproval",
      emailVerified: false,
      keyAttached: false,
      keyOnDevice: false,
    });
    expect(ceremony.attaches).toBe(0);
  });

  it("reads keyOnDevice false when the slot key mismatches the attached key", async () => {
    // A legacy-adopted foreign key: the account's attached key is a
    // different one, so the slot key must not count as on-device — the
    // UI offers restore instead (roadmap.md slice 1.1).
    const foreign = await ActorKey.generate();
    server.use(
      statusHandler(
        me({
          actorPubkey: toBase64(foreign.publicKeyBytes()),
          application: application({ keyAttached: true }),
        }),
      ),
    );
    await store.saveActor(randomBytes(32), true);
    const ceremony = fakeCeremony();
    const progress = await signer({ ceremony }).advance();
    expect(progress).toEqual({
      kind: "awaitingApproval",
      emailVerified: false,
      keyAttached: true,
      keyOnDevice: false,
    });
    expect(ceremony.attaches).toBe(0);
  });

  it("reads keyOnDevice true when the slot key matches the attached key", async () => {
    const saved = await store.saveActor(randomBytes(32), true);
    server.use(
      statusHandler(
        me({
          actorPubkey: toBase64(saved.publicKeyBytes()),
          application: application({ emailVerified: true, keyAttached: true }),
        }),
      ),
    );
    expect(await signer({}).advance()).toEqual({
      kind: "awaitingApproval",
      emailVerified: true,
      keyAttached: true,
      keyOnDevice: true,
    });
  });

  it("asks for the signing key when the staged Registration meets a mismatched slot key", async () => {
    const foreign = await ActorKey.generate();
    server.use(
      statusHandler(
        me({
          actorPubkey: toBase64(foreign.publicKeyBytes()),
          application: application({ keyAttached: true, approvedAt: PAST }),
          stagedWrites: {
            __typename: "StagedWriteConnection",
            edges: [{ __typename: "StagedWriteEdge", node: stagedRegistration() }],
          },
        }),
      ),
    );
    await store.saveActor(randomBytes(32), true);
    const writeSigner = fakeWriteSigner({ kind: "done", id: "sw-1", state: "RELAYING" });
    const progress = await signer({ writeSigner }).advance();
    expect(progress).toEqual({ kind: "awaitingSigningKey" });
    expect(writeSigner.calls).toBe(0);
  });
});
