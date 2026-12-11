"use client";

// A profile change that is still signing after its seal was closed, and what
// became of it — the one place the profile's own head reads its wait from
// (Profile.md:117: "a line under the head reads Signing… in the pending
// marker's quiet register GIVEN a profile or picture change was closed on
// while it signs"; Profile.jsx's `change` chip, `none` / `signing`).
//
// WHY A MODULE STORE. From the press on `Sign the change` the seal reads
// `Close` and closing it never cancels the act (jakob 2026-11-11): the
// signing outlives the screen that started it. So the signing runs HERE, and
// the seal and the profile are only two readers of it. While the seal is open
// it owns the answer — its own fault states, its own landing — and the store
// keeps nothing; once the seal has closed, the head carries the wait and the
// landing's snackbar confirms a change that is taken.
//
// A CLOSED CHANGE THAT DOES NOT GO THROUGH IS A `Didn't sign` ROW, never a
// line on the head (SigningAfterClose.md:43-47; ProfileEditSeal.md:81-83;
// AvatarSeal.md:73-77): "the line under the head goes AND the profile's head
// stands as it was AND the change stands as a row on DidntSign". So at Close
// the change is written down at once as an in-flight entry
// (`markDidntSignInFlight`, seam 650 point 1) — its write ids and prepare-time
// expectation once the prepare answered, else what a fresh signing needs
// (the framed picture's bytes, and the asset once it is up) — and when the
// signing ends the entry goes (taken, or expired to the feed's card) or
// becomes the row. A reload while it signs leaves the entry for the next
// load to ask after once (`didnt-sign-sync.tsx`); nothing re-sends by itself.
// A picture the server refused makes the row `One picture didn't upload.`
// with no Retry (DidntSign.md:37), and that row leaves at the next profile
// change (:39).
//
// One change at a time: a profile is one record, and the seal's commit refuses
// a second press while one signs.
//
// The change is the changing account's: several accounts share a tab
// (auth.md "Multi-account device custody": material bound "to the account it
// belongs to, never to a device-global slot"), so the wait is kept beside the
// account the tab was signed in as at the press, and stands only under that
// account's head — hidden under any other — and its row is written under that
// account alone (SignOutConfirm.md:41). An act whose owner is not the active
// account when it would sign is not run, and ends as the owner's row; an
// answer arriving after a switch settles the owner's row and lays nothing.
// Its landing's snackbar confirms it only to that account.

import { useSyncExternalStore } from "react";

import { expiredWhole, faultReading } from "@/lib/compose/same-signing";
import { sealFaultOf, sealFaultOfResults } from "@/lib/compose/seal-fault";
import {
  listDidntSignRows,
  markDidntSignInFlight,
  removeDidntSignRow,
  type DidntSignMark,
  type DidntSignRetry,
  type DidntSignRow,
  type InFlightDidntSign,
} from "@/lib/didnt-sign/rows";
import { tokenStore } from "@/lib/session/token-store";
import type { Expectation } from "@/lib/signing/intent";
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
   * back at rest under the gate's fault; on a closed one it is the change's
   * row on `Didn't sign`, as any change that did not go through — reading
   * `One picture didn't upload.` with no Retry where the server `refused`
   * the picture (AvatarSeal.md:77).
   */
  | { readonly kind: "dropped"; readonly refused?: boolean };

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

/** What the profile's head reads: the closed change's wait, or nothing. */
export type ProfileChangeState = { readonly kind: "signing" };

/** The landing's confirmation (ProfileEditSeal.md: "the signing is taken"). */
export const PROFILE_SIGNED = "Signed — your profile shows it now, still settling.";

/** The feeder name the profile change's rows carry (`UnstagedPayload.feeder`). */
export const PROFILE_CHANGE_FEEDER = "profileChange";
/** The shape of what its rows keep; a row of another shape has no Retry. */
export const PROFILE_CHANGE_KEPT_VERSION = 1;

/** The framed picture once it is up: what a Retry prepares from, never uploading twice. */
export type KeptAsset = {
  readonly mediaId: string;
  readonly url: string;
  /** The rendition digest the server read for it, hex. */
  readonly digest: string;
  readonly mime: string;
};

/**
 * What a picture change's row keeps while nothing of it is staged on the
 * server (seam 650 point 2): the bytes the crop framed, encoded, and the
 * asset once they went up — in the draft's custody tier, for as long as the
 * row exists and never longer.
 */
export type ProfileChangeKept = {
  /** The profile's own id, the node the payload binds to. */
  readonly profileNode: string | null;
  readonly bytes: ArrayBuffer;
  readonly mime: string;
  /** The upload digest computed over exactly these bytes, hex. */
  readonly uploadDigest: string;
  readonly asset: KeptAsset | null;
};

/** What the change's row names and keeps, handed by its seal at the press. */
export type ProfileChangeRowSeed = {
  /** `didntSign.unsigned.name`: the reader's own name. */
  readonly name: string;
  /** `didntSign.unsigned.mark`: the reader's own circle. */
  readonly mark: DidntSignMark;
  /**
   * The change's content for a fresh signing — the picture's own seal, which
   * prepares only after the press. Absent where the change is staged before
   * its seal opens (the edit's seal).
   */
  readonly kept?: () => Promise<Omit<ProfileChangeKept, "asset">>;
};

/** What a signing tells the store as it goes, so a closed change is written down as it stands. */
export type SigningProgress = {
  /** The picture is up: the row keeps its asset, and a Retry never uploads it again. */
  uploaded(asset: KeptAsset): void;
  /** The prepare answered: called BEFORE the first signature, with the batch's expectation. */
  staged(writeIds: readonly string[], expectation: Expectation): void;
};

/** One signing of a change, and what is known of it for its row. */
type Signing = {
  readonly by: string | null;
  readonly pressedAt: number;
  readonly seed: ProfileChangeRowSeed | undefined;
  closed: boolean;
  asset: KeptAsset | null;
  staged: { readonly writeIds: readonly string[]; readonly expectation: Expectation } | null;
  /** The in-flight entry written at Close; null before Close, or where none could be written. */
  entry: Promise<InFlightDidntSign | null> | null;
  /** The entry's writes, in the order they were asked for. */
  ops: Promise<void>;
};

let state: ProfileChangeState | null = null;
/** The account the tab was signed in as when the change was pressed. */
let owner: string | null = null;
/** The latest signing: the one the head's wait reads. */
let latest: Signing | null = null;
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

/** What the row's Retry signs, as far as the signing has come. */
async function retryOf(signing: Signing): Promise<DidntSignRetry> {
  if (signing.staged !== null) return { kind: "staged", ...signing.staged };
  if (signing.seed?.kept === undefined) return { kind: "none" };
  const kept = await signing.seed.kept();
  return {
    kind: "unstaged",
    payload: {
      feeder: PROFILE_CHANGE_FEEDER,
      version: PROFILE_CHANGE_KEPT_VERSION,
      data: { ...kept, asset: signing.asset } satisfies ProfileChangeKept,
    },
  };
}

/** Queues one write to the signing's entry, in order; nothing before Close. */
function onEntry(signing: Signing, write: (entry: InFlightDidntSign) => Promise<void>): Promise<void> {
  const entry = signing.entry;
  if (entry === null) return signing.ops;
  signing.ops = signing.ops
    .then(async () => {
      const written = await entry;
      if (written !== null) await write(written);
    })
    .catch(() => {});
  return signing.ops;
}

/** Writes the closed change down at once (seam 650 point 1), as far as it has come. */
function writeDown(signing: Signing): void {
  if (signing.entry !== null || signing.by === null || signing.seed === undefined) return;
  const { by, seed } = signing;
  signing.entry = retryOf(signing)
    .then((retry) =>
      markDidntSignInFlight(by, {
        kind: "profileChange",
        name: seed.name,
        mark: seed.mark,
        pressedAt: signing.pressedAt,
        retry,
      }),
    )
    .catch(() => null);
  const written = signing.entry;
  signing.ops = signing.ops.then(() => written).then(() => undefined);
}

/** The refused picture's row leaves at the next profile change (DidntSign.md:39). */
async function dropRefusedPictureRows(account: string): Promise<void> {
  const rows = await listDidntSignRows(account);
  for (const row of rows) {
    if (row.kind === "profileChange" && row.state === "pictureRefused") await removeDidntSignRow(account, row.id);
  }
}

/**
 * Runs one signing of a profile change and answers what it came to. If the
 * seal is closed before the answer, the answer is the head's and the row's
 * instead: a change taken lands with the snackbar and the profile reads
 * itself again; anything else stands as the change's row on `Didn't sign`.
 */
export async function signProfileChange(
  run: (progress: SigningProgress) => Promise<ProfileChangeOutcome>,
  { signed, row }: { signed?: SignedChange; row?: ProfileChangeRowSeed } = {},
): Promise<ProfileChangeOutcome> {
  const by = tokenStore.activeAccountId();
  const signing: Signing = {
    by,
    pressedAt: Date.now(),
    seed: row,
    closed: false,
    asset: null,
    staged: null,
    entry: null,
    ops: Promise.resolve(),
  };
  latest = signing;
  owner = by;
  const mine = ++signings;
  publish({ kind: "signing" });
  if (by !== null) void dropRefusedPictureRows(by).catch(() => {});
  const progress: SigningProgress = {
    uploaded(asset) {
      signing.asset = asset;
      if (signing.staged === null) void onEntry(signing, async (entry) => entry.update(await retryOf(signing)));
    },
    staged(writeIds, expectation) {
      signing.staged = { writeIds: [...writeIds], expectation };
      void onEntry(signing, async (entry) => entry.update(await retryOf(signing)));
    },
  };
  // THE OWNER GUARD, before the signing: an act whose account is no longer
  // the active one is not run — it did not sign, and ends as its owner's
  // row, standing under that account only.
  const outcome =
    tokenStore.activeAccountId() === by
      ? await run(progress).catch((): ProfileChangeOutcome => ({ kind: "offline" }))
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
  if (mine === signings) {
    publish(null);
    if (signing.closed && outcome.kind === "taken") {
      landed += 1;
      if (isOwners()) carrySnackbar(PROFILE_SIGNED);
    }
  }
  // THE CLOSED CHANGE'S ENTRY, whichever change holds the head's slot now:
  // taken or expired, it goes and nothing shows (the expiry is the feed's
  // card, raised above); anything else, it becomes the change's row. A tab
  // closed before this write leaves the entry to the next load's one ask.
  if (signing.closed) {
    if (outcome.kind === "taken" || outcome.kind === "expired") await onEntry(signing, (entry) => entry.taken());
    else if (outcome.kind === "dropped" && outcome.refused === true) {
      await onEntry(signing, (entry) => entry.failed("pictureRefused", { kind: "none" }));
    } else await onEntry(signing, async (entry) => entry.failed("failed", await retryOf(signing)));
  }
  return outcome;
}

/**
 * The seal closed while its change signs: the head takes the wait, and the
 * change is written down at once, so neither a failure nor a reload loses it.
 */
export function closeProfileChangeSeal(): void {
  if (state?.kind !== "signing" || latest === null) return;
  latest.closed = true;
  writeDown(latest);
}

/**
 * A profile change taken from its `Didn't sign` row (DidntSign.md:29): the
 * act wears its ordinary wait where it lands — the profile reads itself
 * again, the change showing — and its writes still relaying are kept for the
 * feed's did-not-land card, as a change taken under its seal is.
 */
export function noteProfileChangeTakenFromRow(account: string, row: DidntSignRow): void {
  if (row.retry.kind === "staged") profileChangeFates.watch(account, row.retry.writeIds);
  if (tokenStore.activeAccountId() !== account) return;
  landed += 1;
  for (const listener of listeners) listener();
}

/**
 * A row's picture change signed afresh and taken: the head wears the new
 * picture from the first frame, as a seal's landing lays it, and its writes
 * still relaying are kept for the feed's did-not-land card.
 */
export function noteProfileChangeSignedAfresh(
  account: string,
  change: { readonly profileNode: string | null; readonly asset: KeptAsset },
  unlanded: readonly string[],
): void {
  if (unlanded.length > 0) profileChangeFates.watch(account, unlanded);
  if (tokenStore.activeAccountId() !== account) return;
  laySignedProfile(
    account,
    { profileId: change.profileNode, fields: { avatar: { id: change.asset.mediaId, url: change.asset.url } } },
    // Signed after every seal's change so far: it wins a tie with the last.
    signings,
  );
}

/** The entry writes of every signing so far, settled — for tests. */
export function profileChangeRowsSettledForTests(): Promise<void> {
  return latest?.ops ?? Promise.resolve();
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
  latest = null;
  landed = 0;
}
