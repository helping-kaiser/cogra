// @vitest-environment node

// Custody round-trips over fake-indexeddb; Ed25519 needs Node's
// crypto.subtle, hence the node environment (as the crypto suites).
// Custody is account-keyed (roadmap.md slice 1.1): the suite drives the
// active account through the injected resolver.

import "fake-indexeddb/auto";
import { IDBFactory } from "fake-indexeddb";

import { beforeEach, describe, expect, it } from "vitest";

import { ActorKey, importActorKeyPair } from "@/lib/crypto/actor-key";
import { randomBytes } from "@/lib/crypto/bytes";
import { verify, Tags } from "@/lib/crypto/hashing";
import { AddrId, ActId } from "@/lib/crypto/identifiers";
import { Proposal, StructuralBody } from "@/lib/crypto/handshake";
import { encodeProposal } from "@/lib/crypto/wire";
import { createIdentityStore, CustodyBlockedError, type IdentityStore } from "./store";

const ACCOUNT_A = "11111111-1111-4111-8111-111111111111";
const ACCOUNT_B = "22222222-2222-4222-8222-222222222222";

function sampleProposal(author: string = "aa".repeat(20)): Proposal {
  const body = new StructuralBody({
    author,
    seq: 1n,
    family: "registration",
    middle: null,
    target: new AddrId("bb".repeat(20)),
    pD: 0.5,
    pI: 0.25,
    settlementRef: null,
    license: null,
    assertedParents: [new ActId("cc".repeat(20), 4n, "opinion")],
  });
  return new Proposal(body, new TextEncoder().encode("payload"), [
    new ActId("dd".repeat(20), 9n, "publish"),
  ]);
}

/** Material a fresh key pre-signed over a proposal naming it as author. */
async function preSignedByAFreshKey() {
  const key = await ActorKey.generate();
  return key.preSign(sampleProposal(await key.address()));
}

/** A handshake record of the current two-nonce shape (the bytes need not sign anything). */
function currentShapeRecord() {
  return {
    proposal: encodeProposal(sampleProposal()),
    authorPubkey: new Uint8Array(32).fill(1),
    contentNonce: new Uint8Array(32).fill(2),
    dependencyNonce: new Uint8Array(32).fill(3),
    preSignature: new Uint8Array(64).fill(4),
  };
}

/** One raw request against the handshake store, outside the store under test. */
function rawHandshake<T>(run: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const req = indexedDB.open("cogra.identity");
    req.onsuccess = () => {
      const db = req.result;
      const tx = db.transaction("handshake", "readwrite");
      const request = run(tx.objectStore("handshake"));
      tx.oncomplete = () => {
        db.close();
        resolve(request.result);
      };
      tx.onerror = () => reject(tx.error);
    };
    req.onerror = () => reject(req.error);
  });
}

/**
 * Seeds records the way the pre-multi-account store laid them out:
 * singleton keys, no account anywhere.
 */
async function seedLegacy(records: {
  actorSeed?: Uint8Array;
  backupBlob?: Uint8Array;
  reciprocationDismissed?: boolean;
  handshakeIds?: string[];
}): Promise<void> {
  const actor =
    records.actorSeed === undefined
      ? null
      : {
          ...(await importActorKeyPair(records.actorSeed)),
          seed: records.actorSeed.slice(),
        };
  await new Promise<void>((resolve, reject) => {
    // At whatever version the store already opened (the legacy layout is a
    // matter of KEYS, not of the schema version); a fresh database is created
    // with the four stores the legacy store had.
    const req = indexedDB.open("cogra.identity");
    req.onupgradeneeded = () => {
      for (const name of ["actor", "pendingBackup", "handshake", "ux"]) {
        if (!req.result.objectStoreNames.contains(name)) req.result.createObjectStore(name);
      }
    };
    req.onsuccess = () => {
      const db = req.result;
      const tx = db.transaction(["actor", "pendingBackup", "handshake", "ux"], "readwrite");
      if (actor !== null) tx.objectStore("actor").put(actor, "current");
      if (records.backupBlob !== undefined) {
        tx.objectStore("pendingBackup").put(records.backupBlob, "current");
      }
      if (records.reciprocationDismissed !== undefined) {
        tx.objectStore("ux").put(records.reciprocationDismissed, "reciprocationDismissed");
      }
      for (const id of records.handshakeIds ?? []) {
        tx.objectStore("handshake").put(currentShapeRecord(), id);
      }
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => reject(tx.error);
    };
    req.onerror = () => reject(req.error);
  });
}

describe("identity store", () => {
  let store: IdentityStore;
  let account: string | null;

  function freshStore(): IdentityStore {
    return createIdentityStore({ activeAccountId: () => account });
  }

  beforeEach(() => {
    // A fresh factory per test — the documented fake-indexeddb reset;
    // deleting the database would block on the prior store's open
    // connection, which the store deliberately never closes.
    globalThis.indexedDB = new IDBFactory();
    account = ACCOUNT_A;
    store = freshStore();
  });

  it("is empty before the ceremony", async () => {
    expect(await store.actorKey()).toBeNull();
    expect(await store.actorSeed()).toBeNull();
    expect(await store.pendingBackupBlob()).toBeNull();
    expect(await store.handshakeIds()).toEqual([]);
  });

  it("persists a minted actor with the seed retained", async () => {
    const seed = randomBytes(32);
    const saved = await store.saveActor(seed, true);
    expect(await store.actorSeed()).toEqual(seed);

    const loaded = await store.actorKey();
    expect(loaded).not.toBeNull();
    expect(loaded?.publicKeyBytes()).toEqual(saved.publicKeyBytes());
    expect(loaded?.publicKeyBytes()).toEqual((await ActorKey.fromSeed(seed)).publicKeyBytes());
  });

  it("a loaded key signs verifiably and does not retain the seed", async () => {
    await store.saveActor(randomBytes(32), true);
    const loaded = await store.actorKey();
    if (loaded === null) throw new Error("expected a stored key");
    const msg = new TextEncoder().encode("msg");
    const signature = await loaded.signTagged(Tags.APPROVAL, msg);
    expect(await verify(loaded.publicKeyBytes(), Tags.APPROVAL, msg, signature)).toBe(true);
    expect(() => loaded.seed()).toThrow("not retained");
  });

  it("a restore persists without the seed", async () => {
    await store.saveActor(randomBytes(32), false);
    expect(await store.actorKey()).not.toBeNull();
    expect(await store.actorSeed()).toBeNull();
  });

  it("wipes the seed once a blob is uploaded, keeping the key", async () => {
    const seed = randomBytes(32);
    await store.saveActor(seed, true);
    await store.clearActorSeed();
    expect(await store.actorSeed()).toBeNull();
    expect(await store.actorKey()).not.toBeNull();
    await store.clearActorSeed();
    expect(await store.actorSeed()).toBeNull();
  });

  it("parks and clears the pending backup blob", async () => {
    const blob = randomBytes(64);
    await store.savePendingBackupBlob(blob);
    expect(await store.pendingBackupBlob()).toEqual(blob);
    await store.clearPendingBackupBlob();
    expect(await store.pendingBackupBlob()).toBeNull();
  });

  // The approved-meanwhile undo (RecoveryCode.md:37): the slot back exactly
  // as it was read — a seedless (backed) key included, CryptoKey and all.
  it("puts the key material back exactly as it was read", async () => {
    await store.saveActor(randomBytes(32), true);
    await store.clearActorSeed();
    const before = (await store.actorKey())!;
    const blob = randomBytes(64);
    await store.savePendingBackupBlob(blob);
    await store.saveHandshake("staged-1", await preSignedByAFreshKey());
    const material = await store.keyMaterial();

    await store.saveActor(randomBytes(32), true);
    await store.clearPendingBackupBlob();
    await store.clearHandshakes();
    await store.saveHandshake("staged-new", await preSignedByAFreshKey());
    await store.restoreKeyMaterial(material);

    const restored = await store.actorKey();
    expect(restored?.publicKeyBytes()).toEqual(before.publicKeyBytes());
    const msg = new TextEncoder().encode("msg");
    const signature = await restored!.signTagged(Tags.APPROVAL, msg);
    expect(await verify(before.publicKeyBytes(), Tags.APPROVAL, msg, signature)).toBe(true);
    expect(await store.actorSeed()).toBeNull();
    expect(await store.pendingBackupBlob()).toEqual(blob);
    expect(await store.handshakeIds()).toEqual(["staged-1"]);
  });

  it("puts an empty slot back as empty", async () => {
    const material = await store.keyMaterial();
    await store.saveActor(randomBytes(32), true);
    await store.savePendingBackupBlob(randomBytes(64));
    await store.saveHandshake("staged-1", await preSignedByAFreshKey());
    await store.restoreKeyMaterial(material);
    expect(await store.actorKey()).toBeNull();
    expect(await store.pendingBackupBlob()).toBeNull();
    expect(await store.handshakeIds()).toEqual([]);
  });

  it("never puts one account's material into another's slot", async () => {
    const material = await store.keyMaterial();
    account = ACCOUNT_B;
    await store.saveActor(randomBytes(32), true);
    await store.restoreKeyMaterial(material);
    expect(await store.actorKey()).not.toBeNull();
  });

  it("round-trips handshake material by staged-write id", async () => {
    const key = await ActorKey.generate();
    const pre = await key.preSign(sampleProposal(await key.address()));
    await store.saveHandshake("staged-1", pre);

    const loaded = await store.handshake("staged-1");
    expect(loaded).not.toBeNull();
    expect(loaded?.contentNonce).toEqual(pre.contentNonce);
    expect(loaded?.dependencyNonce).toEqual(pre.dependencyNonce);
    expect(loaded?.preSignature).toEqual(pre.preSignature);
    expect(loaded?.authorPubkey).toEqual(pre.authorPubkey);
    expect(loaded?.proposal.equals(pre.proposal)).toBe(true);
    // The material reloaded from custody still forms the P it signed.
    expect(await loaded?.preCommitment()).toEqual(await pre.preCommitment());

    expect(await store.handshakeIds()).toEqual(["staged-1"]);
    await store.clearHandshake("staged-1");
    expect(await store.handshake("staged-1")).toBeNull();
    expect(await store.handshakeIds()).toEqual([]);
  });

  it("returns null for unknown handshake ids", async () => {
    expect(await store.handshake("missing")).toBeNull();
  });

  /** Saves a current record and, beside it, a one-nonce record, raw, under the active account. */
  async function seedOneNonceBeside(): Promise<{ contentNonce: Uint8Array }> {
    const key = await ActorKey.generate();
    const pre = await key.preSign(sampleProposal(await key.address()));
    // Opens the database at the store's version, so the raw write below
    // lands in the layout the store reads.
    await store.saveHandshake("staged-new", pre);
    const oneNonce = {
      proposal: encodeProposal(pre.proposal),
      authorPubkey: pre.authorPubkey.slice(),
      nonce: pre.contentNonce.slice(),
      preSignature: pre.preSignature.slice(),
    };
    await rawHandshake((s) => s.put(oneNonce, `${ACCOUNT_A}/staged-old`));
    return { contentNonce: pre.contentNonce };
  }

  it("reads a stored one-nonce handshake record as absent, and deletes it", async () => {
    const { contentNonce } = await seedOneNonceBeside();

    expect(await store.handshake("staged-old")).toBeNull();
    expect(await rawHandshake((s) => s.get(`${ACCOUNT_A}/staged-old`))).toBeUndefined();
    // The current-shape record beside it still reads.
    expect((await store.handshake("staged-new"))?.contentNonce).toEqual(contentNonce);
  });

  it("never lists a one-nonce handshake record, and deletes it", async () => {
    await seedOneNonceBeside();

    expect(await store.handshakeIds()).toEqual(["staged-new"]);
    expect(await rawHandshake((s) => s.getAllKeys())).toEqual([`${ACCOUNT_A}/staged-new`]);
  });

  /**
   * Shapes a later build might write without a database version bump — not
   * this build's to judge. Each must survive this build's reads and listings.
   */
  const FUTURE_SHAPES: Record<string, () => unknown> = {
    "the current fields plus one": () => ({ ...currentShapeRecord(), carriage: new Uint8Array(8) }),
    "a renamed nonce field": () => {
      const { contentNonce, ...rest } = currentShapeRecord();
      return { ...rest, payloadNonce: contentNonce };
    },
    "a stored undefined": () => undefined,
  };

  for (const [shape, make] of Object.entries(FUTURE_SHAPES)) {
    it(`leaves a record of an unknown shape alone: ${shape}`, async () => {
      await store.saveHandshake("staged-new", await preSignedByAFreshKey());
      const stored = make();
      const key = `${ACCOUNT_A}/staged-future`;
      await rawHandshake((s) => s.put(stored, key));

      // Reads as absent and is not listed …
      expect(await store.handshake("staged-future")).toBeNull();
      expect(await store.handshakeIds()).toEqual(["staged-new"]);
      // … and survives both, byte for byte.
      expect(await rawHandshake((s) => s.getAllKeys())).toEqual([`${ACCOUNT_A}/staged-future`, `${ACCOUNT_A}/staged-new`]);
      expect(await rawHandshake((s) => s.get(key))).toEqual(stored);
    });
  }

  it("upgrades a v1 database in place", async () => {
    await new Promise<void>((resolve, reject) => {
      const req = indexedDB.open("cogra.identity", 1);
      req.onupgradeneeded = () => {
        req.result.createObjectStore("actor");
        req.result.createObjectStore("pendingBackup");
        req.result.createObjectStore("handshake");
      };
      req.onsuccess = () => {
        req.result.close();
        resolve();
      };
      req.onerror = () => reject(req.error);
    });
    store = freshStore();
    // The ux store exists after the upgrade: writing to it lands.
    await expect(store.setEphemeral(true)).resolves.toBeUndefined();
  });

  it("keeps two accounts' custody side by side", async () => {
    const seedA = randomBytes(32);
    const seedB = randomBytes(32);
    await store.saveActor(seedA, true);
    await store.savePendingBackupBlob(randomBytes(64));

    account = ACCOUNT_B;
    await store.saveActor(seedB, true);

    expect(await store.actorSeed()).toEqual(seedB);
    expect(await store.pendingBackupBlob()).toBeNull();

    account = ACCOUNT_A;
    expect(await store.actorSeed()).toEqual(seedA);
    expect(await store.pendingBackupBlob()).not.toBeNull();
  });

  it("reads empty for an account that stored nothing", async () => {
    await store.saveActor(randomBytes(32), true);
    account = ACCOUNT_B;
    expect(await store.actorKey()).toBeNull();
    expect(await store.actorSeed()).toBeNull();
    expect(await store.pendingBackupBlob()).toBeNull();
    expect(await store.handshakeIds()).toEqual([]);
  });

  it("scopes handshake ids to the active account", async () => {
    const key = await ActorKey.generate();
    const pre = await key.preSign(sampleProposal(await key.address()));
    await store.saveHandshake("staged-a", pre);

    account = ACCOUNT_B;
    await store.saveHandshake("staged-b", pre);
    expect(await store.handshakeIds()).toEqual(["staged-b"]);
    expect(await store.handshake("staged-a")).toBeNull();

    account = ACCOUNT_A;
    expect(await store.handshakeIds()).toEqual(["staged-a"]);
  });

  it("reads empty and refuses writes without an active account", async () => {
    account = null;
    expect(await store.actorKey()).toBeNull();
    expect(await store.actorSeed()).toBeNull();
    expect(await store.pendingBackupBlob()).toBeNull();
    expect(await store.handshakeIds()).toEqual([]);
    await expect(store.saveActor(randomBytes(32), true)).rejects.toThrow(
      "custody write without an active account",
    );
    await expect(store.setEphemeral(true)).rejects.toThrow(
      "custody write without an active account",
    );
  });

  it("adopts legacy singleton records into the first signed-in account", async () => {
    const seed = randomBytes(32);
    const blob = randomBytes(64);
    await seedLegacy({ actorSeed: seed, backupBlob: blob, reciprocationDismissed: true });

    store = freshStore();
    expect(await store.actorSeed()).toEqual(seed);
    expect(await store.pendingBackupBlob()).toEqual(blob);

    // The move happened exactly once — a later account reads empty.
    account = ACCOUNT_B;
    expect(await store.actorKey()).toBeNull();
    expect(await store.pendingBackupBlob()).toBeNull();
  });

  it("adopts legacy records only into a vacant slot", async () => {
    const ownSeed = randomBytes(32);
    await store.saveActor(ownSeed, true);
    const legacySeed = randomBytes(32);
    await seedLegacy({ actorSeed: legacySeed });

    // A fresh page (fresh adoption memo) with an occupied slot keeps
    // its own record; the legacy one waits for a vacant account.
    store = freshStore();
    expect(await store.actorSeed()).toEqual(ownSeed);

    account = ACCOUNT_B;
    expect(await store.actorSeed()).toEqual(legacySeed);
  });

  it("adopts legacy handshake material under the account prefix", async () => {
    await seedLegacy({ handshakeIds: ["staged-legacy"] });
    store = freshStore();
    expect(await store.handshakeIds()).toEqual(["staged-legacy"]);

    account = ACCOUNT_B;
    expect(await store.handshakeIds()).toEqual([]);
  });

  it("purges a flagged account's material, leaving the other account's", async () => {
    const key = await ActorKey.generate();
    const pre = await key.preSign(sampleProposal(await key.address()));
    await store.saveActor(randomBytes(32), true);
    await store.savePendingBackupBlob(randomBytes(64));
    await store.saveHandshake("staged-1", pre);
    await store.setEphemeral(true);

    account = ACCOUNT_B;
    const seedB = randomBytes(32);
    await store.saveActor(seedB, true);

    account = ACCOUNT_A;
    await store.purgeIfEphemeral();
    expect(await store.actorKey()).toBeNull();
    expect(await store.pendingBackupBlob()).toBeNull();
    expect(await store.handshakeIds()).toEqual([]);

    account = ACCOUNT_B;
    expect(await store.actorSeed()).toEqual(seedB);
  });

  it("keeps everything on an unflagged purge — the default sign-out", async () => {
    await store.saveActor(randomBytes(32), true);
    await store.savePendingBackupBlob(randomBytes(64));
    await store.purgeIfEphemeral();
    expect(await store.actorKey()).not.toBeNull();
    expect(await store.pendingBackupBlob()).not.toBeNull();
  });

  it("an unchecked login clears an earlier ephemeral flag", async () => {
    await store.saveActor(randomBytes(32), true);
    await store.setEphemeral(true);
    await store.setEphemeral(false);
    await store.purgeIfEphemeral();
    expect(await store.actorKey()).not.toBeNull();
  });

  it("reads the don't-remember flag back, per account", async () => {
    expect(await store.isEphemeral()).toBe(false);
    await store.setEphemeral(true);
    expect(await store.isEphemeral()).toBe(true);
    account = null;
    expect(await store.isEphemeral()).toBe(false);
    account = ACCOUNT_A;
  });

  it("purges nothing without an active account", async () => {
    await store.saveActor(randomBytes(32), true);
    await store.setEphemeral(true);
    account = null;
    await store.purgeIfEphemeral();
    account = ACCOUNT_A;
    expect(await store.actorKey()).not.toBeNull();
  });

  // A re-mint orphans every parked handshake: the material was pre-signed by
  // the key being replaced, and no later key can approve it.
  it("clears this account's handshake material and nobody else's", async () => {
    await store.saveActor(randomBytes(32), true);
    await store.saveHandshake("staged-a", await preSignedByAFreshKey());

    account = ACCOUNT_B;
    await store.saveActor(randomBytes(32), true);
    await store.saveHandshake("staged-b", await preSignedByAFreshKey());

    account = ACCOUNT_A;
    await store.clearHandshakes();
    expect(await store.handshakeIds()).toEqual([]);

    account = ACCOUNT_B;
    expect(await store.handshakeIds()).toEqual(["staged-b"]);
  });
});

// A store whose open never succeeds and never errors — the shape of a version
// upgrade blocked by another tab holding the old version open.
function factoryThat(event: "blocked" | "error"): IDBFactory {
  return {
    open() {
      const request = {} as IDBOpenDBRequest & { error: DOMException | null };
      setTimeout(() => {
        if (event === "blocked") request.onblocked?.(new Event("blocked") as IDBVersionChangeEvent);
        else request.onerror?.(new Event("error"));
      }, 0);
      return request;
    },
  } as unknown as IDBFactory;
}

describe("the custody store's open", () => {
  const account = "33333333-3333-4333-8333-333333333333";

  // Without an `onblocked` handler this promise never settles, and because the
  // open is memoized, EVERY later custody call awaits it forever.
  it("reports a blocked upgrade instead of hanging every later call", async () => {
    const store = createIdentityStore({
      activeAccountId: () => account,
      idb: () => factoryThat("blocked"),
    });
    await expect(store.actorKey()).rejects.toThrow(CustodyBlockedError);
  });

  // The module's own comment: "a failed open must not poison every later call
  // with the same rejected promise". Nothing reached that line before.
  it("retries after a failed open rather than caching the rejection", async () => {
    let broken = true;
    const working = new IDBFactory();
    const store = createIdentityStore({
      activeAccountId: () => account,
      idb: () => (broken ? factoryThat("error") : working),
    });

    await expect(store.actorKey()).rejects.toThrow();
    broken = false;
    expect(await store.actorKey()).toBeNull();
  });
});
