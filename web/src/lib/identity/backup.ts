// The settings backup surface (auth.md "Key recovery"; Android mirror:
// BackupManager). The two legs differ: enable() re-seals from the
// retained seed in one step, while rekey() first re-proves the current
// code — the fetched blob opens in memory, the seed is re-sealed under
// a fresh code and never persisted.
//
// NOTHING LEAVES THE BROWSER UNTIL THE CODE IS TYPED BACK (RecoveryCode.md:35,
// :41, :43; SettingsBackup.md:33-35). Both legs answer a `PreparedBackup`: the
// code to show and the sealed blob, held in memory only. Its `upload()` is
// what `I've written it down` presses; until then the server's backup (if
// any) and this browser's seed stand exactly as they were, so a closed tab
// loses nothing but the code that was never confirmed. Only a confirmed
// upload wipes.

import type { ApolloClient } from "@apollo/client";

import { createKeyBackupChallenge, fetchKeyBackup, uploadKeyBackup } from "@/lib/api/auth-api";
import { failed, type Outcome, type UserError } from "@/lib/api/outcome";
import { ActorKey } from "@/lib/crypto/actor-key";
import { equalBytes, fromBase64, toBase64 } from "@/lib/crypto/bytes";
import {
  KeyBackupError,
  openKeyBackup,
  RecoveryCode,
  RecoveryCodeLengthError,
  sealKeyBackup,
  signUpload,
} from "@/lib/crypto/key-backup";
import { accountOf } from "@/lib/session/access-expiry";
import type { AuthGuard } from "@/lib/session/guard";
import { tokenStore } from "@/lib/session/token-store";
import { secretsFromSeed, type ExportedSecret } from "./key-export";
import { createIdentityStore, type IdentityStore } from "./store";

/** How opening the stored blob under the current code can fail. */
type OpenFailure =
  | { kind: "malformedCode" }
  | { kind: "wrongCode" }
  | { kind: "noBackup" }
  | { kind: "refused"; errors: readonly UserError[] }
  | { kind: "failed"; cause: unknown };

/** What a press of `I've written it down` answers. */
export type UploadResult =
  | { kind: "uploaded" }
  | { kind: "refused"; errors: readonly UserError[] }
  | { kind: "failed"; cause: unknown };

/** A new code and its sealed blob, in memory only — nothing is written yet. */
export type PreparedBackup = {
  /** The code's display form: shown once, never stored. */
  readonly code: string;
  /**
   * Uploads the sealed blob — called only once the code is typed back, and
   * again after a fault: the same bytes under a fresh challenge. Only an
   * answered success wipes the seed and any parked ceremony blob.
   */
  upload(): Promise<UploadResult>;
};

export type BackupResult = { kind: "prepared"; backup: PreparedBackup } | { kind: "noSeed" } | OpenFailure;

/**
 * A reveal never writes: no upload, no re-seal, and the seed is not
 * re-persisted — it lives in memory for the render alone.
 */
export type RevealResult =
  | { kind: "revealed"; secrets: readonly ExportedSecret[] }
  | { kind: "noSeed" }
  | OpenFailure;

export type BackupManager = {
  /**
   * Enable-late, from the seed retained while no blob exists: a fresh
   * code seals it in memory. The upload, and after it the wipe of the
   * seed and of any stale parked ceremony blob, wait for the typed-back
   * press (`PreparedBackup.upload`).
   */
  enable(): Promise<BackupResult>;
  /**
   * Replace the code when the seed is gone: open the current blob
   * under the entered code, re-seal under a fresh one in memory. The
   * old blob stays the server's until the typed-back press uploads.
   */
  rekey(currentCodeInput: string): Promise<BackupResult>;
  /**
   * Show the secrets from the retained seed — the state where no blob
   * exists yet. Nothing gates it: the seed already sits in this
   * browser's store, so a code prompt would prove nothing and would
   * lock out exactly the person who declined the backup.
   */
  revealRetained(): Promise<RevealResult>;
  /**
   * Show the secrets once the seed is gone: the current code opens the
   * stored blob, the same proof rekey demands, because custody left the
   * browser with a non-extractable key alone (web.md "Key custody").
   */
  revealFromBackup(currentCodeInput: string): Promise<RevealResult>;
};

export function createBackupManager(deps: {
  client: ApolloClient;
  guard: AuthGuard;
  store: IdentityStore;
}): BackupManager {
  const { client, guard, store } = deps;

  /**
   * The account's custody key — the one the server has attached, and so the
   * only one whose signature proves possession. Taken from the store rather
   * than re-derived from whatever seed is in hand: in `rekey` the seed comes
   * out of the SERVER'S blob, and a proof made by that seed's key proves
   * possession of the blob, not of the account.
   */
  async function custodyKey(): Promise<{ kind: "key"; key: ActorKey } | OpenFailure> {
    try {
      const key = await store.actorKey();
      if (key === null) {
        return { kind: "failed", cause: new Error("no actor key on this device") };
      }
      return { kind: "key", key };
    } catch (cause) {
      return { kind: "failed", cause };
    }
  }

  /** Seals `seed` under a fresh code, in memory; the upload waits for the press. */
  async function prepare(seed: Uint8Array): Promise<BackupResult> {
    const code = RecoveryCode.generate();
    const blob = await sealKeyBackup(seed, code);
    const sealedKey = (await ActorKey.fromSeed(seed)).publicKeyBytes();
    return { kind: "prepared", backup: { code: code.display(), upload: () => upload(blob, sealedKey) } };
  }

  /**
   * Sends one of an upload's requests, the guard's replay included, unless the
   * session or the token in hand is another account's by then. Asked once the
   * session is settled, since the refresh that can cost is long enough to
   * change accounts in. Not `guardAs`: that also refuses where nobody is named
   * or no token could be had, and there the server answers, as it always did.
   */
  function sentAs<T>(account: string, send: () => Promise<Outcome<T>>): Promise<Outcome<T>> {
    return guard.run(async () => {
      await guard.prime();
      const token = tokenStore.accessToken();
      const named = [tokenStore.activeAccountId(), token === null ? null : accountOf(token)];
      if (named.some((other) => other !== null && other !== account)) {
        return failed(new Error("the upload is another account's"));
      }
      return send();
    });
  }

  // EVERY FAULT IS AN ANSWER HERE, never a throw: the caller is the code
  // screen, and a throw would leave its press hanging with the code still the
  // only copy. A fault changes nothing local, so the press can simply repeat.
  //
  // THE UPLOAD IS ONE ACCOUNT'S, fixed as it starts: another tab can make a
  // second account active while it is out. The store says whose slot it stands
  // on, and from there on that slot is taken by name; it holding the sealed key
  // is what proves the account.
  async function upload(blob: Uint8Array, sealedKey: Uint8Array): Promise<UploadResult> {
    let own: IdentityStore;
    try {
      const { account } = await store.keyMaterial();
      own = createIdentityStore({ activeAccountId: () => account });
      const key = await own.actorKey();
      if (key === null) return { kind: "failed", cause: new Error("no actor key on this device") };
      // Custody may have moved while the code was on screen (another tab's
      // ceremony or restore): a blob of a key this account no longer holds
      // would be a backup of nothing.
      if (!equalBytes(sealedKey, key.publicKeyBytes())) {
        return { kind: "failed", cause: new Error("this browser's key changed while the code was shown") };
      }
      // The proof of actor possession the server demands: a session alone
      // must not be able to overwrite the blob (auth.md "Key recovery").
      const challenge = await sentAs(account, () => createKeyBackupChallenge(client));
      if (challenge.kind === "refused") return { kind: "refused", errors: challenge.errors };
      if (challenge.kind === "failed") return { kind: "failed", cause: challenge.cause };
      const signature = await signUpload(key, fromBase64(challenge.value), blob);
      const uploaded = await sentAs(account, () =>
        uploadKeyBackup(client, toBase64(blob), challenge.value, toBase64(signature)),
      );
      if (uploaded.kind === "refused") return { kind: "refused", errors: uploaded.errors };
      if (uploaded.kind === "failed") return { kind: "failed", cause: uploaded.cause };
    } catch (cause) {
      return { kind: "failed", cause };
    }
    // The blob sits on the server sealed under a code the reader typed back,
    // so the wipes are best-effort: a retained seed is a far smaller harm than
    // an answer that never reaches the screen (web.md "Key custody").
    try {
      await own.clearPendingBackupBlob();
      await own.clearActorSeed();
    } catch {
      // Deliberately swallowed — the upload landed; nothing the reader could do.
    }
    return { kind: "uploaded" };
  }

  /**
   * The current code, re-proved: parse it, fetch the blob, open it in
   * memory. Both post-wipe paths — replacing the code and revealing the
   * key — start here, and neither re-persists the seed.
   */
  async function openCurrent(
    currentCodeInput: string,
  ): Promise<{ kind: "opened"; seed: Uint8Array } | OpenFailure> {
    let currentCode: RecoveryCode;
    try {
      currentCode = RecoveryCode.fromInput(currentCodeInput);
    } catch (e) {
      // Only a length complaint is a shape complaint; a full-length
      // code that will not decode is a wrong code, which is what the
      // GCM tag would have said anyway.
      if (e instanceof RecoveryCodeLengthError) return { kind: "malformedCode" };
      if (e instanceof KeyBackupError) return { kind: "wrongCode" };
      throw e;
    }

    const fetched = await guard.run(() => fetchKeyBackup(client));
    if (fetched.kind === "refused") return { kind: "refused", errors: fetched.errors };
    if (fetched.kind === "failed") return { kind: "failed", cause: fetched.cause };
    if (fetched.value === null) return { kind: "noBackup" };

    try {
      return { kind: "opened", seed: await openKeyBackup(fromBase64(fetched.value), currentCode) };
    } catch (e) {
      if (e instanceof KeyBackupError) return { kind: "wrongCode" };
      throw e;
    }
  }

  return {
    async enable() {
      let seed: Uint8Array | null;
      try {
        seed = await store.actorSeed();
      } catch (cause) {
        return { kind: "failed", cause };
      }
      if (seed === null) return { kind: "noSeed" };
      const key = await custodyKey();
      if (key.kind !== "key") return key;
      return prepare(seed);
    },

    async rekey(currentCodeInput) {
      const opened = await openCurrent(currentCodeInput);
      if (opened.kind !== "opened") return opened;
      const key = await custodyKey();
      if (key.kind !== "key") return key;
      // LOUDLY, rather than by uploading a blob the account cannot use. The
      // fetched blob is supposed to hold this account's own seed; if it holds
      // another, re-sealing it under a fresh code would hand the reader a code
      // for a key that is not theirs, and the mismatch would only surface much
      // later as writes the backend refuses.
      const blobKey = await ActorKey.fromSeed(opened.seed);
      if (!equalBytes(blobKey.publicKeyBytes(), key.key.publicKeyBytes())) {
        return {
          kind: "failed",
          cause: new Error("the stored backup holds a different key than this device's custody"),
        };
      }
      return prepare(opened.seed);
    },

    async revealRetained() {
      let seed: Uint8Array | null;
      try {
        seed = await store.actorSeed();
      } catch (cause) {
        return { kind: "failed", cause };
      }
      if (seed === null) return { kind: "noSeed" };
      return { kind: "revealed", secrets: secretsFromSeed(seed) };
    },

    async revealFromBackup(currentCodeInput) {
      const opened = await openCurrent(currentCodeInput);
      if (opened.kind !== "opened") return opened;
      return { kind: "revealed", secrets: secretsFromSeed(opened.seed) };
    },
  };
}
