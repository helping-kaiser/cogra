"use client";

// SETTINGS — the whole surface, one scrolling page in the ruled order
// (design/designs/canonical/screens/Settings.jsx; `SettingsBody` in
// `_shared.jsx`; behavior/Settings.md). Theme · Giving an opinion · Writing ·
// Reading · People · Key backup · Sessions · Credentials · About · the
// sign-out group · the delete-account group.
//
// THE DELETION ROW KEYS ON THE SERVER'S `deletionPath` (OS-15), never on
// `application.*`: LOCKED wears the locked look and answers with a snackbar
// (Settings.md:157-159); BY_LINK and IMMEDIATE open the request screen; and a
// confirmed deletion in its grace turns the row into its countdown, opening the
// grace page, drops the footnote and brings the band (SettingsDeleting.md).
//
// No bottom bar (the shell hides it off read surfaces), no leading icons, and
// the header pinned — not the collapsing top the inline forms used to ride.
// Credentials are ROWS, each opening its own task page (`/settings/password`,
// `/settings/handle`, `/settings/email…`), and a subpage that lands hands its
// snackbar back through `?done=`.
//
// Every node wears its registered `settings.*` path (`nodes.json`, the
// `Settings` registration), sessions keyed by position, this device first.

import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useRef, useState, type RefObject } from "react";
import { flushSync } from "react-dom";
import { useApolloClient } from "@apollo/client/react";

import {
  fetchSettingsAccount,
  revokeOtherSessions,
  revokeSession,
  setAlwaysUnveil,
  setDefaultLicense,
  type SessionView,
  type SettingsAccount,
} from "@/lib/api/settings-api";
import { composeDraftStore, type ComposeDraftStore } from "@/lib/compose/draft-store";
import { LOCKED_ROW, settingsRowStatus } from "@/lib/deletion/deletion-copy";
import { useAccountDeletion } from "@/lib/deletion/deletion-status";
import { sealedDraftStore, type SealedDraftStore } from "@/lib/compose/sealed-draft";
import type { DeviceLockEngine } from "@/lib/identity/device-lock";
import { KEY_CEREMONY_FROM_SETTINGS, keyMade, YOUR_KEY_ROUTE } from "@/lib/identity/key-custody-routes";
import { identityStore, type IdentityStore } from "@/lib/identity/store";
import { ReplayIntro } from "@/lib/intro/intro-gate";
import { useHiddenSet } from "@/lib/hidden/provider";
import { seenRecord } from "@/lib/history/seen-record";
import { forgetSeen } from "@/lib/history/seen-sync";
import { forgetRecents } from "@/lib/search/recents";
import { FEED_FILTER_DEFAULT, feedFilterSummary } from "@/lib/feed/feed-filter";
import { useReaderDefault, writeReaderDefault } from "@/lib/feed/reader-default";
import { type KeyOnDevice, useKeyOnDeviceState } from "@/lib/identity/use-key-on-device";
import { useKeptBatch } from "@/lib/stance/kept-batch";
import { forgetKeptPicks, keptOpinions, useKeptPicks } from "@/lib/stance/kept-picks";
import { forgetDidntSignRows, useDidntSignRows } from "@/lib/didnt-sign/rows";
import { forgetExpiredCards } from "@/lib/didnt-sign/expired-cards";
import { keptPicksHref } from "@/lib/stance/kept-picks-route";
import { licenseName, PUBLIC_DOMAIN, type License } from "@/lib/license";
import { CONTACT_ADDRESS, forgetKeptWords } from "@/lib/report/report-problem";
import { useHostSnack } from "@/lib/saved/save-row";
import { useActiveAccountId, useTokenStore } from "@/lib/session/provider";
import { useAuthGuard, useDeviceLock } from "@/lib/session/runtime";
import { securityNotices } from "@/lib/session/security-notices";
import { forgetProfileChangePresses } from "@/lib/profile/profile-change";
import { profileChangeFates } from "@/lib/profile/profile-change-fate";
import { RUNNING_VERSION } from "@/lib/release/running-version";
import { eraseEverything } from "@/lib/settings/erase-everything";
import {
  applyTheme,
  exactValuesPreference,
  themePreference,
  type ThemeChoice,
} from "@/lib/settings/device-preference";
import {
  accountFilterLevel,
  setAccountFilterLevel,
  UNVEIL_LEVEL,
  useAlwaysUnveil,
} from "@/lib/settings/sensitive-content";
import {
  carriedExpectationStore,
  type CarriedExpectationStore,
} from "@/lib/signing/carried";
import { forgetConfirmMultiAction } from "@/lib/signing/confirm-multi-action";
import {
  forgetStanceInputMode,
  useStanceInputMode,
  type StanceInputMode,
} from "@/lib/stance/input-mode";
import { instance, part, type DataNode } from "@/lib/ui/data-node";
import { DIDNT_GO_THROUGH_ROW } from "@/lib/ui/row-line";
import { PageHeader } from "@/lib/ui/page-header";
import { Snackbar } from "@/lib/ui/snackbar";
import { dateline, ladderAge } from "@/lib/ui/timestamp";
import { TransportError } from "@/lib/ui/transport-error";
import { InlineAction } from "@/lib/ui2/inline-action";
import { SegmentedFilter } from "@/lib/ui2/segmented-filter";
import { SettingsGroup, SettingsRow, Switch } from "@/lib/ui2/settings-row";
import { useSlowAnswer } from "@/lib/ui2/waiting-commit";

import { AlwaysShowConfirm } from "./always-show-confirm";
import { EraseConfirm } from "./erase-confirm";
import { SettingsHiddenSheet } from "./settings-hidden-sheet";
import { SettingsLicenseSheet } from "./settings-license-sheet";
import { SettingsReadingSheet } from "./settings-reading-sheet";
import {
  EMAIL_ROUTES,
  emailDestination,
  noticeMessage,
  orderedSessions,
  sessionLabel,
  sessionStatus,
  settingsNoticeOf,
  signOutPath,
} from "./settings-logic";
import { SignOutConfirm, type SignOutPress } from "./sign-out-confirm";
import { SignOutClear } from "./sign-out-clear";
import { type LockFault, signOutKeepingLocked } from "./sign-out-locked";

const NODE: DataNode = { path: "settings" };
const node = (tail: string): DataNode => part(NODE, tail);

/** The registry's spelling of each stance input's row. */
const STANCE_ROWS: readonly { mode: StanceInputMode; key: string; label: string; status: string }[] = [
  // The inverted gesture's hints (copy-voice *Giving an opinion*): a tap opens
  // the input, a held press signs the small positive default
  // (`stance-control.tsx` LONG_PRESS_MS).
  { mode: "pad", key: "pad", label: "The pad", status: "A tap opens it; drift to where it feels right." },
  { mode: "sliders", key: "sliders", label: "Sliders", status: "One slider per side of the opinion." },
  { mode: "entry", key: "typed", label: "Typed values", status: "Type both numbers exactly." },
];

/** The one place the shortcut and its price are said together (copy-voice). */
const STANCE_FOOTNOTE =
  "A tap opens this, everywhere. Press and hold instead, and a small positive one is signed on the spot.";

const THEME_OPTIONS = [
  { value: "light", label: "Light" },
  { value: "dark", label: "Dark" },
  { value: "auto", label: "Auto" },
] as const;

/**
 * The deletion group's footnote — the mailed path's, and the immediate one's
 * without the link (Settings.md:151, :153). Keyed on the path: BY_LINK is the
 * member's words, IMMEDIATE and LOCKED (both applicants) the applicant's.
 */
const DELETE_FOOTNOTE_MEMBER =
  "Nothing is deleted here. The next screen says what goes and what stays, and the deletion is confirmed by a link we email you.";
const DELETE_FOOTNOTE_APPLICANT = "Nothing is deleted here. The next screen says what goes and what stays.";

/**
 * The Clearing data group's footnote, by backup state (Settings.md:139, :141):
 * the key first and the account gone for good, then what else goes, and the
 * seen list's return last — it is a copy of the server's.
 */
const CLEARING_FOOTNOTE_MADE =
  "Your key lives only in this browser. Clear CoGra's data here and the key is erased with it — without your recovery code, your account is gone for good. Your draft, any kept picks and the choices kept on this device go too, and you're signed out. What you've seen comes back when you sign in.";
const CLEARING_FOOTNOTE_NONE =
  "Your key lives only in this browser, and it has no recovery code yet. Clear CoGra's data here and the key is erased with it — your account is gone for good. Your draft, any kept picks and the choices kept on this device go too, and you're signed out. What you've seen comes back when you sign in.";

/** A full load of the sign-in, so nothing this tab held in memory outlives the erase. */
function hardNavigate(url: string) {
  window.location.replace(url);
}

/**
 * Close a dialog, THEN hand focus back to the row that raised it. Under an open
 * modal `<dialog>` the page is inert (HTML Standard, `showModal()`: everything
 * outside the blocking modal dialog is inert), so `focus()` on the row while the
 * dialog still stands does nothing; and React removes the dialog rather than
 * calling `close()`, so the platform's own focus restore never runs. `flushSync`
 * commits the close first (react.dev, `flushSync`; "Manipulating the DOM with
 * Refs"), and the row is focusable again by the next line.
 */
function closeThenFocus(close: () => void, row: RefObject<HTMLElement | null>) {
  flushSync(close);
  row.current?.focus();
}

export function SettingsView({
  store = identityStore,
  drafts = composeDraftStore,
  seals = sealedDraftStore,
  carried = carriedExpectationStore,
  forgetKept = forgetKeptPicks,
  forgetDidntSign = forgetDidntSignRows,
  forgetSeenRecord = (account: string) => forgetSeen(seenRecord, account),
  erase = eraseEverything,
  leave = hardNavigate,
  deviceLock,
}: {
  /** Test injection. */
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
  erase?: () => Promise<void>;
  leave?: (url: string) => void;
  deviceLock?: Pick<DeviceLockEngine, "ensureHeld" | "hold" | "discard" | "lock">;
} = {}) {
  const client = useApolloClient();
  const guard = useAuthGuard();
  const tokens = useTokenStore();
  const clientLock = useDeviceLock();
  const lock = deviceLock ?? clientLock;

  /**
   * The opt-in's lock ends with it (sign-out-custody §3.3: discarded when
   * the switch turns off, the slot is erased, or purged). Best effort, and
   * never in the way of what the reader asked for.
   */
  const discardLock = async () => {
    const account = tokens.activeAccountId();
    if (account === null) return;
    try {
      await lock.discard(account);
    } catch {
      // an orphaned server half opens nothing, and dies with the account
    }
  };
  const router = useRouter();
  const notice = settingsNoticeOf(useSearchParams().get("done"));
  const keyOnDevice = useKeyOnDeviceState(store);
  const keptPicks = useKeptPicks(useActiveAccountId());
  // SETTINGS' KEPT-PICKS ROW IS GONE while a closed seal's batch still signs,
  // or stands as its row on `Didn't sign` (Settings.md:217).
  const keptBatch = useKeptBatch();
  const keptBatchRows = useDidntSignRows(useActiveAccountId());
  const keptBatchElsewhere =
    (keptBatch?.kind === "signing" && keptBatch.closed) ||
    (keptBatchRows ?? []).some((row) => row.kind === "keptBatch");
  const deletionStatus = useAccountDeletion();
  const refreshDeletion = deletionStatus.refresh;

  const [account, setAccount] = useState<SettingsAccount | null>(null);
  const [readFailed, setReadFailed] = useState(false);
  const [forget, setForget] = useState(false);
  // THE PAGE'S ONE SNACKBAR: the page's own confirmations, and the unhide's
  // aftermath with its `Undo` — cleared if the unhide it announced reverts.
  const { snack, notify, dismiss: dismissSnackbar } = useHostSnack();
  const setSnackbar = useCallback(
    (message: string | null) => (message === null ? dismissSnackbar() : notify(message)),
    [dismissSnackbar, notify],
  );
  // HIDDEN ACCOUNTS (SettingsHidden.md): the count, the sheet and its way back.
  const hidden = useHiddenSet();
  const hiddenCount = hidden.count;
  const [hiddenOpen, setHiddenOpen] = useState(false);
  const hiddenRow = useRef<HTMLButtonElement | null>(null);
  const hiddenFailures = hiddenOpen ? [] : [...hidden.failed().values()];
  const hiddenRowFailure = hiddenFailures.find((failure) => failure.kind === "undoUnhide") ?? null;
  const closeHidden = useCallback(() => {
    setHiddenOpen(false);
    queueMicrotask(() => hiddenRow.current?.focus());
  }, []);
  const [revoking, setRevoking] = useState<string | null>(null);
  /** The sessions whose revoke did not go through: each row keeps its line until Retry. */
  const [revokeFailed, setRevokeFailed] = useState<ReadonlySet<string>>(() => new Set());
  const [elsewhereBusy, setElsewhereBusy] = useState(false);
  // Offline, `That didn't go through.` stands last on the row with Retry
  // (Settings.md:113, round 87 lane G), never the snackbar.
  const [elsewhereFailed, setElsewhereFailed] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  /** Sign out and clear this browser? (SignOutClear.md): up while a backed key's sign-out asks. */
  const [clearOpen, setClearOpen] = useState(false);
  /** Why the dialog's last `Sign out, keep them locked` left the reader here. */
  const [lockFault, setLockFault] = useState<LockFault | null>(null);
  /** The dialog's answer in flight, whose word turns to `Signing out…` past 200ms. */
  const [signOutPressed, setSignOutPressed] = useState<SignOutPress | null>(null);
  const [eraseOpen, setEraseOpen] = useState(false);
  const [licenseOpen, setLicenseOpen] = useState(false);
  const [introOpen, setIntroOpen] = useState(false);
  /** A default-license save that did not go through, kept for its Retry. */
  const [licenseFailed, setLicenseFailed] = useState<License | null>(null);

  const [theme, setTheme] = themePreference.use();
  const [exactValues, setExactValues] = exactValuesPreference.use();
  const [stanceMode, setStanceMode] = useStanceInputMode();
  const alwaysUnveil = useAlwaysUnveil();

  const sessionRows = useRef(new Map<string, HTMLElement | null>());
  const signOutRow = useRef<HTMLButtonElement | null>(null);
  const eraseRow = useRef<HTMLButtonElement | null>(null);
  const licenseRow = useRef<HTMLButtonElement | null>(null);
  const unveilRow = useRef<HTMLElement | null>(null);
  // WHAT YOUR FEED SHOWS (SettingsReading.md): the reader's default on this
  // device, the row reading it back in the filter pill's words — against
  // CoGra's own default, so CoGra's reads `Posts`.
  const readingAccount = useActiveAccountId();
  const readerDefault = useReaderDefault(readingAccount);
  const [readingOpen, setReadingOpen] = useState(false);
  const readingRow = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    void guard.run(() => fetchSettingsAccount(client)).then((outcome) => {
      if (outcome.kind === "success") {
        setAccount(outcome.value);
        setReadFailed(false);
        // The account's own answer, so a choice made on another device
        // reads here (Settings.md: it follows the account).
        setAccountFilterLevel(outcome.value.preferences?.contentFilteringSeverityLevel ?? null);
      } else {
        setReadFailed(true);
      }
    });
    void store.isEphemeral().then(setForget, () => setForget(false));
  }, [client, guard, store]);

  // The deletion row reads what stands NOW: a link opened in a mail client
  // on another device confirms without this tab hearing of it.
  useEffect(() => {
    void refreshDeletion();
  }, [refreshDeletion]);

  // The subpage's return snackbar, said once — when the fresh read can name
  // it (adjusted during render, React's "adjusting state when a prop
  // changes") — and the `?done=` dropped, so a reload cannot say it again.
  const [noticeSaid, setNoticeSaid] = useState(false);
  if (!noticeSaid && notice !== null && account !== null) {
    setNoticeSaid(true);
    setSnackbar(noticeMessage(notice, account));
  }
  useEffect(() => {
    if (noticeSaid && notice !== null) router.replace("/settings");
  }, [noticeSaid, notice, router]);


  const onTheme = (next: ThemeChoice) => {
    setTheme(next);
    applyTheme(next);
  };

  // ---------------------------------------------------------------- sessions

  const sessions = account === null ? [] : orderedSessions(account.sessions ?? []);

  const markRevokeFailed = (id: string, failed: boolean) =>
    setRevokeFailed((current) => {
      if (current.has(id) === failed) return current;
      const next = new Set(current);
      if (failed) next.add(id);
      else next.delete(id);
      return next;
    });

  const onRevoke = async (session: SessionView, index: number) => {
    if (revoking !== null) return;
    // A Retry asks the same revoke again: its line gives way to Revoke's wait.
    markRevokeFailed(session.id, false);
    setRevoking(session.id);
    const outcome = await guard.run(() => revokeSession(client, session.id));
    setRevoking(null);
    if (outcome.kind !== "success") {
      // No answer and an answered refusal alike: the row stays with its own
      // line and Retry, never the snackbar (Settings.md:111).
      markRevokeFailed(session.id, true);
      return;
    }
    const remaining = sessions.filter((s) => s.id !== session.id);
    setAccount((current) => (current === null ? current : { ...current, sessions: remaining }));
    setSnackbar(`Signed out of ${sessionLabel(session)}.`);
    // Focus moves to the next row, else the previous.
    const next = remaining[index] ?? remaining[index - 1];
    if (next !== undefined) queueMicrotask(() => sessionRows.current.get(next.id)?.focus());
  };

  const onRevokeElsewhere = async () => {
    if (elsewhereBusy) return;
    setElsewhereBusy(true);
    const outcome = await guard.run(() => revokeOtherSessions(client));
    setElsewhereBusy(false);
    if (outcome.kind !== "success") {
      setElsewhereFailed(true);
      return;
    }
    setElsewhereFailed(false);
    setAccount((current) =>
      current === null
        ? current
        : { ...current, sessions: (current.sessions ?? []).filter((s) => s.isCurrent) },
    );
    setSnackbar("Signed out everywhere else.");
  };

  // --------------------------------------------------------- default license

  const currentLicense: License = account?.preferences?.defaultLicense ?? PUBLIC_DOMAIN;

  const saveLicense = async (license: License) => {
    if (account === null) return;
    const before = account;
    // A read-side comfort, saved optimistically (seam 044 K4.1): the row reads
    // the new default at once, and a failure reverts it and says so.
    setAccount({
      ...account,
      preferences: {
        contentFilteringSeverityLevel: account.preferences?.contentFilteringSeverityLevel ?? null,
        defaultLicense: { ...license },
      },
    });
    setLicenseFailed(null);
    const outcome = await guard.run(() => setDefaultLicense(client, license));
    if (outcome.kind !== "success") {
      setAccount(before);
      setLicenseFailed(license);
    }
  };

  // ------------------------------------------------------- sensitive content

  /** Only the latest flip's failure may put the switch back. */
  const unveilSave = useRef(0);
  /** The value whose write did not go through, kept for its Retry; null while none stands. */
  const [unveilFailed, setUnveilFailed] = useState<boolean | null>(null);
  /** Turning the switch on asks first (AlwaysShowConfirm.md); off never does. */
  const [unveilAsking, setUnveilAsking] = useState(false);

  const onUnveil = async (on: boolean) => {
    const before = accountFilterLevel();
    setUnveilFailed(null);
    // Saved optimistically (R8; seam 044 K4.1): the switch flips at once and
    // every veil in this tab answers it.
    setAccountFilterLevel(on ? UNVEIL_LEVEL : null);
    const save = ++unveilSave.current;
    const outcome = await guard.run(() => setAlwaysUnveil(client, on));
    if (save !== unveilSave.current) return;
    if (outcome.kind === "success") {
      setAccountFilterLevel(outcome.value);
      return;
    }
    // No answer and an answered refusal alike: the switch goes back and its
    // row's second line says so with Retry, never the snackbar (Settings.md:57).
    setAccountFilterLevel(before);
    setUnveilFailed(on);
  };

  // ---------------------------------------------------------------- sign out

  /**
   * The whole custody set of this account on this browser: the key and its
   * material (one IndexedDB transaction, `purgeIfEphemeral`), then the draft.
   * Both run while the account is still active, and neither ever blocks the
   * exit. The kept picks go with the draft (Settings.md:159).
   */
  const purgeCustody = async () => {
    // Named before the key goes: the record to drop is this account's, read
    // while it is still the active one.
    const accountId = tokens.activeAccountId();
    try {
      await store.purgeIfEphemeral();
    } catch {
      // sign-out proceeds regardless
    }
    try {
      await drafts.clear();
    } catch {
      // sign-out proceeds regardless
    }
    // A post's sealed copy is the draft it was written from, held until the
    // write lands or expires — so it goes with the draft (Settings.md:145).
    try {
      await seals.forget();
    } catch {
      // sign-out proceeds regardless
    }
    // A carried write's prepare-time expectation is the draft's tier, and goes
    // with it (signing/carried.ts).
    try {
      await carried.forget();
    } catch {
      // sign-out proceeds regardless
    }
    // The picks kept pending are the draft's tier too (`stance/kept-picks.ts`).
    if (accountId !== null) {
      try {
        await forgetKept(accountId);
      } catch {
        // sign-out proceeds regardless
      }
    }
    // The `Didn't sign` rows are the draft's tier too, and go with the key
    // (DidntSign.md:67; `didnt-sign/rows.ts`).
    if (accountId !== null) {
      try {
        await forgetDidntSign(accountId);
      } catch {
        // sign-out proceeds regardless
      }
    }
    // What this account has seen on this browser — the ids and the sync
    // watermark — is dropped with it and no other account's; the server's
    // view log survives and a later sign-in re-seeds from it.
    if (accountId !== null) {
      try {
        await forgetSeenRecord(accountId);
      } catch {
        // sign-out proceeds regardless
      }
    }
    // A pending security notice is a device-local flag, purged with the rest
    // (auth.md "Sign-out"); a remembered account's sign-out keeps it.
    if (accountId !== null) securityNotices.forget(accountId);
    // The profile change's watch is the same device-local tier
    // (`profile/profile-change-fate.ts`).
    if (accountId !== null) profileChangeFates.forget(accountId);
    // So do the did-not-land cards, every family's (`didnt-sign/expired-cards.ts`).
    if (accountId !== null) {
      try {
        await forgetExpiredCards(accountId);
      } catch {
        // sign-out proceeds regardless
      }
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
  };

  const endSession = async (purge: boolean) => {
    setSigningOut(true);
    // Best-effort self-revocation: an unreachable server never blocks signing
    // out (auth.md "Sign-out").
    if (purge) await discardLock();
    await guard.run(() => revokeSession(client, null));
    if (purge) await purgeCustody();
    // THE RECENT SEARCHES GO WITH EVERY SIGN-OUT (Explore.md:31): a shared
    // browser never shows the next reader what this one looked for.
    forgetRecents(tokens.activeAccountId());
    // Clearing the tokens flips the phase; the (app) gate replaces the
    // location with sign-in.
    tokens.clear();
  };

  const onSignOut = async () => {
    if (signingOut) return;
    // A tap before the key check answered waits for the answer, the row busy
    // as any slow sign-out (Settings.md:187): "not known yet" must never read
    // as "no key here", or an unbacked key goes without the dialog.
    let key = keyOnDevice;
    if (forget && key === "resolving") {
      setSigningOut(true);
      key = await store.actorKey().then(
        (found): KeyOnDevice => (found === null ? "absent" : "present"),
        (): KeyOnDevice => "unavailable",
      );
    }
    const keyHere = key === "present";
    // A backup is positively known from the account's own read; without the
    // read, an absent retained seed still proves the upload happened
    // (`store.ts`), and anything else is unknown — which asks.
    let backed = account !== null ? account.keyBackupCreatedAt != null : false;
    if (account === null && keyHere) {
      backed = await store.actorSeed().then((seed) => seed === null, () => false);
    }
    const path = signOutPath({ forget, key, backed });
    if (path === "ask") {
      setSigningOut(false);
      setLockFault(null);
      setConfirmOpen(true);
      return;
    }
    // A BACKED KEY ASKS FIRST, every time (SignOutClear.md:3, :5): nothing ends
    // and nothing is cleared before an answer.
    if (path === "clear") {
      setSigningOut(false);
      setClearOpen(true);
      return;
    }
    await endSession(path === "purge");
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
    const accountId = tokens.activeAccountId();
    if (accountId === null) return;
    setSigningOut(true);
    setSignOutPressed("lock");
    const outcome = await signOutKeepingLocked({
      account: accountId,
      lock,
      revoke: () => guard.run(() => revokeSession(client, null)),
      clearTokens: () => tokens.clear(),
    });
    if (outcome.kind === "stayed") {
      setSigningOut(false);
      setSignOutPressed(null);
      setLockFault(outcome.fault);
      return;
    }
    setConfirmOpen(false);
    forgetRecents(accountId);
    try {
      await forgetSeenRecord(accountId);
    } catch {
      // a cache of the server's view log; the sealing is what must not fail
    }
  };

  const onForget = async () => {
    const next = !forget;
    setForget(next);
    try {
      await store.setEphemeral(next);
    } catch {
      setForget(!next);
      return;
    }
    // The switch flips with no dialog and never waits on the network
    // (Settings.md:119): the lock follows behind, best effort — obtained
    // when on (retried at the next start if it did not arrive), discarded
    // when off (sign-out-custody §3.4).
    const account = tokens.activeAccountId();
    if (account === null) return;
    try {
      if (next) await lock.ensureHeld(account);
      else await lock.discard(account);
    } catch {
      // the next start retries the hold; a stale server half opens nothing
    }
  };

  /**
   * The dialog's erase (EraseConfirm.md:21): this browser's key, draft, kept
   * picks, the choices kept here and the seen list's copy go for good, the
   * session ends, and the sign-in opens with no account offered — no
   * snackbar. The session is revoked first, best effort, while a token still
   * exists to name it.
   */
  const onEraseEverything = async () => {
    setEraseOpen(false);
    setSigningOut(true);
    // The erase gains one step (sign-out-custody §3.5 ERASE): the lock's
    // server half is discarded while a session still exists to name it.
    await discardLock();
    await guard.run(() => revokeSession(client, null));
    try {
      await erase();
    } catch {
      // the session ends regardless
    }
    tokens.clear();
    leave("/login");
  };

  const signOutSlow = useSlowAnswer(signingOut);

  // ---------------------------------------------------------------- the page

  const beforeCeremony = account !== null && !keyMade(account);
  const backupMade = account?.keyBackupCreatedAt != null;
  const keptWaiting = keptOpinions(keptPicks).length;
  const pending = account?.pendingEmailChange ?? null;
  const deletionPath = deletionStatus.standing?.path ?? null;
  const grace = deletionStatus.standing?.deletion ?? null;

  const onDeleteRow = () => {
    if (grace !== null) router.push("/settings/delete/pending");
    else if (deletionPath === "LOCKED") setSnackbar(LOCKED_ROW);
    else if (deletionPath !== null) router.push("/settings/delete");
  };

  return (
    <main className="mx-auto flex min-h-0 w-full max-w-2xl flex-1 flex-col">
      <div className="sticky top-0 z-10 bg-surface">
        <PageHeader
          title="Settings"
          backHref="/profile"
          backLabel="Back to your profile"
          node={node("header")}
          deletionBand={node("deletionBand")}
        />
      </div>
      <div className="flex flex-col gap-6 px-6 pb-8 pt-6">
        {readFailed && account === null && <TransportError testId="settings-read-failed" />}

        <SettingsGroup
          bare
          label="Theme"
          footnote="Auto follows your device's own setting, and the choice stays on this device."
          node={node("theme")}
        >
          <div>
            <SegmentedFilter
              block
              ariaLabel="Theme"
              value={theme}
              options={THEME_OPTIONS}
              onChange={onTheme}
              node={node("theme.picker")}
            />
          </div>
        </SettingsGroup>

        <SettingsGroup label="Giving an opinion" footnote={STANCE_FOOTNOTE} node={node("stance")}>
          {STANCE_ROWS.map((row) => (
            <SettingsRow
              key={row.mode}
              name="settings-stance-input"
              selected={stanceMode === row.mode}
              label={row.label}
              status={row.status}
              onOpen={() => setStanceMode(row.mode)}
              node={node(`stance.${row.key}`)}
            />
          ))}
        </SettingsGroup>

        <SettingsGroup
          label="Writing"
          footnote="A post's license is settled when it is first signed and never changes."
          node={node("writing")}
        >
          {licenseFailed === null ? (
            <SettingsRow
              label="Default license"
              value={account === null ? undefined : licenseName(currentLicense)}
              onOpen={() => setLicenseOpen(true)}
              rowRef={licenseRow}
              node={node("writing.license")}
            />
          ) : (
            <SettingsRow
              label="Default license"
              status="That didn't go through."
              statusTone="error"
              value={licenseName(currentLicense)}
              inert
              trailing={
                <InlineAction onClick={() => void saveLicense(licenseFailed)} testId="settings-license-retry">
                  Retry
                </InlineAction>
              }
              node={node("writing.license")}
            />
          )}
        </SettingsGroup>

        <SettingsGroup
          label="Reading"
          footnote="Every feed starts from what it shows, and a change made inside a feed lasts until you change it back. Both choices stay on this device."
          node={node("reading")}
        >
          {/* THE ROW IS THE TRIGGER (SettingsReading.jsx): it opens the feed's
              own sheet over Settings and reads the saved default back in the
              pill's words. */}
          <SettingsRow
            label="What your feed shows"
            value={feedFilterSummary(readerDefault, FEED_FILTER_DEFAULT)}
            onOpen={readingAccount === null ? undefined : () => setReadingOpen(true)}
            rowRef={readingRow}
            node={node("reading.feed")}
          />
          <SettingsRow
            checked={exactValues === "on"}
            label="Show exact values"
            status="The number pairs behind the faces."
            onOpen={() => setExactValues(exactValues === "on" ? "off" : "on")}
            node={node("reading.exact")}
          />
        </SettingsGroup>

        <SettingsGroup
          label="People"
          footnote="Hiding someone clears your own feed of them. Nothing changes for them, and their profile still opens if you go looking. Your opinions on them still count in your friends' feeds until you walk them back."
          node={node("people")}
        >
          {/* THE COUNT IS THE HIDDEN SET'S (hidden-actors §5.1). With nobody
              hidden the row is inert and reads `None` — a tap that could only
              open an empty sheet is a tap spent on nothing (Settings.md). An
              Undo of an unhide that did not go through after the sheet closed
              is said here, with Retry (SettingsHidden.md:33). */}
          {hiddenRowFailure === null ? (
            <SettingsRow
              label="Hidden accounts"
              value={hiddenCount === 0 ? "None" : String(hiddenCount)}
              inert={hiddenCount === 0}
              onOpen={hiddenCount === 0 ? undefined : () => setHiddenOpen(true)}
              rowRef={hiddenRow}
              node={node("people.hidden")}
            />
          ) : (
            <SettingsRow
              label="Hidden accounts"
              status="That didn't go through."
              statusTone="error"
              value={hiddenCount === 0 ? "None" : String(hiddenCount)}
              inert
              trailing={
                <InlineAction onClick={hiddenRowFailure.retry} testId="settings-hidden-retry">
                  Retry
                </InlineAction>
              }
              rowRef={hiddenRow}
              node={node("people.hidden")}
            />
          )}
        </SettingsGroup>

        {/* THE VEIL IS THE ACCOUNT'S CHOICE, NOT THIS DEVICE'S (#141): its own
            group, because Reading's footnote promises "this device" and this
            does not. One switch, off by default, never a sheet; turning it on
            asks first. */}
        <SettingsGroup label="Sensitive content" node={node("sensitive")}>
          {unveilFailed === null ? (
            // No second line on or off, and no footnote: a setting that follows
            // the account never says so (Settings.md:59-61).
            <SettingsRow
              checked={alwaysUnveil}
              label="Always unveil sensitive content"
              onOpen={() => (alwaysUnveil ? void onUnveil(false) : setUnveilAsking(true))}
              rowRef={unveilRow}
              node={node("sensitive.unveil")}
            />
          ) : (
            // THE WRITE DID NOT GO THROUGH (Settings.jsx `unveil` `failed`): the
            // switch stands back, and the row's one act is the line's Retry,
            // which asks the same write again.
            <SettingsRow
              label="Always unveil sensitive content"
              status={
                <>
                  <span role="alert" className="text-error">
                    {DIDNT_GO_THROUGH_ROW}
                  </span>{" "}
                  <InlineAction size="sm" onClick={() => void onUnveil(unveilFailed)} testId="settings-unveil-retry">
                    Retry
                  </InlineAction>
                </>
              }
              inert
              trailing={<Switch checked={alwaysUnveil} />}
              node={node("sensitive.unveil")}
            />
          )}
        </SettingsGroup>

        <SettingsGroup
          label="Key backup"
          footnote={
            backupMade
              ? "Your key signs everything you publish and lives only in this browser. Your recovery code is the only way back."
              : "Your key signs everything you publish and lives only in this browser. Until you make a recovery code, it can't be brought back."
          }
          node={node("backup")}
        >
          <SettingsRow
            label="Recovery code"
            status={
              account === null
                ? undefined
                : backupMade && !beforeCeremony
                  ? `Last created ${dateline(account.keyBackupCreatedAt as string)}`
                  : "Not made yet"
            }
            onOpen={() => router.push(beforeCeremony ? KEY_CEREMONY_FROM_SETTINGS : "/settings/backup")}
            node={node("backup.recovery")}
          />
          <SettingsRow
            label="Your key"
            status={beforeCeremony ? "Not made yet" : undefined}
            onOpen={() => router.push(beforeCeremony ? KEY_CEREMONY_FROM_SETTINGS : YOUR_KEY_ROUTE)}
            node={node("backup.key")}
          />
          {/* THE KEPT PICKS WAITING FOR THEIR REVIEW, last in the group, only
              while the key is here (Settings.md:87-89): no status line, no
              badge, no colour, and nothing elsewhere reminds of it; gone while
              the closed batch signs or stands as its row (Settings.md:217). */}
          {keyOnDevice === "present" && keptWaiting > 0 && !keptBatchElsewhere && (
            <SettingsRow
              label={`${keptWaiting} kept ${keptWaiting === 1 ? "pick" : "picks"} waiting`}
              onOpen={() => router.push(keptPicksHref("/settings"))}
              node={node("backup.kept")}
            />
          )}
        </SettingsGroup>

        {/* After Key backup, because the loss it warns of is the key's
            (Settings.md:139-145). An unread backup state takes the no-code
            words: the stronger warning is the safe one. The row is quiet like
            Sign out — the weight lives in the dialog it raises. */}
        <SettingsGroup
          label="Clearing data"
          footnote={backupMade ? CLEARING_FOOTNOTE_MADE : CLEARING_FOOTNOTE_NONE}
          node={node("clearing")}
        >
          <SettingsRow
            action
            label="Erase everything from this browser"
            onOpen={() => setEraseOpen(true)}
            rowRef={eraseRow}
            node={node("clearing.erase")}
          />
        </SettingsGroup>

        <SettingsGroup
          label="Sessions"
          footnote="A device you sign out can stay signed in for up to 15 minutes."
          node={node("sessions")}
        >
          {sessions.map((session, index) => (
            <SessionRow
              key={session.id}
              session={session}
              position={index + 1}
              revoking={revoking === session.id}
              failed={revokeFailed.has(session.id)}
              onRevoke={() => void onRevoke(session, index)}
              rowRef={(element) => {
                sessionRows.current.set(session.id, element);
              }}
            />
          ))}
          {elsewhereFailed ? (
            // While the line stands its Retry is the row's one act, as a
            // session's failed Revoke reads (Settings.md:113).
            <SettingsRow
              label="Sign out everywhere else"
              status={DIDNT_GO_THROUGH_ROW}
              statusTone="error"
              inert
              trailing={
                <InlineAction size="sm" busy={elsewhereBusy} onClick={() => void onRevokeElsewhere()} testId="settings-elsewhere-retry">
                  Retry
                </InlineAction>
              }
              node={node("sessions.elsewhere")}
            />
          ) : (
            <SettingsRow
              action
              label="Sign out everywhere else"
              busy={elsewhereBusy}
              onOpen={() => void onRevokeElsewhere()}
              node={node("sessions.elsewhere")}
            />
          )}
        </SettingsGroup>

        <SettingsGroup
          label="Credentials"
          footnote="Changing your password signs out every other device."
          node={node("credentials")}
        >
          <SettingsRow
            label="Password"
            status={
              account?.passwordChangedAt == null
                ? undefined
                : `Changed ${ladderAge(account.passwordChangedAt)}`
            }
            onOpen={() => router.push("/settings/password")}
            node={node("credentials.password")}
          />
          <SettingsRow
            label="Handle"
            value={account === null ? undefined : `@${account.handle}`}
            onOpen={() => router.push("/settings/handle")}
            node={node("credentials.handle")}
          />
          <SettingsRow
            label="Email"
            value={account?.email ?? undefined}
            status={pending !== null ? "Change pending" : undefined}
            onOpen={() => {
              if (account !== null) router.push(EMAIL_ROUTES[emailDestination(account)]);
            }}
            node={node("credentials.email")}
          />
        </SettingsGroup>

        <SettingsGroup label="About" node={node("about")}>
          {/* The intro re-opens at its first card (Settings.md). */}
          <SettingsRow
            label="Watch the intro again"
            onOpen={() => setIntroOpen(true)}
            node={node("about.intro")}
          />
          <SettingsRow
            label="About CoGra"
            onOpen={() => router.push("/about?from=settings")}
            node={node("about.aboutCogra")}
          />
          <SettingsRow
            label="What's new"
            value={RUNNING_VERSION}
            onOpen={() => router.push("/settings/whats-new")}
            node={node("about.whatsNew")}
          />
          <SettingsRow label="Report a problem" onOpen={() => router.push("/settings/report")} node={node("about.report")} />
          <SettingsRow
            label="Contact"
            value={CONTACT_ADDRESS}
            onOpen={() => {
              window.location.href = `mailto:${CONTACT_ADDRESS}`;
            }}
            node={node("about.contact")}
          />
          <SettingsRow
            label="Privacy Policy"
            onOpen={() => router.push("/privacy?from=settings")}
            node={node("about.privacy")}
          />
          <SettingsRow label="Terms" onOpen={() => router.push("/terms?from=settings")} node={node("about.terms")} />
        </SettingsGroup>

        <SettingsGroup ariaLabel="Sign out" node={node("leaving")}>
          <SettingsRow
            checked={forget}
            label="Don't remember this account on this device"
            status="Your key, your draft, any kept picks and what you've seen are cleared from this browser when you sign out."
            onOpen={() => void onForget()}
            node={node("leaving.forget")}
          />
          <SettingsRow
            action
            label={signOutSlow ? "Signing out…" : "Sign out"}
            busy={signingOut}
            onOpen={() => void onSignOut()}
            rowRef={signOutRow}
            node={node("leaving.leave")}
          />
        </SettingsGroup>

        {/* The page's last row, in a group of its own after leaving, drawn
            quiet: a navigating row with a chevron. During a confirmed
            deletion's grace it reads the countdown and the footnote goes —
            the footnote describes a request not yet made
            (SettingsDeleting.md:5-9). */}
        <SettingsGroup
          ariaLabel="Delete account"
          footnote={
            grace !== null
              ? undefined
              : deletionPath === "IMMEDIATE" || deletionPath === "LOCKED"
                ? DELETE_FOOTNOTE_APPLICANT
                : DELETE_FOOTNOTE_MEMBER
          }
          node={node("ending")}
        >
          <SettingsRow
            label="Delete account"
            status={grace === null ? undefined : settingsRowStatus(grace, deletionStatus.now)}
            locked={grace === null && deletionPath === "LOCKED"}
            onOpen={onDeleteRow}
            node={node("ending.delete")}
          />
        </SettingsGroup>
      </div>

      {/* Done saves the default and the row reads it back; every way out
          returns focus to the row (SettingsReading.md). */}
      {readingOpen && readingAccount !== null && (
        <SettingsReadingSheet
          saved={readerDefault}
          node={NODE}
          onDone={(value) => {
            setReadingOpen(false);
            writeReaderDefault(readingAccount, value);
            readingRow.current?.focus();
          }}
          onDiscard={() => {
            setReadingOpen(false);
            readingRow.current?.focus();
          }}
        />
      )}

      {/* The intro over Settings; Skip and Start reading bring Settings back. */}
      {introOpen && <ReplayIntro onLeave={() => setIntroOpen(false)} />}

      {licenseOpen && (
        <SettingsLicenseSheet
          license={currentLicense}
          onDone={(license) => {
            setLicenseOpen(false);
            licenseRow.current?.focus();
            void saveLicense(license);
          }}
          onDiscard={() => {
            setLicenseOpen(false);
            licenseRow.current?.focus();
          }}
        />
      )}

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
            if (signingOut) return;
            void endSession(true).then(() => setClearOpen(false));
          }}
          // :19-:23: still signed in, nothing cleared, focus back on Sign out.
          onDismiss={() => closeThenFocus(() => setClearOpen(false), signOutRow)}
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
            if (signingOut) return;
            setSignOutPressed("erase");
            void endSession(true).then(() => {
              setConfirmOpen(false);
              setSignOutPressed(null);
            });
          }}
          // :33: closes onto settings, focus back on the Sign out row.
          onDismiss={() => closeThenFocus(() => setConfirmOpen(false), signOutRow)}
        />
      )}

      {unveilAsking && (
        <AlwaysShowConfirm
          onTurnOn={() => {
            closeThenFocus(() => setUnveilAsking(false), unveilRow);
            void onUnveil(true);
          }}
          onDismiss={() => closeThenFocus(() => setUnveilAsking(false), unveilRow)}
        />
      )}

      {eraseOpen && (
        <EraseConfirm
          backupMade={backupMade}
          onMakeCode={() => {
            setEraseOpen(false);
            router.push("/settings/backup");
          }}
          onErase={() => void onEraseEverything()}
          onDismiss={() => {
            setEraseOpen(false);
            eraseRow.current?.focus();
          }}
        />
      )}

      <SettingsHiddenSheet open={hiddenOpen} set={hidden} notify={notify} onClose={closeHidden} />
      <Snackbar
        testId="settings-snackbar"
        message={snack?.message ?? null}
        action={snack?.action}
        token={snack?.token}
        onDismiss={dismissSnackbar}
      />
    </main>
  );
}

function SessionRow({
  session,
  position,
  revoking,
  failed,
  onRevoke,
  rowRef,
}: {
  session: SessionView;
  position: number;
  revoking: boolean;
  /** The last revoke did not go through: the line and Retry stand last on the row. */
  failed: boolean;
  onRevoke: () => void;
  rowRef: (element: HTMLElement | null) => void;
}) {
  const slow = useSlowAnswer(revoking);
  const row = instance(NODE, "sessions.session", String(position));
  return (
    <SettingsRow
      label={sessionLabel(session)}
      status={
        failed ? (
          <>
            {sessionStatus(session)}
            <br />
            <span role="alert" className="text-error">
              {DIDNT_GO_THROUGH_ROW}
            </span>{" "}
            <InlineAction size="sm" onClick={onRevoke} testId={`settings-session-${session.id}-retry`}>
              Retry
            </InlineAction>
          </>
        ) : (
          sessionStatus(session)
        )
      }
      inert
      rowRef={rowRef}
      trailing={
        // While the line stands its Retry is the row's one act (Settings.jsx
        // `session` `failed`), so Revoke gives way to it.
        session.isCurrent || failed ? undefined : (
          <InlineAction
            onClick={onRevoke}
            busy={revoking}
            busyLabel={slow ? "Revoking…" : "Revoke"}
            node={part(row, "revoke")}
          >
            Revoke
          </InlineAction>
        )
      }
      node={row}
    />
  );
}
