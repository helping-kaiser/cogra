"use client";

// The post card — `design/components/content/PostCard.jsx`, and the one
// component both surfaces draw, because "the moment a piece appears on a
// second surface it moves into the shared module; a copy is never the answer"
// is what produced the three drifted copies this replaces.
//
// PEOPLE FIRST (§1): the author leads. The chip sits ABOVE the content on both
// variants, never below it as a byline — including on a media post, where
// every other product would put the picture first.
//
// THE BODY IS WORDS XOR MEDIA (`docs/instances/post.md`): a media post carries
// no `content` at all, because the words beside a picture ARE the description.
// One order for both kinds — TITLE · BODY · DESCRIPTION — so the two shapes
// read as one card re-proportioned rather than two layouts. Handed both (an
// impossible post), the card draws the documented media reading and the
// `content` never appears: the manifest is the body, and half a card is better
// than an invented one.
//
// THE AFFORDANCE ROW is one line that never wraps, in a fixed order — stance,
// Post Score, comments, share. A second row reads as a second kind of thing
// and costs the height the post does not have; that constraint is why every
// affordance in it is glyph-plus-number rather than words.
//
// STRICTLY BELOW 360px OF VIEWPORT WIDTH, SHARE LEAVES THE ROW (design/readme.md,
// jakob 2026-09-17, sharpened 2026-09-22 — PR #794): the row gives way from
// its end, and the reader's overflow menu holds what it lost, leading the
// sheet (`post-menu.ts`). AT 360 the wide row stands — 360dp is mainstream
// android, so the narrow treatment is for the genuinely small.
//
// THE FEED SCORE stands second (`ScoreSlot`): the figure the latest fetch of
// the post found, and the door to its trace — every number is explainable
// (`ExplainableNumber`). A surface hands the card its `scoreOrigin`, which
// names the trace's back arrow; a card mounted where no score is drawn (a
// composer's preview) is handed none and draws no slot.

import Link from "next/link";
import { useRef, useState, type ReactNode } from "react";

import { isPending, type PostView } from "@/lib/api/content-api";
import { postCover } from "@/lib/score/cover";
import { isStreamClip } from "@/lib/reel/stream-clip";
import { ScoreSlot } from "@/lib/score/score-slot";
import type { TraceOrigin } from "@/lib/score/trace-session";
import { RemovedPlaceholder } from "@/lib/ui2/media/removed-placeholder";
import { OverflowTrigger } from "@/lib/ui2/overflow-menu";
import { RefsSheet } from "@/lib/ui2/refs-sheet";
import type { ReferenceClaimNode } from "@/lib/references/claims";
import { useCommentCount } from "@/lib/hidden/provider";
import { useReferencesOnOpen } from "@/lib/references/use-references-on-open";
import { ActorChip } from "./actor-chip";
import { Card } from "./card";
import { useClampFold } from "./clamp-fold";
import { part, testAttributes, type DataNode } from "./data-node";

import { Icon } from "./icons";
import { useNarrowShare } from "./narrow-share";
import { PendingMarker } from "./pending-marker";
import { RowLine } from "./row-line";
import { RowLineSlot, SettlingSlot, useRowLineSlot } from "./row-line-slot";
import { useComfortLine } from "@/lib/saved/comfort-line";
import { RemovalLine } from "@/lib/removal/removal-line";
import { bodyIsSensitive, payloadIsRedacted, removalReason } from "@/lib/content/body";
import {
  VeilPart,
  PostMedia,
  hasMedia,
  removalWhen,
  sensitiveSignature,
} from "./post-media";
import { ShareButton } from "./share-button";
import { StanceControl } from "./stance-control";
import { shortTimestamp } from "./timestamp";
import { TopicsLine } from "./topics-line";
import { nameInText } from "./names";
import { WRITTEN } from "./written";

/** The tags-and-references sheet as the detail registers it (nodes.json, RefsSheet). */
const REFS_SHEET: DataNode = { path: "postDetail.refsSheet" };

/* THE CLAMPS — the media law's drawn ones (title 1 line, body 18, description
   2; tmp_dev/2026-09-11-mvp-design-queue-rulings.md): the description is the
   caption, two lines on both kinds of post, and the text body's eighteen keep
   a text post about as tall as a media post, so a feed of both keeps one
   rhythm. The detail view is the read surface and clamps nothing.
   `More` STANDS ONLY WHERE A CLAMP CUTS SOMETHING (`PostCard.jsx`: "only where
   there is something folded away"). The master offers it on a character
   estimate, and under every media caption, because a static render cannot
   measure; the card measures the clamped paragraph itself (`clamp-fold.ts`),
   so a caption that fits its two lines carries no opener. */
/**
 * The comments affordance: `chat_bubble` plus the count, the same
 * glyph-plus-number shape as the score beside it, with the count spoken by the
 * accessible name and zero showing the glyph alone.
 *
 * "Read the replies" is a different intent from "read the post", so it does not
 * hide behind the card tap. Its ruled destination is the comments sheet, over
 * whichever surface the card is on (jakob 2026-09-15) — the same full-function
 * thread from a feed card as from the detail.
 */
function CommentCount({
  count,
  href,
  onOpen,
  testId,
  node,
}: {
  count: number;
  href?: string;
  onOpen?: () => void;
  testId: string;
  /** The registered node (`….actionRow.comments`); the number is its `count`. */
  node?: DataNode;
}) {
  const label = count === 1 ? "1 comment" : `${count} comments`;
  const className =
    "cg-state cg-focus cg-hit flex flex-none items-center gap-1.5 rounded-full px-2 py-1.5 text-label-large text-on-surface-variant";
  const ids = testAttributes(node, testId);
  const inside = (
    <>
      <Icon name="chat_bubble" size={18} />
      {count > 0 && (
        // The count reads the door's label-large whole (PostCard.jsx).
        <span aria-hidden="true" {...testAttributes(part(node, "count"))}>
          {count}
        </span>
      )}
    </>
  );
  if (href !== undefined) {
    return (
      <Link href={href} aria-label={label} {...ids} className={className}>
        {inside}
      </Link>
    );
  }
  return (
    <button type="button" aria-label={label} {...ids} onClick={onOpen} className={className}>
      {inside}
    </button>
  );
}

/** A portrait clip's door on a card, the one media door that leads elsewhere (copy-voice). */
export const OPEN_THE_STREAM = "Open the stream";

export function PostCard({
  post,
  variant = "summary",
  href,
  shareHref = href,
  testId,
  authorTestId,
  stanceTestId,
  comments,
  commentsHref,
  onOpenComments,
  onLinkCopied,
  opinions = 0,
  onOpenOpinions,
  citedBy = 0,
  onOpenCitedBy,
  mediaAbove = false,
  onOpenMedia,
  stream,
  authorHere = false,
  tagHere = null,
  doorFrom = null,
  onOpenMenu,
  menuOpen = false,
  node,
  scoreOrigin,
  attach = false,
}: {
  /**
   * The post as its read drew it. A card read carries `referenceCount` only;
   * the detail's own read carries the list too (`PostDetail`), and then the
   * count is the list's length and the sheet reads nothing.
   */
  post: PostView & { readonly references?: readonly ReferenceClaimNode[] };
  /** The card hangs under a row flag (`TaggedRow`) and squares its top-left corner (`Card`'s `attach`). */
  attach?: boolean;
  /**
   * Where this card stands, for its score slot: the slot opens the trace and
   * this names the trace's back arrow (`Back to feed`, `Back to the post`,
   * `Back to History`…). Absent, the card draws no score.
   */
  scoreOrigin?: TraceOrigin;
  /**
   * THE SURFACE HOSTS THE MENU (ruling 84; `PostMenuHost`): the card draws its
   * ⋮ and the tap asks the host to raise the one sheet it keeps for every
   * card. Every surface that draws a summary card hosts it (round 36); the
   * detail's menu is its page header's.
   */
  onOpenMenu?: () => void;
  /** The host's sheet is up for this card — what the hosted ⋮ says it is. */
  menuOpen?: boolean;
  /**
   * The registered card node on a registered screen (`feed.card`,
   * `postDetail.card`), keyed by the post's id. The card's drawn parts then
   * carry the design's node ids (`data-node.ts`) instead of the ones derived
   * from `testId`, `authorTestId` and `stanceTestId`; everything that is not
   * a registered node — the sheets, the menu's rows, the veil — keeps those.
   */
  node?: DataNode;
  /** `detail` is the read surface: nothing clamps, and the title leads at `headline-small`. */
  variant?: "summary" | "detail";
  /** The post's own route — the summary card's link, and what share hands over. */
  href: string;
  /**
   * What share hands over, where the card's link carries an origin the shared
   * link must not (`?from=saved` names a back arrow, never a recipient's).
   */
  shareHref?: string;
  /** The card's test-id scope; every part of it derives from this. */
  testId: string;
  authorTestId: string;
  stanceTestId: string;
  /** The whole thread's count, off `Post.comments.totalCount`. */
  comments: number;
  /** Where the count leads on a card with no thread to raise. */
  commentsHref?: string;
  /** The count's ruled destination: the comments sheet, over this surface. */
  onOpenComments?: () => void;
  /** Says `Link copied` where the browser has no platform share sheet. */
  onLinkCopied: () => void;
  /**
   * How many PEOPLE hold an opinion on this post — the rows of the opinions
   * sheet the line opens, never a count of their records. DETAIL VARIANT
   * ONLY, and only above zero.
   */
  opinions?: number;
  /** Opens the opinions sheet. */
  onOpenOpinions?: () => void;
  /**
   * How many artifacts cite this one — the INBOUND mirror of `references`,
   * which counts what this post points at. DETAIL VARIANT ONLY, and only above
   * zero. Never folded into the references count: that number is the
   * tags-and-references sheet's length, and this is a different list by
   * different authors, in a different order.
   */
  citedBy?: number;
  /** Opens the cited-by sheet. */
  onOpenCitedBy?: () => void;
  /**
   * The surface is already showing this post's media above the card, so the
   * card draws none — the video detail, where "THE CLIP STANDS ABOVE THE
   * CARD, not inside it — which is why the author chip leads the card rather
   * than the screen" (`screens/PostDetailVideo.jsx:7-10`).
   *
   * It moves the GALLERY only. Whether the post bears media is still what
   * decides everything else the card reads off it — words xor media above all:
   * the clip is the body wherever it is drawn, so standing it above the card
   * cannot turn a caption into one.
   */
  mediaAbove?: boolean;
  /**
   * Opens the fullscreen viewer on one attachment of this post.
   *
   * THE DETAIL'S ALONE. The graph draws exactly one edge from a card's media to
   * the viewer and it starts at `PostDetail` — "detail media → the frame, whole
   * and full-screen" (graph.json, `PostDetail` via 4). On the FEED the tap
   * already means something else and the card's own link owns it: "the card's
   * tap opens the post, the post's tap opens the frame"
   * (`ViewerPicture.jsx:2-3`). So a summary card is handed none.
   */
  onOpenMedia?: (index: number) => void;
  /**
   * THE STREAM THIS CARD'S SURFACE OPENS (Reel.md:3): where the card stands in
   * a list the stream narrows — the feed, Saved, History, a profile's posts, a
   * tag page — a portrait clip's tap opens the stream on it, `onOpen` handing
   * the session the surface's list first. Absent, every media tap opens the
   * post.
   */
  stream?: { readonly href: string; readonly onOpen: () => void };
  /**
   * The card stands on its author's own profile (the posts view), where the
   * author chip would open the page it is on: the chip is drawn inert
   * (ProfilePosts.md:27, `ActorChip`'s `here`).
   */
  authorHere?: boolean;
  /**
   * The canonical name of the tag whose page the card stands on: that tag's
   * chip, and its row in the card's sheet, would open the page they are on,
   * so they are drawn inert (jakob, hand test 2026-11-23; `authorHere`'s twin).
   */
  tagHere?: string | null;
  /**
   * The origin every door out of the card carries — its author chip, its tag
   * chips and its sheet's rows — so what they open names where the card stood
   * (`back-origin.ts`).
   */
  doorFrom?: string | null;
}) {
  const detail = variant === "detail";
  const [open, setOpen] = useState(false);
  // The tags-and-references sheet, raised by the line that counts them.
  const [refsOpen, setRefsOpen] = useState(false);
  // The count the line prints, and the rows the sheet lists — read by id as it
  // rises unless the post's own read carried them (`useReferencesOnOpen`).
  const referenceCount = post.references?.length ?? post.referenceCount;
  const cited = useReferencesOnOpen({
    open: refsOpen,
    node: { kind: "Post", id: post.id },
    count: referenceCount,
    held: post.references,
  });
  const actionRow = useRef<HTMLDivElement | null>(null);
  const commentCount = useCommentCount(post, comments, actionRow);
  // THE NARROW-SHARE FOLD (design/readme.md, jakob 2026-09-17, sharpened
  // 2026-09-22 — PR #794): strictly below 360px the row sheds Share and the
  // host's menu leads with it instead (`PostMenuHost`); at 360 the wide
  // layout stands.
  const narrow = useNarrowShare();
  const comfort = useComfortLine(post.id);
  const [rowSlot, setRowSlot] = useRowLineSlot();
  const [settlingSlot, setSettlingSlot] = useRowLineSlot();

  const redacted = payloadIsRedacted(post);
  const media = !redacted && hasMedia(post);
  // What the card DRAWS, as distinct from what the post bears.
  const drawsMedia = media && !mediaAbove;
  // The one predicate the stream narrows by (`stream-clip.ts`), so a clip
  // whose tap opens the stream is always a clip the stream carries.
  const streamsOnTap = !detail && drawsMedia && stream !== undefined && isStreamClip(post);
  const veiled = !redacted && bodyIsSensitive(post);
  const title = redacted ? null : (post.title.value ?? null);
  // WORDS XOR MEDIA: the picture is the body, so a media post draws no
  // `content` even when a caller hands it one.
  const words = redacted || media ? null : (post.content.value ?? null);
  const description = redacted ? null : (post.description.value ?? null);
  const clamped = !detail && !open;
  const [holdBody, bodyFolds] = useClampFold(clamped, words);
  const [holdDescription, descriptionFolds] = useClampFold(clamped, description);
  const folded = bodyFolds || descriptionFolds;
  const stamp = shortTimestamp(post.createdAt);

  // The SUMMARY title clamps to one line — readme §13's collapse order has the
  // title give way before media or the affordance row ever shrink. The detail
  // title never clamps and stands at `headline-small`.
  const heading =
    title === null ? null : detail ? (
      <h1 className={`cg-selectable text-headline-small ${WRITTEN}`} {...testAttributes(part(node, "title"), `${testId}-title`)}>
        {nameInText(title)}
      </h1>
    ) : (
      <h2
        className={`line-clamp-1 text-title-medium ${WRITTEN}`}
        {...testAttributes(part(node, "title"), `${testId}-title`)}
      >
        {nameInText(title)}
      </h2>
    );

  const hasWords = words !== null && words !== "";
  const hasDescription = description !== null && description !== "";
  // THE VEIL COVERS THE BODY PART BY PART, AS ONE (`PostCard.jsx`; readme §9;
  // seam 253, the caption veil): the media wears the media face, each
  // paragraph — the words, the description under a picture — blurs IN PLACE
  // with its `Show`, and the title stays outside, readable. Every part keys
  // the post's one reveal (`VeilPart`), so one tap lifts them all. The source
  // line stands once per post: on the media face where the card draws one,
  // else on the first paragraph of a words-only post (FeedWordsSensitive.md;
  // LadderStates.md), and words under a clip lifted above the card leave it
  // to that clip's face. The first face keeps the card's `-veil` id.
  const firstFace = drawsMedia ? "media" : hasWords ? "words" : "description";
  const veilPart = (child: ReactNode, face: "media" | "text", named: boolean, which: typeof firstFace) => (
    <VeilPart
      veiled={veiled}
      marks={post}
      face={face}
      named={named}
      testId={which === firstFace ? testId : `${testId}-${which}`}
      nodeId={post.id}
      signature={sensitiveSignature(post)}
    >
      {child}
    </VeilPart>
  );
  const bodyText = (
    <>
      {!media && heading}
      {hasWords &&
        veilPart(
          <p
            ref={holdBody}
            {...testAttributes(part(node, "body"), `${testId}-body`)}
            className={
              detail
                ? `cg-selectable whitespace-pre-wrap text-body-large ${WRITTEN}`
                : `text-body-medium ${WRITTEN} ${open ? "" : "line-clamp-[18]"}`
            }
          >
            {nameInText(words)}
          </p>,
          "text",
          !media,
          "words",
        )}
      {hasDescription &&
        veilPart(
          <p
            ref={holdDescription}
            {...testAttributes(part(node, "description"), `${testId}-description`)}
            // The words under a picture post's pictures are content on its
            // own page (design/readme.md:611; jakob 2026-12-11, b2).
            className={`${detail ? "cg-selectable " : ""}text-body-medium text-on-surface-variant ${WRITTEN} ${
              detail || open ? "" : "line-clamp-2"
            }`}
          >
            {nameInText(description)}
          </p>,
          "text",
          !media && !hasWords,
          "description",
        )}
    </>
  );
  // The media under its face, which always names the source (Q47).
  const veiledMedia = (child: ReactNode) => veilPart(child, "media", true, "media");
  // TITLE · BODY · DESCRIPTION STAND 4px APART (`PostCard.jsx` `textBlock`,
  // `--space-1`: "two fields, one visible join"), and the block stands the
  // card's 12px under the media, as its own child of the card does on the
  // board. With nothing in it, nothing is drawn — an empty block would still
  // spend that 12px.
  const hasText = (!media && heading !== null) || hasWords || hasDescription;
  const textBlock = hasText ? <div className="flex flex-col gap-1">{bodyText}</div> : null;

  return (
    <Card testId={testId} node={node} door={!detail && !redacted} attach={attach}>
      {/* AUTHOR, TIMESTAMP, AND THE ⋮ — the card's header line. ON A DETAIL
          SURFACE THE PAGE HEADER OWNS THE ONE OVERFLOW (`_shared.jsx:341-346`
          — the master hides the card's dot in `detail`): two dots would be two
          menus for one post. A summary card keeps its own, because in a feed
          there is no header to carry it (`PostCard.jsx:262`). */}
      <div className="flex items-center justify-between gap-2">
        {post.author && (
          <ActorChip
            handle={post.author.handle}
            displayName={post.author.displayName.value}
            avatarUrl={post.author.avatar?.url}
            testId={authorTestId}
            node={part(node, "authorChip")}
            here={authorHere}
            from={doorFrom}
          />
        )}
        <div className="flex flex-none items-center gap-3">
          {stamp !== "" && (
            <time
              dateTime={post.createdAt}
              {...testAttributes(part(node, "timestamp"), `${testId}-timestamp`)}
              // body-small whole (PostCard.jsx, round 28).
              className="flex-none text-body-small text-on-surface-variant"
            >
              {stamp}
            </time>
          )}
          {/* A REMOVED POST KEEPS ITS ⋮ (FeedRemoved.md:9, ProfilePosts.md:13,
              ProfilePostsOwn.md:13): the reader's menu whole, or the author's
              less Edit, Mark as sensitive and Remove (`postMenuItems`'
              `removed`). The menu itself, and the sheets its rows open, belong
              to the host the card stands on (`PostMenuHost`, every host's one
              sheet). */}
          {!detail && onOpenMenu !== undefined && (
            <OverflowTrigger
              ariaLabel="More on this post"
              testId={`${testId}-menu`}
              node={part(node, "menu")}
              expanded={menuOpen}
              onOpen={onOpenMenu}
            />
          )}
        </div>
      </div>
      {/* The title stays ABOVE the media because it titles the thing — below
          it, it reads as a caption and the caption reads as a second caption.
          It is also OUTSIDE the veil, so choosing to look is informed. */}
      {media && heading}
      {redacted ? (
        // The skeleton, not a field: author, timestamp, thread position and the
        // stance a reader can still take are what survive, because no record
        // leaves the graph and no removal is silent.
        // THE MARK DATES ITSELF (`Removed.jsx`: `redacted={{ reason, when }}`):
        // `when` is the removal's own moment, read off the node's mark. Its
        // node is `<card>.removalMark`, with the mark's own `line`, `detail`
        // and `when` (nodes.json Removed, round 23).
        <RemovedPlaceholder
          reason={removalReason(post)}
          when={removalWhen(post)}
          node={part(node, "removalMark")}
          testId={`${testId}-removed`}
        />
      ) : (
        // THE BODY'S PARTS VEIL AS ONE (`veilPart` above): no wrapper stands
        // around them, so revealing moves nothing and the doors stay where
        // the card puts them.
        detail ? (
          <div className="flex flex-col gap-3">
            {drawsMedia &&
              veiledMedia(
                <PostMedia
                  node={post}
                  testId={`${testId}-media`}
                  dataNode={part(node, "media")}
                  preloadLead
                  // THE POST'S TAP OPENS THE FRAME (`ViewerPicture.jsx:2-3`).
                  onOpen={onOpenMedia}
                />,
              )}
            {textBlock}
          </div>
        ) : (
          /* TAPPING THE CARD OPENS THE POST — one link over the whole body,
             media included, so there is one tab stop rather than two to the
             same destination. Anything with its own meaning (the author chip,
             the affordance row, the opener) stands outside it. It is the
             card's DOOR (`cg-door`): hovered or pressed, the whole card takes
             the layer (`Card.jsx`, the K13 round). A veil's own controls ride
             inside it as the media discs do, each keeping its tap to itself
             (`BodyVeil`'s reveal stops the press, as `PostCard.jsx` draws). */
          streamsOnTap ? (
            /* A PORTRAIT CLIP'S TAP OPENS THE STREAM; any other media's tap
               opens the post (graph.json «post media»: "a portrait clip — the
               stream opens"; readme §13, the reel round). So the clip is its
               own door, to the stream. The words below it open the stream
               too: a post whose clip is at least as tall as it is wide has no
               page of its own, and this card stands in a list whose media
               opens the stream, so its words open that list's stream on the
               clip (Reel.md:5, :7's GIVEN not holding; jakob 2026-12-16,
               point 5d) — the clip and the words, two tab stops. */
            <div className="flex flex-col gap-3">
              <Link
                href={stream.href}
                onClick={stream.onOpen}
                // NAMED FOR ITS ACT, never by the clip's alt text, which
                // says what the clip shows and not what the tap does
                // (FeedShapes.md; copy-voice, *The stream and the viewer*).
                aria-label={OPEN_THE_STREAM}
                data-testid={`${testId}-stream-link`}
                className="cg-focus cg-door block"
              >
                {veiledMedia(<PostMedia node={post} testId={`${testId}-media`} dataNode={part(node, "media")} />)}
              </Link>
              {textBlock !== null && (
                <Link
                  href={stream.href}
                  onClick={stream.onOpen}
                  data-testid={`${testId}-link`}
                  className="cg-focus cg-door flex flex-col gap-3"
                >
                  {textBlock}
                </Link>
              )}
            </div>
          ) : (
            <Link
              href={href}
              data-testid={`${testId}-link`}
              className="cg-focus cg-door flex flex-col gap-3"
            >
              {drawsMedia &&
                veiledMedia(<PostMedia node={post} testId={`${testId}-media`} dataNode={part(node, "media")} />)}
              {textBlock}
            </Link>
          )
        )
      )}
      {/* `More` is a text control, not a link: it opens the text in place and
          never navigates, so it stands outside the link region. */}
      {!detail && !redacted && folded && (
        <button
          type="button"
          aria-expanded={open}
          {...testAttributes(part(node, "opener"), `${testId}-opener`)}
          onClick={() => setOpen((shown) => !shown)}
          className="cg-state cg-focus cg-hit self-start border-0 bg-transparent px-0 py-1 text-label-medium text-on-surface-variant"
        >
          {open ? "Less" : "More"}
        </button>
      )}
      {/* ONE LINE for topics and citations on both variants, and its handlers
          open the sheet the counts have always pointed at (graph.json: every
          `reference count` edge advances to `RefsSheet`). Which handler is the
          master's own split: on a detail surface the WHOLE line opens it, on a
          summary card the counts do and the chips still navigate. */}
      {!redacted && (
        <>
          <TopicsLine
            topics={post.topics.map((claim) => ({
              name: claim.hashtag.name.value ?? "",
              pending: claim.pending,
            }))}
            references={referenceCount}
            testIdPrefix={testId}
            node={part(node, "tagsLine")}
            onOpen={detail ? () => setRefsOpen(true) : undefined}
            onOpenReferences={detail ? undefined : () => setRefsOpen(true)}
            from={doorFrom}
            here={tagHere}
          />
          {/* THE SHEET RIDES THE CARD, not the page: the same card is the feed's
              summary, the profile's and the detail's, and every one of them
              carries the line that opens it. */}
          <RefsSheet
            open={refsOpen}
            onClose={() => setRefsOpen(false)}
            topics={post.topics}
            count={referenceCount}
            references={cited.references}
            failed={cited.failed}
            onRetry={cited.retry}
            from={doorFrom}
            // A cited post names where this card stood (PostDetail.md:75).
            citedPostFrom={doorFrom}
            here={tagHere}
            // ONE PATH WHEREVER IT IS RAISED (FeedKinds.md:41, History.md:67,
            // Saved.md:41, TagPage.md:37, ProfilePosts.md:5; round 87): a list's
            // card wears the detail's `postDetail.refsSheet`, never a host prefix.
            node={REFS_SHEET}
            testId={`${testId}-refs-sheet`}
          />
        </>
      )}
      {/* WHO HOLDS AN OPINION ON THIS, on the detail surface only
          (`PostCard.jsx`; readme item 55): a quiet count line under the tags
          line, in `TopicsLine`'s register — the affordance row is closed and
          nothing joins it. IT CARRIES NO FACE: a face on a post card already
          means "your opinion" (PostDetail.md). The count is the sheet's
          length — people, not records — and at zero there is no line. The
          count rides inside the name, `8 opinions on this post`, as the line
          under it does. */}
      {!redacted && detail && opinions > 0 && (
        <button
          type="button"
          className="cg-state cg-focus cg-hit flex w-full items-center border-0 bg-transparent p-0 text-left text-body-small text-on-surface-variant"
          {...testAttributes(part(node, "opinions"), `${testId}-opinions`)}
          onClick={onOpenOpinions}
        >
          <span>{opinions === 1 ? "1 opinion on this post" : `${opinions} opinions on this post`}</span>
        </button>
      )}
      {/* WHAT CITES THIS, as a count that opens the list holding them
          (`screens/CitedBy.jsx`; readme item 55), directly under the opinions
          line and in its register.

          IT IS NOT THE REFERENCES LINE GROWN A SECOND NUMBER. That line's count
          is the tags-and-references sheet's length — a law this leaves where it
          stands. Inbound citations are a different list, by different authors,
          in a different order, and folding them into one count would make
          neither number checkable.

          AT ZERO THERE IS NO ROW — a tap that can only open an empty list is a
          tap spent on nothing. The comment's door is its ⋮, where the row
          stands whatever the count is, and that is where the empty sheet
          lives. */}
      {/* THE COUNT RIDES INSIDE THE NAME (copy-voice, *The opinions list*;
          `PostCard.jsx`, the K13 round): the line's own words are its
          accessible name — `Cited by 4` — because a door's name replaces
          everything in it and the number is why the line exists. Drawn at
          body-small, it answers to 48px through `cg-hit`, its ink unchanged. */}
      {!redacted && detail && citedBy > 0 && (
        <button
          type="button"
          className="cg-state cg-focus cg-hit flex w-full items-center border-0 bg-transparent p-0 text-left text-body-small text-on-surface-variant"
          {...testAttributes(part(node, "citedBy"), `${testId}-cited-by`)}
          onClick={onOpenCitedBy}
        >
          <span>Cited by {citedBy}</span>
        </button>
      )}
      {/* Shown in full, marked quietly (design.md §9) — a pending post is real
          content whose place in the order is not yet fixed. */}
      {isPending(post) && <PendingMarker testId={`${testId}-pending`} />}
      {/* The opinion's own `Still settling`, in the marker's place over the
          row (`PostCard.jsx:552`), placed here by the control — never as a
          second one under the card's own (PadPendingReview.md:23). */}
      <SettlingSlot slotRef={setSettlingSlot} testId={testId} />
      {/* THE AFFORDANCE ROW. Stance leads — it is the gesture the product lives
          on — then the Post Score, then comments, then share. ONE LINE, NEVER
          WRAPPING. IT SPREADS ACROSS THE CARD (`PostCard.jsx`, jakob's ruling,
          the geek round): the controls sit at even intervals over the full
          width, share closing the row at its right edge — the thumb habit
          every reader has, and the last affordance reachable without crossing
          the first. Spreading is a distribution, not a re-ranking. */}
      <div
        ref={actionRow}
        {...testAttributes(part(node, "actionRow"), `${testId}-affordances`)}
        className="flex w-full min-w-0 flex-nowrap items-center justify-between gap-2"
      >
        <StanceControl
          target={{ id: post.id, kind: "post", label: "this post" }}
          testIdPrefix={stanceTestId}
          node={part(node, "actionRow.stance")}
          rowSlot={rowSlot}
          settlingSlot={isPending(post) ? null : settlingSlot}
        />
        {scoreOrigin !== undefined && (
          <ScoreSlot
            targetId={post.id}
            kind="post"
            pending={isPending(post)}
            cover={() => postCover(post)}
            origin={scoreOrigin}
            dashWhileSettling={detail}
            node={part(node, "actionRow.score")}
            testId={`${testId}-score`}
          />
        )}
        <CommentCount
          count={commentCount}
          // THE SHEET WINS WHEREVER IT IS OFFERED. A card handed a door to the
          // thread opens the thread; the route is the fallback for a card
          // mounted where no sheet is (a link is still better than a control
          // that goes nowhere).
          href={
            detail || onOpenComments !== undefined ? undefined : (commentsHref ?? href)
          }
          onOpen={onOpenComments}
          testId={`${testId}-comments`}
          node={part(node, "actionRow.comments")}
        />
        {/* SHARE LEAVES THE ROW STRICTLY BELOW 360px — the fold queue's first
            move (design/readme.md, jakob 2026-09-17, sharpened 2026-09-22 —
            PR #794). The reader's overflow menu holds it instead, leading
            the sheet. */}
        {!narrow && (
          <ShareButton
            href={shareHref}
            onCopied={onLinkCopied}
            testId={`${testId}-share`}
            node={part(node, "actionRow.share")}
          />
        )}
      </div>
      {/* THE ROW-LINE SLOT, inside the card under the action row
          (RowSigning.md:25; `PostCard.jsx`'s `rowLine`): the stance's own
          lines first, placed there by the control (`rowSlot`), then a
          read-side comfort on this post that did not go through — its save or
          unsave reverted — and the author's removal after its dialog closed
          (FeedRemoveConfirm.md:29, RemoveConfirm.md:37). */}
      <RowLineSlot slotRef={setRowSlot} testId={testId}>
        {comfort !== null && <RowLine state={comfort} testId={`${testId}-row-line`} />}
        <RemovalLine node={post.id} testId={`${testId}-removal-line`} />
      </RowLineSlot>
    </Card>
  );
}
