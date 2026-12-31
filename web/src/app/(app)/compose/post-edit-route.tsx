"use client";

// The post edit's controller: the read, the batch, the uploads the edit takes,
// and the one signing pass. The surface is `post-edit-view.tsx`; the state and
// its law are `lib/compose/post-edit.ts`, `lib/compose/comment-edit.ts` (the
// edit gallery) and `lib/compose/edit-batch.ts`.
//
// PREPARES EVERYTHING BEFORE SIGNING ANYTHING: a refusal on the third tag must
// not leave the first two signed, and staged writes nobody signs are the
// server's own GC to collect. The whole batch then goes through one signing
// pass, so the edit either stages everything or nothing.
//
// NOTHING SIGNS BEFORE THE BYTES EXIST. The pictures the edit adds and a clip's
// new face upload from the moment their crop is done; a press of Sign while
// they run is HELD and signs the moment the last lands, and a failure drops
// it (EditCompose.md; the seal's grammar, ComposeSealUploading.md). Both
// clocks — the 200ms label swap and the 5s slow line — count from the press.
//
// THE CROPS ARE SCREENS OF THEIR OWN, raised from the edit and handing back to
// it: `ComposeCrop` locked to the post's one shape for added pictures, and
// `CoverCrop` locked to the clip's for its face. Their back arrow returns to
// the edit with the picture unused; their X is the edit's own X, asking first
// where the batch holds an act (ComposeCrop.md, CoverCrop.md).
//
// THE EDIT IS THE ACCOUNT'S THAT OPENED IT, and stands while another tab's
// change of account comes and goes (SignOutConfirm.md:75, :79). While another
// account is active nothing is read, sent up or signed for it; the opener back
// again goes on with what was typed. Each read, upload and press has a hold of
// its own (`account-hold.ts`), and what the account changed under is not gone on
// with: a read is asked again, an upload starts again, a press is let go and
// says that nothing was sent.

import { streamClipOf, streamHref } from "@/lib/reel/stream-origin";
import { backFor, parsePostOrigin, postPageHref } from "@/lib/ui/back-origin";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from "react";
import { useApolloClient } from "@apollo/client/react";

import {
  fetchPostBacking,
  fetchPostDetail,
  isPending,
  preparePostEdit,
} from "@/lib/api/content-api";
import { fetchEditStanding } from "@/lib/api/edit-standing-api";
import { readingOf, refusedAt, SETTLING_POLL_MS, useSettlingHold } from "@/lib/compose/settling-hold";
import { useTakenElsewhere } from "@/lib/compose/taken-elsewhere";
import { prepareTag } from "@/lib/api/topics-api";
import { prepareReference, prepareReferenceWithdrawal } from "@/lib/api/references-api";
import { fetchStagedWrite, fetchViewerStagedWrites, type StagedWriteView } from "@/lib/api/writes-api";
import { askAgain, expiredWhole, intentOf, type SigningAttempt } from "@/lib/compose/same-signing";
import {
  approvalReading,
  editedElsewhere,
  letGoOf,
  recordExpired,
  refusedCitations,
  unheardOf,
  type EditActs,
} from "@/lib/compose/edit-attempt";
import { askUnlandedCitation, unlandedCitation } from "@/lib/compose/unlanded-citation";
import { addDidntSignRow, readFates, writeFateOf } from "@/lib/didnt-sign/rows";
import type { ReferenceDraft } from "@/lib/references/draft";
import type { WriteResult } from "@/lib/signing/write-signer";
import { fetchGraphIds, graphIdOf } from "@/lib/api/graph-ids-api";
import { fetchKnownMedia } from "@/lib/api/media-api";
import { holdAccount, sentAsTheirs, type AccountHold } from "@/lib/profile/account-hold";
import { editExpectation } from "@/lib/compose/intent";
import { contentExpectation } from "@/lib/compose/payload-expectation";
import { postEdit, type Expectation, type ExpectedWrite } from "@/lib/signing/intent";
import {
  firstRefusalMessage,
  NO_ANSWER_LINE,
  NOT_THROUGH_LINE,
  NO_WORD_BACK_LINE,
  outcomeFaultLine,
  wholeActLine,
} from "@/lib/ui/error-messages";
import { EditKeyAbsentNotice } from "@/lib/ui/key-absent-notice";
import { sealFaultOfResults } from "@/lib/compose/seal-fault";
import type { Outcome } from "@/lib/api/outcome";
import { identityStore, type IdentityStore } from "@/lib/identity/store";
import { useKeyOnDevice } from "@/lib/identity/use-key-on-device";
import { bestEffort, reportFault } from "@/lib/report-fault";
import { useActiveAccountId, useTokenStore } from "@/lib/session/provider";
import { PUBLIC_READ, type AuthGuard, type RunOptions } from "@/lib/session/guard";
import { useAuthGuard } from "@/lib/session/runtime";
import { guardAs } from "@/lib/session/as-owner";
import { useTabOpener } from "@/lib/session/tab-follows-account";
import { tokenStore } from "@/lib/session/token-store";
import { useWriteSigner } from "@/lib/signing/provider";
import { editHoldKey, holdEditForRestore, RESUME_EDIT, takeHeldEdit } from "@/lib/compose/edit-restore-hold";
import { useReportProblem } from "@/lib/report/report-problem-layer";
import { TransportError } from "@/lib/ui/transport-error";
import { HeaderBar } from "@/lib/ui2/header-bar";
import { useWaitedPast, SLOW_NETWORK_MS } from "@/lib/ui2/waiting-commit";
import { DescribeSheet } from "@/lib/ui2/compose/describe-sheet";
import { DiscardConfirm } from "@/lib/ui2/compose/discard-confirm";
import { PickedSheet } from "@/lib/ui2/compose/picked-sheet";
import { SensitiveSheet } from "@/lib/ui2/compose/sensitive-sheet";
import { ActsSheet } from "@/lib/ui2/compose/edit-acts";
import { BackingEditPad } from "@/lib/ui2/compose/backing-edit-pad";
import { CoverCrop } from "@/lib/ui2/compose/cover-crop";
import { HelpDialog, HELP_TOPICS, type HelpTopic } from "@/lib/ui2/help-dialog";
import { CENTERED, reshape, type Crop } from "@/lib/ui2/media/crop";
import { POST_SHAPES, type PostShape } from "@/lib/ui2/media/aspect";
import { signedValues } from "@/lib/topics/draft";
import { refusesTagName, tagNameRefusal } from "@/lib/topics/picker";
import { usePreviewUrls } from "@/lib/compose/previews";
import { newComposeId } from "@/lib/compose/ids";
import { POST_SCALE, screenPick, VIDEO_AT_EDIT, type PickRefusal } from "@/lib/compose/pick";
import { runUpload } from "@/lib/compose/uploads";
import type { PickedAsset } from "@/lib/compose/wizard";
import {
  addedLedger,
  clipOf,
  editClaims,
  editUploads,
  keptMediaIds,
  keptPreviews,
  pictureAltText,
  pictureId,
  uploadsFailed,
  uploadsPending,
} from "@/lib/compose/comment-edit";
import {
  editActCount,
  editActRows,
  stagedChanges,
  undoReferenceWithdrawal,
  undoTagWithdrawal,
} from "@/lib/compose/edit-batch";
import {
  coverRatio,
  firstFaceUrl,
  isClipBody,
  postEditInput,
  postEditOf,
  postEditProblem,
  postEditReducer,
  recordCardName,
  recordName,
  uploadRatio,
  type PostEditAction,
  type PostEditState,
} from "@/lib/compose/post-edit";
import { EDIT_LEAVE_LABEL, PostEditView } from "./post-edit-view";
import { CropStep } from "./wizard/crop-step";
import { ReferencePicker } from "@/lib/ui2/compose/reference-picker";
import { TagPicker } from "@/lib/ui2/compose/tag-picker";
import { PINNED_FLOOR, PINNED_PAGE } from "@/lib/ui2/screen-layer";

/** How long a signing may go unanswered before the foot says the network is slow. */
export const SLOW_SIGNING_MS = SLOW_NETWORK_MS;

type Loaded =
  | { kind: "loading" }
  | { kind: "failed" }
  | { kind: "missing" }
  | { kind: "ready" };

/** A crop raised over the edit: pictures on their way in, or a face for the clip. */
type Cropping =
  | {
      readonly kind: "pictures";
      readonly assets: readonly PickedAsset[];
      readonly focused: number;
      readonly shape: PostShape;
      /** The post's one shape stands, so no chip is offered (ComposeCrop.md). */
      readonly locked: boolean;
    }
  | { readonly kind: "cover"; readonly asset: PickedAsset };

/** What a batch's row on `Didn't sign` needs beside its attempt (EditCompose.md:95). */
type PressedEdit = EditActs & {
  readonly account: string | null;
  readonly pressedAt: number;
  readonly expected: Expectation;
};

/** Stamped as the batch goes to its signing, once (`profile-change.ts` stamps its press alike). */
function pressedNow(batch: Omit<PressedEdit, "pressedAt">): PressedEdit {
  return { ...batch, pressedAt: Date.now() };
}

function reducer(state: PostEditState | null, action: PostEditAction | { type: "load"; state: PostEditState }) {
  if (action.type === "load") return action.state;
  return state === null ? null : postEditReducer(state, action);
}

/** A picked file as an asset the crop can frame: centred, undescribed, not yet uploading. */
function pickedAsset(file: File): PickedAsset {
  return {
    id: newComposeId(),
    file,
    crop: CENTERED,
    altText: "",
    upload: { kind: "waiting" },
    kind: "picture",
  };
}

export function PostEditRoute({
  postId,
  resume = false,
  from = null,
  store = identityStore,
  settlingPollMs = SETTLING_POLL_MS,
}: {
  postId: string;
  /**
   * The return from a restore begun at this edit's key-absent seal
   * (`resume=1`): the edit takes back the state it held (Restore.md:39;
   * EditCompose.md, the last line; jakob 2026-12-16, point e).
   */
  resume?: boolean;
  /**
   * WHERE THE EDIT BEGAN (Reel.md, the back disc's origin line; jakob
   * 2026-12-16, points 5d and 29): the origin token of the surface whose ⋮
   * opened the edit. From the stream's menu the stream itself comes back;
   * from anywhere else the landing's way back names it. A token, never a
   * path: it is read only through the origin table (`backFor`) or as the
   * stream's own clip (`streamClipOf`), which follow nothing they do not know.
   */
  from?: string | null;
  /** Test injection. */
  store?: IdentityStore;
  /** Test injection: how often a held edit asks whether the last change landed. */
  settlingPollMs?: number;
}) {
  // Begun on the post's own page, the page opens again with its own origin,
  // never naming itself (PostDetail.md:75).
  const onPage = parsePostOrigin(from);
  const pageFrom = onPage?.postId === postId ? onPage.via : from;
  const client = useApolloClient();
  const guard = useAuthGuard();
  const tokens = useTokenStore();
  const signer = useWriteSigner();
  // The tab's own account is what a press asks, never whether it stayed active;
  // null once the edit is gone.
  const opener = useTabOpener();
  const opened = useRef<{ readonly owner: string | null } | null>(null);
  /** The press that stands, from its key's read to its signing's end; `waits` while an upload holds it. */
  const standingPress = useRef<{ readonly hold: AccountHold; waits: boolean } | null>(null);
  useEffect(() => {
    opened.current = { owner: opener };
    return () => {
      opened.current = null;
    };
  }, [opener]);
  useEffect(
    () => () => {
      // One that signs goes on when the edit is gone, and lets go itself.
      if (standingPress.current?.waits === true) standingPress.current.hold.release();
    },
    [],
  );
  const openersTurn = useCallback(
    () => opened.current !== null && tokenStore.activeAccountId() === opened.current.owner,
    [],
  );
  /** Whether the press that stands is still its account's to go on with. */
  const pressStill = () => standingPress.current?.hold.still() === true;
  /**
   * Whether the tab still stands for the account that pressed, and that one is
   * active: what a move asks. Once the edit is gone nothing here can ask the
   * tab, which may have landed for another account since, so any change does.
   */
  const pressersTab = () =>
    opened.current === null
      ? pressStill()
      : openersTurn() && opened.current.owner === (standingPress.current?.hold.owner ?? null);
  /** One sending of the press that stands. */
  const asPressed = <T,>(send: () => Promise<Outcome<T>>, options?: RunOptions) =>
    guard.run(() => sentAsTheirs(pressStill, send), options);
  // THE HOLD (EditCompose.md:151-161): while the post or its last edit has not
  // landed, the edit stands open and nothing signs (`settling-hold.ts`).
  // Its read answers nothing where another account was active for any of it.
  const readStanding = useCallback(async (): ReturnType<typeof fetchEditStanding> => {
    const hold = holdAccount();
    const unread = { kind: "failed", cause: new Error("another account is active") } as const;
    try {
      if (opened.current !== null && hold.owner !== opened.current.owner) return unread;
      const outcome = await guard.run(() => fetchEditStanding(client, "post", postId), PUBLIC_READ);
      return hold.still() ? outcome : unread;
    } finally {
      hold.release();
    }
  }, [client, guard, postId]);
  const settling = useSettlingHold({ initiallyHeld: false, read: readStanding, pollMs: settlingPollMs });
  const holdSettling = settling.hold;
  // The batch this edit prepared and that did not answer: what Retry asks
  // again. In memory only — an edit keeps no draft (SigningAfterClose.md:57).
  const attempt = useRef<SigningAttempt | null>(null);
  const pressed = useRef<PressedEdit | null>(null);
  const account = useActiveAccountId();
  const router = useRouter();
  const keyOnDevice = useKeyOnDevice(store);

  const [loaded, setLoaded] = useState<Loaded>({ kind: "loading" });
  // The post whose read has answered; until then it is asked again, one read at
  // a time: Apollo answers a query like one still out with that one's answer
  // (`queryDeduplication`), which may be another account's.
  const answeredFor = useRef<string | null>(null);
  const reading = useRef(false);
  const [readAgain, setReadAgain] = useState(0);
  const [state, dispatch] = useReducer(reducer, null);
  const [busy, setBusy] = useState(false);
  // A press made while the edit's uploads still run is HELD and signs the
  // moment the last one lands (EditCompose.md).
  const [held, setHeld] = useState(false);
  const signing = busy || held;
  // From the press itself, over the key's own read, until the press is held,
  // signing or dropped: the header's X is named by it (EditCompose.md:189).
  const [asking, setAsking] = useState(false);
  const [countChanged, setCountChanged] = useState(false);
  const [writeRuleRefused, setWriteRuleRefused] = useState(false);
  // One staged act was refused as a bug of ours (EditCompose.md:147).
  const [bug, setBug] = useState(false);
  const { openReport, reportLayer } = useReportProblem();
  const [keyAbsent, setKeyAbsent] = useState(false);
  const [refusal, setRefusal] = useState<string | null>(null);
  // THE NETWORK ERROR'S FOOT (NetworkError.md:3, :13-19; CommentEdit.md:97,
  // seam 352): the line that takes the commit's place, Retry under it — no
  // answer at all, or an answered fault of the whole edit. Null at rest.
  const [fault, setFault] = useState<string | null>(null);
  // THE APPROVAL GOT NO WORD BACK (EditCompose.md:85-95): the edit stands
  // locked over its own line until Retry learns what became of the attempt.
  // The ref is what a press in flight reads: it may learn this and go on.
  const [unheard, showUnheard] = useState(false);
  const noWord = useRef(false);
  const setUnheard = (next: boolean) => {
    noWord.current = next;
    showUnheard(next);
    if (next) closeWhatIsOpen();
  };
  // The same post's edit was prepared somewhere else (EditCompose.md:173).
  const [elsewhere, setElsewhere] = useState(false);
  // The staged citation whose target never landed (EditCompose.md:139).
  const [refusedCitation, setRefusedCitation] = useState<string | null>(null);
  const closing = useRef(false);
  // One press at a time, held from the press until its signing is over: `signing`
  // stands only once React has drawn it, after the key's read, and a second press
  // before that would sign a second edit.
  const pressing = useRef(false);
  // The count the footer read at the press, which a held press signs or drops (EditCompose.md:97).
  const pressedCount = useRef(0);
  const [tagErrors, setTagErrors] = useState<Readonly<Record<number, string>>>({});
  const [referenceErrors, setReferenceErrors] = useState<Readonly<Record<number, string>>>({});
  const [sheet, setSheet] = useState<"acts" | "pictures" | "sensitive" | "backing" | null>(null);
  // The raw sum of the author's Publish records toward the post — what the
  // backing row and pad read. Null when the read answered none or failed
  // (`fetchPostBacking`): the readouts then stand unread.
  const [backingRawSum, setBackingRawSum] = useState<number | null>(null);
  const [describing, setDescribing] = useState<string | null>(null);
  const [help, setHelp] = useState<HelpTopic | null>(null);
  // `Discard the changes?` stands over the edit (DiscardConfirm.md).
  const [confirmingDiscard, setConfirmingDiscard] = useState(false);
  // Files the add control turned away, standing on the media row until dismissed.
  const [refusals, setRefusals] = useState<readonly PickRefusal[]>([]);
  const [cropping, setCropping] = useState<Cropping | null>(null);
  // The slow line speaks of the network, so a hold counts from the crop's
  // close: the time spent framing is the author's own (EditCompose.md:73).
  const slow = useWaitedPast(busy || (held && cropping === null), SLOW_SIGNING_MS);
  // THE EDIT ADDS THROUGH THE PICKERS, as the composer does (EditCompose draws
  // `+ Add a tag` and `+ Cite something`, the quiet doors, under the staged
  // chips): a task page in the edit's place, every pick applied to the batch
  // the moment it is made, so Done and the arrow have nothing left to apply.
  const [picking, setPicking] = useState<"tags" | "references" | null>(null);
  /**
   * NOTHING OUTSIDE THE FORM CHANGES AN EDIT THAT SIGNS (NetworkError.md:11):
   * what stands open over it closes as its signing starts, and again as its
   * approval gets no word back. The form itself is inert under both.
   */
  const closeWhatIsOpen = () => {
    setSheet(null);
    setPicking(null);
    setCropping(null);
    setDescribing(null);
    setConfirmingDiscard(false);
  };
  // What a sheet or a crop still says on its way out, or one raised by a
  // picture screened meanwhile, reaches the edit only while it is free.
  const signingOut = busy || unheard;
  // Which uploads have been started, so a re-render never starts one twice
  // and React's double mount in development never sends the bytes twice.
  const started = useRef(new Set<string>());

  useEffect(() => {
    // A session that ended reads on as the visitor the tab then is.
    if (tokenStore.activeAccountId() !== null && !openersTurn()) return;
    if (answeredFor.current === postId || reading.current) return;
    reading.current = true;
    let cancelled = false;
    const hold = holdAccount();
    // The backing is read beside the post and the edit opens once both have
    // answered, so the readouts never flash unread while the read is in
    // flight. It never stands in the edit's way: a backing read that fails or
    // serves nothing leaves the readouts unread, and the edit opens anyway.
    // Viewer-scoped, so it rides the guard: a token that expired mid-session
    // refreshes and replays instead of reading as no backing at all.
    void Promise.all([
      guard.run(() => sentAsTheirs(hold.still, () => fetchPostDetail(client, postId)), PUBLIC_READ),
      guard.run(() => sentAsTheirs(hold.still, () => fetchPostBacking(client, postId))),
    ]).then(([outcome, backing]) => {
      const theirs = hold.still();
      hold.release();
      reading.current = false;
      if (cancelled || !theirs) {
        setReadAgain((times) => times + 1);
        return;
      }
      answeredFor.current = postId;
      if (outcome.kind !== "success") setLoaded({ kind: "failed" });
      else if (outcome.value === null) setLoaded({ kind: "missing" });
      else {
        setBackingRawSum(
          backing.kind === "success" && backing.value !== null ? backing.value.rawSum : null,
        );
        // A RESTORE BEGUN AT THE KEY-ABSENT SEAL RETURNS TO IT WITH THE EDIT
        // INTACT (Restore.md:39): the state held at the door stands again, the
        // batch as it was. Any other opening drops a hold left behind.
        const held = takeHeldEdit<PostEditState>(editHoldKey(postId));
        dispatch({ type: "load", state: resume && held !== null ? held : postEditOf(outcome.value.post) });
        // An upload that was on its way when the page left has no one to finish
        // it: it starts again from its held bytes.
        if (resume && held !== null) {
          for (const asset of editUploads(held.gallery)) {
            const moving = asset.upload.kind === "encoding" || asset.upload.kind === "uploading";
            if (moving) dispatch({ type: "upload", id: asset.id, upload: { kind: "waiting" } });
          }
        }
        // The edit's own read says whether the last change landed: an
        // unlanded edit, or a post not landed itself, leaves it PENDING.
        if (isPending(outcome.value.post)) holdSettling();
        setLoaded({ kind: "ready" });
      }
    });
    return () => {
      cancelled = true;
    };
    // Asked again as the opener becomes the active account once more.
  }, [client, guard, postId, holdSettling, resume, openersTurn, opener, account, readAgain]);

  const rows = useMemo(
    () =>
      state === null
        ? []
        : editActRows({
            recordStaged: state.recordStaged,
            recordName: recordName(state),
            loadedTags: state.loadedTags,
            tags: state.tags,
            loadedReferences: state.loadedReferences,
            references: state.references,
          }),
    [state],
  );
  const count = editActCount(rows);

  // ---- the uploads the edit takes -------------------------------------------

  const uploads = useMemo(() => (state === null ? [] : editUploads(state.gallery)), [state]);
  // The bytes on screen: what the edit took, and what a crop is framing now.
  const local = useMemo(
    () =>
      cropping === null
        ? uploads
        : [...uploads, ...(cropping.kind === "pictures" ? cropping.assets : [cropping.asset])],
    [uploads, cropping],
  );
  const localPreviews = usePreviewUrls(local);
  const previews = useMemo(
    () => (state === null ? localPreviews : { ...keptPreviews(state.gallery), ...localPreviews }),
    [state, localPreviews],
  );

  // What an upload in flight reads as it ends: a press the author took back
  // meanwhile (a crop left, an edit changed) has nothing more to say.
  const stillHeld = useRef(false);
  useEffect(() => {
    stillHeld.current = held;
  }, [held]);
  /** A held press whose account changed ends with nothing sent, and says so; the reader presses again. */
  const letHeldPressGo = useCallback(() => {
    standingPress.current?.hold.release();
    standingPress.current = null;
    setHeld(false);
    if (!noWord.current) setFault(NO_ANSWER_LINE);
  }, []);

  useEffect(() => {
    if (state === null || !openersTurn()) return;
    for (const asset of uploads) {
      if (asset.upload.kind !== "waiting" || started.current.has(asset.id)) continue;
      started.current.add(asset.id);
      const hold = holdAccount();
      const asOpener: AuthGuard = {
        ...guard,
        run: (send, options) => guard.run(() => sentAsTheirs(hold.still, send), options),
      };
      void runUpload(client, asOpener, asset, uploadRatio(state, asset.id), (upload) => {
        if (hold.still()) dispatch({ type: "upload", id: asset.id, upload });
      }).finally(() => {
        const theirs = hold.still();
        hold.release();
        if (theirs) return;
        // The bytes may be another account's upload, or none: they go up again
        // as the opener's, and the press that waited on them is let go.
        started.current.delete(asset.id);
        dispatch({ type: "upload", id: asset.id, upload: { kind: "waiting" } });
        if (stillHeld.current && standingPress.current?.hold.still() !== true) letHeldPressGo();
      });
    }
  }, [uploads, state, client, guard, openersTurn, opener, account, letHeldPressGo]);

  const pendingUploads = state === null ? 0 : uploadsPending(state.gallery);
  const failedUploads = state === null ? 0 : uploadsFailed(state.gallery);
  // A failure drops the held press during render, the state an upload's own
  // outcome leaves behind (React, "adjusting some state when a prop changes"):
  // the commit reads its resting label, the ways out answer, nothing signs.
  if (held && failedUploads > 0) setHeld(false);

  // THE EDIT IS LEFT TOWARD WHERE IT BEGAN (EditCompose.md:179, :183), and its
  // arrow names where it goes (design/readme.md, the header's arrow): the list,
  // the stream as it was left, or the post's own page.
  const began = backFor(from);
  const back = () => router.push(began.href);
  /** The page a taken edit opens. */
  const land = () => {
    // AN EDIT BEGUN FROM THE STREAM'S MENU returns to that stream as it was
    // left, on that clip, the score settling: no second stream, never a
    // seeing (Reel.md, ReelMenu.md; jakob 2026-12-16, point 29). The held
    // stream re-enters at the clip (`streamFor`), the clip already seen.
    if (streamClipOf(from) === postId) {
      router.push(streamHref(postId));
    } else {
      router.push(`/posts/${postId}?edited=1${pageFrom === null || pageFrom === "" ? "" : `&from=${encodeURIComponent(pageFrom)}`}`);
    }
    attempt.current = null;
  };
  /** An edit taken while its author was away: the post is read again as at any taken edit, then opens. */
  const takenAway = useTakenElsewhere(async (_node, owner) => {
    const hold = holdAccount();
    // As its author or not at all: a refresh ahead of the read can find another account's session.
    await bestEffort("post edit: reading the post again", () =>
      guardAs(guard, owner, tokens).run(() => sentAsTheirs(hold.still, () => fetchPostDetail(client, postId)), PUBLIC_READ),
    );
    const theirs = hold.still();
    hold.release();
    if (!theirs || !openersTurn()) return false;
    land();
    return true;
  });
  /**
   * The ways out of an edit already taken, never asked about nor discarded: its
   * post opens. Nothing happens under another account; with nobody signed in it
   * only leaves.
   */
  const leaveTaken = () => {
    if (!takenAway.give() && tokenStore.activeAccountId() === null) back();
  };
  // THE EDIT KEEPS NO DRAFT, so the way out reads the acts batch — the same
  // count the sign guard reads, never a byte comparison: an empty batch leaves
  // at once, and a batch holding an act is asked before anything is discarded
  // (EditCompose.md, DiscardConfirm.md). A crop's X is this same X.
  const leave = () => {
    if (takenAway.waits) {
      leaveTaken();
      return;
    }
    if (asking || signing) return;
    if (unheard) {
      void closeUnheard();
      return;
    }
    if (count === 0) discard();
    else setConfirmingDiscard(true);
  };

  /**
   * THE WAY OUT THAT KEEPS NOTHING (DiscardConfirm.md): what is left of the
   * edit's own signing goes first, as a retire lets it go, so nothing on this
   * browser can sign an edit its author discarded. No press starts meanwhile.
   */
  const discard = () => {
    if (takenAway.waits) {
      leaveTaken();
      return;
    }
    const kept = attempt.current;
    if (kept === null) {
      setConfirmingDiscard(false);
      back();
      return;
    }
    if (pressing.current) return;
    pressing.current = true;
    void letGoOf(kept, (id) => store.clearHandshake(id)).then(() => {
      attempt.current = null;
      setConfirmingDiscard(false);
      back();
    });
  };

  /**
   * THE WAY OUT AFTER NO WORD BACK (EditCompose.md:95): nothing is asked and
   * nothing cancelled. The edit stands as a row on `Didn't sign` in the same
   * words, its Retry asking the server for this same batch.
   */
  const closeUnheard = async () => {
    if (closing.current) return;
    closing.current = true;
    const batch = pressed.current;
    if (state !== null && batch !== null && batch.account !== null && attempt.current !== null) {
      const { account: owner, pressedAt, expected } = batch;
      const writeIds = attempt.current.writes;
      await bestEffort("post edit: keeping the row of an edit with no word back", () =>
        addDidntSignRow(owner, {
          kind: "edit",
          name: recordName(state),
          cardName: recordCardName(state),
          mark: { kind: "cover", url: firstFaceUrl(state) },
          pressedAt,
          state: "noWordBack",
          retry: { kind: "staged", writeIds, expectation: expected },
        }),
      );
    }
    back();
  };

  // WHAT A PRESS TAKES, the one answer read at the press and again as a held one
  // is released: nothing is signed that `Sign the edit` would refuse.
  const pressable = state !== null && count > 0 && postEditProblem(state) === null && failedUploads === 0;

  /** Whether the edit as it stands could be signed: something staged, nothing over a cap, every byte up. */
  const signable = () =>
    state !== null && count > 0 && postEditProblem(state) === null && editClaims(state.gallery) !== null;

  const end = () => setBusy(false);

  const fateOf = async (id: string) => writeFateOf(await asPressed(() => fetchStagedWrite(client, id)));

  // A step that did not answer with what the edit needed: an answered fault
  // of the whole edit says its own line (NetworkError.md:13-19), anything
  // else is no answer at all (NetworkError.md:3). Neither says anything of an
  // approval that got no word back, whose line stands (NetworkError.md:11).
  const unanswered = (outcome: Outcome<unknown>) => {
    if (!noWord.current) setFault(outcomeFaultLine(outcome) ?? NO_ANSWER_LINE);
  };

  /** Whether the press may sign; where its account changed under it, the edit reads that nothing went out. */
  const maySign = () => {
    if (pressStill()) return true;
    end();
    if (!noWord.current) setFault(NO_ANSWER_LINE);
    return false;
  };

  /**
   * Asks what became of a remembered batch, and signs that same one again.
   * True only where the batch is retired, nothing of it able to land, so a
   * fresh prepare may run; otherwise the edit already reads the answer.
   */
  const retired = async (remembered: SigningAttempt, intent: string, expected: Expectation): Promise<boolean> => {
    if (!maySign()) return false;
    const asked = await askAgain(
      {
        signer,
        read: (id) => asPressed(() => fetchStagedWrite(client, id)),
        retire: (id) => store.clearHandshake(id),
      },
      remembered,
      intent,
      expected,
    );
    if (asked.kind === "unread") {
      end();
      unanswered(asked.outcome);
      return false;
    }
    if (asked.kind === "landing") {
      if (!asked.confirmed) {
        // Never closed as signed before the server says it was taken (:91).
        setUnheard(true);
        end();
        return false;
      }
      // The FIRST version was approved and is landing; an edit keeps no
      // draft (SigningAfterClose.md:57), so the edit finishes as taken.
      await openWithTheEdit();
      return false;
    }
    if (asked.kind === "signed") {
      await settle(asked.results);
      return false;
    }
    // A batch refused whole is retired unread, and a refusal of the re-ask (a
    // key that is not the account's, say) is no word of an approval already
    // out: nothing new is prepared before the server says none of it is,
    // whatever line the edit read until now (EditCompose.md:89).
    const fates = await readFates(fateOf, remembered.writes);
    if (fates.includes("unconfirmed")) {
      setUnheard(true);
      end();
      return false;
    }
    if (fates.includes("unknown")) {
      if (!noWord.current) setFault(NO_ANSWER_LINE);
      end();
      return false;
    }
    if (fates.includes("taken")) {
      await openWithTheEdit();
      return false;
    }
    // Nothing of it can land. Where that is because the same post's edit was
    // prepared somewhere else, a fresh prepare would drop that one in turn
    // (EditCompose.md:173: "It can't be signed from here").
    setUnheard(false);
    const record = pressed.current?.record ?? null;
    if (record !== null) {
      const listed = await asPressed(() => fetchViewerStagedWrites(client));
      if (listed.kind !== "success") {
        end();
        unanswered(listed);
        return false;
      }
      if (editedElsewhere(record, remembered.writes, listed.value)) {
        end();
        setElsewhere(true);
        return false;
      }
    }
    attempt.current = null;
    return true;
  };

  const signTheEdit = async () => {
    if (state === null) return;
    setBusy(true);
    setHeld(false);
    closeWhatIsOpen();

    // AFTER NO WORD BACK the question is the signed batch's alone
    // (EditCompose.md:89), asked as it was pressed: nothing is read or rebuilt
    // from the form first, so no fault of those steps and no change that
    // reached the form meanwhile can keep it from being asked.
    if (noWord.current && attempt.current !== null && pressed.current !== null) {
      if (!(await retired(attempt.current, attempt.current.intent, pressed.current.expected))) return;
      if (!signable()) {
        end();
        return;
      }
    }

    // NOT READY IS NO EDIT, NEVER ONE WITHOUT ITS PICTURES (EditCompose.md:67):
    // the record re-states the whole gallery, so a prepare short of a picture
    // takes that picture away for good. Whatever route came here, none is sent.
    const sent = postEditInput(state);
    if (sent === null) {
      end();
      return;
    }

    // The L1 ids of the post and of every cited node the edit touches,
    // read before anything is staged: the batch is checked against them,
    // and against the acts card, before its first pre-signature (intent.ts).
    const touched = stagedChanges({
      recordStaged: state.recordStaged,
      recordName: "",
      loadedTags: state.loadedTags,
      tags: state.tags,
      loadedReferences: state.loadedReferences,
      references: state.references,
    });
    const cited = touched.references.flatMap((change) => (change.kind === "reference" ? [change.reference] : []));
    const graphIds = await asPressed(() =>
      fetchGraphIds(client, [
        postId,
        ...touched.references.map((change) => change.reference.targetId),
      ]),
    );
    if (graphIds.kind !== "success") {
      end();
      const dead = unlandedCitation(graphIds, cited);
      if (dead !== null) setRefusedCitation(dead);
      else unanswered(graphIds);
      return;
    }
    const postGraphId = graphIdOf(graphIds.value, postId);
    // The record's payload is complete state: every carried-over placement
    // is held to the digests of the asset it names, read back by id, since
    // no gallery read selects them; the bytes the edit uploaded are held to
    // the digests this device computed (payload-expectation.ts).
    let record: ExpectedWrite | null = null;
    if (state.recordStaged) {
      const known = await asPressed(() => fetchKnownMedia(client, keptMediaIds(state.gallery)));
      if (known.kind !== "success") {
        end();
        unanswered(known);
        return;
      }
      const ledger = new Map([...known.value, ...addedLedger(state.gallery)]);
      // The pick on screen is the pick the batch is checked against.
      record = postEdit(postGraphId, contentExpectation(postId, sent, "post", ledger), sent.pDirected);
    }
    const expected = editExpectation(postGraphId, record, touched, graphIds.value);
    const intent = intentOf({
      record: state.recordStaged ? sent : null,
      tags: touched.tags,
      references: touched.references,
    });

    // RETRY ASKS THE SAME SIGNING AGAIN (SigningAfterClose.md:27,
    // EditCompose.md:79): the batch this edit prepared, never a second prepare
    // beside it — the server refuses a second edit while the first is in
    // flight, and a second citation would be summed with the first.
    if (attempt.current !== null && !(await retired(attempt.current, intent, expected))) return;

    const writes: StagedWriteView[] = [];
    let recordId: string | null = null;
    const citations = new Map<string, ReferenceDraft>();
    const perTag: Record<number, string> = {};
    const perReference: Record<number, string> = {};
    let general: string | null = null;
    let writeRule = false;
    // An answered fault of the whole edit refuses it whole, never one chip: its
    // line in the fault's slot (NetworkError.md:13-19).
    let notThrough: string | null = null;
    const refused = (errors: Parameters<typeof firstRefusalMessage>[0]) => {
      if (errors.some((error) => error.code === "WRITE_RULE_FAILED")) writeRule = true;
      notThrough = notThrough ?? wholeActLine(errors);
      return firstRefusalMessage(errors, "The server refused this write.");
    };

    // THE RECORD IS PREPARED FIRST, and a refused record stops the batch: no
    // tag or citation is staged for an edit the server will not take.
    let recordRefused = false;
    if (state.recordStaged) {
      const prepared = await asPressed(() => preparePostEdit(client, sent));
      if (prepared.kind === "failed") {
        end();
        unanswered(prepared);
        return;
      }
      if (prepared.kind === "refused" && refusedAt(prepared.errors, "id")) {
        // ONE EDIT IN FLIGHT (EditCompose.md:157-159): a refusal at the post's
        // id holds the edit where the edit's own read finds the post or its
        // last edit unlanded — never the bug notice, never Retry, everything
        // chosen kept. A removed post is the same code's other meaning.
        const read = await readStanding();
        const reading = readingOf(read);
        if (reading === "settling") {
          end();
          holdSettling();
          return;
        }
        if (reading === "removed") {
          // REMOVED WHILE THE EDIT STOOD OPEN (EditCompose.md:161): nothing of
          // the edit can be tried again, so it closes onto the post's page,
          // whose cached post the read has just marked removed. It names where
          // the edit began, as a taken edit's landing does (PostDetail.md:75).
          end();
          if (pressersTab()) router.push(postPageHref(postId, pageFrom));
          return;
        }
        if (reading === "unread") {
          end();
          unanswered(read);
          return;
        }
      }
      if (prepared.kind === "refused") {
        recordRefused = true;
        general = refused(prepared.errors);
      } else {
        recordId = prepared.value.writes[0]?.id ?? null;
        writes.push(...prepared.value.writes);
      }
    }

    for (const change of recordRefused ? [] : touched.tags) {
      const prepared = await asPressed(() =>
        prepareTag(client, {
          target: postId,
          name: change.tag.name,
          // Withdrawing is a Tag act at (0,0) (hashtag.md §4).
          ...signedValues(change),
        }),
      );
      if (prepared.kind === "failed") {
        end();
        unanswered(prepared);
        return;
      }
      if (prepared.kind === "refused") {
        // A refused NAME reads as the picker's own line for it (TagPickerRefused).
        const coded = refused(prepared.errors);
        const message = prepared.errors.some(refusesTagName) ? tagNameRefusal(change.tag.name) : coded;
        const index =
          change.kind === "tag" ? state.tags.findIndex((tag) => tag.name === change.tag.name) : -1;
        if (index >= 0) perTag[index] = message;
        else general = general ?? message;
      } else {
        writes.push(...prepared.value);
      }
    }
    for (const change of recordRefused ? [] : touched.references) {
      const prepared = await asPressed(() =>
        change.kind === "reference"
          ? prepareReference(client, {
              artifact: postId,
              target: change.reference.targetId,
              relevance: change.reference.relevance,
              support: change.reference.support,
            })
          : prepareReferenceWithdrawal(client, {
              artifact: postId,
              target: change.reference.targetId,
            }),
      );
      if (prepared.kind === "failed") {
        end();
        unanswered(prepared);
        return;
      }
      if (prepared.kind === "refused") {
        if (change.kind === "reference" && refusedAt(prepared.errors, "target")) {
          const dead = await askUnlandedCitation(readGraphIds, [change.reference]);
          if (dead !== null) {
            end();
            setRefusedCitation(dead);
            return;
          }
        }
        const message = refused(prepared.errors);
        const index =
          change.kind === "reference"
            ? state.references.findIndex(
                (reference) => reference.targetId === change.reference.targetId,
              )
            : -1;
        if (index >= 0) perReference[index] = message;
        else general = general ?? message;
      } else {
        if (change.kind === "reference") {
          for (const write of prepared.value) citations.set(write.id, change.reference);
        }
        writes.push(...prepared.value);
      }
    }

    if (writeRule) {
      end();
      setWriteRuleRefused(true);
      return;
    }
    if (notThrough !== null) {
      end();
      setFault(notThrough);
      return;
    }
    if (general !== null || Object.keys(perTag).length > 0 || Object.keys(perReference).length > 0) {
      end();
      setTagErrors(perTag);
      setReferenceErrors(perReference);
      setRefusal(general);
      return;
    }
    // THE COUNT THE SIGNING PREPARED IS THE ONE THE FOOT READ, or nothing is
    // signed: the held press drops and the foot says so (EditCompose.md).
    if (writes.length !== count) {
      end();
      setCountChanged(true);
      return;
    }

    if (!maySign()) return;

    // The batch is remembered BEFORE it is signed, so a press after a signing
    // that did not answer asks this one again (same-signing.ts).
    attempt.current = { node: postId, writes: writes.map((write) => write.id), intent };
    pressed.current = pressedNow({
      record: recordId,
      cited: citations,
      expected,
      account: standingPress.current?.hold.owner ?? null,
    });
    await settle(await signer.sign(writes, expected));
  };

  /**
   * THE POST OPENS WITH THE EDIT SETTLING (EditCompose.md:133). The page
   * paints first from the cache and holds a later read that differs as a
   * newer version (`detail-freeze.ts`) — so a cache still holding the post as
   * this edit read it would open the version before the edit and keep the edit
   * behind `Edited since you opened it`. The author's read serves the edit in
   * flight, and a query's answer is normalized onto the cached post (Apollo
   * Client, "Caching in Apollo Client", data normalization), so the post is
   * read again before the page opens. Best effort: a read that fails opens the
   * page all the same, whose own read then answers. Busy stays up until the
   * page replaces the edit, so nothing signs twice meanwhile.
   *
   * The landing says it is one (`edited`): the page an edit lands on is no
   * seeing (jakob 2026-12-16; `post-view.tsx`).
   *
   * The batch is let go of last, so a landing that throws still knows it.
   *
   * Under another account, or none, or in a tab no longer its author's, nothing
   * moves and nothing is said, and the post opens once its author is back in the
   * edit (`taken-elsewhere.ts`; SignOutConfirm.md:41).
   */
  const openWithTheEdit = async () => {
    await bestEffort("post edit: reading the post again", () =>
      asPressed(() => fetchPostDetail(client, postId), PUBLIC_READ),
    );
    const owner = standingPress.current?.hold.owner ?? null;
    if (owner !== null && !pressersTab()) {
      setUnheard(false);
      closeWhatIsOpen();
      end();
      takenAway.keep(owner, postId);
      return;
    }
    land();
  };

  const readGraphIds = (ids: readonly string[]) => asPressed(() => fetchGraphIds(client, ids));

  /** What one signing of the batch answered, read onto the edit. */
  const settle = async (results: readonly WriteResult[]) => {
    if (results.every((result) => result.kind === "done")) {
      await openWithTheEdit();
      return;
    }
    // WHAT BECAME OF THE APPROVAL COMES FIRST (NetworkError.md:11): while it
    // may have gone through, no other answer of the batch may free the edit. A
    // signing with no answer whose own read gets none either may have, too
    // (EditCompose.md:85); an answered fault keeps its own line (:79).
    const approval = await approvalReading(results, fateOf, noWord.current);
    if (approval === "taken") {
      await openWithTheEdit();
      return;
    }
    if (approval === "noWordBack" || (approval === "unknown" && (noWord.current || results.some(unheardOf)))) {
      setUnheard(true);
      setBusy(false);
      return;
    }
    // A lock that stood goes here: the server holds no approval of the batch out.
    setUnheard(false);
    const batch = pressed.current;
    if (batch?.record && recordExpired(results, batch.record)) {
      // A read that does not answer proves nothing: the line below stands, and
      // its Retry asks again before anything is prepared.
      const listed = await asPressed(() => fetchViewerStagedWrites(client));
      const mine = attempt.current?.writes ?? [];
      if (listed.kind === "success" && editedElsewhere(batch.record, mine, listed.value)) {
        setElsewhere(true);
        setBusy(false);
        return;
      }
    }
    if (batch !== null) {
      const dead = await askUnlandedCitation(readGraphIds, refusedCitations(results, batch.cited));
      if (dead !== null) {
        setRefusedCitation(dead);
        setBusy(false);
        return;
      }
    }
    // An answered fault says its own line, never the no-answer one, and a
    // refused act its own notice (EditCompose.md:137, :147).
    const answered = sealFaultOfResults(results, []);
    const codes = results.flatMap((result) =>
      result.kind === "refused" ? result.errors.map((error) => error.code) : [],
    );
    if (answered.kind === "writeRule") setWriteRuleRefused(true);
    else if (answered.kind === "bug" && codes.every((code) => code === "BAD_INPUT" || code === "NOT_FOUND")) {
      // The notice says that nothing was signed, so an expiry, a limit or a
      // lost answer is not its case. Nor is a post removed, or a last change
      // still settling, which refuse BAD_INPUT here as they do at the prepare
      // (EditCompose.md:161, :165).
      const read = codes.includes("BAD_INPUT") ? await readStanding() : null;
      const reading = read === null ? "other" : readingOf(read);
      if (reading === "settling") holdSettling();
      else if (reading === "removed") {
        if (pressersTab()) router.push(postPageHref(postId, pageFrom));
      }
      // The read is part of the press, so its answer words the fault
      // (EditCompose.md:77, :79).
      else if (reading === "unread" && read !== null) setFault(outcomeFaultLine(read) ?? NO_ANSWER_LINE);
      else setBug(true);
    } else if (answered.kind === "notThrough") setFault(answered.line);
    // The server's word that the signing expired is an answer (NetworkError.md:5, :63).
    else setFault(expiredWhole(results) ? NOT_THROUGH_LINE : NO_ANSWER_LINE);
    setBusy(false);
  };

  /**
   * A STEP OF THE SIGNING THREW, on this device and with no answer to read: the
   * edit ends in its fault with Retry (EditCompose.md:79, NetworkError.md:7), never in a commit
   * that signs for good. Before a batch is remembered nothing was signed. After,
   * its approval may be out, so the server is asked first: taken closes the edit
   * as signed, and one it cannot rule out reads no word back.
   */
  const brokeOff = async (cause: unknown) => {
    reportFault("post edit: signing", cause);
    // The lock's own line stands, and its Retry asks again.
    if (noWord.current) {
      end();
      return;
    }
    const remembered = attempt.current;
    if (remembered !== null) {
      const fates = await readFates(fateOf, remembered.writes);
      if (fates.some((fate) => fate === "unconfirmed" || fate === "unknown")) {
        setUnheard(true);
        end();
        return;
      }
      if (fates.every((fate) => fate === "taken")) {
        await openWithTheEdit();
        return;
      }
    }
    setFault(NOT_THROUGH_LINE);
    end();
  };

  /** The press is over: signed, refused, or let go before it signed. */
  const endPress = () => {
    standingPress.current?.hold.release();
    standingPress.current = null;
  };

  const submit = async () => {
    if (standingPress.current !== null) standingPress.current.waits = false;
    try {
      await signTheEdit();
    } catch (cause) {
      try {
        await brokeOff(cause);
      } catch (again) {
        // The server took it and the close itself threw: never a free edit.
        reportFault("post edit: closing a signed edit", again);
        setUnheard(true);
        end();
      }
    } finally {
      endPress();
    }
  };

  // Signing is the side effect: the last upload landing releases the held
  // press into `submit`, which takes it over as `busy` (it clears `held`). It
  // starts as a task of its own, as the network answer it waits on is. A crop
  // standing open holds it too: its pictures are the author's until Next sends
  // them up, and the arrow drops the press (`leaveCrop`). A change of the account
  // lets a held press go at once: nothing signs for it once its presser is back.
  useEffect(() => {
    if (!held) return;
    const letGo = standingPress.current?.hold.still() !== true;
    if (!letGo && (cropping !== null || pendingUploads > 0 || failedUploads > 0)) return;
    const release = setTimeout(() => {
      if (standingPress.current?.hold.still() !== true) {
        letHeldPressGo();
        return;
      }
      const counted = count === pressedCount.current;
      if (counted && pressable) {
        void submit();
        return;
      }
      // The author changed the edit inside the hold, to another count than the
      // one pressed or into a form the commit rests over: nothing is prepared
      // and nothing open closes. Only a moved count has a line of its own.
      setHeld(false);
      if (!counted) setCountChanged(true);
    }, 0);
    return () => clearTimeout(release);
    // `submit` reads the state it is handed this render; the press is the
    // trigger, the upload counts and the crop are what release it, and the
    // count and what a press takes are what it is held to.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [held, cropping, pendingUploads, failedUploads, count, pressable, account]);

  if (loaded.kind === "loading" || state === null) {
    if (loaded.kind === "failed") {
      return (
        <main className="mx-auto flex w-full max-w-2xl flex-col gap-4 px-6 pb-6 pt-3">
          <TransportError testId="post-edit-load-failed" />
        </main>
      );
    }
    if (loaded.kind === "missing") {
      return (
        <main className="mx-auto flex w-full max-w-2xl flex-col gap-4 px-6 pb-6 pt-3">
          <p role="alert" data-testid="post-edit-not-found">
            This post no longer resolves.
          </p>
        </main>
      );
    }
    return (
      <main className="mx-auto flex w-full max-w-2xl flex-col gap-4 px-6 pb-6 pt-3">
        <p>Loading…</p>
      </main>
    );
  }

  const press = async () => {
    if (takenAway.waits) {
      takenAway.give();
      return;
    }
    if (settling.held || elsewhere || signing || pressing.current) return;
    // Retry after no word back asks about the batch as it was signed, whatever
    // the edit has become since.
    if (!noWord.current && !pressable) return;
    // Another account's press is not this edit's (SignOutConfirm.md:79).
    if (!openersTurn()) return;
    pressedCount.current = count;
    setCountChanged(false);
    setRefusal(null);
    setFault(null);
    setBug(false);
    setRefusedCitation(null);
    setTagErrors({});
    setReferenceErrors({});
    // THE KEY-ABSENT SEAL: nothing is staged or signed without the key.
    pressing.current = true;
    setAsking(true);
    endPress();
    const mine = { hold: holdAccount(), waits: false };
    standingPress.current = mine;
    try {
      const keyHere = keyOnDevice !== false && (await store.actorKey()) !== null;
      if (!maySign()) return;
      if (!keyHere) {
        setKeyAbsent(true);
        return;
      }
      // NOTHING SIGNS BEFORE THE LAST BYTE LANDS: the press is held, and the
      // effect above releases it (EditCompose.md).
      if (!noWord.current && (uploadsPending(state.gallery) > 0 || editClaims(state.gallery) === null)) {
        mine.waits = true;
        setHeld(true);
      } else await submit();
    } finally {
      if (!mine.waits && standingPress.current === mine) endPress();
      pressing.current = false;
      setAsking(false);
    }
  };

  const retryUploads = () => {
    for (const asset of editUploads(state.gallery)) {
      if (asset.upload.kind !== "failed") continue;
      started.current.delete(asset.id);
      dispatch({ type: "upload", id: asset.id, upload: { kind: "waiting" } });
    }
  };

  // `+ Add pictures` / `+ Add pictures or a video`: the batch is screened
  // file by file against the body it would join — the cap of ten, the
  // pictures-or-one-video grammar, the formats nothing here reads — and what
  // is refused says why on the media row, never in a dialog (EditCompose.md).
  const addMedia = async (files: readonly File[]) => {
    const outcome = await screenPick(
      files,
      { hasVideo: isClipBody(state), count: state.gallery.length },
      POST_SCALE,
    );
    if (outcome.refusals.length > 0) setRefusals((current) => [...current, ...outcome.refusals]);
    if (outcome.accepted.length === 0) return;
    if (outcome.kind === "video") {
      // THE WORDS EDIT'S VIDEO PATH IS NOT BUILT (EditWords.md: "its face is
      // chosen on the cover step before the edit takes it") — said on the row
      // rather than taken half-way. Named in the lane report.
      setRefusals((current) => [
        ...current,
        ...outcome.accepted.map((file) => ({
          id: newComposeId(),
          name: file.name,
          reason: VIDEO_AT_EDIT,
          file,
        })),
      ]);
      return;
    }
    setCropping({
      kind: "pictures",
      assets: outcome.accepted.map(pickedAsset),
      focused: 0,
      shape: state.shape ?? "tall",
      locked: state.shape !== null,
    });
  };

  const describingPicture =
    describing === null ? undefined : state.gallery.find((picture) => pictureId(picture) === describing);
  const clip = clipOf(state.gallery);
  // One X, on the edit and on its crop: Close while it signs and while no word
  // is back (EditCompose.md:85, :189), else what leaving does.
  const leaveLabel = asking || signing || unheard ? "Close" : EDIT_LEAVE_LABEL;

  /**
   * THE CROP'S ARROW: its picture is let go of, and with it a press held under
   * the crop. Nothing is prepared or signed; the author presses again (jakob
   * 2026-12-24, question 104).
   */
  const leaveCrop = () => {
    setCropping(null);
    setHeld(false);
  };
  const cropScreen =
    cropping === null ? null : (
      <main
        data-testid={cropping.kind === "pictures" ? "post-edit-crop" : "post-edit-cover-crop"}
        className={`mx-auto flex ${PINNED_FLOOR} w-full max-w-2xl flex-col bg-surface text-on-surface`}
      >
        <HeaderBar
          title={cropping.kind === "pictures" ? "Crop" : "The cover"}
          // One stage back: the edit as it was left, the pictures unused.
          backLabel="Back to the edit"
          onBack={leaveCrop}
          onLeave={leave}
          leaveLabel={leaveLabel}
          testId="post-edit-crop-header"
          // The registered ComposeCrop and CoverCrop screens name their band.
          node={{ path: cropping.kind === "pictures" ? "composeCrop.header" : "coverCrop.header" }}
        />
        {cropping.kind === "pictures" ? (
          <CropStep
            assets={cropping.assets}
            previews={previews}
            shape={cropping.shape}
            locked={cropping.locked}
            focused={cropping.focused}
            // The shape changes around each picture, as compose's does
            // (`reshape`; the wizard's `shape` action).
            onShape={(shape, stageWidth) => {
              if (shape === cropping.shape) return;
              const to = POST_SHAPES[shape].ratio;
              setCropping({
                ...cropping,
                shape,
                assets: cropping.assets.map((asset) => ({
                  ...asset,
                  crop: reshape(asset.crop, to, stageWidth),
                })),
              });
            }}
            onFocus={(focused) => setCropping({ ...cropping, focused })}
            onCrop={(id, crop: Crop) =>
              setCropping({
                ...cropping,
                assets: cropping.assets.map((asset) => (asset.id === id ? { ...asset, crop } : asset)),
              })
            }
            onNext={() => {
              if (signingOut) return;
              // The edit comes back with the pictures on its row, and their
              // cropped exports start uploading (ComposeCrop.md).
              dispatch({ type: "addPictures", assets: cropping.assets, shape: cropping.shape });
              setCropping(null);
            }}
            testIdPrefix="post-edit"
            node={{ path: "composeCrop" }}
          />
        ) : (
          <CoverCrop
            src={previews[cropping.asset.id] ?? ""}
            ratio={coverRatio(clip?.ratio ?? null)}
            crop={cropping.asset.crop}
            onCrop={(crop) => setCropping({ kind: "cover", asset: { ...cropping.asset, crop } })}
            onNext={() => {
              if (signingOut) return;
              // The cover is set, and the cover row that asked for it is back
              // (CoverCrop.md): its cropped export starts uploading.
              dispatch({ type: "cover", cover: cropping.asset });
              setCropping(null);
            }}
            testIdPrefix="post-edit"
          />
        )}
      </main>
    );

  const pickerScreen =
    picking === null ? null : (
      <main
        data-testid="post-edit-picker"
        className={`mx-auto flex ${PINNED_PAGE} w-full max-w-2xl flex-col bg-surface text-on-surface`}
      >
        {picking === "tags" ? (
          <TagPicker
            tags={state.tags}
            onTags={(tags) => {
              if (!signingOut) dispatch({ type: "tags", tags });
            }}
            onDone={() => setPicking(null)}
            origin="post"
          />
        ) : (
          <ReferencePicker
            references={state.references}
            onReferences={(references) => {
              if (!signingOut) dispatch({ type: "references", references });
            }}
            onDone={() => setPicking(null)}
            origin="post"
          />
        )}
      </main>
    );

  return (
    <>
      {cropScreen ?? pickerScreen ?? (
        <PostEditView
          state={state}
          previews={previews}
          count={count}
          tagErrors={tagErrors}
          referenceErrors={referenceErrors}
          busy={busy}
          held={held}
          settling={settling.held}
          slow={slow}
          countChanged={countChanged}
          writeRuleRefused={writeRuleRefused}
          bug={bug}
          onReport={openReport}
          onDiscard={() => setConfirmingDiscard(true)}
          keyAbsent={keyAbsent}
          refusal={refusal}
          fault={fault ?? (unheard && !signing ? NO_WORD_BACK_LINE : null)}
          elsewhere={elsewhere}
          locked={unheard}
          leaveLabel={leaveLabel}
          refusedCitation={refusedCitation}
          onRemoveRefusedCitation={(targetId) => {
            // Unstaged as its × unstages it: it never stood, so nothing is withdrawn.
            setRefusedCitation(null);
            dispatch({
              type: "references",
              references: state.references.filter((reference) => reference.targetId !== targetId),
            });
          }}
          refusals={refusals}
          onTitle={(title) => dispatch({ type: "title", title })}
          onDescription={(description) => dispatch({ type: "description", description })}
          onWords={(words) => dispatch({ type: "words", words })}
          // A pair's sheet can stand open over the signing, past the form's own lock.
          onTags={(tags) => {
            if (!signingOut) dispatch({ type: "tags", tags });
          }}
          onReferences={(references) => {
            if (!signingOut) dispatch({ type: "references", references });
          }}
          onOpenTagPicker={() => setPicking("tags")}
          onOpenReferencePicker={() => setPicking("references")}
          onUndoTag={(name) =>
            dispatch({ type: "tags", tags: undoTagWithdrawal(state.loadedTags, state.tags, name) })
          }
          onUndoReference={(targetId) =>
            dispatch({
              type: "references",
              references: undoReferenceWithdrawal(state.loadedReferences, state.references, targetId),
            })
          }
          onManagePictures={() => setSheet("pictures")}
          onAddMedia={(files) => void addMedia(files)}
          onDismissRefusal={(id) => setRefusals((current) => current.filter((one) => one.id !== id))}
          onRetryUploads={retryUploads}
          onRemoveFailed={() => {
            for (const asset of editUploads(state.gallery)) {
              if (asset.upload.kind === "failed") dispatch({ type: "removePicture", id: asset.id });
            }
          }}
          onRemoveClip={() => {
            if (clip !== undefined) dispatch({ type: "removePicture", id: clip.mediaId });
          }}
          onDescribeClip={() => {
            if (clip !== undefined) setDescribing(clip.mediaId);
          }}
          onPickCover={(file) => setCropping({ kind: "cover", asset: pickedAsset(file) })}
          onRemoveCover={() => dispatch({ type: "cover", cover: null })}
          onOpenSensitive={() => setSheet("sensitive")}
          backingRawSum={backingRawSum}
          onOpenBacking={() => setSheet("backing")}
          onOpenActs={() => setSheet("acts")}
          onHelp={() => setHelp(HELP_TOPICS.editing)}
          onWriteRuleHelp={() => setHelp(HELP_TOPICS.whySigningWaitsAtEdit)}
          onWriteRuleNotNow={() => setWriteRuleRefused(false)}
          onSign={() => void press()}
          backLabel={began.label}
          onLeave={leave}
          keyCard={
            <EditKeyAbsentNotice
              onHelp={() => setHelp(HELP_TOPICS.yourKey)}
              onNotNow={() => setKeyAbsent(false)}
              restoreFrom={`/compose?post=${encodeURIComponent(postId)}${from === null ? "" : `&from=${encodeURIComponent(from)}`}&${RESUME_EDIT}=1`}
              onRestore={() => holdEditForRestore(editHoldKey(postId), state)}
              testIdPrefix="post-edit"
            />
          }
        />
      )}
      {/* Discard keeps nothing: the edit's state lives in this route alone, and
          leaving unmounts it — the post stands as it was. */}
      <DiscardConfirm
        open={confirmingDiscard}
        subject="edit"
        onKeepWriting={() => setConfirmingDiscard(false)}
        onDiscard={discard}
        testId="post-edit-discard-confirm"
      />
      <ActsSheet
        open={sheet === "acts"}
        rows={rows}
        onClose={() => setSheet(null)}
        onHelp={() => setHelp(HELP_TOPICS.howSigningWorks)}
        testId="post-edit-acts"
      />
      {/* EditPad: mounted per opening, so it opens at the edit's own pick and
          Cancel has nothing to put back. Set stages the pick; nothing signs
          before Sign the edit, and a Set at 0.00 asks nothing (EditPad.md). */}
      {sheet === "backing" && (
        <BackingEditPad
          open
          pick={state.pick}
          rawSum={backingRawSum}
          onSet={(pick) => {
            if (!signingOut) dispatch({ type: "pick", pick });
            setSheet(null);
          }}
          onClose={() => setSheet(null)}
          onHelp={() => setHelp(HELP_TOPICS.yourBackingOnYourPost)}
          testId="post-edit-backing-pad"
        />
      )}
      <PickedSheet
        open={sheet === "pictures"}
        onClose={() => setSheet(null)}
        items={state.gallery.map((picture) => ({
          id: pictureId(picture),
          src: previews[pictureId(picture)] ?? null,
          altText: pictureAltText(picture),
          described: pictureAltText(picture).trim() !== "",
        }))}
        onDescribe={(id) => setDescribing(id)}
        onRemove={(id) => {
          if (signingOut) return;
          // The last picture leaving closes the sheet onto the words edit.
          if (state.gallery.length === 1) setSheet(null);
          dispatch({ type: "removePicture", id });
        }}
        onMove={(from, to) => {
          if (!signingOut) dispatch({ type: "movePicture", from, to });
        }}
        testId="post-edit-picked-sheet"
        node={{ path: "postEdit.pickedSheet" }}
      />
      <DescribeSheet
        open={describingPicture !== undefined}
        onClose={() => setDescribing(null)}
        src={
          describing === null
            ? null
            : describingPicture?.kind === "kept" && describingPicture.video
              ? describingPicture.coverUrl
              : (previews[describing] ?? null)
        }
        value={describingPicture === undefined ? "" : pictureAltText(describingPicture)}
        onChange={(altText) => {
          if (describing !== null && !signingOut) dispatch({ type: "describe", id: describing, altText });
        }}
        video={describingPicture?.kind === "kept" && describingPicture.video}
        testId="post-edit-describe"
      />
      <SensitiveSheet
        open={sheet === "sensitive"}
        reason={state.sensitiveReason}
        onDone={(next) => {
          if (signingOut) return;
          dispatch({ type: "sensitive", sensitive: next.sensitive });
          dispatch({ type: "sensitiveReason", reason: next.sensitiveReason });
          setSheet(null);
        }}
        onClose={() => setSheet(null)}
        onHelp={() => setHelp(HELP_TOPICS.markingAsSensitive)}
        testIdPrefix="post-edit"
      />
      {help && <HelpDialog open topic={help} onClose={() => setHelp(null)} testId="post-edit-help" />}
      {reportLayer}
    </>
  );
}
