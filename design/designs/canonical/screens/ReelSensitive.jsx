/* THE STREAM, ON A SENSITIVE CLIP (jakob 2026-09-30, the fifteen-first ruling
   round, #14): a veiled reel is full screen and looks exactly like any other
   reel in the stream — the same clip at its own shape, by the stream's own
   fit, on the black, the same rail, caption and bottom bar in the app's theme
   — but it is blurred and does not play. Reached the way `Reel` is, when the
   clip on the stage is sensitive and unrevealed: the state the record brings,
   not a different tap or swipe. Like `Reel`'s, its black ends at the bar's
   top edge, and the system's strip above shows the stream's dark ground (seam
   169, PR-56).

   A VERDICT THAT ARRIVES WHILE THE CLIP STANDS ON THE STAGE (jakob
   2026-11-30, 29.5) drops this veil over it at once and the clip stops, the
   source line naming the platform's verdict; a reveal the reader already
   made this session still holds.

   THE VEIL IS THE STANDARD ONE, UNCHANGED. `SensitiveVeil`'s media face lies
   over the whole clip — the mark, whose mark it is, and the reason — and the
   caption's words veil the way a card's do, the handle and title staying
   readable so choosing to look is informed. ONE `SensitiveScope` spans the
   clip and the caption: the reveal is per post, so either face reveals both,
   once the window it opens is answered (`ShowSensitiveConfirm`, jakob
   2026-12-04, V1).

   NOTHING PLAYS BENEATH A VEIL (backlog item 103; `MediaAttachment`'s stage
   law): a veiled clip has no playback and no sound-disc presence, so the sound
   disc and the seek line — the stream's rung of the control ladder — go with
   it, as the transport goes on `PostDetailVideoSensitive`. The rail stays
   live: the acts on a post never waited on its veil. The caption keeps
   `Reel`'s place, its foot 65px above the bar's edge, so an unveil moves
   nothing.

   THE REVEAL IS SESSION-SCOPED (readme §13, the veil's scope): it survives
   every move inside the app and returns on a full app close or another hard
   reset of the media. It is an ELIGIBILITY CHANGE, not a suspension lift —
   the unveiled clip joins the rotation as a clip scrolling into view does,
   and on the stream it is the only clip in view, so it takes the stage and
   plays: the screen becomes `Reel`. The score opens the trace, as on
   `Reel`, and back returns the clip still veiled (round 88).

   Every outcome above follows from the recorded veil and stage laws, and
   `behavior/ReelSensitive.md` holds them as lines.

   ONE SURFACE, TWO STATES, ONE PREFIX (round 26, seam 250): registered under
   `reel`, as every state board of a surface joins its surface's prefix. The
   veil's face is `stage.veil`, a leaf beside the clip it covers; the caption's
   `Show` is `caption.show`. */
export const NODE = "reel";

const SENSITIVE_MIRA_CLIP = { reason: "One rubbing includes a dead seabird." };

export function Screen() {
  return (
    <SensitiveScope>
      <ReelFrame bar={<BottomNav active="feed" slots={ALL_SLOTS} inline node="bottomBar" />}>
        <div style={{ position: "absolute", inset: 0, display: "grid" }} data-node="stage">
          {/* The face's words keep clear of the rail the way the caption does
              (its right edge at 76px), on both sides so the face stays centred. */}
          <SensitiveVeil kind="media" reason={SENSITIVE_MIRA_CLIP.reason} faceGutter="76px" node="veil">
            <img
              src="clip-lakeside.jpg"
              alt="A man standing at the edge of a lake as the light drops."
              style={REEL_CLIP_FILL}
            />
          </SensitiveVeil>
        </div>
        {/* The stream's two washes, as `Reel` draws them — inert here, so the
            veil beneath them keeps the whole frame as its tap. */}
        <div
          aria-hidden="true"
          style={{ position: "absolute", left: 0, right: 0, top: 0, height: 140, background: "linear-gradient(to bottom, rgba(0,0,0,0.45), rgba(0,0,0,0))", pointerEvents: "none" }}
          data-node="washTop"
        />
        <div aria-hidden="true" style={{ ...REEL_WASH_BOTTOM, pointerEvents: "none" }} data-node="washBottom" />

        <MediaDisc label="Back to feed" glyph="arrow_back" corner="top-left" onClick={() => {}} node="backDisc" />

        <ReelRail
          node="rail"
          author={{ handle: MIRA.handle, displayName: MIRA.displayName, src: "inviter.jpg" }}
          score={MIRA_CLIP_POST.score}
          comments={MIRA_CLIP_POST.comments}
          bottom={REEL_RAIL_FOOT}
        />
        <ReelCaption
          node="caption"
          handle={MIRA.handle}
          title={MIRA_CLIP_POST.title}
          description={MIRA_CLIP_POST.description}
          topics={MIRA_CLIP_POST.topics}
          bottom={REEL_CAPTION_FOOT}
          sensitive
        />
      </ReelFrame>
    </SensitiveScope>
  );
}
