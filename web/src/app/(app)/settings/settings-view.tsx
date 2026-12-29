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
import { useCallback, useEffect, useRef, useState } from "react";
import { useApolloClient } from "@apollo/client/react";

import { failed, type Outcome } from "@/lib/api/outcome";
import {
  fetchSettingsAccount,
  revokeOtherSessions,
  revokeSession,
  setAlwaysUnveil,
  setDefaultLicense,
  type SessionView,
  type SettingsAccount,
} from "@/lib/api/settings-api";
import { LOCKED_ROW, settingsRowStatus } from "@/lib/deletion/deletion-copy";
import { useAccountDeletion } from "@/lib/deletion/deletion-status";
import { KEY_CEREMONY_FROM_SETTINGS, keyMade, YOUR_KEY_ROUTE } from "@/lib/identity/key-custody-routes";
import { identityStore } from "@/lib/identity/store";
import { ReplayIntro } from "@/lib/intro/intro-gate";
import { useHiddenSet } from "@/lib/hidden/provider";
import { FEED_FILTER_DEFAULT, feedFilterSummary } from "@/lib/feed/feed-filter";
import { useReaderDefault, writeReaderDefault } from "@/lib/feed/reader-default";
import { useStageHistory } from "@/lib/compose/stage-history";
import { useKeptBatch } from "@/lib/stance/kept-batch";
import { keptOpinions, useKeptPicks } from "@/lib/stance/kept-picks";
import { useDidntSignRows } from "@/lib/didnt-sign/rows";
import { keptPicksHref } from "@/lib/stance/kept-picks-route";
import { licenseName, PUBLIC_DOMAIN, type License } from "@/lib/license";
import { CONTACT_ADDRESS } from "@/lib/report/report-problem";
import { useHostSnack } from "@/lib/saved/save-row";
import { askToInstall, useInstallWay } from "@/lib/session/install-app";
import { type ActPress, useActPress, useActSurface, useOwnFailure } from "@/lib/session/act-surface";
import { useActiveAccountId, useTokenStore } from "@/lib/session/provider";
import { useAuthGuard, useDeviceLock } from "@/lib/session/runtime";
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
import { holdOwnLock } from "@/lib/settings/own-lock";
import {
  useStanceInputMode,
  type StanceInputMode,
} from "@/lib/stance/input-mode";
import { instance, part, type DataNode } from "@/lib/ui/data-node";
import { DIDNT_GO_THROUGH_ROW } from "@/lib/ui/row-line";
import { PageHeader } from "@/lib/ui/page-header";
import { Snackbar } from "@/lib/ui/snackbar";
import { dateline, ladderAge } from "@/lib/ui/timestamp";
import { TransportError } from "@/lib/ui/transport-error";
import { HelpDialog, type HelpTopic } from "@/lib/ui2/help-dialog";
import { HelpDot } from "@/lib/ui2/help-dot";
import { InlineAction } from "@/lib/ui2/inline-action";
import { SegmentedFilter } from "@/lib/ui2/segmented-filter";
import { SettingsGroup, SettingsRow, Switch } from "@/lib/ui2/settings-row";
import { NOT_A_RETRY_LIMIT_LINE } from "@/lib/ui2/task-page";
import { useSlowAnswer } from "@/lib/ui2/waiting-commit";

import { AlwaysShowConfirm } from "./always-show-confirm";
import { EraseConfirm } from "./erase-confirm";
import { INSTALL_TITLE, InstallHelp } from "./install-help";
import { SettingsHiddenSheet } from "./settings-hidden-sheet";
import { SettingsLicenseSheet } from "./settings-license-sheet";
import { SettingsReadingSheet } from "./settings-reading-sheet";
import { createForgetPresses, forgetWaitEnd } from "./forget-presses";
import { useOwnFact } from "./own-facts";
import {
  EMAIL_ROUTES,
  emailDestination,
  noticeMessage,
  orderedSessions,
  sessionLabel,
  sessionStatus,
  settingsNoticeOf,
} from "./settings-logic";
import { SIGNING_OUT } from "./sign-out-confirm";
import { closeThenFocus, type SignOutStores, useSignOut } from "./use-sign-out";

const NODE: DataNode = { path: "settings" };
const node = (tail: string): DataNode => part(NODE, tail);

/**
 * The registry's spelling of each stance input's row. No second line: what the
 * three are stands behind the heading's "?" (Settings.md:27, the board).
 */
const STANCE_ROWS: readonly { mode: StanceInputMode; key: string; label: string }[] = [
  { mode: "pad", key: "pad", label: "The pad" },
  { mode: "sliders", key: "sliders", label: "Sliders" },
  { mode: "entry", key: "typed", label: "Typed values" },
];

/** The one place the shortcut and its price are said together (copy-voice; `stance-control.tsx` LONG_PRESS_MS). */
const STANCE_FOOTNOTE = "Press and hold instead, and a small positive one is signed on the spot.";

// The two sections' own "?" (Settings.md:29, :31; copy-voice, *The "?" dialogs*).
const STANCE_HELP: HelpTopic = {
  title: "Giving an opinion",
  paragraphs: [
    "Three ways to give an opinion: the pad opens on a tap, and you drift to where it feels right; sliders give each side of the opinion its own slider; typed values take both numbers exactly.",
  ],
};
const READING_HELP: HelpTopic = {
  title: "Reading",
  paragraphs: [
    "Every feed starts from what it shows, and a change made inside a feed lasts until you change it back. Both choices stay on this device.",
  ],
};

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

/** An account's facts with another default license, its other preferences as they were. */
function withLicense(account: SettingsAccount, license: License | null): SettingsAccount {
  return {
    ...account,
    preferences: {
      contentFilteringSeverityLevel: account.preferences?.contentFilteringSeverityLevel ?? null,
      defaultLicense: license === null ? null : { ...license },
    },
  };
}

/** One account's saves of its default license, counted in the order they were sent. */
type LicenseSaves = {
  /** The latest press, whose result alone is laid; null once a later pick was filed unsent. */
  latest: ActPress | null;
  latestFailed: boolean;
  sent: number;
  /** How many are still out. */
  out: number;
  /** The newest save the server took, or 0. */
  taken: number;
  /** The default the server is known to hold, which a failure puts back. */
  held: License | null;
};

/** A full load of the sign-in, so nothing this tab held in memory outlives the erase. */
function hardNavigate(url: string) {
  window.location.replace(url);
}

export function SettingsView({
  store = identityStore,
  erase = eraseEverything,
  leave = hardNavigate,
  deviceLock,
  ...stores
}: SignOutStores & {
  /** Test injection. */
  erase?: () => Promise<void>;
  leave?: (url: string) => void;
} = {}) {
  const client = useApolloClient();
  const guard = useAuthGuard();
  const tokens = useTokenStore();
  const clientLock = useDeviceLock();
  const lock = deviceLock ?? clientLock;
  const router = useRouter();
  const notice = settingsNoticeOf(useSearchParams().get("done"));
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

  // WHAT THE PAGE READ IS ITS ACCOUNT'S (`own-facts.ts`), and so is what a
  // press leaves on it: each waits, fails and is retried under its presser
  // alone (SignOutConfirm.md:41, :43).
  const [readFailed, setReadFailed] = useOwnFailure<true>();
  const licenseSaves = useRef(new Map<string | null, LicenseSaves>());
  const readThrough = useCallback(
    async (run: ActPress["run"]) => {
      const by = tokens.activeAccountId();
      const before = licenseSaves.current.get(by)?.taken ?? 0;
      const outcome = await run(() => fetchSettingsAccount(client)).catch((cause: unknown) => failed(cause));
      if (outcome.kind !== "success") return null;
      // A license taken while the read was out may be newer than what it saw.
      const saves = licenseSaves.current.get(by);
      return saves === undefined || saves.taken === before ? outcome.value : withLicense(outcome.value, saves.held);
    },
    [client, tokens],
  );
  const readAccount = useCallback(() => readThrough((send) => guard.run(send)), [guard, readThrough]);
  const levelRead = useRef(false);
  const [account, changeAccount, layAccount] = useOwnFact<SettingsAccount>(readAccount, (by, answer) => {
    setReadFailed(by, answer === null ? true : null);
    if (answer === null) return;
    const saves = licenseSaves.current.get(by);
    if (saves !== undefined) saves.held = answer.preferences?.defaultLicense ?? null;
    if (levelRead.current) return;
    // The account's own answer, so a choice made on another device
    // reads here (Settings.md: it follows the account). A later account's is
    // read by the tab's own sync (`account-preferences-sync.tsx`).
    levelRead.current = true;
    setAccountFilterLevel(answer.preferences?.contentFilteringSeverityLevel ?? null);
  });
  /** The don't-remember switch: null until this account's own answer. */
  const [forget, , layForget] = useOwnFact(
    useCallback(() => store.isEphemeral().catch(() => false), [store]),
  );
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
  const [revoking, setRevoking] = useOwnFailure<string>();
  /** The sessions whose revoke did not go through: each row keeps its line until Retry. */
  const [revokeFailed, setRevokeFailed] = useState<ReadonlySet<string>>(() => new Set());
  const [elsewhereBusy, setElsewhereBusy] = useOwnFailure<true>();
  // Offline, `That didn't go through.` stands last on the row with Retry
  // (Settings.md:113, round 87 lane G), never the snackbar.
  const [elsewhereFailed, setElsewhereFailed] = useOwnFailure<true>();
  const [eraseOpen, setEraseOpen] = useState(false);
  // ADD COGRA TO YOUR HOME SCREEN (Settings.md:167-175): how this browser
  // installs the app, and the steps where it installs by hand.
  const installWay = useInstallWay();
  const [installHelpOpen, setInstallHelpOpen] = useState(false);
  const installRow = useRef<HTMLButtonElement | null>(null);
  /** The account that opened the sheet and the default it opened on; null while closed. */
  const [licenseOpen, setLicenseOpen] = useState<{ readonly by: string; readonly license: License } | null>(null);
  const [introOpen, setIntroOpen] = useState(false);
  /** A default-license save that did not go through, kept for its presser's Retry. */
  const [licenseFailed, setLicenseFailed] = useOwnFailure<License>();

  const [theme, setTheme] = themePreference.use();
  const [exactValues, setExactValues] = exactValuesPreference.use();
  const [stanceMode, setStanceMode] = useStanceInputMode();
  const alwaysUnveil = useAlwaysUnveil();

  const sessionRows = useRef(new Map<string, HTMLElement | null>());
  const signOutRow = useRef<HTMLButtonElement | null>(null);
  const eraseRow = useRef<HTMLButtonElement | null>(null);
  const licenseRow = useRef<HTMLButtonElement | null>(null);
  const unveilRow = useRef<HTMLElement | null>(null);
  /** The don't-remember switch's presses still on their way. */
  const [forgetPresses] = useState(createForgetPresses);
  const signOut = useSignOut({
    forget,
    forgetPresses,
    backedUp: account === null ? null : account.keyBackupCreatedAt != null,
    opener: signOutRow,
    store,
    deviceLock: lock,
    ...stores,
  });
  const { keyOnDevice } = signOut;
  // WHAT YOUR FEED SHOWS (SettingsReading.md): the reader's default on this
  // device, the row reading it back in the filter pill's words — against
  // CoGra's own default, so CoGra's reads `Posts`.
  const readingAccount = useActiveAccountId();
  const readerDefault = useReaderDefault(readingAccount);
  const [readingOpen, setReadingOpen] = useState(false);
  const readingRow = useRef<HTMLButtonElement | null>(null);
  // THE DIALOGS AND SHEETS OF THE PAGE ARE THEIR OPENER'S (SignOutConfirm.md:39):
  // each closes on an account change with its own Close's focus.
  const pressedReading = useActSurface(readingOpen, {
    close: () => setReadingOpen(false),
    focus: () => readingRow.current?.focus(),
  });
  // The license sheet shows its opener's default, so it is never drawn over
  // another account's page: its state is reset during render (React's
  // "adjusting some state when a prop changes"), before the surface could take
  // that account for the opener. Nobody signed in is no other account.
  const [licenseOvertaken, setLicenseOvertaken] = useState(0);
  if (licenseOpen !== null && readingAccount !== null && licenseOpen.by !== readingAccount) {
    setLicenseOpen(null);
    setLicenseOvertaken((times) => times + 1);
  }
  // The surface only ever sees that sheet gone, so its Close's focus is ours.
  useEffect(() => {
    if (licenseOvertaken > 0) licenseRow.current?.focus();
  }, [licenseOvertaken]);
  const pressedLicense = useActSurface(licenseOpen !== null, {
    close: () => setLicenseOpen(null),
    focus: () => licenseRow.current?.focus(),
  });
  const pressedErase = useActSurface(eraseOpen, {
    close: () => setEraseOpen(false),
    focus: () => eraseRow.current?.focus(),
  });
  /** A press on the page's own rows, whose Retry is the presser's alone (:43). */
  const pressedRow = useActPress();

  // The deletion row reads what stands NOW: a link opened in a mail client
  // on another device confirms without this tab hearing of it.
  useEffect(() => {
    void refreshDeletion();
  }, [refreshDeletion]);

  // The subpage's return snackbar, said once — when the fresh read can name
  // it (adjusted during render, React's "adjusting state when a prop
  // changes") — and the `?done=` dropped, so a reload cannot say it again.
  // It is the word of the account that came back, and no other's.
  const [returned] = useState(() => tokens.activeAccountId());
  const [noticeSaid, setNoticeSaid] = useState(false);
  if (!noticeSaid && notice !== null && account !== null) {
    setNoticeSaid(true);
    if (returned === readingAccount) setSnackbar(noticeMessage(notice, account));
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

  /**
   * `press.run`, where a refresh that throws (a browser that refuses the lock
   * it runs under) is a request that never left: the press did not go through.
   */
  const sendAs = <T,>(press: ActPress, send: () => Promise<Outcome<T>>): Promise<Outcome<T>> =>
    press.run(send).catch((cause: unknown) => failed(cause));

  const onRevoke = async (session: SessionView, index: number) => {
    const press = revoking === null ? pressedRow() : null;
    if (press === null) return;
    // A Retry asks the same revoke again: its line gives way to Revoke's wait.
    markRevokeFailed(session.id, false);
    setRevoking(press.by, session.id);
    const outcome = await sendAs(press, () => revokeSession(client, session.id));
    setRevoking(press.by, null);
    if (outcome.kind !== "success") {
      // No answer and an answered refusal alike: the row stays with its own
      // line and Retry, never the snackbar (Settings.md:111).
      markRevokeFailed(session.id, true);
      return;
    }
    const remaining = sessions.filter((s) => s.id !== session.id);
    changeAccount(press.by, (current) => ({ ...current, sessions: remaining }));
    if (!press.mine()) return;
    setSnackbar(`Signed out of ${sessionLabel(session)}.`);
    // Focus moves to the next row, else the previous.
    const next = remaining[index] ?? remaining[index - 1];
    if (next !== undefined) queueMicrotask(() => sessionRows.current.get(next.id)?.focus());
  };

  const onRevokeElsewhere = async () => {
    const press = elsewhereBusy === null ? pressedRow() : null;
    if (press === null) return;
    setElsewhereBusy(press.by, true);
    const outcome = await sendAs(press, () => revokeOtherSessions(client));
    setElsewhereBusy(press.by, null);
    if (outcome.kind !== "success") {
      setElsewhereFailed(press.by, true);
      return;
    }
    setElsewhereFailed(press.by, null);
    changeAccount(press.by, (current) => ({
      ...current,
      sessions: (current.sessions ?? []).filter((s) => s.isCurrent),
    }));
    if (press.mine()) setSnackbar("Signed out everywhere else.");
  };

  // --------------------------------------------------------- default license

  const currentLicense: License = account?.preferences?.defaultLicense ?? PUBLIC_DOMAIN;

  /** Keeps a pick that was not sent for `by`'s Retry; a save of theirs still out is older. */
  const fileLicense = (by: string | null, license: License) => {
    const saves = licenseSaves.current.get(by);
    if (saves !== undefined) {
      saves.latest = null;
      saves.latestFailed = true;
    }
    setLicenseFailed(by, license);
  };

  /** Saves `license` over what `own`, the presser's own read, says the account holds. */
  const saveLicense = async (license: License, press: ActPress, own: SettingsAccount | null) => {
    // A default nobody read is never saved over: the press did not go through.
    if (own === null) {
      fileLicense(press.by, license);
      return;
    }
    const lay = (held: License | null) => changeAccount(press.by, (current) => withLicense(current, held));
    const saves: LicenseSaves = licenseSaves.current.get(press.by) ?? {
      latest: press,
      latestFailed: false,
      sent: 0,
      out: 0,
      taken: 0,
      held: null,
    };
    if (saves.out === 0) saves.held = own.preferences?.defaultLicense ?? null;
    saves.latest = press;
    saves.latestFailed = false;
    saves.out += 1;
    const nth = ++saves.sent;
    licenseSaves.current.set(press.by, saves);
    // A read-side comfort, saved optimistically (seam 044 K4.1): the row reads
    // the new default at once, and a failure reverts it and says so.
    lay(license);
    setLicenseFailed(press.by, null);
    let asked = false;
    const outcome = await sendAs(press, async (): Promise<Outcome<unknown>> => {
      // Sent again after a refused token, an older save would overwrite the newer.
      if (asked && saves.latest !== press) return failed(new Error("a newer save took its place"));
      asked = true;
      return setDefaultLicense(client, license);
    });
    saves.out -= 1;
    if (outcome.kind === "success") {
      // Answered late: the server has replaced it since.
      if (nth < saves.taken) return;
      saves.taken = nth;
      saves.held = license;
      // A latest press that failed has nothing of its own to lay, so an
      // earlier one taken after it reads as what the server holds.
      if (saves.latest === press || saves.latestFailed) lay(license);
      return;
    }
    if (saves.latest !== press) {
      // Where the later pick did not go through either, the row lets go of
      // this one, and the line stays the later pick's.
      if (saves.latestFailed) lay(saves.held);
      return;
    }
    saves.latestFailed = true;
    lay(saves.held);
    setLicenseFailed(press.by, license);
  };

  /** The newest Retry: it alone sends once the account it waits for is read. */
  const licenseRetry = useRef(0);

  /**
   * The failed row's Retry. An account that came back is being read again, or
   * that read failed: the press then reads it itself, so it is never dead, and
   * the line stands until the save is sent.
   */
  const onRetryLicense = async (license: License) => {
    const press = pressedRow();
    if (press === null || press.by === null) return;
    const turn = ++licenseRetry.current;
    let own = account;
    if (own === null) {
      own = await readThrough(press.run);
      if (own === null || turn !== licenseRetry.current || !press.mine()) return;
      layAccount(press.by, own);
      setReadFailed(press.by, null);
    }
    await saveLicense(license, press, own);
  };

  // ------------------------------------------------------- sensitive content

  /** Only an account's latest flip's failure may put its switch back. */
  const unveilSave = useRef(new Map<string | null, ActPress>());
  /** The value whose write did not go through, kept for its Retry; null while none stands. */
  const [unveilFailed, setUnveilFailed] = useOwnFailure<boolean>();
  /** Turning the switch on asks first (AlwaysShowConfirm.md); off never does. */
  const [unveilAsking, setUnveilAsking] = useState(false);
  const pressedUnveil = useActSurface(unveilAsking, {
    close: () => setUnveilAsking(false),
    focus: () => unveilRow.current?.focus(),
  });

  const onUnveil = async (on: boolean, press: ActPress | null) => {
    if (press === null) return;
    const before = accountFilterLevel();
    setUnveilFailed(press.by, null);
    // Saved optimistically (R8; seam 044 K4.1): the switch flips at once and
    // every veil in this tab answers it.
    if (press.mine()) setAccountFilterLevel(on ? UNVEIL_LEVEL : null);
    unveilSave.current.set(press.by, press);
    const outcome = await sendAs(press, () => setAlwaysUnveil(client, on));
    if (unveilSave.current.get(press.by) !== press) return;
    if (outcome.kind === "success") {
      // Otherwise the level in this tab is a guest's or another account's;
      // this one's is kept on the server, and read there.
      if (press.mine()) setAccountFilterLevel(outcome.value);
      return;
    }
    // No answer and an answered refusal alike: the switch goes back and its
    // row's second line says so with Retry, never the snackbar (Settings.md:57).
    if (press.mine()) setAccountFilterLevel(before);
    setUnveilFailed(press.by, on);
  };

  // ---------------------------------------------------------------- sign out

  /**
   * The press whose refused lock may put the switch back. A refusal that comes
   * late must not turn the flag off behind the reader: that would keep a key
   * they asked to have cleared. So another press of the switch, `Sign out`,
   * `Erase everything` and leaving the page each move it on.
   */
  const forgetPress = useRef(0);
  useEffect(
    () => () => {
      forgetPress.current += 1;
    },
    [],
  );
  /** The switch went back on a refused lock; its row says so until its next press (Settings.md:183). */
  const [forgetRefused, setForgetRefused] = useOwnFailure<true>();

  /** Writes the switch's choice; answers whether the store took it. */
  const writeForget = async (by: string, next: boolean): Promise<boolean> => {
    layForget(by, next);
    setForgetRefused(by, null);
    try {
      // The store writes to the account active at the call, just checked.
      await store.setEphemeral(next);
      return true;
    } catch {
      layForget(by, !next);
      return false;
    }
  };

  const lockForget = async (press: ActPress, by: string, turn: number, next: boolean) => {
    // The switch flips with no dialog and never waits on the network
    // (Settings.md:181): the lock follows behind — obtained when on, asked for
    // again at the next start when no answer came (auth.md "Device lock"),
    // discarded when off (sign-out-custody §3.4). It is the presser's lock or
    // none (SignOutConfirm.md:39-43).
    if (!press.mine()) return;
    try {
      if (!next) {
        await lock.discard(by);
        return;
      }
      const answer = await holdOwnLock(press, { lock, client, guard, tokens });
      if (answer.kind !== "notHeld" || answer.fault === "noAnswer") return;
    } catch {
      // the next start retries the hold; a stale server half opens nothing
      return;
    }
    // REFUSED (Settings.md:183): the switch goes back, unless the reader has
    // moved on since (`forgetPress`) or another account is the active one.
    if (turn !== forgetPress.current || !press.mine()) return;
    layForget(by, false);
    setForgetRefused(by, true);
    try {
      await store.setEphemeral(false);
    } catch {
      // Still flagged, so the switch reads on.
      if (turn !== forgetPress.current) return;
      layForget(by, true);
      setForgetRefused(by, null);
    }
  };

  const onForget = async () => {
    const pressed = pressedRow();
    if (pressed === null || pressed.by === null) return;
    const { by } = pressed;
    const turn = ++forgetPress.current;
    await forgetPresses.run(pressed, async (press) => {
      if (forget !== null && forgetPresses.early(by) === null) {
        if (await writeForget(by, !forget)) await lockForget(press, by, turn, !forget);
        return;
      }
      // Pressed before the account's own choice was read, or behind such a
      // press, it turns that choice and no other's, once read. What the reader
      // does next does not take the press back: a Sign out waits for it, and so
      // does another press.
      const next = await forgetPresses.queue(by, async () => {
        if (!press.mine()) return null;
        const turned = !(await store.isEphemeral().catch(() => false));
        return press.mine() && (await writeForget(by, turned)) ? turned : null;
      });
      if (next !== null) await lockForget(press, by, turn, next);
    });
  };

  /**
   * The dialog's erase (EraseConfirm.md:21): this browser's key, draft, kept
   * picks, the choices kept here and the seen list's copy go for good, the
   * session ends, and the sign-in opens with no account offered — no
   * snackbar. The session is revoked first, best effort, while a token still
   * exists to name it.
   */
  const onEraseEverything = async () => {
    const press = pressedErase();
    if (press === null) return;
    setEraseOpen(false);
    forgetPress.current += 1;
    signOut.begin();
    const stop = () => {
      forgetPresses.open(press.by);
      signOut.stop();
    };
    // A press of the switch still on its way is written first, its lock with
    // it, and none behind the erase.
    await forgetPresses.close(press.by, forgetWaitEnd());
    // The erase gains one step (sign-out-custody §3.5 ERASE): the lock's
    // server half is discarded while a session still exists to name it.
    await signOut.discardLock(press);
    await signOut.revokeOwn(press);
    // The browser and its session are another account's by now: neither is this
    // reader's to clear.
    if (!press.still()) {
      stop();
      return;
    }
    try {
      await erase();
    } catch {
      // the session ends regardless
    }
    if (!press.still()) {
      stop();
      return;
    }
    tokens.clear();
    forgetPresses.open(press.by);
    leave("/login");
  };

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
        {readFailed !== null && account === null && <TransportError testId="settings-read-failed" />}

        <SettingsGroup bare label="Theme" node={node("theme")}>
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

        <SettingsGroup
          label={STANCE_HELP.title}
          footnote={STANCE_FOOTNOTE}
          help={<SectionHelp topic={STANCE_HELP} node={node("stance.help")} testId="settings-stance-help" />}
          node={node("stance")}
        >
          {STANCE_ROWS.map((row) => (
            <SettingsRow
              key={row.mode}
              name="settings-stance-input"
              selected={stanceMode === row.mode}
              label={row.label}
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
              // The sheet opens on the account's own default (SettingsLicense.md:13), so not before it is read.
              onOpen={
                account === null || readingAccount === null
                  ? undefined
                  : () => setLicenseOpen({ by: readingAccount, license: currentLicense })
              }
              rowRef={licenseRow}
              node={node("writing.license")}
            />
          ) : (
            <SettingsRow
              label="Default license"
              status="That didn't go through."
              statusTone="error"
              value={account === null ? undefined : licenseName(currentLicense)}
              inert
              trailing={
                <InlineAction
                  onClick={() => void onRetryLicense(licenseFailed)}
                  testId="settings-license-retry"
                >
                  Retry
                </InlineAction>
              }
              node={node("writing.license")}
            />
          )}
        </SettingsGroup>

        <SettingsGroup
          label={READING_HELP.title}
          help={<SectionHelp topic={READING_HELP} node={node("reading.help")} testId="settings-reading-help" />}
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
          footnote="Nothing changes for them. Your opinions on them still count in your friends' feeds until you walk them back."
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
            group, because Reading's "?" promises "this device" and this
            does not. One switch, off by default, never a sheet; turning it on
            asks first. */}
        <SettingsGroup label="Sensitive content" node={node("sensitive")}>
          {unveilFailed === null ? (
            // No second line on or off, and no footnote: a setting that follows
            // the account never says so (Settings.md:59-61).
            <SettingsRow
              checked={alwaysUnveil}
              label="Always unveil sensitive content"
              onOpen={() => (alwaysUnveil ? void onUnveil(false, pressedRow()) : setUnveilAsking(true))}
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
                  <InlineAction
                    size="sm"
                    onClick={() => void onUnveil(unveilFailed, pressedRow())}
                    testId="settings-unveil-retry"
                  >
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
          {/* It leads the group, the wipe staying last, and stands only where
              the browser can install the app and does not run it installed. */}
          {installWay !== null && (
            <SettingsRow
              label={INSTALL_TITLE}
              onOpen={() => (installWay === "ask" ? void askToInstall() : setInstallHelpOpen(true))}
              rowRef={installRow}
              node={node("clearing.install")}
            />
          )}
          <SettingsRow
            action
            label="Erase everything from this browser"
            onOpen={() => setEraseOpen(true)}
            rowRef={eraseRow}
            node={node("clearing.erase")}
          />
        </SettingsGroup>

        <SettingsGroup label="Sessions" node={node("sessions")}>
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
          {elsewhereFailed !== null ? (
            // While the line stands its Retry is the row's one act, as a
            // session's failed Revoke reads (Settings.md:113).
            <SettingsRow
              label="Sign out everywhere else"
              status={DIDNT_GO_THROUGH_ROW}
              statusTone="error"
              inert
              trailing={
                <InlineAction size="sm" busy={elsewhereBusy !== null} onClick={() => void onRevokeElsewhere()} testId="settings-elsewhere-retry">
                  Retry
                </InlineAction>
              }
              node={node("sessions.elsewhere")}
            />
          ) : (
            <SettingsRow
              action
              label="Sign out everywhere else"
              busy={elsewhereBusy !== null}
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
          <SettingsRow
            label="Imprint"
            onOpen={() => router.push("/imprint?from=settings")}
            node={node("about.imprint")}
          />
        </SettingsGroup>

        <SettingsGroup ariaLabel="Sign out" node={node("leaving")}>
          {/* Refused, the row stays a switch the reader can press again; the
              board's is inert only because it is a drawn copy. */}
          <SettingsRow
            checked={forget === true}
            label="Don't remember this account on this device"
            status={
              forgetRefused !== null
                ? NOT_A_RETRY_LIMIT_LINE
                : "Your key, your draft, any kept picks and what you've seen are cleared from this browser when you sign out."
            }
            statusTone={forgetRefused !== null ? "error" : "quiet"}
            onOpen={() => void onForget()}
            node={node("leaving.forget")}
          />
          <SettingsRow
            action
            label={signOut.slow ? SIGNING_OUT : "Sign out"}
            busy={signOut.busy}
            onOpen={() => {
              forgetPress.current += 1;
              void signOut.signOut();
            }}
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
            if (pressedReading() === null) return;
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

      {licenseOpen !== null && (
        <SettingsLicenseSheet
          license={licenseOpen.license}
          onDone={(license) => {
            const press = pressedLicense();
            // Another account is signed in, unheard yet: the sheet closes with
            // the change, and what was picked waits for its opener's Retry.
            if (press === null) return fileLicense(licenseOpen.by, license);
            setLicenseOpen(null);
            licenseRow.current?.focus();
            // The session had ended as the sheet opened: the press is not its opener's.
            if (press.by !== licenseOpen.by) return fileLicense(licenseOpen.by, license);
            void saveLicense(license, press, account);
          }}
          onDiscard={() => {
            setLicenseOpen(null);
            licenseRow.current?.focus();
          }}
        />
      )}

      {signOut.dialogs}

      {unveilAsking && (
        <AlwaysShowConfirm
          onTurnOn={() => {
            const press = pressedUnveil();
            if (press === null) return;
            closeThenFocus(() => setUnveilAsking(false), unveilRow);
            void onUnveil(true, press);
          }}
          onDismiss={() => closeThenFocus(() => setUnveilAsking(false), unveilRow)}
        />
      )}

      {installHelpOpen && (
        <InstallHelp onClose={() => closeThenFocus(() => setInstallHelpOpen(false), installRow)} />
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

/**
 * A section heading's "?" and the dialog it opens. Settings alone carries one
 * beside a heading (Settings.md:25). The dialog stays mounted, so the platform's
 * own close hands the focus back to the "?" (`help-dialog.tsx`).
 */
function SectionHelp({ topic, node: dot, testId }: { topic: HelpTopic; node: DataNode; testId: string }) {
  const [open, setOpen] = useState(false);
  const close = useCallback(() => setOpen(false), []);
  return (
    <>
      <HelpDot ariaLabel={topic.title} onOpen={() => setOpen(true)} node={dot} />
      <HelpDialog open={open} onClose={close} topic={topic} testId={testId} />
      {open && <BackCloses onBack={close} />}
    </>
  );
}

/**
 * BACK CLOSES THE DIALOG AND NEVER LEAVES SETTINGS (Settings.md:35), also where
 * Back is a plain step in the history and no close request: while it is open
 * the dialog stands one entry above the page, as `install-help.tsx`'s does.
 */
function BackCloses({ onBack }: { onBack: () => void }) {
  useStageHistory({ surface: "settingsHelp", level: 1, onBack, onForward: () => {} });
  return null;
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
      cut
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
