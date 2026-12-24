"use client";

// A profile change that is still signing after its seal was closed, and what
// became of it — the one place the profile's own head reads its wait from
// (Profile.md:121: "a line under the head reads Signing… in the pending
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
// line on the head (SigningAfterClose.md:51-55; ProfileEditSeal.md:83-85;
// AvatarSeal.md:75-79): "the line under the head goes AND the profile's head
// stands as it was AND the change stands as a row on DidntSign". So at Close
// the change is written down at once as an in-flight entry
// (`markDidntSignInFlight`, seam 650 point 1) — its write ids and prepare-time
// expectation once the prepare answered, else what a fresh signing needs
// (the framed picture's bytes, and the asset once it is up) — and when the
// signing ends the entry goes (taken, or expired to the feed's card) or
// becomes the row. A reload while it signs leaves the entry for the next
// load to ask after once (`didnt-sign-sync.tsx`); nothing re-sends by itself.
// A picture the server refused makes the row `One picture didn't upload.`
// with no Retry (DidntSign.md:53).
//
// A NEWER CHANGE TAKES THE OLDER ROWS WITH IT (jakob 2026-12-15, "as rec" on
// w-ds3 point 1 option (a); DidntSign.md:55 drew it for the refused picture):
// a profile change row's Retry signs the change it kept, so one standing
// past a newer change would sign the old picture or text over the new one.
// At the press of a change every older profile change of its account leaves —
// rows of every state and Retry, and entries still in flight — and from that
// press on none of them can sign (`profileChangeSuperseded`): a Retry already
// running stops before its prepare and before its signature, an older change
// still signing never becomes a row, and the feed's sweep takes a straggler
// with no card. The press is the moment, not the landing: from the press on
// the newer change is in flight, and an older fresh prepare would supersede
// it on the server (api-spec.md `PrepareProfileUpdateInput`: "one update per
// author is in flight") and then land in its place. The moment is kept in
// this browser's storage, so other tabs and the next load read it at once.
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
  closedOfflineVerdict,
  dropDidntSignEntriesBefore,
  markDidntSignInFlight,
  readFates,
  type DidntSignMark,
  type DidntSignRetry,
  type DidntSignRow,
  type InFlightDidntSign,
  type WriteFate,
} from "@/lib/didnt-sign/rows";
import { reportFault } from "@/lib/report-fault";
import { safeStorage } from "@/lib/safe-storage";
import { tokenStore } from "@/lib/session/token-store";
import type { Expectation } from "@/lib/signing/intent";
import type { WriteResult } from "@/lib/signing/write-signer";
import { carrySnackbar } from "@/lib/ui/carried-snackbar";
import { holdAccount } from "./account-hold";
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
  | {
      readonly kind: "offline";
      /**
       * The approval left, or may have, and got no word back: nothing may say
       * that it did not go (NetworkError.md:11, :13), and the closed change's
       * row reads so (DidntSign.md:61, :65).
       */
      readonly noWordBack?: true;
    }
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
   * the picture (AvatarSeal.md:79).
   */
  | {
      readonly kind: "dropped";
      readonly refused?: boolean;
      /**
       * The server stopped the picture's upload with RATE_LIMITED past the
       * client's bounded re-sends: on a closed seal the row reads `Limit
       * reached for now.` with Retry (AvatarSeal.md:91, SigningAfterClose.md:61).
       */
      readonly limited?: boolean;
    };

/** The approval left, or may have, with no answer that settles it. */
export const NO_WORD_BACK = { kind: "offline", noWordBack: true } as const satisfies ProfileChangeOutcome;

/** The host's own word that an approval left and its answer is not recorded (api-spec.md `approveActs`). */
export const approvalUnknown = (result: WriteResult): boolean =>
  result.kind === "refused" && result.errors.some((error) => error.code === "APPROVAL_OUTCOME_UNKNOWN");

/**
 * What one signing came to, for the seals' states: every write taken is the
 * change taken; a refusal reads by the failure pack (`sealFaultOf`: the write
 * rule, an answered fault of the whole act, else a bug); a device's own
 * refusal of the bytes is not through (seam 355); no answer — a transport failure, a seal still
 * out — is the fault line, and a transport fault the server did answer (an
 * INTERNAL) the not-through one (NetworkError.md:3, :13-19). An approval whose
 * outcome the host does not know is no word back, never the notice whose words
 * are `Nothing was signed` (NetworkError.md:11).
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
  if (results.some(approvalUnknown)) return NO_WORD_BACK;
  const refused = faultReading(results).flatMap((result) => (result.kind === "refused" ? result.errors : []));
  if (refused.length > 0) return refusalOutcomeOf(refused);
  const failed = sealFaultOfResults(results, []);
  return failed.kind === "notThrough" ? failed : { kind: "offline" };
}

/**
 * What the server holds of a signing's writes: every one `taken`; an approval
 * that `mayHaveLeft`; `expired`; `unsent`; or `unread`, where it was not asked
 * as the signing account or did not answer. Only an answer for every write
 * reads `unsent`.
 */
export async function approvalOf(
  writes: readonly string[],
  read: (id: string) => Promise<WriteFate>,
  stillTheirs: () => boolean,
): Promise<"taken" | "mayHaveLeft" | "expired" | "unsent" | "unread"> {
  const fates = await readFates(read, writes);
  if (fates.length > 0 && fates.every((fate) => fate === "taken")) return "taken";
  if (!stillTheirs() || fates.includes("unknown")) return "unread";
  if (fates.includes("unconfirmed") || fates.includes("taken")) return "mayHaveLeft";
  return fates.includes("expired") ? "expired" : "unsent";
}

/**
 * A signing that threw, a fault of this device's own, ended with no answer:
 * its approval may be out, so its writes are asked after as a silent one's are.
 */
export const orUnanswered = (writes: readonly string[], signing: Promise<WriteResult[]>): Promise<WriteResult[]> =>
  signing.catch((cause: unknown) => {
    reportFault("a profile change", cause);
    return writes.map((id): WriteResult => ({ kind: "failed", id, cause }));
  });

/**
 * `outcomeOf`, asked after where the signing itself does not say whether its
 * approval left: `That didn't send.` is for one known never to have left
 * (NetworkError.md:11). `standing`: an earlier press of this same signing got
 * no word back already, so no refusal of this one settles it; nor does one
 * answered after the account changed, which was answered to the other account.
 */
export async function outcomeAskedAfter(
  results: readonly WriteResult[],
  read: (id: string) => Promise<WriteFate>,
  stillTheirs: () => boolean,
  standing: boolean,
): Promise<ProfileChangeOutcome> {
  const outcome = outcomeOf(results);
  if (outcome.kind === "taken" || outcome.kind === "expired" || outcome === NO_WORD_BACK) return outcome;
  const silent = outcome.kind === "offline" && results.some((result) => result.kind === "failed");
  const theirs = outcome.kind === "offline" || stillTheirs();
  if (!standing && !silent && theirs) return outcome;
  const writes = results.map((result) => result.id);
  const held = await approvalOf(writes, read, stillTheirs);
  if (held === "taken") return { kind: "taken", unlanded: writes };
  return held === "mayHaveLeft" || held === "unread" ? NO_WORD_BACK : outcome;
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

/** The feeder name the gated profile edit's rows carry: its fields ride with its picture. */
export const PROFILE_EDIT_FEEDER = "profileEdit";
/** The shape of what the edit's rows keep; a row of another shape has no Retry. */
export const PROFILE_EDIT_KEPT_VERSION = 1;

/** The edit's text fields exactly as its press sent them to the prepare. */
export type ProfileEditFields = {
  readonly displayName: string;
  readonly bio: string | null;
  readonly websiteUrl: string | null;
};

/**
 * What a gated profile edit's row keeps while nothing of it is staged: the
 * picture's framed bytes AND the fields pressed with it, signed together by
 * a Retry or not at all (ProfileEditSeal.md:21; DidntSign.md:33, :51).
 */
export type ProfileEditKept = ProfileChangeKept & { readonly fields: ProfileEditFields };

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
  /**
   * The gated edit's content for a fresh signing: its fields and its picture's
   * framed bytes, or null while the bytes of the attempt it waits on are not
   * held — then the row keeps nothing and has no Retry, never one that would
   * sign the fields alone (ProfileEditSeal.md:21).
   */
  readonly keptEdit?: () => Promise<Omit<ProfileEditKept, "asset"> | null>;
};

/** What a signing tells the store as it goes, so a closed change is written down as it stands. */
export type SigningProgress = {
  /** The picture is up: the row keeps its asset, and a Retry never uploads it again. */
  uploaded(asset: KeptAsset): void;
  /** The prepare answered: called BEFORE the first signature, with the batch's expectation. */
  staged(writeIds: readonly string[], expectation: Expectation): void;
  /** What was staged is let go of, nothing of it able to land: the row asks those writes no more. */
  retired(): void;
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
/**
 * Reads one staged write's fate on the server (`writeFateOf` over
 * `stagedWrite`), registered by the app's `DidntSignSync`, which holds the
 * client. Absent (tests, or before it mounts), a closed change that ends with
 * no answer is a plain row, as it was before the read existed.
 */
let readFate: ((writeId: string) => Promise<WriteFate>) | null = null;

/** Hands the store its fate read; answers the unregister. */
export function registerProfileChangeFateReader(read: (writeId: string) => Promise<WriteFate>): () => void {
  readFate = read;
  return () => {
    if (readFate === read) readFate = null;
  };
}

/**
 * A CLOSED CHANGE THAT ENDED WITH NO ANSWER is asked after once, as the
 * reopen path asks (DidntSign.md:61, jakob 2026-12-11): its staged writes'
 * fates decide whether its approval left with no word back. Nothing is
 * signed or sent; a change never staged was never sent, and is a plain row.
 *
 * ASKED AS THE SIGNING ACCOUNT ALONE: a staged write is read as the active
 * account's (query.rs, `stagedWrite`), so another account's answer says
 * nothing of this change. Then nothing is decided: the row keeps the same
 * signing, and its Retry or its own account's next feed finds the truth.
 *
 * `approvalLeft`: the signing already said its approval got no word back. A
 * lookup that says nothing new leaves that known (DidntSign.md:65).
 */
async function closedOfflineAnswer(
  by: string,
  writeIds: readonly string[] | null,
  approvalLeft: boolean,
): Promise<"taken" | "expired" | "noWordBack" | "failed"> {
  const read = readFate;
  const unasked = approvalLeft ? "noWordBack" : "failed";
  if (writeIds === null || writeIds.length === 0 || read === null) return unasked;
  const account = holdAccount();
  try {
    if (account.owner !== by) return unasked;
    const fates = await readFates(read, writeIds);
    if (!account.still()) return unasked;
    const verdict = closedOfflineVerdict(fates);
    return verdict === "failed" && fates.every((fate) => fate === "unknown" || fate === "taken") ? unasked : verdict;
  } finally {
    account.release();
  }
}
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
  if (signing.seed?.keptEdit !== undefined) {
    const edit = await signing.seed.keptEdit();
    // NO BYTES, NO RETRY: the fields alone are less than was pressed.
    if (edit === null || edit.bytes.byteLength === 0) return { kind: "none" };
    return {
      kind: "unstaged",
      payload: {
        feeder: PROFILE_EDIT_FEEDER,
        version: PROFILE_EDIT_KEPT_VERSION,
        data: { ...edit, asset: signing.asset } satisfies ProfileEditKept,
      },
    };
  }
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

/** Where the account's newest profile change press is kept (the `cogra.` prefix Settings' erase clears). */
const PRESSED_PREFIX = "cogra.profileChangePressed.";

function newestPressOf(account: string): number | null {
  const stored = Number(safeStorage().getItem(`${PRESSED_PREFIX}${account}`) ?? Number.NaN);
  return Number.isFinite(stored) ? stored : null;
}

/**
 * Whether a newer profile change of `account` was pressed after `pressedAt`,
 * in this tab, another, or an earlier load: the older change can no longer
 * sign and its row leaves (jakob 2026-12-15).
 */
export function profileChangeSuperseded(account: string, pressedAt: number): boolean {
  const newest = newestPressOf(account);
  return newest !== null && pressedAt < newest;
}

/**
 * A profile change of `account` pressed at `at` (or signed from its row and
 * taken): every older one is superseded from now on, and its rows and
 * in-flight entries leave.
 */
function supersedeOlder(account: string, at: number): Promise<void> {
  const newest = newestPressOf(account);
  if (newest === null || newest < at) safeStorage().setItem(`${PRESSED_PREFIX}${account}`, String(at));
  return dropDidntSignEntriesBefore(account, "profileChange", at).catch(() => {});
}

/** Forgets the account's newest press with its other device material. */
export function forgetProfileChangePresses(account: string): void {
  safeStorage().removeItem(`${PRESSED_PREFIX}${account}`);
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
  // EVERY OLDER PROFILE CHANGE OF THE ACCOUNT IS SUPERSEDED AT THIS PRESS
  // (jakob 2026-12-15): marked at once, before anything of this one runs.
  if (by !== null) void supersedeOlder(by, signing.pressedAt);
  const progress: SigningProgress = {
    uploaded(asset) {
      signing.asset = asset;
      if (signing.staged === null) void onEntry(signing, async (entry) => entry.update(await retryOf(signing)));
    },
    staged(writeIds, expectation) {
      signing.staged = { writeIds: [...writeIds], expectation };
      void onEntry(signing, async (entry) => entry.update(await retryOf(signing)));
    },
    retired() {
      signing.staged = null;
      void onEntry(signing, async (entry) => entry.update(await retryOf(signing)));
    },
  };
  // THE OWNER GUARD, before the signing: an act whose account is no longer
  // the active one is not run — it did not sign, and ends as its owner's
  // row, standing under that account only.
  const outcome =
    tokenStore.activeAccountId() === by
      ? await run(progress).catch((cause): ProfileChangeOutcome => {
          reportFault("a profile change", cause);
          return { kind: "offline" };
        })
      : ({ kind: "offline" } as const);
  // A CLOSED CHANGE THAT ENDED WITH NO ANSWER is asked after once before
  // anything below reads it (DidntSign.md:61): taken after all, it lands as
  // a closed change's landing does; expired, it is the feed's card; an
  // approval with no word back is that row; else the plain row. The seal's
  // own answer stays what the signing said (it is closed and reads nothing).
  const asked =
    outcome.kind === "offline" && signing.closed && by !== null
      ? await closedOfflineAnswer(by, signing.staged?.writeIds ?? null, outcome.noWordBack === true)
      : null;
  const answered: ProfileChangeOutcome =
    asked === "taken"
      ? { kind: "taken", unlanded: [...(signing.staged?.writeIds ?? [])] }
      : asked === "expired"
        ? { kind: "expired" }
        : outcome;
  // A change taken is the profile's from now on (ProfileEditSeal.md:45): the
  // head wears what was signed until a read asked after it answers — laid
  // only while the tab is still the signing account's, whichever seal or
  // head is listening, and in the order the changes were signed.
  // TAKEN IS NOT LANDED (ProfileEdit.md:109): the writes still relaying are
  // kept for the signing account, whichever seal or head answers, so the feed
  // can say the change did not land if they expire.
  if (answered.kind === "taken" && answered.unlanded !== undefined && by !== null) {
    profileChangeFates.watch(by, answered.unlanded);
  }
  // AN EXPIRY BEFORE THE SIGNING WAS TAKEN is the feed's card for the signing
  // account, whichever seal or head answers (ProfileEditSeal.md, question 14).
  if (answered.kind === "expired" && by !== null) profileChangeFates.raise(by);
  const worn = typeof signed === "function" ? signed() : signed;
  if (answered.kind === "taken" && worn !== undefined && by !== null && tokenStore.activeAccountId() === by) {
    laySignedProfile(by, worn, mine);
  }
  // A later change was pressed meanwhile — another account's, it may be:
  // the slot is that change's now.
  if (mine === signings) {
    publish(null);
    if (signing.closed && answered.kind === "taken") {
      landed += 1;
      if (isOwners()) carrySnackbar(PROFILE_SIGNED);
    }
  }
  // THE CLOSED CHANGE'S ENTRY, whichever change holds the head's slot now:
  // taken or expired, it goes and nothing shows (the expiry is the feed's
  // card, raised above); anything else, it becomes the change's row. A tab
  // closed before this write leaves the entry to the next load's one ask.
  // TAKEN, the older rows go once more: one written after the press — an
  // older change's runner in another tab — leaves with the rest.
  if (answered.kind === "taken" && by !== null) void supersedeOlder(by, signing.pressedAt);
  if (signing.closed) {
    if (answered.kind === "taken" || answered.kind === "expired") await onEntry(signing, (entry) => entry.taken());
    // A newer change was pressed while this one signed: it never becomes a
    // row, whose Retry would sign it over the newer one.
    else if (by !== null && profileChangeSuperseded(by, signing.pressedAt)) await onEntry(signing, (entry) => entry.taken());
    else if (answered.kind === "dropped" && answered.limited === true) {
      // DidntSign.md:77: the limit, waiting helping, so the row keeps the
      // change's Retry — a fresh signing, nothing of it being staged (:33).
      await onEntry(signing, async (entry) => entry.failed("uploadLimited", await retryOf(signing)));
    } else if (answered.kind === "dropped" && answered.refused === true) {
      await onEntry(signing, (entry) => entry.failed("pictureRefused", { kind: "none" }));
    } else {
      const state = asked === "noWordBack" ? "noWordBack" : "failed";
      await onEntry(signing, async (entry) => entry.failed(state, await retryOf(signing)));
    }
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
 * A profile change taken from its `Didn't sign` row (DidntSign.md:37): the
 * act wears its ordinary wait where it lands — the profile reads itself
 * again, the change showing — and its writes still relaying are kept for the
 * feed's did-not-land card, as a change taken under its seal is.
 */
export function noteProfileChangeTakenFromRow(account: string, row: DidntSignRow): void {
  if (row.retry.kind === "staged") profileChangeFates.watch(account, row.retry.writeIds);
  // The rows of changes pressed before this one leave with its landing.
  void supersedeOlder(account, row.pressedAt);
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

/**
 * A row's gated edit signed afresh and taken: the head wears its fields and
 * its new picture from the first frame, as the edit's seal lays them on its
 * landing, and its writes still relaying are kept for the feed's card.
 */
export function noteProfileEditSignedAfresh(
  account: string,
  change: { readonly profileNode: string | null; readonly fields: ProfileEditFields; readonly asset: KeptAsset },
  unlanded: readonly string[],
): void {
  if (unlanded.length > 0) profileChangeFates.watch(account, unlanded);
  if (tokenStore.activeAccountId() !== account) return;
  laySignedProfile(
    account,
    {
      profileId: change.profileNode,
      fields: { ...change.fields, avatar: { id: change.asset.mediaId, url: change.asset.url } },
    },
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
  readFate = null;
  owner = null;
  latest = null;
  landed = 0;
}
