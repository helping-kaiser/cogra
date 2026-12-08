"use client";

// A profile change that is still signing after its seal was closed, and what
// became of it — the one place the profile's own head reads it from
// (ProfileEditSeal.md: "the reader's own profile stands as it was AND the line
// under its head reads Signing…"; then "That didn't sign." with Retry;
// backlog 165, closed by round 41 (a); Profile.jsx's `change` chip).
//
// WHY A MODULE STORE. From the press on `Sign the change` the seal reads
// `Close` and closing it never cancels the act (jakob 2026-11-11): the
// signing outlives the screen that started it. So the signing runs HERE, and
// the seal and the profile are only two readers of it. While the seal is open
// it owns the answer — its own fault states, its own landing — and the store
// keeps nothing; once the seal has closed, the head carries the wait and the
// failure, and the landing's snackbar confirms a change that is taken.
//
// One change at a time: a profile is one record, and the seal's commit refuses
// a second press while one signs.
//
// The change is the changing account's: several accounts share a tab
// (auth.md "Multi-account device custody": material bound "to the account it
// belongs to, never to a device-global slot"), so the line is kept beside the
// account the tab was signed in as at the press, and stands only under that
// account's head — hidden under any other, never erased by a switch, since
// it "stands until Retry or the next change" (Profile.md:101) — read again
// whenever the active account changes. Its Retry keeps that ORIGINAL owner and
// does nothing while another account is active; an act whose owner is not
// the active account when it would sign is not run, and ends as the owner's
// failed line; an answer arriving after a switch settles the owner's line and
// lays nothing. Its landing's snackbar confirms it only to that account.

import { useSyncExternalStore } from "react";

import { expiredWhole, faultReading } from "@/lib/compose/same-signing";
import { sealFaultOf, sealFaultOfResults } from "@/lib/compose/seal-fault";
import { tokenStore } from "@/lib/session/token-store";
import type { WriteResult } from "@/lib/signing/write-signer";
import { carrySnackbar } from "@/lib/ui/carried-snackbar";
import { profileChangeFates } from "./profile-change-fate";
import { laySignedProfile, type SignedProfileChange } from "./signed-profile";

/** What one signing of a profile change came to. */
export type ProfileChangeOutcome =
  | {
      readonly kind: "taken";
      /**
       * The ids of the writes taken but not yet landed, whose fate the feed
       * asks after (`profile-change-fate.ts`); absent where none is open.
       */
      readonly unlanded?: readonly string[];
    }
  | { readonly kind: "offline" }
  | { readonly kind: "notThrough"; readonly line: string }
  | { readonly kind: "writeRule" }
  | { readonly kind: "bug" }
  /**
   * The staged change expired before its signing was taken
   * (ProfileEditSeal.md, jakob 2026-12-04 question 14): the seal closes and
   * the feed's `Your profile change didn't land` stands — never the bug
   * notice, never the head's failed line.
   */
  | { readonly kind: "expired" }
  /**
   * A press held at the upload gate whose upload then failed: the press drops
   * and nothing is signed (AvatarSeal.md:21). On an open seal the commit is
   * back at rest under the gate's fault; on a closed one it is the head's
   * failed line, as any change that did not go through.
   */
  | { readonly kind: "dropped" };

/**
 * What one signing came to, for the seals' states: every write taken is the
 * change taken; a refusal reads by the failure pack (`sealFaultOf`: the write
 * rule, an answered fault of the whole act, else a bug); a device's own
 * refusal of the bytes is not through (seam 355); no answer — a transport failure, a seal still
 * out — is the fault line, and a transport fault the server did answer (an
 * INTERNAL) the not-through one (NetworkError.md:3, :13-19).
 */
export function outcomeOf(results: readonly WriteResult[]): ProfileChangeOutcome {
  if (results.every((result) => result.kind === "done" || result.kind === "carried")) {
    // A carried write is not taken for signing yet, and a landed one has no
    // fate left open: only a relaying write can still expire.
    const unlanded = results.flatMap((result) =>
      result.kind === "done" && result.state !== "LANDED" ? [result.id] : [],
    );
    return unlanded.length === 0 ? { kind: "taken" } : { kind: "taken", unlanded };
  }
  // EXPIRED IS THE WHOLE CHANGE'S ANSWER only once no write of it is still
  // undecided (`expiredWhole`); beside one that is, it reads as that write.
  if (expiredWhole(results)) return { kind: "expired" };
  const refused = faultReading(results).flatMap((result) => (result.kind === "refused" ? result.errors : []));
  if (refused.length > 0) return refusalOutcomeOf(refused);
  const failed = sealFaultOfResults(results, []);
  return failed.kind === "notThrough" ? failed : { kind: "offline" };
}

/**
 * A refused change, by the failure pack: the write rule, an answered fault of
 * the whole act, else a bug — for a refused signing and a refused prepare alike.
 */
export function refusalOutcomeOf(errors: Parameters<typeof sealFaultOf>[0]): ProfileChangeOutcome {
  const fault = sealFaultOf(errors, []);
  if (fault.kind === "writeRule" || fault.kind === "notThrough") return fault;
  return { kind: "bug" };
}

/**
 * What a taken change sets, for the head to wear — or a reading of it once the
 * run has answered, where the run itself learns it (a picture that went up
 * behind the seal's gate only has its asset once it is up).
 */
export type SignedChange = SignedProfileChange | (() => SignedProfileChange | undefined);

/** What the profile's head reads. */
export type ProfileChangeState =
  | { readonly kind: "signing" }
  | { readonly kind: "failed"; readonly retry: () => void };

/** The landing's confirmation (ProfileEditSeal.md: "the signing is taken"). */
export const PROFILE_SIGNED = "Signed — your profile shows it now, still settling.";

let state: ProfileChangeState | null = null;
/** The account the tab was signed in as when the change was pressed. */
let owner: string | null = null;
let closed = false;
/** Counts changes taken after their seal closed, so the profile reads itself again. */
let landed = 0;
/** Counts signings begun, so only the latest one answers into the slot. */
let signings = 0;
const listeners = new Set<() => void>();

const isOwners = () => tokenStore.activeAccountId() === owner;

function publish(next: ProfileChangeState | null): void {
  state = next;
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  const unsubscribeAccounts = tokenStore.subscribe(listener);
  return () => {
    listeners.delete(listener);
    unsubscribeAccounts();
  };
}

/**
 * Runs one signing of a profile change and answers what it came to. If the
 * seal is closed before the answer, the answer is the head's instead: a
 * change taken lands with the snackbar and the profile reads itself again;
 * anything else stands as `That didn't sign.` with a Retry that asks the
 * same signing again.
 */
export async function signProfileChange(
  run: () => Promise<ProfileChangeOutcome>,
  { fromHead = false, signed }: { fromHead?: boolean; signed?: SignedChange } = {},
): Promise<ProfileChangeOutcome> {
  return signFor(tokenStore.activeAccountId(), run, fromHead, signed);
}

/**
 * The head's Retry of a change `by` pressed: the same change, for that same
 * account, whichever account is active when it runs (the owner guard below).
 */
export function signProfileChangeFor(
  by: string | null,
  run: () => Promise<ProfileChangeOutcome>,
  { signed }: { signed?: SignedChange } = {},
): Promise<ProfileChangeOutcome> {
  return signFor(by, run, true, signed);
}

async function signFor(
  by: string | null,
  run: () => Promise<ProfileChangeOutcome>,
  fromHead: boolean,
  signed: SignedChange | undefined,
): Promise<ProfileChangeOutcome> {
  // A Retry under the head has no seal to answer to.
  closed = fromHead;
  owner = by;
  const mine = ++signings;
  publish({ kind: "signing" });
  // THE OWNER GUARD, before the signing: an act whose account is no longer
  // the active one is not run — it did not sign, and ends as its owner's
  // failed line, standing under that account's head only.
  const outcome =
    tokenStore.activeAccountId() === by
      ? await run().catch((): ProfileChangeOutcome => ({ kind: "offline" }))
      : ({ kind: "offline" } as const);
  // A change taken is the profile's from now on (ProfileEditSeal.md:45): the
  // head wears what was signed until a read asked after it answers — laid
  // only while the tab is still the signing account's, whichever seal or
  // head is listening, and in the order the changes were signed.
  // TAKEN IS NOT LANDED (ProfileEdit.md:101): the writes still relaying are
  // kept for the signing account, whichever seal or head answers, so the feed
  // can say the change did not land if they expire.
  if (outcome.kind === "taken" && outcome.unlanded !== undefined && by !== null) {
    profileChangeFates.watch(by, outcome.unlanded);
  }
  // AN EXPIRY BEFORE THE SIGNING WAS TAKEN is the feed's card for the signing
  // account, whichever seal or head answers (ProfileEditSeal.md, question 14).
  if (outcome.kind === "expired" && by !== null) profileChangeFates.raise(by);
  const worn = typeof signed === "function" ? signed() : signed;
  if (outcome.kind === "taken" && worn !== undefined && by !== null && tokenStore.activeAccountId() === by) {
    laySignedProfile(by, worn, mine);
  }
  // A later change was pressed meanwhile — another account's, it may be:
  // the slot is that change's now.
  if (mine !== signings) return outcome;
  if (!closed) {
    // The seal is still there: its own states say what happened.
    publish(null);
    return outcome;
  }
  if (outcome.kind === "taken") {
    landed += 1;
    publish(null);
    if (isOwners()) carrySnackbar(PROFILE_SIGNED);
  } else if (outcome.kind === "expired") {
    // The line under the head goes and the head stands as it was; the feed's
    // card says it, never a failed line (ProfileEditSeal.md, question 14).
    publish(null);
  } else {
    publish({
      kind: "failed",
      // The same change, for the same account: pressed once another
      // account is active, it does nothing — nothing signed, laid or drawn.
      retry: () => {
        if (tokenStore.activeAccountId() !== by) return;
        void signProfileChangeFor(by, run, { signed });
      },
    });
  }
  return outcome;
}

/** The seal closed while its change signs: the head takes the answer. */
export function closeProfileChangeSeal(): void {
  if (state?.kind === "signing") closed = true;
}

/** The head's line now, outside React; null where nothing stands there. */
export function readProfileChange(): ProfileChangeState | null {
  return isOwners() ? state : null;
}

/** The head's line, null where nothing stands there. */
export function useProfileChange(): ProfileChangeState | null {
  return useSyncExternalStore(subscribe, readProfileChange, () => null);
}

/** Bumps each time a closed seal's change is taken — the profile's cue to read itself again. */
export function useProfileChangesLanded(): number {
  return useSyncExternalStore(subscribe, () => landed, () => 0);
}

export function resetProfileChangeForTests(): void {
  state = null;
  owner = null;
  closed = false;
  landed = 0;
}
