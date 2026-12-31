"use client";

// THE COMMENT CARD — a slice of its thread (`_shared.jsx` `CommentFeedCard`,
// `CommentCard`'s `thread` shape; FeedCommentShapes.md, FeedKinds.md). A
// comment is the one feed card whose meaning depends on something else, so it
// says what it answers before a word of it is read: the head row — the
// answered thing's mark, its title, its author — and the comment hung under
// it on a connector rule, the way a reply hangs under what it answers.
//
// THE DOUBLE DOOR. The head row opens what it names — a post itself, at its
// top with its comment section closed; a comment in its thread, landed on it
// (jakob 2026-11-23, seams 405 and 417). The rest of the card
// opens the comment's own place — the post's comment section, scrolled to
// this comment. Things with their own meaning keep it: the author chip, the
// chips, the row.
//
// THE ROW READS OPINION · SCORE · THE COMMENT GLYPH · SHARE (FeedKinds.md).
// The glyph is the reply: the same comment section at this comment, the
// composer already aimed at it. The score slot waits with the post card's
// (`post-card.tsx`): the figure is a door, and the screens it opens are not
// built yet. REPLIES NEVER APPEAR IN A FEED: the card
// carries no view-replies line.
//
// ITS ⋮ IS THE COMMENT'S MENU (`comment-menu.ts`), the sheet every comment's ⋮
// opens, never the post card's. It rises over the card's host, unstacked, and
// wears the host's `menuSheet` nodes while it is up (HistoryCommentMenu,
// SavedCommentMenu, ProfileCommentsMenu; round 36); everything its rows raise
// rises over that host too — the report confirm, the think-twice dialog, the
// edit (CommentMenuOwn.md:13), the guest's join prompt.
//
// THE LINE SHAPE (`CommentCard`'s `targetShape="line"`, ProfileComments): where
// a comment is listed away from its thread and nothing ranks it — a profile's
// comments — the card leads with the one-line `On …` pointer instead of the
// head row, its words stand whole, and its row is the thread's own: the
// opinion, then the text `Reply`, with the collapsed "View n replies" line
// under the card. The pointer is the head row's door, to what it names; Reply
// opens the thread the comment lives in.
//
// IN BOTH SHAPES THE CARD IS THE DOOR TO THE COMMENT'S PLACE: a tap anywhere
// outside what it answers and its own controls opens the post's comment
// section scrolled to it (FeedKinds.md:27, History.md:53, Saved.md:31,
// ProfileComments.md:51, ProfileCommentsOwn.md:17), a removed comment's card
// as much as a live one's. The words and the pictures carry the door
// (`cg-door`, `CommentCard.jsx`'s body), and the card's bare ground forwards
// to the same place (`Card`'s `onOpen`).

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useApolloClient } from "@apollo/client/react";

import type { CommentFieldsFragment } from "@/__generated__/graphql";
import { fetchComment, isPending } from "@/lib/api/content-api";
import { sendReport } from "@/lib/api/report-api";
import { COMMENT_SETTLING, useOpenCommentEdit } from "@/lib/compose/comment-edit-door";
import { withRemoval, type Removal } from "@/lib/api/removal-api";
import { fetchHeldOpinions, type HeldOpinionView } from "@/lib/api/opinions-api";
import { fetchCitingArtifacts, type CitingArtifactView } from "@/lib/api/references-api";
import { hideRow, hiddenPersonOf } from "@/lib/hidden/hide-row";
import { useHiddenSet } from "@/lib/hidden/provider";
import type { License } from "@/lib/license";
import { useComfortLine } from "@/lib/saved/comfort-line";
import { RemovalLine } from "@/lib/removal/removal-line";
import { postTitle } from "@/lib/content/naming";
import { REMOVED_BY_AUTHOR, REMOVED_UNDER_RULES } from "@/lib/content/removal";
import { useSavedWrites } from "@/lib/saved/provider";
import { PUBLIC_READ } from "@/lib/session/guard";
import { useActiveAccountId, useAuthPhase } from "@/lib/session/provider";
import { COMMENT_LOCKED, useReaderIsApplicant } from "@/lib/session/reader-state";
import { useAuthGuard } from "@/lib/session/runtime";
import type { Notify } from "@/lib/saved/save-row";
import { commentSubject } from "@/lib/stance/stance-subject";
import { useReferencesOnOpen } from "@/lib/references/use-references-on-open";
import { CitedBySheet } from "@/lib/ui2/cited-by-sheet";
import { RefsSheet } from "@/lib/ui2/refs-sheet";
import { OpinionsSheet } from "@/lib/ui2/opinions-sheet";
import { REPORT_COMMENT_TITLE, commentMenuItems } from "@/lib/ui2/comment-menu";
import { LicenseSheet } from "@/lib/ui2/license-sheet";
import {
  RemovedPlaceholder,
  type RemovalReason,
} from "@/lib/ui2/media/removed-placeholder";
import { MenuSheet, OverflowTrigger, menuHostOf, menuSheetNodes } from "@/lib/ui2/overflow-menu";
import { REPORTED } from "@/lib/ui2/post-menu-host";
import { RemoveConfirm } from "@/lib/ui2/remove-confirm";
import { ReportConfirm, useReportCommit } from "@/lib/ui2/report-confirm";
import { ActorChip } from "./actor-chip";
import { buttonClassName } from "./button";
import { Card } from "./card";
import { useClampFold } from "./clamp-fold";
import { part, testAttributes, type DataNode } from "./data-node";
import { Icon } from "./icons";
import { JoinPrompt } from "./join-prompt";
import { mentionsInText, nameInLine } from "./names";
import { NodeMark } from "./node-mark";
import { PendingMarker } from "./pending-marker";
import { bodyIsSensitive, payloadIsRedacted, removalReason } from "@/lib/content/body";
import {
  BodyRegion,
  PostMedia,
  hasMedia,
  removalWhen,
  sensitiveSignature,
} from "./post-media";
import { RowLine } from "./row-line";
import { RowLineSlot, SettlingSlot, useRowLineSlot } from "./row-line-slot";
import { ScoreSlot } from "@/lib/score/score-slot";
import type { TraceOrigin } from "@/lib/score/trace-session";
import { commentCover } from "@/lib/score/cover";
import { ShareButton } from "./share-button";
import { StanceControl } from "./stance-control";
import { shortTimestamp } from "./timestamp";
import { TopicsLine } from "./topics-line";
import { WRITTEN } from "./written";

/* A LONG COMMENT FOLDS AT TWO LINES under `More` (FeedCommentShapes.md:29,
   the caption's precedent); the card is still the door to its thread. The
   master offers the opener on a character estimate because a static render
   cannot measure; the card measures the clamped words (`clamp-fold.ts`), so a
   comment that fits its two lines carries no opener. */
/**
 * An applicant's Reply answers in place (ProfileComments.md:31; the comment
 * foot's twin, staged-surfaces.md): locked, never gone, never the composer.
 * The wording lives with the family's others (`reader-state.ts`).
 */
export { COMMENT_LOCKED };

/** What the line shape's text Reply does for this reader. */
export type LineReply =
  /** A member: the thread opens, its composer aimed at the comment. */
  | "open"
  /** An applicant: the locked look, the tap answered in the snackbar. */
  | "locked"
  /** A guest: no Reply, as the thread draws none for one. */
  | "none";

/** The tags-and-references sheet, one path on every host (ProfileComments.md:13). */
const REFS_SHEET: DataNode = { path: "postDetail.refsSheet" };

const REMOVED_LINE: Record<RemovalReason, string> = {
  author: REMOVED_BY_AUTHOR,
  platform: REMOVED_UNDER_RULES,
  cogra: REMOVED_UNDER_RULES,
};

type Moderated = { readonly value?: string | null; readonly status: string } | null | undefined;

/** What a comment answers, as its head row reads it. */
export type CommentTargetView =
  | {
      readonly __typename: "Post";
      readonly id: string;
      readonly title: Moderated;
      readonly content: Moderated;
      readonly attachments: readonly {
        readonly url: string;
        readonly status: string;
        readonly mimeType: string;
        readonly coverMedia?: { readonly url: string; readonly status: string } | null;
      }[];
      readonly author?: { readonly handle: string } | null;
      readonly moderationStatus: string;
      /** The target's own mark (`Post.removal` / `Comment.removal`). */
      readonly removal?: { readonly at: string; readonly by: string } | null;
    }
  | {
      readonly __typename: "Comment";
      readonly id: string;
      readonly content: Moderated;
      readonly author?: { readonly handle: string } | null;
      readonly moderationStatus: string;
      /** The target's own mark (`Post.removal` / `Comment.removal`). */
      readonly removal?: { readonly at: string; readonly by: string } | null;
    };

/**
 * A comment as its feed card reads it: the comment whole (`CommentFields`, its
 * topics and citations included, which its tags line draws and its Edit starts
 * from), what it answers, its thread's post. Every host reads it so — the tag
 * page too, through its own `TaggedComments` read.
 */
export type CommentFeedView = CommentFieldsFragment & {
  readonly target?: CommentTargetView | null;
  readonly post?: { readonly id: string } | null;
};

function text(field: Moderated): string {
  return field === null || field === undefined || field.status === "REDACTED" ? "" : (field.value ?? "").trim();
}

/** A text's first line — how an untitled post and a comment are named. */
export function firstWords(words: string): string {
  return words.split("\n")[0]!.trim();
}

type HeadRow = {
  readonly kind: "post" | "comment";
  readonly title: string;
  readonly sub: string;
  readonly cover: string | null;
  readonly removed: boolean;
  /** The door's accessible name: `On <this>`. */
  readonly label: string;
};

/** What the head row names, per target (`_shared.jsx` `commentTarget`). */
export function headRowOf(target: CommentTargetView): HeadRow {
  const handle = target.author?.handle ?? null;
  const by = handle === null ? "" : `@${handle}`;
  if (target.__typename === "Comment") {
    // A removed comment keeps its row: its author's handle over the removal
    // mark's line where its words were, the tile empty, never its words
    // (FeedCommentShapes.md:25; the platform's line where a passed proposal or
    // CoGra removed it, :27).
    if (
      (target.removal !== null && target.removal !== undefined) ||
      target.content?.status === "REDACTED"
    ) {
      return {
        kind: "comment",
        title: by,
        sub: REMOVED_LINE[removalReason(target)],
        cover: null,
        removed: true,
        label: handle === null ? "a removed comment" : `@${handle}'s removed comment`,
      };
    }
    return {
      kind: "comment",
      title: by,
      sub: firstWords(text(target.content)),
      cover: null,
      removed: false,
      label: handle === null ? "a comment" : `@${handle}'s comment`,
    };
  }
  // The target's own mark first — the node says it was removed, and by whom —
  // then any field the payload lost (`payloadIsRedacted`'s reading).
  const removed =
    (target.removal !== null && target.removal !== undefined) ||
    target.title?.status === "REDACTED" ||
    target.content?.status === "REDACTED" ||
    target.attachments.some((attachment) => attachment.status === "REDACTED");
  if (removed) {
    const reason: RemovalReason = removalReason(target);
    return {
      kind: "post",
      title: REMOVED_LINE[reason],
      sub: by,
      cover: null,
      removed: true,
      label: handle === null ? "a removed post" : `@${handle}'s removed post`,
    };
  }
  // AN UNTITLED POST IS NAMED BY ITS FIRST WORDS in the title's place
  // (FeedCommentShapes.md); a wordless media post by its stand-in (B11).
  const title = postTitle(target);
  const lead = target.attachments[0];
  const cover =
    lead === undefined
      ? null
      : lead.mimeType.startsWith("video/")
        ? lead.coverMedia?.status === "REDACTED"
          ? null
          : (lead.coverMedia?.url ?? null)
        : lead.url;
  return { kind: "post", title, sub: by, cover, removed: false, label: `“${title}” — ${by}` };
}

/** What an edit signed off the thread can do next, from the card it was opened on. */
type EditLanding = {
  /** The card settles in place: it reads itself again and the host's snackbar says so. */
  readonly settleInPlace: () => void;
  /** The comment's thread opens, landed on the comment. */
  readonly openThread: () => void;
};

/**
 * WHERE A COMMENT EDIT OPENED OFF THE THREAD LANDS ONCE IT IS SIGNED (seam 316
 * item 7, at jakob as design's question 21). Built to design's lean: back on
 * the host it was opened from, the card settling in place with the thread's
 * settling snackbar — the composer's rule, leaving returns to where it was
 * opened. The alternative, landing in the thread on the comment, is
 * `landing.openThread()` here.
 */
export function landSignedEdit(landing: EditLanding): void {
  landing.settleInPlace();
}

export function CommentFeedCard({
  comment: given,
  from,
  testId,
  node,
  onNotify,
  onLinkCopied,
  scoreOrigin,
  shape = "thread",
  authorHere = false,
  tagHere = null,
  reply = "open",
  onRemoved,
  attach = false,
}: {
  comment: CommentFeedView;
  /** The card hangs under a row flag (`TaggedRow`) and squares its top-left corner (`Card`'s `attach`). */
  attach?: boolean;
  /**
   * How the card names what it answers (`CommentCard`'s `targetShape`): the
   * feed's `thread` head row, or the `line` pointer of a comment listed away
   * from its thread (ProfileComments.md:5).
   */
  shape?: "thread" | "line";
  /**
   * The card stands on its author's own profile, where the chip's door would
   * open the page it is on: the chip is inert (ProfileComments.md:23).
   */
  authorHere?: boolean;
  /**
   * The canonical name of the tag whose page the card stands on: that tag's
   * chip would open the page it is on, so it is inert (`PostCard`'s `tagHere`).
   */
  tagHere?: string | null;
  /** The line shape's text Reply, for this reader. */
  reply?: LineReply;
  /**
   * The author's own Remove, taken from the card's ⋮: the host keeps the mark
   * too, so a view held for a return comes back wearing it.
   */
  onRemoved?: (removal: Removal) => void;
  /** Where the card stands, for its score slot's trace; absent, no score is drawn. */
  scoreOrigin?: TraceOrigin;
  /** The surface the doors' destinations name on their back arrows (`saved`). */
  from: string;
  testId: string;
  /** The registered card (`saved.commentCard`). */
  node?: DataNode;
  /** The host's snackbar, for the menu's aftermath. */
  onNotify: Notify;
  onLinkCopied: () => void;
}) {
  const router = useRouter();
  const client = useApolloClient();
  const writes = useSavedWrites();
  const hidden = useHiddenSet();
  const viewerId = useActiveAccountId();
  const phase = useAuthPhase();
  const applicant = useReaderIsApplicant();
  const guard = useAuthGuard();
  const openEditDoor = useOpenCommentEdit();
  const [menuOpen, setMenuOpen] = useState(false);
  // THE REPORT CONFIRM over the host (CommentMenu.md:31), mounted from the
  // first ask on so its exit is drawn; a guest is asked to join instead.
  const [reportAsked, setReportAsked] = useState(false);
  const [reportOpen, setReportOpen] = useState(false);
  const [joinOpen, setJoinOpen] = useState(false);
  // THE OWN COMMENT'S REMOVAL, OFF THE THREAD (RM-G9's build word: the
  // `OWN_COMMENT_MENU` rows, and the card standing as its mark in place). The
  // card is its own menu's host, so it keeps a taken removal itself.
  const [removing, setRemoving] = useState(false);
  const [taken, setTaken] = useState<Removal | null>(null);
  // AN EDIT SIGNED FROM THIS CARD'S MENU: the comment as it reads afresh,
  // laid over what the host served, so the card settles in place.
  const [reread, setReread] = useState<CommentFieldsFragment | null>(null);
  const current: CommentFeedView = reread === null ? given : { ...given, ...reread };
  const comment = taken === null ? current : withRemoval(current, taken);
  const own = viewerId !== null && comment.author?.id === viewerId;
  const comfort = useComfortLine(comment.id);
  const [rowSlot, setRowSlot] = useRowLineSlot();
  const [settlingSlot, setSettlingSlot] = useRowLineSlot();
  const [unfolded, setUnfolded] = useState(false);
  const [licenseShown, setLicenseShown] = useState<License | null>(null);
  const [licenseOpen, setLicenseOpen] = useState(false);
  // The ⋮'s two readings, each null until raised, and its rows null while the
  // read is out — so the empty line never shows before the answer does.
  const [citedBy, setCitedBy] = useState<{
    readonly artifacts: readonly CitingArtifactView[] | null;
  } | null>(null);
  const [opinions, setOpinions] = useState<{
    readonly opinions: readonly HeldOpinionView[] | null;
  } | null>(null);
  // THE COMMENT'S TAGS-AND-REFERENCES SHEET, raised by its line's counts over
  // the card's host, as a feed card's count raises the post's (History.md:51,
  // Saved.md:29, ProfileComments.md:11, TagPage.md:35, LadderTopics.md:17).
  // The card carries the count; the rows are read by id as it rises.
  const [refsOpen, setRefsOpen] = useState(false);
  const cited = useReferencesOnOpen({
    open: refsOpen,
    node: { kind: "Comment", id: comment.id },
    count: comment.referenceCount,
  });

  const line = shape === "line";
  const threadPost = comment.post?.id ?? null;
  // The origin rides every door's query, encoded: a profile's is `u:<handle>`.
  const origin = encodeURIComponent(from);
  // THE COMMENT'S OWN PLACE: its thread, landed on it.
  const place =
    threadPost === null ? null : `/posts/${threadPost}?comment=${comment.id}&from=${origin}`;
  const head = comment.target ? headRowOf(comment.target) : null;
  // THE POINTER OPENS WHAT IT NAMES, in both shapes and on every host (jakob
  // 2026-11-23, seams 405 and 417; FeedKinds.md:27, TagPage.md:23,
  // ProfileComments.md:47): a post is opened itself, at its top, its comment
  // section closed — a removed post's as much, its detail shows the mark; a
  // comment is opened in its thread, landed on it.
  const headHref =
    comment.target === null || comment.target === undefined
      ? null
      : comment.target.__typename === "Comment"
        ? threadPost === null
          ? null
          : // `head=1`: on a clip post the head row opens the stream holding
            // that clip WITHOUT the comments sheet (Reel.md:13; jakob
            // 2026-12-16, point 15); a page still lands on the comment.
            `/posts/${threadPost}?comment=${comment.target.id}&from=${origin}&head=1`
        : `/posts/${comment.target.id}?from=${origin}`;

  const redacted = payloadIsRedacted(comment);
  const words = redacted ? "" : (comment.content.value ?? "");
  // A profile's list draws the words whole (`CommentCard`'s `clampLines`,
  // off outside the feed).
  const clamped = !line && !unfolded;
  const [holdWords, folds] = useClampFold(clamped, words);
  const wordsClass = `text-body-medium ${WRITTEN} ${clamped ? "line-clamp-2" : ""}`;
  const wordsDoor = place;
  const stamp = shortTimestamp(comment.createdAt);
  const handle = comment.author?.handle ?? null;

  const openCitedBy = (id: string) => {
    setCitedBy({ artifacts: null });
    void guard.run(() => fetchCitingArtifacts(client, id), PUBLIC_READ).then((outcome) => {
      if (outcome.kind !== "success") return;
      setCitedBy((current) => (current === null ? current : { artifacts: outcome.value }));
    });
  };
  const openOpinions = (id: string) => {
    setOpinions({ opinions: null });
    void guard.run(() => fetchHeldOpinions(client, id), PUBLIC_READ).then((outcome) => {
      if (outcome.kind !== "success") return;
      setOpinions((current) => (current === null ? current : { opinions: outcome.value }));
    });
  };

  // THE EDIT OPENS OVER THE HOST (CommentMenuOwn.md:13) through the shell's
  // door: what it answers is the target the head row names, and the thread
  // it lives in is the card's `post`.
  const target = comment.target ?? null;
  const editThread = threadPost ?? (target?.__typename === "Post" ? target.id : null);
  const openEditWith = (whole: CommentFieldsFragment) => {
    if (openEditDoor === null || target === null || editThread === null) return;
    openEditDoor({
      comment: whole,
      parentId: target.__typename === "Comment" ? target.id : null,
      postId: editThread,
      threadFrom: from,
      targetLabel: head?.kind === "post" ? head.title : (head?.label ?? "this post"),
      onLeave: () => {},
      onSigned: () =>
        landSignedEdit({
          settleInPlace: () => {
            onNotify(COMMENT_SETTLING);
            void guard.run(() => fetchComment(client, comment.id), PUBLIC_READ).then((outcome) => {
              if (outcome.kind === "success" && outcome.value !== null) setReread(outcome.value);
            });
          },
          openThread: () => {
            if (place !== null) router.push(place);
          },
        }),
    });
  };
  // THE EDITOR STARTS FROM THE COMMENT WHOLE — its topics and citations are
  // what it edits against — and every host hands the card the comment whole.
  const openEdit =
    !own || openEditDoor === null || target === null || editThread === null
      ? undefined
      : () => openEditWith(comment);

  // THE COMMIT SENDS THE MAIL; otherwise the sheet stays with its line and the
  // snackbar never claims a report that did not go out (ReportConfirm.md:11-15).
  const reportCommit = useReportCommit({
    open: reportOpen,
    close: () => setReportOpen(false),
    send: (press) => press.run(() => sendReport(client, comment.id)),
    onReported: () => {
      setReportOpen(false);
      onNotify(REPORTED);
    },
  });
  const closeReport = () => {
    setReportOpen(false);
    reportCommit.clear();
  };

  // THE OPEN SHEET WEARS ITS HOST'S NODES (`history.menuSheet.citedBy`): every
  // card mounts its own sheet, and one registered node names one open sheet.
  const host = menuHostOf(node);
  const sheetNodes = host === undefined || !menuOpen ? undefined : menuSheetNodes(host);

  // A REMOVED COMMENT KEEPS ITS ⋮ (ProfileComments.md:9,
  // ProfileCommentsOwn.md:11): the reader's menu whole, the author's less Edit
  // and Remove (`commentMenuItems`' `removed`).
  const items = commentMenuItems({
    comment,
    removed: redacted,
    writes,
    notify: onNotify,
    // A GUEST IS ASKED TO JOIN before anything is kept, cited or reported
    // (GuestGate.md:5) — the profile's Comments tab and the feed are read
    // by guests.
    onGuest: phase === "signedOut" ? () => setJoinOpen(true) : null,
    applicant,
    navigate: (route) => router.push(route),
    openCitedBy,
    openOpinions,
    openLicense: (license) => {
      setLicenseShown(license);
      setLicenseOpen(true);
    },
    openEdit,
    openRemove: own ? () => setRemoving(true) : undefined,
    openReport: () => {
      setReportAsked(true);
      setReportOpen(true);
    },
    // HIDING THE COMMENT'S AUTHOR, the post menu's twin (CommentMenu.md:13-21):
    // no confirm; the host answers as after a hide from a post's menu there —
    // the feed's rows of theirs leave, History's at its next load, Saved and a
    // profile keep the card — and its snackbar offers Undo. A failure stands
    // on this card's row line (`useComfortLine`, keyed by the comment).
    hide:
      own || comment.author == null
        ? undefined
        : hideRow({
            set: hidden,
            person: hiddenPersonOf(comment.author),
            origin: comment.id,
            notify: onNotify,
            onGuest: phase === "signedOut" ? () => setJoinOpen(true) : null,
          }),
    testIdPrefix: `${testId}-menu`,
    rowNode: sheetNodes?.row,
  });

  const body = (
    <>
      {words !== "" &&
        (wordsDoor === null ? (
          <p ref={holdWords} className={wordsClass}>
            {mentionsInText(words)}
          </p>
        ) : (
          <Link href={wordsDoor} data-testid={`${testId}-link`} className="cg-focus cg-door block">
            <p ref={holdWords} className={wordsClass}>
              {mentionsInText(words)}
            </p>
          </Link>
        ))}
      {/* A COMMENT IS WORDS FIRST and its pictures join them: inset at the
          card's medium rung, a square at the column's whole width, filled,
          with no height cap (jakob 2026-11-18). The pictures take the words'
          door. */}
      {hasMedia(comment) && (
        <div
          onClick={wordsDoor === null ? undefined : () => router.push(wordsDoor)}
          className={wordsDoor === null ? undefined : "cg-door cursor-pointer"}
        >
          <PostMedia
            node={comment}
            bleed="none"
            radius="var(--radius-medium)"
            ratio={1}
            fit="cover"
            surface="reading"
            testId={`${testId}-media`}
            dataNode={part(node, "media")}
          />
        </div>
      )}
    </>
  );

  const ownPart = (
    <>
      <div className="flex items-center justify-between gap-2">
        {comment.author && (
          <ActorChip
            handle={comment.author.handle}
            displayName={comment.author.displayName.value}
            avatarUrl={comment.author.avatar?.url}
            testId={`${testId}-author`}
            node={part(node, "authorChip")}
            here={authorHere}
            // The chip is a door like the card's others: it carries the
            // list's origin (ProfileOther.md:73, `Back to Saved from Saved`).
            from={from}
          />
        )}
        <div className="flex flex-none items-center gap-3">
          {stamp !== "" && (
            <time
              dateTime={comment.createdAt}
              data-testid={`${testId}-timestamp`}
              className="flex-none text-body-small text-on-surface-variant"
            >
              {stamp}
            </time>
          )}
          {/* A menu with no rows is no menu. */}
          {items.length > 0 && (
            <OverflowTrigger
              ariaLabel="More on this comment"
              testId={`${testId}-menu`}
              node={part(node, "menu")}
              expanded={menuOpen}
              onOpen={() => setMenuOpen(true)}
            />
          )}
          {items.length > 0 && (
            <MenuSheet
              open={menuOpen}
              onClose={() => setMenuOpen(false)}
              items={items}
              ariaLabel="Comment actions"
              testId={`${testId}-menu-sheet`}
              node={sheetNodes?.sheet}
            />
          )}
          <>
            {licenseShown !== null && (
              <LicenseSheet
                open={licenseOpen}
                onClose={() => setLicenseOpen(false)}
                license={licenseShown}
                testId={`${testId}-license-sheet`}
              />
            )}
            {citedBy !== null && (
              <CitedBySheet
                open
                onClose={() => setCitedBy(null)}
                artifacts={citedBy.artifacts}
                from={from}
                testId={`${testId}-cited-by-sheet`}
              />
            )}
            {opinions !== null && (
              <OpinionsSheet
                open
                onClose={() => setOpinions(null)}
                on="comment"
                opinions={opinions.opinions}
                testId={`${testId}-opinions-sheet`}
              />
            )}
            {removing && (
              <RemoveConfirm
                kind="comment"
                nodeId={comment.id}
                record={comment.genesisRecordId}
                onClose={() => setRemoving(false)}
                onRemoved={(removal) => {
                  setTaken(removal);
                  onRemoved?.(removal);
                }}
                testId={`${testId}-remove-confirm`}
              />
            )}
            {reportAsked && (
              <ReportConfirm
                open={reportOpen}
                onClose={closeReport}
                onReport={() => void reportCommit.commit()}
                sending={reportCommit.sending}
                fault={reportCommit.fault}
                title={REPORT_COMMENT_TITLE}
                testId={`${testId}-report-sheet`}
              />
            )}
            {/* Conditionally mounted: `JoinPrompt` always draws its own
                test id, and a stance gate may already hold one. */}
            {joinOpen && <JoinPrompt open onClose={() => setJoinOpen(false)} />}
          </>
        </div>
      </div>
      {redacted ? (
        // The comment's mark: its line, dated by the removal's own moment, as
        // in the thread (no detail sentence, seam 314).
        <RemovedPlaceholder
          reason={removalReason(comment)}
          when={removalWhen(comment)}
          testId={`${testId}-removed`}
          // The mark's registered name where its placer gives one
          // (`CommentCard`'s `removalMark`, the thread sheet's).
          node={line ? part(node, "removalMark") : undefined}
        />
      ) : (
        // THE COMPACT VEIL TAKES THE WORDS; the head row stays readable.
        <BodyRegion
          veiled={bodyIsSensitive(comment)}
          marks={comment}
          face="compact"
          testId={testId}
          nodeId={comment.id}
          signature={sensitiveSignature(comment)}
        >
          {body}
        </BodyRegion>
      )}
      {!redacted && folds && (
        <button
          type="button"
          aria-expanded={unfolded}
          data-testid={`${testId}-opener`}
          onClick={() => setUnfolded((shown) => !shown)}
          className="cg-state cg-focus cg-hit self-start border-0 bg-transparent px-0 py-1 text-label-medium text-on-surface-variant"
        >
          {unfolded ? "Less" : "More"}
        </button>
      )}
      {/* THE ONE LINE A COMMENT CARD WEARS (`CommentCard.jsx`): two chips,
          then the counts. It wears its host's registered node
          (`feed.commentCard.tagsLine`, `tagPage.commentCard.tagsLine`). The
          counts raise the comment's sheet; the chips still navigate. */}
      {!redacted && (
        <>
          <TopicsLine
            topics={comment.topics.map((claim) => ({
              name: claim.hashtag.name.value ?? "",
              pending: claim.pending,
            }))}
            references={comment.referenceCount}
            testIdPrefix={testId}
            node={part(node, "tagsLine")}
            onOpenReferences={() => setRefsOpen(true)}
            from={from}
            here={tagHere}
          />
          {/* Over the host, as a list's post card raises its own
              (`post-card.tsx`): one path, `postDetail.refsSheet`, wherever it
              is raised (ProfileComments.md:13, FeedKinds.md:41; round 87); its
              rows carry the list's origin, and on a tag page that tag's row
              stands inert (TagPage.md:45). */}
          <RefsSheet
            node={REFS_SHEET}
            open={refsOpen}
            onClose={() => setRefsOpen(false)}
            topics={comment.topics}
            count={comment.referenceCount}
            references={cited.references}
            failed={cited.failed}
            onRetry={cited.retry}
            from={from}
            citedPostFrom={from}
            here={tagHere}
            testId={`${testId}-refs-sheet`}
          />
        </>
      )}
    </>
  );

  const card = (
    <Card
      testId={testId}
      node={node}
      attach={attach}
      door={place !== null}
      onOpen={place === null ? undefined : () => router.push(place)}
    >
      {/* THE TARGET POINTER (`CommentCard`'s line shape; ProfileComments.md:5):
          one line, one tap to what it names — the target kind's glyph, then
          `On …` in the quiet ink, ellipsized. Its own link beside the card's
          others, never inside one (`Card`'s redundant-click pattern). */}
      {line && head !== null && headHref !== null && (
        <Link
          href={headHref}
          // Named as it reads, as the head row is: the cut line's parts are
          // flex items, which accessible-name rules may join without their
          // space.
          aria-label={`On ${head.label}`}
          {...testAttributes(part(node, "target"), `${testId}-target`)}
          className="cg-state cg-focus cg-hit flex max-w-full items-center gap-2 rounded-small text-left text-on-surface-variant"
        >
          <Icon name={head.kind === "comment" ? "chat_bubble" : "dynamic_feed"} size={14} />
          {/* label-small whole (`CommentCard.jsx`, round 28). One line: the
              handle is the part cut, `'s comment` keeps its room
              (NamesLong.md:5-7, `nameInLine`). */}
          <span className="min-w-0 truncate text-label-small">
            {nameInLine(`On ${head.label}`)}
          </span>
        </Link>
      )}
      {!line && head !== null && headHref !== null ? (
        <div className="flex flex-col">
          {/* THE HEAD ROW — its own door, to what it names. A removed target
              keeps its row: its mark keeps its space empty and the title's
              place reads the removal mark's line in the system's voice. */}
          <Link
            href={headHref}
            aria-label={`On ${head.label}`}
            // The master's `data-node="target"` in both shapes (CommentCard.jsx).
            {...testAttributes(part(node, "target"), `${testId}-head`)}
            className="cg-state cg-focus flex items-center gap-3 rounded-small"
          >
            <NodeMark kind={head.kind} src={head.cover} redacted={head.removed} testId={`${testId}-head-mark`} />
            <span className="flex min-w-0 flex-col">
              <span
                data-testid={`${testId}-head-title`}
                // The removal line in the system's voice: label-large whole but
                // for its weight, the body's 400, in the quiet ink — the master's
                // one-part override (`CommentCard.jsx`: `fontWeight:
                // targetDetail.removed ? 400 : …`), the register `Deleted
                // account` takes.
                className={`truncate ${
                  // A removed comment's title stays its author's handle; the
                  // mark is its second line, already in the quiet ink.
                  head.removed && head.kind === "post"
                    ? "text-label-large [font-weight:400] text-on-surface-variant"
                    : "text-label-large"
                }`}
              >
                {head.title}
              </span>
              <span className="truncate text-body-small text-on-surface-variant">{head.sub}</span>
            </span>
          </Link>
          {/* THE CONNECTOR: a hairline rule down from the head's mark — centred
              on its 32px tile — to the comment, which hangs inset beside it. */}
          <div className="ml-[15px] flex flex-col gap-3 border-l-2 border-outline-variant pt-3 pl-[27px]">
            {ownPart}
          </div>
        </div>
      ) : (
        ownPart
      )}
      {isPending(comment) && <PendingMarker testId={`${testId}-pending`} />}
      {/* The opinion's own `Still settling`, over the row (`CommentCard.jsx:460`),
          never a second under the card's own (PadPendingReview.md:23). */}
      <SettlingSlot slotRef={setSettlingSlot} testId={testId} />
      {/* One affordance row, as on the post card: the opinion leads and it
          spreads across the card (`CommentCard.jsx`, jakob's ruling, the geek
          round), every control on a 48px target. */}
      <div
        {...testAttributes(part(node, "actionRow"), `${testId}-affordances`)}
        className="flex w-full min-w-0 flex-wrap items-center justify-between gap-x-2 gap-y-1"
      >
        <StanceControl
          target={{ id: comment.id, kind: "comment", label: "this comment" }}
          subject={commentSubject(comment)}
          testIdPrefix={`${testId}-stance`}
          node={part(node, "actionRow.stance")}
          rowSlot={rowSlot}
          settlingSlot={isPending(comment) ? null : settlingSlot}
        />
        {/* OPINION, THEN THE SCORE, THEN THE REPLY GLYPH (FeedKinds.md:3),
            the row and its controls wearing the card's registered
            `actionRow` parts (round 23). */}
        {scoreOrigin !== undefined && (
          <ScoreSlot
            targetId={comment.id}
            kind="comment"
            pending={isPending(comment)}
            cover={() => commentCover(comment)}
            origin={scoreOrigin}
            node={part(node, "actionRow.score")}
            testId={`${testId}-score`}
          />
        )}
        {/* THE LINE SHAPE'S REPLY IS THE THREAD'S TEXT BUTTON (`CommentCard`
            without `replyGlyph`): the thread opens, its composer aimed at
            this comment (ProfileComments.md:27) — and a removed comment keeps
            it, as in its thread (CommentRemoved.md). An applicant's stands
            locked and answers in the snackbar, never the composer (:29). */}
        {line && place !== null && reply === "open" && (
          <Link
            href={`${place}&reply=1`}
            {...testAttributes(part(node, "actionRow.reply"), `${testId}-reply`)}
            className={buttonClassName({ variant: "text", size: "sm" })}
          >
            Reply
          </Link>
        )}
        {line && place !== null && reply === "locked" && (
          <button
            type="button"
            {...testAttributes(part(node, "actionRow.reply"), `${testId}-reply`)}
            onClick={() => onNotify(COMMENT_LOCKED)}
            className={`${buttonClassName({ variant: "text", size: "sm" })} opacity-[var(--state-disabled)]`}
          >
            Reply
          </button>
        )}
        {!line && place !== null && !redacted && (
          <Link
            href={`${place}&reply=1`}
            aria-label={handle === null ? "Reply" : `Reply to @${handle}`}
            {...testAttributes(part(node, "actionRow.reply"), `${testId}-reply`)}
            className="cg-state cg-focus cg-hit flex flex-none items-center rounded-full px-2 py-1.5 text-on-surface-variant"
          >
            <Icon name="chat_bubble" size={18} />
          </Link>
        )}
        {!line && threadPost !== null && (
          <ShareButton
            href={`/posts/${threadPost}?comment=${comment.id}`}
            targetLabel="this comment"
            onCopied={onLinkCopied}
            testId={`${testId}-share`}
            node={part(node, "actionRow.share")}
          />
        )}
      </div>
      {/* THE ROW-LINE SLOT, inside the card under the action row (jakob
          2026-12-07, point 5 (a); `CommentCard.jsx`'s `rowLine`): the stance's
          own lines first, placed there by the control (`rowSlot`), then a save
          or unsave of this comment that did not go through, and the author's
          removal after its dialog closed (CommentRemoveConfirm.md:23-29, :37). */}
      <RowLineSlot slotRef={setRowSlot} testId={testId}>
        {comfort !== null && <RowLine state={comfort} testId={`${testId}-row-line`} />}
        <RemovalLine node={comment.id} testId={`${testId}-removal-line`} />
      </RowLineSlot>
    </Card>
  );
  // NO VIEW-REPLIES LINE on any host of this card (ProfileComments.md:49,
  // ProfileCommentsOwn.md:15, FeedKinds.md:25, History.md:41, Saved.md:19,
  // TagPage.md:17): the collapsed branch is the thread's own line, and the
  // card's door already opens the thread on this comment.
  return card;
}
