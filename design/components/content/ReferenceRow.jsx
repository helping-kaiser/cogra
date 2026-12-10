import React from "react";
import { Icon, NODE_GLYPHS } from "../navigation/Icon.jsx";
import { MonogramAvatar, REDACTED_ACTOR_NAME, REDACTED_RING } from "../people/ActorChip.jsx";
import { PendingMarker } from "../honesty/PendingMarker.jsx";
import { bundleReadout, formatStancePair, formatTagPair, SR_ONLY, tagReadout } from "../stance/StanceReadout.jsx";

/* One row of the topics-and-references sheet (readme §13, 2026-08-28), and the
   result-row shape search reuses: EVERY row is leading mark · name · value, so
   a heterogeneous list reads as one list.

   THE LEADING MARK SAYS THE KIND, without a word beside it. A person keeps
   their avatar — people are circles everywhere in this system. Every other
   kind is a 32px tile at the small rung: a media post wears its cover, a text
   post the letter T (a tile, not a glyph — no icon set has "text post"), and
   the rest carry their node-type glyph — proposal `how_to_vote`, item
   `inventory_2`, campaign `campaign`, offer `sell`, chat `forum`, comment
   `chat_bubble`. A topic's tile is the same # its chip wears. Silhouettes are
   deliberately distinct: an item is a box, an offer the price tag.

   THE VALUE is the pair the author signed on this act — set at compose (a
   changeable default), shown here for any reader: a signed act is public
   record. Right-aligned, `body-small`, never coloured.

   THE PAIR ARRIVES AS NUMBERS AND THE ROW FORMATS IT (backlog item 53). Which
   family it belongs to is the row's own `kind`: a topic's pair is a tag's —
   `formatTagPair`, and the nearest of the thirteen `TAG_ANCHORS` beside it —
   and every other kind's is a citation's, both axes signed. One value in, so a
   glyph and its numbers cannot disagree. `value` is the other edge entirely:
   a plain string the row prints as given — an age, a date — and geek mode
   never touches it, because an age is not a signal number.

   THE FAMILY IS THE ACT'S, NOT THE KIND'S (the topic round, 2026-09-14). The
   `kind` answers it almost everywhere, because almost everywhere a topic row
   carries the TAG a reader signed on some content. On *Your tags* the same
   topic row carries an AFFINITY — the viewer's own stance toward the Type,
   both axes signed, read through the twenty faces. Two different records point
   at the same kind of node, so the kind cannot be the whole answer: `pairFamily`
   names it outright where it differs, and the kind still answers by default, so
   every row already drawn reads exactly as it did.

   THE PAIRS ARE THE GEEK READING (readme §13). Every pair is drawn as its
   nearest anchor's glyph — the thirteen objects for a topic, the twenty faces
   for a citation — with the digits in a `cg-exact` span that paints only when
   the screen root says `data-geek="on"`. The rank keeps its number in both
   modes: geek governs the pairs, not every figure. The button's accessible
   name is the same in both modes — every hidden number has a screen-reader-only
   twin, because the mode is a drawing setting and nothing spoken may depend
   on it.

   AN ACT STILL SETTLING SAYS SO HERE, AND ONLY HERE (jakob's ruling,
   2026-09-10). A chip on a card shows nothing pending — a tag's word is the tag's
   word whether or not the record has been ordered yet — so this sheet is the one
   surface that admits a staged-not-yet-landed tag or citation, in the same words
   every other unsettled record wears (`PendingMarker`).

   IT RIDES THE PAIR, NOT THE NAME. What has not landed is the ACT, not the node
   it points at: the post is there, the citation of it is the thing still finding
   its place in the order. So the marker stacks under the pair at the row's edge —
   the attachment `TaggedRow` already makes, where the marker sits with the
   claim's numbers and not with the content they describe. */

/** A node kind's mark, on any surface: avatar, cover, T, #, or the kind's
 *  glyph from the ONE semantic assignment (`NODE_GLYPHS`, the glyph atoms). */
/* ON A CARD THE TILE TAKES THE DARKER TONE (jakob, the feed cards,
   2026-10-01). A card stands on `surface-container-highest`, the tile's own
   tone, so a tile drawn on one vanished into it — the `#` on the tag card was
   invisible. `onCard` gives it `surface-container-high`, the tone
   `ContentRow`'s disc already wears on the same card. Everywhere off a card
   the tile is unchanged.

   `redacted` IS A MARK WHOSE PAYLOAD WENT (the closing batch, 2026-10-01):
   a removed post's cover and words left with the rest of it, so its tile
   keeps its space and fills with nothing — `MonogramAvatar`'s own rule for
   a deleted account's disc, which this passes on for a person — and wears
   the disc's ring, `REDACTED_RING`, inside its box, on either fill (round
   31: one treatment on every surface).

   `size` is the mark's edge in px, 32 by default. The score's path trace
   ends on the thing it reached at its own avatar size (`PathTrace`), and
   below 32 the corner steps down a rung, as the trace's tiles always have. */
export function NodeMark({ kind, name, src, onCard = false, redacted = false, size = 32, node }) {
  if (kind === "person") return <MonogramAvatar name={name} src={src} size={size === 32 ? "md" : size} redacted={redacted} node={node} />;
  const tile = {
    height: `${size}px`,
    width: `${size}px`,
    flex: "none",
    display: "grid",
    placeItems: "center",
    borderRadius: size < 32 ? "var(--radius-extra-small)" : "var(--radius-small)",
    background: onCard ? "var(--surface-container-high)" : "var(--surface-container-highest)",
    color: "var(--text-secondary)",
    overflow: "hidden",
  };
  if (redacted) return <span style={{ ...tile, ...REDACTED_RING }} aria-hidden="true" data-node={node} />;
  if (kind === "post" && src) {
    return (
      <span style={tile} aria-hidden="true" data-node={node}>
        <img src={src} alt="" style={{ height: "100%", width: "100%", objectFit: "cover" }} />
      </span>
    );
  }
  const letter = kind === "topic" ? "#" : kind === "post" ? "T" : null;
  const small = size < 32;
  return (
    <span
      style={{
        ...tile,
        fontFamily: "var(--font-sans)",
        fontSize: small ? "var(--text-label-large)" : "var(--text-title-medium)",
        lineHeight: small ? "var(--text-label-large--line-height)" : "var(--text-title-medium--line-height)",
        letterSpacing: small ? "var(--text-label-large--letter-spacing)" : "var(--text-title-medium--letter-spacing)",
        fontWeight: small ? "var(--text-label-large--font-weight)" : "var(--text-title-medium--font-weight)",
      }}
      aria-hidden="true"
      data-node={node}
    >
      {letter ?? <Icon name={NODE_GLYPHS[kind]} size={small ? 14 : 18} />}
    </span>
  );
}

/* `sub` is the INDIRECT-HIT line (readme §13, the search rulings): a scoped
   query that matched through an act's target says both halves — the comment
   row reads "on <post title>", the offer row "on <item name>". Without it an
   indirect hit is indistinguishable from a mishit. The row's right edge is one
   of three: `pair` (the signed pair, as numbers), `rank` (the viewer-relative
   rank), or `value` (a plain string — the age past the seam).

   A PICKED ROW LEAVES THE LIST (jakob 2026-10-01, the pickers' staged
   section): the moment a picker row is picked it stands above the results as
   a `StagedReference` with its ×, so a picker's list only ever holds rows
   still to add, each with the add mark on its edge. */
/* `removed` IS A NAME THAT WENT (seam 248): the row keeps its place, its mark
   and its value, and its name's place reads the removal mark in the system's
   voice — `text-secondary` at the body's weight, the kept-picks rows' grammar
   — and where the thing it points at still has a page, the row stays its
   door, as the placer's `onOpen` says: a removed post's page opens, its mark
   standing there, and a removed comment's thread opens at its place (jakob
   2026-12-09, hand test H1, H1b). Without `onOpen` it renders as a plain
   row, never a control, as a held topic whose name was removed (`YourTopics`:
   the name was the page's address), since a door to nowhere is a lie.

   `redacted` IS A MARK WHOSE PAYLOAD OR OWNER WENT (round 61, the pointer
   rule blessed 2026-11-19): `NodeMark`'s `redacted` — a removed post's tile
   empty and ringed, as `StagedReference`'s removed face; a deleted account's
   reserved disc, its name reading `Deleted account` in the system's voice,
   as `StanceRow`'s and `ContentRow`'s `redacted`. It never closes the door:
   a deleted account's page still opens. */
export function ReferenceRow({ kind = "post", name: nameGiven, sub, src, pair, pairFamily, value, rank, trailing, pending = false, removed, redacted = false, onOpen, node, nodeKey }) {
  const name = redacted && kind === "person" ? REDACTED_ACTOR_NAME : nameGiven;
  const quiet = removed || (redacted && kind === "person");
  const inert = Boolean(removed) && !onOpen;
  const Row = inert ? "div" : "button";
  const rowProps = inert ? {} : { type: "button", onClick: onOpen, className: "cg-state cg-focus" };
  const tagFamily = pairFamily === undefined ? kind === "topic" : pairFamily === "tag";
  const exact = pair ? (tagFamily ? formatTagPair(pair) : formatStancePair(pair)) : null;
  /* EVERY PAIR HAS A FACE TO FALL BACK TO (jakob's ruling, the geek round —
     backlog item 53.3). A topic reads the thirteen objects; a person, post or
     comment row is a CITATION, whose two axes fill the slots `STANCE_ANCHORS`
     is drawn over, so it reads the twenty faces — the same lookup `RefPair`'s
     own readout uses. Without it the row simply lost its right edge with the
     digits off, which is the one thing the mode must never do.

     THE WORD COMES WITH THE TAG AND NOT WITH THE CITATION (`RefPair`'s rule).
     A tag anchor's word names a degree of aboutness and is true of the row; a
     stance anchor's names a feeling about a stance, and a citation is not one
     — so the spoken reading there is the pair itself, exactly. BY THAT SAME
     TEST an Affinity takes its word: it IS a stance, the reader's own, toward
     the Type the row names, so the twenty faces' word is true of it. The
     citation is the one family the word is withheld from, and it is withheld
     for what it is rather than for which table it reads. */
  const anchor = pair ? (tagFamily ? tagReadout(pair) : bundleReadout(pair)) : null;
  const spokenWord = tagFamily || pairFamily === "stance";
  return (
    <Row
      {...rowProps}
      style={{
        display: "flex",
        alignItems: "center",
        gap: "var(--space-3)",
        minHeight: "var(--touch-target-min)",
        width: "100%",
        border: 0,
        background: "none",
        padding: "var(--space-1) var(--space-6)",
        cursor: inert ? "default" : "pointer",
        ...(inert ? { boxSizing: "border-box" } : null),
        fontFamily: "var(--font-sans)",
        color: "var(--on-surface)",
        textAlign: "left",
      }}
      data-node={node}
      data-node-key={node && nodeKey}
    >
      <NodeMark kind={kind} name={name} src={redacted ? undefined : src} redacted={redacted} node={node && "mark"} />
      <span style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column" }}>
        <span
          style={{
            fontSize: "var(--text-body-medium)",
            letterSpacing: "var(--text-body-medium--letter-spacing)",
            fontWeight: "var(--text-body-medium--font-weight)",
            lineHeight: "var(--text-body-medium--line-height)",
            whiteSpace: "nowrap",
            overflow: "hidden",
            textOverflow: "ellipsis",
            ...(quiet ? { color: "var(--text-secondary)" } : null),
          }}
          data-node={node && "name"}
        >
          {removed || name}
        </span>
        {sub && (
          <span
            style={{
              fontSize: "var(--text-body-small)",
              letterSpacing: "var(--text-body-small--letter-spacing)",
              fontWeight: "var(--text-body-small--font-weight)",
              lineHeight: "var(--text-body-small--line-height)",
              color: "var(--text-secondary)",
              whiteSpace: "nowrap",
              overflow: "hidden",
              textOverflow: "ellipsis",
            }}
            data-node={node && "sub"}
          >
            {sub}
          </span>
        )}
      </span>
      {/* A RANK wears the score's own glyph, so the number is recognized before
          it is read — the same graph mark the post card's affordance row
          carries. A plain `value` (the signed pair, an age) stays bare. A
          `trailing` node wins over both: the PICKER's edge is the action (the
          add mark), because there the whole row's tap picks — ranking still
          orders the list, the number just yields the edge to the act. */}
      {trailing ? (
        <span aria-hidden="true" style={{ flex: "none", display: "inline-flex", color: "var(--text-secondary)" }} data-node={node && "trailing"}>
          {trailing}
        </span>
      ) : rank ? (
        <>
          <span
            aria-hidden="true"
            style={{
              flex: "none",
              display: "inline-flex",
              alignItems: "center",
              gap: "4px",
              fontSize: "var(--text-body-small)",
              letterSpacing: "var(--text-body-small--letter-spacing)",
              fontWeight: "var(--text-body-small--font-weight)",
              lineHeight: "var(--text-body-small--line-height)",
              color: "var(--text-secondary)",
              whiteSpace: "nowrap",
            }}
            data-node={node && "rank"}
          >
            <Icon name="graph" size={14} />
            <span>{rank}</span>
          </span>
          <span style={SR_ONLY}>{rank}</span>
        </>
      ) : (
        (value || exact || pending) && (
          <span
            style={{
              flex: "none",
              display: "flex",
              flexDirection: "column",
              alignItems: "flex-end",
              fontSize: "var(--text-body-small)",
              letterSpacing: "var(--text-body-small--letter-spacing)",
              fontWeight: "var(--text-body-small--font-weight)",
              lineHeight: "var(--text-body-small--line-height)",
              color: "var(--text-secondary)",
              whiteSpace: "nowrap",
            }}
            data-node={node && "value"}
          >
            {value}
            {!value && exact && (
              <>
                <span aria-hidden="true" style={{ display: "inline-flex", alignItems: "center", gap: "4px" }}>
                  {anchor && <span style={{ fontSize: "var(--text-body-medium)", letterSpacing: "var(--text-body-medium--letter-spacing)", fontWeight: "var(--text-body-medium--font-weight)", lineHeight: 1 }}>{anchor.emoji}</span>}
                  <span className="cg-exact">{exact}</span>
                </span>
                <span style={SR_ONLY}>{spokenWord && anchor ? `${anchor.label}, ${exact}` : exact}</span>
              </>
            )}
            {pending && <PendingMarker inline />}
          </span>
        )
      )}
    </Row>
  );
}
