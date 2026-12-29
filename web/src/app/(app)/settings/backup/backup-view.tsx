"use client";

// THE RECOVERY CODE, MADE LATE OR REPLACED (design/designs/canonical/screens/
// SettingsBackupNone.jsx, SettingsBackup.jsx, SettingsBackupError.jsx,
// SettingsBackupKeyAbsent.jsx; their behavior sidecars). Settings' `Recovery
// code` row opens one of three screens, by what this browser holds:
//
// - the retained seed and no code yet → MAKE A RECOVERY CODE: no code field,
//   because no current code exists to prove;
// - the key behind its backup → A NEW RECOVERY CODE: the current code proves
//   the replace, and the old one keeps working until the new one is typed
//   back;
// - no key here → what the server says of a backup decides, and nothing is
//   drawn on a guess before it has: one exists → the replace heading under the
//   key-absent notice, with no field and no commit (making a code needs the key
//   itself); none → the make-a-code heading alone under the no-backup notice;
//   none, and the key gone for good → the standing notice alone.
//
// A made code is shown once, behind its typed-back gate (`RecoveryCode`), and
// settings returns with `Your key is backed up with the new code.`

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useEffectEvent, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useApolloClient } from "@apollo/client/react";

import { fetchSettingsAccount } from "@/lib/api/settings-api";
import { RecoveryCode as RecoveryCodeCodec } from "@/lib/crypto/key-backup";
import {
  createBackupManager,
  type BackupManager,
  type BackupResult,
  type PreparedBackup,
} from "@/lib/identity/backup";
import { createIdentityStore, identityStore, type IdentityStore, type SlotCustody } from "@/lib/identity/store";
import { pressAs } from "@/lib/session/act-surface";
import { guardAs } from "@/lib/session/as-owner";
import { useActiveAccountId, useTokenStore } from "@/lib/session/provider";
import { useAuthGuard } from "@/lib/session/runtime";
import { createSecurityNotices, securityNotices, type SecurityNotices } from "@/lib/session/security-notices";
import type { TokenStore } from "@/lib/session/token-store";
import { Button, buttonClassName } from "@/lib/ui/button";
import { part, testAttributes, type DataNode } from "@/lib/ui/data-node";
import { failedCallLine, fallbackMessage, WRONG_CODE_LINE } from "@/lib/ui/error-messages";
import { NO_BACKUP_LINE } from "@/lib/ui/key-absent-notice";
import { KeyGonePanel, useKeyWentWithItsLock } from "@/lib/ui/key-gone";
import { pressFaultLine } from "@/lib/ui/recovery-code";
import { dateline } from "@/lib/ui/timestamp";
import { TransportError } from "@/lib/ui/transport-error";
import { FormTextField } from "@/lib/ui2/form-fields";
import { HelpDialog, HELP_TOPICS } from "@/lib/ui2/help-dialog";
import { NoticeLine, NoticePanel } from "@/lib/ui2/notice-panel";
import { pillClassName } from "@/lib/ui2/pill-button";
import { QuietNote } from "@/lib/ui2/quiet-note";
import { RecoveryCodeScreen } from "@/lib/ui2/recovery-code-screen";
import { NO_ANSWER, NOT_A_RETRY_LIMIT_LINE, NOT_THROUGH, TaskPage } from "@/lib/ui2/task-page";
import { RESTORE_ROUTE } from "@/lib/identity/key-custody-routes";
import { restoreQuery } from "@/lib/ui/restore-origin";
import { WaitingCommit, useSlowAnswer } from "@/lib/ui2/waiting-commit";

/** nodes.json `SettingsBackupNone`: the read before any of the keyless screens. */
const PAGE: DataNode = { path: "settingsBackup" };
const FAULT = part(PAGE, "fault");

/** Enable-late from the retained seed, replace via the current code, or no key here. */
type BackupMode = "create" | "rekey" | "none";

const CODE_LENGTH = "A recovery code is 26 characters.";
const NO_BACKUP = "There's no backup on the server to replace.";
/** Settings, saying that the key is backed up with the new code. */
const BACKED_UP = "/settings?done=backup";
const READ_FAULT = "Can't reach the server — your recovery code can't load right now.";

/** The replace screen's lead, naming the day the current code was made once it is read. */
function replaceLead(madeAt: string | null): string {
  const lead = "A new code replaces the old backup.";
  return madeAt === null ? lead : `${lead} Your current code was made on ${dateline(madeAt)}.`;
}

/** A leg that breaks is a failed one: it says that one's line and frees the press. */
const broken = (cause: unknown): BackupResult => ({ kind: "failed", cause });

/**
 * The notices this browser keeps of `account`, whichever account the store
 * names meanwhile; heard as the shared ones are.
 */
function noticesOf(account: string | null): SecurityNotices {
  const own = createSecurityNotices({ accounts: { activeAccountId: () => account, subscribe: () => () => {} } });
  return { ...own, subscribe: securityNotices.subscribe };
}

/**
 * An answer hidden under another account is there again when its own returns
 * (SignOutConfirm.md:41): `give` runs once `there` says so, in the same step as
 * that check, and is asked again at each word of the session, and as the tab
 * comes back, since a word can be lost. Resolves with what it gave, or with
 * null once `life`, the page the press stood on, is over. A session that ended
 * brings nobody back, and its word can be lost too: each asking looks for that
 * itself, and the page then leaves by the app's own gate.
 */
function onceThere<T>(
  session: Pick<TokenStore, "subscribe" | "dropEndedSession">,
  life: AbortSignal,
  there: () => boolean,
  give: () => T,
): Promise<T | null> {
  return new Promise((resolve) => {
    let over = false;
    let unsubscribe = () => {};
    /** Aborted as the wait ends, which removes every listener below. */
    const waiting = new AbortController();
    const ask = () => {
      if (over) return;
      if (!life.aborted && !there()) {
        // This tells the listeners, `ask` among them, and cannot go round: it
        // speaks only where it drops a token, and the next asking finds none.
        // `hearSwitch` speaks every time, so it has no place here.
        session.dropEndedSession();
        return;
      }
      over = true;
      unsubscribe();
      waiting.abort();
      resolve(life.aborted ? null : give());
    };
    ask();
    if (over) return;
    const { signal } = waiting;
    unsubscribe = session.subscribe(ask);
    life.addEventListener("abort", ask, { signal });
    document.addEventListener("visibilitychange", ask, { signal });
    window.addEventListener("focus", ask, { signal });
    window.addEventListener("pageshow", ask, { signal });
    // A word that came before the subscription is not missed.
    ask();
  });
}

/**
 * The recovery-code pages standing in this tab. Each is told the account whose
 * upload landed once the page that pressed was over; nothing is kept here.
 */
const standingViews = new Set<(account: string) => void>();

type BackupViewProps = {
  /** Test injection. */
  store?: IdentityStore;
  backup?: BackupManager;
};

export function BackupView(props: BackupViewProps = {}) {
  // The key, the backup and a code shown are one account's: keyed by it, the
  // page starts over when the active account changes and keeps nothing of the
  // one before, as `Your key` does.
  const account = useActiveAccountId();
  // The one thing that outlives that: whose upload landed with its own page
  // over. It is said once that account is the one here (SignOutConfirm.md:41),
  // and gone when it has been, or when the reader leaves the recovery code.
  const [landed, setLanded] = useState<ReadonlySet<string>>(() => new Set());
  useLayoutEffect(() => {
    const tell = (by: string) => setLanded((current) => new Set(current).add(by));
    standingViews.add(tell);
    return () => void standingViews.delete(tell);
  }, []);
  const onTaken = () => setLanded((current) => new Set([...current].filter((by) => by !== account)));
  return (
    <AccountBackup
      key={account ?? ""}
      account={account}
      landed={account !== null && landed.has(account)}
      onTaken={onTaken}
      {...props}
    />
  );
}

function AccountBackup({
  account,
  landed,
  onTaken,
  store: injectedStore,
  backup: injectedBackup,
}: BackupViewProps & {
  account: string | null;
  /** An upload of this account's landed once the page that pressed it was over. */
  landed: boolean;
  /** That word has been taken up here, and is let go. */
  onTaken: () => void;
}) {
  const client = useApolloClient();
  const guard = useAuthGuard();
  const session = useTokenStore();
  const router = useRouter();
  const store = injectedStore ?? identityStore;
  // An upload can outlast a change of accounts: what it asks goes as this
  // account or not at all, and the seed and parked backup it then clears are
  // this account's, whoever is active by then. A page for nobody asks nothing.
  const [builtBackup] = useState<BackupManager>(() =>
    createBackupManager({
      client,
      guard: guardAs(guard, account ?? "", session),
      store: injectedStore ?? createIdentityStore({ activeAccountId: () => account }),
    }),
  );
  const backup = injectedBackup ?? builtBackup;

  const [mode, setMode] = useState<BackupMode | null>(null);
  /** What the server says of the backup, `madeAt` null where there is none; null until it has said. */
  const [answer, setAnswer] = useState<{ madeAt: string | null } | null>(null);
  const [unread, setUnread] = useState(false);
  const [retrying, setRetrying] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const lockLost = useKeyWentWithItsLock(useMemo(() => noticesOf(account), [account]));
  const [busy, setBusy] = useState(false);
  const [newCode, setNewCode] = useState<PreparedBackup | null>(null);
  const [current, setCurrent] = useState("");
  /** `length` re-checks live; `wrong` stands until the next press. */
  const [fieldLine, setFieldLine] = useState<{ kind: "length" | "wrong"; text: string } | null>(null);
  const [fault, setFault] = useState<string | null>(null);
  const [helpOpen, setHelpOpen] = useState(false);
  const slow = useSlowAnswer(busy);
  const readLate = useSlowAnswer(answer === null && (!unread || retrying));
  const madeAt = answer?.madeAt ?? null;

  /** Over once this page is left or starts over for another account. */
  const life = useRef<AbortController | null>(null);
  useLayoutEffect(() => {
    const standing = new AbortController();
    life.current = standing;
    return () => standing.abort();
  }, []);
  /** `onceThere`, for a press on this page. */
  const given = async <T,>(there: () => boolean, give: () => T): Promise<T | null> =>
    life.current === null ? null : onceThere(session, life.current.signal, there, give);

  const readCustody = useCallback(() => {
    // This account's slot by its name, never the active one's: the store can
    // name another before this tab hears of it. Whether a seed is kept is all
    // the page takes of it.
    const custody: Promise<Pick<SlotCustody, "seed" | "hasActor">> =
      account === null ? Promise.resolve({ seed: null, hasActor: false }) : store.custodyOf(account);
    return custody.then(({ seed, hasActor }) => {
      setMode(seed !== null ? "create" : hasActor ? "rekey" : "none");
    });
  }, [store, account]);

  useEffect(() => {
    void readCustody();
  }, [readCustody]);

  useEffect(() => {
    // Sent for this account alone, and drawn under it alone: the store can
    // name another before this tab hears of it (`act-surface.ts`), and the
    // token in hand can still be another's. Any other answer did not arrive
    // for this page, so the fault and its Retry stand, never an endless wait.
    const read = pressAs(session, guard, account);
    void read.run(() => fetchSettingsAccount(client, { own: true })).then((outcome) => {
      setRetrying(false);
      if (read.mine() && outcome.kind === "success" && outcome.value.id === account) {
        setAnswer({ madeAt: outcome.value.keyBackupCreatedAt ?? null });
      } else {
        setUnread(true);
      }
    });
  }, [client, guard, session, account, attempt]);

  // What the page that pressed would have done, had it still stood. A code
  // shown here is not torn away for it: custody alone is read again, since the
  // seed went as the upload landed. A press still out can end in a code or in
  // none, so the word waits for its answer.
  const takeLanded = useEffectEvent(() => {
    onTaken();
    if (newCode !== null) void readCustody();
    else router.push(BACKED_UP);
  });
  useEffect(() => {
    if (!landed || busy) return;
    const standing = new AbortController();
    void onceThere(session, standing.signal, () => session.activeAccountId() === account, () => takeLanded());
    return () => standing.abort();
  }, [landed, busy, session, account]);

  /**
   * A press on this page, for its account. The word that this one is active
   * again can be lost, and the tab then still holds the other's token, which
   * nothing here is sent with: the press takes the store's word for it.
   */
  const pressHere = () => {
    const press = pressAs(session, guard, account);
    if (press.mine()) session.hearSwitch();
    return press;
  };

  const onRetry = () => {
    if (retrying || !pressHere().still()) return;
    setRetrying(true);
    setAttempt((n) => n + 1);
  };

  const onCreate = async () => {
    if (busy) return;
    const press = pressHere();
    setBusy(true);
    setFault(null);
    const result = await backup.enable().catch(broken);
    // noSeed means custody moved under us; re-reading flips the mode.
    if (result.kind !== "prepared" && result.kind !== "refused") void readCustody();
    await given(result.kind === "prepared" ? press.mine : press.still, () => {
      setBusy(false);
      if (result.kind === "prepared") setNewCode(result.backup);
      else setFault(result.kind === "refused" ? fallbackMessage(result.errors[0].code) : NO_ANSWER);
    });
  };

  const onCurrent = (value: string) => {
    setCurrent(value);
    if (fieldLine?.kind === "length" && RecoveryCodeCodec.normalize(value).length === 26) setFieldLine(null);
  };

  const onRekey = async (event: React.FormEvent) => {
    event.preventDefault();
    if (busy || current === "") return;
    setFieldLine(null);
    setFault(null);
    if (RecoveryCodeCodec.normalize(current).length !== 26) {
      setFieldLine({ kind: "length", text: CODE_LENGTH });
      return;
    }
    const press = pressHere();
    setBusy(true);
    const result = await backup.rekey(current).catch(broken);
    await given(result.kind === "prepared" ? press.mine : press.still, () => {
      setBusy(false);
      switch (result.kind) {
        case "prepared":
          setNewCode(result.backup);
          setCurrent("");
          break;
        case "malformedCode":
          setFieldLine({ kind: "length", text: CODE_LENGTH });
          break;
        case "wrongCode":
          setFieldLine({ kind: "wrong", text: WRONG_CODE_LINE });
          break;
        case "noBackup":
          setFault(NO_BACKUP);
          break;
        // The server answering INTERNAL is the not-through line whichever tier
        // carried it, never the no-answer one (SettingsBackup.md:29, :31).
        case "refused": {
          const { code } = result.errors[0];
          setFault(code === "INTERNAL" ? NOT_THROUGH : fallbackMessage(code));
          break;
        }
        case "failed":
          setFault(failedCallLine(result.cause));
          break;
        default:
          setFault(NO_ANSWER);
          break;
      }
    });
  };

  if (newCode !== null) {
    return (
      <RecoveryCodeScreen
        testId="settings_backup_code"
        code={newCode.code}
        onConfirmed={async () => {
          const press = pressHere();
          // The upload is THIS press (SettingsBackup.md:31): until it is
          // answered, the old backup and the seed stand as they were.
          const uploaded = await newCode.upload();
          // Nothing is said or moved but for the presser, on the page that
          // showed this code. Until then the press stays unanswered, so a
          // second one sends nothing.
          let said = false;
          const line = await given(uploaded.kind === "uploaded" ? press.mine : press.still, () => {
            said = true;
            // THE ACCOUNT'S REPLACEMENTS FOR THE HOUR ARE SPENT (RecoveryCode.md:67,
            // RecoveryCodeMismatch.md:49, SettingsBackup.md:47; jakob 2026-12-16,
            // point 28): the not-a-retry limit line above I've written it down,
            // never the not-through one; the code stays and the old backup stands.
            if (uploaded.kind === "refused" && uploaded.errors.some((error) => error.code === "RATE_LIMITED")) {
              return NOT_A_RETRY_LIMIT_LINE;
            }
            if (uploaded.kind !== "uploaded") return pressFaultLine(uploaded);
            setNewCode(null);
            router.push(BACKED_UP);
            return null;
          });
          // This page is over: a landed upload is left to the one standing.
          if (!said && uploaded.kind === "uploaded" && account !== null) {
            for (const tell of standingViews) tell(account);
          }
          return line;
        }}
      />
    );
  }

  if (mode === "create") {
    return (
      <TaskPage
        backHref="/settings"
        backLabel="Back to settings"
        title="Make a recovery code"
        lead="Without a recovery code, losing this device means losing your key. Your sign-in survives, but no one — including CoGra — can bring the key back."
      >
        <div className="mt-8 flex flex-col gap-2">
          {fault !== null && (
            <p role="alert" data-testid="settings_feedback" className="m-0 text-body-medium text-error">
              {fault}
            </p>
          )}
          <button
            type="button"
            data-testid="settings_backup_create"
            onClick={() => void onCreate()}
            aria-busy={busy || undefined}
            aria-disabled={busy || undefined}
            className={`${buttonClassName({ variant: "primary" })} w-full`}
          >
            {slow ? "Creating your recovery code…" : "Create my recovery code"}
          </button>
        </div>
        <p className="m-0 mt-6 text-body-small text-on-surface-variant">
          The code is shown once and never stored. Have somewhere to write it down before you go on.
        </p>
      </TaskPage>
    );
  }

  if (mode === "none" && answer === null) {
    return (
      <TaskPage backHref="/settings" backLabel="Back to settings">
        {readLate ? (
          <p
            role="status"
            className="m-0 pt-2 text-body-medium text-on-surface-variant"
            {...testAttributes(part(PAGE, "loading"))}
          >
            Loading…
          </p>
        ) : (
          unread && (
            <div className="flex flex-col items-start gap-3 pt-2" {...testAttributes(FAULT)}>
              <TransportError testId="settings_backup_unread" message={READ_FAULT} />
              <Button
                testId="settings_backup_retry"
                node={part(FAULT, "retry")}
                variant="outline"
                size="sm"
                selfStart
                onClick={onRetry}
              >
                Retry
              </Button>
            </div>
          )
        )}
      </TaskPage>
    );
  }

  if (mode === "none") {
    const noBackup = madeAt === null;
    // Two facts make a key gone for good, and only together (`key-gone.tsx`).
    if (noBackup && lockLost) {
      return (
        <TaskPage backHref="/settings" backLabel="Back to settings">
          <KeyGonePanel corner="large" testId="settings_backup_no_actor" />
        </TaskPage>
      );
    }
    return (
      <TaskPage backHref="/settings" backLabel="Back to settings">
        <NoticePanel
          title="Your key isn't on this browser"
          help={{ label: "Your key", onOpen: () => setHelpOpen(true) }}
          corner="large"
          testId="settings_backup_no_actor"
        >
          <NoticeLine>
            {noBackup
              ? NO_BACKUP_LINE
              : "Making a new code needs the key itself. Your current recovery code keeps working."}
          </NoticeLine>
          {!noBackup && (
            <Link
              href={`${RESTORE_ROUTE}${restoreQuery("/settings/backup")}`}
              data-testid="settings_backup_restore"
              className={pillClassName({ variant: "inverse", full: true })}
            >
              Restore the key
            </Link>
          )}
        </NoticePanel>
        <h1 className="m-0 mt-6 text-headline-small">{noBackup ? "Make a recovery code" : "A new recovery code"}</h1>
        {!noBackup && (
          <p className="m-0 mt-2 text-body-medium text-on-surface-variant">{replaceLead(madeAt)}</p>
        )}
        <HelpDialog open={helpOpen} onClose={() => setHelpOpen(false)} topic={HELP_TOPICS.yourKey} />
      </TaskPage>
    );
  }

  if (mode === "rekey") {
    return (
      <TaskPage
        backHref="/settings"
        backLabel="Back to settings"
        title="A new recovery code"
        lead={replaceLead(madeAt)}
      >
        <form onSubmit={onRekey} className="flex flex-col" noValidate>
          <div className="mt-8">
            <FormTextField
              label="Current recovery code"
              kind="code"
              mono
              placeholder="XXXXX-XXXXX-XXXXX-XXXXX-XXXXXX"
              enterKeyHint="go"
              value={current}
              onChange={onCurrent}
              error={fieldLine?.text ?? null}
              testId="settings_rekey_code"
            />
          </div>
          <div className="mt-2">
            <QuietNote>
              Lost it? This browser can&apos;t make a new code without the current one. If the Android app holds
              your key, make the new code there.
            </QuietNote>
          </div>
          <div className="mt-4">
            <WaitingCommit
              label="Create a new recovery code"
              busyLabel="Creating a new recovery code…"
              reason="Waiting for your current recovery code"
              waiting={current === ""}
              busy={busy}
              fault={fault}
              testId="settings_backup_rekey"
            />
          </div>
        </form>
        <p className="m-0 mt-6 text-body-small text-on-surface-variant">
          The new code is shown once and never stored. Have somewhere to write it down before you go on — the old
          code keeps working until the new one is confirmed.
        </p>
      </TaskPage>
    );
  }

  return <TaskPage backHref="/settings" backLabel="Back to settings">{null}</TaskPage>;
}
