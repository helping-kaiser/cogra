// The key ceremony (auth.md "Application" step 3; Android mirror:
// KeyCeremony.kt): mint the actor locally, attach only the public
// halves, seal the backup blob on device.
//
// NO KEY EXISTS UNTIL THE CODE IS TYPED BACK OR THE RISK IS ACCEPTED
// (KeyCeremony.md:17). The accepted offer mints and seals in memory only
// (`prepareBackedKey`) and shows the code; the typed-back press keeps the
// key, attaches it and uploads its sealed backup, all at that moment
// (RecoveryCode.md:33). A tab closed while the code shows leaves nothing
// behind — no key for the poll's repair attach to find, no blob — so the
// next open shows what stood before (RecoveryCode.md:41).

import type { ApolloClient } from "@apollo/client";

import { attachActorKey, fetchApplicationStatus } from "@/lib/api/onboarding-api";
import { createKeyBackupChallenge, uploadKeyBackup } from "@/lib/api/auth-api";
import type { Outcome, UserError } from "@/lib/api/outcome";
import type { ActorKey } from "@/lib/crypto/actor-key";
import { fromBase64, randomBytes, toBase64 } from "@/lib/crypto/bytes";
import { addressOf, CryptoUnavailableError, ed25519Available } from "@/lib/crypto/hashing";
import { RecoveryCode, sealKeyBackup, signUpload } from "@/lib/crypto/key-backup";
import type { AuthGuard } from "@/lib/session/guard";
import type { IdentityStore, KeyMaterial } from "./store";

/** The public halves the attach sends — the seed never crosses the wire. */
export type ActorPublicIdentity = {
  publicKeyBase64: string;
  realizationAddress: string;
};

/** A press that did not go through: the server's refusal, or no answer at all. */
type PressFault =
  | { readonly kind: "refused"; readonly errors: readonly UserError[] }
  | { readonly kind: "failed"; readonly cause: unknown };

/** What the typed-back press answers: through, or why not — the screen words it. */
export type CeremonyAnswer =
  | { readonly kind: "backedUp" }
  /** The attach was refused because the application was approved meanwhile (RecoveryCode.md:37). */
  | { readonly kind: "approvedMeanwhile" }
  | PressFault;

/** What the declined offer's attach answers. */
export type DeclineAnswer =
  | { readonly kind: "attached" }
  /** The attach was refused because the application was approved meanwhile (KeyCeremony.md:33). */
  | { readonly kind: "approvedMeanwhile" }
  | PressFault;

/**
 * The key the declined offer minted and kept, seed retained (no blob exists).
 * Its `attach` may repeat: every press attaches THIS key again and never
 * mints another, because an attach whose answer was lost may have landed —
 * and if an approval followed, this key is the only copy of the bound one.
 */
export type DeclinedKey = ActorPublicIdentity & {
  attach(): Promise<DeclineAnswer>;
};

/** A minted key and its sealed backup, in memory only — nothing is written yet. */
export type PreparedKey = {
  /** The code's display form: shown once, never stored. */
  readonly code: string;
  /**
   * The typed-back press: keep the key, attach it, upload its backup. A fault
   * is answered with its cause, and the press may repeat — each step that went
   * through is not taken twice; the challenge is asked and the upload signed
   * afresh on every press (RecoveryCode.md:43-45).
   */
  confirm(): Promise<CeremonyAnswer>;
};

export type KeyCeremony = {
  /**
   * The declined offer (`I accept the risk`): mints and persists a fresh
   * actor, seed retained (no blob exists). Pre-approval this overwrites
   * any earlier unbound key — the attached key is replaceable until
   * approval binds the address. A retry is the returned key's `attach`,
   * never a second call.
   */
  createActorKey(): Promise<DeclinedKey>;
  publicIdentity(): Promise<ActorPublicIdentity | null>;
  /** Attaches the persisted key's public halves to the account. */
  attachActorKey(): Promise<Outcome<true>>;
  /**
   * The accepted offer: probe, mint and seal in memory. Writes nothing;
   * the returned `confirm` does it all at the typed-back press.
   */
  prepareBackedKey(): Promise<PreparedKey>;
};

export function createKeyCeremony(deps: {
  client: ApolloClient;
  guard: AuthGuard;
  store: IdentityStore;
}): KeyCeremony {
  const { client, guard, store } = deps;

  async function identityOf(key: ActorKey): Promise<ActorPublicIdentity> {
    const publicKey = key.publicKeyBytes();
    return { publicKeyBase64: toBase64(publicKey), realizationAddress: await addressOf(publicKey) };
  }

  async function publicIdentity(): Promise<ActorPublicIdentity | null> {
    const key = await store.actorKey();
    return key === null ? null : identityOf(key);
  }

  // Asked before anything is minted, so a browser without Ed25519 is told
  // what is wrong rather than failing somewhere inside the ceremony. The
  // probe runs once per page (hashing.ts).
  async function probe(): Promise<void> {
    if (!(await ed25519Available())) {
      throw new CryptoUnavailableError("this browser cannot hold a CoGra key");
    }
  }

  /** Persists `seed` as the account's actor, seed retained; the old key's leftovers go. */
  async function keep(seed: Uint8Array): Promise<ActorKey> {
    const key = await store.saveActor(seed, true);
    // A blob parked under the superseded key would never upload: its
    // proof verifies against the key the account now has attached.
    await store.clearPendingBackupBlob();
    // Handshake material is orphaned by the same stroke and for the same
    // reason: what is parked was PRE-SIGNED by the key just replaced, and
    // an approval this key made over it would be signed by a key unrelated
    // to the pre-commitment. Only an expiry re-stage recovers those writes.
    await store.clearHandshakes();
    return key;
  }

  /**
   * What an attach that did not answer success left behind, read off ONE
   * status (Android's `KeyCeremony`, PR #794), in this order:
   *
   * - `landed`: the account's attached key IS the new one (`actorPubkey`,
   *   the server's padded STANDARD base64, the form `toBase64` writes). The
   *   attach went through and its answer was lost; if an approval followed,
   *   it bound this key. Checked FIRST: rolling back here would delete the
   *   only copy of the key the account runs on.
   * - `approved`: another key or none is attached and the application was
   *   approved meanwhile (`MEMBER || approvedAt`) — the server's bare
   *   FORBIDDEN. Only now is the new key rolled back.
   * - `unknown`: an unread status, or neither — not proof of anything; the
   *   press keeps its fault line and stays the retry.
   */
  async function attachStanding(newKey: string): Promise<"landed" | "approved" | "unknown"> {
    const status = await guard.run(() => fetchApplicationStatus(client));
    if (status.kind !== "success") return "unknown";
    const { accountState, actorPubkey, application } = status.value;
    if (actorPubkey === newKey) return "landed";
    if (accountState === "MEMBER" || application?.approvedAt != null) return "approved";
    return "unknown";
  }

  /** Whether this account's slot holds the key `publicKeyBase64` names. */
  async function slotHolds(publicKeyBase64: string): Promise<boolean> {
    const key = await store.actorKey();
    return key !== null && toBase64(key.publicKeyBytes()) === publicKeyBase64;
  }

  /**
   * ONE ceremony key from its keep to its attach — the same on both roads,
   * the typed-back press and `I accept the risk`. The seed is minted once,
   * by the caller; every press after the first attaches the SAME key again
   * (an attach whose answer was lost may have landed), and a fault is read
   * by `attachStanding` before anything is put back. Two guards hold the
   * slot against another tab or a switched account (Android's `rollBack`):
   * a key the slot no longer holds is never attached — the account must
   * never be pointed at a key this device cannot sign with — and the slot
   * is put back only while it still holds the new key.
   */
  function keptAttachment(seed: Uint8Array) {
    let kept: ActorKey | null = null;
    // What stood in this account's slot before the keep: the one thing the
    // approved-meanwhile answer puts back. Read once, at the keep.
    let before: KeyMaterial | null = null;
    let attached = false;
    let ended = false;

    async function keepOnce(): Promise<ActorKey> {
      // An ended ceremony put the slot back; keeping again would undo that.
      if (ended) throw new Error("the ceremony ended without its key");
      if (kept === null) {
        before ??= await store.keyMaterial();
        kept = await keep(seed);
      }
      return kept;
    }

    return {
      keep: keepOnce,
      async attach(): Promise<DeclineAnswer> {
        if (ended) return { kind: "approvedMeanwhile" };
        const identity = await identityOf(await keepOnce());
        if (attached) return { kind: "attached" };
        if (!(await slotHolds(identity.publicKeyBase64))) {
          return { kind: "failed", cause: new Error("this account's slot no longer holds the ceremony's key") };
        }
        const outcome = await guard.run(() =>
          attachActorKey(client, identity.publicKeyBase64, identity.realizationAddress),
        );
        if (outcome.kind !== "success") {
          const standing = await attachStanding(identity.publicKeyBase64);
          if (standing === "approved") {
            // The new key was never attached and never will be: it goes,
            // and the slot holds again exactly what stood before the keep —
            // the key, its parked blob and its handshakes, or nothing — so
            // the feed decides key-elsewhere on that.
            if (before !== null && (await slotHolds(identity.publicKeyBase64))) {
              await store.restoreKeyMaterial(before);
            }
            kept = null;
            ended = true;
            return { kind: "approvedMeanwhile" };
          }
          if (standing === "unknown") return outcome;
          // "landed": the attach went through and only its answer was lost —
          // on this press or an earlier one. The account runs on this key
          // now: it stays.
        }
        attached = true;
        return { kind: "attached" };
      },
    };
  }

  return {
    async createActorKey() {
      await probe();
      const attachment = keptAttachment(randomBytes(32));
      const identity = await identityOf(await attachment.keep());
      return {
        ...identity,
        // EVERY FAULT IS AN ANSWER, never a throw: the caller's answer to a
        // fault is the same press again, over this same key.
        async attach() {
          try {
            return await attachment.attach();
          } catch (cause) {
            return { kind: "failed", cause };
          }
        },
      };
    },

    publicIdentity,

    async attachActorKey() {
      const identity = await publicIdentity();
      if (identity === null) throw new Error("no actor key to attach");
      return guard.run(() => attachActorKey(client, identity.publicKeyBase64, identity.realizationAddress));
    },

    async prepareBackedKey() {
      await probe();
      const seed = randomBytes(32);
      const code = RecoveryCode.generate();
      const blob = await sealKeyBackup(seed, code);
      // Kept at the first press, not here: nothing exists before it.
      const attachment = keptAttachment(seed);
      return {
        code: code.display(),
        // EVERY FAULT IS AN ANSWER, never a throw: the caller is the code
        // screen, and its answer to a fault is the retry with the code still
        // shown. A fault after the keep leaves the key kept with its seed and
        // no blob uploaded — never a wipe the reader could not undo.
        async confirm(): Promise<CeremonyAnswer> {
          try {
            const step = await attachment.attach();
            if (step.kind !== "attached") return step;
            // Attached (or landed with its answer lost): its backup goes up.
            const kept = await attachment.keep();
            const challenge = await guard.run(() => createKeyBackupChallenge(client));
            if (challenge.kind !== "success") return challenge;
            const signature = await signUpload(kept, fromBase64(challenge.value), blob);
            const uploaded = await guard.run(() =>
              uploadKeyBackup(client, toBase64(blob), challenge.value, toBase64(signature)),
            );
            if (uploaded.kind !== "success") return uploaded;
          } catch (cause) {
            return { kind: "failed", cause };
          }
          // Landed under a code the reader typed back: custody is the
          // CryptoKey alone from here (web.md "Key custody"). Best-effort — a
          // retained seed is a far smaller harm than an answer the screen
          // never gets.
          try {
            await store.clearActorSeed();
          } catch {
            // Deliberately swallowed — the backup landed.
          }
          return { kind: "backedUp" };
        },
      };
    },
  };
}
