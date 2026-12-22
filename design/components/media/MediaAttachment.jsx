import React from "react";
import { Icon } from "../navigation/Icon.jsx";
import { VideoTransport } from "./VideoControls.jsx";

/* PROPOSED — the media attachment (readme §7), with the two rules that were open
   last session now settled by the product (2026-08-26 hand-off).

   DECIDED, and built here:
   · "aspect-ratio-reserved tile with optional alt text; gallery layout for
     multiples. SPACE IS RESERVED BEFORE LOAD SO CONTENT NEVER JUMPS." That is the
     load-bearing rule and the reason this exists ahead of the feature: a layout
     designed without reserved space is a layout that will jump.
   · A TILE STANDS AT ITS TRUE SHAPE, FULL WIDTH (jakob 2026-09-11). Nothing
     bounds its height but the crop vocabulary's 4:5, and that is a SHAPE, not a
     ceiling: a wide tile is 219px on a 390px phone, a square one 390, a tall one
     487. A tile shrunk to fit a card inside the screen shows every reader less
     of the picture than its author shaped — on every phone, forever — which is
     the more expensive loss.
   · WHICH SCOPES "A POST FITS THE SCREEN" TO WIDE AND SQUARE. A card at those
     shapes sits inside the phone whole, affordance row included, and the feed
     scrolls past it. A VERTICAL post runs past the fold and the reader scrolls
     to reach the affordances; that is ruled acceptable.
   · The tile sits at the medium (12px) rung inside a card, on
     `surfaceContainerHigh` — a step above the card's own fill, so an unloaded
     tile reads as a reserved region rather than a hole.
   · Alt text is authored, optional, and never invented. A tile with none is
     `aria-hidden`, because a decorative-by-omission image is better than a
     machine-guessed description.
   · THE RATIO VOCABULARY IS THE CROP RULING'S (readme §13, compose): tall 4:5,
     square 1:1, wide 1.91:1 — one shape for the whole post, chosen at the crop
     step. A comment's pictures are cropped too, each to the comment's square
     in the comment's own crop (jakob 2026-11-17, `ReplyCrop`). `tall` is also
     the CLAMP: nothing is shown taller than 4:5; a 9:16 tile eats a phone
     screen whole, which is the opposite of a scrollable feed.
   · NOTHING IS LETTERBOXED (jakob 2026-09-03). A tile is filled, never fitted:
     a picture handed a frame of another shape DISPLAY-CROPS to it, centred,
     exactly as a clip does. Bars beside a picture spend a card's scarcest
     resource on nothing. Every picture's stored bytes are the shape its
     author cropped, so a post's or a comment's picture meets a frame of its
     own shape, and the viewer shows that same picture whole.
   · VIDEO AUTOPLAYS, MUTED, and the mute decision is GLOBAL AND STICKY. Unmute
     one video and the next one down is already unmuted; mute it again and they
     all go quiet. Tapping every clip to start it is friction with no upside, and
     a per-video mute state means the reader re-decides the same thing on every
     scroll. It only plays while it is actually on screen — at 70% visibility
     or more (readme §13, the video conform round) — offscreen video is
     neither calm nor cheap. A detail view's clip is the exception: opening
     the detail starts it, and scroll never stops it (`DetailClip`).
   · THE STAGE LAW (jakob 2026-09-23, the feed-video rulings). One stage per
     scroll surface — a post's clip and a comment's clip compete for the same
     one. The INCUMBENT KEEPS THE STAGE while it stays past the 70% gate;
     nothing takes it from a clip that still qualifies, so scrolling back up
     never ricochets playback. The instant the incumbent falls below the gate
     the stage re-evaluates — MID-SCROLL, NEVER WAITING FOR SETTLE ("users are
     not used to even stop scrolling anymore") — and the topmost qualifying
     clip takes it in the same moment. Empty stage, several qualifying: topmost
     wins. A fling needs no clause: incumbents succeed faster than playback can
     start, and a clip that leaves before painting never leaves its still face.
     A PLAY-DISC TAP MAKES ITS CLIP THE INCUMBENT (jakob 2026-10-02): it keeps
     the stage while it stays past the 70% gate, and the ordinary succession
     follows once it falls below. A CLIP THE READER STARTED BY HAND IS NEVER
     STOLEN (jakob 2026-10-02, the fix-fix round's ruling 16): the hard top's
     re-election moves autoplay-eligible stages only, so under suppressed
     autoplay a settle at the hard top neither stops a tapped clip nor starts
     another.
     THE SENSITIVE VEIL TAKES ITS CLIP OUT OF THE ROTATION (jakob 2026-09-24,
     backlog item 103): a veiled clip has no playback and no sound-disc
     presence. THE UNVEIL IS AN ELIGIBILITY CHANGE, NOT A SUSPENSION LIFT: a
     sheet suspends the whole surface's stage so its dismissal decides from
     empty, but the veil never stopped the surface's incumbent — the unveiled
     clip joins the rotation exactly as a clip scrolling into view does,
     changing nothing while an incumbent still qualifies. Preload stays on:
     invisible, and it makes the unveil instant.
   · A CLIP KEEPS ITS OWN SHAPE, CLAMPED TO TALL (readme §13, the reel round).
     A clip's ratio is not chosen by an author the way a picture's crop is, so
     the crop vocabulary does not govern it: 16:9 and 1:1 clips display true, and
     anything taller than 4:5 CENTRE-CROPS to 4:5 in a card. Nothing here is ever
     letterboxed — a clip fills the frame it is given, and the whole clip
     lives in the fullscreen viewer, the stream standing a 9:16 clip as tall
     as its stage.
   · THE CONTROL LADDER (readme §13, the reel round). What a clip carries depends
     on the surface, and `controls` says which rung this tile is on: `"sound"` —
     a feed card, the sound disc and nothing else; `"transport"` — a detail view,
     play/pause and a real timeline; `"play"` — the one card that draws play,
     because the device suppressed autoplay and nothing is going to start; and
     `"none"` where the surface draws its own. `fullscreen` rides through to the
     transport for the one surface that has no fullscreen to offer — the
     composer's cover preview, where the clip is not published yet and there is
     no viewer to open.
   · THE COVER IS THE CLIP'S FACE WHEREVER THE CLIP ISN'T RUNNING ON A CARD
     (`resting`): first paint before autoplay, and every context where autoplay
     is suppressed — reduced motion, data saver. It never returns once playback
     has started. THE STREAM AND THE VIEWER NEVER SHOW IT (jakob 2026-11-13, N7
     and V1): there the clip stands at its own shape, playing or paused on its
     own frame, and a cover stands — whole, at its own 4:5 — only where the clip
     itself cannot load.
   · A CLIP NEED NOT HAVE ONE (jakob 2026-09-10). A vertical clip's default is
     NO cover, so `poster` is then the clip's FIRST FRAME, cropped exactly as
     the clip is — the same 4:5 centre-crop the frame takes, because a face
     that stood at another shape would not be this clip's. Nothing here
     branches on it: the tile is handed a still and shows it, and whether that
     still was chosen or taken is an authoring fact. THE STILL IS STORED, NOT
     DERIVED (jakob 2026-09-23): the vertical path silently extracts frame 1
     at compose and uploads it, so a coverless clip's face never waits on
     video data — it loads exactly as a picture loads. FRAME 1 MEANS FRAME 0,
     STRICTLY (jakob 2026-09-24): a ~1s still is a cover in the video, not
     the start of it, and playback visibly jumps off it. THE PREVIEW FACE IS
     THE STORED FACE (jakob 2026-09-24, backlog item 106): the compose
     tiles wear this same frame 0 — the tray's claim to be the clip's face
     holds to the frame. Where a clip yields no
     frame at all, `poster` and `src` are both absent and the reserved region's
     `label` stands — never a borrowed picture.

   The sound toggle shows the CURRENT state (`volume_up` = sound on) and its
   accessible name says what the tap will DO. A sensitive post veils the WHOLE
   gallery, never per-picture (jakob 2026-08-31) — the veil wraps this component
   where the card renders it.

   `src`-less tiles render the reserved region with a label saying what belongs
   there. Real photography for mocks now lives in `assets/photos/`. */

/* `portrait` and `landscape` are a CLIP's native shapes, not crop choices — the
   crop vocabulary (tall · square · wide) still governs every picture. */
const RATIOS = { tall: "4 / 5", square: "1 / 1", wide: "1.91 / 1", portrait: "9 / 16", landscape: "16 / 9" };

const TALL = 4 / 5;
const asNumber = (ratio) => {
  const [w, h] = String(RATIOS[ratio] ?? ratio).split("/").map((n) => Number(n.trim()));
  return h ? w / h : null;
};

/* The shape a clip stands at inside a card: its own, unless it is taller than
   4:5, which centre-crops. Exported because the cover crops identically — it is
   the face of the same clip, and a face that disagreed with it would be a lie. */
export function clipFrame(ratio) {
  const value = asNumber(ratio);
  return value !== null && value < TALL ? "tall" : ratio;
}

/* A control that has to survive whatever photograph is under it: the snackbar
   surface behind the glyph, at the tile's lower-right corner — the thumb's
   side while scrolling (jakob, 2026-09-15). Every disc a media surface draws
   is this one — sound, play, and the stream's way back — so they sit at one
   size and one weight wherever the reader meets them.

   36px OF INK, 48px OF TARGET (readme §4, the K13 round). There is no real
   option: the floor is ruled. `cg-hit` grows the target around the disc, so
   the disc keeps its size on the photograph and the thumb keeps its 48. */
export function MediaDisc({ label, glyph, onClick, pressed, corner = "bottom-right", node }) {
  const [vertical, horizontal] = corner.split("-");
  return (
    <button
      type="button"
      aria-label={label}
      aria-pressed={pressed}
      data-node={node}
      onClick={(event) => {
        event.stopPropagation();
        if (onClick) onClick(event);
      }}
      className="cg-state cg-focus cg-hit"
      style={{
        position: "absolute",
        [vertical]: "8px",
        [horizontal]: "8px",
        display: "grid",
        placeItems: "center",
        width: "36px",
        height: "36px",
        border: "none",
        borderRadius: "var(--radius-full)",
        background: "var(--surface-snackbar)",
        color: "var(--on-surface-snackbar)",
        padding: 0,
        cursor: "pointer",
        zIndex: 2,
      }}
    >
      <Icon name={glyph} size={20} />
    </button>
  );
}

/* The global mute decision. One value for every video on every surface, so a
   reader decides "sound on" once. Module-level rather than context: a feed and a
   detail view mounted from different trees still share it. */
const muteStore = {
  muted: true,
  listeners: new Set(),
  set(next) {
    if (this.muted === next) return;
    this.muted = next;
    this.listeners.forEach((fn) => fn(next));
  },
};

export function useGlobalMute() {
  const [muted, setLocal] = React.useState(muteStore.muted);
  React.useEffect(() => {
    muteStore.listeners.add(setLocal);
    setLocal(muteStore.muted);
    return () => muteStore.listeners.delete(setLocal);
  }, []);
  return [muted, (next) => muteStore.set(next)];
}

export function MediaAttachment({
  src,
  poster,
  alt,
  ratio = "wide",
  kind = "image",
  label = "Media",
  radius = "var(--radius-medium)",
  fit = "cover",
  /* No default: a card tile is its own shape at full width. A surface that
     holds media to a smaller scale than the shape gives passes its own bound
     here — the post-MVP chat bubble's media (220px) and the sensitive veil's
     component card (200px); no MVP board passes one. */
  maxHeight,
  controls = "sound",
  resting = false,
  playing = true,
  elapsed = "0:00",
  duration = "0:00",
  progress = 0,
  fullscreen = true,
  node,
  nodeKey,
}) {
  const [muted, setMuted] = useGlobalMute();
  const videoRef = React.useRef(null);
  const frameRef = React.useRef(null);
  const video = kind === "video";
  // A clip fills the frame it is given; only a picture may be fitted inside one.
  const frameRatio = video ? clipFrame(ratio) : ratio;
  const objectFit = video ? "cover" : fit;

  /* Play only while at least half the tile is on screen. */
  React.useEffect(() => {
    const frame = frameRef.current;
    if (kind !== "video" || !src || !frame || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(
      ([entry]) => {
        const video = videoRef.current;
        if (!video) return;
        if (entry.isIntersecting) video.play().catch(() => {});
        else video.pause();
      },
      { threshold: 0.5 },
    );
    observer.observe(frame);
    return () => observer.disconnect();
  }, [kind, src]);

  React.useEffect(() => {
    if (videoRef.current) videoRef.current.muted = muted;
  }, [muted]);

  return (
    <div
      ref={frameRef}
      style={{
        position: "relative",
        aspectRatio: RATIOS[frameRatio] ?? frameRatio,
        width: "100%",
        maxHeight,
        minHeight: 0,
        overflow: "hidden",
        borderRadius: radius,
        background: "var(--surface-container-high)",
      }}
      data-node={node}
      data-node-key={nodeKey}
    >
      {src && video && !resting ? (
        <video
          ref={videoRef}
          src={src}
          poster={poster}
          muted={muted}
          autoPlay
          loop
          playsInline
          preload="metadata"
          aria-label={alt}
          style={{ display: "block", width: "100%", height: "100%", objectFit: objectFit }}
        />
      ) : src || poster ? (
        <img
          src={video ? poster ?? src : src}
          alt={alt ?? ""}
          aria-hidden={alt ? undefined : "true"}
          style={{ display: "block", width: "100%", height: "100%", objectFit: objectFit }}
        />
      ) : (
        <span
          style={{
            position: "absolute",
            inset: 0,
            display: "grid",
            placeItems: "center",
            fontSize: "var(--text-label-medium)",
            lineHeight: "var(--text-label-medium--line-height)",
            letterSpacing: "var(--text-label-medium--letter-spacing)",
            fontWeight: "var(--text-label-medium--font-weight)",
            color: "var(--text-secondary)",
          }}
        >
          {label}
        </span>
      )}
      {/* THE LADDER'S FIRST RUNG. In a card a clip carries the sound disc and
          nothing else: it plays when it is on screen, which is the whole policy.
          The disc keeps a surface behind it because it sits on photography,
          where a bare glyph would disappear — the one exception to "no icon
          buttons with backgrounds". */}
      {video && controls === "sound" && (
        <MediaDisc
          label={muted ? "Turn sound on" : "Turn sound off"}
          pressed={!muted}
          glyph={muted ? "volume_off" : "volume_up"}
          onClick={() => setMuted(!muted)}
          node={node && "soundDisc"}
        />
      )}
      {/* THE ONE PLACE PLAY IS DRAWN IN A CARD. The device asked for no motion —
          reduced motion, data saver — so nothing is going to start on its own,
          and a cover with no way to play it is a picture pretending to be a
          clip. It takes the sound disc's place rather than joining it: one
          control, the one that matters here. */}
      {video && controls === "play" && (
        <MediaDisc label="Play this video" glyph="play_arrow" onClick={() => {}} node={node && "playDisc"} />
      )}
      {/* THE SECOND RUNG. On a reading surface built around the clip, the reader
          is watching deliberately, so the transport is real — and the sound
          control moves into it, because a disc beside a bar would be two pieces
          of chrome for one clip. */}
      {video && controls === "transport" && (
        <VideoTransport
          playing={playing}
          elapsed={elapsed}
          duration={duration}
          progress={progress}
          muted={muted}
          fullscreen={fullscreen}
          onToggleMute={() => setMuted(!muted)}
        />
      )}
    </div>
  );
}

/* THE WINDOWED DOT ROW (item 67, ruled 2026-09-14: "n of m dots with max dots,
   just copy how insta does it" — and, for the card, "do the same insta has
   done"). ONE ROW SERVES BOTH PAGERS. The card and the viewer page the same set
   with the same gesture, so a marker that windowed in one and ran long in the
   other would be two vocabularies for one position. It lives here because the
   viewer already depends on this file and the reverse import would be a cycle;
   the viewer draws it in its own tone.

   A ROW THAT GROWS WITH THE SET STOPS BEING A POSITION MARKER. Ten dots at 12px
   of pitch is a ruler, and a reader counting rungs is doing the work the marker
   exists to save. So the row has A CEILING — seven slots, the same bound the
   pattern this copies uses — and past it the row is a WINDOW onto the set
   rather than a picture of it.

   THE WINDOW SLIDES, CENTRED ON WHERE THE READER IS. Its start is the current
   index less half the window, clamped to the set's two ends: the active dot
   travels to the middle and stays there while the row moves under it, and at
   either end the window parks so the last dot of the set can be reached.

   AN EDGE DOT WITH MORE BEYOND IT IS SMALLER. That is the whole of how the row
   admits what it is not showing: a shrunk dot at the edge reads as "the set
   keeps going this way", where a full one reads as "this is the end". One
   smaller size and not a ladder of them — at a 6px dot a third size is noise,
   and with the authoring cap at ten pictures the row never hides more than
   three. THE ACTIVE DOT IS NEVER THE SHRUNK ONE: the clamp above keeps it off
   an overflowing edge, so the dot that says "here" is always full size.

   EVERY SLOT KEEPS ITS PITCH. The dot is centred in a slot the size of a full
   dot, so shrinking one moves nothing beside it — a row that reflowed as the
   reader swiped would be its own kind of noise.

   THE COUNT IS NOT DRAWN, AND THE DOTS ARE NOT SPOKEN (the K13 round). The
   row is a visual readout and nothing else — `aria-hidden`, never a target.
   The plain "Picture n of m" is the accessible name of the strip it reads
   (`MediaGallery`), which is what a listener focuses and pages: the frame
   carries the dots, a listener carries the number.

   TWO TONES, ONE ROW. On a card the dots are the page's own ink — `primary`
   for here, the hairline for the rest. Over the viewer's scrim there is no
   surface to borrow from, so they are white, and carry a drop shadow because a
   6px dot on an unknown photograph needs one to stay visible. */
const DOT_WINDOW = 7;
const DOT_FULL = 6;
const DOT_EDGE = 4;

const DOT_TONES = {
  card: { on: "var(--primary)", off: "var(--border-hairline)", filter: "none" },
  viewer: { on: "#fff", off: "rgba(255,255,255,0.42)", filter: "drop-shadow(0 1px 3px rgba(0,0,0,0.6))" },
};

export function PagerDots({ count, current, tone = "card", node }) {
  if (count < 2) return null;
  const palette = DOT_TONES[tone] ?? DOT_TONES.card;
  const window = Math.min(count, DOT_WINDOW);
  const start = Math.max(0, Math.min(current - (window >> 1), count - window));
  const slots = Array.from({ length: window }, (_, offset) => start + offset);
  const moreBefore = start > 0;
  const moreAfter = start + window < count;

  return (
    <div
      aria-hidden="true"
      style={{
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        gap: `${DOT_FULL}px`,
        filter: palette.filter,
      }}
      data-node={node}
    >
      {slots.map((index, offset) => {
        const edge =
          (offset === 0 && moreBefore) || (offset === window - 1 && moreAfter);
        const size = edge ? DOT_EDGE : DOT_FULL;
        return (
          <span
            key={index}
            style={{
              width: `${DOT_FULL}px`,
              height: `${DOT_FULL}px`,
              display: "grid",
              placeItems: "center",
            }}
          >
            <span
              style={{
                width: `${size}px`,
                height: `${size}px`,
                borderRadius: "var(--radius-full)",
                background: index === current ? palette.on : palette.off,
              }}
            />
          </span>
        );
      })}
    </div>
  );
}

/* THE GALLERY IS A PAGER (jakob 2026-08-31). Every picture in a post shares the
   post's one crop shape, so the honest layout is one frame at that shape,
   swiped: each picture is shown WHOLE, exactly as its author shaped it, and the
   card's height is one frame's height regardless of count. Dots below carry the
   position — dots only, no "1/n" count pill (ruled against). The earlier
   lead-tile-plus-square-strip layout is rejected: its secondary squares
   re-cropped frames the author had deliberately shaped, half-undoing the
   one-crop ruling. The cap is authoring-side — at most TEN pictures, or ONE
   video (with its cover) — the gallery renders what it is given.

   Every frame renders at the ONE frame ratio: the explicit `ratio` prop, else
   the first item's, so a comment's pictures pass the comment's square — a
   pager whose height changed per swipe would bounce the card under the
   reader's thumb.

   THE SWIPE HAS A NON-DRAG TWIN (the K13 round; readme §10, every drag gesture
   has one). The strip is focusable, named by where the reader is — `Picture 2
   of 4` — and pages with ← and →, one frame per press, stopping at either end:
   the card's pager never wraps, and neither does the viewer's. On Android the
   pager exposes the platform's scroll actions (TalkBack's scroll forward and
   back), which are the same two moves. The dots stay a visual readout.

   `onOpen(index)` makes the frames a door — the detail surface's way into the
   viewer. A tap on a frame opens it at that frame; on the focused strip, or the
   one frame of a single, Enter and Space do. The opener is the element focus
   returns to when the viewer closes (`MediaViewer`). In a feed card no
   `onOpen` is passed: the card's words are its keyboard door, and the media is
   only the pointer's larger version of it. A clip is never wrapped: its
   transport is its own set of controls, and its way into the viewer is the
   transport's fullscreen — a door around a transport would nest one control
   inside another. */
const PICTURE_NAME = "Picture";

const openKeys = (open) => (event) => {
  if (event.key === "Enter" || event.key === " ") {
    event.preventDefault();
    open();
  }
};

export function MediaGallery({ items = [], ratio, radius, maxHeight, onOpen, node }) {
  const [page, setPage] = React.useState(0);
  const stripRef = React.useRef(null);
  if (items.length === 0) return null;
  if (items.length === 1) {
    const single = (
      <MediaAttachment
        {...items[0]}
        ratio={items[0].ratio ?? ratio ?? "wide"}
        radius={radius ?? items[0].radius}
        maxHeight={maxHeight ?? items[0].maxHeight}
        node={node && "frame"}
        nodeKey={node && "1"}
      />
    );
    if (!onOpen || items[0].kind === "video") return single;
    return (
      <div
        role="button"
        tabIndex={0}
        aria-label={items[0].alt ? undefined : PICTURE_NAME}
        onClick={() => onOpen(0)}
        onKeyDown={openKeys(() => onOpen(0))}
        className="cg-state cg-focus"
        style={{ cursor: "pointer" }}
      >
        {single}
      </div>
    );
  }
  const frameRatio = ratio ?? items[0].ratio ?? "wide";
  const onScroll = () => {
    const strip = stripRef.current;
    if (!strip || strip.clientWidth === 0) return;
    const next = Math.round(strip.scrollLeft / strip.clientWidth);
    if (next !== page) setPage(next);
  };
  const pageTo = (next) => {
    const strip = stripRef.current;
    const bounded = Math.max(0, Math.min(items.length - 1, next));
    if (bounded === page) return;
    setPage(bounded);
    if (strip) strip.scrollTo({ left: bounded * strip.clientWidth, behavior: "smooth" });
  };
  const onKeyDown = (event) => {
    if (event.key === "ArrowRight") {
      event.preventDefault();
      pageTo(page + 1);
    } else if (event.key === "ArrowLeft") {
      event.preventDefault();
      pageTo(page - 1);
    } else if (onOpen) {
      openKeys(() => onOpen(page))(event);
    }
  };
  return (
    <div style={{ display: "flex", flexDirection: "column" }}>
      <div
        ref={stripRef}
        onScroll={onScroll}
        onKeyDown={onKeyDown}
        tabIndex={0}
        role="group"
        aria-label={`Picture ${page + 1} of ${items.length}`}
        className="cg-focus"
        style={{
          display: "flex",
          overflowX: "auto",
          scrollSnapType: "x mandatory",
          scrollbarWidth: "none",
        }}
      >
        {items.map((item, index) => (
          <div
            key={item.src ?? index}
            onClick={onOpen ? () => onOpen(index) : undefined}
            style={{ flex: "none", width: "100%", scrollSnapAlign: "start", cursor: onOpen ? "pointer" : undefined }}
          >
            <MediaAttachment
              {...item}
              ratio={frameRatio}
              radius={radius ?? item.radius}
              maxHeight={maxHeight ?? item.maxHeight}
              node={node && "frame"}
              nodeKey={node && String(index + 1)}
            />
          </div>
        ))}
      </div>
      {/* The dots are a readout, not ten targets — the gesture is the swipe,
          and its non-drag twin is the focused strip's arrows. */}
      <div style={{ padding: "8px 0 0" }}>
        <PagerDots count={items.length} current={page} node={node && "dots"} />
      </div>
    </div>
  );
}
