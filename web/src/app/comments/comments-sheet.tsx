"use client";

// THE COMMENTS SHEET IS THE ONE COMMENTS SURFACE (jakob 2026-09-15).
//
// A post's thread used to be a region of the post page, reading out of the
// detail's own state — which made it unraisable anywhere the detail was not
// already loaded. The count on a feed card raises THIS, the same full-function
// thread the detail's count raises: reply, the comment's ⋮ and the edit, license and
// report it holds, and
// the branches a reader unfolds.
//
// SO THE THREAD OWNS ITSELF. The surfaces underneath stay presentational: they
// say which post's count was tapped and whether the sheet is up, and nothing
// else. Everything the thread is — its page, its expanded branches, its two
// composers and the sheets those raise — lives here, so both doors get the
// same surface rather than two that drift.
//
// A BRANCH IS A COUNT UNTIL SOMEONE ASKS (Q49). The read carries no replies at
// all; `CommentConnection.totalCount` draws the "View n replies" line, and
// unfolding one is its own request.
//
// THE COMPOSER TAKES THE SCREEN, AND GIVES IT BACK WHOLE. See `depart` and
// `restoring` below: the return is two values — where the reader was, and
// which branch has to be standing when they get back — and it is a property of
// THIS surface, so it reads the same raised from the feed as from the detail.
// Both composers take it: a reply and an edit alike put what was just written
// in front of its author (jakob 2026-09-15, Q6).

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useEffectEvent, useRef, useState } from "react";
import { useApolloClient } from "@apollo/client/react";

import {
  CONTENT_PAGE_SIZE,
  fetchCommentChain,
  fetchCommentReplies,
  fetchPostComments,
  fetchThreadComment,
  isPending,
  type CommentView,
  type PostView,
  type ReplyView,
} from "@/lib/api/content-api";
import { appendDeduped } from "@/lib/api/pagination";
import type { Outcome } from "@/lib/api/outcome";
import { fetchHeldOpinions, type HeldOpinionView } from "@/lib/api/opinions-api";
import { fetchCitingArtifacts, type CitingArtifactView } from "@/lib/api/references-api";
import { identityStore, type IdentityStore } from "@/lib/identity/store";
import { useKeyOnDevice } from "@/lib/identity/use-key-on-device";
import { PUBLIC_READ } from "@/lib/session/guard";
import { useActiveAccountId, useAuthPhase } from "@/lib/session/provider";
import { heldReplyTarget } from "@/lib/compose/reply-hold";
import { commentEditHoldKey, peekHeldEdit } from "@/lib/compose/edit-restore-hold";
import type { HeldCommentEdit } from "@/app/posts/[id]/edit/comment-editor";
import { ActorChip, MonogramAvatar } from "@/lib/ui/actor-chip";
import { Button, buttonClassName } from "@/lib/ui/button";
import { Card } from "@/lib/ui/card";
import { instance, part, testAttributes, type DataNode } from "@/lib/ui/data-node";
import type { License } from "@/lib/license";
import { PendingMarker } from "@/lib/ui/pending-marker";
import { useMeasureEffect } from "@/lib/ui/measure-effect";
import {
  ANCHOR_ATTRIBUTE,
  driftOf,
  measureAnchors,
  placeOf,
  topOfAnchor,
  type ScrollPlace,
} from "@/lib/ui/scroll-pin";
import { bodyIsSensitive, payloadIsRedacted, removalReason } from "@/lib/content/body";
import {
  BodyRegion,
  PostMedia,
  hasMedia,
  removalWhen,
  sensitiveSignature,
} from "@/lib/ui/post-media";
import { withRemoval, type Removal } from "@/lib/api/removal-api";
import { RemovedPlaceholder } from "@/lib/ui2/media/removed-placeholder";
import { RemoveConfirm } from "@/lib/ui2/remove-confirm";
import { shortTimestamp } from "@/lib/ui/timestamp";
import { TopicsLine } from "@/lib/ui/topics-line";
import type { ReplyTarget } from "@/lib/compose/reply-wizard";
import { BottomSheet } from "@/lib/ui2/bottom-sheet";
import { CitedBySheet } from "@/lib/ui2/cited-by-sheet";
import { RefsSheet } from "@/lib/ui2/refs-sheet";
import { useReferencesOnOpen } from "@/lib/references/use-references-on-open";
import { useSheetBeneathAsk } from "@/lib/legal/left-screen";
import { backFor, commentsOrigin, parseCommentsOrigin, postPageHref, threadReturnOrigin } from "@/lib/ui/back-origin";
import {
  holdThread,
  NO_DOOR,
  releaseThread,
  type HeldThread,
  type ThreadBeneathAsk,
  type ThreadDoor,
} from "./thread-memory";
import { leaveThreadOverList } from "./thread-over-list";
import { appendPage, placeReached, placeRow, readThrough, weave, type RowPage, type ThreadOrder } from "./thread-rows";
import { useBorrowedFace } from "./borrowed-face";
import { OpinionsSheet } from "@/lib/ui2/opinions-sheet";
import { LicenseSheet } from "@/lib/ui2/license-sheet";
import { MenuSheet, OverflowTrigger, menuSheetNodes, type MenuItem } from "@/lib/ui2/overflow-menu";
import { REPORTED } from "@/lib/ui2/post-menu-host";
import { ReportConfirm, useReportCommit } from "@/lib/ui2/report-confirm";
import { sendReport } from "@/lib/api/report-api";
import { COMMENT_SETTLING } from "@/lib/compose/comment-edit-door";
import { COMMENT_LOCKED, useReaderIsApplicant } from "@/lib/session/reader-state";
import { useAuthGuard } from "@/lib/session/runtime";
import { StageHost } from "@/lib/ui2/media/stage-host";
import { commentTarget, ReplyWizard } from "@/app/posts/[id]/reply/reply-wizard-view";
import { CommentEditor } from "@/app/posts/[id]/edit/comment-editor";
import { StanceControl } from "@/lib/ui/stance-control";
import { JoinPrompt } from "@/lib/ui/join-prompt";
import { EditKeyAbsentNotice, KEY_ABSENT_TITLE } from "@/lib/ui/key-absent-notice";
import { useCoversSurface } from "@/lib/ui2/covering-layer";
import { DIALOG_SURFACE_BOX } from "@/lib/ui2/dialog-surface";
import { HELP_TOPICS, HelpDialog } from "@/lib/ui2/help-dialog";
import { useScrimPress } from "@/lib/ui2/sheet-drag";
import { RowLine } from "@/lib/ui/row-line";
import { RowLineSlot, SettlingSlot, WithRowLineSlot } from "@/lib/ui/row-line-slot";
import { RemovalLine } from "@/lib/removal/removal-line";
import { hideRow, hiddenPersonOf } from "@/lib/hidden/hide-row";
import { useCommentCounts, useHiddenSet } from "@/lib/hidden/provider";
import { useSavedWrites } from "@/lib/saved/provider";
import { useHostSnack } from "@/lib/saved/save-row";
import { REPORT_COMMENT_TITLE, commentMenuItems } from "@/lib/ui2/comment-menu";
import { Snackbar } from "@/lib/ui/snackbar";
import { TransportError, type TransportFault } from "@/lib/ui/transport-error";
import { mentionsInText } from "@/lib/ui/names";
import { WRITTEN } from "@/lib/ui/written";

/** Any node of the thread tree — a comment or a nested reply. */
type ThreadComment = CommentView | ReplyView;

/** One comment's reply thread as expanded past the prefetched page. */
type ReplyThread = {
  items: readonly ThreadComment[];
  endCursor: string | null;
  hasMore: boolean;
  loading: boolean;
  failed: boolean;
};

/**
 * The thread is two levels deep on screen: a comment, and its replies
 * indented once (design/readme.md §13, 2026-08-28, and the canonical
 * `CommentCard`, which sets exactly this — matched by Android's
 * `PostDetailScreen.kt` since PR #574). Anything deeper flattens into that
 * one reply level; the @handle it answers is already part of the reply's
 * own content, prefilled by the composer, not generated here. design.md §6
 * still says three levels; it predates the ruling (design/backlog.md item
 * 26 tracks that lag).
 */
const MAX_INDENT_DEPTH = 1;

/**
 * The comment's stacked terms sheet: `CommentLicense` registers under
 * `postDetail`, over the thread (design/readme.md round 10), whichever
 * surface raised the thread.
 */
const COMMENT_LICENSE_SHEET: DataNode = { path: "postDetail.licenseSheet" };

/** The comment's tags-and-references sheet over the thread (CommentRefsSheet.md:3). */
const COMMENT_REFS_SHEET: DataNode = { path: "postDetail.refsSheet" };

/** The one menu sheet over the thread, and its rows: the detail's `postDetail.menuSheet`. */
const THREAD_MENU = menuSheetNodes("postDetail");

/** How many pages a landing reads, of the thread or of one branch, before it settles. */
const LANDING_PAGES = 10;

/** A reader who has not scrolled the thread is at its top. */
const TOP: ScrollPlace = { offset: 0, anchorId: null, anchorTop: 0 };

/** What the thread hands the wizard when "Add a comment" is pressed. */
function postTarget(post: PostView): ReplyTarget {
  const name = post.author?.displayName.value?.trim();
  const handle = post.author?.handle ?? "";
  return {
    id: post.id,
    kind: "post",
    label: post.title.value?.trim() || "this post",
    authorHandle: handle,
    authorName: name && name !== "" ? name : handle,
    avatarUrl: post.author?.avatar?.url ?? null,
    snippet: post.description.value ?? post.content.value ?? "",
  };
}

/**
 * How many replies a comment's branch holds, across every page (Q49).
 *
 * `totalCount` is cursor-independent and counted under the same
 * `includePending` filter that would serve the edges, so the collapsed line
 * promises exactly what unfolding delivers.
 */
function replyCount(comment: ThreadComment): number {
  return comment.replies.totalCount;
}

/**
 * What the sheet has to be given back when a composer hands the screen over.
 *
 * TWO VALUES, because one cannot restore the return. The place is where the
 * reader was reading; `unfolding` names the comment whose branch has to be
 * open for the new words to be on screen — the parent a reply hangs under, or
 * the parent of an edited reply — since a branch is behind a collapsed count
 * until it is asked for, and a refetch alone would land the reader on a thread
 * that looks unchanged. Null is content at the top level, already in view.
 */
type Return = { place: ScrollPlace; unfolding: string | null };

/** One level of a landing: the rows read, and whether the comment it is after stands among them. */
type Level<R> = { rows: RowPage<R>; stands: boolean; byHand: boolean };

/**
 * STANDS ONE COMMENT IN ITS LIST (ReplyEntry.md:67, :69). The list is read page
 * by page until the comment is in it. Where the first page does not hold it,
 * the comment is read by its id: a hidden person's is in no page at all, so
 * the walk ends at the place it belongs, and it is set there. A comment that
 * does not answer `parent` is no row of this list (a link can name anything).
 */
async function standIn<R extends ThreadComment>(
  id: string,
  parent: string,
  order: ThreadOrder,
  page: (after: string | null) => Promise<Outcome<RowPage<R> | null>>,
  byId: (id: string) => ReturnType<typeof fetchThreadComment>,
): Promise<Level<R | CommentView>> {
  let items: readonly (R | CommentView)[] = [];
  let endCursor: string | null = null;
  let hasNextPage = true;
  let row: CommentView | null = null;
  for (let read = 0; read < LANDING_PAGES && hasNextPage; read += 1) {
    const next = await page(endCursor);
    if (next.kind !== "success" || next.value === null) break;
    items = appendDeduped(items, next.value.items);
    ({ endCursor, hasNextPage } = next.value);
    if (items.some((other) => other.id === id)) {
      return { rows: { items, endCursor, hasNextPage }, stands: true, byHand: false };
    }
    if (read === 0) {
      const found = await byId(id);
      if (found.kind === "success" && found.value?.target === parent) row = found.value.comment;
    }
    if (row !== null && placeReached(items, row, order)) break;
  }
  return row === null
    ? { rows: { items, endCursor, hasNextPage }, stands: false, byHand: false }
    : { rows: { items: placeRow(items, row, order), endCursor, hasNextPage }, stands: true, byHand: true };
}

export function CommentsSheet({
  open,
  onOpenChange,
  onClosed,
  post,
  store = identityStore,
  onCount,
  refreshToken = 0,
  landOn = null,
  landAgain = 0,
  aimReply = false,
  node,
  from = null,
  overDetail = false,
  overList = false,
  holdList,
  resume = null,
  resumeEdit = null,
}: {
  /**
   * A comment's edit opening again over this thread, back from the restore
   * begun at its key-absent seal (CommentEdit.md, its last line; G5c): the
   * edit the editor held (`edit-restore-hold.ts`) names the comment and where
   * it hangs, and the editor takes back its changes.
   */
  resumeEdit?: string | null;
  /**
   * The origin the thread's host was opened with. Every door out of the
   * thread carries it inside the comments origin (`commentsOrigin`), so the
   * way back returns to the post opened with it.
   */
  from?: string | null;
  /** The host is the post's own detail (`thread-memory.ts`'s `overDetail`). */
  overDetail?: boolean;
  /**
   * The host is a list and `from` its token: the way back of the thread's doors
   * is that list, the sheet over it (`thread-over-list.ts`).
   */
  overList?: boolean;
  /** Holds the list as it stands, as a door out of the thread is followed. */
  holdList?: () => void;
  /**
   * The thread as the reader left it by one of its doors, on their way back
   * (`recallThread`): the sheet rises on it — its page, its unfolded branches,
   * the reader's place — instead of reading the thread afresh.
   */
  resume?: HeldThread | null;
  /**
   * The registered thread on a registered screen (`postDetail.threadSheet`,
   * round 24): the sheet, each comment a `commentCard` keyed by the comment's
   * id, and the ONE menu sheet every comment's ⋮ raises, which wears the
   * detail's `postDetail.menuSheet` (seam 094 item 64).
   */
  node?: DataNode;
  open: boolean;
  /**
   * Raised and dropped. The sheet drives this itself as well as the surface
   * does: it yields the screen to a composer and takes it back, and both
   * halves of that are this one flag.
   */
  onOpenChange: (open: boolean) => void;
  /** The reader closed the sheet, as against its composer taking the screen. */
  onClosed?: () => void;
  /** The post whose thread this is — whichever surface's count was tapped. */
  post: PostView;
  /** Test injection, for the composer this sheet opens. */
  store?: IdentityStore;
  /**
   * THE COUNT THE CARD SHOWS IS THIS THREAD'S LENGTH. The card reads it with
   * the post and the thread is read here, so a reply that landed moved one
   * number and not the other: the reply appeared and the count above it did
   * not. Every read hands the thread's own total back, and the surface shows
   * that instead of the one it arrived with.
   */
  onCount?: (total: number) => void;
  /**
   * The surface's own re-pull. A thread binds once per post — which is what
   * keeps unfolded branches across a trip to the composer — so without this a
   * reader who pulled the page to refresh still raised the thread as it stood
   * before the pull.
   */
  refreshToken?: number;
  /**
   * A comment to land on (Saved.md "tap a comment's row"): once the thread is
   * read, it pages and unfolds until that comment stands, then scrolls to it.
   */
  landOn?: string | null;
  /** How often that same comment was asked for again: each ask lands on it anew. */
  landAgain?: number;
  /**
   * The landing came from a comment card's comment glyph (FeedKinds.md): once
   * the comment stands, the reply composer opens aimed at it.
   */
  aimReply?: boolean;
}) {
  const client = useApolloClient();
  const router = useRouter();
  const viewerId = useActiveAccountId();
  const phase = useAuthPhase();
  const applicant = useReaderIsApplicant();
  const guard = useAuthGuard();
  const guestFace = useBorrowedFace(phase === "signedOut");

  // BACK THROUGH ONE OF THE THREAD'S DOORS (design/readme.md: "back from
  // wherever it led returns the screen with its sheet up, at the sheet's
  // offset, its expanded branches still expanded"): the sheet mounts on the
  // thread as it was left — its page, its unfolded branches, the reader's
  // place — bound to it already, so nothing reads it afresh, and the return
  // below puts the reader back in their place.
  const held = resume !== null && resume.postId === post.id ? resume : null;
  const [comments, setComments] = useState<readonly CommentView[]>(held?.comments ?? []);
  const [endCursor, setEndCursor] = useState<string | null>(held?.endCursor ?? null);
  const [hasMore, setHasMore] = useState(held?.hasMore ?? false);
  const [loading, setLoading] = useState(held === null);
  const [loadingMore, setLoadingMore] = useState(false);
  const [transportFault, setTransportFault] = useState<TransportFault | null>(null);

  // BOTH DOORS OPEN THE SAME WIZARD (ReplyEntry via=5 and via=7): "Reply" on a
  // comment pre-targets that comment, "Add a comment" at the foot of the thread
  // pins the post. What differs is the target, so that is all this holds — the
  // words, the pictures, the topics, the citations and the stance all live in
  // the wizard's own machine, and nothing of a discarded comment survives here.
  // A reply back from the restore begun at its seal opens its wizard again,
  // over this thread, on the target it was written to (`reply-hold.ts`).
  const [replying, setReplying] = useState<ReplyTarget | null>(() => heldReplyTarget(viewerId, post.id));
  const keyOnDevice = useKeyOnDevice(store);
  // The reply asked for while this browser has no key, or has not said yet.
  const [replyAsked, setReplyAsked] = useState<ReplyTarget | null>(null);
  const [commentSigned, setCommentSigned] = useState(false);
  const { snack: menuSnack, notify, dismiss: dismissMenuSnack } = useHostSnack();
  const writes = useSavedWrites();
  const hidden = useHiddenSet();
  const counts = useCommentCounts();
  // A guest's Save is asked to join first (GuestGate.md:5).
  const [joinOpen, setJoinOpen] = useState(false);
  // THE LICENSE IS NEVER A STATE OF THE CARD (`ReaderPostMenu.jsx:27-29`): one
  // sheet for the thread, raised by whichever comment's menu row asked for it.
  // The license it shows outlives the `open` flag so the block does not blank
  // out mid-exit. Raised from inside the thread it is always a sheet over a
  // sheet, `stacked` (design/readme.md:2364) — the post's own row raises the
  // page's copy instead, which is not this one.
  const [licenseShown, setLicenseShown] = useState<License | null>(null);
  const [licenseOpen, setLicenseOpen] = useState(false);
  // The comment's ⋮ row, same rule: over the thread, so always stacked.
  // Which comment's list is up, and its rows once the read lands (null while
  // it is out, so the empty line never shows before the answer does).
  const [citedBy, setCitedBy] = useState<{
    readonly node: string;
    readonly artifacts: readonly CitingArtifactView[] | null;
  } | null>(null);
  // The comment's other ⋮ door, `Opinions on this` (CommentOpinionsEmpty.md):
  // the same sheet the post's line raises, titled for a comment, stacked.
  const [opinionsOn, setOpinionsOn] = useState<{
    readonly node: string;
    readonly opinions: readonly HeldOpinionView[] | null;
  } | null>(null);
  // THE COMMENT'S TAGS-AND-REFERENCES SHEET (CommentRefsSheet.md:3): its
  // line's counts raise it over the thread, stacked, the thread beneath its
  // wash. The comment it lists is held from the tap; the rows are read by id
  // as it rises (`useReferencesOnOpen`), the card carrying only the count.
  // The comment outlives the `open` flag, as the license's does, so the
  // sheet's rows do not blank out mid-exit.
  const [refsFor, setRefsFor] = useState<ThreadComment | null>(null);
  const [refsOpen, setRefsOpen] = useState(false);
  const refsCited = useReferencesOnOpen({
    open: refsOpen,
    node: { kind: "Comment", id: refsFor?.id ?? "" },
    count: refsFor?.referenceCount ?? 0,
  });
  // THE OWN COMMENT'S THINK-TWICE DIALOG (CommentRemoveConfirm), raised by its
  // menu's Remove over the thread, the thread still where the menu was opened.
  const [removing, setRemoving] = useState<ThreadComment | null>(null);
  // THE ONE MENU SHEET: every comment's ⋮ raises the same sheet, holding the
  // rows of the comment it was raised for (seam 094 item 64) — and where that
  // comment hangs, which its Edit row hands the editor.
  const [menuFor, setMenuFor] = useState<{ comment: ThreadComment; parentId: string | null } | null>(null);
  // THE COMMENT'S REPORT CONFIRM, stacked over the thread (CommentMenu.md:29):
  // the comment it names is held from the tap, as the removal's is.
  const [reporting, setReporting] = useState<ThreadComment | null>(null);
  const [reportAsked, setReportAsked] = useState(false);
  // Stable, so the snackbar's own timer is not restarted by every render of
  // the thread underneath it.
  const dismissCommentSigned = useCallback(() => setCommentSigned(false), []);

  // Reply threads expanded past their prefetched page, keyed by comment.
  const [replyThreads, setReplyThreads] = useState<Record<string, ReplyThread>>(() => ({ ...held?.branches }));
  // The inline comment edit — the affordance renders on own comments only.
  // The editor owns its own state (`CommentEditor`); the thread holds only
  // which comment it is on, and where the return lands (Q6).
  const [editing, setEditing] = useState<{
    comment: ThreadComment;
    /** The comment this one hangs under, or null at the top level. */
    parentId: string | null;
    /** The edit opens back from its restore, its changes as they were. */
    resume?: boolean;
  } | null>(() => {
    if (resumeEdit === null) return null;
    const held = peekHeldEdit<HeldCommentEdit>(commentEditHoldKey(resumeEdit));
    return held === null ? null : { comment: held.comment as ThreadComment, parentId: held.parentId, resume: true };
  });
  const composing = replying !== null || editing !== null;

  // ---- where the reader was -----------------------------------------------

  // The scrolling body of the sheet, which is the scroller the thread moves in
  // — not the page under it, which never scrolls while the sheet is up.
  const bodyRef = useRef<HTMLDivElement | null>(null);
  // Kept current as the reader scrolls, so departing costs no render. It is a
  // PLACE, not an offset: the return lands into a thread that is still
  // arriving — a refetched page, a branch unfolding — and every one of those
  // lands above what the reader was reading and shoves it (`scroll-pin.ts`).
  const place = useRef<ScrollPlace>(held?.place ?? TOP);
  const [restoring, setRestoring] = useState<Return | null>(
    held === null ? null : { place: held.place, unfolding: null },
  );

  // ---- hidden people --------------------------------------------------------

  // A HIDDEN PERSON'S COMMENT STANDS OUT OF THE THREAD WITH EVERY REPLY UNDER
  // IT, nothing marking where it stood (ReplyEntry.md:61), and it leaves at the
  // tap (CommentMenu.md:11) — so it is a matter of drawing: its row stays in
  // the state, in its place, which is how `Undo` brings it back at the tap
  // too (:51). The API leaves hidden people out of the pages for its part;
  // `weave` keeps the rows a fresh read no longer brings.
  //
  // THE DOOR IS THE ONE EXCEPTION (ReplyEntry.md:67-71): the comment the thread
  // was opened at and those it hangs under stand whoever wrote them, by id, so
  // the same person's other comments stay out.
  const [door, setDoor] = useState<ThreadDoor>(held?.door ?? NO_DOOR);
  // The same door for the reads in flight, which outlive the render they left.
  const doorNow = useRef(door);
  const setTheDoor = useCallback((next: ThreadDoor) => {
    doorNow.current = next;
    setDoor(next);
  }, []);
  // A tap sets the door by its state alone (`hideFromThread`).
  useMeasureEffect(() => {
    doorNow.current = door;
  }, [door]);
  const isHidden = useCallback(
    (comment: ThreadComment) => comment.author != null && hidden.has(comment.author.id),
    [hidden],
  );
  /** Whether a held row outlives a read that did not bring it. */
  const keeps = useCallback(
    (comment: ThreadComment) => isHidden(comment) || doorNow.current.reached.has(comment.id),
    [isHidden],
  );
  // An `Undo` that did not go through brings back the comment the hide was made
  // from, carrying its line, as the feed does (FeedHidden.md:13).
  const stands = (comment: ThreadComment) =>
    !isHidden(comment) || door.reached.has(comment.id) || hidden.failure(comment.id) !== null;

  /** Read the reader's place off the body, as it stands right now. */
  const measurePlace = useCallback(() => {
    const scroller = bodyRef.current;
    if (scroller === null) return;
    place.current = placeOf(scroller.scrollTop, measureAnchors(scroller));
  }, []);

  // A CLOSED DIALOG IS `display: none`, and the browser drops the offset it
  // was holding — so the place has to be taken before the sheet goes down,
  // not read back off the body afterwards.
  const depart = useCallback(() => {
    measurePlace();
    onOpenChange(false);
  }, [measurePlace, onOpenChange]);

  useEffect(() => {
    const scroller = bodyRef.current;
    if (scroller === null || !open) return;
    let ticking = false;
    const onScroll = () => {
      if (ticking) return;
      ticking = true;
      // Measured on the way past rather than on unmount: one measurement per
      // frame is cheaper than a render, and a mobile browser may never run an
      // unmount at all.
      requestAnimationFrame(() => {
        measurePlace();
        ticking = false;
      });
    };
    scroller.addEventListener("scroll", onScroll, { passive: true });
    return () => scroller.removeEventListener("scroll", onScroll);
  }, [open, measurePlace]);

  // ---- the thread's own read ----------------------------------------------

  /**
   * A branch, unfolded from nothing.
   *
   * Only ever called straight after a read, which clears every expansion but
   * the door's — so the branch starts empty, or on the door's rows, and this
   * needs none of the paging state the reader-driven expand below reads.
   */
  const unfoldFresh = useCallback(
    (commentId: string) => {
      setReplyThreads((current) => ({
        ...current,
        [commentId]: {
          items: current[commentId]?.items ?? [],
          endCursor: null,
          hasMore: false,
          loading: true,
          failed: false,
        },
      }));
      void guard.run(() => fetchCommentReplies(client, commentId), PUBLIC_READ).then((outcome) => {
        setReplyThreads((current) => ({
          ...current,
          [commentId]:
            outcome.kind === "success"
              ? {
                  items: weave<ThreadComment>(current[commentId]?.items ?? [], outcome.value.items, keeps),
                  endCursor: outcome.value.endCursor,
                  hasMore: outcome.value.hasNextPage,
                  loading: false,
                  failed: false,
                }
              : {
                  items: current[commentId]?.items ?? [],
                  endCursor: null,
                  hasMore: false,
                  loading: false,
                  failed: true,
                },
        }));
      });
    },
    [client, guard, keeps],
  );

  // The latest reporter, held rather than closed over: `read` is what the
  // bind effect depends on, so a caller's inline lambda must not be able to
  // make it a new function and send the thread round again.
  const reportCount = useRef(onCount);
  useEffect(() => {
    reportCount.current = onCount;
  }, [onCount]);

  /** The thread's own total, up to whatever surface is showing it. */
  const report = useCallback(
    (total: number) => {
      reportCount.current?.(total);
      counts.report(post.id, post.comments.totalCount, total);
    },
    [counts, post],
  );
  const reportNow = useRef(report);
  useEffect(() => {
    reportNow.current = report;
  }, [report]);

  // Which hidden set the rows on screen were read under. The API serves a
  // thread and its counts per reader, so rows read under another set are read
  // again (`the thread, read again`, below).
  const [readUnder, setReadUnder] = useState(held?.readUnder ?? hidden.membership);

  const read = useCallback(
    (unfold: string | null = null) => {
      setLoading(true);
      const under = hidden.membership;
      // The hidden set's own first read, where it is still out: the thread
      // waits for it rather than showing a hidden person and taking them away.
      const known = hidden.status === "reading" ? hidden.ensure() : Promise.resolve(true);
      void Promise.all([guard.run(() => fetchPostComments(client, post.id), PUBLIC_READ), known]).then(([outcome]) => {
        setLoading(false);
        if (outcome.kind !== "success") {
          // The thread is what failed, so the fault reads where the thread is
          // — inside the sheet, over the surface below.
          setTransportFault("refresh");
          return;
        }
        setTransportFault(null);
        const thread = outcome.value;
        setReadUnder(under);
        setComments((current) => weave<CommentView>(current, thread?.items ?? [], keeps));
        setEndCursor(thread?.endCursor ?? null);
        setHasMore(thread?.hasNextPage ?? false);
        if (thread) reportNow.current(thread.total);
        // A page is a snapshot, not a live view (api-spec.md): the refetched
        // thread is a new set of nodes, so unfolded branches start over rather
        // than hanging off ids this page may not carry. THE DOOR'S STAY: what
        // it opened may be in no page a reader could unfold again.
        const { reached } = doorNow.current;
        setReplyThreads((current) =>
          Object.fromEntries(Object.entries(current).filter(([parent]) => reached.has(parent))),
        );
        const again = new Set([...reached].slice(0, -1));
        if (unfold !== null) again.add(unfold);
        for (const parent of again) unfoldFresh(parent);
      });
    },
    [client, guard, post.id, unfoldFresh, hidden, keeps],
  );

  // WHICH THREAD THIS IS. One sheet answers whichever count was tapped, so it
  // binds by post: a second raise of the same thread keeps what is already on
  // screen — the branches a reader unfolded included — and a raise of a
  // different one starts over. The read waits for the raise, because a thread
  // nobody asked for is a page nobody reads.
  const bound = useRef<string | null>(held?.postId ?? null);
  // The reader closed the sheet: raised again, it is the thread as its count
  // opens it, and no door's (ReplyEntry.md:61). A composer's return is the
  // same opening still.
  const dismissed = useRef(false);
  useEffect(() => {
    if (!open || !dismissed.current) return;
    dismissed.current = false;
    setTheDoor({ ...doorNow.current, reached: new Set() });
  }, [open, setTheDoor]);
  useEffect(() => {
    if (!open || bound.current === post.id) return;
    bound.current = post.id;
    setTheDoor(NO_DOOR);
    setComments([]);
    setEndCursor(null);
    setHasMore(false);
    setReplyThreads({});
    setTransportFault(null);
    place.current = TOP;
    read();
  }, [open, post.id, read, setTheDoor]);

  // THE SURFACE'S PULL REACHES THE THREAD. Zero is the token nobody pulled
  // with, so a first composition does not read on top of the bind above.
  const pulled = useRef(refreshToken);
  useEffect(() => {
    if (refreshToken === pulled.current) return;
    pulled.current = refreshToken;
    if (bound.current === post.id) read();
  }, [refreshToken, post.id, read]);

  // PUT THE READER BACK, AND HOLD THEM THERE WHILE THE THREAD LANDS. The
  // refetch and the unfolding branch both arrive after the sheet is back up,
  // and both change what sits above the reader — so this re-corrects on every
  // landing, against the anchor rather than the bare offset, and lets go only
  // once the branch the reply landed in is standing.
  useMeasureEffect(() => {
    if (restoring === null || !open || loading || comments.length === 0) return;
    const scroller = bodyRef.current;
    if (scroller === null) return;
    const target = restoring.place;
    scroller.scrollTop = target.offset;
    const drift = driftOf(target, topOfAnchor(scroller, target.anchorId));
    if (drift !== 0) scroller.scrollTop += drift;
    measurePlace();
    const branch = restoring.unfolding;
    if (branch === null || replyThreads[branch]?.loading === false) setRestoring(null);
  }, [restoring, open, loading, comments, replyThreads, measurePlace]);

  // ---- landing on a comment -----------------------------------------------

  // THE THREAD OPENS LANDED ON THE COMMENT (jakob 2026-10-01; Saved.md). A
  // reply sits behind its parent's collapsed count, and its top-level
  // ancestor may be pages down the thread, so the landing walks the chain up,
  // pages the thread until the top of it arrives, unfolds each branch on the
  // way down, and only then scrolls. Each step is bounded: a chain it cannot
  // finish lands on the deepest comment it could open.
  //
  // A HIDDEN PERSON'S COMMENT LANDS TOO (ReplyEntry.md:67, :69): each comment of
  // the chain stands whoever wrote it, set in its place where no page brings
  // it (`standIn`).
  const landedOn = useRef<{ readonly comment: string; readonly ask: number } | null>(null);
  const [landing, setLanding] = useState(false);
  const [landingAt, setLandingAt] = useState<string | null>(null);
  // Where the landing came to rest — what an aimed reply opens on.
  const landedAt = useRef<string | null>(null);
  useEffect(() => {
    if (!open || landOn === null || loading) return;
    if (landedOn.current?.comment === landOn && landedOn.current.ask === landAgain) return;
    landedOn.current = { comment: landOn, ask: landAgain };
    void (async () => {
      setLanding(true);
      const chain = await guard.run(() => fetchCommentChain(client, landOn), PUBLIC_READ);
      const ids = chain.kind === "success" ? chain.value : [];
      const byId = (id: string) => guard.run(() => fetchThreadComment(client, id), PUBLIC_READ);
      const placedByHand = (id: string) =>
        setTheDoor({ ...doorNow.current, placed: new Set([...doorNow.current.placed, id]) });
      // Named before their rows arrive, so none is drawn without its door.
      if (ids.length > 0) setTheDoor({ reached: new Set(ids), placed: new Set() });
      let deepest: string | null = null;
      for (const [at, id] of ids.entries()) {
        const parent = ids[at - 1];
        if (parent === undefined) {
          const page = (after: string | null) => guard.run(() => fetchPostComments(client, post.id, after), PUBLIC_READ);
          const level = await standIn(id, post.id, "newestFirst", page, byId);
          const { items, endCursor: cursor, hasNextPage } = level.rows;
          if (level.byHand) placedByHand(id);
          if (items.length > 0) {
            setComments((current) => weave<CommentView>(current, items, keeps));
            setEndCursor(cursor);
            setHasMore(hasNextPage);
          }
          if (!level.stands) break;
        } else {
          const page = (after: string | null) => guard.run(() => fetchCommentReplies(client, parent, after), PUBLIC_READ);
          const level = await standIn(id, parent, "oldestFirst", page, byId);
          if (level.byHand) placedByHand(id);
          setReplyThreads((current) => ({
            ...current,
            [parent]: {
              items: weave<ThreadComment>(current[parent]?.items ?? [], level.rows.items, keeps),
              endCursor: level.rows.endCursor,
              hasMore: level.rows.hasNextPage,
              loading: false,
              failed: false,
            },
          }));
          if (!level.stands) break;
        }
        deepest = id;
      }
      setLanding(false);
      if (deepest !== null) setLandingAt(deepest);
    })();
  }, [open, landOn, landAgain, loading, client, guard, post.id, keeps, setTheDoor]);

  // The comment stands once its branch has rendered: scroll it into the
  // sheet's view and hand it focus, so the reader lands where they asked to.
  useMeasureEffect(() => {
    if (landingAt === null) return;
    const scroller = bodyRef.current;
    const target = scroller?.querySelector<HTMLElement>(`[${ANCHOR_ATTRIBUTE}="${landingAt}"]`);
    if (!target) return;
    target.scrollIntoView?.({ block: "start" });
    target.setAttribute("tabindex", "-1");
    target.focus({ preventScroll: true });
    landedAt.current = landingAt;
    setLandingAt(null);
  }, [landingAt, comments, replyThreads]);

  // ---- the thread, read again ----------------------------------------------

  // A HIDE OR AN UNHIDE THE SERVER HAS TAKEN PUTS WHAT IT SERVED OUT OF DATE:
  // the rows, each `View N replies` and the thread's own count (ReplyEntry.md:63).
  // The screen has already answered at the tap; this brings the numbers and
  // the rows the server now serves under it, wherever the hide was made.
  //
  // THE THREAD STAYS AS IT STANDS: every list is read as far as it was loaded
  // and swapped whole, its branches unfolded (ReplyEntry.md:19), the reader's
  // place held.
  //
  // OLD ROWS AND NEW PAGES NEVER MIX. It starts only while nothing else is out,
  // hides included, and whatever changes a row meanwhile — a page, a branch, a
  // removal, another hide — ends this effect's run, whose answer is then
  // dropped, and starts it over what stands now. A read that fails leaves the
  // thread as it was, its hidden people out all the same.
  const { membership, settled } = hidden;
  const resting =
    settled &&
    !loading &&
    !loadingMore &&
    !landing &&
    transportFault !== "refresh" &&
    !Object.values(replyThreads).some((branch) => branch.loading);
  useEffect(() => {
    if (!open || !resting || readUnder === membership || bound.current !== post.id) return;
    let ended = false;
    /** The held list's last row the server serves this reader, and how many pages it may lie down. */
    const extent = (rows: readonly ThreadComment[]) =>
      [rows.findLast((row) => !keeps(row))?.id ?? null, Math.ceil(rows.length / CONTENT_PAGE_SIZE) + LANDING_PAGES] as const;
    void (async () => {
      const [thread, ...branches] = await Promise.all([
        readThrough(async (after) => {
          const outcome = await guard.run(() => fetchPostComments(client, post.id, after), PUBLIC_READ);
          return outcome.kind === "success" ? outcome.value : null;
        }, ...extent(comments)),
        ...Object.entries(replyThreads).map(async ([parent, branch]) => {
          const again = await readThrough(async (after) => {
            const outcome = await guard.run(() => fetchCommentReplies(client, parent, after), PUBLIC_READ);
            return outcome.kind === "success" ? outcome.value : null;
          }, ...extent(branch.items));
          return [
            parent,
            again === null
              ? branch
              : {
                  items: weave<ThreadComment>(branch.items, again.rows.items, keeps),
                  endCursor: again.rows.endCursor,
                  hasMore: again.rows.hasNextPage,
                  loading: false,
                  failed: false,
                },
          ] as const;
        }),
      ]);
      if (ended || thread === null) return;
      const rows = weave<CommentView>(comments, thread.rows.items, keeps);
      measurePlace();
      setReadUnder(membership);
      setComments(rows);
      setEndCursor(thread.rows.endCursor);
      setHasMore(thread.rows.hasNextPage);
      setReplyThreads(Object.fromEntries(branches));
      if (rows.length > 0) setRestoring({ place: place.current, unfolding: null });
      reportNow.current(thread.last.total);
    })();
    return () => {
      ended = true;
    };
  }, [open, resting, readUnder, membership, comments, replyThreads, client, guard, post.id, keeps, measurePlace]);

  const onLoadMore = async () => {
    if (loadingMore || !hasMore) return;
    setLoadingMore(true);
    const outcome = await guard.run(() => fetchPostComments(client, post.id, endCursor), PUBLIC_READ);
    setLoadingMore(false);
    if (outcome.kind !== "success") {
      setTransportFault("append");
      return;
    }
    if (outcome.value === null) return;
    setTransportFault(null);
    const next = outcome.value;
    setComments((current) =>
      appendPage<CommentView>(current, next.items, doorNow.current.placed, "newestFirst"),
    );
    setEndCursor(next.endCursor);
    setHasMore(next.hasNextPage);
  };

  const onLoadMoreReplies = async (comment: ThreadComment) => {
    // A branch starts EMPTY now (Q49): the thread read carries counts, not
    // pages, so the first unfold is the first read of these nodes.
    const seeded = replyThreads[comment.id] ?? {
      items: [],
      endCursor: null,
      hasMore: false,
      loading: false,
      failed: false,
    };
    if (seeded.loading) return;
    setReplyThreads((current) => ({
      ...current,
      [comment.id]: { ...seeded, loading: true, failed: false },
    }));
    const outcome = await guard.run(
      () => fetchCommentReplies(client, comment.id, seeded.endCursor),
      PUBLIC_READ,
    );
    setReplyThreads((current) => ({
      ...current,
      [comment.id]:
        outcome.kind === "success"
          ? {
              items: appendPage<ThreadComment>(
                seeded.items,
                outcome.value.items,
                doorNow.current.placed,
                "oldestFirst",
              ),
              endCursor: outcome.value.endCursor,
              hasMore: outcome.value.hasNextPage,
              loading: false,
              failed: false,
            }
          : { ...seeded, loading: false, failed: true },
    }));
  };

  // ---- the doors out, and the way back -----------------------------------

  /**
   * THE ORIGIN EVERY DOOR OUT OF THE THREAD CARRIES (TagPage.md:91: `Back to
   * the comments` from a comment's chips in the thread; ProfileOther.md:113:
   * from the comments sheet): the post, the comment the door was taken from,
   * and the host's own origin, which the way back keeps.
   */
  const doorFrom = (commentId: string) => commentsOrigin(post.id, commentId, from, overList);

  /**
   * A DOOR FOLLOWED OUT OF THE THREAD HOLDS IT (`thread-memory.ts`), so the way
   * back raises it as it was left. Every such door is a link carrying the
   * comments origin — the chips, the author, the rows of the sheets the
   * thread raises — so the press is read where it lands, on the way down,
   * before the route changes: the link's own `from` names the comment.
   */
  const holdOnDoor = (event: React.MouseEvent) => {
    const target = event.target;
    if (!(target instanceof Element)) return;
    const link = target.closest("a[href]");
    if (link === null) return;
    holdForDoor(link.getAttribute("href") ?? "");
  };

  const threadAsLeft = (anchor: string): HeldThread => {
    // Down, the sheet keeps the place taken as it went (`depart`).
    if (open) measurePlace();
    return {
      reader: viewerId,
      postId: post.id,
      anchor,
      via: from,
      overDetail,
      comments,
      endCursor,
      hasMore,
      branches: replyThreads,
      door,
      readUnder,
      place: place.current,
    };
  };

  /** Hold the thread for a door whose route carries this thread's comments origin. */
  const holdForDoor = (href: string) => {
    const query = href.indexOf("?");
    if (query < 0) return;
    const origin = parseCommentsOrigin(new URLSearchParams(href.slice(query + 1)).get("from"));
    if (origin === null || origin.postId !== post.id || origin.via !== from) return;
    if (overList) {
      holdList?.();
      leaveThreadOverList({ reader: viewerId, from, postId: post.id, commentId: origin.commentId });
    }
    // A thread not read yet is nothing to hold: the way back reads it.
    if (comments.length === 0 && (loading || transportFault !== null)) return;
    holdThread(threadAsLeft(origin.commentId));
  };

  // The guest's ask over the thread comes back over the thread (GuestGate.md:35).
  useSheetBeneathAsk((): ThreadBeneathAsk | null =>
    open ? { post, thread: loading || transportFault !== null ? null : threadAsLeft("") } : null,
  );

  /**
   * A ⋮ ROW THAT LEAVES THE THREAD (Cite in a new post), and the page a removed
   * comment's edit closes onto. The menu's rows are built during render, so a
   * row may not read the thread's refs itself: the press names its route here,
   * and the effect below holds the thread, the removal's mark in it by then,
   * and follows the route (react.dev, "Referencing values with refs", `useEffectEvent`).
   * A fresh object per press, so the same row pressed again is a new press.
   */
  const [rowDoor, setRowDoor] = useState<{ readonly route: string } | null>(null);
  const followRowDoor = useEffectEvent((route: string) => {
    holdForDoor(route);
    router.push(route);
  });
  useEffect(() => {
    if (rowDoor !== null) followRowDoor(rowDoor.route);
  }, [rowDoor]);

  /**
   * Both doors into the cited-by sheet from here are one door: a comment's ⋮
   * row. It is raised from inside the thread, so it always stacks.
   */
  const openCitedBy = (nodeId: string) => {
    setCitedBy({ node: nodeId, artifacts: null });
    void guard.run(() => fetchCitingArtifacts(client, nodeId), PUBLIC_READ).then((outcome) => {
      if (outcome.kind !== "success") return;
      // A later door may have raised another comment's list meanwhile.
      setCitedBy((current) =>
        current?.node === nodeId ? { node: nodeId, artifacts: outcome.value } : current,
      );
    });
  };

  /** The comment's `Opinions on this` row: raised from inside the thread, so it stacks. */
  const openOpinions = (nodeId: string) => {
    setOpinionsOn({ node: nodeId, opinions: null });
    void guard.run(() => fetchHeldOpinions(client, nodeId), PUBLIC_READ).then((outcome) => {
      if (outcome.kind !== "success") return;
      setOpinionsOn((current) =>
        current?.node === nodeId ? { node: nodeId, opinions: outcome.value } : current,
      );
    });
  };

  const openLicense = (license: License) => {
    setLicenseShown(license);
    setLicenseOpen(true);
  };

  /**
   * THE THREAD YIELDS TO THE COMPOSER (ReplyEntry via=5 and via=7 advance to
   * `ReplyCompose`). The wizard and the editor are full-focus surfaces over
   * the page, so a sheet left open behind one would be a second surface
   * claiming the screen — and an open sheet is a modal dialog, which would
   * leave the wizard beneath it inert. The reader's place is taken on the way
   * out, because a closed dialog no longer holds one.
   */
  const compose = (target: ReplyTarget) => {
    depart();
    setEditing(null);
    setReplying(target);
  };

  /** The two doors to it, `Add a comment` and `Reply`, and a landing aimed at a reply. */
  const openComposer = (target: ReplyTarget) => {
    // A GUEST IS ASKED OVER THE SHEET, never bounced (ReplyEntry.md:23,
    // GuestGate.md:3); AN APPLICANT IS TOLD, NEVER THE COMPOSER (ReplyEntry.md:25;
    // ruling PR-103): both doors, and a landing aimed at a reply, end here.
    if (phase === "signedOut") {
      setJoinOpen(true);
      return;
    }
    if (applicant) {
      notify(COMMENT_LOCKED);
      return;
    }
    // A REPLY KEEPS NO DRAFT, so with the key elsewhere the notice comes before
    // a word is written (ReplyKeyAbsent.md:3, :5). A press that came before the
    // key was read waits for it.
    if (keyOnDevice !== true) {
      setReplyAsked(target);
      return;
    }
    compose(target);
  };
  // The composer measures the thread's place on its way up (`depart`).
  useMeasureEffect(() => {
    if (replyAsked === null || keyOnDevice !== true) return;
    setReplyAsked(null);
    compose(replyAsked);
  }, [replyAsked, keyOnDevice]);

  // A LANDING THAT CAME FROM A COMMENT CARD'S GLYPH (FeedKinds.md, Saved.md)
  // opens the reply composer aimed at the comment it came to rest on — once.
  const aimed = useRef<string | null>(null);
  useMeasureEffect(() => {
    const at = landedAt.current;
    if (!aimReply || at === null || at !== landOn || aimed.current === at) return;
    const landed =
      comments.find((comment) => comment.id === at) ??
      Object.values(replyThreads)
        .flatMap((thread) => thread.items)
        .find((reply) => reply.id === at);
    if (landed === undefined) return;
    aimed.current = at;
    openComposer(commentTarget(landed));
  }, [landingAt, comments, replyThreads]);

  /** ...AND TAKES ITS PLACE BACK, whole. Both composers' exits land here. */
  const backToThread = (returned: Return) => {
    setReplying(null);
    setEditing(null);
    setRestoring(returned);
    onOpenChange(true);
  };

  /** The thread as it stands now, read again: what it held is older than what was written. */
  const backToReadThread = (unfolding: string | null) => {
    backToThread({ place: place.current, unfolding });
    // A thread held for a way back does not hold what was just written.
    releaseThread(post.id);
    read(unfolding);
  };

  /**
   * A comment or an edit came back signed.
   *
   * The thread refetches rather than merging the new entry into the page it
   * already holds: a page is a snapshot, not a live view (api-spec.md), and
   * the refetched page is what carries the pending marker the fresh write
   * wears. SHOW THE CONTENT THEY JUST WROTE (jakob 2026-09-15) — a reply lands
   * one level down, behind its parent's collapsed count, so `unfolding` names
   * the branch that has to be standing when the reader gets there.
   */
  const landed = (unfolding: string | null) => {
    setCommentSigned(true);
    backToReadThread(unfolding);
  };

  /**
   * The menu's hide row. A hide made here takes EVERY comment of the person out
   * (CommentMenu.md:11), the one a door opened the thread at included, so the
   * door lets go of theirs first; an unhide leaves the door as it is, and its
   * Undo puts back what stood.
   */
  const hideFromThread = (comment: ThreadComment, author: NonNullable<ThreadComment["author"]>) => {
    const row = hideRow({
      set: hidden,
      person: hiddenPersonOf(author),
      origin: comment.id,
      notify,
      onGuest: phase === "signedOut" ? () => setJoinOpen(true) : null,
    });
    return {
      ...row,
      onSelect: () => {
        if (!hidden.has(author.id) && door.reached.size > 0) {
          const theirs = new Set(
            [...comments, ...Object.values(replyThreads).flatMap((branch) => branch.items)]
              .filter((other) => other.author?.id === author.id)
              .map((other) => other.id),
          );
          setDoor({ ...door, reached: new Set([...door.reached].filter((id) => !theirs.has(id))) });
        }
        row.onSelect();
      },
    };
  };

  /**
   * THE COMMENT'S ROWS — the one builder every comment's ⋮ shares
   * (`comment-menu.ts`), its aftermath on this thread's own snackbar. The
   * license terms rise from inside the thread, a sheet over a sheet
   * (`CommentLicense.jsx`, design/readme.md:2364).
   */
  const menuRowsOf = (
    comment: ThreadComment,
    own: boolean,
    parentId: string | null,
    rowNode?: (row: string) => DataNode,
  ): MenuItem[] =>
    commentMenuItems({
      comment,
      writes,
      notify,
      onGuest: phase === "signedOut" ? () => setJoinOpen(true) : null,
      applicant,
      // CITE IS A DOOR OUT OF THE THREAD TOO: the composer it opens carries the
      // thread's origin and leaves back to it (ComposePick.md:3, :9), so the
      // press holds the thread as every other door does.
      citeFrom: doorFrom(comment.id),
      navigate: (route) => setRowDoor({ route }),
      openCitedBy,
      openOpinions,
      openLicense,
      // THE READER'S OWN COMMENT'S MENU (CommentMenuOwn.md:3): Edit and Remove
      // join it. Edit is the one door to the comment's edit — no card carries
      // an Edit button (jakob on #423, seam 304).
      openEdit: own ? () => openEditor(comment, parentId) : undefined,
      openRemove: own ? () => setRemoving(comment) : undefined,
      // A REMOVED COMMENT KEEPS ITS MENU (CommentRemoved.md:9): the own one
      // less Edit and Remove, another's the reader's menu whole.
      removed: payloadIsRedacted(comment),
      // SOMEONE ELSE'S: Report at the tail, its confirm stacked over the thread.
      openReport: () => {
        setReportAsked(true);
        setReporting(comment);
      },
      // HIDE FROM THE THREAD (CommentMenu.md:11): the person's comments leave at
      // the tap (`stands`), and the snackbar answers with Undo. A failure
      // stands on the comment's own row line, keyed by the comment.
      hide: own || comment.author == null ? undefined : hideFromThread(comment, comment.author),
      testIdPrefix: "comment-menu",
      rowNode,
    });

  /**
   * THE COMMIT SENDS THE MAIL (ReportConfirm.md:9-15), the post menu's rule:
   * gone through, the sheet closes and the thread's snackbar says so;
   * otherwise the sheet stays with its line and the snackbar never claims a
   * report.
   */
  const reportCommit = useReportCommit({
    open: reporting !== null,
    close: () => setReporting(null),
    send: (press) => (reporting === null ? null : press.run(() => sendReport(client, reporting.id))),
    onReported: () => {
      setReporting(null);
      notify(REPORTED);
    },
  });
  const closeReport = () => {
    setReporting(null);
    reportCommit.clear();
  };

  /**
   * A REMOVAL TAKEN IN THE THREAD (CommentRemoveConfirm.md:11): the comment's
   * words and pictures give way to the mark in the comment's own place. Only
   * that node changes — the page, the unfolded branches and the reader's place
   * stay exactly as they stand (CommentRemoved.md:15, :19), which is why the
   * thread swaps the one node for its marked self rather than reading again:
   * a re-read starts every branch over.
   */
  const markRemoved = (id: string, removal: Removal) => {
    const mark = <C extends ThreadComment>(comment: C): C =>
      comment.id === id ? withRemoval(comment, removal) : comment;
    setComments((current) => current.map(mark));
    setReplyThreads((current) =>
      Object.fromEntries(
        Object.entries(current).map(([parent, thread]) => [
          parent,
          { ...thread, items: thread.items.map(mark) },
        ]),
      ),
    );
  };

  const openEditor = (comment: ThreadComment, parentId: string | null) => {
    // The editor opens on what the comment actually carries — text and
    // claims alike — so an untouched editor stages nothing (F10). It is
    // the composer's twin surface, so the thread yields to it the same
    // way (see `openComposer`) — but its door is a ROW OF THE ⋮, built
    // during render, so the reader's place was taken when the ⋮ opened (the
    // trigger's `onOpen`): the stacked menu is modal, and nothing scrolls
    // beneath it between that tap and this one.
    onOpenChange(false);
    setEditing({ comment, parentId });
    setReplying(null);
  };

  /**
   * `parentId` is the comment this one hangs under — null at the top level. It
   * is what both returns restore: a reply lands under the comment it answers,
   * and an edited reply is behind its own parent's collapsed count, so either
   * way the branch that has to be standing afterwards is named here.
   */
  const renderComment = (
    comment: ThreadComment,
    depth: number,
    parentId: string | null,
  ): React.ReactNode => {
    const thread = replyThreads[comment.id];
    const replies = (thread?.items ?? []).filter(stands);
    const repliesHaveMore = thread?.hasMore ?? false;
    // Collapsed until a reader asks: the branch is a count on the wire, and
    // the count is all the line needs to promise.
    const branch = replyCount(comment);
    const unopened = thread === undefined && branch > 0;
    const isOwn = viewerId !== null && comment.author?.id === viewerId;
    const edited = comment.updatedAt > comment.createdAt;
    // A REMOVED COMMENT (CommentRemoved.md, CommentRemovedOther.md): it keeps
    // its author, its time and its place in the order, the mark where its
    // words were; it keeps its ⋮ (the own menu less Edit and Remove, or the
    // reader's whole), Reply and the face, and its replies stay under it.
    const removed = payloadIsRedacted(comment);
    const card = node === undefined ? undefined : instance(node, "commentCard", comment.id);
    return (
      <li
        key={comment.id}
        data-testid={`post-comment-${comment.id}`}
        // The card names itself to the return: it is the anchor the reader's
        // place is measured against when the composer hands the screen back
        // (`scroll-pin.ts`).
        {...{ [ANCHOR_ATTRIBUTE]: comment.id }}
        className="flex flex-col gap-3"
        style={{ marginLeft: `${Math.min(depth, MAX_INDENT_DEPTH) * 12}px` }}
      >
        <Card node={card}>
          {/* THE HEADER LINE: the author left, the age right — the same shape
              the post card wears (`CommentCard.jsx:149-155`). Both apps read
              `createdAt` for the Edited comparison and drew none of it. */}
          <div className="flex items-center justify-between gap-2">
            {comment.author && (
              <ActorChip
                handle={comment.author.handle}
                displayName={comment.author.displayName.value}
                avatarUrl={comment.author.avatar?.url}
                testId={`comment-author-${comment.id}`}
                node={part(card, "authorChip")}
                // A door out of the thread: the profile reads `Back to the
                // comments` (ProfileOther.md:113).
                from={doorFrom(comment.id)}
              />
            )}
            {/* THE AGE AND THE ⋮ STAND TOGETHER at the line's end, 12px apart
                (`CommentCard.jsx`'s header: one `space-3` group), as the post
                card's do — three loose children of a spread line put the age
                in the middle of it. */}
            <div className="flex flex-none items-center gap-3">
              {shortTimestamp(comment.createdAt) !== "" && (
                <time
                  dateTime={comment.createdAt}
                  data-testid={`comment-${comment.id}-timestamp`}
                  className="flex-none text-body-small text-on-surface-variant"
                >
                  {shortTimestamp(comment.createdAt)}
                </time>
              )}
              {/* A COMMENT WEARS THE SAME OVERFLOW A POST DOES (`CommentMenu.jsx`),
                  pointed at the comment — beside the age, where the master draws
                  it. IT IS DRAWN STACKED ON PURPOSE (`CommentMenu.jsx:18-23`): the
                  thread already lives in a sheet, so this menu is a sheet on a
                  sheet (design/readme.md:2364). A REMOVED COMMENT KEEPS IT
                  (CommentRemoved.md:9, CommentRemovedOther.md:7). */}
              {menuRowsOf(comment, isOwn, parentId).length > 0 && (
                <OverflowTrigger
                  ariaLabel="More on this comment"
                  testId={`comment-menu-${comment.id}`}
                  node={part(card, "menu")}
                  expanded={menuFor?.comment.id === comment.id}
                  onOpen={() => {
                    measurePlace();
                    setMenuFor({ comment, parentId });
                  }}
                />
              )}
            </div>
          </div>
          {/* THE MARK IN THE WORDS' PLACE (`CommentsThreadSheet removed`): the
              author's mark line, dated by the removal's own moment, with no
              detail sentence (seam 314). */}
          {removed ? (
            <RemovedPlaceholder
              reason={removalReason(comment)}
              when={removalWhen(comment)}
              testId={`comment-${comment.id}-removed`}
              node={part(card, "removalMark")}
            />
          ) : (
          /* A comment is text PLUS optional media — the XOR is the post's
              rule alone (D16) — so both render, and both are veiled as one
              body when the comment is marked. */
          <BodyRegion
            veiled={bodyIsSensitive(comment)}
            // THE COMMENT-SCALE FACE (CommentCard.jsx `kind="compact"`): one
            // block in the body's place, naming whose mark it is.
            marks={comment}
            face="compact"
            testId={`comment-${comment.id}`}
            nodeId={comment.id}
            signature={sensitiveSignature(comment)}
          >
            <p className={`cg-selectable text-body-medium ${WRITTEN}`}>{mentionsInText(comment.content.value)}</p>
            {/* A COMMENT IS WORDS FIRST and its pictures join them: below the
                words, INSET at the card's medium rung rather than full-bleed
                (they are an attachment, not the body), and capped at comment
                scale so a comment never turns into a post. Comment pictures
                never crop, and every attachment — one or several, picture or
                clip alike — shares the one fixed square frame, filled rather
                than letterboxed (design/readme.md §"the media slice"). */}
            {hasMedia(comment) && (
              <PostMedia
                node={comment}
                bleed="none"
                radius="var(--radius-medium)"
                // SQUARE IS THE COMMENT SCALE'S SHAPE (design/readme.md §"the
                // media slice"): every attachment, picture or clip, alike —
                // not only a video or a multi-picture set — takes the one
                // frame, so a thread's rhythm never changes per comment. The
                // square runs the column's whole width with no height cap
                // (jakob 2026-11-18, android's shape: "why is there a cap on
                // how high it can be?").
                ratio={1}
                // ...AND FILLED, NEVER LETTERBOXED: an uncropped picture
                // display-crops to the frame rather than fitting whole inside
                // it, same as the video's own centre-crop.
                fit="cover"
                // One control, the sound; no transport bar and no duration
                // pill on a surface meant for reading.
                surface="reading"
                testId={`comment-media-${comment.id}`}
                // THE PICTURES' REGISTERED NAMES where the sheet is registered
                // (ReplyMedia, round 60): `<card>.media`, each picture its
                // `frame` keyed `<comment id>/<position>`, a clip's sound its
                // frame's `soundDisc`, the gallery's `dots`.
                dataNode={part(card, "media")}
              />
            )}
          </BodyRegion>
          )}
          {/* THE SAME ONE LINE A POST WEARS (`CommentCard.jsx:163-165`): two
              chips then the counts, never two wrapping rows. The full set —
              and the values a reader can ask for — live in the comment's
              tags-and-references sheet, which the counts raise over the
              thread (CommentRefsSheet.md:3); the chips still go to their
              tags' pages. */}
          {/* The topics and citations rode the payload; a removed comment has
              none left to show (`CommentCard.jsx`, `!redacted`). */}
          {!removed && (
            <TopicsLine
              topics={comment.topics.map((claim) => ({
                name: claim.hashtag.name.value ?? "",
                pending: claim.pending,
              }))}
              references={comment.referenceCount}
              testIdPrefix={`comment-${comment.id}`}
              node={part(card, "tagsLine")}
              // Each chip a door out of the thread: the tag's page reads
              // `Back to the comments` (TagPage.md:91).
              from={doorFrom(comment.id)}
              onOpenReferences={() => {
                setRefsFor(comment);
                setRefsOpen(true);
              }}
            />
          )}
          {/* The soft marker, friendly not forensic (design.md §9), and its
              sibling in the same register — an unlanded comment, or one carrying
              an unlanded edit, is still real (ReplySettled.md:3, :7). Both stand
              under the tags line, directly over the action row
              (`CommentCard.jsx:352`, `:459-460`; the ReplySettled board). */}
          {edited && (
            <p
              data-testid={`comment-edited-${comment.id}`}
              className="text-label-small text-on-surface-variant"
            >
              Edited
            </p>
          )}
          {isPending(comment) && (
            <PendingMarker testId={`comment-pending-${comment.id}`} node={part(card, "pending")} />
          )}
          {/* ONE ACTION ROW (the thread's CommentCard, CommentRemoved): the
              comment's own stance control (design.md §6) leads and Reply stands
              at the row's far end — one spread row, as the feed's comment card
              draws it. NO EDIT BUTTON on any comment card, the own one's
              included: Edit is a row of its ⋮ (jakob on #423, seam 304). */}
          <WithRowLineSlot>
            {(settlingSlot, setSettlingSlot) => (
              <WithRowLineSlot>
                {(rowSlot, setRowSlot) => (
                  <>
                    {/* The opinion's own `Still settling`, over the row
                        (`CommentCard.jsx:460`), placed here by the control —
                        never a second under the card's own (PadPendingReview.md:23). */}
                    <SettlingSlot slotRef={setSettlingSlot} testId={`comment-${comment.id}`} />
                    <div
                      className="flex w-full min-w-0 flex-wrap items-center justify-between gap-x-2 gap-y-1"
                      {...testAttributes(part(card, "actionRow"))}
                    >
                      <StanceControl
                        target={{ id: comment.id, kind: "comment", label: "this comment" }}
                        testIdPrefix={`comment-stance-${comment.id}`}
                        node={part(card, "actionRow.stance")}
                        rowSlot={rowSlot}
                        settlingSlot={isPending(comment) ? null : settlingSlot}
                      />
                      {phase !== "resolving" && (
                        // ReplyEntry via=5: the composer, PRE-TARGETED at this comment;
                        // a guest's asks to join instead (ReplyEntry.md:23).
                        // The other door — "Add a comment" at the foot of the thread —
                        // pins the post instead. An applicant's stands at the disabled
                        // opacity and stays tappable (ReplyEntry.md:29).
                        <button
                          type="button"
                          {...testAttributes(part(card, "actionRow.reply"), `comment-reply-${comment.id}`)}
                          onClick={() => openComposer(commentTarget(comment))}
                          className={`${buttonClassName({ variant: "text", size: "sm" })}${applicant ? " opacity-[var(--state-disabled)]" : ""}`}
                        >
                          Reply
                        </button>
                      )}
                    </div>
                    {/* THE ROW-LINE SLOT, inside the card under the action row (jakob
                        2026-12-07, point 5 (a); ReplyEntry.md:55-57,
                        CommentRemoveConfirm.md:37): the stance's own lines first, placed
                        there by the control, then a save or unsave of this comment, or a
                        hide of its author made from it, that did not go through
                        (CommentMenu.md:15, :21), and the own comment's removal after its
                        dialog closed (CommentRemoveConfirm.md:23-29) — `Removing…` while
                        it is out, `That didn't go through.` with `Retry` if it did not
                        go through. */}
                    <RowLineSlot slotRef={setRowSlot} testId={`comment-${comment.id}`}>
                      {(writes.failure(comment.id) ?? hidden.failure(comment.id)) !== null && (
                        <RowLine
                          state={{
                            kind: "didntGoThrough",
                            onRetry: () => (writes.failure(comment.id) ?? hidden.failure(comment.id))?.retry(),
                          }}
                          testId={`comment-${comment.id}-row-line`}
                        />
                      )}
                      <RemovalLine node={comment.id} testId={`comment-${comment.id}-removal-line`} />
                    </RowLineSlot>
                  </>
                )}
              </WithRowLineSlot>
            )}
          </WithRowLineSlot>
        </Card>
        {replies.length > 0 && (
          <ul className="flex flex-col gap-3">
            {replies.map((reply) => renderComment(reply, depth + 1, comment.id))}
          </ul>
        )}
        {thread?.loading === true && (
          <p data-testid={`replies-loading-${comment.id}`} className="text-body-small">
            Loading…
          </p>
        )}
        {thread?.failed === true && (
          <Button
            testId={`replies-retry-${comment.id}`}
            variant="text"
            size="sm"
            onClick={() => void onLoadMoreReplies(comment)}
          >
            Retry
          </Button>
        )}
        {/* The collapsed branch, as CommentCard draws it: a short rule and the
            count, indented under the comment, so the thread stays scannable and
            a reader opens only the branches they mean to read. Once it is open
            the line becomes the ordinary "more" affordance for the next page. */}
        {unopened && (
          <button
            type="button"
            data-testid={`replies-more-${comment.id}`}
            onClick={() => void onLoadMoreReplies(comment)}
            className="cg-state cg-focus cg-hit ml-7 flex items-center gap-3 self-start border-0 bg-transparent py-1 pl-0 pr-2 text-label-medium text-on-surface-variant"
          >
            <span aria-hidden="true" className="h-px w-6 bg-outline-variant" />
            View {branch === 1 ? "1 reply" : `${branch} replies`}
          </button>
        )}
        {!unopened && repliesHaveMore && thread?.loading !== true && thread?.failed !== true && (
          <Button
            testId={`replies-more-${comment.id}`}
            variant="text"
            size="sm"
            onClick={() => void onLoadMoreReplies(comment)}
          >
            Show more replies
          </Button>
        )}
      </li>
    );
  };

  const shown = comments.filter(stands);

  return (
    // Every door out of the thread and its stacked sheets is pressed inside
    // this, which is how the thread is held on the way out (`holdOnDoor`).
    <div className="contents" onClickCapture={holdOnDoor}>
      {/* THE THREAD IS A SHEET OVER WHATEVER RAISED IT (`_shared.jsx:1247-1257`):
          the title, the list of comments, and the entry row pinned at its foot.
          The surface underneath keeps its place — the sheet is a drawer over
          the page, so nothing there scrolls when it opens or drops. */}
      <BottomSheet
        // The thread yields to its composer however the composer came to stand: back
        // from a restore the page asks for both at once, and a modal sheet left up
        // would leave the composer inert and take the Back meant for it.
        open={open && !composing}
        onClose={() => {
          // Yielding, the sheet is already on its way out: a history step that finds
          // it there closes it, and the reader has closed no thread.
          if (!open || composing) return;
          dismissed.current = true;
          setReplyAsked(null);
          onClosed?.();
          onOpenChange(false);
        }}
        title="Comments"
        tallest
        bodyRef={bodyRef}
        testId="comments-sheet"
        node={node}
        // THE THREAD HANDS THE SCREEN TO ITS COMPOSER WITHOUT A GAP. The sheet
        // drops as the wizard or the editor rises, and rises again as it
        // leaves; holding the sheet's cover through the takeover is what
        // keeps the surface beneath from reading the moment between as the
        // suspension lifting (`BottomSheet`'s `coverHeld`).
        coverHeld={composing}
        foot={
          <>
            {/* A completed action is confirmed by a SNACKBAR on both platforms
                (design.md §6). It rides the sheet the way a stance control's
                rides its own card: the thread is what the comment landed in,
                and a snackbar on the page under an open sheet would be behind
                it. */}
            <Snackbar
              testId="comment-signed"
              node={{ path: "postDetail.snackbar" }}
              message={commentSigned ? COMMENT_SETTLING : null}
              onDismiss={dismissCommentSigned}
            />
            {/* THE COMMENT MENUS' AFTERMATH (CommentMenu.md, design digest item
                54): `Saved.`, and `Removed from Saved.` with `Undo`. It reads
                inside the thread, where the menu was opened. The sheet's
                snackbar is the registered `postDetail.snackbar`, hosted here
                because the page's own bar is beneath the sheet's scrim; the
                signed line above wears the same node. */}
            <Snackbar
              testId="comment-menu-snackbar"
              node={{ path: "postDetail.snackbar" }}
              message={menuSnack?.message ?? null}
              action={menuSnack?.action}
              token={menuSnack?.token}
              onDismiss={dismissMenuSnack}
            />
            {/* ReplyEntry's entry row, pinned at the foot of the sheet
                (`_shared.jsx` `CommentComposerFoot`): a face, then the door
                that pins the POST as what the comment answers. It stands for
                every reader, a guest included (ReplyEntry.md:31): a guest's
                press asks to join.
                THE FACE: a guest's is the borrowed view's (:35), the band's
                own read. A member's and an applicant's own face is drawn by
                the board but not here: the account read every session makes
                (`me`, `AccountPreferencesSync`) carries the name and no
                picture, so the face would mean a profile read this surface
                does not otherwise make. */}
            {phase !== "resolving" && (
              <div
                {...testAttributes(part(node, "foot"), "comment-entry")}
                className="flex items-center gap-3 border-t border-outline-variant px-4 pt-3"
              >
                {guestFace !== null && (
                  <MonogramAvatar
                    name={guestFace.displayName.value?.trim() || guestFace.handle}
                    src={"avatar" in guestFace ? (guestFace.avatar?.url ?? null) : null}
                  />
                )}
                {/* An applicant's door stands at the disabled opacity, still
                    tappable (ReplyEntry.md:27); the board dims the field and
                    not the face. */}
                <div
                  data-testid="comment-add-field"
                  className={`min-w-0 flex-1${applicant ? " opacity-[var(--state-disabled)]" : ""}`}
                >
                  {/* A BUTTON IN THE FIELD'S SHAPE (the K13 round): nothing is
                      typed here, so the door is named by its words and drawn as
                      a one-line field draws, the label over the empty box. The
                      board registers the button itself as `foot.addComment`. */}
                  <button
                    type="button"
                    {...testAttributes(part(node, "foot.addComment"), "comment-add")}
                    onClick={() => openComposer(postTarget(post))}
                    className="cg-state cg-focus flex w-full flex-col gap-1 rounded-extra-small text-left text-on-surface"
                  >
                    <span className="text-label-large">Add a comment</span>
                    <span
                      aria-hidden="true"
                      data-testid="comment-add-box"
                      className="block h-[calc(var(--text-body-large--line-height)+18px)] w-full rounded-extra-small border border-outline"
                    />
                  </button>
                </div>
              </div>
            )}
          </>
        }
      >
        {/* The list's own gutter is 16px, not the sheet's 24
            (`_shared.jsx:1251`): comment cards stand wider in the sheet than
            rows of text would.
            THE THREAD IS ITS OWN STAGE (design/readme.md §13: "a clip drawn
            on the sheet competes for the stage by the same law"), standing
            on the sheet and landing at the sheet body's own hard top
            (ReplyEntry.md:3/5). */}
        <StageHost>
          <div className="-mx-2 flex flex-col gap-3">
            {/* The thread's own first read, inside the thread — the surface
                underneath is already drawn and is not waiting on this. */}
            {loading && (
              <p role="status" aria-live="polite" data-testid="comments-loading">
                Loading…
              </p>
            )}
            {/* A failed thread read reads where the thread is, which is here. */}
            {transportFault === "refresh" && (
              <div className="flex items-center gap-3">
                <TransportError testId="comments-transport-error" />
                <Button
                  testId="comments-retry"
                  variant="outline"
                  size="sm"
                  onClick={() => read()}
                >
                  Retry
                </Button>
              </div>
            )}
            {!loading && transportFault !== "refresh" && shown.length === 0 && !hasMore && (
              <p data-testid="post-no-comments">No comments yet.</p>
            )}
            <ul className="flex flex-col gap-3">
              {shown.map((comment) => renderComment(comment, 0, null))}
            </ul>
            {hasMore &&
              (transportFault === "append" ? (
                <div className="flex items-center gap-3">
                  <TransportError
                    testId="post-more-comments-error"
                    message="Can't reach the server — more comments can't load right now."
                  />
                  <Button
                    testId="post-more-comments-retry"
                    variant="outline"
                    size="sm"
                    onClick={() => void onLoadMore()}
                    disabled={loadingMore}
                  >
                    Retry
                  </Button>
                </div>
              ) : (
                <Button
                  testId="post-more-comments"
                  variant="outline"
                  onClick={() => void onLoadMore()}
                  disabled={loadingMore}
                >
                  Load more
                </Button>
              ))}
          </div>
        </StageHost>
      </BottomSheet>
      {/* ONE LICENSE SHEET FOR THE THREAD, raised by whichever comment's menu
          row asked. The terms of a node read the same whichever menu asked for
          them (`PostLicense.jsx:7-9`), and raised from in here it is always a
          sheet over a sheet (`CommentLicense.jsx`, design/readme.md:2364). */}
      {licenseShown !== null && (
        <LicenseSheet
          open={licenseOpen}
          onClose={() => setLicenseOpen(false)}
          license={licenseShown}
          testId="postDetail.licenseSheet"
          node={COMMENT_LICENSE_SHEET}
          stacked
        />
      )}
      {/* THE COMMENT'S TAGS-AND-REFERENCES SHEET over the thread, stacked
          (CommentRefsSheet.md:3), wearing the detail's `postDetail.refsSheet`
          where the thread is registered. Closing it leaves the thread as it
          was left (:13): nothing here touches the thread's state. */}
      {refsFor !== null && (
        <RefsSheet
          open={refsOpen}
          onClose={() => setRefsOpen(false)}
          topics={refsFor.topics}
          count={refsFor.referenceCount}
          references={refsCited.references}
          failed={refsCited.failed}
          onRetry={refsCited.retry}
          // Its rows are doors out of the thread as the chips are.
          from={doorFrom(refsFor.id)}
          citedPostFrom={doorFrom(refsFor.id)}
          node={node === undefined ? undefined : COMMENT_REFS_SHEET}
          stacked
          testId="comment-refs-sheet"
        />
      )}
      {/* The comment's ⋮ row, over the thread — stacked for the same reason. */}
      {citedBy !== null && (
        <CitedBySheet
          open
          onClose={() => setCitedBy(null)}
          artifacts={citedBy.artifacts}
          from={doorFrom(citedBy.node)}
          stacked
          testId="cited-by-sheet"
        />
      )}
      {opinionsOn !== null && (
        <OpinionsSheet
          open
          onClose={() => setOpinionsOn(null)}
          on="comment"
          opinions={opinionsOn.opinions}
          // A holder's profile reads `Back to the comments` (ProfileOther.md:113).
          from={doorFrom(opinionsOn.node)}
          stacked
          testId="opinions-sheet"
        />
      )}
      {/* REMOVE THIS COMMENT? — the post's confirm with the nouns swapped
          (`RemoveDialog kind="comment"`), up over the thread: a modal raised
          after the sheet stands above it in the top layer, the way the board
          lifts it (`overSheet`). The thread beneath is untouched, still where
          the menu was opened (CommentRemoveConfirm.md:3). The comment's
          confirm carries the post's fault line too (RM-G7's build word).
          On the detail it is the detail's one `postDetail.dialog`
          (CommentRemoveConfirm, round 24). */}
      {removing !== null && (
        <RemoveConfirm
          kind="comment"
          nodeId={removing.id}
          record={removing.genesisRecordId}
          onClose={() => setRemoving(null)}
          onRemoved={(removal) => markRemoved(removing.id, removal)}
          testId="comment-remove-confirm"
          node={node === undefined ? undefined : { path: "postDetail.dialog" }}
        />
      )}
      {/* THE ONE MENU SHEET over the thread — a sheet on a sheet
          (`CommentMenu.jsx:18-23`, design/readme.md:2364), mounted while a ⋮
          holds it open. */}
      {menuFor !== null && (
        <MenuSheet
          open
          onClose={() => setMenuFor(null)}
          items={menuRowsOf(
            menuFor.comment,
            viewerId !== null && menuFor.comment.author?.id === viewerId,
            menuFor.parentId,
            // The rows wear the detail's registered paths (CommentMenu,
            // CommentMenuOwn: `postDetail.menuSheet.citedBy`, `.edit`, `.report`).
            node === undefined ? undefined : THREAD_MENU.row,
          )}
          ariaLabel="Comment actions"
          testId={`comment-menu-${menuFor.comment.id}-sheet`}
          node={node === undefined ? undefined : THREAD_MENU.sheet}
          stacked
        />
      )}
      {/* REPORT THIS COMMENT? — stacked over the thread, the thread standing
          unchanged beneath it (CommentMenu.md:29, ReportConfirm.md:9). Mounted
          from the first ask on, so its exit is drawn; on the detail it is the
          detail's `postDetail.reportSheet`. */}
      {reportAsked && (
        <ReportConfirm
          open={reporting !== null}
          onClose={closeReport}
          onReport={() => void reportCommit.commit()}
          sending={reportCommit.sending}
          fault={reportCommit.fault}
          title={REPORT_COMMENT_TITLE}
          node={node === undefined ? undefined : { path: "postDetail.reportSheet" }}
          stacked
          testId="comment-report-sheet"
        />
      )}
      {/* The wizard is a surface OVER the thread, and every way out of it
          comes back here — which is why the thread keeps its page, its
          unfolded branches, and the reader's own place while it is open. */}
      {replying !== null && (
        <ReplyWizard
          target={replying}
          postId={post.id}
          // The page a restored key returns to (ReplySealKeyAbsent.md:7) leads
          // back to this thread as it stands now; where the thread stands on
          // that very page, it is that page again.
          restoreFrom={() => {
            if (window.location.pathname === `/posts/${post.id}`) return from;
            const origin = threadReturnOrigin(from, post.id, replying.kind === "comment" ? replying.id : post.id, overList);
            holdForDoor(postPageHref(post.id, origin));
            return origin;
          }}
          store={store}
          onLeave={() => backToThread({ place: place.current, unfolding: null })}
          onSigned={() => {
            // `ReplySeal` 9 → the thread, the comment settling: the sheet comes
            // back up behind the confirmation. A reply hangs under the comment
            // it answered, so that is the branch the return unfolds; a comment
            // on the post itself is already at the top level.
            landed(replying.kind === "comment" ? replying.id : null);
          }}
        />
      )}
      {/* CommentEdit, over the thread for the same reasons the wizard is. */}
      {editing !== null && (
        <CommentEditor
          key={editing.comment.id}
          store={store}
          comment={editing.comment}
          parentId={editing.parentId}
          postId={post.id}
          threadFrom={from}
          resume={editing.resume === true}
          targetLabel={post.title.value?.trim() || "this post"}
          onLeave={() => backToThread({ place: place.current, unfolding: null })}
          onLeftPart={() => backToReadThread(editing.parentId)}
          // REMOVED WHILE THE EDIT STOOD OPEN (CommentEdit.md:171): the edit
          // closes onto the post's page, the comment wearing its mark — here,
          // when the thread stands on that page; otherwise the page opens, its
          // way back raising the thread as it stood, the mark in it.
          onRemoved={(removal) => {
            markRemoved(editing.comment.id, removal);
            if (window.location.pathname === `/posts/${post.id}`) backToThread({ place: place.current, unfolding: null });
            else {
              setEditing(null);
              // Never the thread held before, without the mark.
              releaseThread(post.id);
              setRowDoor({ route: postPageHref(post.id, threadReturnOrigin(from, post.id, editing.comment.id, overList)) });
            }
          }}
          // The edit settles IN THE THREAD (`CommentEdit` → the thread), so the
          // sheet comes back up with it and the snackbar reads over it.
          //
          // SHOW THEM WHAT THEY JUST WROTE — an edit as much as a reply (jakob
          // 2026-09-15, Q6): an edited reply lives one level down, behind its
          // parent's collapsed count, so the return unfolds that branch the
          // same way the reply path does.
          onSigned={() => landed(editing.parentId)}
        />
      )}
      {joinOpen && <JoinPrompt open onClose={() => setJoinOpen(false)} />}
      {replyAsked !== null && keyOnDevice === false && (
        <ReplyKeyNotice
          // The way back raises this thread as it stands, wherever it stood
          // (ReplyKeyAbsent.md:17): a door out of it, taken at the comment the
          // reply was for.
          restoreFrom={backFor(doorFrom(replyAsked.id)).href}
          onRestore={() => holdForDoor(postPageHref(post.id, doorFrom(replyAsked.id)))}
          onClose={() => setReplyAsked(null)}
        />
      )}
    </div>
  );
}

/**
 * THE KEY ELSEWHERE, MET AT THE REPLY'S DOOR (ReplyKeyAbsent.md): the pad's
 * notice without the pad, on the house dialog's surface over the thread. `Not
 * now`, the scrim and Escape are one answer, and nothing is kept.
 */
function ReplyKeyNotice({
  restoreFrom,
  onRestore,
  onClose,
}: {
  restoreFrom: string;
  onRestore: () => void;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [helping, setHelping] = useState(false);
  useCoversSurface(true, "suspend");
  const scrim = useScrimPress(ref, () => ref.current?.close());
  useEffect(() => {
    if (ref.current?.open === false) ref.current.showModal();
  }, []);
  return (
    <>
      <dialog
        ref={ref}
        aria-label={KEY_ABSENT_TITLE}
        data-testid="reply-door"
        onClose={onClose}
        {...scrim}
        className={DIALOG_SURFACE_BOX}
      >
        <div className="flex flex-col gap-3">
          <EditKeyAbsentNotice
            line="A reply can't wait as pending — restore the key before you write."
            onHelp={() => setHelping(true)}
            onNotNow={() => ref.current?.close()}
            restoreFrom={restoreFrom}
            onRestore={onRestore}
            testIdPrefix="reply-door"
          />
        </div>
      </dialog>
      {helping && (
        <HelpDialog open topic={HELP_TOPICS.yourKey} onClose={() => setHelping(false)} testId="reply-door-help" />
      )}
    </>
  );
}
