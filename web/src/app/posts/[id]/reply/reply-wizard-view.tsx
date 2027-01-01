"use client";

// The reply wizard — ReplyCompose / ReplyPicturesWeb / ReplySeal / ReplyPad,
// with ComposeDescribe and ComposeLicense as the masters they are.
//
// IT IS A SURFACE OVER THE THREAD, NOT A ROUTE, and that is a considered
// departure from the post wizard's `/compose`. Every one of this flow's ways
// out goes back to the thread it was opened from — the boards say so on every
// leave edge — and the composer needs the target's own name, snippet and
// avatar, all of which the thread already holds. A route would have to re-read
// the post to draw its own header, and coming back would re-read it again and
// lose which branches the reader had unfolded. The STAGE MACHINE is the post
// wizard's, unchanged: a reducer, a header with two ways out, and the forward
// action at the foot of the column.
//
// NO DRAFTS (jakob 2026-09-01). The X discards the comment, silently and
// without a confirmation, so the header's leave label says that rather than
// the post wizard's "your draft is kept" — a label promising a draft that does
// not exist is worse than no label. `graph.json` still annotates these leave
// edges "draft kept"; the ruling supersedes it and the annotation is already
// filed with the design loop.
//
// THE SEAL IS THE CONFIRMATION. The inline composer this replaces asked for a
// second confirmation before signing several acts, because nothing had named
// them. ReplySeal names every act with its price, exactly as ComposeSeal does,
// so a modal on top of it would be the same question twice.

import { useCallback, useEffect, useEffectEvent, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useApolloClient } from "@apollo/client/react";

import { prepareComment } from "@/lib/api/content-api";
import { hasFieldErrors, partitionFieldErrors, pathIndex } from "@/lib/api/field-errors";
import { refusesTagName, tagNameRefusal } from "@/lib/topics/picker";
import { postPageHref } from "@/lib/ui/back-origin";
import { NOT_THROUGH_LINE, writeRefusalMessage } from "@/lib/ui/error-messages";
import { fetchStagedWrite, fetchViewerStagedWritesBackTo } from "@/lib/api/writes-api";
import { prepareReference } from "@/lib/api/references-api";
import { prepareTag } from "@/lib/api/topics-api";
import { fetchGraphIds, graphIdOf } from "@/lib/api/graph-ids-api";
import { commentExpectation } from "@/lib/compose/intent";
import type { Expectation } from "@/lib/signing/intent";
import type { WriteResult } from "@/lib/signing/write-signer";
import { askRest } from "@/lib/compose/ask-rest";
import { restAfresh, type RestAfresh } from "@/lib/compose/rest-afresh";
import { intentOf, type SigningAttempt } from "@/lib/compose/same-signing";
import { identityStore, type IdentityStore } from "@/lib/identity/store";
import { pressMoment, replyRestRow } from "@/lib/compose/post-rest";
import { addDidntSignRow } from "@/lib/didnt-sign/rows";
import { reportFault } from "@/lib/report-fault";
import { useKeyOnDevice } from "@/lib/identity/use-key-on-device";
import { RESTORE_ROUTE } from "@/lib/identity/key-custody-routes";
import { holdReplyForRestore, heldReplyState, spendHeldReply } from "@/lib/compose/reply-hold";
import { restoreQuery } from "@/lib/ui/restore-origin";
import { holdAccount, sentAsTheirs, type AccountHold } from "@/lib/profile/account-hold";
import { guardAs, pressHearing, type PressHearing } from "@/lib/session/as-owner";
import { knownReader, useAskReader } from "@/lib/session/ask-reader";
import type { AuthGuard } from "@/lib/session/guard";
import { useActiveAccountId, useTokenStore } from "@/lib/session/provider";
import { useAuthGuard } from "@/lib/session/runtime";
import { useTabOpener } from "@/lib/session/tab-follows-account";
import { tokenStore, type TokenStore } from "@/lib/session/token-store";
import { useWriteSigner } from "@/lib/signing/provider";
import { useStageHistory } from "@/lib/compose/stage-history";
import { runUpload, runVideoUpload, type UploadStep } from "@/lib/compose/uploads";
import { useObjectUrl, usePreviewUrls, useRevokeOnChange } from "@/lib/compose/previews";
import { commentAttachmentClaims, commentMediaLedger } from "@/lib/compose/comment-media";
import { contentExpectation } from "@/lib/compose/payload-expectation";
import { COMMENT_SCALE, holdBytes, screenPick, type PickRefusal } from "@/lib/compose/pick";
import { captureFrames, captureFrameZero, probeVideo } from "@/lib/ui2/media/video";
import {
  advanceGate,
  commentBodyProblem,
  emptyReply,
  isVideoReply,
  replyHasContent,
  replyReducer,
  sealClosed,
  sealUploads,
  stepIndex,
  type ReplyAction,
  type ReplyState,
  type ReplyTarget,
} from "@/lib/compose/reply-wizard";
import type { StancePair } from "@/lib/stance/model";
import { useCoversSurface } from "@/lib/ui2/covering-layer";
import { HeaderBar } from "@/lib/ui2/header-bar";
import { HelpDot } from "@/lib/ui2/help-dot";
import { useReportProblem } from "@/lib/report/report-problem-layer";
import { HelpDialog, HELP_TOPICS, type HelpTopic } from "@/lib/ui2/help-dialog";
import { DescribeSheet } from "@/lib/ui2/compose/describe-sheet";
import { DiscardConfirm } from "@/lib/ui2/compose/discard-confirm";
import { ReferencePicker } from "@/lib/ui2/compose/reference-picker";
import { TagPicker } from "@/lib/ui2/compose/tag-picker";
import { COVER_FROM_PICTURE, effectiveCover } from "@/lib/compose/wizard";
import {
  batchOf,
  faultOverPart,
  partStandingOf,
  restUnheard,
  sealFaultOfOutcome,
  sealFaultOfPrepare,
  EXPIRED_FAULT,
  isExpired,
  sealFaultOfReply,
  sealFaultOverExpiry,
  type PartLanded,
  type SealFault,
  type WasOut,
} from "@/lib/compose/seal-fault";
import { SLOW_NETWORK_MS, useSlowAnswer, useWaitedPast } from "@/lib/ui2/waiting-commit";
import { ReplyComposeStep } from "./reply-compose-step";
import { ReplySealStep, type ReplySheet } from "./reply-seal-step";
import { SCREEN_LAYER } from "@/lib/ui2/screen-layer";

/**
 * The leave label, as every reply board's `WizardHeader` spells it. Nothing is
 * kept — there are no comment drafts — and the confirm is what stands between
 * the author and that fact when they have written something.
 */
export const LEAVE_LABEL = "Leave — the reply is discarded";

const NO_FRAMES: readonly Blob[] = [];
const NO_URLS: readonly string[] = [];
const NO_REFUSALS: readonly PickRefusal[] = [];

/** The faces one clip offers, and the URLs drawn from them. */
type Captured = {
  file: Blob;
  frames: readonly Blob[];
  urls: readonly string[];
};

/**
 * `guard`, sending what was begun under `hold` as `owner` or not at all, the
 * replay after a refused token included. What may not go answers `failed`.
 */
function guardHeld(guard: AuthGuard, owner: string | null, hold: AccountHold, tokens: TokenStore): AuthGuard {
  const theirs = () => hold.owner === owner && hold.still();
  const owned = owner === null ? guard : guardAs(guard, owner, tokens);
  return { ...owned, run: (send, options) => owned.run(() => sentAsTheirs(theirs, send), options) };
}

/**
 * The id of the cover the clip stands with, the author's or the silent still.
 * A still that did not go up stays the clip's: its own run says so last.
 */
const faceOf = (state: Pick<ReplyState, "cover" | "autoCover">): string | null =>
  (state.cover ?? state.autoCover)?.id ?? null;

/**
 * What a press on the seal confirms, as one text to compare. The clip's cover
 * is left out: the seal never shows it, and one chosen anew is waited for.
 */
const confirmedOf = (state: ReplyState): string =>
  intentOf({
    words: state.words,
    media: state.media.map(({ id, altText }) => ({ id, altText })),
    tags: state.tags,
    references: state.references,
    license: state.license,
    stance: state.stance,
    sensitive: state.sensitive,
    sensitiveReason: state.sensitiveReason,
  });

/** The reply's one request, read by the API layer, the payload expectation and the attempt's intent alike. */
const requestOf = (state: ReplyState) => ({
  target: state.target.id,
  content: state.words,
  license: state.license,
  tags: state.tags,
  references: state.references,
  attachments: commentAttachmentClaims(state.media, state.cover, state.autoCover) ?? undefined,
  stance: state.stance,
  sensitive: state.sensitive,
  sensitiveReason: state.sensitiveReason,
});

/** Calls `cameBack` at each return of the reader to the tab; answers the unsubscribe. */
function onReturnToTab(cameBack: () => void): () => void {
  document.addEventListener("visibilitychange", cameBack);
  window.addEventListener("focus", cameBack);
  window.addEventListener("pageshow", cameBack);
  return () => {
    document.removeEventListener("visibilitychange", cameBack);
    window.removeEventListener("focus", cameBack);
    window.removeEventListener("pageshow", cameBack);
  };
}

export function ReplyWizard({
  target,
  postId = null,
  restoreFrom,
  onLeave,
  onSigned,
  store = identityStore,
}: {
  target: ReplyTarget;
  /**
   * The post whose thread the reply is written in: the restore begun at the
   * seal returns to that post's own page with this reply (`reply-hold.ts`).
   */
  postId?: string | null;
  /**
   * Asked as the restore is pressed: the origin that page names on its back
   * arrow, the thread the reader leaves held for it.
   */
  restoreFrom?: () => string | null;
  /** The thread, unchanged — the arrow off the first stage and the X both. */
  onLeave: () => void;
  /** The thread, with the new comment settling under its pending marker. */
  onSigned: (node: string) => void;
  store?: IdentityStore;
}) {
  const client = useApolloClient();
  const router = useRouter();
  const guard = useAuthGuard();
  const askReader = useAskReader();
  const tokens = useTokenStore();
  /**
   * The account this reply is written as. Its uploads, its presses and what
   * comes of them are that account's alone (SignOutConfirm.md:41, :79):
   * another tab can change the active one while the reply stands here.
   */
  const opener = useTabOpener();
  const signer = useWriteSigner();
  const keyOnDevice = useKeyOnDevice(store);
  /** A press that came before the key read answered, waiting on it (ComposeKeyAbsent.md:11). */
  const [awaitingKey, setAwaitingKey] = useState(false);
  /** The hold of a press that waits, for the last upload or for the key's read. */
  const waiting = useRef<AccountHold | null>(null);
  /** The reply as it stood at that press, which is what it confirmed (`confirmedOf`). */
  const [confirmed, setConfirmed] = useState<ReplyState | null>(null);
  /** Whether the press waits for uploads right now, for a pick that ends outside a render. */
  const heldForUploads = useRef(false);
  const releaseWaiting = useCallback(() => {
    waiting.current?.release();
    waiting.current = null;
  }, []);

  // A modal dialog over the surface that raised it, so it announces itself as
  // one: the stage beneath it is suspended while it is up (Feed.md:31,
  // `covering-layer.tsx`). Mounted only while open, so it covers for as long
  // as it is mounted.
  useCoversSurface(true, "suspend");

  // A REPLY BACK FROM THE RESTORE BEGUN AT ITS SEAL opens as it was left,
  // at its seal (Restore.md:39, ReplySealKeyAbsent.md:7; jakob 2026-12-16):
  // read once on the first render, then spent.
  const reader = useActiveAccountId();
  const [resumed] = useState(() => (postId === null ? null : heldReplyState(reader, postId)));
  useEffect(() => {
    if (resumed !== null && postId !== null) spendHeldReply(reader, postId);
  }, [resumed, reader, postId]);
  const [state, setState] = useState<ReplyState>(() => resumed ?? emptyReply(target));
  const dispatch = useCallback(
    (action: ReplyAction) => setState((current) => replyReducer(current, action)),
    [],
  );
  /**
   * What is said of `clip` standing with the cover `face`: passed on only while
   * both still stand, asked of the reply as it is by then, so a run that was
   * replaced changes nothing.
   */
  const dispatchFor = useCallback(
    (clip: string, face: string | null, action: ReplyAction) =>
      setState((current) =>
        current.media.some((asset) => asset.id === clip) && faceOf(current) === face
          ? replyReducer(current, action)
          : current,
      ),
    [],
  );

  const [sheet, setSheet] = useState<ReplySheet>("none");
  // THE PICKERS STAND IN THE COMPOSER'S PLACE (round 27, seam 253; TagPicker.md,
  // ReferencePicker.md): `+ Add a tag` and `+ Cite something` on the seal raise
  // them, and every pick lands in the reply the moment it is made, so Done,
  // the arrow and the browser's Back have nothing left to apply.
  const [picking, setPicking] = useState<"tags" | "references" | null>(null);
  // The pad's own pick, staged until Set — Cancel and the scrim stage nothing.
  const [stagedStance, setStagedStance] = useState<StancePair>(state.stance);
  const [describing, setDescribing] = useState<string | null>(null);
  const [help, setHelp] = useState<HelpTopic | null>(null);
  /** The bug notice's `Report a problem`: the one report page, over the reply (ReportProblem.md:3,31). */
  const { openReport, reportLayer } = useReportProblem();
  const [busy, setBusy] = useState(false);
  // A press made while the reply's bytes still move is HELD and signs the
  // moment the last one lands (ReplySealUploading.md:9-15); the commit is
  // inert from the press either way, and both clocks count from it.
  const [held, setHeld] = useState(false);
  // A press waiting on the key read has not answered either (SealSigning.md).
  const signing = busy || held || awaitingKey;
  const swapped = useSlowAnswer(signing);
  const slow = useWaitedPast(signing, SLOW_NETWORK_MS);
  // What became of the last press, when it did not leave the seal (`SealFault`).
  const [fault, setFault] = useState<SealFault | null>(null);
  // What of the last press landed once the reply itself did (ReplySeal.md:53),
  // read of ONE BATCH, so a fresh one never inherits it, and shown for the
  // gesture it was pressed with alone: a changed one is another signing.
  const [part, setPart] = useState<{
    readonly batch: string;
    readonly intent: string;
    readonly landed: PartLanded;
    readonly unheard: boolean;
  } | null>(null);
  /** A batch whose reply was read as out, whatever the seal shows of it since. */
  const replyOut = useRef<WasOut<NonNullable<typeof part>> | null>(null);
  const outOf = (signed: SigningAttempt) =>
    replyOut.current?.batch === batchOf(signed.writes) ? replyOut.current : null;
  /** The reply itself was answered as expired: out no more, and no less a batch that was. */
  const noteExpired = (signed: SigningAttempt) => {
    const known = outOf(signed);
    if (known !== null) replyOut.current = { ...known, expired: true };
  };
  /**
   * The batch whose seal says that its rest expired: the Retry under that line
   * signs the rest afresh (NetworkError.md:89). The seal's way back takes the
   * line away, and this with it.
   */
  const restExpired = useRef<string | null>(null);
  /** The signing the seal last asked: what it was held to, and when it was first pressed. */
  const lastAsked = useRef<{ readonly node: string; readonly expectation: Expectation; readonly pressedAt: number } | null>(null);
  const [tagErrors, setTagErrors] = useState<Readonly<Record<number, string>>>({});
  const [referenceErrors, setReferenceErrors] = useState<Readonly<Record<number, string>>>({});
  // The signing this mount started and that did not answer: what Retry asks
  // again. In memory only — a reply keeps no draft (SigningAfterClose.md:57).
  const attempt = useRef<SigningAttempt | null>(null);
  /** A reply taken while its account was away: its result waits for that account (SignOutConfirm.md:41). */
  const [takenReply, setTakenReply] = useState<{ readonly owner: string | null; readonly node: string } | null>(null);
  const opened = useRef(false);

  /** A waiting press is let go: nothing is released later, and the commit rests again. */
  const letGo = useCallback(() => {
    releaseWaiting();
    setHeld(false);
    setAwaitingKey(false);
  }, [releaseWaiting]);

  // THE READER'S RETURN TO THE TAB asks again who is active, while something
  // here waits for the opener: the notice of a change can be lost.
  const [returns, setReturns] = useState(0);
  const awaitsOpener =
    takenReply !== null ||
    state.media.some((asset) => asset.upload.kind === "waiting") ||
    effectiveCover(state.cover, state.autoCover)?.upload.kind === "waiting";
  useEffect(() => {
    if (!awaitsOpener) return;
    return onReturnToTab(() => setReturns((times) => times + 1));
  }, [awaitsOpener]);

  /** Closes onto the thread with a reply taken meanwhile, once; false where there is none, or its account is away. */
  const openTaken = (): boolean => {
    if (takenReply === null || tokens.activeAccountId() !== takenReply.owner) return false;
    if (!opened.current) {
      opened.current = true;
      onSigned(takenReply.node);
    }
    return true;
  };
  const whenBack = useEffectEvent(openTaken);
  useEffect(() => {
    whenBack();
  }, [takenReply, reader, returns]);

  const previews = usePreviewUrls(state.media);

  // ---- the uploads ---------------------------------------------------------

  // A comment has no crop step, so the bytes are ready the moment they are
  // picked: "they upload while you write". The ref guards React's double mount
  // in development, which would otherwise upload every picture twice.
  const started = useRef(new Set<string>());
  /** Each asset's latest upload: its hold, and the cover it was started with. */
  const sending = useRef(new Map<string, { readonly hold: AccountHold; readonly face: string | null }>());
  const video = isVideoReply(state) ? state.media[0] : undefined;
  const videoFile = video?.file ?? null;
  const cover = state.cover;
  const face = faceOf(state);
  // The describe sheet's own preview: a clip shows its cover frame, the same
  // face the composer's tile wears, never the clip's own undecoded bytes.
  const coverPreview = useObjectUrl(cover?.file ?? null);

  // ---- the clip's length, and the faces it offers ---------------------------

  const [probed, setProbed] = useState<{ file: Blob; durationMs: number } | null>(null);
  const [captured, setCaptured] = useState<Captured | null>(null);
  const mine = captured !== null && captured.file === videoFile ? captured : null;
  const durationMs = probed !== null && probed.file === videoFile ? probed.durationMs : 0;
  const framePreviews = mine?.urls ?? NO_URLS;
  const capturing = videoFile !== null && captured?.file !== videoFile;
  useRevokeOnChange(framePreviews);
  // THE SILENT STILL'S OWN EXTRACTION, kept apart from the row's offers
  // above. FRAME 1 MEANS FRAME 0, STRICTLY (jakob, 2026-09-24): a coverless
  // clip's stored face is `captureFrameZero`'s read of the clip's true
  // start, never `frames[0]` — which stays the row's ~1s "opening" tile.
  const [silentCover, setSilentCover] = useState<{ file: Blob; frame: Blob | null } | null>(null);
  const forSilentCover = silentCover !== null && silentCover.file === videoFile ? silentCover : null;
  const silentCovering = videoFile !== null && forSilentCover === null;
  // THE PREVIEW FACE IS THE STORED FACE (jakob 2026-09-24, backlog item 106),
  // and THE RULE HOLDS AT BOTH SCALES (readme §13, same date): the composer
  // tile's face is this frame 0 always, never `framePreviews[0]` — the row's
  // own ~1s "opening" offer — and never displaced by a chosen cover, which
  // instead rides the tile as `CommentAttachments`' ringed inset. The
  // describe sheet below is a different, deliberately drawn scale
  // (ComposeDescribeVideo: "the cover ... is the video's face") and keeps
  // showing the chosen cover in place of `clipFace` there.
  const clipFace = useObjectUrl(forSilentCover?.frame ?? null);

  useEffect(() => {
    if (videoFile === null) return;
    let cancelled = false;
    void probeVideo(videoFile)
      .then((probe) => {
        if (!cancelled) setProbed({ file: videoFile, durationMs: probe.durationMs });
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [videoFile]);

  // THE FRAMES ARE TAKEN AS SOON AS THE CLIP LANDS, unlike the post's, which
  // waits for its cover screen. A comment has no stage to wait for: the cover
  // row is in the composer the author is already standing on, so the offers
  // have to be there when they look down.
  useEffect(() => {
    if (videoFile === null || captured?.file === videoFile) return;
    let cancelled = false;
    void captureFrames(videoFile)
      .then((taken) => {
        if (cancelled) return;
        setCaptured({
          file: videoFile,
          frames: taken,
          urls: taken.map((frame) => URL.createObjectURL(frame)),
        });
        // EXTRACTION OFFERS; IT NEVER CHOOSES — the row grows its offers
        // and the author's (non-)choice stands untouched.
      })
      .catch(() => {
        // No frames is a state the row draws: "A picture" still works, and a
        // clip that never found a face goes up without one.
        if (!cancelled) setCaptured({ file: videoFile, frames: NO_FRAMES, urls: NO_URLS });
      });
    return () => {
      cancelled = true;
    };
  }, [videoFile, captured, dispatch]);

  // A SECOND, INDEPENDENT EXTRACTION for the silent still alone — never tied
  // to the row's capture above, so retiming the row's offers can never
  // retime what a coverless clip stores (`captureFrameZero`'s own docblock).
  useEffect(() => {
    if (videoFile === null || silentCover?.file === videoFile) return;
    let cancelled = false;
    void captureFrameZero(videoFile)
      .then((frame) => {
        if (!cancelled) setSilentCover({ file: videoFile, frame });
      })
      .catch(() => {
        if (!cancelled) setSilentCover({ file: videoFile, frame: null });
      });
    return () => {
      cancelled = true;
    };
  }, [videoFile, silentCover]);

  // THE UPLOADS WAIT FOR BOTH CAPTURES TO SETTLE, NOT FOR A COVER TO EXIST,
  // and the difference is the whole bug. A comment's face is taken off the
  // clip the moment it lands, so `cover === null` means one of two opposite
  // things — the extractions are still running, or they found nothing.
  // Read as "not ready" it is right once and wrong forever after: a clip
  // whose capture found nothing sat at "waiting" with no message and no
  // retry. `capturing`/`silentCovering` are the questions actually being
  // asked, and each answers false either way.
  //
  // THEY GO UP AS THE OPENER, WHILE THE OPENER IS ACTIVE. One that a change of
  // the account cut short waits again and goes up once that account is back
  // (SignOutConfirm.md:75); whatever was sent was sent as the opener, so an
  // answer that comes after the change still counts.
  useEffect(() => {
    if (tokens.activeAccountId() !== opener) return;
    /** Runs one asset's upload; `waitAgain` puts it back where the change cut it short. */
    const asOpener = (
      id: string,
      withFace: string | null,
      run: (held: AuthGuard, kept: (step: UploadStep) => UploadStep) => Promise<void>,
      waitAgain: () => void,
    ) => {
      const hold = holdAccount();
      sending.current.set(id, { hold, face: withFace });
      let cut = false;
      const kept =
        (step: UploadStep): UploadStep =>
        (upload) => {
          if (upload.kind === "failed" && !hold.still()) cut = true;
          else step(upload);
        };
      void run(guardHeld(guard, opener, hold, tokens), kept).finally(() => {
        hold.release();
        // A newer upload of the same asset has its own say.
        if (!cut || sending.current.get(id)?.hold !== hold) return;
        started.current.delete(id);
        waitAgain();
        // The press that waited on it goes with the change, told of it or not.
        if (waiting.current?.still() === false) letGo();
      });
    };

    if (video !== undefined) {
      const effective = effectiveCover(cover, state.autoCover);
      // The pair goes up as one, so a cover that waits beside a landed clip (a
      // reply back from the restore) asks for the run as the clip does; and a
      // run started with another cover is not this pair's.
      const waits =
        video.upload.kind === "waiting" ||
        (video.upload.kind === "done" && effective?.upload.kind === "waiting");
      const begun = started.current.has(video.id) && sending.current.get(video.id)?.face === face;
      if (capturing || silentCovering || !waits || begun) return;

      // THE STORED FRAME, NOT A CHOICE (the feed-video rulings, 2026-09-23,
      // sharpened 2026-09-24). Nothing was picked and the silent extraction
      // has already settled (the guard above), so before this clip goes up
      // faceless it gets one chance to fill from its own frame 0, through
      // the same cover leg a chosen face would ride. Deciding only while
      // `autoCover` is still null is what tells "never tried" from "tried
      // and failed".
      if (cover === null && state.autoCover === null) {
        const frame = forSilentCover?.frame ?? undefined;
        if (frame !== undefined) {
          // THE RULE IS DISABLED DELIBERATELY, as `previews.ts` already does:
          // the capture is an external system, and its settled frame set is
          // exactly what this reads — there is no render-time or event-handler
          // moment that could make this decision instead.
          // eslint-disable-next-line react-hooks/set-state-in-effect
          dispatchFor(video.id, null, {
            type: "autoCover",
            cover: { id: crypto.randomUUID(), file: frame, frame: 0, upload: { kind: "waiting" } },
          });
          return;
        }
        // No frames came back at all: falls through and uploads faceless,
        // exactly as an author-skipped cover always has.
      }

      started.current.add(video.id);
      if (effective !== null) started.current.add(effective.id);
      const onVideo: UploadStep = (upload) =>
        dispatchFor(video.id, face, { type: "upload", id: video.id, upload });
      // The auto-cover has no row of its own to watch it, so its steps land
      // on `autoCoverUpload` — never on `coverUpload`, which is what the
      // (nonexistent) chosen-cover UI would read.
      const onCover: UploadStep = (upload) =>
        dispatchFor(video.id, face, { type: cover !== null ? "coverUpload" : "autoCoverUpload", upload });
      asOpener(
        video.id,
        face,
        (held, kept) => runVideoUpload(client, held, video, effective, kept(onVideo), kept(onCover), COMMENT_SCALE),
        () => {
          // The clip takes its cover with it, as its Retry does.
          if (effective !== null) onCover({ kind: "waiting" });
          onVideo({ kind: "waiting" });
        },
      );
      return;
    }
    for (const asset of state.media) {
      if (asset.upload.kind !== "waiting" || started.current.has(asset.id)) continue;
      started.current.add(asset.id);
      const step: UploadStep = (upload) => dispatch({ type: "upload", id: asset.id, upload });
      // No ratio: a comment's pictures keep their own shape.
      asOpener(
        asset.id,
        null,
        (held, kept) => runUpload(client, held, asset, undefined, kept(step)),
        () => step({ kind: "waiting" }),
      );
    }
  }, [
    state.media,
    video,
    cover,
    state.autoCover,
    face,
    capturing,
    silentCovering,
    forSilentCover,
    client,
    guard,
    opener,
    tokens,
    dispatch,
    dispatchFor,
    letGo,
    // Asked again as the opener becomes the active account once more.
    reader,
    returns,
  ]);

  /** Counts the covers chosen, so a picture read after a later choice is dropped. */
  const coverChoice = useRef(0);
  /** The clip whose chosen cover picture is still being read, before it joins. */
  const [coverReadFor, setCoverReadFor] = useState<string | null>(null);
  const chooseCover = (file: Blob, frame: number) => {
    coverChoice.current += 1;
    setCoverReadFor(null);
    if (video === undefined) return;
    // A new face is a new upload: the old one may already be on the server, and
    // it is attached to nothing, so the sweeper takes it. The clip goes up
    // again with it, as the run the pair has not had yet.
    const chosen = { id: crypto.randomUUID(), file, frame, upload: { kind: "waiting" } } as const;
    // A picture is read before it joins, and the clip it was picked for can be
    // gone by then: the face goes with it.
    setState((current) =>
      current.media.some((asset) => asset.id === video.id)
        ? replyReducer(replyReducer(current, { type: "cover", cover: chosen }), {
            type: "upload",
            id: video.id,
            upload: { kind: "waiting" },
          })
        : current,
    );
  };
  const pickCover = async (file: File) => {
    const mine = (coverChoice.current += 1);
    setCoverReadFor(video?.id ?? null);
    const held = await holdBytes(file);
    if (coverChoice.current === mine) chooseCover(held ?? file, COVER_FROM_PICTURE);
  };

  const [refusals, setRefusals] = useState<readonly PickRefusal[]>(NO_REFUSALS);

  // ---- leaving --------------------------------------------------------------

  const [confirmingDiscard, setConfirmingDiscard] = useState(false);

  /**
   * The X, and the arrow from the first stage.
   *
   * "Something written — the confirm; empty — leaves at once." An empty
   * composer must not ask: a confirmation over nothing is what trains an author
   * to dismiss the dialog unread, which is precisely how it fails on the day it
   * has something to protect.
   */
  const leave = () => {
    // A reply already taken has nothing left to discard.
    if (takenReply !== null) {
      if (!openTaken()) onLeave();
      return;
    }
    if (replyHasContent(state)) {
      setConfirmingDiscard(true);
      return;
    }
    onLeave();
  };

  /**
   * The arrow: ONE STAGE BACK, and from the first stage that is the thread —
   * which discards the comment just as the X does.
   */
  const stepBack = () => {
    if (openTaken()) return;
    if (state.step === "compose") leave();
    else back();
  };

  /**
   * A refusal reading is the seal's answer to ONE press (SealSigning.md): going
   * a stage back, or changing a fact, shows the plain commit again until the
   * next press.
   */
  const retire = () => {
    setFault(null);
    setTagErrors({});
    setReferenceErrors({});
  };
  const back = () => {
    retire();
    setPart(null);
    restExpired.current = null;
    dispatch({ type: "back" });
  };

  // The browser's Back is the same arrow (design/readme.md: "the platform
  // back gesture does the same"). This surface is not a route, so being OPEN
  // is an entry of its own above the thread's, and each stage past the first
  // one more: a Back press on the composer reaches the thread through the
  // arrow's own leave — asking first when something is written — rather
  // than taking the reader off the page the thread is on.
  // IT ALSO LETS A WAITING PRESS GO, which the arrow does not
  // (ReplySealUploading.md, jakob 2026-12-30): only a pop the reader made is
  // answered here. A request already out waits no longer, and goes on.
  // A picker belongs to the seal that opened it; a step back leaves it unshown.
  const pickerOpen = picking !== null && state.step === "seal";
  useStageHistory({
    surface: "reply",
    // A picker rides an entry above its stage, so the browser's Back closes it
    // the way its own arrow does (the post wizard's rule).
    level: stepIndex(state) + 1 + (pickerOpen ? 1 : 0),
    onBack: () => {
      letGo();
      if (pickerOpen) setPicking(null);
      else stepBack();
    },
    onForward: () => dispatch({ type: "advance" }),
  });

  const pick = async (files: readonly File[]) => {
    const before = waiting.current;
    const outcome = await screenPick(
      files,
      { hasVideo: isVideoReply(state), count: state.media.length },
      COMMENT_SCALE,
    );
    if (outcome.refusals.length > 0) {
      setRefusals((current) => [...current, ...outcome.refusals]);
    }
    if (outcome.accepted.length === 0) return;
    const joins: ReplyAction = {
      type: "pick",
      assets: outcome.accepted.map((file) => ({
        id: crypto.randomUUID(),
        file,
        kind: outcome.kind,
      })),
    };
    dispatch(joins);
    // Picked before the press, it is part of what a press held for uploads
    // confirmed: the seal said that uploads were running. Any other press was
    // made, or waits by now, where no upload showed, and goes.
    if (heldForUploads.current && waiting.current !== before) {
      setConfirmed((current) => (current === null ? null : replyReducer(current, joins)));
    }
  };

  const retry = (id: string) => {
    started.current.delete(id);
    // The video's retry takes its cover with it: the two go up as one sequence.
    if (video !== undefined && id === video.id && cover !== null) {
      started.current.delete(cover.id);
      dispatch({ type: "coverUpload", upload: { kind: "waiting" } });
    }
    dispatch({ type: "upload", id, upload: { kind: "waiting" } });
  };

  // ---- signing -------------------------------------------------------------

  const joined = sealUploads(state);
  // A COVER STILL BEING READ HAS NOT LANDED: the clip counts as one thing, its
  // face included, so a press waits for the read and then for the upload.
  const uploads =
    joined.failed === 0 && video !== undefined && coverReadFor === video.id
      ? { ...joined, pending: 1, done: 0 }
      : joined;

  /**
   * A press begins; null where another account is active, and nothing happens.
   * With nobody signed in it goes on, sends nothing (`signAs`) and says so. A
   * reply already taken opens in its place; with nobody signed in it stays as
   * silent, since the one line there is would say that it did not send.
   */
  const pressNow = (): AccountHold | null => {
    if (takenReply !== null) {
      openTaken();
      return null;
    }
    const hold = holdAccount();
    if (hold.owner === opener || hold.owner === null) return hold;
    hold.release();
    const hearing = pressHearing(opener, tokens);
    hearing.refused();
    hearing.over();
    return null;
  };

  /** Keeps `hold`'s press waiting; the first time is the press itself, and what stands then is what it confirmed. */
  const keepWaiting = (hold: AccountHold) => {
    if (waiting.current === hold) return;
    waiting.current?.release();
    waiting.current = hold;
    setConfirmed(state);
  };
  const asConfirmed = confirmed !== null && confirmedOf(confirmed) === confirmedOf(state);

  /** A press goes on: held while the reply's bytes still move, signed once they have landed. */
  const proceed = (hold: AccountHold) => {
    // With nobody signed in nothing goes up either: `signAs` says so.
    if (uploads.pending > 0 && hold.owner === opener) {
      keepWaiting(hold);
      setHeld(true);
    } else void submit(hold);
  };

  const submit = async (hold: AccountHold) => {
    if (keyOnDevice === null) {
      keepWaiting(hold);
      setAwaitingKey(true);
      return;
    }
    if (!keyOnDevice) {
      // The key notice stands, and no press is left waiting under it.
      hold.release();
      letGo();
      return;
    }
    waiting.current = null;
    const hearing = pressHearing(opener, tokens);
    try {
      await signAs(hold, hearing);
    } finally {
      hold.release();
      hearing.over();
    }
  };

  /**
   * The waiting press goes on, unless its account changed meanwhile, back again
   * included, or the reply is no longer the one it confirmed: the seal's own way
   * back keeps a held press, and leads to where the words can be changed.
   */
  const goOn = () => {
    const hold = waiting.current;
    if (hold?.still() === true && asConfirmed) proceed(hold);
    else letGo();
  };

  /**
   * The press's writes with what expired of its rest replaced; nothing is signed
   * here (`rest-afresh.ts`). A reply keeps no draft and its signing lives in this
   * one mount, so the attempt held here is where the new writes are kept, and no
   * other tab can prepare beside it.
   */
  const signableAfresh = async (
    hold: AccountHold,
    run: AuthGuard["run"],
    signed: SigningAttempt,
  ): Promise<RestAfresh> => {
    const known = outOf(signed);
    const owner = hold.owner;
    if (owner === null || signer.signAgain === undefined || known === null || known.expired) return { kind: "asIs" };
    return restAfresh(
      {
        read: (id) => run(() => fetchStagedWrite(client, id, owner)),
        staged: (backTo) => run(() => fetchViewerStagedWritesBackTo(client, backTo, owner)),
        tag: (target, { name, relevance, confidence }) => run(() => prepareTag(client, { target, name, relevance, confidence })),
        cite: (artifact, { targetId: target, relevance, support }) =>
          run(() => prepareReference(client, { artifact, target, relevance, support })),
        keep: async (writes) => {
          const batch = batchOf(writes);
          const reading = { ...known.reading, batch };
          attempt.current = { ...signed, writes };
          replyOut.current = { batch, reading, expired: false };
          restExpired.current = batch;
          setPart(reading);
          return true;
        },
      },
      signed,
      state,
    );
  };

  const signAs = async (hold: AccountHold, hearing: PressHearing) => {
    // A press on the rest signs the rest or nothing: with no signing left to
    // ask there is none to make either.
    if (landedPart !== null && attempt.current === null) {
      letGo();
      return;
    }
    const pressedAt = pressMoment();
    // As the opener or not at all: pressed with nobody signed in, the first read
    // below is not sent and nothing after it is reached. Sent as nobody, the
    // prepare's refusal would read as a fault on our side.
    const asPressed = hearing.watch(guardHeld(guard, opener, hold, tokens));
    // Signs nothing: the seal reads what it reads of any step without an answer.
    const unsigned = () => {
      hearing.refused();
      setBusy(false);
      setFault({ kind: "offline" });
    };
    setBusy(true);
    setHeld(false);
    setTagErrors({});
    setReferenceErrors({});
    setFault(null);

    // The L1 ids of the node answered and of every cited node, read before
    // anything is staged: the batch is checked against them before its
    // first pre-signature (intent.ts).
    const graphIds = await asPressed.run(() =>
      fetchGraphIds(client, [
        state.target.id,
        ...state.references.map((reference) => reference.targetId),
      ]),
    );
    if (graphIds.kind !== "success") {
      setBusy(false);
      setFault(sealFaultOfOutcome(graphIds));
      return;
    }
    // One request, read twice: once by the API layer and once by the payload
    // expectation (payload-expectation.ts).
    const sent = requestOf(state);
    const intent = intentOf(sent);
    const expectedFor = (node: string): Expectation =>
      commentExpectation(
        graphIdOf(graphIds.value, state.target.id),
        state,
        contentExpectation(
          node,
          sent,
          "comment",
          commentMediaLedger(state.media, state.cover, state.autoCover),
        ),
        graphIds.value,
      );

    // RETRY ASKS THE SAME SIGNING AGAIN (SigningAfterClose.md:27), from the
    // attempt this mount remembers — a reply keeps no draft (:45), so a
    // reload forgets it and Home's Resume is what continues it then.
    // The FIRST press's facts stand for its batch: rebuilt later they can be the
    // very ones the device refuses it for (`askAgain`), and the row's Retry
    // holds the batch to these.
    const noteAsked = (node: string, expectation: Expectation) => {
      if (lastAsked.current?.node !== node) lastAsked.current = { node, expectation, pressedAt };
    };
    let remembered = attempt.current;
    if (remembered !== null) {
      // What the batch was ordered by stands while the form says something else:
      // the row of this press is held to it (`signAgain`).
      if (intent === remembered.intent) noteAsked(remembered.node, expectedFor(remembered.node));
      // An unchanged gesture is signed again in there, so it is asked before.
      if (!hold.still()) return unsigned();
      if (intent === remembered.intent && restExpired.current === batchOf(remembered.writes)) {
        const afresh = await signableAfresh(hold, asPressed.run, remembered);
        if (!hold.still()) return unsigned();
        if (afresh.kind === "afresh" || afresh.kind === "stopped") {
          if (batchOf(afresh.writes) !== batchOf(remembered.writes) && lastAsked.current !== null) {
            lastAsked.current = { ...lastAsked.current, pressedAt };
          }
          remembered = attempt.current ?? remembered;
        }
        if (afresh.kind === "stopped") {
          const { outcome } = afresh;
          const said =
            outcome.kind === "refused" ? sealFaultOfPrepare(outcome.errors, state.references) : sealFaultOfOutcome(outcome);
          setBusy(false);
          // The reply is out, so nothing is said of what was signed (SealFaultBug.md:61).
          setFault(said.kind === "bug" ? { kind: "bug", partOut: true } : said);
          return;
        }
      }
      const known = outOf(remembered);
      const asked = await askRest(
        {
          signer,
          read: (id) => asPressed.run(() => fetchStagedWrite(client, id, hold.owner ?? undefined)),
          retire: async (id) => {
            if (hold.still()) await store.clearHandshake(id);
          },
        },
        remembered,
        intent,
        expectedFor(remembered.node),
        known !== null,
      );
      if (asked.kind === "unread") {
        setBusy(false);
        setFault(sealFaultOfOutcome(asked.outcome));
        return;
      }
      if (asked.kind === "stands") {
        if (!hold.still()) return unsigned();
        // What was read as out stays so, unless the reply itself is found expired.
        if (isExpired(asked.results[0])) noteExpired(remembered);
        const stood = outOf(remembered);
        setPart(stood === null || stood.expired ? null : stood.reading);
        setBusy(false);
        const said = sealFaultOfReply(asked.results, state.references);
        // The reply was out, so nothing is said of what was signed (SealFaultBug.md:61, :75).
        setFault(said.kind === "bug" ? { kind: "bug", partOut: true } : said);
        return;
      }
      if (asked.kind === "landing") {
        // The first words were approved and are landing: the reply is taken.
        taken(hold, remembered.node);
        return;
      }
      // `readBack`: the same words, refused by this device while the server
      // holds a part of them as taken. The seal reads what is left, and closes
      // as a success only where nothing is (NetworkError.md:81).
      if (asked.kind === "signed" || asked.kind === "readBack") {
        finish(hold, remembered, asked.results);
        return;
      }
      // A signing given up on another account's answer may still land: the
      // attempt is kept, and Retry asks it again.
      if (!hold.still()) return unsigned();
      // Retired: nothing of it can land.
      attempt.current = null;
      setPart(null);
      if (landedPart !== null) {
        // A PRESS ON THE REST SIGNS THE REST OR NOTHING. A batch prepared here
        // would be a second reply under a button that said `Sign 1 thing`. The
        // whole press is over, which the seal says (NetworkError.md:89), and
        // only a new press makes one.
        setBusy(false);
        setFault(EXPIRED_FAULT);
        return;
      }
      // Pressed on the plain seal: the fresh prepare below may run.
    }

    // WHO READS IS KNOWN BEFORE THE REPLY IS STAGED (ReplyEntry.md:25: NEVER a
    // comment stages): the composer can stand open on an account whose read
    // never answered.
    if (knownReader(hold.owner) !== "member") {
      const reader = await askReader(hold.owner, asPressed.run);
      if (!hold.still() || reader === "unanswered") return unsigned();
      if (reader === "applicant") {
        // Read as the server's own FORBIDDEN at the prepare is
        // (NetworkError.md:13). The words stay on the seal: a reply keeps no
        // draft, so closing the composer over them would lose them.
        setBusy(false);
        setFault({ kind: "notThrough", line: NOT_THROUGH_LINE });
        return;
      }
    }
    const prepared = await asPressed.run(() => prepareComment(client, sent));
    // An answer that comes under another account is not said there.
    if (prepared.kind !== "success" && !hold.still()) return unsigned();

    if (prepared.kind === "failed") {
      setBusy(false);
      setFault(sealFaultOfOutcome(prepared));
      return;
    }
    if (prepared.kind === "refused") {
      setBusy(false);
      // A refusal at prepare stages nothing, and the seal says it where it
      // stands (the post seal's failure pack, at comment scale): the write
      // rule's notice, or a cited post that never landed on its own row
      // (ReplySeal.md:21, ReplySealComment.md:9).
      const read = sealFaultOfPrepare(prepared.errors, state.references);
      if (read.kind !== "bug") {
        setFault(read);
        return;
      }
      // A tag or citation the server named by its place is said on its own
      // acts-card row with `Remove it` (`ActsCard`'s fault row) — no line at
      // the foot, the commit staying. Anything else is the bug notice.
      // A refused tag NAME reads as the picker's own line for it (TagPickerRefused).
      const partition = partitionFieldErrors(prepared.errors, (error) => {
        const name = state.tags[pathIndex(error.field, "tags") ?? -1]?.name;
        return name !== undefined && refusesTagName(error) ? tagNameRefusal(name) : writeRefusalMessage(error.code);
      });
      if (hasFieldErrors(partition)) {
        setTagErrors(partition.perTag);
        setReferenceErrors(partition.perReference);
        return;
      }
      setFault(read);
      return;
    }

    const node = prepared.value.node;
    const started: SigningAttempt = {
      node,
      writes: prepared.value.writes.map((write) => write.id),
      intent,
    };
    attempt.current = started;
    const expected = expectedFor(node);
    noteAsked(node, expected);
    // In the same run as the signing: the signer takes the key of whoever is
    // active, and one account's words are never signed with another's.
    if (!hold.still()) return unsigned();
    finish(hold, started, await signer.sign(prepared.value.writes, expected));
  };

  /**
   * The reply is taken: the thread stands again with it. Under another account
   * nothing moves and nothing is said, and the thread stands once its own is
   * back (`openTaken`; SignOutConfirm.md:41).
   */
  const taken = (hold: AccountHold, node: string) => {
    setBusy(false);
    if (tokens.activeAccountId() !== hold.owner) {
      setConfirmingDiscard(false);
      setTakenReply({ owner: hold.owner, node });
      return;
    }
    attempt.current = null;
    onSigned(node);
  };

  const finish = (hold: AccountHold, signed: SigningAttempt, results: readonly WriteResult[]) => {
    if (results.every((result) => result.kind === "done")) {
      taken(hold, signed.node);
      return;
    }
    setBusy(false);
    // Read while another account was active, what the batch answered is not the
    // presser's own answer: Retry asks this signing again.
    if (!hold.still()) {
      setFault({ kind: "offline" });
      return;
    }

    // The batch lands together or not at all, so one unlanded write means the
    // comment did not land — and nothing was spent. There is no draft to keep,
    // so the reader stays on the seal with what they wrote still in front of
    // them, which is the only place the words survive.
    // No answer reached the seal: the fault line and Retry, in the foot; an
    // answered fault of the whole act, its own line in the same place.
    // The write rule's notice; a cited post that never landed, on its row; any
    // other refused act, whose target landed, the bug notice
    // (ReplySealComment.md:9-11).
    // What the seal shows of this batch, else what was last read of it while its
    // reply was out: an answer that names no expiry takes nothing of that back.
    const known = outOf(signed);
    const shown = part !== null && part.batch === batchOf(signed.writes) ? part : null;
    const before = shown ?? (known === null || known.expired ? null : known.reading);
    const unheard = restUnheard(results, before);
    const landedNow = partStandingOf(results, state.tags.length, state.references.length, before?.landed ?? null);
    const reading =
      landedNow === null ? null : { batch: batchOf(signed.writes), intent: signed.intent, landed: landedNow, unheard };
    const answered = sealFaultOfReply(results, state.references, reading !== null && unheard);
    const said = reading === null ? answered : sealFaultOverExpiry(results, answered);
    restExpired.current = said === EXPIRED_FAULT ? batchOf(signed.writes) : null;
    // The reply was out, so nothing is said of what was signed (SealFaultBug.md:61, :75).
    setFault(said.kind === "bug" && known !== null ? { kind: "bug", partOut: true } : said);
    if (isExpired(results[0])) noteExpired(signed);
    else if (reading !== null) replyOut.current = { batch: reading.batch, reading, expired: false };
    setPart(reading);
  };

  // ---- the gate ------------------------------------------------------------

  // A HELD PRESS signs the moment the last upload lands, with no second press;
  // an upload that fails drops it, and the commit reads `Sign comment` again
  // (ReplySealUploading.md:15-17). The drop happens during render, the state
  // an upload's own outcome leaves behind (React, "adjusting some state when
  // a prop changes"). So does one still waiting for the key's read.
  // A REPLY THAT IS NO LONGER THE ONE CONFIRMED DROPS ITS PRESS THE SAME WAY,
  // at the change itself: the seal never reads as signing for a press that can
  // no longer sign. A request already out waits for neither and is not touched.
  if (uploads.failed > 0 || !asConfirmed) {
    if (held) setHeld(false);
    if (awaitingKey) setAwaitingKey(false);
  }
  useEffect(() => {
    heldForUploads.current = held && !awaitingKey && uploads.pending > 0;
  }, [held, awaitingKey, uploads.pending]);
  // Signing is the side effect: the last upload landing releases the press
  // into `submit`, which takes the press over as `busy` (it clears `held`).
  // Released only as the account that pressed (`goOn`).
  useEffect(() => {
    if (!held || uploads.pending > 0 || uploads.failed > 0) return;
    const release = setTimeout(goOn, 0);
    return () => clearTimeout(release);
    // `submit` reads the state it is handed this render; the press is the
    // trigger, and the upload counts are what release it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [held, uploads.pending, uploads.failed]);

  // NOTHING IS STAGED WHILE THE KEY IS NOT HERE (ComposeKeyAbsent.md:11): a
  // press that comes while the key read is still resolving waits for it,
  // staging nothing (`submit` sets `awaitingKey`). Once the read answers,
  // present, the press goes on as it came; absent, the seal's key notice
  // stands (`keyOnDevice === false`) and nothing was staged. Released as the
  // held press is, outside the effect's own run.
  useEffect(() => {
    if (!awaitingKey || keyOnDevice === null) return;
    const release = setTimeout(() => {
      if (!keyOnDevice) {
        letGo();
        return;
      }
      setAwaitingKey(false);
      goOn();
    }, 0);
    return () => clearTimeout(release);
    // `submit` reads the state it is handed this render; the answer is the trigger.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [awaitingKey, keyOnDevice]);

  // A CHANGE OF THE ACCOUNT LETS A WAITING PRESS GO, back again included
  // (SignOutConfirm.md:79): nothing is released for it later. The store tells of
  // a change it reads; one gone and back before this tab was told is in the
  // notice alone (`account-hold.ts`), whose own listener came first. The notice
  // itself can be lost, so the reader's return asks too.
  const hear = useEffectEvent(() => {
    if (waiting.current?.still() === false) letGo();
  });
  useEffect(() => {
    if (!held && !awaitingKey) {
      // Dropped by a failed upload, or gone on: no press waits.
      releaseWaiting();
      return;
    }
    const onNotice = () => hear();
    const unsubscribe = tokenStore.subscribe(onNotice);
    window.addEventListener("storage", onNotice);
    const stopAsking = onReturnToTab(onNotice);
    return () => {
      stopAsking();
      unsubscribe();
      window.removeEventListener("storage", onNotice);
    };
  }, [held, awaitingKey, releaseWaiting]);
  useEffect(() => releaseWaiting, [releaseWaiting]);

  const sign = () => {
    // Close is writing the row of this very press.
    if (signing || (closing.current && takenReply === null)) return;
    const hold = pressNow();
    if (hold === null) return;
    // Past 200ms Retry's slot reads the commit's own in-flight label.
    setFault(null);
    if (uploads.failed > 0) {
      // Only Retry reaches this: the gate's own line stands again, saying why.
      hold.release();
    } else proceed(hold);
  };

  // The failed upload's Retry re-runs the gate; nothing signs until Sign
  // comment is pressed again (ReplySealUploading.md:19). A clip's retry takes
  // its face with it, the two going up as one sequence.
  const retryUploads = () => {
    if (video !== undefined) {
      retry(video.id);
      return;
    }
    for (const asset of state.media) {
      if (asset.upload.kind === "failed") retry(asset.id);
    }
  };

  // WHILE IT SIGNS, THE SEAL HOLDS THE READER (`ReplySeal.jsx`, jakob
  // 2026-10-01): past the label swap the header's arrow and X refuse a press
  // and keep their face, because leaving mid-sign would orphan the outcome
  // (ReplySealUploading.md:11, SealSigning.md).
  const locked = state.step === "seal" && swapped;
  // While a press waits for the key's read no step leads back from the press
  // itself, as on the post's seal. One held for the uploads alone keeps its
  // ways back until the swap (ReplySealUploading.md:29).
  const keptForKey = state.step === "seal" && awaitingKey;

  /** What of this very reply landed, as the seal draws it. */
  const landedPart =
    state.step === "seal" && part !== null && part.intent === intentOf(requestOf(state)) ? part.landed : null;

  /**
   * CLOSE, once the reply itself landed (ReplySeal.md:57): the rest stands as
   * one row on `Didn't sign`, no dialog asks, and the thread stands with the
   * reply settling. A REPLY KEEPS NO DRAFT, so where the row cannot be written
   * the seal stays, with its `Try again`: closing would lose the rest unsaid.
   */
  const closing = useRef(false);
  const closePartLanded = async () => {
    // The row stands already: the thread takes over once its account is here.
    if (takenReply !== null) {
      if (!openTaken()) onLeave();
      return;
    }
    const signed = attempt.current;
    const pressed = lastAsked.current;
    if (closing.current || part === null || signed === null || pressed?.node !== signed.node) return;
    // Another account is active: nothing of this one's is written or said.
    if (opener === null || tokens.activeAccountId() !== opener) return;
    closing.current = true;
    try {
      await addDidntSignRow(
        opener,
        replyRestRow({
          state,
          writes: signed.writes,
          expectation: pressed.expectation,
          pressedAt: pressed.pressedAt,
          unheard: part.unheard,
        }),
      );
    } catch (cause) {
      closing.current = false;
      reportFault("reply: keeping the rest of a press", cause);
      return;
    }
    // From here every press and every way out opens the taken reply
    // (`openTaken`): nothing of this press is signed again, and none is prepared.
    setTakenReply({ owner: opener, node: signed.node });
  };

  // ---- the frame -----------------------------------------------------------

  const blocked = sealClosed(state);
  // The composer's own Next, gated the way PickStep/CoverStep already gate
  // the post wizard's — the reducer already refuses to advance past this
  // (`advanceGate`'s existing check), so this only makes that refusal visible.
  const composeGate = advanceGate(state);
  const title = state.step === "compose" ? "Reply" : "What you sign";

  return (
    <div
      data-testid="reply-wizard"
      role="dialog"
      aria-modal="true"
      aria-label={title}
      className={`${SCREEN_LAYER} z-40 flex flex-col bg-surface text-on-surface`}
    >
      {pickerOpen ? (
        // THE PICKER IS A TASK PAGE inside the reply's dialog, with its own
        // header and foot (`TagPicker.jsx`, `ReferencePicker.jsx`): its arrow
        // reads `Back to the comment`, and the cap reads per comment.
        <div data-testid="reply-picker" className="flex min-h-0 flex-1 flex-col">
          {picking === "tags" ? (
            <TagPicker
              tags={state.tags}
              onTags={(tags) => {
                retire();
                dispatch({ type: "tags", tags });
              }}
              onDone={() => setPicking(null)}
              origin="comment"
            />
          ) : (
            <ReferencePicker
              references={state.references}
              onReferences={(references) => {
                retire();
                dispatch({ type: "references", references });
              }}
              onDone={() => setPicking(null)}
              origin="comment"
            />
          )}
        </div>
      ) : (
        <>
          <HeaderBar
            title={title}
            backLabel={state.step === "compose" ? "Back to the thread" : "Back a step"}
            // IT ASKS NOTHING, because the boards do not: every reply board carries
            // the confirm on its "X — leave" edge (via 2) and none carries it on
            // the back arrow (via 1), which is drawn as a plain cancel to
            // ReplyEntry. Followed as drawn rather than made symmetric here — but
            // the asymmetry means the arrow can still lose a written comment
            // silently, which is the exact thing the confirm exists to prevent, so
            // it is reported rather than quietly patched.
            onBack={() => {
              if (!locked && !keptForKey) stepBack();
            }}
            onLeave={() => {
              if (landedPart !== null) {
                if (!signing) void closePartLanded();
              } else if (!locked) leave();
            }}
            // With the reply itself out the X is the seal's Close (ReplySeal.md:55).
            leaveLabel={landedPart === null ? LEAVE_LABEL : "Close"}
            // The seal's header carries the screen's one "?" as `HelpDot`,
            // with no stage label beside it (seam 314).
            help={
              state.step === "seal" ? (
                <HelpDot
                  ariaLabel="How signing works"
                  onOpen={() => setHelp(HELP_TOPICS.howSigningWorks)}
                  testId="header-help"
                />
              ) : undefined
            }
          />

          {state.step === "compose" ? (
            <ReplyComposeStep
              state={state}
              previews={previews}
              framePreviews={framePreviews}
              clipFace={clipFace}
              capturing={capturing}
              durationMs={durationMs}
              refusals={refusals}
              bodyError={commentBodyProblem(state.words)}
              onWords={(words) => dispatch({ type: "words", words })}
              onPick={(files) => void pick(files)}
              onRemove={(id) => dispatch({ type: "unpick", id })}
              onRetry={retry}
              onDescribe={() => setDescribing(state.media[0]?.id ?? null)}
              onPickFrame={(index) => {
                const frame = mine?.frames[index];
                if (frame) chooseCover(frame, index);
              }}
              // The face joins as its own bytes (`holdBytes`), so its upload
              // and every Retry of it read what was picked.
              onPickCover={(file) => void pickCover(file)}
              onDismissRefusal={(id) =>
                setRefusals((current) => current.filter((refusal) => refusal.id !== id))
              }
              onNext={() => dispatch({ type: "advance" })}
              blocked={!composeGate.ok}
            />
          ) : (
            <ReplySealStep
              state={state}
              sheet={sheet}
              stagedStance={stagedStance}
              blocked={blocked}
              uploads={uploads}
              signing={signing}
              swapped={swapped}
              slow={slow}
              keyOnDevice={keyOnDevice}
              fault={landedPart === null ? fault : faultOverPart(fault, part)}
              tagErrors={tagErrors}
              referenceErrors={referenceErrors}
              onSheet={(next) => {
                // Opening the pad starts it from the stance that is standing, so
                // Cancel can put it back exactly.
                if (next === "stance") setStagedStance(state.stance);
                setSheet(next);
              }}
              onLicense={(license) => {
                retire();
                dispatch({ type: "license", license });
              }}
              onStagedStance={setStagedStance}
              onSetStance={() => {
                retire();
                dispatch({ type: "stance", stance: stagedStance });
                setSheet("none");
              }}
              // A change to the staged set retires the refusal said against it:
              // its words named an item by its place, which has moved.
              onTags={(tags) => {
                retire();
                dispatch({ type: "tags", tags });
              }}
              onReferences={(references) => {
                retire();
                dispatch({ type: "references", references });
              }}
              onOpenTagPicker={() => setPicking("tags")}
              onOpenReferencePicker={() => setPicking("references")}
              onSensitive={(sensitive) => {
                retire();
                dispatch({ type: "sensitive", sensitive });
              }}
              onSensitiveReason={(reason) => dispatch({ type: "sensitiveReason", reason })}
              onSensitiveHelp={() => setHelp(HELP_TOPICS.markingAsSensitive)}
              onKeyHelp={() => setHelp(HELP_TOPICS.yourKey)}
              onSign={sign}
              // The same signing, asked again: Retry is the only re-send. It waits
              // for a picture still on its way as the first press does.
              onRetry={sign}
              onRetryUploads={retryUploads}
              onWriteRuleHelp={() => setHelp(HELP_TOPICS.whySigningWaitsAtReply)}
              onNotNow={() => setFault(null)}
              landed={landedPart}
              onClose={() => void closePartLanded()}
              onReport={openReport}
              onBack={() => {
                if (!keptForKey) back();
              }}
              onDiscard={leave}
              onRestoreKey={() => {
                // THE REPLY WAITS IN MEMORY FOR THE TRIP, never on the device
                // (`reply-hold.ts`), and the restore returns to the post's own
                // page, where the thread rises with this wizard at its seal.
                if (reader !== null && postId !== null) holdReplyForRestore(reader, postId, state);
                router.push(
                  postId === null ? RESTORE_ROUTE : `${RESTORE_ROUTE}${restoreQuery(postPageHref(postId, restoreFrom?.() ?? null))}`,
                );
              }}
            />
          )}
        </>
      )}

      {/* Mounted at the flow level, keyed by ASSET ID rather than index, so a
          removal under an open sheet cannot silently describe another picture.
          One picture at a time: comments have no in-sheet stepping. */}
      <DescribeSheet
        open={describing !== null}
        onClose={() => setDescribing(null)}
        src={
          describing === null
            ? null
            : isVideoReply(state)
              ? // Out of scope for "the rule holds at both scales" (readme §13):
                // ComposeDescribeVideo draws this sheet with one face, the
                // chosen cover replacing `clipFace` outright — no ringed
                // inset at this scale.
                (coverPreview ?? clipFace)
              : (previews[describing] ?? null)
        }
        crop={state.media.find((asset) => asset.id === describing)?.crop ?? null}
        value={state.media.find((asset) => asset.id === describing)?.altText ?? ""}
        onChange={(altText) => {
          if (describing !== null) dispatch({ type: "altText", id: describing, altText });
        }}
        video={isVideoReply(state)}
        testId="reply-describe-sheet"
      />

      <HelpDialog
        open={help !== null}
        onClose={() => setHelp(null)}
        topic={help ?? HELP_TOPICS.howSigningWorks}
        testId="reply-help-dialog"
      />
      {reportLayer}

      <DiscardConfirm
        open={confirmingDiscard}
        onKeepWriting={() => setConfirmingDiscard(false)}
        onDiscard={() => {
          setConfirmingDiscard(false);
          onLeave();
        }}
        testId="reply-discard-confirm"
      />
    </div>
  );
}

/**
 * What the thread hands the wizard when Reply is pressed on a comment.
 *
 * Typed on what a target actually needs rather than on `CommentView`, because
 * the affordance sits on nested replies too and a reply node carries no
 * `replies` of its own.
 */
export function commentTarget(comment: {
  id: string;
  content: { value?: string | null };
  author?: {
    handle: string;
    displayName: { value?: string | null };
    avatar?: { url: string } | null;
  } | null;
}): ReplyTarget {
  const name = comment.author?.displayName?.value?.trim();
  const handle = comment.author?.handle ?? "";
  return {
    id: comment.id,
    kind: "comment",
    label: name && name !== "" ? name : handle,
    authorHandle: handle,
    authorName: name && name !== "" ? name : handle,
    avatarUrl: comment.author?.avatar?.url ?? null,
    snippet: comment.content.value ?? "",
  };
}
