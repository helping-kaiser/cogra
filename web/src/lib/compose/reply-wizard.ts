// The reply wizard's model, as pure data and pure functions —
// design/designs/canonical/{ReplyCompose,ReplyPicturesWeb,ReplySeal,ReplyPad}.
//
// A COMMENT IS NOT A SMALL POST, so this is its own machine rather than a mode
// of `wizard.ts`, and the differences are exactly the ones the boards draw:
//
//  · TWO STAGES, not four. There is no pick stage — "+ Add pictures" opens the
//    browser's own file dialog, so the pictures land in the composer the reader
//    is already standing on (ReplyCompose and ReplyPicturesWeb are one screen,
//    with and without a tray). There is no crop stage either: a comment's
//    pictures keep their own shape.
//  · WORDS PLUS PICTURES, never the post's words-XOR-media (D16). The words are
//    mandatory and the pictures are the optional half, so there is no mode to
//    switch and the body gate is just "are there words".
//  · A STANCE PAIR, not one number. Publish fixes `pInterest` at 1 and leaves a
//    post's author one free number; a comment's genesis Review carries both, so
//    the seal's Adjust opens the two-axis pad (ReplyPad) rather than the post
//    wizard's single slider.
//
// NO DRAFTS (jakob 2026-09-01). Leaving discards the comment, so nothing here
// persists and there is no draft store beside it. The post wizard's IndexedDB
// draft is untouched — that ruling is about comments only. This is why `leave`
// is not modelled as a state at all: the flow simply ends.
//
// THE SENSITIVE SELF-MARK RIDES HERE, as ReplySeal's third term row draws it.
// It was held back while a sensitive-marked COMMENT had no veiled read state
// to promise; design backlog item 25.4 built that on 2026-09-02 — "the
// reply-wizard lanes can implement ReplySeal 1:1" — so the switch keeps its
// word now. It is complete state on the wire, exactly as it is on an edit.

import type { License } from "@/lib/license";
import { PUBLIC_DOMAIN } from "@/lib/license";
import type { StancePair } from "@/lib/stance/model";
import { clampPair, TAP_DEFAULT } from "@/lib/stance/model";
import type { TagDraft } from "@/lib/topics/draft";
import type { ReferenceDraft } from "@/lib/references/draft";
import {
  commentGate,
  COMMENT_ATTACHMENT_CAP,
  isVideoComment,
  NO_COMMENT_MEDIA,
  pickInto,
  removeFrom,
  withUpload,
  type CommentMedia,
  type Gate,
} from "./comment-media";
import {
  allLimited,
  effectiveCover,
  sensitiveReasonProblem,
  type AssetUpload,
  type CoverAsset,
  type MediaKind,
} from "./wizard";

export type ReplyStep = "compose" | "seal";

/**
 * What the reply answers, as the composer needs to show it.
 *
 * The board pins the target at the top of the composer — a chip carrying the
 * author's avatar, the target's name and a one-line snippet — because a reply
 * written full-screen has otherwise lost sight of what it replies to. `kind`
 * is what separates ReplyEntry's two doors: "Add a comment" pins the post,
 * "Reply" pins the comment it was pressed on.
 */
export type ReplyTarget = {
  readonly id: string;
  readonly kind: "post" | "comment";
  /** The post's title, or the comment author's handle — the chip's first line. */
  readonly label: string;
  readonly authorHandle: string;
  readonly authorName: string;
  readonly avatarUrl: string | null;
  /** One clipped line of what is being answered. */
  readonly snippet: string;
};

export type ReplyState = {
  readonly step: ReplyStep;
  readonly target: ReplyTarget;
  readonly words: string;
  readonly media: CommentMedia;
  /**
   * The video's face — ReplyVideo's cover row. Null on a pictures comment, and
   * on a video whose cover has not been settled yet. It is NOT an attachment:
   * the gallery carries the clip alone and the cover reaches the reader through
   * the clip's own placement, which is also why it takes no description.
   */
  readonly cover: CoverAsset | null;
  /**
   * The stored still nobody chose — the feed-video rulings, 2026-09-23,
   * applied here exactly as on the post wizard: kept apart from `cover` so
   * ReplyVideo's cover row keeps reading `cover` alone for "has a face been
   * chosen", while this carries the silent frame-1 upload through the same
   * cover leg. See `wizard.ts`'s `effectiveCover`.
   */
  readonly autoCover: CoverAsset | null;
  readonly tags: readonly TagDraft[];
  readonly references: readonly ReferenceDraft[];
  readonly license: License;
  /** Where the author stands on what they answer — the genesis Review's pair. */
  readonly stance: StancePair;
  /** The author's own sensitive mark — ReplySeal's third term row. */
  readonly sensitive: boolean;
  /** The line the veil shows; empty is no reason, never an empty string. */
  readonly sensitiveReason: string;
};

/** The policy default the seal shows before anyone opens the pad (+0.10 / +0.10). */
export const DEFAULT_REPLY_STANCE: StancePair = TAP_DEFAULT;

/**
 * The write side's cap on a comment's words, pinned to `client-constants.json`
 * in `lib/client-constants.test.ts`.
 */
export const COMMENT_BODY_MAX_CHARS = 2000;

/**
 * The refusal an over-long comment earns, or null — scalar values, matching
 * the server's `chars().count()` rather than `.length`'s UTF-16 code units.
 */
export function commentBodyProblem(words: string): string | null {
  return [...words.trim()].length > COMMENT_BODY_MAX_CHARS
    ? `A comment is at most ${COMMENT_BODY_MAX_CHARS.toLocaleString("en-US")} characters.`
    : null;
}

export function emptyReply(target: ReplyTarget): ReplyState {
  return {
    step: "compose",
    target,
    words: "",
    media: NO_COMMENT_MEDIA,
    cover: null,
    autoCover: null,
    tags: [],
    references: [],
    license: PUBLIC_DOMAIN,
    stance: DEFAULT_REPLY_STANCE,
    sensitive: false,
    sensitiveReason: "",
  };
}

// ---------------------------------------------------------------- the steps

const STEPS: readonly ReplyStep[] = ["compose", "seal"];

export function stepIndex(state: ReplyState): number {
  return Math.max(0, STEPS.indexOf(state.step));
}

/** Null at the seal — it advances by signing, not by stepping. */
export function nextStep(state: ReplyState): ReplyStep | null {
  return STEPS[stepIndex(state) + 1] ?? null;
}

/** Null on the composer, where the arrow leaves for the thread. */
export function previousStep(state: ReplyState): ReplyStep | null {
  const index = stepIndex(state);
  return index > 0 ? (STEPS[index - 1] ?? null) : null;
}

// ------------------------------------------------------------- the gates

/**
 * Whether the composer may hand over to the seal.
 *
 * IT DOES NOT WAIT FOR THE UPLOADS, and that is the board's own rule:
 * ReplyPicturesWeb's Next leads to ReplySeal *or* to the gated seal
 * (ComposeSealUploading) when bytes are still moving. Holding the reader on
 * the composer instead would strand them in front of a button that does
 * nothing while the pictures upload — the seal is where the waiting is shown,
 * because the seal is where the waiting matters.
 */
export function advanceGate(state: ReplyState): Gate {
  if (state.words.trim() === "") return { ok: false, reason: "A comment needs words." };
  const bodyIssue = commentBodyProblem(state.words);
  if (bodyIssue !== null) return { ok: false, reason: bodyIssue };
  if (state.media.length > COMMENT_ATTACHMENT_CAP) {
    return {
      ok: false,
      reason: `A comment carries at most ${COMMENT_ATTACHMENT_CAP} pictures.`,
    };
  }
  return { ok: true };
}

/**
 * Whether the seal's own button may sign. STRICTER than the advance gate, and
 * this is where the difference lives: an attachment names an asset id, so a
 * comment cannot be prepared while a picture is still on its way. A batch that
 * was still arriving when Next was pressed settles under the gate line here
 * rather than bouncing the reader back a stage (ComposeSealUploading).
 */
export function sealGate(state: ReplyState): Gate {
  // The composer already refuses it, but the seal is the boundary the server
  // sees — a state that reached here over-length would sign a refusal.
  const bodyIssue = commentBodyProblem(state.words);
  if (bodyIssue !== null) return { ok: false, reason: bodyIssue };
  // The reason is entered on the seal itself, and only while the mark is on:
  // an unmarked reply's reason is never sent, so an over-length leftover from
  // a mark switched back off would refuse a write the server never sees.
  if (state.sensitive) {
    const reasonIssue = sensitiveReasonProblem(state.sensitiveReason);
    if (reasonIssue !== null) return { ok: false, reason: reasonIssue };
  }
  return commentGate(state.words, state.media, effectiveCover(state.cover, state.autoCover));
}

/** What the seal's gate line reads: how far the reply's bytes have come. */
export type SealUploads = {
  /** Still moving — a press made now is held until they land. */
  readonly pending: number;
  /** Did not land — the one thing that closes the commit. */
  readonly failed: number;
  readonly done: number;
  readonly total: number;
  /** The clip's gate names the video, a gallery's the pictures. */
  readonly video: boolean;
  /**
   * Every failure is one no retry can change — a refusal, or a clip whose
   * re-encode failed — so the gate keeps the fact alone, no wait and no Retry
   * (ReplySealUploadFailed.md:7-9, ReplySealUploading.md:17).
   */
  readonly refused: boolean;
};

function refusedOnly(uploads: readonly AssetUpload[]): boolean {
  const failed = uploads.filter((upload) => upload.kind === "failed");
  return failed.length > 0 && failed.every((upload) => !upload.retryable);
}

function moving(upload: AssetUpload): boolean {
  return (
    upload.kind === "waiting" ||
    upload.kind === "encoding" ||
    upload.kind === "uploading" ||
    upload.kind === "processing"
  );
}

/**
 * The gate line's reading (ReplySealUploading.md:3-5, ReplySealUploadFailed.md).
 * A clip counts as ONE thing to wait for, its face included — the line says
 * `Uploading 0 of 1 — signing waits for the video.` until both have landed,
 * because the video cannot be created without the face it rides with.
 */
/**
 * Whether every failed upload the seal waits for met the rate limit: the gate
 * then reads the limit sentence before `Signing waits for it.`
 * (ReplySealUploadFailed.md, round 88 lane E, jakob 2026-12-16, point 25).
 */
export function sealLimited(state: ReplyState): boolean {
  const face = isVideoReply(state) ? effectiveCover(state.cover, state.autoCover) : null;
  const legs = face === null ? state.media.map((a) => a.upload) : [...state.media.map((a) => a.upload), face.upload];
  return allLimited(legs);
}

export function sealUploads(state: ReplyState): SealUploads {
  if (isVideoReply(state)) {
    const face = effectiveCover(state.cover, state.autoCover);
    const legs = face === null ? state.media.map((a) => a.upload) : [...state.media.map((a) => a.upload), face.upload];
    const failed = legs.some((upload) => upload.kind === "failed") ? 1 : 0;
    const pending = failed === 0 && legs.some(moving) ? 1 : 0;
    return {
      pending,
      failed,
      done: 1 - pending - failed,
      total: 1,
      video: true,
      refused: refusedOnly(legs),
    };
  }
  const pending = state.media.filter((asset) => moving(asset.upload)).length;
  const failed = state.media.filter((asset) => asset.upload.kind === "failed").length;
  return {
    pending,
    failed,
    done: state.media.length - pending - failed,
    total: state.media.length,
    video: false,
    refused: refusedOnly(state.media.map((asset) => asset.upload)),
  };
}

/**
 * Why the seal's commit is CLOSED, or null when it may be pressed.
 *
 * BYTES STILL ON THEIR WAY NEVER CLOSE IT (ReplySealUploading.md:7): Sign
 * comment stays enabled and a press is held until the last upload lands. So
 * a refusal of `sealGate` that is only the wait reads as open here; a failed
 * upload, an over-long body or reason, still closes it.
 */
export function sealClosed(state: ReplyState): string | null {
  const gate = sealGate(state);
  if (gate.ok) return null;
  const uploads = sealUploads(state);
  if (uploads.failed === 0 && uploads.pending > 0) {
    // `commentGate` asks about the uploads last: with what is still moving set
    // aside, the seal opens unless something before the wait refuses.
    const settled = sealGate({
      ...state,
      media: state.media.filter((asset) => !moving(asset.upload)),
      cover: null,
      autoCover: null,
    });
    return settled.ok ? null : settled.reason;
  }
  return gate.reason;
}

/** Whether the composer is standing in ReplyVideo rather than ReplyPicturesWeb. */
export function isVideoReply(state: ReplyState): boolean {
  return isVideoComment(state.media);
}

/**
 * Whether anything would be lost by leaving.
 *
 * The leave edges route through DiscardConfirm only when something is written —
 * "empty — leaves at once" — so this is the question the X asks before it opens
 * a dialog. Everything an author put in counts, not just the words: a picked
 * clip is work too.
 */
export function replyHasContent(state: ReplyState): boolean {
  return (
    state.words.trim() !== "" ||
    state.media.length > 0 ||
    state.tags.length > 0 ||
    state.references.length > 0
  );
}

// ------------------------------------------------------------- the outputs

/**
 * What "Sign comment" would sign. The comment is one act; each topic and each
 * citation is its own. Attaching mints no record — the pictures were uploaded
 * before any of this, outside the graph entirely.
 */
export function signedActions(state: ReplyState): number {
  return 1 + state.tags.length + state.references.length;
}

/** The seal's lede: what is answered, and how long the answer is. */
export function replySummary(state: ReplyState): string {
  const count = [...state.words.trim()].length;
  const characters = count === 1 ? "1 character" : `${count} characters`;
  // A post is named by its title, a comment by its author's handle — the one
  // line besides the act row that names the target (ReplySealComment.md:3-5).
  const answered =
    state.target.kind === "post" ? `"${state.target.label}"` : `@${state.target.authorHandle}`;
  return `Reply to ${answered} — ${characters}.`;
}

/** The acts card's first row — what the one signed act actually is. */
export function replyActLabel(target: ReplyTarget): string {
  return target.kind === "post"
    ? `Reply to @${target.authorHandle}'s post`
    : `Reply to @${target.authorHandle}'s comment`;
}

// ------------------------------------------------------------- the actions

export type ReplyAction =
  | { type: "words"; words: string }
  | { type: "pick"; assets: readonly { id: string; file: Blob; kind?: MediaKind }[] }
  | { type: "unpick"; id: string }
  | { type: "cover"; cover: CoverAsset | null }
  | { type: "coverUpload"; upload: AssetUpload }
  | { type: "autoCover"; cover: CoverAsset | null }
  | { type: "autoCoverUpload"; upload: AssetUpload }
  | { type: "altText"; id: string; altText: string }
  | { type: "upload"; id: string; upload: AssetUpload }
  | { type: "tags"; tags: readonly TagDraft[] }
  | { type: "references"; references: readonly ReferenceDraft[] }
  | { type: "license"; license: License }
  | { type: "stance"; stance: StancePair }
  | { type: "sensitive"; sensitive: boolean }
  | { type: "sensitiveReason"; reason: string }
  | { type: "advance" }
  | { type: "back" };

export function replyReducer(state: ReplyState, action: ReplyAction): ReplyState {
  switch (action.type) {
    case "words":
      return { ...state, words: action.words };

    case "pick":
      // The cap is enforced on the way in, by the shared model: a fifth picture
      // refused after it uploaded wastes the upload and the wait.
      return { ...state, media: pickInto(state.media, action.assets) };

    case "unpick": {
      const media = removeFrom(state.media, action.id);
      // ReplyVideo's remove-× leads back to ReplyCompose — "the video leaves,
      // the composer is words again" — so the face goes with the clip. A cover
      // left behind would upload for a video no longer in the comment, and
      // the silent one goes with it for the same reason.
      return {
        ...state,
        media,
        cover: media.length === 0 ? null : state.cover,
        autoCover: media.length === 0 ? null : state.autoCover,
      };
    }

    case "cover":
      return { ...state, cover: action.cover };

    case "coverUpload":
      return state.cover === null
        ? state
        : { ...state, cover: { ...state.cover, upload: action.upload } };

    case "autoCover":
      return { ...state, autoCover: action.cover };

    case "autoCoverUpload":
      return state.autoCover === null
        ? state
        : { ...state, autoCover: { ...state.autoCover, upload: action.upload } };

    case "altText":
      return {
        ...state,
        media: state.media.map((asset) =>
          asset.id === action.id ? { ...asset, altText: action.altText } : asset,
        ),
      };

    case "upload":
      return { ...state, media: withUpload(state.media, action.id, action.upload) };

    case "tags":
      return { ...state, tags: action.tags };

    case "references":
      return { ...state, references: action.references };

    case "license":
      return { ...state, license: action.license };

    case "sensitive":
      // Unmarking keeps the words: the sheet greys the reason rather than
      // clearing it, so a mark taken off and put back on says the same thing.
      return { ...state, sensitive: action.sensitive };

    case "sensitiveReason":
      return { ...state, sensitiveReason: action.reason };

    case "stance":
      // Clamped here rather than trusted from a control: the contract's
      // Dimension is the closed interval, and the pad is not the only caller.
      return { ...state, stance: clampPair(action.stance) };

    case "advance": {
      if (!advanceGate(state).ok) return state;
      const next = nextStep(state);
      return next === null ? state : { ...state, step: next };
    }

    case "back": {
      const previous = previousStep(state);
      return previous === null ? state : { ...state, step: previous };
    }
  }
}
