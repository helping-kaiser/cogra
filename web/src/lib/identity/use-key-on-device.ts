"use client";

// Whether the signed-in account's actor key sits in this browser. One read
// per mount — restoring navigates away and back, so staleness self-heals.
//
// A KEY IN THE SLOT IS NOT YET THE ACCOUNT'S KEY (auth.md "Multi-account
// device custody"): the slot's key counts only when it IS the key the account
// has attached (`User.actorPubkey`), or none is attached yet — `keyUsable`,
// the one predicate the signer checks before it signs. A slot key the account
// does not run on reads as "absent", so the feed's key card, the seals and
// the pads offer the restore rather than a signature that would be refused.
// Android's twin is `IdentityStore.holdsAccountKey` (#794).

import { useApolloClient } from "@apollo/client/react";
import { useEffect, useState } from "react";

import { fetchMe } from "@/lib/api/auth-api";
import { toBase64 } from "@/lib/crypto/bytes";
import { identityStore, type IdentityStore } from "@/lib/identity/store";
import { useAuthGuard } from "@/lib/session/runtime";
import { keyUsable } from "@/lib/signing/key-usable";

/**
 * The four answers, because "no key" and "could not ask" are different.
 *
 * Custody lives in IndexedDB, and IndexedDB rejects outright in a browser with
 * storage blocked or partitioned — private browsing, a third-party context, a
 * blocked version upgrade. Left uncaught that rejection is an unhandled
 * promise and a hook stuck at "resolving" for the life of the page, which is
 * the one state a surface cannot render honestly.
 */
export type KeyOnDevice = "resolving" | "present" | "absent" | "unavailable";

export function useKeyOnDeviceState(store: IdentityStore = identityStore): KeyOnDevice {
  const client = useApolloClient();
  const guard = useAuthGuard();
  const [state, setState] = useState<KeyOnDevice>("resolving");
  useEffect(() => {
    let live = true;
    async function read(): Promise<KeyOnDevice> {
      const key = await store.actorKey();
      if (key === null) return "absent";
      const slot = toBase64(key.publicKeyBytes());
      // An attached key that cannot be read leaves the slot's answer
      // standing: signing re-checks it before anything is signed, and an
      // offline reader is not shown a restore on a guess (jakob's ruling via
      // the orchestrator, 2026-12-04).
      const me = await guard.run(() => fetchMe(client)).catch(() => null);
      const attached = me?.kind === "success" ? (me.value.actorPubkey ?? null) : null;
      return keyUsable(slot, attached) ? "present" : "absent";
    }
    void read().then(
      (answer) => {
        if (live) setState(answer);
      },
      () => {
        if (live) setState("unavailable");
      },
    );
    return () => {
      live = false;
    };
  }, [store, client, guard]);
  return state;
}

/**
 * The same read as a two-state answer: `null` while resolving, `false` once
 * this device cannot sign — whether because no key is here, the key here is
 * not the account's, or custody cannot be reached. A device that cannot
 * answer cannot sign either way, and the route the screens offer is the same
 * one: restore the key.
 */
export function useKeyOnDevice(store: IdentityStore = identityStore): boolean | null {
  const state = useKeyOnDeviceState(store);
  return state === "resolving" ? null : state === "present";
}
