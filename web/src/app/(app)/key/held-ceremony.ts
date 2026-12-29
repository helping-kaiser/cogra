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

import { useApolloClient } from "@apollo/client/react";
import { createContext, useContext } from "react";

import { createKeyCeremony, type KeyCeremony } from "@/lib/identity/key-ceremony";
import { createIdentityStore, identityStore, type IdentityStore, type KeyMaterial } from "@/lib/identity/store";
import type { ActPress } from "@/lib/session/act-surface";
import { useAuthGuard } from "@/lib/session/runtime";

/**
 * The store as one press takes its steps: each refused unless the presser is
 * the account signed in, but for the rest of a keep already begun.
 */
function heldStore(store: IdentityStore, press: ActPress): IdentityStore {
  const held =
    <Args extends unknown[], T>(step: (...args: Args) => Promise<T>) =>
    async (...args: Args): Promise<T> => {
      if (!press.mine()) throw new Error("the account changed before the step was taken");
      return step(...args);
    };
  const own = createIdentityStore({ activeAccountId: () => press.by });
  return {
    ...store,
    actorKey: held(() => store.actorKey()),
    keyMaterial: held(() => store.keyMaterial()),
    saveActor: held((seed: Uint8Array, retainSeed: boolean) => own.saveActor(seed, retainSeed)),
    clearPendingBackupBlob: () => own.clearPendingBackupBlob(),
    clearHandshakes: () => own.clearHandshakes(),
    restoreKeyMaterial: held((material: KeyMaterial) => store.restoreKeyMaterial(material)),
    clearActorSeed: held(() => store.clearActorSeed()),
  };
}

/** Test injection: a scripted ceremony in the engine's place, whoever presses. */
export const ScriptedCeremony = createContext<KeyCeremony | null>(null);

/** The ceremony for one press, every step of it held to the presser. */
export function useHeldCeremony(): (press: ActPress) => KeyCeremony {
  const client = useApolloClient();
  const guard = useAuthGuard();
  const scripted = useContext(ScriptedCeremony);
  return (press) =>
    scripted ??
    createKeyCeremony({
      client,
      guard: { ...guard, run: (send) => press.run(send) },
      store: heldStore(identityStore, press),
    });
}
