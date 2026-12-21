import React from "react";
import { Icon } from "../navigation/Icon.jsx";
import { MonogramAvatar, REDACTED_ACTOR_NAME, nameInLine } from "../people/ActorChip.jsx";
import { PendingMarker } from "../honesty/PendingMarker.jsx";
import { EMPTY_PICK_LABEL, SEVERED_LABEL, StanceValue, ZERO_BUNDLE_EMOJI } from "../stance/StanceReadout.jsx";

/* THE IDENTITY ROW — the card-lite line every list in this product is built
   from: a 40px disc saying who or what, two lines of words saying which and
   when, and whatever the list keeps on its trailing edge.

   ONE MASTER, because the wallet's history, the campaigns list, the campaigns
   door and the chronicle were four copies of one row, and four copies drift in
   four directions — the door's glyph had grown 2px, the chronicle's inner gaps
   had grown 1px and 2px, and nobody had decided any of it. The variants below
   are the differences that are DESIGNED; everything else is now one value.

   THE DISC LEADS, and what fills it is an order of precedence, not a choice:
   a picture if there is one, else a monogram for a name, else a stance face,
   else the glyph for the kind. It always sits in a 40px box that can carry a
   badge, whether or not this row wants one — a badge that moved the words when
   it appeared would make the same list two rhythms.

   THE SECOND LINE IS ONE LINE, in every variant, ellipsized. A row in a list is
   scanned, not read: the moment one row can be two lines tall, the reader loses
   the vertical rhythm that lets them skim past nine of them to find the tenth.
   Where the whole snippet matters, the row's destination is where it belongs.

   A ROW MAY CARRY ONE CONTROL OF ITS OWN (`action`, the review-fix round), and
   it takes the TRAILING-MOST slot — the chevron's, free by definition, since a
   chevron means "this opens another surface" and a row with its own control is
   not spending its edge on saying so. It does not displace the trailing edge:
   the age keeps its place and the control stands outboard of it. `SettingsRow` assigns the same slot the
   same way — "a control of the row's own" is one of its four trailing variants.

   A control inside a control is not markup, so with `action` the row splits
   into the pressable part and the control beside it. Without one it stays the
   single element every existing list already draws. */

const VARIANTS = {
  /* The wallet's history. Its trailing edge is money, which is body-sized
     because a figure is read, not glanced at, and quiet while it is pending. */
  ledger: { second: "label-small", trailing: "body-medium", loud: true, disc: "container" },
  /* A campaign in a list. The disc is the campaign's cover — a TILE, because a
     campaign is a thing with a face, not somebody with one. */
  campaign: { second: "label-small", trailing: "body-medium", loud: true, disc: "container", image: "tile" },
  /* A doorway into a section. The filled disc is deliberate: it is the one row
     in the wallet that is an entrance rather than an entry, and the fill is what
     says so without a word of chrome. */
  door: { second: "label-small", trailing: "body-medium", loud: true, disc: "primary" },
  /* A record in the chronicle. Its second line is the act's own words, so it
     takes body type rather than the label type a context line wears — and its
     trailing edge is a TIME, which is a quiet fact rather than the row's point,
     so it is the one variant whose trailing edge is not `loud`. */
  chronicle: { second: "body-medium", trailing: "label-small", loud: false, disc: "container" },
};

/* Each rung sets its role's tracking with its size and leading (seam 245,
   ask 7): a row is a <button> or a <div>, and the one resets letter-spacing
   while the other inherits the page's 0.5px, so a rung that left it to the
   box drew two trackings for one role. */
const TYPE = {
  "label-small": {
    fontSize: "var(--text-label-small)",
    fontWeight: "var(--text-label-small--font-weight)",
    lineHeight: "var(--text-label-small--line-height)",
    letterSpacing: "var(--text-label-small--letter-spacing)",
  },
  "body-medium": {
    fontSize: "var(--text-body-medium)",
    fontWeight: "var(--text-body-medium--font-weight)",
    lineHeight: "var(--text-body-medium--line-height)",
    letterSpacing: "var(--text-body-medium--letter-spacing)",
  },
};

/* How the aside yields (round 40): a bare handle as the chip's handle does,
   words naming a handle by giving up the handle first, and words with no
   handle — a tag up to 128 characters, `#saltmaps` — by ending in "…" while
   the title keeps its room (round 62, the long-names law's case 2; seam 399).
   An aside that is not a string keeps its width. */
const ASIDE_FLEX = {
  none: { flex: "none" },
  bare: { flexShrink: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" },
  words: { flexShrink: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" },
  text: { flexShrink: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" },
};

const TONES = {
  container: { background: "var(--surface-container-high)", color: "var(--text-secondary)" },
  primary: { background: "var(--primary)", color: "var(--on-primary)" },
};

/* `letter` IS THE MARK A KIND WITH NO ICON WEARS (the topic round, 2026-09-14).
   `NodeMark` already rules this: a topic's mark is the `#` its chip wears and a
   text post's is a `T`, because no icon set has a glyph for either and §5
   forbids drawing one. The rule is the system's; this is the second row master
   to read it, so a door into the topics is marked the way every topic on every
   other surface already is — and nothing new was invented to mark it. It sits
   where the glyph sits, in the same 40px disc, at the disc's own tone. */
function Disc({ redacted, mark, image, imageShape, name, face, letter, glyph, tone }) {
  if (redacted) return <MonogramAvatar redacted size={40} />;
  /* `mark` IS COGRA'S OWN DISC (round 89; jakob 2026-12-21, O-T1): a row
     whose actor is CoGra itself — the notification of a changed Terms
     version or Privacy Policy — wears the mark a system account wears,
     `MonogramAvatar`'s orange tile clipped round, ahead of every other
     filling. */
  if (mark) return <MonogramAvatar mark size={40} />;
  if (image) {
    return (
      <img
        src={image}
        alt=""
        style={{
          width: "40px",
          height: "40px",
          borderRadius: imageShape === "tile" ? "var(--radius-small)" : "var(--radius-full)",
          objectFit: "cover",
          display: "block",
        }}
      />
    );
  }
  if (name) return <MonogramAvatar name={name} size={40} />;
  return (
    <span
      style={{
        width: "40px",
        height: "40px",
        borderRadius: "var(--radius-full)",
        ...TONES[tone] ?? TONES.container,
        display: "grid",
        placeItems: "center",
      }}
    >
      {face === "walkedBack" ? (
        /* THE WALKED-BACK FACE (jakob 2026-10-14): the withdrawal row wears
           🤷, the system's own readout for a bundle walked back to zero
           (ZERO_BUNDLE_EMOJI) — 🫥 stays meaning "no opinion yet". Full
           emoji treatment like the opinion row's face; the row's sentence
           says what happened, so the face is decorative. */
        <span
          aria-hidden="true"
          style={{
            fontSize: "var(--text-title-medium)",
            letterSpacing: "var(--text-title-medium--letter-spacing)",
            fontWeight: "var(--text-title-medium--font-weight)",
            lineHeight: 1,
          }}
        >
          {ZERO_BUNDLE_EMOJI}
        </span>
      ) : face ? (
        /* WHICH (0, 0) THE ROW DRAWS, FROM THE ROW'S OWN DATA (seam 245, ask
           19): the numbers cannot tell a walked-back standing from an
           empty-signed one, so the face carries `severed`, and only a
           standing walked back speaks `Walked back`. */
        <StanceValue pDirected={face.pDirected} pInterest={face.pInterest} showPair={false} zeroLabel={face.severed ? SEVERED_LABEL : EMPTY_PICK_LABEL} />
      ) : letter ? (
        <span
          aria-hidden="true"
          style={{
            fontFamily: "var(--font-sans)",
            fontSize: "var(--text-title-medium)",
            letterSpacing: "var(--text-title-medium--letter-spacing)",
            lineHeight: 1,
            fontWeight: "var(--text-title-medium--font-weight)",
          }}
        >
          {letter}
        </span>
      ) : (
        <Icon name={glyph ?? "wallet"} size={20} />
      )}
    </span>
  );
}

export function ContentRow({
  variant = "ledger",
  title: titleGiven,
  titleAside: asideGiven,
  second,
  trailing,
  pending = false,
  image,
  name,
  face,
  letter,
  glyph,
  direction,
  chevron = true,
  inert = false,
  unread = false,
  action,
  onOpen,
  node,
  nodeKey,
  redacted = false,
  discRedacted = false,
  mark = false,
}) {
  const shape = VARIANTS[variant] ?? VARIANTS.ledger;
  /* A DELETED ACCOUNT'S ROW (jakob 2026-10-07, HA-3): the reserved disc and
     `REDACTED_ACTOR_NAME` in the system's voice, the aside dropped — the
     handle a row would print is gone, and anything in its place would invent
     one. `ActorChip`'s law, at row scale. `discRedacted` is the disc alone:
     a row whose disc is a person's picture and whose person's account is
     gone — the chronicle's `Mentioned` `a deleted account` — keeps its own
     words and wears the reserved disc. */
  const title = redacted ? REDACTED_ACTOR_NAME : titleGiven;
  const titleAside = redacted ? undefined : asideGiven;
  /* A row is a control unless it is declared not to be. `inert` is the
     chronicle's case: a record of something that happened, which has no
     destination — the same card, with nothing to press. */
  const Tag = inert ? "div" : "button";
  const ellipsis = { overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" };
  const asideHandle = typeof titleAside !== "string" ? "none" : /^@[A-Za-z0-9_]+$/.test(titleAside) ? "bare" : /(?<![\w@])@[A-Za-z0-9_]/.test(titleAside) ? "words" : "text";
  const heading = (
    <span
      style={{
        ...(asideHandle === "bare" ? { flexShrink: 999 } : asideHandle === "words" || asideHandle === "text" ? { flex: "none", maxWidth: "100%" } : null),
        fontSize: "var(--text-label-large)",
        lineHeight: "var(--text-label-large--line-height)",
        letterSpacing: "var(--text-label-large--letter-spacing)",
        fontWeight: "var(--text-label-large--font-weight)",
        ...(redacted ? { color: "var(--text-secondary)" } : null),
        ...ellipsis,
      }}
      data-node={node && "title"}
    >
      {nameInLine(title)}
    </span>
  );
  /* The row's own box, and the part of it that presses. With no `action` they
     are the same element, exactly as every list has always drawn it; with one,
     the box is a plain div and the press is the button inside it — the card's
     padding moves onto the press so the state layer still covers what the
     reader aimed at. */
  const box = {
    display: "flex",
    alignItems: "center",
    gap: "var(--space-3)",
    width: "100%",
    border: 0,
    borderRadius: "var(--radius-medium)",
    background: "var(--surface-card)",
    padding: "var(--space-3)",
    cursor: onOpen ? "pointer" : "default",
    fontFamily: "var(--font-sans)",
    color: "var(--on-surface)",
    textAlign: "left",
    boxSizing: "border-box",
  };
  const body = (
    <Tag
      type={inert ? undefined : "button"}
      onClick={inert ? undefined : onOpen}
      className={inert ? undefined : "cg-state cg-focus"}
      style={action ? { ...box, width: "auto", flex: 1, minWidth: 0, background: "none", paddingRight: 0 } : box}
      data-node={action ? undefined : node}
      data-node-key={action ? undefined : node && nodeKey}
    >
      <span style={{ position: "relative", flex: "none", width: "40px", height: "40px" }} data-node={node && "disc"}>
        <Disc redacted={redacted || discRedacted} mark={mark} image={image} imageShape={shape.image} name={name} face={face} letter={letter} glyph={glyph} tone={shape.disc} />
        {direction && (
          <span
            aria-hidden="true"
            style={{
              position: "absolute",
              right: "-3px",
              bottom: "-3px",
              width: "18px",
              height: "18px",
              borderRadius: "var(--radius-full)",
              background: "var(--primary)",
              color: "var(--on-primary)",
              display: "grid",
              placeItems: "center",
              border: "2px solid var(--surface)",
              boxSizing: "content-box",
              transform: direction === "in" ? "rotate(180deg)" : undefined,
            }}
          >
            <Icon name="arrow_outward" size={11} />
          </span>
        )}
      </span>
      <span style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: "1px" }}>
        {/* The aside is a word riding the title's baseline — the chronicle's
            "· 2 acts". It only wraps the heading when it is there, so a row
            without one keeps the plain line. A ONE-LINE PLACE (round 40),
            the line never wraps. An aside that IS a handle beside a name —
            `Juno Baptiste @juno` — takes `ActorChip`'s law: the title (the
            name) ellipsizes first, the handle stays whole until it alone
            cannot fit. An aside whose words name a handle — `Gave an opinion
            on @mira` — gives up its handle first, the words on both sides
            kept (`nameInLine`). An aside with no handle — a tag — ends in "…", the
            title keeping its room (round 62). */}
        {titleAside ? (
          <span style={{ display: "flex", alignItems: "baseline", gap: "var(--space-2)", minWidth: 0 }}>
            {heading}
            <span
              style={{ ...TYPE["label-small"], color: "var(--text-secondary)", ...ASIDE_FLEX[asideHandle] }}
              data-node={node && "aside"}
            >
              {asideHandle === "words" ? nameInLine(titleAside) : titleAside}
            </span>
          </span>
        ) : (
          heading
        )}
        {second && (
          <span style={{ ...TYPE[shape.second], color: "var(--text-secondary)", ...ellipsis }} data-node={node && "second"}>
            {second}
          </span>
        )}
      </span>
      {(trailing || pending || unread) && (
        <span style={{ flex: "none", display: "flex", flexDirection: "column", alignItems: "flex-end", gap: "2px" }}>
          <span
            style={{
              ...TYPE[shape.trailing],
              color: pending || !shape.loud ? "var(--text-secondary)" : "var(--on-surface)",
            }}
            data-node={node && "trailing"}
          >
            {trailing}
          </span>
          {pending && <PendingMarker node={node && "pending"} />}
          {/* The shell's unread mark, the bell's own dot at row scale: the one
              drawing the product uses for "this arrived and you have not
              opened it". A dot and not a weight change, so a list of eight
              unread rows stays a list rather than eight headlines. */}
          {unread && (
            <span
              role="img"
              aria-label="New"
              style={{ width: "8px", height: "8px", borderRadius: "var(--radius-full)", background: "var(--primary)" }}
              data-node={node && "dot"}
            />
          )}
        </span>
      )}
      {chevron && !action && (
        <span style={{ flex: "none", display: "inline-flex", color: "var(--text-secondary)" }} aria-hidden="true" data-node={node && "chevron"}>
          <Icon name="chevron_right" size={18} />
        </span>
      )}
    </Tag>
  );
  if (!action) return body;
  /* Given an `action`, the node is the row's own box, so the parts keep one
     path whichever box holds them; the action is named by whoever placed it. */
  return (
    <div
      style={{ ...box, padding: 0, paddingRight: "var(--space-3)", cursor: "default", background: "var(--surface-card)" }}
      data-node={node}
      data-node-key={node && nodeKey}
    >
      {body}
      <span style={{ flex: "none", display: "inline-flex" }}>{action}</span>
    </div>
  );
}
