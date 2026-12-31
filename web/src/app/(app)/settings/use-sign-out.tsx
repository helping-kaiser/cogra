"use client";

// THE PERSON'S OWN SIGN-OUT, ONE FOR EVERY SURFACE THAT OFFERS IT: Settings'
// `Sign out` row, and the frozen screen's button, which "runs as Settings'
// Sign out row runs it" (AccountFrozen.md, jakob 2026-12-07, Zk5). It holds
// the act's state, its two dialogs and what a don't-remember sign-out clears;
// the host draws the row or the button and hands over what it knows of the
// switch and the backup.
//
// THE SIGN-OUT UNDER A LEGAL HOLD IS NOT THIS ONE. It clears nothing
// (AccountFrozenHold.md) and shares no code with what clears
// (`app/account-frozen.tsx`).

import { useApolloClient } from "@apollo/client/react";
import { useRouter } from "next/navigation";
import { useCallback, useRef, useState, type ReactNode, type RefObject } from "react";
import { flushSync } from "react-dom";

import { revokeSession } from "@/lib/api/settings-api";
import { composeDraftStore, type ComposeDraftStore } from "@/lib/compose/draft-store";
import { sealedDraftStore, type SealedDraftStore } from "@/lib/compose/sealed-draft";
import { forgetExpiredCards } from "@/lib/didnt-sign/expired-cards";
import { forgetDidntSignRows } from "@/lib/didnt-sign/rows";
import { seenRecord } from "@/lib/history/seen-record";
import { forgetSeen } from "@/lib/history/seen-sync";
import type { DeviceLockEngine } from "@/lib/identity/device-lock";
import { identityStore, type IdentityStore } from "@/lib/identity/store";
import type { KeyOnDevice } from "@/lib/identity/use-key-on-device";
import { forgetProfileChangePresses } from "@/lib/profile/profile-change";
import { profileChangeFates } from "@/lib/profile/profile-change-fate";
import { bestEffort } from "@/lib/report-fault";
import { forgetKeptWords } from "@/lib/report/report-problem";
import { forgetRecents } from "@/lib/search/recents";
import { type ActPress, useActPress, useActSurface } from "@/lib/session/act-surface";
import { useTokenStore } from "@/lib/session/provider";
import { useAuthGuard, useDeviceLock } from "@/lib/session/runtime";
import { securityNotices } from "@/lib/session/security-notices";
import { holdOwnLock } from "@/lib/settings/own-lock";
import { forgetApprovalMarks } from "@/lib/signing/approval-marks";
import { carriedExpectationStore, type CarriedExpectationStore } from "@/lib/signing/carried";
import { forgetConfirmMultiAction } from "@/lib/signing/confirm-multi-action";
import { forgetStanceInputMode } from "@/lib/stance/input-mode";
import { forgetKeptPicks } from "@/lib/stance/kept-picks";
import { useSlowAnswer } from "@/lib/ui2/waiting-commit";

import { type ForgetPresses, forgetWaitEnd, withinForgetWait } from "./forget-presses";
import { useOwnFact } from "./own-facts";
import { signOutPath } from "./settings-logic";
import { SignOutClear } from "./sign-out-clear";
import { SignOutConfirm, type SignOutPress } from "./sign-out-confirm";
import { type LockFault, signOutKeepingLocked } from "./sign-out-locked";

/** The stores a sign-out may clear, each replaced by a test. */
export type SignOutStores = {
  store?: IdentityStore;
  drafts?: Pick<ComposeDraftStore, "clear">;
  seals?: Pick<SealedDraftStore, "forget">;
  carried?: Pick<CarriedExpectationStore, "forget">;
  /** Drops one account's kept picks from this browser (`stance/kept-picks.ts`). */
  forgetKept?: (account: string) => Promise<void>;
  /**
   * Drops one account's `Didn't sign` rows (`didnt-sign/rows.ts`): the
   * don't-remember purge only. `Sign out, keep them locked` never touches
   * them; the lock seals them with the draft (SignOutConfirm.md:19).
   */
  forgetDidntSign?: (account: string) => Promise<void>;
  /** Drops one account's seen record and watermark from this browser. */
  forgetSeenRecord?: (account: string) => Promise<void>;
  deviceLock?: Pick<DeviceLockEngine, "ensureHeld" | "hold" | "discard" | "lock">;
};

/**
 * Close a dialog, THEN hand focus back to the row that raised it. Under an open
 * modal `<dialog>` the page is inert (HTML Standard, `showModal()`: everything
 * outside the blocking modal dialog is inert), so `focus()` on the row while the
 * dialog still stands does nothing; and React removes the dialog rather than
 * calling `close()`, so the platform's own focus restore never runs. `flushSync`
 * commits the close first (react.dev, `flushSync`; "Manipulating the DOM with
 * Refs"), and the row is focusable again by the next line.
 */
export function closeThenFocus(close: () => void, row: RefObject<HTMLElement | null>) {
  flushSync(close);
  row.current?.focus();
}

export type SignOut = {
  /** The press. */
  signOut(): Promise<void>;
  /** A sign-out runs: the press waits, inert. */
  busy: boolean;
  /** It has waited past 200ms: the label reads `Signing out…`. */
  slow: boolean;
  /** Marks a session end the host runs itself (Settings' erase). */
  begin(): void;
  /** Lets such an end go: the device turned to another account under it. */
  stop(): void;
  /** Gives up the opt-in's lock with the opt-in (sign-out-custody §3.3), while the presser is the account. */
  discardLock(press: ActPress): Promise<void>;
  /** Revokes this session, whatever becomes of the request. */
  revokeOwn(press: ActPress): Promise<void>;
  /** The two questions, drawn over the host. */
  dialogs: ReactNode;
  /** The slot's answer the press reads, for a host that shows it too. */
  keyOnDevice: KeyOnDevice;
};

export function useSignOut({
  forget,
  forgetPresses,
  backedUp,
  opener,
  store = identityStore,
  drafts = composeDraftStore,
  seals = sealedDraftStore,
  carried = carriedExpectationStore,
  forgetKept = forgetKeptPicks,
  forgetDidntSign = forgetDidntSignRows,
  forgetSeenRecord = (account: string) => forgetSeen(seenRecord, account),
  deviceLock,
}: SignOutStores & {
  /** The don't-remember switch; null until the account's own answer. */
  forget: boolean | null;
  /** That switch's presses still on their way, where the host has the switch. */
  forgetPresses?: ForgetPresses;
  /** Whether the account's own read says it has a backup; null without a read. */
  backedUp: boolean | null;
  /** What was pressed, where focus returns when a dialog closes. */
  opener: RefObject<HTMLElement | null>;
}): SignOut {
  const client = useApolloClient();
  const guard = useAuthGuard();
  const tokens = useTokenStore();
  const router = useRouter();
  const clientLock = useDeviceLock();
  const lock = deviceLock ?? clientLock;
  /**
   * The SLOT's answer: whether any key is held for this account, not whether
   * it is the attached one (`use-key-on-device.ts`, `useKeyOnDeviceState`).
   */
  const readKey = useCallback(
    () =>
      store.actorKey().then(
        (found): KeyOnDevice => (found === null ? "absent" : "present"),
        (): KeyOnDevice => "unavailable",
      ),
    [store],
  );
  const [slotKey] = useOwnFact(readKey);
  const keyOnDevice = slotKey ?? "resolving";

  const [signingOut, setSigningOut] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  /** Sign out and clear this browser? (SignOutClear.md): up while a backed key's sign-out asks. */
  const [clearOpen, setClearOpen] = useState(false);
  /** Why the dialog's last `Sign out, keep them locked` left the reader here. */
  const [lockFault, setLockFault] = useState<LockFault | null>(null);
  /** The dialog's answer in flight, whose word turns to `Signing out…` past 200ms. */
  const [signOutPressed, setSignOutPressed] = useState<SignOutPress | null>(null);
  const signOutSlow = useSlowAnswer(signingOut);

  // A SIGN-OUT IS ITS PRESSER'S (SignOutConfirm.md:39-43). Another tab may turn
  // the device to another account under it: both questions then close, that
  // account's session, key and draft are never the ones ended or cleared, and
  // what is kept under the presser's own name still goes.
  const flight = useRef<ActPress | null>(null);
  const start = (press: ActPress) => {
    flight.current = press;
    setSigningOut(true);
  };
  const release = () => {
    flight.current = null;
    setSigningOut(false);
    setSignOutPressed(null);
  };
  const pressedRow = useActPress();
  const pressedClear = useActSurface(clearOpen, {
    close: () => {
      release();
      setClearOpen(false);
    },
    focus: () => opener.current?.focus(),
  });
  const pressedConfirm = useActSurface(confirmOpen, {
    close: () => {
      release();
      setLockFault(null);
      setConfirmOpen(false);
    },
    focus: () => opener.current?.focus(),
  });

  /**
   * The opt-in's lock ends with it (sign-out-custody §3.3: discarded when
   * the switch turns off, the slot is erased, or purged). Best effort, and
   * never in the way of what the reader asked for.
   */
  const discardLock = async (press: ActPress) => {
    const account = press.by;
    if (account === null || tokens.activeAccountId() !== account) return;
    // An orphaned server half opens nothing, and dies with the account.
    await bestEffort("sign-out: discarding the device lock", () => lock.discard(account));
  };

  /**
   * The whole custody set of this account on this browser: the key and its
   * material (one IndexedDB transaction, `purgeIfEphemeral`), then the draft.
   * Both run only while no other account is active, and neither ever blocks the
   * exit: a step that fails leaves its line (`bestEffort`) and the next one
   * runs. The kept picks go with the draft (Settings.md:159).
   */
  const purgeCustody = async (press: ActPress) => {
    const accountId = press.by;
    // These stores answer for whichever account is active, so they are never
    // asked under another one.
    const own = (step: () => Promise<unknown>) => async () => {
      if (press.still()) await step();
    };
    // A SLOT STILL LOCKED IS NOT PURGED. A sign-in made while a legal hold kept
    // its lock shut is signed in over a locked set (`device-lock.ts`, `shut`),
    // and the purge would take the set's lock id, the only way back to the key.
    // It stays sealed, as `Sign out, keep them locked` would leave it, until
    // the next sign-in here opens it. A store that cannot answer is not purged.
    await bestEffort("sign-out: purging the key", async () => {
      const locked = accountId !== null && (await store.lockedSet(accountId)) !== null;
      if (!locked && press.still()) await store.purgeIfEphemeral();
    });
    await bestEffort("sign-out: clearing the draft", own(() => drafts.clear(accountId)));
    // A post's sealed copy is the draft it was written from, held until the
    // write lands or expires — so it goes with the draft (Settings.md:145).
    await bestEffort("sign-out: dropping the sealed copy", own(() => seals.forget()));
    // A carried write's prepare-time expectation is the draft's tier, and goes
    // with it (signing/carried.ts).
    await bestEffort("sign-out: dropping the carried expectation", own(() => carried.forget()));
    // The picks kept pending are the draft's tier too (`stance/kept-picks.ts`).
    if (accountId !== null) {
      await bestEffort("sign-out: dropping the kept picks", () => forgetKept(accountId));
    }
    // The `Didn't sign` rows are the draft's tier too, and go with the key
    // (DidntSign.md:67; `didnt-sign/rows.ts`).
    if (accountId !== null) {
      await bestEffort("sign-out: dropping the Didn't sign rows", () => forgetDidntSign(accountId));
    }
    // What this account has seen on this browser — the ids and the sync
    // watermark — is dropped with it and no other account's; the server's
    // view log survives and a later sign-in re-seeds from it.
    if (accountId !== null) {
      await bestEffort("sign-out: dropping the seen record", () => forgetSeenRecord(accountId));
    }
    // A pending security notice is a device-local flag, purged with the rest
    // (auth.md "Sign-out"); a remembered account's sign-out keeps it.
    if (accountId !== null) securityNotices.forget(accountId);
    // The profile change's watch is the same device-local tier
    // (`profile/profile-change-fate.ts`).
    if (accountId !== null) profileChangeFates.forget(accountId);
    // So do the did-not-land cards, every family's (`didnt-sign/expired-cards.ts`).
    if (accountId !== null) {
      await bestEffort("sign-out: dropping the did-not-land cards", () => forgetExpiredCards(accountId));
    }
    // So does its newest profile change press (`profile/profile-change.ts`).
    if (accountId !== null) forgetProfileChangePresses(accountId);
    // The report's kept words are this account's, as its draft is, and go
    // with it (`report/report-problem.ts`; seam 504 D2).
    if (accountId !== null) forgetKeptWords(accountId);
    // The stance input is this account's choice kept on this device, and goes
    // with its other device material (`settings/account-preference.ts`;
    // design/backlog.md item 20.10); so does an old value of the retired
    // setting (`signing/confirm-multi-action.ts`).
    if (accountId !== null) {
      forgetStanceInputMode(accountId);
      forgetConfirmMultiAction(accountId);
    }
    // The approval marks name no account, so they go whoever is active, and
    // their start word before them (`signing/approval-marks.ts`).
    forgetApprovalMarks();
  };

  /**
   * This session's own revocation, best effort: an unreachable server never
   * blocks signing out (auth.md "Sign-out"), nor does a request that could not
   * even leave, its refresh having thrown.
   */
  const revokeOwn = async (press: ActPress) => {
    try {
      await press.run(() => revokeSession(client, null));
    } catch {
      // the session ends on this device regardless
    }
  };

  /**
   * Answers whether the presser's dialog is still the one that waits on it.
   * `end` is when its wait for the forget switch's presses is over: a purge
   * waits for them, and for the lock behind each, so that none is taken after
   * the slot is gone.
   */
  const endSession = async (purge: boolean, press: ActPress, end = forgetWaitEnd()): Promise<boolean> => {
    start(press);
    if (purge) {
      await forgetPresses?.close(press.by, end);
      await discardLock(press);
    }
    await revokeOwn(press);
    if (purge) {
      await purgeCustody(press);
      forgetPresses?.open(press.by);
    }
    // THE RECENT SEARCHES GO WITH EVERY SIGN-OUT (Explore.md:31): a shared
    // browser never shows the next reader what this one looked for.
    forgetRecents(press.by);
    const waiting = flight.current === press;
    // Clearing the tokens flips the phase; the (app) gate replaces the
    // location with sign-in.
    if (press.still()) tokens.clear();
    else if (waiting) release();
    return waiting;
  };

  const onSignOut = async () => {
    if (signingOut) return;
    const press = pressedRow();
    if (press === null) return;
    // A tap before the key check answered waits for the answer, the row busy
    // as any slow sign-out (Settings.md:187): "not known yet" must never read
    // as "no key here", or an unbacked key goes without the dialog.
    // The switch waits the same way: not known yet is not "remembered".
    // Each answer is the presser's: the store reads for the account active at
    // the call, so none is asked for, or acted on, under another one.
    // A session that ended meanwhile answers for nobody, so "no key here" is
    // then no answer either: nothing is decided on what was read.
    let key = keyOnDevice;
    let clears = forget ?? false;
    // So does a press of the switch made before its choice was read, whatever
    // the page has read since: it is the reader's last word on it.
    const early = forgetPresses?.early(press.by) ?? null;
    const end = forgetWaitEnd();
    const awaited = forget === null || early !== null || (clears && key === "resolving");
    if (awaited) {
      start(press);
      if (forget === null || early !== null) {
        const choice = async () => {
          const pressed = await early;
          if (pressed !== null) return pressed;
          return press.mine() && (await store.isEphemeral());
        };
        // Past the wait the choice is unknown: the session ends and nothing
        // is cleared.
        clears = await withinForgetWait(choice().catch(() => forget ?? false), false, end);
      }
      if (!press.mine()) {
        release();
        return;
      }
      if (clears && key === "resolving") key = await readKey();
      if (!press.mine()) {
        release();
        return;
      }
    }
    const keyHere = key === "present";
    // A backup is positively known from the account's own read; without the
    // read, an absent retained seed still proves the upload happened
    // (`store.ts`), and anything else is unknown — which asks.
    let backed = backedUp ?? false;
    const asksSeed = backedUp === null && keyHere;
    if (asksSeed) {
      backed = await store.actorSeed().then((seed) => seed === null, () => false);
    }
    if (awaited || asksSeed ? !press.mine() : !press.still()) {
      release();
      return;
    }
    const path = signOutPath({ forget: clears, key, backed });
    if (path === "ask") {
      release();
      setLockFault(null);
      setConfirmOpen(true);
      return;
    }
    // A BACKED KEY ASKS FIRST, every time (SignOutClear.md:3, :5): nothing ends
    // and nothing is cleared before an answer.
    if (path === "clear") {
      release();
      setClearOpen(true);
      return;
    }
    await endSession(path === "purge", press, end);
  };

  /**
   * The dialog's `Sign out, keep them locked` (SignOutConfirm.md:19): the
   * session ends, and the key, the draft and any kept picks stay here sealed
   * until this account signs in here again — `sign-out-locked.ts`. The seen
   * record is never part of a lock and goes, as on the remote path (PR-69).
   * With no lock to seal under, nothing is touched and the reader stays, the
   * dialog up with the fault's line in it (NetworkError.md:67-69) — never
   * on the snackbar.
   */
  const onKeepLocked = async () => {
    if (signingOut) return;
    const press = pressedConfirm();
    const accountId = press?.by ?? null;
    if (press === null || accountId === null) return;
    start(press);
    setSignOutPressed("lock");
    const outcome = await signOutKeepingLocked({
      press,
      lock,
      hold: () => holdOwnLock(press, { lock, client, guard, tokens }),
      revoke: () => revokeSession(client, null),
      clearTokens: () => {
        if (press.still()) tokens.clear();
      },
    });
    const waiting = flight.current === press;
    if (outcome.kind === "lost") {
      // Another account is signed in: the dialog ends as its Close ends, if
      // the change has not closed it already.
      if (!waiting) return;
      release();
      closeThenFocus(() => setConfirmOpen(false), opener);
      return;
    }
    if (outcome.kind === "stayed") {
      if (!waiting) return;
      release();
      if (press.still()) setLockFault(outcome.fault);
      return;
    }
    if (waiting) {
      setConfirmOpen(false);
      // Another account is signed in, unheard yet: its Sign out row is free.
      if (!press.still()) release();
    }
    forgetRecents(accountId);
    // A cache of the server's view log; the sealing is what must not fail.
    await bestEffort("sign-out: dropping the seen record", () => forgetSeenRecord(accountId));
  };

  const dialogs = (
    <>
      {clearOpen && (
        <SignOutClear
          pressed={signingOut}
          slow={signOutSlow}
          // SignOutClear.md:15: the session ends and the key, the draft, any
          // kept picks, the DidntSign rows, the did-not-land cards and the seen
          // list's copy are cleared, whatever the server answers — the purge
          // path (`purgeCustody`, `forgetExpiredCards` among it); no line, no
          // Retry, no snackbar. The session's end takes the page away.
          onLeave={() => {
            const press = signingOut ? null : pressedClear();
            if (press === null) return;
            void endSession(true, press).then((waiting) => {
              if (waiting) setClearOpen(false);
            });
          }}
          // :19-:23: still signed in, nothing cleared, focus back on Sign out.
          onDismiss={() => closeThenFocus(() => setClearOpen(false), opener)}
        />
      )}

      {confirmOpen && (
        <SignOutConfirm
          store={store}
          onMakeCode={() => {
            setConfirmOpen(false);
            router.push("/settings/backup");
          }}
          onLock={() => void onKeepLocked()}
          pressed={signOutPressed}
          slow={signOutSlow}
          fault={lockFault}
          onErase={() => {
            // The dialog holds while the erase signs out, its pressed answer
            // reading `Signing out…` past 200ms (SignOutConfirm.md); the
            // session's end takes the page away.
            const press = signingOut ? null : pressedConfirm();
            if (press === null) return;
            setSignOutPressed("erase");
            void endSession(true, press).then((waiting) => {
              if (!waiting) return;
              setConfirmOpen(false);
              setSignOutPressed(null);
            });
          }}
          // :33: closes onto settings, focus back on the Sign out row.
          onDismiss={() => closeThenFocus(() => setConfirmOpen(false), opener)}
        />
      )}

    </>
  );

  return {
    signOut: onSignOut,
    busy: signingOut,
    slow: signOutSlow,
    begin: () => setSigningOut(true),
    stop: release,
    discardLock,
    revokeOwn,
    dialogs,
    keyOnDevice,
  };
}
