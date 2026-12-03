/* THE STREAM (readme §13, the reel round, jakob 2026-09-03). A portrait or
   square clip's tap opens this: the list it was tapped in — the reader's OWN
   ranked feed, the one the board draws, or Saved's cards, or History's rows, or
   a profile's posts — narrowed to clips at least as tall as they are wide, in
   that list's order (jakob 2026-10-12; Saved, History's sibling, since round
   26; squares since round 35). A post's
   clip detail is no list, so it opens no stream: its clip tap only returns
   into a stream the reader came from, whose way back keeps its list's noun.
   Same graph, same order, a mechanical filter —
   there is no second algorithm here, and no header says otherwise, because a
   label announcing "your feed" is the kind of reassurance only a product that
   ranks two ways ever needs. What says it instead is the SCORE on the rail: the
   same number the card wore, still the reader's own reach into this post.

   A CLIP IS SHOWN WHOLE, NEVER CROPPED (jakob 2026-11-30, 29.1: "we never
   show less of the video. so we will just have some black area above and
   below if it is not tall enough"). Every clip stands at its own shape, as
   large as the stage allows, centred on the stream's black — this is the
   surface the card's 4:5 clamp exists against. A portrait clip is as wide as
   the stage; on a screen taller than 9:16 the black shows above and below it
   too. A square stands screen-wide with the black above and below; a clip
   taller than the stage stands whole as tall as it, the black beside it. The
   caption, the rail and the washes keep their places over the black. The
   `shape` chip draws the fit: `portrait`, the lakeside, `square`, the
   grapes clip's frame, and `four-five`, the comment clip's 512 × 640 poster
   standing in as a post's 4:5 clip (jakob 2026-12-03, question 21 (a): the
   existing comment picture, no new file), each under the same rail and
   caption, as the `title` chip borrows @tobias's title (one fit, one picture
   changed). A 4:5 clip is less tall for its width than the stage, so it
   stands screen-wide with the black above and below. The stream pages
   vertically: up brings the next clip, down the one before, from the tapped
   clip both ways through the list; it never wraps and never moves on by
   itself.

   THE STATUS STRIP SHOWS THE STREAM'S GROUND (seam 169, PR-56; seam 512):
   the app is edge to edge and the system's strip is transparent, so it
   shows the ground of the surface under it — on the stream the dark ground,
   with light icons — and the app theme's again on leaving. The clip never
   runs under the strip and the stream adds no paint of its own to it. The
   board is the inset-zero case (readme §13, *The viewer-grammar close*), so
   its top edge is the strip's foot on a device.

   THE BOTTOM BAR STAYS (jakob, review round 1 — Instagram, TikTok and YouTube
   all keep theirs on a stream, and so does this): the stream is a way of reading
   the feed, not a place outside the app, so the way to every other tab stays
   where it always is. IT WEARS THE APP'S THEME (jakob 2026-11-30, 29.3: "the
   bottom bar should have the apps theme color and not always black"): exactly
   the bar every root wears, light or dark, its own 1px hairline its top edge
   against the black, and the stage ends at that edge (`ReelFrame`). The seek
   line sits DIRECTLY ABOVE THE BAR — never on the screen's own edge, where
   Android's system gesture zone would take the drag and close the app
   instead.

   NO TARGET ON THE STREAM FALLS BELOW 48dp (rulings 92 and 101, RL-G11). The
   seek line's 3px ink stays on the bar; its 48px target rises from the track,
   and the caption's foot stands 65px above the bar's edge so the target and
   `More`'s own 48px target meet without overlapping. The ink does not move.

   THE CHROME: the way back top-left and the sound disc top-right, both on the
   media disc's surface because they sit on photography; the rail down the right,
   white and shadowed so it survives a bright frame, its ⋮ raising the post's
   own menu over the stream (jakob 2026-11-13, M2; `ReelMenu` draws it open);
   the caption above the bar.
   No pause: a clip in a stream plays, and stopping it is what the detail view is
   for. The one play is the card's own: where the device suppresses autoplay the
   clip stands paused on its own frame and the play disc takes the sound disc's
   corner until the tap starts it (RL-G3).

   THE STREAM NEVER SHOWS A COVER (jakob 2026-11-13, N7: "in the reel scroller
   covers should not be shown at all"). A cover is the card's face, a tall
   clip's at the tile's 4:5; here the clip plays at its own shape, or stands
   paused on its own frame, and the shape never jumps at play. Before the
   first picture the stage is the black, and once the wait is 200ms old
   `Loading…` stands on the stream's plate, centred on the stage — the house
   ladder's line, no spinner, no progress (jakob 2026-11-30, 29.2); a stall
   while playing reads the same over the frozen frame. Only a clip that
   cannot load at all may show its cover in the stream — whole, at its own
   4:5, centred on the stream's black, nothing cropped, with `Retry` alone on
   it; whose cover has not loaded either, the outlined `Retry` stands alone
   on the black. When "cannot load" begins is the player's own failure signal.

   THE `state` CHIP draws the stream's other faces, each one change from
   `playing`: `suppressed` (the play disc); `settling` (the rail's score door a
   bare glyph over `Still settling`, RL-G7); `moved` (the door reads the dash —
   the trace's fetch found no paths, jakob 2026-10-12); `end` (the last clip's
   line at the caption's head, RL-G4); `fault` (the load that did not come, the
   clip still playing, RL-G13); `unsigned` and `refused` (a hold's row line
   beside the face, RL-G8); `no-word-back` (a hold that got no word back, a
   PROPOSAL for jakob's look, round 83, question 36). Every line stands on
   the stream's plate. `copied`
   draws the share's answer where the platform has no share sheet: the link is
   copied and the house snackbar says `Link copied` at its house place (readme
   §13, the audit answers' share fallback; drawn once, on the existing board).
   `unloaded` is the clip that cannot load on its cover (round 50, C6) and
   `unloaded-bare` the same with no cover; `loading` is the wait before the
   first picture (round 73). The three carry no seek line, as there is no
   clip yet to seek.

   THE `caption` CHIP's `unfolded` draws `More` opened (jakob 2026-11-30,
   29.6): the words rise from the caption's foot in its own column, clear of
   the rail and of the seek line, and the opener reads `Less`. A description
   is at most 500 characters, so at 1× the unfolded caption stays inside its
   half of the stage; its scroll is law for larger text.

   REGISTERED AS `reel` (round 26, seam 250 — the ids the web minted, kept):
   `stage` holds the clip, the two washes are `washTop` and `washBottom`, the
   discs `backDisc`, `soundDisc` and `playDisc`, the line `seekLine`; the rail
   and the caption name their parts. The score's three faces are one door,
   keyed by the `state` value whose face it is; the face's line is
   `rail.stanceLine` and the caption's head `caption.notice`, each keyed by
   its value, a Retry in it its `retry`. `ReelSensitive` is the same surface in
   its veiled state and registers under the same prefix.

   THE CAPTION'S TITLE IS ONE LINE (round 62; jakob 2026-11-23, E9 (a)): the
   `title` chip's `long` draws a title too long for the caption — @tobias's
   canoe crossing's, longer than the caption's line — cut at its end with "…",
   the handle and the words below it in place. */
export const NODE = "reel";
export const PROPS = {
  state: {
    editor: "enum",
    options: ["playing", "suppressed", "settling", "moved", "end", "fault", "unsigned", "refused", "copied", "unloaded", "unloaded-bare", "loading", "no-word-back"],
    default: "playing",
  },
  shape: { editor: "enum", options: ["portrait", "square", "four-five"], default: "portrait" },
  caption: { editor: "enum", options: ["folded", "unfolded"], default: "folded" },
  title: { editor: "enum", options: ["as-written", "long"], default: "as-written" },
};
export const VALS = `soundDisc: this.props.state === "suppressed" ? "none" : "contents", playDisc: this.props.state === "suppressed" ? "contents" : "none", railFigure: this.props.state === "settling" || this.props.state === "moved" ? "none" : "contents", railSettling: this.props.state === "settling" ? "contents" : "none", railDash: this.props.state === "moved" ? "contents" : "none", lineUnsigned: this.props.state === "unsigned" ? "block" : "none", lineRefused: this.props.state === "refused" ? "block" : "none", lineNoWordBack: this.props.state === "no-word-back" ? "block" : "none", lineEnd: this.props.state === "end" ? "block" : "none", lineFault: this.props.state === "fault" ? "block" : "none", snackbarShown: this.props.state === "copied" ? "contents" : "none", portraitShown: ["unloaded", "unloaded-bare", "loading"].includes(this.props.state) || this.props.shape !== "portrait" ? "none" : "block", squareShown: !["unloaded", "unloaded-bare", "loading"].includes(this.props.state) && this.props.shape === "square" ? "block" : "none", fourFiveShown: !["unloaded", "unloaded-bare", "loading"].includes(this.props.state) && this.props.shape === "four-five" ? "block" : "none", coverShown: this.props.state === "unloaded" ? "flex" : "none", bareShown: this.props.state === "unloaded-bare" ? "flex" : "none", loadingShown: this.props.state === "loading" ? "flex" : "none", seekShown: ["unloaded", "unloaded-bare", "loading"].includes(this.props.state) ? "none" : "block", descDisplay: this.props.caption === "unfolded" ? "block" : "-webkit-box", descClamp: this.props.caption === "unfolded" ? "none" : "2", descOverflow: this.props.caption === "unfolded" ? "auto" : "hidden", captionMax: this.props.caption === "unfolded" ? "50%" : "none", moreLabel: this.props.caption === "unfolded" ? "Less" : "More", moreExpanded: this.props.caption === "unfolded" ? "true" : "false", captionTitle: this.props.title === "long" ? ${JSON.stringify(TOBIAS_CANOE_POST.title)} : ${JSON.stringify(MIRA_CLIP_POST.title)}`;

const stateCopy = (value) => ({ "data-node-chip": "state", "data-node-key": value });

/* The `caption` chip's holes, one per face `ReelCaption` draws. */
const CAPTION_FACE = { display: "{{descDisplay}}", clamp: "{{descClamp}}", overflow: "{{descOverflow}}", maxHeight: "{{captionMax}}", label: "{{moreLabel}}", expanded: "{{moreExpanded}}" };

export function Screen() {
  return (
    <ReelFrame
      bar={<BottomNav active="feed" slots={ALL_SLOTS} inline node="bottomBar" />}
    >
      <div style={{ position: "absolute", inset: 0 }} data-node="stage">
        <img
          src="clip-lakeside.jpg"
          alt="A man standing at the edge of a lake as the light drops."
          style={{ ...REEL_CLIP_FIT, display: "{{portraitShown}}" }}
        />
        {/* THE `shape` CHIP'S `square`: the grapes clip's own frame, whole,
            screen-wide on the black (jakob 2026-11-30, 29.1). */}
        <img
          src="gallery-grapes.jpg"
          alt="Two hands turning a bunch of grapes in the light."
          style={{ ...REEL_CLIP_FIT, display: "{{squareShown}}" }}
        />
        {/* THE `shape` CHIP'S `four-five` (jakob 2026-12-03, question 21 (a)):
            the comment clip's 4:5 poster as a post's clip, whole, screen-wide
            on the black, the black above and below it (Reel.md, the fit). */}
        <img
          src="comment-camera.jpg"
          alt="A person holding a film camera"
          style={{ ...REEL_CLIP_FIT, display: "{{fourFiveShown}}" }}
        />
        {/* THE `state` CHIP'S `unloaded` (round 50, jakob 2026-11-17, C6): the
            clip itself cannot load, so its cover stands in the stream, whole
            at 4:5, centred on the black, nothing cropped (N7: a 4:5 cover in
            the reel is fine in this edge case), with the read fault's
            outlined `Retry` alone on it — no sentence. */}
        <div style={{ display: "{{coverShown}}", position: "absolute", inset: 0, alignItems: "center", justifyContent: "center" }} {...stateCopy("unloaded")}>
          <div style={{ width: "100%", aspectRatio: "4 / 5", flex: "none" }}>
            <img src="clip-lakeside.jpg" alt="" style={{ display: "block", width: "100%", height: "100%", objectFit: "cover" }} />
          </div>
          <span style={{ position: "absolute", left: "50%", top: "50%", transform: "translate(-50%, -50%)" }}>
            <Button variant="outline" size="sm" node="retry">Retry</Button>
          </span>
        </div>
        {/* `unloaded-bare` (jakob 2026-11-30, 29.2): the clip cannot load and
            its cover has not loaded either — the same outlined `Retry` alone,
            centred on the stream's black. */}
        <div style={{ display: "{{bareShown}}", position: "absolute", inset: 0, alignItems: "center", justifyContent: "center" }} {...stateCopy("unloaded-bare")}>
          <Button variant="outline" size="sm" node="retry">Retry</Button>
        </div>
        {/* `loading` (jakob 2026-11-30, 29.2): before the first picture the
            stage is the black; once the wait is 200ms old the house ladder's
            line stands on the stream's plate, centred on the stage. */}
        <div style={{ display: "{{loadingShown}}", position: "absolute", inset: 0, alignItems: "center", justifyContent: "center" }} {...stateCopy("loading")}>
          <ReelPlate node="loading">
            <span style={{ color: "var(--text-secondary)" }}>Loading…</span>
          </ReelPlate>
        </div>
      </div>
      {/* The two washes: chrome over photography needs its own contrast, and a
          gradient does it without drawing a bar across the frame. */}
      <div
        aria-hidden="true"
        style={{ position: "absolute", left: 0, right: 0, top: 0, height: 140, background: "linear-gradient(to bottom, rgba(0,0,0,0.45), rgba(0,0,0,0))" }}
        data-node="washTop"
      />
      <div aria-hidden="true" style={REEL_WASH_BOTTOM} data-node="washBottom" />

      <MediaDisc label="Back to feed" glyph="arrow_back" corner="top-left" onClick={() => {}} node="backDisc" />
      <span style={{ display: "{{soundDisc}}" }}>
        <MediaDisc label="Turn sound on" glyph="volume_off" corner="top-right" pressed={false} onClick={() => {}} node="soundDisc" />
      </span>
      <span style={{ display: "{{playDisc}}" }}>
        <MediaDisc label="Play this video" glyph="play_arrow" corner="top-right" onClick={() => {}} node="playDisc" />
      </span>

      <ReelRail
        node="rail"
        author={{ handle: MIRA.handle, displayName: MIRA.displayName, src: "inviter.jpg" }}
        comments={MIRA_CLIP_POST.comments}
        bottom={REEL_RAIL_FOOT}
        scoreSlot={
          <>
            <span style={{ display: "{{railFigure}}" }} {...stateCopy("playing")}>
              <ReelRailScore score={MIRA_CLIP_POST.score} node="score" />
            </span>
            <span style={{ display: "{{railSettling}}" }} {...stateCopy("settling")}>
              <ReelRailScore settling node="score" />
            </span>
            <span style={{ display: "{{railDash}}" }} {...stateCopy("moved")}>
              <ReelRailScore score="—" node="score" />
            </span>
          </>
        }
        stanceLine={
          <>
            {/* THE FAILURE SAYS ITSELF IN THE PLATE'S WHITE (jakob 2026-12-03,
                question 32), as the olive cards' fault lines wear their
                ground's ink: the words and `Retry` say the failure, never the
                error red. The white reads 5.7:1 on the plate over a white
                frame and 21:1 over black; the red read 1.4:1 / 2.7:1 light
                and 2.1:1 / 7.8:1 dark. */}
            <div style={{ display: "{{lineUnsigned}}" }} {...stateCopy("unsigned")}>
              <ReelPlate role="alert" node="stanceLine">
                <span>That didn&apos;t sign.</span>
                <InlineAction size="sm" onClick={() => {}} style={{ color: "inherit" }} node="retry">
                  Retry
                </InlineAction>
              </ReelPlate>
            </div>
            <div style={{ display: "{{lineRefused}}" }} {...stateCopy("refused")}>
              <ReelPlate node="stanceLine">
                <span style={{ color: "var(--text-secondary)" }}>You can&apos;t sign right now.</span>
              </ReelPlate>
            </div>
            {/* `no-word-back`, A PROPOSAL FOR JAKOB'S LOOK (jakob 2026-12-03,
                question 36): the hold got no word back, so the plate reads
                the house's no-word-back sentence with a `Retry` that asks
                the server first, in the plate's white as `unsigned`. The
                plate is one line beside the face, and the sentence is wider
                than the stage left of the rail: drawn as it would stand,
                running past the screen's left edge. The words are never
                shortened; the ways out are question 36's options. */}
            <div style={{ display: "{{lineNoWordBack}}" }} {...stateCopy("no-word-back")}>
              <ReelPlate role="alert" node="stanceLine">
                <span>Can&apos;t reach the server — this may or may not have gone through.</span>
                <InlineAction size="sm" onClick={() => {}} style={{ color: "inherit" }} node="retry">
                  Retry
                </InlineAction>
              </ReelPlate>
            </div>
          </>
        }
      />
      <ReelCaption
        node="caption"
        handle={MIRA.handle}
        title="{{captionTitle}}"
        description={MIRA_CLIP_POST.description}
        bottom={REEL_CAPTION_FOOT}
        unfolded={CAPTION_FACE}
        notice={
          <>
            <div style={{ display: "{{lineEnd}}" }} {...stateCopy("end")}>
              <ReelPlate node="notice">
                <span style={{ color: "var(--text-secondary)" }}>That&apos;s the last clip here.</span>
              </ReelPlate>
            </div>
            <div style={{ display: "{{lineFault}}" }} {...stateCopy("fault")}>
              <ReelPlate node="notice">
                <span style={{ color: "var(--text-secondary)" }}>Couldn&apos;t load more</span>
                <InlineAction size="sm" ariaLabel="Retry loading more" onClick={() => {}} node="retry">
                  Retry
                </InlineAction>
              </ReelPlate>
            </div>
          </>
        }
      />

      <div style={{ display: "{{seekShown}}", position: "absolute", left: 0, right: 0, bottom: REEL_SEEK_FOOT, zIndex: 3 }}>
        <SeekLine progress={0.34} elapsed="0:14" duration="0:41" node="seekLine" />
      </div>

      <span style={{ display: "{{snackbarShown}}" }}>
        <Snackbar message="Link copied" offset={80} node="snackbar" />
      </span>
    </ReelFrame>
  );
}
