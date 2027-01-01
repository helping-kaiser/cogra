"use client";

// CommentEdit / CommentEditVideo / CommentEditActs — the post's one-screen-one-
// batch, scaled to a comment's anatomy: words, pictures or a clip, tags,
// citations, the licence locked (design/designs/canonical/screens/_shared.jsx
// `CommentEditBody`, CommentEditVideo.jsx).
//
// THE LICENCE IS READ-ONLY HERE, and the lock says why. A licence is a term of
// the minting record; an edit is a new record over the same node, so there is
// nothing an edit could change it to. Drawing it greyed with a lock is the
// board's own answer to "why can't I touch this" — better than hiding a term
// the comment is still under.
//
// THE MARK IS THE AUTHOR'S ONGOING JUDGEMENT, which is why it sits beside a
// licence that cannot move: the licence is fixed by contract at signing, the
// mark is not, so an author can veil or unveil their own comment after
// publishing (design/backlog.md item 25.2). It opens the same ComposeSensitive
// sheet the post's seal opens — one sheet for every surface that marks.
//
// A CLIP STAYS OR LEAVES WHOLE, AND ITS FACE CAN CHANGE (CommentEditVideo.md):
// the clip is never swapped, its × takes the comment's media with it, and the
// cover row's `Change the cover` opens the platform's own picker — never the
// clip's frames — and the picture passes the cover's crop, locked to the
// comment's square, before it lands here.
//
// A COMMENT HOLDING WORDS ALONE TAKES A CLIP (CommentEdit.md:17–23): its media
// block is the add row alone, `+ Add pictures or a video`, and a picked clip
// arrives as the video block and cover row above — uploading at once, its
// tile wearing its frame 0, its cover row at `Add a cover`. Words alone is the
// edit's own state, so a body whose pictures this edit removed reads it too.
//
// THE BYTES THE EDIT TAKES GATE ITS SIGN in the seal's grammar: the gate line
// over the foot, Sign enabled while they run and a press held until they land;
// a failed upload drops the press and shuts Sign until Retry re-gates.
//
// THE ACTS FOOTER IS AN AFFORDANCE, not a label: it opens the acts sheet
// (CommentEditActs), which is the EditActs pattern at comment scale. At an
// empty batch it is no control at all — `Nothing to sign yet` — and Sign the
// edit stays visible and inert (EditComposeUnchanged: the guard is the
// family's, and it is the acts batch, never a byte comparison).
//
// REGISTERED (nodes.json CommentEdit, CommentEditVideo; round 23): every part
// wears its `commentEdit.*` path; a picture is `commentEdit.pictures.thumb`,
// keyed by its place from 1. The board's chip-keyed states (`commentEdit.acts`
// under `none`/`uploading`) show one at a time here, so they carry no key.

import { useRef, type ReactNode } from "react";

import { useCoversSurface } from "@/lib/ui2/covering-layer";
import { HeaderBar } from "@/lib/ui2/header-bar";
import { HelpDot } from "@/lib/ui2/help-dot";
import { FactRow } from "@/lib/ui2/fact-row";
import { InlineAction } from "@/lib/ui2/inline-action";
import { PillButton } from "@/lib/ui2/pill-button";
import { QuietNote } from "@/lib/ui2/quiet-note";
import { TextField } from "@/lib/ui2/text-field";
import { MediaThumb } from "@/lib/ui2/compose/media-thumb";
import { DescribeCounter } from "@/lib/ui2/compose/picked-row";
import { RefusedFileList } from "@/lib/ui2/compose/refused-file";
import { SensitiveSheet } from "@/lib/ui2/compose/sensitive-sheet";
import { UploadErrorLine, UploadStatusLine } from "@/lib/ui2/compose/upload-notice";
import { SLOW_SIGNING_LINE } from "@/lib/ui2/compose/acts-card";
import {
  ActsFooter,
  ActsSheet,
  EDIT_COUNT_CHANGED_LINE,
  ElsewhereLine,
  SettlingLine,
  WithdrawnLine,
} from "@/lib/ui2/compose/edit-acts";
import { EditBugNotice, EditWriteRuleNotice } from "@/lib/ui2/compose/edit-notices";
import { FieldLabel, LockGlyph } from "@/lib/ui2/compose/edit-parts";
import { EditKeyAbsentNotice } from "@/lib/ui/key-absent-notice";
import { CoverCrop } from "@/lib/ui2/compose/cover-crop";
import { useSlowAnswer } from "@/lib/ui2/waiting-commit";
import type { Crop } from "@/lib/ui2/media/crop";
import { TagEntryField } from "@/lib/ui/tag-entry-field";
import { ReferenceEntryField } from "@/lib/ui/reference-entry-field";
import { TransportError } from "@/lib/ui/transport-error";
import { Button } from "@/lib/ui/button";
import { licenseName, type License } from "@/lib/license";
import {
  editActCount,
  withdrawnReferences,
  withdrawnTags,
  type EditActRow,
} from "@/lib/compose/edit-batch";
import { COMMENT_ATTACHMENT_CAP } from "@/lib/compose/comment-media";
import { PICKABLE_VIDEO_TYPES } from "@/lib/ui2/media/video";
import {
  bodyClipOf,
  coverChosen,
  describedCount,
  editUploads,
  failedClipRowLineOf,
  failedLineOf,
  failedUploadLine,
  failureRefused,
  galleryFailedLine,
  failureRetryable,
  pictureAltText,
  pictureId,
  uploadsDone,
  uploadsFailed,
  uploadsPending,
  type EditGallery,
} from "@/lib/compose/comment-edit";
import type { PickRefusal } from "@/lib/compose/pick";
import type { SealFault } from "@/lib/compose/seal-fault";
import { sensitiveReasonProblem, type PickedAsset, UPLOAD_LIMITED } from "@/lib/compose/wizard";
import { COMMENT_BODY_MAX_CHARS, commentBodyProblem } from "@/lib/compose/reply-wizard";
import type { TagDraft } from "@/lib/topics/draft";
import type { ReferenceDraft } from "@/lib/references/draft";
import { unlandedCitationLine } from "@/app/(app)/compose/wizard/seal-step";
import { instance, part, testAttributes, type DataNode } from "@/lib/ui/data-node";
import { EmptyState } from "@/lib/ui/empty-state";
import { SCREEN_LAYER, SCREEN_LAYER_STILL } from "@/lib/ui2/screen-layer";

/** The registered comment edit (`commentEdit`), and the parts its blocks hang off. */
const NODE: DataNode = { path: "commentEdit" };
const PICTURES = part(NODE, "pictures");
const VIDEO = part(NODE, "video");
const COVER = part(NODE, "cover");
const FACTS = part(NODE, "facts");
const FAULT = part(NODE, "fault");

/** The header X's accessible name: the edit keeps no draft (CommentEditVideo, WizardHeader boards). */
export const COMMENT_EDIT_LEAVE_LABEL = "Leave — the edit is discarded";

/**
 * THE EDIT BEFORE ITS CITATIONS ARE IN (`comment-editor.tsx`): the edit's own
 * layer and header, so the ways out answer at once, and under them the house
 * `Loading…` past 200ms — or, for a read with no answer, the house line over
 * `Retry`. No field stands until the whole citation set is read.
 */
export function CommentEditWaiting({
  late,
  failed,
  onRetry,
  onLeave,
}: {
  late: boolean;
  failed: boolean;
  onRetry: () => void;
  onLeave: () => void;
}) {
  // The edit's own hold on the surface beneath (`CommentEditView`), from the start.
  useCoversSurface(true, "suspend");
  return (
    <div
      data-testid="comment-edit"
      role="dialog"
      aria-modal="true"
      aria-label="Edit comment"
      className={`${SCREEN_LAYER_STILL} z-40 flex flex-col bg-surface text-on-surface`}
    >
      <HeaderBar
        title="Edit comment"
        backLabel="Back to the thread"
        onBack={onLeave}
        onLeave={onLeave}
        leaveLabel={COMMENT_EDIT_LEAVE_LABEL}
      />
      <div className="flex flex-col gap-3 px-6 pb-4 pt-3">
        {late && !failed && (
          <p role="status" aria-live="polite" data-testid="comment-edit-loading">
            Loading…
          </p>
        )}
        {failed && (
          <div className="flex items-center gap-3">
            <TransportError testId="comment-edit-load-failed" />
            <Button testId="comment-edit-load-retry" variant="outline" size="sm" onClick={onRetry}>
              Retry
            </Button>
          </div>
        )}
      </div>
    </div>
  );
}

/**
 * THE COMMENT IS NOT THERE (CommentNotFound.md): the server answered, and the
 * answer was no. The back arrow alone over the one calm line, never the
 * failure voice, with nothing that retries.
 */
export function CommentEditNotFound({ onLeave }: { onLeave: () => void }) {
  useCoversSurface(true, "suspend");
  return (
    <div
      data-testid="comment-edit"
      role="dialog"
      aria-modal="true"
      aria-label="Edit comment"
      className={`${SCREEN_LAYER_STILL} z-40 flex flex-col bg-surface text-on-surface`}
    >
      <HeaderBar backLabel="Back to the thread" onBack={onLeave} />
      <div className="flex flex-col px-6 py-2">
        <EmptyState title="This comment doesn't exist." testId="comment-edit-not-found" />
      </div>
    </div>
  );
}

/** The comment pager's square: the tile a comment's media is drawn at, whole. */
const COMMENT_TILE = 56;

/** The cover's crop, raised over the edit for a picture the picker handed back. */
export type CommentCoverCropping = {
  readonly src: string;
  readonly crop: Crop;
  readonly onCrop: (next: Crop) => void;
  readonly onNext: () => void;
  readonly onBack: () => void;
};

export function CommentEditView({
  targetLabel,
  words,
  gallery,
  previews,
  license,
  tags,
  references,
  loadedTags,
  loadedReferences,
  tagErrors,
  referenceErrors,
  refusedTags = [],
  onRemoveRefusedTags = () => {},
  partLanded = false,
  standing = 0,
  sensitive,
  sensitiveReason,
  sensitiveOpen,
  acts,
  actsOpen,
  busy,
  locked = false,
  held = false,
  asking = false,
  settling = false,
  elsewhere = false,
  slow = false,
  countChanged = false,
  fault = null,
  refusals = [],
  cropping = null,
  refusal,
  failedLine,
  onWords,
  markRead = true,
  markFailed = false,
  onMarkRetry,
  onSensitive,
  onSensitiveReason,
  onSensitiveOpen,
  onSensitiveHelp,
  onSigningHelp,
  onPick,
  onDismissRefusal = () => {},
  onRemovePicture,
  onRetryUploads = () => {},
  onRemoveFailed = () => {},
  onDescribe,
  onPickCover = () => {},
  onRemoveCover = () => {},
  onTags,
  onReferences,
  onOpenTagPicker,
  onOpenReferencePicker,
  picker = null,
  onUndoTag,
  onUndoReference,
  onActs,
  onHelp,
  onWriteRuleHelp = () => {},
  onNotNow = () => {},
  keyAbsent = false,
  onKeyHelp = () => {},
  onKeyNotNow = () => {},
  keyRestoreFrom = null,
  onKeyRestore,
  onTryAgain = () => {},
  onReport = () => {},
  onDiscard = () => {},
  onRemoveRefusedCitation = () => {},
  onSign,
  onLeave,
}: {
  /** What the comment is on — the board's lede. */
  targetLabel: string;
  words: string;
  gallery: EditGallery;
  /** Media id or asset id → something to draw: a served URL, or a local object URL. */
  previews: Readonly<Record<string, string>>;
  /** The comment's license as it was signed — shown, locked. */
  license: License;
  tags: readonly TagDraft[];
  references: readonly ReferenceDraft[];
  /** What the comment arrived with: the baseline a withdrawal is read against. */
  loadedTags: readonly TagDraft[];
  loadedReferences: readonly ReferenceDraft[];
  tagErrors?: Readonly<Record<number, string>>;
  referenceErrors?: Readonly<Record<number, string>>;
  /** The staged tags the server answered as never landed: `commentEdit.tags.refused`. */
  refusedTags?: readonly string[];
  /** `Remove it` / `Remove them` under the tags: every refused pick is unstaged. */
  onRemoveRefusedTags?: () => void;
  /** Part of the edit landed: the bug notice says nothing of what was signed (CommentEdit.md:243). */
  partLanded?: boolean;
  /** A new one where the rows moved under the reader: a pair's sheet open on one of them closes. */
  standing?: number;
  /** The author's own mark, and the line the veil would show. */
  sensitive: boolean;
  sensitiveReason: string;
  sensitiveOpen: boolean;
  /** The batch, every kind counted in the records it signs. */
  acts: readonly EditActRow[];
  actsOpen: boolean;
  /** The signing is out. */
  busy: boolean;
  /**
   * The edit's approval got no word back (NetworkError.md:11, :25): `failedLine`
   * says so, nothing in the edit is free to change, and the way out reads Close.
   */
  locked?: boolean;
  /** A press is held at the upload gate, waiting on the bytes. */
  held?: boolean;
  /** Sign the edit or Retry was pressed and is not held or signing yet. */
  asking?: boolean;
  /**
   * The comment or its last edit has not landed: the edit holds (CommentEdit.md:
   * 159-167) — `commentEdit.settling` in the foot's place, the gate and the
   * faults gone, `Sign the edit` visible and inert.
   */
  settling?: boolean;
  /**
   * The server dropped this edit because the same comment's edit was prepared
   * somewhere else (CommentEdit.md:183): the line in the footer's place, as
   * the settling line stands, and nothing to retry.
   */
  elsewhere?: boolean;
  /** The press has gone 5s unanswered. */
  slow?: boolean;
  /** The prepared batch was not the one the foot read; the held press dropped. */
  countChanged?: boolean;
  /** What became of the last press, when it did not leave the edit. */
  fault?: SealFault | null;
  /** Files the add control turned away, standing under the pictures until dismissed. */
  refusals?: readonly PickRefusal[];
  /** The cover's crop, standing in the edit's place while it is up. */
  cropping?: CommentCoverCropping | null;
  /**
   * A picker raised over the edit (`+ Add a tag`, `+ Cite something`): the
   * task page stands in the edit's place inside the dialog, as the cover's
   * crop does, and Done gives the edit back with the pick staged.
   */
  picker?: ReactNode;
  refusal: string | null;
  /** The network error's line in the commit's place, Retry under it (NetworkError.md:3, :13-19); null at rest. */
  failedLine: string | null;
  onWords: (words: string) => void;
  /** The author's own mark is read; until it is, the commit is inert. */
  markRead?: boolean;
  /** The mark's read brought none: the load's own line and Retry stand for the commit. */
  markFailed?: boolean;
  onMarkRetry?: () => void;
  onSensitive: (next: boolean) => void;
  /** The reason as the sheet showed it at Done, once the author has typed in it; never one left alone. */
  onSensitiveReason: (next: string) => void;
  onSensitiveOpen: (open: boolean) => void;
  onSensitiveHelp: () => void;
  /** The acts sheet's `?`: How signing works over the sheet (CommentEditActs.md). */
  onSigningHelp: () => void;
  onPick: (files: readonly File[]) => void;
  onDismissRefusal?: (id: string) => void;
  onRemovePicture: (id: string) => void;
  /** Retry, under the pictures and on the gate: every failed upload tries again. */
  onRetryUploads?: () => void;
  /** `Remove it` under the pictures: the failed ones leave the batch. */
  onRemoveFailed?: () => void;
  onDescribe: (id: string) => void;
  /** A picture back from the picker for the clip's face, for the controller to crop. */
  onPickCover?: (file: File) => void;
  /** `Remove it` under the cover row: the new face leaves the batch. */
  onRemoveCover?: () => void;
  onTags: (tags: readonly TagDraft[]) => void;
  onReferences: (references: readonly ReferenceDraft[]) => void;
  /** `+ Add a tag` (CommentEdit's `tags.add`): the tag picker over the edit. */
  onOpenTagPicker: () => void;
  /** `+ Cite something` (CommentEdit's `references.add`): the citation picker over the edit. */
  onOpenReferencePicker: () => void;
  onUndoTag: (name: string) => void;
  onUndoReference: (targetId: string) => void;
  onActs: (open: boolean) => void;
  onHelp: () => void;
  onWriteRuleHelp?: () => void;
  /** `Not now` under the write rule's notice: the edit stands again as it was. */
  onNotNow?: () => void;
  /** Sign was pressed with the key not on this browser: the key-absent seal (CommentEdit.md:147). */
  keyAbsent?: boolean;
  /** Opens `Your key` from the key-absent seal. */
  onKeyHelp?: () => void;
  /** `Not now` under the key-absent seal: the edit stands again as it was. */
  onKeyNotNow?: () => void;
  /** Where the key-absent seal's restore returns, and the hold it takes as it leaves. */
  keyRestoreFrom?: string | null;
  onKeyRestore?: () => void;
  onTryAgain?: () => void;
  onReport?: () => void;
  /** `Discard the edit` under the bug's notice: asks first. */
  onDiscard?: () => void;
  /** `Remove it` on a citation whose target never landed. */
  onRemoveRefusedCitation?: (targetId: string) => void;
  onSign: () => void;
  onLeave: () => void;
}) {
  const clip = bodyClipOf(gallery);
  // A clip picked in this edit is its own upload; a kept one never moves.
  const clipUpload = clip?.kind === "addedClip" ? clip.asset.upload : null;
  const clipRunning =
    clipUpload !== null &&
    (clipUpload.kind === "waiting" ||
      clipUpload.kind === "encoding" ||
      clipUpload.kind === "uploading" ||
      clipUpload.kind === "processing");
  // THE COMMENT HOLDS WORDS ALONE — read off the edit as it stands, so a body
  // whose pictures this edit removed is words again (CommentEdit.md:17–19).
  const wordsAlone = gallery.length === 0;
  const retryable = failureRetryable(gallery);
  const full = gallery.length >= COMMENT_ATTACHMENT_CAP;
  const count = editActCount(acts);
  const signing = busy || held;
  // Past 200ms the commit reads its in-flight label and the ways out refuse —
  // held at the gate or not (CommentEdit.md).
  const slowAnswer = useSlowAnswer(signing);
  const pending = uploadsPending(gallery);
  const faulted = uploadsFailed(gallery);
  const wordsIssue = commentBodyProblem(words);
  const leave = () => {
    if (!slowAnswer) onLeave();
  };
  // Close from the press itself (CommentEdit.md:191, :139), and while no word is back.
  const leaveLabel = asking || signing || locked ? "Close" : COMMENT_EDIT_LEAVE_LABEL;
  // A modal dialog over the surface that raised it, so it announces itself as
  // one: the stage beneath it is suspended while it is up (Feed.md:31,
  // `covering-layer.tsx`). Mounted only while open, so it covers for as long
  // as it is mounted.
  useCoversSurface(true, "suspend");
  const pickInput = useRef<HTMLInputElement | null>(null);
  const coverInput = useRef<HTMLInputElement | null>(null);
  // Whether the author typed in the mark's sheet since it opened. The words can
  // not tell: typed and cleared again reads as it opened, and is still a choice.
  const reasonTouched = useRef(false);
  const refusedCitation =
    fault?.kind === "row" ? references.find((reference) => reference.targetId === fault.targetId) : undefined;

  // Either line stands in the foot's place over an inert commit.
  const heldFoot = settling || elsewhere;

  const subline = slow ? SLOW_SIGNING_LINE : countChanged ? EDIT_COUNT_CHANGED_LINE : null;

  let commit: ReactNode;
  if (heldFoot) {
    // THE HOLD (the board's `last: settling`): visible and inert, never a
    // fault, never Retry, never the bug notice.
    commit = (
      <PillButton testId="comment-edit-save" node={part(NODE, "sign")} full disabled>
        Sign the edit
      </PillButton>
    );
  } else if (markFailed) {
    // Nothing is prepared before the author's own mark is read, and the read is
    // asked again as the edit's own load is (`CommentEditWaiting`).
    commit = (
      <div className="flex items-center gap-3">
        <TransportError testId="comment-edit-mark-failed" />
        <Button testId="comment-edit-mark-retry" variant="outline" size="sm" onClick={onMarkRetry}>
          Retry
        </Button>
      </div>
    );
  } else if (keyAbsent) {
    commit = (
      <EditKeyAbsentNotice
        onHelp={onKeyHelp}
        onNotNow={onKeyNotNow}
        restoreFrom={keyRestoreFrom}
        onRestore={onKeyRestore}
        testIdPrefix="comment-edit"
      />
    );
  } else if (fault?.kind === "writeRule") {
    commit = <EditWriteRuleNotice onHelp={onWriteRuleHelp} onNotNow={onNotNow} testIdPrefix="comment-edit" />;
  } else if (fault?.kind === "bug") {
    commit = (
      <EditBugNotice
        onTryAgain={onTryAgain}
        onReport={onReport}
        onDiscard={onDiscard}
        partLanded={partLanded}
        testIdPrefix="comment-edit"
        node={FAULT}
      />
    );
  } else if (failedLine !== null) {
    // THE NETWORK ERROR'S FOOT, standing where `Sign the edit` stood: the line,
    // an outlined Retry under it (CommentEdit.md:97, NetworkError.md:3).
    commit = (
      <div className="flex flex-col gap-2" {...testAttributes(FAULT)}>
        <TransportError testId="comment-edit-failed" message={failedLine} />
        <PillButton
          testId="comment-edit-retry"
          node={part(FAULT, "retry")}
          variant="outlined"
          full
          onClick={() => {
            if (!signing) onSign();
          }}
        >
          Retry
        </PillButton>
      </div>
    );
  } else {
    // Inert, never hidden, at an empty batch; a press while the signing is
    // out or held is refused without the button dimming (CommentEdit.md). A
    // failed upload shuts it, the gate saying why; a running one never does.
    // A refused citation leaves it live (SealFaultRow.md:5): a press with the
    // citation still staged brings its line back and signs nothing (:23).
    commit = (
      <PillButton
        testId="comment-edit-save"
        node={part(NODE, "sign")}
        full
        disabled={
          !markRead ||
          count === 0 ||
          words.trim() === "" ||
          wordsIssue !== null ||
          (sensitive && sensitiveReasonProblem(sensitiveReason) !== null) ||
          faulted > 0
        }
        onClick={() => {
          if (!signing) onSign();
        }}
      >
        {slowAnswer ? "Signing the edit…" : "Sign the edit"}
      </PillButton>
    );
  }

  return (
    <div
      data-testid="comment-edit"
      role="dialog"
      aria-modal="true"
      aria-label="Edit comment"
      // THE EDIT IS SEVERAL FIELDS, so its foot stays under the keyboard and the
      // focused field takes the room; a picker over it is one search field with
      // its Done, so the layer rides while the picker stands (seam 388).
      className={`${picker !== null ? SCREEN_LAYER : SCREEN_LAYER_STILL} z-40 flex flex-col bg-surface text-on-surface`}
    >
      {cropping !== null ? (
        // CoverCrop over the comment edit: its back arrow gives the cover row
        // back with the picture unused; its X is the edit's own X, asking
        // first where the batch holds an act (CoverCrop.md).
        <>
          <HeaderBar
            title="The cover"
            backLabel="Back to the edit"
            onBack={cropping.onBack}
            onLeave={leave}
            leaveLabel={leaveLabel}
            testId="comment-edit-crop-header"
            node={{ path: "coverCrop.header" }}
          />
          <div data-testid="comment-edit-cover-crop" className="flex min-h-0 flex-1 flex-col">
            <CoverCrop
              src={cropping.src}
              ratio={1}
              crop={cropping.crop}
              onCrop={cropping.onCrop}
              onNext={cropping.onNext}
              testIdPrefix="comment-edit"
            />
          </div>
        </>
      ) : picker !== null ? (
        <div data-testid="comment-edit-picker" className="flex min-h-0 flex-1 flex-col">
          {picker}
        </div>
      ) : (
        <>
          <HeaderBar
            title="Edit comment"
            backLabel="Back to the thread"
            onBack={leave}
            onLeave={leave}
            leaveLabel={leaveLabel}
            help={<HelpDot ariaLabel="Editing" onOpen={onHelp} node={part(NODE, "header.help")} />}
            focusTitle
            node={part(NODE, "header")}
          />

          <div className="flex min-h-0 flex-1 flex-col gap-3.5 px-6 pb-4 pt-3">
            {/* The fields scroll under the pinned foot (CommentEditVideo's
                docblock, the post edit's reading): with a clip, its cover row
                and the gate drawn the form runs taller than the phone, and the
                gate, the count and Sign stay where they stand at rest.

                THE SCROLLER HOLDS THE GUTTER, as the seal steps' do: it runs
                out to the screen's edges (`-mx-6`) and pads its fields back in
                (`px-6`), so nothing moves. A control at the line's end keeps
                its 48px target (`.cg-hit`) and its focus ring inside the
                scroller's own padding; at the content edge a short word's
                target (`Mark`) would reach 8px past it, and the form would
                scroll sideways. */}
            {/* NO ROW GIVES UP HEIGHT (`*:shrink-0`): a short layer scrolls
                the column. A `min-h-0` row that shrinks paints its field over
                the rows under it (jakob's hand test 2026-11-19, keyboard up). */}
            <div
              data-testid="comment-edit-fields"
              // What was signed may stand: nothing in it changes while the
              // signing is out, nor after its approval got no word back
              // (NetworkError.md:11), and never for a press that only waits
              // for its uploads.
              inert={busy || locked}
              className="-mx-6 flex min-h-0 flex-1 flex-col gap-3.5 overflow-y-auto *:shrink-0 px-6"
            >
              <QuietNote testId="comment-edit-lede" node={part(NODE, "target")}>
                Your comment on &ldquo;{targetLabel}&rdquo;.
              </QuietNote>

              <TextField
                label="Words"
                value={words}
                onChange={onWords}
                multiline
                rows={clip !== undefined ? 2 : 3}
                testId="comment-edit-input"
                node={part(NODE, "words")}
                cap={COMMENT_BODY_MAX_CHARS}
                error={wordsIssue ?? undefined}
              />

              {clip !== undefined ? (
                <>
                  <div className="flex flex-col gap-1.5" {...testAttributes(VIDEO)}>
                    <FieldLabel node={part(VIDEO, "label")}>Video</FieldLabel>
                    <div className="flex items-center gap-2">
                      <MediaThumb
                        // A kept clip wears the face it was served with; one
                        // picked here wears its own frame 0 (ReplyVideo.md:9).
                        src={clip.kind === "kept" ? clip.coverUrl : (previews[clip.asset.id] ?? null)}
                        altText={pictureAltText(clip)}
                        width={COMMENT_TILE}
                        height={COMMENT_TILE}
                        fit="contain"
                        durationMs={0}
                        progress={clipRunning ? "indeterminate" : undefined}
                        failed={clipUpload?.kind === "failed"}
                        onRemove={() => onRemovePicture(pictureId(clip))}
                        removeLabel="Remove this video"
                        testId="comment-edit-clip"
                        node={part(VIDEO, "thumb")}
                        removeNode={part(VIDEO, "thumb.remove")}
                      />
                    </div>
                    {clipUpload?.kind === "failed" && (
                      // That video didn't upload. with its two ways out; a
                      // refusal of the bytes — a failed re-encode among them —
                      // offers Remove it alone (CommentEditVideo.md:19, :71, :105).
                      <UploadErrorLine
                        message={failedClipRowLineOf(gallery) ?? failedLineOf(gallery)}
                        onRetry={clipUpload.retryable ? onRetryUploads : undefined}
                        onRemove={() => onRemovePicture(pictureId(clip))}
                        testId="comment-edit-clip-error"
                      />
                    )}
                    {/* Under the clip a batch's first video became, where its second
                        clip's `A comment carries one video.` stands (ReplyVideo.md:29). */}
                    <RefusedFileList refusals={refusals} onDismiss={onDismissRefusal} testIdPrefix="comment-edit" />
                    {/* One description for the clip, none for its cover. */}
                    <DescribeCounter
                      subject="the video"
                      described={describedCount([clip])}
                      total={1}
                      onDescribe={() => onDescribe(pictureId(clip))}
                      testId="comment-edit-describe-counter"
                      node={part(VIDEO, "describeRow")}
                    />
                  </div>

                  <div className="flex flex-col gap-1.5" {...testAttributes(COVER)}>
                    <FieldLabel node={part(COVER, "label")}>Cover</FieldLabel>
                    {coverChosen(clip) ? (
                      <div className="flex items-center gap-2">
                        <MediaThumb
                          src={
                            clip.newCover !== null
                              ? (previews[clip.newCover.id] ?? null)
                              : clip.kind === "kept"
                                ? clip.coverUrl
                                : null
                          }
                          width={COMMENT_TILE}
                          height={COMMENT_TILE}
                          fit="contain"
                          crop={clip.newCover?.crop ?? null}
                          {...coverThumbState(clip.newCover)}
                          testId="comment-edit-cover"
                          node={part(COVER, "thumb")}
                        />
                        <PillButton
                          variant="text"
                          size="sm"
                          testId="comment-edit-change-cover"
                          node={part(COVER, "change")}
                          onClick={() => coverInput.current?.click()}
                        >
                          Change the cover
                        </PillButton>
                      </div>
                    ) : (
                      // The field's other state: no picture, and the door
                      // (CommentEditVideo.md: "Add a cover and no picture").
                      <InlineAction
                        size="sm"
                        testId="comment-edit-add-cover"
                        onClick={() => coverInput.current?.click()}
                      >
                        Add a cover
                      </InlineAction>
                    )}
                    {clip.newCover?.upload.kind === "failed" && (
                      // The cover is one picture, so its line is the one-picture
                      // line, under the cover row with its two ways out.
                      <UploadErrorLine
                        message={clip.newCover.upload.limited === true ? UPLOAD_LIMITED : failedUploadLine(1)}
                        onRetry={onRetryUploads}
                        onRemove={onRemoveCover}
                        testId="comment-edit-cover-error"
                      />
                    )}
                    <input
                      ref={coverInput}
                      type="file"
                      accept="image/*"
                      data-testid="comment-edit-cover-input"
                      tabIndex={-1}
                      aria-hidden="true"
                      onChange={(event) => {
                        const file = event.target.files?.[0];
                        if (file !== undefined) onPickCover(file);
                        event.target.value = "";
                      }}
                      className="sr-only"
                    />
                  </div>
                </>
              ) : (
                <div className="flex flex-col gap-1.5" {...testAttributes(PICTURES)}>
                  {/* Words alone: the add row alone — no label, no tile, no
                      describe row (CommentEdit.md:19, the board's `body` chip). */}
                  {!wordsAlone && <FieldLabel node={part(PICTURES, "label")}>Pictures</FieldLabel>}
                  <div className="flex flex-wrap items-center gap-2">
                    {gallery.map((picture, index) => {
                      const id = pictureId(picture);
                      const thumb = instance(PICTURES, "thumb", String(index + 1));
                      const upload = picture.kind === "added" ? picture.asset.upload : null;
                      return (
                        <MediaThumb
                          key={id}
                          src={previews[id] ?? null}
                          altText={pictureAltText(picture)}
                          width={COMMENT_TILE}
                          height={COMMENT_TILE}
                          fit="contain"
                          progress={
                            upload !== null &&
                            (upload.kind === "waiting" ||
                              upload.kind === "encoding" ||
                              upload.kind === "uploading" ||
                              upload.kind === "processing")
                              ? "indeterminate"
                              : undefined
                          }
                          failed={upload?.kind === "failed"}
                          onRemove={() => onRemovePicture(id)}
                          testId={`comment-edit-media-${id}`}
                          node={thumb}
                          removeNode={part(thumb, "remove")}
                        />
                      );
                    })}
                    {/* The platform's own dialog: an editor has no pick stage
                        either. NEVER SHUT AT THE CAP — a fifth picture is
                        refused in words, which a closed picker would hide. The
                        same reading keeps clips offered beside pictures: the
                        pictures-or-video refusal is said in words
                        (CommentEdit.md:27), never by a picker hiding them. */}
                    <InlineAction
                      size="sm"
                      testId="comment-edit-add-media"
                      node={part(PICTURES, "add")}
                      onClick={() => pickInput.current?.click()}
                    >
                      {wordsAlone
                        ? "+ Add pictures or a video"
                        : `+ Add pictures · ${gallery.length} of ${COMMENT_ATTACHMENT_CAP}`}
                    </InlineAction>
                    <input
                      ref={pickInput}
                      type="file"
                      accept={`image/*,${PICKABLE_VIDEO_TYPES}`}
                      multiple
                      data-testid="comment-edit-media-input"
                      tabIndex={-1}
                      aria-hidden="true"
                      data-full={full || undefined}
                      onChange={(event) => {
                        const files = event.target.files;
                        if (files !== null && files.length > 0) onPick([...files]);
                        event.target.value = "";
                      }}
                      className="sr-only"
                    />
                  </div>
                  {faulted > 0 && (
                    <UploadErrorLine
                      message={galleryFailedLine(gallery)}
                      onRetry={onRetryUploads}
                      onRemove={onRemoveFailed}
                      count={faulted}
                      testId="comment-edit-upload-error"
                    />
                  )}
                  <RefusedFileList refusals={refusals} onDismiss={onDismissRefusal} testIdPrefix="comment-edit" />
                  {!wordsAlone && (
                    <DescribeCounter
                      described={describedCount(gallery)}
                      total={gallery.length}
                      onDescribe={() => {
                        const first = gallery[0];
                        if (first !== undefined) onDescribe(pictureId(first));
                      }}
                      testId="comment-edit-describe-counter"
                      node={part(PICTURES, "describeRow")}
                    />
                  )}
                </div>
              )}

              {/* The fields carry their own `Tags` and `References` labels. A
                  staged chip or row opens its pair in a sheet over the edit
                  (CommentEdit.md). The fields add nothing themselves, so they
                  hold no cap; the pickers they open hold the comment's ten
                  (TagPicker.md:29, ReferencePicker.md:37). */}
              <TagEntryField
                key={`tags-${standing}`}
                tags={tags}
                onChange={onTags}
                fieldErrors={tagErrors}
                // CommentEdit.md:227, :251: one line for every refused tag,
                // never a reason and never Retry.
                refused={
                  refusedTags.length === 0
                    ? null
                    : {
                        names: refusedTags,
                        line: (
                          <UploadErrorLine
                            message={refusedTagsLine(refusedTags.length)}
                            onRemove={onRemoveRefusedTags}
                            count={refusedTags.length}
                            node={part(NODE, "tags.refused")}
                          />
                        ),
                      }
                }
                testIdPrefix="comment-edit"
                edit="comment"
                locked={busy || locked}
                onOpenPicker={onOpenTagPicker}
                node={part(NODE, "tags")}
                after={withdrawnTags(loadedTags, tags).map((tag) => (
                  <WithdrawnLine
                    key={tag.name}
                    name={`#${tag.name}`}
                    onUndo={() => onUndoTag(tag.name)}
                    testId={`comment-edit-withdrawn-tag-${tag.name}`}
                    node={part(NODE, "tags.withdrawn")}
                  />
                ))}
              />

              <ReferenceEntryField
                key={`references-${standing}`}
                references={references}
                loaded={loadedReferences}
                onChange={onReferences}
                fieldErrors={referenceErrors}
                cap={null}
                testIdPrefix="comment-edit"
                edit="comment"
                locked={busy || locked}
                pairs="sheet"
                onOpenPicker={onOpenReferencePicker}
                node={part(NODE, "references")}
                after={
                  <>
                    {/* CommentEdit.md: a citation whose target never landed reads
                        why, followed by Remove it — never Retry. */}
                    {refusedCitation !== undefined && (
                      <UploadErrorLine
                        message={unlandedCitationLine(refusedCitation)}
                        onRemove={() => onRemoveRefusedCitation(refusedCitation.targetId)}
                        testId="comment-edit-citation-fault"
                      />
                    )}
                    {withdrawnReferences(loadedReferences, references).map((reference) => (
                      <WithdrawnLine
                        key={reference.targetId}
                        name={reference.target.label}
                        onUndo={() => onUndoReference(reference.targetId)}
                        testId={`comment-edit-withdrawn-reference-${reference.targetId}`}
                        node={part(NODE, "references.withdrawn")}
                      />
                    ))}
                  </>
                }
              />

              {/* The two term rows the board draws shut: the licence, stated and
                  locked, then the author's own mark — FactRow's seal emphasis. */}
              <div className="flex flex-col" {...testAttributes(FACTS)}>
                <FactRow
                  label="License"
                  node={part(FACTS, "license")}
                  value={
                    <span
                      className="text-body-medium text-on-surface-variant"
                      {...testAttributes(part(FACTS, "license.value"))}
                    >
                      {licenseName(license)}
                    </span>
                  }
                  action={
                    <span
                      className="inline-flex text-on-surface-variant"
                      aria-label="The license never changes"
                      {...testAttributes(part(FACTS, "license.lock"))}
                    >
                      <LockGlyph />
                    </span>
                  }
                />
                <FactRow
                  label="Sensitive"
                  node={part(FACTS, "sensitive")}
                  value={
                    <span
                      className="text-body-medium text-on-surface-variant"
                      {...testAttributes(part(FACTS, "sensitive.value"))}
                    >
                      {sensitive ? "Marked" : "Not marked"}
                    </span>
                  }
                  action={sensitive ? "Change" : "Mark"}
                  onAction={() => {
                    reasonTouched.current = false;
                    onSensitiveOpen(true);
                  }}
                  testId="comment-edit-open-sensitive"
                  last
                />
              </div>

              <div className="flex-1" />
            </div>

            {refusal && (
              <p role="alert" data-testid="comment-edit-refused" className="m-0 text-body-medium text-error">
                {refusal}
              </p>
            )}

            {/* THE GATE: while the bytes the edit took go up, the seal's line
                over the foot — naming the cover where the edit set one; failed,
                its fault reading with Retry. */}
            {heldFoot ? null : faulted > 0 ? (
              <UploadStatusLine
                done={0}
                total={0}
                failed
                // Nothing retryable: the fact alone, no wait, no Retry (CommentEditVideo.md:103).
                refused={failureRefused(gallery)}
                failedCount={faulted}
                message={failedLineOf(gallery)}
                onRetry={retryable ? onRetryUploads : undefined}
                testId="comment-edit-gate"
                node={part(NODE, "gate")}
              />
            ) : (
              pending > 0 && (
                <UploadStatusLine
                  done={uploadsDone(gallery)}
                  total={editUploads(gallery).length}
                  // What signing waits for: the clip picked here while it
                  // goes up, else the face the edit set, else the pictures.
                  media={clipRunning ? "video" : clip !== undefined ? "cover" : "pictures"}
                  testId="comment-edit-gate"
                  node={part(NODE, "gate")}
                />
              )
            )}

            {/* What the edit would sign, and the way into the detail — or,
                while the last change settles, the hold's line in its place
                (CommentEdit.md:161). */}
            {elsewhere ? (
              <ElsewhereLine node={part(NODE, "elsewhere")} />
            ) : settling ? (
              <SettlingLine node={part(NODE, "settling")} />
            ) : (
              <ActsFooter
                count={count}
                onOpen={() => onActs(true)}
                subline={subline}
                testId="comment-edit-signed-actions"
                node={part(NODE, "acts")}
              />
            )}

            {commit}
          </div>
        </>
      )}

      {/* The reason is the sheet's one field, so what changes inside is its typing. */}
      <div
        className="contents"
        onChange={() => {
          reasonTouched.current = true;
        }}
      >
        <SensitiveSheet
          open={sensitiveOpen}
          reason={sensitiveReason}
          onDone={(next) => {
            onSensitive(next.sensitive);
            if (reasonTouched.current) onSensitiveReason(next.sensitiveReason);
            onSensitiveOpen(false);
          }}
          onClose={() => onSensitiveOpen(false)}
          onHelp={onSensitiveHelp}
          testIdPrefix="comment-edit"
        />
      </div>

      <ActsSheet
        open={actsOpen}
        rows={acts}
        onClose={() => onActs(false)}
        onHelp={onSigningHelp}
        testId="comment-edit-acts-sheet"
      />
    </div>
  );
}

/** What stands under the tags of which the server refused `count` (CommentEdit.md:227, :251). */
function refusedTagsLine(count: number): string {
  return count === 1 ? "This tag didn't land." : `${count} tags didn't land.`;
}

/** How the face this edit set reads on its tile: a ring while it goes up, marked when it failed. */
function coverThumbState(cover: PickedAsset | null): { progress?: "indeterminate"; failed?: boolean } {
  if (cover === null) return {};
  switch (cover.upload.kind) {
    case "waiting":
    case "encoding":
    case "uploading":
    case "processing":
      return { progress: "indeterminate" };
    case "failed":
      return { failed: true };
    default:
      return {};
  }
}
