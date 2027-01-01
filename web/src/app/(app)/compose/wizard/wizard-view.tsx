"use client";

// The compose wizard: pick → (crop) → details → seal.
//
// This component owns the three things a step cannot: the draft on the device,
// the uploads in flight, and the one signing pass at the end. The steps
// themselves are given values and callbacks and hold nothing, which is what
// keeps the flow's rules in `lib/compose/wizard.ts` where they can be tested.
//
// The wizard replaces the composer for CREATION only. Editing an existing post
// is still the 1.0 form: an edit is a different act with a different batch rule
// (D19 split it out as its own bite), and routing it through a body-first pick
// screen would ask an author to re-choose a body they already have.

import {
  useCallback,
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useTransition,
} from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { RESTORE_ROUTE } from "@/lib/identity/key-custody-routes";
import { restoreQuery } from "@/lib/ui/restore-origin";
import { useApolloClient } from "@apollo/client/react";

import { HeaderBar } from "@/lib/ui2/header-bar";
import { HelpDot } from "@/lib/ui2/help-dot";
import { bestEffort, reportFault } from "@/lib/report-fault";
import { useReportProblem } from "@/lib/report/report-problem-layer";
import { HelpDialog, HELP_TOPICS, type HelpTopic } from "@/lib/ui2/help-dialog";
import { DialogSurface } from "@/lib/ui2/dialog-surface";
import { PillButton } from "@/lib/ui2/pill-button";
import { preparePost } from "@/lib/api/content-api";
import { fetchDefaultLicense } from "@/lib/api/settings-api";
import { isPublicDomain } from "@/lib/license";
import {
  batchOf,
  faultOverPart,
  partStandingOf,
  restOver,
  sealFaultOfOutcome,
  sealFaultOfPost,
  EXPIRED_FAULT,
  isExpired,
  sealFaultOfPrepare,
  sealFaultOverExpiry,
  restUnheard,
  type PartLanded,
  type SealFault,
  type WasOut,
} from "@/lib/compose/seal-fault";
import { SLOW_NETWORK_MS, useSlowAnswer, useWaitedPast } from "@/lib/ui2/waiting-commit";
import { fetchReferenceCandidates, prepareReference } from "@/lib/api/references-api";
import { prepareTag } from "@/lib/api/topics-api";
import { newReferenceDraft } from "@/lib/references/draft";
import { untypedTargetView } from "@/lib/references/normalize";
import { newTagDraft } from "@/lib/topics/draft";
import { identityStore, type IdentityStore } from "@/lib/identity/store";
import { useKeyOnDevice } from "@/lib/identity/use-key-on-device";
import {
  heldByRow,
  postRestHeard,
  postRestOn,
  postRestRow,
  postRestRowOf,
  pressMoment,
  pressRowOf,
  readPostRest,
  refusalsAfter,
  type RestRefusal,
} from "@/lib/compose/post-rest";
import {
  addDidntSignRow,
  removeDidntSignRow,
  sweepDidntSignRows,
  updateDidntSignRow,
  writeFateOf,
} from "@/lib/didnt-sign/rows";
import { keepExpiredCards, raiseExpiredCard } from "@/lib/didnt-sign/expired-cards";
import { readAccountFreeze } from "@/lib/session/account-freeze";
import { holdAccount } from "@/lib/profile/account-hold";
import { pressAs, useActSurface, type ActPress } from "@/lib/session/act-surface";
import { guardAs } from "@/lib/session/as-owner";
import { knownReader, useAskReader } from "@/lib/session/ask-reader";
import { useTokenStore } from "@/lib/session/provider";
import { useTabOpener } from "@/lib/session/tab-follows-account";
import { NoTokenToAskWith, PUBLIC_READ } from "@/lib/session/guard";
import { useAuthGuard } from "@/lib/session/runtime";
import { useWriteSigner } from "@/lib/signing/provider";
import { fetchGraphIds } from "@/lib/api/graph-ids-api";
import { askUnlandedCitation, refusedTargets, unlandedCitation } from "@/lib/compose/unlanded-citation";
import { postExpectation } from "@/lib/compose/intent";
import { snapDimension } from "@/lib/stance/model";
import { contentExpectation } from "@/lib/compose/payload-expectation";
import type { Expectation } from "@/lib/signing/intent";
import type { WriteResult } from "@/lib/signing/write-signer";
import { askRest } from "@/lib/compose/ask-rest";
import { newestWrites, postRestAfresh, samePress, type RestAfresh } from "@/lib/compose/rest-afresh";
import { expiredWhole, intentOf, type SigningAttempt } from "@/lib/compose/same-signing";
import {
  advanceGate,
  COVER_FROM_PICTURE,
  effectiveCover,
  emptyWizard,
  isVideoPost,
  postRequestOf,
  shapeRatio,
  skipsCoverStep,
  stageKeyboard,
  stepIndex,
  uploadsFailed,
  uploadsPending,
  wizardLedger,
  wizardReducer,
  type PickedAsset,
  type WizardAction,
  type WizardState,
} from "@/lib/compose/wizard";
import { captureFrames, captureFrameZero, probeVideo } from "@/lib/ui2/media/video";
import { newComposeId } from "@/lib/compose/ids";
import { holdBytes, POST_SCALE, screenPick, type PickRefusal } from "@/lib/compose/pick";
import {
  composeDraftStore,
  draftIsWorthKeeping,
  draftSummary,
  type ComposeDraftStore,
} from "@/lib/compose/draft-store";
import { fateOf, sealedDraftStore, type SealedDraftStore } from "@/lib/compose/sealed-draft";
import { fetchStagedWrite, fetchViewerStagedWritesBackTo } from "@/lib/api/writes-api";
import { isDraftEntry, markDraftEntry } from "@/lib/compose/draft-entry";
import { useStageHistory } from "@/lib/compose/stage-history";
import { publishedHref, useTakenElsewhere, type TakenElsewhere } from "@/lib/compose/taken-elsewhere";
import { runUpload, runVideoUpload, UPLOAD_UNREACHED, type UploadStep } from "@/lib/compose/uploads";
import { findPublishedMatch, publishedOn, type PublishedMatch } from "@/lib/compose/published-match";
import { useObjectUrl, usePreviewUrls, useRevokeOnChange } from "@/lib/compose/previews";
import { PickStep } from "./pick-step";
import { CropStep } from "./crop-step";
import { CoverStep } from "./cover-step";
import { DetailsStep } from "./details-step";
import { DescribeSheet } from "@/lib/ui2/compose/describe-sheet";
import { MediaThumb } from "@/lib/ui2/compose/media-thumb";
import { PickedSheet } from "@/lib/ui2/compose/picked-sheet";
import { ReferencePicker } from "@/lib/ui2/compose/reference-picker";
import { TagPicker } from "@/lib/ui2/compose/tag-picker";
import { PINNED_FLOOR, PINNED_FLOOR_STILL, PINNED_PAGE } from "@/lib/ui2/screen-layer";
import { SealStep, type SealSheet } from "./seal-step";
import { backFor, draftOrigin, postPageHref } from "@/lib/ui/back-origin";

/** The page a part-landed press's row stands on. */
const DIDNT_SIGN_ROUTE = "/didnt-sign";

/** A stable empty list, so the preview effect does not re-run on every render. */
const NO_ASSETS: readonly PickedAsset[] = [];
const NO_FRAMES: readonly Blob[] = [];
const NO_URLS: readonly string[] = [];
const NO_REFUSALS: readonly PickRefusal[] = [];

/**
 * The clip's length and displayed shape (width ÷ height after rotation), read
 * off its header. A decoder that reported no dimensions gives a null ratio
 * rather than NaN — "shape unknown", which keeps the cover step and draws the
 * neutral square — and a clip whose header states no duration still uploads:
 * only the badge is poorer for it, and the server writes the authoritative
 * number.
 */
async function readClip(file: Blob): Promise<{ durationMs: number; ratio: number | null }> {
  try {
    const probe = await probeVideo(file);
    return {
      durationMs: probe.durationMs,
      ratio: probe.width > 0 && probe.height > 0 ? probe.width / probe.height : null,
    };
  } catch {
    return { durationMs: 0, ratio: null };
  }
}

/** The faces one clip offers, and the URLs drawn from them. */
type Captured = {
  file: Blob;
  frames: readonly Blob[];
  urls: readonly string[];
};

const HEADINGS: Record<WizardState["step"], string> = {
  pick: "New post",
  crop: "Crop",
  cover: "The video's face",
  details: "Details",
  seal: "What you sign",
};


/** The query value a restore begun at the seal returns with (`restoreFromSeal`). */
const RESUME = "resume";

/** The signing one press has under way, as it stands now: null before one is prepared, or once one is retired. */
type Begun = { attempt: SigningAttempt | null };

/** The composer's own press, which also knows whether the tab is still its presser's to move. */
type OwnPress = ActPress & { ownTab(): boolean };

export function ComposeWizard({
  store = identityStore,
  drafts = composeDraftStore,
  seals = sealedDraftStore,
  takenElsewhere,
  rest,
}: {
  /** Test injection. */
  store?: IdentityStore;
  drafts?: ComposeDraftStore;
  seals?: SealedDraftStore;
  /**
   * Where a post taken while its account is away waits: with the page the
   * wizard stands in, which outlives it (`compose-route.tsx`). Without one it
   * waits in the wizard itself.
   */
  takenElsewhere?: TakenElsewhere;
  /**
   * The rest of a press that landed in part, opened from its row on `Didn't
   * sign` (`post-rest-seal.tsx`): what landed of it, the refusal it was closed
   * on, and where every way out leads. `drafts` is the row's then, its state
   * taken up at once. A wizard with a `rest` NEVER PREPARES: `over` leaves the
   * seal where nothing of the press can be signed any more.
   */
  rest?: {
    readonly landed: PartLanded;
    /** An approval of what is left has no word back (NetworkError.md:13). */
    readonly unheard: boolean;
    readonly fault: RestRefusal | null;
    readonly exitHref: string;
    readonly over: () => Promise<void>;
    /** What a press on this seal was answered, written to its row (DidntSign.md:45, :61). Never rejects. */
    readonly heard: (results: readonly WriteResult[], unheard: boolean) => Promise<void>;
    /** The cited thing `targetId` never landed, found before anything was signed. Never rejects. */
    readonly dead: (targetId: string) => Promise<void>;
  };
}) {
  const client = useApolloClient();
  const router = useRouter();
  const guard = useAuthGuard();
  const askReader = useAskReader();
  const signer = useWriteSigner();
  const tokens = useTokenStore();
  /**
   * The account this composer opened for: every press here, the draft and what
   * comes of the post are its own alone (SignOutConfirm.md:41, :79). Taken
   * once, so nothing written here follows another tab's change of account.
   */
  const [account] = useState(() => tokens.activeAccountId());
  const ownTaken = useTakenElsewhere((node) => {
    router.push(publishedHref(node));
    return undefined;
  });
  const elsewhere = takenElsewhere ?? ownTaken;
  /** The account the tab's pages stand for; null once the composer is gone, which can no longer ask the tab. */
  const opener = useTabOpener();
  const opened = useRef<{ readonly owner: string | null } | null>(null);
  useEffect(() => {
    opened.current = { owner: opener };
    return () => {
      opened.current = null;
    };
  }, [opener]);
  /**
   * For what the composer asks with no press behind it: sent as its account or
   * not at all, and what is not sent reads as a request without an answer.
   */
  const ownGuard = useMemo(
    () => (account === null ? guard : guardAs(guard, account, tokens)),
    [guard, account, tokens],
  );
  const keyOnDevice = useKeyOnDevice(store);
  /** A press that came before the key read answered, waiting on it (ComposeKeyAbsent.md:11). */
  const [awaitingKey, setAwaitingKey] = useState(false);

  // The Reference affordance (D20): a detail surface sends the author here
  // with the node it wants cited, and the chip arrives STAGED — not merely
  // offered. It is INITIAL STATE rather than an effect: the citation is
  // part of what this wizard opened as, and the id alone is enough to
  // stage it. The label is filled in behind it, below.
  //
  // A TARGET THE LOOKUP CANNOT TYPE IS STILL STAGED: the citation names
  // its target by id, so the write stands whatever this instance can
  // render, and dropping the gesture silently would be worse than a chip
  // with no label (`ReferenceClaim.target` is nullable for exactly this).
  //
  // `?tag=` IS THE TAG CARD'S ACT (`Tag a new post with it`, History.md:63;
  // FeedKinds.md): the composer opens at its first stage with the tag
  // riding staged among the new post's tags, the same initial-state way.
  const params = useSearchParams();
  const prefill = params.get("reference");
  const prefillTag = params.get("tag");
  // THE DOOR IT WAS OPENED FROM (ComposePick.md:3, :9): leaving before Sign
  // and publish returns to the surface the door stood on, from every stage.
  // A door names its surface as an origin (`?from=`, `back-origin.ts`) — Cite
  // from a comment's menu names the thread, whose way back raises it as it was
  // left (`thread-memory.ts`); a door that names none leaves for the feed.
  const exitHref = rest?.exitHref ?? backFor(params.get("from")).href;
  // A RESTORE BEGUN AT THIS SEAL RETURNS TO IT WITH THE DRAFT INTACT
  // (Restore.md:39; ComposeKeyAbsent.md:17; jakob 2026-12-16, point 20): the
  // restore comes back to this composer's address with `resume=1`, and the
  // draft on the device is taken up at once, step and all, with no offer.
  // The post the already-published marker opened comes back the same way
  // (ComposeDetailsReused.md:11), by its arrow and by the browser's own Back,
  // which finds the entry the marker was followed from (`draft-entry.ts`). Read
  // at mount: the stages rewind to the entry the composer was opened on.
  const [backAtDraft] = useState(isDraftEntry);
  const resuming = rest !== undefined || params.get(RESUME) === "1" || backAtDraft;
  const [state, setState] = useState<WizardState>(() => ({
    ...emptyWizard(),
    ...(prefill === null ? {} : { references: [newReferenceDraft(prefill, untypedTargetView(prefill))] }),
    ...(prefillTag === null || prefillTag === "" ? {} : { tags: [newTagDraft(prefillTag)] }),
  }));
  const dispatch = useCallback((action: WizardAction) => {
    setState((current) => wizardReducer(current, action));
  }, []);

  /** A draft found on this device, offered before it is adopted. */
  const [offered, setOffered] = useState<WizardState | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [sheet, setSheet] = useState<SealSheet>("none");
  // The pad's own pick, staged until Set — Cancel and the wash stage nothing.
  const [stagedPDirected, setStagedPDirected] = useState(state.pDirected);
  // `Start it unreachable?` over the pad — Set was pressed at exactly 0.00.
  const [confirmingUnreachable, setConfirmingUnreachable] = useState(false);
  // Show all, and the describe sheet it can open. Describing holds an asset id
  // rather than an index so a remove or a reorder underneath it cannot silently
  // move the sheet onto a different picture.
  const [managing, setManaging] = useState(false);
  const [describing, setDescribing] = useState<string | null>(null);
  // Which explanation is open, if any — the `?`s share one dialog because only
  // one can be open at a time and each names its own topic.
  const [help, setHelp] = useState<HelpTopic | null>(null);
  /** The bug notice's `Report a problem`: the one report page, over the wizard (ReportProblem.md:3,31). */
  const { openReport, reportLayer } = useReportProblem();
  // Which picker stands in the details stage's place, if any — `+ Add a tag`
  // and `+ Cite something` open them; Done and the arrow close them, every
  // staged pick already applied (TagPicker.md, ReferencePicker.md).
  const [picker, setPicker] = useState<"tags" | "references" | null>(null);
  const [busy, setBusy] = useState(false);
  // A press made while uploads still run is HELD and signs the moment the
  // last one lands (ComposeSealUploading.md); the commit is inert from the
  // press either way, and both clocks count from it (SealSigning.md).
  const [held, setHeld] = useState(false);
  // A press waiting on the key read has not answered either (ComposeSeal.md:3).
  const signing = busy || held || awaitingKey;
  /** Whether a press waits, for the uploads or the key: let go at once, so a release already due finds none. */
  const pressWaits = useRef(false);
  /** Whether that wait is the uploads', as the seal last showed it. */
  const heldForUploads = useRef(false);
  /** Lets a waiting press go, saying nothing; one already signing is not touched. */
  const letGo = useCallback(() => {
    pressWaits.current = false;
    setHeld(false);
    setAwaitingKey(false);
  }, []);
  const swapped = useSlowAnswer(signing);
  const slow = useWaitedPast(signing, SLOW_NETWORK_MS);
  // What became of the last press, when it did not leave the seal.
  const [fault, setFault] = useState<SealFault | null>(null);
  // What of the last press landed once the post itself did (NetworkError.md:81),
  // read of ONE BATCH, so a fresh one never inherits it, and shown for the
  // gesture it was pressed with alone: a changed one is another signing.
  const [part, setPart] = useState<{
    readonly batch: string;
    readonly intent: string;
    readonly landed: PartLanded;
    readonly unheard: boolean;
    /** The tags and citations refused and not out since, which its row keeps. */
    readonly refusals: readonly RestRefusal[];
  } | null>(null);
  /** The signing the seal last asked: what it was held to, and when it was first pressed here. */
  const asked = useRef<{ readonly node: string; readonly expectation: Expectation; readonly pressedAt: number } | null>(null);
  const [discarding, setDiscarding] = useState(false);
  // `Discard your draft?`, raised by a tap on the roll under a kept draft.
  const [askingDraft, setAskingDraft] = useState(false);
  // `Discard the words?` / `the pictures?` / `the video?` — the body fork's ask.
  const [bodyDiscard, setBodyDiscard] = useState<"words" | "pictures" | "video" | null>(null);
  // Each discard dialog is its opener's (SignOutConfirm.md:39-43): another
  // account finds it closed, as Keep closes it, and never presses its Discard.
  const pressedDraft = useActSurface(askingDraft, { close: () => setAskingDraft(false) });
  const pressedPost = useActSurface(discarding, { close: () => setDiscarding(false) });
  const pressedBody = useActSurface(bodyDiscard !== null, { close: () => setBodyDiscard(null) });
  const [tagErrors, setTagErrors] = useState<Readonly<Record<number, string>>>({});
  const [referenceErrors, setReferenceErrors] = useState<Readonly<Record<number, string>>>({});

  const previews = usePreviewUrls(state.assets);
  // The offered draft's own cover, which the card draws before the draft has
  // been adopted and its assets are still nobody's.
  const offeredPreviews = usePreviewUrls(offered?.assets ?? NO_ASSETS);

  // Which assets have been handed to an upload runner already. A ref rather
  // than state because it must not re-run the effect that writes it — and
  // because React mounts effects twice in development, which without this would
  // upload every picture twice. Declared here because choosing a cover clears
  // entries from it, and that happens above the upload effect.
  //
  // EACH RUN CARRIES ITS OWN TOKEN, and a run whose token is no longer the
  // asset's writes nothing. A runner cannot be cancelled, so forgetting an
  // asset (a new face chosen, a retry, a re-crop) used to leave the old run
  // free to land "done" on top of the fresh "waiting" — the clip then counted
  // as uploaded with the face it no longer has, and the chosen cover waited
  // forever. The details door makes that path ordinary: a vertical clip is
  // already going up when `Add a cover` opens the step.
  const started = useRef(new Map<string, number>());
  const runCount = useRef(0);

  // ---- the video, its length, and the faces it offers -----------------------

  const video = isVideoPost(state) ? state.assets[0] : undefined;
  const videoFile = video?.file ?? null;
  const videoId = video?.id;
  // Both of these are keyed BY THE CLIP THEY DESCRIBE rather than reset when it
  // changes: a result that belongs to a file the draft no longer holds is
  // simply not read, which is the same outcome as clearing it without the
  // cascading render that clearing from an effect would cost.
  const [probed, setProbed] = useState<{
    file: Blob;
    durationMs: number;
    ratio: number | null;
  } | null>(null);
  const [captured, setCaptured] = useState<Captured | null>(null);
  const mine = captured !== null && captured.file === videoFile ? captured : null;
  const forThisClip = probed !== null && probed.file === videoFile ? probed : null;
  const durationMs = forThisClip?.durationMs ?? 0;
  // The shape the clip will BE once it is posted: its own, clamped to tall —
  // the same derivation the feed tile makes, so the preview and the post agree
  // (jakob 2026-09-11: the preview shows the actual output format).
  const clipRatio = forThisClip === null ? null : forThisClip.ratio;
  const frames = mine?.frames ?? NO_FRAMES;
  const framePreviews = mine?.urls ?? NO_URLS;
  const capturing = videoFile !== null && captured?.file !== videoFile;
  // THE SILENT STILL'S OWN EXTRACTION, kept apart from the tray's offers
  // above. FRAME 1 MEANS FRAME 0, STRICTLY (jakob, 2026-09-24): a coverless
  // clip's stored face is `captureFrameZero`'s read of the clip's true
  // start, never `frames[0]` — which stays the tray's ~1s "opening" tile.
  const [silentCover, setSilentCover] = useState<{ file: Blob; frame: Blob | null } | null>(null);
  const forSilentCover = silentCover !== null && silentCover.file === videoFile ? silentCover : null;
  const silentCovering = videoFile !== null && forSilentCover === null;
  useRevokeOnChange(framePreviews);
  // The files that did not get in. Not part of the draft — a refused file never
  // joined the batch — so this is view state, and it PERSISTS until the author
  // dismisses each line rather than clearing on the next pick.
  const [refusals, setRefusals] = useState<readonly PickRefusal[]>(NO_REFUSALS);
  const cover = state.cover;
  // The face itself, wherever it came from — a captured frame or the
  // author's own picture — so the cover row's own tile can show it rather
  // than the video's bytes or a bare outline.
  const coverPreview = useObjectUrl(cover?.file ?? null);
  // THE CLIP'S FACE IS ALWAYS ITS OWN FIRST FRAME, never the chosen cover —
  // a cover rides a tile only as the small ringed inset, never as the face
  // itself (`design/designs/canonical/screens/ComposeDetailsVideo.jsx`,
  // jakob's hand-test ruling 2026-09-23). An `img` cannot decode the clip's
  // own bytes, so the pick tray, the details tile, and the describe sheet all
  // need this still in its place — null while extraction has not landed or
  // found nothing, which draws the neutral tile rather than a borrowed
  // picture. THE PREVIEW FACE IS THE STORED FACE (jakob 2026-09-24, backlog
  // item 106): this is `forSilentCover`'s frame 0, never `framePreviews[0]` —
  // the tray's own ~1s offer — because a tray face that differs from what
  // every reader will see is a lie in the one place the author is deciding
  // whether they need a cover.
  const clipFace = useObjectUrl(forSilentCover?.frame ?? null);

  // The badge's number AND the clip's shape, read off the clip as it is
  // picked rather than waiting for the cover screen — the details row shows
  // the length too, the cover screen draws the preview at the shape the post
  // will take, and THE SHAPE DECIDES THE ROUTE (`isVerticalClip`): it is read
  // in `takeFiles`, before the clip joins the draft, so Next can never be
  // pressed on a clip whose shape is still on its way. This effect is the
  // fallback for a clip that arrived without that read — a draft kept before
  // the shape was — and fills the draft's shape in when it lands.
  useEffect(() => {
    if (videoFile === null || probed?.file === videoFile) return;
    let cancelled = false;
    void readClip(videoFile).then((read) => {
      if (cancelled) return;
      setProbed({ file: videoFile, ...read });
      if (videoId !== undefined) dispatch({ type: "clipRatio", id: videoId, clipRatio: read.ratio });
    });
    return () => {
      cancelled = true;
    };
  }, [videoFile, videoId, probed, dispatch]);

  // THE FACE IS EXTRACTED AS SOON AS THE CLIP IS PICKED, not only once the
  // cover screen is reached (`design/designs/canonical/screens/
  // ComposeDetailsVideo.jsx`, jakob's 2026-09-23 ruling: "the device silently
  // extracts the clip's first frame ... using the frame picker's own
  // extraction"). The pick tray and the details tile both stand the clip on
  // this same still, so both need it from the moment there is a clip —
  // waiting for the cover screen left them with nothing to show but the
  // video's own bytes, which an `<img>` cannot decode.
  useEffect(() => {
    if (videoFile === null || captured?.file === videoFile) return;
    let cancelled = false;
    void captureFrames(videoFile)
      .then((taken) => {
        if (cancelled) return;
        // The URLs are minted here, beside the bytes that need them, so no
        // effect has to write them into state afterwards.
        setCaptured({
          file: videoFile,
          frames: taken,
          urls: taken.map((frame) => URL.createObjectURL(frame)),
        });
        // EXTRACTION OFFERS; IT NEVER CHOOSES. The frames arriving changes
        // what the author can pick and not what they have picked — a cover
        // is optional and its own standalone asset, so a face nobody tapped
        // is a face nobody signed, and it would upload on the way out.
      })
      .catch(() => {
        // No frames is a state the screen draws: "A picture" still works, and a
        // clip that never found a face goes up without one.
        if (!cancelled) setCaptured({ file: videoFile, frames: NO_FRAMES, urls: NO_URLS });
      });
    return () => {
      cancelled = true;
    };
  }, [videoFile, captured]);

  // A SECOND, INDEPENDENT EXTRACTION for the silent still alone — never tied
  // to the tray's capture above, so retiming the tray's offers can never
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

  const chooseCover = (file: Blob, frame: number) => {
    // A new face is a new upload: the old one may already be on the server, and
    // it is attached to nothing, so the sweeper takes it (D5).
    if (cover !== null) started.current.delete(cover.id);
    dispatch({
      type: "cover",
      cover: { id: newComposeId(), file, frame, upload: { kind: "waiting" } },
    });
    if (video !== undefined) {
      started.current.delete(video.id);
      dispatch({ type: "upload", id: video.id, upload: { kind: "waiting" } });
    }
  };

  /**
   * What a pick becomes: the screening decides, and both halves of its answer
   * are used — what was accepted joins the draft, what was refused joins the
   * list of lines the author can read and dismiss. Nothing already picked is
   * ever replaced.
   */
  const takeFiles = async (files: readonly File[]) => {
    const outcome = await screenPick(files, {
      hasVideo: isVideoPost(state),
      count: state.assets.length,
    });
    if (outcome.refusals.length > 0) {
      setRefusals((current) => [...current, ...outcome.refusals]);
    }
    if (outcome.accepted.length === 0) return;
    // A CLIP JOINS WITH ITS SHAPE (Android reads it in the same step that
    // stages the clip, `onTogglePick`): the shape decides whether Next opens
    // the cover step, so it is known before the tray can offer Next at all.
    const clip = outcome.kind === "video" ? outcome.accepted[0] : undefined;
    const read = clip === undefined ? null : await readClip(clip);
    if (clip !== undefined && read !== null) setProbed({ file: clip, ...read });
    dispatch({
      type: "pick",
      assets: outcome.accepted.map((file) => ({
        id: newComposeId(),
        file,
        kind: outcome.kind,
        ...(file === clip && read !== null ? { clipRatio: read.ratio } : {}),
      })),
    });
    // Files whose check ends under a waiting press are signed with it only while
    // it is held for uploads, which is what the seal then says. Any other press
    // goes: what it ordered goes out whole or not at all.
    if (!heldForUploads.current) letGo();
  };

  // The staged citation's label, which the finder's own lookup answers —
  // so the affordance needs no second endpoint and the chip reads the same
  // as a picked one. A miss leaves the chip standing on its id.
  useEffect(() => {
    if (prefill === null) return;
    let cancelled = false;
    void guard.run(() => fetchReferenceCandidates(client, prefill, 1), PUBLIC_READ).then((outcome) => {
      if (cancelled || outcome.kind !== "success") return;
      const candidate = outcome.value[0];
      if (candidate === undefined || candidate.targetId !== prefill) return;
      setState((current) => ({
        ...current,
        references: current.references.map((reference) =>
          reference.targetId === prefill
            ? { ...reference, target: candidate.target }
            : reference,
        ),
      }));
    });
    return () => {
      cancelled = true;
    };
  }, [client, guard, prefill]);

  // ---- the license a new post starts from -----------------------------------

  // A NEW POST STARTS FROM THE ACCOUNT'S DEFAULT LICENSE (SettingsLicense.md;
  // api-spec.md `UserPreferences.defaultLicense`, null = public domain). It
  // seeds the fresh wizard only: a draft taken up keeps the license it was
  // written under, and a failed read leaves public domain standing. A read that
  // was never SENT, the tab's refresh having got no answer, is asked once more,
  // which costs one more refresh. One that was sent is not.
  //
  // `licenseStands`: no answer may change the license any more. A draft was
  // taken up, the reader pressed Done on the license sheet (public domain is a
  // choice too), or Sign and publish was pressed on what the seal showed.
  const licenseStands = useRef(false);
  useEffect(() => {
    let cancelled = false;
    const ask = () => ownGuard.run(() => fetchDefaultLicense(client));
    void ask()
      .then((outcome) =>
        !cancelled && outcome.kind === "failed" && outcome.cause instanceof NoTokenToAskWith ? ask() : outcome,
      )
      .then((outcome) => {
        if (cancelled || outcome.kind !== "success" || outcome.value === null) return;
        const seed = outcome.value;
        setState((current) =>
          licenseStands.current || !isPublicDomain(current.license)
            ? current
            : { ...current, license: { attribution: seed.attribution, provenance: seed.provenance } },
        );
      });
    return () => {
      cancelled = true;
    };
  }, [client, ownGuard]);

  // ---- the draft on this device -------------------------------------------

  // THE SEALED COPIES SETTLE FIRST (FC-G5). A post whose signing was taken has
  // its draft held out of the composer until the write lands or expires; an
  // expired one comes back here as the kept draft, so the load below offers
  // it — which is what makes "Open the draft" lead with it
  // (ComposeExpired.md:3-5). A copy whose write is still open stays sealed and
  // is never offered. Asking costs one read per waiting write, and nothing at
  // all when no copy waits; a settle that cannot finish never holds the
  // composer shut.
  const draftFound = useEffectEvent((draft: WizardState) => {
    if (resuming) {
      // The return is spent: a later reload of this address offers the draft as
      // any opening does. Before the draft's stages push their entries, which
      // take the address as it stands, so no entry of theirs keeps it.
      if (params.has(RESUME)) {
        const rest = new URLSearchParams(params.toString());
        rest.delete(RESUME);
        window.history.replaceState(null, "", rest.size === 0 ? "/compose" : `/compose?${rest.toString()}`);
      }
      adopt(draft);
      if (rest !== undefined && draft.attempt !== null) {
        const { writes, intent } = draft.attempt;
        setPart({ batch: batchOf(writes), intent, landed: rest.landed, unheard: rest.unheard, refusals: [] });
        // The refusal it was closed on stands again (DidntSign.md:47).
        setFault(rest.fault);
      }
    } else {
      setOffered(draft);
    }
  });
  /**
   * A PRESS CLOSED INTO ITS ROW IS THE ROW'S. A draft that still carries it (a
   * step after the row failed, or another tab closed it) is put aside, as Close
   * puts it, and never offered.
   */
  const unlessARowsPress = useEffectEvent(async (draft: WizardState | null) => {
    if (rest !== undefined || account === null || draft === null || draft.attempt === null) return draft;
    if ((await postRestRowOf(account, draft.attempt.writes)) === null) return draft;
    await putAside(draft, draft.attempt, () => tokens.activeAccountId() === account);
    return null;
  });
  useEffect(() => {
    let cancelled = false;
    void seals
      // Asked as the copies' owner: another account is answered null, which
      // would read as expired (`fateOf`).
      .settle(async (id) => {
        const read = await guard.run(() => fetchStagedWrite(client, id, account ?? undefined));
        // An answer that finds the account gone decides nothing: an expired
        // copy would be put back in plain after a device lock took the drafts
        // away (sign-out-custody §3.5). Thrown, the copies left stay sealed.
        if (tokens.activeAccountId() !== account) throw new Error("the account changed before its copies were settled");
        return fateOf(read);
      })
      .catch(() => {})
      .then(() => drafts.load(account))
      // Once more, for a store that refused for a moment (another tab holding
      // the database, the first access's clean-up on a full disk). Refused
      // twice, nothing opens: a composer opened fresh would save over the draft
      // it could not read.
      .catch(() => (cancelled ? null : drafts.load(account)))
      .then((draft) => (cancelled ? null : unlessARowsPress(draft)))
      .then((draft) => {
        if (cancelled) return;
        if (draft !== null && draftIsWorthKeeping(draft)) {
          // The return from a restore begun here takes the draft up as
          // Continue does; any other opening offers it first.
          draftFound(draft);
        }
        setLoaded(true);
      })
      .catch((cause: unknown) => reportFault("post: opening the draft", cause));
    return () => {
      cancelled = true;
    };
  }, [drafts, seals, client, guard, account, tokens]);

  // THE DRAFT IS KEPT CONTINUOUSLY. Every meaningful change is written, and
  // leaving never discards — the only way a draft goes is the offer's Discard.
  //
  // The timer is a coalescing window, not a save policy: the draft carries the
  // picked bytes, and `save` reads every one of them back out of its Blob, so a
  // write per character typed would stutter the title field with ten pictures
  // attached. 200ms is short enough that a change is on disk before a reader
  // can reach for anything, and every departure flushes below regardless.
  // The departure handlers are bound once but must write what the draft holds
  // NOW, so the state is mirrored into a ref — updated in an effect, because a
  // ref written during render is a value React is free to discard.
  const latest = useRef(state);
  useEffect(() => {
    latest.current = state;
  }, [state]);

  // ONCE THE POST HAS LANDED THERE IS NO DRAFT TO KEEP. The coalescing timer is
  // armed by the last change before signing and fires on its own schedule, so
  // without this latch it can land after the clear and put the published draft
  // straight back. Checked where each write actually happens rather than in the
  // effect body, because the write is what has to be stopped.
  const landed = useRef(false);
  /**
   * The batch a row on `Didn't sign` was seen to hold: this seal's Close wrote
   * it, or a press found another tab's. The row is that press's one holder, so
   * no draft is kept beside it and no post is prepared in its place.
   */
  const rowStands = useRef<string | null>(null);
  /** A batch whose post was read as out, whatever the seal shows of it since. */
  const postOut = useRef<WasOut<NonNullable<typeof part>> | null>(null);
  const outOf = (attempt: SigningAttempt) =>
    postOut.current?.batch === batchOf(attempt.writes) ? postOut.current : null;
  /** The post itself was answered as expired: out no more, and no less a batch that was. */
  const noteExpired = (attempt: SigningAttempt) => {
    const known = outOf(attempt);
    if (known !== null) postOut.current = { ...known, expired: true };
  };
  /**
   * The batch whose seal says that its rest expired: the Retry under that line
   * signs the rest afresh (NetworkError.md:89). A stage back takes the line
   * away, and this with it.
   */
  const restExpired = useRef<string | null>(null);
  /** The writes this composer knows to be replaced: a row or a draft that names one is the older there. */
  const left = useRef<ReadonlySet<string>>(new Set());
  /** The same press with another batch of writes: what was read of it stands. */
  const replaced = (attempt: SigningAttempt, writes: readonly string[]): SigningAttempt => {
    const now = { ...attempt, writes };
    left.current = new Set([...left.current, ...attempt.writes.filter((id) => !writes.includes(id))]);
    const batch = batchOf(writes);
    const known = outOf(attempt);
    if (known !== null) postOut.current = { ...known, batch, reading: { ...known.reading, batch } };
    if (restExpired.current === batchOf(attempt.writes)) restExpired.current = batch;
    setPart((shown) => (shown?.batch === batchOf(attempt.writes) ? { ...shown, batch } : shown));
    setState((current) => (current.attempt?.node === now.node ? { ...current, attempt: now } : current));
    return now;
  };
  /** The same press beside another holder of it on this device, each act by its newer write. */
  const newest = async (
    attempt: SigningAttempt,
    other: readonly string[],
    stands?: (id: string) => Promise<boolean>,
  ): Promise<SigningAttempt> => {
    const writes = await newestWrites(attempt.writes, other, left.current, stands);
    return batchOf(writes) === batchOf(attempt.writes) ? attempt : replaced(attempt, writes);
  };

  const keep = useCallback(() => {
    if (landed.current || !loaded || offered !== null || !draftIsWorthKeeping(latest.current)) return;
    if (heldByRow(rowStands.current, latest.current)) return;
    void drafts.save(latest.current, account);
  }, [loaded, offered, drafts, account]);

  useEffect(() => {
    if (!loaded || offered !== null || !draftIsWorthKeeping(state)) return;
    const timer = setTimeout(() => {
      if (landed.current || heldByRow(rowStands.current, state)) return;
      void drafts.save(state, account);
    }, 200);
    return () => clearTimeout(timer);
  }, [state, loaded, offered, drafts, account]);

  // Closing the tab, reloading, or switching away. `beforeunload` is not used:
  // it is unreliable on mobile, where a tab is far more often discarded than
  // closed. `visibilitychange` to hidden is the transition browsers do
  // guarantee, and `pagehide` covers the bfcache path.
  // (https://developer.mozilla.org/en-US/docs/Web/API/Page_Visibility_API)
  useEffect(() => {
    const onHide = () => {
      if (document.visibilityState === "hidden") keep();
    };
    document.addEventListener("visibilitychange", onHide);
    window.addEventListener("pagehide", keep);
    return () => {
      document.removeEventListener("visibilitychange", onHide);
      window.removeEventListener("pagehide", keep);
    };
  }, [keep]);

  // A FREEZE TAKES THE COMPOSER AWAY UNDER THE WRITER'S HANDS: the frozen
  // screen stands in the shell's place (`app/account-frozen-gate.tsx`), and no
  // press led there to write the draft first. What the 200ms window still
  // held is written as the composer goes.
  useEffect(
    () => () => {
      if (readAccountFreeze(account) !== null) keep();
    },
    [account, keep],
  );

  // ---- the uploads ---------------------------------------------------------

  const ratio = shapeRatio(state);
  // The crop is fixed once the reader leaves the crop screen, so that is when
  // the bytes can be encoded — earlier and every nudge would invalidate an
  // upload in flight.
  const uploading = state.step === "details" || state.step === "seal";

  useEffect(() => {
    if (!uploading) return;

    // NO BYTES GO UP FOR A READER NOBODY KNOWS (`ask-reader.ts`): asked first
    // where the account's read never answered. An applicant's composer goes with
    // the answer (`compose-route.tsx`), so nothing is said of the upload here.
    const goesUp = (ours: () => boolean, start: () => void, unanswered: () => void) => {
      if (knownReader(account) === "member") {
        start();
        return;
      }
      void askReader(account, ownGuard.run).then((reader) => {
        if (opened.current === null || !ours()) return;
        if (reader === "member") start();
        else if (reader === "unanswered") unanswered();
      });
    };

    // A VIDEO IS ONE SEQUENCE, NOT TWO RACES. The cover must exist as an asset
    // before the video can name it, so the pair goes through a single runner
    // and neither is started independently.
    //
    // A MISSING COVER IS NOT A REASON TO WAIT. The face has been optional since
    // the cover pick stopped being a wall, so `null` is a settled answer rather
    // than a not-yet — and three ordinary routes reach it: the author skipped
    // the screen, the capture found no frames to offer, or they stepped off
    // before the capture resolved. Waiting on it stranded the clip at
    // "waiting", with nothing on screen to say so, for as long as they looked.
    if (video !== undefined) {
      if (video.upload.kind !== "waiting" || started.current.has(video.id)) {
        return;
      }

      // THE STORED FRAME, NOT A CHOICE (the feed-video rulings, 2026-09-23,
      // sharpened 2026-09-24; `ComposeDetailsVideo.jsx`'s docblock). Nothing
      // was picked, so before this clip goes up faceless the silent
      // extraction gets one chance to hand back the clip's own frame 0 —
      // through the same cover leg a chosen face would ride. This only
      // decides once: `autoCover` staying null is what lets the branch below
      // tell "never tried" from "tried and failed".
      if (cover === null && state.autoCover === null) {
        // Waiting for the silent extraction to settle rather than for a
        // cover to exist — the same distinction `capturing` draws for the
        // tray. Deciding early would read "not back yet" as "never coming"
        // and ship the clip faceless on a capture that was about to hand
        // back a perfectly good frame.
        if (silentCovering) return;
        const frame = forSilentCover?.frame ?? undefined;
        if (frame !== undefined) {
          // THE RULE IS DISABLED DELIBERATELY, as `previews.ts` already does:
          // the capture is an external system, and its settled frame set is
          // exactly what this reads — there is no render-time or event-handler
          // moment that could make this decision instead.
          // eslint-disable-next-line react-hooks/set-state-in-effect
          dispatch({
            type: "autoCover",
            cover: { id: newComposeId(), file: frame, frame: 0, upload: { kind: "waiting" } },
          });
          return;
        }
        // No frames came back at all: falls through and uploads faceless,
        // exactly as an author-skipped cover always has.
      }

      const effective = effectiveCover(cover, state.autoCover);
      runCount.current += 1;
      const run = runCount.current;
      started.current.set(video.id, run);
      if (effective !== null) started.current.set(effective.id, run);
      const ours = () => started.current.get(video.id) === run;
      const onVideo: UploadStep = (upload) => {
        if (ours()) dispatch({ type: "upload", id: video.id, upload });
      };
      // A CHOSEN COVER'S PROGRESS IS THE ONLY ONE EVER DRAWN. The auto-cover
      // has no screen of its own, so its steps land on `autoCoverUpload`
      // where only the gate and `attachmentClaims` read them — never on
      // `coverUpload`, which is what the (nonexistent) cover UI would watch.
      const onCover: UploadStep = (upload) => {
        if (ours()) dispatch({ type: cover !== null ? "coverUpload" : "autoCoverUpload", upload });
      };
      goesUp(
        ours,
        () => void runVideoUpload(client, ownGuard, video, effective, onVideo, onCover, POST_SCALE),
        // The face stays as it was: nothing of it was tried, and a silent still
        // marked failed is one the clip goes up without (`effectiveCover`).
        () => onVideo(UPLOAD_UNREACHED),
      );
      return;
    }

    for (const asset of state.assets) {
      if (asset.upload.kind !== "waiting" || started.current.has(asset.id)) continue;
      runCount.current += 1;
      const run = runCount.current;
      started.current.set(asset.id, run);
      const ours = () => started.current.get(asset.id) === run;
      const onStep: UploadStep = (upload) => {
        if (ours()) dispatch({ type: "upload", id: asset.id, upload });
      };
      goesUp(
        ours,
        () => void runUpload(client, ownGuard, asset, ratio, onStep),
        () => onStep(UPLOAD_UNREACHED),
      );
    }
  }, [
    uploading,
    state.assets,
    state.autoCover,
    video,
    cover,
    silentCovering,
    forSilentCover,
    ratio,
    client,
    ownGuard,
    account,
    askReader,
    dispatch,
  ]);

  // ---- the already-published marker ---------------------------------------

  // WHICH OF THE STAGE'S MEDIA THE SERVER KNOWS (ComposeDetailsReused.md):
  // only a landed upload has an id; the server resolves it to the asset it
  // became and matches the author's published posts. The signature is what
  // the lookup is keyed by, so a result for media the stage no longer holds
  // is simply not read.
  const mediaIds: string[] =
    state.mode === "media"
      ? state.assets.flatMap((asset) => (asset.upload.kind === "done" ? [asset.upload.mediaId] : []))
      : [];
  const mediaSignature = mediaIds.join(",");
  const [publishedFor, setPublishedFor] = useState<{
    signature: string;
    match: PublishedMatch | null;
  } | null>(null);
  useEffect(() => {
    if (mediaSignature === "") return;
    let cancelled = false;
    void ownGuard.run(() => findPublishedMatch(client, mediaSignature.split(","))).then((outcome) => {
      // A failed read draws the stage at rest: the marker never blocks, and
      // its absence costs nothing but the hint.
      if (!cancelled && outcome.kind === "success") {
        setPublishedFor({ signature: mediaSignature, match: outcome.value });
      }
    });
    return () => {
      cancelled = true;
    };
  }, [mediaSignature, client, ownGuard]);
  const publishedMatch =
    publishedFor !== null && publishedFor.signature === mediaSignature ? publishedFor.match : null;

  const retry = (id: string) => {
    started.current.delete(id);
    // The video's retry takes its cover with it: the two go up as one sequence,
    // and a cover left "failed" would hold the seal shut behind a video that
    // just succeeded.
    if (video !== undefined && id === video.id && cover !== null) {
      started.current.delete(cover.id);
      dispatch({ type: "coverUpload", upload: { kind: "waiting" } });
    }
    dispatch({ type: "upload", id, upload: { kind: "waiting" } });
  };

  // THIS STAGE NEVER STANDS ON AN EMPTY BODY (jakob's ruling, 2026-09-23;
  // design commit 27aaa1cb, `ComposeDetails.jsx`/`ComposePicked.jsx`
  // docblocks). Removing an asset that empties the draft — the video's own
  // ×, or the last picture in the Show-all manager — gives the pick step
  // back rather than leaving Details standing on nothing. The staged title,
  // description, tags and references stay in the draft, waiting for a body.
  const removeAsset = (id: string) => {
    const emptying = state.assets.length === 1;
    dispatch({ type: "unpick", id });
    if (emptying) dispatch({ type: "goto", step: "pick" });
  };

  // Re-cropping invalidates the bytes that were uploaded from the old framing,
  // so everything starts again. The orphaned assets are the server's to sweep —
  // they are attached to nothing (D5).
  //
  // This hangs off the step change rather than off a button: the picked row
  // carries no "Crop" shortcut any more (jakob 2026-08-31, "none"), so Back is
  // the only way to the crop step and it is where the invalidation belongs.
  const invalidateUploads = () => {
    started.current.clear();
    setState((current) => ({
      ...current,
      assets: current.assets.map((asset) => ({ ...asset, upload: { kind: "waiting" } })),
      // The cover goes back with them: stepping off details on a video post
      // lands on the cover screen, and the face is what may be about to change.
      cover:
        current.cover === null ? null : { ...current.cover, upload: { kind: "waiting" as const } },
      // The silent one resets the same way, so a re-tried clip re-tries its
      // stored frame too rather than standing on a stale done or failed.
      autoCover:
        current.autoCover === null
          ? null
          : { ...current.autoCover, upload: { kind: "waiting" as const } },
    }));
  };

  // ---- signing -------------------------------------------------------------

  /**
   * A taken post's page opens. Under another account, or none, or in a tab no
   * longer the presser's, nothing moves and nothing is said, and it opens once
   * its own is back in the composer's page (SignOutConfirm.md:41).
   */
  const openTaken = (press: OwnPress, node: string) => {
    if (press.ownTab()) router.push(publishedHref(node));
    else if (press.by !== null) elsewhere.keep(press.by, node);
  };

  // Signs nothing: the seal reads what it reads of any step without an answer.
  const unsigned = () => {
    setBusy(false);
    setFault({ kind: "offline" });
  };

  const submit = async () => {
    if (keyOnDevice !== true) {
      // A held press ends here too, or the header stays locked behind it. With
      // the key read still out, `awaitingKey` holds the seal until it answers.
      pressWaits.current = keyOnDevice === null;
      setHeld(false);
      setAwaitingKey(keyOnDevice === null);
      return;
    }
    pressWaits.current = false;
    setBusy(true);
    setHeld(false);
    setFault(null);
    setTagErrors({});
    setReferenceErrors({});

    // ONE PRESS, THE COMPOSER'S OWN ACCOUNT'S, from here to its last word
    // (SignOutConfirm.md:41, :79). Every request goes out through it, never
    // sent again as another account; the hold also knows an account that went
    // away and came back, which the press alone cannot.
    const own = pressAs(tokens, guard, account);
    const hold = holdAccount();
    const unmoved = () => own.mine() && hold.still();
    // A composer that is gone cannot ask whose the tab is now, so any change of
    // the account since the press counts as the tab's.
    const press: OwnPress = {
      ...own,
      ownTab: () => (opened.current === null ? unmoved() : opened.current.owner === own.by && own.mine()),
    };
    // `state` is this press's render and never shows an attempt begun since.
    const begun: Begun = { attempt: state.attempt };
    try {
      await signAs(press, unmoved, begun);
    } catch (cause) {
      // A step threw on this device (the key store refusing a write, say). An
      // attempt already begun is still in the state, so Retry asks it again.
      reportFault("post: signing", cause);
      const { attempt } = begun;
      const results = attempt === null ? null : await takenAnyway(press, attempt, unmoved);
      if (attempt !== null && results !== null) await finish(press, attempt, results);
      else unsigned();
    } finally {
      hold.release();
    }
  };

  /**
   * What a signing that THREW comes to where every write of it is out: the
   * signer clears its material after the server took the approval, and that
   * clearing can throw too. Null wherever that is not known, and where the
   * words changed since: the attempt is then not what stands here. It only
   * reads, so nothing here can make a second post.
   */
  const takenAnyway = async (
    press: ActPress,
    attempt: SigningAttempt,
    unmoved: () => boolean,
  ): Promise<readonly WriteResult[] | null> => {
    if (attempt.writes.length === 0 || attempt.intent !== intentOf(postRequestOf(state))) return null;
    const results: WriteResult[] = [];
    try {
      for (const id of attempt.writes) {
        if (!unmoved()) return null;
        const read = await press.run(() => fetchStagedWrite(client, id, account ?? undefined));
        const at = read.kind === "success" ? read.value?.state : undefined;
        if (at !== "RELAYING" && at !== "LANDED") return null;
        results.push({ kind: "done", id, state: at });
      }
    } catch {
      return null;
    }
    return unmoved() ? results : null;
  };

  /**
   * The press's writes with what expired of its rest replaced, kept in the
   * draft; nothing is signed here (`rest-afresh.ts`).
   */
  const signableAfresh = async (press: ActPress, attempt: SigningAttempt, unmoved: () => boolean): Promise<RestAfresh> => {
    if (account === null || signer.signAgain === undefined || outOf(attempt)?.expired !== false) return { kind: "asIs" };
    return postRestAfresh(
      {
        read: (id) => press.run(() => fetchStagedWrite(client, id, account)),
        staged: (backTo) => press.run(() => fetchViewerStagedWritesBackTo(client, backTo, account)),
        tag: (target, { name, relevance, confidence }) =>
          press.run(() => prepareTag(client, { target, name, relevance, confidence })),
        cite: (artifact, { targetId: target, relevance, support }) =>
          press.run(() => prepareReference(client, { artifact, target, relevance, support })),
        // A save for an account that is not the active one writes nothing and
        // says nothing, so the account is asked again after it.
        keep: (writes) =>
          drafts.save({ ...state, attempt: { ...attempt, writes } }, account).then(unmoved, () => false),
        held: async () => (await drafts.load(account))?.attempt ?? null,
        rowStands: async () => (await pressRowOf(account, attempt.writes)) !== null,
      },
      attempt,
      state,
    );
  };

  /**
   * `unmoved`: the press's account is the active one, and was all along.
   * `begun` is kept on the attempt this press has under way.
   */
  const signAs = async (press: OwnPress, unmoved: () => boolean, begun: Begun) => {
    // A row's seal signs its row's writes and nothing else.
    if (rest !== undefined && state.attempt === null) {
      await rest.over();
      setBusy(false);
      return;
    }
    // A ROW HOLDS THIS PRESS: the seal signs the row's own writes, as the row's
    // Retry would, and never leads to the page (DidntSign.md:43;
    // SigningAfterClose.md:27). Two asking at once name the same writes, and
    // the server takes each approval once.
    let byRow = false;
    let pressed = state.attempt;
    if (rest === undefined && pressed !== null && account !== null) {
      const stood = rowStands.current === batchOf(pressed.writes);
      let row = await postRestRowOf(account, pressed.writes);
      // One of two tabs signed a part of it afresh: each act goes on as its
      // newer write, which the row names from here on.
      if (row?.retry.kind === "staged" && batchOf(row.retry.writeIds) !== batchOf(pressed.writes)) {
        pressed = await newest(pressed, row.retry.writeIds, async (id) => {
          const read = await press.run(() => fetchStagedWrite(client, id, account));
          return read.kind === "success" && read.value !== null && read.value.state !== "EXPIRED";
        });
        begun.attempt = pressed;
        if (!unmoved()) return unsigned();
        if (batchOf(pressed.writes) !== batchOf(row.retry.writeIds)) {
          const patch = postRestOn(row, pressed.writes);
          if (patch !== null) await updateDidntSignRow(account, row.id, patch);
          // A row that left meanwhile took nothing, and holds nothing.
          row = await postRestRowOf(account, pressed.writes);
          if (!unmoved()) return unsigned();
        }
      }
      const attempt = pressed;
      const batch = batchOf(attempt.writes);
      byRow = stood || row !== null;
      if (byRow) rowStands.current = batch;
      // A row is written only once its post is out, and it keeps what was read
      // of that press: this seal knows no less than it does (SealFaultBug.md:67).
      const kept = row === null || outOf(attempt) !== null ? null : readPostRest(row);
      if (row !== null && kept !== null) {
        postOut.current = {
          batch,
          reading: {
            batch,
            intent: attempt.intent,
            landed: kept.landed,
            unheard: row.state === "noWordBack",
            refusals: kept.refusals,
          },
          expired: false,
        };
      }
      if (byRow && !heldByRow(batch, { ...state, attempt })) {
        // Words changed since: that press is the row's, and the page shows it.
        landed.current = true;
        await putAside(state, attempt, press.mine);
        setBusy(false);
        if (press.mine()) router.push(DIDNT_SIGN_ROUTE);
        return;
      }
    }
    const pressedAt = pressMoment();
    // The cited nodes' L1 ids, read before anything is staged: the batch
    // is checked against them before its first pre-signature (intent.ts).
    const graphIds = await press.run(() =>
      fetchGraphIds(
        client,
        state.references.map((reference) => reference.targetId),
      ),
    );
    if (graphIds.kind !== "success") {
      // A cited post or comment nothing answers for never landed: its row says
      // so before anything is staged (ComposeSeal.md:19; NetworkError.md:57).
      const dead = unlandedCitation(graphIds, state.references);
      if (dead !== null && press.mine()) await rest?.dead(dead);
      setBusy(false);
      setFault(dead === null ? sealFaultOfOutcome(graphIds) : { kind: "row", targetId: dead });
      return;
    }

    // One request, read twice: once by the API layer and once by the payload
    // expectation, so the device checks the envelope against exactly what it
    // asked for (payload-expectation.ts).
    const sent = postRequestOf(state);
    const intent = intentOf(sent);
    const expectedFor = (node: string): Expectation =>
      postExpectation(state, contentExpectation(node, sent, "post", wizardLedger(state)), graphIds.value);

    // RETRY ASKS THE SAME SIGNING AGAIN (SigningAfterClose.md:27). A press
    // that follows a signing which did not answer continues that signing; a
    // second prepare would stage a second post beside it (same-signing.ts).
    // The FIRST press's facts stand for its batch: rebuilt later they can be the
    // very ones the device refuses it for (`askAgain`), and the row's Retry
    // holds the batch to these.
    const noteAsked = (node: string) => {
      if (asked.current?.node !== node) asked.current = { node, expectation: expectedFor(node), pressedAt };
    };
    let draft = state;
    if (pressed !== null) {
      let attempt = pressed;
      // What the batch was ordered by stands while the form says something else:
      // the row of this press is held to it (`signAgain`).
      if (intent === attempt.intent) noteAsked(attempt.node);
      // An unchanged gesture is signed again in there, so it is asked before.
      if (!unmoved()) return unsigned();
      // THE REST FOUND EXPIRED IS SIGNED AFRESH BY THE RETRY UNDER ITS LINE
      // (NetworkError.md:89), and no seal of a row does it: what expired there
      // turns into its own cards (DidntSign.md:31).
      if (rest === undefined && !byRow && intent === attempt.intent && restExpired.current === batchOf(attempt.writes)) {
        const afresh = await signableAfresh(press, attempt, unmoved);
        if (!unmoved()) return unsigned();
        if (afresh.kind === "unsaved") {
          // Nothing is signed that the draft does not name.
          setBusy(false);
          setFault(EXPIRED_FAULT);
          return;
        }
        if (afresh.kind !== "asIs" && batchOf(afresh.writes) !== batchOf(attempt.writes)) {
          attempt = replaced(attempt, afresh.writes);
          begun.attempt = attempt;
          if (asked.current !== null) asked.current = { ...asked.current, pressedAt };
        }
        if (afresh.kind === "stopped") {
          const { outcome } = afresh;
          const said =
            outcome.kind === "refused" ? sealFaultOfPrepare(outcome.errors, state.references) : sealFaultOfOutcome(outcome);
          setBusy(false);
          // The post is out, so nothing is said of what was signed (SealFaultBug.md:61).
          setFault(said.kind === "bug" ? { kind: "bug", partOut: true } : said);
          return;
        }
      }
      const known = outOf(attempt);
      const answer = await askRest(
        {
          signer,
          read: (id) => press.run(() => fetchStagedWrite(client, id, account ?? undefined)),
          retire: async (id) => {
            if (unmoved()) await store.clearHandshake(id);
          },
        },
        attempt,
        intent,
        expectedFor(attempt.node),
        rest === undefined && (byRow || known !== null),
        byRow,
      );
      if (answer.kind === "unread") {
        setBusy(false);
        setFault(sealFaultOfOutcome(answer.outcome));
        return;
      }
      if (answer.kind === "stands") {
        if (!unmoved()) return unsigned();
        // What was read as out stays so, unless the post itself is found expired.
        if (isExpired(answer.results[0])) noteExpired(attempt);
        const stood = outOf(attempt);
        setPart(stood === null || stood.expired ? null : stood.reading);
        setBusy(false);
        const said = sealFaultOfPost(answer.results, state.references);
        // The post is out, so nothing is said of what was signed (SealFaultBug.md:61, :75).
        setFault(said.kind === "bug" ? { kind: "bug", partOut: true } : said);
        return;
      }
      if (answer.kind === "landing") {
        // The FIRST content was approved and is landing, while the reader has
        // changed the post since. INTERIM (no drawn state covers this moment;
        // it is with design): the first post opens exactly as a success
        // does, and the changed words stay the working draft, with no signing
        // of their own — never sealed, never cleared, never signed on top.
        setBusy(false);
        const kept = { ...state, attempt: null };
        setState(kept);
        await drafts.save(kept, account).catch(() => {});
        openTaken(press, attempt.node);
        return;
      }
      if (answer.kind === "signed") {
        await finish(press, attempt, answer.results);
        return;
      }
      if (answer.kind === "readBack") {
        // The same words, refused by this device while the server holds a part
        // of them as taken (NetworkError.md:81). They are what is landing and no
        // draft of a second post: the seal reads what is left, and the page
        // opens only where nothing is. The page keeps the seal while it loads,
        // so a press meanwhile is refused, and one after it asks the same again.
        await finish(press, attempt, answer.results, (by, node) => startLeaving(() => openTaken(by, node)));
        return;
      }
      // A signing given up on another account's answer may still land: the
      // attempt is kept, and Retry asks it again.
      if (!unmoved()) return unsigned();
      // Retired: nothing of it can land.
      draft = { ...state, attempt: null };
      begun.attempt = null;
      // A PRESS ON THE REST SIGNS THE REST OR NOTHING. A batch prepared here
      // would be a second post under a button that said `Sign 2 things`.
      if (rest !== undefined) {
        // Words changed since are the reader's own draft, as they are where the
        // post is still landing.
        if (attempt.intent !== intent) await drafts.save(draft, account).catch(() => {});
        await rest.over();
        setBusy(false);
        return;
      }
      setPart(null);
      setState((current) => ({ ...current, attempt: null }));
      if (landedPart !== null || byRow) {
        // The whole press is over, and the seal says so (NetworkError.md:89).
        // This press signs nothing more: only a new one makes a new post. The
        // words are the reader's draft again, and are kept as any draft is.
        landed.current = false;
        const kept = await drafts.save(draft, account).then(
          () => true,
          () => false,
        );
        if (byRow && kept) await oneHolder(press, attempt);
        setBusy(false);
        setFault(EXPIRED_FAULT);
        return;
      }
      // Pressed on the plain seal: the fresh prepare below may run.
    }

    // WHO READS IS KNOWN BEFORE THE POST IS STAGED (`ask-reader.ts`): the
    // composer can stand open on an account whose read never answered.
    if (knownReader(press.by) !== "member") {
      const reader = await askReader(press.by, press.run);
      if (!unmoved() || reader === "unanswered") return unsigned();
      if (reader === "applicant") {
        // The composer's address answers them as it does any applicant
        // (`compose-route.tsx`), and what was written stays their draft.
        setBusy(false);
        keep();
        return;
      }
    }
    const prepared = await press.run(() => preparePost(client, sent));

    if (prepared.kind === "failed") {
      setBusy(false);
      setFault(sealFaultOfOutcome(prepared));
      return;
    }
    if (prepared.kind === "refused") {
      // A refusal at prepare stages nothing, and the seal says it where it
      // stands — on the refused citation's row, or in the commit's place —
      // never by walking the reader back a stage (SealFaultRow.md).
      const dead = await askUnlandedCitation(
        (ids) => press.run(() => fetchGraphIds(client, ids)),
        refusedTargets(prepared.errors, state.references),
      );
      setBusy(false);
      setFault(dead === null ? sealFaultOfPrepare(prepared.errors, state.references) : { kind: "row", targetId: dead });
      return;
    }

    const node = prepared.value.node;
    const attempt: SigningAttempt = {
      node,
      writes: prepared.value.writes.map((write) => write.id),
      intent,
    };
    // The attempt rides the draft BEFORE anything is signed, so a reload in
    // the middle of the signing still asks this one again.
    draft = { ...draft, attempt };
    begun.attempt = attempt;
    noteAsked(node);
    setState((current) => ({ ...current, attempt }));
    // Awaited, so the save has settled before the first pre-signature; a save
    // that fails does not hold the signing back.
    await drafts.save(draft, account).catch(() => {});
    // In the same run as the signing: the signer takes the key of whoever is
    // active, and one account's words are never signed with another's.
    if (!unmoved()) return unsigned();
    await finish(press, attempt, await signer.sign(prepared.value.writes, expectedFor(node)));
  };

  /**
   * The post is taken: its draft is sealed out of the composer and the post's
   * own page opens. `landed` says the whole batch has already landed, so no
   * fate is left open and no copy is needed.
   */
  const taken = async (
    press: OwnPress,
    node: string,
    writes: readonly string[],
    landedAlready: boolean,
    open: typeof openTaken,
  ) => {
    // The draft has become a post, so it stops being a draft. The latch goes
    // up BEFORE the clear, so a save the reader's last keystroke armed cannot
    // slip in behind it.
    landed.current = true;
    // UNDER ANOTHER ACCOUNT NOTHING IS SEALED OR CLEARED (SignOutConfirm.md:41):
    // both reach the draft of whoever is signed in. The author's stays in their
    // own place, carrying its attempt, so a press there asks this signing again.
    if (!press.still()) {
      drafts.abandonPendingSaves();
      open(press, node);
      return;
    }
    // TAKEN IS NOT LANDED (FC-G5). A write still relaying can be collected
    // unlanded epochs from now, and the expiry notice promises the draft is
    // kept then (ComposeExpired.md:3). So the composed state is SEALED — out
    // of the composer, never offered while the write is alive — and the
    // same transaction drops the working draft, so there is no instant at
    // which neither holds the post. A batch that has already landed has no
    // fate left open and needs no copy.
    if (!landedAlready) {
      try {
        await seals.seal({ ...state, attempt: null }, { node, writes });
      } catch {
        // The seal did not take, so the working draft was not dropped
        // either (one transaction). It is written current and LEFT: a draft
        // offered while its post settles is the lesser fault next to one
        // the expiry would find gone.
        await drafts.save({ ...state, attempt: null }, account).catch(() => {});
        open(press, node);
        return;
      }
    }
    // Still cleared here, after the seal: `clear` is what retires a save
    // already reading blobs when the post was signed (draft-store.ts). Asked
    // again: the seal was awaited. A clear that fails takes nothing back: the
    // post is out, and its page opens.
    if (press.still()) await drafts.clear(account).catch(() => {});
    // ComposeLanded is the POST'S OWN PAGE carrying a confirmation, not the
    // feed carrying a card: what an author wants after publishing is to see
    // the thing they published, and the board draws exactly that. Never over
    // another account's page.
    open(press, node);
  };

  /**
   * What a press was answered, to the row that holds it: gone once everything is
   * taken (DidntSign.md:37), else what it says and keeps. A row that left
   * meanwhile stays gone, and one this cannot reach is the feed's sweep's (:31).
   */
  const toItsRow = (writes: readonly string[], results: readonly WriteResult[], whole: boolean, unheard: boolean) =>
    bestEffort("post: telling a press's row", async () => {
      const row = account === null ? null : await postRestRowOf(account, writes);
      if (account === null || row === null) return;
      if (whole) return removeDidntSignRow(account, row.id);
      // Another tab put newer writes in it meanwhile: this answer is not theirs.
      if (row.retry.kind === "staged" && batchOf(row.retry.writeIds) !== batchOf(writes)) return;
      const patch = postRestHeard(row, results, unheard);
      if (patch !== null) await updateDidntSignRow(account, row.id, patch);
    });

  /**
   * A press found expired whole, its words the working draft again: the row it
   * stood as turns into its card, behind the reader as Close does it, and the
   * copy put aside for the same words goes, or both would come back as a second
   * draft of them. A copy of OTHER words is no copy of these, and waits.
   */
  const oneHolder = (press: ActPress, attempt: SigningAttempt) =>
    bestEffort("post: leaving one holder of an expired press", async () => {
      if (account === null || !press.mine()) return;
      const row = await postRestRowOf(account, attempt.writes);
      if (row !== null) void settleRow(press, account, row.id);
      const copy = (await seals.list()).find(({ writes }) => writes[0] === attempt.writes[0]);
      if (copy === undefined || intentOf(postRequestOf(copy.state)) !== attempt.intent || !press.mine()) return;
      // Settled as a landed copy is: dropped, and not handed back.
      await seals.settle(async (id) => (copy.writes.includes(id) ? "landed" : "unknown"));
    });

  const finish = async (
    press: OwnPress,
    attempt: SigningAttempt,
    results: readonly WriteResult[],
    open: typeof openTaken = openTaken,
  ) => {
    if (rest !== undefined && restOver(results)) {
      await rest.over();
      setBusy(false);
      return;
    }
    // What the seal shows of this batch, else what was last read of it while its
    // post was out: an answer that names no expiry takes nothing of that back.
    const known = outOf(attempt);
    const shown = part !== null && part.batch === batchOf(attempt.writes) ? part : null;
    const before = shown ?? (known === null || known.expired ? null : known.reading);
    const unheard = restUnheard(results, before);
    const whole = results.every((result) => result.kind === "done");
    const byRow = rest === undefined && heldByRow(rowStands.current, { ...state, attempt });
    // Written before the seal answers a press again: two answers never cross.
    if (!whole && press.mine()) await rest?.heard(results, unheard);
    if (byRow && press.mine()) await toItsRow(attempt.writes, results, whole, unheard);
    setBusy(false);

    if (whole) {
      await taken(
        press,
        attempt.node,
        attempt.writes,
        results.every((result) => result.kind === "done" && result.state === "LANDED"),
        open,
      );
      return;
    }

    // The batch lands together or not at all, so one unlanded write means the
    // post did not land — and nothing was spent. The draft is kept exactly
    // because this screen promises it is.
    // EXPIRED IS THE WHOLE BATCH'S ANSWER, never one write's: while another
    // write is undecided it may still land on its own, so the attempt is kept
    // and the seal shows the fault line with Retry (same-signing.ts).
    if (expiredWhole(results)) {
      // An expired batch is no signing to ask again: the kept draft carries none.
      await drafts.save({ ...state, attempt: null }, account).catch(() => {});
      setState((current) => ({ ...current, attempt: null }));
      // The card stands in the account's did-not-land cards, arriving now so
      // the cards stand newest first (ComposeExpired.md:3, :19), sealed with
      // the rows at a keep-locked sign-out (:23); the feed draws it.
      if (account !== null) await raiseExpiredCard(account, "post", Date.now()).catch(() => {});
      if (press.mine()) router.push("/feed");
      return;
    }
    // The draft keeps the attempt, so the Retry below asks THIS signing again;
    // where a row holds the press, the row does.
    if (!byRow) await drafts.save({ ...state, attempt }, account).catch(() => {});
    const landedNow = partStandingOf(results, state.tags.length, state.references.length, before?.landed ?? null);
    const reading =
      landedNow === null
        ? null
        : {
            batch: batchOf(attempt.writes),
            intent: attempt.intent,
            landed: landedNow,
            unheard,
            refusals: refusalsAfter(before?.refusals ?? [], results, state.references).refusals,
          };
    const answered = sealFaultOfPost(results, state.references, reading !== null && unheard);
    // A seal opened from a row signs nothing afresh, and says what it said.
    const said = rest === undefined && reading !== null ? sealFaultOverExpiry(results, answered) : answered;
    restExpired.current = rest === undefined && said === EXPIRED_FAULT ? batchOf(attempt.writes) : null;
    // The post was out, so nothing is said of what was signed (SealFaultBug.md:61, :75).
    setFault(said.kind === "bug" && known !== null ? { kind: "bug", partOut: true } : said);
    if (isExpired(results[0])) noteExpired(attempt);
    else if (reading !== null) postOut.current = { batch: reading.batch, reading, expired: false };
    setPart(reading);
  };

  // ---- rendering -----------------------------------------------------------

  const gate = advanceGate(state);

  // The arrow: ONE STAGE BACK, never out of the flow (jakob, round 4). From the
  // first stage there is no stage to step to, so that one lands on the feed.
  const leave = () => {
    // A post taken meanwhile opens in place of the stage, as the reply's does.
    if (elsewhere.give()) return;
    const previous = state.step;
    // A going stage back clears a refusal reading: the seal shows its plain
    // commit again until the next press (SealSigning.md).
    setFault(null);
    setPart(null);
    restExpired.current = null;
    // Leaving keeps the draft — written here rather than left to the coalescing
    // timer, which the navigation would otherwise outrun.
    keep();
    // Stepping back off Details lands on Crop in a media post, and whatever was
    // uploaded came from the framing the author is about to change.
    if (previous === "details" && state.mode === "media") invalidateUploads();
    dispatch({ type: "back" });
    if (previous === "pick") router.push(exitHref);
  };

  // A picker belongs to the details stage that opened it; a stage change (a
  // draft adopted, a body emptied) leaves it unshown rather than standing it
  // over a stage it was never opened on.
  const pickerOpen = picker !== null && state.step === "details";

  // The browser's Back is the same arrow (design/readme.md: "the platform
  // back gesture does the same"). Each stage past the pick rides its own
  // history entry, so a Back press never reaches the page behind the wizard
  // until the pick — the arrival entry — is where it stands, and from there
  // the browser leaves exactly as it always did.
  useStageHistory({
    surface: "compose",
    // A picker rides an entry above its stage, so the browser's Back closes it
    // the way its own arrow does.
    level: stepIndex(state) + (pickerOpen ? 1 : 0),
    onBack: () => {
      // The browser's Back is not refused under a waiting press as the arrow is:
      // it lets the press go, and the uploads go on (ComposeSealUploading.md).
      letGo();
      if (pickerOpen) setPicker(null);
      else leave();
    },
    onForward: () => dispatch({ type: "advance" }),
  });

  // The X: OUT OF THE FLOW from any stage, draft kept, NO confirmation —
  // nothing is lost, and the draft prompt is the return surface. Without it an
  // author five stages deep was stuck backing out tap by tap.
  const leaveFlow = () => {
    if (elsewhere.give()) return;
    keep();
    router.push(exitHref);
  };

  /** What of this very post landed, as the seal draws it. */
  const landedPart =
    state.step === "seal" &&
    part !== null &&
    state.attempt !== null &&
    part.batch === batchOf(state.attempt.writes) &&
    part.intent === intentOf(postRequestOf(state))
      ? part.landed
      : null;

  /**
   * The draft of a press its row holds goes. The post is taken and not yet
   * landed, so its own content is held for its own expiry (ComposeExpired.md:3),
   * by its own write alone: the rest is the row's. Where the copy does not take,
   * the words stay in the draft, which is not offered while the row stands
   * (`unlessARowsPress`).
   */
  const putAside = async (draft: WizardState, attempt: SigningAttempt, mine: () => boolean) => {
    try {
      // Both reach the draft of whoever is signed in, so each asks first.
      if (!mine()) return;
      await seals.seal({ ...draft, attempt: null }, { node: attempt.node, writes: attempt.writes.slice(0, 1) });
      if (mine()) await drafts.clear(account);
    } catch (cause) {
      reportFault("post: putting a part-landed draft aside", cause);
    }
  };

  /**
   * CLOSE, once the post itself landed (NetworkError.md:83; SealFaultBug.md:69):
   * the rest stands as one row on `Didn't sign`, and no dialog asks. THE ROW IS
   * WRITTEN BEFORE THE DRAFT GOES: where it cannot be, the draft stays with its
   * signing, so a press there asks this same one again and nothing is lost. ONCE
   * WRITTEN, THE ROW IS THE PRESS'S ONE HOLDER, whatever fails after it.
   *
   * A ROW IS FOR WHAT IS LEFT TO SIGN, and another tab's row of this very press
   * may have been signed or have expired meanwhile, which this seal cannot
   * know: the server is asked once the row stands (`settleRow`), behind the
   * reader, so Close waits for no answer and the rest is never without a row.
   */
  const closing = useRef(false);
  // Pending while the page a Close, or a landing under a row, leaves for has
  // not taken over yet.
  const [leaving, startLeaving] = useTransition();
  /**
   * The feed's sweep (DidntSign.md:31), of the one row Close wrote: it goes
   * where nothing of it is left, what expired as its cards. A read with no
   * answer leaves it standing, and it needs this page no longer.
   */
  const settleRow = async (own: ActPress, owner: string, id: string) => {
    try {
      const expired = await sweepDidntSignRows(
        owner,
        async (write) => writeFateOf(await own.run(() => fetchStagedWrite(client, write, owner))),
        pressMoment(),
        undefined,
        id,
      );
      keepExpiredCards(owner, expired);
    } catch (cause) {
      reportFault("post: settling the row of a press", cause);
    }
  };
  /**
   * The press as this device knows it: what another tab signed afresh stands in
   * the draft, or, once it is taken, in the copy put aside for it. The server is
   * not asked, and what does not answer says nothing.
   */
  const newestHere = async (attempt: SigningAttempt): Promise<SigningAttempt> => {
    const draft = (await drafts.load(account).catch(() => null))?.attempt ?? null;
    const copies = await seals.list().catch(() => []);
    const copy = copies.find(({ writes }) => writes.length === attempt.writes.length && writes[0] === attempt.writes[0]);
    let held = attempt;
    if (samePress(draft, attempt)) held = await newest(held, draft.writes);
    if (copy !== undefined) held = await newest(held, copy.writes);
    return held;
  };
  const closePartLanded = async () => {
    if (closing.current) return;
    const own = pressAs(tokens, guard, account);
    const attempt = state.attempt;
    const press = asked.current;
    // A seal opened from its row leaves that row standing. An account that is
    // not the active one writes nothing here: its draft holds the signing.
    if (
      rest !== undefined ||
      // The row stands already: its account left as it was written, or a press
      // here has told it what it was answered.
      landed.current ||
      heldByRow(rowStands.current, state) ||
      elsewhere.waits ||
      part === null ||
      attempt === null ||
      press?.node !== attempt.node ||
      account === null ||
      !own.mine()
    ) {
      leaveFlow();
      return;
    }
    closing.current = true;
    let held = attempt;
    try {
      held = await newestHere(attempt);
      const standing = await postRestRowOf(account, attempt.writes);
      if (!own.mine()) throw new Error("the account changed before the row was written");
      const inRow = standing?.retry.kind === "staged" ? standing.retry.writeIds : held.writes;
      held = await newest(held, inRow);
      // This tab's own are the old ones: it has nothing to say of the new.
      const older = batchOf(held.writes) !== batchOf(attempt.writes);
      const row = await postRestRow({
        state: { ...state, attempt: held },
        landed: part.landed,
        expectation: press.expectation,
        pressedAt: press.pressedAt,
        unheard: part.unheard,
        fault,
        refusals: part.refusals,
      });
      if (!own.mine()) throw new Error("the account changed before the row was written");
      // ONE ROW FOR ONE PRESS, on the newest writes: a row that stands takes
      // them first, and is then the one this one is written in the place of.
      const patch = standing === null || batchOf(held.writes) === batchOf(inRow) ? null : postRestOn(standing, held.writes);
      if (standing !== null && patch !== null) await updateDidntSignRow(account, standing.id, patch);
      const id = standing !== null && older ? standing.id : await addDidntSignRow(account, row);
      void settleRow(own, account, id);
    } catch (cause) {
      closing.current = false;
      reportFault("post: keeping the rest of a press", cause);
      if (own.mine()) leaveFlow();
      return;
    }
    rowStands.current = batchOf(held.writes);
    landed.current = true;
    await putAside(state, attempt, own.mine);
    if (own.mine()) startLeaving(() => router.push(exitHref));
    // Close answers again where the page did not change: `leaving` holds the
    // seal for as long as the navigation itself is under way.
    closing.current = false;
  };

  // THE BODY FORK ASKS FIRST WHEN THE BODY HOLDS SOMETHING (jakob 2026-10-02,
  // ComposeBodyDiscard.md): a post's body is words or pictures, never both,
  // so switching halves with something in the body discards it — after the
  // ask. An empty body switches silently.
  const switchBody = (mode: "words" | "media") => {
    if (mode === state.mode) return;
    if (mode === "media" && state.words.trim() !== "") setBodyDiscard("words");
    else if (mode === "words" && state.assets.length > 0) setBodyDiscard(isVideoPost(state) ? "video" : "pictures");
    else dispatch({ type: "mode", mode });
  };
  const discardBody = () => {
    if (pressedBody() === null) return;
    // Only the half being left goes: the title, the tags and the citations
    // ride on (`The rest of the draft stays.`).
    if (bodyDiscard === "words") {
      dispatch({ type: "words", words: "" });
      dispatch({ type: "mode", mode: "media" });
    } else {
      for (const asset of state.assets) dispatch({ type: "unpick", id: asset.id });
      dispatch({ type: "mode", mode: "words" });
    }
    setBodyDiscard(null);
  };
  // TAKING UP A DRAFT, from the offer's Continue or the return from a restore
  // begun at the seal.
  function adopt(draft: WizardState) {
    // A taken-up draft keeps the license it was written under.
    licenseStands.current = true;
    // THE CITATION CROSSES THE RESTORE. The author reached this screen by
    // asking to cite a node (D20), and the draft answers a different question —
    // what they were writing last week. Taking it up must not undo the gesture
    // that opened the wizard, or `Cite in a new post` silently opens an
    // ordinary composer.
    setState((current) => ({
      ...draft,
      references: current.references.some((reference) => reference.targetId === prefill)
        ? [
            ...draft.references.filter((reference) => reference.targetId !== prefill),
            ...current.references.filter((reference) => reference.targetId === prefill),
          ]
        : draft.references,
      // THE STAGED TAG CROSSES THE RESTORE for the citation's reason.
      tags:
        prefillTag === null || prefillTag === "" || draft.tags.some((tag) => tag.name === prefillTag)
          ? draft.tags
          : [...draft.tags, newTagDraft(prefillTag)],
    }));
    setOffered(null);
  }

  // THE SEAL'S RESTORE DOOR (ComposeKeyAbsent.md:13, :17; Restore.md:39): the
  // draft is written first — the coalescing save may still be waiting on its
  // 200ms, and leaving for the restore unmounts this page — then the restore
  // opens carrying this composer's own address, its door's `from`,
  // `reference` and `tag` kept, with `resume=1`, so the reader returns to this
  // seal with the draft whole.
  async function restoreFromSeal() {
    const press = pressAs(tokens, guard, account);
    if (!landed.current && draftIsWorthKeeping(latest.current)) {
      await drafts.save(latest.current, account).catch(() => {});
    }
    if (!press.mine()) return;
    const back = new URLSearchParams(params.toString());
    back.set(RESUME, "1");
    router.push(`${RESTORE_ROUTE}${restoreQuery(`/compose?${back.toString()}`)}`);
  }

  // Only the account whose draft is offered discards it (SignOutConfirm.md:41).
  const discardOffered = () => {
    setAskingDraft(false);
    if (tokens.activeAccountId() !== account) return;
    setOffered(null);
    void drafts.clear(account);
  };

  // WHILE IT SIGNS, THE SEAL HOLDS THE READER (jakob 2026-10-01): past the
  // label swap the header's arrow and X refuse a press and keep their face,
  // because leaving mid-sign would orphan the outcome (SealSigning.md).
  const locked = state.step === "seal" && swapped;
  // A press that still WAITS signs the post as it stands at the release, so
  // from the press itself no step leads back to where it can be changed: the
  // details come back only where the commit was not pressed (ComposeSeal.md:67,
  // :69). The facts' own actions refuse the same way (`SealStep`).
  const waiting = state.step === "seal" && (held || awaitingKey);

  // A HELD PRESS signs the moment the last upload lands, with no second press;
  // an upload that fails drops it and the commit reads its resting label
  // again (ComposeSealUploading.md). Nothing signs before the bytes exist.
  const pendingUploads = uploadsPending(state);
  const failedUploads = uploadsFailed(state);
  // A failure drops the press during render, the state an upload's own
  // outcome leaves behind (React, "adjusting some state when a prop changes").
  if (held && failedUploads > 0) setHeld(false);
  if (awaitingKey && failedUploads > 0) setAwaitingKey(false);
  // Noted as the seal shows it, ahead of anything else that can arrive.
  useLayoutEffect(() => {
    heldForUploads.current = held && pendingUploads > 0;
    if (!held && !awaitingKey) pressWaits.current = false;
  }, [held, awaitingKey, pendingUploads]);

  /** A press goes on: it waits for uploads that still run, goes where one failed, and signs otherwise. */
  const proceed = () => {
    if (pendingUploads > 0) {
      pressWaits.current = true;
      setHeld(true);
    } else if (failedUploads > 0) letGo();
    else void submit();
  };
  /** What a waiting press waited for is here, and the press may have been let go meanwhile. */
  const goOn = () => {
    if (pressWaits.current) proceed();
  };

  // Signing is the side effect: the last upload landing releases the press
  // into `submit`, which takes the press over as `busy` (it clears `held`).
  // It starts as a task of its own, as the network answer it waits on is.
  useEffect(() => {
    if (!held || pendingUploads > 0 || failedUploads > 0) return;
    const release = setTimeout(goOn, 0);
    return () => clearTimeout(release);
    // `goOn` reads the state it is handed this render; the press is the
    // trigger, and the upload counts are what release it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [held, pendingUploads, failedUploads]);

  // NOTHING IS STAGED WHILE THE KEY IS NOT HERE (ComposeKeyAbsent.md:11): a
  // press that comes while the key read is still resolving waits for it,
  // staging nothing (`submit` sets `awaitingKey`). Once the read answers,
  // present, the press goes on as it came, uploads begun meanwhile included;
  // absent, the seal's key notice stands (`keyOnDevice === false`) and nothing
  // was staged. Released as the held press is, outside the effect's own run.
  useEffect(() => {
    if (!awaitingKey || keyOnDevice === null) return;
    const release = setTimeout(() => {
      setAwaitingKey(false);
      if (keyOnDevice) goOn();
    }, 0);
    return () => clearTimeout(release);
    // `goOn` reads the state it is handed this render; the answer is the trigger.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [awaitingKey, keyOnDevice]);

  const sign = () => {
    // A post already taken opens in the press's place; there is nothing left to sign.
    if (elsewhere.waits) {
      elsewhere.give();
      return;
    }
    if (signing || closing.current || leaving) return;
    licenseStands.current = true;
    setFault(null);
    proceed();
  };
  // The same signing, asked again: Retry is the only re-send, and past 200ms
  // its slot reads the commit's own in-flight label.
  const askTheSame = () => {
    if (closing.current || leaving) return;
    setFault(null);
    proceed();
  };

  if (!loaded) {
    return (
      <main className={`mx-auto flex ${PINNED_FLOOR} w-full max-w-2xl flex-col`}>
        <HeaderBar title="New post" onBack={() => router.push(exitHref)} backLabel="Back" />
        <p className="px-6">Loading…</p>
      </main>
    );
  }

  // THE PICKERS ARE TASK PAGES, standing in the details stage's place with
  // their own header and foot (TagPicker.jsx, ReferencePicker.jsx: "NO SKY
  // ENTRY AND NO BOTTOM NAV — picking is a task"). Every pick lands in the
  // draft the moment it is made, so leaving — Done, the arrow, the browser's
  // Back — has nothing left to apply.
  if (pickerOpen) {
    return (
      <main className={`mx-auto flex ${PINNED_PAGE} w-full max-w-2xl flex-col`}>
        {picker === "tags" ? (
          <TagPicker
            tags={state.tags}
            onTags={(tags) => dispatch({ type: "tags", tags })}
            onDone={() => setPicker(null)}
          />
        ) : (
          <ReferencePicker
            references={state.references}
            onReferences={(references) => dispatch({ type: "references", references })}
            onDone={() => setPicker(null)}
          />
        )}
      </main>
    );
  }

  return (
    <main
      className={`mx-auto flex ${stageKeyboard(state.step) === "rides" ? PINNED_FLOOR : PINNED_FLOOR_STILL} w-full max-w-2xl flex-col`}
    >
      <HeaderBar
        title={HEADINGS[state.step]}
        onBack={() => {
          if (!locked && !waiting) leave();
        }}
        // The pick step has no stage behind it: its arrow leaves toward where
        // compose began, and is named `Back` (ComposePick.md, round 22).
        backLabel={state.step === "pick" ? "Back" : "Back a step"}
        onLeave={() => {
          if (landedPart !== null) {
            if (!signing) void closePartLanded();
          } else if (!locked) leaveFlow();
        }}
        // With the post itself out the X is the seal's Close (SealFaultBug.md:67).
        leaveLabel={landedPart === null ? undefined : "Close"}
        // The seal board's `?` (`HelpDot`), opening the house help dialog with
        // copy-voice's "How signing works". One `?` per screen, so only the
        // seal carries one, alone: the seal has no stage label (seam 314).
        // The stage's name in the header's own slot (WizardHeader's
        // `stageLabel`): only the cover's "Video only".
        stageLabel={state.step === "cover" ? "Video only" : undefined}
        help={
          state.step === "seal" ? (
            <HelpDot
              ariaLabel="How signing works"
              onOpen={() => setHelp(HELP_TOPICS.howSigningWorks)}
              testId="header-help"
            />
          ) : undefined
        }
        // THE HEADER CARRIES ONLY THE WAYS OUT (jakob 2026-09-01). Next lived
        // here on the early stages and moved to the bottom from Details on, so
        // the top-right corner changed meaning mid-flow and an author reaching
        // for Next hit the X instead. Every stage's forward action now sits at
        // the bottom of its own content column.
        testId="wizard-header"
        // The registered ComposeDetails and ComposeCrop screens name their
        // band; the other stages' boards are not registered yet and keep the
        // wizard's ids.
        node={
          state.step === "details"
            ? { path: "composeDetails.header" }
            : state.step === "crop"
              ? { path: "composeCrop.header" }
              : undefined
        }
      />

      {offered !== null && (
        <DraftCard
          draft={offered}
          previews={offeredPreviews}
          onContinue={() => adopt(offered)}
          onDiscard={discardOffered}
        />
      )}

      {state.step === "pick" && (
        // CW-42 (ComposeDraft.jsx): while the draft offer shows, the pick
        // step underneath is present, clearly not the subject, and the
        // thing Discard hands the author back — dimmed to 55% AND inert,
        // mirroring ComposeWizardScreen.kt's `DIMMED = 0.55f` gated by
        // `draftOffer != null`. `inert` takes pointer, keyboard and AT
        // reach away together; the opacity alone would still let a stray
        // tab or click land on a grid the draft's own pair should decide.
        <div className="relative flex flex-1 flex-col">
        <div
          data-testid="wizard-pick-region"
          className="flex flex-1 flex-col"
          style={offered !== null ? { opacity: 0.55 } : undefined}
          inert={offered !== null}
        >
          <PickStep
            mode={state.mode}
            words={state.words}
            assets={state.assets}
            previews={previews}
            refusals={refusals}
            // The refusals carry their own words now, so this is only the
            // empty-body gate again.
            error={gate.ok ? null : gate.reason}
            blocked={!gate.ok}
            coverSrc={coverPreview}
            durationMs={durationMs}
            clipFace={clipFace}
            onWords={(words) => dispatch({ type: "words", words })}
            onMode={switchBody}
            onPick={(files) => void takeFiles(files)}
            onUnpick={(id) => dispatch({ type: "unpick", id })}
            onDismissRefusal={(id) =>
              setRefusals((current) => current.filter((refusal) => refusal.id !== id))
            }
            onManage={() => setManaging(true)}
            onNext={() => dispatch({ type: "advance" })}
          />
        </div>
        {/* THE ROLL'S SHIELD (ComposeDraftDiscard, jakob 2026-09-15): a
            blocked surface owes an answer, so a tap on the dimmed pictures
            raises the discard ask instead of finding nothing, and focus
            meets one control named for what the reader has to do first. */}
        {offered !== null && (
          <button
            type="button"
            data-testid="wizard-draft-shield"
            aria-label="Answer your draft before starting a new post"
            onClick={() => setAskingDraft(true)}
            className="cg-focus absolute inset-0 cursor-pointer border-0 bg-transparent p-0"
          />
        )}
        </div>
      )}

      {state.step === "crop" && (
        <CropStep
          assets={state.assets}
          previews={previews}
          shape={state.shape}
          focused={state.focused}
          onShape={(shape, stageWidth) => dispatch({ type: "shape", shape, stageWidth })}
          onFocus={(index) => dispatch({ type: "focus", index })}
          onCrop={(id, crop) => dispatch({ type: "crop", id, crop })}
          onNext={() => dispatch({ type: "advance" })}
          node={{ path: "composeCrop" }}
        />
      )}

      {state.step === "cover" && (
        <CoverStep
          videoUrl={video === undefined ? null : (previews[video.id] ?? null)}
          durationMs={durationMs}
          clipRatio={clipRatio}
          framePreviews={framePreviews}
          cover={cover}
          coverPreview={coverPreview}
          capturing={capturing}
          error={gate.ok ? null : gate.reason}
          blocked={!gate.ok}
          onPickFrame={(index) => {
            const frame = frames[index];
            if (frame) chooseCover(frame, index);
          }}
          // The face joins as its own bytes, as a picked picture does
          // (`holdBytes`): its upload, and every Retry of it, reads those.
          // A handle that reads nothing even now goes on as it is, and its
          // upload says so with Retry. Read out after its clip left the draft, it
          // is nobody's cover, and kept it would be waited for without end.
          onPickPicture={(file) =>
            void holdBytes(file).then((held) => {
              if (latest.current.assets.some((asset) => asset.id === video?.id)) {
                chooseCover(held ?? file, COVER_FROM_PICTURE);
              }
            })
          }
          onNext={() => dispatch({ type: "advance" })}
        />
      )}

      {state.step === "details" && (
        <DetailsStep
          mode={state.mode}
          assets={state.assets}
          previews={previews}
          clipFace={clipFace}
          coverPreview={coverPreview}
          durationMs={durationMs}
          coverDoor={skipsCoverStep(state) && state.cover === null}
          onCover={() => dispatch({ type: "openCover" })}
          title={state.title}
          description={state.description}
          tags={state.tags}
          references={state.references}
          tagErrors={tagErrors}
          referenceErrors={referenceErrors}
          onTitle={(title) => dispatch({ type: "title", title })}
          onDescription={(description) => dispatch({ type: "description", description })}
          onTags={(tags) => dispatch({ type: "tags", tags })}
          onReferences={(references) => dispatch({ type: "references", references })}
          onOpenTagPicker={() => setPicker("tags")}
          onOpenReferencePicker={() => setPicker("references")}
          onManage={() => setManaging(true)}
          onDescribe={() => setDescribing(state.assets[0]?.id ?? null)}
          onRetry={retry}
          onRemove={removeAsset}
          onNext={() => dispatch({ type: "advance" })}
          blocked={!gate.ok}
          published={
            publishedMatch === null
              ? null
              : { postId: publishedMatch.postId, date: publishedOn(publishedMatch.publishedAt) }
          }
          // The door leaves the flow for the post it names, the draft kept —
          // the same way out the X takes (ComposeDetails.md: "the earliest
          // matching post opens").
          onOpenPublished={(postId) => {
            keep();
            markDraftEntry();
            router.push(postPageHref(postId, draftOrigin(params.get("from"))));
          }}
        />
      )}

      {state.step === "seal" && (
        <SealStep
          state={state}
          sheet={sheet}
          signing={signing}
          swapped={swapped}
          slow={slow}
          keyOnDevice={keyOnDevice}
          fault={landedPart === null ? fault : faultOverPart(fault, part)}
          discarding={discarding}
          stagedPDirected={stagedPDirected}
          confirmingUnreachable={confirmingUnreachable}
          onSheet={(next) => {
            // Opening the pad starts it from the backing the row reads, so
            // Cancel can put it back exactly.
            if (next === "stance") setStagedPDirected(state.pDirected);
            setConfirmingUnreachable(false);
            setSheet(next);
          }}
          // CHANGING A FACT clears a refusal reading (SealSigning.md): the seal
          // shows its plain commit again until the next press.
          onLicense={(license) => {
            licenseStands.current = true;
            setFault(null);
            dispatch({ type: "license", license });
          }}
          // The sheets' removals and re-pairs land in the SAME staged sets the
          // details step owns — one reducer action, not a second copy kept by
          // the seal.
          onReferences={(references) => {
            setFault(null);
            dispatch({ type: "references", references });
          }}
          onTags={(tags) => {
            setFault(null);
            dispatch({ type: "tags", tags });
          }}
          onStagedPDirected={setStagedPDirected}
          onSetStance={() => {
            // EXACTLY 0.00 ASKS FIRST (ComposePad.md): the post's own path
            // starts unreachable. It warns and never refuses. The pick is a
            // hundredth (the release lands it there), so reading 0.00 IS 0.
            const picked = snapDimension(stagedPDirected);
            if (picked === 0) {
              setStagedPDirected(picked);
              setConfirmingUnreachable(true);
              return;
            }
            setFault(null);
            dispatch({ type: "pDirected", pDirected: picked });
            setSheet("none");
          }}
          onKeepAdjusting={() => setConfirmingUnreachable(false)}
          onSetAnyway={() => {
            setConfirmingUnreachable(false);
            setFault(null);
            dispatch({ type: "pDirected", pDirected: 0 });
            setSheet("none");
          }}
          onStanceHelp={() => setHelp(HELP_TOPICS.yourBackingOnYourPost)}
          onSensitive={(next) => {
            setFault(null);
            dispatch({ type: "sensitive", sensitive: next.sensitive });
            dispatch({ type: "sensitiveReason", sensitiveReason: next.sensitiveReason });
          }}
          onHelp={() => setHelp(HELP_TOPICS.markingAsSensitive)}
          onLicenseHelp={() => setHelp(HELP_TOPICS.license)}
          onKeyHelp={() => setHelp(HELP_TOPICS.yourKey)}
          onWriteRuleHelp={() => setHelp(HELP_TOPICS.whySigningWaits)}
          onSign={sign}
          onRetry={askTheSame}
          // The failed upload's Retry re-runs the gate; nothing signs until
          // the commit is pressed again.
          onRetryUploads={() => {
            for (const asset of state.assets) {
              if (asset.upload.kind === "failed") retry(asset.id);
            }
          }}
          onBack={() => {
            if (waiting) return;
            setFault(null);
            dispatch({ type: "back" });
          }}
          onRestoreKey={() => void restoreFromSeal()}
          // The key-absent panel's and the write rule's keep-draft LEAVE the
          // wizard (graph: a terminal `back`), not a step back — `leaveFlow`
          // is the same exit the header's X already uses.
          onKeepDraft={leaveFlow}
          onRemoveRefused={(targetId) => {
            // The citation leaves the staged set, the count and the total
            // fall by one, and the seal is ready to sign again.
            setFault(null);
            dispatch({
              type: "references",
              references: state.references.filter((reference) => reference.targetId !== targetId),
            });
          }}
          onReport={openReport}
          onDiscard={() => setDiscarding(true)}
          onDiscardConfirmed={() => {
            // The draft goes, with its pictures, tags and citations; nothing
            // was ever signed. The flow is left for where composing began.
            const press = pressedPost();
            if (press === null) return;
            setDiscarding(false);
            landed.current = true;
            void drafts.clear(account).then(() => {
              if (press.mine()) router.push(exitHref);
            });
          }}
          onKeepDiscarding={() => setDiscarding(false)}
          landed={landedPart}
          onClose={() => void closePartLanded()}
        />
      )}

      {/* Show all and the describe sheet live on the wizard rather than inside a
          step, because both are reached from more than one screen and a sheet
          owned by a step would close when the step changed under it. */}
      <PickedSheet
        open={managing}
        onClose={() => setManaging(false)}
        items={state.assets.map((asset) => ({
          id: asset.id,
          src: previews[asset.id] ?? null,
          crop: asset.crop,
          altText: asset.altText === "" ? null : asset.altText,
          described: asset.altText.trim() !== "",
        }))}
        onDescribe={(id) => setDescribing(id)}
        // THE LAST × GIVES THE PICK STEP BACK (jakob's ruling, 2026-09-23;
        // design commit 27aaa1cb, `ComposePicked.jsx`): removing the last
        // picture closes the manager itself, the way the video path's own ×
        // gives its step back — whether the manager was opened from the pick
        // step (already showing it) or from Details (which never stands on
        // an empty body).
        onRemove={(id) => {
          const last = state.assets.length === 1;
          removeAsset(id);
          if (last) setManaging(false);
        }}
        onMove={(from, to) => dispatch({ type: "reorder", from, to })}
        testId="wizard-picked-sheet"
      />

      <DescribeSheet
        open={describing !== null}
        onClose={() => setDescribing(null)}
        // A video's own bytes are what `previews` holds for it — an `<img>`
        // cannot decode them, so the sheet stands the clip on its first
        // frame the same way its other tiles do (same defect as W1, this
        // surface just never had its own test).
        src={
          describing === null
            ? null
            : isVideoPost(state)
              ? clipFace
              : (previews[describing] ?? null)
        }
        crop={state.assets.find((asset) => asset.id === describing)?.crop ?? null}
        value={state.assets.find((asset) => asset.id === describing)?.altText ?? ""}
        onChange={(altText) => {
          if (describing !== null) dispatch({ type: "altText", id: describing, altText });
        }}
        video={isVideoPost(state)}
        testId="wizard-describe-sheet"
      />

      {askingDraft && (
        // ComposeDraftDiscard: the safe answer is the filled one, both words
        // take their object, no error colour, and the scrim is Keep's.
        <DialogSurface
          title="Discard your draft?"
          body={[
            "Picking pictures starts a new post.",
          ]}
          onDismiss={() => setAskingDraft(false)}
          testId="wizard-draft-discard-ask"
          actions={
            <>
              <PillButton
                testId="wizard-draft-discard-it"
                variant="text"
                onClick={() => {
                  if (pressedDraft() !== null) discardOffered();
                }}
              >
                Discard it
              </PillButton>
              <PillButton testId="wizard-draft-keep" onClick={() => setAskingDraft(false)}>
                Keep the draft
              </PillButton>
            </>
          }
        />
      )}

      {bodyDiscard !== null && (
        // ComposeBodyDiscard: one dialog for both directions, the body naming
        // only what goes. Keep is filled; Discard quiet; no error colour.
        <DialogSurface
          title={
            bodyDiscard === "words"
              ? "Discard the words?"
              : bodyDiscard === "video"
                ? "Discard the video?"
                : "Discard the pictures?"
          }
          body={["The rest of the draft stays."]}
          onDismiss={() => setBodyDiscard(null)}
          testId="wizard-body-discard"
          actions={
            <>
              <PillButton testId="wizard-body-discard-it" variant="text" onClick={discardBody}>
                Discard
              </PillButton>
              <PillButton testId="wizard-body-keep" onClick={() => setBodyDiscard(null)}>
                {bodyDiscard === "video" ? "Keep it" : "Keep them"}
              </PillButton>
            </>
          }
        />
      )}

      <HelpDialog
        open={help !== null}
        onClose={() => setHelp(null)}
        topic={help ?? HELP_TOPICS.howSigningWorks}
        testId="wizard-help"
      />
      {reportLayer}
    </main>
  );
}

// ComposeDraft — the card that sits above a fresh pick screen when this device
// is already holding an unpublished post.
function DraftCard({
  draft,
  previews,
  onContinue,
  onDiscard,
}: {
  draft: WizardState;
  previews: Readonly<Record<string, string>>;
  onContinue: () => void;
  onDiscard: () => void;
}) {
  const summary = draftSummary(draft);
  const cover = draft.assets[0];
  return (
    <div
      data-testid="wizard-draft-card"
      // A `Card` (gap 12, padding 16) wearing the brand's task ring, so the
      // reason the screen is held is legible before a word is read
      // (ComposeDraft.md: "the draft card wears the brand ring").
      className="cg-task-ring mx-6 my-2 flex flex-none flex-col gap-3 rounded-medium p-4 text-on-surface"
    >
      <h2 className="m-0 text-title-medium">Your draft is here</h2>
      <div className="flex items-center gap-2">
        {/* The restored draft's cover shows the framing it was left with, so a
            returning author recognises the picture they framed. */}
        {cover !== undefined && (
          <MediaThumb
            src={previews[cover.id] ?? null}
            crop={cover.crop}
            size={40}
            testId="wizard-draft-cover"
          />
        )}
        {/* The title is a row title: one line, cut with "…" (jakob 2026-12-21,
            long-text audit, Q3). */}
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="truncate text-body-medium">{summary.title}</span>
          <span className="text-body-small text-on-surface-variant">{summary.detail}</span>
        </span>
      </div>
      <div className="flex justify-end gap-2">
        <PillButton testId="wizard-draft-discard" variant="text" onClick={onDiscard}>
          Discard
        </PillButton>
        <PillButton testId="wizard-draft-continue" onClick={onContinue}>
          Continue
        </PillButton>
      </div>
    </div>
  );
}
