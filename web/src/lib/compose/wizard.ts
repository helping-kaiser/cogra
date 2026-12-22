// The compose wizard's model, as pure data and pure functions.
//
// The wizard is a sequence of screens over one draft, and every rule worth
// getting right is a rule about that draft rather than about a screen: the body
// is words XOR media, the whole post shares one crop shape, an asset is only
// attachable once its bytes are on the server, and the seal may not be reached
// while any of that is unsettled. Keeping the rules here — with no React, no
// DOM, and no network — is what lets every branch be tested directly, which is
// the only way a five-screen flow with concurrent uploads stays honest.
//
// THE BODY XOR (D16). The contract refuses a post carrying both words and
// attachments and refuses one carrying neither, so the wizard's top-level branch
// IS that choice. Switching sides does not destroy the other side's draft — a
// reader who taps "Add pictures instead" and changes their mind would otherwise
// lose their paragraphs to a mis-tap — but only the active side is ever sent.

import type { GalleryEntryDraft } from "@/lib/api/content-api";
import type { KnownMedia } from "@/lib/api/media-api";
import { ledgerEntry, type MediaLedger } from "@/lib/compose/payload-expectation";
import type { Crop } from "@/lib/ui2/media/crop";
import { CENTERED, reshape } from "@/lib/ui2/media/crop";
import { POST_SHAPES, type PostShape } from "@/lib/ui2/media/aspect";
import type { License } from "@/lib/license";
import { PUBLIC_DOMAIN } from "@/lib/license";
import type { TagDraft } from "@/lib/topics/draft";
import type { ReferenceDraft } from "@/lib/references/draft";
import type { KeyboardClass } from "@/lib/ui2/screen-layer";
import type { SigningAttempt } from "@/lib/compose/same-signing";

/**
 * The write side's cap; a whole-batch refusal, so the picker enforces it too.
 * Pinned to `client-constants.json` in `lib/client-constants.test.ts`.
 */
export const POST_ATTACHMENT_CAP = 10;

/**
 * The write side's cap on a title, pinned to `client-constants.json` in
 * `lib/client-constants.test.ts`.
 */
export const TITLE_MAX_CHARS = 100;

/**
 * A title's length as the SERVER measures it — Unicode scalar values, which
 * is what Rust's `chars().count()` counts.
 *
 * `"".length` counts UTF-16 code units instead, so one emoji weighs two there
 * and one here. That difference is why the field carries this check rather
 * than an HTML `maxLength`, whose unit is the code unit: a native cap would
 * stop a title the server would have taken, and a client stricter than the
 * server is the one failure a mirrored cap must not have.
 */
export function titleLength(title: string): number {
  return [...title.trim()].length;
}

/** The refusal an over-long title earns, or null. */
export function titleProblem(title: string): string | null {
  return titleLength(title) > TITLE_MAX_CHARS
    ? `A title is at most ${TITLE_MAX_CHARS.toLocaleString("en-US")} characters.`
    : null;
}

/**
 * The write side's cap on a description, pinned to `client-constants.json` in
 * `lib/client-constants.test.ts`.
 */
export const DESCRIPTION_MAX_CHARS = 500;

/** The refusal an over-long description earns, or null. Scalar values, as `titleProblem`. */
export function descriptionProblem(description: string): string | null {
  return [...description.trim()].length > DESCRIPTION_MAX_CHARS
    ? `A description is at most ${DESCRIPTION_MAX_CHARS.toLocaleString("en-US")} characters.`
    : null;
}

/**
 * The write side's cap on a words-mode body, pinned to `client-constants.json`
 * in `lib/client-constants.test.ts`.
 */
export const BODY_MAX_CHARS = 5000;

/** The refusal an over-long body earns, or null. Scalar values, as `titleProblem`. */
export function bodyProblem(body: string): string | null {
  return [...body.trim()].length > BODY_MAX_CHARS
    ? `A post's words are at most ${BODY_MAX_CHARS.toLocaleString("en-US")} characters.`
    : null;
}

/**
 * The write side's cap on a sensitive-mark reason, pinned to
 * `client-constants.json` in `lib/client-constants.test.ts`.
 */
export const SENSITIVE_REASON_MAX_CHARS = 140;

/** The refusal an over-long reason earns, or null. Scalar values, as `titleProblem`. */
export function sensitiveReasonProblem(reason: string): string | null {
  return [...reason.trim()].length > SENSITIVE_REASON_MAX_CHARS
    ? `A reason is at most ${SENSITIVE_REASON_MAX_CHARS.toLocaleString("en-US")} characters.`
    : null;
}

export type BodyMode = "words" | "media";

/**
 * What a picked file is. The two kinds compose differently — ten pictures OR
 * one video and its cover, never both — so the distinction has to be in the
 * model rather than read off a MIME type at every call site.
 */
export type MediaKind = "picture" | "video";

export type Step = "pick" | "crop" | "cover" | "details" | "seal";

/**
 * One asset's journey to the server. `encoding` and `uploading` are separate
 * because they fail differently and the reader can act on only one of them: an
 * encode that fails is a picture this browser cannot read, an upload that fails
 * is worth a retry.
 *
 * `processing` is the bytes' own wait, after the upload has already landed:
 * the server answered PROCESSING rather than READY and is re-encoding the
 * asset (api-spec.md "Upload and gallery limits") — every Android upload and
 * every web upload this browser could compress lands READY at once and never
 * passes through it; it is the fallback-browser-original's path alone. It
 * reads exactly like `uploading` everywhere the reader sees it (the ring
 * turns, the seal waits) because there is nothing more specific to say yet —
 * the distinction only matters to the code deciding what to poll next.
 */
export type AssetUpload =
  | { readonly kind: "waiting" }
  | { readonly kind: "encoding" }
  | { readonly kind: "uploading" }
  | { readonly kind: "processing"; readonly mediaId: string }
  | {
      readonly kind: "done";
      readonly mediaId: string;
      /**
       * The digests the intent check holds this asset's manifest entry to:
       * the upload digest this device computed and the server echoed, and
       * the rendition digest it read at READY. It persists with the draft,
       * so a restored draft is checked as it was uploaded. Absent only on a
       * draft saved before the upload digest existed, which is re-sent on
       * restore (`draft-store.ts`) rather than signed blind.
       */
      readonly media?: KnownMedia;
    }
  | {
      readonly kind: "failed";
      readonly message: string;
      readonly retryable: boolean;
      /**
       * The server refused the upload with RATE_LIMITED past the client's
       * bounded re-sends: the row and the gate read the limit sentence in the
       * failed-upload fact's place (round 88 lane E, jakob 2026-12-16, point 25).
       */
      readonly limited?: boolean;
    };

/**
 * The limit line a rate-limited upload reads, in its SHORT form on the eleven
 * upload hosts (jakob 2026-12-16, point 25, in its short form; round 88 lane G):
 * the row's Retry and Remove it stay, and a seal's gate adds `Signing waits
 * for it.` itself. The long `NOT_A_RETRY_LIMIT_LINE` stays on the not-a-retry
 * hosts, the key-backup limit and Cancel the change.
 */
export const UPLOAD_LIMITED = "Limit reached for now.";

/** Whether every failed upload among `uploads` was refused by the rate limit. */
export function allLimited(uploads: readonly AssetUpload[]): boolean {
  const failed = uploads.filter((upload) => upload.kind === "failed");
  return failed.length > 0 && failed.every((upload) => upload.kind === "failed" && upload.limited === true);
}

/**
 * The row's line for an asset the server will never serve — a clip whose
 * re-encode failed reads as a file the server refused (ComposeUploading.md:23):
 * `That video didn't upload.` with `Remove it` alone. A seal's gate says
 * `The video didn't upload.` for the same clip.
 */
export const SERVER_REFUSED = {
  picture: "One picture didn't upload.",
  video: "That video didn't upload.",
} as const;

/** Whether a failed clip is one the server refused to serve (its re-encode failed). */
export function serverRefusedClip(upload: AssetUpload): boolean {
  return upload.kind === "failed" && !upload.retryable && upload.message === SERVER_REFUSED.video;
}

export type PickedAsset = {
  /** Stable for the asset's whole life in the draft, including across a restore. */
  readonly id: string;
  /** The picked original. The crop and the downscale are applied at encode time. */
  readonly file: Blob;
  readonly crop: Crop;
  /** What a blind reader reads. It rides the upload, so it is entered before it. */
  readonly altText: string;
  readonly upload: AssetUpload;
  /** Absent on drafts written before video; read through `kindOf`, never raw. */
  readonly kind?: MediaKind;
  /**
   * A clip's displayed shape — width ÷ height after the container's rotation,
   * read off its header when it is picked. It is what decides whether the
   * cover step stands (`isVerticalClip`), so it rides the draft. Absent on a
   * picture and on a draft written before the shape was kept; null where the
   * decoder reported no size.
   */
  readonly clipRatio?: number | null;
};

/** What a picked asset is, defaulting a pre-video draft to the only kind it could hold. */
export function kindOf(asset: PickedAsset): MediaKind {
  return asset.kind ?? "picture";
}

/**
 * A clip TALLER THAN WIDE — the shape whose cover step is skipped.
 *
 * The drawn rule (design/readme.md, the video-cover round: "No-cover is
 * first-class, and the default is shape-keyed"; ComposePickVideo.md): a
 * vertical clip defaults to no cover, horizontal and square keep the frame
 * picker, and SHAPE ALONE DECIDES, never length. So the test is height over
 * width on the displayed dimensions, with no band around square — an exact
 * 1:1 keeps the step. A shape not known (or not a usable ratio) is NOT
 * vertical, so the step stands: the step existing is the conservative
 * default, and the author can always leave it without a face. Android's
 * `PickedAsset.isVerticalClip` draws the same line.
 */
export function isVerticalClip(asset: PickedAsset): boolean {
  const ratio = asset.clipRatio;
  return (
    kindOf(asset) === "video" &&
    typeof ratio === "number" &&
    Number.isFinite(ratio) &&
    ratio > 0 &&
    ratio < 1
  );
}

/**
 * The video's poster — its own standalone asset, named by the clip's
 * placement rather than carried in the gallery.
 *
 * It is not an attachment: the post's gallery carries the video alone, and the
 * cover reaches the reader through the placement's own `coverMedia`. That is
 * why it sits beside `assets` rather than in it — a cover in the gallery would
 * publish a second picture nobody attached, and would break the one counting
 * rule the body has: ten pictures or one video.
 */
export type CoverAsset = {
  readonly id: string;
  readonly file: Blob;
  /**
   * Which offer it came from: an index into the frames pulled off the clip, or
   * -1 for a picture of the author's own. The index is what re-selects the
   * right tile when the screen is reopened or a draft is restored.
   */
  readonly frame: number;
  readonly upload: AssetUpload;
};

/** A picture of the author's own rather than a frame out of the clip. */
export const COVER_FROM_PICTURE = -1;

/**
 * The face that actually rides the clip's placement: a chosen cover always
 * wins, and a silent `autoCover` counts only while it has not failed.
 *
 * A FAILED AUTO-COVER IS TREATED AS NONE, never as a failure to report — the
 * feed-video ruling's silence covers the upload leg exactly as it covers a
 * clip that offered no frames to begin with, so both dead ends must read the
 * same way to the gate that decides whether the seal may proceed and to
 * `attachmentClaims`'s `coverMediaId`. A PENDING auto-cover still counts,
 * because the seal must wait to find out whether it will produce a still
 * before deciding the post is ready.
 */
export function effectiveCover(
  cover: CoverAsset | null,
  autoCover: CoverAsset | null,
): CoverAsset | null {
  if (cover !== null) return cover;
  return autoCover !== null && autoCover.upload.kind !== "failed" ? autoCover : null;
}

export type WizardState = {
  readonly step: Step;
  readonly mode: BodyMode;
  readonly words: string;
  readonly assets: readonly PickedAsset[];
  /**
   * The video's face. Null on a picture post, and on a video whose cover the
   * author has not settled yet — the cover screen fills it the moment it can.
   */
  readonly cover: CoverAsset | null;
  /**
   * The stored still nobody chose — the feed-video rulings, 2026-09-23. A
   * clip that reaches upload with `cover` still null gets its own frame 1
   * uploaded through this exactly as `cover` would be, so a reading surface
   * is never handed a video with no face at all. Kept apart from `cover`
   * rather than written into it: every screen that draws "has the author
   * picked a face" (the door, the tile's inset mark, the describe sheet)
   * reads `cover` alone, and must go on seeing null until a real choice is
   * made — this field is upload plumbing, never drawn.
   */
  readonly autoCover: CoverAsset | null;
  /** One shape for the whole post; the framing inside it is per picture. */
  readonly shape: PostShape;
  /** Which asset the crop screen is working on. */
  readonly focused: number;
  readonly title: string;
  readonly description: string;
  readonly tags: readonly TagDraft[];
  readonly references: readonly ReferenceDraft[];
  readonly license: License;
  /**
   * The author's own sensitive mark — the seal's switch. It veils the pictures
   * and the description; the title stays readable, so choosing is informed.
   */
  readonly sensitive: boolean;
  /** Shown on the veil when it is given. Blank counts as none. */
  readonly sensitiveReason: string;
  /**
   * The author's BACKING of their own post — the Publish record's `pDirected`
   * (PR-101). `pInterest` is census-fixed at 1 for Publish, so there is one
   * free number here and not a pair; the low-defaults policy value is +0.1.
   */
  readonly pDirected: number;
  /**
   * The signing this draft already started, if one did not answer: what a
   * Retry asks again rather than preparing a second post (same-signing.ts).
   * It rides the draft so a reload still asks the same signing.
   */
  readonly attempt: SigningAttempt | null;
};

/** The policy default the seal shows before anyone touches it. */
export const DEFAULT_P_DIRECTED = 0.1;

export function emptyWizard(): WizardState {
  return {
    step: "pick",
    mode: "media",
    words: "",
    assets: [],
    cover: null,
    autoCover: null,
    shape: "tall",
    focused: 0,
    title: "",
    description: "",
    tags: [],
    references: [],
    license: PUBLIC_DOMAIN,
    sensitive: false,
    sensitiveReason: "",
    pDirected: DEFAULT_P_DIRECTED,
    attempt: null,
  };
}

// ---------------------------------------------------------------- the steps

const WORD_STEPS: readonly Step[] = ["pick", "details", "seal"];
const PICTURE_STEPS: readonly Step[] = ["pick", "crop", "details", "seal"];
const VIDEO_STEPS: readonly Step[] = ["pick", "cover", "details", "seal"];
const VERTICAL_VIDEO_STEPS: readonly Step[] = ["pick", "details", "seal"];

/** Whether the body is the moving kind — one video, and the cover it carries. */
export function isVideoPost(state: WizardState): boolean {
  const first = state.assets[0];
  return state.mode === "media" && first !== undefined && kindOf(first) === "video";
}

/**
 * Whether this clip goes pick → details, the cover step skipped for its
 * shape (`publish-a-vertical-video`). Its details stage carries the `Add a
 * cover` door, and that door is the step's only entrance
 * (`give-a-vertical-clip-a-cover`).
 */
export function skipsCoverStep(state: WizardState): boolean {
  const first = state.assets[0];
  return isVideoPost(state) && first !== undefined && isVerticalClip(first);
}

/**
 * The screens this draft actually has.
 *
 * A VIDEO SKIPS THE CROP AND TAKES THE COVER INSTEAD, which is what the graph
 * draws: ComposePick's Next branches "pictures — the crop" against "a video —
 * its face", and the crop board draws no video at all. The two screens are
 * alternatives rather than a sequence, so a video post is the same four stages
 * deep as a picture post and Back never lands on a screen that has nothing to
 * show.
 *
 * A VERTICAL CLIP HAS NO COVER STEP IN ITS SEQUENCE AT ALL (ComposePickVideo.md:
 * "press Next GIVEN the clip is vertical -> the details stage opens with its
 * Add a cover door AND NEVER the cover step opens"). The step is still
 * reachable from the details door, as a detour above details rather than a
 * stage of the sequence — see `stepIndex`.
 */
export function stepsFor(state: WizardState): readonly Step[] {
  if (state.mode === "words") return WORD_STEPS;
  if (!isVideoPost(state)) return PICTURE_STEPS;
  return skipsCoverStep(state) ? VERTICAL_VIDEO_STEPS : VIDEO_STEPS;
}

/** Whether the cover step stands as the details door's detour rather than in the sequence. */
function onCoverDetour(state: WizardState): boolean {
  return state.step === "cover" && skipsCoverStep(state);
}

/**
 * How deep the stage stands. The details door's cover step is one level
 * ABOVE details — it was opened from there, its Next and its Back both come
 * back there — so the browser's history marks it as the entry past details.
 */
export function stepIndex(state: WizardState): number {
  if (onCoverDetour(state)) return stepsFor(state).indexOf("details") + 1;
  return Math.max(0, stepsFor(state).indexOf(state.step));
}

/** Null at the end of the sequence — the seal advances by signing, not by stepping. */
export function nextStep(state: WizardState): Step | null {
  // ComposeDetailsVideo.md: "tap Add a cover -> the cover step opens AND its
  // Next comes back to this stage".
  if (onCoverDetour(state)) return "details";
  const steps = stepsFor(state);
  return steps[stepIndex(state) + 1] ?? null;
}

/** Null on the first screen, where "back" leaves the wizard entirely. */
export function previousStep(state: WizardState): Step | null {
  // ComposeCover.md: "press the header back arrow GIVEN the step was opened
  // by the details stage's Add a cover -> the details stage comes back".
  if (onCoverDetour(state)) return "details";
  const steps = stepsFor(state);
  const index = stepIndex(state);
  return index > 0 ? (steps[index - 1] ?? null) : null;
}

// ------------------------------------------------------------- the guards

export type Blocked = { readonly ok: false; readonly reason: string };
export type Allowed = { readonly ok: true };
export type Gate = Allowed | Blocked;

const ALLOWED: Gate = { ok: true };

/** Whether the body — the one mandatory field — is there at all. */
export function bodyGate(state: WizardState): Gate {
  if (state.mode === "words") {
    if (state.words.trim() === "") return { ok: false, reason: "The post needs a body." };
    const problem = bodyProblem(state.words);
    return problem === null ? ALLOWED : { ok: false, reason: problem };
  }
  // THE EMPTY PICK STEP SAYS NOTHING (copy-voice, round 22; ComposePick.md):
  // Next stays inert and no line asks for a pick — a refusal answers a file,
  // never the absence of one. The empty reason is the silence.
  if (state.assets.length === 0) {
    return { ok: false, reason: "" };
  }
  if (state.assets.length > POST_ATTACHMENT_CAP) {
    return {
      ok: false,
      reason: `A post carries at most ${POST_ATTACHMENT_CAP} pictures.`,
    };
  }
  return ALLOWED;
}

/** The details are optional, but a title or a description that is there answers to its cap. */
export function detailsGate(state: WizardState): Gate {
  const titleIssue = titleProblem(state.title);
  if (titleIssue !== null) return { ok: false, reason: titleIssue };
  // The words side carries no description, so one left over the cap beside
  // pictures the author swapped away never holds the words post up.
  const descriptionIssue = state.mode === "media" ? descriptionProblem(state.description) : null;
  return descriptionIssue === null ? ALLOWED : { ok: false, reason: descriptionIssue };
}

/**
 * The cover screen's own gate. A faceless video is not a wall: the contract,
 * the database, and the backend all accept a placement naming no cover, so
 * nothing here should refuse what the rest of the system already allows (jakob,
 * 2026-09-10 — "going without a cover is always possible"). Nothing about the
 * stage's own progress narrows it either: whether the frames are still being
 * read, have arrived, or never came, Next is live and no cover is the default
 * it carries ("Next stays live: a post can always go without a cover").
 */
export function coverGate(): Gate {
  return ALLOWED;
}

/** Every upload this draft is waiting on — the cover counts, though it is no attachment. */
function allUploads(state: WizardState): readonly AssetUpload[] {
  const uploads = state.assets.map((asset) => asset.upload);
  const cover = effectiveCover(state.cover, state.autoCover);
  return cover === null ? uploads : [...uploads, cover.upload];
}

export function uploadsPending(state: WizardState): number {
  return allUploads(state).filter(
    (upload) =>
      upload.kind === "waiting" ||
      upload.kind === "encoding" ||
      upload.kind === "uploading" ||
      upload.kind === "processing",
  ).length;
}

export function uploadsFailed(state: WizardState): number {
  return allUploads(state).filter((upload) => upload.kind === "failed").length;
}

/**
 * The seal gate. An attachment names an asset id, so a post cannot be prepared
 * while any picture is still on its way — and saying so plainly beats a submit
 * button that refuses for reasons the reader cannot see.
 */
export function sealGate(state: WizardState): Gate {
  const body = bodyGate(state);
  if (!body.ok) return body;
  // The details screen already refuses it, but the seal is the boundary the
  // server sees — a draft that reached here over-titled would sign a refusal.
  const details = detailsGate(state);
  if (!details.ok) return details;
  // The reason is entered on the seal itself, so this is the one place that
  // can catch it — and only while the mark is on: an unmarked draft's reason
  // is never sent (`sensitiveInput`), so an over-length leftover from a mark
  // switched back off would refuse a write the server was never going to see.
  if (state.sensitive) {
    const reasonIssue = sensitiveReasonProblem(state.sensitiveReason);
    if (reasonIssue !== null) return { ok: false, reason: reasonIssue };
  }
  if (state.mode === "words") return ALLOWED;
  const cover = coverGate();
  if (!cover.ok) return cover;
  // A video post's two uploads are the clip and its cover, so the count is
  // never the plural "pictures" a gallery would report — it says "video"
  // whichever of the two is still moving, because both are the one body.
  const video = isVideoPost(state);
  const failed = uploadsFailed(state);
  if (failed > 0) {
    return {
      ok: false,
      reason: video
        ? "The video didn't upload."
        : failed === 1
          ? "One picture didn't upload."
          : `${failed} pictures didn't upload.`,
    };
  }
  const pending = uploadsPending(state);
  if (pending > 0) {
    return {
      ok: false,
      reason: video
        ? "The video is still uploading."
        : pending === 1
          ? "One picture is still uploading."
          : `${pending} pictures are still uploading.`,
    };
  }
  return ALLOWED;
}

/** Whether the step the reader is on may hand over to the next one. */
export function advanceGate(state: WizardState): Gate {
  switch (state.step) {
    case "pick":
      return bodyGate(state);
    // A frame is selected the moment the clip is read, so this only ever
    // speaks when no frame could be taken and no picture was chosen.
    case "cover":
      return coverGate();
    // Every picture has a crop from the moment it is picked, so that screen
    // cannot be incomplete.
    case "crop":
      return ALLOWED;
    case "details":
      return detailsGate(state);
    case "seal":
      return sealGate(state);
  }
}

// ------------------------------------------------------------- the outputs

/**
 * What pressing "Sign and publish" would sign. The post is one act; each topic
 * and each citation is its own. Attaching mints no record and costs nothing —
 * the pictures were uploaded before any of this, outside the graph entirely.
 */
export function signedActions(state: WizardState): number {
  return 1 + state.tags.length + state.references.length;
}

/**
 * The gallery in order, or null while any asset is still unresolved.
 *
 * THE POSTER RIDES THE CLIP'S PLACEMENT, never a gallery entry of its own —
 * that is what keeps "ten pictures or one video" one counting rule. A cover
 * the author chose but whose upload has not landed makes the whole gallery
 * unresolved: publishing the clip faceless because its poster was a moment
 * behind is the one outcome that quietly drops what they picked.
 */
export function attachmentClaims(state: WizardState): readonly GalleryEntryDraft[] | null {
  if (state.mode === "words") return null;
  const cover = effectiveCover(state.cover, state.autoCover);
  if (cover !== null && cover.upload.kind !== "done") return null;
  const coverMediaId = cover?.upload.kind === "done" ? cover.upload.mediaId : null;
  // TAKEN means the effective cover came from the silent leg with no author
  // choice at all: `effectiveCover` always prefers a chosen `state.cover`, so
  // reaching a non-null `coverMediaId` with `state.cover` still null can only
  // mean `autoCover` supplied it.
  const coverTaken = coverMediaId !== null && state.cover === null;
  const claims: GalleryEntryDraft[] = [];
  for (const asset of state.assets) {
    if (asset.upload.kind !== "done") return null;
    // Blank is not a description: a decorative picture carries null so a
    // screen reader is told "no description" rather than "described as
    // nothing".
    claims.push({
      mediaId: asset.upload.mediaId,
      altText: asset.altText.trim() === "" ? null : asset.altText.trim(),
      coverMediaId: kindOf(asset) === "video" ? coverMediaId : null,
      coverTaken: kindOf(asset) === "video" ? coverTaken : null,
    });
  }
  return claims;
}

/**
 * Every asset this draft uploaded and can state the digests of — the
 * pictures, the clip, and either cover — for the payload expectation
 * (payload-expectation.ts).
 */
export function wizardLedger(state: WizardState): MediaLedger {
  return new Map([
    ...state.assets.flatMap((asset) => ledgerEntry(asset.upload)),
    ...(state.cover === null ? [] : ledgerEntry(state.cover.upload)),
    ...(state.autoCover === null ? [] : ledgerEntry(state.autoCover.upload)),
  ]);
}

/** The words half, or null on a media post — the XOR, as the input wants it. */
export function bodyContent(state: WizardState): string | null {
  return state.mode === "words" ? state.words : null;
}

/**
 * The description the post carries, or null. THE WORDS PATH COMPOSES NONE
 * (K8.1/D4; design/readme.md:8179-8181): a description is how words stand
 * beside pictures, so on the words side it is neither drawn nor sent — the
 * server refuses one at `["description"]`. A description typed beside the
 * pictures rides with them: swapping to words drops it from the post, and
 * it comes back only with the pictures it stood beside.
 */
export function descriptionContent(state: WizardState): string | null {
  if (state.mode !== "media") return null;
  return state.description.trim() === "" ? null : state.description;
}

/**
 * The `preparePost` request this state sends — one value read twice, by the
 * API layer and by the payload expectation, and the key of a signing attempt
 * (same-signing.ts `intentOf`).
 */
export function postRequestOf(state: WizardState) {
  return {
    title: state.title.trim() === "" ? null : state.title,
    description: descriptionContent(state),
    content: bodyContent(state),
    sensitive: state.sensitive,
    sensitiveReason: state.sensitiveReason,
    license: state.license,
    pDirected: state.pDirected,
    tags: state.tags,
    references: state.references,
    attachments: attachmentClaims(state) ?? undefined,
  };
}

export function shapeRatio(state: WizardState): number {
  return POST_SHAPES[state.shape].ratio;
}

// ------------------------------------------------------------- the actions

export type WizardAction =
  | { type: "mode"; mode: BodyMode }
  | { type: "words"; words: string }
  | {
      type: "pick";
      assets: readonly { id: string; file: Blob; kind?: MediaKind; clipRatio?: number | null }[];
    }
  | { type: "unpick"; id: string }
  | { type: "clipRatio"; id: string; clipRatio: number | null }
  | { type: "cover"; cover: CoverAsset | null }
  | { type: "coverUpload"; upload: AssetUpload }
  | { type: "autoCover"; cover: CoverAsset | null }
  | { type: "autoCoverUpload"; upload: AssetUpload }
  | { type: "reorder"; from: number; to: number }
  | { type: "focus"; index: number }
  /**
   * `stageWidth` is the crop stage's width at the tap, which the new frame's
   * bounds are measured against (`reshape`); null where none is known.
   */
  | { type: "shape"; shape: PostShape; stageWidth?: number | null }
  | { type: "crop"; id: string; crop: Crop }
  | { type: "altText"; id: string; altText: string }
  | { type: "upload"; id: string; upload: AssetUpload }
  | { type: "title"; title: string }
  | { type: "description"; description: string }
  | { type: "tags"; tags: readonly TagDraft[] }
  | { type: "references"; references: readonly ReferenceDraft[] }
  | { type: "license"; license: License }
  | { type: "sensitive"; sensitive: boolean }
  | { type: "sensitiveReason"; sensitiveReason: string }
  | { type: "pDirected"; pDirected: number }
  | { type: "goto"; step: Step }
  | { type: "openCover" }
  | { type: "advance" }
  | { type: "back" };

function withAsset(
  state: WizardState,
  id: string,
  change: (asset: PickedAsset) => PickedAsset,
): WizardState {
  return { ...state, assets: state.assets.map((asset) => (asset.id === id ? change(asset) : asset)) };
}

export function wizardReducer(state: WizardState, action: WizardAction): WizardState {
  switch (action.type) {
    case "mode":
      // Switching sides returns to the pick screen: the crop step belongs to a
      // body that no longer exists, and a reader left standing on it would see
      // an empty frame with no way to explain it.
      return action.mode === state.mode ? state : { ...state, mode: action.mode, step: "pick" };

    case "words":
      return { ...state, words: action.words };

    case "pick": {
      // TEN PICTURES OR ONE VIDEO, NEVER BOTH — the composition ruling, enforced
      // here so no path can assemble a body the contract refuses. A pick that
      // would mix the kinds is DROPPED rather than allowed to replace what is
      // already there: silently throwing away nine framed pictures because a
      // video landed on the drop zone is the one outcome worth refusing over.
      // The screen says why; this only makes it impossible.
      const holdsVideo = isVideoPost(state);
      const wants = action.assets.filter((picked) => (picked.kind ?? "picture") === "video");
      const pictures = action.assets.filter((picked) => (picked.kind ?? "picture") !== "video");

      if (holdsVideo) return state;
      if (wants.length > 0) {
        // A video takes the body whole, so it may only arrive into an empty one
        // — and only one of them, however many were dropped at once.
        if (state.assets.length > 0) return state;
        const picked = wants[0]!;
        return {
          ...state,
          assets: [
            {
              id: picked.id,
              file: picked.file,
              crop: CENTERED,
              altText: "",
              upload: { kind: "waiting" } as AssetUpload,
              kind: "video" as MediaKind,
              clipRatio: picked.clipRatio,
            },
          ],
          cover: null,
          autoCover: null,
        };
      }

      // The cap is enforced on the way in rather than on the way out: telling a
      // reader at the seal that their eleventh picture was too many wastes the
      // upload and the wait.
      const room = POST_ATTACHMENT_CAP - state.assets.length;
      const added = pictures.slice(0, Math.max(0, room)).map((picked) => ({
        id: picked.id,
        file: picked.file,
        crop: CENTERED,
        altText: "",
        upload: { kind: "waiting" } as AssetUpload,
        kind: "picture" as MediaKind,
      }));
      return { ...state, assets: [...state.assets, ...added] };
    }

    case "unpick": {
      const assets = state.assets.filter((asset) => asset.id !== action.id);
      return {
        ...state,
        assets,
        // The cover belongs to the clip, so removing the clip takes its face
        // with it — a poster left behind would be uploaded for a video that is
        // no longer in the post. The silent one goes with it for the same
        // reason.
        cover: assets.length === 0 ? null : state.cover,
        autoCover: assets.length === 0 ? null : state.autoCover,
        focused: Math.min(state.focused, Math.max(0, assets.length - 1)),
      };
    }

    case "clipRatio":
      // The shape a later probe read, for a clip staged without one (a draft
      // kept before the shape was). Never overwrites a shape already known:
      // the routing it decides was made on it.
      return withAsset(state, action.id, (asset) =>
        asset.clipRatio === undefined ? { ...asset, clipRatio: action.clipRatio } : asset,
      );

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

    case "reorder": {
      // ORDER IS THE COVER: the first picture leads the post, so moving one is
      // how the cover is chosen and there is no separate cover control. The
      // focus follows the picture that moved rather than the position, or a
      // reorder on the crop step would silently reframe a different picture.
      const { from, to } = action;
      const last = state.assets.length - 1;
      if (from === to || from < 0 || to < 0 || from > last || to > last) return state;
      const assets = [...state.assets];
      const [moved] = assets.splice(from, 1);
      assets.splice(to, 0, moved);
      const focused =
        state.focused === from
          ? to
          : state.focused > from && state.focused <= to
            ? state.focused - 1
            : state.focused >= to && state.focused < from
              ? state.focused + 1
              : state.focused;
      return { ...state, assets, focused };
    }

    case "focus":
      return { ...state, focused: Math.min(Math.max(0, action.index), Math.max(0, state.assets.length - 1)) };

    case "shape": {
      // The shape is the post's, so changing it re-frames every picture — and
      // re-framing happens against the ORIGINAL picture, never against the last
      // crop. The measured area is the previous shape's rectangle, so keeping
      // it would bake the old shape into the upload; `reshape` measures the
      // new frame's in its place — for EVERY picture, since only the one on
      // the stage has a cropper to measure it again. Each picture keeps its
      // scale and its place, and only the frame changes around it, so a
      // reader who framed three pictures and then tried another shape keeps
      // what they had chosen for each one, in the upload too.
      if (action.shape === state.shape) return state;
      const to = POST_SHAPES[action.shape].ratio;
      return {
        ...state,
        shape: action.shape,
        assets: state.assets.map((asset) => ({
          ...asset,
          crop: reshape(asset.crop, to, action.stageWidth ?? null),
        })),
      };
    }

    case "crop":
      return withAsset(state, action.id, (asset) => ({ ...asset, crop: action.crop }));

    case "altText":
      return withAsset(state, action.id, (asset) => ({ ...asset, altText: action.altText }));

    case "upload":
      return withAsset(state, action.id, (asset) => ({ ...asset, upload: action.upload }));

    case "title":
      return { ...state, title: action.title };

    case "description":
      return { ...state, description: action.description };

    case "tags":
      return { ...state, tags: action.tags };

    case "references":
      return { ...state, references: action.references };

    case "license":
      return { ...state, license: action.license };

    case "sensitive":
      // Unmarking keeps the reason typed: an author who toggles the switch off
      // and on again should not have to write it a second time. What is SENT is
      // gated on the switch, not on the text.
      return { ...state, sensitive: action.sensitive };

    case "sensitiveReason":
      return { ...state, sensitiveReason: action.sensitiveReason };

    case "pDirected":
      // Clamped here rather than trusted from a control: the contract's
      // Dimension is the closed interval, and a slider is not the only caller.
      return { ...state, pDirected: Math.min(1, Math.max(-1, action.pDirected)) };

    case "goto":
      // Only backwards, and only to a step this mode has: a jump may never skip
      // a gate. Switching sides is what still uses it — the shortcut links the
      // details step once carried are gone (jakob 2026-08-31, "none").
      return stepsFor(state).includes(action.step) ? { ...state, step: action.step } : state;

    case "openCover":
      // The details door's `Add a cover`: the step a vertical clip skipped,
      // opened on purpose (`give-a-vertical-clip-a-cover`). Nowhere else does
      // the door stand — a clip that came through the step has it one Back
      // away (ComposeDetailsVideo.md).
      return state.step === "details" && skipsCoverStep(state) ? { ...state, step: "cover" } : state;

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

/**
 * HOW A STAGE MEETS THE ON-SCREEN KEYBOARD (seam 388). The words stage holds
 * one field, so its Next rides above the keyboard; the details stage holds
 * several, so its foot stays under it and the focused field takes the room.
 * The other stages hold no text field and never raise a keyboard.
 */
export function stageKeyboard(step: Step): KeyboardClass {
  return step === "details" ? "stays" : "rides";
}
