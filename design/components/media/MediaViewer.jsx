import React from "react";
import { Icon } from "../navigation/Icon.jsx";
import { Button } from "../core/Button.jsx";
import { VideoTransport, GESTURE_ZONE } from "./VideoControls.jsx";
import { useGlobalMute, PagerDots } from "./MediaAttachment.jsx";

/* PROPOSED — the full-media view. Settled 2026-08-26: media in a post is shown
   WHOLE, and tapping it in the detail view opens it "covering as much of the
   screen as possible". Its own surfaces were ruled 2026-09-03 (readme §13, the
   reel round).

   THE RULES THIS ENCODES:
   · IT IS THE WHOLE SURFACE, on BLACK, with nothing behind it. Not a scrim over
     the post: a viewer you can still read a card through is not full screen, and
     the ground has to be black so the frame's own edges are the only edges.
     The system status bar is hidden while the viewer stands, in the phone app
     and in the installed web app's fullscreen (jakob 2026-12-22); where the web
     has no fullscreen the frame ends below the bar, whose transparent strip
     shows the viewer's black ground with light icons, the viewer adding no
     paint of its own to it (seam 169, PR-56; jakob 2026-12-17). A board drawing
     `inset: 0` is the inset-zero case.
   · The frame is never cut here. `contain`, centred, as large as the surface
     allows — a viewer that crops is not a viewer. This is the surface the feed
     card's 4:5 clamp exists against: whatever a card crops, the viewer restores.
     A comment's picture IS the square its author framed in the comment's crop
     (jakob 2026-11-17, `ReplyCrop`), so the viewer shows that square whole.
   · A CLIP NEVER SHOWS ITS COVER HERE (jakob 2026-11-13, V1: the viewer follows
     the reel). Opened on a clip, the viewer shows the clip itself at the
     clip's own shape — playing, or paused on its own frame where the device
     suppresses autoplay — so the shape never jumps at play: the `poster` it is
     handed is the clip's own frame, never the 4:5 cover a card wears. Only a
     clip that cannot load may show its cover here, whole, at the cover's own
     4:5, centred on the black, nothing cropped. A picture is untouched.
   · THE STAGE IS POSITIONED, NEVER FLEX-SIZED. The media fills an absolutely
     inset box and is fitted inside it, so containment never depends on the
     frame's own proportions. Sizing it with `flex: 1` and a percentage
     `max-height` is what broke this component's first cut: the percentage
     resolved against an indefinite height, a wide frame took its intrinsic size,
     and everything after it — the transport above all — was pushed outside the
     screen entirely.
   · It is a place you back out of: the X, a swipe DOWN and Android's Back —
     Escape on a keyboard — close it everywhere, and it never changes the
     underlying route. WHERE A BACKDROP IS VISIBLE — a wide screen — A TAP ON
     IT CLOSES THE VIEWER TOO (jakob 2026-10-02); a tap on the frame never
     does, and on a phone neither does one on the ground beside it. The X
     rather than a back arrow, because the reader is dismissing a layer, not
     walking a step of a journey — and the swipe is the gesture every
     full-screen media layer is dismissed with.
   · THE GESTURES ARE THE PLATFORM PHOTO VIEWER'S (readme §4, *Sheets*; jakob
     2026-10-01). A double tap toggles zoom, capped at about 4×; while zoomed,
     a pan wins over paging and dismissal; zoom resets on paging. The swipe
     down drags the frame with the black fading, closes past about 20 % of the
     screen's height or on a fling, and otherwise snaps back; under reduced
     motion the close is plain.
   · A PICTURE PINCH-ZOOMS, and the gallery's swipe carries over: the set is
     paged here exactly as it is in the card, DOTS AND ALL — dots only, no
     arrows (item 21's pager ruling). Arrows would be a second vocabulary for a
     gesture the reader already has, and the count belongs in the accessible
     name rather than on the frame.
   · THE DOT ROW IS WINDOWED (item 67, ruled 2026-09-14). At most seven dots
     are drawn; past that the row slides and its overflowing edge dot shrinks —
     see `PagerDots` (`MediaAttachment.jsx`) for why, and for the card row
     this one is drawn identically to.
   · A VIDEO TAKES THE FULL TRANSPORT (`VideoTransport`) — play/pause and a real
     timeline — and ROTATING THE DEVICE fills the screen with it. Rotation is
     the device's own gesture, so there is no rotate control to draw.
   · NO ACTS. No opinion, no comments, no share: acting on a post happens where
     the post is, and a viewer that grows a toolbar is a viewer nobody trusts to
     close.
   · THE DESCRIPTION IS NOT SHOWN. Alt text is written for the people who cannot
     see the frame, and printing it under the picture turns a description into a
     caption the author never wrote.

   · IT IS NAMED BY WHAT IT SHOWS, AND IT HOLDS FOCUS (the K13 round; readme
     §10's four rules). The dialog's accessible name is its content — `Picture
     2 of 4` in a set, `Picture` alone, `Video` for a clip — and it follows the
     paging. Opening it moves focus to the X; closing it hands focus back to
     the frame that was tapped (the host remembers it — `PostCard`'s
     `openViewer`).
   · PAGING STOPS AT THE ENDS. The card's pager does not wrap, so neither does
     this one: → on the last picture and ← on the first do nothing, and so
     does a swipe past either end.

   The scrim is the dialog scrim, so the viewer belongs to the same family as
   every other thing that covers the screen in this system. */

/* The viewer's name, by content: a set counts, a single names its kind. */
function viewerName(item, current, count) {
  if (count > 1) return `Picture ${current + 1} of ${count}`;
  return item && item.kind === "video" ? "Video" : "Picture";
}

export function MediaViewer({
  items = [],
  index = 0,
  onClose,
  onIndexChange,
  playing = true,
  elapsed = "0:00",
  duration = "0:00",
  progress = 0,
  unloadedHoles,
  onRetry,
}) {
  const [current, setCurrent] = React.useState(index);
  const [muted, setMuted] = useGlobalMute();
  const closeRef = React.useRef(null);
  const count = items.length;
  const item = items[Math.min(current, Math.max(count - 1, 0))];

  const move = React.useCallback(
    (next) => {
      if (next < 0 || next > count - 1) return;
      setCurrent(next);
      if (onIndexChange) onIndexChange(next);
    },
    [count, onIndexChange],
  );

  React.useEffect(() => setCurrent(index), [index]);

  // Focus lands on the way out the moment the layer opens.
  React.useEffect(() => {
    if (closeRef.current) closeRef.current.focus();
  }, []);

  React.useEffect(() => {
    const onKey = (event) => {
      if (event.key === "Escape") onClose && onClose();
      if (count > 1 && event.key === "ArrowRight") move(current + 1);
      if (count > 1 && event.key === "ArrowLeft") move(current - 1);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [count, current, move, onClose]);

  if (!item) return null;

  /* THE SET IS READ THE WAY THE CARD READS IT: dots, and the swipe (item 21's
     pager ruling — dots only, never arrows and never a "1/n" pill). Arrows here
     would be a second vocabulary for a gesture the reader already has, and the
     count belongs to the accessible name, not the frame. The row itself is
     `PagerDots`, windowed at seven. */
  const dots = count > 1 && (
    <div
      style={{
        position: "absolute",
        left: 0,
        right: 0,
        bottom: `${GESTURE_ZONE}px`,
        zIndex: 3,
        display: "flex",
        justifyContent: "center",
      }}
    >
      <PagerDots count={count} current={current} tone="viewer" />
    </div>
  );

  const media =
    item.kind === "video" ? (
      <video
        src={item.src}
        poster={item.poster}
        autoPlay
        playsInline
        aria-label={item.alt}
        style={{ position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: "contain", display: unloadedHoles && unloadedHoles.clip }}
      />
    ) : (
      <img
        src={item.src}
        alt={item.alt ?? ""}
        aria-hidden={item.alt ? undefined : "true"}
        style={{ position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: "contain" }}
      />
    );

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={viewerName(item, current, count)}
      style={{
        position: "absolute",
        inset: 0,
        zIndex: 60,
        background: "#000",
        overflow: "hidden",
      }}
    >
      {/* THE STAGE. Absolutely inset, the frame fitted inside it — so what is
          drawn is bounded by the screen whatever shape the frame is. */}
      <div className="cg-viewer-stage" style={{ position: "absolute", inset: 0 }}>
        {media}
        {/* THE CLIP THAT CANNOT LOAD (round 50's law, drawn round 53 by the
            reel's twin): its cover stands whole at its 4:5, centred on the
            black, nothing cropped, with the read fault's outlined `Retry`
            alone on it — no sentence, no transport. `unloadedHoles` passes
            the board's display holes (`clip`, `cover`, `transport`) and the
            cover's `src`; without it nothing here is drawn. */}
        {item.kind === "video" && unloadedHoles && (
          <div style={{ display: unloadedHoles.cover, position: "absolute", inset: 0, alignItems: "center", justifyContent: "center" }}>
            <div style={{ width: "100%", aspectRatio: "4 / 5", flex: "none" }}>
              <img src={unloadedHoles.src} alt="" style={{ display: "block", width: "100%", height: "100%", objectFit: "cover" }} />
            </div>
            <span style={{ position: "absolute", left: "50%", top: "50%", transform: "translate(-50%, -50%)" }}>
              <Button variant="outline" size="sm" onClick={onRetry}>Retry</Button>
            </span>
          </div>
        )}
        {/* The transport is the product's own, not the browser's default set:
            one control vocabulary across the detail view, the stream and here,
            rather than three players that each look like their platform. No
            fullscreen toggle — this IS the fullscreen. */}
        {item.kind === "video" && !unloadedHoles && (
          <VideoTransport
            playing={playing}
            elapsed={elapsed}
            duration={duration}
            progress={progress}
            muted={muted}
            fullscreen={false}
            onToggleMute={() => setMuted(!muted)}
          />
        )}
        {item.kind === "video" && unloadedHoles && (
          <div style={{ display: unloadedHoles.transport }}>
            <VideoTransport
              playing={playing}
              elapsed={elapsed}
              duration={duration}
              progress={progress}
              muted={muted}
              fullscreen={false}
              onToggleMute={() => setMuted(!muted)}
            />
          </div>
        )}
      </div>
      {dots}
      {/* The way out. Top-left, over the frame: the chrome belongs to the
          surface, not to the picture. What it is offset from on a real device
          is the readme's, under *the viewer-grammar close*. */}
      <div
        style={{
          position: "absolute",
          top: 0,
          left: 0,
          display: "flex",
          alignItems: "center",
          gap: "var(--space-2)",
          padding: "8px",
          zIndex: 3,
        }}
      >
        <button
          ref={closeRef}
          type="button"
          aria-label="Close"
          onClick={onClose}
          className="cg-state cg-focus"
          style={{
            width: "var(--touch-target-min)",
            height: "var(--touch-target-min)",
            display: "grid",
            placeItems: "center",
            border: "none",
            background: "transparent",
            borderRadius: "var(--radius-full)",
            color: "#fff",
            filter: "drop-shadow(0 1px 3px rgba(0,0,0,0.6))",
            cursor: "pointer",
            padding: 0,
          }}
        >
          <Icon name="close" />
        </button>
      </div>
    </div>
  );
}
