import React from "react";
import { Card } from "../core/Card.jsx";
import { ActorChip, nameInText } from "../people/ActorChip.jsx";
import { PendingMarker, EditedMarker } from "../honesty/PendingMarker.jsx";
import { LICENSE_MENU_LABEL } from "../forms/LicenseChooser.jsx";
import { StanceControl, StanceRowLine } from "../stance/StanceControl.jsx";
import { ExplainableNumber } from "../proposed/ExplainableNumber.jsx";
import { MediaGallery } from "../media/MediaAttachment.jsx";
import { MediaViewer } from "../media/MediaViewer.jsx";
import { RedactedContent, SensitiveScope, SensitiveVeil } from "../honesty/SensitiveVeil.jsx";
import { OverflowMenu } from "./OverflowMenu.jsx";
import { ShareButton } from "./ShareButton.jsx";
import { Icon } from "../navigation/Icon.jsx";
import { TopicsLine } from "./TopicsLine.jsx";

/* The post card (readme §7, *Intentional additions*) — author (avatar, display
   name, handle, timestamp), optional title, optional description, body, media
   gallery, stance control, with the text-only, single-image, gallery, with-title and
   without-title variants.

   Built here because the source's own rule demands it: "the moment a piece
   appears on a second surface it moves into the shared module — a copy is never
   the answer."

   PEOPLE FIRST (§1): the author leads. The chip sits ABOVE the content, never
   below it as a byline — including on a media post, where every other product
   would put the picture first.

   THE BODY IS WORDS XOR MEDIA. `docs/instances/post.md`: "A Post's body is words
   or media, never both — words that belong beside a picture are the
   description." So a media post carries NO `content`: the words beside the
   picture ARE the description, and the card draws them under it. A text post's
   body is `content`, with the description under it as its caption. One order for
   both kinds — TITLE · BODY · DESCRIPTION — so the two shapes read as one card
   re-proportioned rather than two layouts. Handed both (an impossible post), the
   card draws the documented media reading and the `content` never appears: the
   manifest is the body, and half a card is better than an invented one.

   A MEDIA POST IS THE SAME CARD, RE-PROPORTIONED. The media runs full-bleed to the
   card's edges and is the largest thing in it; the text around it is trimmed to
   what orients the reader. Order: author · title · media · description · markers ·
   affordance row. The title stays ABOVE the media because it titles the thing —
   below it, it reads as a caption and the caption reads as a second caption.

   The stance control sits OUTSIDE the link region: it acts, it does not navigate. */

const CLAMP = (lines) => ({
  display: "-webkit-box",
  WebkitLineClamp: lines,
  WebkitBoxOrient: "vertical",
  overflow: "hidden",
});

/* THE DESCRIPTION IS TWO LINES in the feed, on both kinds of post. It is the
   caption, not the body: enough to say what the thing is, never enough to
   become the reading. */
const DESCRIPTION_CLAMP_LINES = 2;

/* THE TEXT BODY'S CEILING IS THE SQUARE TILE. Eighteen lines at
   `--text-body-medium--line-height` (1.25rem = 20px) is 360px of words, and at
   the card's 358px content width a square crop stands 358 — so a text post
   comes to rest at the neutral media shape, and never rises into the 4:5 wall
   (447.5) the same card would allow a picture. Past it the body folds and
   `More` opens it. The detail view is the read surface and clamps nothing. */
const TEXT_BODY_CLAMP_LINES = 18;

/* A static render cannot measure a paragraph, so the opener is offered on an
   estimate from the same tokens: at `--text-body-medium` (0.875rem = 14px) the
   sans averages about half an em to the glyph, so 358 / 7 ≈ 51 characters to
   the line. A media post's caption follows the same law against its two
   lines: `More` stands only where the caption is actually clamped, never
   under one that fits whole (jakob's finding, seam 276 item 2) — clients
   measure; the board decides on this estimate, as `ReelCaption` does. */
const CHARS_PER_LINE = 51;

export function PostCard({
  attach = false,
  author,
  title,
  description,
  content,
  timestamp,
  license,
  pending = false,
  edited = false,
  onInspectEdit,
  bundle,
  signedIn = true,
  taught = true,
  onCommit,
  variant = "summary",
  href,
  onOpen,
  targetLabel = "this post",
  showStance = true,
  stanceOpen = false,
  stancePadInset = 16,
  stanceDefaultPick,
  stanceOnOpenHistory,
  stancePendingPick,
  stancePendingReview,
  stanceSigning,
  stanceHoldProgress,
  stanceKnobHeld,
  /* Pass-throughs to `StanceControl`'s `defaultExplaining` (a board's pad
     body already explaining) and `borrowed` (the reader still borrows a view
     — the shell's fact, as `signedIn` is). */
  stanceExplaining,
  stanceBorrowed,
  /* A GUEST'S BORROWED VIEW (round 63): forwarded to `StanceControl`'s
     `vantage` and `vantageHoles` — the face is the view's own, read-only,
     and the anchor is spoken as the view's opinion. */
  stanceVantage,
  stanceVantageHoles,
  /* AN APPLICANT'S ANCHOR IS LOCKED, NOT GONE (PR-103, round 16): forwarded
     to `StanceControl`'s `anchorOpacity`, the shell's fact about its reader
     as `signedIn` is. */
  stanceOpacity,
  score,
  onOpenScore,
  comments,
  onOpenComments,
  showShare = true,
  onShare,
  onOpenReferences,
  media,
  actions,
  onOpenMedia,
  redacted,
  sensitive,
  topics = [],
  references = 0,
  opinions = 0,
  onOpenOpinions,
  citedBy = 0,
  onOpenCitedBy,
  menuItems = [],
  /* TWO SLOTS FOR THE OTHER FEED KINDS (the post-MVP chats integration
     round's final micro-fix, jakob 2026-09-24). A chat and a message ride the
     feed in this same shell — header, ⋮, license, action row — but neither is
     a post: `lead` stands where the author chip stands (a message's sender and
     their chat; a chat's disc, name and kind mark), and `main` stands where the
     text block stands (a message as its chat bubble; a chat as its last
     message's row), inside the same door. Additive: given neither, the card
     renders exactly as before. */
  lead,
  main,
  /* TWO PASS-THROUGHS FOR THE V1.0 FEED KINDS (the three-feed-cards round,
     2026-09-30). A profile and a tag ride the feed in this shell too, and each
     names a target that is not a post: the ⋮ says whose menu it opens — `More
     on this post` would be wrong on a person — and a tag's opinion is an
     Affinity, whose pad speaks its own four ends (`StanceControl`'s `axes`).
     Additive: given neither, the card renders exactly as before. */
  menuLabel = "More on this post",
  stanceAxes,
  /* THE KIND'S OWN ACT (the feed cards, ruled 2026-10-01). Every feed card's
     row reads opinion · score · the kind's own act · share — a post's act is
     its comments, and a kind riding this shell hands its own here (a tag's
     `Tag a new post with it`, `GlyphAction`). It stands where the comments
     stand, before the share. Additive: given none, the card renders exactly
     as before. */
  act,
  /* THE CARD'S ROW LINE (jakob 2026-12-04, questions 4 and 19 (a)): one
     slot, inside the card under the action row, so the face never leaves
     the row's line and the row keeps one height in every state. The
     stance's own row line stands there (`StanceRowLine`, from
     `stanceSigning` with the pad closed); `rowLine` hands the slot a line of
     the host's own (a removal's after its dialog closed, `FeedRemoveConfirm`),
     `rowLineShown` its display hole for a board drawing it per chip value.
     Additive — given neither, and no row-side signing, the card renders
     exactly as before. */
  rowLine,
  rowLineShown,
  /* THE POST'S ID, as the wire carries it (round 33, seam 264): what keys
     the card when it is named — what has an id on the wire is keyed by that
     id. Draws nothing. */
  id,
  node,
  nodeKey,
}) {
  const detail = variant === "detail";
  // The stance's row line, drawn in the card's slot under the action row
  // (`StanceControl`'s `lineBelow`); none while the pad is open.
  const stanceLine = showStance && !stanceOpen ? StanceRowLine({ signing: stanceSigning }) : null;
  // THE SENSITIVE MARK (readme §13): one flag veils the BODY and the
  // DESCRIPTION while the title stays readable, and the veil names whose mark it
  // is — the author's warning or the platform's verdict — with the reason after
  // it. One reveal answers for the whole card (SensitiveScope).
  const veil = !redacted && sensitive ? { reason: sensitive.reason ?? sensitive.label, source: sensitive.source, verdictReason: sensitive.verdictReason } : null;
  // REDACTION IS RECORD-GRANULAR. An illegal verdict removes the payload, so
  // every authored field goes at once — there is no redacted title beside a
  // surviving body. The card renders its skeleton instead: author, timestamp,
  // thread position, and the opinion a reader can still give all survive, because
  // no record leaves the graph and no removal is silent.
  const hasMedia = !redacted && Array.isArray(media) && media.length > 0;
  // A media post's caption is clamped and openable in place. The SUMMARY title
  // clamps to one line (readme §13's collapse order: the title gives way before
  // media or the affordance row ever shrink); the detail title never clamps.
  const [open, setOpen] = React.useState(false);
  // The detail view's media opens full-size in place. In the feed the same tap
  // opens the post instead: a reader scrolling is choosing between posts, not
  // looking at one picture.
  const [viewing, setViewing] = React.useState(null);
  // THE VIEWER HANDS FOCUS BACK TO THE FRAME THAT OPENED IT (readme §10; the
  // K13 round): the opener is remembered at the tap and focused on close.
  const viewerOpener = React.useRef(null);
  const openViewer = (index) => {
    viewerOpener.current = typeof document !== "undefined" ? document.activeElement : null;
    if (onOpenMedia) onOpenMedia(index);
    else setViewing(index);
  };
  const closeViewer = () => {
    setViewing(null);
    if (viewerOpener.current && viewerOpener.current.focus) viewerOpener.current.focus();
  };

  // The license is a term over downstream reuse, checked once in a hundred
  // readings — so it is not on the card at all. The menu's row opens it in a
  // sheet over whatever surface the reader asked from (readme §13, the menus
  // round), and the card's only part in it is carrying the row. A REMOVED
  // post keeps the row (jakob 2026-11-12: "even if the media is now removed
  // someone might have used my content already under its license
  // regulations"): the terms it was published under still bind every use made
  // of it, so its sheet shows them as any post's does.
  //
  // It CLOSES the menu rather than leading it: the rows the menu was opened for
  // come first, the rarest read last — the order the author's own menu has
  // always had, and the one the menu boards draw. A row marked `tail` stands
  // after it — the report row, which sits at the sheet tail of every
  // other-person menu, below even the license (ruling 75).
  const items = license || redacted
    ? [
        ...menuItems.filter((item) => !item.tail),
        { label: LICENSE_MENU_LABEL, onSelect: () => {} },
        ...menuItems.filter((item) => item.tail),
      ]
    : menuItems;

  const heading = title ? (
    <h2
      style={{
        margin: 0,
        fontSize: detail ? "var(--text-headline-small)" : "var(--text-title-medium)",
        letterSpacing: detail ? "var(--text-headline-small--letter-spacing)" : "var(--text-title-medium--letter-spacing)",
        lineHeight: detail ? "var(--text-headline-small--line-height)" : "var(--text-title-medium--line-height)",
        fontWeight: detail ? "var(--text-headline-small--font-weight)" : "var(--text-title-medium--font-weight)",
        // TEXT A PERSON TYPED BREAKS AN UNBROKEN WORD ANYWHERE (jakob
        // 2026-12-21, long-text audit, Q1): the title, the words and the
        // description wrap, and a handle or a tag in them stays one unit
        // (`nameInText`).
        ...(detail ? { overflowWrap: "anywhere" } : { ...CLAMP(1), wordBreak: "break-word" }),
      }}
      data-node={node && "title"}
    >
      {nameInText(title)}
    </h2>
  ) : null;

  // WORDS XOR MEDIA: the picture is the body, so a media post draws no
  // `content` even when a caller hands it one.
  const words = hasMedia ? null : content;
  const descriptionStyle = {
    margin: 0,
    fontSize: "var(--text-body-medium)",
    letterSpacing: "var(--text-body-medium--letter-spacing)",
    fontWeight: "var(--text-body-medium--font-weight)",
    // The page ground sets `body-large` leading on everything unclassed, which
    // on a two-line caption at body-medium reads as a gap, not a paragraph. The
    // role's own line-height comes with the role.
    lineHeight: "var(--text-body-medium--line-height)",
    color: "var(--text-secondary)",
    overflowWrap: "anywhere",
    ...(!open && !detail ? CLAMP(DESCRIPTION_CLAMP_LINES) : null),
  };
  const contentStyle = {
    margin: 0,
    fontSize: detail ? "var(--text-body-large)" : "var(--text-body-medium)",
    letterSpacing: detail ? "var(--text-body-large--letter-spacing)" : "var(--text-body-medium--letter-spacing)",
    fontWeight: detail ? "var(--text-body-large--font-weight)" : "var(--text-body-medium--font-weight)",
    lineHeight: detail ? "var(--text-body-large--line-height)" : "var(--text-body-medium--line-height)",
    overflowWrap: "anywhere",
    ...(detail ? { whiteSpace: "pre-wrap" } : open ? null : CLAMP(TEXT_BODY_CLAMP_LINES)),
  };
  // THE VEIL WRAPS THE PARAGRAPH, never the text inside it: the clamp's
  // `overflow: hidden` then clips the TEXT before the blur applies, so the halo
  // stays soft on every side instead of being cut at the box's edge.
  // A words-only post has no media face, so its body's veil names the source
  // itself (`named`); a media post's caption leaves that to the media face.
  const veiledParagraph = (node, named = false) =>
    veil ? (
      <SensitiveVeil kind="text" named={named} reason={veil.reason} source={veil.source} verdictReason={veil.verdictReason}>
        {node}
      </SensitiveVeil>
    ) : (
      node
    );
  // BODY FIRST, DESCRIPTION UNDER IT, on both kinds. The 4px seam between them
  // is the card's own gap: two fields, one visible join.
  const caption = (
    <>
      {words && veiledParagraph(<p style={contentStyle} data-node={node && "body"}>{nameInText(words)}</p>, true)}
      {description && veiledParagraph(<p style={descriptionStyle} data-node={node && "description"}>{nameInText(description)}</p>)}
    </>
  );

  // Only where there is something folded away. "More" is a text control, not a
  // link: it opens the text in place and never navigates. The law: a media
  // post's caption is clamped to two lines and carries it only when it runs
  // past them; a text post's body has 18 lines to fill first. Both are
  // judged on the same estimate `ReelCaption` uses for its own caption
  // (round 46, backlog 202: the sample caption was lengthened so the boards
  // tell the truth). A client measures.
  const folded = hasMedia
    ? Boolean(description) && description.length > DESCRIPTION_CLAMP_LINES * CHARS_PER_LINE
    : (words && words.length > TEXT_BODY_CLAMP_LINES * CHARS_PER_LINE) ||
      (description && description.length > DESCRIPTION_CLAMP_LINES * CHARS_PER_LINE);
  const opener =
    !detail && folded ? (
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((shown) => !shown)}
        className="cg-state cg-focus cg-hit"
        style={{
          alignSelf: "flex-start",
          border: 0,
          background: "none",
          padding: "4px 0",
          margin: 0,
          cursor: "pointer",
          fontFamily: "var(--font-sans)",
          /* The whole label-medium role (seam 245, ask 6): a <button> does
             not inherit the page's leading, so the size alone drew a 22px
             opener where the role's 16px line makes it 24. */
          fontSize: "var(--text-label-medium)",
          lineHeight: "var(--text-label-medium--line-height)",
          letterSpacing: "var(--text-label-medium--letter-spacing)",
          fontWeight: "var(--text-label-medium--font-weight)",
          color: "var(--text-secondary)",
        }}
        data-node={node && "opener"}
      >
        {open ? "Less" : "More"}
      </button>
    ) : null;

  const textBlock = (
    <div style={{ display: "flex", flexDirection: "column", gap: "var(--space-1)" }}>
      {!hasMedia && heading}
      {caption}
    </div>
  );

  const bodyBlock = main ?? textBlock;
  /* THE CARD'S DOORS LIGHT THE WHOLE CARD (readme §4, *Interaction states*;
     the K13 round). The words and the media open the post, so they carry
     `cg-door`, and the card that holds them takes the pressed layer across
     its whole surface — the product's most common tap shows where it went.
     The stance face, the ⋮, the counts and the share keep their own layers.
     A clip at least as tall as it is wide, portrait or square, is the one
     media door that leads elsewhere — to the stream — and it is named for that act, `Open the stream`, never by
     the clip's alt text (copy-voice, *The stream and the viewer*). */
  const door = !detail && Boolean(onOpen);
  const linkedText =
    detail || !onOpen ? (
      bodyBlock
    ) : (
      <a
        href={href ?? "#"}
        onClick={(event) => {
          event.preventDefault();
          onOpen();
        }}
        className="cg-focus cg-door"
        style={{ display: "block", color: "inherit", textDecoration: "none" }}
      >
        {bodyBlock}
      </a>
    );

  const body = (
    <>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "var(--space-2)" }}>
        {lead ?? (author && <ActorChip handle={author.handle} displayName={author.displayName} redacted={author.redacted} node={node && "authorChip"} />)}
        <div style={{ display: "flex", alignItems: "center", gap: "var(--space-3)", flex: "none" }}>
          {timestamp && <span style={{ fontSize: "var(--text-body-small)", lineHeight: "var(--text-body-small--line-height)", letterSpacing: "var(--text-body-small--letter-spacing)", fontWeight: "var(--text-body-small--font-weight)", color: "var(--text-secondary)" }} data-node={node && "timestamp"}>{timestamp}</span>}
          {/* ON A DETAIL SURFACE THE PAGE HEADER OWNS THE ONE OVERFLOW — a dot in
              the header and another in the card would be two menus for one post.
              The summary card keeps its own: in a feed there is no header to
              carry it. */}
          {!detail && <OverflowMenu items={items} ariaLabel={menuLabel} node={node && "menu"} />}
        </div>
      </div>
      {hasMedia && heading}
      {hasMedia && (
        // FULL-BLEED. The media cancels the card's own 16px padding so it runs to
        // the card's edges, and drops its side radii — it meets the card's straight
        // sides, never its corners, so nothing needs clipping. It is the largest
        // thing in the card by a wide margin, which is the point.
        // In the feed the region is the card's door (`cg-door`); on the detail
        // surface each picture is its own door into the viewer (`MediaGallery`'s
        // `onOpen`), and a clip enters it through its transport.
        <div
          style={{ margin: "0 calc(-1 * var(--card-padding))" }}
          className={door ? "cg-door" : undefined}
          onClick={(event) => {
            if (door) {
              event.preventDefault();
              onOpen();
            } else if (detail && media[0].kind === "video") {
              event.preventDefault();
              openViewer(0);
            }
          }}
          data-node={node && "media"}
        >
          {veil ? (
            <SensitiveVeil kind="media" reason={veil.reason} source={veil.source} verdictReason={veil.verdictReason} radius="0px">
              <MediaGallery items={media} radius="0px" onOpen={detail ? openViewer : undefined} node={node && "media"} />
            </SensitiveVeil>
          ) : (
            <MediaGallery items={media} radius="0px" onOpen={detail ? openViewer : undefined} node={node && "media"} />
          )}
        </div>
      )}
      {viewing !== null && <MediaViewer items={media} index={viewing} onClose={closeViewer} />}
      {/* The mark is named `removalMark`, the name the profile gives the same
          master (seam 248). Off the detail it is the card's door, as the words
          are on a live card: the removed post's page opens, its mark standing
          there (jakob 2026-12-09, hand test H1). */}
      {redacted ? (
        door ? (
          <a
            href={href ?? "#"}
            onClick={(event) => {
              event.preventDefault();
              onOpen();
            }}
            className="cg-focus cg-door"
            style={{ display: "block", color: "inherit", textDecoration: "none" }}
          >
            <RedactedContent {...(redacted === true ? {} : redacted)} node={node && "removalMark"} />
          </a>
        ) : (
          <RedactedContent {...(redacted === true ? {} : redacted)} node={node && "removalMark"} />
        )
      ) : (
        linkedText
      )}
      {!redacted && opener}
      {/* ONE LINE on both variants — the sheet is the full set's home. On
          detail the whole line is the sheet's opener; in the feed the chips
          navigate and only the count opens it. */}
      {!redacted && (
        <TopicsLine
          topics={topics}
          references={references}
          onOpen={detail ? (onOpenReferences ?? (() => {})) : undefined}
          onOpenReferences={onOpenReferences}
          node={node && "tagsLine"}
        />
      )}
      {/* WHO HOLDS AN OPINION ON THIS, on the detail surface only (backlog item
          55; jakob's ruling, 2026-09-11). The profile's "Opinions received" mirrored
          onto content, and ungated: everyone can check every post, the way
          everyone can read a profile's counts.

          IT IS A ROW, NOT AN AFFORDANCE. The affordance row is closed — opinion,
          score, comments, share — and nothing joins it (readme §13, the
          private-viewer-state round said the same about saving). So this takes
          `TopicsLine`'s register instead: the quiet count line that states a
          fact and is also the way into the list holding it. Same type, same
          colour, same "the count IS the list's length" discipline as the
          tags-and-references sheet.

          IT CARRIES NO FACE. A face on a post card already means "your opinion",
          and a second one meaning "somebody else's" would make both unreadable
          (`ExplainableNumber`'s rule about a second emoji). The count is the
          whole line.

          AT ZERO THERE IS NO ROW, exactly as the counts line drops a kind it has
          none of — and for `SettingsHidden`'s reason: a tap that can only open an
          empty list is a tap spent on nothing. A post nobody has answered says so
          by having nothing to open. THE LINE IS ONE OF A POST'S TWO DOORS: the
          other is `Opinions on this` in the post's ⋮ menu, on every card and
          host, live or removed, where the row stands whatever the count is and
          the empty sheet is reached. A comment has the row alone.

          A COUNT THAT CANNOT BE READ LEAVES ITS WORDS (jakob 2026-12-29,
          answers 147, point 5): nothing standing there would say nobody, so
          the line stands without its number, `Opinions on this` and, below,
          `Cited by`, still a door. The placer hands the line as a string. */}
      {/* THE COUNT RIDES INSIDE THE NAME (copy-voice, *The opinions list*; the
          K13 round). The line's own words are its accessible name — `8
          opinions on this post`, `Cited by 4` — because a door's name replaces
          everything in it and the number is why the line exists. Both lines
          answer to 48px through `cg-hit`, their ink unchanged: the floor is
          ruled. Stacked, the two hit areas overlap by about 20px (a 28px
          pitch) and the later line takes the overlap; that is ACCEPTED under
          WCAG 2.5.8's spacing exception (jakob 2026-10-05), since 24px circles
          on the two lines stand clear of each other. */}
      {!redacted && detail && (typeof opinions === "string" || opinions > 0) && (
        <button
          type="button"
          onClick={onOpenOpinions ?? (() => {})}
          className="cg-state cg-focus cg-hit"
          style={{
            display: "flex",
            alignItems: "center",
            width: "100%",
            border: 0,
            background: "none",
            padding: 0,
            cursor: "pointer",
            fontFamily: "var(--font-sans)",
            fontSize: "var(--text-body-small)",
            letterSpacing: "var(--text-body-small--letter-spacing)",
            fontWeight: "var(--text-body-small--font-weight)",
            lineHeight: "var(--text-body-small--line-height)",
            color: "var(--text-secondary)",
            textAlign: "left",
          }}
          data-node={node && "opinions"}
        >
          <span>{typeof opinions === "string" ? opinions : opinions === 1 ? "1 opinion on this post" : `${opinions} opinions on this post`}</span>
        </button>
      )}
      {/* WHAT CITES THIS, on the detail surface only (the topic round,
          2026-09-14). The MIRROR of the opinions round: the post's own
          references line says what this post points AT, and nothing anywhere
          said what points BACK. Inbound is a different fact and gets a
          different line.

          IT IS NOT THE REFERENCES LINE GROWN A SECOND NUMBER. That line's count
          is the list's length and the tags-and-references sheet is that list —
          a law this round does not touch. Inbound citations are a different
          list, by different authors, with a different order, and folding them
          into one count would make neither number checkable.

          IT TAKES THE OPINIONS ROW'S REGISTER, directly under it, because it is
          the same KIND of fact: a quiet count of other people's acts toward
          this post, and the way into the list holding them. Same type, same
          colour, same discipline.

          AT ZERO THERE IS NO ROW, `SettingsHidden`'s rule again — a tap that
          can only open an empty list is a tap spent on nothing. THE LINE IS
          ONE OF A POST'S TWO DOORS: the other is `Cited by` in the post's ⋮
          menu, on every card and host, live or removed, where the row stands
          whatever the count is and the empty sheet is reached. A comment has
          the row alone. */}
      {!redacted && detail && (typeof citedBy === "string" || citedBy > 0) && (
        <button
          type="button"
          onClick={onOpenCitedBy ?? (() => {})}
          className="cg-state cg-focus cg-hit"
          style={{
            display: "flex",
            alignItems: "center",
            width: "100%",
            border: 0,
            background: "none",
            padding: 0,
            cursor: "pointer",
            fontFamily: "var(--font-sans)",
            fontSize: "var(--text-body-small)",
            letterSpacing: "var(--text-body-small--letter-spacing)",
            fontWeight: "var(--text-body-small--font-weight)",
            lineHeight: "var(--text-body-small--line-height)",
            color: "var(--text-secondary)",
            textAlign: "left",
          }}
          data-node={node && "citedBy"}
        >
          {typeof citedBy === "string" ? <span>{citedBy}</span> : <span>Cited by {citedBy}</span>}
        </button>
      )}
      {/* THE MARKER IS A DOOR ONCE THERE IS SOMEWHERE TO GO (the change-histories
          round). A post with one version has no history to open, so the marker
          is not even drawn; a post with two has both the ⋮ row and this, and the
          marker takes its tappable form rather than growing a control beside it —
          a history door is a readout. */}
      {edited && <EditedMarker onInspect={onInspectEdit} />}
      {pending && <PendingMarker node={node && "pending"} />}
      {/* THE AFFORDANCE ROW. The stance control leads — it is the gesture the
          product lives on — then the Feed score, then comments, then anything
          else a post grows. It is the unified row every feed card wears
          (ruled 2026-10-01): opinion · score · the kind's own act · share,
          where a post's own act is its comments. ONE LINE, NEVER WRAPPING: a second row of
          affordances reads as a second kind of thing, and it costs height a
          post cannot spare. That is the constraint
          that keeps every affordance here glyph-plus-number — words would not
          fit, which is a feature. Nothing in here may take `primaryContainer`:
          the pad's knob already spends it.

          IT SPREADS ACROSS THE CARD (jakob's ruling, the geek round). The row's
          controls sit at even intervals over the full width rather than huddled
          at the left edge — the social pattern every reader already has a thumb
          habit for, and the thing that makes the last affordance reachable
          without crossing the first three. Order is unchanged: spreading is a
          distribution, not a re-ranking.

          EVERY CONTROL IN IT ANSWERS TO 48px. The ink stays whatever size it is
          drawn — `cg-hit` grows the TARGET around it, so a spread row cannot
          turn wider spacing into smaller aim. */}
      {(showStance || score !== undefined || comments !== undefined || act || actions) && (
        <div style={{ display: "flex", flexWrap: "nowrap", alignItems: "center", justifyContent: "space-between", gap: "var(--space-2)", width: "100%", minWidth: 0 }} data-node={node && "actionRow"}>
          {/* `taught` and `onCommit` belong to the SHELL, not the card: "the first
              tap ever" is a fact about the reader, and a card in a feed of twenty
              cannot know it. Default true so a lone card teaches nothing.

              `stanceOpen`, `stancePadInset` and `stanceDefaultPick` belong to
              the shell for the same reason, and they are PASS-THROUGHS rather
              than decisions: whether the pad is already bloomed, how far its
              parked edge sits off the bottom, and where the knob starts are
              facts about the screen and the moment the card is standing in —
              a board drawing the pad open over a shell with a bottom bar clears
              the bar, one without a bar does not. The card forwards them and
              invents nothing; the pad it opens is `StanceControl`'s own, whole,
              with every control the reader would really meet. */}
          {showStance && (
            <StanceControl
              targetLabel={targetLabel}
              bundle={bundle ?? undefined}
              signedIn={signedIn}
              taught={taught}
              onCommit={onCommit}
              defaultOpen={stanceOpen}
              padInset={stancePadInset}
              defaultPick={stanceDefaultPick}
              onOpenHistory={stanceOnOpenHistory}
              pendingPick={stancePendingPick}
              pendingReview={stancePendingReview}
              signing={stanceSigning}
              holdProgress={stanceHoldProgress}
              knobHeld={stanceKnobHeld}
              defaultExplaining={stanceExplaining}
              borrowed={stanceBorrowed}
              vantage={stanceVantage}
              vantageHoles={stanceVantageHoles}
              anchorOpacity={stanceOpacity}
              {...(stanceAxes ? { axes: stanceAxes } : null)}
              lineBelow
              node={node && "stance"}
            />
          )}
          {score !== undefined && (
            <ExplainableNumber glyph="graph" label="Feed score" value={score} onOpenDetail={onOpenScore ?? (() => {})} node={node && "score"} />
          )}
          {/* COMMENTS get their own affordance rather than living behind a tap on
              the card, because "read the replies" is a different intent from
              "read the post" and the count is information in itself. It opens
              THE COMMENTS SHEET (readme §13, 2026-08-28) — the thread lives in a
              near-full-height bottom sheet, never a separate screen — and it
              does so from the feed and the detail view alike, because the detail
              view is just about the post. Glyph plus number, exactly like the
              score beside it; the count is spoken by the accessible name. */}
          {comments !== undefined && (
            <button
              type="button"
              onClick={onOpenComments ?? onOpen}
              aria-label={comments === 1 ? "1 comment" : `${comments} comments`}
              className="cg-state cg-focus cg-hit"
              style={{
                display: "flex",
                alignItems: "center",
                gap: "6px",
                border: "none",
                background: "transparent",
                borderRadius: "var(--radius-full)",
                padding: "6px 8px",
                color: "var(--text-secondary)",
                fontFamily: "var(--font-sans)",
                fontSize: "var(--text-label-large)",
                lineHeight: "var(--text-label-large--line-height)",
                letterSpacing: "var(--text-label-large--letter-spacing)",
                fontWeight: "var(--text-label-large--font-weight)",
                cursor: "pointer",
              }}
              data-node={node && "comments"}
            >
              <Icon name="chat_bubble" size={18} />
              {comments > 0 && <span aria-hidden="true" data-node={node && "count"}>{comments}</span>}
            </button>
          )}
          {act}
          {/* SHARE CLOSES THE ROW. The order here is the order of importance —
              opinion, score, comment, share — and it is also the queue: on a
              phone too narrow to hold all four, share is the first to move into
              the ⋮ menu, and the row gives way from its end. Anything added
              later is ranked against what is already reachable before it earns a
              slot; a row that grows by arrival order stops meaning anything. */}
          {showShare && <ShareButton targetLabel={targetLabel} onShare={onShare} node={node && "share"} />}
          {actions}
        </div>
      )}
      {/* THE ROW LINE'S ONE SLOT: under the action row, inside the card, at
          the stance column's own 4px from the row (the card's gap taken
          back), so the line reads as the row's; one line or wrapped, the row
          above it never moves. */}
      {/* A KEPT PICK'S MARKER stands in the same slot (jakob 2026-12-07,
          point 2 (a)): the stance control places it there and the card keeps
          its line's height here, so the row above never moves; a row line
          under the same card stands below it. */}
      {showStance && stancePendingPick && <div aria-hidden="true" style={{ height: "var(--text-label-small--line-height)", marginTop: "calc(var(--space-1) - var(--card-gap))" }} />}
      {/* EVERY FAILED ACT'S LINE STANDS (jakob 2026-12-08, `RowSigning`):
          given the stance's line and the host's both, the slot holds the two
          one under the other at the stacked lines' 4px, the stance's first,
          each keeping its own Retry; `rowLineShown` then holds the host's
          line alone. */}
      {(rowLine ?? stanceLine) && (
        <div style={{ display: rowLine && !stanceLine && rowLineShown ? rowLineShown : "block", marginTop: "calc(var(--space-1) - var(--card-gap))" }}>
          {rowLine && stanceLine ? (
            <div style={{ display: "flex", flexDirection: "column", gap: "var(--space-1)" }}>
              {stanceLine}
              <div style={{ display: rowLineShown ?? "block" }}>{rowLine}</div>
            </div>
          ) : (
            rowLine ?? stanceLine
          )}
        </div>
      )}
    </>
  );

  /* `attach` squares the top-left corner so a row flag (TaggedRow) fuses with
     the card instead of floating beside its curve (jakob's review, the tag
     round). */
  return (
    <Card style={attach ? { borderTopLeftRadius: 0 } : undefined} door={door} node={node} nodeKey={node && (nodeKey ?? id)}>
      {veil ? <SensitiveScope>{body}</SensitiveScope> : body}
    </Card>
  );
}
