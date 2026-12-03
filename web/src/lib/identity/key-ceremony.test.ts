// @vitest-environment node

import "fake-indexeddb/auto";
import { IDBFactory } from "fake-indexeddb";

import { ApolloClient, HttpLink, InMemoryCache } from "@apollo/client";
import { HttpResponse } from "msw/http";
import { beforeEach, describe, expect, it } from "vitest";

import type { AttachActorKeyMutationVariables } from "@/__generated__/graphql";
import { ActorKey } from "@/lib/crypto/actor-key";
import { fromBase64, toBase64 } from "@/lib/crypto/bytes";
import { addressOf } from "@/lib/crypto/hashing";
import { openKeyBackup, RecoveryCode } from "@/lib/crypto/key-backup";
import type { AuthGuard } from "@/lib/session/guard";
import { createKeyCeremony, type KeyCeremony } from "./key-ceremony";
import { createIdentityStore, type IdentityStore } from "./store";
import { gqlLink, startMswServer } from "@/test/msw";

const server = startMswServer();

const passthroughGuard: AuthGuard = { run: (block) => block(), prime: async () => {}, refresh: async () => false };

function client() {
  return new ApolloClient({
    cache: new InMemoryCache(),
    link: new HttpLink({ uri: "http://localhost/graphql" }),
  });
}

function attachOk() {
  return gqlLink.mutation("AttachActorKey", () =>
    HttpResponse.json({
      data: {
        attachActorKey: {
          __typename: "AttachActorKeyPayload",
          user: { __typename: "User", id: "u1" },
          userErrors: [],
        },
      },
    }),
  );
}

function challengeOk() {
  return gqlLink.mutation("CreateKeyBackupChallenge", () =>
    HttpResponse.json({
      data: {
        createKeyBackupChallenge: {
          __typename: "KeyBackupChallengePayload",
          challenge: toBase64(new Uint8Array(32).fill(0x71)),
          userErrors: [],
        },
      },
    }),
  );
}

function uploadOk() {
  return gqlLink.mutation("UploadKeyBackup", () =>
    HttpResponse.json({
      data: {
        uploadKeyBackup: { __typename: "UploadKeyBackupPayload", ok: true, userErrors: [] },
      },
    }),
  );
}

describe("key ceremony", () => {
  let store: IdentityStore;
  let ceremony: KeyCeremony;

  beforeEach(() => {
    globalThis.indexedDB = new IDBFactory();
    store = createIdentityStore({ activeAccountId: () => "acct-1" });
    ceremony = createKeyCeremony({ client: client(), guard: passthroughGuard, store });
  });

  it("mints and persists an actor, seed retained", async () => {
    const identity = await ceremony.createActorKey();
    const key = await store.actorKey();
    expect(key).not.toBeNull();
    expect(toBase64(key?.publicKeyBytes() ?? new Uint8Array())).toBe(identity.publicKeyBase64);
    expect(identity.realizationAddress).toBe(await addressOf(fromBase64(identity.publicKeyBase64)));
    expect(await store.actorSeed()).not.toBeNull();
  });

  it("a re-mint overwrites the unbound key", async () => {
    const first = await ceremony.createActorKey();
    const second = await ceremony.createActorKey();
    expect(second.publicKeyBase64).not.toBe(first.publicKeyBase64);
    const key = await store.actorKey();
    expect(toBase64(key?.publicKeyBytes() ?? new Uint8Array())).toBe(second.publicKeyBase64);
  });

  it("attaches the public halves of the persisted key", async () => {
    const captured: AttachActorKeyMutationVariables[] = [];
    server.use(
      gqlLink.mutation("AttachActorKey", ({ variables: v }) => {
        captured.push(v as AttachActorKeyMutationVariables);
        return HttpResponse.json({
          data: {
            attachActorKey: {
              __typename: "AttachActorKeyPayload",
              user: { __typename: "User", id: "u1" },
              userErrors: [],
            },
          },
        });
      }),
    );
    const identity = await ceremony.createActorKey();
    expect(await ceremony.attachActorKey()).toEqual({ kind: "success", value: true });
    expect(captured[0]?.input).toEqual({
      actorPubkey: identity.publicKeyBase64,
      realizationAddress: identity.realizationAddress,
    });
  });

  it("refuses to attach without a key", async () => {
    await expect(ceremony.attachActorKey()).rejects.toThrow("no actor key");
  });

  // KeyCeremony.md:17, RecoveryCode.md:41: the accepted offer writes nothing
  // until the typed-back press.
  it("prepares a code over an unwritten key: nothing is kept, parked or sent", async () => {
    let calls = 0;
    server.events.on("request:start", () => {
      calls += 1;
    });
    const prepared = await ceremony.prepareBackedKey();
    server.events.removeAllListeners();
    expect(prepared.code).toMatch(/^[0-9A-Z]{5}-[0-9A-Z]{5}-[0-9A-Z]{5}-[0-9A-Z]{5}-[0-9A-Z]{6}$/);
    expect(await store.actorKey()).toBeNull();
    expect(await store.actorSeed()).toBeNull();
    expect(await store.pendingBackupBlob()).toBeNull();
    expect(calls).toBe(0);
  });

  it("the press keeps, attaches and uploads a blob the code opens, then wipes the seed", async () => {
    let attachedKey: string | null = null;
    let uploaded: string | null = null;
    server.use(
      gqlLink.mutation("AttachActorKey", ({ variables }) => {
        attachedKey = (variables as AttachActorKeyMutationVariables).input.actorPubkey;
        return HttpResponse.json({
          data: {
            attachActorKey: {
              __typename: "AttachActorKeyPayload",
              user: { __typename: "User", id: "u1" },
              userErrors: [],
            },
          },
        });
      }),
      challengeOk(),
      gqlLink.mutation("UploadKeyBackup", ({ variables }) => {
        uploaded = (variables as { input: { blob: string } }).input.blob;
        return HttpResponse.json({
          data: { uploadKeyBackup: { __typename: "UploadKeyBackupPayload", ok: true, userErrors: [] } },
        });
      }),
    );
    const prepared = await ceremony.prepareBackedKey();
    expect(await prepared.confirm()).toBe(true);

    const key = await store.actorKey();
    expect(key).not.toBeNull();
    expect(attachedKey).toBe(toBase64(key!.publicKeyBytes()));
    const seed = await openKeyBackup(fromBase64(uploaded!), RecoveryCode.fromInput(prepared.code));
    expect(toBase64((await ActorKey.fromSeed(seed)).publicKeyBytes())).toBe(attachedKey);
    expect(await store.actorSeed()).toBeNull();
    expect(await store.pendingBackupBlob()).toBeNull();
  });

  // Every await between "code made" and "upload confirmed", the tab dying
  // while it is out: nothing is wiped, nothing is parked for the poll, and
  // whatever was kept keeps its seed — the account stands unbacked, never
  // behind a backup no code opens.
  it.each([
    ["the attach", "AttachActorKey"],
    ["the challenge", "CreateKeyBackupChallenge"],
    ["the upload", "UploadKeyBackup"],
  ])("a tab closed while %s is out wipes nothing and parks nothing", async (_, operation) => {
    server.use(
      gqlLink.mutation(operation, () => new Promise<never>(() => {})),
      attachOk(),
      challengeOk(),
      uploadOk(),
    );
    const prepared = await ceremony.prepareBackedKey();
    void prepared.confirm();
    await new Promise((resolve) => setTimeout(resolve, 50));

    expect(await store.actorKey()).not.toBeNull();
    expect(await store.actorSeed()).not.toBeNull();
    expect(await store.pendingBackupBlob()).toBeNull();
  });

  it.each([
    ["the attach fails", "AttachActorKey"],
    ["the challenge fails", "CreateKeyBackupChallenge"],
    ["the upload fails", "UploadKeyBackup"],
  ])("when %s the press answers false, keeps the seed, and a retry goes through", async (_, operation) => {
    let fail = true;
    let attaches = 0;
    server.use(
      gqlLink.mutation(operation, () => (fail ? HttpResponse.error() : undefined)),
      gqlLink.mutation("AttachActorKey", () => {
        attaches += 1;
        return undefined;
      }),
      attachOk(),
      challengeOk(),
      uploadOk(),
    );
    const prepared = await ceremony.prepareBackedKey();
    expect(await prepared.confirm()).toBe(false);
    expect(await store.actorSeed()).not.toBeNull();

    fail = false;
    expect(await prepared.confirm()).toBe(true);
    expect(await store.actorSeed()).toBeNull();
    // An attach that went through is not sent twice.
    expect(attaches).toBe(1);
  });

  it("keeping the key at the press drops a blob parked under an older one", async () => {
    await ceremony.createActorKey();
    await store.savePendingBackupBlob(new Uint8Array(64).fill(1));
    server.use(gqlLink.mutation("AttachActorKey", () => new Promise<never>(() => {})));

    const prepared = await ceremony.prepareBackedKey();
    expect(await store.pendingBackupBlob()).not.toBeNull();
    void prepared.confirm();
    await new Promise((resolve) => setTimeout(resolve, 50));
    // Pre-approval the attached key is replaceable; the parked blob's
    // proof would never verify against the new key.
    expect(await store.pendingBackupBlob()).toBeNull();
  });

  it("declining is just never parking — the seed stays for a later backup", async () => {
    server.use(attachOk());
    await ceremony.createActorKey();
    await ceremony.attachActorKey();
    expect(await store.pendingBackupBlob()).toBeNull();
    expect(await store.actorSeed()).not.toBeNull();
  });
});
