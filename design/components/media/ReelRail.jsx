import React from "react";
import { Icon } from "../navigation/Icon.jsx";
import { MonogramAvatar } from "../people/ActorChip.jsx";
import { StanceControl } from "../stance/StanceControl.jsx";
import { ExplainableNumber } from "../proposed/ExplainableNumber.jsx";

/* THE STREAM'S RAIL (readme §13, the reel round) — the post card's action row
   turned on its side and laid over the clip.

   THE ORDER IS RULED, top to bottom: author · opinion · comments · share ·
   score · ⋮. People lead, the way they lead on a card (§1) — the author is the
   one thing here that is not an act. Then the acts in the card's own order,
   share arriving after them, then the score, the door to the trace,
   `Why this reached you`, as on every host (round 88, jakob 2026-12-16).

   THE ⋮ IS THE POST'S MENU AND STANDS LOWEST (jakob 2026-11-13, M2; 2026-11-17:
   "three dots always sit at the end of these lists"): the same rows the
   card's ⋮ raises — the reader's post menu, or the own one on the reader's
   own clip — rising over the stream, the clip paused under it. Named as the
   card's is, `More on this post`. Tags and the reference count are not on
   the rail: they close the caption (`ReelCaption`, round 88). The column's
   bottom is the placer's, so the column grows upward.

   IT READS OVER ANY FRAME. Every glyph is white at 28px with a soft shadow, and
   counts ride beneath their glyph. A token colour on photography is not a quiet
   control but an invisible one, which is why nothing here takes `onSurface`;
   the shadow does the work a plate would otherwise do, because a column of six
   plates is a wall of chrome down the frame.

   THE LOOK IS RULED, AND ITS CONTRAST IS MEASURED (the K13 round; jakob
   accepted white-with-shadow over a token pair). Against the lightest fixture
   photograph — `04-square-1x1.jpg`, the honey jars (`gallery-honey.jpg`),
   mean relative luminance 0.555 — bare white reads 1.73:1 on the photo's
   mean and 1.04:1 on its near-white right-hand strip, where the rail stands.
   THE SHADOW'S CORE IS DEEPENED (jakob 2026-10-05, the final brief): 75 %
   black at a 6px blur, from 55 % at 4px — still a shadow, never a plate or a
   gradient. Re-measured the same two ways:
   · modelled, the core's alpha over the luminance (the K13 method): on the
     strip 3.6:1 (was 2.4:1), on the mean 5.6:1 (was 3.9:1);
   · rendered — the stream drawn over the honey frame at 2×, every ground
     pixel within 1–1.5px of a glyph's white sampled: median 2.4:1 (was
     2.2:1), and 31 % of those pixels reach 3:1 (was 20 %). On the stream's
     own clip (`clip-lakeside.jpg`) the same edge reads a median 6.0:1.
   So at the shadow's core the rail clears WCAG's 3:1 for controls on the
   brightest fixture, and at the glyph's rendered edge it does not — accepted
   with these numbers (jakob 2026-10-05). Method: relative luminance per
   WCAG 2.x; the strip is the right fifth of the lower two-thirds.

   THE STANCE IS THE SYSTEM'S OWN CONTROL, in its media dress (`overMedia`): the
   unset state is a line face at the rail's weight rather than the card's muted
   emoji, and the pad it blooms is the same pad, over the paused clip, seal and
   all. */

const RAIL_SHADOW = "drop-shadow(0 1px 6px rgba(0,0,0,0.75))";

/* THE STREAM'S PLATE (jakob 2026-10-12, the slice-3 round: RL-G4, RL-G13).
   A line the stream owes the reader — the load that did not come, the last
   clip, the wait for the first picture — has no row to stand on over a clip,
   so it stands on the wash's own black, a pill at 60 %, the one surface a word
   can be read on over any frame. It stands until it is answered and never
   fades on a timer (the row line's law). The words keep their own registers —
   the quiet secondary, the bare `Retry` — the plate only gives them ground. A
   failed act on the stream is no plate's: the error snackbar says it (jakob
   2026-12-09). */
export function ReelPlate({ children, role = "status", node }) {
  return (
    <p
      role={role}
      data-node={node}
      style={{
        margin: 0,
        display: "inline-flex",
        alignItems: "center",
        gap: "var(--space-2)",
        padding: "4px 10px",
        borderRadius: "var(--radius-full)",
        background: "rgba(0,0,0,0.6)",
        color: "#fff",
        fontSize: "var(--text-label-medium)",
        letterSpacing: "var(--text-label-medium--letter-spacing)",
        lineHeight: "var(--text-label-medium--line-height)",
        fontWeight: "var(--text-label-medium--font-weight)",
        whiteSpace: "nowrap",
        textShadow: "none",
      }}
    >
      {children}
    </p>
  );
}

/* THE RAIL'S SCORE DOOR, in its three faces (jakob 2026-10-12: RL-G7 and the
   moved-on vocabulary). The figure the latest fetch of the post found — the
   reader's own last feed fetch, or the trace's since — the same the card
   wears. Still settling, the glyph stands BARE with the
   pending mark under it, and the door stays: the score is the stream's only
   way into the post, and a settling clip has a post like any other. A dash
   where that fetch found no paths — no computed figure — and the door
   stays then too. The bare slot is settling's alone; zero is severance's.

   THE WHOLE FACE IS THE DOOR (round 26, seam 250): `Still settling` stands
   inside it, under the bare glyph, because the face the score wears is the
   door whichever face it is — so the line is the door's `settling` part. */
export function ReelRailScore({ score, settling = false, onOpen, node }) {
  return (
    <ExplainableNumber
      glyph="graph"
      label="Feed score"
      value={settling ? undefined : score}
      pending={settling ? "Still settling" : undefined}
      onOpenDetail={onOpen ?? (() => {})}
      overMedia
      node={node}
    />
  );
}

export function ReelRailItem({ label, glyph, count, onClick, node }) {
  return (
    <button
      type="button"
      aria-label={label}
      onClick={onClick ?? (() => {})}
      data-node={node}
      className="cg-state cg-focus cg-hit"
      style={{
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        gap: 2,
        width: 56,
        border: 0,
        background: "none",
        borderRadius: "var(--radius-full)",
        padding: "6px 0",
        cursor: "pointer",
        fontFamily: "var(--font-sans)",
        fontSize: "var(--text-label-small)",
        letterSpacing: "var(--text-label-small--letter-spacing)",
        lineHeight: "var(--text-label-small--line-height)",
        fontWeight: "var(--text-label-small--font-weight)",
        color: "#fff",
      }}
    >
      <Icon name={glyph} size={28} />
      {count !== undefined && <span aria-hidden="true">{count}</span>}
    </button>
  );
}

export function ReelRail({
  author,
  score,
  settling = false,
  scoreSlot,
  comments,
  bottom = 168,
  onOpenProfile,
  onOpenComments,
  onShare,
  onOpenMenu,
  onOpenScore,
  node,
}) {
  /* NAMED ONLY WHEN PLACED NAMED (readme §13, the data-node join): the rail is
     `rail`, its author `author`, the system's opinion control `stance`, the
     glyph controls `comments`, `share` and `menu` (the card's own ⋮ name), the
     door `score`. A failure of the face's hold is no line here: the stream
     says it in its error snackbar (jakob 2026-12-09).

     EVERY ITEM PRESSES 48, NONE IS DRAWN TALLER (readme §13, the slice-3
     round: no target on the stream falls below 48dp). The author link (44),
     share and the menu (40 high) carry `.cg-hit`, the unseen 48 target
     centred on the drawn item, as the opinion anchor (56 by 44) does through
     its button class (jakob 2026-12-21, point 41). The rail's 16 gaps leave
     each target clear of its neighbours'. */
  return (
    <div
      data-node={node}
      style={{
        position: "absolute",
        right: 4,
        bottom: `${bottom}px`,
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        gap: 16,
        zIndex: 3,
        filter: RAIL_SHADOW,
      }}
    >
      {author && (
        <a
          href={`/u/${author.handle}`}
          aria-label={author.displayName}
          onClick={onOpenProfile}
          className="cg-hit"
          style={{ display: "block", position: "relative", textDecoration: "none" }}
          data-node={node && "author"}
        >
          <MonogramAvatar name={author.displayName} size={44} src={author.src} />
        </a>
      )}
      <div style={{ position: "relative" }}>
        <StanceControl targetLabel="this post" overMedia node={node && "stance"} />
      </div>
      {comments !== undefined && (
        <ReelRailItem
          label={comments === 1 ? "1 comment" : `${comments} comments`}
          glyph="chat_bubble"
          count={comments}
          onClick={onOpenComments}
          node={node && "comments"}
        />
      )}
      <ReelRailItem label="Share this post" glyph="share" onClick={onShare} node={node && "share"} />
      {scoreSlot ?? ((score !== undefined || settling) && <ReelRailScore score={score} settling={settling} onOpen={onOpenScore} node={node && "score"} />)}
      <ReelRailItem label="More on this post" glyph="more_vert" onClick={onOpenMenu} node={node && "menu"} />
    </div>
  );
}
