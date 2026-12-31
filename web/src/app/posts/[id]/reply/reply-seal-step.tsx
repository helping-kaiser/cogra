"use client";

// ReplySeal / ReplyCited / ReplyCitedMany / ReplySealKeyAbsent — the reply's
// last screen, where every act is named with its price before anything is
// signed (`_shared.jsx` `ReplySealBody`).
//
// ONE SURFACE, THE SYSTEM'S OWN MASTERS. The quiet line that says what is
// answered, the acts card (`ActsCard`: the comment, the staged tags and
// citations, then the two action rows, the total and its slow
// subline), the three fact rows (`FactRow`), the note that replying signs an
// opinion, and the foot. A comment's seal is also its details stage, so the
// action rows ride along in every state — what could still be added, lined up
// with what has been (ReplyCitedMany.md:7).
//
// THE ACTION ROWS OPEN THE PICKERS (round 27, seam 253: "the reply composer
// opens the pickers"): `+ Add a tag` raises `TagPicker` and `+ Cite something`
// raises `ReferencePicker`, each standing in the composer's place as the
// edits' do — the seal hands the opening up to the wizard, which owns the
// dialog the picker stands in.
//
// THE SENSITIVE ROW IS THE BOARD'S THIRD FACT ROW — "Sensitive · Not marked ·
// Mark" (`_shared.jsx`), opening the same `ComposeSensitive` sheet the post
// seal and the comment editor open (design backlog item 25.4).
//
// WHILE IT SIGNS, IT HOLDS THE READER AS THE POST'S SEAL DOES (`ReplySeal.jsx`,
// SealSigning.md, ReplySealUploading.md): the commit is inert from the press,
// never dimmed, and every row's door refuses with it; past 200ms it reads
// `Signing comment…` and every way out refuses a press; past 5s the subline
// under the total says the network is slow. A press made while the reply's
// bytes still move is HELD — the commit stays enabled through the gate, and
// only a failed upload closes it, the gate line's fault reading saying why.
//
// WHAT BECAME OF THE PRESS IS THE FOOT'S, at comment scale (ReplySeal.md:19-21,
// the post seal's failure pack): no answer at all puts the fault line, an
// outlined Retry and Back in the commit's place; the write rule puts its notice
// there, its fact ending on what is true of a reply — `your reply is still
// here.` — and `Not now` under it; a staged act refused whose target landed
// puts the bug notice there, with Try again, Report a problem and Discard the
// reply. A cited post that never landed is said on its own row instead, and
// the commit stays. Everything above the foot stays as it was.
//
// ONCE THE REPLY ITSELF IS OUT and a tag or a citation of it is not
// (ReplySeal.md:53-57), the landed rows read `Landed`, the total and the commit
// count the rest, the notice drops its claim, and Close is the way out.

import { BottomSheet } from "@/lib/ui2/bottom-sheet";
import { PillButton } from "@/lib/ui2/pill-button";
import { FactRow } from "@/lib/ui2/fact-row";
import { NoticeLine, NoticePanel } from "@/lib/ui2/notice-panel";
import { QuietNote } from "@/lib/ui2/quiet-note";
import {
  ActsCard,
  actsTotal,
  signTheRest,
  SLOW_SIGNING_LINE,
  type ActsAction,
  type ActsRow,
} from "@/lib/ui2/compose/acts-card";
import { CitedSheet } from "@/lib/ui2/compose/cited-sheet";
import { CITATION_FAMILY, PairSheet } from "@/lib/ui2/compose/pair-sheet";
import { TagsSheet } from "@/lib/ui2/compose/tags-sheet";
import { manageTagsLabel, useSealTagsFold } from "@/lib/ui2/compose/seal-tags";
import { ParkedPad } from "@/lib/ui2/compose/parked-pad";
import { SensitiveSheet } from "@/lib/ui2/compose/sensitive-sheet";
import { StagedStance } from "@/lib/ui2/compose/staged-stance";
import { StancePad } from "@/lib/ui2/compose/stance-pad";
import { UploadStatusLine } from "@/lib/ui2/compose/upload-notice";
import { LIMIT_LINE } from "@/lib/ui/error-messages";
import { NO_BACKUP_LINE } from "@/lib/ui/key-absent-notice";
import { KeyGoneOr, KeyGonePanel } from "@/lib/ui/key-gone";
import { LicenseRows } from "@/lib/ui/license-rows";
import { TransportError } from "@/lib/ui/transport-error";
import {
  PART_LANDED_BUG_FACT,
  restOf,
  retryLineOf,
  slotOf,
  type PartLanded,
  type SealFault,
} from "@/lib/compose/seal-fault";
// The one sentence per noun a refused citation reads, shared with the post
// seal and the comment edit rather than spelled a third time.
import { unlandedCitationLine } from "@/app/(app)/compose/wizard/seal-step";
import type { StancePair } from "@/lib/stance/model";
import { licenseName, type License } from "@/lib/license";
import type { TagDraft } from "@/lib/topics/draft";
import type { ReferenceDraft } from "@/lib/references/draft";
import {
  replyActLabel,
  replySummary,
  sealLimited,
  signedActions,
  type ReplyState,
  type SealUploads,
} from "@/lib/compose/reply-wizard";
import { UPLOAD_LIMITED } from "@/lib/compose/wizard";

export type ReplySheet = "none" | "license" | "stance" | "tags" | "cited" | "pair" | "sensitive";

/** The note under the fact rows (ReplySeal.md:7; `_shared.jsx` `ReplySealBody`). */
export const REPLYING_SIGNS_AN_OPINION = "Replying also signs an opinion on what it answers.";

/** The reply-scale key notice's line (ReplySealKeyAbsent.md:3). */
export const REPLY_KEY_ABSENT_LINE = "A reply can't wait as pending — restore the key to sign this one.";

/**
 * `WRITE_RULE_FAILED` on a reply's seal (copy-voice, *Faults by code*;
 * WriteRuleFailed.md:25): a reply keeps no draft, so the fact's last clause is
 * what is true here.
 */
export const REPLY_WRITE_RULE_TITLE = "You've reached the signing limit";
export const REPLY_WRITE_RULE_FACT =
  "Only so much can be signed in a short time. Nothing was signed — your reply is still here.";

/** The bug notice, in the failure pack's blessed words (SealFaultBug.md:3). */
export const REPLY_BUG_TITLE = "This shouldn't have happened";
export const REPLY_BUG_FACT =
  "That's a fault on our side, not yours. Nothing was signed, and telling us helps us fix it.";

const CLOSE_GLYPH =
  "M19 6.41 17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12z";

export function ReplySealStep({
  state,
  sheet,
  stagedStance,
  blocked,
  uploads,
  signing,
  swapped,
  slow,
  keyOnDevice,
  fault,
  landed,
  tagErrors,
  referenceErrors,
  onSheet,
  onLicense,
  onStagedStance,
  onSetStance,
  onTags,
  onReferences,
  onOpenTagPicker,
  onOpenReferencePicker,
  onSensitive,
  onSensitiveReason,
  onSensitiveHelp,
  onKeyHelp,
  onSign,
  onRetry,
  onRetryUploads,
  onWriteRuleHelp,
  onNotNow,
  onReport,
  onBack,
  onDiscard,
  onRestoreKey,
  onClose,
}: {
  state: ReplyState;
  sheet: ReplySheet;
  /** What the pad has under the finger — staged, not set, until Set. */
  stagedStance: StancePair;
  /** Why the commit is closed, or null when it may be pressed (`sealClosed`). */
  blocked: string | null;
  /** The gate line's reading (`sealUploads`). */
  uploads: SealUploads;
  /** A press waits or is in flight: the commit refuses a second one, and every row a change. */
  signing: boolean;
  /** Past 200ms since the press: the label reads its participle and the ways out lock. */
  swapped: boolean;
  /** Past 5s since the press: the acts card's subline says so. */
  slow: boolean;
  keyOnDevice: boolean | null;
  /** What became of the last press, when it did not leave the seal. */
  fault: SealFault | null;
  /** What landed of the press once the reply itself did; null while it did not. */
  landed: PartLanded | null;
  /** A refused tag's words, by its place in the staged set. */
  tagErrors?: Readonly<Record<number, string>>;
  /** A refused citation's words, by its place in the staged set. */
  referenceErrors?: Readonly<Record<number, string>>;
  onSheet: (next: ReplySheet) => void;
  onLicense: (next: License) => void;
  onStagedStance: (next: StancePair) => void;
  onSetStance: () => void;
  onTags: (next: readonly TagDraft[]) => void;
  onReferences: (next: readonly ReferenceDraft[]) => void;
  /** `+ Add a tag`: the tag picker, in the composer's place. */
  onOpenTagPicker: () => void;
  /** `+ Cite something`: the citation picker, in the composer's place. */
  onOpenReferencePicker: () => void;
  onSensitive: (next: boolean) => void;
  onSensitiveReason: (next: string) => void;
  onSensitiveHelp: () => void;
  /** The key notice's own "?" (ReplySealKeyAbsent.md:5). */
  onKeyHelp: () => void;
  onSign: () => void;
  /** The offline fault's Retry and the bug notice's Try again: the same signing, asked again. */
  onRetry: () => void;
  /** The failed upload's Retry: the gate runs again, and nothing signs until the next press. */
  onRetryUploads: () => void;
  /** The write rule notice's own "?" — `Why signing waits`, the reply's clause. */
  onWriteRuleHelp: () => void;
  /** `Not now` under the write rule's notice: the notice goes and the seal stands again. */
  onNotNow: () => void;
  /** `Report a problem` under the bug notice. */
  onReport: () => void;
  onBack: () => void;
  /** `Discard the reply` under the key notice and the bug notice — the wizard's own leave, asking first. */
  onDiscard: () => void;
  onRestoreKey: () => void;
  /** `Close` once the reply itself landed: the rest is left as a row on Didn't sign. */
  onClose: () => void;
}) {
  const acts = landed === null ? signedActions(state) : restOf(landed);
  const tagsSlot = slotOf(landed?.tags, state.tags.length);
  const citedSlot = slotOf(landed?.references, state.references.length);
  const tagsFold = useSealTagsFold(state.tags.map((tag) => tag.name));
  // Inert for the label swap's duration, never dimmed (SealSigning.md): a press
  // on the way out does nothing then.
  const guard = (act: () => void) => () => {
    if (!swapped) act();
  };
  // A fact's action and a row's door are inert from the press itself, undimmed
  // too: what they opened would change the reply a waiting press signs.
  const guardRow = (act: () => void) => () => {
    if (!signing) act();
  };

  const removeReference = (targetId: string) =>
    onReferences(state.references.filter((reference) => reference.targetId !== targetId));
  const removeTag = (name: string) => onTags(state.tags.filter((tag) => tag.name !== name));

  const rows: (ActsRow | ActsAction)[] = [
    {
      label: "Comment",
      value: <span data-testid="reply-act-comment">{replyActLabel(state.target)}</span>,
      count: 1,
      countNoun: "comment",
      landed: landed !== null,
      testId: "reply-seal-comment",
    },
  ];
  // THE STAGED TAGS READ BACK AS THE POST SEAL'S DO (`ComposeSealTagged`): the
  // chips while the row holds them whole, past that their count, the row the
  // door to the sheet that lists them (`sealTagsRow`'s measured fold, round
  // 62: one tag too long for the slot reads `1 tag`). A refused tag is said on
  // its row.
  const refusedTag = firstRefused(state.tags, tagErrors);
  const tagFault =
    refusedTag === null
      ? undefined
      : {
          message: refusedTag.message,
          onRemove: guardRow(() => removeTag(refusedTag.item.name)),
          removeLabel: `Remove #${refusedTag.item.name}`,
        };
  if (state.tags.length > 0 && tagsFold.folded) {
    rows.push({
      label: "Tags",
      value: tagsFold.value,
      ...tagsSlot,
      countNoun: "tag",
      open: { label: manageTagsLabel(state.tags.length), onOpen: guardRow(() => onSheet("tags")) },
      fault: tagFault,
      testId: "reply-open-tags-sheet",
    });
  } else if (state.tags.length > 0) {
    rows.push({
      label: "Tags",
      value: tagsFold.value,
      ...tagsSlot,
      countNoun: "tag",
      fault: tagFault,
      testId: "reply-seal-tags",
    });
  }
  // THE CITATIONS' THREE READINGS (jakob's rulings 2026-09-14, design backlog
  // item 70): nothing staged draws no row; ONE reads back as itself — its
  // name, which opens its pair (ReplyCited.md:9), and the × that drops it;
  // TWO OR MORE read back as their count, the row the door to `CitedSheet`.
  //
  // A CITED POST THAT NEVER LANDED is said on its row in its own words, with
  // `Remove it` and no Retry, and Sign comment stays (ReplySealComment.md:9,
  // SealFaultRow.md); any other refusal of a citation, in the server's.
  const unlandedId = fault?.kind === "row" ? fault.targetId : null;
  const unlanded = state.references.find((reference) => reference.targetId === unlandedId);
  const refusedReference =
    unlanded !== undefined
      ? { item: unlanded, message: unlandedCitationLine(unlanded) }
      : firstRefused(state.references, referenceErrors);
  const only = state.references.length === 1 ? state.references[0] : undefined;
  if (only !== undefined) {
    rows.push({
      label: "Reference",
      value: (
        <span className="flex min-w-0 items-center gap-1">
          <button
            type="button"
            aria-label={`${only.target.label} — set how it relates`}
            data-testid="reply-cited-repair"
            onClick={guardRow(() => onSheet("pair"))}
            className="cg-state cg-focus min-w-0 cursor-pointer truncate rounded-small border-0 bg-transparent p-0 text-left font-sans text-body-medium text-on-surface"
          >
            {only.target.label}
          </button>
          <button
            type="button"
            aria-label={`Remove ${only.target.label}`}
            data-testid="reply-cited-remove"
            onClick={guardRow(() => removeReference(only.targetId))}
            className="cg-state cg-focus flex h-8 w-8 flex-none cursor-pointer items-center justify-center rounded-full border-0 bg-transparent p-0 text-on-surface-variant"
          >
            <svg viewBox="0 0 24 24" width={18} height={18} fill="currentColor" aria-hidden="true">
              <path d={CLOSE_GLYPH} />
            </svg>
          </button>
        </span>
      ),
      ...citedSlot,
      countNoun: "citation",
      fault:
        refusedReference === null
          ? undefined
          : { message: refusedReference.message, onRemove: guardRow(() => removeReference(only.targetId)) },
      testId: "reply-seal-reference",
    });
  } else if (state.references.length > 1) {
    const count = state.references.length;
    rows.push({
      label: "References",
      value: `${count} cited`,
      ...citedSlot,
      countNoun: "citation",
      open: { label: `Manage the ${count} citations`, onOpen: guardRow(() => onSheet("cited")) },
      // Under a count the refused citation is named by Remove it's name.
      fault:
        refusedReference === null
          ? undefined
          : {
              message: refusedReference.message,
              onRemove: guardRow(() => removeReference(refusedReference.item.targetId)),
              removeLabel: `Remove ${refusedReference.item.target.label}`,
            },
      testId: "reply-open-cited",
    });
  }
  // THE ACTION ROWS, in every state (`_shared.jsx` `ADD_ROWS`): the word and
  // what it would cost, `1 more`.
  rows.push(
    { action: "+ Add a tag", count: "1 more", onAct: guardRow(onOpenTagPicker), testId: "reply-open-tags" },
    { action: "+ Cite something", count: "1 more", onAct: guardRow(onOpenReferencePicker), testId: "reply-open-references" },
  );

  return (
    <div data-testid="reply-seal" className="flex flex-1 flex-col gap-3 overflow-y-auto *:shrink-0 px-6 pb-6 pt-2">
      <QuietNote testId="reply-seal-summary">{replySummary(state)}</QuietNote>

      <ActsCard
        rows={rows}
        total={actsTotal(acts)}
        // Past 5s from the press the subline says the network is slow, in its
        // own place, whether the bytes have landed yet or not
        // (ReplySealUploading.md:13, SealSigningSlow.md).
        note={slow ? SLOW_SIGNING_LINE : null}
        noteTone={slow ? "slow" : "quiet"}
        testId="reply-seal-acts"
      />

      <div className="flex flex-col">
        <FactRow
          label="Toward what you answer"
          value={<StagedStance pair={state.stance} testId="reply-stance-value" />}
          action="Adjust"
          testId="reply-open-stance"
          onAction={guardRow(() => onSheet("stance"))}
        />
        <FactRow
          label="License"
          value={licenseName(state.license)}
          action="Change"
          testId="reply-open-license"
          onAction={guardRow(() => onSheet("license"))}
        />
        <FactRow
          label="Sensitive"
          value={
            <span className="text-body-medium text-on-surface-variant" data-testid="reply-sensitive-value">
              {state.sensitive ? "Marked" : "Not marked"}
            </span>
          }
          action={state.sensitive ? "Change" : "Mark"}
          testId="reply-open-sensitive"
          onAction={guardRow(() => onSheet("sensitive"))}
          last
        />
      </div>

      {/* The opinion the reply carries is a fact about replying, not about
          the row — so it stands under the ruled block (`ReplySealBody`). */}
      <QuietNote testId="reply-seal-note">{REPLYING_SIGNS_AN_OPINION}</QuietNote>

      <div className="flex-1" />

      {/* THE KEY NOTICE TAKES THE FOOT'S PLACE (ReplySealKeyAbsent.md): every
          row stays, the reply-scale line, the restore, and `Discard the reply`
          under it — never a way to keep a draft, since a comment keeps none. */}
      {keyOnDevice === false ? (
        <>
          <KeyGoneOr gone={<KeyGonePanel testId="reply-key-absent" />}>
            {(noBackup) => (
              <NoticePanel
                title="Your key isn't on this browser"
                help={{ label: "Your key", onOpen: onKeyHelp, testId: "reply-key-help" }}
                testId="reply-key-absent"
              >
                <NoticeLine>{noBackup ? NO_BACKUP_LINE : REPLY_KEY_ABSENT_LINE}</NoticeLine>
                {!noBackup && (
                  <PillButton testId="reply-restore-key" variant="inverse" full onClick={onRestoreKey}>
                    Restore the key
                  </PillButton>
                )}
              </NoticePanel>
            )}
          </KeyGoneOr>
          <PillButton testId="reply-discard" variant="text" full onClick={onDiscard}>
            Discard the reply
          </PillButton>
        </>
      ) : landed !== null && fault?.kind !== "bug" && fault?.kind !== "notThrough" && fault?.kind !== "offline" ? (
        // PART OF THE PRESS LANDED (NetworkError.md:81, at comment scale): the
        // commit names the rest and signs only it, and Close is the way out. Only
        // the attempt limit's line stands over it (:91); any other fault says its
        // own below.
        <div className="flex flex-col gap-2">
          {fault?.kind === "limited" && <TransportError testId="reply-limited" message={LIMIT_LINE} />}
          <PillButton
            testId="reply-sign"
            full
            onClick={() => {
              if (!signing) onSign();
            }}
          >
            {swapped ? "Signing comment…" : signTheRest(acts)}
          </PillButton>
          <PillButton testId="reply-close" variant="text" full onClick={guardRow(onClose)}>
            Close
          </PillButton>
        </div>
      ) : fault?.kind === "offline" || fault?.kind === "notThrough" ? (
        // NO ANSWER REACHED THE SEAL (ReplySeal.md:19; `NetworkError`'s foot):
        // the fault line and an outlined Retry take the commit's place, over
        // the same way back. The rows above say what they said. An answered
        // fault of the whole act takes the same foot in its own line (NetworkError.md:37-43),
        // as does an approval with no word back (:13), and with part of the press
        // out the way out stays Close (:81).
        <div className="flex flex-col gap-2">
          <TransportError testId="reply-transport-error" message={retryLineOf(fault)} />
          <PillButton testId="reply-retry" variant="outlined" full onClick={onRetry}>
            Retry
          </PillButton>
          {landed === null ? (
            <PillButton testId="reply-back" variant="text" full onClick={onBack}>
              Back
            </PillButton>
          ) : (
            <PillButton testId="reply-close" variant="text" full onClick={guardRow(onClose)}>
              Close
            </PillButton>
          )}
        </div>
      ) : fault?.kind === "writeRule" ? (
        // THE WRITE RULE IS NOT A FAULT (ReplySeal.md:21, WriteRuleFailed.md:25):
        // nothing was staged or spent, so the tertiary notice stands in the
        // commit's place with its own "?", and no Retry; `Not now` gives the
        // seal back with the reply as it was.
        <>
          <NoticePanel
            title={REPLY_WRITE_RULE_TITLE}
            help={{ label: "Why signing waits", onOpen: onWriteRuleHelp, testId: "reply-write-rule-help" }}
            testId="reply-write-rule"
          >
            <NoticeLine>{REPLY_WRITE_RULE_FACT}</NoticeLine>
          </NoticePanel>
          <PillButton testId="reply-not-now" variant="text" full onClick={onNotNow}>
            Not now
          </PillButton>
        </>
      ) : fault?.kind === "bug" ? (
        // A STAGED ACT REFUSED WHOSE TARGET LANDED is a bug the picking stage
        // should have blocked (ReplySealComment.md:11, SealFaultBug.md): the
        // tertiary notice in the bug's own words takes the commit's place, no
        // row marked, with Try again in it, and Report a problem and the
        // reply's own discard under it — which asks first (:13).
        <>
          <NoticePanel title={REPLY_BUG_TITLE} testId="reply-seal-bug">
            <NoticeLine>{landed === null && fault.partOut !== true ? REPLY_BUG_FACT : PART_LANDED_BUG_FACT}</NoticeLine>
            <PillButton testId="reply-try-again" variant="inverse" full onClick={onRetry}>
              Try again
            </PillButton>
          </NoticePanel>
          <div className="flex flex-col">
            <PillButton testId="reply-report" variant="text" full onClick={onReport}>
              Report a problem
            </PillButton>
            {landed === null ? (
              <PillButton testId="reply-discard" variant="text" full onClick={onDiscard}>
                Discard the reply
              </PillButton>
            ) : (
              <PillButton testId="reply-close" variant="text" full onClick={guardRow(onClose)}>
                Close
              </PillButton>
            )}
          </div>
        </>
      ) : (
        <div className="flex flex-col gap-2">
          {/* THE GATE (ReplySealUploading, ReplySealUploadFailed): nothing
              signs until the content it signs exists. While bytes move the
              line counts them, naming the pictures or the video, and the
              commit stays live — a press is held and signs the moment the
              last one lands. A failed upload is the one thing that closes the
              commit, and the line's fault reading says why, with Retry. */}
          {uploads.failed > 0 ? (
            <UploadStatusLine
              done={uploads.done}
              total={uploads.total}
              failed
              failedCount={uploads.failed}
              refused={uploads.refused}
              // A rate-limited upload reads the limit sentence, the gate still
              // saying signing waits for it (ReplySealUploadFailed.md, round 88
              // lane E, jakob 2026-12-16, point 25).
              message={
                sealLimited(state)
                  ? UPLOAD_LIMITED
                  : uploads.video
                  ? "The video didn't upload."
                  : uploads.failed === 1
                    ? "One picture didn't upload."
                    : `${uploads.failed} pictures didn't upload.`
              }
              onRetry={onRetryUploads}
              testId="reply-seal-blocked"
            />
          ) : uploads.pending > 0 ? (
            <UploadStatusLine
              done={uploads.done}
              total={uploads.total}
              media={uploads.video ? "video" : "pictures"}
              testId="reply-seal-blocked"
            />
          ) : blocked ? (
            <p
              role="status"
              data-testid="reply-seal-blocked"
              className="m-0 text-body-medium text-on-surface-variant"
            >
              {blocked}
            </p>
          ) : null}
          {/* The limit's line over the commit, which stays, no Retry beside it
              (copy-voice, *Faults by code*, `RATE_LIMITED`). */}
          {fault?.kind === "limited" && <TransportError testId="reply-limited" message={LIMIT_LINE} />}
          {/* SealFooter: the commit names what it signs; inert from the press,
              its participle past 200ms, never dimmed and no spinner. */}
          <PillButton
            testId="reply-sign"
            full
            disabled={blocked !== null}
            onClick={() => {
              if (!signing) onSign();
            }}
          >
            {swapped ? "Signing comment…" : "Sign comment"}
          </PillButton>
          <PillButton testId="reply-back" variant="text" full onClick={guard(onBack)}>
            Back
          </PillButton>
        </div>
      )}

      <BottomSheet
        open={sheet === "license"}
        onClose={() => onSheet("none")}
        title="License"
        testId="reply-license-sheet"
      >
        {/* The board's own row anatomy — a dot, the reading, its hint
            (`ComposeLicense.jsx:5-11`): the post seal's license sheet's
            component, not a second copy of it. */}
        <LicenseRows value={state.license} onChange={onLicense} testIdPrefix="reply" />
        {/* 16 above the foot's hairline, as on every sheet (BottomSheet.jsx;
            design's answer to seam 701): the body adds no space of its own. */}
        <div data-testid="reply-license-foot" className="mt-4 flex items-center gap-2 border-t border-outline-variant pt-2.5">
          <span className="flex-1 text-label-small text-on-surface-variant">
            {licenseName(state.license)}
          </span>
          <PillButton testId="reply-license-done" onClick={() => onSheet("none")}>
            Done
          </PillButton>
        </div>
      </BottomSheet>

      {/* ReplyPad. It PARKS over the page rather than riding a drawer
          (`ReplyPadBody`, design/readme.md §"Fixed elements"): the same
          place every time, because muscle memory is part of the control.
          Cancel and the wash stage nothing; only Set moves the stance the
          seal reads, which is why the pad works on its own staged pair. */}
      <ParkedPad
        open={sheet === "stance"}
        onClose={() => onSheet("none")}
        ariaLabel="Toward what you answer"
        standoff="reply"
        testId="reply-stance-pad-panel"
      >
        <div className="flex flex-col">
          <span className="text-label-small text-on-surface-variant">
            Toward &ldquo;{state.target.label}&rdquo;
          </span>
          <StagedStance pair={stagedStance} large testId="reply-stance-staged" />
        </div>
        <StancePad
          value={stagedStance}
          onChange={onStagedStance}
          ariaLabel={`Your stance toward ${state.target.label}`}
          testId="reply-stance-pad"
        />
        <p className="m-0 text-body-small text-on-surface-variant">
          Replying also signs where you stand on what it answers.
        </p>
        <div className="flex justify-end gap-2">
          <PillButton variant="text" testId="reply-stance-cancel" onClick={() => onSheet("none")}>
            Cancel
          </PillButton>
          <PillButton testId="reply-stance-set" onClick={onSetStance}>
            Set
          </PillButton>
        </div>
      </ParkedPad>

      {/* The post seal's own sheets, opened from this seal's doors: one
          surface, drawn once, wherever a staged collection is managed. They
          add nothing — the action rows are where another is staged. */}
      <TagsSheet
        open={sheet === "tags"}
        onClose={() => onSheet("none")}
        items={state.tags}
        onChange={onTags}
        testId="reply-tags-sheet"
      />
      <CitedSheet
        open={sheet === "cited"}
        onClose={() => onSheet("none")}
        items={state.references}
        onRemove={removeReference}
        onRepair={(targetId, next) =>
          onReferences(
            state.references.map((reference) =>
              reference.targetId === targetId ? { ...reference, ...next } : reference,
            ),
          )
        }
        testId="reply-cited-sheet"
      />
      {/* THE ONE CITATION'S PAIR (ReplyCited.md:9): its name opens the pair
          sheet the citations sheet opens per row. */}
      {only !== undefined && (
        <PairSheet
          open={sheet === "pair"}
          title={only.target.label}
          value={{ pDirected: only.relevance, pInterest: only.support }}
          family={CITATION_FAMILY}
          onDone={(pair) => {
            onReferences([{ ...only, relevance: pair.pDirected, support: pair.pInterest }]);
            onSheet("none");
          }}
          onDiscard={() => onSheet("none")}
          testId="reply-cited-pair"
        />
      )}

      {/* The same sheet the post seal and the comment editor open — one mark,
          explained one way (design/backlog.md item 42). */}
      <SensitiveSheet
        open={sheet === "sensitive"}
        reason={state.sensitiveReason}
        onDone={(next) => {
          onSensitive(next.sensitive);
          onSensitiveReason(next.sensitiveReason);
          onSheet("none");
        }}
        onClose={() => onSheet("none")}
        onHelp={onSensitiveHelp}
        testIdPrefix="reply"
      />
    </div>
  );
}

/** The first staged item the server refused, with its words — said on its own row. */
function firstRefused<T>(
  items: readonly T[],
  errors: Readonly<Record<number, string>> | undefined,
): { item: T; message: string } | null {
  if (errors === undefined) return null;
  for (const [index, message] of Object.entries(errors)) {
    const item = items[Number(index)];
    if (item !== undefined) return { item, message };
  }
  return null;
}
