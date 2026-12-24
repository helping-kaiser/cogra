// THE PICK A TARGET'S SIGNING STARTED, kept until it answers done
// (SigningAfterClose.md:27: "WHEN tap Retry on a line of this pattern -> the
// same signing is asked again … AND NEVER anything else is signed";
// PadFailed.md:51, RowSigning.md:23: "the same pick is signed again").
//
// A stance is a SUM of records (api-spec.md "The read-side bundle fold":
// same-author sum-then-clip), and the server stages every `prepareStance` as
// a record of its own (crates/api stance.rs `prepare_stance`: no in-flight
// rule). So a Retry that prepares afresh beside a first attempt the server
// already took — its answer lost on the way back — sums the pick twice and
// prices it twice. The seam remembers each target's attempt here, and its
// next commit toward that target asks it again (`askAgain`, same-signing.ts).
// A walk-back keeps a slot of its OWN beside the target's pick slot: a fresh
// one beside a first is refused as already netted, or staged twice, so its
// Retry asks the first again — but a pick and a walk-back are different
// gestures, and one never retires or "lands on" the other's attempt. Across
// kinds each goes main's road, and the server nets what it holds.
// WHAT A WALK-BACK NETS IS THE STANDING IT WAS PREPARED FOR, so its slot is
// asked again only for that standing: one confirmed over another, or after a
// pick there was taken (`standingMoved`), is settled first and prepared afresh.
//
// Memory only, per target, kept beside the account that pressed (auth.md
// "Multi-account device custody": bound "to the account it belongs to, never
// to a device-global slot"): a reload forgets it and Home's Resume continues
// what was parked. Several accounts share a tab, so an account boundary hands
// nothing over — another account never asks one, and its own finds it again
// when it is back, so its Retry asks the same signing rather than preparing
// afresh beside stagings the server may still hold. A gesture reads and
// settles only its own account's attempts (`of`), whichever account is
// active when it answers.

import { intentOf, type SigningAttempt } from "@/lib/compose/same-signing";
import type { Expectation, ExpectedWrite } from "@/lib/signing/intent";
import type { StancePair } from "./model";
import type { CommitSource, KeptEntry, StanceBundle, StanceTarget } from "./stance-data";

/**
 * The kept picks' seal: one batch across many targets, signed in one pass
 * (KeptPicksSeal.md:65: "the whole batch is asked to sign again"), so it
 * keeps one slot of its own beside the targets'.
 */
export const KEPT_BATCH = "keptBatch";

/**
 * What an attempt is kept under: a target's pick, its walk-back, the kept
 * picks' batch — or a commit's OWN slot beside one of those, taken by a
 * commit that arrived while that slot was still asking (`claim`).
 */
export type Slot =
  | StanceTarget
  | { readonly walkBack: StanceTarget }
  | typeof KEPT_BATCH
  | { readonly alongside: Slot; readonly commit: number };

/**
 * A target's attempt, and what its batch was checked against when it was
 * staged. A pick's and the kept batch's attempts also keep the picks they staged,
 * so a changed gesture that finds one landing lands exactly those. A walk-back's
 * keeps what each of its writes says, so one the server counts can be finished
 * without the rest.
 */
export type StanceAttempt = SigningAttempt & {
  readonly expected: Expectation;
  readonly entries?: readonly KeptEntry[];
  readonly records?: ReadonlyMap<string, ExpectedWrite>;
};

/**
 * AN ATTEMPT IN FLIGHT IS NOT A FAILED ATTEMPT. Only one whose own signing
 * call has returned not done is one a later commit asks again (`answered`);
 * while a commit toward the target is still asking (`asking`), another
 * commit there is an act of its own — the anchor refuses a second act while
 * it signs (PadFailed.md:17, :37, :41), but that guard is per control, and
 * the seam is shared by every surface showing the target.
 *
 * EACH COMMIT'S RETRY ASKS ITS OWN ATTEMPT (SigningAfterClose.md:27). A
 * commit that arrives while the target's slot is asking takes a slot of its
 * own beside it, and its source's next commit there — its Retry — is asked
 * through that slot, never through the first commit's.
 */
export type StanceAttempts = {
  /**
   * The slot a commit toward `primary` from `source` goes through:
   * - the source's own earlier slot there, once its signing has answered
   *   not done — the commit is that attempt's Retry;
   * - else `primary` itself, unless a commit there is still asking — so a
   *   fresh identical Set after a failure is still the target's Retry;
   * - else a slot of the commit's own beside it, when the commit names its
   *   source; without one, null: an act of its own that keeps no memory.
   */
  claim(primary: Slot, source: CommitSource | undefined): Slot | null;
  /** Whether a commit toward the target is signing or asking again right now. */
  asking(slot: Slot): boolean;
  /** The attempt whose signing answered not done, for a Retry to ask again. */
  answered(slot: Slot): StanceAttempt | null;
  /** Holds the target from the commit's first step, before anything is staged. */
  begin(slot: Slot): void;
  /** The asking commit's batch, staged and about to be signed. */
  remember(slot: Slot, attempt: StanceAttempt): void;
  /** The asking commit answered not done: its attempt, if any, waits for a Retry. */
  settle(slot: Slot): void;
  forget(slot: Slot): void;
  /**
   * The opinion toward `target` moved (a pick there was taken), so every
   * walk-back attempted there before, one still asking included, was prepared
   * for a standing that is gone.
   */
  standingMoved(target: StanceTarget): void;
  /** The slot's walk-back was refused: the standing it was confirmed over is not the server's. */
  outdate(slot: Slot): void;
  /** Whether the standing moved since the slot's walk-back was attempted. */
  outdated(slot: Slot): boolean;
};

const targetKey = (target: StanceTarget) => `${target.kind}:${target.id}`;
const keyOf = (slot: Slot): string =>
  slot === KEPT_BATCH
    ? "kept:batch"
    : "alongside" in slot
      ? `commit:${slot.commit}:${keyOf(slot.alongside)}`
      : "walkBack" in slot
        ? `sever:${targetKey(slot.walkBack)}`
        : targetKey(slot);

/** The target's own slot's key, of a key that may name a commit's own slot beside it. */
const slotOf = (key: string): string => key.replace(/^(?:commit:\d+:)+/, "");

/** The gesture a commit toward `target` was prepared from; a changed pick is another signing. */
export function stanceIntent(target: StanceTarget, pick: StancePair): string {
  return intentOf({ target: keyOf(target), pDirected: pick.pDirected, pInterest: pick.pInterest });
}

/** The kept picks' batch: every pick, in order; a changed or dropped pick is another signing. */
export function keptBatchIntent(entries: readonly { target: StanceTarget; pick: StancePair }[]): string {
  return intentOf({
    batch: entries.map(({ target, pick }) => [keyOf(target), pick.pDirected, pick.pInterest]),
  });
}

/**
 * The walk-back of the standing the reader confirmed (SeveranceConfirm.md:7,
 * :17: the dialog states its raw total and its cost). Over another standing it
 * is another signing: a batch prepared for the first one nets what stood THEN.
 * The record count is part of it, since a walk-back that landed and picks after
 * it can bring the very same sums back.
 */
export function severanceIntent(target: StanceTarget, shown: StanceBundle): string {
  return intentOf({
    target: keyOf(target),
    sever: true,
    rawPDirected: shown.rawSum.pDirected,
    rawPInterest: shown.rawSum.pInterest,
    cost: shown.severance.records,
    records: shown.records,
  });
}

/** Every account's attempts in the tab, each account's apart. */
export type AccountStanceAttempts = {
  /** The attempts of `owner` — the account a gesture was pressed as. */
  of(owner: string | null): StanceAttempts;
};

export function createStanceAttempts(): AccountStanceAttempts {
  const accounts = new Map<string | null, StanceAttempts>();
  return {
    of: (owner) => {
      const known = accounts.get(owner);
      if (known !== undefined) return known;
      const fresh = createAccountAttempts();
      accounts.set(owner, fresh);
      return fresh;
    },
  };
}

function createAccountAttempts(): StanceAttempts {
  const attempts = new Map<string, { attempt: StanceAttempt | null; asking: boolean; outdated: boolean }>();
  const held = (slot: Slot) => attempts.get(keyOf(slot));
  /** Each source's last slot per primary; a source gone with its surface takes its entry along. */
  const sources = new WeakMap<CommitSource, Map<string, Slot>>();
  let commits = 0;
  return {
    claim: (primary, source) => {
      const mine = source === undefined ? undefined : sources.get(source);
      const own = mine?.get(keyOf(primary));
      if (own !== undefined && held(own)?.asking === false) return own;
      const slot: Slot | null =
        held(primary)?.asking !== true
          ? primary
          : source === undefined
            ? null
            : { alongside: primary, commit: ++commits };
      if (slot !== null && source !== undefined) {
        const map = mine ?? new Map<string, Slot>();
        map.set(keyOf(primary), slot);
        sources.set(source, map);
      }
      return slot;
    },
    asking: (target) => held(target)?.asking === true,
    answered: (target) => {
      const entry = held(target);
      return entry !== undefined && !entry.asking ? entry.attempt : null;
    },
    begin: (target) => {
      const entry = held(target);
      if (entry !== undefined) entry.asking = true;
      else attempts.set(keyOf(target), { attempt: null, asking: true, outdated: false });
    },
    remember: (target, attempt) => {
      const entry = held(target);
      // Only a commit that holds the slot (`begin`) remembers.
      if (entry !== undefined) entry.attempt = attempt;
    },
    settle: (target) => {
      const entry = held(target);
      if (entry === undefined) return;
      if (entry.attempt === null) attempts.delete(keyOf(target));
      else entry.asking = false;
    },
    forget: (target) => void attempts.delete(keyOf(target)),
    standingMoved: (target) => {
      const walkBack = keyOf({ walkBack: target });
      for (const [key, entry] of attempts) {
        // The target's own walk-back slot, and every one taken beside it.
        if (slotOf(key) === walkBack) entry.outdated = true;
      }
    },
    outdate: (slot) => {
      const entry = held(slot);
      if (entry !== undefined) entry.outdated = true;
    },
    outdated: (slot) => held(slot)?.outdated === true,
  };
}
