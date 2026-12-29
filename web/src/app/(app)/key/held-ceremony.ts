"use client";

// THE CEREMONY AS ONE PRESS HOLDS IT (SignOutConfirm.md:39-43). A press runs
// through many steps, and the custody store resolves the active account at
// each: another tab signing in between two of them would leave one account's
// key in the other's slot, or attach it to the other account. So the engine is
// built over this device's store and guard with one question put before each
// step: does the presser still stand? Where it does not, the step is refused
// and never reaches the store or the server; the engine reads the refusal as
// it reads any step that failed. Where it does, the step runs as it is.
//
// THE QUESTION AND THE STEP SHARE ONE SYNCHRONOUS RUN: the store reads the
// active account before its first `await`, and stays on it, so nothing awaited
// stands between the two.
//
// KEEPING THE KEY IS ONE ACT, asked for once, as its key is written. The old
// key's parked backup and its handshakes then go from that same slot whoever is
// signed in by now: "the act goes on under the account that pressed it"
// (SignOutConfirm.md:39). Refused halfway, the engine would not know of a key
// this device already holds, and would answer the presser's next press as if
// the code had never sealed it. So these three steps take a store pinned to the
// presser, which no change of account can turn to another slot.
//
// ANOTHER TAB OF THE SAME ACCOUNT MAY PUT ITS OWN KEY THERE. That key stands
// (KeyCeremony.md:35): what is parked beside it is no leftover and its seed has
// no backup, so a clear, the seed's wipe after the upload included, is taken
// only while the slot holds the key this press saved. A key seen in that one's
// place is not saved over. Windows stay open: a save rests on the slot as the
// press last read it, so a key put there since is written over; and a check and
// the clear or put-back it allows are two transactions, so a key put there
// between them still loses what is its own.

import { useApolloClient } from "@apollo/client/react";
import { createContext, useContext } from "react";

import type { ActorKey } from "@/lib/crypto/actor-key";
import { toBase64 } from "@/lib/crypto/bytes";
import { createKeyCeremony, type KeyCeremony } from "@/lib/identity/key-ceremony";
import { createIdentityStore, identityStore, type IdentityStore, type KeyMaterial } from "@/lib/identity/store";
import type { ActPress } from "@/lib/session/act-surface";
import { useAuthGuard } from "@/lib/session/runtime";

/** One press's ceremony, and whether another tab's key stands where the key it saved had stood. */
export type HeldCeremony = {
  readonly ceremony: KeyCeremony;
  /**
   * Looks at the slot as the press's answer is in: once the key is attached the
   * engine reads it no more, so what an earlier step saw may be old. An emptied
   * slot is not a replaced key.
   */
  replaced(): Promise<boolean>;
  /** Whether any press over this ceremony has saved its key. */
  kept(): boolean;
};

/**
 * The store as one press takes its steps: each refused unless the presser is
 * the account signed in, but for the rest of a keep already begun.
 */
function heldStore(
  store: IdentityStore,
  press: ActPress,
): { store: IdentityStore } & Pick<HeldCeremony, "replaced" | "kept"> {
  const held =
    <Args extends unknown[], T>(step: (...args: Args) => Promise<T>) =>
    async (...args: Args): Promise<T> => {
      if (!press.mine()) throw new Error("the account changed before the step was taken");
      return step(...args);
    };
  const own = createIdentityStore({ activeAccountId: () => press.by });
  /** The public half of the key this press saved. */
  let saved: string | null = null;
  let replaced = false;
  const publicHalf = (key: ActorKey) => toBase64(key.publicKeyBytes());
  const look = async (from: IdentityStore) => {
    const key = await from.actorKey();
    replaced = saved !== null && key !== null && publicHalf(key) !== saved;
    return key;
  };
  const clearing = (clear: () => Promise<void>) => async () => {
    const key = await look(own);
    if (key === null || publicHalf(key) !== saved) throw new Error("the slot no longer holds the key this press saved");
    await clear();
  };
  return {
    // Under another account nothing is said, so nothing is looked at. A look
    // that fails is taken once more, since the store opens a lost connection
    // again; a slot still unreadable leaves what was last seen.
    replaced: async () => {
      if (press.mine()) await look(own).catch(() => look(own)).catch(() => null);
      return replaced;
    },
    kept: () => saved !== null,
    store: {
      ...store,
      actorKey: held(() => look(store)),
      keyMaterial: held(() => store.keyMaterial()),
      saveActor: held(async (seed: Uint8Array, retainSeed: boolean) => {
        if (replaced) throw new Error("another tab's key stands where this press's stood");
        const key = await own.saveActor(seed, retainSeed);
        saved = publicHalf(key);
        return key;
      }),
      clearPendingBackupBlob: clearing(() => own.clearPendingBackupBlob()),
      clearHandshakes: clearing(() => own.clearHandshakes()),
      restoreKeyMaterial: held((material: KeyMaterial) => store.restoreKeyMaterial(material)),
      // The upload before it was signed by the key saved here, on a retry too:
      // one store serves every press over one code. The look awaits, so who is
      // signed in is asked after it.
      clearActorSeed: clearing(held(() => store.clearActorSeed())),
    },
  };
}

/** Test injection: a scripted ceremony in the engine's place, whoever presses. */
export const ScriptedCeremony = createContext<KeyCeremony | null>(null);

/** The ceremony for one press, every step of it held to the presser. */
export function useHeldCeremony(): (press: ActPress) => HeldCeremony {
  const client = useApolloClient();
  const guard = useAuthGuard();
  const scripted = useContext(ScriptedCeremony);
  return (press) => {
    if (scripted !== null) return { ceremony: scripted, replaced: async () => false, kept: () => false };
    const { store, replaced, kept } = heldStore(identityStore, press);
    const ceremony = createKeyCeremony({ client, guard: { ...guard, run: (send) => press.run(send) }, store });
    return { ceremony, replaced, kept };
  };
}
