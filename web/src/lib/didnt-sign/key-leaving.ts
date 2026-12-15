// THE KEY LEAVING THIS DEVICE, as the `Didn't sign` rows see it (DidntSign.md
// :47, "a row leaves … when its key is erased or cleared from this device";
// jakob 2026-12-15: "the `Didn't sign` rows only that key could open leave
// with it").
//
// `Sign out, keep them locked` on a BACKED key purges the key here instead of
// sealing it (`identity/device-lock.ts` `sealAndCommit`, its `purgeBacked`:
// an actor record without its seed), and the per-write pre-signature
// material goes with it, while the rows are sealed with the draft and stand
// again at the next sign-in. A row's Retry needs that material only for a
// write already pre-signed (write-signer.ts: "handshake material lost"); a
// write still waiting for its pre-signature signs afresh once the key is
// restored. Which is which only the server can say, and only once the
// account is back — so at the sign-out the rows staging a write whose
// material is leaving are MARKED (`noteKeyMaterialLeaving`), and the feed's
// sweep removes a marked row whose write the server holds as pre-signed and
// whose material is not here (`rows.ts` `leftWithItsKey`).
//
// The mark is made before the lock reads the draft, so it is sealed with the
// rows. The purge's rule is read here as the engine reads it; a mark where no
// purge followed removes nothing, because the sweep also asks that the
// material be gone.

import type { IdentityStore } from "@/lib/identity/store";

export type KeyLeavingDeps = {
  /** The account's plaintext custody (`IdentityStore.custodyOf`). */
  custodyOf: IdentityStore["custodyOf"];
  /** Marks the rows staging these writes (`noteKeyMaterialLeaving`). */
  mark: (account: string, writeIds: readonly string[]) => Promise<void>;
};

/** What `Sign out, keep them locked` runs for the rows just before its lock. */
export function keyMaterialLeaving(deps: KeyLeavingDeps): (account: string) => Promise<void> {
  return async (account) => {
    const custody = await deps.custodyOf(account);
    // Backed: the key is here without its seed, the only case the lock purges.
    if (!custody.hasActor || custody.seed !== null || custody.handshakes.length === 0) return;
    await deps.mark(
      account,
      custody.handshakes.map((handshake) => handshake.id),
    );
  };
}
