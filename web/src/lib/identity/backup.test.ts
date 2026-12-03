// @vitest-environment node

// The settings backup legs over real crypto and MSW: enable-late seals
// the retained seed, rekey re-proves the current code first. AES-GCM
// and HKDF need Node's crypto.subtle, hence the node environment.

import "fake-indexeddb/auto";
import { IDBFactory } from "fake-indexeddb";

import { ApolloClient, HttpLink, InMemoryCache } from "@apollo/client";
import { HttpResponse } from "msw/http";
import { beforeEach, describe, expect, it } from "vitest";

import type { AuthGuard } from "@/lib/session/guard";
import { fromBase64, randomBytes, toBase64, toHex } from "@/lib/crypto/bytes";
import { sha256Tagged, verify } from "@/lib/crypto/hashing";
import {
  openKeyBackup,
  RecoveryCode,
  sealKeyBackup,
  UPLOAD_PROOF_TAG,
} from "@/lib/crypto/key-backup";
import { createIdentityStore, type IdentityStore } from "./store";
import { createBackupManager, type BackupManager, type BackupResult, type PreparedBackup } from "./backup";
import { gqlLink, startMswServer } from "@/test/msw";

const server = startMswServer();

const passThroughGuard: AuthGuard = { run: (block) => block(), prime: async () => {}, refresh: async () => false };

function client() {
  return new ApolloClient({
    cache: new InMemoryCache(),
    link: new HttpLink({ uri: "http://localhost/graphql" }),
  });
}

/** What the server sees of one upload — the proof included. */
type UploadSink = { blob: string | null; challenge?: string; signature?: string };

const CHALLENGE = toBase64(new Uint8Array(32).fill(0x71));

function challengeHandler() {
  return gqlLink.mutation("CreateKeyBackupChallenge", () =>
    HttpResponse.json({
      data: {
        createKeyBackupChallenge: {
          __typename: "KeyBackupChallengePayload",
          challenge: CHALLENGE,
          userErrors: [],
        },
      },
    }),
  );
}

function uploadHandler(sink: UploadSink) {
  return gqlLink.mutation("UploadKeyBackup", ({ variables }) => {
    const input = (variables as { input: { blob: string; challenge: string; signature: string } })
      .input;
    sink.blob = input.blob;
    sink.challenge = input.challenge;
    sink.signature = input.signature;
    return HttpResponse.json({
      data: { uploadKeyBackup: { __typename: "UploadKeyBackupPayload", ok: true, userErrors: [] } },
    });
  });
}

/** The server's check, run client-side: does the proof bind these bytes? */
async function proofVerifies(sink: UploadSink, publicKey: Uint8Array): Promise<boolean> {
  const challenge = fromBase64(sink.challenge as string);
  const blob = fromBase64(sink.blob as string);
  return verify(
    publicKey,
    UPLOAD_PROOF_TAG,
    await sha256Tagged(UPLOAD_PROOF_TAG, [challenge, blob]),
    fromBase64(sink.signature as string),
  );
}

function keyBackupHandler(blob: string | null) {
  return gqlLink.query("KeyBackup", () =>
    HttpResponse.json({
      data: { me: { __typename: "User", id: "u1", keyBackup: blob } },
    }),
  );
}

/** The prepared code and blob a leg answers; any other answer fails the test. */
function prepared(result: BackupResult): PreparedBackup {
  if (result.kind !== "prepared") throw new Error(`expected a prepared backup, got ${result.kind}`);
  return result.backup;
}

describe("backup manager", () => {
  let store: IdentityStore;
  let manager: BackupManager;

  beforeEach(() => {
    globalThis.indexedDB = new IDBFactory();
    store = createIdentityStore({ activeAccountId: () => "acct-1" });
    manager = createBackupManager({ client: client(), guard: passThroughGuard, store });
  });

  // facts-63 road 3 (and road 1's first half): the code is the only copy, so
  // nothing may leave or be wiped before it is typed back (RecoveryCode.md:35,
  // :41; SettingsBackup.md:33-35).
  it("enable uploads nothing and wipes nothing before the code is typed back", async () => {
    const seed = randomBytes(32);
    await store.saveActor(seed, true);
    const sink: UploadSink = { blob: null };
    server.use(challengeHandler(), uploadHandler(sink));

    await manager.enable();

    expect(sink.blob).toBeNull();
    expect(await store.actorSeed()).toEqual(seed);
  });

  // facts-63 road 1 (W13/W14): the old code keeps working until the new one is
  // confirmed (RecoveryCode.md:43, SettingsBackup.md:3, :33).
  it("rekey leaves the old backup the server's until the typed-back press", async () => {
    const seed = randomBytes(32);
    const currentCode = RecoveryCode.generate();
    await store.saveActor(seed, false);
    const sink: UploadSink = { blob: null };
    server.use(
      challengeHandler(),
      keyBackupHandler(toBase64(await sealKeyBackup(seed, currentCode))),
      uploadHandler(sink),
    );

    await manager.rekey(currentCode.display());

    expect(sink.blob).toBeNull();
  });

  it("enable seals the retained seed, uploads at the press, and wipes it", async () => {
    const seed = randomBytes(32);
    await store.saveActor(seed, true);
    const sink: UploadSink = { blob: null };
    server.use(challengeHandler(), uploadHandler(sink));

    const backup = prepared(await manager.enable());
    expect(await backup.upload()).toEqual({ kind: "uploaded" });

    // The uploaded blob opens under the returned code, back to the seed.
    expect(sink.blob).not.toBeNull();
    const opened = await openKeyBackup(
      fromBase64(sink.blob as string),
      RecoveryCode.fromInput(backup.code),
    );
    expect(opened).toEqual(seed);

    // Custody is the CryptoKey alone now (web.md "Key custody").
    expect(await store.actorSeed()).toBeNull();
    expect(await store.pendingBackupBlob()).toBeNull();
    const key = await store.actorKey();
    expect(key).not.toBeNull();

    // The upload carried a proof binding the server's challenge to
    // exactly these bytes (auth.md "Key recovery").
    expect(sink.challenge).toBe(CHALLENGE);
    expect(await proofVerifies(sink, key!.publicKeyBytes())).toBe(true);
  });

  it("enable drops a stale parked ceremony blob on success", async () => {
    await store.saveActor(randomBytes(32), true);
    await store.savePendingBackupBlob(randomBytes(64));
    server.use(challengeHandler(), uploadHandler({ blob: null }));

    const backup = prepared(await manager.enable());
    // A parked ceremony blob is left alone until the upload is confirmed.
    expect(await store.pendingBackupBlob()).not.toBeNull();
    expect(await backup.upload()).toEqual({ kind: "uploaded" });
    expect(await store.pendingBackupBlob()).toBeNull();
  });

  it("enable without a seed reports noSeed", async () => {
    await store.saveActor(randomBytes(32), false);
    expect(await manager.enable()).toEqual({ kind: "noSeed" });
  });

  it("a failed upload keeps the seed — nothing changed server-side", async () => {
    const seed = randomBytes(32);
    await store.saveActor(seed, true);
    server.use(challengeHandler(), gqlLink.mutation("UploadKeyBackup", () => HttpResponse.error()));

    expect((await prepared(await manager.enable()).upload()).kind).toBe("failed");
    expect(await store.actorSeed()).toEqual(seed);
  });

  // RecoveryCode.md:39: no answer keeps the code and everything needed to press
  // again. The retry sends the SAME bytes under a fresh challenge, so an upload
  // that landed with its answer lost is repeated, never replaced by another code.
  it("a press after a lost answer re-sends the same sealed bytes", async () => {
    const seed = randomBytes(32);
    await store.saveActor(seed, true);
    const sent: string[] = [];
    let answer = false;
    server.use(
      challengeHandler(),
      gqlLink.mutation("UploadKeyBackup", ({ variables }) => {
        sent.push((variables as { input: { blob: string } }).input.blob);
        if (!answer) return HttpResponse.error();
        return HttpResponse.json({
          data: { uploadKeyBackup: { __typename: "UploadKeyBackupPayload", ok: true, userErrors: [] } },
        });
      }),
    );

    const backup = prepared(await manager.enable());
    expect((await backup.upload()).kind).toBe("failed");
    expect(await store.actorSeed()).toEqual(seed);
    answer = true;
    expect(await backup.upload()).toEqual({ kind: "uploaded" });
    expect(sent).toHaveLength(2);
    expect(sent[1]).toBe(sent[0]);
    expect(await store.actorSeed()).toBeNull();
  });

  // Every await between "code made" and "upload confirmed", interrupted: the
  // tab dies while that call is out. Nothing local is wiped at any of them.
  it.each([
    ["the challenge", "CreateKeyBackupChallenge"],
    ["the upload", "UploadKeyBackup"],
  ])("a tab closed while %s is out leaves the seed in place", async (_, operation) => {
    const seed = randomBytes(32);
    await store.saveActor(seed, true);
    await store.savePendingBackupBlob(randomBytes(64));
    // The first matching handler answers: the one that never does goes first.
    server.use(
      gqlLink.mutation(operation, () => new Promise<never>(() => {})),
      challengeHandler(),
      uploadHandler({ blob: null }),
    );

    const backup = prepared(await manager.enable());
    void backup.upload();
    await new Promise((resolve) => setTimeout(resolve, 50));

    expect(await store.actorSeed()).toEqual(seed);
    expect(await store.pendingBackupBlob()).not.toBeNull();
  });

  // RecoveryCode.md:41-45: the refusal comes back with its code, and the next
  // press asks a fresh challenge and signs the same bytes over it.
  it.each(["CHALLENGE_EXPIRED", "SIGNATURE_INVALID"] as const)(
    "after an upload answered %s the next press asks a fresh challenge and signs over it",
    async (code) => {
      const seed = randomBytes(32);
      await store.saveActor(seed, true);
      let n = 0;
      const sent: UploadSink[] = [];
      server.use(
        gqlLink.mutation("CreateKeyBackupChallenge", () => {
          n += 1;
          return HttpResponse.json({
            data: {
              createKeyBackupChallenge: {
                __typename: "KeyBackupChallengePayload",
                challenge: toBase64(new Uint8Array(32).fill(n)),
                userErrors: [],
              },
            },
          });
        }),
        gqlLink.mutation("UploadKeyBackup", ({ variables }) => {
          const input = (variables as { input: { blob: string; challenge: string; signature: string } }).input;
          sent.push({ ...input });
          return HttpResponse.json({
            data: {
              uploadKeyBackup:
                sent.length === 1
                  ? {
                      __typename: "UploadKeyBackupPayload",
                      ok: null,
                      userErrors: [{ __typename: "UserError", message: "no", code, field: null }],
                    }
                  : { __typename: "UploadKeyBackupPayload", ok: true, userErrors: [] },
            },
          });
        }),
      );

      const backup = prepared(await manager.enable());
      const first = await backup.upload();
      expect(first.kind === "refused" && first.errors[0]?.code).toBe(code);
      expect(await store.actorSeed()).toEqual(seed);

      expect(await backup.upload()).toEqual({ kind: "uploaded" });
      expect(sent[1]?.challenge).not.toBe(sent[0]?.challenge);
      expect(sent[1]?.blob).toBe(sent[0]?.blob);
      const key = await store.actorKey();
      expect(await proofVerifies(sent[1]!, key!.publicKeyBytes())).toBe(true);
    },
  );

  it("refuses to upload once this browser's key changed under the shown code", async () => {
    await store.saveActor(randomBytes(32), true);
    const sink: UploadSink = { blob: null };
    server.use(challengeHandler(), uploadHandler(sink));

    const backup = prepared(await manager.enable());
    await store.saveActor(randomBytes(32), true);

    expect((await backup.upload()).kind).toBe("failed");
    expect(sink.blob).toBeNull();
  });

  it("rekey re-seals under a fresh code without persisting the seed", async () => {
    const seed = randomBytes(32);
    const currentCode = RecoveryCode.generate();
    const currentBlob = toBase64(await sealKeyBackup(seed, currentCode));
    await store.saveActor(seed, false);
    const sink: UploadSink = { blob: null };
    server.use(challengeHandler(), keyBackupHandler(currentBlob), uploadHandler(sink));

    const backup = prepared(await manager.rekey(currentCode.display()));
    expect(sink.blob).toBeNull();
    expect(await backup.upload()).toEqual({ kind: "uploaded" });

    expect(backup.code).not.toBe(currentCode.display());
    const opened = await openKeyBackup(
      fromBase64(sink.blob as string),
      RecoveryCode.fromInput(backup.code),
    );
    expect(opened).toEqual(seed);
    // The old code no longer opens the replacement blob.
    await expect(
      openKeyBackup(fromBase64(sink.blob as string), currentCode),
    ).rejects.toThrow();
    expect(await store.actorSeed()).toBeNull();

    // Rekey proves possession with the account's CUSTODY key — the one the
    // server has attached — never with a key derived from the fetched blob.
    const key = await store.actorKey();
    expect(await proofVerifies(sink, key!.publicKeyBytes())).toBe(true);
  });

  // The blob is supposed to hold this account's own seed. If it holds
  // another's, re-sealing it would hand the reader a code for a key that is
  // not theirs, and nothing would say so until writes started being refused.
  it("rekey refuses a blob holding a key other than this device's custody", async () => {
    const currentCode = RecoveryCode.generate();
    const foreignBlob = toBase64(await sealKeyBackup(randomBytes(32), currentCode));
    await store.saveActor(randomBytes(32), false);
    const sink: UploadSink = { blob: null };
    server.use(challengeHandler(), keyBackupHandler(foreignBlob), uploadHandler(sink));

    const result = await manager.rekey(currentCode.display());
    expect(result.kind).toBe("failed");
    // Loudly means nothing was written: no blob left the browser.
    expect(sink.blob).toBeNull();
  });

  it("a refused challenge stops the upload and keeps the seed", async () => {
    const seed = randomBytes(32);
    await store.saveActor(seed, true);
    server.use(
      gqlLink.mutation("CreateKeyBackupChallenge", () =>
        HttpResponse.json({
          data: {
            createKeyBackupChallenge: {
              __typename: "KeyBackupChallengePayload",
              challenge: null,
              userErrors: [
                { __typename: "UserError", message: "no", code: "FORBIDDEN", field: null },
              ],
            },
          },
        }),
      ),
    );

    expect((await prepared(await manager.enable()).upload()).kind).toBe("refused");
    expect(await store.actorSeed()).toEqual(seed);
  });

  it("rekey rejects a malformed code before touching the network", async () => {
    expect(await manager.rekey("not a code")).toEqual({ kind: "malformedCode" });
  });

  it("rekey reports a wrong code", async () => {
    const blob = toBase64(await sealKeyBackup(randomBytes(32), RecoveryCode.generate()));
    server.use(keyBackupHandler(blob));
    expect(await manager.rekey(RecoveryCode.generate().display())).toEqual({ kind: "wrongCode" });
  });

  it("rekey reports a missing server blob", async () => {
    server.use(keyBackupHandler(null));
    expect(await manager.rekey(RecoveryCode.generate().display())).toEqual({ kind: "noBackup" });
  });

  it("reveals the retained seed without a code or a round trip", async () => {
    const seed = randomBytes(32);
    await store.saveActor(seed, true);

    const result = await manager.revealRetained();
    expect(result.kind).toBe("revealed");
    if (result.kind !== "revealed") return;
    expect(result.secrets.map((s) => s.kind)).toEqual(["actorKey"]);
    expect(result.secrets[0].hex).toBe(toHex(seed));
    // A reveal is a read: custody is exactly as it was.
    expect(await store.actorSeed()).toEqual(seed);
  });

  it("reveals nothing when no seed is retained", async () => {
    await store.saveActor(randomBytes(32), false);
    expect(await manager.revealRetained()).toEqual({ kind: "noSeed" });
  });

  it("reveals from the backup under the current code, persisting nothing", async () => {
    const seed = randomBytes(32);
    const currentCode = RecoveryCode.generate();
    await store.saveActor(seed, false);
    server.use(keyBackupHandler(toBase64(await sealKeyBackup(seed, currentCode))));

    const result = await manager.revealFromBackup(currentCode.display());
    expect(result.kind).toBe("revealed");
    if (result.kind !== "revealed") return;
    expect(result.secrets[0].hex).toBe(toHex(seed));
    expect(result.secrets[0].pem).toContain("-----BEGIN PRIVATE KEY-----");
    // The seed came back for the render alone (web.md "Key custody").
    expect(await store.actorSeed()).toBeNull();
  });

  it("a wrong code reveals nothing", async () => {
    server.use(keyBackupHandler(toBase64(await sealKeyBackup(randomBytes(32), RecoveryCode.generate()))));
    expect(await manager.revealFromBackup(RecoveryCode.generate().display())).toEqual({
      kind: "wrongCode",
    });
  });

  it("a malformed code reveals nothing and never asks the server", async () => {
    expect(await manager.revealFromBackup("not a code")).toEqual({ kind: "malformedCode" });
  });

  // A full-length code that will not decode is a wrong code, not a
  // shapeless input — the reader changed one character, not the shape.
  it("a one-character typo reads as a wrong code, not a malformed one", async () => {
    const display = RecoveryCode.generate().display();
    const lastCharTypo = display.slice(0, display.length - 1) + "Z";
    expect(await manager.revealFromBackup(lastCharTypo)).toEqual({ kind: "wrongCode" });
    expect(await manager.rekey(lastCharTypo)).toEqual({ kind: "wrongCode" });
  });

  it("reveal reports a missing server blob", async () => {
    server.use(keyBackupHandler(null));
    expect(await manager.revealFromBackup(RecoveryCode.generate().display())).toEqual({
      kind: "noBackup",
    });
  });

  it("rekey surfaces an upload refusal", async () => {
    const seed = randomBytes(32);
    const currentCode = RecoveryCode.generate();
    await store.saveActor(seed, false);
    server.use(
      challengeHandler(),
      keyBackupHandler(toBase64(await sealKeyBackup(seed, currentCode))),
      gqlLink.mutation("UploadKeyBackup", () =>
        HttpResponse.json({
          data: {
            uploadKeyBackup: {
              __typename: "UploadKeyBackupPayload",
              ok: null,
              userErrors: [
                { __typename: "UserError", message: "bad", code: "BAD_INPUT", field: ["blob"] },
              ],
            },
          },
        }),
      ),
    );
    const backup = prepared(await manager.rekey(currentCode.display()));
    expect((await backup.upload()).kind).toBe("refused");
  });
});
