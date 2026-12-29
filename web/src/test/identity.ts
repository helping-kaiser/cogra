// An in-memory IdentityStore for UI tests: custody state is scripted
// per test instead of driving fake-indexeddb through the real store
// (the real store's IndexedDB behavior is covered by its own suite).

import type { ActorKey } from "@/lib/crypto/actor-key";
import type { PreSignedProposal } from "@/lib/crypto/handshake";
import type { IdentityStore } from "@/lib/identity/store";
import { tokenStore } from "@/lib/session/token-store";

/** The fake slot key's public half unless a test names its own (32 bytes, never a real key). */
export const FAKE_SLOT_PUBLIC_KEY = new Uint8Array(32).fill(0x5a);

/** A public half that is not the fake slot's: the account's attached key on ANOTHER device. */
export const OTHER_DEVICE_PUBLIC_KEY = new Uint8Array(32).fill(0x6b);

/**
 * Holds the store's next key reads open until `answer` (a press reads the key
 * before anything else), then puts its own read back.
 */
export function holdKeyRead(store: IdentityStore) {
  const read = store.actorKey;
  const waiting: ((key: ActorKey | null) => void)[] = [];
  store.actorKey = () => new Promise((resolve) => waiting.push(resolve));
  return {
    asked: () => waiting.length,
    async answer(as: "key" | "none" = "key") {
      store.actorKey = read;
      const key = as === "key" ? await read() : null;
      for (const resolve of waiting) resolve(key);
    },
  };
}

export function fakeIdentityStore(initial: {
  keyOnDevice?: boolean;
  /**
   * Whose key is here, for a test of two accounts: `actorKey` then answers for
   * whoever is active as it is asked, as the real store does.
   */
  keyOf?: (account: string | null) => boolean;
  seed?: Uint8Array | null;
  handshakeIds?: string[];
  ephemeral?: boolean;
  /**
   * The slot key's public half, compared with the account's attached key
   * (`keyUsable`); a fixed marker unless a test makes the two differ.
   */
  publicKey?: Uint8Array;
} = {}): IdentityStore {
  let keyOnDevice = initial.keyOnDevice ?? false;
  let seed = initial.seed ?? null;
  let ephemeral = initial.ephemeral ?? false;
  let pendingBlob: Uint8Array | null = null;
  const handshakes = new Set(initial.handshakeIds ?? []);
  // The UI checks key presence and, against the attached key, its public
  // half; the marker object stands in for a real CryptoKey-backed ActorKey.
  const publicKey = initial.publicKey ?? FAKE_SLOT_PUBLIC_KEY;
  const keyMarker = { publicKeyBytes: () => publicKey } as unknown as ActorKey;

  return {
    actorKey: () =>
      Promise.resolve((initial.keyOf?.(tokenStore.activeAccountId()) ?? keyOnDevice) ? keyMarker : null),
    actorSeed: () => Promise.resolve(seed),
    saveActor(newSeed, retainSeed) {
      keyOnDevice = true;
      seed = retainSeed ? newSeed : null;
      return Promise.resolve(keyMarker);
    },
    clearActorSeed() {
      seed = null;
      return Promise.resolve();
    },
    keyMaterial: () =>
      Promise.resolve({
        account: "fake",
        actor: keyOnDevice ? { seed } : undefined,
        blob: pendingBlob ?? undefined,
        handshakes: [...handshakes].map((id) => [id, null] as const),
      }),
    restoreKeyMaterial(material) {
      const actor = material.actor as { seed: Uint8Array | null } | undefined;
      keyOnDevice = actor !== undefined;
      seed = actor?.seed ?? null;
      pendingBlob = (material.blob as Uint8Array | undefined) ?? null;
      handshakes.clear();
      for (const [id] of material.handshakes) handshakes.add(String(id));
      return Promise.resolve();
    },
    savePendingBackupBlob(blob) {
      pendingBlob = blob;
      return Promise.resolve();
    },
    pendingBackupBlob: () => Promise.resolve(pendingBlob),
    clearPendingBackupBlob() {
      pendingBlob = null;
      return Promise.resolve();
    },
    saveHandshake(stagedWriteId) {
      handshakes.add(stagedWriteId);
      return Promise.resolve();
    },
    handshake: () => Promise.resolve(null as PreSignedProposal | null),
    clearHandshake(stagedWriteId) {
      handshakes.delete(stagedWriteId);
      return Promise.resolve();
    },
    handshakeIds: () => Promise.resolve([...handshakes]),
    clearHandshakes() {
      handshakes.clear();
      return Promise.resolve();
    },
    setEphemeral(value) {
      ephemeral = value;
      return Promise.resolve();
    },
    isEphemeral: () => Promise.resolve(ephemeral),
    purgeIfEphemeral() {
      if (ephemeral) {
        keyOnDevice = false;
        seed = null;
        pendingBlob = null;
        handshakes.clear();
        ephemeral = false;
      }
      return Promise.resolve();
    },
    // The device lock's slot calls: a UI suite drives the engine through an
    // injected fake (`DeviceLockEngine`), so these only need to be inert —
    // the real store's lock records are covered by `device-lock.test.ts`.
    isEphemeralFor: () => Promise.resolve(ephemeral),
    lockIdOf: () => Promise.resolve(null),
    heldLock: () => Promise.resolve(null),
    holdLock: () => Promise.resolve(null),
    dropLock: () => Promise.resolve(),
    setLockPending: () => Promise.resolve(),
    isLockPending: () => Promise.resolve(false),
    pendingLockPurgesKey: () => Promise.resolve(false),
    custodyOf: () =>
      Promise.resolve({
        seed,
        hasActor: keyOnDevice,
        backupBlob: pendingBlob,
        handshakes: [],
      }),
    commitLock: () => Promise.resolve(false),
    lockedSet: () => Promise.resolve(null),
    commitUnlock: () => Promise.resolve(),
    deleteDeadLockedSet: () => Promise.resolve(),
    lockSlots: () => Promise.resolve([]),
  };
}
