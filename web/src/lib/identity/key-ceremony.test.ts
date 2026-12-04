// @vitest-environment node

import "fake-indexeddb/auto";
import { IDBFactory } from "fake-indexeddb";

import { ApolloClient, HttpLink, InMemoryCache } from "@apollo/client";
import { HttpResponse } from "msw/http";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { AttachActorKeyMutationVariables } from "@/__generated__/graphql";
import { ActorKey } from "@/lib/crypto/actor-key";
import { fromBase64, toBase64 } from "@/lib/crypto/bytes";
import { addressOf, sha256Tagged, verify } from "@/lib/crypto/hashing";
import { openKeyBackup, RecoveryCode, UPLOAD_PROOF_TAG } from "@/lib/crypto/key-backup";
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

/** A fresh challenge per call — the n-th is 32 bytes of n. */
function challengeSeries() {
  let n = 0;
  return gqlLink.mutation("CreateKeyBackupChallenge", () => {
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
  });
}

/** Refuses the first upload with `code`, takes the rest; records each. */
function uploadRefusedOnce(code: string, uploads: { challenge: string; signature: string; blob?: string }[]) {
  return gqlLink.mutation("UploadKeyBackup", ({ variables }) => {
    const input = (variables as { input: { blob: string; challenge: string; signature: string } }).input;
    uploads.push({ challenge: input.challenge, signature: input.signature, blob: input.blob });
    if (uploads.length === 1) {
      return HttpResponse.json({
        data: {
          uploadKeyBackup: {
            __typename: "UploadKeyBackupPayload",
            ok: null,
            userErrors: [{ __typename: "UserError", message: "no", code, field: null }],
          },
        },
      });
    }
    return HttpResponse.json({
      data: { uploadKeyBackup: { __typename: "UploadKeyBackupPayload", ok: true, userErrors: [] } },
    });
  });
}

/** The server's check: does the upload's signature bind its challenge and blob? */
async function signedOver(
  upload: { challenge: string; signature: string; blob?: string },
  publicKey: Uint8Array,
): Promise<boolean> {
  const digest = await sha256Tagged(UPLOAD_PROOF_TAG, [fromBase64(upload.challenge), fromBase64(upload.blob!)]);
  return verify(publicKey, UPLOAD_PROOF_TAG, digest, fromBase64(upload.signature));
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
    expect(await prepared.confirm()).toEqual({ kind: "backedUp" });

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
  ])("when %s the press answers the fault, keeps the seed, and a retry goes through", async (_, operation) => {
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
      // A failed attach asks whether the approval caused it: it did not.
      gqlLink.query("ApplicationStatus", () => HttpResponse.error()),
    );
    const prepared = await ceremony.prepareBackedKey();
    expect((await prepared.confirm()).kind).toBe("failed");
    expect(await store.actorSeed()).not.toBeNull();

    fail = false;
    expect(await prepared.confirm()).toEqual({ kind: "backedUp" });
    expect(await store.actorSeed()).toBeNull();
    // An attach that went through is not sent twice.
    expect(attaches).toBe(1);
  });

  // RecoveryCode.md:41-45: an answered refusal comes back with its code, and
  // the next press asks a fresh challenge and signs the upload over it.
  it.each(["CHALLENGE_EXPIRED", "SIGNATURE_INVALID"] as const)(
    "after an upload answered %s the next press asks a fresh challenge and signs over it",
    async (code) => {
      const uploads: { challenge: string; signature: string }[] = [];
      server.use(attachOk(), challengeSeries(), uploadRefusedOnce(code, uploads));
      const prepared = await ceremony.prepareBackedKey();

      const first = await prepared.confirm();
      expect(first.kind).toBe("refused");
      expect(first.kind === "refused" && first.errors[0]?.code).toBe(code);
      expect(await store.actorSeed()).not.toBeNull();

      expect(await prepared.confirm()).toEqual({ kind: "backedUp" });
      expect(uploads).toHaveLength(2);
      expect(uploads[1]?.challenge).not.toBe(uploads[0]?.challenge);
      const key = await store.actorKey();
      expect(await signedOver(uploads[1]!, key!.publicKeyBytes())).toBe(true);
    },
  );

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

  // RecoveryCode.md:37, KeyCeremony.md:33: the attach refused because the
  // application was approved meanwhile (a bare FORBIDDEN; the status says why).
  describe("approved meanwhile", () => {
    function attachForbidden() {
      return gqlLink.mutation("AttachActorKey", () =>
        HttpResponse.json({
          data: null,
          errors: [{ message: "forbidden", extensions: { code: "FORBIDDEN" } }],
        }),
      );
    }

    /** The status the ceremony reads: another key attached unless `actorPubkey` says otherwise. */
    function status(fields: { accountState: string; approvedAt: string | null; actorPubkey?: string | null }) {
      return gqlLink.query("ApplicationStatus", () =>
        HttpResponse.json({
          data: {
            me: {
              __typename: "User",
              id: "u1",
              accountState: fields.accountState,
              actorPubkey: fields.actorPubkey === undefined ? "b3RoZXI=" : fields.actorPubkey,
              application: {
                __typename: "Application",
                id: "app-1",
                handle: "ada",
                emailVerified: true,
                keyAttached: true,
                approvedAt: fields.approvedAt,
                landedAt: null,
                createdAt: "2026-12-01T00:00:00Z",
              },
              stagedWrites: { __typename: "StagedWriteConnection", edges: [] },
            },
          },
        }),
      );
    }

    /** Counts what must never be sent after the refusal. */
    function neverAfter(sent: string[]) {
      return [
        gqlLink.mutation("CreateKeyBackupChallenge", () => {
          sent.push("challenge");
          return undefined;
        }),
        gqlLink.mutation("UploadKeyBackup", () => {
          sent.push("upload");
          return undefined;
        }),
        challengeOk(),
        uploadOk(),
      ];
    }

    it.each([
      ["approved", { accountState: "APPLICANT", approvedAt: "2026-12-02T00:00:00Z" }],
      ["landed as a member", { accountState: "MEMBER", approvedAt: null }],
      ["approved with no key attached", { accountState: "APPLICANT", approvedAt: "2026-12-02T00:00:00Z", actorPubkey: null }],
    ])("%s: the empty slot is empty again, and nothing uploads", async (_, fields) => {
      const sent: string[] = [];
      server.use(attachForbidden(), status(fields), ...neverAfter(sent));
      const prepared = await ceremony.prepareBackedKey();

      expect(await prepared.confirm()).toEqual({ kind: "approvedMeanwhile" });
      // The feed decides key-elsewhere on "a key is here": none is.
      expect(await store.actorKey()).toBeNull();
      expect(await store.actorSeed()).toBeNull();
      expect(sent).toEqual([]);
      // A later press is the same ending, never a second attach.
      expect(await prepared.confirm()).toEqual({ kind: "approvedMeanwhile" });
    });

    it("a key that stood here before stands again, with its blob", async () => {
      const before = await ceremony.createActorKey();
      const seedBefore = await store.actorSeed();
      await store.savePendingBackupBlob(new Uint8Array(64).fill(7));
      server.use(attachForbidden(), status({ accountState: "APPLICANT", approvedAt: "2026-12-02T00:00:00Z" }));

      const prepared = await ceremony.prepareBackedKey();
      expect(await prepared.confirm()).toEqual({ kind: "approvedMeanwhile" });

      const key = await store.actorKey();
      expect(toBase64(key!.publicKeyBytes())).toBe(before.publicKeyBase64);
      expect(await store.actorSeed()).toEqual(seedBefore);
      expect(await store.pendingBackupBlob()).toEqual(new Uint8Array(64).fill(7));
    });

    it("a FORBIDDEN while still unapproved keeps the new key and stays the retry", async () => {
      server.use(attachForbidden(), status({ accountState: "APPLICANT", approvedAt: null }));
      const prepared = await ceremony.prepareBackedKey();
      const answer = await prepared.confirm();
      expect(answer.kind).toBe("refused");
      expect(await store.actorSeed()).not.toBeNull();
    });

    it("an unread status is not proof: the refusal stands and nothing is put back", async () => {
      server.use(attachForbidden(), gqlLink.query("ApplicationStatus", () => HttpResponse.error()));
      const prepared = await ceremony.prepareBackedKey();
      expect((await prepared.confirm()).kind).toBe("refused");
      expect(await store.actorSeed()).not.toBeNull();
    });
  });

  // THE LOST ANSWER (PART 3; Android PR #794): an attach can land with its
  // answer lost. If the status then shows the NEW key attached, the account
  // runs on it — an approval since bound it — and rolling back would delete
  // the only copy, unbacked, for good.
  describe("an attach that landed with its answer lost", () => {
    /** The attach lands server-side (the key it carried is recorded) and the answer never comes. */
    function attachLandsAnswerLost(attached: string[]) {
      return gqlLink.mutation("AttachActorKey", ({ variables }) => {
        attached.push((variables as AttachActorKeyMutationVariables).input.actorPubkey);
        return HttpResponse.error();
      });
    }

    /** The status as the server writes it after that attach: its key, padded STANDARD base64. */
    function statusShowing(attached: string[], fields: { accountState: string; approvedAt: string | null }) {
      return gqlLink.query("ApplicationStatus", () =>
        HttpResponse.json({
          data: {
            me: {
              __typename: "User",
              id: "u1",
              accountState: fields.accountState,
              actorPubkey: attached.at(-1) ?? null,
              application: {
                __typename: "Application",
                id: "app-1",
                handle: "ada",
                emailVerified: true,
                keyAttached: attached.length > 0,
                approvedAt: fields.approvedAt,
                landedAt: null,
                createdAt: "2026-12-01T00:00:00Z",
              },
              stagedWrites: { __typename: "StagedWriteConnection", edges: [] },
            },
          },
        }),
      );
    }

    function uploadsInto(uploads: { challenge: string; signature: string; blob: string }[]) {
      return gqlLink.mutation("UploadKeyBackup", ({ variables }) => {
        uploads.push((variables as { input: { challenge: string; signature: string; blob: string } }).input);
        return HttpResponse.json({
          data: { uploadKeyBackup: { __typename: "UploadKeyBackupPayload", ok: true, userErrors: [] } },
        });
      });
    }

    // The status's key and the attach's are compared as strings: the server
    // writes STANDARD padded base64 (schema/types.rs `actor_pubkey`), and so
    // does `toBase64` — pinned on a real key, not a stub string.
    it("compares a real key in the server's base64 form", async () => {
      const key = await ActorKey.generate();
      const encoded = toBase64(key.publicKeyBytes());
      expect(encoded).toMatch(/^[A-Za-z0-9+/]{43}=$/);
      expect(fromBase64(encoded)).toEqual(key.publicKeyBytes());
    });

    it.each([
      ["approved", { accountState: "APPLICANT", approvedAt: "2026-12-02T00:00:00Z" }],
      ["landed as a member", { accountState: "MEMBER", approvedAt: null }],
    ])("%s since: the new key stays and its backup uploads (i)", async (_, fields) => {
      const attached: string[] = [];
      const uploads: { challenge: string; signature: string; blob: string }[] = [];
      server.use(attachLandsAnswerLost(attached), statusShowing(attached, fields), challengeOk(), uploadsInto(uploads));
      const restore = vi.spyOn(store, "restoreKeyMaterial");
      const prepared = await ceremony.prepareBackedKey();

      expect(await prepared.confirm()).toEqual({ kind: "backedUp" });
      const key = await store.actorKey();
      expect(toBase64(key!.publicKeyBytes())).toBe(attached[0]);
      expect(uploads).toHaveLength(1);
      expect(await signedOver(uploads[0]!, key!.publicKeyBytes())).toBe(true);
      expect(restore).not.toHaveBeenCalled();
      expect(attached).toHaveLength(1);
    });

    it("over two presses — status unread, then FORBIDDEN and approved — the new key stays (ii)", async () => {
      const attached: string[] = [];
      let press = 0;
      const uploads: { challenge: string; signature: string; blob: string }[] = [];
      server.use(
        gqlLink.mutation("AttachActorKey", ({ variables }) => {
          press += 1;
          if (press === 1) {
            attached.push((variables as AttachActorKeyMutationVariables).input.actorPubkey);
            return HttpResponse.error();
          }
          return HttpResponse.json({ data: null, errors: [{ message: "forbidden", extensions: { code: "FORBIDDEN" } }] });
        }),
        gqlLink.query("ApplicationStatus", () => (press === 1 ? HttpResponse.error() : undefined)),
        statusShowing(attached, { accountState: "APPLICANT", approvedAt: "2026-12-02T00:00:00Z" }),
        challengeOk(),
        uploadsInto(uploads),
      );
      const restore = vi.spyOn(store, "restoreKeyMaterial");
      const prepared = await ceremony.prepareBackedKey();

      expect((await prepared.confirm()).kind).toBe("failed");
      expect(await prepared.confirm()).toEqual({ kind: "backedUp" });
      const key = await store.actorKey();
      expect(toBase64(key!.publicKeyBytes())).toBe(attached[0]);
      expect(uploads).toHaveLength(1);
      expect(restore).not.toHaveBeenCalled();
    });

    it("not approved, the status shows the new key: no second attach, the upload goes (iii)", async () => {
      const attached: string[] = [];
      const uploads: { challenge: string; signature: string; blob: string }[] = [];
      server.use(
        attachLandsAnswerLost(attached),
        statusShowing(attached, { accountState: "APPLICANT", approvedAt: null }),
        challengeOk(),
        uploadsInto(uploads),
      );
      const prepared = await ceremony.prepareBackedKey();

      expect(await prepared.confirm()).toEqual({ kind: "backedUp" });
      expect(attached).toHaveLength(1);
      expect(uploads).toHaveLength(1);
      expect(await store.actorSeed()).toBeNull();
    });
  });

  it("declining is just never parking — the seed stays for a later backup", async () => {
    server.use(attachOk());
    const declined = await ceremony.createActorKey();
    expect(await declined.attach()).toEqual({ kind: "attached" });
    expect(await store.pendingBackupBlob()).toBeNull();
    expect(await store.actorSeed()).not.toBeNull();
  });

  // W-DECLINE-RETRY-REMINTS: `I accept the risk` pressed again after an attach
  // whose answer was lost. The attach may have landed, and an approval may
  // have bound it since: a retry attaches the SAME key and reads the standing
  // the way the typed-back press does (attachStanding, PR #796).
  describe("the declined offer's retry", () => {
    /**
     * Every attach is recorded; `answer(n)` says what the n-th (1-based) gets:
     * "lost" lands server-side with the answer lost, "forbidden" is the
     * approval's bare refusal (nothing lands), "ok" lands and answers.
     */
    function attaches(attached: string[], answer: (n: number) => "lost" | "forbidden" | "ok") {
      let n = 0;
      return gqlLink.mutation("AttachActorKey", ({ variables }) => {
        n += 1;
        const key = (variables as AttachActorKeyMutationVariables).input.actorPubkey;
        const what = answer(n);
        if (what === "forbidden") {
          return HttpResponse.json({ data: null, errors: [{ message: "forbidden", extensions: { code: "FORBIDDEN" } }] });
        }
        attached.push(key);
        if (what === "lost") return HttpResponse.error();
        return HttpResponse.json({
          data: {
            attachActorKey: { __typename: "AttachActorKeyPayload", user: { __typename: "User", id: "u1" }, userErrors: [] },
          },
        });
      });
    }

    /** The account as the server stands: `onServer()` is its attached key; unread while `unread()`. */
    function standing(
      onServer: () => string | null,
      fields: () => { accountState: string; approvedAt: string | null },
      unread: () => boolean = () => false,
    ) {
      return gqlLink.query("ApplicationStatus", () => {
        if (unread()) return HttpResponse.error();
        const actorPubkey = onServer();
        return HttpResponse.json({
          data: {
            me: {
              __typename: "User",
              id: "u1",
              accountState: fields().accountState,
              actorPubkey,
              application: {
                __typename: "Application",
                id: "app-1",
                handle: "ada",
                emailVerified: true,
                keyAttached: actorPubkey !== null,
                approvedAt: fields().approvedAt,
                landedAt: null,
                createdAt: "2026-12-01T00:00:00Z",
              },
              stagedWrites: { __typename: "StagedWriteConnection", edges: [] },
            },
          },
        });
      });
    }

    const slotKey = async () => {
      const key = await store.actorKey();
      return key === null ? null : toBase64(key.publicKeyBytes());
    };

    it("landed, answer lost, approved since: the retry keeps the bound key and mints nothing", async () => {
      const attached: string[] = [];
      let approved = false;
      server.use(
        attaches(attached, (n) => (n === 1 ? "lost" : "forbidden")),
        standing(
          () => attached.at(-1) ?? null,
          () => ({ accountState: "APPLICANT", approvedAt: approved ? "2026-12-02T00:00:00Z" : null }),
          () => !approved,
        ),
      );
      const restore = vi.spyOn(store, "restoreKeyMaterial");
      const declined = await ceremony.createActorKey();

      expect((await declined.attach()).kind).toBe("failed");
      approved = true;
      expect(await declined.attach()).toEqual({ kind: "attached" });

      expect(attached).toEqual([declined.publicKeyBase64]);
      expect(await slotKey()).toBe(declined.publicKeyBase64);
      expect(await store.actorSeed()).not.toBeNull();
      expect(restore).not.toHaveBeenCalled();
    });

    it("an unread standing keeps the same key, and the next press attaches that key again", async () => {
      const attached: string[] = [];
      server.use(
        attaches(attached, (n) => (n === 1 ? "lost" : "ok")),
        standing(() => null, () => ({ accountState: "APPLICANT", approvedAt: null }), () => true),
      );
      const declined = await ceremony.createActorKey();

      expect((await declined.attach()).kind).toBe("failed");
      expect(await slotKey()).toBe(declined.publicKeyBase64);
      expect(await declined.attach()).toEqual({ kind: "attached" });
      expect(attached).toEqual([declined.publicKeyBase64, declined.publicKeyBase64]);
      // Once through, a further press sends nothing.
      expect(await declined.attach()).toEqual({ kind: "attached" });
      expect(attached).toHaveLength(2);
    });

    it("approved meanwhile with another key bound: what stood before stands again, and the ceremony ends", async () => {
      const earlier = await ceremony.createActorKey();
      server.use(
        attaches([], () => "forbidden"),
        standing(() => earlier.publicKeyBase64, () => ({ accountState: "MEMBER", approvedAt: "2026-12-02T00:00:00Z" })),
      );
      const declined = await ceremony.createActorKey();
      expect(await slotKey()).toBe(declined.publicKeyBase64);

      expect(await declined.attach()).toEqual({ kind: "approvedMeanwhile" });
      expect(await slotKey()).toBe(earlier.publicKeyBase64);
      expect(await declined.attach()).toEqual({ kind: "approvedMeanwhile" });
      expect(await slotKey()).toBe(earlier.publicKeyBase64);
    });

    // Another tab (or a switched account) replaced the slot between presses:
    // the retry never points the account at a key this device no longer holds.
    it("a slot replaced between presses is never attached over, nor put back", async () => {
      const attached: string[] = [];
      server.use(
        attaches(attached, () => "lost"),
        standing(() => null, () => ({ accountState: "APPLICANT", approvedAt: null }), () => true),
      );
      const declined = await ceremony.createActorKey();
      expect((await declined.attach()).kind).toBe("failed");

      const other = createKeyCeremony({ client: client(), guard: passthroughGuard, store });
      const replaced = await other.createActorKey();
      const answer = await declined.attach();
      expect(answer.kind).toBe("failed");
      expect(attached).toEqual([declined.publicKeyBase64]);
      expect(await slotKey()).toBe(replaced.publicKeyBase64);
    });
  });

  // The approved-meanwhile put-back leaves a slot alone that no longer holds
  // the ceremony's key (Android's `rollBack`): another tab's key may be the
  // one the approval bound.
  it("the typed-back press's put-back never lands over another tab's key", async () => {
    let other: string | null = null;
    server.use(
      gqlLink.mutation("AttachActorKey", async () => {
        // The other tab keeps and attaches its key while this press is out.
        other = (await createKeyCeremony({ client: client(), guard: passthroughGuard, store }).createActorKey())
          .publicKeyBase64;
        return HttpResponse.json({ data: null, errors: [{ message: "forbidden", extensions: { code: "FORBIDDEN" } }] });
      }),
      gqlLink.query("ApplicationStatus", () =>
        HttpResponse.json({
          data: {
            me: {
              __typename: "User",
              id: "u1",
              accountState: "MEMBER",
              actorPubkey: other,
              application: null,
              stagedWrites: { __typename: "StagedWriteConnection", edges: [] },
            },
          },
        }),
      ),
    );
    const prepared = await ceremony.prepareBackedKey();
    expect(await prepared.confirm()).toEqual({ kind: "approvedMeanwhile" });
    const key = await store.actorKey();
    expect(toBase64(key!.publicKeyBytes())).toBe(other);
  });
});
