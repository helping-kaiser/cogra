"use client";

// THE STREAM'S CAPTION (`design/components/media/ReelCaption.jsx`; readme §13,
// the reel round) — the post's words along the bottom of the clip, in the
// card's own budget: the handle, the title, and the description clamped to two
// lines with the same `More` opener a card carries. "A stream that spends more
// than that on words is a feed with a video behind it" (ReelCaption.prompt.md).
//
// - THE WORDS ARE THE DESCRIPTION, never a body: a clip post's body is its
//   media (post.md's words-XOR-media).
// - A TEXT SHADOW, NEVER A PLATE: a panel behind the words would cover the
//   frame they sit on.
// - IT CLEARS THE RAIL (right 76) and stands 66px above the bar, so `More`'s
//   48px target meets the seek line's without overlapping (Reel.md:15;
//   Reel.jsx:28-31).
// - THE STREAM'S OWN LINE RIDES AT ITS HEAD (`notice`): the last clip's line
//   and the load that did not come, on the stream's plate (Reel.md:43, :47).
// - A SENSITIVE POST'S CAPTION VEILS AS A CARD'S DOES (ReelSensitive.md:11):
//   the description blurs in place behind the text veil with `Show`, the
//   handle and the title stay readable, and `Show` belongs to the post's one
//   reveal — the same tap that unveils the clip unveils these words.

import { useState, type ReactNode } from "react";

import { useClampFold } from "@/lib/ui/clamp-fold";
import { part, testAttributes, type DataNode } from "@/lib/ui/data-node";
import { WRITTEN } from "@/lib/ui/written";

/** The text veil's word (`SensitiveVeil kind="text"` `revealLabel`). */
export const SHOW = "Show";

export function ReelCaption({
  handle,
  title,
  description,
  bottom,
  notice,
  veiled = false,
  onReveal,
  pending = null,
  tagsLine,
  node,
  testId = "reel-caption",
}: {
  handle: string | null;
  title: string | null;
  description: string | null;
  /** Distance from the stage's bottom edge, the bar's top (`REEL_CAPTION_FOOT`, 65). */
  bottom: string;
  /** The stream's line at the caption's head, on its plate. */
  notice?: ReactNode;
  /** The description stands under the text veil (ReelSensitive.md:11). */
  veiled?: boolean;
  /** `Show` on the text veil — the post's one reveal. */
  onReveal?: (veil: HTMLElement) => void;
  /**
   * A KEPT PICK'S LINE, directly above the title (Reel.md:73-79; jakob
   * 2026-12-16, point 5g): `Waiting for your key` or `Waiting for your review`,
   * in the marker's quiet type and the caption's white. Null stands nowhere.
   */
  pending?: string | null;
  /**
   * THE POST'S TAGS-AND-REFERENCES LINE, closing the caption under the words
   * and `More` (Reel.md:81-85; point 5c) — the host's `TopicsLine`, which
   * stands nowhere when the post carries no tag and no reference.
   */
  tagsLine?: ReactNode;
  node?: DataNode;
  testId?: string;
}) {
  const [open, setOpen] = useState(false);
  const words = description !== null && description !== "" ? description : null;
  // `More` ONLY WHERE THE TWO LINES CUT SOMETHING (`clamp-fold.ts`): the
  // master's static render draws it under every caption because it cannot
  // measure; a caption that fits carries none.
  const [holdClamp, folds] = useClampFold(!open, words);
  // THE TITLE IS CUT TOO, on its one line while folded (Reel.md:59), and
  // `More` stands where the title OR the description is cut (:59; jakob
  // 2026-12-16, point 5b) — measured, as the clamp is.
  const heading = title !== null && title !== "" ? title : null;
  const [holdTitle, titleCut] = useClampFold(!open, heading, "line");
  const opens = (words !== null && folds) || (heading !== null && titleCut);
  const clamp = (
    <span
      ref={holdClamp}
      {...testAttributes(part(node, "description"), `${testId}-description`)}
      // body-small whole (ReelCaption.jsx, round 28); `line-clamp-2` is the
      // drawn clamp's own four declarations, read by `clamp-fold.ts`.
      // Unfolded, it stands in full and scrolls WITH the title in their one
      // column, never on its own (Reel.md, the cap line; jakob 2026-12-16,
      // point 13; ReelCaption.jsx `wordsOverflow`).
      className={`text-body-small ${WRITTEN} ${open ? "block flex-none" : "line-clamp-2"}`}
    >
      {words}
    </span>
  );
  return (
    <div
      {...testAttributes(node, testId)}
      className="absolute flex flex-col"
      // Unfolded it stands at most half as tall as the stage (Reel.md:65;
      // ReelCaption.jsx `UNFOLDED.maxHeight`).
      style={{
        left: 16,
        right: 76,
        bottom,
        gap: 4,
        zIndex: 3,
        color: "#fff",
        textShadow: "0 1px 4px rgba(0,0,0,0.6)",
        maxHeight: open ? "50%" : undefined,
      }}
    >
      {notice}
      {handle !== null && (
        // label-large whole (ReelCaption.jsx, round 28). A caption never
        // wraps, and a handle ending its line is cut by the line's end clip
        // (NamesLong.md:5, :9).
        <span
          {...testAttributes(part(node, "handle"), `${testId}-handle`)}
          className="min-w-0 flex-none truncate text-label-large"
        >
          @{handle}
        </span>
      )}
      {pending !== null && (
        <p {...testAttributes(part(node, "pending"), `${testId}-pending`)} className="m-0 flex-none text-label-small">
          {pending}
        </p>
      )}
      {/* THE TITLE AND THE DESCRIPTION SCROLL TOGETHER once unfolded (Reel.md,
          the cap line; jakob 2026-12-16, point 13): one unnamed column that
          gives way first under the half-stage cap, the handle and a kept
          pick's line above it and `Less` and the tags line below it staying
          in view. Folded, the column takes no box and the words stand as
          before. Its scroll is the reader's own drag (`pan-y`, the stage
          refusing every other touch), and a drag past its end goes nowhere,
          never on to the stream (`overscroll-contain`; Reel.md:75; jakob
          2026-12-16, point 13). */}
      <div
        data-testid={`${testId}-words`}
        className={open ? "flex min-h-0 flex-[0_1_auto] flex-col overflow-y-auto overscroll-contain *:shrink-0" : "contents"}
        style={open ? { gap: 4, touchAction: "pan-y" } : undefined}
      >
      {heading !== null && (
        // FOLDED, ONE LINE CUT AT ITS END WITH "…"; UNFOLDED, WHOLE, wrapping in
        // its place above the description (Reel.md:59, :63; ReelCaption.jsx
        // `titleWrap`). It never shrinks: a long title at a large text scale
        // would otherwise squeeze the handle (seam-names C2).
        <span
          ref={holdTitle}
          {...testAttributes(part(node, "title"), `${testId}-title`)}
          className={`min-w-0 flex-none overflow-hidden text-ellipsis text-title-small ${open ? "whitespace-normal" : "whitespace-nowrap"}`}
        >
          {heading}
        </span>
      )}
      {words !== null &&
        (veiled ? (
          // THE VEIL WRAPS THE CLAMPED LINE, never the text inside it — the
          // clamp clips first, so the blur's halo stays soft on every side
          // (ReelCaption.jsx:35-37; `SensitiveVeil kind="text"`).
          <span className="inline-flex max-w-full items-baseline" style={{ gap: 8 }}>
            <span aria-hidden="true" className="min-w-0" style={{ filter: "blur(6px)", opacity: 0.75 }}>
              {clamp}
            </span>
            <button
              type="button"
              onClick={(event) => onReveal?.(event.currentTarget)}
              {...testAttributes(part(node, "show"), `${testId}-show`)}
              // The text veil's `Show` (`SensitiveVeil kind="text"`): label-small
              // whole, underlined (round 28).
              className="cg-state cg-focus cg-hit flex-none cursor-pointer border-0 bg-transparent p-0 font-sans text-label-small text-on-surface-variant underline"
            >
              {SHOW}
            </button>
          </span>
        ) : (
          clamp
        ))}
      </div>
      {opens && (
        <button
          type="button"
          aria-expanded={open}
          onClick={() => setOpen((shown) => !shown)}
          {...testAttributes(part(node, "more"), `${testId}-more`)}
          className="cg-state cg-focus cg-hit flex-none cursor-pointer self-start border-0 bg-transparent font-sans text-label-medium"
          style={{ padding: "2px 0", color: "#fff" }}
        >
          {open ? "Less" : "More"}
        </button>
      )}
      {tagsLine !== undefined && tagsLine !== null && <div className="flex-none">{tagsLine}</div>}
    </div>
  );
}
