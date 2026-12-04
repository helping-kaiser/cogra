"use client";

// Whether the signed-in account's actor key sits in this browser. One read
// per mount — restoring navigates away and back, so staleness self-heals.
//
// A KEY IN THE SLOT IS NOT YET THE ACCOUNT'S KEY (auth.md "Multi-account
// device custody"): `useKeyOnDevice` counts the slot's key only when it IS the
// key the account has attached (`User.actorPubkey`), or none is attached yet —
// `keyUsable`, the one predicate the signer checks before it signs. A slot key
// the account does not run on reads as not here, so the feed's key card, the
// seals and the pads offer the restore rather than a signature that would be
// refused. Android's twin is `IdentityStore.holdsAccountKey` (#794).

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

/**
 * The SLOT's answer — whether any key is held for this account, before it is
 * compared with the attached one. Settings reads it for its sign-out, which
 * decides whether a "don't remember" sign-out may wipe the slot unasked:
 * whether a key the account has not attached may go unasked is design's to
 * rule, so this answer keeps reading the slot alone until it does.
 */
export function useKeyOnDeviceState(store: IdentityStore = identityStore): KeyOnDevice {
  const [state, setState] = useState<KeyOnDevice>("resolving");
  useEffect(() => {
    let live = true;
    void store.actorKey().then(
      (key) => {
        if (live) setState(key === null ? "absent" : "present");
      },
      () => {
        if (live) setState("unavailable");
      },
    );
    return () => {
      live = false;
    };
  }, [store]);
  return state;
}

/**
 * Whether this device can sign for the account: `null` while resolving,
 * `false` once it cannot — no key here, a key here that is not the one the
 * account has attached, or custody that cannot be reached. A device that
 * cannot answer cannot sign either way, and the route the screens offer is the
 * same one: restore the key.
 *
 * An attached key that cannot be read (offline, a status fault) leaves the
 * slot's answer standing: signing re-checks it before anything is signed, and
 * an offline reader is not shown a restore on a guess (jakob's ruling via the
 * orchestrator, 2026-12-04).
 */
export function useKeyOnDevice(store: IdentityStore = identityStore): boolean | null {
  const client = useApolloClient();
  const guard = useAuthGuard();
  const [here, setHere] = useState<boolean | null>(null);
  useEffect(() => {
    let live = true;
    async function read(): Promise<boolean> {
      const key = await store.actorKey();
      if (key === null) return false;
      const slot = toBase64(key.publicKeyBytes());
      const me = await guard.run(() => fetchMe(client)).catch(() => null);
      const attached = me?.kind === "success" ? (me.value.actorPubkey ?? null) : null;
      return keyUsable(slot, attached);
    }
    void read().then(
      (answer) => {
        if (live) setHere(answer);
      },
      () => {
        if (live) setHere(false);
      },
    );
    return () => {
      live = false;
    };
  }, [store, client, guard]);
  return here;
}
