import React from "react";
import { SensitiveVeil } from "../honesty/SensitiveVeil.jsx";
import { nameInLine } from "../people/ActorChip.jsx";
import { TopicsLine } from "../content/TopicsLine.jsx";

/* THE STREAM'S CAPTION (readme §13, the reel round) — the post's words along the
   bottom of the clip, in the card's own budget: the handle, the title, and the
   body clamped to two lines with the same `More` opener a card carries. A
   stream that spends more than that on words is a feed with a video behind it.

   IT KEEPS CLEAR OF THE RAIL on the right and of the bottom bar below, and it
   carries a text shadow rather than a plate, for the same reason the rail's
   glyphs do: a panel behind the words would cover the frame they sit on.

   The author's face is NOT here — it is the rail's first item, because people
   lead in this product and the rail is where the acts on a person begin.

   THE WORDS ARE THE DESCRIPTION, never a body: a clip post's body is its media,
   so the words beside it are the caption (post.md's words-XOR-media).

   A SENSITIVE POST'S CAPTION VEILS THE WAY A CARD'S DOES (`SensitiveVeil`'s
   law, `PostCard`'s idiom): the description blurs in place behind the
   `text` veil, the handle and the title stay readable so choosing to look is
   informed, and the reveal belongs to the post's one `SensitiveScope` — the
   same tap that unveils the clip unveils these words.

   `More` ANSWERS TO 48px (readme §4, the K13 round): `cg-hit` grows its target
   around the word, which keeps its ink. There is no real option; the floor is
   ruled.

   `More` STANDS ONLY WHERE THE WORDS ARE CUT (jakob's finding, seam 276
   item 2; the title too since round 88, jakob 2026-12-16, point 5b): a
   description that fits its two lines whole and a title that fits its one
   carry no opener. A static render cannot measure, so the board offers it on
   `PostCard`'s estimate from the same tokens — at `--text-body-small`
   (0.75rem = 12px) about half an em to the glyph, across the caption's 298px
   (the 390 frame less its 16 and 76 insets), 298 / 6 ≈ 49 characters to the
   line; the title at `--text-title-small` (14px, 500) about 7.5px to the
   glyph, `TopicsLine`'s measured chip text, 298 / 7.5 ≈ 39. */
const DESCRIPTION_CLAMP_LINES = 2;
const CHARS_PER_LINE = 49;
const TITLE_CHARS_PER_LINE = 39;

/* `More` UNFOLDS THE WORDS UPWARD, IN THE CAPTION'S OWN COLUMN (jakob
   2026-11-30, 29.6). The column keeps its insets — clear of the rail on the
   right, its foot clear of the seek line's target — and grows from its foot,
   so the words rise over the clip and nothing else moves. It stands at most
   half the stage tall; past that the TEXT scrolls inside it, the title and
   the description together (round 88; jakob 2026-12-16, point 13: "we need
   to make the full title and description accesible if both of them are
   looong"), the handle above them and the opener and the tags line below
   them staying in view, as a sheet's rows scroll under its fixed head and
   its pinned row stays in reach. A drag that reaches the text's end does
   nothing more: the text stays at its end and the stream does not page; the
   stream pages by a swipe on the clip outside the caption, which folds it
   (round 88, jakob 2026-12-16, point 13). A kept pick's line stands with the handle,
   above the scrolling text: it is the reader's state, not the post's words.
   The clip plays on. The
   opener then reads `Less`, the card's own fold word (`PostCard`), and a tap
   on it folds the words back; so does a swipe to another clip.

   THE TITLE UNFOLDS WITH THEM (round 88; jakob 2026-12-16, point 5b): the
   post has no page of its own for a clip at least as tall as it is wide, so
   the caption is where a long title is read whole. Folded, it is one line,
   cut; unfolded, it wraps in its place above the description, whole, and
   scrolls with it where the two outgrow the caption's half of the stage.

   `unfolded` takes a boolean. A board whose chip draws both faces passes the
   chip's holes instead, one per value below (`Reel`'s `caption` chip). */
const FOLDED = { display: "-webkit-box", clamp: DESCRIPTION_CLAMP_LINES, overflow: "hidden", maxHeight: "none", label: "More", expanded: "false", titleWrap: "nowrap", wordsOverflow: "visible" };
const UNFOLDED = { display: "block", clamp: "none", overflow: "visible", maxHeight: "50%", label: "Less", expanded: "true", titleWrap: "normal", wordsOverflow: "auto" };

/* THE STREAM'S OWN LINE RIDES AT THE CAPTION'S HEAD (`notice`, jakob
   2026-10-12, the slice-3 round): the last clip's line and the load that did
   not come stand on a `ReelPlate` above the handle, so the caption keeps its
   place and the line reads first. */
/* THE TAGS AND REFERENCES CLOSE THE CAPTION (round 88; jakob 2026-12-16,
   point 5c): the card's own `TopicsLine`, one line under the words and their
   opener, in the order a card carries them. It is the detail's one control,
   opening the post's tags-and-references sheet over the stream, and it
   stands nowhere when the post carries no tag and no reference. It stays
   readable on a veiled caption, as the title does: the tags are what lets
   a reader choose to look. Its budget is the caption's column, 298px. */
const CAPTION_LINE_BUDGET_PX = 298;

/* A KEPT PICK SAYS SO ABOVE THE TITLE (round 88; jakob 2026-12-16, point 5g):
   where a card and the post's page carry `Waiting for your key` or `Waiting
   for your review` under their action row, the stream's caption carries it
   on its own line directly above the title, in the marker's own quiet type
   (`PendingMarker`, label-small) and the caption's white and shadow, since a
   token colour on photography is an invisible one. `pending` takes the line's
   words; a board whose chip draws it passes `{ label, display }` holes. */
const PENDING_INK = {
  margin: 0,
  fontSize: "var(--text-label-small)",
  lineHeight: "var(--text-label-small--line-height)",
  letterSpacing: "var(--text-label-small--letter-spacing)",
  fontWeight: "var(--text-label-small--font-weight)",
  flex: "none",
};

/* NAMED ONLY WHEN PLACED NAMED (the data-node join): the caption names its
   `handle`, `title`, `description`, the veil's `show`, `More`'s `more` and
   the tags line's `tagsLine` and a kept pick's `pending`; the line at its head is the placer's
   (`notice`, on its plate). The veil names only its control, a leaf beside
   the words it blurs, so the description's path holds in both states. */
export function ReelCaption({ handle, title, description, topics = [], references = 0, onOpenReferences, pending, bottom = 86, onMore, unfolded = false, sensitive = false, notice, node }) {
  const kept = typeof pending === "string" ? { label: pending, display: "block" } : pending;
  const face = unfolded === true ? UNFOLDED : unfolded === false ? FOLDED : unfolded;
  // The veil wraps the clamped line, never the text inside it — the clamp clips
  // first, so the blur's halo stays soft on every side (PostCard's reason).
  const veiled = (words) => (sensitive ? <SensitiveVeil kind="text" node={node && "show"}>{words}</SensitiveVeil> : words);
  return (
    <div
      data-node={node}
      style={{
        position: "absolute",
        left: 16,
        right: 76,
        bottom: `${bottom}px`,
        maxHeight: face.maxHeight,
        zIndex: 3,
        display: "flex",
        flexDirection: "column",
        gap: 4,
        color: "#fff",
        textShadow: "0 1px 4px rgba(0,0,0,0.6)",
      }}
    >
      {notice}
      {handle && (
        /* The handle is a caption's one-line place (the long-names law, case
           2; round 48): it never wraps and clips at its end with "…". */
        <span style={{ whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis", minWidth: 0, flex: "none", fontSize: "var(--text-label-large)", lineHeight: "var(--text-label-large--line-height)", letterSpacing: "var(--text-label-large--letter-spacing)", fontWeight: "var(--text-label-large--font-weight)" }} data-node={node && "handle"}>{nameInLine("@" + handle)}</span>
      )}
      {kept && (
        <p style={{ ...PENDING_INK, display: kept.display }} data-node={node && "pending"}>
          {kept.label}
        </p>
      )}
      {(title || description) && (
      /* THE TEXT'S OWN COLUMN, the one that scrolls once unfolded (point 13):
         the title and the description, at the caption's gap, never named on
         its own, so their paths hold. It gives way first under the cap. */
      <div style={{ display: "flex", flexDirection: "column", gap: 4, minHeight: 0, flex: "0 1 auto", overflowY: face.wordsOverflow }}>
      {title && (
        /* Folded, the title is one line, cut at its end with "…" (round 62;
           jakob 2026-11-23, E9 (a)): a caption's one-line place, as the handle
           is, and as a feed card's title clamps to one line. Unfolded, it
           stands whole (round 88; jakob 2026-12-16, point 5b). */
        <span
          data-node={node && "title"}
          style={{
            whiteSpace: face.titleWrap,
            overflow: "hidden",
            textOverflow: "ellipsis",
            minWidth: 0,
            flex: "none",
            fontSize: "var(--text-title-small)",
            letterSpacing: "var(--text-title-small--letter-spacing)",
            lineHeight: "var(--text-title-small--line-height)",
            fontWeight: "var(--text-title-small--font-weight)",
          }}
        >
          {title}
        </span>
      )}
      {description && veiled(
        <span
          data-node={node && "description"}
          style={{
            fontSize: "var(--text-body-small)",
            lineHeight: "var(--text-body-small--line-height)",
            letterSpacing: "var(--text-body-small--letter-spacing)",
            fontWeight: "var(--text-body-small--font-weight)",
            display: face.display,
            WebkitLineClamp: face.clamp,
            WebkitBoxOrient: "vertical",
            overflow: face.overflow,
            minHeight: 0,
            flex: "none",
          }}
        >
          {description}
        </span>
      )}
      </div>
      )}
      {((description && description.length > DESCRIPTION_CLAMP_LINES * CHARS_PER_LINE) || (title && title.length > TITLE_CHARS_PER_LINE)) && (
        <button
          type="button"
          aria-expanded={face.expanded}
          onClick={onMore ?? (() => {})}
          data-node={node && "more"}
          className="cg-state cg-focus cg-hit"
          style={{
            alignSelf: "flex-start",
            border: 0,
            background: "none",
            padding: "2px 0",
            cursor: "pointer",
            fontFamily: "var(--font-sans)",
            fontSize: "var(--text-label-medium)",
            lineHeight: "var(--text-label-medium--line-height)",
            letterSpacing: "var(--text-label-medium--letter-spacing)",
            fontWeight: "var(--text-label-medium--font-weight)",
            color: "#fff",
          }}
        >
          {face.label}
        </button>
      )}
      <TopicsLine topics={topics} references={references} onOpen={onOpenReferences ?? (() => {})} overMedia budget={CAPTION_LINE_BUDGET_PX} node={node && "tagsLine"} />
    </div>
  );
}
