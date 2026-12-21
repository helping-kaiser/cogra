import React from "react";
import { MonogramAvatar, nameInText } from "../people/ActorChip.jsx";

/* THE THING BEING ANSWERED, held above the answer. Every reply composer opens
   with it: what is answered — a post or a comment — whose it is, and how it
   starts, on a tone of its own so the words the reader is about to type are
   visibly not part of it. A post's title line is its title and its author's
   handle; a comment has no title, so its line is the author's handle alone.

   It is CONTAINED and it is INERT. Contained, because the composer's own body
   sits on the page's ground with no box at all — the box is the whole signal
   that this block is quoted rather than written. Inert, because the reader is
   already inside the thing it names: a row that navigated away from a composer
   holding unsent words would be a trap, and there is nowhere for it to go.

   The snippet ellipsizes and the title does not. The title is a name and a
   handle — losing its end loses who — while the snippet is only a taste, and
   one line of it is the point. That is why the column carries no gap: title and
   snippet are one two-line address, not two facts. */

/* `mark` STANDS WHERE THE PICTURE STANDS, for a quoted thing whose face is
   not a person's (the feed cards, ruled 2026-10-01): a tag held above the
   score's trace is its `#` tile, `NodeMark`'s, never a monogram.

   `attach` SQUARES THE TOP-LEFT CORNER under a flag, so flag and row read as
   one folder-tab silhouette — `TaggedRow`'s attachment, which the score's
   trace takes for the figure it hangs on the held thing (the closing batch,
   jakob 2026-10-01). Given none, the row renders exactly as before. */
/* NAMED BY ITS PLACER (design ⇄ impl seam 002): given `node`, the row names
   its `title`, its `snippet` and the monogram it draws as `disc`; a `mark` is
   named by whoever placed it, `disc` too, since it stands in the same place. */
export function QuotedRow({ title, snippet, name, src, mark, attach = false, node }) {
  return (
    <div
      style={{
        display: "flex",
        alignItems: "center",
        gap: "var(--space-2)",
        minHeight: "56px",
        padding: "var(--space-2) var(--space-3)",
        borderRadius: "var(--radius-small)",
        ...(attach ? { borderTopLeftRadius: 0 } : null),
        background: "var(--surface-container-highest)",
      }}
      data-node={node}
    >
      {mark ?? <MonogramAvatar name={name} size={32} src={src} node={node && "disc"} />}
      <span style={{ flex: 1, display: "flex", flexDirection: "column", minWidth: 0 }}>
        <span
          style={{
            fontSize: "var(--text-label-large)",
            letterSpacing: "var(--text-label-large--letter-spacing)",
            lineHeight: "var(--text-label-large--line-height)",
            fontWeight: "var(--text-label-large--font-weight)",
            // TEXT THAT WRAPS (round 40): `The long way home — @…` wraps at its
            // spaces; the handle is one unit (`nameInText`), whole or end-cut,
            // and so is the person's own name where the title carries it (a person
            // origin on the score's trace).
            overflowWrap: "anywhere",
          }}
          data-node={node && "title"}
        >
          {nameInText(title, name ? [name] : [])}
        </span>
        {snippet && (
          <span
            style={{
              fontSize: "var(--text-label-small)",
              letterSpacing: "var(--text-label-small--letter-spacing)",
              fontWeight: "var(--text-label-small--font-weight)",
              lineHeight: "var(--text-label-small--line-height)",
              color: "var(--text-secondary)",
              overflow: "hidden",
              textOverflow: "ellipsis",
              whiteSpace: "nowrap",
            }}
            data-node={node && "snippet"}
          >
            {snippet}
          </span>
        )}
      </span>
    </div>
  );
}
