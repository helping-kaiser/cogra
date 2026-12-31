// WHAT AN IMMEDIATE DELETION REMOVES FROM THIS BROWSER (DeleteAccount.md:33,
// :37; auth.md "Sign-out"). An account whose don't-remember switch is on here
// leaves with its copy of the key, the draft, the kept picks, the rows on
// `Didn't sign` and the did-not-land cards; a remembered account's all stay.
//
// It runs AFTER the session's end (`deletion-status.tsx`), which has cleared
// the tokens and sealed what it could. Ended first, no tab writes the
// account's custody behind the removal, and a step that fails leaves what the
// session's end left, never more. The lock those records were sealed under
// went with the account (auth.md "Device lock"), so the sealed copy opens for
// nobody and goes too.
//
// EVERY CALL NAMES ITS ACCOUNT. The active account is one value for every tab
// of the browser, and another tab may have signed another account in by now:
// the custody store used here is pinned to the deleted account's slot.

import { removeDraftCustody } from "@/lib/compose/draft-custody";
import { forgetExpiredCards } from "@/lib/didnt-sign/expired-cards";
import { forgetDidntSignRows } from "@/lib/didnt-sign/rows";
import { createIdentityStore } from "@/lib/identity/store";
import { forgetApprovalMarks } from "@/lib/signing/approval-marks";
import { forgetKeptPicks, refreshKeptPicks } from "@/lib/stance/kept-picks";

/**
 * Reads the switch for `account` and answers the removal, or null where the
 * account is remembered. Called BEFORE the session's end: the store's one
 * adoption of an unnamed record from an earlier build runs with this read,
 * while the account's own key still fills its slot, so a record another
 * account is owed is never drawn into a slot about to be emptied.
 */
export async function removalFor(account: string): Promise<(() => Promise<void>) | null> {
  const custody = createIdentityStore({ activeAccountId: () => account });
  if (!(await custody.isEphemeralFor(account))) return null;
  return async () => {
    // Read again: the switch as it stands at the removal is the one that rules.
    if (!(await custody.isEphemeralFor(account))) return;
    const steps: readonly (() => Promise<void>)[] = [
      // The key first, with everything it signed ahead and its parked backup.
      // The held lock key goes in the same transaction, so no other tab can
      // still seal a copy after it (`commitLock` needs that key).
      () => custody.purgeIfEphemeral(),
      () => custody.deleteDeadLockedSet(account),
      // Picks an earlier build kept outside custody are taken in first, so the
      // next line removes them with the rest.
      () => refreshKeptPicks(account),
      () => removeDraftCustody(indexedDB, account),
      // The same records again through their own modules, which also empty
      // what the open tabs hold of them on screen.
      () => forgetKeptPicks(account),
      () => forgetDidntSignRows(account),
      () => forgetExpiredCards(account),
      // The approval marks name no account: all of them go, their start word first.
      async () => forgetApprovalMarks(),
    ];
    for (const step of steps) {
      try {
        await step();
      } catch {
        // one record that would not go never keeps the others
      }
    }
  };
}
