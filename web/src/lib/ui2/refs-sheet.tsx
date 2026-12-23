"use client";

// The tags-and-references sheet (`design/designs/canonical/screens/RefsSheet.jsx`,
// design/readme.md §13): the card's counts open it, and every signed act on the
// node gets a full row — leading mark, name, and the pair the author signed on
// it. One row shape across every node kind: the master's `ReferenceRow`.
//
// THIS SHEET IS THE REVEAL, AND THE ONLY ONE (jakob's ruling, the tag round). A
// chip's tap goes to the tag's page on every surface, so there is no expanding
// chip and no second gesture that shows a value: what a node's tags are worth is
// read here, in the list that already exists to hold them.
//
// THE TWO SECTIONS COUNT IN DIFFERENT UNITS, AND THE ROWS SAY SO. A tag's
// confidence is census-bounded to [0, 1] (hashtag.md §4), so it wears no sign —
// `+0.40 / 0.90`. A citation's second axis is support over [-1, +1]
// (`ReferenceClaim.support`), so it keeps one — `+0.10 / +0.10`. `formatTagPair`
// and `formatStancePair` are where the difference is assigned, and the faces
// come from two disjoint tables for the same reason.
//
// AND THIS SHEET IS WHERE "STILL SETTLING" SHOWS (jakob's ruling, 2026-09-10).
// The chip on the card says nothing about an act still finding its place in the
// order — a tag's word is the tag's word either way — so the honesty lands here,
// on the row that already carries the act's own numbers. It rides the PAIR, not
// the name: what has not landed is the ACT, not the node it points at.
//
// THE COUNT IS THE LIST'S LENGTH (jakob's ruling, 2026-09-10). A reference
// counts whatever kind of node it points at, so the card's number and the rows
// under References are the same set — including a citation whose far end this
// instance cannot type, which still names itself by its L1 identifier. A count
// that quietly dropped a kind would tell a reader the sheet holds less than it
// does, and this sheet is the only place the number can be checked.
//
// AND THE COUNT IS THE SHEET'S HEIGHT (jakob 2026-11-30, seam 513 item 6: "i
// have never seen growing bottom sheets … and i for sure don't want to see them
// in our lovely app"). A card's rows are read as the sheet rises, so the sheet
// opens at its final height from the card's count: the References group holds
// the count's rows' place — each row the master's 48 (`ReferenceRow`,
// `minHeight: var(--touch-target-min)`) — and the wait stands in it.

import type { ReactNode } from "react";

import { bundleReadout } from "@/lib/stance/anchors";
import { tagReadout } from "@/lib/topics/anchors";
import { REMOVED_UNDER_RULES } from "@/lib/stance/kept-preview";
import { SEVERED_LABEL } from "@/lib/ui/stance-readout";
import type { ReferenceClaimNode } from "@/lib/references/claims";
import { targetView, untypedTargetView } from "@/lib/references/normalize";
import type { ReferenceTargetView } from "@/lib/references/draft";
import { personHref, tagPageHref } from "@/lib/ui/back-origin";
import { Button } from "@/lib/ui/button";
import { instance, part, testAttributes, type DataNode } from "@/lib/ui/data-node";
import { NodeMark } from "@/lib/ui/node-mark";
import { TransportError } from "@/lib/ui/transport-error";
import { SLOW_ANSWER_MS, useWaitedPast } from "@/lib/ui2/waiting-commit";
import { formatReferenceParamWords } from "@/lib/ui/reference-format";
import { formatStancePair } from "@/lib/ui/stance-format";
import { formatTagPair, formatTagParamWords } from "@/lib/ui/tag-format";
import { BottomSheet, SHEET_RAISED } from "./bottom-sheet";
import { MonogramAvatar } from "./monogram-avatar";
import { PairReadout } from "./pair-readout";
import { ReferenceRow } from "./reference-row";
import { SectionLabel } from "./section-label";

/** A standing tag claim, as every content document serves it. */
export type TopicClaimNode = {
  readonly hashtag: { readonly name: { readonly value?: string | null } };
  readonly relevance: number;
  readonly confidence: number;
  readonly pending: boolean;
};

/** The drawn title, and the two captions over the groups. */
const TITLE = "Tags & references";
const TAGS_LABEL = "Tags";
const REFERENCES_LABEL = "References";
/** The rows' read that got no answer (RefsSheet.md:37, CommentRefsSheet.md:19): the house line's noun form. */
export const REFERENCES_FAULT = "Can't reach the server — references can't load right now.";

/**
 * One row's place while the rows are read: the row's own `min-h-12` (3rem, the
 * master's `--touch-target-min`), so the place and the row scale together.
 */
const ROW_PLACE_REM = 3;

/**
 * The kind in words, heard beside the name: the leading mark is decorative,
 * and the board draws no word for it. A citation at a person is a MENTION —
 * the target's class is the whole distinction between quoting, embedding and
 * mentioning (D2) — and a claim this instance cannot type is a reference and
 * nothing more precise.
 */
function referenceKind(view: ReferenceTargetView): string {
  switch (view.kind) {
    case "User":
      return "Mention";
    case "Post":
      return "Post";
    case "Comment":
      return "Comment";
    default:
      return "Reference";
  }
}

/**
 * The leading mark says the kind (`ReferenceRow.jsx` `NodeMark`). A person
 * keeps their circle; every other kind is a 32px tile off any card. A MEDIA
 * POST WEARS ITS COVER IN THE MASTER AND ITS LETTER HERE: `ReferenceClaimFields`'
 * `Post` branch selects no gallery, and a list read per citation on every feed
 * card's query would be the price of one.
 */
function referenceMark(view: ReferenceTargetView, node: DataNode | undefined): ReactNode {
  const mark = part(node, "mark");
  // A removed post's or comment's cover and words left with it: the tile keeps
  // its space and fills with nothing (RefsSheet.md:11).
  if (view.removed) return <NodeMark kind="post" redacted onCard={false} node={mark} />;
  switch (view.kind) {
    case "User":
      // The monogram is the DESIGNED placeholder rather than a gap waiting for a
      // photo, so a mention needs no avatar on the wire to draw its circle.
      return <MonogramAvatar name={view.displayName ?? view.label} size={32} tier="md" node={mark} />;
    case "Post":
      return <NodeMark kind="post" onCard={false} node={mark} />;
    case "Comment":
      return <NodeMark kind="comment" onCard={false} node={mark} />;
    default:
      // A citation this instance cannot type still counts and still shows: the
      // board draws no mark for a kind it does not know, so the tile carries
      // none rather than claiming a class the client cannot read.
      return <NodeMark kind="post" redacted onCard={false} node={mark} />;
  }
}

export function RefsSheet({
  open,
  onClose,
  topics,
  count,
  references,
  failed = false,
  onRetry,
  from = null,
  here = null,
  citedPostFrom = null,
  node,
  stacked = false,
  testId = "refs-sheet",
}: {
  /**
   * The origin a cited post or comment's door carries: over a comment in the
   * thread, `Back to the comments`; over a post's own page, `Back to the post`;
   * over a card, its list's label; over the stream, `Back to the stream`
   * (readme origin table; PostDetail.md:75). Absent, the door is plain.
   */
  citedPostFrom?: string | null;
  open: boolean;
  onClose: () => void;
  topics: readonly TopicClaimNode[];
  /**
   * The card's reference count — the References group's rows, and so its
   * height before they arrive.
   */
  count: number;
  /**
   * The node's citations; null while their read is out. A card carries only
   * the count (`referenceCount`), so its sheet reads the rows by id as it
   * opens (`useReferencesOnOpen`); the detail's own post hands its list.
   */
  references: readonly ReferenceClaimNode[] | null;
  /** The rows' read got no answer: the references' noun line, over Retry. */
  failed?: boolean;
  onRetry?: () => void;
  /**
   * The origin the rows' doors carry: the post's on its detail, so the tag's
   * page reads `Back to the post` (TagPage.md:35), the card's list elsewhere.
   */
  from?: string | null;
  /**
   * The canonical name of the tag whose page the sheet is raised over: its row
   * would open the page it is on, so it is the same row, inert — no link, as
   * the tag's chip on that page (jakob, hand test 2026-11-23).
   */
  here?: string | null;
  /**
   * The sheet's registered node (`postDetail.refsSheet`, RefsSheet.jsx): each
   * tag row a `tag` keyed by its name, each reference row a `reference` keyed
   * by its place in the References section, from 1.
   */
  node?: DataNode;
  /**
   * Raised from inside the comments thread: a sheet over a sheet, at the
   * same 88% ceiling (CommentRefsSheet.md:3; `CommentRefsSheet.jsx`'s
   * `BottomSheet open stacked … maxHeight="88%"`).
   */
  stacked?: boolean;
  testId?: string;
}) {
  // THE SHEET IS THE DOOR, NOT THE DESTINATION. A row that navigated left the
  // sheet open behind it, and the opener remembers that flag — so Back
  // restored the surface AND raised the sheet over it again, with no way out
  // but a second Back. Dropping it as the row is followed is what makes Back
  // land where the reader opened it from.
  //
  // THE ROWS' WAIT IS THE HOUSE LADDER (readme §4, *Loading*: "`LoadingState`
  // stands in the slot the content will take, so nothing moves when it
  // arrives"): under 200ms nothing shows, then `Loading…` stands in the rows'
  // place, and a read with no answer says the house line over `Retry` there,
  // as the thread's own read does (`comments-sheet.tsx`). The tags are on the
  // card already and never wait.
  const reading = open && references === null && !failed;
  const late = useWaitedPast(reading, SLOW_ANSWER_MS);
  const cited = references === null ? count > 0 : references.length > 0;
  return (
    <BottomSheet
      open={open}
      onClose={onClose}
      title={TITLE}
      testId={testId}
      node={node}
      rows
      stacked={stacked}
      maxHeight={SHEET_RAISED}
    >
      {topics.length > 0 && <SectionLabel>{TAGS_LABEL}</SectionLabel>}
      {topics.map((claim) => {
        const name = claim.hashtag.name.value ?? "";
        const row = instance(node, "tag", name);
        // `TaggedRow`'s face: the tag twin of the choke point (seam 243).
        const anchor = tagReadout(claim.relevance, claim.confidence);
        return (
          <ReferenceRow
            key={name}
            kind="topic"
            name={name}
            spokenKind="Tag"
            mark={<NodeMark kind="topic" onCard={false} node={part(row, "mark")} />}
            // `RefsSheet` 1: a tag row goes to the tag's page, the one
            // destination a chip's tap already has on every other surface.
            href={here !== null && name === here ? null : tagPageHref(name, from)}
            onOpen={onClose}
            edge={
              <PairReadout
                emoji={anchor.emoji}
                exact={formatTagPair(claim.relevance, claim.confidence)}
                // THE WORD COMES WITH THE TAG AND NOT WITH THE CITATION: a tag
                // anchor's word names a degree of aboutness and is true of the
                // row, where a stance anchor's names a feeling about a stance,
                // which a citation is not.
                spoken={`${anchor.label}, ${formatTagParamWords(claim.relevance, claim.confidence)}`}
                pending={claim.pending}
                node={part(row, "value")}
                testId={`${testId}-topic-${name}-pair`}
              />
            }
            node={row}
            testId={`${testId}-topic-${name}`}
          />
        );
      })}
      {cited && <SectionLabel>{REFERENCES_LABEL}</SectionLabel>}
      {references === null ? (
        // THE ROWS' PLACE, held at the count's height until they arrive. A
        // card that counts none reads nothing (`useReferencesOnOpen`).
        count > 0 && (
        <div
          className="flex-none px-6"
          style={{ minHeight: `${count * ROW_PLACE_REM}rem` }}
          data-testid={`${testId}-rows-place`}
        >
          {late && (
            <p role="status" aria-live="polite" data-testid={`${testId}-loading`} className="m-0 py-3 text-body-medium">
              Loading…
            </p>
          )}
          {/* RefsSheet.md:37, CommentRefsSheet.md:19 — the pickers' fault
              shape (`RefsSheetRows`' `failed`): the line over an outlined
              Retry, 12px under the title, in the rows' held place. */}
          {failed && (
            <div className="flex flex-col items-start gap-3 pt-3" {...testAttributes(part(node, "fault"))}>
              <TransportError testId={`${testId}-error`} message={REFERENCES_FAULT} />
              <Button
                testId={`${testId}-retry`}
                node={part(part(node, "fault"), "retry")}
                variant="outline"
                size="sm"
                selfStart
                onClick={() => onRetry?.()}
              >
                Retry
              </Button>
            </div>
          )}
        </div>
        )
      ) : (
        references.map((claim, index) => {
          const view =
            claim.target === null || claim.target === undefined
              ? untypedTargetView(claim.targetId)
              : targetView(claim.target, claim.targetId);
          const row = instance(node, "reference", String(index + 1));
          const pair = { pDirected: claim.relevance, pInterest: claim.support };
          // `ReferenceRow`'s face: the value's own (seam 243); only the glyph
          // is drawn, a citation's anchor word is never spoken.
          const anchor = bundleReadout(pair, SEVERED_LABEL);
          // A person's row names the sheet's origin on their profile
          // (ProfileOther.md:73, `Back to the post` from a post's references).
          const href =
            view.kind === "User" && view.href !== null && view.handle !== undefined
              ? personHref(view.handle, from)
              : view.href !== null && citedPostFrom !== null
                ? `${view.href}?from=${encodeURIComponent(citedPostFrom)}`
                : view.href;
          return (
            <ReferenceRow
              key={claim.targetId}
              kind="post"
              name={view.removed && view.removedBy === "MODERATION" ? REMOVED_UNDER_RULES : view.label}
              // A removed target's mark stands in the name's place in the
              // system's voice, and the row opens nothing (RefsSheet.md:11):
              // `href` is null for it, so the row is a plain row. A passed
              // proposal's removal reads the platform's line (copy-voice, *Two
              // removal marks*; seam 546).
              quiet={view.removed === true}
              spokenKind={referenceKind(view)}
              mark={referenceMark(view, row)}
              // `RefsSheet` 2: the referenced node's own surface. The two this
              // client can address are the profile and the post; a citation whose
              // far end it cannot type has no destination and stays a plain row.
              href={href}
              onOpen={onClose}
              edge={
                <PairReadout
                  emoji={anchor.emoji}
                  exact={formatStancePair(pair)}
                  spoken={formatReferenceParamWords(claim.relevance, claim.support)}
                  pending={claim.pending}
                  node={part(row, "value")}
                  testId={`${testId}-reference-${claim.targetId}-pair`}
                />
              }
              node={row}
              testId={`${testId}-reference-${claim.targetId}`}
            />
          );
        })
      )}
    </BottomSheet>
  );
}
