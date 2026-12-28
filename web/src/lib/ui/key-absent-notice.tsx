"use client";

// THE PAD'S KEY NOTICE (PadKeyAbsent.md, KeyElsewhereNoBackup.md) — what
// stands where the landing line and the actions would when the signing key is
// not on this device: `NoticePanel` in the tertiary container, never the error
// colour, with its own "?" opening the Your key text, then `Keep it pending,
// restore later` under it. No Set, no Cancel, no Walk it back.
//
// WITH NO BACKUP there is nothing to restore from yet: the notice drops
// `Restore the key` and its restore line reads the no-backup sentence
// instead, and `Keep it pending, restore later` stays — a pick kept here can
// still be signed the day the key arrives.
//
// WITH THE KEY GONE FOR GOOD nothing waits: `KeyGoneOr` stands the account's
// own words here instead, with no "?", no restore and nothing to keep
// (PadKeyAbsent.md:61-65).
//
// ONE DRAWING FOR BOTH OF THE CONTROL'S CONSIDERED SURFACES: the pad, and the
// alternates that replace it everywhere for a reader whose input is sliders or
// typed values (§8.6) — `StanceAlternates`' `keyAbsent` state (round 24)
// carries the pad's notice exactly as `PadKeyAbsent` draws it, where the
// landing line and the action row were, and `Keep it pending, restore later`
// under it (PadKeyAbsent.md:23).

import Link from "next/link";

import { NoticeLine, NoticePanel } from "@/lib/ui2/notice-panel";
import { pillClassName, PillButton } from "@/lib/ui2/pill-button";
import { buttonClassName } from "./button";
import { KeyGoneOr, KeyGonePanel, SealKeyGoneNotice } from "./key-gone";
import { RESTORE_ROUTE } from "@/lib/identity/key-custody-routes";
import { restoreQuery, useRestoreQuery } from "./restore-origin";

export const KEY_ABSENT_TITLE = "Your key isn't on this browser";
export const KEY_ABSENT_PAD_LINE =
  "Signing needs your key, which isn't in this browser — the write waits as pending.";
export const KEY_ABSENT_RESTORE_LINE = "Restore the key with your recovery code to finish.";
/** The no-backup sentence, the same on every key-absent notice (KeyElsewhereNoBackup.md:7). */
export const NO_BACKUP_LINE =
  "This account has no backup, so the key can't be brought here yet. Make a recovery code on the device that holds it, then restore it here. Until then, anything you sign waits as pending.";
export const KEEP_PENDING = "Keep it pending, restore later";

export function KeyAbsentNotice({
  testIdPrefix,
  backedUp,
  onHelp,
  onKeep,
}: {
  testIdPrefix: string;
  /** False only when the account is known to have no backup. */
  backedUp: boolean | null;
  onHelp: () => void;
  onKeep: () => void;
}) {
  const noBackup = backedUp === false;
  // The restore returns to the page the pad stands on (Restore.md:39).
  const restoreFrom = useRestoreQuery();
  return (
    <KeyGoneOr gone={<KeyGonePanel testId={`${testIdPrefix}-key-absent`} />}>
      <NoticePanel
        title={KEY_ABSENT_TITLE}
        help={{ label: "Your key", onOpen: onHelp, testId: `${testIdPrefix}-key-help` }}
        testId={`${testIdPrefix}-key-absent`}
      >
        <NoticeLine>{KEY_ABSENT_PAD_LINE}</NoticeLine>
        <NoticeLine>{noBackup ? NO_BACKUP_LINE : KEY_ABSENT_RESTORE_LINE}</NoticeLine>
        {!noBackup && (
          <Link
            href={`${RESTORE_ROUTE}${restoreFrom}`}
            data-testid={`${testIdPrefix}-restore`}
            className={pillClassName({ variant: "inverse", full: true })}
          >
            Restore the key
          </Link>
        )}
      </NoticePanel>
      <button
        type="button"
        data-testid={`${testIdPrefix}-keep-pending`}
        onClick={onKeep}
        className={`w-full ${buttonClassName({ variant: "text" })}`}
      >
        {KEEP_PENDING}
      </button>
    </KeyGoneOr>
  );
}

/**
 * THE KEY-ABSENT SEAL AT AN EDIT (EditCompose.md:135, CommentEdit.md:147, CommentEditVideo.md:93;
 * round 87, jakob 2026-12-11): pressing `Sign the edit` with the key not on
 * this browser stages and signs nothing; the key's notice stands in the
 * commit's place, `Restore the key` inside it, and `Not now` its way out back
 * to the edit with the changes as they were. An edit keeps no draft, so never
 * `Keep the draft, restore later`. The profile seal's own notice
 * (`change-seal.tsx`), at edit scale. An account that can never sign again
 * reads its own words over the same `Not now` (CommentEdit.md:195), and one with
 * no backup the no-backup sentence and no restore (KeyElsewhereNoBackup.md:17).
 */
export function EditKeyAbsentNotice({
  onHelp,
  onNotNow,
  testIdPrefix,
  line,
  restoreFrom = null,
  onRestore,
}: {
  /** Opens `Your key`. */
  onHelp: () => void;
  /** The notice goes and the edit stands again with the changes as they were. */
  onNotNow: () => void;
  testIdPrefix: string;
  /** What the act cannot wait for, over the restore; the no-backup sentence takes its place (ReplyKeyAbsent.md:3, :13). */
  line?: string;
  /**
   * Where the restore returns (Restore.md:39): the edit's own address, so a
   * restored key comes back to this seal with the edit intact (CommentEdit.md,
   * its last line). Null returns as before.
   */
  restoreFrom?: string | null;
  /** Runs as the door is taken, before the page leaves: the edit holds its state. */
  onRestore?: () => void;
}) {
  return (
    <KeyGoneOr gone={<SealKeyGoneNotice testIdPrefix={testIdPrefix} onNotNow={onNotNow} />}>
      {(noBackup) => (
        <>
          <NoticePanel
            title={KEY_ABSENT_TITLE}
            help={{ label: "Your key", onOpen: onHelp, testId: `${testIdPrefix}-key-help` }}
            testId={`${testIdPrefix}-key-absent`}
          >
            {!noBackup && line !== undefined && <NoticeLine>{line}</NoticeLine>}
            {noBackup ? (
              <NoticeLine>{NO_BACKUP_LINE}</NoticeLine>
            ) : (
              <Link
                href={restoreFrom === null ? RESTORE_ROUTE : `${RESTORE_ROUTE}${restoreQuery(restoreFrom)}`}
                onClick={onRestore}
                data-testid={`${testIdPrefix}-restore`}
                className={pillClassName({ variant: "inverse", full: true })}
              >
                Restore the key
              </Link>
            )}
          </NoticePanel>
          <PillButton testId={`${testIdPrefix}-not-now`} variant="text" full onClick={onNotNow}>
            Not now
          </PillButton>
        </>
      )}
    </KeyGoneOr>
  );
}
