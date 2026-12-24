"use client";

// AN ACCOUNT THAT CAN NEVER SIGN AGAIN (FeedLockLost.md:27-:37; ComposeKeyAbsent
// and PadKeyAbsent, `keyIs` = `gone`): the standing card's title and sentences,
// on the feed's card and in the key notice's place at every signing door.
//
// TWO FACTS MAKE THE STATE, AND ONLY TOGETHER. This browser keeps that the
// account's key went with a dead lock here (`security-notices.ts`), for an
// account with a backup too; the server says whether a backup exists. Until it
// has said there is none, and where that read failed, the ordinary key notice
// stands: a key said to be gone for good while a backup holds it would be false.

import Link from "next/link";
import { useEffect, useState, useSyncExternalStore, type ReactNode } from "react";

import { useActiveAccountId } from "@/lib/session/provider";
import { securityNotices, type SecurityNotices } from "@/lib/session/security-notices";
import { useOptionalStanceData } from "@/lib/stance/provider";
import { NoticeLine, NoticePanel } from "@/lib/ui2/notice-panel";
import { PillButton } from "@/lib/ui2/pill-button";
import { TaskCard } from "@/lib/ui2/task-card";

import { buttonClassName } from "./button";
import { part, testAttributes, type DataNode } from "./data-node";

const KEY_GONE_TITLE = "This account can't sign anymore";
const KEY_GONE_LINE =
  "Its only key is gone, and CoGra can never reissue it. You can still sign in and read, change your password and remove what you posted — or delete the account.";

/** This browser's half: the active account's key went with a dead lock here. A backup may still hold it. */
export function useKeyWentWithItsLock(notices: SecurityNotices = securityNotices): boolean {
  return useSyncExternalStore(notices.subscribe, notices.keyGone, () => false);
}

/**
 * The server's half: whether the active account has a backup, asked only while
 * `asked`. Its answer counts for the account it was asked of alone; null while
 * it has not answered, and where the read failed.
 */
export function useBackedUp(asked: boolean): boolean | null {
  const data = useOptionalStanceData();
  const account = useActiveAccountId();
  const [answer, setAnswer] = useState<{ account: string | null; backedUp: boolean | null } | null>(null);
  useEffect(() => {
    if (!asked || data === null) return undefined;
    let live = true;
    void data.keyBackedUp().then((backedUp) => {
      if (live) setAnswer({ account, backedUp });
    });
    return () => {
      live = false;
    };
  }, [asked, data, account]);
  return asked && answer !== null && answer.account === account ? answer.backedUp : null;
}

/**
 * Whether the active account can never sign again, for a surface whose key is
 * away from this browser (`keyAway`). The server is asked only once this
 * browser's half stands; an unread or failed answer is false.
 */
export function useKeyGone(keyAway: boolean): boolean {
  return useBackedUp(useKeyWentWithItsLock() && keyAway) === false;
}

/** A key-absent notice, or one that reads by whether the server says there is no backup (KeyElsewhereNoBackup.md:17). */
type KeyAbsentReading = ReactNode | ((noBackup: boolean) => ReactNode);

const read = (notice: KeyAbsentReading, noBackup: boolean) =>
  typeof notice === "function" ? notice(noBackup) : notice;

/**
 * Stands in a key-absent notice's place: `gone` where the account can never
 * sign again, the notice itself (`children`) otherwise. A notice that reads by
 * the backup takes the same answer; unread or failed, it keeps its restore.
 */
export function KeyGoneOr({ gone, children }: { gone: ReactNode; children: KeyAbsentReading }) {
  const lost = useKeyWentWithItsLock();
  const answerable = useOptionalStanceData() !== null;
  if (!answerable || (!lost && typeof children !== "function")) return read(children, false);
  return (
    <AskedOfTheServer lost={lost} gone={gone}>
      {children}
    </AskedOfTheServer>
  );
}

function AskedOfTheServer({ lost, gone, children }: { lost: boolean; gone: ReactNode; children: KeyAbsentReading }) {
  const noBackup = useBackedUp(true) === false;
  return lost && noBackup ? gone : read(children, noBackup);
}

/** The words in the key notice's panel: no "?", no control (ComposeKeyAbsent.md:23, PadKeyAbsent.md:61). */
export function KeyGonePanel({
  corner,
  node,
  testId,
}: {
  corner?: "medium" | "large";
  node?: DataNode;
  testId?: string;
}) {
  return (
    <NoticePanel title={KEY_GONE_TITLE} corner={corner} node={node} testId={testId}>
      <NoticeLine>{KEY_GONE_LINE}</NoticeLine>
    </NoticePanel>
  );
}

/** The panel at an edit's or a change's seal, over its `Not now` (EditCompose.md:135, CommentEdit.md:147, ProfileEditSeal.md:67). */
export function SealKeyGoneNotice({ testIdPrefix, onNotNow }: { testIdPrefix: string; onNotNow: () => void }) {
  return (
    <>
      <KeyGonePanel testId={`${testIdPrefix}-key-absent`} />
      <PillButton testId={`${testIdPrefix}-not-now`} variant="text" full onClick={onNotNow}>
        Not now
      </PillButton>
    </>
  );
}

/**
 * The standing card (FeedLockLost.md:27-:35): the feed card's own ground, never
 * the notice's olive, its one door `Delete account`, and no way to put it away.
 */
export function KeyGoneCard({ node, testId }: { node?: DataNode; testId?: string }) {
  return (
    <TaskCard title={KEY_GONE_TITLE} body={KEY_GONE_LINE} node={node} testId={testId}>
      <Link
        href="/settings/delete"
        className={buttonClassName({ variant: "outline", selfStart: true })}
        {...testAttributes(part(node, "deleteAccount"))}
      >
        Delete account
      </Link>
    </TaskCard>
  );
}
