"use client";

// THE TAG CARD — a topic met in a feed, and a glimpse of what carries it
// (`_shared.jsx` `TagFeedCard`, jakob's pick 2026-10-01; FeedTagShapes.md,
// FeedKinds.md). The lead is the topic's `#` tile beside its name; the body
// is the newest things tagged, their marks side by side and the newest one
// named over its author, so the card reads as a door to a place rather than a
// post inside a header. The card opens the tag's page.
//
// THE ROW READS OPINION · SCORE · THE KIND'S OWN ACT · SHARE (FeedKinds.md):
// the topic's Affinity on the tag page's own words (`AFFINITY_AXES`), the
// score slot waiting with every card's (`post-card.tsx`: no field carries a
// card's score until the ranker's figure reaches the contract), `Tag a new
// post with it` — the composer opened with the tag already staged — and the
// share the tag page's row ends with. A Type has no license, is never cited
// and is never saved, so the card carries no ⋮.
//
// THE WHY-LINE STANDS ONLY WHERE THE TAG REACHES THE READER THROUGH SOMEONE
// (History.md:59: "no history.tagCard.through stands GIVEN the tag reaches
// the reader through no one"). Whom a tag reaches the reader through is the
// strongest paths' people — ranker math (feed-ranking.md §11) no field
// carries yet — so `through` is handed in by the host and every host today
// hands none.
//
// AN EMPTY TAG keeps its card, and its glimpse gives way to one quiet line,
// `Nothing carries this tag right now.`, with no age, since nothing is newest.
//
// A REMOVED THING IS NEVER NAMED (FeedTagShapes.md:21, :29; jakob
// 2026-12-11). The glimpse names the newest thing that still stands, stepping
// past a removed newer one, and its how-many-more still counts the removed
// beside it (:19). With every thing removed the glimpse gives way to the tag
// page's own quiet line, `{n} removed things aren't shown.`, and no age. Both
// numbers and the named thing are the server's word on the whole tag
// (`taggedContentCount`, `newestUnremovedContent`); the three rows the card
// also reads (`taggedContent(limit: 3)`) are its marks alone.
//
// THE NAMED THING'S MARK LEADS THE ROW (:23 read with :21), also where that
// thing is older than the three rows; the other marks keep their order.

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { firstLine, postTitle } from "@/lib/content/naming";
import { useAuthPhase } from "@/lib/session/provider";
import { POST_LOCKED, useReaderIsApplicant } from "@/lib/session/reader-state";
import { carrySnackbar } from "./carried-snackbar";
import { Card } from "./card";
import { part, testAttributes, type DataNode } from "./data-node";
import { Icon } from "./icons";
import { JoinPrompt } from "./join-prompt";
import { nameInLine } from "./names";
import { NodeMark } from "./node-mark";
import { ScoreSlot } from "@/lib/score/score-slot";
import type { TraceOrigin } from "@/lib/score/trace-session";
import { topicCover } from "@/lib/score/cover";
import { ShareButton } from "./share-button";
import { RowLineSlot, SettlingSlot, useRowLineSlot } from "./row-line-slot";
import { StanceControl } from "./stance-control";
import { AFFINITY_AXES } from "./stance-format";
import { shortTimestamp } from "./timestamp";

/** The kind's own act (FeedKinds.md; `_shared.jsx` `TAG_ACT`). */
export const TAG_ACT = "Tag a new post with it";

/** An empty tag's glimpse: `TagPageEmpty`'s own first sentence. */
export const TAG_NOTHING_RECENT = "Nothing carries this tag right now.";

/** Every thing carrying the tag was removed: the tag page's own words (TagPage.md:63). */
export const tagCardLeftOut = (count: number): string =>
  count === 1 ? "1 removed thing isn't shown." : `${count} removed things aren't shown.`;

/** How many tagged things the glimpse marks: the board's three. */
export const TAG_GLIMPSE_LIMIT = 3;

/** The why-line's own two-name law (`_shared.jsx` `reachesThrough`). */
const WHY_LINE_CHARS = 46;

type Moderated = { readonly value?: string | null; readonly status: string };

type Attachment = {
  readonly url: string;
  readonly status: string;
  readonly mimeType: string;
  readonly coverMedia?: { readonly url: string; readonly status: string } | null;
};

/** One of the newest things the tag carries, as the glimpse marks it. */
export type MarkedThing =
  | {
      readonly __typename: "Post";
      readonly id: string;
      readonly title: { readonly status: string } | null;
      readonly content: { readonly status: string } | null;
      readonly attachments: readonly Attachment[];
    }
  | {
      readonly __typename: "Comment";
      readonly id: string;
      readonly content: { readonly status: string } | null;
    }
  | { readonly __typename: string };

/** The newest thing the tag carries that was not removed, as the glimpse marks and names it. */
export type NamedThing =
  | {
      readonly __typename: "Post";
      readonly id: string;
      readonly title: Moderated | null;
      readonly content: Moderated | null;
      readonly attachments: readonly Attachment[];
      readonly author: { readonly handle: string } | null;
      readonly createdAt: string;
    }
  | {
      readonly __typename: "Comment";
      readonly id: string;
      readonly content: Moderated | null;
      readonly author: { readonly handle: string } | null;
      readonly createdAt: string;
    }
  | { readonly __typename: string };

/** The topic the card draws. */
export type TagCardTopic = {
  readonly id: string;
  readonly name: Moderated;
  /** The newest few things carrying it, removed ones included. */
  readonly taggedContent: readonly { readonly node: MarkedThing }[];
  /** How many things carry it, removed ones included. */
  readonly taggedContentCount: number;
  /** Null when nothing carries it, and when every thing carrying it was removed. */
  readonly newestUnremovedContent: { readonly node: NamedThing } | null;
};

type Mark = {
  readonly id: string;
  readonly kind: "post" | "comment";
  readonly cover: string | null;
  readonly removed: boolean;
};

function markOf(thing: MarkedThing): Mark | null {
  if (thing.__typename === "Post" && "attachments" in thing) {
    const removed = thing.content?.status === "REDACTED" || thing.title?.status === "REDACTED";
    const cover = thing.attachments[0];
    const still = cover === undefined || cover.status === "REDACTED"
      ? null
      : cover.mimeType.startsWith("video/")
        ? cover.coverMedia && cover.coverMedia.status !== "REDACTED"
          ? cover.coverMedia.url
          : null
        : cover.url;
    return { id: thing.id, kind: "post", cover: removed ? null : still, removed };
  }
  if (thing.__typename === "Comment" && "content" in thing) {
    return { id: thing.id, kind: "comment", cover: null, removed: thing.content?.status === "REDACTED" };
  }
  return null;
}

type Named = { readonly title: string; readonly handle: string | null; readonly createdAt: string };

function nameOf(thing: NamedThing): Named | null {
  if (thing.__typename === "Post" && "attachments" in thing) {
    return { title: postTitle(thing), handle: thing.author?.handle ?? null, createdAt: thing.createdAt };
  }
  if (thing.__typename === "Comment" && "createdAt" in thing) {
    return {
      title: firstLine(thing.content?.value ?? ""),
      handle: thing.author?.handle ?? null,
      createdAt: thing.createdAt,
    };
  }
  return null;
}

/** `Reaches you through @ada and @tobias`, `… @ada and 3 others`, or `Through @ada`. */
export function reachesThrough(handles: readonly string[]): string {
  const named = handles.map((handle) => `@${handle}`);
  const full = `Reaches you through ${
    named.length > 2 ? `${named[0]} and ${named.length - 1} others` : named.join(" and ")
  }`;
  return full.length > WHY_LINE_CHARS ? `Through ${named[0]}` : full;
}

export function TagFeedCard({
  topic,
  from,
  through = [],
  testId,
  node,
  onLinkCopied,
  scoreOrigin,
}: {
  topic: TagCardTopic;
  /** Where the card stands, for its score slot's trace; absent, no score is drawn. */
  scoreOrigin?: TraceOrigin;
  /** The surface the tag page's back arrow names (`history`). */
  from: string;
  /** Whom the tag reaches the reader through — none until the ranker says (History.md:59). */
  through?: readonly string[];
  testId: string;
  /** The registered card (`history.tagCard`); its parts carry the design's ids. */
  node?: DataNode;
  onLinkCopied: () => void;
}) {
  const router = useRouter();
  const applicant = useReaderIsApplicant();
  const phase = useAuthPhase();
  const [joinOpen, setJoinOpen] = useState(false);
  const [rowSlot, setRowSlot] = useRowLineSlot();
  const [settlingSlot, setSettlingSlot] = useRowLineSlot();
  const name = topic.name.value ?? "";
  const tag = `#${name}`;
  const href = `/topics/${encodeURIComponent(name)}?from=${from}`;
  const count = topic.taggedContentCount;
  // The named thing: the newest that still stands (FeedTagShapes.md:21).
  // With every thing removed the card reads its leftOut line in the glimpse's
  // place: `feed.tagCard.leftOut` (FeedTagShapes.md:29) and, the same words,
  // `history.tagCard.leftOut` (HistorySearch.md:51, jakob 2026-12-16, point 6).
  const standing = topic.newestUnremovedContent;
  const allRemoved = count > 0 && standing === null;
  const newest = standing === null ? null : nameOf(standing.node);
  const lead = standing === null ? null : markOf(standing.node);
  const others = topic.taggedContent.map(({ node: thing }) => markOf(thing)).filter((mark) => mark?.id !== lead?.id);
  const marks = [lead, ...others]
    .filter((mark): mark is Mark => mark !== null)
    .slice(0, TAG_GLIMPSE_LIMIT);
  const stamp = newest === null ? "" : shortTimestamp(newest.createdAt);

  return (
    <Card testId={testId} node={node} door>
      <div className="flex items-center justify-between gap-2">
        {/* THE CARD OPENS THE TAG'S PAGE: one link over the lead, so there is
            one tab stop to it; the row keeps its own meanings. */}
        <Link
          href={href}
          data-testid={`${testId}-link`}
          className="cg-focus cg-door flex min-w-0 items-center gap-2.5"
        >
          <NodeMark kind="topic" node={part(node, "mark")} />
          <span className="flex min-w-0 flex-col">
            <span
              {...testAttributes(part(node, "name"), `${testId}-name`)}
              className="truncate text-label-large"
            >
              {tag}
            </span>
            {through.length > 0 && (
              <span
                {...testAttributes(part(node, "through"), `${testId}-through`)}
                className="truncate text-body-small text-on-surface-variant"
              >
                {reachesThrough(through)}
              </span>
            )}
          </span>
        </Link>
        {stamp !== "" && newest !== null && (
          <time
            dateTime={newest.createdAt}
            {...testAttributes(part(node, "timestamp"), `${testId}-timestamp`)}
            className="flex-none text-body-small text-on-surface-variant"
          >
            {stamp}
          </time>
        )}
      </div>
      <Link href={href} tabIndex={-1} aria-hidden="true" className="cg-door block">
        {allRemoved ? (
          <span
            {...testAttributes(part(node, "leftOut"), `${testId}-leftOut`)}
            className="text-body-small text-on-surface-variant"
          >
            {tagCardLeftOut(count)}
          </span>
        ) : newest === null ? (
          <span
            {...testAttributes(part(node, "nothing"), `${testId}-nothing`)}
            className="text-body-small text-on-surface-variant"
          >
            {TAG_NOTHING_RECENT}
          </span>
        ) : (
          <span
            {...testAttributes(part(node, "glimpse"), `${testId}-glimpse`)}
            className="flex min-w-0 items-center gap-3"
          >
            <span className="flex flex-none gap-1">
              {marks.map((mark) => (
                <NodeMark key={mark.id} kind={mark.kind} src={mark.cover} redacted={mark.removed} />
              ))}
            </span>
            <span className="flex min-w-0 flex-col">
              <span
                {...testAttributes(part(node, "glimpse.newest"), `${testId}-newest`)}
                className="truncate text-label-large"
              >
                {newest.title}
              </span>
              {/* One line, clipped at its end; a long handle is the part cut
                  and ` · and N more` keeps its room (NamesLong.md:5-7). */}
              <span
                {...testAttributes(part(node, "glimpse.by"), `${testId}-by`)}
                className="min-w-0 truncate text-body-small text-on-surface-variant"
              >
                {nameInLine(
                  `${newest.handle === null ? "" : `@${newest.handle}`}${
                    count > 1 ? ` · and ${count - 1} more` : ""
                  }`,
                )}
              </span>
            </span>
          </span>
        )}
      </Link>
      {/* The opinion's own `Still settling`, over the row: the card is
          `PostCard`'s (`_shared.jsx` `TagFeedCard`), its marker's place. */}
      <SettlingSlot slotRef={setSettlingSlot} testId={testId} />
      <div
        {...testAttributes(part(node, "actionRow"), `${testId}-affordances`)}
        className="flex w-full min-w-0 flex-nowrap items-center justify-between gap-2"
      >
        {/* A name moderation took away is a topic with nothing to stance
            toward: the canonical name IS the target's identity (the tag
            page's own rule). */}
        {name !== "" && (
          <StanceControl
            target={{ id: name, kind: "topic", label: tag }}
            testIdPrefix={`${testId}-stance`}
            axes={AFFINITY_AXES}
            node={part(node, "actionRow.stance")}
            rowSlot={rowSlot}
            settlingSlot={settlingSlot}
          />
        )}
        {/* OPINION, THEN THE SCORE, THEN THE KIND'S OWN ACT (FeedKinds.md:3). */}
        {scoreOrigin !== undefined && (
          <ScoreSlot
            targetId={topic.id}
            kind="topic"
            pending={false}
            cover={() => topicCover(name)}
            origin={scoreOrigin}
            node={part(node, "actionRow.score")}
            testId={`${testId}-score`}
          />
        )}
        <button
          type="button"
          aria-label={TAG_ACT}
          // A guest is asked over the read, never bounced (FeedTagShapes.md:31,
          // GuestGate.md:3); an applicant is told on the shell's snackbar,
          // never the wizard (`reader-state.ts`; the bar's New post, the same door).
          onClick={() => {
            if (phase !== "signedIn") setJoinOpen(true);
            else if (applicant) carrySnackbar(POST_LOCKED);
            else router.push(`/compose?tag=${encodeURIComponent(name)}`);
          }}
          {...testAttributes(part(node, "actionRow.compose"), `${testId}-compose`)}
          className="cg-state cg-focus cg-hit flex flex-none items-center rounded-full border-0 bg-transparent px-2 py-1.5 text-on-surface-variant"
        >
          <Icon name="add" size={18} />
        </button>
        <ShareButton
          href={`/topics/${encodeURIComponent(name)}`}
          targetLabel={tag}
          onCopied={onLinkCopied}
          testId={`${testId}-share`}
          node={part(node, "actionRow.share")}
        />
      </div>
      {/* THE ROW-LINE SLOT, inside the card under the action row (RowSigning.md:25;
          `PostCard.jsx`'s `rowLine`, the shell this card rides): the stance's
          own lines. */}
      <RowLineSlot slotRef={setRowSlot} testId={testId} />
      {/* Conditionally mounted, as every card's ask is: `JoinPrompt` draws
          its own dialog and covers the surface while it stands. */}
      {joinOpen && <JoinPrompt open onClose={() => setJoinOpen(false)} />}
    </Card>
  );
}
