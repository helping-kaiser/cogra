"use client";

// The profile's "What you sign" moment — one drawing behind both of the
// profile's seals: `ProfileEditSeal` (the edit's fields, and a picture changed
// through the edit) and `AvatarSeal` (the picture alone, from the head's
// change badge). The two boards draw the same page and differ only in what
// they read back: the head row's words, the acts card's one row, and the "?"
// (ProfileEditSeal.jsx, AvatarSeal.jsx; ProfileEditSeal.md, AvatarSeal.md).
//
// WHAT IT READS BACK: the head row (the picture at 64 and its words), one
// acts-card row saying what the change holds, counted 1, the total `1 thing,
// signed`, no all-or-nothing line, and under the card the public-record line.
//
// THE COMMIT (ProfileEditSeal.md:9-49, AvatarSeal.md:13-55; the failure
// pack's masters):
//  · `Sign the change` refuses a second press until the signing answers and
//    never dims; past 200 ms it reads `Signing the change…`, past 5 s the
//    total's subline reads the slow line; no spinner, no progress.
//  · From the press, Back reads `Close` and the X is named `Close`; either,
//    and the arrow, close the seal and the change goes on — its wait under
//    the profile's head, a failure as its row on `Didn't sign`
//    (`profile-change.ts`).
//  · No answer reached the seal: the fault line and `Retry` take the
//    commit's place, everything above the foot as it was. Where the approval
//    may have left, the line says so and `Retry` asks the server first, with
//    or without the key (NetworkError.md:11, :17). An answered fault
//    of the whole act (FORBIDDEN, INTERNAL, SIGNATURE_INVALID, a fieldless
//    BAD_INPUT, EMAIL_NOT_VERIFIED) takes the same foot in its own line
//    (NetworkError.md:13-19), never the no-answer line.
//  · The write rule: `You've reached the signing limit` over its fact, `Not now`
//    back to the seal at rest; never Retry, never the error colour.
//  · Any other refusal, a bug: `This shouldn't have happened` with `Try
//    again`, `Report a problem` and `Not now`, which goes one stage back.
//  · The key not on this browser: the key-absent notice and `Restore the
//    key`, `Not now` back to the seal at rest; nothing kept or signed.
//  · THE UPLOAD GATE (AvatarSeal.md:13-23), where the seal opens with its
//    picture still going up: `Uploading 0 of 1 — signing waits for the
//    picture.` over the foot with the commit live, a press held until the
//    picture is up; a failed upload reads the gate's fault with `Retry` and
//    disables the commit, a held press dropping back to rest; a refused one
//    reads the fact alone, no Retry, the commit disabled and Back the way out.

import Link from "next/link";
import { useRef, useState, type ReactNode } from "react";

import { useReportProblem } from "@/lib/report/report-problem-layer";
import { HelpDialog, HELP_TOPICS } from "@/lib/ui2/help-dialog";
import { HelpDot } from "@/lib/ui2/help-dot";
import { HeaderBar } from "@/lib/ui2/header-bar";
import { NoticeLine, NoticePanel } from "@/lib/ui2/notice-panel";
import { pillClassName, PillButton } from "@/lib/ui2/pill-button";
import { QuietNote } from "@/lib/ui2/quiet-note";
import { ActsCard, actsTotal, SLOW_SIGNING_LINE } from "@/lib/ui2/compose/acts-card";
import { useSlowAnswer, useWaitedPast, SLOW_NETWORK_MS } from "@/lib/ui2/waiting-commit";
import { PINNED_PAGE } from "@/lib/ui2/screen-layer";
import { TransportError } from "@/lib/ui/transport-error";
import { UploadStatusLine } from "@/lib/ui2/compose/upload-notice";
import { UPLOAD_LIMITED } from "@/lib/compose/wizard";
import type { DataNode } from "@/lib/ui/data-node";
import { NO_ANSWER_LINE, NO_WORD_BACK_LINE } from "@/lib/ui/error-messages";
import { KEY_ABSENT_TITLE, NO_BACKUP_LINE } from "@/lib/ui/key-absent-notice";
import { KeyGoneOr, SealKeyGoneNotice } from "@/lib/ui/key-gone";
import { RESTORE_ROUTE } from "@/lib/identity/key-custody-routes";
import { restoreQuery } from "@/lib/ui/restore-origin";
import {
  closeProfileChangeSeal,
  signProfileChange,
  type ProfileChangeOutcome,
  type ProfileChangeRowSeed,
  type SignedChange,
  type SigningProgress,
} from "@/lib/profile/profile-change";
import { holdAccount } from "@/lib/profile/account-hold";
import { tokenStore } from "@/lib/session/token-store";

/** The reader's own profile, where every profile change is begun. */
const PROFILE_HOME = "/profile";

export const SEAL_TITLE = "What you sign";
export const SEAL_LEAVE = "Leave";
export const SIGN_THE_CHANGE = "Sign the change";
export const SIGNING_THE_CHANGE = "Signing the change…";
export const PUBLIC_RECORD_LINE =
  "Every change to your profile is signed in your name and stays in your public record.";
/** The failure pack's words (copy-voice, *Faults by code*), the profile seals' clause. */
export const OFFLINE_LINE = NO_ANSWER_LINE;
export const WRITE_RULE_TITLE = "You've reached the signing limit";
export const WRITE_RULE_FACT =
  "Only so much can be signed in a short time. Nothing was signed.";
export const BUG_TITLE = "This shouldn't have happened";
export const BUG_FACT =
  "That's a fault on our side, not yours. Nothing was signed, and telling us helps us fix it.";

type Foot =
  | { readonly kind: "rest" }
  | { readonly kind: "signing" }
  | { readonly kind: "offline"; readonly noWordBack?: true }
  | { readonly kind: "notThrough"; readonly line: string }
  | { readonly kind: "writeRule" }
  | { readonly kind: "bug" }
  | { readonly kind: "keyAbsent" };

/** The upload gate's reading, where the seal waits on its picture. */
export type SealGate = {
  readonly reading: "uploading" | "upload-failed" | "upload-refused";
  /**
   * The failed reading met the rate limit: the gate reads the limit sentence
   * before `Signing waits for it.`, Retry staying (AvatarSeal.md,
   * ProfileEditSeal.md; round 88 lane E). The node keeps the failed key, as the
   * boards draw the `upload-limited` state with the failed foot.
   */
  readonly limited?: boolean;
  /** The failed reading's Retry: the upload starts again. */
  readonly onRetry: () => void;
  /** The registered gate (`avatarSeal.gate`), keyed by the reading. */
  readonly node?: string;
};

/** What one of the profile's seals reads back; the rest is the drawing both share. */
export type ChangeSealReading = {
  /** The test-id stem every part of this seal is named under. */
  readonly testId: string;
  /** The head row's words beside the picture. */
  readonly head: string;
  /** The acts card's one row. */
  readonly row: { readonly label: string; readonly value: string; readonly countNoun: string };
  /** The header's "?": its spoken name and its topic. */
  readonly help: { readonly label: string; readonly topic: keyof typeof HELP_TOPICS };
};

export function ChangeSeal({
  reading,
  avatar,
  hasKey,
  owner: ownerOf,
  stillTheirs,
  onPress,
  sign,
  signed,
  onTaken,
  onBack,
  onLeave,
  onRestoreKey,
  onClosed,
  gate = null,
  row,
}: {
  reading: ChangeSealReading;
  /** The upload gate, while the change's picture is not up yet; null once it is. */
  gate?: SealGate | null;
  /** What the change sets, for the head to wear once it is taken (`signed-profile.ts`). */
  signed?: SignedChange;
  /** The head row's picture, as the change will set it. */
  avatar: ReactNode;
  /** Whether the signing key is on this browser, asked at the press. */
  hasKey: () => Promise<boolean>;
  /**
   * The account the change is of: the one its screen was opened as, whichever
   * is active as the seal opens. Asked at the press.
   */
  owner: () => string | null;
  /** Whether what the seal holds is still the active account's to sign, by its screen's own rule. */
  stillTheirs: () => boolean;
  /**
   * A press stands from here on, and what it waits on is the change's; false
   * once the seal refused it, in the same turn, and that is the screen's again.
   */
  onPress?: (stands: boolean) => void;
  /** One signing of the change; it tells the store its upload and its prepare as they answer. */
  sign: (progress: SigningProgress) => Promise<ProfileChangeOutcome>;
  /** What the change's row on `Didn't sign` names and keeps, should it be closed and not go through. */
  row?: ProfileChangeRowSeed;
  /** The change was taken while the seal was open. */
  onTaken: () => void;
  /** One stage back, to where the change was made, as it was left. */
  onBack: () => void;
  /** Leaves the flow; nothing signed. */
  onLeave: () => void;
  /**
   * The key-absent notice's `Restore the key` is leaving for the restore: told
   * only when this page is left, never for a link opened in another tab
   * (Next's `onNavigate`).
   */
  onRestoreKey?: () => void;
  /** The seal was closed while its change signs: the change goes on. */
  onClosed: () => void;
}) {
  const id = reading.testId;
  const [foot, setFoot] = useState<Foot>({ kind: "rest" });
  const [help, setHelp] = useState<"change" | "key" | null>(null);
  /** The bug notice's `Report a problem`: the one report page, over this seal (ReportProblem.md:3,31). */
  const { openReport, reportLayer } = useReportProblem();
  const signing = foot.kind === "signing";
  const slowAnswer = useSlowAnswer(signing);
  const slowNetwork = useWaitedPast(signing, SLOW_NETWORK_MS);

  // A failed or refused upload is the one thing that disables the commit.
  const gateShut = gate !== null && gate.reading !== "uploading";

  // Held from the press until its signing answers: `signing` stands only once
  // the key has been read, and a second press before that would sign twice.
  const pressing = useRef(false);
  const press = async () => {
    // Refuses a second press until the signing answers; never dims.
    if (signing || gateShut || pressing.current) return;
    pressing.current = true;
    try {
      await signOnce();
    } finally {
      pressing.current = false;
    }
  };
  const signOnce = async () => {
    const mayHaveLeft = foot.kind === "offline" && foot.noWordBack === true;
    // ANOTHER ACCOUNT'S PRESS IS NOT THIS CHANGE'S, and stops before anything
    // is marked, dropped or signed: a press supersedes the older changes of
    // the account active at it. The line on the seal stays or is the fault's.
    const refuse = () => setFoot(mayHaveLeft ? foot : { kind: "offline" });
    // Kept from here on: the screen may be gone when the signing answers.
    const owner = ownerOf();
    if (tokenStore.activeAccountId() !== owner || !stillTheirs()) {
      refuse();
      return;
    }
    // FROM HERE THE PRESS DECIDES BY ITS OWN HOLD: the change goes on when the
    // screen is gone, and the screen's hold with it, while the key is read
    // (ProfileEditSeal.md:41, :81; AvatarSeal.md:73).
    const account = holdAccount();
    let stands = false;
    let keyHere: boolean;
    onPress?.(true);
    try {
      keyHere = await hasKey();
      if (!account.still()) {
        refuse();
        return;
      }
      if (!keyHere && !mayHaveLeft) {
        setFoot({ kind: "keyAbsent" });
        return;
      }
      stands = true;
    } finally {
      account.release();
      if (!stands) onPress?.(false);
    }
    setFoot({ kind: "signing" });
    const outcome = await signProfileChange(sign, { signed, row });
    // Taken under another account, the seal goes and says nothing of it: its
    // own account's profile and feed show the change.
    if (outcome.kind === "taken") (tokenStore.activeAccountId() === owner ? onTaken : onClosed)();
    // EXPIRED BEFORE IT WAS TAKEN: the seal closes and the feed's `Your
    // profile change didn't land` stands, never the bug notice
    // (ProfileEditSeal.md, jakob 2026-12-04 question 14).
    else if (outcome.kind === "expired") onClosed();
    // The held press dropped with its upload: the commit and Back read as
    // before the press, nothing signed (AvatarSeal.md:21).
    else if (outcome.kind === "dropped") setFoot({ kind: "rest" });
    // Asked without the key and known never to have gone: signing needs it now.
    else if (!keyHere && outcome.kind === "offline" && outcome.noWordBack !== true) setFoot({ kind: "keyAbsent" });
    else setFoot(outcome);
  };

  // From the press, every way out only closes the seal; the act goes on.
  const close = () => {
    closeProfileChangeSeal();
    onClosed();
  };
  const back = signing ? close : onBack;
  const leave = signing ? close : onLeave;
  const rest = () => setFoot({ kind: "rest" });

  return (
    <main data-testid={id} className={`mx-auto flex ${PINNED_PAGE} w-full max-w-2xl flex-col bg-surface text-on-surface`}>
      <HeaderBar
        title={SEAL_TITLE}
        backLabel={signing ? "Close" : "Back a step"}
        onBack={back}
        onLeave={leave}
        leaveLabel={signing ? "Close" : SEAL_LEAVE}
        help={<HelpDot ariaLabel={reading.help.label} onOpen={() => setHelp("change")} testId={`${id}-help`} />}
        testId={`${id}-header`}
        focusTitle
      />
      <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto *:shrink-0 px-6 pb-6 pt-2">
        <div className="flex items-center gap-3">
          {avatar}
          <span className="flex flex-1 flex-col gap-0.5 text-label-large">{reading.head}</span>
        </div>

        <ActsCard
          rows={[{ ...reading.row, count: 1, testId: `${id}-row` }]}
          total={actsTotal(1)}
          note={slowNetwork ? SLOW_SIGNING_LINE : null}
          noteTone={slowNetwork ? "slow" : "quiet"}
          testId={`${id}-acts`}
        />

        <QuietNote testId={`${id}-record`}>{PUBLIC_RECORD_LINE}</QuietNote>

        <div className="flex-1" />

        {foot.kind === "keyAbsent" ? (
          <KeyGoneOr gone={<SealKeyGoneNotice testIdPrefix={id} onNotNow={rest} />}>
            {(noBackup) => (
              <>
                <NoticePanel
                  title={KEY_ABSENT_TITLE}
                  help={{ label: "Your key", onOpen: () => setHelp("key"), testId: `${id}-key-help` }}
                  testId={`${id}-key-absent`}
                >
                  {/* THE RESTORE RETURNS TO THE PROFILE the change was begun from,
                      never to this seal (AvatarSeal.md:61, ProfileEditSeal.md:71,
                      Restore.md:39; jakob 2026-12-16, point 9). */}
                  {noBackup ? (
                    <NoticeLine>{NO_BACKUP_LINE}</NoticeLine>
                  ) : (
                    <Link
                      href={`${RESTORE_ROUTE}${restoreQuery(PROFILE_HOME)}`}
                      onNavigate={onRestoreKey}
                      data-testid={`${id}-restore`}
                      className={pillClassName({ variant: "inverse", full: true })}
                    >
                      Restore the key
                    </Link>
                  )}
                </NoticePanel>
                <PillButton testId={`${id}-not-now`} variant="text" full onClick={rest}>
                  Not now
                </PillButton>
              </>
            )}
          </KeyGoneOr>
        ) : foot.kind === "offline" || foot.kind === "notThrough" ? (
          <div className="flex flex-col gap-2">
            <TransportError
              testId={`${id}-offline`}
              message={foot.kind === "notThrough" ? foot.line : foot.noWordBack === true ? NO_WORD_BACK_LINE : OFFLINE_LINE}
            />
            <PillButton testId={`${id}-retry`} variant="outlined" full onClick={() => void press()}>
              Retry
            </PillButton>
            <PillButton testId={`${id}-back`} variant="text" full onClick={onBack}>
              Back
            </PillButton>
          </div>
        ) : foot.kind === "writeRule" ? (
          // A rule working as meant: the tertiary panel, never the error colour,
          // and no Retry.
          <>
            <NoticePanel title={WRITE_RULE_TITLE} testId={`${id}-write-rule`}>
              <NoticeLine>{WRITE_RULE_FACT}</NoticeLine>
            </NoticePanel>
            <PillButton testId={`${id}-not-now`} variant="text" full onClick={rest}>
              Not now
            </PillButton>
          </>
        ) : foot.kind === "bug" ? (
          <>
            <NoticePanel title={BUG_TITLE} testId={`${id}-bug`}>
              <NoticeLine>{BUG_FACT}</NoticeLine>
              <PillButton testId={`${id}-try-again`} variant="inverse" full onClick={() => void press()}>
                Try again
              </PillButton>
            </NoticePanel>
            <div className="flex flex-col">
              <PillButton testId={`${id}-report`} variant="text" full onClick={openReport}>
                Report a problem
              </PillButton>
              <PillButton testId={`${id}-not-now`} variant="text" full onClick={onBack}>
                Not now
              </PillButton>
            </div>
          </>
        ) : (
          <>
          {/* The gate stands over the foot, the column's 16 between them (AvatarSeal.jsx). */}
          {gate !== null && <Gate gate={gate} testId={`${id}-gate`} />}
          <div className="flex flex-col gap-2">
            <PillButton testId={`${id}-sign`} full disabled={gateShut} onClick={() => void press()}>
              {signing && slowAnswer ? SIGNING_THE_CHANGE : SIGN_THE_CHANGE}
            </PillButton>
            <PillButton testId={`${id}-back`} variant="text" full onClick={back}>
              {signing ? "Close" : "Back"}
            </PillButton>
          </div>
          </>
        )}
      </div>

      <HelpDialog
        open={help !== null}
        onClose={() => setHelp(null)}
        topic={help === "key" ? HELP_TOPICS.yourKey : HELP_TOPICS[reading.help.topic]}
        testId={`${id}-help-dialog`}
      />
      {reportLayer}
    </main>
  );
}

/** The gate over the foot, in its reading (UploadNotice.jsx `UploadStatusLine`). */
function Gate({ gate, testId }: { gate: SealGate; testId: string }) {
  const node: DataNode | undefined = gate.node === undefined ? undefined : { path: gate.node, key: gate.reading };
  if (gate.reading === "upload-refused") return <UploadStatusLine done={0} total={1} refused testId={testId} node={node} />;
  if (gate.reading === "upload-failed") {
    return (
      <UploadStatusLine
        done={0}
        total={1}
        failed
        message={gate.limited === true ? UPLOAD_LIMITED : undefined}
        onRetry={gate.onRetry}
        testId={testId}
        node={node}
      />
    );
  }
  return <UploadStatusLine done={0} total={1} media="pictures" testId={testId} node={node} />;
}
